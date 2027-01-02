package com.pilupu.app

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * The names and songs that the CMS publishes. The list is kept on the phone, so search works without internet;
 * a song is downloaded the first time it is wanted and then stays in the cache.
 * A song is either a file inside the app ("songs/0001a.mp3") or "online:" and its address in the bucket.
 */
object Songs {
    const val ONLINE = "online:"
    private const val KEEP = 60 // songs in the cache, about 40 MB
    private val KEY = Regex("songs/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\\.[a-z0-9]{2,4}")
    private val locks = ConcurrentHashMap<String, Any>()

    fun list(c: Context) = File(c.filesDir, "catalog.json")

    private fun ask(url: String): HttpURLConnection {
        if (!url.startsWith(BuildConfig.SONGS) && !url.startsWith("https://")) throw IOException("address")
        val h = URL(url).openConnection() as HttpURLConnection
        h.connectTimeout = 10_000; h.readTimeout = 20_000; h.useCaches = false
        if (h.responseCode != 200) { val code = h.responseCode; h.disconnect(); throw IOException("answer $code") }
        return h
    }
    private fun text(url: String) = ask(url).run { try { inputStream.bufferedReader().use { it.readText() } } finally { disconnect() } }

    /** Looks for a newer list. True when one was saved; without internet, or with a list it cannot read, the old one stays. */
    @Synchronized fun sync(c: Context): Boolean = runCatching {
        val s = Store.get(c)
        val head = JSONObject(text("${BuildConfig.SONGS}/catalog/latest.json"))
        val version = head.getString("version")
        if (version == s.getString("catalog", null) && list(c).exists()) return false
        val t = text(head.getString("url"))
        val o = JSONObject(t)
        if (o.getInt("format") != 1 || o.getJSONArray("names").length() == 0) return false
        val part = File(c.filesDir, "catalog.part").apply { writeText(t) }
        if (!part.renameTo(list(c))) return false
        s.edit().putString("catalog", version).putString("files", o.optString("files_url").ifEmpty { BuildConfig.SONGS }).apply()
        true
    }.getOrDefault(false)

    /** The song as a file on this phone, downloaded first when needed. Throws [IOException] without internet. */
    fun file(c: Context, song: String): File {
        val key = song.removePrefix(ONLINE)
        if (!KEY.matches(key)) throw IOException("song")
        val dir = File(c.cacheDir, "songs").apply { mkdirs() }
        val f = File(dir, key.replace('/', '_'))
        synchronized(locks.getOrPut(key) { Any() }) { // the same song asked for twice is downloaded once
            if (!f.exists()) {
                val h = ask(Store.get(c).getString("files", BuildConfig.SONGS) + "/" + key)
                val part = File(dir, f.name + ".part")
                try {
                    h.inputStream.use { i -> part.outputStream().use { i.copyTo(it) } }
                    if (h.contentLength > 0 && part.length() != h.contentLength.toLong()) throw IOException("cut short")
                    if (!part.renameTo(f)) throw IOException("full")
                } finally { part.delete(); h.disconnect() }
                dir.listFiles { x -> !x.name.endsWith(".part") }?.sortedByDescending { it.lastModified() }?.drop(KEEP)?.forEach { it.delete() }
            } else f.setLastModified(System.currentTimeMillis())
        }
        return f
    }
    fun open(c: Context, song: String): InputStream = if (song.startsWith(ONLINE)) file(c, song).inputStream() else c.assets.open(song)
}
