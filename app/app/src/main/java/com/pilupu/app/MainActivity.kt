package com.pilupu.app

import android.accounts.AccountManager
import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import kotlin.concurrent.thread

/** One screen: the app's pages (assets/www) in a WebView, with the phone's own features behind [Bridge]. */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    val player by lazy { Player(this) { js("ended") } }
    private val main = Handler(Looper.getMainLooper())
    private var toSet: Pair<String, String>? = null // song and title waiting for "modify system settings"
    private var asked = false
    private var ready = false
    private var shown = "" // the version of the names list on the page; NoteWorker can save a newer one while the app is open
    private var toOpen: String? = null
    private var bars = JSONArray(listOf(0, 0))

    private val accounts = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { js("account", it.data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)) }
    private val noti = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (!ok && !Notes.allowed(this) && !shouldShowRequestPermissionRationale(NOTI) && Store.get(this).getBoolean("notiAsked", false)) openNotiSettings()
        Store.get(this).edit().putBoolean("notiAsked", true).apply()
        js("noti", JSONObject().put("on", Notes.allowed(this)))
    }
    private val storage = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) setNow() else { toSet = null; onSet(false, false, "denied") } }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(state)
        Notes.channels(this)
        volumeControlStream = AudioManager.STREAM_MUSIC
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/data/") { p -> val f = Songs.list(this); if (p == "catalog.json" && f.exists()) WebResourceResponse("application/json", "utf-8", f.inputStream()) else WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0))) }.build()
        web = WebView(this).apply {
            setBackgroundColor(getColor(R.color.window))
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.blockNetworkLoads = true // the pages come from the app itself; only Songs.kt uses the internet
            settings.textZoom = 100
            isVerticalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
            addJavascriptInterface(Bridge(this@MainActivity), "Native")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = assets.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != HOST
                override fun onPageFinished(view: WebView, url: String) = js("insets", bars)
                /** Phones short of memory can end the page engine; start the screen again instead of closing the app. */
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    val t = SystemClock.elapsedRealtime()
                    if (t - lastRestart < 60_000) return false // it keeps happening: let Android close the app
                    lastRestart = t
                    player.stop()
                    if (!isFinishing) recreate()
                    return true
                }
            }
        }
        val frame = FrameLayout(this).apply { addView(web) }
        setContentView(frame)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, i ->
            val b = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = i.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val d = resources.displayMetrics.density
            v.setPadding(b.left, 0, b.right, ime)
            bars = JSONArray(listOf(b.top / d, if (ime > 0) 0f else b.bottom / d))
            js("insets", bars)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) { web.evaluateJavascript("window.onBack ? window.onBack() : false") { if (it != "true") moveTaskToBack(true) } }
        toOpen = intent.getStringExtra("open")
        shown = Store.get(this).getString("catalog", "")!!
        web.loadUrl("https://$HOST/assets/www/index.html")
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); intent.getStringExtra("open")?.let { toOpen = it; if (ready) { newList(); openNow() } } }
    override fun onPause() { super.onPause(); if (want != null) { stopSong(); js("ended") } }
    override fun onDestroy() { player.stop(); web.destroy(); super.onDestroy() }
    override fun onResume() {
        super.onResume()
        val t = SystemClock.elapsedRealtime()
        if (t - lastSync > 10 * 60_000) { lastSync = t; thread { if (!Songs.sync(this) && !Songs.list(this).exists()) lastSync = -600_000L; ui { newList() } } } else newList() // without a list yet, try again at the next opening
        if (asked) { asked = false; if (Settings.System.canWrite(this)) setNow() else { toSet = null; onSet(false, false, "denied") } }
    }

    fun ui(f: () -> Unit) { main.post(f) }

    private var want: Any? = null // the song that should play now: a download that finishes after Stop must stay silent
    fun playSong(song: String, loop: Boolean) = ui {
        player.stop(); val me = Any(); want = me
        if (!song.startsWith(Songs.ONLINE)) { player.play(song, null, loop); js("playing") }
        else thread {
            val f = runCatching { Songs.file(this, song) }.getOrNull()
            ui { if (want === me) if (f != null) { player.play(song, f, loop); js("playing") } else { want = null; js("ended"); noInternet() } }
        }
    }
    fun stopSong() { want = null; player.stop() }
    fun noInternet() = js("offline")
    private fun js(event: String, arg: Any? = null) = ui {
        val a = when (arg) { null -> "null"; is String -> JSONObject.quote(arg); else -> arg.toString() }
        web.evaluateJavascript("window.onNative && window.onNative('$event', $a)", null)
    }
    fun pageReady() = ui { ready = true; openNow() }
    private fun newList() { val v = Store.get(this).getString("catalog", "")!!; if (v != shown) { shown = v; js("catalog") } }
    private fun openNow() { toOpen?.let { js("open", it) }; toOpen = null; intent.removeExtra("open") }

    val dark get() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    fun bar(lightIcons: Boolean) = ui { WindowCompat.getInsetsController(window, web).apply { isAppearanceLightStatusBars = !lightIcons; isAppearanceLightNavigationBars = !dark } }

    /** Android's own account list. It gives the chosen email only; real Google sign-in needs a Google project first. */
    fun pickAccount() = ui { accounts.launch(AccountManager.newChooseAccountIntent(null, null, arrayOf("com.google"), null, null, null, null)) }
    fun askNoti() = ui {
        if (Notes.allowed(this)) js("noti", JSONObject().put("on", true))
        else if (Build.VERSION.SDK_INT >= 33) noti.launch(NOTI) else openNotiSettings()
    }
    private fun openNotiSettings() = startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))

    fun setRingtone(song: String, title: String) = ui {
        toSet = song to title
        when {
            Settings.System.canWrite(this) -> setNow()
            else -> { asked = true; startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, "package:$packageName".toUri())) }
        }
    }
    private fun setNow() {
        val (song, title) = toSet ?: return
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED) return storage.launch(STORAGE)
        toSet = null
        thread {
            val r = runCatching { Ringtones.save(this, song, title) }
            val uri = r.getOrNull()
            onSet(uri != null && Ringtones.use(this, uri), uri != null, if (r.exceptionOrNull() is IOException) "offline" else "")
        }
    }
    private fun onSet(ok: Boolean, saved: Boolean, why: String) = js("set", JSONObject().put("ok", ok).put("saved", saved).put("why", why))

    companion object {
        private var lastRestart = -60_000L
        private var lastSync = -600_000L
        const val HOST = "appassets.androidplatform.net"
        const val NOTI = "android.permission.POST_NOTIFICATIONS"
        const val STORAGE = "android.permission.WRITE_EXTERNAL_STORAGE"
    }
}
