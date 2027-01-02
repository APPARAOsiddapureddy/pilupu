package com.pilupu.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import java.io.File

/** Plays one song at a time, from the app itself or from a downloaded file. */
class Player(private val c: Context, private val ended: () -> Unit) {
    private var mp: MediaPlayer? = null
    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
    private val audio = c.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(sound)
        .setOnAudioFocusChangeListener { if (it < 0 && playing) { stop(); ended() } }.build()
    val playing get() = mp != null

    /** [file] is the downloaded song; without it [song] is a file inside the app. */
    @Synchronized fun play(song: String, file: File?, loop: Boolean) {
        stop()
        audio.requestAudioFocus(focus)
        val p = MediaPlayer()
        mp = p
        try {
            if (file != null) p.setDataSource(file.path) else c.assets.openFd(song).use { p.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
            p.setAudioAttributes(sound); p.isLooping = loop
            p.setOnCompletionListener { stop(); ended() }
            p.setOnErrorListener { _, _, _ -> stop(); ended(); true }
            p.prepare(); p.start()
        } catch (e: Exception) { stop(); file?.delete(); ended() } // a broken download is fetched again next time
    }

    @Synchronized fun stop() { mp?.let { it.setOnCompletionListener(null); it.setOnErrorListener(null); it.release(); audio.abandonAudioFocusRequest(focus) }; mp = null }
    @Synchronized fun progress(): String = mp?.let { runCatching { "[${it.currentPosition},${it.duration}]" }.getOrNull() } ?: "[0,0]"
}
