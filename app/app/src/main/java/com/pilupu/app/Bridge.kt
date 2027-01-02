package com.pilupu.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Locale
import kotlin.concurrent.thread

/** What the pages can ask the phone to do. Called from JavaScript as `Native.x()`, on a background thread. */
class Bridge(private val a: MainActivity) {
    private companion object { const val HELP = "apparaosiddapureddy08@gmail.com" }
    @JavascriptInterface fun info(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME).put("dark", a.dark).put("telugu", Locale.getDefault().language == "te")
        .put("notiOn", Notes.allowed(a)).put("phone", "${Build.MANUFACTURER} ${Build.MODEL}").put("android", Build.VERSION.RELEASE).toString()

    @JavascriptInterface fun load(): String = Store.raw(a)
    @JavascriptInterface fun save(state: String) = Store.save(a, state)
    @JavascriptInterface fun ready() { a.pageReady() }
    @JavascriptInterface fun bar(lightIcons: Boolean) { a.bar(lightIcons) }

    @JavascriptInterface fun play(song: String, loop: Boolean) { a.playSong(song, loop) }
    @JavascriptInterface fun stop() { a.ui { a.stopSong() } }
    /** Downloads a song that will probably be played next. */
    @JavascriptInterface fun fetch(song: String) { thread { runCatching { Songs.file(a, song) } } }
    @JavascriptInterface fun pos(): String = a.player.progress()

    @JavascriptInterface fun pickAccount() { a.pickAccount() }
    @JavascriptInterface fun askNoti() { a.askNoti() }
    @JavascriptInterface fun canSet(): Boolean = Settings.System.canWrite(a)
    @JavascriptInterface fun setRingtone(song: String, title: String) { a.setRingtone(song, title) }
    @JavascriptInterface fun soundSettings() { a.ui { a.startActivity(Intent(Settings.ACTION_SOUND_SETTINGS)) } }

    @JavascriptInterface fun welcome() = Notes.plan(a)
    @JavascriptInterface fun watch(key: String, due: Long) = Notes.watch(a, key, due)
    @JavascriptInterface fun wipe() = Notes.cancelAll(a)
    @JavascriptInterface fun testNote(kind: String) { Notes.show(a, kind, null, true) }
    @JavascriptInterface fun notes(): String {
        val me = Store.me(a)
        return JSONArray(Note.entries.map { JSONArray(listOf(it.name, it.whenText, it.te(me.optString("te")), it.en(me.optString("name")))) }).toString()
    }

    /** Opens the person's own email app with the message ready; they send it themselves. */
    @JavascriptInterface fun mail(subject: String, text: String) { a.ui {
        try { a.startActivity(Intent(Intent.ACTION_SENDTO, "mailto:$HELP".toUri()).putExtra(Intent.EXTRA_EMAIL, arrayOf(HELP)).putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, text)) }
        catch (_: ActivityNotFoundException) { shareText("$subject\n$text\n$HELP") }
    } }
    @JavascriptInterface fun store() { a.ui { try { a.startActivity(Intent(Intent.ACTION_VIEW, "market://details?id=com.pilupu.app".toUri())) } catch (_: ActivityNotFoundException) { a.startActivity(Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=com.pilupu.app".toUri())) } } }
    @JavascriptInterface fun shareText(text: String) { a.ui { a.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)) } }

    /** Sends the song file itself: straight to WhatsApp when it is installed, else through the share sheet. */
    @JavascriptInterface fun shareSong(song: String, title: String, text: String) { thread { try { send(song, title, text) } catch (_: IOException) { a.noInternet() } } }
    private fun send(song: String, title: String, text: String) {
        val dir = File(a.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        val f = File(dir, "$title.mp3").also { out -> Songs.open(a, song).use { i -> out.outputStream().use { i.copyTo(it) } } }
        val uri = FileProvider.getUriForFile(a, "com.pilupu.app.files", f)
        val send = Intent(Intent.ACTION_SEND).setType("audio/mpeg").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, text).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = android.content.ClipData.newRawUri(title, uri)
        a.ui {
            for (app in listOf("com.whatsapp", "com.whatsapp.w4b")) try { a.startActivity(Intent(send).setPackage(app)); return@ui } catch (_: ActivityNotFoundException) {}
            a.startActivity(Intent.createChooser(send, null))
        }
    }
}
