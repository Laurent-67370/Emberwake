package org.timonier.target

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.net.Uri
import android.os.Bundle
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.timonier.App
import org.timonier.core.*
import org.timonier.core.Target
import java.text.Normalizer

/** Sees and operates the phone. It reads nothing unless a task is running. */
class PhoneService : AccessibilityService() {
    val overlay by lazy { Overlay(this, (application as App).runtime) }

    override fun onServiceConnected() { current.value = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onUnbind(intent: Intent?): Boolean { current.value = null; overlay.remove(); return false }
    override fun onDestroy() { current.value = null; super.onDestroy() }

    companion object {
        private val current = MutableStateFlow<PhoneService?>(null)
        val connected = current.asStateFlow()
    }
}

class PhoneTarget(private val waiting: (Boolean) -> Unit) : Target {
    override val kind = TargetKind.PHONE
    private var lastShot = 0L

    private fun service() = PhoneService.connected.value
        ?: throw TargetUnavailable("L'accès à l'écran est désactivé. Activez Timonier dans les réglages d'accessibilité, puis reprenez.")

    private fun checkUnlocked(s: PhoneService) {
        if (s.getSystemService(KeyguardManager::class.java).isKeyguardLocked) throw TargetUnavailable("Le téléphone est verrouillé. Déverrouillez-le, puis reprenez.")
    }

    /** The window the person is looking at: the active app or dialog, or the open notification shade. */
    private fun window(s: PhoneService): AccessibilityNodeInfo? {
        val screen = s.resources.displayMetrics.heightPixels
        val windows = s.windows.sortedByDescending { it.layer }
        val shade = windows.firstOrNull { w ->
            val r = Rect().also(w::getBoundsInScreen)
            w.type == AccessibilityWindowInfo.TYPE_SYSTEM && r.height() > screen / 2
        }
        return (shade ?: windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.isActive }
            ?: windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION })?.root ?: s.rootInActiveWindow
    }

    /** The agent never looks at or touches this app, where its own approvals and limits live. */
    private suspend fun awaitOtherApp(s: PhoneService) {
        try {
            while (window(s)?.packageName == s.packageName) { waiting(true); delay(400) }
        } finally { waiting(false) }
    }

    override suspend fun observe(withImage: Boolean): Observation = withContext(Dispatchers.Main) {
        val s = service()
        checkUnlocked(s)
        if (withImage) delay(700) // let animations end
        awaitOtherApp(s)
        val metrics = s.getSystemService(android.view.WindowManager::class.java).currentWindowMetrics.bounds
        var note = ""
        val image = if (withImage) s.overlay.hidden { capture(s) }.also { if (it == null) note = "This app forbids screenshots." } else null
        val root = window(s)
        if (root?.packageName == s.packageName) return@withContext observe(withImage)
        val found = ArrayList<UiElement>()
        root?.let { collect(it, metrics, found, 0) }
        val app = root?.packageName?.toString().orEmpty()
        val name = runCatching { s.packageManager.getApplicationLabel(s.packageManager.getApplicationInfo(app, 0)).toString() }.getOrDefault(app)
        if (s.windows.any { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }) note = "$note The keyboard is open.".trim()
        Observation("$name ($app)", metrics.width(), metrics.height(), found, image, note)
    }

    private fun collect(n: AccessibilityNodeInfo, screen: Rect, out: MutableList<UiElement>, depth: Int) {
        if (!n.isVisibleToUser || depth > 60 || out.size >= 150) return
        val r = Rect().also(n::getBoundsInScreen)
        val visible = r.intersect(screen) && r.width() > 2 && r.height() > 2
        val interactive = n.isClickable || n.isEditable || n.isCheckable || n.isLongClickable
        val own = ownText(n)
        if (visible && (interactive || own.isNotBlank())) {
            val label = if (own.isNotBlank()) own else insideText(n, 0)
            val state = buildList {
                if (n.isCheckable) add(if (n.isChecked) "checked" else "unchecked")
                if (n.isSelected) add("selected")
                if (!n.isEnabled) add("disabled")
                if (n.isEditable && !n.isPassword && !n.isShowingHintText && !n.text.isNullOrEmpty()) add("contains \"${n.text.take(200)}\"")
            }.joinToString(" ")
            out += UiElement(out.size + 1, role(n), label.replace(Regex("\\s+"), " ").trim().take(200), r.left, r.top, r.right, r.bottom,
                interactive, n.isEditable, n.isPassword, state)
        }
        for (i in 0 until n.childCount) n.getChild(i)?.let { collect(it, screen, out, depth + 1) }
    }

    private fun ownText(n: AccessibilityNodeInfo): String = when {
        n.isPassword -> n.hintText?.toString() ?: n.contentDescription?.toString() ?: ""
        n.isEditable -> n.hintText?.toString() ?: n.contentDescription?.toString() ?: n.viewIdResourceName?.substringAfter('/') ?: ""
        else -> n.text?.toString()?.ifBlank { null } ?: n.contentDescription?.toString().orEmpty()
    }

    private fun insideText(n: AccessibilityNodeInfo, depth: Int): String {
        if (depth > 6) return ""
        return (0 until n.childCount).mapNotNull { n.getChild(it) }.filter { it.isVisibleToUser && !it.isClickable }
            .map { ownText(it).ifBlank { insideText(it, depth + 1) } }.filter { it.isNotBlank() }.joinToString(", ")
    }

    private fun role(n: AccessibilityNodeInfo): String {
        val c = n.className?.toString().orEmpty().substringAfterLast('.')
        return when {
            n.isEditable -> "field"
            c.contains("Switch") || c.contains("Toggle") -> "switch"
            c.contains("CheckBox") -> "checkbox"
            c.contains("Radio") -> "radio"
            c.contains("Button") || n.isClickable -> "button"
            c.contains("Image") -> "image"
            else -> "text"
        }
    }

    private suspend fun capture(s: PhoneService): ByteArray? {
        repeat(3) {
            // Android rejects captures that follow each other too closely.
            delay((lastShot + 400 - android.os.SystemClock.uptimeMillis()).coerceAtLeast(0))
            lastShot = android.os.SystemClock.uptimeMillis()
            val done = CompletableDeferred<Bitmap?>()
            s.takeScreenshot(Display.DEFAULT_DISPLAY, s.mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(shot: AccessibilityService.ScreenshotResult) {
                    shot.hardwareBuffer.use { b -> done.complete(Bitmap.wrapHardwareBuffer(b, shot.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false)) }
                }
                override fun onFailure(code: Int) { done.complete(null) }
            })
            withTimeoutOrNull(5_000) { done.await() }?.let { return withContext(Dispatchers.Default) { it.toJpeg() } }
        }
        return null
    }

    override suspend fun perform(action: Action, seen: Observation): String = withContext(Dispatchers.Main) {
        val s = service()
        checkUnlocked(s)
        if (window(s)?.packageName == s.packageName) return@withContext "cancelled, the user opened another app"
        val point = seen.point(action)
        when (action.name) {
            "tap" -> gesture(s, point!!, 60)
            "long_press" -> gesture(s, point!!, 800)
            "type_text" -> type(s, action, point, seen.hit(action)?.password == true)
            "scroll" -> scroll(s, action, seen)
            "press_key" -> when (action.text) {
                "back" -> outcome(s.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))
                "home" -> outcome(s.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME))
                "recents" -> outcome(s.performGlobalAction(AccessibilityService.GLOBAL_ACTION_RECENTS))
                else -> outcome(focused(s)?.performAction(AccessibilityAction.ACTION_IME_ENTER.id) == true)
            }
            "open_app" -> openApp(s, action.text)
            "open_url" -> launch(s, Intent(Intent.ACTION_VIEW, Uri.parse(action.text)))
            "wait" -> { delay(action.text.toLong() * 1000); "done" }
            else -> "failed, unknown action"
        }
    }

    private fun outcome(ok: Boolean) = if (ok) "done" else "failed, the system refused"

    private suspend fun gesture(s: PhoneService, from: Pair<Int, Int>, ms: Long, to: Pair<Int, Int>? = null): String = s.overlay.hidden {
        val path = Path().apply { moveTo(from.first.toFloat(), from.second.toFloat()); to?.let { lineTo(it.first.toFloat(), it.second.toFloat()) } }
        val done = CompletableDeferred<Boolean>()
        val sent = s.dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, ms)).build(),
            object : AccessibilityService.GestureResultCallback() {
                override fun onCompleted(g: GestureDescription?) { done.complete(true) }
                override fun onCancelled(g: GestureDescription?) { done.complete(false) }
            }, null)
        outcome(sent && withTimeoutOrNull(5_000) { done.await() } == true)
    }

    private suspend fun scroll(s: PhoneService, action: Action, seen: Observation): String {
        // Away from the edges, which Android keeps for its own gestures.
        val e = seen.element(action.element)
        val area = if (e != null && e.bottom - e.top > 200 && e.right - e.left > 200) Rect(e.left, e.top, e.right, e.bottom) else Rect(0, 0, seen.width, seen.height)
        val x = area.centerX(); val y = area.centerY()
        val dx = (area.width() * 0.3).toInt(); val dy = (area.height() * 0.27).toInt()
        val (from, to) = when (action.text) {
            "down" -> (x to y + dy) to (x to y - dy)
            "up" -> (x to y - dy) to (x to y + dy)
            "right" -> (x + dx to y) to (x - dx to y)
            else -> (x - dx to y) to (x + dx to y)
        }
        return gesture(s, from, 350, to)
    }

    private fun focused(s: PhoneService) = window(s)?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)

    private fun editableAt(n: AccessibilityNodeInfo?, x: Int, y: Int): AccessibilityNodeInfo? {
        if (n == null || !n.isVisibleToUser) return null
        for (i in n.childCount - 1 downTo 0) editableAt(n.getChild(i), x, y)?.let { return it }
        return n.takeIf { it.isEditable && Rect().also(it::getBoundsInScreen).contains(x, y) }
    }

    private suspend fun type(s: PhoneService, action: Action, point: Pair<Int, Int>?, passwordApproved: Boolean): String {
        var node = if (point == null) focused(s) else editableAt(window(s), point.first, point.second)
        if (node == null && point != null) { // search boxes often become a field only once tapped
            gesture(s, point, 60); delay(700)
            node = focused(s)
        }
        if (node == null || !node.isEditable) return "failed, no text field there"
        // The approval named a field. A password field that took focus instead is not that field.
        if (node.isPassword && !passwordApproved) return "failed, a password field took the focus"
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, action.text) }
        if (!node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return "failed, the field refused the text"
        if (action.submit) { delay(300); if (!node.performAction(AccessibilityAction.ACTION_IME_ENTER.id)) return "text entered, but Enter was refused" }
        return "done"
    }

    private fun plain(t: String) = Normalizer.normalize(t.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").trim()

    private fun openApp(s: PhoneService, name: String): String {
        val pm = s.packageManager
        val apps = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .filter { it.activityInfo.packageName != s.packageName }.associateBy { it.loadLabel(pm).toString() }
        val want = plain(name)
        val match = apps.entries.firstOrNull { plain(it.key) == want } ?: apps.entries.firstOrNull { plain(it.key).contains(want) }
            ?: return "failed, no such app. Installed: " + apps.keys.sorted().joinToString().take(1500)
        return pm.getLaunchIntentForPackage(match.value.activityInfo.packageName)?.let { launch(s, it) } ?: "failed, this app cannot be opened"
    }

    private fun launch(s: PhoneService, intent: Intent): String =
        runCatching { s.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); "done" }.getOrElse { "failed, nothing can open it" }
}
