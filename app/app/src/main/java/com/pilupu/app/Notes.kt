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
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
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
    READY("The requested song is in the app, looked up every 4 hours", "{N} గారూ, మీ రింగ్‌టోన్ వచ్చేసింది! ఇప్పుడే వినండి", "{N} garu, your ringtone is here! Listen now", "me"),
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

    private fun later(c: Context, id: String, minutes: Long, key: String? = null, due: Long = 0) = WorkManager.getInstance(c).enqueueUniqueWork(id, ExistingWorkPolicy.REPLACE,
        OneTimeWorkRequestBuilder<NoteWorker>().setInitialDelay(minutes, TimeUnit.MINUTES).addTag(TAG).setInputData(workDataOf("id" to id, "key" to key, "due" to due))
            .apply { if (key != null) setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()) }.build())
    fun plan(c: Context) { later(c, Note.FIRST.name, 60); later(c, Note.DAY1.name, 24 * 60); later(c, Note.DAY3.name, 72 * 60) }
    /** Looks for a requested name every 4 hours until it is due, then twice a day for a week. */
    fun watch(c: Context, key: String, due: Long) { later(c, "request:$key", ((due - System.currentTimeMillis()) / 60000).coerceIn(1, 4 * 60), key, due) }
    fun cancelAll(c: Context) { WorkManager.getInstance(c).cancelAllWorkByTag(TAG); NotificationManagerCompat.from(c).cancelAll() }

    /** Messages only between 9 AM and 9 PM: minutes to wait, or 0 for now. */
    private fun quiet(): Long { val t = LocalDateTime.now(); val nine = t.toLocalDate().atTime(9, 0); return when { t.hour < 9 -> Duration.between(t, nine).toMinutes() + 1; t.hour >= 21 -> Duration.between(t, nine.plusDays(1)).toMinutes() + 1; else -> 0 } }

    private fun request(c: Context, id: String, key: String, due: Long) {
        val r = Store.me(c).optJSONObject("rows")?.optJSONObject(key) ?: return
        if (r.optString("status") == "ready") return
        val night = quiet(); if (night > 0) { later(c, id, night, key, due); return }
        Songs.sync(c)
        if (arrived(c, r)) return
        val now = System.currentTimeMillis(); val s = Store.get(c)
        if (now < due) return watch(c, key, due)
        if (s.getLong("late:$key", 0) != due) { show(c, Note.LATE.name, r); s.edit().putLong("late:$key", due).apply() }
        if (now < due + 7 * 86_400_000L) later(c, id, 12 * 60, key, due)
    }

    fun due(c: Context, id: String, key: String?, due: Long) {
        if (key != null) return request(c, id, key, due)
        val me = Store.me(c)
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
    override fun doWork(): Result { Notes.due(applicationContext, inputData.getString("id")!!, inputData.getString("key"), inputData.getLong("due", 0)); return Result.success() }
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) Notes.afterUpdate(c) }
}
