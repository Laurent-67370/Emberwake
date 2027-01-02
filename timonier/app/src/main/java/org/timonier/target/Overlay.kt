package org.timonier.target

import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import org.timonier.AgentService
import org.timonier.MainActivity
import org.timonier.Runtime
import org.timonier.core.Reply
import org.timonier.core.RequestKind
import org.timonier.core.StepStatus
import org.timonier.core.Task
import org.timonier.core.TaskState

/**
 * Progress, stop button and approvals drawn over other apps during a phone task. It is taken down
 * for every capture and gesture, so the agent can neither see it nor press its buttons.
 */
class Overlay(private val service: PhoneService, private val runtime: Runtime) {
    private val windows = service.getSystemService(WindowManager::class.java)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val density = service.resources.displayMetrics.density
    private var view: View? = null
    private var shown = ""
    private var watching: Job? = null
    private var suppressed = false
    /** An update that came while the overlay had to stay hidden. */
    private var late: (() -> Unit)? = null

    fun attach(taskId: String) {
        watching?.cancel()
        watching = scope.launch {
            combine(runtime.tasks, runtime.activity, runtime.waitingToLeave) { tasks, activity, inApp -> Triple(tasks.firstOrNull { it.id == taskId }, activity, inApp) }
                .collect { (task, activity, inApp) ->
                    when {
                        task == null || inApp || task.state == TaskState.STOPPED -> remove()
                        else -> render(task, activity)
                    }
                    if (task == null || !task.state.isActive) {
                        if (task?.state != TaskState.STOPPED) delay(12_000)
                        remove()
                        watching?.cancel()
                    }
                }
        }
    }

    fun remove() {
        late = null
        view?.let { runCatching { windows.removeViewImmediate(it) } }
        view = null
        shown = ""
    }

    /** Runs [block] with the overlay out of the way. Call on the main thread. */
    suspend fun <T> hidden(block: suspend () -> T): T {
        suppressed = true
        view?.visibility = View.GONE
        view?.updateFlags(touchable = false)
        delay(90) // a few frames, so that the compositor has dropped it
        try { return block() } finally {
            suppressed = false
            val next = late
            late = null
            if (next != null) next() else view?.let { it.visibility = View.VISIBLE; it.updateFlags(touchable = true) }
        }
    }

    private fun View.updateFlags(touchable: Boolean) {
        val p = layoutParams as? LayoutParams ?: return
        p.flags = if (touchable) p.flags and LayoutParams.FLAG_NOT_TOUCHABLE.inv() else p.flags or LayoutParams.FLAG_NOT_TOUCHABLE
        runCatching { windows.updateViewLayout(this, p) }
    }

    private fun dp(v: Int) = (v * density).toInt()

    private fun render(task: Task, activity: String) {
        if (suppressed) { late = { render(task, activity) }; return }
        val request = task.request
        val key = listOf(task.state, request?.id, task.steps.count { it.status == StepStatus.SUCCEEDED }, activity).toString()
        if (key == shown && view != null) { view?.visibility = View.VISIBLE; view?.updateFlags(touchable = true); return }
        remove()
        shown = key
        val box = LinearLayout(service).apply {
            background = GradientDrawable().apply { cornerRadius = dp(if (request != null) 24 else 20).toFloat(); setColor(INK); setStroke(dp(1), Color.argb(70, 255, 255, 255)) }
            elevation = dp(8).toFloat()
        }
        if (request != null) card(box, task) else pill(box, task, activity)
        val params = LayoutParams(
            if (request != null) minOf(service.resources.displayMetrics.widthPixels - dp(24), dp(520)) else LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT,
            LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            LayoutParams.FLAG_NOT_FOCUSABLE or LayoutParams.FLAG_NOT_TOUCH_MODAL or LayoutParams.FLAG_KEEP_SCREEN_ON, PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = if (request != null) Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL else Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = dp(if (request != null) 12 else 6)
        }
        view = box
        runCatching { windows.addView(box, params) }.onFailure { view = null }
    }

    private fun text(value: String, size: Float, color: Int = PAPER, bold: Boolean = false, lines: Int = 1) = TextView(service).apply {
        text = value; textSize = size; setTextColor(color); maxLines = lines; ellipsize = android.text.TextUtils.TruncateAt.END
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun button(label: String, fill: Int, color: Int, run: () -> Unit) = Button(service).apply {
        text = label; isAllCaps = false; textSize = 15f; setTextColor(color); stateListAnimator = null
        minHeight = dp(48); minimumHeight = dp(48); minWidth = 0; minimumWidth = 0
        setPadding(dp(14), 0, dp(14), 0)
        background = GradientDrawable().apply { cornerRadius = dp(24).toFloat(); setColor(fill) }
        filterTouchesWhenObscured = true // another app drawing on top cannot steal an approval
        setOnClickListener { run() }
    }

    private fun open() = service.startActivity(Intent(service, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(AgentService.SHOW_CURRENT, true))

    private fun pill(box: LinearLayout, task: Task, activity: String) {
        box.gravity = Gravity.CENTER_VERTICAL
        box.setPadding(dp(16), dp(2), dp(4), dp(2))
        val live = task.steps.filter { it.status != StepStatus.DROPPED && it.status != StepStatus.FAILED }
        val label = when {
            !task.state.isActive -> "Tâche ${task.state.label.lowercase()}"
            task.state == TaskState.RUNNING && live.isNotEmpty() -> "Étape ${(live.count { it.status == StepStatus.SUCCEEDED } + 1).coerceAtMost(live.size)}/${live.size} · $activity"
            else -> activity.ifBlank { task.state.label }
        }
        box.addView(text(label, 13f).apply { maxWidth = dp(210) })
        val end = if (task.state.isActive) button("Arrêter", Color.TRANSPARENT, AMBER) { runtime.stop(task.id) }
            else button("Voir", Color.TRANSPARENT, AMBER) { remove(); open() }
        box.addView(end)
    }

    private fun card(box: LinearLayout, task: Task) {
        val request = task.request!!
        box.orientation = LinearLayout.VERTICAL
        box.setPadding(dp(20), dp(18), dp(20), dp(16))
        val title = when { request.kind == RequestKind.QUESTION -> "Timonier a une question"; request.sensitive -> "Action sensible"; else -> "Autoriser cette action ?" }
        box.addView(text(title, 13f, if (request.sensitive) CORAL else AMBER, bold = true))
        box.addView(text(request.text, 17f, bold = true, lines = 6).apply { setPadding(0, dp(4), 0, dp(4)) })
        if (request.reason.isNotBlank()) box.addView(text(request.reason, 14f, MUTED, lines = 3))
        val row = LinearLayout(service).apply { gravity = Gravity.END; setPadding(0, dp(12), 0, 0) }
        fun add(b: Button) = row.addView(b, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        fun decide(ok: Boolean, rest: Boolean = false) = runtime.respond(task.id, request.id, Reply.Decision(ok, rest))
        add(button("Arrêter", Color.TRANSPARENT, MUTED) { runtime.stop(task.id) })
        if (request.kind == RequestKind.QUESTION) add(button("Répondre", AMBER, INK) { open() })
        else {
            add(button("Refuser", Color.argb(40, 255, 255, 255), PAPER) { decide(false) })
            add(button("Autoriser", AMBER, INK) { decide(true) })
        }
        box.addView(row)
        if (request.kind == RequestKind.APPROVAL && !request.sensitive) box.addView(button("Autoriser aussi la suite", Color.TRANSPARENT, MUTED) { decide(true, rest = true) })
    }

    private companion object {
        val INK = Color.rgb(16, 26, 43)
        val PAPER = Color.rgb(244, 239, 230)
        val AMBER = Color.rgb(255, 180, 84)
        val CORAL = Color.rgb(255, 138, 118)
        val MUTED = Color.rgb(170, 180, 196)
    }
}
