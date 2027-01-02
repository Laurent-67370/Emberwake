package org.timonier

import android.app.Activity
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.timonier.core.*
import org.timonier.core.Target
import org.timonier.data.Settings
import org.timonier.target.BrowserTarget
import org.timonier.target.PhoneService
import org.timonier.target.PhoneTarget
import java.io.File
import java.util.UUID

/** Owns the tasks and the single run allowed at a time: there is one screen to share. */
class Runtime(private val app: App, private val settings: Settings) : Journal {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    val store = Store(File(app.filesDir, "tasks"))
    val llm = HttpLlm({ settings.config.value.endpoint })

    private val _tasks = MutableStateFlow(store.loadAll())
    val tasks = _tasks.asStateFlow()
    private val _activity = MutableStateFlow("")
    val activity = _activity.asStateFlow()
    private val _running = MutableStateFlow<String?>(null)
    /** Id of the task being run, if any. */
    val running = _running.asStateFlow()
    private val _events = MutableStateFlow<Pair<String, List<Event>>>("" to emptyList())
    /** Events of the task on display. */
    val events = _events.asStateFlow()
    private val _waitingForUser = MutableStateFlow(false)
    /** True when a phone task cannot go on because this app is in front. */
    val waitingToLeave = _waitingForUser.asStateFlow()

    private var orchestrator: Orchestrator? = null
    private var job: Job? = null
    var browser: BrowserTarget? = null

    // --- Journal -----------------------------------------------------------------------------

    override fun save(task: Task) {
        store.save(task)
        _tasks.update { list -> if (list.any { it.id == task.id }) list.map { if (it.id == task.id) task else it } else listOf(task) + list }
    }

    @Synchronized
    override fun event(taskId: String, kind: String, text: String) {
        val known = if (_events.value.first == taskId) _events.value.second else store.events(taskId)
        val event = Event((known.lastOrNull()?.seq ?: 0) + 1, System.currentTimeMillis(), kind, text)
        store.append(taskId, event)
        _events.value = taskId to known + event
    }

    override fun image(taskId: String, evidenceId: String, jpeg: ByteArray) = store.saveImage(taskId, evidenceId, jpeg)
    override fun activity(text: String) { _activity.value = text }

    @Synchronized
    fun show(taskId: String) { if (_events.value.first != taskId) _events.value = taskId to store.events(taskId) }

    // --- Commands ----------------------------------------------------------------------------

    /** Why a task cannot start now, or null. */
    fun obstacle(target: TargetKind): String? = when {
        !settings.config.value.endpoint.ready -> "Configurez d'abord un modèle dans les réglages."
        _running.value != null -> "Une tâche est déjà en cours. Arrêtez-la ou attendez la fin."
        target == TargetKind.PHONE && PhoneService.connected.value == null -> "Activez d'abord l'accès à l'écran."
        else -> null
    }

    fun start(query: String, target: TargetKind, autonomy: Autonomy, activity: Activity): String {
        val task = Task(UUID.randomUUID().toString().take(8), query.trim(), target, autonomy, System.currentTimeMillis())
        save(task)
        event(task.id, "user", task.query)
        launch(task, activity)
        return task.id
    }

    fun resume(id: String, activity: Activity) {
        val task = find(id) ?: return
        if (task.state.canResume && obstacle(task.target) == null) launch(task, activity)
    }

    private fun launch(task: Task, activity: Activity) {
        val target: Target = when (task.target) {
            TargetKind.PHONE -> PhoneTarget { _waitingForUser.value = it }
            TargetKind.BROWSER -> browser ?: return
        }
        val run = Orchestrator(task, target, llm, this, Limits(settings.config.value.maxPredictions))
        orchestrator = run
        _running.value = task.id
        app.startForegroundService(Intent(app, AgentService::class.java))
        if (task.target == TargetKind.PHONE) {
            PhoneService.connected.value?.overlay?.attach(task.id)
            activity.moveTaskToBack(true)
        }
        job = scope.launch(Dispatchers.Default) { run.run() }.also { j ->
            j.invokeOnCompletion {
                scope.launch {
                    if (j.isCancelled) run.markStopped()
                    _activity.value = ""
                    _waitingForUser.value = false
                    _running.value = null
                    orchestrator = null
                }
            }
        }
    }

    fun find(id: String) = _tasks.value.firstOrNull { it.id == id }
    private fun active(id: String) = orchestrator?.takeIf { it.task.id == id }

    fun pause(id: String) { active(id)?.pause() }

    fun stop(id: String) {
        if (active(id) != null) { job?.cancel(); return }
        val task = find(id) ?: return
        if (!task.state.isFinal) { save(task.copy(state = TaskState.STOPPED, request = null, message = "Arrêtée par vous.")); event(id, "state", "Tâche arrêtée") }
    }

    fun respond(taskId: String, requestId: String, reply: Reply) = active(taskId)?.respond(requestId, reply) ?: false

    fun instruct(id: String, text: String) {
        active(id)?.let { it.instruct(text); return }
        val task = find(id) ?: return
        if (task.state.canResume) { save(task.copy(updates = task.updates + text, needsPlan = true)); event(id, "user", text) }
    }

    fun delete(id: String) {
        if (active(id) != null) return
        store.delete(id)
        _tasks.update { list -> list.filter { it.id != id } }
    }
}
