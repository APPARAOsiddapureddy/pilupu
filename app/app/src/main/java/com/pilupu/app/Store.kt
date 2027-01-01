package com.pilupu.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Everything the app remembers. It stays on this phone. */
object Store {
    fun get(c: Context) = c.getSharedPreferences("pilupu", Context.MODE_PRIVATE)!!
    fun raw(c: Context) = get(c).getString("me", "{}")!!
    fun save(c: Context, s: String) { get(c).edit().putString("me", s).apply() }
    fun me(c: Context) = runCatching { JSONObject(raw(c)) }.getOrDefault(JSONObject())

    /** Is this name among the songs in this build? */
    fun has(c: Context, name: String): Boolean = runCatching {
        val a = JSONArray(c.assets.open("www/names.json").bufferedReader().use { it.readText() })
        (0 until a.length()).any { a.getJSONArray(it).run { getString(1).equals(name, true) || getString(2) == name } }
    }.getOrDefault(false)
}
