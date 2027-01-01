package com.pilupu.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDateTime
import java.util.concurrent.TimeUnit

/** The messages in the PRD. {N} is the person's name. */
enum class Note(val whenText: String, private val teText: String, private val enText: String, val open: String) {
    FIRST("1 hour after sign-in, if no song was played", "మీ పేరు పాటలా వింటే ఎలా ఉంటుంది?", "What does your name sound like as a song?", "search"),
    DAY1("Day 1, listened but not set", "{N} గారూ, మీ పాట మీ కోసం ఎదురుచూస్తోంది", "{N} garu, your song is waiting for you", "me"),
    DAY3("Day 3, still not set", "రింగ్ అవగానే అందరికీ తెలియాలి, అది మీ ఫోన్ అని!", "When it rings, everyone should know it is yours!", "me"),
    READY("The requested song is in the app", "{N} గారూ, మీ రింగ్‌టోన్ వచ్చేసింది! ఇప్పుడే వినండి", "{N} garu, your ringtone is here! Listen now", "me"),
    LATE("24 hours passed, song not ready", "{N} గారూ, మీ పేరు సరిగ్గా పాడాలని చూస్తున్నాం, ఇంకొంచెం సమయం కావాలి", "{N} garu, we want to sing your name right and need a little more time", "profile");
    fun te(n: String) = teText.replace("{N}", n)
    fun en(n: String) = enText.replace("{N}", n)
}

object Notes {
    private const val TAG = "pilupu"
    fun channels(c: Context) = c.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(
        NotificationChannel("ready", "Your ringtone is ready", NotificationManager.IMPORTANCE_HIGH),
        NotificationChannel("tips", "Getting started", NotificationManager.IMPORTANCE_DEFAULT)))
    fun allowed(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled()

    /** [request] is the asked-for name; without it the message is about the person's own name. */
    @SuppressLint("MissingPermission")
    fun show(c: Context, kind: String, request: JSONObject?, test: Boolean = false) {
        val me = Store.me(c)
        if (me.optString("name").isEmpty() || !me.optBoolean("noti") || !allowed(c)) return
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val n = Note.valueOf(kind)
        val en = request?.optString("name") ?: me.optString("name")
        val te = request?.optString("te")?.ifEmpty { null } ?: if (request != null) en else me.optString("te").ifEmpty { en }
        val text = if (me.optString("lang") == "te") n.te(te) else n.en(en)
        val open = if (n.open == "me") "name:$en" else n.open
        val id = (kind + if (request != null) en else "").hashCode()
        val tap = PendingIntent.getActivity(c, id, Intent(c, MainActivity::class.java).putExtra("open", open).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        channels(c)
        NotificationManagerCompat.from(c).notify(id, NotificationCompat.Builder(c, if (n == Note.READY || n == Note.LATE || test) "ready" else "tips")
            .setSmallIcon(R.drawable.ic_note).setColor(c.getColor(R.color.red)).setContentTitle("Pilupu").setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(tap).setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH).build())
    }

    private fun later(c: Context, id: String, minutes: Long, key: String? = null) = WorkManager.getInstance(c).enqueueUniqueWork(id, ExistingWorkPolicy.REPLACE,
        OneTimeWorkRequestBuilder<NoteWorker>().setInitialDelay(minutes, TimeUnit.MINUTES).addTag(TAG).setInputData(workDataOf("id" to id, "key" to key)).build())
    fun plan(c: Context) { later(c, Note.FIRST.name, 60); later(c, Note.DAY1.name, 24 * 60); later(c, Note.DAY3.name, 72 * 60) }
    fun watch(c: Context, key: String, due: Long) { later(c, "request:$key", maxOf(1, (due - System.currentTimeMillis()) / 60000), key) }
    fun cancelAll(c: Context) { WorkManager.getInstance(c).cancelAllWorkByTag(TAG); NotificationManagerCompat.from(c).cancelAll() }

    /** Onboarding messages only between 9 AM and 9 PM: minutes to wait, or 0 for now. */
    private fun quiet(): Long { val t = LocalDateTime.now(); val nine = t.toLocalDate().atTime(9, 0); return when { t.hour < 9 -> Duration.between(t, nine).toMinutes() + 1; t.hour >= 21 -> Duration.between(t, nine.plusDays(1)).toMinutes() + 1; else -> 0 } }

    fun due(c: Context, id: String, key: String?) {
        val me = Store.me(c)
        if (key != null) { val r = me.optJSONObject("rows")?.optJSONObject(key) ?: return; if (r.optString("status") != "ready" && !arrived(c, r)) show(c, Note.LATE.name, r); return }
        if (me.isNull("set").not()) return // a ringtone is set, so onboarding is finished
        if (id == Note.FIRST.name && me.optBoolean("played")) return
        if (id == Note.DAY1.name && !me.optBoolean("played")) return
        val wait = quiet(); if (wait > 0) later(c, id, wait) else show(c, id, null)
    }
    private fun arrived(c: Context, r: JSONObject) = (Store.has(c, r.optString("name")) || (r.optString("te").isNotEmpty() && Store.has(c, r.optString("te")))).also { if (it) show(c, Note.READY.name, r) }

    /** After an update: tell people whose requested name is now in the app. */
    fun afterUpdate(c: Context) { val rows = Store.me(c).optJSONObject("rows") ?: return; for (k in rows.keys()) { val r = rows.getJSONObject(k); if (r.optString("status") != "ready") arrived(c, r) } }
}

class NoteWorker(c: Context, p: WorkerParameters) : Worker(c, p) {
    override fun doWork(): Result { Notes.due(applicationContext, inputData.getString("id")!!, inputData.getString("key")); return Result.success() }
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) Notes.afterUpdate(c) }
}
