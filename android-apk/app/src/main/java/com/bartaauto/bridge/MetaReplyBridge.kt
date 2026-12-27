package com.bartaauto.bridge

import java.util.Locale

object MetaReplyBridge {

    private const val TTL_MS = 20_000L

    data class PendingReply(
        val packageName: String,
        val sender: String,
        val replyText: String,
        val originalMessage: String,
        val queuedAt: Long
    )

    @Volatile
    private var pending: PendingReply? = null

    @Volatile
    private var serviceConnected: Boolean = false

    fun isMetaPackage(pkg: String?): Boolean {
        if (pkg.isNullOrBlank()) return false
        val lower = pkg.lowercase(Locale.ROOT)
        return lower == "com.facebook.pages.app" ||
            lower == "com.facebook.biz.suite" ||
            (lower.startsWith("com.facebook.") &&
                (lower.contains("pages") || lower.contains("business") || lower.contains("suite")))
    }

    fun setServiceConnected(connected: Boolean) {
        serviceConnected = connected
    }

    fun isServiceConnected(): Boolean = serviceConnected

    fun enqueue(pkg: String, sender: String, originalMessage: String, replyText: String) {
        if (!isMetaPackage(pkg) || replyText.isBlank()) return
        pending = PendingReply(
            packageName = pkg,
            sender = sender,
            replyText = replyText.trim(),
            originalMessage = originalMessage,
            queuedAt = System.currentTimeMillis()
        )
    }

    fun peekFresh(pkg: String? = null): PendingReply? {
        val current = pending ?: return null
        if (System.currentTimeMillis() - current.queuedAt > TTL_MS) {
            pending = null
            return null
        }
        if (pkg != null && !isMetaPackage(pkg)) {
            return null
        }
        return current
    }

    fun clear() {
        pending = null
    }
}
