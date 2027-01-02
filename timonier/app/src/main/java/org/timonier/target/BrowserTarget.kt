package org.timonier.target

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.SystemClock
import android.view.MotionEvent
import android.webkit.CookieManager
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.json.JSONTokener
import org.timonier.core.*
import org.timonier.core.Target

/**
 * A WebView with its own cookies and no access to files, location, camera or other apps. It is
 * the closest thing a phone has to NOCA's disposable desktop, and needs no special permission.
 */
@SuppressLint("SetJavaScriptEnabled")
class BrowserTarget(activity: Activity) : Target {
    override val kind = TargetKind.BROWSER
    private var note = ""
    private var closed = false

    /** True while the person uses the browser. Otherwise nothing it does may pop up over the interface. */
    var handsOn = false

    val view = WebView(activity).apply {
        setBackgroundColor(android.graphics.Color.WHITE)
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportMultipleWindows(false)
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webViewClient = object : WebViewClient() {
            // Keeps intent:, tel:, market: and the like from leaving the browser.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                (request.url.scheme !in setOf("http", "https")).also { if (it) note = "A link to another app was blocked." }

            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                closed = true
                return true
            }
        }
        // Dialogs would freeze the page, so they are closed and reported to the model instead.
        webChromeClient = object : WebChromeClient() {
            override fun onJsAlert(v: WebView, url: String?, message: String?, r: JsResult): Boolean { note = "The page showed an alert: $message"; r.confirm(); return true }
            override fun onJsConfirm(v: WebView, url: String?, message: String?, r: JsResult): Boolean { note = "The page asked to confirm and was answered no: $message"; r.cancel(); return true }
            override fun onJsPrompt(v: WebView, url: String?, message: String?, d: String?, r: JsPromptResult): Boolean { note = "The page asked for text and was answered with cancel: $message"; r.cancel(); return true }
            override fun onJsBeforeUnload(v: WebView, url: String?, message: String?, r: JsResult): Boolean { r.confirm(); return true }
        }
        setOnLongClickListener { !handsOn }
        setDownloadListener { _, _, _, _, _ -> note = "A download was blocked." }
    }

    fun close() { closed = true; view.destroy() }

    fun clear() {
        CookieManager.getInstance().removeAllCookies(null)
        WebStorage.getInstance().deleteAllData()
        view.clearCache(true); view.clearHistory(); view.loadUrl("about:blank")
    }

    private fun require() {
        if (closed || view.width == 0) throw TargetUnavailable("Le navigateur a été fermé. Rouvrez l'app puis reprenez la tâche.")
    }

    private suspend fun js(code: String): Any? {
        val result = CompletableDeferred<String?>()
        view.evaluateJavascript(code) { result.complete(it) }
        val raw = withTimeoutOrNull(5_000) { result.await() } ?: return null
        return JSONTokener(raw).nextValue().takeIf { it != JSONObject.NULL }
    }

    /** Waits for the page to load, then for a short calm. Slow pages are observed as they are. */
    private suspend fun settle() {
        delay(350)
        withTimeoutOrNull(15_000) { while (view.progress < 100) delay(150) }
        delay(350)
    }

    override suspend fun observe(withImage: Boolean): Observation = withContext(Dispatchers.Main) {
        require()
        settle()
        require()
        val width = view.width
        val height = view.height
        val page = (js(SCAN) as? String)?.let { runCatching { JSONObject(it) }.getOrNull() }
        val scale = page?.optDouble("width")?.takeIf { it > 0 }?.let { width / it } ?: 1.0
        val elements = page?.optJSONArray("items").objects().mapIndexed { i, o ->
            fun px(key: String) = (o.optDouble(key) * scale).toInt()
            UiElement(i + 1, o.optString("role"), o.optString("label"), px("l"), px("t"), px("r"), px("b"),
                o.optBoolean("act"), o.optBoolean("edit"), o.optBoolean("pass"), o.optString("state"))
        }
        val image = if (withImage) Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).let { bitmap ->
            Canvas(bitmap).also { it.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat()); view.draw(it) }
            withContext(Dispatchers.Default) { bitmap.toJpeg() }
        } else null
        val blank = view.url == null || view.url == "about:blank"
        val context = if (blank) "Navigateur vide" else "${view.url} (${view.title.orEmpty().take(120)})"
        val more = page?.optString("more").orEmpty()
        Observation(context, width, height, elements, image, listOf(if (blank) "The browser is empty, use open_url to start." else "", note, more).filter { it.isNotEmpty() }.joinToString(" ")).also { if (withImage) note = "" }
    }

    override suspend fun perform(action: Action, seen: Observation): String = withContext(Dispatchers.Main) {
        require()
        when (action.name) {
            "tap" -> seen.point(action)?.let { (x, y) -> touch(x, y) } ?: "failed, no position given"
            "type_text" -> {
                seen.point(action)?.let { (x, y) -> touch(x, y); delay(250) }
                val typed = js("(${TYPE})(${JSONObject.quote(action.text)},${seen.hit(action)?.password == true})") == true
                if (typed && action.submit) js(ENTER)
                if (typed) "done" else "failed, no suitable text field is active there"
            }
            "scroll" -> {
                val point = seen.element(action.element)?.let { at(it.centerX, it.centerY) } ?: "[0.5,0.5]"
                if (js("(${SCROLL})($point,${JSONObject.quote(action.text)})") == true) "done" else "nothing more to scroll in that direction"
            }
            "press_key" -> if (action.text == "enter") { if (js(ENTER) == true) "done" else "failed, nothing is focused" } else if (view.canGoBack()) { view.goBack(); "done" } else "failed, there is no earlier page"
            "select_option" -> seen.point(action)?.let { (x, y) ->
                if (js("($SELECT)(${at(x, y)},${JSONObject.quote(action.text)})") == true) "done" else "failed, no such option in that list"
            } ?: "failed, no list given"
            "open_url" -> { view.loadUrl(action.text); "done" }
            "wait" -> { delay(action.text.toLong() * 1000); "done" }
            else -> "failed, not available in the browser"
        }
    }

    /** Position as a fraction of the page's viewport, which does not depend on zoom or density. */
    private fun at(x: Int, y: Int) = "[${x.toDouble() / view.width},${y.toDouble() / view.height}]"

    /**
     * Fields are focused by script, because a real touch would raise the keyboard over the
     * interface. Lists and pickers open native windows the agent cannot see, so they are refused.
     */
    private suspend fun touch(x: Int, y: Int): String = when (js("($FOCUS)(${at(x, y)})")) {
        "field" -> "done"
        "select" -> "failed, use select_option for this list"
        "picker" -> "failed, use type_text here with an ISO value such as 2027-01-31 or 14:30"
        else -> {
            // Sent together: on a slow phone a pause between the two would turn into a long press.
            val start = SystemClock.uptimeMillis()
            for ((type, time) in listOf(MotionEvent.ACTION_DOWN to start, MotionEvent.ACTION_UP to start + 40)) {
                val event = MotionEvent.obtain(start, time, type, x.toFloat(), y.toFloat(), 0)
                view.dispatchTouchEvent(event)
                event.recycle()
            }
            delay(600) // a link may take a moment before the page starts to load
            "done"
        }
    }

    private companion object {
        /** Lists what is visible in the viewport: controls first by position, plus plain text. */
        const val SCAN = """(function(){
var W=innerWidth,H=innerHeight,out=[],seen=new Set();
function clean(s){return (s||'').replace(/\s+/g,' ').trim().slice(0,200)}
function box(r){return r.width>2&&r.height>2&&r.bottom>0&&r.right>0&&r.top<H&&r.left<W}
function shown(e,r){var s=getComputedStyle(e);if(s.visibility==='hidden'||s.opacity==='0')return false;
 var x=Math.min(W-1,Math.max(0,(Math.max(0,r.left)+Math.min(W,r.right))/2)),y=Math.min(H-1,Math.max(0,(Math.max(0,r.top)+Math.min(H,r.bottom))/2));
 var t=document.elementFromPoint(x,y);return !t||e.contains(t)||t.contains(e)||(t.tagName==='LABEL'&&t.control===e)}
function add(r,o){o.l=Math.max(0,r.left);o.t=Math.max(0,r.top);o.r=Math.min(W,r.right);o.b=Math.min(H,r.bottom);out.push(o)}
function name(e){var l=e.labels&&e.labels[0]&&e.labels[0].innerText;
 return clean(e.getAttribute('aria-label')||l||e.innerText||e.placeholder||e.title||e.alt||(e.type==='submit'||e.type==='button'?e.value:'')||(e.querySelector&&e.querySelector('img[alt]')||{}).alt||e.name)}
var q='a[href],button,input:not([type=hidden]),select,textarea,summary,[onclick],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox]';
document.querySelectorAll(q).forEach(function(e){if(out.length>=120)return;var r=e.getBoundingClientRect();if(!box(r)||!shown(e,r))return;seen.add(e);
 var g=e.tagName,ty=(e.type||'').toLowerCase(),check=ty==='checkbox'||ty==='radio';
 var ed=(g==='TEXTAREA'||e.isContentEditable||(g==='INPUT'&&!/^(checkbox|radio|submit|button|image|file|reset|range|color)$/.test(ty)));
 var st=[];if(check)st.push(e.checked?'checked':'unchecked');if(e.disabled)st.push('disabled');
 if(ty!=='password'&&ed&&e.value)st.push('contains "'+clean(e.value)+'"');if(g==='SELECT'&&e.selectedOptions[0])st.push('selected "'+clean(e.selectedOptions[0].text)+'", options: '+[].slice.call(e.options,0,30).map(function(x){return clean(x.text).slice(0,40)}).join(' | '));
 add(r,{role:e.getAttribute('role')||(g==='A'?'link':ed?'field':check?ty:g==='SELECT'?'dropdown':'button'),label:name(e),act:true,edit:!!ed,pass:ty==='password',state:st.join(' ')})});
var w=document.createTreeWalker(document.body||document.documentElement,NodeFilter.SHOW_TEXT),n,c=0;
while((n=w.nextNode())&&c<120){var s=clean(n.data);if(s.length<2)continue;var p=n.parentElement;if(!p||/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName))continue;
 var a=p,skip=false;while(a){if(seen.has(a)){skip=true;break}a=a.parentElement}if(skip)continue;
 var k=document.createRange();k.selectNodeContents(n);var r=k.getBoundingClientRect();if(!box(r)||!shown(p,r))continue;c++;
 add(r,{role:/^H[1-6]$/.test(p.tagName)?'heading':'text',label:s,act:false})}
var d=document.scrollingElement||document.documentElement;
return JSON.stringify({width:W,items:out,more:d&&d.scrollHeight>H+d.scrollTop+8?'The page continues below.':''})})()"""

        const val FOCUS = """function(p){var e=document.elementFromPoint(innerWidth*p[0],innerHeight*p[1]);
if(e&&e.closest)e=e.closest('input,select,textarea,label,[contenteditable=true]')||e;if(e&&e.tagName==='LABEL'&&e.control)e=e.control;if(!e)return 'none';
if(e.tagName==='SELECT')return 'select';
if(e.tagName==='INPUT'&&/^(date|time|month|week|datetime-local)$/.test(e.type)){e.focus();return 'picker'}
if(e.tagName==='TEXTAREA'||e.isContentEditable||(e.tagName==='INPUT'&&!/^(checkbox|radio|submit|button|image|file|reset|range|color)$/.test(e.type))){e.focus();e.click();return 'field'}
return 'none'}"""

        const val SELECT = """function(p,want){var e=document.elementFromPoint(innerWidth*p[0],innerHeight*p[1]);if(e&&e.tagName==='LABEL')e=e.control;if(!e||e.tagName!=='SELECT')return false;
var n=function(s){return s.replace(/\s+/g,' ').trim().toLowerCase()},o=[].slice.call(e.options),f=o.filter(function(x){return n(x.text)===n(want)})[0]||o.filter(function(x){return n(x.text).indexOf(n(want))>=0})[0];
if(!f||f.disabled)return false;e.value=f.value;f.selected=true;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true}"""

        const val ENTER = """(function(){var e=document.activeElement;if(!e||e===document.body)return false;
var k={key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true},go=e.dispatchEvent(new KeyboardEvent('keydown',k));go=e.dispatchEvent(new KeyboardEvent('keypress',k))&&go;e.dispatchEvent(new KeyboardEvent('keyup',k));
if(go){if(e.tagName==='INPUT'&&e.form){var b=e.form.querySelector('button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]');if(b)b.click();else if(e.form.requestSubmit)e.form.requestSubmit();else e.form.submit()}
else if(e.tagName==='A'||e.tagName==='BUTTON')e.click()}return true})()"""

        const val TYPE = """function(t,pass){var e=document.activeElement;if(!e||(e.type==='password'&&!pass))return false;
if(e.isContentEditable){document.execCommand('selectAll');document.execCommand('insertText',false,t);return true}
if(e.tagName!=='INPUT'&&e.tagName!=='TEXTAREA')return false;
var p=e.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
Object.getOwnPropertyDescriptor(p,'value').set.call(e,t);
e.dispatchEvent(new InputEvent('input',{bubbles:true,data:t,inputType:'insertText'}));e.dispatchEvent(new Event('change',{bubbles:true}));return true}"""

        const val SCROLL = """function(p,d){var x=d==='left'?-1:d==='right'?1:0,y=d==='up'?-1:d==='down'?1:0;
var e=document.elementFromPoint(innerWidth*p[0],innerHeight*p[1]),root=document.scrollingElement||document.documentElement;
while(e&&e!==root&&e!==document.body){var s=getComputedStyle(e);if((y&&/auto|scroll/.test(s.overflowY)&&e.scrollHeight>e.clientHeight)||(x&&/auto|scroll/.test(s.overflowX)&&e.scrollWidth>e.clientWidth)){
 var a=e.scrollTop,b=e.scrollLeft;e.scrollBy({left:x*e.clientWidth*.8,top:y*e.clientHeight*.8,behavior:'instant'});if(a!==e.scrollTop||b!==e.scrollLeft)return true}e=e.parentElement}
var a=root.scrollTop,b=root.scrollLeft;window.scrollBy({left:x*innerWidth*.8,top:y*innerHeight*.8,behavior:'instant'});return a!==root.scrollTop||b!==root.scrollLeft}"""
    }
}
