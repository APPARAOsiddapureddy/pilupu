package com.pilupu.app

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.net.toUri
import java.io.File

object Ringtones {
    /** Puts the song in the phone's Ringtones folder, once, and returns its address. */
    fun save(c: Context, song: String, title: String): Uri {
        val key = "uri:$title:$song:${BuildConfig.VERSION_CODE}"
        Store.get(c).getString(key, null)?.toUri()?.let { u -> if (runCatching { c.contentResolver.openAssetFileDescriptor(u, "r")?.close(); true }.getOrDefault(false)) return u }
        if (song.startsWith(Songs.ONLINE)) Songs.file(c, song) // download first: without internet nothing is added to the phone
        val v = ContentValues().apply {
            put(MediaStore.Audio.Media.DISPLAY_NAME, "$title.mp3"); put(MediaStore.Audio.Media.TITLE, title); put(MediaStore.Audio.Media.MIME_TYPE, "audio/mpeg")
            put(MediaStore.Audio.Media.IS_RINGTONE, 1); put(MediaStore.Audio.Media.IS_MUSIC, 0); put(MediaStore.Audio.Media.IS_ALARM, 0); put(MediaStore.Audio.Media.IS_NOTIFICATION, 0)
        }
        val r = c.contentResolver
        val uri: Uri
        if (Build.VERSION.SDK_INT >= 29) {
            v.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_RINGTONES + "/Pilupu"); v.put(MediaStore.Audio.Media.IS_PENDING, 1)
            uri = r.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v)!!
            try { r.openOutputStream(uri)!!.use { o -> Songs.open(c, song).use { it.copyTo(o) } } } catch (e: Exception) { r.delete(uri, null, null); throw e }
            r.update(uri, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0); put(MediaStore.Audio.Media.IS_RINGTONE, 1); put(MediaStore.Audio.Media.TITLE, title) }, null, null)
        } else @Suppress("DEPRECATION") {
            val f = File(File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_RINGTONES), "Pilupu").apply { mkdirs() }, "$title.mp3")
            f.outputStream().use { o -> Songs.open(c, song).use { it.copyTo(o) } }
            r.delete(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, "${MediaStore.Audio.Media.DATA}=?", arrayOf(f.path))
            v.put(MediaStore.Audio.Media.DATA, f.path)
            uri = r.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, v)!!
        }
        Store.get(c).edit().putString(key, uri.toString()).apply()
        return uri
    }

    /** Makes it the phone's ringtone, then checks that the phone kept it: some phones ignore the change. */
    fun use(c: Context, uri: Uri): Boolean = runCatching {
        RingtoneManager.setActualDefaultRingtoneUri(c, RingtoneManager.TYPE_RINGTONE, uri)
        val now = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_RINGTONE)
        now != null && ContentUris.parseId(now) == ContentUris.parseId(uri)
    }.getOrDefault(false)
}
