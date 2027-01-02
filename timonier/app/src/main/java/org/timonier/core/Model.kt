package org.timonier.core

import org.json.JSONArray
import org.json.JSONObject

/** Task lifecycle, following the states documented by NOCA's agent. */
enum class TaskState(val label: String) {
    PLANNING("Planification"),
    RUNNING("En cours"),
    AWAITING_INPUT("Attend votre réponse"),
    PAUSED("En pause"),
    INTERRUPTED("Interrompue"),
    SUCCEEDED("Réussie"),
    FAILED("Échouée"),
    STOPPED("Arrêtée");

    val isFinal get() = this == SUCCEEDED || this == FAILED || this == STOPPED
    val isActive get() = this == PLANNING || this == RUNNING || this == AWAITING_INPUT
    val canResume get() = this == PAUSED || this == INTERRUPTED
}

enum class TargetKind(val label: String) { BROWSER("Navigateur isolé"), PHONE("Ce téléphone") }

enum class Autonomy(val label: String, val detail: String) {
    ASK_ALL("Tout valider", "Chaque action attend votre accord."),
    ASK_CHANGES("Navigation libre", "Défiler, revenir ou ouvrir une app est libre. Toucher et écrire demandent votre accord."),
    PREAPPROVED("Autonome", "Seules les actions sensibles (payer, envoyer, supprimer, mot de passe…) demandent votre accord."),
}

enum class StepStatus { PENDING, RUNNING, SUCCEEDED, FAILED, DROPPED }

data class Step(
    val id: String,
    val title: String,
    val description: String,
    val status: StepStatus = StepStatus.PENDING,
    val summary: String = "",
    val facts: List<String> = emptyList(),
)

/** What the agent saw, kept as evidence. The screenshot is a file next to the task. */
data class Evidence(val id: String, val stepId: String, val context: String, val digest: String, val hasImage: Boolean)

enum class RequestKind { APPROVAL, QUESTION }

data class HumanRequest(val id: String, val kind: RequestKind, val text: String, val reason: String, val sensitive: Boolean)

data class Check(val requirement: String, val status: String, val evidence: List<String>, val explanation: String)

data class TaskResult(val answer: String, val checks: List<Check>)

data class Task(
    val id: String,
    val query: String,
    val target: TargetKind,
    val autonomy: Autonomy,
    val createdAt: Long,
    val state: TaskState = TaskState.PLANNING,
    val requirements: List<String> = emptyList(),
    val steps: List<Step> = emptyList(),
    val evidence: List<Evidence> = emptyList(),
    val updates: List<String> = emptyList(),
    val needsPlan: Boolean = true,
    val replans: Int = 0,
    val predictions: Int = 0,
    val modelRequests: Int = 0,
    val request: HumanRequest? = null,
    val result: TaskResult? = null,
    val message: String = "",
)

data class Event(val seq: Int, val time: Long, val kind: String, val text: String)

// --- JSON -------------------------------------------------------------------

fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else (0 until length()).map { optString(it) }
fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private inline fun <reified T : Enum<T>> JSONObject.enum(key: String, default: T): T =
    enumValues<T>().firstOrNull { it.name == optString(key) } ?: default

fun Task.toJson(): JSONObject = JSONObject()
    .put("id", id).put("query", query).put("target", target.name).put("autonomy", autonomy.name)
    .put("createdAt", createdAt).put("state", state.name)
    .put("requirements", JSONArray(requirements)).put("updates", JSONArray(updates))
    .put("needsPlan", needsPlan).put("replans", replans)
    .put("predictions", predictions).put("modelRequests", modelRequests).put("message", message)
    .put("steps", JSONArray(steps.map {
        JSONObject().put("id", it.id).put("title", it.title).put("description", it.description)
            .put("status", it.status.name).put("summary", it.summary).put("facts", JSONArray(it.facts))
    }))
    .put("evidence", JSONArray(evidence.map {
        JSONObject().put("id", it.id).put("stepId", it.stepId).put("context", it.context)
            .put("digest", it.digest).put("hasImage", it.hasImage)
    }))
    .put("request", request?.let {
        JSONObject().put("id", it.id).put("kind", it.kind.name).put("text", it.text)
            .put("reason", it.reason).put("sensitive", it.sensitive)
    })
    .put("result", result?.let { r ->
        JSONObject().put("answer", r.answer).put("checks", JSONArray(r.checks.map {
            JSONObject().put("requirement", it.requirement).put("status", it.status)
                .put("evidence", JSONArray(it.evidence)).put("explanation", it.explanation)
        }))
    })

fun taskFromJson(o: JSONObject) = Task(
    id = o.getString("id"),
    query = o.getString("query"),
    target = o.enum("target", TargetKind.BROWSER),
    autonomy = o.enum("autonomy", Autonomy.ASK_ALL),
    createdAt = o.optLong("createdAt"),
    state = o.enum("state", TaskState.INTERRUPTED),
    requirements = o.optJSONArray("requirements").strings(),
    updates = o.optJSONArray("updates").strings(),
    needsPlan = o.optBoolean("needsPlan", true),
    replans = o.optInt("replans"),
    predictions = o.optInt("predictions"),
    modelRequests = o.optInt("modelRequests"),
    message = o.optString("message"),
    steps = o.optJSONArray("steps").objects().map {
        Step(it.getString("id"), it.optString("title"), it.optString("description"),
            it.enum("status", StepStatus.PENDING), it.optString("summary"), it.optJSONArray("facts").strings())
    },
    evidence = o.optJSONArray("evidence").objects().map {
        Evidence(it.getString("id"), it.optString("stepId"), it.optString("context"), it.optString("digest"), it.optBoolean("hasImage"))
    },
    request = o.optJSONObject("request")?.let {
        HumanRequest(it.getString("id"), it.enum("kind", RequestKind.QUESTION), it.optString("text"), it.optString("reason"), it.optBoolean("sensitive"))
    },
    result = o.optJSONObject("result")?.let { r ->
        TaskResult(r.optString("answer"), r.optJSONArray("checks").objects().map {
            Check(it.optString("requirement"), it.optString("status"), it.optJSONArray("evidence").strings(), it.optString("explanation"))
        })
    },
)
