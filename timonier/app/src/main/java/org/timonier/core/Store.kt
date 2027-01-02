package org.timonier.core

import org.json.JSONObject
import java.io.File

/**
 * One folder per task: task.json (replaced atomically), events.jsonl (append only) and the
 * screenshots the agent saw. A crash can therefore only lose the work in flight.
 */
class Store(private val root: File) {
    init { root.mkdirs() }

    private fun dir(id: String) = File(root, id)

    @Synchronized
    fun save(task: Task) {
        val dir = dir(task.id).apply { mkdirs() }
        val tmp = File(dir, "task.json.tmp")
        tmp.writeText(task.toJson().toString())
        check(tmp.renameTo(File(dir, "task.json"))) { "Enregistrement impossible" }
    }

    /** Every readable task, newest first. Work cut off by a crash comes back as interrupted. */
    @Synchronized
    fun loadAll(): List<Task> = root.listFiles().orEmpty().mapNotNull { dir ->
        runCatching { taskFromJson(JSONObject(File(dir, "task.json").readText())) }.getOrNull()
    }.map { task ->
        if (!task.state.isActive) task
        else task.copy(
            state = TaskState.INTERRUPTED,
            request = null,
            // A crash leaves the target in an unknown state, so pre-approval no longer applies.
            autonomy = if (task.autonomy == Autonomy.PREAPPROVED) Autonomy.ASK_CHANGES else task.autonomy,
            steps = task.steps.map { if (it.status == StepStatus.RUNNING) it.copy(status = StepStatus.PENDING) else it },
            message = "L'application s'est arrêtée pendant la tâche. Vérifiez l'écran cible avant de reprendre.",
        ).also(::save)
    }.sortedByDescending { it.createdAt }

    @Synchronized
    fun append(taskId: String, event: Event) {
        File(dir(taskId).apply { mkdirs() }, "events.jsonl").appendText(
            JSONObject().put("seq", event.seq).put("time", event.time).put("kind", event.kind).put("text", event.text).toString() + "\n"
        )
    }

    @Synchronized
    fun events(taskId: String): List<Event> {
        val file = File(dir(taskId), "events.jsonl")
        if (!file.exists()) return emptyList()
        return file.readLines().mapNotNull { line ->
            runCatching { JSONObject(line).let { Event(it.getInt("seq"), it.getLong("time"), it.getString("kind"), it.getString("text")) } }.getOrNull()
        }
    }

    fun image(taskId: String, evidenceId: String) = File(dir(taskId), "$evidenceId.jpg")

    fun saveImage(taskId: String, evidenceId: String, jpeg: ByteArray) {
        dir(taskId).mkdirs()
        image(taskId, evidenceId).writeBytes(jpeg)
    }

    @Synchronized
    fun delete(taskId: String) { dir(taskId).deleteRecursively() }
}
