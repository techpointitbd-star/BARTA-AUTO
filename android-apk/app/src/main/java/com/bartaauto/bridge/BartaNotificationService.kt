package com.bartaauto.bridge

import android.app.ActivityOptions
import android.app.Notification
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class BartaNotificationService : NotificationListenerService() {

    private val executor = Executors.newFixedThreadPool(3)
    private val recentMessages = ConcurrentHashMap<String, Long>()
    private val senderCooldowns = ConcurrentHashMap<String, Long>()
    private val sentReplies = ConcurrentHashMap<String, Long>()
    @Volatile private var lastBridgeSyncAt: Long = 0L

    override fun onListenerConnected() {
        super.onListenerConnected()
        if (Prefs.lastReply(this).isBlank()) {
            recordStatus("লিসেনার চালু হয়েছে — নতুন মেসেজের অপেক্ষায়")
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        try {
            requestRebind(ComponentName(this, BartaNotificationService::class.java))
        } catch (_: Exception) {
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        maybeSyncBridgeFromServer()
        if (!Prefs.isEnabled(this)) return

        val pkg = sbn.packageName ?: return
        val pkgLower = pkg.lowercase(Locale.ROOT)
        val isWhatsappBusiness = pkgLower == "com.whatsapp.w4b"
        val isMetaBusiness = MetaReplyBridge.isMetaPackage(pkg)

        if (!isWhatsappBusiness && !isMetaBusiness) return
        if (isWhatsappBusiness && !Prefs.allowWhatsappBusiness(this)) return
        if (isMetaBusiness && !Prefs.allowMetaBusiness(this)) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = notification.extras ?: return
        val extracted = extractSenderAndMessage(extras)
        if (extracted == null) {
            recordStatus("স্কিপ ($pkg): নোটিফিকেশনে মেসেজ টেক্সট পাওয়া যায়নি (লক স্ক্রিনে প্রিভিউ অন আছে কি না দেখুন)")
            return
        }

        val sender = cleanSenderName(extracted.first)
        val message = extracted.second

        // Skip generic system placeholder notifications
        if (isSystemPlaceholder(message)) return

        val isGroup = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        } else {
            false
        }
        if (!isMetaBusiness && isGroup && Prefs.ignoreGroups(this)) {
            recordStatus("স্কিপ ($sender): গ্রুপ চ্যাটের মেসেজ বাদ দেওয়া হয়েছে")
            return
        }

        // Build full searchable context so Meta Business Suite multi-page notifications match cleanly
        val extraTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val extraConv = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()
        val extraSub = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val extraSummary = extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()?.trim().orEmpty()
        val extraText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val contextForFilter = listOf(sender, extraTitle, extraConv, extraSub, extraSummary, extraText)
            .filter { it.isNotEmpty() }
            .joinToString(" | ")
        val contextLower = contextForFilter.lowercase(Locale.ROOT)

        // Multi-page filter applies to Meta Business Suite; WhatsApp Business replies to all except blocklist
        if (isMetaBusiness) {
            val allowTokens = Prefs.allowedPages(this)
                .split(",")
                .map { it.trim().lowercase(Locale.ROOT) }
                .filter { it.isNotEmpty() }
            if (allowTokens.isNotEmpty() && allowTokens.none { contextLower.contains(it) }) {
                recordStatus("স্কিপ ($sender): নির্দিষ্ট পেইজ তালিকার বাইরে")
                return
            }
        }

        val blockTokens = Prefs.ignoredContacts(this)
            .split(",")
            .map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
        if (blockTokens.isNotEmpty() && blockTokens.any { contextLower.contains(it) }) {
            recordStatus("স্কিপ ($sender): ব্লক করা তালিকাভুক্ত চ্যাট")
            return
        }

        // Prevent replying to our own echoed reply notification
        val now = System.currentTimeMillis()
        val lastSent = sentReplies[message]
        if (lastSent != null && now - lastSent < 30_000L) return

        val replyAction = findReplyAction(notification)
        var useMetaAutoOpen = false
        if (replyAction == null) {
            if (isMetaBusiness) {
                val cloudRaw = Prefs.cloudMetaPages(this)
                val handledByCloud = cloudRaw.isNotBlank() && cloudRaw
                    .split("||")
                    .map { it.trim().lowercase(Locale.ROOT) }
                    .filter { it.isNotEmpty() }
                    .any { contextLower.contains(it) }
                if (handledByCloud) {
                    recordStatus("ক্লাউড API চালু আছে ($sender · Business Suite) — সার্ভার থেকেই অটো-রিপ্লাই যাবে")
                    return
                }
                if (!isAccessibilityServiceEnabled()) {
                    recordStatus("Meta Business Suite অটো-রিপ্লাইয়ের জন্য অ্যাপ থেকে Accessibility চালু করুন ($sender)")
                    return
                }
                if (notification.contentIntent == null) {
                    recordStatus("স্কিপ ($sender · Business Suite): নোটিফিকেশন ওপেন করার লিংক পাওয়া যায়নি")
                    return
                }
                useMetaAutoOpen = true
            } else {
                recordStatus("স্কিপ ($sender · $pkg): এই নোটিফিকেশনে Direct Reply বাটন নেই")
                return
            }
        }

        // Avoid duplicate notifications fired by Android within 3s (different messages reply immediately)
        val dedupKey = "$pkg|$sender|$message"
        val lastSame = recentMessages[dedupKey]
        if (lastSame != null && now - lastSame < 3_000L) return
        recentMessages[dedupKey] = now

        // Respect per-sender cooldown (only updated after a reply actually succeeds)
        val cooldownMs = Prefs.cooldownMs(this)
        val senderKey = "$pkg|$sender"
        val lastReplyAt = senderCooldowns[senderKey]
        if (cooldownMs > 0L && lastReplyAt != null && now - lastReplyAt < cooldownMs) {
            recordStatus("বিরতি ($sender): কিছুক্ষণ আগেই রিপ্লাই পাঠানো হয়েছে")
            return
        }

        if (recentMessages.size > 300) recentMessages.clear()
        if (senderCooldowns.size > 300) senderCooldowns.clear()
        if (sentReplies.size > 300) sentReplies.clear()

        val targetUrl = Prefs.webhookUrl(this)
        if (!targetUrl.startsWith("https://")) {
            recentMessages.remove(dedupKey)
            recordStatus("ত্রুটি: সঠিক https:// সার্ভার লিংক সেট করা নেই")
            return
        }

        val mediaInfo = extractMediaHint(extras, message)
        recordStatus("মেসেজ পাওয়া গেছে ($sender): $message — উত্তর আনা হচ্ছে...")

        executor.execute {
            val payload = JSONObject().apply {
                put("app", pkg)
                put("sender", sender)
                put("context", contextForFilter)
                put("message", message)
                put("isGroup", isGroup)
                if (mediaInfo.first != "text") {
                    put("mediaType", mediaInfo.first)
                }
                if (!mediaInfo.second.isNullOrBlank()) {
                    put("mediaBase64", mediaInfo.second)
                    put("mediaMimeType", "image/jpeg")
                }
            }.toString()

            var lastError: Exception? = null
            for (attempt in 0..1) {
                var conn: HttpURLConnection? = null
                try {
                    if (attempt == 1) {
                        recordStatus("পুনরায় চেষ্টা করা হচ্ছে ($sender) — সার্ভার চালু হচ্ছে...")
                        Thread.sleep(1500L)
                    }

                    conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 15000
                        readTimeout = 45000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                        setRequestProperty("Connection", "close")
                    }

                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                        writer.write(payload)
                        writer.flush()
                    }

                    val code = conn.responseCode
                    val bodyStream = if (code in 200..299) conn.inputStream else conn.errorStream
                    val responseText = bodyStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                    conn.disconnect()
                    conn = null

                    if (code !in 200..299) {
                        if (code in 502..504 && attempt == 0) {
                            lastError = IOException("HTTP $code")
                            continue
                        }
                        recentMessages.remove(dedupKey)
                        recordStatus("সার্ভার ত্রুটি ($code): ${responseText.take(120)}")
                        return@execute
                    }

                    val json = JSONObject(responseText)
                    val skipped = json.optBoolean("skipped", false)
                    val replyText = json.optString("reply", "").trim()

                    if (skipped) {
                        recordStatus("সার্ভার স্কিপ করেছে ($sender): ${json.optString("reason")}")
                        return@execute
                    }

                    if (replyText.isNotEmpty()) {
                        if (replyAction != null) {
                            val sentOk = sendDirectReply(replyAction, replyText)
                            if (sentOk) {
                                sentReplies[replyText] = System.currentTimeMillis()
                                senderCooldowns[senderKey] = System.currentTimeMillis()
                                recordStatus("সফল ($sender · ${if (isMetaBusiness) "Business Suite" else "WA Business"})\nমেসেজ: $message\nরিপ্লাই: $replyText")
                            } else {
                                recentMessages.remove(dedupKey)
                                recordStatus("ত্রুটি ($sender · $pkg): Direct Reply পাঠানো যায়নি (নোটিফিকেশনটি বন্ধ হয়ে গেছে বা অনুমতি নেই)")
                            }
                        } else if (useMetaAutoOpen && notification.contentIntent != null) {
                            try {
                                MetaReplyBridge.enqueue(pkg, sender, message, replyText)
                                if (Build.VERSION.SDK_INT >= 34) {
                                    val opts = ActivityOptions.makeBasic()
                                    opts.pendingIntentBackgroundActivityStartMode =
                                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                                    notification.contentIntent.send(
                                        this@BartaNotificationService,
                                        0,
                                        null,
                                        null,
                                        null,
                                        null,
                                        opts.toBundle()
                                    )
                                } else {
                                    notification.contentIntent.send()
                                }
                                sentReplies[replyText] = System.currentTimeMillis()
                                senderCooldowns[senderKey] = System.currentTimeMillis()
                                recordStatus("Business Suite ওপেন করে রিপ্লাই পাঠানো হচ্ছে ($sender)...")
                            } catch (e: Exception) {
                                MetaReplyBridge.clear()
                                recentMessages.remove(dedupKey)
                                recordStatus("ত্রুটি ($sender · Business Suite): চ্যাট ওপেন করা যায়নি (${e.message ?: "অজানা সমস্যা"})")
                            }
                        }
                    } else {
                        recentMessages.remove(dedupKey)
                        recordStatus("সার্ভার থেকে খালি রিপ্লাই এসেছে ($sender)")
                    }
                    return@execute
                } catch (e: SocketTimeoutException) {
                    lastError = e
                } catch (e: IOException) {
                    lastError = e
                } catch (e: Exception) {
                    recentMessages.remove(dedupKey)
                    recordStatus("ত্রুটি ($sender): ${e.message ?: "অজানা সমস্যা"}")
                    return@execute
                } finally {
                    try {
                        conn?.disconnect()
                    } catch (_: Exception) {
                    }
                }
            }

            recentMessages.remove(dedupKey)
            val errDetail = if (lastError is SocketTimeoutException) {
                "সার্ভার সাড়া দিতে দেরি করেছে (timeout)"
            } else {
                lastError?.message ?: "নেটওয়ার্ক সমস্যা"
            }
            recordStatus("ত্রুটি ($sender): $errDetail")
        }
    }

    private fun cleanSenderName(raw: String): String {
        val trimmed = raw.trim()
        val parts = trimmed.split(": ").map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.size >= 2 && parts.size % 2 == 0) {
            val half = parts.size / 2
            val firstHalf = parts.subList(0, half).joinToString(": ")
            val secondHalf = parts.subList(half, parts.size).joinToString(": ")
            if (firstHalf.equals(secondHalf, ignoreCase = true)) {
                return firstHalf
            }
        }
        return trimmed
    }

    private fun extractSenderAndMessage(extras: Bundle): Pair<String, String>? {
        val defaultTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val convTitle = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()

        // 1. Prefer MessagingStyle EXTRA_MESSAGES (latest incoming text on modern WhatsApp/Messenger)
        @Suppress("DEPRECATION")
        val rawMessages = extras.getParcelableArray(Notification.EXTRA_MESSAGES)
        if (!rawMessages.isNullOrEmpty()) {
            val lastBundle = rawMessages.lastOrNull() as? Bundle
            if (lastBundle != null) {
                val msgText = lastBundle.getCharSequence("text")?.toString()?.trim().orEmpty()
                val msgSender = lastBundle.getCharSequence("sender")?.toString()?.trim().orEmpty()
                val finalSender = msgSender.ifEmpty { convTitle.ifEmpty { defaultTitle } }
                if (finalSender.isNotEmpty() && msgText.isNotEmpty()) {
                    return Pair(finalSender, msgText)
                }
            }
        }

        // 2. Fallback to EXTRA_BIG_TEXT / EXTRA_TEXT
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val plainText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val text = plainText.ifEmpty { bigText }
        val sender = defaultTitle.ifEmpty { convTitle }
        if (sender.isNotEmpty() && text.isNotEmpty()) {
            return Pair(sender, text)
        }

        // 3. Fallback to EXTRA_TEXT_LINES
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
        if (!lines.isNullOrEmpty() && sender.isNotEmpty()) {
            val lastLine = lines.lastOrNull()?.toString()?.trim().orEmpty()
            if (lastLine.isNotEmpty()) return Pair(sender, lastLine)
        }

        return null
    }

    private fun isSystemPlaceholder(text: String): Boolean {
        val lower = text.lowercase(Locale.ROOT)
        return lower == "contents hidden" ||
            lower == "checking for new messages" ||
            lower.endsWith("new messages") ||
            lower == "incoming voice call" ||
            lower == "incoming video call" ||
            lower == "ongoing call"
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        val directActions = notification.actions ?: emptyArray()
        val wearableActions = Notification.WearableExtender(notification).actions.toTypedArray()
        val allActions = directActions + wearableActions

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            allActions.firstOrNull { action ->
                action.semanticAction == Notification.Action.SEMANTIC_ACTION_REPLY &&
                    !action.remoteInputs.isNullOrEmpty()
            }?.let { return it }
        }

        allActions.firstOrNull { action ->
            val inputs = action.remoteInputs
            inputs != null && inputs.any { it.allowFreeFormInput }
        }?.let { return it }

        return allActions.firstOrNull { action ->
            !action.remoteInputs.isNullOrEmpty()
        }
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        if (MetaReplyBridge.isServiceConnected()) return true
        return try {
            val cn = ComponentName(this, BartaAccessibilityService::class.java)
            val flat = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
            flat != null && (flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString()))
        } catch (_: Exception) {
            false
        }
    }

    private fun sendDirectReply(action: Notification.Action, replyText: String): Boolean {
        return try {
            val remoteInputs = action.remoteInputs ?: return false
            val intent = Intent()
            val bundle = Bundle()
            for (input in remoteInputs) {
                bundle.putCharSequence(input.resultKey, replyText)
            }
            RemoteInput.addResultsToIntent(remoteInputs, intent, bundle)
            action.actionIntent.send(this, 0, intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun maybeSyncBridgeFromServer() {
        val now = System.currentTimeMillis()
        if (now - lastBridgeSyncAt < 25_000L) return
        lastBridgeSyncAt = now
        val raw = Prefs.webhookUrl(this)
        if (!raw.startsWith("https://")) return
        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                val uri = Uri.parse(raw)
                val base = "${uri.scheme}://${uri.authority}"
                val token = URLEncoder.encode(uri.getQueryParameter("token").orEmpty(), "UTF-8")
                val connection = (URL("$base/api/mobile/bridge?token=$token").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8000
                    readTimeout = 10000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Connection", "close")
                }
                conn = connection
                if (connection.responseCode in 200..299) {
                    val text = connection.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    val j = JSONObject(text)
                    if (j.has("enabled")) Prefs.setEnabled(this, j.optBoolean("enabled", true))
                    Prefs.setAllowWhatsapp(this, false)
                    if (j.has("allowWhatsappBusiness")) Prefs.setAllowWhatsappBusiness(this, j.optBoolean("allowWhatsappBusiness", true))
                    Prefs.setAllowMessenger(this, false)
                    if (j.has("allowMetaBusiness")) Prefs.setAllowMetaBusiness(this, j.optBoolean("allowMetaBusiness", true))
                    if (j.has("ignoreGroups")) Prefs.setIgnoreGroups(this, j.optBoolean("ignoreGroups", true))
                    if (j.has("allowedPages")) Prefs.setAllowedPages(this, j.optString("allowedPages", ""))
                    if (j.has("ignoredContacts")) Prefs.setIgnoredContacts(this, j.optString("ignoredContacts", ""))
                    if (j.has("cooldownSeconds")) Prefs.setCooldownMs(this, j.optInt("cooldownSeconds", 0).coerceAtLeast(0) * 1000L)
                    if (j.has("cloudMetaPageNames")) {
                        val arr = j.optJSONArray("cloudMetaPageNames")
                        val names = mutableListOf<String>()
                        if (arr != null) {
                            for (i in 0 until arr.length()) {
                                val n = arr.optString(i, "").trim()
                                if (n.isNotEmpty()) names.add(n)
                            }
                        }
                        Prefs.setCloudMetaPages(this, names.joinToString("||"))
                    }
                }
            } catch (_: Exception) {
                // Silent background sync failure; retry on next notification
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun extractMediaHint(extras: Bundle, message: String): Pair<String, String?> {
        val lower = message.lowercase(Locale.ROOT)
        val isPhotoText = lower.contains("📷") || lower.contains("photo") || lower.contains("image") ||
            lower.contains("ছবি")
        val isVoiceText = lower.contains("🎤") || lower.contains("voice") || lower.contains("audio") ||
            lower.contains("ভয়েস")
        val isVideoText = lower.contains("🎥") || lower.contains("video") || lower.contains("ভিডিও")

        val bmp: Bitmap? = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                extras.getParcelable(Notification.EXTRA_PICTURE, Bitmap::class.java)
            } else {
                @Suppress("DEPRECATION")
                extras.getParcelable<Bitmap>(Notification.EXTRA_PICTURE)
            }
        } catch (_: Exception) {
            null
        }

        if (bmp != null) {
            try {
                val maxSide = 768
                val scaled = if (bmp.width > maxSide || bmp.height > maxSide) {
                    val ratio = minOf(maxSide.toFloat() / bmp.width, maxSide.toFloat() / bmp.height)
                    Bitmap.createScaledBitmap(
                        bmp,
                        (bmp.width * ratio).toInt().coerceAtLeast(1),
                        (bmp.height * ratio).toInt().coerceAtLeast(1),
                        true
                    )
                } else {
                    bmp
                }
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                return Pair("image", b64)
            } catch (_: Exception) {
            }
        }

        if (isPhotoText) return Pair("image", null)
        if (isVoiceText) return Pair("voice", null)
        if (isVideoText) return Pair("video", null)
        return Pair("text", null)
    }

    private fun recordStatus(text: String) {
        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        Prefs.setLastReply(this, "$time · $text")
        sendBroadcast(Intent(Prefs.ACTION_REPLY_LOGGED).setPackage(packageName))
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
