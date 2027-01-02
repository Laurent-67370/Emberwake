package org.timonier.core

import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

private class FakeTarget(override val kind: TargetKind = TargetKind.BROWSER) : Target {
    var label = "Suivant"
    var context = "https://exemple.fr"
    val done = mutableListOf<Action>()
    override suspend fun observe(withImage: Boolean) = Observation(context, 1000, 2000, listOf(
        UiElement(1, "button", label, 100, 100, 300, 200, true),
        UiElement(2, "field", "Code", 100, 300, 300, 400, true, editable = true, password = true),
    ), null)
    override suspend fun perform(action: Action, seen: Observation): String { done += action; return "done" }
}

private class Script(vararg calls: String) : Llm {
    private val queue = ArrayDeque(calls.toList())
    val prompts = mutableListOf<String>()
    var before: (Int) -> Unit = {}
    override suspend fun call(route: Route, system: String, user: String, jpeg: ByteArray?, tools: List<Tool>, onRequest: () -> Unit): ToolCall {
        onRequest(); before(prompts.size); prompts += user
        val (name, args) = queue.removeFirst().split(" ", limit = 2)
        return ToolCall(name, JSONObject(args))
    }
    val left get() = queue.size
}

private class Memory : Journal {
    val events = mutableListOf<Pair<String, String>>()
    override fun save(task: Task) { assertEquals(task, taskFromJson(JSONObject(task.toJson().toString()))) }
    override fun event(taskId: String, kind: String, text: String) { events += kind to text }
    override fun image(taskId: String, evidenceId: String, jpeg: ByteArray) {}
    override fun activity(text: String) {}
}

class OrchestratorTest {
    private val plan = """submit_plan {"requirements":["Voir"],"steps":[{"title":"Regarder","description":"Regarder"}]}"""
    private val tap = """tap {"element":1,"reason":"avancer"}"""
    private val finish = """finish_step {"status":"succeeded","summary":"Vu"}"""
    private val ok = """submit_assessment {"answer":"Voilà","checks":[{"requirement":1,"status":"satisfied","evidence":["obs-1"],"explanation":"ok"}]}"""

    private fun task(autonomy: Autonomy = Autonomy.ASK_ALL) = Task("t", "Regarde", TargetKind.BROWSER, autonomy, 1)
    private fun run(script: Script, target: FakeTarget = FakeTarget(), autonomy: Autonomy = Autonomy.ASK_ALL, limits: Limits = Limits(), drive: suspend (Orchestrator) -> Unit = {}): Orchestrator = runBlocking {
        withTimeout(10_000) {
            val o = Orchestrator(task(autonomy), target, script, Memory(), limits)
            val job = launch { o.run() }
            drive(o)
            job.join()
            o
        }
    }
    private suspend fun Orchestrator.waitRequest(): HumanRequest { while (task.request == null) yield(); return task.request!! }

    @Test fun observationTaskSucceedsWithoutApproval() {
        val target = FakeTarget()
        val o = run(Script(plan, finish, ok), target)
        assertEquals(TaskState.SUCCEEDED, o.task.state)
        assertEquals("Voilà", o.task.result!!.answer)
        assertTrue(target.done.isEmpty())
        assertEquals(3, o.task.modelRequests)
    }

    @Test fun approvedActionRunsOnce() {
        val target = FakeTarget()
        val o = run(Script(plan, tap, finish, ok), target) { o ->
            val r = o.waitRequest()
            assertEquals("Toucher «\u00A0Suivant\u00A0»", r.text)
            assertTrue(target.done.isEmpty())
            assertFalse("stale id", o.respond("other", Reply.Decision(true)))
            assertTrue(o.respond(r.id, Reply.Decision(true)))
            assertFalse("second reply", o.respond(r.id, Reply.Decision(true)))
        }
        assertEquals(1, target.done.size)
        assertEquals(TaskState.SUCCEEDED, o.task.state)
    }

    @Test fun deniedActionNeverRuns() {
        val target = FakeTarget()
        val script = Script(plan, tap, finish, ok)
        run(script, target) { o -> o.respond(o.waitRequest().id, Reply.Decision(false, message = "Pas ça")) }
        assertTrue(target.done.isEmpty())
        assertTrue(script.prompts[2].contains("Pas ça"))
    }

    @Test fun approvalIsVoidWhenScreenChanged() {
        val target = FakeTarget()
        val script = Script(plan, tap, finish, ok)
        run(script, target) { o ->
            val r = o.waitRequest()
            target.label = "Payer"
            o.respond(r.id, Reply.Decision(true))
        }
        assertTrue(target.done.isEmpty())
        assertTrue(script.prompts[2].contains("screen changed"))
    }

    @Test fun preapprovalStillAsksForSensitiveActions() {
        val target = FakeTarget().apply { label = "Payer 20 €" }
        run(Script(plan, tap, finish, ok), target, Autonomy.PREAPPROVED) { o ->
            val r = o.waitRequest()
            assertTrue(r.sensitive)
            o.respond(r.id, Reply.Decision(false))
        }
        assertTrue(target.done.isEmpty())
    }

    @Test fun successNeedsExistingEvidence() {
        val fake = ok.replace("obs-1", "obs-99")
        assertEquals(TaskState.SUCCEEDED, run(Script(plan, finish, fake, ok)).task.state)
        val o = run(Script(plan, finish, fake, fake, fake))
        assertEquals(TaskState.PAUSED, o.task.state)
        assertNull(o.task.result)
    }

    @Test fun unmetRequirementReplansThenFails() {
        val unmet = ok.replace("satisfied", "unmet")
        val script = Script(plan, finish, unmet, plan, finish, unmet)
        val o = run(script, limits = Limits(maxReplans = 1))
        assertEquals(TaskState.FAILED, o.task.state)
        assertEquals(0, script.left)
        assertTrue(script.prompts[3].contains("not met"))
    }

    @Test fun budgetStopsTheTask() {
        val wait = """wait {"seconds":1}"""
        val o = run(Script(plan, wait, wait, wait), limits = Limits(maxPredictions = 2))
        assertEquals(TaskState.FAILED, o.task.state)
        assertEquals(2, o.task.predictions)
    }

    @Test fun pauseWhileAwaitingApprovalThenResume() = runBlocking {
        val target = FakeTarget()
        val paused = run(Script(plan, tap), target) { o -> o.waitRequest(); o.pause() }
        assertEquals(TaskState.PAUSED, paused.task.state)
        assertNull(paused.task.request)
        assertTrue(target.done.isEmpty())
        val resumed = Orchestrator(paused.task, target, Script(finish, ok), Memory(), Limits())
        resumed.run()
        assertEquals(TaskState.SUCCEEDED, resumed.task.state)
    }

    @Test fun newInstructionReplacesThePlan() {
        val script = Script(plan, plan, finish, ok)
        lateinit var ref: Orchestrator
        val o = runBlocking {
            ref = Orchestrator(task(), FakeTarget(), script, Memory(), Limits())
            script.before = { if (it == 0) ref.instruct("En anglais") }
            async { ref.run() }.await(); ref
        }
        assertEquals(TaskState.SUCCEEDED, o.task.state)
        assertTrue(script.prompts[1].contains("En anglais"))
    }

    @Test fun questionIsAnswered() {
        val script = Script(plan, """ask_user {"question":"Lequel ?"}""", finish, ok)
        run(script) { o -> o.respond(o.waitRequest().id, Reply.Answer("Le bleu")) }
        assertTrue(script.prompts[2].contains("Le bleu"))
    }

    @Test fun repeatingTheSameActionFailsTheStep() {
        val w = """scroll {"direction":"down","reason":"r"}"""
        val o = run(Script(plan, w, w, w, w, w, w), autonomy = Autonomy.ASK_CHANGES, limits = Limits(maxReplans = 0))
        assertEquals(TaskState.FAILED, o.task.state)
        assertTrue(o.task.message.contains("rond"))
    }
}
