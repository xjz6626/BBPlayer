package expo.modules.orpheus.youtube

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

class YouTubeLoginContract : AppContextActivityResultContract<String, Boolean> {
    override fun createIntent(context: Context, input: String) =
        Intent(context, YouTubeLoginActivity::class.java).putExtra("mode", input)
    override fun parseResult(input: String, resultCode: Int, intent: Intent?) = resultCode == Activity.RESULT_OK
}

/** Credentials are entered only into Google's HTTPS pages; no password bridge or custom user agent. */
class YouTubeLoginActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var status: TextView
    private lateinit var finishButton: Button
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private var attemptedAutoRefresh = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val refresh = intent.getStringExtra("mode") == "refresh"
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        layout.setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom); insets
        }
        status = TextView(this).apply { text = "请在 Google 页面登录，进入 YouTube Music 后点击完成登录"; setPadding(16, 12, 16, 12) }
        val buttons = LinearLayout(this)
        buttons.addView(Button(this).apply { text = "取消"; setOnClickListener { finish() } })
        buttons.addView(Button(this).apply { text = "进入 Music"; setOnClickListener { web.loadUrl(MUSIC) } })
        finishButton = Button(this).apply { text = "完成登录"; setOnClickListener { finishLogin() } }
        buttons.addView(finishButton)
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    return uri.scheme != "https" || !trustedHost(uri.host.orEmpty())
                }
                override fun onPageFinished(view: WebView, url: String?) {
                    if (!finishButton.isEnabled) return
                    status.text = "Google 登录 · ${url?.let(Uri::parse)?.host.orEmpty()}\n登录后进入 YouTube Music，确认所选频道，再点击完成登录。若 Google 不允许内嵌登录，可取消后导入浏览器会话。"
                    if (refresh && !attemptedAutoRefresh && isMusicPage(url) && isMusicPage(view.url) &&
                        YouTubeMusicClient.authCookie(CookieManager.getInstance().getCookie(MUSIC).orEmpty()) != null) {
                        attemptedAutoRefresh = true
                        finishLogin()
                    }
                }
            }
        }
        layout.addView(status)
        layout.addView(buttons)
        layout.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(layout)
        web.loadUrl(if (refresh) MUSIC else "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com")
    }

    private fun finishLogin() {
        if (!isMusicPage(web.url)) {
            status.text = "请先完成 Google 登录，并进入 YouTube Music 页面"; return
        }
        finishButton.isEnabled = false
        web.evaluateJavascript("""JSON.stringify({visitorData:window.ytcfg?.get('VISITOR_DATA')||window.yt?.config_?.VISITOR_DATA||'',authUser:String(window.ytcfg?.get('SESSION_INDEX')||window.yt?.config_?.SESSION_INDEX||0),delegatedSessionId:window.ytcfg?.get('DELEGATED_SESSION_ID')||'',clientVersion:window.ytcfg?.get('INNERTUBE_CLIENT_VERSION')||''})""") { value ->
            scope.launch {
                try {
                    val config = YouTubeMusicClient.json.parseToJsonElement(YouTubeMusicClient.json.decodeFromString<String>(value)).jsonObject
                    fun field(name: String) = config[name]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val cookie = CookieManager.getInstance().getCookie(MUSIC).orEmpty()
                    val session = YouTubeSession(cookie, field("visitorData"), field("authUser"), field("delegatedSessionId"), field("clientVersion"))
                    withContext(Dispatchers.IO) {
                        YouTubeAccountStore(this@YouTubeLoginActivity).save(YouTubeMusicClient.validate(session))
                        YouTubeMusicClient.resetConnections()
                    }
                    CookieManager.getInstance().flush()
                    setResult(RESULT_OK); finish()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    status.text = "未能确认登录，请检查网络并确认已进入 YouTube Music。也可以取消后导入浏览器会话。"
                    finishButton.isEnabled = true
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }
    override fun onDestroy() { scope.cancel(); web.stopLoading(); web.destroy(); super.onDestroy() }
    companion object {
        private const val MUSIC = "https://music.youtube.com"
        private fun isMusicPage(url: String?) = Uri.parse(url.orEmpty()).let { it.scheme == "https" && it.host == "music.youtube.com" }
        private fun trustedHost(host: String) = host == "youtube.com" || host.endsWith(".youtube.com") || host == "google.com" || host.endsWith(".google.com")
    }
}
