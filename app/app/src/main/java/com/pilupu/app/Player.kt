package com.pilupu.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer

/** Plays one song at a time from the app's files. */
class Player(private val c: Context, private val ended: () -> Unit) {
    private var mp: MediaPlayer? = null
    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
    private val audio = c.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(sound)
        .setOnAudioFocusChangeListener { if (it < 0 && playing) { stop(); ended() } }.build()
    val playing get() = mp != null

    @Synchronized fun play(song: String, loop: Boolean) {
        stop()
        audio.requestAudioFocus(focus)
        val p = MediaPlayer()
        mp = p
        try {
            c.assets.openFd(song).use { p.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
            p.setAudioAttributes(sound); p.isLooping = loop
            p.setOnCompletionListener { stop(); ended() }
            p.setOnErrorListener { _, _, _ -> stop(); ended(); true }
            p.prepare(); p.start()
        } catch (e: Exception) { stop(); ended() }
    }

    @Synchronized fun stop() { mp?.let { it.setOnCompletionListener(null); it.setOnErrorListener(null); it.release(); audio.abandonAudioFocusRequest(focus) }; mp = null }
    @Synchronized fun progress(): String = mp?.let { runCatching { "[${it.currentPosition},${it.duration}]" }.getOrNull() } ?: "[0,0]"
}
