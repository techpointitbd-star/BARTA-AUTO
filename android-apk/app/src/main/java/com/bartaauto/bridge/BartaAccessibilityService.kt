package com.bartaauto.bridge

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.Locale

class BartaAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var tickScheduled = false
    private var unlockReceiverRegistered = false

    private val unlockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_USER_PRESENT && context != null) {
                handler.postDelayed({
                    MetaReplyBridge.flushQueuedAfterUnlock(context)
                }, 400L)
            }
        }
    }

    private val processRunnable = object : Runnable {
        override fun run() {
            tickScheduled = false
            val pending = MetaReplyBridge.currentPending() ?: return
            try {
                handlePendingReply(pending)
            } catch (_: Exception) {
            }
            if (MetaReplyBridge.currentPending() != null) {
                scheduleTick(380L)
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        MetaReplyBridge.activeService = this
        if (!unlockReceiverRegistered) {
            try {
                registerReceiver(unlockReceiver, IntentFilter(Intent.ACTION_USER_PRESENT))
                unlockReceiverRegistered = true
            } catch (_: Exception) {
            }
        }
        if (MetaReplyBridge.currentPending() != null) {
            scheduleTick(250L)
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pending = MetaReplyBridge.currentPending() ?: return
        val pkg = event?.packageName?.toString()
        if (pkg != null && MetaReplyBridge.isMetaBusinessPackage(pkg)) {
            scheduleTick(220L)
        } else if (System.currentTimeMillis() - pending.queuedAtMs > 500L) {
            scheduleTick(350L)
        }
    }

    override fun onInterrupt() {
        // Nothing persistent to cancel
    }

    override fun onDestroy() {
        handler.removeCallbacks(processRunnable)
        if (unlockReceiverRegistered) {
            try {
                unregisterReceiver(unlockReceiver)
            } catch (_: Exception) {
            }
            unlockReceiverRegistered = false
        }
        if (MetaReplyBridge.activeService === this) {
            MetaReplyBridge.activeService = null
        }
        super.onDestroy()
    }

    fun nudgeProcessor() {
        handler.post {
            scheduleTick(450L)
        }
    }

    private fun scheduleTick(delayMs: Long) {
        if (tickScheduled) return
        tickScheduled = true
        handler.postDelayed(processRunnable, delayMs)
    }

    private fun handlePendingReply(pending: MetaReplyBridge.PendingReply) {
        val now = System.currentTimeMillis()
        if (now > pending.expiresAtMs) {
            MetaReplyBridge.pruneExpired()
            return
        }

        val root = rootInActiveWindow ?: return
        val activePkg = root.packageName?.toString().orEmpty()
        if (!MetaReplyBridge.isMetaBusinessPackage(activePkg)) {
            return
        }

        // Step 1: If text was already inserted and Send was clicked, verify completion
        if (pending.state == "sending") {
            if (now - pending.sendClickedAtMs < 550L) return

            val inputAfter = findMessageInputNode(root)
            val currentText = inputAfter?.text?.toString()?.trim().orEmpty()
            val replyPrefix = pending.replyText.trim().take(20)
            val stillHasOurReply = replyPrefix.isNotEmpty() && currentText.contains(replyPrefix)

            if (stillHasOurReply && pending.sendRetries < 2) {
                val retryBtn = if (inputAfter != null) findSendButtonNode(root, inputAfter) else null
                if (retryBtn != null) {
                    pending.sendRetries++
                    pending.sendClickedAtMs = now
                    performClickOnNodeOrParent(retryBtn)
                    return
                }
            }

            MetaReplyBridge.finishCurrent(pending, true, "সফল")
            if (pending.openedByBridge) {
                handler.postDelayed({
                    try {
                        performGlobalAction(GLOBAL_ACTION_BACK)
                    } catch (_: Exception) {
                    }
                }, 420L)
            }
            return
        }

        // Step 2: Locate the message composer EditText
        val inputNode = findMessageInputNode(root)
        if (inputNode == null) {
            // Maybe Meta Business Suite opened on the Inbox list — try clicking the sender's thread ONCE
            if (!pending.clickedThreadOnce && now - pending.queuedAtMs > 700L) {
                val threadNode = findSenderThreadNode(root, pending.sender)
                if (threadNode != null) {
                    pending.clickedThreadOnce = true
                    performClickOnNodeOrParent(threadNode)
                }
            }
            return
        }

        // Step 3: Insert the AI reply text
        if (pending.state == "queued" || pending.state == "opening" || pending.state == "typing") {
            if (pending.textInsertedAtMs == 0L) {
                val inserted = insertReplyText(inputNode, pending.replyText)
                if (inserted) {
                    pending.state = "typing"
                    pending.textInsertedAtMs = now
                } else {
                    pending.insertRetries++
                    if (pending.insertRetries >= 5) {
                        MetaReplyBridge.finishCurrent(
                            pending,
                            false,
                            "Meta Business Suite মেসেজ বক্সে রিপ্লাই বসানো যায়নি"
                        )
                    }
                }
                return
            }

            // Wait briefly for the Send button to render & enable after typing
            if (now - pending.textInsertedAtMs < 480L) return

            val sendBtn = findSendButtonNode(root, inputNode)
            if (sendBtn != null) {
                val clicked = performClickOnNodeOrParent(sendBtn)
                if (clicked) {
                    pending.state = "sending"
                    pending.sendClickedAtMs = now
                    return
                }
            }

            // If Send button didn't show up yet and text might not have registered, retry once
            if (now - pending.textInsertedAtMs > 2600L && pending.insertRetries < 2) {
                pending.insertRetries++
                pending.textInsertedAtMs = 0L
                return
            }

            if (now - pending.textInsertedAtMs > 6000L) {
                MetaReplyBridge.finishCurrent(
                    pending,
                    false,
                    "Meta Business Suite-এ Send বাটন খুঁজে পাওয়া যায়নি (টেক্সট বক্সে রিপ্লাই বসানো আছে)"
                )
            }
        }
    }

    private fun insertReplyText(node: AccessibilityNodeInfo, replyText: String): Boolean {
        try {
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        } catch (_: Exception) {
        }

        // Method 1: Direct ACTION_SET_TEXT (cleanest, never alters clipboard)
        val setOk = try {
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, replyText)
            }
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        } catch (_: Exception) {
            false
        }

        if (setOk) {
            return true
        }

        // Method 2: Clipboard + ACTION_PASTE fallback (for React Native / custom inputs)
        return try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val prevClip = cm.primaryClip
            cm.setPrimaryClip(ClipData.newPlainText("Barta Auto Reply", replyText))
            val pasted = node.performAction(AccessibilityNodeInfo.ACTION_PASTE)
            if (prevClip != null && pasted) {
                handler.postDelayed({
                    try {
                        cm.setPrimaryClip(prevClip)
                    } catch (_: Exception) {
                    }
                }, 1200L)
            }
            pasted
        } catch (_: Exception) {
            false
        }
    }

    private fun findMessageInputNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val screenH = resources.displayMetrics.heightPixels
        val candidates = mutableListOf<Pair<AccessibilityNodeInfo, Int>>()

        fun walk(node: AccessibilityNodeInfo?) {
            if (node == null || !node.isVisibleToUser) return
            val cls = node.className?.toString().orEmpty()
            val isEdit = node.isEditable || cls == "android.widget.EditText"
            if (isEdit) {
                val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    node.hintText?.toString().orEmpty()
                } else {
                    ""
                }
                val desc = node.contentDescription?.toString().orEmpty()
                val resId = node.viewIdResourceName.orEmpty()
                val combined = "$hint $desc $resId".lowercase(Locale.ROOT)
                val isSearch = combined.contains("search") || combined.contains("খুঁজুন") ||
                    combined.contains("filter")
                if (!isSearch) {
                    val rect = Rect()
                    node.getBoundsInScreen(rect)
                    if (rect.width() > 60 && rect.height() > 20) {
                        var score = 0
                        if (rect.centerY() > screenH * 0.45) score += 50
                        if (rect.centerY() > screenH * 0.60) score += 30
                        if (combined.contains("message") || combined.contains("reply") ||
                            combined.contains("write") || combined.contains("type") ||
                            combined.contains("মেসেজ") || combined.contains("লিখুন") ||
                            combined.contains("উত্তর")
                        ) {
                            score += 40
                        }
                        if (node.isFocused) score += 10
                        candidates.add(Pair(node, score))
                    }
                }
            }
            for (i in 0 until node.childCount) {
                walk(node.getChild(i))
            }
        }

        walk(root)
        return candidates.maxByOrNull { it.second }?.first
    }

    private fun findSendButtonNode(
        root: AccessibilityNodeInfo,
        inputNode: AccessibilityNodeInfo
    ): AccessibilityNodeInfo? {
        val inputRect = Rect()
        inputNode.getBoundsInScreen(inputRect)
        val screenW = resources.displayMetrics.widthPixels

        val excludedKeywords = listOf(
            "like", "thumb", "sticker", "emoji", "photo", "image", "camera", "gallery",
            "voice", "audio", "mic", "gif", "attach", "more", "add", "saved", "quick",
            "লাইক", "ছবি", "ক্যামেরা", "ভয়েস", "ইমোজি", "স্টিকার", "মাইক্রোফোন"
        )
        val sendKeywords = listOf("send", "পাঠান", "সেন্ড", "submit")

        val exactMatches = mutableListOf<Pair<AccessibilityNodeInfo, Int>>()
        val positionalFallbacks = mutableListOf<Pair<AccessibilityNodeInfo, Int>>()

        fun walk(node: AccessibilityNodeInfo?) {
            if (node == null || !node.isVisibleToUser || !node.isEnabled) return
            if (node == inputNode) return

            val desc = node.contentDescription?.toString()?.trim().orEmpty()
            val text = node.text?.toString()?.trim().orEmpty()
            val resId = node.viewIdResourceName.orEmpty()
            val combined = "$desc $text $resId".lowercase(Locale.ROOT)
            val rect = Rect()
            node.getBoundsInScreen(rect)

            val isExcluded = excludedKeywords.any { combined.contains(it) }
            val hasSendWord = sendKeywords.any { combined.contains(it) }

            if (hasSendWord && !isExcluded && rect.width() > 20 && rect.height() > 20) {
                var score = 100
                if (desc.equals("send", ignoreCase = true) || desc == "পাঠান" ||
                    text.equals("send", ignoreCase = true) || text == "পাঠান"
                ) {
                    score += 50
                }
                if (rect.centerY() >= inputRect.top - 160 && rect.centerY() <= inputRect.bottom + 160) {
                    score += 40
                }
                if (rect.left >= inputRect.right - 60) {
                    score += 20
                }
                if (node.isClickable) score += 15
                exactMatches.add(Pair(node, score))
            }

            // Positional fallback: rightmost clickable button aligned vertically with the input box
            val cls = node.className?.toString().orEmpty()
            val isButtonLike = node.isClickable ||
                cls == "android.widget.ImageButton" ||
                cls == "android.widget.ImageView" ||
                cls == "android.widget.Button"
            val nearInputVertically = rect.centerY() >= inputRect.top - 90 &&
                rect.centerY() <= inputRect.bottom + 90
            val toRightOfInput = rect.left >= inputRect.right - 20 && rect.right <= screenW + 10
            val reasonableSize = rect.width() in 36..220 && rect.height() in 36..220

            if (isButtonLike && nearInputVertically && toRightOfInput && reasonableSize && !isExcluded) {
                positionalFallbacks.add(Pair(node, rect.right))
            }

            for (i in 0 until node.childCount) {
                walk(node.getChild(i))
            }
        }

        walk(root)
        exactMatches.maxByOrNull { it.second }?.first?.let { return it }
        return positionalFallbacks.maxByOrNull { it.second }?.first
    }

    private fun findSenderThreadNode(
        root: AccessibilityNodeInfo,
        sender: String
    ): AccessibilityNodeInfo? {
        val target = sender.trim().lowercase(Locale.ROOT)
        if (target.length < 2) return null

        var found: AccessibilityNodeInfo? = null
        fun walk(node: AccessibilityNodeInfo?) {
            if (node == null || found != null || !node.isVisibleToUser) return
            val text = node.text?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()
            val desc = node.contentDescription?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()
            if ((text.isNotEmpty() && (text == target || text.contains(target))) ||
                (desc.isNotEmpty() && desc.contains(target))
            ) {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                // Skip top toolbar area
                if (rect.top > 120) {
                    found = node
                    return
                }
            }
            for (i in 0 until node.childCount) {
                walk(node.getChild(i))
            }
        }

        walk(root)
        return found
    }

    private fun performClickOnNodeOrParent(node: AccessibilityNodeInfo): Boolean {
        var current: AccessibilityNodeInfo? = node
        var depth = 0
        while (current != null && depth < 4) {
            if (current.isClickable && current.isEnabled) {
                if (current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
            }
            current = current.parent
            depth++
        }
        return false
    }
}
