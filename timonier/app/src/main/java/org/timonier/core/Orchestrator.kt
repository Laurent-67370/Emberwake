package org.timonier.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONObject

data class Limits(val maxPredictions: Int = 80, val maxReplans: Int = 3)

/** Where the orchestrator writes its progress. */
interface Journal {
    fun save(task: Task)
    fun event(taskId: String, kind: String, text: String)
    fun image(taskId: String, evidenceId: String, jpeg: ByteArray)
    /** Short-lived progress shown to the user. Not stored. */
    fun activity(text: String)
}

sealed interface Reply {
    data class Decision(val approved: Boolean, val rest: Boolean = false, val message: String = "") : Reply
    data class Answer(val text: String) : Reply
    data object Pause : Reply
}

/**
 * Runs one task: plan, execute step by step, assess. Models propose and report. Only this class
 * changes the task's state, and a task succeeds only when every requirement cites real evidence.
 */
class Orchestrator(
    initial: Task,
    private val target: Target,
    private val llm: Llm,
    private val journal: Journal,
    private val limits: Limits,
) {
    private class PauseSignal(message: String) : Exception(message)
    private class TaskFailure(message: String) : Exception(message)
    private class StepFailure(message: String) : Exception(message)

    private val lock = Any()

    @Volatile
    var task: Task = initial
        private set

    @Volatile private var pauseRequested = false
    private var pending: CompletableDeferred<Reply>? = null

    private fun update(change: (Task) -> Task) = synchronized(lock) {
        task = change(task)
        journal.save(task)
    }

    private fun event(kind: String, text: String) = journal.event(task.id, kind, text)

    // --- Controls, called from the UI ------------------------------------------------------

    /** Takes effect at the next safe point: never between an approval and its action. */
    fun pause() {
        pauseRequested = true
        synchronized(lock) { pending }?.complete(Reply.Pause)
    }

    /** A late or mismatched reply is ignored, so an old button can never authorise a new action. */
    fun respond(requestId: String, reply: Reply): Boolean = synchronized(lock) {
        val request = task.request ?: return false
        if (request.id != requestId) return false
        val fits = when (reply) {
            is Reply.Decision -> request.kind == RequestKind.APPROVAL
            is Reply.Answer -> request.kind == RequestKind.QUESTION
            Reply.Pause -> true
        }
        fits && pending?.complete(reply) == true
    }

    /** New instructions replace the plan at the next safe point. Finished steps are kept. */
    fun instruct(text: String) {
        update { it.copy(updates = it.updates + text, needsPlan = true) }
        event("user", text)
    }

    /** Called after the run was cancelled. */
    fun markStopped() {
        if (task.state.isFinal) return
        update { it.copy(state = TaskState.STOPPED, request = null, message = "Arrêtée par vous.", steps = settle(it.steps)) }
        event("state", "Tâche arrêtée")
    }

    private fun settle(steps: List<Step>) = steps.map { if (it.status == StepStatus.RUNNING) it.copy(status = StepStatus.PENDING) else it }

    // --- Main loop -------------------------------------------------------------------------

    suspend fun run() {
        try {
            update { it.copy(state = if (it.needsPlan) TaskState.PLANNING else TaskState.RUNNING, message = "") }
            event("state", "Exécution démarrée")
            target.begin()
            while (true) {
                checkpoint()
                if (task.needsPlan) plan()
                val step = task.steps.firstOrNull { it.status == StepStatus.PENDING }
                if (step != null) execute(step) else if (assess()) return
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: PauseSignal) {
            parkPaused(e.message.orEmpty())
        } catch (e: TargetUnavailable) {
            parkPaused(e.message.orEmpty())
        } catch (e: ModelError) {
            // The work done so far is intact, so a provider problem pauses instead of failing.
            parkPaused(e.message.orEmpty())
        } catch (e: TaskFailure) {
            fail(e.message.orEmpty())
        } catch (e: Exception) {
            fail("Erreur inattendue : ${e.message ?: e.javaClass.simpleName}")
        } finally {
            journal.activity("")
        }
    }

    private fun parkPaused(message: String) {
        update { it.copy(state = TaskState.PAUSED, request = null, message = message, steps = settle(it.steps)) }
        event("state", "En pause. $message".trim())
    }

    private fun fail(message: String) {
        update { it.copy(state = TaskState.FAILED, request = null, message = message, steps = settle(it.steps)) }
        event("state", "Échec : $message")
    }

    private fun checkpoint() {
        if (pauseRequested) throw PauseSignal("Mise en pause par vous.")
    }

    /** Calls a model and validates its answer, sending the error back for correction up to twice. */
    private suspend fun <T> ask(route: Route, system: String, user: String, jpeg: ByteArray?, tools: List<Tool>, read: (ToolCall) -> T): T {
        var correction = ""
        repeat(3) {
            checkpoint()
            try {
                val call = llm.call(route, system, user + correction, jpeg, tools) {
                    update { t -> t.copy(modelRequests = t.modelRequests + 1) }
                }
                return read(call)
            } catch (e: InvalidCall) {
                event("correction", e.message.orEmpty())
                correction = "\n\nYour previous answer was rejected: ${e.message} Correct it."
            }
        }
        throw ModelError("Le modèle n'a pas donné de réponse exploitable après trois essais. Essayez un autre modèle.")
    }

    // --- Planning --------------------------------------------------------------------------

    private suspend fun plan() {
        update { it.copy(state = TaskState.PLANNING) }
        journal.activity("Préparation du plan…")
        // Updates that arrive while the planner is thinking must trigger another plan.
        val seenUpdates = task.updates.size
        val (requirements, steps) = ask(Route.PLANNING, Prompts.planner(task.target), Prompts.planRequest(task), null, listOf(Tools.submitPlan)) { call ->
            if (call.name != "submit_plan") throw InvalidCall("Use submit_plan.")
            val req = call.args.optJSONArray("requirements").strings().filter { it.isNotBlank() }
            val raw = call.args.optJSONArray("steps").objects()
            if (req.isEmpty()) throw InvalidCall("requirements is empty.")
            if (raw.isEmpty() || raw.size > 15) throw InvalidCall("Give between 1 and 15 steps.")
            req to raw.map { s ->
                val title = s.optString("title")
                val description = s.optString("description").ifBlank { title }
                if (description.isBlank()) throw InvalidCall("A step has no description.")
                title.ifBlank { description.take(60) } to description
            }
        }
        update { t ->
            val kept = t.steps.map { if (it.status == StepStatus.PENDING) it.copy(status = StepStatus.DROPPED) else it }
            t.copy(
                state = TaskState.RUNNING,
                requirements = requirements,
                steps = kept + steps.mapIndexed { i, (title, description) -> Step("s${kept.size + i + 1}", title, description) },
                needsPlan = t.updates.size != seenUpdates,
            )
        }
        event("plan", steps.joinToString("\n") { "• ${it.first}" })
    }

    private fun replan(cause: String) {
        if (task.replans >= limits.maxReplans) throw TaskFailure("$cause Le nombre maximal de nouveaux plans est atteint.")
        update { it.copy(needsPlan = true, replans = it.replans + 1) }
        event("replan", cause)
    }

    // --- Execution -------------------------------------------------------------------------

    private suspend fun execute(step: Step) {
        setStep(step.id) { it.copy(status = StepStatus.RUNNING) }
        event("step", step.title)
        val history = ArrayDeque<String>()
        fun remember(line: String) { history.addLast(line); if (history.size > 30) history.removeFirst() }
        var invalid = 0
        var lastKey = ""
        var repeats = 0
        try {
            while (true) {
                checkpoint()
                if (task.needsPlan) { // the user changed the request
                    setStep(step.id) { it.copy(status = StepStatus.DROPPED) }
                    return
                }
                if (task.predictions >= limits.maxPredictions) throw TaskFailure("Limite de ${limits.maxPredictions} décisions atteinte sans terminer. Vous pouvez l'augmenter dans les réglages.")
                journal.activity("Observation de l'écran…")
                val seen = target.observe()
                val evidence = record(step, seen)
                journal.activity("Réflexion…")
                update { it.copy(predictions = it.predictions + 1) }
                val stuck = if (repeats >= 2) "\nYou repeated the same action ${repeats + 1} times and the screen did not change. Do something different or finish the step as failed." else ""
                val call = llmStep(step, seen, evidence, history.joinToString("\n") + stuck)

                if (call.name == "finish_step") {
                    val status = call.args.optString("status")
                    val summary = call.args.optString("summary")
                    if (status !in setOf("succeeded", "failed") || summary.isBlank()) {
                        if (++invalid > 3) throw StepFailure("Réponses invalides du modèle.")
                        remember("finish_step was rejected: status and summary are required.")
                        continue
                    }
                    if (status == "failed") throw StepFailure(summary)
                    setStep(step.id) { it.copy(status = StepStatus.SUCCEEDED, summary = summary, facts = call.args.optJSONArray("facts").strings()) }
                    event("step_done", summary)
                    return
                }
                if (call.name == "ask_user") {
                    val question = call.args.optString("question").ifBlank { "Pouvez-vous préciser votre demande ?" }
                    val answer = request(RequestKind.QUESTION, question, "", false) as Reply.Answer
                    event("user", answer.text)
                    remember("You asked: $question\nThe user answered: ${answer.text}")
                    continue
                }

                val action = try {
                    Tools.parse(call, seen, task.target).also { invalid = 0 }
                } catch (e: InvalidCall) {
                    event("correction", e.message.orEmpty())
                    if (++invalid > 3) throw StepFailure("Actions invalides répétées du modèle.")
                    remember("${call.name} was rejected before running: ${e.message}")
                    continue
                }
                val key = listOf(action.name, action.element, action.x, action.y, action.text, seen.context, seen.digest().hashCode()).toString()
                repeats = if (key == lastKey && action.name != "wait") repeats + 1 else 0
                lastKey = key
                if (repeats >= 5) throw StepFailure("L'agent tournait en rond sur la même action.")
                remember(act(action, seen))
            }
        } catch (e: StepFailure) {
            val why = e.message.orEmpty()
            setStep(step.id) { it.copy(status = StepStatus.FAILED, summary = why) }
            event("step_failed", why)
            replan("Étape « ${step.title} » échouée : $why")
        }
    }

    private suspend fun llmStep(step: Step, seen: Observation, evidence: String, history: String): ToolCall {
        val tools = Tools.executor(task.target)
        return ask(Route.GENERAL, Prompts.executor(task.target), Prompts.stepRequest(task, step, seen, evidence, history), seen.jpeg, tools) { it }
    }

    /** Runs one proposed action behind the approval gate and returns the line kept in history. */
    private suspend fun act(action: Action, seen: Observation): String {
        val text = Policy.describe(action, seen)
        val model = "${action.name} (${text})"
        val verdict = Policy.decide(action, seen, task.autonomy)
        if (verdict != Policy.Verdict.ALLOW) {
            val why = Policy.sensitive(action, seen)
            val reply = request(RequestKind.APPROVAL, text, action.reason, why != null) as Reply.Decision
            if (!reply.approved) {
                event("denied", text)
                return "$model was denied by the user." + if (reply.message.isBlank()) " Do not try it again." else " They said: ${reply.message}"
            }
            event("approved", text)
            if (reply.rest) update { it.copy(autonomy = Autonomy.PREAPPROVED) }
            // The person may have taken a while. Act only if the screen is still the one they approved.
            if (!Policy.stillValid(action, seen, target.observe(withImage = false))) {
                event("stale", "L'écran a changé, action annulée : $text")
                return "$model was cancelled because the screen changed. Look again."
            }
        }
        checkpoint()
        journal.activity(text)
        val outcome = target.perform(action, seen)
        event("action", text)
        return "$model: $outcome"
    }

    private suspend fun request(kind: RequestKind, text: String, reason: String, sensitive: Boolean): Reply {
        val answer = CompletableDeferred<Reply>()
        val request = HumanRequest(java.util.UUID.randomUUID().toString(), kind, text, reason, sensitive)
        synchronized(lock) { pending = answer }
        update { it.copy(state = TaskState.AWAITING_INPUT, request = request) }
        event(if (kind == RequestKind.APPROVAL) "approval" else "question", text)
        journal.activity("")
        try {
            checkpoint()
            val reply = answer.await()
            if (reply == Reply.Pause) throw PauseSignal("Mise en pause par vous.")
            update { it.copy(state = TaskState.RUNNING, request = null) }
            return reply
        } finally {
            synchronized(lock) { pending = null }
        }
    }

    private fun record(step: Step, seen: Observation): String {
        val id = "obs-${task.evidence.size + 1}"
        seen.jpeg?.let { journal.image(task.id, id, it) }
        update { it.copy(evidence = it.evidence + Evidence(id, step.id, seen.context, seen.digest().take(3000), seen.jpeg != null)) }
        return id
    }

    private fun setStep(id: String, change: (Step) -> Step) = update { t -> t.copy(steps = t.steps.map { if (it.id == id) change(it) else it }) }

    // --- Assessment ------------------------------------------------------------------------

    /** Returns true when the task is finished. */
    private suspend fun assess(): Boolean {
        journal.activity("Vérification du résultat…")
        val known = task.evidence.map { it.id }.toSet()
        val updates = task.updates.size
        val result = ask(Route.PLANNING, Prompts.assessor, Prompts.assessRequest(task), null, listOf(Tools.submitAssessment)) { call ->
            if (call.name != "submit_assessment") throw InvalidCall("Use submit_assessment.")
            readAssessment(call.args, known)
        }
        checkpoint()
        if (task.updates.size != updates) return false // the request changed meanwhile
        val open = result.checks.filter { it.status != "satisfied" }
        if (open.isEmpty()) {
            update { it.copy(state = TaskState.SUCCEEDED, result = result, message = "") }
            event("result", result.answer)
            return true
        }
        update { it.copy(result = result) }
        replan("Exigences non vérifiées : " + open.joinToString(" ; ") { "${it.requirement} (${it.explanation})" })
        return false
    }

    private fun readAssessment(args: JSONObject, known: Set<String>): TaskResult {
        val answer = args.optString("answer")
        if (answer.isBlank()) throw InvalidCall("answer is empty.")
        val byNumber = args.optJSONArray("checks").objects().associateBy { it.optInt("requirement") }
        val checks = task.requirements.mapIndexed { i, requirement ->
            val c = byNumber[i + 1] ?: throw InvalidCall("Requirement ${i + 1} is not covered.")
            val status = c.optString("status")
            if (status !in setOf("satisfied", "unmet", "unknown")) throw InvalidCall("Requirement ${i + 1} has an invalid status.")
            val cited = c.optJSONArray("evidence").strings()
            (cited - known).firstOrNull()?.let { throw InvalidCall("Observation $it does not exist.") }
            if (status == "satisfied" && cited.isEmpty()) throw InvalidCall("Requirement ${i + 1} is marked satisfied without evidence.")
            Check(requirement, status, cited, c.optString("explanation"))
        }
        return TaskResult(answer, checks)
    }
}
