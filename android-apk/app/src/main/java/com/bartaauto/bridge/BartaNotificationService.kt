package com.bartaauto.bridge

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class BartaNotificationService : NotificationListenerService() {

    private val executor = Executors.newSingleThreadExecutor()
    private val recentMessages = ConcurrentHashMap<String, Long>()
    private val senderCooldowns = ConcurrentHashMap<String, Long>()

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (!Prefs.isEnabled(this)) return

        val pkg = sbn.packageName ?: return
        val isWhatsapp = pkg == "com.whatsapp" || pkg == "com.whatsapp.w4b"
        val isMessenger = pkg == "com.facebook.orca"
        if (!isWhatsapp && !isMessenger) return
        if (isWhatsapp && !Prefs.allowWhatsapp(this)) return
        if (isMessenger && !Prefs.allowMessenger(this)) return

        val notification = sbn.notification ?: return
        // Ignore bundled summary notifications
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: return
        val message = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: return
        if (sender.isEmpty() || message.isEmpty()) return

        val isGroup = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        if (isGroup && Prefs.ignoreGroups(this)) return

        val replyAction = findReplyAction(notification) ?: return

        // Avoid duplicate notifications fired by Android within 10s
        val now = System.currentTimeMillis()
        val dedupKey = "$pkg|$sender|$message"
        val lastSame = recentMessages[dedupKey]
        if (lastSame != null && now - lastSame < 10_000L) return
        recentMessages[dedupKey] = now

        // Avoid spam loops per sender
        val cooldownMs = Prefs.cooldownMs(this)
        val senderKey = "$pkg|$sender"
        val lastReplyAt = senderCooldowns[senderKey]
        if (cooldownMs > 0L && lastReplyAt != null && now - lastReplyAt < cooldownMs) return
        senderCooldowns[senderKey] = now

        if (recentMessages.size > 300) recentMessages.clear()
        if (senderCooldowns.size > 300) senderCooldowns.clear()

        val targetUrl = Prefs.webhookUrl(this)
        if (!targetUrl.startsWith("https://")) return

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", pkg)
                    put("sender", sender)
                    put("message", message)
                    put("isGroup", isGroup)
                }

                val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 20000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                val code = conn.responseCode
                if (code in 200..299) {
                    val responseText = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    val json = JSONObject(responseText)
                    val skipped = json.optBoolean("skipped", false)
                    val replyText = json.optString("reply", "").trim()
                    if (!skipped && replyText.isNotEmpty()) {
                        sendDirectReply(replyAction, replyText)
                        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                        val summary = "$time · $sender\nমেসেজ: $message\nরিপ্লাই: $replyText"
                        Prefs.setLastReply(this, summary)
                        sendBroadcast(Intent(Prefs.ACTION_REPLY_LOGGED).setPackage(packageName))
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        notification.actions?.firstOrNull { action ->
            val inputs = action.remoteInputs
            inputs != null && inputs.any { it.allowFreeFormInput }
        }?.let { return it }

        // Fallback for WearableExtender actions used by some WhatsApp/Messenger versions
        val wearableActions = Notification.WearableExtender(notification).actions
        return wearableActions.firstOrNull { action ->
            val inputs = action.remoteInputs
            inputs != null && inputs.any { it.allowFreeFormInput }
        }
    }

    private fun sendDirectReply(action: Notification.Action, replyText: String) {
        val remoteInputs = action.remoteInputs ?: return
        val intent = Intent()
        val bundle = Bundle()
        for (input in remoteInputs) {
            bundle.putCharSequence(input.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(remoteInputs, intent, bundle)
        action.actionIntent.send(this, 0, intent)
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
