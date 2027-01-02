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

    /** Is this name in the app now: in the newest list from the CMS or, before the first one arrives, in this build? */
    fun has(c: Context, name: String): Boolean = runCatching {
        val f = Songs.list(c)
        if (f.exists()) {
            val n = JSONObject(f.readText()).getJSONArray("names")
            return (0 until n.length()).any { i -> n.getJSONObject(i).run {
                getString("name").equals(name, true) || optJSONObject("scripts")?.optString("te") == name || optJSONArray("spellings").let { s -> s != null && (0 until s.length()).any { s.getString(it).equals(name, true) } }
            } }
        }
        val a = JSONArray(c.assets.open("www/names.json").bufferedReader().use { it.readText() })
        (0 until a.length()).any { a.getJSONArray(it).run { getString(1).equals(name, true) || getString(2) == name } }
    }.getOrDefault(false)
}
