package org.timonier.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URI
import java.net.URL
import java.util.Base64
import kotlin.coroutines.coroutineContext
import kotlin.random.Random

/** The two routes of NOCA's quickstart: one model plans and assesses, one sees and acts. */
enum class Route { PLANNING, GENERAL }

data class Endpoint(val baseUrl: String, val apiKey: String, val planningModel: String, val generalModel: String) {
    fun model(route: Route) = if (route == Route.PLANNING) planningModel else generalModel
    val ready get() = baseUrl.isNotBlank() && planningModel.isNotBlank() && generalModel.isNotBlank()
}

class ModelError(message: String, val code: Int = 0) : Exception(message)

interface Llm {
    /** Returns exactly one tool call. [onRequest] runs before every request so that budgets count retries. */
    suspend fun call(route: Route, system: String, user: String, jpeg: ByteArray?, tools: List<Tool>, onRequest: () -> Unit): ToolCall
}

/** Chat Completions client for any OpenAI-compatible endpoint. */
class HttpLlm(
    private val endpoint: () -> Endpoint,
    private val retries: Int = 4,
    private val retryWindowMs: Long = 120_000,
    private val baseDelayMs: Long = 1_000,
) : Llm {

    override suspend fun call(route: Route, system: String, user: String, jpeg: ByteArray?, tools: List<Tool>, onRequest: () -> Unit): ToolCall {
        val e = endpoint()
        val content: Any = if (jpeg == null) user else JSONArray()
            .put(JSONObject().put("type", "text").put("text", user))
            .put(JSONObject().put("type", "image_url").put("image_url",
                JSONObject().put("url", "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(jpeg))))
        val body = JSONObject()
            .put("model", e.model(route))
            .put("messages", JSONArray()
                .put(JSONObject().put("role", "system").put("content", system))
                .put(JSONObject().put("role", "user").put("content", content)))
            .put("tools", JSONArray(tools.map {
                JSONObject().put("type", "function").put("function",
                    JSONObject().put("name", it.name).put("description", it.description).put("parameters", it.parameters))
            }))
            .put("tool_choice", "required")
            .put("max_tokens", 4096)

        val start = System.nanoTime()
        var attempt = 0
        while (true) {
            onRequest()
            val failure: ModelError
            var retryAfter: Long? = null
            try {
                val (code, text, after) = request("POST", apiBase(e.baseUrl) + "/chat/completions", e.apiKey, body.toString())
                if (code in 200..299) return parse(text)
                failure = ModelError(explain(code, text), code)
                retryAfter = after
                // Providers disagree on two parameters. Adapt once instead of failing.
                if (code == 400 || code == 422) {
                    if (body.has("max_tokens") && text.contains("max_completion_tokens")) {
                        body.remove("max_tokens"); body.put("max_completion_tokens", 4096); continue
                    }
                    if (body.optString("tool_choice") == "required" && text.contains("tool_choice")) {
                        body.put("tool_choice", "auto"); continue
                    }
                }
                if (code !in RETRYABLE) throw failure
            } catch (io: IOException) {
                coroutineContext.ensureActive()
                if (attempt >= retries) throw ModelError("Connexion au modèle impossible : ${io.message ?: io.javaClass.simpleName}")
                attempt++
                delay(backoff(attempt))
                continue
            }
            attempt++
            val pause = retryAfter ?: backoff(attempt)
            val elapsed = (System.nanoTime() - start) / 1_000_000
            if (attempt > retries || elapsed + pause > retryWindowMs) throw failure
            delay(pause)
        }
    }

    suspend fun models(): List<String> {
        val e = endpoint()
        val (code, text, _) = try {
            request("GET", apiBase(e.baseUrl) + "/models", e.apiKey, null)
        } catch (io: IOException) {
            throw ModelError("Connexion impossible : ${io.message ?: io.javaClass.simpleName}")
        }
        if (code !in 200..299) throw ModelError(explain(code, text), code)
        return runCatching { JSONObject(text).optJSONArray("data").objects().map { it.optString("id") }.filter { it.isNotBlank() }.sorted() }
            .getOrElse { throw ModelError("Réponse inattendue de l'adresse configurée.") }
    }

    private fun backoff(attempt: Int) = (baseDelayMs shl (attempt - 1)) + Random.nextLong(baseDelayMs / 2 + 1)

    @OptIn(kotlinx.coroutines.InternalCoroutinesApi::class)
    private suspend fun request(method: String, url: String, key: String, body: String?): Triple<Int, String, Long?> {
        val job = coroutineContext.job
        return withContext(Dispatchers.IO) {
            checkTransport(url)
            val c = URL(url).openConnection() as HttpURLConnection
            // Closing the socket is the only way to cut a blocking read short when the user presses Stop.
            val handle = job.invokeOnCompletion(onCancelling = true) { c.disconnect() }
            try {
                c.requestMethod = method
                c.instanceFollowRedirects = false // never forward the key to another host
                c.connectTimeout = 20_000
                c.readTimeout = 180_000
                c.setRequestProperty("Accept", "application/json")
                if (key.isNotBlank()) c.setRequestProperty("Authorization", "Bearer $key")
                if (body != null) {
                    c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.outputStream.use { it.write(body.toByteArray()) }
                }
                val code = c.responseCode
                val stream = if (code >= 400) c.errorStream else c.inputStream
                Triple(code, stream?.bufferedReader()?.use { it.readText() }.orEmpty(), c.getHeaderField("Retry-After")?.toLongOrNull()?.times(1000))
            } finally {
                handle.dispose()
                c.disconnect()
            }
        }
    }

    companion object {
        private val RETRYABLE = setOf(408, 409, 425, 429, 500, 502, 503, 504, 529)

        /** "https://host" and "https://host/v1" both work, as people paste either. */
        fun apiBase(raw: String): String {
            val base = raw.trim().trimEnd('/').removeSuffix("/chat/completions")
            return if (Regex("/v\\d+[a-z]*(/|$)").containsMatchIn(base)) base else "$base/v1"
        }

        /** Clear-text HTTP would expose the key and screenshots, so it is limited to the local network. */
        fun checkTransport(url: String) {
            val uri = runCatching { URI(url) }.getOrNull() ?: throw ModelError("Adresse du serveur invalide.")
            if (uri.scheme == "https" && uri.host != null) return
            if (uri.scheme != "http" || uri.host == null) throw ModelError("L'adresse du serveur doit commencer par https://")
            val address = runCatching { InetAddress.getByName(uri.host) }.getOrNull()
            if (address == null || !(address.isLoopbackAddress || address.isSiteLocalAddress))
                throw ModelError("Utilisez https:// : le http simple n'est accepté que sur votre réseau local.")
        }

        fun explain(code: Int, body: String): String {
            val detail = runCatching {
                val o = JSONObject(body)
                o.optJSONObject("error")?.optString("message") ?: o.optString("detail").ifBlank { o.optString("message") }
            }.getOrNull().orEmpty().take(200)
            val text = when (code) {
                401, 403 -> "Clé API refusée, ou sans accès à ce modèle."
                404 -> "Modèle ou adresse introuvable."
                402 -> "Crédit épuisé chez le fournisseur."
                413 -> "Requête trop volumineuse pour ce modèle."
                429 -> "Trop de requêtes : limite du fournisseur atteinte."
                in 500..599 -> "Le fournisseur est momentanément indisponible."
                else -> "Le fournisseur a refusé la requête."
            }
            return "$text (code $code${if (detail.isBlank()) "" else " : $detail"})"
        }

        fun parse(text: String): ToolCall {
            val message = runCatching { JSONObject(text).getJSONArray("choices").getJSONObject(0).getJSONObject("message") }
                .getOrElse { throw InvalidCall("The response was not a chat completion.") }
            val function = message.optJSONArray("tool_calls").objects().firstOrNull()?.optJSONObject("function")
                ?: throw InvalidCall("Answer with a tool call, not with text.")
            val raw = function.opt("arguments")
            val args = when (raw) {
                is JSONObject -> raw
                is String -> runCatching { JSONObject(raw.ifBlank { "{}" }) }.getOrElse { throw InvalidCall("Tool arguments were not valid JSON.") }
                else -> JSONObject()
            }
            return ToolCall(function.optString("name"), args)
        }
    }
}
