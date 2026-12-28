package com.bartaauto.bridge

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class BartaAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    @Volatile private var isSending: Boolean = false
    @Volatile private var sendingStartedAt: Long = 0L
    @Volatile private var lastAttemptAt: Long = 0L

    private fun clearStaleSendingLock() {
        if (isSending && System.currentTimeMillis() - sendingStartedAt > 6_000L) {
            isSending = false
            sendingStartedAt = 0L
        }
    }

    private val retryRunnable = object : Runnable {
        override fun run() {
            clearStaleSendingLock()
            val pending = MetaReplyBridge.peekFresh() ?: return
            if (isSending) return
            attemptFillAndSend(pending, attempt = 0)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        isSending = false
        sendingStartedAt = 0L
        MetaReplyBridge.setServiceConnected(true)
    }

    override fun onUnbind(intent: Intent?): Boolean {
        isSending = false
        sendingStartedAt = 0L
        MetaReplyBridge.setServiceConnected(false)
        handler.removeCallbacksAndMessages(null)
        return super.onUnbind(intent)
    }

    override fun onInterrupt() {
        isSending = false
        sendingStartedAt = 0L
    }

    override fun onDestroy() {
        isSending = false
        sendingStartedAt = 0L
        MetaReplyBridge.setServiceConnected(false)
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        clearStaleSendingLock()
        val pending = MetaReplyBridge.peekFresh() ?: return
        val pkg = event?.packageName?.toString()
        if (!MetaReplyBridge.isMetaPackage(pkg)) return
        if (isSending) return

        val type = event?.eventType ?: return
        if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
            type != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED &&
            type != AccessibilityEvent.TYPE_VIEW_FOCUSED
        ) {
            return
        }

        val now = System.currentTimeMillis()
        if (now - lastAttemptAt < 250L) return
        lastAttemptAt = now

        handler.removeCallbacks(retryRunnable)
        handler.postDelayed(retryRunnable, 300L)
    }

    private fun attemptFillAndSend(pending: MetaReplyBridge.PendingReply, attempt: Int) {
        clearStaleSendingLock()
        if (isSending) return
        val fresh = MetaReplyBridge.peekFresh() ?: return
        if (fresh.queuedAt != pending.queuedAt) return

        val root = rootInActiveWindow
        if (root == null || !MetaReplyBridge.isMetaPackage(root.packageName?.toString())) {
            scheduleRetry(pending, attempt)
            return
        }

        val inputNode = findReplyInputNode(root)
        if (inputNode == null) {
            scheduleRetry(pending, attempt)
            return
        }

        isSending = true
        sendingStartedAt = System.currentTimeMillis()
        try {
            inputNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            inputNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            val args = Bundle().apply {
                putCharSequence(
                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                    pending.replyText
                )
            }
            val setOk = inputNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            if (!setOk) {
                isSending = false
                sendingStartedAt = 0L
                scheduleRetry(pending, attempt)
                return
            }

            // Wait briefly for the Send button to appear/enable after text is inserted
            handler.postDelayed({
                try {
                    val activeRoot = rootInActiveWindow
                    val sendNode = if (activeRoot != null) findSendButton(activeRoot) else null
                    val clicked = sendNode?.let { clickNodeOrParent(it) } ?: false
                    if (clicked) {
                        MetaReplyBridge.clear()
                        recordStatus("সফল (${pending.sender} · Business Suite অটো-ওপেন)\nমেসেজ: ${pending.originalMessage}\nরিপ্লাই: ${pending.replyText}")
                        handler.postDelayed({
                            try {
                                performGlobalAction(GLOBAL_ACTION_BACK)
                            } catch (_: Exception) {
                            }
                            isSending = false
                            sendingStartedAt = 0L
                        }, 450L)
                    } else {
                        isSending = false
                        sendingStartedAt = 0L
                        if (attempt < 10) {
                            scheduleRetry(pending, attempt + 1)
                        } else {
                            MetaReplyBridge.clear()
                            recordStatus("ত্রুটি (${pending.sender} · Business Suite): টেক্সট বসানো হয়েছে কিন্তু Send বাটন পাওয়া যায়নি")
                        }
                    }
                } catch (_: Exception) {
                    isSending = false
                    sendingStartedAt = 0L
                    scheduleRetry(pending, attempt)
                }
            }, 380L)
        } catch (_: Exception) {
            isSending = false
            sendingStartedAt = 0L
            scheduleRetry(pending, attempt)
        }
    }

    private fun scheduleRetry(pending: MetaReplyBridge.PendingReply, attempt: Int) {
        if (attempt >= 14 || MetaReplyBridge.peekFresh() == null) return
        handler.postDelayed({ attemptFillAndSend(pending, attempt + 1) }, 500L)
    }

    private fun findReplyInputNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val candidates = mutableListOf<AccessibilityNodeInfo>()
        collectEditableNodes(root, candidates)
        return candidates.lastOrNull { node ->
            val hint = (node.hintText?.toString().orEmpty() + " " + node.contentDescription?.toString().orEmpty())
                .lowercase(Locale.ROOT)
            !hint.contains("search") && !hint.contains("সার্চ") && !hint.contains("খুঁজুন")
        }
    }

    private fun collectEditableNodes(node: AccessibilityNodeInfo?, out: MutableList<AccessibilityNodeInfo>) {
        if (node == null) return
        val cls = node.className?.toString().orEmpty()
        if (node.isVisibleToUser && (node.isEditable || cls == "android.widget.EditText")) {
            out.add(node)
        }
        for (i in 0 until node.childCount) {
            collectEditableNodes(node.getChild(i), out)
        }
    }

    private fun findSendButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val matches = mutableListOf<AccessibilityNodeInfo>()
        collectSendNodes(root, matches)
        return matches.firstOrNull { it.isEnabled && it.isVisibleToUser }
    }

    private fun collectSendNodes(node: AccessibilityNodeInfo?, out: MutableList<AccessibilityNodeInfo>) {
        if (node == null) return
        val text = node.text?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val desc = node.contentDescription?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val viewId = node.viewIdResourceName?.trim()?.lowercase(Locale.ROOT).orEmpty()

        val looksLikeSend = text == "send" || text == "পাঠান" ||
            desc == "send" || desc == "send message" || desc == "পাঠান" ||
            desc.contains("send button") || desc.contains("মেসেজ পাঠান") ||
            (desc.contains("send") && !desc.contains("sender") && !desc.contains("resend") && node.isClickable) ||
            (viewId.contains("send") && !viewId.contains("sender") && !viewId.contains("resend"))

        if (looksLikeSend && node.isVisibleToUser && !node.isEditable) {
            out.add(node)
        }
        for (i in 0 until node.childCount) {
            collectSendNodes(node.getChild(i), out)
        }
    }

    private fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {
        var current: AccessibilityNodeInfo? = node
        var depth = 0
        while (current != null && depth < 4) {
            if (current.isClickable && current.isEnabled) {
                if (current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            }
            current = current.parent
            depth++
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    private fun recordStatus(text: String) {
        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        Prefs.setLastReply(this, "$time · $text")
        sendBroadcast(Intent(Prefs.ACTION_REPLY_LOGGED).setPackage(packageName))
    }
}
