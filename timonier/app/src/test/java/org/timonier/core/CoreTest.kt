package org.timonier.core

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files

class CoreTest {
    private val seen = Observation("app", 1000, 2000, listOf(
        UiElement(1, "button", "Envoyer", 0, 0, 200, 100, true),
        UiElement(2, "field", "Mot de passe", 0, 200, 200, 300, true, editable = true, password = true),
        UiElement(3, "button", "Payeraient", 0, 400, 200, 500, true),
        UiElement(4, "group", "", 0, 0, 1000, 2000, true),
    ), null)
    private fun parse(name: String, json: String, kind: TargetKind = TargetKind.PHONE) = Tools.parse(ToolCall(name, JSONObject(json)), seen, kind)
    private fun rejects(block: () -> Unit) = assertThrows(InvalidCall::class.java) { block() }

    @Test fun invalidArgumentsNeverBecomeActions() {
        rejects { parse("tap", "{}") }
        rejects { parse("tap", """{"element":9}""") }
        rejects { parse("tap", """{"x":1200,"y":5}""") }
        rejects { parse("open_url", """{"url":"file:///data"}""") }
        rejects { parse("open_url", """{"url":"javascript:alert(1)"}""") }
        rejects { parse("open_app", """{"app":"x"}""", TargetKind.BROWSER) }
        rejects { parse("press_key", """{"key":"home"}""", TargetKind.BROWSER) }
        rejects { parse("rm", "{}") }
        rejects { parse("select_option", """{"option":"x"}""", TargetKind.BROWSER) }
        rejects { parse("select_option", """{"element":1,"option":"x"}""", TargetKind.PHONE) }
        assertEquals("https://exemple.fr/a", parse("open_url", """{"url":"exemple.fr/a"}""").text)
    }

    @Test fun policy() {
        fun v(name: String, json: String, a: Autonomy) = Policy.decide(parse(name, json), seen, a)
        // Coordinates are judged by what is under them, so they cannot dodge the check.
        assertEquals(Policy.Verdict.ASK_SENSITIVE, v("tap", """{"x":50,"y":20}""", Autonomy.PREAPPROVED))
        assertEquals(Policy.Verdict.ASK_SENSITIVE, v("type_text", """{"element":2,"text":"a"}""", Autonomy.PREAPPROVED))
        assertEquals("Enter may press Envoyer", Policy.Verdict.ASK_SENSITIVE, v("press_key", """{"key":"enter"}""", Autonomy.PREAPPROVED))
        assertEquals(Policy.Verdict.ASK_SENSITIVE, v("type_text", """{"text":"a","submit":true}""", Autonomy.PREAPPROVED))
        assertEquals(Policy.Verdict.ALLOW, v("type_text", """{"text":"a"}""", Autonomy.PREAPPROVED))
        assertEquals(Policy.Verdict.ALLOW, v("tap", """{"element":3}""", Autonomy.PREAPPROVED))
        assertEquals(Policy.Verdict.ASK, v("tap", """{"element":3}""", Autonomy.ASK_CHANGES))
        assertEquals(Policy.Verdict.ALLOW, v("scroll", """{"direction":"down"}""", Autonomy.ASK_CHANGES))
        val calm = seen.copy(elements = seen.elements.filter { it.label != "Envoyer" })
        assertEquals(Policy.Verdict.ASK, Policy.decide(parse("press_key", """{"key":"enter"}"""), calm, Autonomy.ASK_CHANGES))
        assertEquals(Policy.Verdict.ASK, v("scroll", """{"direction":"down"}""", Autonomy.ASK_ALL))
    }

    @Test fun transportAndBase() {
        assertEquals("https://integrate.api.nvidia.com/v1", HttpLlm.apiBase("https://integrate.api.nvidia.com/"))
        assertEquals("https://openrouter.ai/api/v1", HttpLlm.apiBase("https://openrouter.ai/api/v1"))
        HttpLlm.checkTransport("http://192.168.1.5:11434/v1")
        assertThrows(ModelError::class.java) { HttpLlm.checkTransport("http://8.8.8.8/v1") }
        assertThrows(ModelError::class.java) { HttpLlm.checkTransport("ftp://x") }
    }

    private fun serve(vararg replies: Pair<Int, String>, block: suspend (HttpLlm, () -> List<JSONObject>) -> Unit) {
        val server = MockWebServer()
        replies.forEach { (code, text) -> server.enqueue(MockResponse().setResponseCode(code).setBody(text)) }
        server.start()
        val got = {
            List(server.requestCount) {
                val r = server.takeRequest()
                assertEquals("/v1/chat/completions", r.path)
                assertEquals("Bearer k", r.getHeader("Authorization"))
                JSONObject(r.body.readUtf8())
            }
        }
        try { runBlocking { block(HttpLlm({ Endpoint("http://127.0.0.1:${server.port}", "k", "plan", "see") }, baseDelayMs = 1), got) } } finally { server.shutdown() }
    }
    private val good = """{"choices":[{"message":{"tool_calls":[{"function":{"name":"wait","arguments":"{\"seconds\":2}"}}]}}]}"""

    @Test fun httpRetriesAndAdapts() = serve(
        503 to "busy", 400 to """{"error":{"message":"use max_completion_tokens"}}""", 400 to """{"error":{"message":"tool_choice required unsupported"}}""", 200 to good,
    ) { llm, requests ->
        var n = 0
        val call = llm.call(Route.GENERAL, "s", "u", byteArrayOf(1, 2), Tools.executor(TargetKind.PHONE)) { n++ }
        val got = requests()
        assertEquals("wait", call.name); assertEquals(2, call.args.getInt("seconds")); assertEquals(4, n)
        assertEquals("see", got[3].getString("model"))
        assertEquals("auto", got[3].getString("tool_choice"))
        assertEquals(4096, got[3].getInt("max_completion_tokens")); assertFalse(got[3].has("max_tokens"))
        assertTrue(got[0].toString().contains("image_url"))
    }

    @Test fun badKeyIsNotRetried() = serve(401 to """{"detail":"no"}""") { llm, requests ->
        val e = runCatching { llm.call(Route.PLANNING, "s", "u", null, listOf(Tools.submitPlan)) {} }.exceptionOrNull()
        assertTrue(e is ModelError && e.message!!.contains("Clé API")); assertEquals(1, requests().size)
    }

    @Test fun crashComesBackInterruptedWithoutPreapproval() {
        val dir: File = Files.createTempDirectory("noca").toFile()
        try {
            val store = Store(dir)
            store.save(Task("a", "q", TargetKind.PHONE, Autonomy.PREAPPROVED, 1, TaskState.RUNNING, steps = listOf(Step("s1", "t", "d", StepStatus.RUNNING))))
            store.append("a", Event(1, 2, "x", "multi\nline"))
            File(dir, "bad").apply { mkdirs() }.resolve("task.json").writeText("{")
            val t = store.loadAll().single()
            assertEquals(TaskState.INTERRUPTED, t.state); assertEquals(Autonomy.ASK_CHANGES, t.autonomy)
            assertEquals(StepStatus.PENDING, t.steps[0].status)
            assertEquals("multi\nline", store.events("a").single().text)
        } finally { dir.deleteRecursively() }
    }
}
