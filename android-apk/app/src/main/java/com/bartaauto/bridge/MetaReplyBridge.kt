package com.bartaauto.bridge

import android.app.ActivityOptions
import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import java.util.concurrent.ConcurrentLinkedQueue

object MetaReplyBridge {

    data class PendingReply(
        val id: String,
        val pkg: String,
        val sender: String,
        val message: String,
        val replyText: String,
        val contentIntent: PendingIntent?,
        val queuedAtMs: Long,
        val expiresAtMs: Long,
        @Volatile var state: String = "queued",
        @Volatile var clickedThreadOnce: Boolean = false,
        @Volatile var textInsertedAtMs: Long = 0L,
        @Volatile var sendClickedAtMs: Long = 0L,
        @Volatile var sendRetries: Int = 0,
        @Volatile var insertRetries: Int = 0,
        @Volatile var completed: Boolean = false,
        @Volatile var openedByBridge: Boolean = true,
        val onResult: (Boolean, String) -> Unit
    )

    private val queue = ConcurrentLinkedQueue<PendingReply>()
    private val unlockQueue = ConcurrentLinkedQueue<PendingReply>()

    @Volatile
    var activeService: BartaAccessibilityService? = null

    fun isAccessibilityEnabled(context: Context): Boolean {
        if (activeService != null) return true
        return try {
            val enabled = Settings.Secure.getInt(
                context.contentResolver,
                Settings.Secure.ACCESSIBILITY_ENABLED,
                0
            ) == 1
            if (!enabled) return false
            val flat = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            val full = ComponentName(context, BartaAccessibilityService::class.java).flattenToString()
            val short = "${context.packageName}/.${BartaAccessibilityService::class.java.simpleName}"
            flat.split(":").any {
                it.equals(full, ignoreCase = true) || it.equals(short, ignoreCase = true)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun isMetaBusinessPackage(pkg: String?): Boolean {
        if (pkg.isNullOrBlank()) return false
        val lower = pkg.lowercase()
        return lower == "com.facebook.pages.app" ||
            lower == "com.facebook.biz.suite" ||
            (lower.startsWith("com.facebook.") &&
                (lower.contains("pages") || lower.contains("business") || lower.contains("suite")))
    }

    fun isHandledByCloud(context: Context, contextLower: String): Boolean {
        val raw = Prefs.cloudMetaPages(context)
        if (raw.isBlank()) return false
        val tokens = raw.split("||").map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        return tokens.isNotEmpty() && tokens.any { contextLower.contains(it) }
    }

    fun isScreenUnlockedAndInteractive(context: Context): Boolean {
        return try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val km = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            pm.isInteractive && !km.isKeyguardLocked
        } catch (_: Exception) {
            true
        }
    }

    fun isKeyguardLocked(context: Context): Boolean {
        return try {
            val km = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            km.isKeyguardLocked
        } catch (_: Exception) {
            false
        }
    }

    @Suppress("DEPRECATION")
    fun wakeScreenBriefly(context: Context) {
        try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            if (!pm.isInteractive) {
                val wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "BartaAuto:MetaReplyWake"
                )
                wl.acquire(10_000L)
            }
        } catch (_: Exception) {
        }
    }

    fun enqueueForUnlock(pending: PendingReply) {
        pruneExpired()
        while (unlockQueue.size >= 5) {
            unlockQueue.poll()
        }
        unlockQueue.offer(pending)
    }

    fun flushQueuedAfterUnlock(context: Context) {
        pruneExpired()
        val next = unlockQueue.poll() ?: return
        if (next.completed) return
        enqueueAndLaunch(context, next)
    }

    fun enqueueAndLaunch(context: Context, pending: PendingReply): Boolean {
        pruneExpired()
        // Keep queue small so stale replies never pile up
        while (queue.size >= 5) {
            queue.poll()
        }
        queue.offer(pending)

        wakeScreenBriefly(context)

        val intent = pending.contentIntent
        if (intent != null) {
            try {
                pending.state = "opening"
                val optsBundle = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    ActivityOptions.makeBasic()
                        .setPendingIntentBackgroundActivityStartMode(
                            ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                        )
                        .toBundle()
                } else {
                    null
                }
                if (optsBundle != null) {
                    intent.send(context, 0, null, null, null, null, optsBundle)
                } else {
                    intent.send()
                }
            } catch (e: Exception) {
                pending.completed = true
                queue.remove(pending)
                pending.onResult(false, "Meta Business Suite চ্যাট খোলা যায়নি: ${e.message ?: "অনুমতি নেই"}")
                return false
            }
        }

        activeService?.nudgeProcessor()
        return true
    }

    fun currentPending(): PendingReply? {
        pruneExpired()
        return queue.peek()
    }

    fun finishCurrent(pending: PendingReply, success: Boolean, detail: String) {
        if (pending.completed) return
        pending.completed = true
        queue.remove(pending)
        unlockQueue.remove(pending)
        try {
            pending.onResult(success, detail)
        } catch (_: Exception) {
        }
    }

    fun pruneExpired() {
        val now = System.currentTimeMillis()
        val iterator = queue.iterator()
        while (iterator.hasNext()) {
            val item = iterator.next()
            if (item.completed || now > item.expiresAtMs) {
                iterator.remove()
                if (!item.completed) {
                    item.completed = true
                    try {
                        item.onResult(
                            false,
                            "সময় শেষ: Meta Business Suite চ্যাটে রিপ্লাই পাঠানো যায়নি (ড্যাশবোর্ডে Cloud API যুক্ত করলে ফোন লক থাকলেও ২৪/৭ চলবে)"
                        )
                    } catch (_: Exception) {
                    }
                }
            }
        }
        val uIter = unlockQueue.iterator()
        while (uIter.hasNext()) {
            val item = uIter.next()
            if (item.completed || now > item.expiresAtMs) {
                uIter.remove()
                item.completed = true
            }
        }
    }
}
