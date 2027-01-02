package org.timonier

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.timonier.target.BrowserTarget
import org.timonier.ui.AppUi

/**
 * The browser sits behind the interface at a constant size, so the agent can work in it while the
 * person reads the plan. "Take over" brings it to the front.
 */
class MainActivity : ComponentActivity() {
    private val runtime get() = (application as App).runtime
    private lateinit var root: FrameLayout
    private lateinit var browser: BrowserTarget
    private lateinit var ui: ComposeView
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    /** Id of the task on display, or null for the home screen. */
    var shownTask by mutableStateOf<String?>(null)
    var handsOn by mutableStateOf(false)
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        browser = BrowserTarget(this)
        ui = ComposeView(this).apply { setContent { AppUi(this@MainActivity, runtime, (application as App).settings) } }
        root.addView(browser.view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        root.addView(ui, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        setContentView(root)
        runtime.browser = browser

        val bar = (BAR_DP * resources.displayMetrics.density).toInt()
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = if (handsOn) insets.getInsets(WindowInsetsCompat.Type.ime()).bottom else 0
            val params = browser.view.layoutParams as FrameLayout.LayoutParams
            val bottom = maxOf(sys.bottom + bar, ime)
            if (params.topMargin != sys.top || params.bottomMargin != bottom) {
                params.setMargins(sys.left, sys.top, sys.right, bottom)
                browser.view.layoutParams = params
            }
            insets
        }
        onBackPressedDispatcher.addCallback(this) {
            when {
                handsOn && browser.view.canGoBack() -> browser.view.goBack()
                handsOn -> takeOver(false)
                shownTask != null -> shownTask = null
                else -> moveTaskToBack(true)
            }
        }
        route(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); route(intent) }

    private fun route(intent: Intent?) {
        if (intent?.getBooleanExtra(AgentService.SHOW_CURRENT, false) == true) {
            takeOver(false)
            shownTask = runtime.running.value ?: runtime.tasks.value.firstOrNull()?.id
        }
    }

    fun requestNotifications() {
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun takeOver(on: Boolean) {
        if (handsOn == on) return
        handsOn = on
        browser.handsOn = on
        if (on) browser.view.bringToFront() else ui.bringToFront()
        ViewCompat.requestApplyInsets(root)
    }

    fun clearBrowser() = browser.clear()

    override fun onDestroy() {
        if (runtime.browser === browser) runtime.browser = null
        browser.close()
        super.onDestroy()
    }

    companion object { const val BAR_DP = 72 }
}
