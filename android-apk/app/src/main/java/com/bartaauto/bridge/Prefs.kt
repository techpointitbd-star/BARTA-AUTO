package com.bartaauto.bridge

import android.content.Context

object Prefs {
    private const val FILE = "barta_auto_prefs"
    const val ACTION_REPLY_LOGGED = "com.bartaauto.bridge.REPLY_LOGGED"

    private const val KEY_ENABLED = "enabled"
    private const val KEY_WHATSAPP = "allow_whatsapp"
    private const val KEY_WHATSAPP_BUSINESS = "allow_whatsapp_business"
    private const val KEY_MESSENGER = "allow_messenger"
    private const val KEY_META_BUSINESS = "allow_meta_business"
    private const val KEY_IGNORE_GROUPS = "ignore_groups"
    private const val KEY_ALLOWED_PAGES = "allowed_pages"
    private const val KEY_CLOUD_META_PAGES = "cloud_meta_pages"
    private const val KEY_IGNORED_CONTACTS = "ignored_contacts"
    private const val KEY_WEBHOOK_URL = "webhook_url"
    private const val KEY_LAST_REPLY = "last_reply"
    private const val KEY_COOLDOWN_MS = "cooldown_ms"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ENABLED, true)
    fun setEnabled(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_ENABLED, value).apply()

    fun allowWhatsapp(ctx: Context): Boolean = false
    fun setAllowWhatsapp(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_WHATSAPP, false).apply()

    fun allowWhatsappBusiness(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_WHATSAPP_BUSINESS, true)
    fun setAllowWhatsappBusiness(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_WHATSAPP_BUSINESS, value).apply()

    fun allowMessenger(ctx: Context): Boolean = false
    fun setAllowMessenger(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_MESSENGER, false).apply()

    fun allowMetaBusiness(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_META_BUSINESS, true)
    fun setAllowMetaBusiness(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_META_BUSINESS, value).apply()

    fun ignoreGroups(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_IGNORE_GROUPS, true)
    fun setIgnoreGroups(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_IGNORE_GROUPS, value).apply()

    fun allowedPages(ctx: Context): String = prefs(ctx).getString(KEY_ALLOWED_PAGES, "") ?: ""
    fun setAllowedPages(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_ALLOWED_PAGES, value.trim()).apply()

    fun cloudMetaPages(ctx: Context): String = prefs(ctx).getString(KEY_CLOUD_META_PAGES, "") ?: ""
    fun setCloudMetaPages(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_CLOUD_META_PAGES, value.trim()).apply()

    fun ignoredContacts(ctx: Context): String = prefs(ctx).getString(KEY_IGNORED_CONTACTS, "") ?: ""
    fun setIgnoredContacts(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_IGNORED_CONTACTS, value.trim()).apply()

    fun cooldownMs(ctx: Context): Long = prefs(ctx).getLong(KEY_COOLDOWN_MS, 0L)
    fun setCooldownMs(ctx: Context, value: Long) = prefs(ctx).edit().putLong(KEY_COOLDOWN_MS, value.coerceAtLeast(0L)).apply()

    fun webhookUrl(ctx: Context): String {
        val saved = prefs(ctx).getString(KEY_WEBHOOK_URL, null)
        if (!saved.isNullOrBlank()) return saved
        return ctx.getString(R.string.default_webhook_url).trim()
    }

    fun setWebhookUrl(ctx: Context, value: String) {
        prefs(ctx).edit().putString(KEY_WEBHOOK_URL, value.trim()).apply()
    }

    fun lastReply(ctx: Context): String {
        return prefs(ctx).getString(KEY_LAST_REPLY, "") ?: ""
    }

    fun setLastReply(ctx: Context, summary: String) {
        prefs(ctx).edit().putString(KEY_LAST_REPLY, summary).apply()
    }
}
