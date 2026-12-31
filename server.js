// server.ts
import "dotenv/config";
import crypto2 from "crypto";
import fs2 from "fs";
import path2 from "path";
import { Readable } from "stream";
import express from "express";
import { GoogleGenAI } from "@google/genai";

// server-android-template.ts
import JSZip from "jszip";
function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "\\'");
}
function escapeKotlinString(value) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$").replace(/\r|\n/g, " ");
}
var STATIC_FILES = {
  ".github/workflows/build-apk.yml": `name: Build Barta Auto APK

on:
  push:
    branches: [ main, master ]
    paths:
      - 'android-apk/**'
      - '.github/workflows/build-apk.yml'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: android-apk
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Inject optional webhook URL from GitHub Secret
        env:
          BARTA_WEBHOOK_URL: \${{ secrets.BARTA_WEBHOOK_URL }}
        run: |
          if [ -n "$BARTA_WEBHOOK_URL" ]; then
            python3 -c 'import os, xml.etree.ElementTree as ET; p="app/src/main/res/values/strings.xml"; t=ET.parse(p); [setattr(n,"text",os.environ["BARTA_WEBHOOK_URL"].strip()) for n in t.getroot().findall("string") if n.attrib.get("name")=="default_webhook_url"]; t.write(p, encoding="utf-8", xml_declaration=True)'
          fi

      - name: Read app version from Gradle
        id: appver
        run: |
          VERSION_CODE=$(grep -oP 'versionCode\\s*=\\s*\\K\\d+' app/build.gradle.kts | head -n1)
          VERSION_NAME=$(grep -oP 'versionName\\s*=\\s*"\\K[^"]+' app/build.gradle.kts | head -n1)
          echo "code=\${VERSION_CODE:-1}" >> "$GITHUB_OUTPUT"
          echo "name=\${VERSION_NAME:-1.0.0}" >> "$GITHUB_OUTPUT"
          echo "tag=v\${VERSION_NAME:-1.0.0}-b\${VERSION_CODE:-1}" >> "$GITHUB_OUTPUT"

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Restore consistent debug keystore (for seamless in-app updates)
        id: ks_cache
        uses: actions/cache@v4
        with:
          path: ~/.android/debug.keystore
          key: barta-auto-debug-keystore-v2
          restore-keys: |
            barta-auto-debug-keystore-

      - name: Ensure debug keystore exists and log SHA-256 fingerprint
        id: ks
        env:
          ANDROID_KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
        run: |
          mkdir -p ~/.android
          if [ -n "$ANDROID_KEYSTORE_BASE64" ]; then
            echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > ~/.android/debug.keystore
            echo "Using permanent signing keystore from ANDROID_KEYSTORE_BASE64 secret."
          elif [ ! -f ~/.android/debug.keystore ]; then
            echo "::warning::No ANDROID_KEYSTORE_BASE64 secret or cached keystore found! Generating a new keystore. If users see a package conflict, uninstall the old APK once before installing this build, then store this keystore in ANDROID_KEYSTORE_BASE64 to make updates permanent."
            keytool -genkeypair -v -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Barta Auto,O=Barta Auto,C=BD"
          else
            echo "Using cached debug keystore from GitHub Actions cache."
          fi
          KS_INFO=$(keytool -list -v -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey)
          echo "$KS_INFO" | grep -E "SHA256:|Owner:|Valid from:" || true
          SHA256=$(echo "$KS_INFO" | grep -m1 "SHA256:" | sed 's/.*SHA256:[[:space:]]*//')
          echo "sha256=\${SHA256}" >> "$GITHUB_OUTPUT"

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.10.2'

      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon

      - name: Rename release APK asset
        run: cp app/build/outputs/apk/debug/app-debug.apk app/build/outputs/apk/debug/barta-auto-latest.apk

      - name: Publish GitHub Release for in-app auto-update
        uses: softprops/action-gh-release@v2
        with:
          tag_name: \${{ steps.appver.outputs.tag }}
          name: "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB v\${{ steps.appver.outputs.name }}"
          make_latest: "true"
          body: |
            VERSION_CODE:\${{ steps.appver.outputs.code }}
            SIGNING_SHA256:\${{ steps.ks.outputs.sha256 }}
            - \u09AB\u09BF\u0989\u099A\u09BE\u09B0\u09BF\u09B8\u09CD\u099F\u09BF\u0995 Obsidian \u09A1\u09BE\u09B0\u09CD\u0995 UI \u0993 \u09AC\u099F\u09AE \u09A8\u09C7\u09AD\u09BF\u0997\u09C7\u09B6\u09A8 \u09A1\u0995
            - \u09AE\u09BE\u09B8\u09CD\u099F\u09BE\u09B0 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0995\u09A8\u09CD\u099F\u09CD\u09B0\u09CB\u09B2 (AI \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987, \u09AB\u09BE\u09B8\u09CD\u099F FAQ, MOQ, \u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F \u09B9\u09CB\u09B2\u09CD\u09A1)
            - \u09E7-\u0995\u09CD\u09B2\u09BF\u0995 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09AC\u09C1\u0995\u09BF\u0982 (\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u0993 \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF)
          files: |
            android-apk/app/build/outputs/apk/debug/barta-auto-latest.apk
            android-apk/app/build/outputs/apk/debug/app-debug.apk

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: barta-auto-apk
          path: android-apk/app/build/outputs/apk/debug/app-debug.apk
          retention-days: 30
`,
  "README_BANGLA.md": "# \u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB v2.0.0 \u2014 Android \u0985\u09CD\u09AF\u09BE\u09AA\n\n## APK \u09AC\u09BF\u09B2\u09CD\u09A1\n1. GitHub-\u098F \u098F\u0987 \u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F \u0986\u09AA\u09B2\u09CB\u09A1 \u0995\u09B0\u09C1\u09A8 (`.github/workflows/build-apk.yml` \u09B8\u09B9)\u0964\n2. **Actions** \u099F\u09CD\u09AF\u09BE\u09AC \u09A5\u09C7\u0995\u09C7 **Build Barta Auto APK** \u099A\u09BE\u09B2\u09C1 \u09B9\u09B2\u09C7 \u09E8\u2013\u09E9 \u09AE\u09BF\u09A8\u09BF\u099F\u09C7\u0987 `barta-auto-latest.apk` \u09A4\u09C8\u09B0\u09BF \u09B9\u09AC\u09C7\u0964\n3. \u0985\u09A5\u09AC\u09BE Android Studio-\u09A4\u09C7 `android-apk` \u09AB\u09CB\u09B2\u09CD\u09A1\u09BE\u09B0 \u0996\u09C1\u09B2\u09C7 **Build \u2192 Build APK(s)** \u09A6\u09BF\u09A8\u0964\n\n## \u09B8\u09C7\u099F\u0986\u09AA\n1. \u0985\u09CD\u09AF\u09BE\u09AA \u0996\u09C1\u09B2\u09C7 **\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u0985\u09A8\u09C1\u09AE\u09A4\u09BF** \u0993 **Meta Accessibility** \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8\u0964\n2. \u09AC\u09CD\u09AF\u09BE\u099F\u09BE\u09B0\u09BF \u09B8\u09C7\u099F\u09BF\u0982\u09B8\u09C7 **Unrestricted** \u0995\u09B0\u09C1\u09A8\u0964\n3. **\u09B8\u09C7\u099F\u09BF\u0982\u09B8** \u099F\u09CD\u09AF\u09BE\u09AC\u09C7 Webhook \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD \u0995\u09B0\u09C7 **\u099F\u09C7\u09B8\u09CD\u099F** \u0995\u09B0\u09C1\u09A8\u0964\n",
  "app/build.gradle.kts": 'plugins {\n    id("com.android.application")\n    id("org.jetbrains.kotlin.android")\n}\n\nandroid {\n    namespace = "com.bartaauto.bridge"\n    compileSdk = 35\n\n    defaultConfig {\n        applicationId = "com.bartaauto.bridge"\n        minSdk = 24\n        targetSdk = 35\n        versionCode = 18\n        versionName = "2.0.0"\n    }\n\n    signingConfigs {\n        getByName("debug") {\n            val sharedKeystore = file("${System.getProperty("user.home")}/.android/debug.keystore")\n            if (sharedKeystore.exists()) {\n                storeFile = sharedKeystore\n                storePassword = "android"\n                keyAlias = "androiddebugkey"\n                keyPassword = "android"\n            }\n        }\n    }\n\n    buildTypes {\n        debug {\n            signingConfig = signingConfigs.getByName("debug")\n        }\n        release {\n            isMinifyEnabled = false\n        }\n    }\n\n    compileOptions {\n        sourceCompatibility = JavaVersion.VERSION_17\n        targetCompatibility = JavaVersion.VERSION_17\n    }\n\n    kotlinOptions {\n        jvmTarget = "17"\n    }\n}\n\ndependencies {\n    implementation("androidx.core:core-ktx:1.15.0")\n    implementation("androidx.appcompat:appcompat:1.7.0")\n}\n',
  "app/src/main/AndroidManifest.xml": '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n\n    <uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n\n    <application\n        android:allowBackup="true"\n        android:label="@string/app_name"\n        android:supportsRtl="true"\n        android:usesCleartextTraffic="false"\n        android:theme="@style/Theme.BartaAuto">\n\n        <activity\n            android:name=".MainActivity"\n            android:exported="true">\n            <intent-filter>\n                <action android:name="android.intent.action.MAIN" />\n                <category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>\n        </activity>\n\n        <service\n            android:name=".BartaNotificationService"\n            android:label="@string/service_label"\n            android:exported="true"\n            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">\n            <intent-filter>\n                <action android:name="android.service.notification.NotificationListenerService" />\n            </intent-filter>\n        </service>\n\n        <service\n            android:name=".BartaAccessibilityService"\n            android:label="@string/accessibility_service_label"\n            android:exported="true"\n            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">\n            <intent-filter>\n                <action android:name="android.accessibilityservice.AccessibilityService" />\n            </intent-filter>\n            <meta-data\n                android:name="android.accessibilityservice"\n                android:resource="@xml/accessibility_service_config" />\n        </service>\n\n        <provider\n            android:name="androidx.core.content.FileProvider"\n            android:authorities="${applicationId}.fileprovider"\n            android:exported="false"\n            android:grantUriPermissions="true">\n            <meta-data\n                android:name="android.support.FILE_PROVIDER_PATHS"\n                android:resource="@xml/file_paths" />\n        </provider>\n\n    </application>\n</manifest>\n',
  "app/src/main/java/com/bartaauto/bridge/BartaAccessibilityService.kt": 'package com.bartaauto.bridge\n\nimport android.accessibilityservice.AccessibilityService\nimport android.content.Intent\nimport android.os.Bundle\nimport android.os.Handler\nimport android.os.Looper\nimport android.view.accessibility.AccessibilityEvent\nimport android.view.accessibility.AccessibilityNodeInfo\nimport java.text.SimpleDateFormat\nimport java.util.Date\nimport java.util.Locale\n\nclass BartaAccessibilityService : AccessibilityService() {\n\n    private val handler = Handler(Looper.getMainLooper())\n    @Volatile private var isSending: Boolean = false\n    @Volatile private var sendingStartedAt: Long = 0L\n    @Volatile private var lastAttemptAt: Long = 0L\n\n    private fun clearStaleSendingLock() {\n        if (isSending && System.currentTimeMillis() - sendingStartedAt > 6_000L) {\n            isSending = false\n            sendingStartedAt = 0L\n        }\n    }\n\n    private val retryRunnable = object : Runnable {\n        override fun run() {\n            clearStaleSendingLock()\n            val pending = MetaReplyBridge.peekFresh() ?: return\n            if (isSending) return\n            attemptFillAndSend(pending, attempt = 0)\n        }\n    }\n\n    override fun onServiceConnected() {\n        super.onServiceConnected()\n        isSending = false\n        sendingStartedAt = 0L\n        MetaReplyBridge.setServiceConnected(true)\n    }\n\n    override fun onUnbind(intent: Intent?): Boolean {\n        isSending = false\n        sendingStartedAt = 0L\n        MetaReplyBridge.setServiceConnected(false)\n        handler.removeCallbacksAndMessages(null)\n        return super.onUnbind(intent)\n    }\n\n    override fun onInterrupt() {\n        isSending = false\n        sendingStartedAt = 0L\n    }\n\n    override fun onDestroy() {\n        isSending = false\n        sendingStartedAt = 0L\n        MetaReplyBridge.setServiceConnected(false)\n        handler.removeCallbacksAndMessages(null)\n        super.onDestroy()\n    }\n\n    override fun onAccessibilityEvent(event: AccessibilityEvent?) {\n        clearStaleSendingLock()\n        val pending = MetaReplyBridge.peekFresh() ?: return\n        val pkg = event?.packageName?.toString()\n        if (!MetaReplyBridge.isMetaPackage(pkg)) return\n        if (isSending) return\n\n        val type = event?.eventType ?: return\n        if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&\n            type != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED &&\n            type != AccessibilityEvent.TYPE_VIEW_FOCUSED\n        ) {\n            return\n        }\n\n        val now = System.currentTimeMillis()\n        if (now - lastAttemptAt < 250L) return\n        lastAttemptAt = now\n\n        handler.removeCallbacks(retryRunnable)\n        handler.postDelayed(retryRunnable, 300L)\n    }\n\n    private fun attemptFillAndSend(pending: MetaReplyBridge.PendingReply, attempt: Int) {\n        clearStaleSendingLock()\n        if (isSending) return\n        val fresh = MetaReplyBridge.peekFresh() ?: return\n        if (fresh.queuedAt != pending.queuedAt) return\n\n        val root = rootInActiveWindow\n        if (root == null || !MetaReplyBridge.isMetaPackage(root.packageName?.toString())) {\n            scheduleRetry(pending, attempt)\n            return\n        }\n\n        val inputNode = findReplyInputNode(root)\n        if (inputNode == null) {\n            scheduleRetry(pending, attempt)\n            return\n        }\n\n        isSending = true\n        sendingStartedAt = System.currentTimeMillis()\n        try {\n            inputNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS)\n            inputNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)\n            val args = Bundle().apply {\n                putCharSequence(\n                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,\n                    pending.replyText\n                )\n            }\n            val setOk = inputNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)\n            if (!setOk) {\n                isSending = false\n                sendingStartedAt = 0L\n                scheduleRetry(pending, attempt)\n                return\n            }\n\n            // Wait briefly for the Send button to appear/enable after text is inserted\n            handler.postDelayed({\n                try {\n                    val activeRoot = rootInActiveWindow\n                    val sendNode = if (activeRoot != null) findSendButton(activeRoot) else null\n                    val clicked = sendNode?.let { clickNodeOrParent(it) } ?: false\n                    if (clicked) {\n                        MetaReplyBridge.clear()\n                        recordStatus("\u09B8\u09AB\u09B2 (${pending.sender} \xB7 Business Suite \u0985\u099F\u09CB-\u0993\u09AA\u09C7\u09A8)\\n\u09AE\u09C7\u09B8\u09C7\u099C: ${pending.originalMessage}\\n\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987: ${pending.replyText}")\n                        handler.postDelayed({\n                            try {\n                                performGlobalAction(GLOBAL_ACTION_BACK)\n                            } catch (_: Exception) {\n                            }\n                            isSending = false\n                            sendingStartedAt = 0L\n                        }, 450L)\n                    } else {\n                        isSending = false\n                        sendingStartedAt = 0L\n                        if (attempt < 10) {\n                            scheduleRetry(pending, attempt + 1)\n                        } else {\n                            MetaReplyBridge.clear()\n                            recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF (${pending.sender} \xB7 Business Suite): \u099F\u09C7\u0995\u09CD\u09B8\u099F \u09AC\u09B8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 Send \u09AC\u09BE\u099F\u09A8 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF")\n                        }\n                    }\n                } catch (_: Exception) {\n                    isSending = false\n                    sendingStartedAt = 0L\n                    scheduleRetry(pending, attempt)\n                }\n            }, 380L)\n        } catch (_: Exception) {\n            isSending = false\n            sendingStartedAt = 0L\n            scheduleRetry(pending, attempt)\n        }\n    }\n\n    private fun scheduleRetry(pending: MetaReplyBridge.PendingReply, attempt: Int) {\n        if (attempt >= 14 || MetaReplyBridge.peekFresh() == null) return\n        handler.postDelayed({ attemptFillAndSend(pending, attempt + 1) }, 500L)\n    }\n\n    private fun findReplyInputNode(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {\n        val candidates = mutableListOf<AccessibilityNodeInfo>()\n        collectEditableNodes(root, candidates)\n        return candidates.lastOrNull { node ->\n            val hint = (node.hintText?.toString().orEmpty() + " " + node.contentDescription?.toString().orEmpty())\n                .lowercase(Locale.ROOT)\n            !hint.contains("search") && !hint.contains("\u09B8\u09BE\u09B0\u09CD\u099A") && !hint.contains("\u0996\u09C1\u0981\u099C\u09C1\u09A8")\n        }\n    }\n\n    private fun collectEditableNodes(node: AccessibilityNodeInfo?, out: MutableList<AccessibilityNodeInfo>) {\n        if (node == null) return\n        val cls = node.className?.toString().orEmpty()\n        if (node.isVisibleToUser && (node.isEditable || cls == "android.widget.EditText")) {\n            out.add(node)\n        }\n        for (i in 0 until node.childCount) {\n            collectEditableNodes(node.getChild(i), out)\n        }\n    }\n\n    private fun findSendButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {\n        val matches = mutableListOf<AccessibilityNodeInfo>()\n        collectSendNodes(root, matches)\n        return matches.firstOrNull { it.isEnabled && it.isVisibleToUser }\n    }\n\n    private fun collectSendNodes(node: AccessibilityNodeInfo?, out: MutableList<AccessibilityNodeInfo>) {\n        if (node == null) return\n        val text = node.text?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()\n        val desc = node.contentDescription?.toString()?.trim()?.lowercase(Locale.ROOT).orEmpty()\n        val viewId = node.viewIdResourceName?.trim()?.lowercase(Locale.ROOT).orEmpty()\n\n        val looksLikeSend = text == "send" || text == "\u09AA\u09BE\u09A0\u09BE\u09A8" ||\n            desc == "send" || desc == "send message" || desc == "\u09AA\u09BE\u09A0\u09BE\u09A8" ||\n            desc.contains("send button") || desc.contains("\u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BE\u09A8") ||\n            (desc.contains("send") && !desc.contains("sender") && !desc.contains("resend") && node.isClickable) ||\n            (viewId.contains("send") && !viewId.contains("sender") && !viewId.contains("resend"))\n\n        if (looksLikeSend && node.isVisibleToUser && !node.isEditable) {\n            out.add(node)\n        }\n        for (i in 0 until node.childCount) {\n            collectSendNodes(node.getChild(i), out)\n        }\n    }\n\n    private fun clickNodeOrParent(node: AccessibilityNodeInfo): Boolean {\n        var current: AccessibilityNodeInfo? = node\n        var depth = 0\n        while (current != null && depth < 4) {\n            if (current.isClickable && current.isEnabled) {\n                if (current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true\n            }\n            current = current.parent\n            depth++\n        }\n        return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)\n    }\n\n    private fun recordStatus(text: String) {\n        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())\n        Prefs.setLastReply(this, "$time \xB7 $text")\n        sendBroadcast(Intent(Prefs.ACTION_REPLY_LOGGED).setPackage(packageName))\n    }\n}\n',
  "app/src/main/java/com/bartaauto/bridge/BartaNotificationService.kt": 'package com.bartaauto.bridge\n\nimport android.app.ActivityOptions\nimport android.app.Notification\nimport android.app.RemoteInput\nimport android.content.ComponentName\nimport android.content.Intent\nimport android.graphics.Bitmap\nimport android.net.Uri\nimport android.os.Build\nimport android.os.Bundle\nimport android.provider.Settings\nimport android.service.notification.NotificationListenerService\nimport android.service.notification.StatusBarNotification\nimport android.util.Base64\nimport org.json.JSONObject\nimport java.io.ByteArrayOutputStream\nimport java.io.IOException\nimport java.io.OutputStreamWriter\nimport java.net.HttpURLConnection\nimport java.net.SocketTimeoutException\nimport java.net.URL\nimport java.net.URLEncoder\nimport java.text.SimpleDateFormat\nimport java.util.Date\nimport java.util.Locale\nimport java.util.concurrent.ConcurrentHashMap\nimport java.util.concurrent.Executors\n\nclass BartaNotificationService : NotificationListenerService() {\n\n    private val executor = Executors.newFixedThreadPool(3)\n    private val recentMessages = ConcurrentHashMap<String, Long>()\n    private val senderCooldowns = ConcurrentHashMap<String, Long>()\n    private val sentReplies = ConcurrentHashMap<String, Long>()\n    @Volatile private var lastBridgeSyncAt: Long = 0L\n\n    override fun onListenerConnected() {\n        super.onListenerConnected()\n        if (Prefs.lastReply(this).isBlank()) {\n            recordStatus("\u09B2\u09BF\u09B8\u09C7\u09A8\u09BE\u09B0 \u099A\u09BE\u09B2\u09C1 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u2014 \u09A8\u09A4\u09C1\u09A8 \u09AE\u09C7\u09B8\u09C7\u099C\u09C7\u09B0 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE\u09AF\u09BC")\n        }\n    }\n\n    override fun onListenerDisconnected() {\n        super.onListenerDisconnected()\n        try {\n            requestRebind(ComponentName(this, BartaNotificationService::class.java))\n        } catch (_: Exception) {\n        }\n    }\n\n    override fun onNotificationPosted(sbn: StatusBarNotification) {\n        maybeSyncBridgeFromServer()\n        if (!Prefs.isEnabled(this)) return\n\n        val pkg = sbn.packageName ?: return\n        val pkgLower = pkg.lowercase(Locale.ROOT)\n        val isWhatsappBusiness = pkgLower == "com.whatsapp.w4b"\n        val isMetaBusiness = MetaReplyBridge.isMetaPackage(pkg)\n\n        if (!isWhatsappBusiness && !isMetaBusiness) return\n        if (isWhatsappBusiness && !Prefs.allowWhatsappBusiness(this)) return\n        if (isMetaBusiness && !Prefs.allowMetaBusiness(this)) return\n\n        val notification = sbn.notification ?: return\n        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return\n\n        val extras = notification.extras ?: return\n        val extracted = extractSenderAndMessage(extras)\n        if (extracted == null) {\n            recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($pkg): \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8\u09C7 \u09AE\u09C7\u09B8\u09C7\u099C \u099F\u09C7\u0995\u09CD\u09B8\u099F \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF (\u09B2\u0995 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8\u09C7 \u09AA\u09CD\u09B0\u09BF\u09AD\u09BF\u0989 \u0985\u09A8 \u0986\u099B\u09C7 \u0995\u09BF \u09A8\u09BE \u09A6\u09C7\u0996\u09C1\u09A8)")\n            return\n        }\n\n        val sender = cleanSenderName(extracted.first)\n        val message = extracted.second\n\n        // Skip generic system placeholder notifications\n        if (isSystemPlaceholder(message)) return\n\n        val isGroup = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {\n            extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)\n        } else {\n            false\n        }\n        if (!isMetaBusiness && isGroup && Prefs.ignoreGroups(this)) {\n            recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($sender): \u0997\u09CD\u09B0\u09C1\u09AA \u099A\u09CD\u09AF\u09BE\u099F\u09C7\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C \u09AC\u09BE\u09A6 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7")\n            return\n        }\n\n        // Build full searchable context so Meta Business Suite multi-page notifications match cleanly\n        val extraTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()\n        val extraConv = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()\n        val extraSub = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()\n        val extraSummary = extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()?.trim().orEmpty()\n        val extraText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()\n        val contextForFilter = listOf(sender, extraTitle, extraConv, extraSub, extraSummary, extraText)\n            .filter { it.isNotEmpty() }\n            .joinToString(" | ")\n        val contextLower = contextForFilter.lowercase(Locale.ROOT)\n\n        // Multi-page filter applies to Meta Business Suite; WhatsApp Business replies to all except blocklist\n        if (isMetaBusiness) {\n            val allowTokens = Prefs.allowedPages(this)\n                .split(",")\n                .map { it.trim().lowercase(Locale.ROOT) }\n                .filter { it.isNotEmpty() }\n            if (allowTokens.isNotEmpty() && allowTokens.none { contextLower.contains(it) }) {\n                recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($sender): \u09A8\u09BF\u09B0\u09CD\u09A6\u09BF\u09B7\u09CD\u099F \u09AA\u09C7\u0987\u099C \u09A4\u09BE\u09B2\u09BF\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7")\n                return\n            }\n        }\n\n        val blockTokens = Prefs.ignoredContacts(this)\n            .split(",")\n            .map { it.trim().lowercase(Locale.ROOT) }\n            .filter { it.isNotEmpty() }\n        if (blockTokens.isNotEmpty() && blockTokens.any { contextLower.contains(it) }) {\n            recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($sender): \u09AC\u09CD\u09B2\u0995 \u0995\u09B0\u09BE \u09A4\u09BE\u09B2\u09BF\u0995\u09BE\u09AD\u09C1\u0995\u09CD\u09A4 \u099A\u09CD\u09AF\u09BE\u099F")\n            return\n        }\n\n        // Prevent replying to our own echoed reply notification\n        val now = System.currentTimeMillis()\n        val lastSent = sentReplies[message]\n        if (lastSent != null && now - lastSent < 30_000L) return\n\n        val replyAction = findReplyAction(notification)\n        var useMetaAutoOpen = false\n        if (replyAction == null) {\n            if (isMetaBusiness) {\n                val cloudRaw = Prefs.cloudMetaPages(this)\n                val handledByCloud = cloudRaw.isNotBlank() && cloudRaw\n                    .split("||")\n                    .map { it.trim().lowercase(Locale.ROOT) }\n                    .filter { it.isNotEmpty() }\n                    .any { contextLower.contains(it) }\n                if (handledByCloud) {\n                    recordStatus("\u0995\u09CD\u09B2\u09BE\u0989\u09A1 API \u099A\u09BE\u09B2\u09C1 \u0986\u099B\u09C7 ($sender \xB7 Business Suite) \u2014 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09A5\u09C7\u0995\u09C7\u0987 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AF\u09BE\u09AC\u09C7")\n                    return\n                }\n                if (!isAccessibilityServiceEnabled()) {\n                    recordStatus("Meta Business Suite \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987\u09AF\u09BC\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0985\u09CD\u09AF\u09BE\u09AA \u09A5\u09C7\u0995\u09C7 Accessibility \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8 ($sender)")\n                    return\n                }\n                if (notification.contentIntent == null) {\n                    recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($sender \xB7 Business Suite): \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u0993\u09AA\u09C7\u09A8 \u0995\u09B0\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF")\n                    return\n                }\n                useMetaAutoOpen = true\n            } else {\n                recordStatus("\u09B8\u09CD\u0995\u09BF\u09AA ($sender \xB7 $pkg): \u098F\u0987 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8\u09C7 Direct Reply \u09AC\u09BE\u099F\u09A8 \u09A8\u09C7\u0987")\n                return\n            }\n        }\n\n        // Avoid duplicate notifications fired by Android within 3s (different messages reply immediately)\n        val dedupKey = "$pkg|$sender|$message"\n        val lastSame = recentMessages[dedupKey]\n        if (lastSame != null && now - lastSame < 3_000L) return\n        recentMessages[dedupKey] = now\n\n        // Respect per-sender cooldown (only updated after a reply actually succeeds)\n        val cooldownMs = Prefs.cooldownMs(this)\n        val senderKey = "$pkg|$sender"\n        val lastReplyAt = senderCooldowns[senderKey]\n        if (cooldownMs > 0L && lastReplyAt != null && now - lastReplyAt < cooldownMs) {\n            recordStatus("\u09AC\u09BF\u09B0\u09A4\u09BF ($sender): \u0995\u09BF\u099B\u09C1\u0995\u09CD\u09B7\u09A3 \u0986\u0997\u09C7\u0987 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7")\n            return\n        }\n\n        if (recentMessages.size > 300) recentMessages.clear()\n        if (senderCooldowns.size > 300) senderCooldowns.clear()\n        if (sentReplies.size > 300) sentReplies.clear()\n\n        val targetUrl = Prefs.webhookUrl(this)\n        if (!targetUrl.startsWith("https://")) {\n            recentMessages.remove(dedupKey)\n            recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: \u09B8\u09A0\u09BF\u0995 https:// \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987")\n            return\n        }\n\n        val mediaInfo = extractMediaHint(extras, message)\n        recordStatus("\u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u0997\u09C7\u099B\u09C7 ($sender): $message \u2014 \u0989\u09A4\u09CD\u09A4\u09B0 \u0986\u09A8\u09BE \u09B9\u099A\u09CD\u099B\u09C7...")\n\n        executor.execute {\n            val payload = JSONObject().apply {\n                put("app", pkg)\n                put("sender", sender)\n                put("context", contextForFilter)\n                put("message", message)\n                put("isGroup", isGroup)\n                if (mediaInfo.first != "text") {\n                    put("mediaType", mediaInfo.first)\n                }\n                if (!mediaInfo.second.isNullOrBlank()) {\n                    put("mediaBase64", mediaInfo.second)\n                    put("mediaMimeType", "image/jpeg")\n                }\n            }.toString()\n\n            var lastError: Exception? = null\n            for (attempt in 0..1) {\n                var conn: HttpURLConnection? = null\n                try {\n                    if (attempt == 1) {\n                        recordStatus("\u09AA\u09C1\u09A8\u09B0\u09BE\u09AF\u09BC \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7 ($sender) \u2014 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u099A\u09BE\u09B2\u09C1 \u09B9\u099A\u09CD\u099B\u09C7...")\n                        Thread.sleep(1500L)\n                    }\n\n                    conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {\n                        requestMethod = "POST"\n                        connectTimeout = 15000\n                        readTimeout = 45000\n                        doOutput = true\n                        setRequestProperty("Content-Type", "application/json; charset=UTF-8")\n                        setRequestProperty("Connection", "close")\n                    }\n\n                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->\n                        writer.write(payload)\n                        writer.flush()\n                    }\n\n                    val code = conn.responseCode\n                    val bodyStream = if (code in 200..299) conn.inputStream else conn.errorStream\n                    val responseText = bodyStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""\n                    conn.disconnect()\n                    conn = null\n\n                    if (code !in 200..299) {\n                        if (code in 502..504 && attempt == 0) {\n                            lastError = IOException("HTTP $code")\n                            continue\n                        }\n                        recentMessages.remove(dedupKey)\n                        recordStatus("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($code): ${responseText.take(120)}")\n                        return@execute\n                    }\n\n                    val json = JSONObject(responseText)\n                    val skipped = json.optBoolean("skipped", false)\n                    val replyText = json.optString("reply", "").trim()\n\n                    if (skipped) {\n                        recordStatus("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B8\u09CD\u0995\u09BF\u09AA \u0995\u09B0\u09C7\u099B\u09C7 ($sender): ${json.optString("reason")}")\n                        return@execute\n                    }\n\n                    if (replyText.isNotEmpty()) {\n                        if (replyAction != null) {\n                            val sentOk = sendDirectReply(replyAction, replyText)\n                            if (sentOk) {\n                                sentReplies[replyText] = System.currentTimeMillis()\n                                senderCooldowns[senderKey] = System.currentTimeMillis()\n                                recordStatus("\u09B8\u09AB\u09B2 ($sender \xB7 ${if (isMetaBusiness) "Business Suite" else "WA Business"})\\n\u09AE\u09C7\u09B8\u09C7\u099C: $message\\n\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987: $replyText")\n                            } else {\n                                recentMessages.remove(dedupKey)\n                                recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($sender \xB7 $pkg): Direct Reply \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF (\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8\u099F\u09BF \u09AC\u09A8\u09CD\u09A7 \u09B9\u09AF\u09BC\u09C7 \u0997\u09C7\u099B\u09C7 \u09AC\u09BE \u0985\u09A8\u09C1\u09AE\u09A4\u09BF \u09A8\u09C7\u0987)")\n                            }\n                        } else if (useMetaAutoOpen && notification.contentIntent != null) {\n                            try {\n                                MetaReplyBridge.enqueue(pkg, sender, message, replyText)\n                                if (Build.VERSION.SDK_INT >= 34) {\n                                    val opts = ActivityOptions.makeBasic()\n                                    opts.pendingIntentBackgroundActivityStartMode =\n                                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED\n                                    notification.contentIntent.send(\n                                        this@BartaNotificationService,\n                                        0,\n                                        null,\n                                        null,\n                                        null,\n                                        null,\n                                        opts.toBundle()\n                                    )\n                                } else {\n                                    notification.contentIntent.send()\n                                }\n                                sentReplies[replyText] = System.currentTimeMillis()\n                                senderCooldowns[senderKey] = System.currentTimeMillis()\n                                recordStatus("Business Suite \u0993\u09AA\u09C7\u09A8 \u0995\u09B0\u09C7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u099A\u09CD\u099B\u09C7 ($sender)...")\n                            } catch (e: Exception) {\n                                MetaReplyBridge.clear()\n                                recentMessages.remove(dedupKey)\n                                recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($sender \xB7 Business Suite): \u099A\u09CD\u09AF\u09BE\u099F \u0993\u09AA\u09C7\u09A8 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF (${e.message ?: "\u0985\u099C\u09BE\u09A8\u09BE \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE"})")\n                            }\n                        }\n                    } else {\n                        recentMessages.remove(dedupKey)\n                        recordStatus("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09A5\u09C7\u0995\u09C7 \u0996\u09BE\u09B2\u09BF \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u098F\u09B8\u09C7\u099B\u09C7 ($sender)")\n                    }\n                    return@execute\n                } catch (e: SocketTimeoutException) {\n                    lastError = e\n                } catch (e: IOException) {\n                    lastError = e\n                } catch (e: Exception) {\n                    recentMessages.remove(dedupKey)\n                    recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($sender): ${e.message ?: "\u0985\u099C\u09BE\u09A8\u09BE \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE"}")\n                    return@execute\n                } finally {\n                    try {\n                        conn?.disconnect()\n                    } catch (_: Exception) {\n                    }\n                }\n            }\n\n            recentMessages.remove(dedupKey)\n            val errDetail = if (lastError is SocketTimeoutException) {\n                "\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B8\u09BE\u09A1\u09BC\u09BE \u09A6\u09BF\u09A4\u09C7 \u09A6\u09C7\u09B0\u09BF \u0995\u09B0\u09C7\u099B\u09C7 (timeout)"\n            } else {\n                lastError?.message ?: "\u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE"\n            }\n            recordStatus("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($sender): $errDetail")\n        }\n    }\n\n    private fun cleanSenderName(raw: String): String {\n        val trimmed = raw.trim()\n        val parts = trimmed.split(": ").map { it.trim() }.filter { it.isNotEmpty() }\n        if (parts.size >= 2 && parts.size % 2 == 0) {\n            val half = parts.size / 2\n            val firstHalf = parts.subList(0, half).joinToString(": ")\n            val secondHalf = parts.subList(half, parts.size).joinToString(": ")\n            if (firstHalf.equals(secondHalf, ignoreCase = true)) {\n                return firstHalf\n            }\n        }\n        return trimmed\n    }\n\n    private fun extractSenderAndMessage(extras: Bundle): Pair<String, String>? {\n        val defaultTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()\n        val convTitle = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()\n\n        // 1. Prefer MessagingStyle EXTRA_MESSAGES (latest incoming text on modern WhatsApp/Messenger)\n        @Suppress("DEPRECATION")\n        val rawMessages = extras.getParcelableArray(Notification.EXTRA_MESSAGES)\n        if (!rawMessages.isNullOrEmpty()) {\n            val lastBundle = rawMessages.lastOrNull() as? Bundle\n            if (lastBundle != null) {\n                val msgText = lastBundle.getCharSequence("text")?.toString()?.trim().orEmpty()\n                val msgSender = lastBundle.getCharSequence("sender")?.toString()?.trim().orEmpty()\n                val finalSender = msgSender.ifEmpty { convTitle.ifEmpty { defaultTitle } }\n                if (finalSender.isNotEmpty() && msgText.isNotEmpty()) {\n                    return Pair(finalSender, msgText)\n                }\n            }\n        }\n\n        // 2. Fallback to EXTRA_BIG_TEXT / EXTRA_TEXT\n        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()\n        val plainText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()\n        val text = plainText.ifEmpty { bigText }\n        val sender = defaultTitle.ifEmpty { convTitle }\n        if (sender.isNotEmpty() && text.isNotEmpty()) {\n            return Pair(sender, text)\n        }\n\n        // 3. Fallback to EXTRA_TEXT_LINES\n        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)\n        if (!lines.isNullOrEmpty() && sender.isNotEmpty()) {\n            val lastLine = lines.lastOrNull()?.toString()?.trim().orEmpty()\n            if (lastLine.isNotEmpty()) return Pair(sender, lastLine)\n        }\n\n        return null\n    }\n\n    private fun isSystemPlaceholder(text: String): Boolean {\n        val lower = text.lowercase(Locale.ROOT)\n        return lower == "contents hidden" ||\n            lower == "checking for new messages" ||\n            lower.endsWith("new messages") ||\n            lower == "incoming voice call" ||\n            lower == "incoming video call" ||\n            lower == "ongoing call"\n    }\n\n    private fun findReplyAction(notification: Notification): Notification.Action? {\n        val directActions = notification.actions ?: emptyArray()\n        val wearableActions = Notification.WearableExtender(notification).actions.toTypedArray()\n        val allActions = directActions + wearableActions\n\n        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {\n            allActions.firstOrNull { action ->\n                action.semanticAction == Notification.Action.SEMANTIC_ACTION_REPLY &&\n                    !action.remoteInputs.isNullOrEmpty()\n            }?.let { return it }\n        }\n\n        allActions.firstOrNull { action ->\n            val inputs = action.remoteInputs\n            inputs != null && inputs.any { it.allowFreeFormInput }\n        }?.let { return it }\n\n        return allActions.firstOrNull { action ->\n            !action.remoteInputs.isNullOrEmpty()\n        }\n    }\n\n    private fun isAccessibilityServiceEnabled(): Boolean {\n        if (MetaReplyBridge.isServiceConnected()) return true\n        return try {\n            val cn = ComponentName(this, BartaAccessibilityService::class.java)\n            val flat = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)\n            flat != null && (flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString()))\n        } catch (_: Exception) {\n            false\n        }\n    }\n\n    private fun sendDirectReply(action: Notification.Action, replyText: String): Boolean {\n        return try {\n            val remoteInputs = action.remoteInputs ?: return false\n            val intent = Intent()\n            val bundle = Bundle()\n            for (input in remoteInputs) {\n                bundle.putCharSequence(input.resultKey, replyText)\n            }\n            RemoteInput.addResultsToIntent(remoteInputs, intent, bundle)\n            action.actionIntent.send(this, 0, intent)\n            true\n        } catch (_: Exception) {\n            false\n        }\n    }\n\n    private fun maybeSyncBridgeFromServer() {\n        val now = System.currentTimeMillis()\n        if (now - lastBridgeSyncAt < 25_000L) return\n        lastBridgeSyncAt = now\n        val raw = Prefs.webhookUrl(this)\n        if (!raw.startsWith("https://")) return\n        executor.execute {\n            var conn: HttpURLConnection? = null\n            try {\n                val uri = Uri.parse(raw)\n                val base = "${uri.scheme}://${uri.authority}"\n                val token = URLEncoder.encode(uri.getQueryParameter("token").orEmpty(), "UTF-8")\n                val connection = (URL("$base/api/mobile/bridge?token=$token").openConnection() as HttpURLConnection).apply {\n                    requestMethod = "GET"\n                    connectTimeout = 8000\n                    readTimeout = 10000\n                    setRequestProperty("Accept", "application/json")\n                    setRequestProperty("Connection", "close")\n                }\n                conn = connection\n                if (connection.responseCode in 200..299) {\n                    val text = connection.inputStream.bufferedReader(Charsets.UTF_8).readText()\n                    val j = JSONObject(text)\n                    if (j.has("enabled")) Prefs.setEnabled(this, j.optBoolean("enabled", true))\n                    Prefs.setAllowWhatsapp(this, false)\n                    if (j.has("allowWhatsappBusiness")) Prefs.setAllowWhatsappBusiness(this, j.optBoolean("allowWhatsappBusiness", true))\n                    Prefs.setAllowMessenger(this, false)\n                    if (j.has("allowMetaBusiness")) Prefs.setAllowMetaBusiness(this, j.optBoolean("allowMetaBusiness", true))\n                    if (j.has("ignoreGroups")) Prefs.setIgnoreGroups(this, j.optBoolean("ignoreGroups", true))\n                    if (j.has("allowedPages")) Prefs.setAllowedPages(this, j.optString("allowedPages", ""))\n                    if (j.has("ignoredContacts")) Prefs.setIgnoredContacts(this, j.optString("ignoredContacts", ""))\n                    if (j.has("cooldownSeconds")) Prefs.setCooldownMs(this, j.optInt("cooldownSeconds", 0).coerceAtLeast(0) * 1000L)\n                    if (j.has("cloudMetaPageNames")) {\n                        val arr = j.optJSONArray("cloudMetaPageNames")\n                        val names = mutableListOf<String>()\n                        if (arr != null) {\n                            for (i in 0 until arr.length()) {\n                                val n = arr.optString(i, "").trim()\n                                if (n.isNotEmpty()) names.add(n)\n                            }\n                        }\n                        Prefs.setCloudMetaPages(this, names.joinToString("||"))\n                    }\n                }\n            } catch (_: Exception) {\n                // Silent background sync failure; retry on next notification\n            } finally {\n                try {\n                    conn?.disconnect()\n                } catch (_: Exception) {\n                }\n            }\n        }\n    }\n\n    private fun extractMediaHint(extras: Bundle, message: String): Pair<String, String?> {\n        val lower = message.lowercase(Locale.ROOT)\n        val isPhotoText = lower.contains("\u{1F4F7}") || lower.contains("photo") || lower.contains("image") ||\n            lower.contains("\u099B\u09AC\u09BF")\n        val isVoiceText = lower.contains("\u{1F3A4}") || lower.contains("voice") || lower.contains("audio") ||\n            lower.contains("\u09AD\u09AF\u09BC\u09C7\u09B8")\n        val isVideoText = lower.contains("\u{1F3A5}") || lower.contains("video") || lower.contains("\u09AD\u09BF\u09A1\u09BF\u0993")\n\n        val bmp: Bitmap? = try {\n            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {\n                extras.getParcelable(Notification.EXTRA_PICTURE, Bitmap::class.java)\n            } else {\n                @Suppress("DEPRECATION")\n                extras.getParcelable<Bitmap>(Notification.EXTRA_PICTURE)\n            }\n        } catch (_: Exception) {\n            null\n        }\n\n        if (bmp != null) {\n            try {\n                val maxSide = 768\n                val scaled = if (bmp.width > maxSide || bmp.height > maxSide) {\n                    val ratio = minOf(maxSide.toFloat() / bmp.width, maxSide.toFloat() / bmp.height)\n                    Bitmap.createScaledBitmap(\n                        bmp,\n                        (bmp.width * ratio).toInt().coerceAtLeast(1),\n                        (bmp.height * ratio).toInt().coerceAtLeast(1),\n                        true\n                    )\n                } else {\n                    bmp\n                }\n                val out = ByteArrayOutputStream()\n                scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)\n                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)\n                return Pair("image", b64)\n            } catch (_: Exception) {\n            }\n        }\n\n        if (isPhotoText) return Pair("image", null)\n        if (isVoiceText) return Pair("voice", null)\n        if (isVideoText) return Pair("video", null)\n        return Pair("text", null)\n    }\n\n    private fun recordStatus(text: String) {\n        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())\n        Prefs.setLastReply(this, "$time \xB7 $text")\n        sendBroadcast(Intent(Prefs.ACTION_REPLY_LOGGED).setPackage(packageName))\n    }\n\n    override fun onDestroy() {\n        executor.shutdown()\n        super.onDestroy()\n    }\n}\n',
  "app/src/main/java/com/bartaauto/bridge/MainActivity.kt": 'package com.bartaauto.bridge\n\nimport android.content.BroadcastReceiver\nimport android.content.ClipData\nimport android.content.ClipboardManager\nimport android.content.ComponentName\nimport android.content.Context\nimport android.content.Intent\nimport android.content.IntentFilter\nimport android.content.pm.PackageInfo\nimport android.content.pm.PackageManager\nimport android.net.Uri\nimport android.os.Build\nimport android.os.Bundle\nimport android.provider.Settings\nimport android.service.notification.NotificationListenerService\nimport android.view.View\nimport android.webkit.CookieManager\nimport android.webkit.WebResourceRequest\nimport android.webkit.WebSettings\nimport android.webkit.WebView\nimport android.webkit.WebViewClient\nimport android.widget.ArrayAdapter\nimport android.widget.Button\nimport android.widget.CheckBox\nimport android.widget.EditText\nimport android.widget.LinearLayout\nimport android.widget.ScrollView\nimport android.widget.Spinner\nimport android.widget.Switch\nimport android.widget.TextView\nimport android.widget.Toast\nimport androidx.appcompat.app.AlertDialog\nimport androidx.appcompat.app.AppCompatActivity\nimport androidx.core.content.FileProvider\nimport org.json.JSONArray\nimport org.json.JSONObject\nimport java.io.File\nimport java.io.FileOutputStream\nimport java.io.IOException\nimport java.io.OutputStreamWriter\nimport java.net.HttpURLConnection\nimport java.net.SocketTimeoutException\nimport java.net.URL\nimport java.net.URLEncoder\nimport java.security.MessageDigest\nimport java.util.concurrent.Executors\n\nclass MainActivity : AppCompatActivity() {\n\n    private val executor = Executors.newFixedThreadPool(3)\n\n    private lateinit var tvShopName: TextView\n    private lateinit var tvAppVersion: TextView\n\n    private lateinit var tabControl: Button\n    private lateinit var tabDashboard: Button\n    private lateinit var tabOrders: Button\n    private lateinit var tabEscalations: Button\n    private lateinit var tabProducts: Button\n    private lateinit var tabSettings: Button\n\n    private lateinit var scrollNative: ScrollView\n    private lateinit var sectionWebDashboard: LinearLayout\n    private lateinit var webDashboard: WebView\n    private lateinit var tvWebStatus: TextView\n    private var webDashboardLoaded: Boolean = false\n    private var activeTabIndex: Int = 0\n\n    private lateinit var sectionControl: LinearLayout\n    private lateinit var sectionOrders: LinearLayout\n    private lateinit var sectionEscalations: LinearLayout\n    private lateinit var sectionProducts: LinearLayout\n    private lateinit var sectionSettings: LinearLayout\n\n    private lateinit var layoutUpdateBanner: LinearLayout\n    private lateinit var tvUpdateTitle: TextView\n    private lateinit var tvUpdateNotes: TextView\n    private lateinit var btnInstallUpdate: Button\n    private lateinit var tvUpdateProgress: TextView\n    private lateinit var btnCheckUpdate: Button\n    private lateinit var tvCheckUpdateStatus: TextView\n\n    private lateinit var tvPermissionStatus: TextView\n    private lateinit var tvAccessibilityStatus: TextView\n    private lateinit var tvLastReply: TextView\n    private lateinit var tvTestResult: TextView\n    private lateinit var etWebhookUrl: EditText\n    private lateinit var swAutoReplyMaster: Switch\n    private lateinit var swZeroTokenFaq: Switch\n    private lateinit var swDiscountHold: Switch\n    private lateinit var swMoqRule: Switch\n    private lateinit var swEnabled: Switch\n    private lateinit var cbWhatsappBusiness: CheckBox\n    private lateinit var cbMetaBusiness: CheckBox\n    private lateinit var cbIgnoreGroups: CheckBox\n    private lateinit var etAllowedPages: EditText\n    private lateinit var etIgnoredContacts: EditText\n    private lateinit var btnSaveFilters: Button\n\n    // Orders views\n    private lateinit var tvOrdersSummary: TextView\n    private lateinit var tvOrdersStatus: TextView\n    private lateinit var containerOrders: LinearLayout\n    private var cachedProducts: JSONArray = JSONArray()\n    private var deliveryInsideCharge: Int = 70\n    private var deliveryOutsideCharge: Int = 130\n\n    // Escalations (bargaining & wholesale) views\n    private lateinit var tvEscalationsSummary: TextView\n    private lateinit var tvEscalationsStatus: TextView\n    private lateinit var containerEscalations: LinearLayout\n\n    // Products views\n    private lateinit var etKnowledgeParagraph: EditText\n    private lateinit var btnParseKnowledge: Button\n    private lateinit var tvKnowledgeStatus: TextView\n    private lateinit var etNewProdName: EditText\n    private lateinit var etNewProdPrice: EditText\n    private lateinit var etNewProdStock: EditText\n    private lateinit var etNewProdDesc: EditText\n    private lateinit var tvProductsStatus: TextView\n    private lateinit var containerProducts: LinearLayout\n    private var suppressBridgePush: Boolean = false\n\n    // Settings views\n    private lateinit var etShopName: EditText\n    private lateinit var etDeliveryInside: EditText\n    private lateinit var etDeliveryOutside: EditText\n    private lateinit var etOrderPhone: EditText\n    private lateinit var etDeliveryTime: EditText\n    private lateinit var etReplyInstruction: EditText\n    private lateinit var tvSettingsStatus: TextView\n\n    private var pendingDownloadUrl: String? = null\n    private var pendingGithubUrl: String? = null\n    private var pendingCanDirectDownload: Boolean = false\n    private var pendingVersionName: String = ""\n    private var downloadedApkFile: File? = null\n    private var waitingForInstallPermission: Boolean = false\n    private var isDownloadingUpdate: Boolean = false\n\n    private val replyReceiver = object : BroadcastReceiver() {\n        override fun onReceive(context: Context?, intent: Intent?) {\n            refreshLastReply()\n        }\n    }\n\n    override fun onCreate(savedInstanceState: Bundle?) {\n        super.onCreate(savedInstanceState)\n        setContentView(R.layout.activity_main)\n\n        tvShopName = findViewById(R.id.tvShopName)\n        tvAppVersion = findViewById(R.id.tvAppVersion)\n\n        tabControl = findViewById(R.id.tabControl)\n        tabDashboard = findViewById(R.id.tabDashboard)\n        tabOrders = findViewById(R.id.tabOrders)\n        tabEscalations = findViewById(R.id.tabEscalations)\n        tabProducts = findViewById(R.id.tabProducts)\n        tabSettings = findViewById(R.id.tabSettings)\n\n        scrollNative = findViewById(R.id.scrollNative)\n        sectionWebDashboard = findViewById(R.id.sectionWebDashboard)\n        webDashboard = findViewById(R.id.webDashboard)\n        tvWebStatus = findViewById(R.id.tvWebStatus)\n        initWebDashboard()\n\n        sectionControl = findViewById(R.id.sectionControl)\n        sectionOrders = findViewById(R.id.sectionOrders)\n        sectionEscalations = findViewById(R.id.sectionEscalations)\n        sectionProducts = findViewById(R.id.sectionProducts)\n        sectionSettings = findViewById(R.id.sectionSettings)\n\n        layoutUpdateBanner = findViewById(R.id.layoutUpdateBanner)\n        tvUpdateTitle = findViewById(R.id.tvUpdateTitle)\n        tvUpdateNotes = findViewById(R.id.tvUpdateNotes)\n        btnInstallUpdate = findViewById(R.id.btnInstallUpdate)\n        tvUpdateProgress = findViewById(R.id.tvUpdateProgress)\n        btnCheckUpdate = findViewById(R.id.btnCheckUpdate)\n        tvCheckUpdateStatus = findViewById(R.id.tvCheckUpdateStatus)\n\n        tvPermissionStatus = findViewById(R.id.tvPermissionStatus)\n        tvAccessibilityStatus = findViewById(R.id.tvAccessibilityStatus)\n        tvLastReply = findViewById(R.id.tvLastReply)\n        tvTestResult = findViewById(R.id.tvTestResult)\n        etWebhookUrl = findViewById(R.id.etWebhookUrl)\n        swAutoReplyMaster = findViewById(R.id.swAutoReplyMaster)\n        swZeroTokenFaq = findViewById(R.id.swZeroTokenFaq)\n        swDiscountHold = findViewById(R.id.swDiscountHold)\n        swMoqRule = findViewById(R.id.swMoqRule)\n        swEnabled = findViewById(R.id.swEnabled)\n        cbWhatsappBusiness = findViewById(R.id.cbWhatsappBusiness)\n        cbMetaBusiness = findViewById(R.id.cbMetaBusiness)\n        cbIgnoreGroups = findViewById(R.id.cbIgnoreGroups)\n        etAllowedPages = findViewById(R.id.etAllowedPages)\n        etIgnoredContacts = findViewById(R.id.etIgnoredContacts)\n        btnSaveFilters = findViewById(R.id.btnSaveFilters)\n\n        tvOrdersSummary = findViewById(R.id.tvOrdersSummary)\n        tvOrdersStatus = findViewById(R.id.tvOrdersStatus)\n        containerOrders = findViewById(R.id.containerOrders)\n\n        tvEscalationsSummary = findViewById(R.id.tvEscalationsSummary)\n        tvEscalationsStatus = findViewById(R.id.tvEscalationsStatus)\n        containerEscalations = findViewById(R.id.containerEscalations)\n\n        etKnowledgeParagraph = findViewById(R.id.etKnowledgeParagraph)\n        btnParseKnowledge = findViewById(R.id.btnParseKnowledge)\n        tvKnowledgeStatus = findViewById(R.id.tvKnowledgeStatus)\n        etNewProdName = findViewById(R.id.etNewProdName)\n        etNewProdPrice = findViewById(R.id.etNewProdPrice)\n        etNewProdStock = findViewById(R.id.etNewProdStock)\n        etNewProdDesc = findViewById(R.id.etNewProdDesc)\n        tvProductsStatus = findViewById(R.id.tvProductsStatus)\n        containerProducts = findViewById(R.id.containerProducts)\n\n        etShopName = findViewById(R.id.etShopName)\n        etDeliveryInside = findViewById(R.id.etDeliveryInside)\n        etDeliveryOutside = findViewById(R.id.etDeliveryOutside)\n        etOrderPhone = findViewById(R.id.etOrderPhone)\n        etDeliveryTime = findViewById(R.id.etDeliveryTime)\n        etReplyInstruction = findViewById(R.id.etReplyInstruction)\n        tvSettingsStatus = findViewById(R.id.tvSettingsStatus)\n\n        tvAppVersion.text = "v${getCurrentVersionName()}"\n\n        swEnabled.isChecked = Prefs.isEnabled(this)\n        cbWhatsappBusiness.isChecked = Prefs.allowWhatsappBusiness(this)\n        cbMetaBusiness.isChecked = Prefs.allowMetaBusiness(this)\n        cbIgnoreGroups.isChecked = Prefs.ignoreGroups(this)\n        etAllowedPages.setText(Prefs.allowedPages(this))\n        etIgnoredContacts.setText(Prefs.ignoredContacts(this))\n        etWebhookUrl.setText(Prefs.webhookUrl(this))\n\n        tabControl.setOnClickListener { selectTab(0) }\n        tabDashboard.setOnClickListener {\n            selectTab(1)\n            ensureWebDashboardLoaded()\n        }\n        tabOrders.setOnClickListener {\n            selectTab(2)\n            loadOrdersFromServer()\n        }\n        tabEscalations.setOnClickListener {\n            selectTab(3)\n            loadEscalationsFromServer()\n        }\n        tabProducts.setOnClickListener {\n            selectTab(4)\n            loadProductsFromServer()\n        }\n        tabSettings.setOnClickListener {\n            selectTab(5)\n            loadSettingsFromServer()\n        }\n\n        findViewById<Button>(R.id.btnWebBack).setOnClickListener {\n            if (webDashboard.canGoBack()) webDashboard.goBack()\n        }\n        findViewById<Button>(R.id.btnWebReload).setOnClickListener {\n            webDashboardLoaded = false\n            ensureWebDashboardLoaded(forceReload = true)\n        }\n\n        swAutoReplyMaster.setOnCheckedChangeListener { _, isChecked ->\n            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("autoReplyEnabled", isChecked))\n        }\n        swZeroTokenFaq.setOnCheckedChangeListener { _, isChecked ->\n            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("zeroTokenEnabled", isChecked))\n        }\n        swDiscountHold.setOnCheckedChangeListener { _, isChecked ->\n            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("discountEscalationEnabled", isChecked))\n        }\n        swMoqRule.setOnCheckedChangeListener { _, isChecked ->\n            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("moqRuleEnabled", isChecked))\n        }\n        swEnabled.setOnCheckedChangeListener { _, isChecked ->\n            Prefs.setEnabled(this, isChecked)\n            if (!suppressBridgePush) pushBridgeToServer(showToast = false)\n        }\n        cbWhatsappBusiness.setOnCheckedChangeListener { _, isChecked ->\n            Prefs.setAllowWhatsappBusiness(this, isChecked)\n            if (!suppressBridgePush) pushBridgeToServer(showToast = false)\n        }\n        cbMetaBusiness.setOnCheckedChangeListener { _, isChecked ->\n            Prefs.setAllowMetaBusiness(this, isChecked)\n            if (!suppressBridgePush) pushBridgeToServer(showToast = false)\n        }\n        cbIgnoreGroups.setOnCheckedChangeListener { _, isChecked ->\n            Prefs.setIgnoreGroups(this, isChecked)\n            if (!suppressBridgePush) pushBridgeToServer(showToast = false)\n        }\n        btnSaveFilters.setOnClickListener {\n            Prefs.setAllowedPages(this, etAllowedPages.text.toString())\n            Prefs.setIgnoredContacts(this, etIgnoredContacts.text.toString())\n            pushBridgeToServer(showToast = true)\n            pushAutomationToServer(\n                JSONObject()\n                    .put("autoReplyEnabled", swAutoReplyMaster.isChecked)\n                    .put("zeroTokenEnabled", swZeroTokenFaq.isChecked)\n                    .put("discountEscalationEnabled", swDiscountHold.isChecked)\n                    .put("moqRuleEnabled", swMoqRule.isChecked)\n            )\n        }\n\n        findViewById<Button>(R.id.btnOpenPermission).setOnClickListener {\n            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))\n        }\n\n        findViewById<Button>(R.id.btnBatterySettings).setOnClickListener {\n            try {\n                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))\n            } catch (_: Exception) {\n                startActivity(Intent(Settings.ACTION_SETTINGS))\n            }\n        }\n\n        findViewById<Button>(R.id.btnOpenAccessibility).setOnClickListener {\n            try {\n                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))\n            } catch (_: Exception) {\n                startActivity(Intent(Settings.ACTION_SETTINGS))\n            }\n        }\n\n        findViewById<Button>(R.id.btnRefreshOrders).setOnClickListener { loadOrdersFromServer() }\n        findViewById<Button>(R.id.btnRefreshEscalations).setOnClickListener { loadEscalationsFromServer() }\n        findViewById<Button>(R.id.btnRefreshProducts).setOnClickListener { loadProductsFromServer() }\n        btnParseKnowledge.setOnClickListener { parseKnowledgeParagraphOnServer() }\n        findViewById<Button>(R.id.btnAddProduct).setOnClickListener { addProductOnServer() }\n        findViewById<Button>(R.id.btnSaveShopSettings).setOnClickListener { saveSettingsToServer() }\n\n        findViewById<Button>(R.id.btnSaveUrl).setOnClickListener {\n            val url = etWebhookUrl.text.toString().trim()\n            if (!url.startsWith("https://")) {\n                Toast.makeText(this, "\u09B8\u09A0\u09BF\u0995 https:// \u09B2\u09BF\u0982\u0995 \u09A6\u09BF\u09A8", Toast.LENGTH_SHORT).show()\n                return@setOnClickListener\n            }\n            Prefs.setWebhookUrl(this, url)\n            Toast.makeText(this, "\u09B2\u09BF\u0982\u0995 \u09B8\u0982\u09B0\u0995\u09CD\u09B7\u09A3 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n            checkForAppUpdate(manual = false)\n            syncBridgeFromServer()\n            loadSettingsFromServer()\n        }\n\n        findViewById<Button>(R.id.btnTestConnection).setOnClickListener { runConnectionTest() }\n        btnCheckUpdate.setOnClickListener { checkForAppUpdate(manual = true) }\n        btnInstallUpdate.setOnClickListener { startInAppUpdateFlow() }\n\n        val filter = IntentFilter(Prefs.ACTION_REPLY_LOGGED)\n        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {\n            registerReceiver(replyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)\n        } else {\n            registerReceiver(replyReceiver, filter)\n        }\n\n        checkForAppUpdate(manual = false)\n        syncBridgeFromServer()\n        loadSettingsFromServer()\n    }\n\n    private fun initWebDashboard() {\n        val ws: WebSettings = webDashboard.settings\n        ws.javaScriptEnabled = true\n        ws.domStorageEnabled = true\n        ws.loadWithOverviewMode = true\n        ws.useWideViewPort = true\n        ws.builtInZoomControls = false\n        ws.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW\n        val cookieManager = CookieManager.getInstance()\n        cookieManager.setAcceptCookie(true)\n        cookieManager.setAcceptThirdPartyCookies(webDashboard, true)\n        webDashboard.webViewClient = object : WebViewClient() {\n            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {\n                val url = request?.url ?: return false\n                val scheme = url.scheme?.lowercase() ?: return false\n                return if (scheme == "https" || scheme == "http") {\n                    false\n                } else {\n                    try {\n                        startActivity(Intent(Intent.ACTION_VIEW, url))\n                    } catch (_: Exception) {\n                    }\n                    true\n                }\n            }\n\n            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {\n                tvWebStatus.text = "\u09B2\u09CB\u09A1 \u09B9\u099A\u09CD\u099B\u09C7..."\n            }\n\n            override fun onPageFinished(view: WebView?, url: String?) {\n                tvWebStatus.text = "\u09AA\u09C2\u09B0\u09CD\u09A3 \u0993\u09AF\u09BC\u09C7\u09AC \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1"\n                cookieManager.flush()\n            }\n        }\n    }\n\n    private fun resolveDashboardBaseUrl(): String? {\n        val raw = Prefs.webhookUrl(this).trim()\n        if (!raw.startsWith("https://")) return null\n        return try {\n            val uri = Uri.parse(raw)\n            val authority = uri.authority ?: return null\n            "https://$authority/"\n        } catch (_: Exception) {\n            null\n        }\n    }\n\n    private fun ensureWebDashboardLoaded(forceReload: Boolean = false) {\n        val baseUrl = resolveDashboardBaseUrl()\n        if (baseUrl == null) {\n            tvWebStatus.text = "\u09B8\u09C7\u099F\u09BF\u0982\u09B8 \u099F\u09CD\u09AF\u09BE\u09AC\u09C7 \u09B8\u09A0\u09BF\u0995 https:// \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8"\n            return\n        }\n        if (forceReload || !webDashboardLoaded) {\n            webDashboardLoaded = true\n            webDashboard.loadUrl(baseUrl)\n        }\n    }\n\n    private fun selectTab(index: Int) {\n        activeTabIndex = index\n        val isWeb = index == 1\n        sectionWebDashboard.visibility = if (isWeb) View.VISIBLE else View.GONE\n        scrollNative.visibility = if (isWeb) View.GONE else View.VISIBLE\n\n        val nativeSections = mapOf(\n            0 to sectionControl,\n            2 to sectionOrders,\n            3 to sectionEscalations,\n            4 to sectionProducts,\n            5 to sectionSettings\n        )\n        for ((idx, view) in nativeSections) {\n            view.visibility = if (idx == index) View.VISIBLE else View.GONE\n        }\n\n        val buttons = listOf(tabControl, tabDashboard, tabOrders, tabEscalations, tabProducts, tabSettings)\n        for (i in buttons.indices) {\n            val active = i == index\n            if (active) {\n                buttons[i].setBackgroundResource(R.drawable.bg_btn_primary)\n                buttons[i].backgroundTintList = null\n                buttons[i].setTextColor(getColor(R.color.text_on_accent))\n                buttons[i].setTypeface(null, android.graphics.Typeface.BOLD)\n            } else {\n                buttons[i].setBackgroundColor(android.graphics.Color.TRANSPARENT)\n                buttons[i].backgroundTintList = null\n                buttons[i].setTextColor(getColor(R.color.text_secondary))\n                buttons[i].setTypeface(null, android.graphics.Typeface.NORMAL)\n            }\n        }\n    }\n\n    @Deprecated("Deprecated in Java")\n    override fun onBackPressed() {\n        if (activeTabIndex == 1 && webDashboard.canGoBack()) {\n            webDashboard.goBack()\n            return\n        }\n        @Suppress("DEPRECATION")\n        super.onBackPressed()\n    }\n\n    override fun onResume() {\n        super.onResume()\n        refreshPermissionStatus()\n        if (isNotificationAccessGranted()) {\n            try {\n                NotificationListenerService.requestRebind(\n                    ComponentName(this, BartaNotificationService::class.java)\n                )\n            } catch (_: Exception) {\n            }\n        }\n        refreshLastReply()\n        syncBridgeFromServer()\n\n        if (waitingForInstallPermission) {\n            waitingForInstallPermission = false\n            val readyFile = downloadedApkFile\n            if (canInstallUnknownApps() && readyFile != null && readyFile.exists()) {\n                launchApkInstaller(readyFile)\n            }\n        }\n    }\n\n    override fun onDestroy() {\n        unregisterReceiver(replyReceiver)\n        executor.shutdown()\n        super.onDestroy()\n    }\n\n    private fun getCurrentVersionCode(): Long {\n        return try {\n            val info = packageManager.getPackageInfo(packageName, 0)\n            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode\n            else @Suppress("DEPRECATION") info.versionCode.toLong()\n        } catch (_: Exception) {\n            1L\n        }\n    }\n\n    private fun getCurrentVersionName(): String {\n        return try {\n            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"\n        } catch (_: Exception) {\n            "1.0.0"\n        }\n    }\n\n    private fun deriveBaseAndToken(): Pair<String, String>? {\n        val raw = etWebhookUrl.text.toString().trim().ifEmpty { Prefs.webhookUrl(this) }\n        if (!raw.startsWith("https://")) return null\n        return try {\n            val uri = Uri.parse(raw)\n            val scheme = uri.scheme ?: return null\n            val authority = uri.authority ?: return null\n            val token = uri.getQueryParameter("token").orEmpty()\n            Pair("$scheme://$authority", token)\n        } catch (_: Exception) {\n            null\n        }\n    }\n\n    private fun mobileApiRequest(\n        method: String,\n        path: String,\n        bodyJson: JSONObject? = null\n    ): Pair<Int, String> {\n        val pair = deriveBaseAndToken() ?: throw IOException("\u09B8\u09A0\u09BF\u0995 https:// \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987")\n        val sep = if (path.contains("?")) "&" else "?"\n        val tokenEnc = URLEncoder.encode(pair.second, "UTF-8")\n        val url = "${pair.first}$path${sep}token=$tokenEnc"\n        val conn = (URL(url).openConnection() as HttpURLConnection).apply {\n            requestMethod = method\n            connectTimeout = 15000\n            readTimeout = 30000\n            setRequestProperty("Accept", "application/json")\n            setRequestProperty("Connection", "close")\n            if (bodyJson != null) {\n                doOutput = true\n                setRequestProperty("Content-Type", "application/json; charset=UTF-8")\n            }\n        }\n        try {\n            if (bodyJson != null) {\n                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { w ->\n                    w.write(bodyJson.toString())\n                    w.flush()\n                }\n            }\n            val code = conn.responseCode\n            val stream = if (code in 200..299) conn.inputStream else conn.errorStream\n            val text = stream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""\n            return Pair(code, text)\n        } finally {\n            conn.disconnect()\n        }\n    }\n\n    private fun normalizeBdPhone(raw: String): String {\n        val digits = raw.replace(Regex("\\\\D+"), "")\n        if (digits.isEmpty()) return ""\n        if (digits.startsWith("880") && digits.length >= 13) return digits\n        if (digits.startsWith("01") && digits.length == 11) return "88$digits"\n        if (digits.startsWith("1") && digits.length == 10) return "880$digits"\n        return digits\n    }\n\n    private fun openDialer(phone: String) {\n        val clean = phone.replace(Regex("[^\\\\d+]"), "")\n        if (clean.isEmpty()) {\n            Toast.makeText(this, "\u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09A8\u09C7\u0987", Toast.LENGTH_SHORT).show()\n            return\n        }\n        try {\n            startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean")))\n        } catch (_: Exception) {\n            Toast.makeText(this, "\u0995\u09B2 \u0985\u09CD\u09AF\u09BE\u09AA \u0996\u09CB\u09B2\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF", Toast.LENGTH_SHORT).show()\n        }\n    }\n\n    private fun openWhatsAppWithText(phone: String, message: String) {\n        val waPhone = normalizeBdPhone(phone)\n        if (waPhone.isEmpty()) {\n            Toast.makeText(this, "\u09B8\u09A0\u09BF\u0995 \u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09A8\u09C7\u0987", Toast.LENGTH_SHORT).show()\n            return\n        }\n        try {\n            val encoded = URLEncoder.encode(message, "UTF-8")\n            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$waPhone?text=$encoded")))\n        } catch (_: Exception) {\n            Toast.makeText(this, "WhatsApp \u0996\u09CB\u09B2\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF", Toast.LENGTH_SHORT).show()\n        }\n    }\n\n    private fun buildOrderWhatsAppMessage(o: JSONObject): String {\n        val code = o.optString("orderCode")\n        val status = o.optString("status", "pending")\n        val statusBn = when (status) {\n            "confirmed" -> "\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1"\n            "shipped" -> "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 / \u09AA\u09A5\u09C7"\n            "delivered" -> "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09CD\u09A1"\n            "cancelled" -> "\u09AC\u09BE\u09A4\u09BF\u09B2"\n            else -> "\u09A8\u09A4\u09C1\u09A8 / \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982"\n        }\n        val sb = StringBuilder()\n        sb.append("\u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE\u09C1 \u0986\u09B2\u09BE\u0987\u0995\u09C1\u09AE! ").append(tvShopName.text.toString()).append(" \u09A5\u09C7\u0995\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09AC\u09BF\u09B8\u09CD\u09A4\u09BE\u09B0\u09BF\u09A4:\\n\\n")\n        sb.append("\u{1F9FE} \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u0982: ").append(code).append("\\n")\n        sb.append("\u{1F4CC} \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ").append(statusBn).append("\\n")\n        sb.append("\u{1F464} \u09A8\u09BE\u09AE: ").append(o.optString("customerName")).append("\\n")\n        val phone = o.optString("phone")\n        if (phone.isNotBlank()) sb.append("\u{1F4DE} \u09AE\u09CB\u09AC\u09BE\u0987\u09B2: ").append(phone).append("\\n")\n        val addr = o.optString("address")\n        if (addr.isNotBlank()) sb.append("\u{1F4CD} \u09A0\u09BF\u0995\u09BE\u09A8\u09BE: ").append(addr).append("\\n")\n        sb.append("\\n\u{1F4E6} \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u0995\u09C3\u09A4 \u09AA\u09A3\u09CD\u09AF:\\n\\n")\n        var subtotal = 0\n        val itemsArr = o.optJSONArray("items")\n        if (itemsArr != null && itemsArr.length() > 0) {\n            for (k in 0 until itemsArr.length()) {\n                val it = itemsArr.getJSONObject(k)\n                val nm = it.optString("productName")\n                val q = it.optInt("quantity", 1).coerceAtLeast(1)\n                val up = it.optInt("unitPrice", 0).coerceAtLeast(0)\n                val lineTotal = up * q\n                subtotal += lineTotal\n                sb.append("${k + 1}. ").append(nm).append("\\n")\n                if (up > 0) {\n                    sb.append("   ${q} \xD7 \u09F3${up} = \u09F3${lineTotal}\\n\\n")\n                } else {\n                    sb.append("   \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3: ${q}\u099F\u09BF\\n\\n")\n                }\n            }\n        } else {\n            val q = o.optInt("quantity", 1).coerceAtLeast(1)\n            val up = o.optInt("unitPrice", 0).coerceAtLeast(0)\n            subtotal = up * q\n            sb.append("1. ").append(o.optString("productName")).append("\\n")\n            if (up > 0) {\n                sb.append("   ${q} \xD7 \u09F3${up} = \u09F3${subtotal}\\n\\n")\n            } else {\n                sb.append("   \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3: ${q}\u099F\u09BF\\n\\n")\n            }\n        }\n        val dc = o.optInt("deliveryCharge", 0)\n        val total = o.optInt("totalAmount", 0)\n        val areaLabel = if (o.optString("deliveryArea") == "inside_dhaka") "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7" else "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7"\n        sb.append("\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\\n")\n        if (subtotal > 0) sb.append("\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3").append(subtotal).append("\\n")\n        if (dc > 0) sb.append("\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C (").append(areaLabel).append("): \u09F3").append(dc).append("\\n")\n        if (total > 0) sb.append("\u09AE\u09CB\u099F \u09AC\u09BF\u09B2: \u09F3").append(total).append("\\n")\n        val problem = o.optString("customerProblem")\n        if (problem.isNotBlank()) sb.append("\u{1F4DD} \u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F/\u09B8\u09AE\u09B8\u09CD\u09AF\u09BE: ").append(problem).append("\\n")\n        sb.append("\\n\u0995\u09CB\u09A8\u09CB \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8 \u09AC\u09BE \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8 \u09A5\u09BE\u0995\u09B2\u09C7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u0995\u09B0\u09C1\u09A8\u0964 \u09A7\u09A8\u09CD\u09AF\u09AC\u09BE\u09A6!")\n        return sb.toString().trim()\n    }\n\n    private fun loadOrdersFromServer() {\n        tvOrdersStatus.text = "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B2\u09CB\u09A1 \u09B9\u099A\u09CD\u099B\u09C7..."\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest("GET", "/api/mobile/orders")\n                var loadedProducts = cachedProducts\n                try {\n                    val (pCode, pBody) = mobileApiRequest("GET", "/api/mobile/products")\n                    if (pCode in 200..299) {\n                        loadedProducts = JSONObject(pBody).optJSONArray("products") ?: JSONArray()\n                    }\n                } catch (_: Exception) {\n                }\n                runOnUiThread {\n                    cachedProducts = loadedProducts\n                    if (code !in 200..299) {\n                        tvOrdersStatus.text = "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B2\u09CB\u09A1 \u09B9\u09AF\u09BC\u09A8\u09BF ($code): \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u0993 \u099F\u09CB\u0995\u09C7\u09A8 \u099A\u09C7\u0995 \u0995\u09B0\u09C1\u09A8\u0964"\n                        return@runOnUiThread\n                    }\n                    val json = JSONObject(body)\n                    deliveryInsideCharge = json.optInt("deliveryInsideDhaka", deliveryInsideCharge)\n                    deliveryOutsideCharge = json.optInt("deliveryOutsideDhaka", deliveryOutsideCharge)\n                    val orders = json.optJSONArray("orders") ?: JSONArray()\n                    val summary = json.optJSONObject("summary")\n                    val total = summary?.optInt("total", orders.length()) ?: orders.length()\n                    val pending = summary?.optInt("pending", 0) ?: 0\n                    val rev = summary?.optInt("revenue", 0) ?: 0\n                    tvOrdersSummary.text = "\u09AE\u09CB\u099F $total \xB7 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 $pending \xB7 \u09F3$rev"\n                    tvOrdersStatus.text = if (orders.length() == 0) {\n                        "\u098F\u0996\u09A8\u09CB \u0995\u09CB\u09A8\u09CB \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u09C7\u0987\u0964 \u099A\u09CD\u09AF\u09BE\u099F\u09C7 \u09AB\u09CB\u09A8 \u0993 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7\u0987 \u0985\u099F\u09CB-\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u09B8\u09AC\u09C7\u0964"\n                    } else {\n                        "\u09AE\u09CB\u099F ${orders.length()}\u099F\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A6\u09C7\u0996\u09BE\u099A\u09CD\u099B\u09C7\u0964"\n                    }\n                    renderOrderCards(orders)\n                }\n            } catch (e: Exception) {\n                runOnUiThread { tvOrdersStatus.text = "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message ?: "\u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE"}" }\n            }\n        }\n    }\n\n    private fun renderOrderCards(orders: JSONArray) {\n        containerOrders.removeAllViews()\n        val dp = resources.displayMetrics.density\n        val pad = (12 * dp).toInt()\n        val gap = (10 * dp).toInt()\n\n        for (i in 0 until orders.length()) {\n            val o = orders.getJSONObject(i)\n            val id = o.optString("id")\n            val code = o.optString("orderCode")\n            val status = o.optString("status", "pending")\n            val phone = o.optString("phone")\n            val statusBn = when (status) {\n                "confirmed" -> "\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1"\n                "shipped" -> "\u09B6\u09BF\u09AA\u09A1 / \u09AA\u09A5\u09C7"\n                "delivered" -> "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09CD\u09A1"\n                "cancelled" -> "\u09AC\u09BE\u09A4\u09BF\u09B2"\n                else -> "\u09A8\u09A4\u09C1\u09A8 / \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982"\n            }\n\n            val card = LinearLayout(this).apply {\n                orientation = LinearLayout.VERTICAL\n                setBackgroundResource(R.drawable.bg_card)\n                setPadding(pad, pad, pad, pad)\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { bottomMargin = gap }\n            }\n\n            val title = TextView(this).apply {\n                text = "$code \xB7 $statusBn"\n                setTextColor(getColor(if (status == "cancelled") R.color.status_error else R.color.brand_teal))\n                textSize = 13f\n                setTypeface(null, android.graphics.Typeface.BOLD)\n            }\n            val cust = TextView(this).apply {\n                text = "${o.optString("customerName")}${if (phone.isNotBlank()) " \xB7 $phone" else ""}"\n                setTextColor(getColor(R.color.text_primary))\n                textSize = 14f\n                setTypeface(null, android.graphics.Typeface.BOLD)\n            }\n\n            // Direct Call & WhatsApp buttons row when phone exists\n            val contactRow = LinearLayout(this).apply {\n                orientation = LinearLayout.HORIZONTAL\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (6 * dp).toInt() }\n            }\n            if (phone.isNotBlank()) {\n                val btnCall = Button(this).apply {\n                    text = "\u{1F4DE} \u0995\u09B2 \u0995\u09B0\u09C1\u09A8"\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                    setTextColor(getColor(R.color.text_primary))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {\n                        marginEnd = (4 * dp).toInt()\n                    }\n                    setOnClickListener { openDialer(phone) }\n                }\n                val btnWa = Button(this).apply {\n                    text = "\u{1F4AC} WhatsApp-\u098F \u0985\u09B0\u09CD\u09A1\u09BE\u09B0"\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal_soft))\n                    setTextColor(getColor(R.color.brand_teal))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1.3f)\n                    setOnClickListener { openWhatsAppWithText(phone, buildOrderWhatsAppMessage(o)) }\n                }\n                contactRow.addView(btnCall)\n                contactRow.addView(btnWa)\n            }\n\n            val itemsArr = o.optJSONArray("items")\n            val itemLines = if (itemsArr != null && itemsArr.length() > 0) {\n                val list = mutableListOf<String>()\n                for (k in 0 until itemsArr.length()) {\n                    val it = itemsArr.getJSONObject(k)\n                    val up = it.optInt("unitPrice", 0)\n                    val q = it.optInt("quantity", 1)\n                    list.add("\u2022 ${it.optString("productName")} \xD7 $q${if (up > 0) " (\u09F3${up * q})" else ""}")\n                }\n                list.joinToString("\\n")\n            } else {\n                "\u2022 ${o.optString("productName")} \xD7 ${o.optInt("quantity", 1)}"\n            }\n\n            val details = TextView(this).apply {\n                val totalAmt = o.optInt("totalAmount", 0)\n                val deliveryAmt = o.optInt("deliveryCharge", 0)\n                val addr = o.optString("address")\n                val problem = o.optString("customerProblem")\n                val courierName = o.optString("courierName")\n                val trackingCode = o.optString("trackingCode")\n                val courierStatus = o.optString("courierStatus")\n                val courierLine = listOf(\n                    courierName,\n                    if (trackingCode.isNotBlank()) "\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982: $trackingCode" else "",\n                    courierStatus\n                ).filter { it.isNotBlank() }.joinToString(" \xB7 ")\n                text = itemLines +\n                    (if (totalAmt > 0) "\\n\u09AE\u09CB\u099F: \u09F3$totalAmt (\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09F3$deliveryAmt)" else "") +\n                    (if (addr.isNotBlank()) "\\n\u09A0\u09BF\u0995\u09BE\u09A8\u09BE: $addr" else "") +\n                    (if (problem.isNotBlank()) "\\n\u09B8\u09AE\u09B8\u09CD\u09AF\u09BE/\u09A8\u09CB\u099F: $problem" else "") +\n                    (if (courierLine.isNotBlank()) "\\n\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0: $courierLine" else "")\n                setTextColor(getColor(R.color.text_secondary))\n                textSize = 12f\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (4 * dp).toInt() }\n            }\n\n            val row = LinearLayout(this).apply {\n                orientation = LinearLayout.HORIZONTAL\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (8 * dp).toInt() }\n            }\n\n            val actions = listOf(\n                Pair("\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE", "confirmed"),\n                Pair("\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7", "shipped"),\n                Pair("\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09CD\u09A1", "delivered"),\n                Pair("\u09AC\u09BE\u09A4\u09BF\u09B2", "cancelled")\n            )\n            for ((label, nextStatus) in actions) {\n                val btn = Button(this).apply {\n                    text = label\n                    isAllCaps = false\n                    textSize = 10f\n                    setPadding(0, 0, 0, 0)\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(\n                        getColor(if (status == nextStatus) R.color.brand_teal else R.color.bg_canvas)\n                    )\n                    setTextColor(getColor(if (status == nextStatus) R.color.surface else R.color.text_primary))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {\n                        marginEnd = (4 * dp).toInt()\n                    }\n                    setOnClickListener { updateOrderStatus(id, nextStatus) }\n                }\n                row.addView(btn)\n            }\n\n            val toolsRow = LinearLayout(this).apply {\n                orientation = LinearLayout.HORIZONTAL\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (6 * dp).toInt() }\n            }\n            val btnEdit = Button(this).apply {\n                text = "\u270F\uFE0F \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u098F\u09A1\u09BF\u099F / \u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997"\n                isAllCaps = false\n                textSize = 11f\n                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                setTextColor(getColor(R.color.text_primary))\n                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f).apply {\n                    marginEnd = (4 * dp).toInt()\n                }\n                setOnClickListener { showEditOrderDialog(o) }\n            }\n            val btnCourier = Button(this).apply {\n                text = "\u{1F69A} \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A4\u09A5\u09CD\u09AF"\n                isAllCaps = false\n                textSize = 11f\n                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                setTextColor(getColor(R.color.brand_teal))\n                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f)\n                setOnClickListener {\n                    showCourierDialog(\n                        id,\n                        code,\n                        o.optString("courierName"),\n                        o.optString("trackingCode"),\n                        o.optString("courierStatus")\n                    )\n                }\n            }\n            toolsRow.addView(btnEdit)\n            toolsRow.addView(btnCourier)\n\n            card.addView(title)\n            card.addView(cust)\n            if (phone.isNotBlank()) card.addView(contactRow)\n            card.addView(details)\n            if (status == "cancelled") {\n                val btnRestore = Button(this).apply {\n                    text = "\u21A9\uFE0F \u09AC\u09BE\u09A4\u09BF\u09B2 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u09AC\u09BE\u09B0 \u09AB\u09BF\u09B0\u09BF\u09AF\u09BC\u09C7 \u0986\u09A8\u09C1\u09A8 (\u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982)"\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal))\n                    setTextColor(getColor(R.color.surface))\n                    layoutParams = LinearLayout.LayoutParams(\n                        LinearLayout.LayoutParams.MATCH_PARENT,\n                        (38 * dp).toInt()\n                    ).apply { topMargin = (8 * dp).toInt() }\n                    setOnClickListener { updateOrderStatus(id, "pending") }\n                }\n                card.addView(btnRestore)\n            }\n            card.addView(row)\n            card.addView(toolsRow)\n            containerOrders.addView(card)\n        }\n    }\n\n    private fun showEditOrderDialog(order: JSONObject) {\n        val orderId = order.optString("id")\n        val orderCode = order.optString("orderCode")\n        val dp = resources.displayMetrics.density\n        val pad = (14 * dp).toInt()\n\n        val scroll = ScrollView(this)\n        val box = LinearLayout(this).apply {\n            orientation = LinearLayout.VERTICAL\n            setPadding(pad, pad / 2, pad, pad / 2)\n        }\n        scroll.addView(box)\n\n        val etName = EditText(this).apply {\n            hint = "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE"\n            setText(order.optString("customerName"))\n        }\n        val etPhone = EditText(this).apply {\n            hint = "\u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0"\n            setText(order.optString("phone"))\n        }\n        val etAddr = EditText(this).apply {\n            hint = "\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE"\n            setText(order.optString("address"))\n        }\n        val etProblem = EditText(this).apply {\n            hint = "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE / \u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F"\n            setText(order.optString("customerProblem"))\n        }\n        val cbInsideDhaka = CheckBox(this).apply {\n            text = "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 (\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09F3$deliveryInsideCharge; \u0986\u09A8\u099A\u09C7\u0995 \u0995\u09B0\u09B2\u09C7 \u09F3$deliveryOutsideCharge)"\n            isChecked = order.optString("deliveryArea", "outside_dhaka") == "inside_dhaka"\n        }\n\n        // Mutable working list of items\n        val itemsList = mutableListOf<JSONObject>()\n        val existingArr = order.optJSONArray("items")\n        if (existingArr != null && existingArr.length() > 0) {\n            for (k in 0 until existingArr.length()) {\n                val src = existingArr.getJSONObject(k)\n                itemsList.add(JSONObject(src.toString()))\n            }\n        } else {\n            itemsList.add(\n                JSONObject().apply {\n                    put("productId", if (order.isNull("productId")) JSONObject.NULL else order.optString("productId"))\n                    put("productName", order.optString("productName", "\u09AA\u09A3\u09CD\u09AF"))\n                    put("quantity", order.optInt("quantity", 1).coerceAtLeast(1))\n                    put("unitPrice", order.optInt("unitPrice", 0).coerceAtLeast(0))\n                }\n            )\n        }\n\n        val itemsContainer = LinearLayout(this).apply {\n            orientation = LinearLayout.VERTICAL\n        }\n        val tvTotalPreview = TextView(this).apply {\n            setTextColor(getColor(R.color.brand_teal))\n            textSize = 13f\n            setTypeface(null, android.graphics.Typeface.BOLD)\n            setPadding(0, (8 * dp).toInt(), 0, (4 * dp).toInt())\n        }\n\n        fun refreshItemViews() {\n            itemsContainer.removeAllViews()\n            var subtotal = 0\n            for (idx in itemsList.indices) {\n                val item = itemsList[idx]\n                val q = item.optInt("quantity", 1).coerceAtLeast(1)\n                val up = item.optInt("unitPrice", 0).coerceAtLeast(0)\n                subtotal += q * up\n\n                val itemRow = LinearLayout(this).apply {\n                    orientation = LinearLayout.HORIZONTAL\n                    setPadding(0, (4 * dp).toInt(), 0, (4 * dp).toInt())\n                }\n                val tvItem = TextView(this).apply {\n                    text = "${item.optString("productName")} \xD7 $q (\u09F3${up * q})"\n                    textSize = 12f\n                    setTextColor(getColor(R.color.text_primary))\n                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)\n                }\n                val btnPlus = Button(this).apply {\n                    text = "+"\n                    textSize = 12f\n                    setPadding(0, 0, 0, 0)\n                    layoutParams = LinearLayout.LayoutParams((36 * dp).toInt(), (32 * dp).toInt())\n                    setOnClickListener {\n                        item.put("quantity", (q + 1).coerceAtMost(99))\n                        refreshItemViews()\n                    }\n                }\n                val btnMinus = Button(this).apply {\n                    text = "-"\n                    textSize = 12f\n                    setPadding(0, 0, 0, 0)\n                    layoutParams = LinearLayout.LayoutParams((36 * dp).toInt(), (32 * dp).toInt())\n                    setOnClickListener {\n                        if (q > 1) {\n                            item.put("quantity", q - 1)\n                        } else {\n                            itemsList.removeAt(idx)\n                        }\n                        refreshItemViews()\n                    }\n                }\n                itemRow.addView(tvItem)\n                itemRow.addView(btnMinus)\n                itemRow.addView(btnPlus)\n                itemsContainer.addView(itemRow)\n            }\n            val dc = if (subtotal > 0) {\n                if (cbInsideDhaka.isChecked) deliveryInsideCharge else deliveryOutsideCharge\n            } else 0\n            tvTotalPreview.text = "\u09B8\u09BE\u09AC\u099F\u09CB\u099F\u09BE\u09B2: \u09F3$subtotal + \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF: \u09F3$dc = \u09AE\u09CB\u099F: \u09F3${subtotal + dc}"\n        }\n\n        cbInsideDhaka.setOnCheckedChangeListener { _, _ -> refreshItemViews() }\n\n        val lblItems = TextView(this).apply {\n            text = "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09AA\u09A3\u09CD\u09AF\u09B8\u09AE\u09C2\u09B9:"\n            textSize = 12f\n            setTypeface(null, android.graphics.Typeface.BOLD)\n            setPadding(0, (8 * dp).toInt(), 0, (4 * dp).toInt())\n        }\n\n        box.addView(etName)\n        box.addView(etPhone)\n        box.addView(etAddr)\n        box.addView(etProblem)\n        box.addView(cbInsideDhaka)\n        box.addView(lblItems)\n        box.addView(itemsContainer)\n\n        // Product catalog dropdown to add more products\n        if (cachedProducts.length() > 0) {\n            val labels = mutableListOf<String>()\n            for (pIdx in 0 until cachedProducts.length()) {\n                val p = cachedProducts.getJSONObject(pIdx)\n                labels.add("${p.optString("name")} \u2014 \u09F3${p.optInt("price", 0)}")\n            }\n            val spinner = Spinner(this).apply {\n                adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, labels)\n            }\n            val btnAddProd = Button(this).apply {\n                text = "+ \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09BF\u09A4 \u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8"\n                isAllCaps = false\n                textSize = 12f\n                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                setTextColor(getColor(R.color.brand_teal))\n                setOnClickListener {\n                    val pos = spinner.selectedItemPosition\n                    if (pos in 0 until cachedProducts.length()) {\n                        val chosen = cachedProducts.getJSONObject(pos)\n                        val pid = chosen.optString("id")\n                        val existing = itemsList.firstOrNull { it.optString("productId") == pid }\n                        if (existing != null) {\n                            existing.put("quantity", (existing.optInt("quantity", 1) + 1).coerceAtMost(99))\n                        } else {\n                            itemsList.add(\n                                JSONObject().apply {\n                                    put("productId", pid)\n                                    put("productName", chosen.optString("name"))\n                                    put("quantity", 1)\n                                    put("unitPrice", chosen.optInt("price", 0))\n                                }\n                            )\n                        }\n                        refreshItemViews()\n                    }\n                }\n            }\n            box.addView(spinner)\n            box.addView(btnAddProd)\n        }\n\n        box.addView(tvTotalPreview)\n        refreshItemViews()\n\n        AlertDialog.Builder(this)\n            .setTitle("$orderCode \u2014 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u098F\u09A1\u09BF\u099F \u0995\u09B0\u09C1\u09A8")\n            .setView(scroll)\n            .setNegativeButton("\u09AC\u09BE\u09A4\u09BF\u09B2", null)\n            .setPositiveButton("\u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8") { _, _ ->\n                val itemsJson = JSONArray()\n                for (item in itemsList) itemsJson.put(item)\n                val payload = JSONObject().apply {\n                    put("customerName", etName.text.toString().trim())\n                    put("phone", etPhone.text.toString().trim())\n                    put("address", etAddr.text.toString().trim())\n                    put("customerProblem", etProblem.text.toString().trim())\n                    put("deliveryArea", if (cbInsideDhaka.isChecked) "inside_dhaka" else "outside_dhaka")\n                    if (itemsJson.length() > 0) put("items", itemsJson)\n                }\n                executor.execute {\n                    try {\n                        val (resCode, _) = mobileApiRequest("PUT", "/api/mobile/orders/$orderId", payload)\n                        runOnUiThread {\n                            if (resCode in 200..299) {\n                                Toast.makeText(this@MainActivity, "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u09AA\u09A1\u09C7\u099F \u0993 \u0993\u09AF\u09BC\u09C7\u09AC\u09B8\u09BE\u0987\u099F\u09C7 \u09B8\u09BF\u0999\u09CD\u0995 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                                loadOrdersFromServer()\n                            } else {\n                                Toast.makeText(this@MainActivity, "\u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09A8\u09BF ($resCode)", Toast.LENGTH_SHORT).show()\n                            }\n                        }\n                    } catch (e: Exception) {\n                        runOnUiThread { Toast.makeText(this@MainActivity, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show() }\n                    }\n                }\n            }\n            .show()\n    }\n\n    private fun showCourierDialog(\n        orderId: String,\n        orderCode: String,\n        currentCourier: String,\n        currentTracking: String,\n        currentStatus: String\n    ) {\n        val dp = resources.displayMetrics.density\n        val pad = (16 * dp).toInt()\n        val scroll = ScrollView(this)\n        val box = LinearLayout(this).apply {\n            orientation = LinearLayout.VERTICAL\n            setPadding(pad, pad / 2, pad, pad / 2)\n        }\n        scroll.addView(box)\n\n        val lblMode = TextView(this).apply {\n            text = "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A7\u09B0\u09A8"\n            textSize = 12f\n            setTypeface(null, android.graphics.Typeface.BOLD)\n            setPadding(0, 0, 0, (4 * dp).toInt())\n        }\n        val rgDelivery = android.widget.RadioGroup(this).apply {\n            orientation = android.widget.RadioGroup.HORIZONTAL\n        }\n        val rbHome = android.widget.RadioButton(this).apply {\n            id = View.generateViewId()\n            text = "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF"\n            isChecked = !currentStatus.contains("\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F") && !currentStatus.lowercase().contains("point")\n        }\n        val rbPoint = android.widget.RadioButton(this).apply {\n            id = View.generateViewId()\n            text = "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF"\n            isChecked = currentStatus.contains("\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F") || currentStatus.lowercase().contains("point")\n        }\n        rgDelivery.addView(rbHome)\n        rgDelivery.addView(rbPoint)\n\n        val providers = listOf("Steadfast", "Pathao", "RedX")\n        val spProvider = Spinner(this).apply {\n            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, providers)\n            val idx = providers.indexOfFirst { it.equals(currentCourier, ignoreCase = true) }\n            if (idx >= 0) setSelection(idx)\n        }\n\n        val etCourier = EditText(this).apply {\n            hint = "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A8\u09BE\u09AE (\u09AE\u09CD\u09AF\u09BE\u09A8\u09C1\u09AF\u09BC\u09BE\u09B2 \u09B8\u09C7\u09AD)"\n            setText(currentCourier)\n        }\n        val etTrack = EditText(this).apply {\n            hint = "\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u0995\u09CB\u09A1"\n            setText(currentTracking)\n        }\n        val etCStatus = EditText(this).apply {\n            hint = "\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8"\n            setText(currentStatus)\n        }\n\n        box.addView(lblMode)\n        box.addView(rgDelivery)\n        box.addView(spProvider)\n        box.addView(etCourier)\n        box.addView(etTrack)\n        box.addView(etCStatus)\n\n        AlertDialog.Builder(this)\n            .setTitle("$orderCode \xB7 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0")\n            .setView(scroll)\n            .setNegativeButton("\u09AC\u09BE\u09A4\u09BF\u09B2", null)\n            .setNeutralButton("\u09AE\u09CD\u09AF\u09BE\u09A8\u09C1\u09AF\u09BC\u09BE\u09B2 \u09B8\u09C7\u09AD") { _, _ ->\n                val modeLabel = if (rbPoint.isChecked) "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" else "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF"\n                val st = etCStatus.text.toString().trim().ifEmpty { modeLabel }\n                val payload = JSONObject().apply {\n                    put("status", "shipped")\n                    put("courierName", etCourier.text.toString().trim())\n                    put("trackingCode", etTrack.text.toString().trim())\n                    put("courierStatus", st)\n                }\n                executor.execute {\n                    try {\n                        val (resCode, _) = mobileApiRequest("PUT", "/api/mobile/orders/$orderId", payload)\n                        runOnUiThread {\n                            if (resCode in 200..299) {\n                                Toast.makeText(this@MainActivity, "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A4\u09A5\u09CD\u09AF \u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                                loadOrdersFromServer()\n                            } else {\n                                Toast.makeText(this@MainActivity, "\u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09A8\u09BF ($resCode)", Toast.LENGTH_SHORT).show()\n                            }\n                        }\n                    } catch (e: Exception) {\n                        runOnUiThread { Toast.makeText(this@MainActivity, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show() }\n                    }\n                }\n            }\n            .setPositiveButton("API-\u09A4\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8") { _, _ ->\n                val provider = providers[spProvider.selectedItemPosition].lowercase()\n                val deliveryType = if (rbPoint.isChecked) "point" else "home"\n                val deliveryLabel = if (rbPoint.isChecked) "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" else "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF"\n                val payload = JSONObject().apply {\n                    put("provider", provider)\n                    put("deliveryType", deliveryType)\n                }\n                executor.execute {\n                    try {\n                        val (resCode, body) = mobileApiRequest(\n                            "POST",\n                            "/api/mobile/orders/$orderId/dispatch-courier",\n                            payload\n                        )\n                        runOnUiThread {\n                            if (resCode in 200..299) {\n                                Toast.makeText(\n                                    this@MainActivity,\n                                    "$provider ($deliveryLabel) \u09AC\u09C1\u0995\u09BF\u0982 \u09B8\u09AB\u09B2",\n                                    Toast.LENGTH_SHORT\n                                ).show()\n                                loadOrdersFromServer()\n                            } else {\n                                val errMsg = try {\n                                    JSONObject(body).optString("error", "\u09AC\u09C1\u0995\u09BF\u0982 \u09B9\u09AF\u09BC\u09A8\u09BF ($resCode)")\n                                } catch (_: Exception) {\n                                    "\u09AC\u09C1\u0995\u09BF\u0982 \u09B9\u09AF\u09BC\u09A8\u09BF ($resCode)"\n                                }\n                                Toast.makeText(this@MainActivity, errMsg, Toast.LENGTH_LONG).show()\n                            }\n                        }\n                    } catch (e: Exception) {\n                        runOnUiThread {\n                            Toast.makeText(this@MainActivity, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show()\n                        }\n                    }\n                }\n            }\n            .show()\n    }\n\n    private fun updateOrderStatus(orderId: String, status: String) {\n        executor.execute {\n            try {\n                val (code, _) = mobileApiRequest(\n                    "PUT",\n                    "/api/mobile/orders/$orderId",\n                    JSONObject().put("status", status)\n                )\n                runOnUiThread {\n                    if (code in 200..299) {\n                        Toast.makeText(this, "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8 \u0986\u09AA\u09A1\u09C7\u099F \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                        loadOrdersFromServer()\n                    } else {\n                        Toast.makeText(this, "\u0986\u09AA\u09A1\u09C7\u099F \u09B9\u09AF\u09BC\u09A8\u09BF ($code)", Toast.LENGTH_SHORT).show()\n                    }\n                }\n            } catch (e: Exception) {\n                runOnUiThread { Toast.makeText(this, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show() }\n            }\n        }\n    }\n\n    private fun loadEscalationsFromServer() {\n        tvEscalationsStatus.text = "\u09B2\u09CB\u09A1 \u09B9\u099A\u09CD\u099B\u09C7..."\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest("GET", "/api/mobile/escalations")\n                runOnUiThread {\n                    if (code !in 200..299) {\n                        tvEscalationsStatus.text = "\u09B2\u09CB\u09A1 \u09B9\u09AF\u09BC\u09A8\u09BF ($code): \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u0993 \u099F\u09CB\u0995\u09C7\u09A8 \u099A\u09C7\u0995 \u0995\u09B0\u09C1\u09A8\u0964"\n                        return@runOnUiThread\n                    }\n                    val json = JSONObject(body)\n                    val list = json.optJSONArray("escalations") ?: JSONArray()\n                    val openCount = json.optInt("openCount", 0)\n                    tvEscalationsSummary.text = "\u09A6\u09BE\u09AE\u09BE\u09A6\u09BE\u09AE\u09BF \u0993 \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 (${list.length()}) \xB7 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09AE\u09BE\u09A3 $openCount"\n                    tvEscalationsStatus.text = if (list.length() == 0) {\n                        "\u098F\u0996\u09A8\u09CB \u0995\u09CB\u09A8\u09CB \u09A6\u09BE\u09AE\u09BE\u09A6\u09BE\u09AE\u09BF \u09AC\u09BE \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 \u09B0\u09BF\u0995\u09CB\u09AF\u09BC\u09C7\u09B8\u09CD\u099F \u0986\u09B8\u09C7\u09A8\u09BF\u0964"\n                    } else {\n                        "\u09AE\u09CB\u099F ${list.length()}\u099F\u09BF \u099A\u09CD\u09AF\u09BE\u099F \u09AB\u09B2\u09CB-\u0986\u09AA\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0986\u09B2\u09BE\u09A6\u09BE \u0995\u09B0\u09BE \u0986\u099B\u09C7\u0964"\n                    }\n                    renderEscalationCards(list)\n                }\n            } catch (e: Exception) {\n                runOnUiThread { tvEscalationsStatus.text = "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message ?: "\u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE"}" }\n            }\n        }\n    }\n\n    private fun renderEscalationCards(list: JSONArray) {\n        containerEscalations.removeAllViews()\n        val dp = resources.displayMetrics.density\n        val pad = (12 * dp).toInt()\n        val gap = (10 * dp).toInt()\n\n        for (i in 0 until list.length()) {\n            val item = list.getJSONObject(i)\n            val id = item.optString("id")\n            val sender = item.optString("senderName")\n            val phone = item.optString("phone")\n            val category = item.optString("category", "discount")\n            val status = item.optString("status", "open")\n            val catBn = when (category) {\n                "wholesale" -> "\u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 / \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF"\n                "both" -> "\u09A6\u09BE\u09AE\u09BE\u09A6\u09BE\u09AE\u09BF \u0993 \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2"\n                else -> "\u09A6\u09BE\u09AE\u09BE\u09A6\u09BE\u09AE\u09BF / \u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F"\n            }\n            val stBn = when (status) {\n                "contacted" -> "\u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7"\n                "resolved" -> "\u09B8\u09AE\u09BE\u09A7\u09BE\u09A8"\n                else -> "\u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09AE\u09BE\u09A3"\n            }\n\n            val card = LinearLayout(this).apply {\n                orientation = LinearLayout.VERTICAL\n                setBackgroundResource(R.drawable.bg_card)\n                setPadding(pad, pad, pad, pad)\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { bottomMargin = gap }\n            }\n\n            val badge = TextView(this).apply {\n                text = "$catBn \xB7 $stBn"\n                setTextColor(getColor(if (status == "open") R.color.status_warn else R.color.brand_teal))\n                textSize = 12f\n                setTypeface(null, android.graphics.Typeface.BOLD)\n            }\n            val nameView = TextView(this).apply {\n                text = "$sender${if (phone.isNotBlank()) " \xB7 $phone" else ""}"\n                setTextColor(getColor(R.color.text_primary))\n                textSize = 14f\n                setTypeface(null, android.graphics.Typeface.BOLD)\n            }\n            val msgView = TextView(this).apply {\n                val prod = item.optString("matchedProductName")\n                text = (if (prod.isNotBlank()) "\u09AA\u09A3\u09CD\u09AF: $prod\\n" else "") +\n                    "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0: ${item.optString("customerMessage")}"\n                setTextColor(getColor(R.color.text_secondary))\n                textSize = 12f\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (4 * dp).toInt() }\n            }\n\n            card.addView(badge)\n            card.addView(nameView)\n            card.addView(msgView)\n\n            if (phone.isNotBlank()) {\n                val contactRow = LinearLayout(this).apply {\n                    orientation = LinearLayout.HORIZONTAL\n                    layoutParams = LinearLayout.LayoutParams(\n                        LinearLayout.LayoutParams.MATCH_PARENT,\n                        LinearLayout.LayoutParams.WRAP_CONTENT\n                    ).apply { topMargin = (6 * dp).toInt() }\n                }\n                val btnCall = Button(this).apply {\n                    text = "\u{1F4DE} \u0995\u09B2"\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                    setTextColor(getColor(R.color.text_primary))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {\n                        marginEnd = (4 * dp).toInt()\n                    }\n                    setOnClickListener { openDialer(phone) }\n                }\n                val btnWa = Button(this).apply {\n                    text = "\u{1F4AC} WhatsApp"\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal_soft))\n                    setTextColor(getColor(R.color.brand_teal))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f)\n                    setOnClickListener {\n                        openWhatsAppWithText(\n                            phone,\n                            "\u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE\u09C1 \u0986\u09B2\u09BE\u0987\u0995\u09C1\u09AE $sender! \u0986\u09AA\u09A8\u09BE\u09B0 $catBn \u09B8\u0982\u0995\u09CD\u09B0\u09BE\u09A8\u09CD\u09A4 \u09AE\u09C7\u09B8\u09C7\u099C\u099F\u09BF \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09BF\u0964 \u0986\u09AA\u09A8\u09BF \u0995\u09AF\u09BC \u09AA\u09BF\u09B8 \u09A8\u09BF\u09A4\u09C7 \u099A\u09BE\u09A8 \u099C\u09BE\u09A8\u09BE\u09B2\u09C7 \u0986\u09AE\u09B0\u09BE \u09B8\u09C7\u09B0\u09BE \u09A6\u09BE\u09AE\u099F\u09BF \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u09CB\u0964"\n                        )\n                    }\n                }\n                contactRow.addView(btnCall)\n                contactRow.addView(btnWa)\n                card.addView(contactRow)\n            }\n\n            val stRow = LinearLayout(this).apply {\n                orientation = LinearLayout.HORIZONTAL\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (6 * dp).toInt() }\n            }\n            for ((label, nextSt) in listOf(Pair("\u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", "contacted"), Pair("\u09B8\u09AE\u09BE\u09A7\u09BE\u09A8", "resolved"))) {\n                val btn = Button(this).apply {\n                    text = label\n                    isAllCaps = false\n                    textSize = 11f\n                    backgroundTintList = android.content.res.ColorStateList.valueOf(\n                        getColor(if (status == nextSt) R.color.brand_teal else R.color.bg_canvas)\n                    )\n                    setTextColor(getColor(if (status == nextSt) R.color.surface else R.color.text_primary))\n                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {\n                        marginEnd = (4 * dp).toInt()\n                    }\n                    setOnClickListener { updateEscalationStatus(id, nextSt) }\n                }\n                stRow.addView(btn)\n            }\n            card.addView(stRow)\n            containerEscalations.addView(card)\n        }\n    }\n\n    private fun updateEscalationStatus(escId: String, status: String) {\n        executor.execute {\n            try {\n                val (code, _) = mobileApiRequest(\n                    "PUT",\n                    "/api/mobile/escalations/$escId",\n                    JSONObject().put("status", status)\n                )\n                runOnUiThread {\n                    if (code in 200..299) {\n                        Toast.makeText(this, "\u0986\u09AA\u09A1\u09C7\u099F \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                        loadEscalationsFromServer()\n                    } else {\n                        Toast.makeText(this, "\u0986\u09AA\u09A1\u09C7\u099F \u09B9\u09AF\u09BC\u09A8\u09BF ($code)", Toast.LENGTH_SHORT).show()\n                    }\n                }\n            } catch (e: Exception) {\n                runOnUiThread { Toast.makeText(this, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show() }\n            }\n        }\n    }\n\n    private fun loadProductsFromServer() {\n        tvProductsStatus.visibility = View.VISIBLE\n        tvProductsStatus.text = "\u09AA\u09A3\u09CD\u09AF \u09B2\u09CB\u09A1 \u09B9\u099A\u09CD\u099B\u09C7..."\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest("GET", "/api/mobile/products")\n                runOnUiThread {\n                    if (code !in 200..299) {\n                        tvProductsStatus.text = "\u09AA\u09A3\u09CD\u09AF \u09B2\u09CB\u09A1 \u09B9\u09AF\u09BC\u09A8\u09BF ($code)\u0964"\n                        return@runOnUiThread\n                    }\n                    val products = JSONObject(body).optJSONArray("products") ?: JSONArray()\n                    cachedProducts = products\n                    tvProductsStatus.text = "\u09AE\u09CB\u099F ${products.length()}\u099F\u09BF \u09AA\u09A3\u09CD\u09AF\u0964"\n                    renderProductCards(products)\n                }\n            } catch (e: Exception) {\n                runOnUiThread { tvProductsStatus.text = "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}" }\n            }\n        }\n    }\n\n    private fun renderProductCards(products: JSONArray) {\n        containerProducts.removeAllViews()\n        val dp = resources.displayMetrics.density\n        val pad = (12 * dp).toInt()\n        val gap = (10 * dp).toInt()\n\n        for (i in 0 until products.length()) {\n            val p = products.getJSONObject(i)\n            val id = p.optString("id")\n            val inStock = p.optBoolean("inStock", true)\n\n            val card = LinearLayout(this).apply {\n                orientation = LinearLayout.VERTICAL\n                setBackgroundResource(R.drawable.bg_card)\n                setPadding(pad, pad, pad, pad)\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { bottomMargin = gap }\n            }\n\n            val nameView = TextView(this).apply {\n                text = p.optString("name")\n                setTextColor(getColor(R.color.text_primary))\n                textSize = 14f\n                setTypeface(null, android.graphics.Typeface.BOLD)\n            }\n            val metaView = TextView(this).apply {\n                val stockLabel = if (inStock) "\u09B8\u09CD\u099F\u0995 \u0986\u099B\u09C7 (${p.optInt("stock", 0)})" else "\u09B8\u09CD\u099F\u0995 \u09B6\u09C7\u09B7"\n                text = "\u09F3${p.optInt("price", 0)} \xB7 $stockLabel"\n                setTextColor(getColor(if (inStock) R.color.brand_teal else R.color.status_error))\n                textSize = 12f\n            }\n\n            val row = LinearLayout(this).apply {\n                orientation = LinearLayout.HORIZONTAL\n                layoutParams = LinearLayout.LayoutParams(\n                    LinearLayout.LayoutParams.MATCH_PARENT,\n                    LinearLayout.LayoutParams.WRAP_CONTENT\n                ).apply { topMargin = (8 * dp).toInt() }\n            }\n\n            val btnToggle = Button(this).apply {\n                text = if (inStock) "\u09B8\u09CD\u099F\u0995 \u09B6\u09C7\u09B7 \u0995\u09B0\u09C1\u09A8" else "\u09B8\u09CD\u099F\u0995 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"\n                isAllCaps = false\n                textSize = 11f\n                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                setTextColor(getColor(R.color.text_primary))\n                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f).apply {\n                    marginEnd = (6 * dp).toInt()\n                }\n                setOnClickListener {\n                    executor.execute {\n                        mobileApiRequest("PUT", "/api/mobile/products/$id", JSONObject().put("inStock", !inStock))\n                        runOnUiThread { loadProductsFromServer() }\n                    }\n                }\n            }\n            val btnDel = Button(this).apply {\n                text = "\u09AE\u09C1\u099B\u09C1\u09A8"\n                isAllCaps = false\n                textSize = 11f\n                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))\n                setTextColor(getColor(R.color.status_error))\n                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, (36 * dp).toInt())\n                setOnClickListener {\n                    executor.execute {\n                        mobileApiRequest("DELETE", "/api/mobile/products/$id")\n                        runOnUiThread { loadProductsFromServer() }\n                    }\n                }\n            }\n            row.addView(btnToggle)\n            row.addView(btnDel)\n            card.addView(nameView)\n            card.addView(metaView)\n            card.addView(row)\n            containerProducts.addView(card)\n        }\n    }\n\n    private fun addProductOnServer() {\n        val name = etNewProdName.text.toString().trim()\n        val price = etNewProdPrice.text.toString().trim().toIntOrNull() ?: -1\n        val stock = etNewProdStock.text.toString().trim().toIntOrNull() ?: 10\n        val desc = etNewProdDesc.text.toString().trim()\n        if (name.isEmpty() || price < 0) {\n            Toast.makeText(this, "\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE \u0993 \u09B8\u09A0\u09BF\u0995 \u09A6\u09BE\u09AE \u09A6\u09BF\u09A8", Toast.LENGTH_SHORT).show()\n            return\n        }\n        val payload = JSONObject().apply {\n            put("name", name)\n            put("price", price)\n            put("stock", stock)\n            put("inStock", stock > 0)\n            put("shortDescription", desc)\n        }\n        executor.execute {\n            try {\n                val (code, _) = mobileApiRequest("POST", "/api/mobile/products", payload)\n                runOnUiThread {\n                    if (code in 200..299) {\n                        etNewProdName.setText("")\n                        etNewProdPrice.setText("")\n                        etNewProdStock.setText("")\n                        etNewProdDesc.setText("")\n                        Toast.makeText(this, "\u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                        loadProductsFromServer()\n                    } else {\n                        Toast.makeText(this, "\u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997 \u09B9\u09AF\u09BC\u09A8\u09BF ($code)", Toast.LENGTH_SHORT).show()\n                    }\n                }\n            } catch (e: Exception) {\n                runOnUiThread { Toast.makeText(this, "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}", Toast.LENGTH_SHORT).show() }\n            }\n        }\n    }\n\n    private fun syncBridgeFromServer() {\n        val raw = Prefs.webhookUrl(this)\n        if (!raw.startsWith("https://")) return\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest("GET", "/api/mobile/bridge")\n                if (code !in 200..299) return@execute\n                val j = JSONObject(body)\n                runOnUiThread {\n                    suppressBridgePush = true\n                    try {\n                        if (j.has("enabled")) {\n                            val v = j.optBoolean("enabled", true)\n                            Prefs.setEnabled(this, v)\n                            swEnabled.isChecked = v\n                        }\n                        Prefs.setAllowWhatsapp(this, false)\n                        if (j.has("allowWhatsappBusiness")) {\n                            val v = j.optBoolean("allowWhatsappBusiness", true)\n                            Prefs.setAllowWhatsappBusiness(this, v)\n                            cbWhatsappBusiness.isChecked = v\n                        }\n                        Prefs.setAllowMessenger(this, false)\n                        if (j.has("allowMetaBusiness")) {\n                            val v = j.optBoolean("allowMetaBusiness", true)\n                            Prefs.setAllowMetaBusiness(this, v)\n                            cbMetaBusiness.isChecked = v\n                        }\n                        if (j.has("ignoreGroups")) {\n                            val v = j.optBoolean("ignoreGroups", true)\n                            Prefs.setIgnoreGroups(this, v)\n                            cbIgnoreGroups.isChecked = v\n                        }\n                        if (j.has("allowedPages")) {\n                            val v = j.optString("allowedPages", "")\n                            Prefs.setAllowedPages(this, v)\n                            if (!etAllowedPages.hasFocus()) etAllowedPages.setText(v)\n                        }\n                        if (j.has("ignoredContacts")) {\n                            val v = j.optString("ignoredContacts", "")\n                            Prefs.setIgnoredContacts(this, v)\n                            if (!etIgnoredContacts.hasFocus()) etIgnoredContacts.setText(v)\n                        }\n                        if (j.has("cooldownSeconds")) {\n                            Prefs.setCooldownMs(this, j.optInt("cooldownSeconds", 0).coerceAtLeast(0) * 1000L)\n                        }\n                    } finally {\n                        suppressBridgePush = false\n                    }\n                }\n            } catch (_: Exception) {\n            }\n            // Sync unified automation switches from server\n            try {\n                val (aCode, aBody) = mobileApiRequest("GET", "/api/mobile/automation")\n                if (aCode in 200..299) {\n                    val aj = JSONObject(aBody)\n                    runOnUiThread {\n                        suppressBridgePush = true\n                        try {\n                            if (aj.has("autoReplyEnabled")) swAutoReplyMaster.isChecked = aj.optBoolean("autoReplyEnabled", true)\n                            if (aj.has("zeroTokenEnabled")) swZeroTokenFaq.isChecked = aj.optBoolean("zeroTokenEnabled", true)\n                            if (aj.has("discountEscalationEnabled")) swDiscountHold.isChecked = aj.optBoolean("discountEscalationEnabled", true)\n                            if (aj.has("moqRuleEnabled")) swMoqRule.isChecked = aj.optBoolean("moqRuleEnabled", true)\n                        } finally {\n                            suppressBridgePush = false\n                        }\n                    }\n                }\n            } catch (_: Exception) {\n            }\n        }\n    }\n\n    private fun pushAutomationToServer(patch: JSONObject) {\n        val raw = Prefs.webhookUrl(this)\n        if (!raw.startsWith("https://")) return\n        executor.execute {\n            try {\n                mobileApiRequest("PUT", "/api/mobile/automation", patch)\n            } catch (_: Exception) {\n            }\n        }\n    }\n\n    private fun pushBridgeToServer(showToast: Boolean) {\n        val raw = Prefs.webhookUrl(this)\n        if (!raw.startsWith("https://")) {\n            if (showToast) Toast.makeText(this, "\u0986\u0997\u09C7 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8", Toast.LENGTH_SHORT).show()\n            return\n        }\n        val payload = JSONObject().apply {\n            put("enabled", Prefs.isEnabled(this@MainActivity))\n            put("allowWhatsapp", false)\n            put("allowWhatsappBusiness", Prefs.allowWhatsappBusiness(this@MainActivity))\n            put("allowMessenger", false)\n            put("allowMetaBusiness", Prefs.allowMetaBusiness(this@MainActivity))\n            put("ignoreGroups", Prefs.ignoreGroups(this@MainActivity))\n            put("allowedPages", Prefs.allowedPages(this@MainActivity))\n            put("ignoredContacts", Prefs.ignoredContacts(this@MainActivity))\n        }\n        executor.execute {\n            try {\n                val (code, _) = mobileApiRequest("PUT", "/api/mobile/bridge", payload)\n                if (showToast) {\n                    runOnUiThread {\n                        if (code in 200..299) {\n                            Toast.makeText(this, "\u09AB\u09BF\u09B2\u09CD\u099F\u09BE\u09B0 \u09B8\u09C7\u09AD \u0993 \u0993\u09AF\u09BC\u09C7\u09AC\u09B8\u09BE\u0987\u099F\u09C7 \u09B8\u09BF\u0999\u09CD\u0995 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()\n                        } else {\n                            Toast.makeText(this, "\u09AB\u09CB\u09A8\u09C7 \u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09C7\u099B\u09C7, \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7 \u09B8\u09BF\u0999\u09CD\u0995 \u09B9\u09AF\u09BC\u09A8\u09BF ($code)", Toast.LENGTH_SHORT).show()\n                        }\n                    }\n                }\n            } catch (_: Exception) {\n                if (showToast) {\n                    runOnUiThread {\n                        Toast.makeText(this, "\u09AB\u09CB\u09A8\u09C7 \u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 (\u0987\u09A8\u09CD\u099F\u09BE\u09B0\u09A8\u09C7\u099F/\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B8\u0982\u09AF\u09CB\u0997 \u099A\u09C7\u0995 \u0995\u09B0\u09C1\u09A8)", Toast.LENGTH_SHORT).show()\n                    }\n                }\n            }\n        }\n    }\n\n    private fun parseKnowledgeParagraphOnServer() {\n        val text = etKnowledgeParagraph.text.toString().trim()\n        if (text.length < 10) {\n            tvKnowledgeStatus.visibility = View.VISIBLE\n            tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))\n            tvKnowledgeStatus.text = "\u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 \u09E7\u09E6 \u0985\u0995\u09CD\u09B7\u09B0\u09C7\u09B0 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u09B2\u09BF\u0996\u09C1\u09A8\u0964"\n            return\n        }\n        btnParseKnowledge.isEnabled = false\n        tvKnowledgeStatus.visibility = View.VISIBLE\n        tvKnowledgeStatus.setTextColor(getColor(R.color.brand_teal))\n        tvKnowledgeStatus.text = "AI \u09AC\u09BF\u09B6\u09CD\u09B2\u09C7\u09B7\u09A3 \u0995\u09B0\u09C7 \u09AA\u09A3\u09CD\u09AF \u0993 \u09A8\u09BF\u09AF\u09BC\u09AE \u09B8\u09BE\u099C\u09BE\u099A\u09CD\u099B\u09C7..."\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest(\n                    "POST",\n                    "/api/mobile/parse-knowledge",\n                    JSONObject().put("text", text)\n                )\n                runOnUiThread {\n                    btnParseKnowledge.isEnabled = true\n                    if (code in 200..299) {\n                        val j = JSONObject(body)\n                        val added = j.optInt("addedCount", 0)\n                        val updated = j.optInt("updatedCount", 0)\n                        tvKnowledgeStatus.setTextColor(getColor(R.color.brand_teal))\n                        tvKnowledgeStatus.text = "\u09B8\u09AB\u09B2! \u09A8\u09A4\u09C1\u09A8 ${added}\u099F\u09BF \u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997 \u0993 ${updated}\u099F\u09BF \u0986\u09AA\u09A1\u09C7\u099F \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 (\u0993\u09AF\u09BC\u09C7\u09AC\u09B8\u09BE\u0987\u099F\u09C7\u0993 \u09B8\u09BF\u0999\u09CD\u0995 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7)\u0964"\n                        loadProductsFromServer()\n                        loadSettingsFromServer()\n                    } else {\n                        tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))\n                        tvKnowledgeStatus.text = "\u09AC\u09BF\u09B6\u09CD\u09B2\u09C7\u09B7\u09A3 \u09B9\u09AF\u09BC\u09A8\u09BF ($code)\u0964"\n                    }\n                }\n            } catch (e: Exception) {\n                runOnUiThread {\n                    btnParseKnowledge.isEnabled = true\n                    tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))\n                    tvKnowledgeStatus.text = "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}"\n                }\n            }\n        }\n    }\n\n    private fun loadSettingsFromServer() {\n        executor.execute {\n            try {\n                val (code, body) = mobileApiRequest("GET", "/api/mobile/settings")\n                if (code !in 200..299) return@execute\n                val json = JSONObject(body)\n                runOnUiThread {\n                    val shop = json.optString("shopName")\n                    if (shop.isNotBlank()) {\n                        tvShopName.text = shop\n                        etShopName.setText(shop)\n                    }\n                    etDeliveryInside.setText(json.optInt("deliveryInsideDhaka", 70).toString())\n                    etDeliveryOutside.setText(json.optInt("deliveryOutsideDhaka", 130).toString())\n                    etOrderPhone.setText(json.optString("orderPhone"))\n                    etDeliveryTime.setText(json.optString("deliveryTime"))\n                    etReplyInstruction.setText(json.optString("fallbackInstruction"))\n                    val para = json.optString("knowledgeParagraph")\n                    if (para.isNotBlank() && !etKnowledgeParagraph.hasFocus()) {\n                        etKnowledgeParagraph.setText(para)\n                    }\n                }\n            } catch (_: Exception) {\n            }\n        }\n    }\n\n    private fun saveSettingsToServer() {\n        val payload = JSONObject().apply {\n            put("shopName", etShopName.text.toString().trim())\n            put("deliveryInsideDhaka", etDeliveryInside.text.toString().trim().toIntOrNull() ?: 70)\n            put("deliveryOutsideDhaka", etDeliveryOutside.text.toString().trim().toIntOrNull() ?: 130)\n            put("orderPhone", etOrderPhone.text.toString().trim())\n            put("deliveryTime", etDeliveryTime.text.toString().trim())\n            put("fallbackInstruction", etReplyInstruction.text.toString().trim())\n        }\n        tvSettingsStatus.visibility = View.VISIBLE\n        tvSettingsStatus.text = "\u09B8\u09C7\u09AD \u09B9\u099A\u09CD\u099B\u09C7..."\n        executor.execute {\n            try {\n                val (code, _) = mobileApiRequest("PUT", "/api/mobile/settings", payload)\n                runOnUiThread {\n                    if (code in 200..299) {\n                        val s = etShopName.text.toString().trim()\n                        if (s.isNotEmpty()) tvShopName.text = s\n                        tvSettingsStatus.text = "\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7 \u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964"\n                        tvSettingsStatus.setTextColor(getColor(R.color.brand_teal))\n                    } else {\n                        tvSettingsStatus.text = "\u09B8\u09C7\u09AD \u09B9\u09AF\u09BC\u09A8\u09BF ($code)\u0964"\n                        tvSettingsStatus.setTextColor(getColor(R.color.status_error))\n                    }\n                }\n            } catch (e: Exception) {\n                runOnUiThread {\n                    tvSettingsStatus.text = "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${e.message}"\n                    tvSettingsStatus.setTextColor(getColor(R.color.status_error))\n                }\n            }\n        }\n    }\n\n    private fun isNotificationAccessGranted(): Boolean {\n        val cn = ComponentName(this, BartaNotificationService::class.java)\n        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")\n        return flat != null && flat.contains(cn.flattenToString())\n    }\n\n    private fun isAccessibilityEnabled(): Boolean {\n        if (MetaReplyBridge.isServiceConnected()) return true\n        val cn = ComponentName(this, BartaAccessibilityService::class.java)\n        val flat = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)\n        return flat != null && (flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString()))\n    }\n\n    private fun refreshPermissionStatus() {\n        if (isNotificationAccessGranted()) {\n            tvPermissionStatus.text = "\u099A\u09BE\u09B2\u09C1 \u0986\u099B\u09C7 \u2014 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987\u09AF\u09BC\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4"\n            tvPermissionStatus.setTextColor(getColor(R.color.brand_teal))\n        } else {\n            tvPermissionStatus.text = "\u09AC\u09A8\u09CD\u09A7 \u0986\u099B\u09C7 \u2014 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09AF\u09BC\u09C7 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"\n            tvPermissionStatus.setTextColor(getColor(R.color.status_warn))\n        }\n\n        if (isAccessibilityEnabled()) {\n            tvAccessibilityStatus.text = "\u099A\u09BE\u09B2\u09C1 \u0986\u099B\u09C7 \u2014 Meta Business Suite \u0985\u099F\u09CB-\u0993\u09AA\u09C7\u09A8 \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4"\n            tvAccessibilityStatus.setTextColor(getColor(R.color.brand_teal))\n        } else {\n            tvAccessibilityStatus.text = "\u09AC\u09A8\u09CD\u09A7 \u0986\u099B\u09C7 \u2014 Meta Business Suite-\u098F \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u099A\u09BE\u0987\u09B2\u09C7 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"\n            tvAccessibilityStatus.setTextColor(getColor(R.color.status_warn))\n        }\n    }\n\n    private fun refreshLastReply() {\n        val last = Prefs.lastReply(this)\n        if (last.isNotBlank()) tvLastReply.text = last\n    }\n\n    private fun checkForAppUpdate(manual: Boolean) {\n        val pair = deriveBaseAndToken()\n        if (pair == null) {\n            if (manual) showCheckUpdateStatus("\u09AA\u09CD\u09B0\u09A5\u09AE\u09C7 \u09B8\u09A0\u09BF\u0995 https:// \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8", isError = true)\n            return\n        }\n        val baseUrl = pair.first\n\n        if (manual) {\n            btnCheckUpdate.isEnabled = false\n            showCheckUpdateStatus("\u09A8\u09A4\u09C1\u09A8 \u0986\u09AA\u09A1\u09C7\u099F \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7...", isError = false)\n        }\n\n        val checkUrl = if (manual) "$baseUrl/api/app-update/latest?refresh=1" else "$baseUrl/api/app-update/latest"\n\n        executor.execute {\n            var conn: HttpURLConnection? = null\n            try {\n                conn = (URL(checkUrl).openConnection() as HttpURLConnection).apply {\n                    requestMethod = "GET"\n                    connectTimeout = 15000\n                    readTimeout = 20000\n                    setRequestProperty("Accept", "application/json")\n                    setRequestProperty("Connection", "close")\n                }\n\n                val code = conn.responseCode\n                val contentType = (conn.contentType ?: "").lowercase()\n                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)\n                    ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""\n                conn.disconnect()\n                conn = null\n\n                if (code !in 200..299 || contentType.contains("text/html") || body.trimStart().startsWith("<")) {\n                    if (manual) {\n                        runOnUiThread {\n                            btnCheckUpdate.isEnabled = true\n                            showCheckUpdateStatus("\u0986\u09AA\u09A1\u09C7\u099F \u09A4\u09A5\u09CD\u09AF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF", isError = true)\n                        }\n                    }\n                    return@execute\n                }\n\n                val json = JSONObject(body)\n                val remoteCode = json.optLong("versionCode", 0L)\n                val remoteName = json.optString("versionName", "")\n                val notes = json.optString("releaseNotes", "").trim()\n                val downloadUrl = json.optString("downloadUrl", "").trim()\n                val githubUrl = json.optString("githubReleaseUrl", "").trim()\n                val canDirect = json.optBoolean("canDirectDownload", false)\n                val currentCode = getCurrentVersionCode()\n\n                runOnUiThread {\n                    btnCheckUpdate.isEnabled = true\n                    if (remoteCode > currentCode && remoteName.isNotEmpty()) {\n                        pendingDownloadUrl = downloadUrl\n                        pendingGithubUrl = githubUrl\n                        pendingCanDirectDownload = canDirect\n                        pendingVersionName = remoteName\n\n                        tvUpdateTitle.text = "\u09A8\u09A4\u09C1\u09A8 \u0986\u09AA\u09A1\u09C7\u099F \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u0997\u09C7\u099B\u09C7 (v$remoteName)"\n                        tvUpdateNotes.text = notes.ifEmpty { "\u09A8\u09A4\u09C1\u09A8 \u0989\u09A8\u09CD\u09A8\u09A4\u09BF \u0993 \u09AC\u09BE\u0997 \u09AB\u09BF\u0995\u09CD\u09B8\u09B8\u09B9 \u0986\u09AA\u09A1\u09C7\u099F \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4\u0964" }\n                        btnInstallUpdate.text = if (canDirect) "\u098F\u0996\u09A8\u0987 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09C1\u09A8" else "\u09B0\u09BF\u09B2\u09BF\u099C \u09AA\u09C7\u099C \u09A5\u09C7\u0995\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09C1\u09A8"\n                        layoutUpdateBanner.visibility = View.VISIBLE\n                        if (manual) showCheckUpdateStatus("\u09A8\u09A4\u09C1\u09A8 \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8 v$remoteName \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u0997\u09C7\u099B\u09C7 \u2014 \u0989\u09AA\u09B0\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09A8\u0964", isError = false)\n                    } else {\n                        layoutUpdateBanner.visibility = View.GONE\n                        if (manual) showCheckUpdateStatus("\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u09AA\u099F\u09BF \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8\u09C7\u0987 (v${getCurrentVersionName()}) \u0986\u099B\u09C7\u0964", isError = false)\n                    }\n                }\n            } catch (_: Exception) {\n                if (manual) {\n                    runOnUiThread {\n                        btnCheckUpdate.isEnabled = true\n                        showCheckUpdateStatus("\u098F\u0987 \u09AE\u09C1\u09B9\u09C2\u09B0\u09CD\u09A4\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u099A\u09C7\u0995 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964", isError = true)\n                    }\n                }\n            } finally {\n                try {\n                    conn?.disconnect()\n                } catch (_: Exception) {\n                }\n            }\n        }\n    }\n\n    private fun startInAppUpdateFlow() {\n        if (isDownloadingUpdate) return\n\n        val readyFile = downloadedApkFile\n        if (readyFile != null && readyFile.exists() && readyFile.length() > 500_000L) {\n            verifyAndInstallApk(readyFile)\n            return\n        }\n\n        val dlUrl = pendingDownloadUrl\n        val ghUrl = pendingGithubUrl\n        if (!pendingCanDirectDownload || dlUrl.isNullOrBlank()) {\n            openGithubFallback(ghUrl, "\u09AC\u09CD\u09B0\u09BE\u0989\u099C\u09BE\u09B0 \u09A5\u09C7\u0995\u09C7 \u09B0\u09BF\u09B2\u09BF\u099C \u09AA\u09C7\u099C \u0996\u09CB\u09B2\u09BE \u09B9\u099A\u09CD\u099B\u09C7...")\n            return\n        }\n\n        isDownloadingUpdate = true\n        btnInstallUpdate.isEnabled = false\n        showUpdateProgress("\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u09B6\u09C1\u09B0\u09C1 \u09B9\u099A\u09CD\u099B\u09C7...")\n\n        executor.execute {\n            var conn: HttpURLConnection? = null\n            try {\n                val updatesDir = File(cacheDir, "updates").apply { mkdirs() }\n                val targetFile = File(updatesDir, "barta-auto-v${pendingVersionName.ifEmpty { "latest" }}.apk")\n                if (targetFile.exists()) targetFile.delete()\n\n                conn = (URL(dlUrl).openConnection() as HttpURLConnection).apply {\n                    requestMethod = "GET"\n                    instanceFollowRedirects = true\n                    connectTimeout = 20000\n                    readTimeout = 60000\n                    setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")\n                }\n\n                val code = conn.responseCode\n                if (code !in 200..299) {\n                    conn.disconnect()\n                    conn = null\n                    runOnUiThread {\n                        isDownloadingUpdate = false\n                        btnInstallUpdate.isEnabled = true\n                        openGithubFallback(ghUrl, "\u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF ($code)\u0964 \u09B0\u09BF\u09B2\u09BF\u099C \u09AA\u09C7\u099C \u0996\u09CB\u09B2\u09BE \u09B9\u099A\u09CD\u099B\u09C7...")\n                    }\n                    return@execute\n                }\n\n                val totalBytes = conn.contentLengthLong\n                var downloaded = 0L\n                var lastPct = -1\n\n                conn.inputStream.use { input ->\n                    FileOutputStream(targetFile).use { output ->\n                        val buffer = ByteArray(16 * 1024)\n                        while (true) {\n                            val read = input.read(buffer)\n                            if (read == -1) break\n                            output.write(buffer, 0, read)\n                            downloaded += read\n                            if (totalBytes > 0L) {\n                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)\n                                if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {\n                                    lastPct = pct\n                                    runOnUiThread { showUpdateProgress("\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u09B9\u099A\u09CD\u099B\u09C7... $pct%") }\n                                }\n                            }\n                        }\n                        output.flush()\n                    }\n                }\n                conn.disconnect()\n                conn = null\n\n                val isZipApk = targetFile.length() > 500_000L && targetFile.inputStream().use { s ->\n                    s.read() == 0x50 && s.read() == 0x4B\n                }\n                if (!isZipApk) {\n                    targetFile.delete()\n                    runOnUiThread {\n                        isDownloadingUpdate = false\n                        btnInstallUpdate.isEnabled = true\n                        showUpdateProgress("\u09B8\u09A0\u09BF\u0995 APK \u09AB\u09BE\u0987\u09B2 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964")\n                    }\n                    return@execute\n                }\n\n                downloadedApkFile = targetFile\n                runOnUiThread {\n                    isDownloadingUpdate = false\n                    btnInstallUpdate.isEnabled = true\n                    btnInstallUpdate.text = "\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8"\n                    verifyAndInstallApk(targetFile)\n                }\n            } catch (e: Exception) {\n                runOnUiThread {\n                    isDownloadingUpdate = false\n                    btnInstallUpdate.isEnabled = true\n                    showUpdateProgress("\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1\u09C7 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE: ${e.message ?: "\u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u09A4\u09CD\u09B0\u09C1\u099F\u09BF"}")\n                }\n            } finally {\n                try {\n                    conn?.disconnect()\n                } catch (_: Exception) {\n                }\n            }\n        }\n    }\n\n    private fun verifyAndInstallApk(apkFile: File) {\n        val currentCode = getCurrentVersionCode()\n        val archiveCode = getApkVersionCode(apkFile)\n        if (archiveCode != null && archiveCode <= currentCode) {\n            showUpdateProgress("\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u0995\u09B0\u09BE \u09AB\u09BE\u0987\u09B2\u099F\u09BF \u09A8\u09A4\u09C1\u09A8 \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8 \u09A8\u09AF\u09BC (v${pendingVersionName})\u0964")\n            return\n        }\n\n        val installedSha = getInstalledCertSha256()\n        val apkSha = getApkCertSha256(apkFile)\n        if (!installedSha.isNullOrBlank() && !apkSha.isNullOrBlank() && !installedSha.equals(apkSha, ignoreCase = true)) {\n            showUpdateProgress("\u09B8\u09BF\u0997\u09A8\u09C7\u099A\u09BE\u09B0 \u09AD\u09BF\u09A8\u09CD\u09A8 \u09B9\u0993\u09AF\u09BC\u09BE\u09AF\u09BC \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09AF\u09BE\u099A\u09CD\u099B\u09C7 \u09A8\u09BE\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE \u09A6\u09C7\u0996\u09C1\u09A8\u0964")\n            showSignatureConflictDialog()\n            return\n        }\n\n        showUpdateProgress("\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8! \u0987\u09A8\u09B8\u09CD\u099F\u09B2\u09BE\u09B0 \u0996\u09CB\u09B2\u09BE \u09B9\u099A\u09CD\u099B\u09C7...")\n        if (!canInstallUnknownApps()) {\n            requestUnknownAppsPermission()\n        } else {\n            launchApkInstaller(apkFile)\n        }\n    }\n\n    private fun getApkVersionCode(apkFile: File): Long? {\n        return try {\n            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {\n                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.PackageInfoFlags.of(0))\n            } else {\n                @Suppress("DEPRECATION")\n                packageManager.getPackageArchiveInfo(apkFile.absolutePath, 0)\n            } ?: return null\n            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode\n            else @Suppress("DEPRECATION") info.versionCode.toLong()\n        } catch (_: Exception) {\n            null\n        }\n    }\n\n    private fun getInstalledCertSha256(): String? {\n        return try {\n            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {\n                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)\n            } else {\n                @Suppress("DEPRECATION")\n                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)\n            }\n            extractCertSha256(info)\n        } catch (_: Exception) {\n            null\n        }\n    }\n\n    private fun getApkCertSha256(apkFile: File): String? {\n        return try {\n            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {\n                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)\n            } else {\n                @Suppress("DEPRECATION")\n                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.GET_SIGNATURES)\n            } ?: return null\n            extractCertSha256(info)\n        } catch (_: Exception) {\n            null\n        }\n    }\n\n    private fun extractCertSha256(info: PackageInfo): String? {\n        val certBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {\n            val signingInfo = info.signingInfo ?: return null\n            val sigs = if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners else signingInfo.signingCertificateHistory\n            sigs?.firstOrNull()?.toByteArray()\n        } else {\n            @Suppress("DEPRECATION")\n            info.signatures?.firstOrNull()?.toByteArray()\n        } ?: return null\n\n        val digest = MessageDigest.getInstance("SHA-256").digest(certBytes)\n        return digest.joinToString(":") { b -> "%02X".format(b) }\n    }\n\n    private fun showSignatureConflictDialog() {\n        val serverLink = Prefs.webhookUrl(this).trim()\n        val downloadLink = pendingDownloadUrl?.takeIf { it.startsWith("https://") }\n            ?: pendingGithubUrl?.takeIf { it.startsWith("https://") }\n\n        val message = "\u0986\u0997\u09C7\u09B0 \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8\u099F\u09BF (v${getCurrentVersionName()}) \u09AD\u09BF\u09A8\u09CD\u09A8 \u09B8\u09BF\u0997\u09A8\u09C7\u099A\u09BE\u09B0 \u0995\u09C0 \u09A6\u09BF\u09AF\u09BC\u09C7 \u09A4\u09C8\u09B0\u09BF \u09B9\u0993\u09AF\u09BC\u09BE\u09AF\u09BC Android \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0993\u09AD\u09BE\u09B0\u09B0\u09BE\u0987\u099F \u0995\u09B0\u09A4\u09C7 \u09A6\u09C7\u09AF\u09BC \u09A8\u09BE\u0964\\n\\n" +\n            "\u09B8\u09AE\u09BE\u09A7\u09BE\u09A8 (\u09AE\u09BE\u09A4\u09CD\u09B0 \u098F\u0995\u09AC\u09BE\u09B0): \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u0995\u09AA\u09BF \u0995\u09B0\u09C7 \u09AA\u09C1\u09B0\u09CB\u09A8\u09CB \u0985\u09CD\u09AF\u09BE\u09AA\u099F\u09BF \u0986\u09A8\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8, \u09A4\u09BE\u09B0\u09AA\u09B0 \u09A8\u09A4\u09C1\u09A8 \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8\u099F\u09BF \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09AC \u09AA\u09A3\u09CD\u09AF, \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0993 \u09B8\u09C7\u099F\u09BF\u0982\u09B8 \u0995\u09CD\u09B2\u09BE\u0989\u09A1\u09C7 \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A8\u09BF\u09B0\u09BE\u09AA\u09A6 \u0986\u099B\u09C7\u0964"\n\n        AlertDialog.Builder(this)\n            .setTitle("\u098F\u0995\u09AC\u09BE\u09B0 \u0986\u09A8\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09C1\u09A8")\n            .setMessage(message)\n            .setPositiveButton("\u09B2\u09BF\u0982\u0995 \u0995\u09AA\u09BF \u0993 \u0986\u09A8\u0987\u09A8\u09B8\u09CD\u099F\u09B2") { _, _ ->\n                if (serverLink.isNotEmpty()) {\n                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager\n                    cm.setPrimaryClip(ClipData.newPlainText("Barta Auto Link", serverLink))\n                    Toast.makeText(this, "\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 \u0995\u09AA\u09BF \u09B9\u09AF\u09BC\u09C7\u099B\u09C7! \u0986\u09A8\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u09B6\u09C7\u09B7\u09C7 \u09A8\u09A4\u09C1\u09A8 APK \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C7 \u09AA\u09C7\u09B8\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964", Toast.LENGTH_LONG).show()\n                }\n                try {\n                    val uninstallIntent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName")).apply {\n                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)\n                    }\n                    startActivity(uninstallIntent)\n                } catch (_: Exception) {\n                    Toast.makeText(this, "\u09B8\u09C7\u099F\u09BF\u0982\u09B8 \u09A5\u09C7\u0995\u09C7 \u0985\u09CD\u09AF\u09BE\u09AA\u099F\u09BF \u0986\u09A8\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8\u0964", Toast.LENGTH_LONG).show()\n                }\n            }\n            .setNeutralButton("\u09AC\u09CD\u09B0\u09BE\u0989\u099C\u09BE\u09B0\u09C7 \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1") { _, _ ->\n                if (downloadLink != null) {\n                    openGithubFallback(downloadLink, "\u09AC\u09CD\u09B0\u09BE\u0989\u099C\u09BE\u09B0\u09C7 \u09A8\u09A4\u09C1\u09A8 APK \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u09B6\u09C1\u09B0\u09C1 \u09B9\u099A\u09CD\u099B\u09C7...")\n                } else {\n                    Toast.makeText(this, "\u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u09B2\u09BF\u0982\u0995 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964", Toast.LENGTH_SHORT).show()\n                }\n            }\n            .setNegativeButton("\u09AA\u09B0\u09C7 \u0995\u09B0\u09AC", null)\n            .show()\n    }\n\n    private fun canInstallUnknownApps(): Boolean {\n        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) packageManager.canRequestPackageInstalls() else true\n    }\n\n    private fun requestUnknownAppsPermission() {\n        waitingForInstallPermission = true\n        showUpdateProgress("\u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09A4\u09C7 \u09AA\u09B0\u09C7\u09B0 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8\u09C7 \'Allow from this source\' \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8\u0964")\n        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {\n            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))\n        }\n    }\n\n    private fun launchApkInstaller(apkFile: File) {\n        try {\n            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)\n            val intent = Intent(Intent.ACTION_VIEW).apply {\n                setDataAndType(uri, "application/vnd.android.package-archive")\n                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)\n                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)\n            }\n            startActivity(intent)\n        } catch (e: Exception) {\n            showUpdateProgress("\u0987\u09A8\u09B8\u09CD\u099F\u09B2\u09BE\u09B0 \u0996\u09CB\u09B2\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF: ${e.message}")\n        }\n    }\n\n    private fun openGithubFallback(url: String?, message: String) {\n        Toast.makeText(this, message, Toast.LENGTH_LONG).show()\n        if (!url.isNullOrBlank() && url.startsWith("https://")) {\n            try {\n                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))\n            } catch (_: Exception) {\n            }\n        }\n    }\n\n    private fun showUpdateProgress(text: String) {\n        tvUpdateProgress.visibility = View.VISIBLE\n        tvUpdateProgress.text = text\n    }\n\n    private fun showCheckUpdateStatus(text: String, isError: Boolean) {\n        tvCheckUpdateStatus.visibility = View.VISIBLE\n        tvCheckUpdateStatus.text = text\n        tvCheckUpdateStatus.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))\n    }\n\n    private fun runConnectionTest() {\n        val targetUrl = etWebhookUrl.text.toString().trim()\n        if (!targetUrl.startsWith("https://")) {\n            showTestMessage("\u09B8\u09A0\u09BF\u0995 https:// \u09B2\u09BF\u0982\u0995 \u09A6\u09BF\u09A8", isError = true)\n            return\n        }\n        Prefs.setWebhookUrl(this, targetUrl)\n        showTestMessage("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7...", isError = false)\n\n        executor.execute {\n            val payload = JSONObject().apply {\n                put("app", "com.whatsapp.w4b")\n                put("sender", "Android APK \u099F\u09C7\u09B8\u09CD\u099F")\n                put("message", "\u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE\u09C1 \u0986\u09B2\u09BE\u0987\u0995\u09C1\u09AE, \u0986\u09AA\u09A8\u09BE\u09A6\u09C7\u09B0 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A6\u09BE\u09AE \u0995\u09A4?")\n                put("isTest", true)\n            }.toString()\n\n            var lastError: Exception? = null\n            for (attempt in 0..1) {\n                var conn: HttpURLConnection? = null\n                try {\n                    if (attempt == 1) {\n                        runOnUiThread { showTestMessage("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u099A\u09BE\u09B2\u09C1 \u09B9\u099A\u09CD\u099B\u09C7, \u0986\u09AC\u09BE\u09B0 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7...", isError = false) }\n                        Thread.sleep(1500L)\n                    }\n                    conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {\n                        requestMethod = "POST"\n                        connectTimeout = 15000\n                        readTimeout = 45000\n                        doOutput = true\n                        setRequestProperty("Content-Type", "application/json; charset=UTF-8")\n                        setRequestProperty("Connection", "close")\n                    }\n                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->\n                        writer.write(payload)\n                        writer.flush()\n                    }\n                    val code = conn.responseCode\n                    val contentType = (conn.contentType ?: "").lowercase()\n                    val finalUrl = conn.url?.toString() ?: ""\n                    val body = (if (code in 200..299) conn.inputStream else conn.errorStream)\n                        ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""\n                    conn.disconnect()\n                    conn = null\n\n                    if (code in 502..504 && attempt == 0) {\n                        lastError = IOException("HTTP $code")\n                        continue\n                    }\n\n                    runOnUiThread {\n                        if (finalUrl.contains("accounts.google.com") || contentType.contains("text/html") || body.trimStart().startsWith("<")) {\n                            showTestMessage("\u098F\u099F\u09BF \u09AA\u09CD\u09B0\u09BF\u09AD\u09BF\u0989 \u09B2\u09BF\u0982\u0995 \u2014 Publish \u0995\u09B0\u09BE \u09AA\u09BE\u09AC\u09B2\u09BF\u0995 \u09B2\u09BF\u0982\u0995 \u09AC\u09B8\u09BE\u09A8\u0964", isError = true)\n                            return@runOnUiThread\n                        }\n                        if (code in 200..299) {\n                            try {\n                                val json = JSONObject(body)\n                                val reply = json.optString("reply", "").trim()\n                                if (reply.isNotEmpty()) showTestMessage("\u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2!\\n$reply", isError = false)\n                                else showTestMessage("\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u0996\u09BE\u09B2\u09BF \u098F\u09B8\u09C7\u099B\u09C7\u0964", isError = true)\n                            } catch (_: Exception) {\n                                showTestMessage("JSON \u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($code)", isError = true)\n                            }\n                        } else {\n                            showTestMessage("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($code): ${body.take(160)}", isError = true)\n                        }\n                    }\n                    return@execute\n                } catch (e: SocketTimeoutException) {\n                    lastError = e\n                } catch (e: IOException) {\n                    lastError = e\n                } finally {\n                    try {\n                        conn?.disconnect()\n                    } catch (_: Exception) {\n                    }\n                }\n            }\n            runOnUiThread {\n                showTestMessage("\u09B8\u0982\u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF: ${lastError?.message ?: "timeout"}", isError = true)\n            }\n        }\n    }\n\n    private fun showTestMessage(text: String, isError: Boolean) {\n        tvTestResult.visibility = View.VISIBLE\n        tvTestResult.text = text\n        tvTestResult.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))\n    }\n}\n',
  "app/src/main/java/com/bartaauto/bridge/MetaReplyBridge.kt": 'package com.bartaauto.bridge\n\nimport java.util.Locale\n\nobject MetaReplyBridge {\n\n    private const val TTL_MS = 35_000L\n\n    data class PendingReply(\n        val packageName: String,\n        val sender: String,\n        val replyText: String,\n        val originalMessage: String,\n        val queuedAt: Long\n    )\n\n    @Volatile\n    private var pending: PendingReply? = null\n\n    @Volatile\n    private var serviceConnected: Boolean = false\n\n    fun isMetaPackage(pkg: String?): Boolean {\n        if (pkg.isNullOrBlank()) return false\n        val lower = pkg.lowercase(Locale.ROOT)\n        return lower == "com.facebook.pages.app" ||\n            lower == "com.facebook.biz.suite" ||\n            (lower.startsWith("com.facebook.") &&\n                (lower.contains("pages") || lower.contains("business") || lower.contains("suite")))\n    }\n\n    fun setServiceConnected(connected: Boolean) {\n        serviceConnected = connected\n    }\n\n    fun isServiceConnected(): Boolean = serviceConnected\n\n    fun enqueue(pkg: String, sender: String, originalMessage: String, replyText: String) {\n        if (!isMetaPackage(pkg) || replyText.isBlank()) return\n        pending = PendingReply(\n            packageName = pkg,\n            sender = sender,\n            replyText = replyText.trim(),\n            originalMessage = originalMessage,\n            queuedAt = System.currentTimeMillis()\n        )\n    }\n\n    fun peekFresh(pkg: String? = null): PendingReply? {\n        val current = pending ?: return null\n        if (System.currentTimeMillis() - current.queuedAt > TTL_MS) {\n            pending = null\n            return null\n        }\n        if (pkg != null && !isMetaPackage(pkg)) {\n            return null\n        }\n        return current\n    }\n\n    fun clear() {\n        pending = null\n    }\n}\n',
  "app/src/main/res/drawable/bg_badge_version.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="@color/brand_teal_soft" />\n    <stroke android:width="1dp" android:color="#1E4D4B" />\n    <corners android:radius="10dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_btn_ghost.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="@color/surface_elevated" />\n    <stroke android:width="1dp" android:color="@color/border_subtle" />\n    <corners android:radius="12dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_btn_primary.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="@color/brand_teal" />\n    <corners android:radius="12dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_card.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="@color/surface" />\n    <stroke android:width="1dp" android:color="@color/border_subtle" />\n    <corners android:radius="16dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_hero_obsidian.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <gradient\n        android:angle="135"\n        android:startColor="#0B1526"\n        android:centerColor="#0E1E2E"\n        android:endColor="#0D3133" />\n    <stroke android:width="1dp" android:color="#1E3A46" />\n    <corners android:radius="18dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_input.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="#080E1A" />\n    <stroke android:width="1dp" android:color="@color/border_subtle" />\n    <corners android:radius="12dp" />\n</shape>\n',
  "app/src/main/res/drawable/bg_tab_dock.xml": '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"\n    android:shape="rectangle">\n    <solid android:color="#080E1A" />\n    <stroke android:width="1dp" android:color="@color/border_subtle" />\n    <corners android:radius="14dp" />\n</shape>\n',
  "app/src/main/res/layout/activity_main.xml": '<?xml version="1.0" encoding="utf-8"?>\n<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"\n    android:layout_width="match_parent"\n    android:layout_height="match_parent"\n    android:background="@color/bg_canvas"\n    android:orientation="vertical">\n\n    <!-- Futuristic Obsidian Top Header -->\n    <LinearLayout\n        android:layout_width="match_parent"\n        android:layout_height="wrap_content"\n        android:background="@color/surface"\n        android:gravity="center_vertical"\n        android:orientation="horizontal"\n        android:paddingStart="16dp"\n        android:paddingEnd="16dp"\n        android:paddingTop="14dp"\n        android:paddingBottom="12dp">\n\n        <LinearLayout\n            android:layout_width="0dp"\n            android:layout_height="wrap_content"\n            android:layout_weight="1"\n            android:orientation="vertical">\n\n            <TextView\n                android:layout_width="wrap_content"\n                android:layout_height="wrap_content"\n                android:text="\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB"\n                android:textColor="@color/text_primary"\n                android:textSize="20sp"\n                android:textStyle="bold" />\n\n            <TextView\n                android:id="@+id/tvShopName"\n                android:layout_width="wrap_content"\n                android:layout_height="wrap_content"\n                android:text="@string/default_shop_name"\n                android:textColor="@color/text_secondary"\n                android:textSize="11sp" />\n        </LinearLayout>\n\n        <TextView\n            android:id="@+id/tvAppVersion"\n            android:layout_width="wrap_content"\n            android:layout_height="wrap_content"\n            android:background="@drawable/bg_badge_version"\n            android:paddingStart="10dp"\n            android:paddingEnd="10dp"\n            android:paddingTop="5dp"\n            android:paddingBottom="5dp"\n            android:text="v2.0.0"\n            android:textColor="@color/brand_teal"\n            android:textSize="11sp"\n            android:textStyle="bold" />\n    </LinearLayout>\n\n    <View\n        android:layout_width="match_parent"\n        android:layout_height="1dp"\n        android:background="@color/border_subtle" />\n\n    <!-- Full Live Web Dashboard -->\n    <LinearLayout\n        android:id="@+id/sectionWebDashboard"\n        android:layout_width="match_parent"\n        android:layout_height="0dp"\n        android:layout_weight="1"\n        android:orientation="vertical"\n        android:visibility="gone">\n\n        <LinearLayout\n            android:layout_width="match_parent"\n            android:layout_height="wrap_content"\n            android:background="@color/surface"\n            android:gravity="center_vertical"\n            android:orientation="horizontal"\n            android:paddingStart="10dp"\n            android:paddingEnd="10dp"\n            android:paddingTop="8dp"\n            android:paddingBottom="8dp">\n\n            <Button\n                android:id="@+id/btnWebBack"\n                android:layout_width="wrap_content"\n                android:layout_height="36dp"\n                android:background="@drawable/bg_btn_ghost"\n                android:paddingStart="12dp"\n                android:paddingEnd="12dp"\n                android:text="\u2190 \u09AA\u09BF\u099B\u09A8\u09C7"\n                android:textAllCaps="false"\n                android:textColor="@color/text_primary"\n                android:textSize="11sp" />\n\n            <TextView\n                android:id="@+id/tvWebStatus"\n                android:layout_width="0dp"\n                android:layout_height="wrap_content"\n                android:layout_marginStart="8dp"\n                android:layout_marginEnd="8dp"\n                android:layout_weight="1"\n                android:ellipsize="end"\n                android:maxLines="1"\n                android:text="\u0993\u09AF\u09BC\u09C7\u09AC \u0995\u09AE\u09BE\u09A8\u09CD\u09A1 \u09B8\u09C7\u09A8\u09CD\u099F\u09BE\u09B0"\n                android:textColor="@color/text_secondary"\n                android:textSize="11sp" />\n\n            <Button\n                android:id="@+id/btnWebReload"\n                android:layout_width="wrap_content"\n                android:layout_height="36dp"\n                android:background="@drawable/bg_btn_primary"\n                android:paddingStart="12dp"\n                android:paddingEnd="12dp"\n                android:text="\u09B0\u09BF\u09AB\u09CD\u09B0\u09C7\u09B6"\n                android:textAllCaps="false"\n                android:textColor="@color/text_on_accent"\n                android:textSize="11sp"\n                android:textStyle="bold" />\n        </LinearLayout>\n\n        <WebView\n            android:id="@+id/webDashboard"\n            android:layout_width="match_parent"\n            android:layout_height="0dp"\n            android:layout_weight="1" />\n    </LinearLayout>\n\n    <!-- Scrollable Native Content -->\n    <ScrollView\n        android:id="@+id/scrollNative"\n        android:layout_width="match_parent"\n        android:layout_height="0dp"\n        android:layout_weight="1"\n        android:fillViewport="true">\n\n        <LinearLayout\n            android:layout_width="match_parent"\n            android:layout_height="wrap_content"\n            android:orientation="vertical"\n            android:padding="14dp">\n\n            <!-- Auto-Update Banner -->\n            <LinearLayout\n                android:id="@+id/layoutUpdateBanner"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:layout_marginBottom="12dp"\n                android:background="@drawable/bg_hero_obsidian"\n                android:orientation="vertical"\n                android:padding="14dp"\n                android:visibility="gone">\n\n                <TextView\n                    android:id="@+id/tvUpdateTitle"\n                    android:layout_width="wrap_content"\n                    android:layout_height="wrap_content"\n                    android:text="\u09A8\u09A4\u09C1\u09A8 \u0986\u09AA\u09A1\u09C7\u099F \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4"\n                    android:textColor="@color/brand_teal"\n                    android:textSize="14sp"\n                    android:textStyle="bold" />\n\n                <TextView\n                    android:id="@+id/tvUpdateNotes"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="4dp"\n                    android:textColor="@color/text_secondary"\n                    android:textSize="12sp" />\n\n                <Button\n                    android:id="@+id/btnInstallUpdate"\n                    android:layout_width="match_parent"\n                    android:layout_height="44dp"\n                    android:layout_marginTop="10dp"\n                    android:background="@drawable/bg_btn_primary"\n                    android:text="\u0986\u09AA\u09A1\u09C7\u099F \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8"\n                    android:textAllCaps="false"\n                    android:textColor="@color/text_on_accent"\n                    android:textSize="13sp"\n                    android:textStyle="bold" />\n\n                <TextView\n                    android:id="@+id/tvUpdateProgress"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="6dp"\n                    android:textColor="@color/text_secondary"\n                    android:textSize="11sp"\n                    android:visibility="gone" />\n            </LinearLayout>\n\n            <!-- SECTION 1: CONTROL & AUTOMATION HUB -->\n            <LinearLayout\n                android:id="@+id/sectionControl"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:orientation="vertical">\n\n                <!-- Obsidian Hero Card: Permissions -->\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:background="@drawable/bg_hero_obsidian"\n                    android:orientation="vertical"\n                    android:padding="16dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u09B8\u09BF\u09B8\u09CD\u099F\u09C7\u09AE \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8"\n                        android:textColor="@color/brand_teal"\n                        android:textSize="11sp"\n                        android:textStyle="bold" />\n\n                    <TextView\n                        android:id="@+id/tvPermissionStatus"\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="4dp"\n                        android:text="\u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7..."\n                        android:textColor="@color/text_primary"\n                        android:textSize="16sp"\n                        android:textStyle="bold" />\n\n                    <TextView\n                        android:id="@+id/tvAccessibilityStatus"\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="4dp"\n                        android:text="Meta Suite \u09AF\u09BE\u099A\u09BE\u0987..."\n                        android:textColor="@color/text_secondary"\n                        android:textSize="12sp" />\n\n                    <Button\n                        android:id="@+id/btnOpenPermission"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:layout_marginTop="12dp"\n                        android:background="@drawable/bg_btn_primary"\n                        android:text="\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u0985\u09A8\u09C1\u09AE\u09A4\u09BF"\n                        android:textAllCaps="false"\n                        android:textColor="@color/text_on_accent"\n                        android:textSize="13sp"\n                        android:textStyle="bold" />\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:orientation="horizontal">\n\n                        <Button\n                            android:id="@+id/btnBatterySettings"\n                            android:layout_width="0dp"\n                            android:layout_height="40dp"\n                            android:layout_marginEnd="4dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_btn_ghost"\n                            android:text="\u09AC\u09CD\u09AF\u09BE\u099F\u09BE\u09B0\u09BF \u09B8\u09C7\u099F\u09BF\u0982\u09B8"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_primary"\n                            android:textSize="11sp" />\n\n                        <Button\n                            android:id="@+id/btnOpenAccessibility"\n                            android:layout_width="0dp"\n                            android:layout_height="40dp"\n                            android:layout_marginStart="4dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_btn_ghost"\n                            android:text="Meta Accessibility"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_primary"\n                            android:textSize="11sp" />\n                    </LinearLayout>\n                </LinearLayout>\n\n                <!-- Unified Automation Hub (Synced 2-Way with Web) -->\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="12dp"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="16dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0995\u09A8\u09CD\u099F\u09CD\u09B0\u09CB\u09B2"\n                        android:textColor="@color/text_primary"\n                        android:textSize="14sp"\n                        android:textStyle="bold" />\n\n                    <Switch\n                        android:id="@+id/swAutoReplyMaster"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:layout_marginTop="6dp"\n                        android:text="\u09AE\u09BE\u09B8\u09CD\u099F\u09BE\u09B0 AI \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <Switch\n                        android:id="@+id/swZeroTokenFaq"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:text="\u09AB\u09BE\u09B8\u09CD\u099F FAQ \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <Switch\n                        android:id="@+id/swEnabled"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:text="\u09AB\u09CB\u09A8 \u09AC\u09CD\u09B0\u09BF\u099C \u099A\u09BE\u09B2\u09C1"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <Switch\n                        android:id="@+id/swDiscountHold"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:text="\u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F \u09B9\u09CB\u09B2\u09CD\u09A1 \u0993 \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099F"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <Switch\n                        android:id="@+id/swMoqRule"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:text="\u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F MOQ \u09A8\u09BF\u09AF\u09BC\u09AE"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <View\n                        android:layout_width="match_parent"\n                        android:layout_height="1dp"\n                        android:layout_marginTop="8dp"\n                        android:layout_marginBottom="8dp"\n                        android:background="@color/border_subtle" />\n\n                    <CheckBox\n                        android:id="@+id/cbWhatsappBusiness"\n                        android:layout_width="match_parent"\n                        android:layout_height="40dp"\n                        android:buttonTint="@color/brand_teal"\n                        android:text="WhatsApp Business"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <CheckBox\n                        android:id="@+id/cbMetaBusiness"\n                        android:layout_width="match_parent"\n                        android:layout_height="40dp"\n                        android:buttonTint="@color/brand_teal"\n                        android:text="Meta Business Suite"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <CheckBox\n                        android:id="@+id/cbIgnoreGroups"\n                        android:layout_width="match_parent"\n                        android:layout_height="40dp"\n                        android:buttonTint="@color/brand_teal"\n                        android:text="\u0997\u09CD\u09B0\u09C1\u09AA \u09AE\u09C7\u09B8\u09C7\u099C \u09AC\u09BE\u09A6 \u09A6\u09BF\u09A8"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <TextView\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:text="\u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09AA\u09C7\u0987\u099C"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n\n                    <EditText\n                        android:id="@+id/etAllowedPages"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="4dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u0996\u09BE\u09B2\u09BF \u09B0\u09BE\u0996\u09B2\u09C7 \u09B8\u09AC \u09AA\u09C7\u0987\u099C"\n                        android:inputType="text"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="12sp" />\n\n                    <TextView\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:text="\u09AC\u09CD\u09B2\u0995 \u09A4\u09BE\u09B2\u09BF\u0995\u09BE"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n\n                    <EditText\n                        android:id="@+id/etIgnoredContacts"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="4dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09AF\u09C7\u09AE\u09A8: \u09AA\u09BE\u09B0\u09CD\u09B8\u09CB\u09A8\u09BE\u09B2, 017..."\n                        android:inputType="text"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="12sp" />\n\n                    <Button\n                        android:id="@+id/btnSaveFilters"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:layout_marginTop="12dp"\n                        android:background="@drawable/bg_btn_primary"\n                        android:text="\u09AB\u09BF\u09B2\u09CD\u099F\u09BE\u09B0 \u0993 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u09B8\u09C7\u09AD"\n                        android:textAllCaps="false"\n                        android:textColor="@color/text_on_accent"\n                        android:textSize="13sp"\n                        android:textStyle="bold" />\n                </LinearLayout>\n\n                <!-- Last Auto Reply Card -->\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="12dp"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n\n                    <TextView\n                        android:id="@+id/tvLastReply"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="4dp"\n                        android:text="\u0995\u09CB\u09A8\u09CB \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u098F\u0996\u09A8\u09CB \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09A8\u09BF\u0964"\n                        android:textColor="@color/text_primary"\n                        android:textSize="12sp" />\n                </LinearLayout>\n            </LinearLayout>\n\n            <!-- SECTION 2: ORDERS -->\n            <LinearLayout\n                android:id="@+id/sectionOrders"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:orientation="vertical"\n                android:visibility="gone">\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:gravity="center_vertical"\n                        android:orientation="horizontal">\n\n                        <TextView\n                            android:id="@+id/tvOrdersSummary"\n                            android:layout_width="0dp"\n                            android:layout_height="wrap_content"\n                            android:layout_weight="1"\n                            android:text="\u09AE\u09CB\u099F \u09E6 \xB7 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u09E6"\n                            android:textColor="@color/text_primary"\n                            android:textSize="14sp"\n                            android:textStyle="bold" />\n\n                        <Button\n                            android:id="@+id/btnRefreshOrders"\n                            android:layout_width="wrap_content"\n                            android:layout_height="36dp"\n                            android:background="@drawable/bg_btn_primary"\n                            android:paddingStart="14dp"\n                            android:paddingEnd="14dp"\n                            android:text="\u09B0\u09BF\u09AB\u09CD\u09B0\u09C7\u09B6"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_on_accent"\n                            android:textSize="11sp"\n                            android:textStyle="bold" />\n                    </LinearLayout>\n\n                    <TextView\n                        android:id="@+id/tvOrdersStatus"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="6dp"\n                        android:text="\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A4\u09BE\u09B2\u09BF\u0995\u09BE \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4\u0964"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n                </LinearLayout>\n\n                <LinearLayout\n                    android:id="@+id/containerOrders"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="10dp"\n                    android:orientation="vertical" />\n            </LinearLayout>\n\n            <!-- SECTION 3: ESCALATIONS -->\n            <LinearLayout\n                android:id="@+id/sectionEscalations"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:orientation="vertical"\n                android:visibility="gone">\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:gravity="center_vertical"\n                        android:orientation="horizontal">\n\n                        <TextView\n                            android:id="@+id/tvEscalationsSummary"\n                            android:layout_width="0dp"\n                            android:layout_height="wrap_content"\n                            android:layout_weight="1"\n                            android:text="\u09A6\u09BE\u09AE\u09BE\u09A6\u09BE\u09AE\u09BF \u0993 \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 (\u09E6)"\n                            android:textColor="@color/text_primary"\n                            android:textSize="14sp"\n                            android:textStyle="bold" />\n\n                        <Button\n                            android:id="@+id/btnRefreshEscalations"\n                            android:layout_width="wrap_content"\n                            android:layout_height="36dp"\n                            android:background="@drawable/bg_btn_primary"\n                            android:paddingStart="14dp"\n                            android:paddingEnd="14dp"\n                            android:text="\u09B0\u09BF\u09AB\u09CD\u09B0\u09C7\u09B6"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_on_accent"\n                            android:textSize="11sp"\n                            android:textStyle="bold" />\n                    </LinearLayout>\n\n                    <TextView\n                        android:id="@+id/tvEscalationsStatus"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="6dp"\n                        android:text="\u0995\u09CB\u09A8\u09CB \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 \u09A8\u09C7\u0987\u0964"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n                </LinearLayout>\n\n                <LinearLayout\n                    android:id="@+id/containerEscalations"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="10dp"\n                    android:orientation="vertical" />\n            </LinearLayout>\n\n            <!-- SECTION 4: PRODUCTS -->\n            <LinearLayout\n                android:id="@+id/sectionProducts"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:orientation="vertical"\n                android:visibility="gone">\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginBottom="10dp"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="AI \u09AA\u09A3\u09CD\u09AF \u0993 \u09A8\u09BF\u09AF\u09BC\u09AE \u0987\u09AE\u09CD\u09AA\u09CB\u09B0\u09CD\u099F"\n                        android:textColor="@color/brand_teal"\n                        android:textSize="14sp"\n                        android:textStyle="bold" />\n\n                    <EditText\n                        android:id="@+id/etKnowledgeParagraph"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:gravity="top|start"\n                        android:hint="\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE, \u09A6\u09BE\u09AE \u0993 \u09A8\u09BF\u09AF\u09BC\u09AE \u09B2\u09BF\u0996\u09C1\u09A8..."\n                        android:inputType="textMultiLine"\n                        android:minLines="3"\n                        android:padding="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="12sp" />\n\n                    <Button\n                        android:id="@+id/btnParseKnowledge"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_btn_primary"\n                        android:text="\u09B8\u09BE\u099C\u09BF\u09AF\u09BC\u09C7 \u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8"\n                        android:textAllCaps="false"\n                        android:textColor="@color/text_on_accent"\n                        android:textSize="13sp"\n                        android:textStyle="bold" />\n\n                    <TextView\n                        android:id="@+id/tvKnowledgeStatus"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="6dp"\n                        android:textColor="@color/brand_teal"\n                        android:textSize="11sp"\n                        android:visibility="gone" />\n                </LinearLayout>\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u09A8\u09A4\u09C1\u09A8 \u09AA\u09A3\u09CD\u09AF"\n                        android:textColor="@color/text_primary"\n                        android:textSize="14sp"\n                        android:textStyle="bold" />\n\n                    <EditText\n                        android:id="@+id/etNewProdName"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="13sp" />\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:orientation="horizontal">\n\n                        <EditText\n                            android:id="@+id/etNewProdPrice"\n                            android:layout_width="0dp"\n                            android:layout_height="42dp"\n                            android:layout_marginEnd="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_input"\n                            android:hint="\u09A6\u09BE\u09AE (\u09F3)"\n                            android:inputType="number"\n                            android:paddingStart="12dp"\n                            android:paddingEnd="12dp"\n                            android:textColor="@color/text_primary"\n                            android:textColorHint="@color/text_secondary"\n                            android:textSize="13sp" />\n\n                        <EditText\n                            android:id="@+id/etNewProdStock"\n                            android:layout_width="0dp"\n                            android:layout_height="42dp"\n                            android:layout_marginStart="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_input"\n                            android:hint="\u09B8\u09CD\u099F\u0995"\n                            android:inputType="number"\n                            android:paddingStart="12dp"\n                            android:paddingEnd="12dp"\n                            android:textColor="@color/text_primary"\n                            android:textColorHint="@color/text_secondary"\n                            android:textSize="13sp" />\n                    </LinearLayout>\n\n                    <EditText\n                        android:id="@+id/etNewProdDesc"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u09AC\u09BF\u09AC\u09B0\u09A3"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="13sp" />\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="10dp"\n                        android:orientation="horizontal">\n\n                        <Button\n                            android:id="@+id/btnAddProduct"\n                            android:layout_width="0dp"\n                            android:layout_height="44dp"\n                            android:layout_marginEnd="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_btn_primary"\n                            android:text="\u09AA\u09A3\u09CD\u09AF \u09AF\u09CB\u0997"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_on_accent"\n                            android:textSize="13sp"\n                            android:textStyle="bold" />\n\n                        <Button\n                            android:id="@+id/btnRefreshProducts"\n                            android:layout_width="wrap_content"\n                            android:layout_height="44dp"\n                            android:background="@drawable/bg_btn_ghost"\n                            android:paddingStart="16dp"\n                            android:paddingEnd="16dp"\n                            android:text="\u09B0\u09BF\u09AB\u09CD\u09B0\u09C7\u09B6"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_primary"\n                            android:textSize="12sp" />\n                    </LinearLayout>\n                </LinearLayout>\n\n                <TextView\n                    android:id="@+id/tvProductsStatus"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="8dp"\n                    android:textColor="@color/text_secondary"\n                    android:textSize="11sp"\n                    android:visibility="gone" />\n\n                <LinearLayout\n                    android:id="@+id/containerProducts"\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="10dp"\n                    android:orientation="vertical" />\n            </LinearLayout>\n\n            <!-- SECTION 5: SETTINGS & LINK -->\n            <LinearLayout\n                android:id="@+id/sectionSettings"\n                android:layout_width="match_parent"\n                android:layout_height="wrap_content"\n                android:orientation="vertical"\n                android:visibility="gone">\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF"\n                        android:textColor="@color/text_primary"\n                        android:textSize="14sp"\n                        android:textStyle="bold" />\n\n                    <EditText\n                        android:id="@+id/etShopName"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A8\u09BE\u09AE"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="13sp" />\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:orientation="horizontal">\n\n                        <EditText\n                            android:id="@+id/etDeliveryInside"\n                            android:layout_width="0dp"\n                            android:layout_height="42dp"\n                            android:layout_marginEnd="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_input"\n                            android:hint="\u09A2\u09BE\u0995\u09BE \u09AD\u09C7\u09A4\u09B0\u09C7 (\u09F3)"\n                            android:inputType="number"\n                            android:paddingStart="12dp"\n                            android:paddingEnd="12dp"\n                            android:textColor="@color/text_primary"\n                            android:textColorHint="@color/text_secondary"\n                            android:textSize="13sp" />\n\n                        <EditText\n                            android:id="@+id/etDeliveryOutside"\n                            android:layout_width="0dp"\n                            android:layout_height="42dp"\n                            android:layout_marginStart="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_input"\n                            android:hint="\u09A2\u09BE\u0995\u09BE \u09AC\u09BE\u0987\u09B0\u09C7 (\u09F3)"\n                            android:inputType="number"\n                            android:paddingStart="12dp"\n                            android:paddingEnd="12dp"\n                            android:textColor="@color/text_primary"\n                            android:textColorHint="@color/text_secondary"\n                            android:textSize="13sp" />\n                    </LinearLayout>\n\n                    <EditText\n                        android:id="@+id/etOrderPhone"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09B9\u099F\u09B2\u09BE\u0987\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="13sp" />\n\n                    <EditText\n                        android:id="@+id/etDeliveryTime"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B8\u09AE\u09AF\u09BC"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="13sp" />\n\n                    <EditText\n                        android:id="@+id/etReplyInstruction"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="8dp"\n                        android:background="@drawable/bg_input"\n                        android:hint="\u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textColorHint="@color/text_secondary"\n                        android:textSize="12sp" />\n\n                    <Button\n                        android:id="@+id/btnSaveShopSettings"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:layout_marginTop="10dp"\n                        android:background="@drawable/bg_btn_primary"\n                        android:text="\u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8"\n                        android:textAllCaps="false"\n                        android:textColor="@color/text_on_accent"\n                        android:textSize="13sp"\n                        android:textStyle="bold" />\n\n                    <TextView\n                        android:id="@+id/tvSettingsStatus"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="6dp"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp"\n                        android:visibility="gone" />\n                </LinearLayout>\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="12dp"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <TextView\n                        android:layout_width="wrap_content"\n                        android:layout_height="wrap_content"\n                        android:text="\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp" />\n\n                    <EditText\n                        android:id="@+id/etWebhookUrl"\n                        android:layout_width="match_parent"\n                        android:layout_height="42dp"\n                        android:layout_marginTop="6dp"\n                        android:background="@drawable/bg_input"\n                        android:inputType="textUri"\n                        android:paddingStart="12dp"\n                        android:paddingEnd="12dp"\n                        android:textColor="@color/text_primary"\n                        android:textSize="11sp" />\n\n                    <LinearLayout\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="10dp"\n                        android:orientation="horizontal">\n\n                        <Button\n                            android:id="@+id/btnSaveUrl"\n                            android:layout_width="0dp"\n                            android:layout_height="44dp"\n                            android:layout_marginEnd="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_btn_ghost"\n                            android:text="\u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_primary"\n                            android:textSize="12sp" />\n\n                        <Button\n                            android:id="@+id/btnTestConnection"\n                            android:layout_width="0dp"\n                            android:layout_height="44dp"\n                            android:layout_marginStart="6dp"\n                            android:layout_weight="1"\n                            android:background="@drawable/bg_btn_primary"\n                            android:text="\u099F\u09C7\u09B8\u09CD\u099F"\n                            android:textAllCaps="false"\n                            android:textColor="@color/text_on_accent"\n                            android:textSize="12sp"\n                            android:textStyle="bold" />\n                    </LinearLayout>\n\n                    <TextView\n                        android:id="@+id/tvTestResult"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp"\n                        android:visibility="gone" />\n                </LinearLayout>\n\n                <LinearLayout\n                    android:layout_width="match_parent"\n                    android:layout_height="wrap_content"\n                    android:layout_marginTop="12dp"\n                    android:background="@drawable/bg_card"\n                    android:orientation="vertical"\n                    android:padding="14dp">\n\n                    <Button\n                        android:id="@+id/btnCheckUpdate"\n                        android:layout_width="match_parent"\n                        android:layout_height="44dp"\n                        android:background="@drawable/bg_btn_ghost"\n                        android:text="\u0986\u09AA\u09A1\u09C7\u099F \u099A\u09C7\u0995 \u0995\u09B0\u09C1\u09A8"\n                        android:textAllCaps="false"\n                        android:textColor="@color/text_primary"\n                        android:textSize="13sp" />\n\n                    <TextView\n                        android:id="@+id/tvCheckUpdateStatus"\n                        android:layout_width="match_parent"\n                        android:layout_height="wrap_content"\n                        android:layout_marginTop="8dp"\n                        android:textColor="@color/text_secondary"\n                        android:textSize="11sp"\n                        android:visibility="gone" />\n                </LinearLayout>\n            </LinearLayout>\n\n        </LinearLayout>\n    </ScrollView>\n\n    <!-- Futuristic Obsidian Bottom Navigation Dock (Thumb-Zone Ergonomics) -->\n    <LinearLayout\n        android:layout_width="match_parent"\n        android:layout_height="wrap_content"\n        android:background="@color/surface"\n        android:orientation="vertical"\n        android:paddingStart="8dp"\n        android:paddingEnd="8dp"\n        android:paddingTop="8dp"\n        android:paddingBottom="10dp">\n\n        <LinearLayout\n            android:layout_width="match_parent"\n            android:layout_height="44dp"\n            android:background="@drawable/bg_tab_dock"\n            android:gravity="center_vertical"\n            android:orientation="horizontal"\n            android:padding="3dp">\n\n            <Button\n                android:id="@+id/tabControl"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@drawable/bg_btn_primary"\n                android:padding="0dp"\n                android:text="\u0995\u09A8\u09CD\u099F\u09CD\u09B0\u09CB\u09B2"\n                android:textAllCaps="false"\n                android:textColor="@color/text_on_accent"\n                android:textSize="10sp"\n                android:textStyle="bold" />\n\n            <Button\n                android:id="@+id/tabDashboard"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@android:color/transparent"\n                android:padding="0dp"\n                android:text="\u0993\u09AF\u09BC\u09C7\u09AC"\n                android:textAllCaps="false"\n                android:textColor="@color/text_secondary"\n                android:textSize="10sp" />\n\n            <Button\n                android:id="@+id/tabOrders"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@android:color/transparent"\n                android:padding="0dp"\n                android:text="\u0985\u09B0\u09CD\u09A1\u09BE\u09B0"\n                android:textAllCaps="false"\n                android:textColor="@color/text_secondary"\n                android:textSize="10sp" />\n\n            <Button\n                android:id="@+id/tabEscalations"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@android:color/transparent"\n                android:padding="0dp"\n                android:text="\u09B9\u09CB\u09B2\u09B8\u09C7\u09B2"\n                android:textAllCaps="false"\n                android:textColor="@color/text_secondary"\n                android:textSize="10sp" />\n\n            <Button\n                android:id="@+id/tabProducts"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@android:color/transparent"\n                android:padding="0dp"\n                android:text="\u09AA\u09A3\u09CD\u09AF"\n                android:textAllCaps="false"\n                android:textColor="@color/text_secondary"\n                android:textSize="10sp" />\n\n            <Button\n                android:id="@+id/tabSettings"\n                android:layout_width="0dp"\n                android:layout_height="match_parent"\n                android:layout_weight="1"\n                android:background="@android:color/transparent"\n                android:padding="0dp"\n                android:text="\u09B8\u09C7\u099F\u09BF\u0982\u09B8"\n                android:textAllCaps="false"\n                android:textColor="@color/text_secondary"\n                android:textSize="10sp" />\n        </LinearLayout>\n    </LinearLayout>\n</LinearLayout>\n',
  "app/src/main/res/values/colors.xml": '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="bg_canvas">#060A12</color>\n    <color name="surface">#0E1626</color>\n    <color name="surface_elevated">#131F35</color>\n    <color name="border_subtle">#1E2D47</color>\n    <color name="text_primary">#F1F5F9</color>\n    <color name="text_secondary">#94A3B8</color>\n    <color name="brand_teal">#14B8A6</color>\n    <color name="brand_teal_dark">#0F766E</color>\n    <color name="brand_teal_soft">#132B2E</color>\n    <color name="text_on_accent">#061214</color>\n    <color name="status_warn">#F59E0B</color>\n    <color name="status_error">#F43F5E</color>\n</resources>\n',
  "app/src/main/res/values/styles.xml": '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <style name="Theme.BartaAuto" parent="Theme.AppCompat.NoActionBar">\n        <item name="colorPrimary">@color/brand_teal</item>\n        <item name="colorPrimaryDark">@color/bg_canvas</item>\n        <item name="colorAccent">@color/brand_teal</item>\n        <item name="android:windowBackground">@color/bg_canvas</item>\n        <item name="android:statusBarColor">@color/surface</item>\n        <item name="android:navigationBarColor">@color/bg_canvas</item>\n        <item name="android:windowLightStatusBar">false</item>\n        <item name="android:textColorPrimary">@color/text_primary</item>\n        <item name="android:textColorSecondary">@color/text_secondary</item>\n    </style>\n</resources>\n',
  "app/src/main/res/xml/accessibility_service_config.xml": '<?xml version="1.0" encoding="utf-8"?>\n<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"\n    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewFocused"\n    android:accessibilityFeedbackType="feedbackGeneric"\n    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews"\n    android:canRetrieveWindowContent="true"\n    android:description="@string/accessibility_service_description"\n    android:notificationTimeout="150"\n    android:packageNames="com.facebook.pages.app,com.facebook.biz.suite" />\n',
  "app/src/main/res/xml/file_paths.xml": '<?xml version="1.0" encoding="utf-8"?>\n<paths>\n    <cache-path name="apk_updates" path="updates/" />\n</paths>\n',
  "build.gradle.kts": 'plugins {\n    id("com.android.application") version "8.7.3" apply false\n    id("org.jetbrains.kotlin.android") version "2.0.21" apply false\n}\n',
  "gradle.properties": "org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\nandroid.nonTransitiveRClass=true\n",
  "settings.gradle.kts": 'pluginManagement {\n    repositories {\n        google()\n        mavenCentral()\n        gradlePluginPortal()\n    }\n}\n\ndependencyResolutionManagement {\n    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)\n    repositories {\n        google()\n        mavenCentral()\n    }\n}\n\nrootProject.name = "BartaAuto"\ninclude(":app")\n'
};
async function buildAndroidProjectZip(opts) {
  const zip = new JSZip();
  const root = zip.folder("barta-auto-android-apk");
  if (!root) {
    throw new Error("Failed to initialize ZIP archive.");
  }
  const safeShopName = opts.shopName.trim() || "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB";
  const safeUrl = opts.webhookUrl.trim();
  const allowWb = opts.allowWhatsappBusiness ?? true;
  const allowMetaBiz = opts.allowMetaBusiness ?? true;
  const allowedPages = opts.allowedPages ?? "";
  const ignoredContacts = opts.ignoredContacts ?? "";
  const cooldownMs = Math.max(0, opts.cooldownSeconds) * 1e3;
  for (const [relPath, content] of Object.entries(STATIC_FILES)) {
    root.file(relPath, content);
  }
  root.file(
    "app/src/main/res/values/strings.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB</string>
    <string name="service_label">\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987</string>
    <string name="accessibility_service_label">\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u2014 Meta Business Suite \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987</string>
    <string name="accessibility_service_description">\u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 Meta Business Suite-\u098F \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u09AC\u09CD\u09AF\u09AC\u09B9\u09C3\u09A4 \u09B9\u09AF\u09BC\u0964 WhatsApp Business \u09AC\u09BE \u0985\u09A8\u09CD\u09AF \u0995\u09CB\u09A8\u09CB \u0985\u09CD\u09AF\u09BE\u09AA\u09C7 \u098F\u099F\u09BF \u0995\u09BE\u099C \u0995\u09B0\u09C7 \u09A8\u09BE\u0964</string>
    <string name="default_shop_name">${escapeXml(safeShopName)}</string>
    <string name="default_webhook_url">${escapeXml(safeUrl)}</string>
</resources>
`
  );
  root.file(
    "app/src/main/java/com/bartaauto/bridge/Prefs.kt",
    `package com.bartaauto.bridge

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

    fun allowWhatsappBusiness(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_WHATSAPP_BUSINESS, ${allowWb})
    fun setAllowWhatsappBusiness(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_WHATSAPP_BUSINESS, value).apply()

    fun allowMessenger(ctx: Context): Boolean = false
    fun setAllowMessenger(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_MESSENGER, false).apply()

    fun allowMetaBusiness(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_META_BUSINESS, ${allowMetaBiz})
    fun setAllowMetaBusiness(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_META_BUSINESS, value).apply()

    fun ignoreGroups(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_IGNORE_GROUPS, ${opts.ignoreGroups})
    fun setIgnoreGroups(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_IGNORE_GROUPS, value).apply()

    fun allowedPages(ctx: Context): String = prefs(ctx).getString(KEY_ALLOWED_PAGES, "${escapeKotlinString(allowedPages)}") ?: ""
    fun setAllowedPages(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_ALLOWED_PAGES, value.trim()).apply()

    fun cloudMetaPages(ctx: Context): String = prefs(ctx).getString(KEY_CLOUD_META_PAGES, "") ?: ""
    fun setCloudMetaPages(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_CLOUD_META_PAGES, value.trim()).apply()

    fun ignoredContacts(ctx: Context): String = prefs(ctx).getString(KEY_IGNORED_CONTACTS, "${escapeKotlinString(ignoredContacts)}") ?: ""
    fun setIgnoredContacts(ctx: Context, value: String) = prefs(ctx).edit().putString(KEY_IGNORED_CONTACTS, value.trim()).apply()

    fun cooldownMs(ctx: Context): Long = prefs(ctx).getLong(KEY_COOLDOWN_MS, ${cooldownMs}L)
    fun setCooldownMs(ctx: Context, value: Long) = prefs(ctx).edit().putLong(KEY_COOLDOWN_MS, value.coerceAtLeast(0L)).apply()

    fun webhookUrl(ctx: Context): String {
        val saved = prefs(ctx).getString(KEY_WEBHOOK_URL, null)
        if (!saved.isNullOrBlank()) return saved
        return ctx.getString(R.string.default_webhook_url).trim().ifEmpty { "${escapeKotlinString(safeUrl)}" }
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
`
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// server-auth.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
var CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = {};
var certsExpiresAt = 0;
function getFirebaseProjectId() {
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
      if (cfg.projectId && cfg.projectId !== "remixed-project-id") {
        return cfg.projectId;
      }
    }
  } catch {
  }
  return process.env.FIREBASE_PROJECT_ID || "";
}
async function getGooglePublicCerts() {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${resp.status}).`);
  }
  const cacheControl = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(3600 * 6, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = await resp.json();
  certsExpiresAt = Date.now() + maxAgeSec * 1e3;
  return cachedCerts;
}
function decodeBase64Url(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - padded.length % 4) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}
async function verifyFirebaseIdToken(token) {
  const projectId = getFirebaseProjectId();
  if (!projectId || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(decodeBase64Url(headerB64).toString("utf-8"));
    if (header.alg !== "RS256" || !header.kid) return null;
    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const validSig = verifier.verify(cert, decodeBase64Url(sigB64));
    if (!validSig) return null;
    const payload = JSON.parse(decodeBase64Url(payloadB64).toString("utf-8"));
    const nowSec = Math.floor(Date.now() / 1e3);
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (payload.aud !== projectId) return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 120) return null;
    if (!payload.sub || !payload.email) return null;
    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: payload.name || payload.email.split("@")[0]
    };
  } catch {
    return null;
  }
}

// src/utils/contact.ts
var UNICODE_DIGIT_MAP = {
  // Bengali digits
  "\u09E6": "0",
  "\u09E7": "1",
  "\u09E8": "2",
  "\u09E9": "3",
  "\u09EA": "4",
  "\u09EB": "5",
  "\u09EC": "6",
  "\u09ED": "7",
  "\u09EE": "8",
  "\u09EF": "9",
  // Arabic-Indic digits
  "\u0660": "0",
  "\u0661": "1",
  "\u0662": "2",
  "\u0663": "3",
  "\u0664": "4",
  "\u0665": "5",
  "\u0666": "6",
  "\u0667": "7",
  "\u0668": "8",
  "\u0669": "9",
  // Persian / Extended Arabic-Indic digits
  "\u06F0": "0",
  "\u06F1": "1",
  "\u06F2": "2",
  "\u06F3": "3",
  "\u06F4": "4",
  "\u06F5": "5",
  "\u06F6": "6",
  "\u06F7": "7",
  "\u06F8": "8",
  "\u06F9": "9"
};
var SPOKEN_DIGIT_WORDS = [
  [/(?:^|[\s,;|])(জিরো|শূন্য|শূণ্য|zero|oh)(?=$|[\s,;|])/gi, "0"],
  [/(?:^|[\s,;|])(ওয়ান|ওয়ান|এক|one)(?=$|[\s,;|])/gi, "1"],
  [/(?:^|[\s,;|])(টু|দুই|two)(?=$|[\s,;|])/gi, "2"],
  [/(?:^|[\s,;|])(থ্রি|থ্রী|তিন|three)(?=$|[\s,;|])/gi, "3"],
  [/(?:^|[\s,;|])(ফোর|চার|four)(?=$|[\s,;|])/gi, "4"],
  [/(?:^|[\s,;|])(ফাইভ|পাঁচ|পাচ|five)(?=$|[\s,;|])/gi, "5"],
  [/(?:^|[\s,;|])(সিক্স|ছয়|ছয়|six)(?=$|[\s,;|])/gi, "6"],
  [/(?:^|[\s,;|])(সেভেন|সাত|seven)(?=$|[\s,;|])/gi, "7"],
  [/(?:^|[\s,;|])(এইট|আট|eight)(?=$|[\s,;|])/gi, "8"],
  [/(?:^|[\s,;|])(নাইন|নয়|নয়|nine)(?=$|[\s,;|])/gi, "9"]
];
function digitsToEnglish(input) {
  return (input || "").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[০-৯٠-٩۰-۹]/g, (ch) => UNICODE_DIGIT_MAP[ch] || ch);
}
function replaceSpokenDigits(input) {
  let out = input;
  for (let i = 0; i < 2; i++) {
    for (const [re, digit] of SPOKEN_DIGIT_WORDS) {
      out = out.replace(re, ` ${digit} `);
    }
  }
  return out;
}
function normalizeBdPhoneLocal(phone) {
  const ascii = digitsToEnglish(phone || "");
  let digits = ascii.replace(/\D+/g, "");
  if (digits.length < 10) {
    digits = replaceSpokenDigits(ascii).replace(/\D+/g, "");
  }
  if (!digits) return "";
  if (digits.startsWith("00880") && digits.length >= 15) {
    const local = `0${digits.slice(5, 15)}`;
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith("880") && digits.length >= 13) {
    const local = `0${digits.slice(3, 13)}`;
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith("8801") && digits.length >= 13) {
    const local = digits.slice(2, 13);
    if (/^01[3-9]\d{8}$/.test(local)) return local;
  }
  if (digits.startsWith("01") && digits.length === 11 && /^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (digits.startsWith("1") && digits.length === 10 && /^1[3-9]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  const embedded = digits.match(/(?:00880|880|88)?(0?1[3-9]\d{8})/);
  if (embedded?.[1]) {
    return embedded[1].length === 10 ? `0${embedded[1]}` : embedded[1];
  }
  return digits;
}
function extractBdPhoneFromText(text) {
  const ascii = digitsToEnglish(text || "");
  const sep = "[\\s\\-._/()|]*";
  const pattern = new RegExp(
    `(?:(?:\\+|00)?88${sep})?(?:0${sep})?1${sep}[3-9](?:${sep}\\d){8}(?!\\d)`,
    "g"
  );
  const match = ascii.match(pattern);
  if (match && match.length > 0) {
    const normalized = normalizeBdPhoneLocal(match[0]);
    if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  }
  const spokenConverted = replaceSpokenDigits(ascii);
  const spokenMatch = spokenConverted.match(pattern);
  if (spokenMatch && spokenMatch.length > 0) {
    const normalized = normalizeBdPhoneLocal(spokenMatch[0]);
    if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  }
  return "";
}
function stripBdPhonesFromText(text) {
  const ascii = digitsToEnglish(text || "");
  const sep = "[\\s\\-._/()|]*";
  const pattern = new RegExp(
    `(?:(?:\\+|00)?88${sep})?(?:0${sep})?1${sep}[3-9](?:${sep}\\d){8}(?!\\d)`,
    "g"
  );
  return ascii.replace(pattern, " ").replace(/\s{2,}/g, " ").trim();
}
var INVALID_NAME_TOKENS = /* @__PURE__ */ new Set([
  "\u0995\u09BF",
  "\u0995\u09C0",
  "\u0995\u09A4",
  "\u0995\u09CB\u09A8",
  "\u0995\u09AC\u09C7",
  "\u0995\u09CB\u09A5\u09BE\u09AF\u09BC",
  "\u0995\u09C7\u09AE\u09A8",
  "\u0995\u09C7\u09A8",
  "\u09B9\u09AC\u09C7",
  "\u09A6\u09C7\u09A8",
  "\u09A6\u09BF\u09A8",
  "\u09A6\u09BE\u0993",
  "\u09A8\u09BF\u09AC",
  "\u09A8\u09C7\u09AC",
  "\u09B2\u09BE\u0997\u09AC\u09C7",
  "\u099A\u09BE\u0987",
  "\u0986\u099B\u09C7",
  "\u09A8\u09C7\u0987",
  "\u09A8\u09BE\u0987",
  "\u09AD\u09BE\u0987",
  "\u09AD\u09BE\u0987\u09AF\u09BC\u09BE",
  "\u09AD\u09BE\u0987\u09DF\u09BE",
  "\u0986\u09AA\u09C1",
  "\u09AC\u09B8",
  "\u09B8\u09CD\u09AF\u09BE\u09B0",
  "\u09AC\u09B2\u09C1\u09A8",
  "\u09AC\u09B2\u09C7\u09A8",
  "\u09A0\u09BF\u0995\u09BE\u09A8\u09BE",
  "\u09AE\u09CB\u09AC\u09BE\u0987\u09B2",
  "\u09AB\u09CB\u09A8",
  "\u09A8\u09BE\u09AE\u09CD\u09AC\u09BE\u09B0",
  "\u09A8\u09AE\u09CD\u09AC\u09B0",
  "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0",
  "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF",
  "\u09A6\u09BE\u09AE",
  "\u09AA\u09CD\u09B0\u09BE\u0987\u09B8",
  "\u099F\u09BE\u0995\u09BE",
  "\u0995\u09C7\u099C\u09BF",
  "\u0997\u09CD\u09B0\u09BE\u09AE",
  "\u09B2\u09BF\u099F\u09BE\u09B0",
  "\u09AA\u09BF\u09B8",
  "\u09AC\u0995\u09CD\u09B8",
  "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F",
  "\u09AC\u09CB\u09A4\u09B2",
  "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
  "\u0986\u09AE\u09BF",
  "\u0986\u09AE\u09BE\u09B0",
  "phone",
  "mobile",
  "number",
  "address",
  "order",
  "delivery",
  "price",
  "yes",
  "no",
  "ok",
  "okay",
  "hi",
  "hello",
  "hey",
  "salam",
  "sir",
  "vai",
  "bhai",
  "apu",
  "what",
  "koto",
  "lagbe",
  "chai",
  "den",
  "din",
  "daw",
  "nibo",
  "nebo",
  "kg",
  "pcs",
  "liter",
  "gm",
  "dhaka",
  "customer",
  "name",
  "nam"
]);
function extractCustomerNameFromText(text) {
  const raw = (text || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!raw || raw.length < 4 || raw.length > 400) return "";
  const patterns = [
    /(?:^|[\s,;|।!?\n])(?:আমার\s+নাম|amr\s+nam|amar\s+nam|amar\s+name|my\s+name(?:\s+is)?)\s*[:=\-–—]?\s*([^\n,;।|!?]{2,60})/i,
    /(?:^|[\s,;|।!?\n])(?:নাম|nam|name)\s*[:=\-–—]\s*([^\n,;।|!?]{2,60})/i,
    /(?:^|\n)\s*(?:নাম|nam|name)\s+([^\n,;।|!?]{2,50})/i,
    /(?:^|[\s,;|।!?\n])(?:i\s*am|i'm|this\s+is)\s+([A-Za-z][A-Za-z.\s]{1,40})/i
  ];
  for (const re of patterns) {
    const match = raw.match(re);
    if (!match?.[1]) continue;
    let candidate = stripBdPhonesFromText(match[1]);
    candidate = candidate.split(
      /\s+(?:ঠিকানা|thikana|address|addr|মোবাইল|ফোন|নাম্বার|নম্বর|mobile|phone|number|cell|বাসা|house|রোড|road|গ্রাম|gram|থানা|thana|জেলা|district|পোস্ট|অর্ডার|order|লাগবে|lagbe|চাই|chai|দেন|den|দিন|din|নিব|নেব|nibo|nebo|পাঠান|পাঠাও|কেজি|kg|গ্রাম|gm|লিটার|liter|পিস|pcs|এবং|আর|ও)(?=$|[\s:.,;\-–—])/i
    )[0].trim();
    candidate = candidate.replace(/^[\s:.,;\-–—"'`()[\]{}]+|[\s:.,;\-–—"'`()[\]{}]+$/g, "").replace(/\s{2,}/g, " ").trim();
    if (candidate.length < 2 || candidate.length > 50) continue;
    if (/\d|[০-৯]/.test(candidate)) continue;
    if (/[?!@#$%^*+=<>~\\/]/.test(candidate)) continue;
    const words = candidate.split(/\s+/).filter(Boolean);
    if (words.length < 1 || words.length > 5) continue;
    const lowerWords = words.map((w) => w.toLowerCase());
    if (lowerWords.every((w) => INVALID_NAME_TOKENS.has(w))) continue;
    if (words.length === 1 && INVALID_NAME_TOKENS.has(lowerWords[0])) continue;
    if (/(হবে|দেন|দিন|দাও|কত|কোথায়|বলুন|বলেন|কেন|কবে)\s*$/.test(candidate)) continue;
    if (/^(কি|কী|কোন|কত|হয়|না|হ্যাঁ|হ্যা|জি|জ্বি)$/i.test(lowerWords[0])) continue;
    return candidate;
  }
  return "";
}
var INVISIBLE_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
function cleanProfileNameText(value) {
  return String(value || "").replace(INVISIBLE_BIDI_RE, "").replace(/\u00A0/g, " ").replace(/^\s*~\s*/, "").replace(/\s{2,}/g, " ").trim();
}
function isPhoneLikeName(value) {
  const cleaned = cleanProfileNameText(value);
  if (!cleaned) return false;
  const ascii = digitsToEnglish(cleaned);
  if (/[A-Za-z\u0980-\u09FF]/.test(ascii)) return false;
  if (!/^[\d\s+\-()._/|]+$/.test(ascii)) return false;
  const digits = ascii.replace(/\D+/g, "");
  if (digits.length < 10 || digits.length > 15) return false;
  const normalized = normalizeBdPhoneLocal(ascii);
  return normalized.length >= 10 && normalized.length <= 15;
}
function isPlaceholderCustomerName(value) {
  const cleaned = cleanProfileNameText(value);
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  if (lower === "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0" || lower === "\u09AB\u09CB\u09A8 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8" || lower === "customer" || lower === "unknown") {
    return true;
  }
  return /^কাস্টমার\s*\(?\d{3,6}\)?$/.test(cleaned);
}
function cleanCustomerNameAndPhone(rawName, rawPhone, profileName) {
  const rawPhoneClean = String(rawPhone || "").replace(INVISIBLE_BIDI_RE, "").trim();
  let phone = normalizeBdPhoneLocal(rawPhoneClean) || rawPhoneClean.slice(0, 30);
  const profileCandidate = cleanProfileNameText(profileName);
  let validProfileName = "";
  if (profileCandidate) {
    if (isPhoneLikeName(profileCandidate)) {
      if (!phone) phone = normalizeBdPhoneLocal(profileCandidate);
    } else if (!isPlaceholderCustomerName(profileCandidate)) {
      validProfileName = profileCandidate.slice(0, 80);
    }
  }
  const nameCandidate = cleanProfileNameText(rawName);
  if (!nameCandidate || isPhoneLikeName(nameCandidate)) {
    if (nameCandidate && isPhoneLikeName(nameCandidate) && !phone) {
      phone = normalizeBdPhoneLocal(nameCandidate);
    }
    if (validProfileName) {
      return {
        displayName: validProfileName,
        phone,
        whatsappProfileName: validProfileName,
        nameIsPlaceholder: false
      };
    }
    const last42 = phone.replace(/\D+/g, "").slice(-4);
    return {
      displayName: last42 ? `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 (${last42})` : "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      phone,
      whatsappProfileName: "",
      nameIsPlaceholder: true
    };
  }
  if (isPlaceholderCustomerName(nameCandidate)) {
    if (validProfileName) {
      return {
        displayName: validProfileName,
        phone,
        whatsappProfileName: validProfileName,
        nameIsPlaceholder: false
      };
    }
    const last42 = phone.replace(/\D+/g, "").slice(-4);
    return {
      displayName: nameCandidate.slice(0, 80) || (last42 ? `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 (${last42})` : "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0"),
      phone,
      whatsappProfileName: "",
      nameIsPlaceholder: true
    };
  }
  return {
    displayName: nameCandidate.slice(0, 80),
    phone,
    whatsappProfileName: validProfileName,
    nameIsPlaceholder: false
  };
}
function getEffectiveOrderItems(order) {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items;
  }
  return [
    {
      productId: order.productId,
      productName: order.productName || "\u09AA\u09A3\u09CD\u09AF",
      quantity: Math.max(0.01, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0)
    }
  ];
}
function inferCourierUnitLabel(productName, productId, products = []) {
  const matched = (productId ? products.find((p) => p.id === productId) : void 0) || products.find(
    (p) => p.name.trim().toLowerCase() === productName.trim().toLowerCase() || productName.toLowerCase().includes(p.name.trim().toLowerCase())
  );
  const haystack = `${matched?.variants || ""} ${matched?.shortDescription || ""} ${productName}`.toLowerCase();
  if (/(লিটার|liter|litre|ltr|\bl\b|মিলি|\bml\b)/i.test(haystack)) return "\u09B2\u09BF\u099F\u09BE\u09B0";
  if (/(পিস|বোতল|প্যাকেট|pcs|piece|bottle|packet)/i.test(haystack)) return "\u09AA\u09BF\u09B8";
  if (/(কেজি|kg|গ্রাম|gm|g\b)/i.test(haystack)) return "kg";
  return "kg";
}
function formatQtyPlain(q) {
  const rounded = Math.round(q * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}
function formatCourierProductLines(order, products = []) {
  const items = getEffectiveOrderItems(order);
  const lines = [];
  for (const it of items) {
    const cleanName = String(it.productName || "").trim();
    if (!cleanName) continue;
    const qty = Math.max(0.05, Number(it.quantity) || 1);
    const alreadyHasUnit = /\d\s*(kg|কেজি|gm|গ্রাম|লিটার|liter|litre|ltr|ml|পিস|pcs)\b/i.test(cleanName);
    if (alreadyHasUnit && qty === 1) {
      lines.push(cleanName);
    } else {
      const unit = inferCourierUnitLabel(cleanName, it.productId, products);
      lines.push(`${cleanName} ${formatQtyPlain(qty)} ${unit}`);
    }
  }
  return lines;
}
function buildCourierProductOnlyNote(order, products = []) {
  return formatCourierProductLines(order, products).join(", ").slice(0, 250);
}

// src/utils/delivery.ts
var DELIVERY_BLOCK_START = "[\u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A8\u09BF\u09AF\u09BC\u09AE]";
var DELIVERY_BLOCK_END = "[/\u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A8\u09BF\u09AF\u09BC\u09AE]";
var DELIVERY_PARA_START = "[\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09B2\u09BF\u09B8\u09BF \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB]";
var DELIVERY_PARA_END = "[/\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09B2\u09BF\u09B8\u09BF \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB]";
var DELIVERY_REPLY_START = "[\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987]";
var DELIVERY_REPLY_END = "[/\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987]";
var FREE_DELIVERY_REPLY_START = "[\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987]";
var FREE_DELIVERY_REPLY_END = "[/\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987]";
function extractDeliveryPolicyParagraph(knowledgeParagraph) {
  if (!knowledgeParagraph) return "";
  const startIdx = knowledgeParagraph.indexOf(DELIVERY_PARA_START);
  const endIdx = knowledgeParagraph.indexOf(DELIVERY_PARA_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    return knowledgeParagraph.slice(startIdx + DELIVERY_PARA_START.length, endIdx).trim();
  }
  return "";
}
function upsertDeliveryPolicyParagraph(knowledgeParagraph, deliveryParagraph) {
  const raw = (knowledgeParagraph || "").trim();
  const blockRegex = /\[ডেলিভারি পলিসি প্যারাগ্রাফ\][\s\S]*?\[\/ডেলিভারি পলিসি প্যারাগ্রাফ\]/g;
  const stripped = raw.replace(blockRegex, "").replace(/\n{3,}/g, "\n\n").trim();
  const clean = (deliveryParagraph || "").trim();
  if (!clean) return stripped;
  const wrapped = `${DELIVERY_PARA_START}
${clean}
${DELIVERY_PARA_END}`;
  return stripped ? `${stripped}

${wrapped}` : wrapped;
}
function extractMarkerBlock(text, start, end) {
  if (!text) return "";
  const startIdx = text.indexOf(start);
  const endIdx = text.indexOf(end);
  if (startIdx >= 0 && endIdx > startIdx) {
    return text.slice(startIdx + start.length, endIdx).trim();
  }
  return "";
}
function upsertMarkerBlock(text, start, end, value) {
  const raw = (text || "").trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockRegex = new RegExp(`${esc(start)}[\\s\\S]*?${esc(end)}`, "g");
  const stripped = raw.replace(blockRegex, "").replace(/\n{3,}/g, "\n\n").trim();
  const clean = (value || "").trim();
  if (!clean) return stripped;
  const wrapped = `${start}
${clean}
${end}`;
  return stripped ? `${stripped}

${wrapped}` : wrapped;
}
function extractDeliveryReplyTemplates(knowledgeParagraph) {
  return {
    standardReply: extractMarkerBlock(knowledgeParagraph, DELIVERY_REPLY_START, DELIVERY_REPLY_END),
    freeProductReply: extractMarkerBlock(
      knowledgeParagraph,
      FREE_DELIVERY_REPLY_START,
      FREE_DELIVERY_REPLY_END
    )
  };
}
function upsertDeliveryReplyTemplates(knowledgeParagraph, templates) {
  let next = knowledgeParagraph || "";
  if (templates.standardReply !== void 0) {
    next = upsertMarkerBlock(
      next,
      DELIVERY_REPLY_START,
      DELIVERY_REPLY_END,
      templates.standardReply.slice(0, 700)
    );
  }
  if (templates.freeProductReply !== void 0) {
    next = upsertMarkerBlock(
      next,
      FREE_DELIVERY_REPLY_START,
      FREE_DELIVERY_REPLY_END,
      templates.freeProductReply.slice(0, 700)
    );
  }
  return next;
}
function renderDeliveryReplyTemplate(template, ctx) {
  const pName = (ctx.productName || "").trim();
  const insideStr = ctx.isFree ? "\u09AB\u09CD\u09B0\u09BF" : `\u09F3${Math.round(ctx.insideCharge)}`;
  const outsideStr = ctx.isFree ? "\u09AB\u09CD\u09B0\u09BF" : `\u09F3${Math.round(ctx.outsideCharge)}`;
  const timeStr = (ctx.deliveryTime || "").trim() || "\u09E8\u2013\u09E9 \u0995\u09BE\u09B0\u09CD\u09AF\u09A6\u09BF\u09AC\u09B8";
  const statusStr = ctx.isFree ? "\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AA\u09CD\u09B0\u09AF\u09CB\u099C\u09CD\u09AF";
  let out = (template || "").trim();
  if (!pName) {
    out = out.replace(/\{product\}\s*(?:-?এ|-?এর|এর|তে|সম্বন্ধে|:|-)?\s*/gi, "").replace(/\s{2,}/g, " ").trim();
  } else {
    out = out.replace(/\{product\}/gi, pName);
  }
  return out.replace(/\{inside\}/gi, insideStr).replace(/\{outside\}/gi, outsideStr).replace(/\{time\}/gi, timeStr).replace(/\{status\}/gi, statusStr).replace(/\s{2,}/g, " ").trim();
}
function parseMoneyValue(raw) {
  const clean = digitsToEnglish(raw || "").replace(/,/g, "").trim();
  if (/^(ফ্রি|বিনামূল্যে|free|০|0)$/i.test(clean)) return 0;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
function parseFreeformDeliveryPolicy(text) {
  const result = {
    insideDhaka: null,
    outsideDhaka: null,
    deliveryTime: null,
    tiers: [],
    freeMinWeightKg: null,
    freeMinAmount: null
  };
  const raw = (text || "").trim();
  if (!raw) return result;
  const rawClauses = raw.split(/[\n।;]+/).map((s) => s.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean);
  for (let i = 0; i < rawClauses.length; i++) {
    const origClause = rawClauses[i];
    const clause = digitsToEnglish(origClause);
    const low = clause.toLowerCase();
    const freeAmtMatch = clause.match(
      /(?:৳|tk\.?\s*)?([\d,]+)\s*(?:টাকা|taka|tk|৳)(?:\s*(?:বা\s*তার\s*বেশি|এর\s*বেশি|বা\s*বেশি|উপরে|\+|or\s*more|above))?[^।\n]{0,35}(?:ফ্রি\s*ডেলিভারি|ডেলিভারি(?:\s*চার্জ)?\s*(?:সম্পূর্ণ\s*|একদম\s*|পুরোপুরি\s*)?ফ্রি|free\s*delivery)/i
    );
    let matchedFreeThreshold = false;
    if (freeAmtMatch) {
      const amt = Number(freeAmtMatch[1].replace(/,/g, ""));
      if (Number.isFinite(amt) && amt >= 100 && (result.freeMinAmount === null || amt < result.freeMinAmount)) {
        result.freeMinAmount = Math.round(amt);
        matchedFreeThreshold = true;
      }
    }
    const freeWtMatch = clause.match(
      /([\d.]+)\s*(?:কেজি|kg)(?:\s*(?:বা\s*তার\s*বেশি|এর\s*বেশি|বা\s*বেশি|উপরে|\+|or\s*more|above))?[^।\n]{0,55}(?:ফ্রি\s*ডেলিভারি|ডেলিভারি(?:\s*চার্জ)?\s*(?:সম্পূর্ণ\s*|একদম\s*|পুরোপুরি\s*)?(?:ফ্রি|০|0|নেই)|free\s*delivery)/i
    );
    if (freeWtMatch && !/(ঢাকা|বাইরে|inside|outside)/i.test(clause)) {
      const kg = Number(freeWtMatch[1]);
      if (Number.isFinite(kg) && kg > 0 && kg <= 200) {
        result.freeMinWeightKg = Math.round(kg * 1e3) / 1e3;
        matchedFreeThreshold = true;
      }
    }
    if (matchedFreeThreshold) continue;
    const rangeMatch = clause.match(
      /([\d.]+)\s*(?:কেজি|kg)?\s*(?:-|–|—|থেকে|to)\s*([\d.]+)\s*(?:কেজি|kg)/i
    );
    const upToMatch = !rangeMatch ? clause.match(/([\d.]+)\s*(?:কেজি|kg)\s*(?:পর্যন্ত|up\s*to|নিচে|কম)/i) : null;
    const plusMatch = !rangeMatch && !upToMatch ? clause.match(/([\d.]+)\s*(?:কেজি|kg)র?\s*(?:\+|এর\s*বেশি|বা\s*তার\s*বেশি|বেশি|উপরে|above|plus)/i) || clause.match(/([\d.]+)\s*\+\s*(?:কেজি|kg)/i) : null;
    const insideInClause = clause.match(
      /(?:ঢাকার\s*ভেতরে|ঢাকা\s*সিটি(?:র\s*ভেতরে)?|ঢাকা\s*মেট্রো|ঢাকায়|ঢাকায়|ঢাকা|inside\s*dhaka|dhaka)\s*[:\-]?\s*(?:ডেলিভারি\s*(?:চার্জ|ফি|খরচ)\s*)?(?:হলে\s*)?(?:৳|tk\.?\s*)?(ফ্রি|বিনামূল্যে|free|[\d,]+)(?!\s*(?:-|–|—)?\s*(?:[\d.]+\s*)?(?:ঘণ্টা|ঘন্টা|দিন|কার্যদিবস|hours?|days?|কেজি|kg|গ্রাম|gm))\s*(?:টাকা|taka|tk|৳)?/i
    );
    const outsideInClause = clause.match(
      /(?:ঢাকার\s*বাইরে|বাইরে|outside\s*dhaka|outside)\s*[:\-]?\s*(?:ডেলিভারি\s*(?:চার্জ|ফি|খরচ)\s*)?(?:হলে\s*)?(?:৳|tk\.?\s*)?(ফ্রি|বিনামূল্যে|free|[\d,]+)(?!\s*(?:-|–|—)?\s*(?:[\d.]+\s*)?(?:ঘণ্টা|ঘন্টা|দিন|কার্যদিবস|hours?|days?|কেজি|kg|গ্রাম|gm))\s*(?:টাকা|taka|tk|৳)?/i
    );
    if ((rangeMatch || upToMatch || plusMatch) && (insideInClause || outsideInClause)) {
      const minKg = rangeMatch ? Math.max(0, Number(rangeMatch[1]) || 0) : upToMatch ? 0 : Math.max(0, Number(plusMatch[1]) || 0);
      const maxKg = rangeMatch ? Number(rangeMatch[2]) : upToMatch ? Number(upToMatch[1]) : null;
      const inVal = insideInClause ? parseMoneyValue(insideInClause[1]) : null;
      const outVal = outsideInClause ? parseMoneyValue(outsideInClause[1]) : null;
      if (inVal !== null || outVal !== null) {
        result.tiers.push({
          id: `para-tier-${i + 1}`,
          minKg: Math.round(minKg * 1e3) / 1e3,
          maxKg: maxKg !== null && Number.isFinite(maxKg) ? Math.round(maxKg * 1e3) / 1e3 : null,
          insideDhaka: inVal ?? outVal ?? 0,
          outsideDhaka: outVal ?? inVal ?? 0
        });
        continue;
      }
    }
    const isTimeOnlyClause = /(ঘণ্টা|ঘন্টা|দিন|days?|hours?|কার্যদিবস|পৌঁছে|পৌছাবে|পাবেন)/i.test(low) && !/(৳|টাকা|taka|tk|ফ্রি|free)/i.test(clause);
    if (!rangeMatch && !upToMatch && !plusMatch && !isTimeOnlyClause) {
      if (insideInClause && result.insideDhaka === null) {
        const val = parseMoneyValue(insideInClause[1]);
        if (val !== null) result.insideDhaka = val;
      }
      if (outsideInClause && result.outsideDhaka === null) {
        const val = parseMoneyValue(outsideInClause[1]);
        if (val !== null) result.outsideDhaka = val;
      }
    }
    if (result.deliveryTime === null && /(ঘণ্টা|ঘন্টা|দিন|days?|hours?|কার্যদিবস|পৌঁছে|পৌছাবে|পাবেন)/i.test(low) && !/(ফ্রি\s*ডেলিভারি|৳|টাকা)/i.test(clause)) {
      result.deliveryTime = origClause.replace(/^সময়\s*[:\-]\s*/i, "").trim().slice(0, 140);
    }
  }
  result.tiers.sort((a, b) => a.minKg - b.minKg);
  return result;
}
function isProductFreeDelivery(p) {
  if (!p) return false;
  const hay = `${p.variants || ""} ${p.shortDescription || ""}`.toLowerCase();
  if (/(ডেলিভারি\s*চার্জ\s*(প্রযোজ্য|লাগবে)|ফ্রি\s*ডেলিভারি\s*(নয়|না|বন্ধ))/i.test(hay)) {
    return false;
  }
  return /(ফ্রি\s*ডেলিভারি|ডেলিভারি\s*ফ্রি|free\s*delivery)/i.test(hay);
}
function isProductPackageMode(p) {
  if (!p) return false;
  const hay = digitsToEnglish(`${p.variants || ""} ${p.shortDescription || ""}`);
  if (/(?:^|\|\s*|\s)একক\s*[:\-]\s*(?:কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)/i.test(hay)) {
    return false;
  }
  return /প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*[\d.]+/i.test(hay);
}
function parseDeliveryPolicy(knowledgeParagraph) {
  const empty = { tiers: [], freeMinWeightKg: null, freeMinAmount: null };
  if (!knowledgeParagraph) return empty;
  const startIdx = knowledgeParagraph.indexOf(DELIVERY_BLOCK_START);
  const endIdx = knowledgeParagraph.indexOf(DELIVERY_BLOCK_END);
  const section = startIdx >= 0 && endIdx > startIdx ? knowledgeParagraph.slice(startIdx + DELIVERY_BLOCK_START.length, endIdx) : "";
  const tiers = [];
  let freeMinWeightKg = null;
  let freeMinAmount = null;
  const lines = section.trim() ? section.split("\n").map((l) => digitsToEnglish(l).replace(/^[•\-*]\s*/, "").trim()).filter(Boolean) : [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const freeWeightMatch = line.match(/ফ্রি\s*ডেলিভারি\s*\(\s*সর্বনিম্ন\s*ওজন\s*\)\s*[:\-]\s*([\d.]+)/i);
    if (freeWeightMatch) {
      const val = Number(freeWeightMatch[1]);
      if (Number.isFinite(val) && val > 0) freeMinWeightKg = Math.round(val * 1e3) / 1e3;
      continue;
    }
    const freeAmountMatch = line.match(/ফ্রি\s*ডেলিভারি\s*\(\s*সর্বনিম্ন\s*বিল\s*\)\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)/i);
    if (freeAmountMatch) {
      const val = Number(freeAmountMatch[1].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0) freeMinAmount = Math.round(val);
      continue;
    }
    const tierMatch = line.match(
      /^([\d.]+)\s*(?:(?:-|–|—|থেকে)\s*([\d.]+)|\+|এর\s*বেশি)?\s*(?:কেজি|kg)\s*[:\-]\s*(?:ঢাকা|ঢাকার\s*ভেতরে)\s*৳?\s*([\d,]+)\s*[,|]\s*(?:বাইরে|ঢাকার\s*বাইরে)\s*৳?\s*([\d,]+)/i
    );
    if (tierMatch) {
      const minKg = Math.max(0, Number(tierMatch[1]) || 0);
      const maxKg = tierMatch[2] !== void 0 ? Number(tierMatch[2]) : null;
      const insideDhaka = Math.max(0, Math.round(Number(tierMatch[3].replace(/,/g, "")) || 0));
      const outsideDhaka = Math.max(0, Math.round(Number(tierMatch[4].replace(/,/g, "")) || 0));
      tiers.push({
        id: `tier-${i + 1}`,
        minKg: Math.round(minKg * 1e3) / 1e3,
        maxKg: maxKg !== null && Number.isFinite(maxKg) ? Math.round(maxKg * 1e3) / 1e3 : null,
        insideDhaka,
        outsideDhaka
      });
    }
  }
  tiers.sort((a, b) => a.minKg - b.minKg);
  const freePara = extractDeliveryPolicyParagraph(knowledgeParagraph);
  if (freePara) {
    const parsedFree = parseFreeformDeliveryPolicy(freePara);
    return {
      tiers: tiers.length > 0 ? tiers : parsedFree.tiers,
      freeMinWeightKg: freeMinWeightKg ?? parsedFree.freeMinWeightKg,
      freeMinAmount: freeMinAmount ?? parsedFree.freeMinAmount
    };
  }
  return { tiers, freeMinWeightKg, freeMinAmount };
}
function formatDeliveryPolicyBlock(policy) {
  const lines = [];
  const cleanTiers = policy.tiers.filter((t) => Number.isFinite(t.minKg) && t.minKg >= 0).sort((a, b) => a.minKg - b.minKg);
  for (const t of cleanTiers) {
    const range = t.maxKg === null ? `${t.minKg}+ \u0995\u09C7\u099C\u09BF` : `${t.minKg}-${t.maxKg} \u0995\u09C7\u099C\u09BF`;
    lines.push(`\u2022 ${range}: \u09A2\u09BE\u0995\u09BE \u09F3${Math.max(0, Math.round(t.insideDhaka))}, \u09AC\u09BE\u0987\u09B0\u09C7 \u09F3${Math.max(0, Math.round(t.outsideDhaka))}`);
  }
  if (policy.freeMinWeightKg !== null && policy.freeMinWeightKg > 0) {
    lines.push(`\u2022 \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u0993\u099C\u09A8): ${policy.freeMinWeightKg} \u0995\u09C7\u099C\u09BF`);
  }
  if (policy.freeMinAmount !== null && policy.freeMinAmount > 0) {
    lines.push(`\u2022 \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09AC\u09BF\u09B2): \u09F3${Math.round(policy.freeMinAmount)}`);
  }
  if (lines.length === 0) return "";
  return `${DELIVERY_BLOCK_START}
${lines.join("\n")}
${DELIVERY_BLOCK_END}`;
}
function upsertDeliveryPolicyInParagraph(paragraph, policy) {
  const raw = (paragraph || "").trim();
  const blockRegex = /\[ওজনভিত্তিক ডেলিভারি নিয়ম\][\s\S]*?\[\/ওজনভিত্তিক ডেলিভারি নিয়ম\]/g;
  const stripped = raw.replace(blockRegex, "").replace(/\n{3,}/g, "\n\n").trim();
  const nextBlock = formatDeliveryPolicyBlock(policy);
  if (!nextBlock) return stripped;
  return stripped ? `${stripped}

${nextBlock}` : nextBlock;
}
function resolveItemProduct(it, products) {
  if (it.productId) {
    const byId = products.find((p) => p.id === it.productId);
    if (byId) return byId;
  }
  const name = (it.productName || "").trim().toLowerCase();
  if (name) {
    return products.find((p) => p.name.trim().toLowerCase() === name);
  }
  return void 0;
}
function inferUnitFromProductOrName(it, product) {
  if (it.unit) return it.unit;
  const text = digitsToEnglish(`${product?.variants || ""} ${product?.name || ""} ${it.productName || ""}`).toLowerCase();
  if (/(লিটার|liter|ltr|মিলি|ml|লিটারভিত্তিক)/i.test(text)) return "l";
  if (/(কেজি|kg|গ্রাম|gm|gram)/i.test(text)) return "kg";
  return "pcs";
}
function computeDeliveryCharge(params) {
  const { items, products, deliveryArea, settings } = params;
  const subtotal = items.reduce(
    (sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0, Number(it.quantity) || 0),
    0
  );
  if (items.length === 0 || subtotal <= 0) {
    return {
      charge: 0,
      isFree: true,
      reason: "empty",
      reasonLabel: "",
      matchedTier: null,
      eligibleWeightKg: 0
    };
  }
  let hasFreeProduct = false;
  let eligibleWeightKg = 0;
  for (const it of items) {
    const matched = resolveItemProduct(it, products);
    if (it.freeDelivery || isProductFreeDelivery(matched)) {
      hasFreeProduct = true;
    }
    const unit = inferUnitFromProductOrName(it, matched);
    if (unit === "kg") {
      eligibleWeightKg += Math.max(0, Number(it.quantity) || 0);
    }
  }
  eligibleWeightKg = Math.round(eligibleWeightKg * 1e3) / 1e3;
  if (hasFreeProduct) {
    return {
      charge: 0,
      isFree: true,
      reason: "free_product",
      reasonLabel: "\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09A3\u09CD\u09AF)",
      matchedTier: null,
      eligibleWeightKg
    };
  }
  const policy = parseDeliveryPolicy(settings.knowledgeParagraph);
  if (policy.freeMinAmount !== null && subtotal >= policy.freeMinAmount) {
    return {
      charge: 0,
      isFree: true,
      reason: "free_min_amount",
      reasonLabel: `\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09F3${policy.freeMinAmount}+ \u0985\u09B0\u09CD\u09A1\u09BE\u09B0)`,
      matchedTier: null,
      eligibleWeightKg
    };
  }
  if (policy.freeMinWeightKg !== null && eligibleWeightKg + 1e-9 >= policy.freeMinWeightKg) {
    return {
      charge: 0,
      isFree: true,
      reason: "free_min_weight",
      reasonLabel: `\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (${policy.freeMinWeightKg}+ \u0995\u09C7\u099C\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0)`,
      matchedTier: null,
      eligibleWeightKg
    };
  }
  const isInside = deliveryArea === "inside_dhaka";
  if (policy.tiers.length > 0 && eligibleWeightKg > 0) {
    const tier = policy.tiers.find(
      (t) => eligibleWeightKg + 1e-9 >= t.minKg && (t.maxKg === null || eligibleWeightKg <= t.maxKg + 1e-9)
    );
    if (tier) {
      const charge = Math.max(0, Math.round(isInside ? tier.insideDhaka : tier.outsideDhaka));
      const rangeText = tier.maxKg === null ? `${tier.minKg}+ \u0995\u09C7\u099C\u09BF` : `${tier.minKg}\u2013${tier.maxKg} \u0995\u09C7\u099C\u09BF`;
      return {
        charge,
        isFree: charge === 0,
        reason: "weight_tier",
        reasonLabel: charge === 0 ? `\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (${rangeText})` : `\u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u099A\u09BE\u09B0\u09CD\u099C (${rangeText})`,
        matchedTier: tier,
        eligibleWeightKg
      };
    }
  }
  const defaultCharge = Math.max(
    0,
    Math.round(isInside ? settings.deliveryInsideDhaka : settings.deliveryOutsideDhaka)
  );
  return {
    charge: defaultCharge,
    isFree: defaultCharge === 0,
    reason: "default",
    reasonLabel: defaultCharge === 0 ? "\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09A1\u09BF\u09AB\u09B2\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C",
    matchedTier: null,
    eligibleWeightKg
  };
}
function computeDeliveryChargePair(params) {
  const inside = computeDeliveryCharge({ ...params, deliveryArea: "inside_dhaka" });
  const outside = computeDeliveryCharge({ ...params, deliveryArea: "outside_dhaka" });
  const subtotal = Math.round(
    params.items.reduce(
      (sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0, Number(it.quantity) || 0),
      0
    )
  );
  return {
    inside,
    outside,
    eligibleWeightKg: inside.eligibleWeightKg,
    subtotal,
    isFree: inside.isFree && outside.isFree,
    reasonLabel: inside.reasonLabel || outside.reasonLabel
  };
}
function formatDeliveryPolicySummaryBn(settings) {
  const freePara = extractDeliveryPolicyParagraph(settings.knowledgeParagraph);
  if (freePara) {
    return freePara;
  }
  const policy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const lines = [
    `\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 \u09F3${settings.deliveryInsideDhaka}, \u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7 \u09F3${settings.deliveryOutsideDhaka}`
  ];
  for (const t of policy.tiers) {
    const range = t.maxKg === null ? `${t.minKg}+ \u0995\u09C7\u099C\u09BF` : `${t.minKg}\u2013${t.maxKg} \u0995\u09C7\u099C\u09BF`;
    lines.push(
      `${range}: \u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 ${t.insideDhaka === 0 ? "\u09AB\u09CD\u09B0\u09BF" : `\u09F3${t.insideDhaka}`}, \u09AC\u09BE\u0987\u09B0\u09C7 ${t.outsideDhaka === 0 ? "\u09AB\u09CD\u09B0\u09BF" : `\u09F3${t.outsideDhaka}`}`
    );
  }
  if (policy.freeMinWeightKg !== null) {
    lines.push(`${policy.freeMinWeightKg} \u0995\u09C7\u099C\u09BF \u09AC\u09BE \u09A4\u09BE\u09B0 \u09AC\u09C7\u09B6\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AB\u09CD\u09B0\u09BF`);
  }
  if (policy.freeMinAmount !== null) {
    lines.push(`\u09F3${policy.freeMinAmount} \u09AC\u09BE \u09A4\u09BE\u09B0 \u09AC\u09C7\u09B6\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AB\u09CD\u09B0\u09BF`);
  }
  return lines.join("\n");
}

// src/utils/advancedSettings.ts
var ADVANCED_OPTS_START = "[\u0985\u09CD\u09AF\u09BE\u09A1\u09AD\u09BE\u09A8\u09CD\u09B8\u09A1 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0985\u09AA\u09B6\u09A8]";
var ADVANCED_OPTS_END = "[/\u0985\u09CD\u09AF\u09BE\u09A1\u09AD\u09BE\u09A8\u09CD\u09B8\u09A1 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0985\u09AA\u09B6\u09A8]";
var DEFAULT_DISCOUNT_REPLY = "\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u09A6\u09BE\u09AE \u0995\u09AE\u09BE\u09A8\u09CB\u09B0 \u09AC\u09BF\u09B7\u09AF\u09BC\u099F\u09BF \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u098F\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u098F\u09A1\u09AE\u09BF\u09A8 \u09A6\u09CD\u09B0\u09C1\u09A4 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u09C7\u09A8\u0964";
var DEFAULT_WHOLESALE_REPLY = "\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09AC\u09BE \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 \u09A6\u09BE\u09AE\u09C7\u09B0 \u09AC\u09BF\u09B7\u09AF\u09BC\u099F\u09BF \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u098F\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u098F\u09A1\u09AE\u09BF\u09A8 \u09A6\u09CD\u09B0\u09C1\u09A4 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C7 \u09AC\u09BF\u09B8\u09CD\u09A4\u09BE\u09B0\u09BF\u09A4 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u09C7\u09A8\u0964";
var DEFAULT_ADVANCED_OPTIONS = {
  discountEscalationEnabled: true,
  discountReplyText: DEFAULT_DISCOUNT_REPLY,
  wholesaleReplyText: DEFAULT_WHOLESALE_REPLY,
  humanTakeoverPauseMinutes: 30,
  autoUpdateCustomerNameFromChat: true,
  moqRuleEnabled: true,
  moqDefaultMinKg: 0,
  moqMixedThresholdKg: 10,
  moqFreeAfterItemCount: 2
};
function sanitizePauseMinutes(val) {
  const num = Number(val);
  if (num === 0 || num === 15 || num === 30 || num === 60 || num === 120 || num === 1440) {
    return num;
  }
  return 30;
}
function sanitizeNonNegDecimal(val, fallback, max) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, Math.round(num * 100) / 100);
}
function sanitizeNonNegInt(val, fallback, max) {
  const num = Math.floor(Number(val));
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, num);
}
function parseAdvancedAutomationOptions(knowledgeParagraph) {
  if (!knowledgeParagraph) return { ...DEFAULT_ADVANCED_OPTIONS };
  const startIdx = knowledgeParagraph.indexOf(ADVANCED_OPTS_START);
  const endIdx = knowledgeParagraph.indexOf(ADVANCED_OPTS_END);
  if (startIdx < 0 || endIdx <= startIdx) {
    return { ...DEFAULT_ADVANCED_OPTIONS };
  }
  const block = knowledgeParagraph.slice(startIdx + ADVANCED_OPTS_START.length, endIdx).trim();
  const out = { ...DEFAULT_ADVANCED_OPTIONS };
  for (const rawLine of block.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key === "discountEscalationEnabled") {
      out.discountEscalationEnabled = val !== "false" && val !== "0";
    } else if (key === "discountReplyText" && val) {
      out.discountReplyText = val.slice(0, 400);
    } else if (key === "wholesaleReplyText" && val) {
      out.wholesaleReplyText = val.slice(0, 400);
    } else if (key === "humanTakeoverPauseMinutes") {
      out.humanTakeoverPauseMinutes = sanitizePauseMinutes(val);
    } else if (key === "autoUpdateCustomerNameFromChat") {
      out.autoUpdateCustomerNameFromChat = val !== "false" && val !== "0";
    } else if (key === "moqEnabled" || key === "moqRuleEnabled") {
      out.moqRuleEnabled = val !== "false" && val !== "0";
    } else if (key === "moqMinKg" || key === "moqDefaultMinKg") {
      out.moqDefaultMinKg = sanitizeNonNegDecimal(val, 0, 100);
    } else if (key === "moqMixKg" || key === "moqMixedThresholdKg") {
      const parsed = sanitizeNonNegDecimal(val, 10, 200);
      out.moqMixedThresholdKg = parsed > 0 ? parsed : 10;
    } else if (key === "moqFreeAfter" || key === "moqFreeAfterItemCount") {
      out.moqFreeAfterItemCount = sanitizeNonNegInt(val, 2, 50);
    }
  }
  return out;
}
function upsertAdvancedAutomationOptions(knowledgeParagraph, opts) {
  const current = parseAdvancedAutomationOptions(knowledgeParagraph);
  const next = {
    discountEscalationEnabled: opts.discountEscalationEnabled !== void 0 ? Boolean(opts.discountEscalationEnabled) : current.discountEscalationEnabled,
    discountReplyText: typeof opts.discountReplyText === "string" && opts.discountReplyText.trim() ? opts.discountReplyText.trim().slice(0, 400) : DEFAULT_DISCOUNT_REPLY,
    wholesaleReplyText: typeof opts.wholesaleReplyText === "string" && opts.wholesaleReplyText.trim() ? opts.wholesaleReplyText.trim().slice(0, 400) : DEFAULT_WHOLESALE_REPLY,
    humanTakeoverPauseMinutes: opts.humanTakeoverPauseMinutes !== void 0 ? sanitizePauseMinutes(opts.humanTakeoverPauseMinutes) : current.humanTakeoverPauseMinutes,
    autoUpdateCustomerNameFromChat: opts.autoUpdateCustomerNameFromChat !== void 0 ? Boolean(opts.autoUpdateCustomerNameFromChat) : current.autoUpdateCustomerNameFromChat,
    moqRuleEnabled: opts.moqRuleEnabled !== void 0 ? Boolean(opts.moqRuleEnabled) : current.moqRuleEnabled,
    moqDefaultMinKg: opts.moqDefaultMinKg !== void 0 ? sanitizeNonNegDecimal(opts.moqDefaultMinKg, current.moqDefaultMinKg, 100) : current.moqDefaultMinKg,
    moqMixedThresholdKg: opts.moqMixedThresholdKg !== void 0 ? Math.max(0.5, sanitizeNonNegDecimal(opts.moqMixedThresholdKg, current.moqMixedThresholdKg, 200)) : current.moqMixedThresholdKg,
    moqFreeAfterItemCount: opts.moqFreeAfterItemCount !== void 0 ? sanitizeNonNegInt(opts.moqFreeAfterItemCount, current.moqFreeAfterItemCount, 50) : current.moqFreeAfterItemCount
  };
  const blockRegex = /\[অ্যাডভান্সড অটোমেশন অপশন\][\s\S]*?\[\/অ্যাডভান্সড অটোমেশন অপশন\]/g;
  const stripped = (knowledgeParagraph || "").replace(blockRegex, "").replace(/\n{3,}/g, "\n\n").trim();
  const serialized = [
    ADVANCED_OPTS_START,
    `discountEscalationEnabled=${next.discountEscalationEnabled ? "true" : "false"}`,
    `humanTakeoverPauseMinutes=${next.humanTakeoverPauseMinutes}`,
    `autoUpdateCustomerNameFromChat=${next.autoUpdateCustomerNameFromChat ? "true" : "false"}`,
    `moqEnabled=${next.moqRuleEnabled ? "1" : "0"}`,
    `moqMinKg=${next.moqDefaultMinKg}`,
    `moqMixKg=${next.moqMixedThresholdKg}`,
    `moqFreeAfter=${next.moqFreeAfterItemCount}`,
    `discountReplyText=${next.discountReplyText.replace(/\r?\n/g, " ")}`,
    `wholesaleReplyText=${next.wholesaleReplyText.replace(/\r?\n/g, " ")}`,
    ADVANCED_OPTS_END
  ].join("\n");
  return stripped ? `${stripped}

${serialized}` : serialized;
}
function getAdvancedOptionsFromSettings(settings) {
  return parseAdvancedAutomationOptions(settings?.knowledgeParagraph);
}

// src/utils/productPricing.ts
function bnToAsciiDigits(input) {
  return digitsToEnglish(input || "");
}
function formatNumberBn(n) {
  const rounded = Math.round(n * 1e3) / 1e3;
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function formatQtyDisplay(qty, unit) {
  const rounded = Math.round(qty * 1e3) / 1e3;
  if (unit === "kg") {
    if (rounded < 1) {
      return `${Math.round(rounded * 1e3)} \u0997\u09CD\u09B0\u09BE\u09AE`;
    }
    return `${rounded} \u0995\u09C7\u099C\u09BF`;
  }
  if (unit === "l") {
    if (rounded < 1) {
      return `${Math.round(rounded * 1e3)} \u09AE\u09BF\u09B2\u09BF`;
    }
    return `${rounded} \u09B2\u09BF\u099F\u09BE\u09B0`;
  }
  return `${rounded}\u099F\u09BF`;
}
function normalizeBanglaOrthography(text) {
  return bnToAsciiDigits(text || "").toLowerCase().replace(/মুড়ি/g, "\u09AE\u09C1\u09A1\u09BC\u09BF").replace(/চিড়া/g, "\u099A\u09BF\u09A1\u09BC\u09BE").replace(/গাঞ্জিয়া/g, "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE").replace(/দেশীয়/g, "\u09A6\u09C7\u09B6\u09C0\u09AF\u09BC").replace(/চিনি\s*কলে/g, "\u099A\u09BF\u09A8\u09BF\u0995\u09B2\u09C7").replace(/খাঁটি/g, "\u0996\u09BE\u099F\u09BF").replace(/গাওয়া/g, "\u0997\u09BE\u0993\u09AF\u09BC\u09BE").replace(/দেড়/g, "\u09A6\u09C7\u09A1\u09BC").replace(/আড়াই/g, "\u0986\u09A1\u09BC\u09BE\u0987").replace(/আন্দাজ/g, "");
}
function parseQtyUnitPhrase(text) {
  const ascii = bnToAsciiDigits(text || "").toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml)/i
  );
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = m[2];
  if (/^(কেজি|kg|k\.?g\.?)$/.test(u)) {
    return { qtyBase: num, unit: "kg", label: formatQtyDisplay(num, "kg") };
  }
  if (/^(গ্রাম|gm|g|gram)$/.test(u)) {
    const kg = Math.round(num / 1e3 * 1e4) / 1e4;
    return { qtyBase: kg, unit: "kg", label: formatQtyDisplay(kg, "kg") };
  }
  if (/^(লিটার|liter|ltr|l)$/.test(u)) {
    return { qtyBase: num, unit: "l", label: formatQtyDisplay(num, "l") };
  }
  if (/^(মিলি|ml)$/.test(u)) {
    const ltr = Math.round(num / 1e3 * 1e4) / 1e4;
    return { qtyBase: ltr, unit: "l", label: formatQtyDisplay(ltr, "l") };
  }
  return null;
}
function parseVariantQtyUnit(label) {
  const weightOrLiquid = parseQtyUnitPhrase(label);
  if (weightOrLiquid) return { qtyBase: weightOrLiquid.qtyBase, unit: weightOrLiquid.unit };
  const ascii = bnToAsciiDigits(label || "").toLowerCase();
  const countMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টা|টি|বোতল|bottle|প্যাকেট|packet|বক্স|box)/i);
  if (countMatch) {
    const qty = Number(countMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty, unit: "pcs" };
  }
  const dozMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:ডজন|dozen)/i);
  if (dozMatch) {
    const qty = Number(dozMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty * 12, unit: "pcs" };
  }
  return null;
}
function parseProductMoqSpec(p, defaultMinKg = 0) {
  const meta = `${p.variants || ""} ${p.shortDescription || ""} ${p.name || ""}`;
  const asciiMeta = bnToAsciiDigits(meta);
  const freeDelivery = isProductFreeDelivery(p);
  const explicitUnitModeMatch = asciiMeta.match(
    /(?:^|\|\s*|\s)একক\s*[:\-]\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i
  );
  const pkgMode = isProductPackageMode(p);
  const pricingMode = pkgMode ? "package" : "unit";
  const pkgMatch = pkgMode ? asciiMeta.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([^|।\n]+)/i) : null;
  const moqMatch = asciiMeta.match(/MOQ\s*[:\-]\s*([^|।\n]+)/i);
  const pkgParsed = pkgMatch ? parseQtyUnitPhrase(pkgMatch[1]) : null;
  const moqParsed = moqMatch ? parseQtyUnitPhrase(moqMatch[1]) : null;
  let unitModeUnit = null;
  if (explicitUnitModeMatch) {
    const rawU = explicitUnitModeMatch[1].toLowerCase();
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(rawU)) unitModeUnit = "l";
    else if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(rawU)) unitModeUnit = "pcs";
    else unitModeUnit = "kg";
  }
  const fallbackParsed = !pkgParsed && !moqParsed && !unitModeUnit ? parseQtyUnitPhrase(p.variants || p.name || "") : null;
  const isManaged = Boolean(pkgParsed || moqParsed);
  const resolvedPkg = pkgParsed || moqParsed || fallbackParsed;
  const asciiVariantsOnly = bnToAsciiDigits(p.variants || "");
  const varRegex = /(?:ভ্যারিয়েশন|ভেরিয়েন্ট|ভ্যারিয়েন্ট|variants?)\s*[:\-]\s*([^|\n]+)/i;
  const varMatch = asciiVariantsOnly.match(varRegex) || asciiMeta.match(varRegex);
  const variations = [];
  if (varMatch) {
    for (const entry of varMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
      const m = entry.match(/^(.+?)\s*(?:৳|tk\.?\s*|=\s*৳?)\s*([\d,]+(?:\.\d+)?)\s*(?:টাকা|taka|tk)?$/i);
      if (m) {
        const parsedPrice = Number(m[2].replace(/,/g, ""));
        variations.push({
          label: m[1].replace(/[-–—:\s]+$/, "").trim(),
          price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null
        });
      } else {
        variations.push({ label: entry, price: null });
      }
    }
  }
  const safeDefaultMinKg = Number.isFinite(defaultMinKg) && defaultMinKg > 0 ? Math.round(defaultMinKg * 1e3) / 1e3 : 0;
  if (pricingMode === "unit") {
    const unit2 = unitModeUnit || moqParsed?.unit || fallbackParsed?.unit || "pcs";
    const rawPrice = Math.max(0, Number(p.price) || 0);
    const explicitMoq = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : 0;
    const effectiveMoq = explicitMoq > 0 ? explicitMoq : unit2 === "kg" ? safeDefaultMinKg : 0;
    return {
      productId: p.id,
      isMoqManaged: effectiveMoq > 0,
      pricingMode: "unit",
      freeDelivery,
      unit: unit2,
      eligibleForMixedWeight: unit2 === "kg",
      packageQty: 1,
      packageLabel: formatQtyDisplay(1, unit2),
      packagePrice: rawPrice,
      moqQty: effectiveMoq,
      moqLabel: effectiveMoq > 0 ? formatQtyDisplay(effectiveMoq, unit2) : "\u09A8\u09C7\u0987",
      unitPrice: rawPrice,
      unitLabelBn: unit2 === "kg" ? "\u0995\u09C7\u099C\u09BF" : unit2 === "l" ? "\u09B2\u09BF\u099F\u09BE\u09B0" : "\u09AA\u09BF\u09B8",
      variations
    };
  }
  if (!isManaged && !resolvedPkg) {
    return {
      productId: p.id,
      isMoqManaged: false,
      pricingMode: "unit",
      freeDelivery,
      unit: "pcs",
      eligibleForMixedWeight: false,
      packageQty: 1,
      packageLabel: "\u09E7 \u09AA\u09BF\u09B8",
      packagePrice: Math.max(0, Number(p.price) || 0),
      moqQty: 0,
      moqLabel: "\u09A8\u09C7\u0987",
      unitPrice: Math.max(0, Number(p.price) || 0),
      unitLabelBn: "\u09AA\u09BF\u09B8",
      variations
    };
  }
  const unit = resolvedPkg?.unit || "kg";
  const packageQty = resolvedPkg && resolvedPkg.qtyBase > 0 ? resolvedPkg.qtyBase : 1;
  const packagePrice = Math.max(0, Number(p.price) || 0);
  const moqQty = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : packageQty;
  const explicitUnitMatch = asciiMeta.match(
    /একক\s*(?:মূল্য|দর)\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)\s*\/\s*(কেজি|kg|লিটার|l|liter)/i
  );
  const exactFormulaPrice = Math.round(packagePrice / packageQty * 100) / 100;
  const computedUnitPrice = explicitUnitMatch && Number(explicitUnitMatch[1].replace(/,/g, "")) > 0 && Math.abs(Number(explicitUnitMatch[1].replace(/,/g, "")) - exactFormulaPrice) <= 2 ? Number(explicitUnitMatch[1].replace(/,/g, "")) : exactFormulaPrice;
  return {
    productId: p.id,
    isMoqManaged: isManaged,
    pricingMode: "package",
    freeDelivery,
    unit,
    eligibleForMixedWeight: unit === "kg",
    packageQty,
    packageLabel: formatQtyDisplay(packageQty, unit),
    packagePrice,
    moqQty,
    moqLabel: formatQtyDisplay(moqQty, unit),
    unitPrice: computedUnitPrice,
    unitLabelBn: unit === "kg" ? "\u0995\u09C7\u099C\u09BF" : unit === "l" ? "\u09B2\u09BF\u099F\u09BE\u09B0" : "\u09AA\u09BF\u09B8",
    variations
  };
}
function resolveVariantPriceForCartItem(spec, quantity, clauseText = "") {
  const safeQty = Math.max(0.01, Number(quantity) || 1);
  const pricedVars = (spec.variations || []).filter(
    (v) => typeof v.price === "number" && Number.isFinite(v.price) && v.price > 0
  );
  if (pricedVars.length > 0) {
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (parsed && parsed.unit === spec.unit && Math.abs(parsed.qtyBase - safeQty) < 1e-6) {
        const lineTotal = Math.round(v.price);
        const unitPrice = Math.round(lineTotal / safeQty * 100) / 100;
        return { unitPrice, lineTotal, matchedVariantLabel: v.label };
      }
    }
    const normClause = normalizeBanglaOrthography(clauseText || "").toLowerCase();
    if (normClause) {
      for (const v of pricedVars) {
        const parsed = parseVariantQtyUnit(v.label);
        if (parsed) continue;
        const normLabel = normalizeBanglaOrthography(v.label).toLowerCase();
        if (normLabel.length >= 2 && normClause.includes(normLabel)) {
          const lineTotal = Math.round(v.price * safeQty);
          return {
            unitPrice: Math.round(v.price * 100) / 100,
            lineTotal,
            matchedVariantLabel: v.label
          };
        }
      }
    }
    let bestMultiple = null;
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (!parsed || parsed.unit !== spec.unit || parsed.qtyBase <= 0 || parsed.qtyBase >= safeQty) continue;
      const ratio = safeQty / parsed.qtyBase;
      if (Math.abs(ratio - Math.round(ratio)) < 1e-6 && Math.round(ratio) >= 2) {
        const lineTotal = Math.round(v.price * Math.round(ratio));
        const effUnitPrice = Math.round(lineTotal / safeQty * 100) / 100;
        if (effUnitPrice < spec.unitPrice - 1e-6 && (!bestMultiple || lineTotal < bestMultiple.lineTotal)) {
          bestMultiple = {
            unitPrice: effUnitPrice,
            lineTotal,
            label: `${Math.round(ratio)} \xD7 ${v.label}`,
            qtyBase: parsed.qtyBase
          };
        }
      }
    }
    if (bestMultiple) {
      return {
        unitPrice: bestMultiple.unitPrice,
        lineTotal: bestMultiple.lineTotal,
        matchedVariantLabel: bestMultiple.label
      };
    }
  }
  return {
    unitPrice: spec.unitPrice,
    lineTotal: Math.round(safeQty * spec.unitPrice)
  };
}

// server-moq-engine.ts
var FONY_BAZAR_BRAND = {
  shopName: "Fony Bazar",
  tagline: "\u09B8\u09CD\u09AC\u09BE\u09A6\u09C7 \u09A6\u09C7\u09B6\u09BF, \u0997\u09C1\u09A3\u09C7 \u0996\u09BE\u0981\u099F\u09BF\u0964",
  website: "www.fonybazar.com",
  orderPhone: "01855663845",
  mixedWeightThresholdKg: 10
};
var FONY_BAZAR_PRODUCTS = [
  {
    id: "fb-01",
    name: "\u0986\u09AE\u09A8 \u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    sku: "FB-01",
    category: "\u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    price: 650,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB \u0995\u09C7\u099C\u09BF | MOQ: \u09EB \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB \u0995\u09C7\u099C\u09BF = \u09F3\u09EC\u09EB\u09E6 (\u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09EB \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-02",
    name: "\u0986\u09AE\u09A8 \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    sku: "FB-02",
    category: "\u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    price: 650,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB \u0995\u09C7\u099C\u09BF | MOQ: \u09EB \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB \u0995\u09C7\u099C\u09BF = \u09F3\u09EC\u09EB\u09E6 (\u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09EB \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-03",
    name: "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    sku: "FB-03",
    category: "\u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    price: 750,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB \u0995\u09C7\u099C\u09BF | MOQ: \u09EB \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09EB\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB \u0995\u09C7\u099C\u09BF = \u09F3\u09ED\u09EB\u09E6 (\u09F3\u09E7\u09EB\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09EB \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-04",
    name: "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    sku: "FB-04",
    category: "\u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    price: 750,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB \u0995\u09C7\u099C\u09BF | MOQ: \u09EB \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09EB\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB \u0995\u09C7\u099C\u09BF = \u09F3\u09ED\u09EB\u09E6 (\u09F3\u09E7\u09EB\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09EB \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-05",
    name: "\u099F\u09C7\u09AA\u09BE \u09AC\u09CB\u09B0\u09CB \u099A\u09BE\u09B2",
    sku: "FB-05",
    category: "\u09B2\u09BE\u09B2 \u099A\u09BE\u09B2",
    price: 650,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB \u0995\u09C7\u099C\u09BF | MOQ: \u09EB \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB \u0995\u09C7\u099C\u09BF = \u09F3\u09EC\u09EB\u09E6 (\u09F3\u09E7\u09E9\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09EB \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-06",
    name: "\u0995\u09BE\u0993\u09A8\u09C7\u09B0 \u099A\u09BE\u09B2",
    sku: "FB-06",
    category: "\u099A\u09BE\u09B2 \u0993 \u09B6\u09B8\u09CD\u09AF",
    price: 380,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E8 \u0995\u09C7\u099C\u09BF | MOQ: \u09E8 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09EF\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E8 \u0995\u09C7\u099C\u09BF = \u09F3\u09E9\u09EE\u09E6 (\u09F3\u09E7\u09EF\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E8 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-07",
    name: "\u09AB\u09BE\u0987\u09AC\u09BE\u09B0\u09AF\u09C1\u0995\u09CD\u09A4 \u09B2\u09BE\u09B2 \u09AE\u09C1\u09A1\u09BC\u09BF",
    sku: "FB-07",
    category: "\u09AE\u09C1\u09A1\u09BC\u09BF, \u099A\u09BF\u09A1\u09BC\u09BE \u0993 \u0996\u0987",
    price: 360,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E8 \u0995\u09C7\u099C\u09BF | MOQ: \u09E8 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09EE\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E8 \u0995\u09C7\u099C\u09BF = \u09F3\u09E9\u09EC\u09E6 (\u09F3\u09E7\u09EE\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E8 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-08",
    name: "\u0986\u09AE\u09A8\u09C7\u09B0 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0\u09AF\u09C1\u0995\u09CD\u09A4 \u09B2\u09BE\u09B2 \u099A\u09BF\u09A1\u09BC\u09BE",
    sku: "FB-08",
    category: "\u09AE\u09C1\u09A1\u09BC\u09BF, \u099A\u09BF\u09A1\u09BC\u09BE \u0993 \u0996\u0987",
    price: 120,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u0995\u09C7\u099C\u09BF | MOQ: \u09E7 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09E8\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u0995\u09C7\u099C\u09BF = \u09F3\u09E7\u09E8\u09E6 (\u09F3\u09E7\u09E8\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-09",
    name: "\u09A6\u09C7\u09B6\u09BF \u0997\u09AE\u09C7\u09B0 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0\u09AF\u09C1\u0995\u09CD\u09A4 \u09B2\u09BE\u09B2 \u0986\u099F\u09BE",
    sku: "FB-09",
    category: "\u0986\u099F\u09BE \u0993 \u099B\u09BE\u09A4\u09C1",
    price: 90,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u0995\u09C7\u099C\u09BF | MOQ: \u09E7 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09EF\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u0995\u09C7\u099C\u09BF = \u09F3\u09EF\u09E6 (\u09F3\u09EF\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-10",
    name: "\u099C\u09AC\u09C7\u09B0 \u099B\u09BE\u09A4\u09C1",
    sku: "FB-10",
    category: "\u0986\u099F\u09BE \u0993 \u099B\u09BE\u09A4\u09C1",
    price: 300,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u0995\u09C7\u099C\u09BF | MOQ: \u09E7 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E9\u09E6\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u0995\u09C7\u099C\u09BF = \u09F3\u09E9\u09E6\u09E6 (\u09F3\u09E9\u09E6\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-11",
    name: "\u09A6\u09C7\u09B6\u09BF \u09A7\u09BE\u09A8\u09C7\u09B0 \u0996\u0987",
    sku: "FB-11",
    category: "\u09AE\u09C1\u09A1\u09BC\u09BF, \u099A\u09BF\u09A1\u09BC\u09BE \u0993 \u0996\u0987",
    price: 250,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u0995\u09C7\u099C\u09BF | MOQ: \u09E7 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E8\u09EB\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u0995\u09C7\u099C\u09BF = \u09F3\u09E8\u09EB\u09E6 (\u09F3\u09E8\u09EB\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  },
  {
    id: "fb-12",
    name: "\u0996\u09BE\u0981\u099F\u09BF \u0997\u09BE\u0993\u09AF\u09BC\u09BE \u0998\u09BF",
    sku: "FB-12",
    category: "\u0998\u09BF \u0993 \u09A4\u09C7\u09B2",
    price: 800,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE | MOQ: \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09EC\u09E6\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE = \u09F3\u09EE\u09E6\u09E6 (\u09F3\u09E7,\u09EC\u09E6\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE, \u09ED\u09EB\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE, \u09E7 \u0995\u09C7\u099C\u09BF, \u09E7.\u09EB \u0995\u09C7\u099C\u09BF \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF; \u09E8\u09EB\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE \u09A8\u09AF\u09BC\u0964"
  },
  {
    id: "fb-13",
    name: "\u0998\u09BE\u09A8\u09BF\u09A4\u09C7 \u09AD\u09BE\u0999\u09BE\u09A8\u09CB \u0996\u09BE\u0981\u099F\u09BF \u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2",
    sku: "FB-13",
    category: "\u0998\u09BF \u0993 \u09A4\u09C7\u09B2",
    price: 300,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u09B2\u09BF\u099F\u09BE\u09B0 | MOQ: \u09E7 \u09B2\u09BF\u099F\u09BE\u09B0 | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E9\u09E6\u09E6/\u09B2\u09BF\u099F\u09BE\u09B0 | \u09B2\u09BF\u099F\u09BE\u09B0\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 (\u09E7\u09E6 \u0995\u09C7\u099C\u09BF \u0993\u099C\u09A8\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AF\u09BC \u09A8\u09BE)",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u09B2\u09BF\u099F\u09BE\u09B0 = \u09F3\u09E9\u09E6\u09E6 (\u09F3\u09E9\u09E6\u09E6/\u09B2\u09BF\u099F\u09BE\u09B0)\u0964 \u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09BF\u09AF\u09BC\u09AE: \u09A4\u09C7\u09B2\u09C7\u09B0 \u09B2\u09BF\u099F\u09BE\u09B0 \u0995\u0996\u09A8\u09CB\u0987 \u09E7\u09E6 \u0995\u09C7\u099C\u09BF\u09B0 Mixed Order \u0993\u099C\u09A8\u09C7 \u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC \u09A8\u09BE\u0964"
  },
  {
    id: "fb-14",
    name: "\u09A6\u09C7\u09B6\u09C0\u09AF\u09BC \u099A\u09BF\u09A8\u09BF\u0995\u09B2\u09C7 \u0989\u09CE\u09AA\u09BE\u09A6\u09BF\u09A4 \u09AE\u09CB\u099F\u09BE \u09A6\u09BE\u09A8\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BF\u09A8\u09BF",
    sku: "FB-14",
    category: "\u099A\u09BF\u09A8\u09BF \u0993 \u09AE\u09BF\u09B7\u09CD\u099F\u09BF",
    price: 170,
    stock: 100,
    inStock: true,
    variants: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C: \u09E7 \u0995\u09C7\u099C\u09BF | MOQ: \u09E7 \u0995\u09C7\u099C\u09BF | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3\u09E7\u09ED\u09E6/\u0995\u09C7\u099C\u09BF",
    shortDescription: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C/MOQ: \u09E7 \u0995\u09C7\u099C\u09BF = \u09F3\u09E7\u09ED\u09E6 (\u09F3\u09E7\u09ED\u09E6/\u0995\u09C7\u099C\u09BF)\u0964 \u098F\u0995\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF; \u09E7\u09E6 \u0995\u09C7\u099C\u09BF+ Mixed Order-\u098F \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0993 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964"
  }
];
var FONY_BAZAR_KNOWLEDGE_PARAGRAPH = `Fony Bazar \u2013 \u09B8\u09CD\u09AC\u09BE\u09A6\u09C7 \u09A6\u09C7\u09B6\u09BF, \u0997\u09C1\u09A3\u09C7 \u0996\u09BE\u0981\u099F\u09BF\u0964
\u0993\u09AF\u09BC\u09C7\u09AC\u09B8\u09BE\u0987\u099F: www.fonybazar.com | WhatsApp / Hotline: 01855663845

\u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F MOQ \u0993 \u09AE\u09C2\u09B2\u09CD\u09AF \u09B9\u09BF\u09B8\u09BE\u09AC\u09C7\u09B0 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09A8\u09BF\u09AF\u09BC\u09AE:
1. \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF = \u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C \u09AE\u09C2\u09B2\u09CD\u09AF \xF7 \u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0964 \u09AE\u09CB\u099F \u09AE\u09C2\u09B2\u09CD\u09AF = \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF \xD7 \u099A\u09BE\u09B9\u09BF\u09A6\u09BE\u0995\u09C3\u09A4 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u0964 \u0995\u09CB\u09A8\u09CB \u0985\u09A8\u09C1\u09AE\u09BE\u09A8 \u09AC\u09BE \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09A8 \u099B\u09BE\u09A1\u09BC\u09BE \u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964
2. Single Product Order: MOQ-\u098F\u09B0 \u09B8\u09AE\u09BE\u09A8 \u09AC\u09BE \u09AC\u09C7\u09B6\u09BF \u09AF\u09C7\u0995\u09CB\u09A8\u09CB \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF (MOQ \u0997\u09C1\u09A3\u09BF\u09A4\u0995 \u09A8\u09AF\u09BC)\u0964 \u09AF\u09C7\u09AE\u09A8 \u09EB \u0995\u09C7\u099C\u09BF MOQ \u09B9\u09B2\u09C7 \u09EB, \u09EC, \u09ED, \u09EE, \u09E7\u09E6 \u0995\u09C7\u099C\u09BF \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 \u09EA \u0995\u09C7\u099C\u09BF \u09A8\u09AF\u09BC\u0964 \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE MOQ \u09B9\u09B2\u09C7 \u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE, \u09ED\u09EB\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE, \u09E7 \u0995\u09C7\u099C\u09BF, \u09E7.\u09EB \u0995\u09C7\u099C\u09BF \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 \u09E8\u09EB\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE \u09A8\u09AF\u09BC\u0964
3. Multiple / Mixed Product Order:
   - \u09B8\u09AC \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A8\u09BF\u099C\u09B8\u09CD\u09AC MOQ \u09AA\u09C2\u09B0\u09A3 \u09B9\u09B2\u09C7 \u09AE\u09CB\u099F \u0993\u099C\u09A8 \u09E7\u09E6 \u0995\u09C7\u099C\u09BF\u09B0 \u0995\u09AE \u09B9\u09B2\u09C7\u0993 \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF\u0964
   - \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 MOQ \u09AA\u09C2\u09B0\u09A3 \u09A8\u09BE \u09B9\u09B2\u09C7 \u09B8\u09AC \u09AF\u09CB\u0997\u09CD\u09AF \u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09AE\u09CB\u099F \u0993\u099C\u09A8 \u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 \u09E7\u09E6 \u0995\u09C7\u099C\u09BF \u09B9\u09A4\u09C7 \u09B9\u09AC\u09C7 (\u09EB\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE = \u09E6.\u09EB \u0995\u09C7\u099C\u09BF, \u09ED\u09EB\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE = \u09E6.\u09ED\u09EB \u0995\u09C7\u099C\u09BF, \u09E7,\u09E6\u09E6\u09E6 \u0997\u09CD\u09B0\u09BE\u09AE = \u09E7 \u0995\u09C7\u099C\u09BF)\u0964
   - \u09E7\u09E6 \u0995\u09C7\u099C\u09BF \u09AC\u09BE \u09A4\u09BE\u09B0 \u09AC\u09C7\u09B6\u09BF \u09B9\u09B2\u09C7 \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F MOQ-\u098F\u09B0 \u09A8\u09BF\u099A\u09C7 (\u09AF\u09C7\u09AE\u09A8 \u09E7 \u0995\u09C7\u099C\u09BF) \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AC\u09C7\u0964
   - \u09E7\u09E6 \u0995\u09C7\u099C\u09BF\u09B0 \u0995\u09AE \u098F\u09AC\u0982 \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F MOQ-\u098F\u09B0 \u09A8\u09BF\u099A\u09C7 \u09B9\u09B2\u09C7 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0997\u09CD\u09B0\u09B9\u09A3 \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964
4. \u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09BF\u09AF\u09BC\u09AE (\u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2): \u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2\u09C7\u09B0 \u09B2\u09BF\u099F\u09BE\u09B0\u0995\u09C7 \u0995\u0996\u09A8\u09CB\u0987 \u0995\u09C7\u099C\u09BF\u09A4\u09C7 \u09B0\u09C2\u09AA\u09BE\u09A8\u09CD\u09A4\u09B0 \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE \u098F\u09AC\u0982 \u09E7\u09E6 \u0995\u09C7\u099C\u09BF\u09B0 Mixed Order \u0993\u099C\u09A8\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964 \u09A4\u09C7\u09B2\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0993 \u09AE\u09C2\u09B2\u09CD\u09AF \u0986\u09B2\u09BE\u09A6\u09BE\u09AD\u09BE\u09AC\u09C7 \u09A6\u09C7\u0996\u09BE\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964
5. \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4 \u0995\u09B0\u09BE\u09B0 \u0986\u0997\u09C7 \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B8\u09BE\u09AE\u09BE\u09B0\u09BF (\u09AA\u09A3\u09CD\u09AF, \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3, \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF, \u09AE\u09CB\u099F \u09AE\u09C2\u09B2\u09CD\u09AF, \u0986\u09B2\u09BE\u09A6\u09BE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u0993 \u09B8\u09B0\u09CD\u09AC\u09AE\u09CB\u099F \u09AC\u09BF\u09B2) \u09A6\u09C7\u0996\u09BE\u09A4\u09C7 \u09B9\u09AC\u09C7 \u098F\u09AC\u0982 \u09A8\u09BE\u09AE, \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0, \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE, \u099C\u09C7\u09B2\u09BE \u0993 \u0989\u09AA\u099C\u09C7\u09B2\u09BE/\u09A5\u09BE\u09A8\u09BE \u09B8\u0982\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964`;
var MSG_ORDER_ACCEPTED_CTA = "\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE \u0985\u09A8\u09C1\u09AF\u09BE\u09DF\u09C0 \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF\u0964 \u098F\u0996\u09A8 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A8\u09BE\u09AE, \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u0993 \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09DF\u09C7 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4 \u0995\u09B0\u09C1\u09A8\u0964";
function extractNormalizedQtyFromClause(clause, expectedUnit) {
  const ascii = bnToAsciiDigits(stripBdPhonesFromText(clause || "")).toLowerCase().replace(/ord[-\s]?\d+/gi, " ");
  if (/(আড়াই|আড়াই|arai)/i.test(ascii)) {
    return { quantity: 2.5, rawQtyText: formatQtyDisplay(2.5, expectedUnit === "pcs" ? "kg" : expectedUnit) };
  }
  if (/(দেড়|দেড়|der)/i.test(ascii)) {
    return { quantity: 1.5, rawQtyText: formatQtyDisplay(1.5, expectedUnit === "pcs" ? "kg" : expectedUnit) };
  }
  if (/(আধা|অর্ধেক|হাফ\s*কেজি|half\s*kg|half\s*liter|half\s*ltr)/i.test(ascii)) {
    const u = expectedUnit === "l" ? "l" : "kg";
    return { quantity: 0.5, rawQtyText: formatQtyDisplay(0.5, u) };
  }
  if (/(পোয়া|পোয়া|poa)/i.test(ascii)) {
    return { quantity: 0.25, rawQtyText: formatQtyDisplay(0.25, "kg") };
  }
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml|পিস|pcs|pc|টা|টি|ta|ti)/i
  );
  if (m) {
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    const u = m[2];
    if (/^(কেজি|kg|k\.?g\.?)$/.test(u)) {
      if (num > 500) return null;
      return { quantity: num, rawQtyText: formatQtyDisplay(num, "kg") };
    }
    if (/^(গ্রাম|gm|g|gram)$/.test(u)) {
      const kg = Math.round(num / 1e3 * 1e4) / 1e4;
      if (kg <= 0 || kg > 500) return null;
      return { quantity: kg, rawQtyText: formatQtyDisplay(kg, "kg") };
    }
    if (/^(লিটার|liter|ltr|l)$/.test(u)) {
      if (num > 500) return null;
      return { quantity: num, rawQtyText: formatQtyDisplay(num, "l") };
    }
    if (/^(মিলি|ml)$/.test(u)) {
      const ltr = Math.round(num / 1e3 * 1e4) / 1e4;
      if (ltr <= 0 || ltr > 500) return null;
      return { quantity: ltr, rawQtyText: formatQtyDisplay(ltr, "l") };
    }
    if (num > 500) return null;
    return { quantity: num, rawQtyText: formatQtyDisplay(num, expectedUnit) };
  }
  const wordNumMap = [
    [/(?:^|[\s,])(এক|ek|one)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 1],
    [/(?:^|[\s,])(দুই|dui|two)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 2],
    [/(?:^|[\s,])(তিন|tin|three)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 3],
    [/(?:^|[\s,])(চার|char|four)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 4],
    [/(?:^|[\s,])(পাঁচ|পাচ|panch|pach|five)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 5],
    [/(?:^|[\s,])(দশ|dosh|ten)\s*(কেজি|kg|লিটার|liter|ltr|l)/i, 10]
  ];
  for (const [re, val] of wordNumMap) {
    if (re.test(ascii)) {
      return { quantity: val, rawQtyText: formatQtyDisplay(val, expectedUnit) };
    }
  }
  return null;
}
var FONY_SPECIFIC_ALIASES = [
  { keywords: ["\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09AB\u09C1\u09B2", "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u09AB\u09C1\u09B2", "ganjia full", "ganziya full", "ganzia full"], matchNameIncludes: "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09AB\u09C1\u09B2" },
  { keywords: ["\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09B9\u09BE\u09AB", "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u09B9\u09BE\u09AB", "ganjia half", "ganziya half", "ganzia half"], matchNameIncludes: "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09B9\u09BE\u09AB" },
  { keywords: ["\u0986\u09AE\u09A8 \u09AB\u09C1\u09B2", "amon full", "aman full", "amorn full"], matchNameIncludes: "\u0986\u09AE\u09A8 \u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0" },
  { keywords: ["\u0986\u09AE\u09A8 \u09B9\u09BE\u09AB", "amon half", "aman half", "amorn half"], matchNameIncludes: "\u0986\u09AE\u09A8 \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0" },
  { keywords: ["\u099F\u09C7\u09AA\u09BE \u09AC\u09CB\u09B0\u09CB", "\u099F\u09C7\u09AA\u09BE \u099A\u09BE\u09B2", "\u09AC\u09CB\u09B0\u09CB \u099A\u09BE\u09B2", "\u099F\u09C7\u09AA\u09BE", "tepa", "boro chal"], matchNameIncludes: "\u099F\u09C7\u09AA\u09BE \u09AC\u09CB\u09B0\u09CB" },
  { keywords: ["\u0995\u09BE\u0993\u09A8\u09C7\u09B0 \u099A\u09BE\u09B2", "\u0995\u09BE\u0993\u09A8 \u099A\u09BE\u09B2", "\u0995\u09BE\u0993\u09A8", "kaon", "kaoner", "kawon", "kaun"], matchNameIncludes: "\u0995\u09BE\u0993\u09A8\u09C7\u09B0 \u099A\u09BE\u09B2" },
  { keywords: ["\u09B2\u09BE\u09B2 \u09AE\u09C1\u09A1\u09BC\u09BF", "\u09AE\u09C1\u09A1\u09BC\u09BF", "muri", "red muri"], matchNameIncludes: "\u09B2\u09BE\u09B2 \u09AE\u09C1\u09A1\u09BC\u09BF" },
  { keywords: ["\u09B2\u09BE\u09B2 \u099A\u09BF\u09A1\u09BC\u09BE", "\u099A\u09BF\u09A1\u09BC\u09BE", "chira", "red chira"], matchNameIncludes: "\u09B2\u09BE\u09B2 \u099A\u09BF\u09A1\u09BC\u09BE" },
  { keywords: ["\u09B2\u09BE\u09B2 \u0986\u099F\u09BE", "\u0997\u09AE\u09C7\u09B0 \u0986\u099F\u09BE", "\u0986\u099F\u09BE", "ata", "atta", "red atta"], matchNameIncludes: "\u09B2\u09BE\u09B2 \u0986\u099F\u09BE" },
  { keywords: ["\u099C\u09AC\u09C7\u09B0 \u099B\u09BE\u09A4\u09C1", "\u09AF\u09AC\u09C7\u09B0 \u099B\u09BE\u09A4\u09C1", "\u099B\u09BE\u09A4\u09C1", "chatu", "chhatu", "sattu", "satu"], matchNameIncludes: "\u099C\u09AC\u09C7\u09B0 \u099B\u09BE\u09A4\u09C1" },
  { keywords: ["\u09A7\u09BE\u09A8\u09C7\u09B0 \u0996\u0987", "\u0996\u0987", "khoi"], matchNameIncludes: "\u09A7\u09BE\u09A8\u09C7\u09B0 \u0996\u0987" },
  { keywords: ["\u0997\u09BE\u0993\u09AF\u09BC\u09BE \u0998\u09BF", "\u0998\u09BF", "ghi", "ghe", "ghee"], matchNameIncludes: "\u0997\u09BE\u0993\u09AF\u09BC\u09BE \u0998\u09BF" },
  { keywords: ["\u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2", "\u09B8\u09B0\u09BF\u09B7\u09BE \u09A4\u09C7\u09B2", "\u09A4\u09C7\u09B2", "sorisha", "shorisha", "sorisa", "mustard", "oil", "tel"], matchNameIncludes: "\u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2" },
  { keywords: ["\u09AE\u09CB\u099F\u09BE \u09A6\u09BE\u09A8\u09BE\u09B0 \u09B2\u09BE\u09B2 \u099A\u09BF\u09A8\u09BF", "\u09B2\u09BE\u09B2 \u099A\u09BF\u09A8\u09BF", "\u099A\u09BF\u09A8\u09BF", "chini", "sugar", "red sugar"], matchNameIncludes: "\u09B2\u09BE\u09B2 \u099A\u09BF\u09A8\u09BF" }
];
function detectProductAmbiguity(clauseOrText, products) {
  const norm = normalizeBanglaOrthography(clauseOrText).trim();
  if (!norm || products.length === 0) return null;
  const hasFull = /(ফুল|full)/i.test(norm);
  const hasHalf = /(হাফ|half)/i.test(norm);
  if (!hasFull && !hasHalf && /(আমন|amon|aman|amorn)/i.test(norm) && !/(চিড়া|chira)/i.test(norm)) {
    const opts = products.filter((p) => {
      const n = normalizeBanglaOrthography(p.name);
      return n.includes("\u0986\u09AE\u09A8") && (n.includes("\u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0") || n.includes("\u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0"));
    });
    if (opts.length >= 2) {
      const first = parseProductMoqSpec(opts[0]);
      const second = parseProductMoqSpec(opts[1]);
      const priceNote = first.packagePrice === second.packagePrice ? `\u09A6\u09C1\u099F\u09CB\u0987 ${first.packageLabel} \u09F3${formatNumberBn(first.packagePrice)}` : `\u09AB\u09C1\u09B2 \u09F3${formatNumberBn(first.packagePrice)}, \u09B9\u09BE\u09AB \u09F3${formatNumberBn(second.packagePrice)}`;
      return {
        groupLabel: "\u0986\u09AE\u09A8 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2 (\u09AB\u09C1\u09B2 \u09A8\u09BE\u0995\u09BF \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0?)",
        options: opts,
        message: `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u0986\u09AE\u09A8 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2\u09C7 \u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u0993 \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09A6\u09C1\u099F\u09CB\u0987 \u0986\u099B\u09C7 (${priceNote})\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u0995\u09CB\u09A8\u099F\u09BE \u09B2\u09BE\u0997\u09AC\u09C7 \u0986\u09B0 \u0995\u09A4\u099F\u09C1\u0995\u09C1?`
      };
    }
  }
  if (!hasFull && !hasHalf && /(গাঞ্জিয়া|ganjia|ganziya|ganzia)/i.test(norm)) {
    const opts = products.filter((p) => {
      const n = normalizeBanglaOrthography(p.name);
      return n.includes("\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE") && (n.includes("\u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0") || n.includes("\u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0"));
    });
    if (opts.length >= 2) {
      const first = parseProductMoqSpec(opts[0]);
      const second = parseProductMoqSpec(opts[1]);
      const priceNote = first.packagePrice === second.packagePrice ? `\u09A6\u09C1\u099F\u09CB\u0987 ${first.packageLabel} \u09F3${formatNumberBn(first.packagePrice)}` : `\u09AB\u09C1\u09B2 \u09F3${formatNumberBn(first.packagePrice)}, \u09B9\u09BE\u09AB \u09F3${formatNumberBn(second.packagePrice)}`;
      return {
        groupLabel: "\u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2 (\u09AB\u09C1\u09B2 \u09A8\u09BE\u0995\u09BF \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0?)",
        options: opts,
        message: `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u0997\u09BE\u099E\u09CD\u099C\u09BF\u09AF\u09BC\u09BE \u099A\u09BF\u0995\u09A8 \u09B2\u09BE\u09B2 \u099A\u09BE\u09B2\u09C7 \u09AB\u09C1\u09B2 \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u0993 \u09B9\u09BE\u09AB \u09AB\u09BE\u0987\u09AC\u09BE\u09B0 \u09A6\u09C1\u099F\u09CB\u0987 \u0986\u099B\u09C7 (${priceNote})\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u0995\u09CB\u09A8\u099F\u09BE \u09B2\u09BE\u0997\u09AC\u09C7 \u0986\u09B0 \u0995\u09A4\u099F\u09C1\u0995\u09C1?`
      };
    }
  }
  return null;
}
function matchProductInClause(clause, products) {
  const normClause = normalizeBanglaOrthography(clause).trim();
  if (!normClause || products.length === 0) return null;
  const byFull = products.find((p) => {
    const pn = normalizeBanglaOrthography(p.name).trim();
    return pn.length >= 3 && normClause.includes(pn);
  });
  if (byFull) return byFull;
  const orderedAliases = [...FONY_SPECIFIC_ALIASES].sort(
    (a, b) => Math.max(...b.keywords.map((k) => k.length)) - Math.max(...a.keywords.map((k) => k.length))
  );
  for (const rule of orderedAliases) {
    const matchedKw = rule.keywords.find((kw) => {
      const k = normalizeBanglaOrthography(kw);
      if (/^[a-z0-9\s]+$/.test(k)) {
        return new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(normClause);
      }
      return normClause.includes(k);
    });
    if (matchedKw) {
      const target = products.find(
        (p) => normalizeBanglaOrthography(p.name).includes(normalizeBanglaOrthography(rule.matchNameIncludes))
      );
      if (target) return target;
    }
  }
  const stopWords = /* @__PURE__ */ new Set(["\u0996\u09BE\u099F\u09BF", "\u0996\u09BE\u0981\u099F\u09BF", "\u09A6\u09C7\u09B6\u09BF", "\u09A6\u09C7\u09B6\u09C0\u09AF\u09BC", "\u09AB\u09BE\u0987\u09AC\u09BE\u09B0\u09AF\u09C1\u0995\u09CD\u09A4", "\u09AB\u09BE\u0987\u09AC\u09BE\u09B0", "\u09B2\u09BE\u09B2", "\u099A\u09BE\u09B2", "\u0995\u09C7\u099C\u09BF", "\u0997\u09CD\u09B0\u09BE\u09AE", "\u09B2\u09BF\u099F\u09BE\u09B0", "\u09A6\u09BE\u09AE", "\u0995\u09A4", "\u09A6\u09BF\u09A8", "\u09A6\u09C7\u09A8", "\u09B2\u09BE\u0997\u09AC\u09C7", "\u099A\u09BE\u0987", "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0", "kg", "gm", "g", "l", "ltr", "liter"]);
  let best = null;
  for (const p of products) {
    const tokens = normalizeBanglaOrthography(p.name).split(/[\s\-_|/,()]+/).filter((t) => t.length >= 2 && !stopWords.has(t));
    let score = 0;
    for (const t of tokens) {
      if (normClause.includes(t)) score += t.length >= 3 ? 5 : 3;
    }
    if (score >= 5 && (!best || score > best.score)) {
      best = { p, score };
    }
  }
  return best ? best.p : null;
}
function splitOrderClauses(text) {
  let cleaned = stripBdPhonesFromText(text || "").replace(/ORD[-\s]?\d+/gi, " ");
  cleaned = cleaned.replace(
    /[\n,;+/]+|\s+(?:এবং|আর|সাথে|সহ|আবার|ও|and|plus|with)\s+/gi,
    " || "
  );
  const firstPass = cleaned.split("||").map((c) => c.trim()).filter((c) => c.length >= 2);
  const result = [];
  const qtyUnitRegex = /(?:[০-৯\d]+(?:\.[০-৯\d]+)?)\s*(?:কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml|পিস|pcs|pc|টা|টি)/gi;
  for (const seg of firstPass) {
    const matches = Array.from(seg.matchAll(qtyUnitRegex));
    if (matches.length <= 1) {
      result.push(seg);
      continue;
    }
    const startsWithQty = matches[0].index !== void 0 && matches[0].index <= 2;
    if (startsWithQty) {
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index ?? 0;
        const end = i + 1 < matches.length ? matches[i + 1].index ?? seg.length : seg.length;
        const piece = seg.slice(start, end).trim();
        if (piece.length >= 2) result.push(piece);
      }
    } else {
      let prevEnd = 0;
      for (let i = 0; i < matches.length; i++) {
        const end = (matches[i].index ?? 0) + matches[i][0].length;
        const piece = seg.slice(prevEnd, end).trim();
        if (piece.length >= 2) result.push(piece);
        prevEnd = end;
      }
    }
  }
  return result.filter((c) => c.length >= 2);
}
function extractOrderItemsFromText(text, products, defaultMinKg = 0) {
  if (!text || products.length === 0) return [];
  const rawClauses = splitOrderClauses(text);
  const merged = /* @__PURE__ */ new Map();
  for (const clause of rawClauses) {
    const prod = matchProductInClause(clause, products);
    if (!prod) continue;
    const spec = parseProductMoqSpec(prod, defaultMinKg);
    const qtyInfo = extractNormalizedQtyFromClause(clause, spec.unit);
    if (!qtyInfo) continue;
    const existing = merged.get(prod.id);
    if (existing) {
      const nextQty = Math.round((existing.quantity + qtyInfo.quantity) * 1e3) / 1e3;
      const priced = resolveVariantPriceForCartItem(spec, nextQty, clause);
      merged.set(prod.id, {
        ...existing,
        quantity: nextQty,
        rawQtyText: formatQtyDisplay(nextQty, spec.unit),
        unitPrice: priced.unitPrice,
        lineTotal: priced.lineTotal,
        matchedVariantLabel: priced.matchedVariantLabel,
        meetsOwnMoq: !spec.isMoqManaged || nextQty + 1e-9 >= spec.moqQty
      });
    } else {
      const priced = resolveVariantPriceForCartItem(spec, qtyInfo.quantity, clause);
      merged.set(prod.id, {
        product: prod,
        spec,
        quantity: qtyInfo.quantity,
        rawQtyText: qtyInfo.rawQtyText,
        unitPrice: priced.unitPrice,
        lineTotal: priced.lineTotal,
        matchedVariantLabel: priced.matchedVariantLabel,
        meetsOwnMoq: !spec.isMoqManaged || qtyInfo.quantity + 1e-9 >= spec.moqQty
      });
    }
  }
  return Array.from(merged.values());
}
function validateMoqOrder(items, thresholdOrConfig = FONY_BAZAR_BRAND.mixedWeightThresholdKg) {
  const cfg = typeof thresholdOrConfig === "number" ? {
    enabled: true,
    defaultMinKg: 0,
    mixedThresholdKg: thresholdOrConfig,
    mixedFreeAfterItemCount: 0
  } : {
    enabled: thresholdOrConfig.enabled !== false,
    defaultMinKg: Math.max(0, Number(thresholdOrConfig.defaultMinKg) || 0),
    mixedThresholdKg: Number.isFinite(Number(thresholdOrConfig.mixedThresholdKg)) && Number(thresholdOrConfig.mixedThresholdKg) > 0 ? Number(thresholdOrConfig.mixedThresholdKg) : FONY_BAZAR_BRAND.mixedWeightThresholdKg,
    mixedFreeAfterItemCount: Math.max(
      0,
      Math.floor(Number(thresholdOrConfig.mixedFreeAfterItemCount) || 0)
    )
  };
  const thresholdKg = cfg.mixedThresholdKg;
  const freeAfterItems = cfg.mixedFreeAfterItemCount;
  if (items.length === 0) {
    return {
      accepted: false,
      reason: "empty",
      items: [],
      productCount: 0,
      allIndividualMoqsSatisfied: false,
      belowMoqItems: [],
      eligibleWeightKg: 0,
      oilLiters: 0,
      subtotal: 0,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule: thresholdKg,
      remainingItemsForFreeRule: freeAfterItems > 0 ? freeAfterItems + 1 : 0,
      policyMessage: "\u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE \u0993 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0989\u09B2\u09CD\u09B2\u09C7\u0996 \u0995\u09B0\u09C1\u09A8\u0964"
    };
  }
  const belowMoqItems = items.filter((it) => !it.meetsOwnMoq);
  const allIndividualMoqsSatisfied = belowMoqItems.length === 0;
  const eligibleWeightKg = Math.round(
    items.filter((it) => it.spec.eligibleForMixedWeight).reduce((sum, it) => sum + it.quantity, 0) * 1e3
  ) / 1e3;
  const oilLiters = Math.round(
    items.filter((it) => it.spec.unit === "l").reduce((sum, it) => sum + it.quantity, 0) * 1e3
  ) / 1e3;
  const subtotal = items.reduce((sum, it) => sum + it.lineTotal, 0);
  const remainingKgForMixedRule = Math.max(
    0,
    Math.round((thresholdKg - eligibleWeightKg) * 1e3) / 1e3
  );
  const remainingItemsForFreeRule = freeAfterItems > 0 ? Math.max(0, freeAfterItems + 1 - items.length) : 0;
  if (!cfg.enabled) {
    return {
      accepted: true,
      reason: "rule_disabled",
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied: true,
      belowMoqItems: [],
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule: 0,
      remainingItemsForFreeRule: 0,
      policyMessage: MSG_ORDER_ACCEPTED_CTA
    };
  }
  if (freeAfterItems > 0 && items.length > freeAfterItems) {
    return {
      accepted: true,
      reason: "mixed_item_count_ok",
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied,
      belowMoqItems,
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule: 0,
      remainingItemsForFreeRule: 0,
      policyMessage: `\u0986\u09AA\u09A8\u09BF \u09AE\u09CB\u099F ${formatNumberBn(items.length)}\u099F\u09BF \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09A8\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8 (${formatNumberBn(freeAfterItems)}\u099F\u09BF\u09B0 \u09AC\u09C7\u09B6\u09BF), \u09A4\u09BE\u0987 \u0987\u099A\u09CD\u099B\u09BE\u09AE\u09A4\u09CB \u0995\u09AE-\u09AC\u09C7\u09B6\u09BF \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964
${MSG_ORDER_ACCEPTED_CTA}`
    };
  }
  const buildDynamicRejectMessage = () => {
    const ways = [];
    if (items.length > 1) {
      ways.push(
        `\u09AE\u09CB\u099F \u0993\u099C\u09A8 ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF \u09AC\u09BE \u09A4\u09BE\u09B0 \u09AC\u09C7\u09B6\u09BF \u0995\u09B0\u09B2\u09C7`
      );
    } else {
      ways.push(
        `\u098F\u0995\u09BE\u09A7\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 \u09AE\u09CB\u099F ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF \u09AC\u09BE \u09A4\u09BE\u09B0 \u09AC\u09C7\u09B6\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09B2\u09C7`
      );
    }
    if (freeAfterItems > 0) {
      ways.push(
        `\u09B8\u09AC \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 ${formatNumberBn(freeAfterItems)}\u099F\u09BF\u09B0 \u09AC\u09C7\u09B6\u09BF (\u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 ${formatNumberBn(freeAfterItems + 1)}\u099F\u09BF) \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09A8\u09BF\u09B2\u09C7`
      );
    }
    return `\u0986\u09AA\u09A8\u09BE\u09B0 \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09BF\u09A4 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u099F\u09BF \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09BF\u09A4 \u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CB\u09AF\u09BC\u09BE\u09A8\u09CD\u099F\u09BF\u099F\u09BF\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u0995\u09AE\u0964 \u0986\u09AA\u09A8\u09BF \u099A\u09BE\u0987\u09B2\u09C7 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09AC\u09BE\u09A1\u09BC\u09BF\u09AF\u09BC\u09C7 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09C7\u09A8\u0964 \u0985\u09A5\u09AC\u09BE ${ways.join(" \u0995\u09BF\u0982\u09AC\u09BE ")} \u0987\u099A\u09CD\u099B\u09BE\u09AE\u09A4\u09CB \u0995\u09AE-\u09AC\u09C7\u09B6\u09BF \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964`;
  };
  if (items.length === 1) {
    if (allIndividualMoqsSatisfied) {
      return {
        accepted: true,
        reason: "single_moq_ok",
        items,
        productCount: 1,
        allIndividualMoqsSatisfied: true,
        belowMoqItems: [],
        eligibleWeightKg,
        oilLiters,
        subtotal,
        mixed10kgThreshold: thresholdKg,
        mixedFreeAfterItemCount: freeAfterItems,
        remainingKgForMixedRule,
        remainingItemsForFreeRule,
        policyMessage: MSG_ORDER_ACCEPTED_CTA
      };
    }
    return {
      accepted: false,
      reason: "single_below_moq",
      items,
      productCount: 1,
      allIndividualMoqsSatisfied: false,
      belowMoqItems,
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule,
      remainingItemsForFreeRule,
      policyMessage: buildDynamicRejectMessage()
    };
  }
  if (allIndividualMoqsSatisfied) {
    return {
      accepted: true,
      reason: "mixed_all_moq_ok",
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied: true,
      belowMoqItems: [],
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule,
      remainingItemsForFreeRule: 0,
      policyMessage: MSG_ORDER_ACCEPTED_CTA
    };
  }
  if (eligibleWeightKg + 1e-9 >= thresholdKg) {
    return {
      accepted: true,
      reason: "mixed_10kg_rule_ok",
      items,
      productCount: items.length,
      allIndividualMoqsSatisfied: false,
      belowMoqItems,
      eligibleWeightKg,
      oilLiters,
      subtotal,
      mixed10kgThreshold: thresholdKg,
      mixedFreeAfterItemCount: freeAfterItems,
      remainingKgForMixedRule: 0,
      remainingItemsForFreeRule: 0,
      policyMessage: `\u0986\u09AA\u09A8\u09BE\u09B0 \u098F\u0995\u09BE\u09A7\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 \u09AE\u09CB\u099F \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${formatNumberBn(eligibleWeightKg)} \u0995\u09C7\u099C\u09BF \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u09A4\u09BE\u0987 \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09AC\u09BF\u09B6\u09C7\u09B7 Mixed Order \u09A8\u09BF\u09AF\u09BC\u09AE \u0985\u09A8\u09C1\u09AF\u09BE\u09AF\u09BC\u09C0 \u0986\u09AA\u09A8\u09BF \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE \u0995\u09CB\u09AF\u09BC\u09BE\u09A8\u09CD\u099F\u09BF\u099F\u09BF\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964
${MSG_ORDER_ACCEPTED_CTA}`
    };
  }
  return {
    accepted: false,
    reason: "mixed_below_10kg_and_moq",
    items,
    productCount: items.length,
    allIndividualMoqsSatisfied: false,
    belowMoqItems,
    eligibleWeightKg,
    oilLiters,
    subtotal,
    mixed10kgThreshold: thresholdKg,
    mixedFreeAfterItemCount: freeAfterItems,
    remainingKgForMixedRule,
    remainingItemsForFreeRule,
    policyMessage: buildDynamicRejectMessage()
  };
}
function formatMoqSummaryReply(validation, settings) {
  const deliveryPair = computeDeliveryChargePair({
    items: validation.items.map((it) => ({
      productId: it.product.id,
      productName: it.product.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      unit: it.spec.unit,
      freeDelivery: it.spec.freeDelivery
    })),
    products: validation.items.map((it) => it.product),
    settings
  });
  if (!validation.accepted) {
    const shortItems = validation.belowMoqItems.map((it) => `${it.product.name} \u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 ${it.spec.moqLabel}`).join(", ");
    const hints = [];
    if (validation.productCount > 1 && validation.remainingKgForMixedRule > 0) {
      hints.push(
        `\u0986\u09B0 ${formatNumberBn(validation.remainingKgForMixedRule)} \u0995\u09C7\u099C\u09BF \u09AF\u09CB\u0997 \u0995\u09B0\u09B2\u09C7 \u09AE\u09CB\u099F ${formatNumberBn(validation.mixed10kgThreshold)} \u0995\u09C7\u099C\u09BF\u09A4\u09C7`
      );
    }
    if (validation.mixedFreeAfterItemCount > 0 && validation.remainingItemsForFreeRule > 0) {
      hints.push(
        `\u0986\u09B0\u0993 ${formatNumberBn(validation.remainingItemsForFreeRule)}\u099F\u09BF \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09A3\u09CD\u09AF \u09A8\u09BF\u09B2\u09C7 (${formatNumberBn(validation.mixedFreeAfterItemCount)}\u099F\u09BF\u09B0 \u09AC\u09C7\u09B6\u09BF \u09B9\u09B2\u09C7)`
      );
    }
    const mixedHint = hints.length > 0 ? ` \u09A4\u09AC\u09C7 ${hints.join(" \u0985\u09A5\u09AC\u09BE ")} \u0987\u099A\u09CD\u099B\u09BE\u09AE\u09A4\u09CB \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964` : "";
    return `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${shortItems} \u09A8\u09BF\u09A4\u09C7 \u09B9\u09AF\u09BC\u0964${mixedHint} \u0995\u09A4\u099F\u09C1\u0995\u09C1 \u09A6\u09C7\u09AC\u09CB \u099C\u09BE\u09A8\u09BE\u09AC\u09C7\u09A8?`;
  }
  if (validation.items.length === 1) {
    const it = validation.items[0];
    const deliveryText2 = deliveryPair.isFree ? "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF\u0964" : "\u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964";
    return [
      `\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${it.product.name} ${it.rawQtyText} \u09AE\u09CB\u099F \u09F3${formatNumberBn(it.lineTotal)}\u0964 ${deliveryText2}`,
      "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 \u09A8\u09BE\u09AE, \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u0986\u09B0 \u09AB\u09CB\u09A8 \u09A8\u09BE\u09AE\u09CD\u09AC\u09BE\u09B0\u099F\u09BE \u09A6\u09BF\u09A8\u0964"
    ].join("\n");
  }
  const itemLines = validation.items.map((it) => {
    return `\u2022 ${it.product.name} ${it.rawQtyText} \u2014 \u09F3${formatNumberBn(it.lineTotal)}`;
  });
  const deliveryText = deliveryPair.isFree ? "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF\u0964" : "\u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964";
  return [
    "\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u0986\u09AA\u09A8\u09BE\u09B0 \u09B9\u09BF\u09B8\u09BE\u09AC:",
    itemLines.join("\n"),
    `\u09AE\u09CB\u099F \u09F3${formatNumberBn(validation.subtotal)}\u0964 ${deliveryText}`,
    "\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09A4\u09C7 \u09A8\u09BE\u09AE, \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u0986\u09B0 \u09AB\u09CB\u09A8 \u09A8\u09BE\u09AE\u09CD\u09AC\u09BE\u09B0\u099F\u09BE \u09A6\u09BF\u09A8\u0964"
  ].join("\n");
}
function hasExplicitMoqManagedProducts(products, defaultMinKg = 0) {
  return products.some((p) => parseProductMoqSpec(p, defaultMinKg).isMoqManaged);
}
function getDynamicMoqConfigFromInstruction(knowledgeParagraph) {
  const adv = parseAdvancedAutomationOptions(knowledgeParagraph);
  const rawParagraph = knowledgeParagraph || "";
  const hasExplicitAdvBlock = rawParagraph.includes("[\u0985\u09CD\u09AF\u09BE\u09A1\u09AD\u09BE\u09A8\u09CD\u09B8\u09A1 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0985\u09AA\u09B6\u09A8]");
  if (hasExplicitAdvBlock) {
    return {
      enabled: adv.moqRuleEnabled,
      defaultMinKg: adv.moqDefaultMinKg,
      mixedThresholdKg: adv.moqMixedThresholdKg,
      mixedFreeAfterItemCount: adv.moqFreeAfterItemCount
    };
  }
  const raw = bnToAsciiDigits(rawParagraph).toLowerCase();
  if (!raw.trim()) {
    return {
      enabled: true,
      defaultMinKg: 0,
      mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg,
      mixedFreeAfterItemCount: adv.moqFreeAfterItemCount
    };
  }
  if (/(moq\s*(বন্ধ|অফ|off|disable|নিয়ম\s*নেই|লাগবে\s*না)|মিনিমাম\s*কোয়ান্টিটি\s*(বন্ধ|নেই|লাগবে\s*না))/i.test(
    raw
  )) {
    return {
      enabled: false,
      defaultMinKg: 0,
      mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg,
      mixedFreeAfterItemCount: adv.moqFreeAfterItemCount
    };
  }
  const threshMatch = raw.match(
    /(?:mixed(?:\s*order)?|মোট\s*(?:যোগ্য\s*)?ওজন|একাধিক\s*প্রোডাক্ট)[^.\n\d]{0,45}(\d+(?:\.\d+)?)\s*(?:কেজি|kg)/i
  );
  if (threshMatch) {
    const num = Number(threshMatch[1]);
    if (Number.isFinite(num) && num >= 0.5 && num <= 200) {
      return {
        enabled: true,
        defaultMinKg: 0,
        mixedThresholdKg: num,
        mixedFreeAfterItemCount: adv.moqFreeAfterItemCount
      };
    }
  }
  return {
    enabled: true,
    defaultMinKg: 0,
    mixedThresholdKg: FONY_BAZAR_BRAND.mixedWeightThresholdKg,
    mixedFreeAfterItemCount: adv.moqFreeAfterItemCount
  };
}
function tryMoqPolicyFaqReply(text, products, thresholdOrConfig = FONY_BAZAR_BRAND.mixedWeightThresholdKg) {
  const norm = normalizeBanglaOrthography(text).toLowerCase();
  const cfg = typeof thresholdOrConfig === "number" ? {
    enabled: true,
    defaultMinKg: 0,
    mixedThresholdKg: thresholdOrConfig,
    mixedFreeAfterItemCount: 0
  } : {
    enabled: thresholdOrConfig.enabled !== false,
    defaultMinKg: Math.max(0, Number(thresholdOrConfig.defaultMinKg) || 0),
    mixedThresholdKg: Number(thresholdOrConfig.mixedThresholdKg) > 0 ? Number(thresholdOrConfig.mixedThresholdKg) : FONY_BAZAR_BRAND.mixedWeightThresholdKg,
    mixedFreeAfterItemCount: Math.max(
      0,
      Math.floor(Number(thresholdOrConfig.mixedFreeAfterItemCount) || 0)
    )
  };
  const thresholdKg = cfg.mixedThresholdKg;
  if (!hasExplicitMoqManagedProducts(products, cfg.defaultMinKg)) return null;
  const isOrderAction = /(অর্ডার\s*(করব|কনফার্ম|দাও|দেন|দিন)|পাঠাও|পাঠান|নিব|নেব|01[3-9]\d{8})/i.test(
    norm.replace(/[\s-]/g, "")
  );
  const parsedForFaq = extractOrderItemsFromText(text, products, cfg.defaultMinKg);
  const asksOilRule = !isOrderAction && parsedForFaq.length < 2 && /(তেল|oil|tel|sorisha|shorisha)/i.test(norm) && /(?:(?:10|১০)\s*(?:কেজি|kg)|মিক্স|mixed|ওজন|ধরা|যুক্ত|যোগ)/i.test(norm) && /(?:কি|কী|হবে|হয়|ধরা|যুক্ত|যোগ|নিয়ম|rule|count|include|\?)/i.test(norm);
  if (asksOilRule) {
    return `\u09A8\u09BE, \u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2 \u09B2\u09BF\u099F\u09BE\u09B0\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF\u0964 \u09A4\u09BE\u0987 \u09A4\u09C7\u09B2\u09C7\u09B0 \u09B2\u09BF\u099F\u09BE\u09B0 \u0995\u0996\u09A8\u09CB\u0987 ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF\u09B0 Mixed Order \u0993\u099C\u09A8\u09C7 \u09AF\u09CB\u0997 \u09B9\u09AF\u09BC \u09A8\u09BE \u2014 \u09A4\u09C7\u09B2\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0993 \u09AE\u09C2\u09B2\u09CD\u09AF \u0986\u09B2\u09BE\u09A6\u09BE\u09AD\u09BE\u09AC\u09C7 \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u0964`;
  }
  if (parsedForFaq.length > 0) return null;
  const freeItemRuleLine = cfg.mixedFreeAfterItemCount > 0 ? `
\u2022 \u09B8\u09AC \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 ${formatNumberBn(cfg.mixedFreeAfterItemCount)}\u099F\u09BF\u09B0 \u09AC\u09C7\u09B6\u09BF (\u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 ${formatNumberBn(cfg.mixedFreeAfterItemCount + 1)}\u099F\u09BF) \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09A8\u09BF\u09B2\u09C7 \u0987\u099A\u09CD\u099B\u09BE\u09AE\u09A4\u09CB \u0995\u09AE-\u09AC\u09C7\u09B6\u09BF \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964` : "";
  const asksMixedRule = /(মিক্স|mixed|মিশিয়ে|একাধিক\s*পণ্য|একাধিক\s*প্রোডাক্ট|(?:10|১০)\s*(?:কেজি|kg)\s*(?:নিয়ম|rule))/i.test(norm);
  if (asksMixedRule) {
    return [
      `\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 Mixed Order (${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF) \u09A8\u09BF\u09AF\u09BC\u09AE:`,
      "",
      `\u09E7. \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A8\u09BF\u099C\u09B8\u09CD\u09AC \u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (MOQ) \u09AA\u09C2\u09B0\u09A3 \u0995\u09B0\u09B2\u09C7 \u09AE\u09CB\u099F \u0993\u099C\u09A8 ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF\u09B0 \u0995\u09AE \u09B9\u09B2\u09C7\u0993 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u09AF\u09BC\u0964`,
      `\u09E8. \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F MOQ-\u098F\u09B0 \u0995\u09AE \u09A8\u09BF\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 \u09B8\u09AC \u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 \u09AE\u09CB\u099F \u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF \u09B9\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964${freeItemRuleLine}`,
      `\u09E9. \u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2 \u09B2\u09BF\u099F\u09BE\u09B0\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09B9\u0993\u09AF\u09BC\u09BE\u09AF\u09BC \u09A4\u09BE ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF\u09B0 \u0993\u099C\u09A8 \u09B9\u09BF\u09B8\u09BE\u09AC\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AF\u09BC \u09A8\u09BE\u0964`
    ].join("\n");
  }
  const asksGeneralMoq = /(মিনিমাম\s*(কত|অর্ডার|কোয়ান্টিটি)|সর্বনিম্ন\s*(কত|অর্ডার)|moq\s*(কত|কি|কী|নিয়ম)|minimum\s*order)/i.test(norm);
  if (asksGeneralMoq) {
    const managed = products.filter((p) => parseProductMoqSpec(p, cfg.defaultMinKg).isMoqManaged);
    if (managed.length === 0) return null;
    const rows = managed.slice(0, 14).map((p, i) => {
      const s = parseProductMoqSpec(p, cfg.defaultMinKg);
      return `${i + 1}. ${p.name} \u2014 MOQ: ${s.moqLabel} (\u09F3${formatNumberBn(s.unitPrice)}/${s.unitLabelBn})`;
    });
    return [
      "\u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (MOQ) \u0993 \u098F\u0995\u0995 \u09A6\u09B0:",
      "",
      rows.join("\n"),
      "",
      `\u09AC\u09BF\u09B6\u09C7\u09B7 \u09B8\u09C1\u09AC\u09BF\u09A7\u09BE: \u098F\u0995\u09BE\u09A7\u09BF\u0995 \u0993\u099C\u09A8\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 \u09AE\u09CB\u099F ${formatNumberBn(thresholdKg)} \u0995\u09C7\u099C\u09BF \u09B9\u09B2\u09C7 MOQ-\u098F\u09B0 \u099A\u09C7\u09AF\u09BC\u09C7 \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7\u0993 \u09A8\u09BF\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964${freeItemRuleLine}`
    ].join("\n");
  }
  return null;
}
function analyzeMoqInquiry(message, products, settings) {
  const cfg = getDynamicMoqConfigFromInstruction(settings.knowledgeParagraph);
  const deliveryPolicy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const hasDeliveryRules = deliveryPolicy.tiers.length > 0 || deliveryPolicy.freeMinWeightKg !== null || deliveryPolicy.freeMinAmount !== null || products.some((p) => isProductFreeDelivery(p));
  const hasMoq = hasExplicitMoqManagedProducts(products, cfg.defaultMinKg);
  if (!cfg.enabled && !hasDeliveryRules) {
    return {
      enabled: false,
      thresholdKg: cfg.mixedThresholdKg,
      defaultMinKg: cfg.defaultMinKg,
      mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: "disabled"
    };
  }
  if (!hasMoq && !hasDeliveryRules) {
    return {
      enabled: false,
      thresholdKg: cfg.mixedThresholdKg,
      defaultMinKg: cfg.defaultMinKg,
      mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: "disabled"
    };
  }
  const faq = hasMoq && cfg.enabled ? tryMoqPolicyFaqReply(message, products, cfg) : null;
  if (faq) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      defaultMinKg: cfg.defaultMinKg,
      mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: faq,
      suggestedReply: faq,
      verdictCode: "faq"
    };
  }
  const clauses = splitOrderClauses(message);
  const ambiguities = [];
  for (const clause of clauses) {
    const amb = detectProductAmbiguity(clause, products);
    if (amb && !ambiguities.some((a) => a.groupLabel === amb.groupLabel)) {
      ambiguities.push(amb);
    }
  }
  const items = extractOrderItemsFromText(message, products, cfg.defaultMinKg);
  if (ambiguities.length > 0) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      defaultMinKg: cfg.defaultMinKg,
      mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
      items,
      ambiguities,
      validation: items.length > 0 ? validateMoqOrder(items, cfg) : null,
      policyFaqReply: null,
      suggestedReply: ambiguities[0].message,
      verdictCode: "ambiguity"
    };
  }
  if (items.length === 0) {
    return {
      enabled: true,
      thresholdKg: cfg.mixedThresholdKg,
      defaultMinKg: cfg.defaultMinKg,
      mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
      items: [],
      ambiguities: [],
      validation: null,
      policyFaqReply: null,
      suggestedReply: null,
      verdictCode: "no_items"
    };
  }
  const validation = validateMoqOrder(items, cfg);
  const suggestedReply = formatMoqSummaryReply(validation, settings);
  const verdictCode = validation.accepted ? validation.reason === "mixed_10kg_rule_ok" || validation.reason === "mixed_item_count_ok" ? "mixed_10kg_ok" : "accepted" : "rejected";
  return {
    enabled: cfg.enabled,
    thresholdKg: cfg.mixedThresholdKg,
    defaultMinKg: cfg.defaultMinKg,
    mixedFreeAfterItemCount: cfg.mixedFreeAfterItemCount,
    items,
    ambiguities: [],
    validation,
    policyFaqReply: null,
    suggestedReply,
    verdictCode
  };
}
function buildVerifiedMoqContextForAi(analysis, settings) {
  if (!analysis.enabled) return "";
  if (analysis.ambiguities.length > 0) {
    return `

[\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09AF\u09BE\u099A\u09BE\u0987\u0995\u09C3\u09A4 \u09B8\u09A4\u09B0\u09CD\u0995\u09A4\u09BE \u2014 \u0985\u09A8\u09C1\u09AE\u09BE\u09A8 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE]:
\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u0985\u09B8\u09CD\u09AA\u09B7\u09CD\u099F \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE \u09B2\u09BF\u0996\u09C7\u099B\u09C7\u09A8 (${analysis.ambiguities.map((a) => a.groupLabel).join(", ")})\u0964 \u09A8\u09BF\u099C\u09C7\u09B0 \u09A5\u09C7\u0995\u09C7 \u0985\u09A8\u09C1\u09AE\u09BE\u09A8 \u0995\u09B0\u09C7 \u09A6\u09BE\u09AE \u09AC\u09BE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE \u2014 \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u09A8\u09BF\u099A\u09C7\u09B0 \u0985\u09AA\u09B6\u09A8\u0997\u09C1\u09B2\u09CB \u09A6\u09C7\u0996\u09BF\u09AF\u09BC\u09C7 \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u09A8:
${analysis.ambiguities[0].message}`;
  }
  if (!analysis.validation || analysis.items.length === 0) return "";
  const v = analysis.validation;
  const rows = v.items.map(
    (it, i) => `${i + 1}. ${it.product.name} | \u09A7\u09B0\u09A8: ${it.spec.pricingMode === "package" ? "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C" : "\u098F\u0995\u0995"} | \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3: ${it.rawQtyText}${it.matchedVariantLabel ? ` | \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09BF\u09A4 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F: ${it.matchedVariantLabel} = \u09F3${it.lineTotal} (\u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u098F\u0987 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09A6\u09BE\u09AE\u099F\u09BE\u0987 \u09AC\u09B2\u09AC\u09C7\u09A8, \u09AA\u09CD\u09B0\u09A4\u09BF \u0995\u09C7\u099C\u09BF \u0997\u09C1\u09A3 \u0995\u09B0\u09C7 \u09AC\u09BE\u09A1\u09BC\u09A4\u09BF \u09A6\u09BE\u09AE \u09AC\u09B2\u09AC\u09C7\u09A8 \u09A8\u09BE!)` : ""} | \u098F\u0995\u0995 \u09A6\u09B0: \u09F3${it.unitPrice}/${it.spec.unitLabelBn} | \u09B2\u09BE\u0987\u09A8 \u09AE\u09CB\u099F: \u09F3${it.lineTotal} | \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF: ${it.spec.freeDelivery ? "\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09A8\u09BF\u09AF\u09BC\u09AE \u0985\u09A8\u09C1\u09AF\u09BE\u09AF\u09BC\u09C0"} | \u09A8\u09BF\u099C\u09B8\u09CD\u09AC MOQ (${it.spec.moqLabel}): ${it.meetsOwnMoq ? "\u09AA\u09C2\u09B0\u09A3 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7" : "\u0995\u09AE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7"} | ${formatNumberBn(v.mixed10kgThreshold)} \u0995\u09C7\u099C\u09BF \u0993\u099C\u09A8 \u09AF\u09CB\u0997\u09CD\u09AF: ${it.spec.eligibleForMixedWeight ? "\u09B9\u09CD\u09AF\u09BE\u0981" : "\u09A8\u09BE (\u09B2\u09BF\u099F\u09BE\u09B0)"}`
  );
  let deliveryInfo = "";
  if (settings) {
    const pair = computeDeliveryChargePair({
      items: v.items.map((it) => ({
        productId: it.product.id,
        productName: it.product.name,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unit: it.spec.unit,
        freeDelivery: it.spec.freeDelivery
      })),
      products: v.items.map((it) => it.product),
      settings
    });
    deliveryInfo = pair.isFree ? ` | \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C: \u09AB\u09CD\u09B0\u09BF (\u09F30 \u2014 ${pair.reasonLabel})` : ` | \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C (${pair.reasonLabel}): \u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 \u09F3${pair.inside.charge}, \u09AC\u09BE\u0987\u09B0\u09C7 \u09F3${pair.outside.charge}`;
  }
  const freeRuleNote = v.mixedFreeAfterItemCount > 0 ? ` | \u09AB\u09CD\u09B2\u09C7\u0995\u09CD\u09B8\u09BF\u09AC\u09B2 \u09A8\u09BF\u09AF\u09BC\u09AE: ${formatNumberBn(v.mixedFreeAfterItemCount)}\u099F\u09BF\u09B0 \u09AC\u09C7\u09B6\u09BF \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09A3\u09CD\u09AF \u09A8\u09BF\u09B2\u09C7 \u0987\u099A\u09CD\u099B\u09BE\u09AE\u09A4\u09CB \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3` : "";
  const rejectReasons = [];
  if (v.remainingKgForMixedRule > 0) {
    rejectReasons.push(`\u0986\u09B0\u0993 ${formatNumberBn(v.remainingKgForMixedRule)} \u0995\u09C7\u099C\u09BF \u09AF\u09CB\u0997\u09CD\u09AF \u09AA\u09A3\u09CD\u09AF`);
  }
  if (v.mixedFreeAfterItemCount > 0 && v.remainingItemsForFreeRule > 0) {
    rejectReasons.push(`\u0986\u09B0\u0993 ${formatNumberBn(v.remainingItemsForFreeRule)}\u099F\u09BF \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09A3\u09CD\u09AF`);
  }
  return `

[\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09AF\u09BE\u099A\u09BE\u0987\u0995\u09C3\u09A4 \u0995\u09BE\u09B0\u09CD\u099F, \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u0993 MOQ \u09B9\u09BF\u09B8\u09BE\u09AC \u2014 \u09B9\u09C1\u09AC\u09B9\u09C1 \u098F\u0987 \u0985\u0999\u09CD\u0995 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09C1\u09A8, \u09A8\u09BF\u099C\u09C7 \u0997\u09A3\u09A8\u09BE \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE]:
${rows.join("\n")}
\u09AF\u09CB\u0997\u09CD\u09AF \u09AE\u09CB\u099F \u0993\u099C\u09A8: ${formatNumberBn(v.eligibleWeightKg)} \u0995\u09C7\u099C\u09BF | \u09B8\u09B0\u09BF\u09B7\u09BE\u09B0 \u09A4\u09C7\u09B2 (\u0986\u09B2\u09BE\u09A6\u09BE): ${formatNumberBn(v.oilLiters)} \u09B2\u09BF\u099F\u09BE\u09B0 | \u0986\u09B2\u09BE\u09A6\u09BE \u09AA\u09A3\u09CD\u09AF: ${v.productCount}\u099F\u09BF | \u09AA\u09A3\u09CD\u09AF \u09B8\u09BE\u09AC\u099F\u09CB\u099F\u09BE\u09B2: \u09F3${formatNumberBn(v.subtotal)}${deliveryInfo}${freeRuleNote} | MOQ \u09AB\u09B2\u09BE\u09AB\u09B2: ${v.accepted ? `\u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF (${v.reason})` : `\u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u0996\u09CD\u09AF\u09BE\u09A4 \u2014 ${rejectReasons.join(" \u0985\u09A5\u09AC\u09BE ")} \u09A6\u09B0\u0995\u09BE\u09B0`}`;
}

// server-ai-engine.ts
function getAiProvidersStatus() {
  return [
    {
      id: "gemini",
      label: "Google Gemini (\u09AA\u09CD\u09B0\u09A7\u09BE\u09A8)",
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: "gemini-3.5-flash-lite"
    },
    {
      id: "openrouter",
      label: "OpenRouter (\u09AB\u09CD\u09B0\u09BF/\u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA)",
      configured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      model: process.env.OPENROUTER_MODEL?.trim() || "google/gemini-2.0-flash-lite-001"
    },
    {
      id: "groq",
      label: "Groq Llama (\u0985\u09A4\u09BF \u09A6\u09CD\u09B0\u09C1\u09A4)",
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile"
    },
    {
      id: "openai",
      label: "OpenAI GPT",
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini"
    },
    {
      id: "deepseek",
      label: "DeepSeek",
      configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      model: process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat"
    }
  ];
}
function bnDigitsToAscii(input) {
  const map = {
    "\u09E6": "0",
    "\u09E7": "1",
    "\u09E8": "2",
    "\u09E9": "3",
    "\u09EA": "4",
    "\u09EB": "5",
    "\u09EC": "6",
    "\u09ED": "7",
    "\u09EE": "8",
    "\u09EF": "9"
  };
  return input.replace(/[০-৯]/g, (d) => map[d] || d);
}
function detectCancelRequest(text) {
  const lower = (text || "").toLowerCase();
  return /(ক্যানসেল|ক্যান্সেল|বাতিল|নিব\s*না|নেব\s*না|লাগবে\s*না|চাই\s*না|বাদ\s*দিন|বাদ\s*দেন|অর্ডার.*বন্ধ|cancel\s*(order|it|please|koren|kore)?|don'?t\s*want|no\s*need|nibona|nebona|lagbe\s*na|bad\s*den|chai\s*na)/i.test(
    lower
  );
}
var PRODUCT_SYNONYM_GROUPS = [
  ["\u0998\u09BF", "ghi", "ghe", "ghee", "gee", "gawa"],
  ["\u099B\u09BE\u09A4\u09C1", "chhatu", "chatu", "chattu", "satu", "sattu", "jober"],
  ["\u09AE\u09A7\u09C1", "modhu", "modu", "madhu", "honey", "hony"],
  ["\u0997\u09C1\u09A1\u09BC", "\u0997\u09C1\u09DC", "gur", "goor", "jaggery"],
  ["\u0996\u09C7\u099C\u09C1\u09B0", "khejur", "khajur", "date", "dates"],
  ["\u09B8\u09B0\u09BF\u09B7\u09BE", "\u09B8\u09B0\u09BF\u09B7\u09BE\u09B0", "shorisha", "sorisha", "mustard"],
  ["\u09A4\u09C7\u09B2", "tel", "oil"],
  ["\u09B9\u09B2\u09C1\u09A6", "holud", "turmeric"],
  ["\u09AE\u09B0\u09BF\u099A", "morich", "chili", "chilli"],
  ["\u099C\u09BF\u09B0\u09BE", "jira", "jeera", "cumin"],
  ["\u09A7\u09A8\u09BF\u09AF\u09BC\u09BE", "\u09A7\u09A8\u09BF\u09DF\u09BE", "dhonia", "dhaniya", "coriander"],
  ["\u0995\u09BE\u09B2\u09CB\u099C\u09BF\u09B0\u09BE", "kalojira", "kalonji", "black seed"],
  ["\u09B0\u09B8\u09C1\u09A8", "rosun", "roshun", "garlic"],
  ["\u0986\u09AE", "aam", "mango"],
  ["\u099A\u09BE", "cha", "tea"],
  ["\u0995\u09AB\u09BF", "coffee", "kofi"],
  ["\u099A\u09BF\u09A8\u09BF", "chini", "sugar"],
  ["\u09B2\u09AC\u09A3", "lobon", "salt"],
  ["\u099A\u09BE\u09B2", "chal", "rice"],
  ["\u09A1\u09BE\u09B2", "dal", "lentil"],
  ["\u0986\u099F\u09BE", "ata", "atta", "flour"],
  ["\u09AE\u09AF\u09BC\u09A6\u09BE", "\u09AE\u09DF\u09A6\u09BE", "moyda"],
  ["\u09AC\u09BE\u09A6\u09BE\u09AE", "badam", "almond", "nut", "nuts"],
  ["\u0995\u09BF\u09B6\u09AE\u09BF\u09B6", "\u0995\u09BF\u09B8\u09AE\u09BF\u09B8", "kismis", "kishmish", "raisin"],
  ["\u09A8\u09BE\u09B0\u09BF\u0995\u09C7\u09B2", "\u09A8\u09BE\u09B0\u0995\u09C7\u09B2", "narikel", "narkel", "coconut"],
  ["\u09B8\u09C7\u09AE\u09BE\u0987", "semai"],
  ["\u09B8\u09BE\u09AC\u09BE\u09A8", "saban", "soap"],
  ["\u09B6\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C1", "shampoo"],
  ["\u0995\u09CD\u09B0\u09BF\u09AE", "cream"],
  ["\u09B9\u09C1\u09A1\u09BF", "hoodie", "hudi"],
  ["\u099F\u09BF\u09B6\u09BE\u09B0\u09CD\u099F", "\u099F\u09BF-\u09B6\u09BE\u09B0\u09CD\u099F", "tshirt", "t-shirt", "tee"],
  ["\u09AA\u09BE\u099E\u09CD\u099C\u09BE\u09AC\u09BF", "panjabi", "punjabi"],
  ["\u09B6\u09BE\u09A1\u09BC\u09BF", "\u09B6\u09BE\u09DC\u09BF", "saree", "shari"],
  ["\u0998\u09A1\u09BC\u09BF", "\u0998\u09DC\u09BF", "ghori", "watch", "smartwatch"],
  ["\u09B9\u09C7\u09A1\u09AB\u09CB\u09A8", "headphone", "earbud", "earbuds", "airpod", "airpods"],
  ["\u09AA\u09BE\u0993\u09AF\u09BC\u09BE\u09B0", "powerbank", "power bank"],
  ["\u09AC\u09CD\u09AF\u09BE\u0997", "bag"],
  ["\u099C\u09C1\u09A4\u09BE", "juta", "shoe", "shoes"]
];
var PRODUCT_GENERIC_WORDS = /* @__PURE__ */ new Set([
  "pro",
  "lite",
  "new",
  "and",
  "for",
  "the",
  "pure",
  "organic",
  "special",
  "original",
  "premium",
  "combo",
  "pack",
  "best",
  "fresh",
  "real",
  "natural",
  "gm",
  "g",
  "kg",
  "ml",
  "l",
  "ltr",
  "liter",
  "pc",
  "pcs",
  "size",
  "\u098F\u09B0",
  "\u0993",
  "\u09AC\u09BE",
  "\u0995\u09C7\u099C\u09BF",
  "\u0997\u09CD\u09B0\u09BE\u09AE",
  "\u09AA\u09BF\u09B8",
  "\u09B2\u09BF\u099F\u09BE\u09B0",
  "\u09AE\u09BF\u09B2\u09BF",
  "\u0996\u09BE\u0981\u099F\u09BF",
  "\u0996\u09BE\u099F\u09BF",
  "\u0985\u09B0\u0997\u09BE\u09A8\u09BF\u0995",
  "\u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995",
  "\u09B8\u09CD\u09AA\u09C7\u09B6\u09BE\u09B2",
  "\u09A6\u09C7\u09B6\u09BF",
  "\u09AA\u09CD\u09B0\u09BE\u0995\u09C3\u09A4\u09BF\u0995",
  "\u09A8\u09A4\u09C1\u09A8",
  "\u09AD\u09BE\u09B2\u09CB",
  "\u0986\u09B8\u09B2",
  "\u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09AF\u09BC\u09BE\u09AE",
  "\u09AA\u09CD\u09B0\u09BF\u09AE\u09BF\u09DF\u09BE\u09AE",
  "\u09AA\u09BF\u0993\u09B0",
  "\u0995\u09AE\u09CD\u09AC\u09CB",
  "\u09AA\u09CD\u09AF\u09BE\u0995",
  "\u09A6\u09BE\u09AE",
  "\u0995\u09A4",
  "price",
  "dam",
  "koto"
]);
var WEAK_SYNONYM_INDICES = /* @__PURE__ */ new Set([
  PRODUCT_SYNONYM_GROUPS.findIndex((g) => g.includes("\u09A4\u09C7\u09B2") && g.includes("oil"))
]);
function normalizeSizeTokens(input) {
  const ascii = bnDigitsToAscii(input || "").toLowerCase();
  const out = /* @__PURE__ */ new Set();
  const re = /(\d+(?:\.\d+)?)\s*(kg|কেজি|k\.?g\.?|gm|g|গ্রাম|gram|ml|মিলি|liter|ltr|লিটার|l|pcs|pc|পিস)/gi;
  let m;
  while ((m = re.exec(ascii)) !== null) {
    const num = m[1];
    const u = m[2];
    if (/^(kg|কেজি|k\.?g\.?)$/.test(u)) out.add(`${num}kg`);
    else if (/^(gm|g|গ্রাম|gram)$/.test(u)) out.add(`${num}g`);
    else if (/^(ml|মিলি)$/.test(u)) out.add(`${num}ml`);
    else if (/^(liter|ltr|লিটার|l)$/.test(u)) out.add(`${num}l`);
    else if (/^(pcs|pc|পিস)$/.test(u)) out.add(`${num}pcs`);
  }
  return Array.from(out);
}
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function tokenInText(textLower, token) {
  const t = token.trim().toLowerCase();
  if (!t) return false;
  if (/^[a-z0-9\s-]+$/.test(t)) {
    const pat = new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}([^a-z0-9]|$)`, "i");
    return pat.test(textLower);
  }
  const charLen = Array.from(t).length;
  if (charLen <= 3 && !t.includes(" ")) {
    const exactOrSuffix = new RegExp(
      `(^|[^\\u0980-\\u09FF])${escapeRegExp(t)}(?:\u09C7\u09B0|\u098F\u09B0|\u099F\u09BE|\u099F\u09BF|\u0997\u09C1\u09B2\u09CB|\u0997\u09C1\u09B2\u09BE|\u09B0)?($|[^\\u0980-\\u09FF])`,
      "u"
    );
    if (charLen <= 2) {
      const strict = new RegExp(
        `(^|[^\\u0980-\\u09FF])${escapeRegExp(t)}(?:\u099F\u09BE|\u099F\u09BF|\u09AF\u09BC\u09C7\u09B0|\u09DF\u09C7\u09B0)?($|[^\\u0980-\\u09FF])`,
        "u"
      );
      return strict.test(textLower);
    }
    return exactOrSuffix.test(textLower);
  }
  return textLower.includes(t);
}
function getSynonymGroupsForText(textLower) {
  const hits = [];
  for (let i = 0; i < PRODUCT_SYNONYM_GROUPS.length; i++) {
    if (PRODUCT_SYNONYM_GROUPS[i].some((term) => tokenInText(textLower, term))) {
      hits.push(i);
    }
  }
  return hits;
}
function scoreProductAgainstText(rawLower, queryGroups, querySizes, p) {
  let score = 0;
  const pNameLower = (p.name || "").toLowerCase().trim();
  const pSkuLower = (p.sku || "").toLowerCase().trim();
  const pMetaLower = `${pNameLower} ${(p.variants || "").toLowerCase()}`;
  if (pSkuLower && pSkuLower.length >= 2 && tokenInText(rawLower, pSkuLower)) {
    score += 14;
  }
  if (pNameLower && pNameLower.length >= 2 && tokenInText(rawLower, pNameLower)) {
    score += 14;
  }
  const words = pNameLower.split(/[\s\-_|/,()]+/).filter((w) => w.length >= 2 && !PRODUCT_GENERIC_WORDS.has(w) && !/^\d+$/.test(w));
  for (const w of words) {
    if (tokenInText(rawLower, w)) {
      score += w.length >= 3 ? 5 : 3;
    }
  }
  const productGroups = getSynonymGroupsForText(pMetaLower);
  for (const gIdx of productGroups) {
    if (queryGroups.has(gIdx)) {
      score += WEAK_SYNONYM_INDICES.has(gIdx) ? 2 : 7;
    }
  }
  if (querySizes.size > 0) {
    const pSizes = normalizeSizeTokens(pMetaLower);
    const hasExactSize = pSizes.some((sz) => querySizes.has(sz));
    if (hasExactSize && score > 0) {
      score += 6;
    }
  }
  return score;
}
function findAllMatchingProducts(text, products, minScore = 5) {
  const rawLower = bnDigitsToAscii(text || "").toLowerCase().trim();
  if (!rawLower || products.length === 0) return [];
  const queryGroups = new Set(getSynonymGroupsForText(rawLower));
  const querySizes = new Set(normalizeSizeTokens(rawLower));
  const scored = products.map((product) => ({
    product,
    score: scoreProductAgainstText(rawLower, queryGroups, querySizes, product)
  })).filter((x) => x.score >= minScore).sort((a, b) => b.score - a.score);
  return scored;
}
function findBestMatchingProduct(text, products, minScore = 5) {
  const matches = findAllMatchingProducts(text, products, minScore);
  return matches.length > 0 ? matches[0] : null;
}
function isExplicitAddToExistingOrder(text) {
  const lower = (text || "").toLowerCase();
  return /(এই\s*অর্ডারের?\s*সাথে|আগের\s*অর্ডারের?\s*সাথে|ওই\s*অর্ডারের?\s*সাথে|অর্ডারের?\s*সাথে|আগেরটার?\s*সাথে|এটার?\s*সাথে|এর\s*সাথে|একসাথে\s*(পাঠ|দেন|দিন|করে)|একই\s*অর্ডারে|একই\s*পার্সেলে|সাথে\s*(আরও|আরো|ওটা|এটা|এইটা|অ্যাড|এড|যোগ)|ওটা\s*সহ|এটা\s*সহ|এড\s*করে\s*(দেন|দিন)|অ্যাড\s*করে\s*(দেন|দিন)|যুক্ত\s*করে\s*(দেন|দিন)|ei\s*order\s*(er)?\s*sathe|ager\s*order\s*(er)?\s*sathe|oi\s*order\s*(er)?\s*sathe|order\s*(er)?\s*sathe|agertar?\s*sathe|etar?\s*sathe|er\s*sathe|sathe\s*(aro|aaro|add)|ek\s*sathe|eksathe|same\s*(order|parcel)|add\s*(to|with)\s*(my|this|previous|last)?\s*order|add\s*kore\s*(den|din)|add\s*koren|merge\s*order)/i.test(
    lower
  );
}
function isReuseSavedAddressIntent(text) {
  const lower = (text || "").toLowerCase();
  return /(আমার\s*(আগের\s*)?(ঠিকানায়|ঠিকানায়|ঠিকানাতে|নম্বরে|নাম্বারে|অ্যাড্রেসে)|আগের\s*(ঠিকানায়|ঠিকানায়|ঠিকানাতে|নম্বরে|নাম্বারে)|সেম\s*(ঠিকানায়|ঠিকানায়|অ্যাড্রেসে|নম্বরে)|একই\s*(ঠিকানায়|ঠিকানায়|অ্যাড্রেসে)|ওই\s*(ঠিকানায়|ঠিকানায়|ঠিকানাতে)|amar\s*(ager\s*)?(thikanay|thikanate|thikana\s*te|address\s*e|number\s*e)|ager\s*(thikanay|thikanate|thikana|address|number)|same\s*(address|thikana|number)|oi\s*(thikanay|thikanate)|ei\s*(thikanay|thikanate)|previous\s*address)/i.test(
    lower
  );
}
function isWrongProductComplaint(text) {
  const lower = (text || "").toLowerCase();
  return /(আমি\s*তো|আমার\s*তো|ami\s*to|amar\s*to).{1,45}(চাচ্ছি|চাইছি|চাইলাম|চেয়েছি|চেয়েছি|বলেছি|বলেছিলাম|অর্ডার\s*(দি|কর)|chacchi|chaichi|chaisi|chailam|bolsi|bolchilam|lagbe|lagto)/i.test(
    lower
  ) || /(তুমি\s*তো|আপনি\s*তো|আপনারা\s*তো|tumi\s*to|apni\s*to|apnara\s*to).{1,35}(দিলে|দিলেন|দিছ|দিয়েছ|দিয়েছ|করে\s*দি|বসিয়ে|বসিয়ে|পাঠালে|dile|dilen|diso|diyecho|korso|kore\s*dile)/i.test(
    lower
  ) || /(ভুল\s*(পণ্য|প্রোডাক্ট|অর্ডার|আইটেম|জিনিস|হয়েছে|হয়েছে|করেছ|করেছেন)|wrong\s*(product|item|order)|vul\s*(hoyeche|product|order|korso|korchen))/i.test(
    lower
  );
}
function findRequestedProductInComplaint(text, products) {
  const raw = (text || "").trim();
  const wantedClause = raw.match(
    /(?:আমি\s*তো|আমার\s*তো|ami\s*to|amar\s*to)\s+(.{1,40}?)(?:\s+(?:চাচ্ছি|চাইছি|চাইলাম|চেয়েছি|চেয়েছি|বলেছি|বলেছিলাম|অর্ডার|chacchi|chaichi|chaisi|chailam|bolsi|bolchilam|lagbe|lagto)|$|[,।])/i
  );
  if (wantedClause?.[1]) {
    const found = findBestMatchingProduct(wantedClause[1], products, 4);
    if (found) return found.product;
  }
  return null;
}
function extractRequestedQuantity(text) {
  const cleaned = bnDigitsToAscii(stripBdPhonesFromText(text || "")).toLowerCase().replace(/ord[-\s]?\d+/gi, " ");
  const unitMatch = cleaned.match(
    /(\d{1,2})\s*(?:কেজি|kg|k\.?g\.?|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জার|jar|জোড়া|জোড়া|pair|ডজন|প্যাক|pack|লিটার|liter|ltr)/i
  );
  if (unitMatch) {
    const qty = Number(unitMatch[1]);
    if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
  }
  return null;
}
function isNewOrderActionPhrase(text) {
  const lower = (text || "").toLowerCase();
  return /(দাও|দেন|দিন|পাঠান|পাঠিয়ে\s*(দেন|দিন)|পাঠিয়ে\s*(দেন|দিন)|নিব|নেব|নিতে\s*চাই|অর্ডার\s*(করব|করতে|দেন|দিন|কনফার্ম)|daw|dao|den|din|pathan|pathao|pathiye\s*(den|din)|nibo|nebo|lagbe|order\s*(dao|daw|den|din|korbo|confirm))/i.test(
    lower
  );
}
function orderContainsProduct(order, product, productNameHint) {
  const items = Array.isArray(order.items) && order.items.length > 0 ? order.items : [
    {
      productId: order.productId,
      productName: order.productName,
      quantity: order.quantity,
      unitPrice: order.unitPrice
    }
  ];
  for (const it of items) {
    if (product && it.productId && it.productId === product.id) return true;
    const itemNameLower = (it.productName || "").toLowerCase().trim();
    const targetNameLower = (product?.name || productNameHint || "").toLowerCase().trim();
    if (!targetNameLower) continue;
    if (itemNameLower && (itemNameLower === targetNameLower || itemNameLower.includes(targetNameLower) || targetNameLower.includes(itemNameLower))) {
      return true;
    }
    const itemGroups = getSynonymGroupsForText(itemNameLower);
    const targetGroups = getSynonymGroupsForText(targetNameLower);
    if (itemGroups.length > 0 && targetGroups.some((g) => itemGroups.includes(g))) {
      return true;
    }
  }
  return false;
}
function detectQuantityChange(text) {
  if (isWrongProductComplaint(text) || isExplicitAddToExistingOrder(text)) {
    return null;
  }
  const ascii = bnDigitsToAscii(stripBdPhonesFromText(text || "")).toLowerCase().replace(/ord[-\s]?\d+/gi, " ");
  const replaceMatch = ascii.match(
    /(?:না|na|নয়|নয়|noy|বদলে|bodole|পরিবর্তে|instead|change\s*(?:to|kore)?|update\s*(?:to|kore)?|make\s*it)\s*[^\d]{0,12}(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|জোড়া|pair|ডজন)?/i
  );
  if (replaceMatch) {
    const qty = Number(replaceMatch[1]);
    if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
  }
  if (/(চেঞ্জ|বদল|আপডেট|পরিবর্তন|করে\s*দেন|করে\s*দিন|change|update|modify|edit|kore\s*den|kore\s*din)/i.test(ascii)) {
    const qtyMatch = ascii.match(
      /(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|জোড়া|pair)/i
    );
    if (qtyMatch) {
      const qty = Number(qtyMatch[1]);
      if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
    }
  }
  return null;
}
function formatCatalogItemBlock(p, idx) {
  const spec = parseProductMoqSpec(p);
  const prefix = typeof idx === "number" ? `${idx + 1}. ` : "";
  const outTag = p.inStock && p.stock > 0 ? "" : " (\u098F\u0996\u09A8 \u09B8\u09CD\u099F\u0995 \u09A8\u09C7\u0987)";
  const freeTag = spec.freeDelivery ? " \xB7 \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "";
  const priceText = spec.pricingMode === "package" && spec.isMoqManaged ? `${spec.packageLabel} \u09F3${formatNumberBn(spec.packagePrice)}` : `\u09F3${formatNumberBn(spec.unitPrice)}/${spec.unitLabelBn}`;
  const varPart = spec.variations.length > 0 ? ` (${spec.variations.map((v) => v.price ? `${v.label} \u09F3${formatNumberBn(v.price)}` : v.label).join(", ")})` : "";
  return `${prefix}${p.name} \u2014 ${priceText}${varPart}${freeTag}${outTag}`;
}
function buildCatalogDeliveryHint(list) {
  const flags = list.map((p) => parseProductMoqSpec(p).freeDelivery);
  const hasFree = flags.some(Boolean);
  const hasPaid = flags.some((f) => !f);
  if (hasFree && !hasPaid) {
    return "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF\u0964";
  }
  if (hasFree && hasPaid) {
    return "\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09A3\u09CD\u09AF\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF\u0964 \u09AC\u09BE\u0995\u09BF \u09AA\u09A3\u09CD\u09AF\u09C7 \u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u2014\u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964";
  }
  return "\u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964";
}
function formatSpacedCatalogReply(products, _settings) {
  if (products.length === 0) {
    return "\u098F\u0996\u09A8 \u0995\u09CB\u09A8\u09CB \u09AA\u09A3\u09CD\u09AF \u09AF\u09C1\u0995\u09CD\u09A4 \u09A8\u09C7\u0987\u0964";
  }
  const shown = products.slice(0, 30);
  const items = shown.map((p, idx) => formatCatalogItemBlock(p, idx));
  return [
    "\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09AA\u09A3\u09CD\u09AF \u0993 \u09A6\u09BE\u09AE:",
    "",
    items.join("\n"),
    "",
    `${buildCatalogDeliveryHint(shown)} \u0995\u09CB\u09A8\u099F\u09BE \u09B2\u09BE\u0997\u09AC\u09C7 \u099C\u09BE\u09A8\u09BE\u09B2\u09C7\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09C7 \u09A6\u09BF\u099A\u09CD\u099B\u09BF\u0964`
  ].join("\n");
}
function formatSingleProductReply(p, _settings) {
  const spec = parseProductMoqSpec(p);
  if (!p.inStock || p.stock <= 0) {
    return `\u09A6\u09C1\u0983\u0996\u09BF\u09A4 \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${p.name} \u098F\u0996\u09A8 \u09B6\u09C7\u09B7 \u09B9\u09AF\u09BC\u09C7 \u0997\u09C7\u099B\u09C7\u0964 \u098F\u09B2\u09C7\u0987 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u09CB\u0964`;
  }
  const deliveryPart = spec.freeDelivery ? "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF\u0964" : "\u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964";
  if (spec.variations.length > 0) {
    const varLines = spec.variations.map(
      (v) => v.price ? `\u2022 ${v.label} \u2014 \u09F3${formatNumberBn(v.price)}` : `\u2022 ${v.label}`
    );
    return [
      `\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${p.name}-\u098F\u09B0 \u098F\u0987 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u0997\u09C1\u09B2\u09CB \u0986\u099B\u09C7:`,
      ...varLines,
      deliveryPart,
      "\u0995\u09CB\u09A8\u099F\u09BE \u09A8\u09C7\u09AC\u09C7\u09A8, \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3, \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u0986\u09B0 \u09AB\u09CB\u09A8 \u09A8\u09BE\u09AE\u09CD\u09AC\u09BE\u09B0\u099F\u09BE \u099C\u09BE\u09A8\u09BE\u09B2\u09C7\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09C7 \u09A6\u09BF\u099A\u09CD\u099B\u09BF\u0964"
    ].join("\n");
  }
  const pricePart = spec.pricingMode === "package" && spec.isMoqManaged ? spec.packageQty === 1 ? `\u09AA\u09CD\u09B0\u09A4\u09BF ${spec.unitLabelBn} \u09F3${formatNumberBn(spec.unitPrice)}` : `${spec.packageLabel} \u09F3${formatNumberBn(spec.packagePrice)} (\u09AA\u09CD\u09B0\u09A4\u09BF ${spec.unitLabelBn} \u09F3${formatNumberBn(spec.unitPrice)})` : `\u09AA\u09CD\u09B0\u09A4\u09BF ${spec.unitLabelBn} \u09F3${formatNumberBn(spec.unitPrice)}`;
  return [
    `\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${p.name} ${pricePart}\u0964 ${deliveryPart}`,
    "\u09A8\u09BF\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3, \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u0986\u09B0 \u09AB\u09CB\u09A8 \u09A8\u09BE\u09AE\u09CD\u09AC\u09BE\u09B0\u099F\u09BE \u09A6\u09BF\u09A8\u0964"
  ].join("\n");
}
function formatMultiProductReply(list, settings) {
  if (list.length === 1) return formatSingleProductReply(list[0], settings);
  const shown = list.slice(0, 6);
  const items = shown.map((p, idx) => formatCatalogItemBlock(p, idx));
  return [
    "\u099C\u09BF \u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u098F\u0987 \u0986\u0987\u099F\u09C7\u09AE\u0997\u09C1\u09B2\u09CB \u0986\u099B\u09C7:",
    "",
    items.join("\n"),
    "",
    `${buildCatalogDeliveryHint(shown)} \u0995\u09CB\u09A8\u099F\u09BE \u09A8\u09C7\u09AC\u09C7\u09A8 \u099C\u09BE\u09A8\u09BE\u09AC\u09C7\u09A8\u0964`
  ].join("\n");
}
var ORDER_STATUS_BN = {
  pending: "\u09A8\u09A4\u09C1\u09A8 / \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 (\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09C7\u09B0 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE\u09AF\u09BC)",
  confirmed: "\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1",
  shipped: "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 / \u09AA\u09A5\u09C7 \u0986\u099B\u09C7",
  delivered: "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09CD\u09A1",
  cancelled: "\u09AC\u09BE\u09A4\u09BF\u09B2"
};
function isDeliveryChargeQuestion(raw) {
  const lower = (raw || "").toLowerCase().trim();
  if (!lower) return false;
  return /(ডেলিভারি|ডেলিভারী|ডিলেভারি|ডেলিবারি|শিপিং|কুরিয়ার\s*চার্জ|delivery|shipping)\s*(চার্জ|ফি|খরচ|কত|টাকা|হবে|লাগবে|লাগে|সময়|সময়|চার্জে|ফ্রি|charge|fee|cost|koto|taka|time|free)?/i.test(
    lower
  ) || /(কত\s*(টাকা\s*)?(ডেলিভারি|শিপিং)|ঢাকার\s*(ভেতরে|ভিতরে|বাইরে)|inside\s*dhaka|outside\s*dhaka|কবে\s*পাব)/i.test(
    lower
  );
}
function resolveContextProductFromHistory(currentMessage, history, products) {
  if (products.length === 0) return null;
  const directHit = findBestMatchingProduct(currentMessage, products, 5);
  if (directHit) return directHit.product;
  if (!Array.isArray(history) || history.length === 0) return null;
  const recent = history.slice(-8).reverse();
  for (const turn of recent) {
    if (turn.role !== "customer") continue;
    if (isDeliveryChargeQuestion(turn.text) && findBestMatchingProduct(turn.text, products, 7) === null) {
      continue;
    }
    const hit = findBestMatchingProduct(turn.text, products, 5);
    if (hit) return hit.product;
  }
  for (const turn of recent) {
    if (turn.role !== "assistant") continue;
    const hit = findAllMatchingProducts(turn.text, products, 10);
    if (hit.length === 1 || hit.length >= 2 && hit[0].score >= hit[1].score + 4) {
      return hit[0].product;
    }
  }
  return null;
}
function tryLocalZeroTokenReply(params) {
  const { message, products, settings, customerOrders, alreadyGreeted, history } = params;
  if (settings.zeroTokenEnabled === false) return null;
  const raw = (message || "").trim();
  if (!raw || raw.length > 260) return null;
  const lower = raw.toLowerCase();
  if (extractBdPhoneFromText(raw).length >= 10) return null;
  if (detectCancelRequest(raw)) return null;
  if (detectQuantityChange(raw) !== null) return null;
  if (isWrongProductComplaint(raw)) return null;
  if (isExplicitAddToExistingOrder(raw)) return null;
  if (isReuseSavedAddressIntent(raw)) return null;
  if (/(কমান|ডিসকাউন্ট|discount|দামাদামি|দরদাম|হোলসেল|পাইকারি|wholesale|paikari|bulk|কম\s*দাম|kom\s*dam|last\s*price)/i.test(lower)) {
    return null;
  }
  if (/(অর্ডার\s*(করব|করতে|কনফার্ম|নিব)|order\s*(confirm|korbo|korte)|ঠিকানা|thikana|address)/i.test(lower)) {
    return null;
  }
  if (tryMoqPolicyFaqReply(raw, products)) return null;
  if (detectProductAmbiguity(raw, products)) return null;
  if (extractOrderItemsFromText(raw, products).length > 0) return null;
  const rules = Array.isArray(settings.quickReplies) ? settings.quickReplies : [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.keywords?.trim() || !rule.reply?.trim()) continue;
    const tokens = rule.keywords.split(",").map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2);
    if (tokens.some((t) => lower.includes(t))) {
      return {
        reply: rule.reply.trim(),
        matchedProductId: null,
        matchedProductName: null,
        intent: "\u0985\u099F\u09CB FAQ (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
      };
    }
  }
  const orderCodeMatch = raw.match(/ORD-\d+/i);
  if (orderCodeMatch || /(আমার\s*অর্ডার|অর্ডারের?\s*(অবস্থা|স্ট্যাটাস|আপডেট)|কোথায়\s*আছে|ট্র্যাকিং|tracking|kobe\s*pabo|amar\s*order)/i.test(
    lower
  )) {
    const target = orderCodeMatch ? customerOrders.find((o) => o.orderCode.toUpperCase() === orderCodeMatch[0].toUpperCase()) : customerOrders[0];
    if (target) {
      const itemsText = Array.isArray(target.items) && target.items.length > 0 ? target.items.map((it) => `${it.productName} \xD7 ${it.quantity}`).join(", ") : `${target.productName} \xD7 ${target.quantity}`;
      const lines = [
        `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09A4\u09A5\u09CD\u09AF:`,
        "",
        `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u0982: ${target.orderCode}`,
        `\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ${ORDER_STATUS_BN[target.status]}`,
        `\u09AA\u09A3\u09CD\u09AF: ${itemsText}`,
        `\u09AE\u09CB\u099F \u09AC\u09BF\u09B2: \u09F3${target.totalAmount}`,
        target.courierName ? `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0: ${target.courierName}` : "",
        target.trackingCode ? `CN / \u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u0995\u09CB\u09A1: ${target.trackingCode}` : "",
        target.courierStatus ? `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0986\u09AA\u09A1\u09C7\u099F: ${target.courierStatus}` : ""
      ].filter((l, i, arr) => l === "" ? i > 0 && arr[i - 1] !== "" : true);
      return {
        reply: lines.join("\n"),
        matchedProductId: target.productId,
        matchedProductName: target.productName,
        intent: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
      };
    }
  }
  if (/^(hi+|hello+|hey+|hlw|assalamu?\s*alaikum|salam|আসসালামু\s*আলাইকুম|সালাম|হ্যালো|হাই|হেলো|কেমন\s*আছেন)[!.,?\s।]*$/i.test(
    raw
  )) {
    if (alreadyGreeted) {
      return {
        reply: "\u099C\u09BF, \u09AC\u09B2\u09C1\u09A8 \u2014 \u0995\u09CB\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09AE\u09CD\u09AA\u09B0\u09CD\u0995\u09C7 \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u09A8 \u09AC\u09BE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09AC\u09C7\u09A8?",
        matchedProductId: null,
        matchedProductName: null,
        intent: "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8 (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
      };
    }
    const isSalam = /(salam|salaam|আসসালামু|সালাম)/i.test(raw);
    return {
      reply: isSalam ? "\u0993\u09AF\u09BC\u09BE\u09B2\u09BE\u0987\u0995\u09C1\u09AE \u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE! \u0995\u09CB\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A6\u09BE\u09AE \u09AC\u09BE \u09A4\u09A5\u09CD\u09AF \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u09A8?" : `\u09B9\u09CD\u09AF\u09BE\u09B2\u09CB! ${settings.shopName}-\u098F \u0995\u09CB\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09AE\u09CD\u09AA\u09B0\u09CD\u0995\u09C7 \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u09A8?`,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u0985\u09AD\u09BF\u09AC\u09BE\u09A6\u09A8 (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  if (/(সব\s*প্রোডাক্ট|প্রোডাক্ট\s*লিস্ট|লিস্ট\s*দেন|দামের?\s*তালিকা|ক্যাটালগ|কি\s*কি\s*আছে|কি\s*কি\s*পণ্য|price\s*list|catalog|all\s*products?|list\s*den|ki\s*ki\s*ache)/i.test(
    lower
  )) {
    return {
      reply: formatSpacedCatalogReply(products, settings),
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B2\u09BF\u09B8\u09CD\u099F (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  const isDeliveryAsk = isDeliveryChargeQuestion(raw);
  const alsoAsksProductPrice = /(দাম|প্রাইস|price|dam)/i.test(lower);
  if (isDeliveryAsk && !alsoAsksProductPrice) {
    const contextProduct = resolveContextProductFromHistory(raw, history, products);
    const contextSpec = contextProduct ? parseProductMoqSpec(contextProduct) : null;
    const isSpecificAreaAsk = /(গাজীপুর|সাভার|কেরানীগঞ্জ|নারায়ণগঞ্জ|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|সাব|অগ্রিম|advance|শুক্রবার|রিটার্ন|চেক)/i.test(
      lower
    );
    const templates = extractDeliveryReplyTemplates(settings.knowledgeParagraph);
    const freePara = extractDeliveryPolicyParagraph(settings.knowledgeParagraph);
    if (isSpecificAreaAsk && freePara && !contextSpec?.freeDelivery) {
      return null;
    }
    const chargePair = contextProduct && contextSpec ? computeDeliveryChargePair({
      items: [
        {
          productId: contextProduct.id,
          productName: contextProduct.name,
          quantity: Math.max(1, contextSpec.packageQty || contextSpec.moqQty || 1),
          unitPrice: contextSpec.unitPrice
        }
      ],
      products,
      settings
    }) : null;
    const isFreeForContext = Boolean(contextSpec?.freeDelivery || chargePair?.isFree);
    const insideCharge = chargePair ? chargePair.inside.charge : settings.deliveryInsideDhaka;
    const outsideCharge = chargePair ? chargePair.outside.charge : settings.deliveryOutsideDhaka;
    const timeStr = (settings.deliveryTime || "").trim() || "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u098F\u09AC\u0982 \u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7 \u09E8\u2013\u09E9 \u0995\u09BE\u09B0\u09CD\u09AF\u09A6\u09BF\u09AC\u09B8";
    let reply;
    if (isFreeForContext && contextProduct) {
      if (templates.freeProductReply) {
        reply = renderDeliveryReplyTemplate(templates.freeProductReply, {
          productName: contextProduct.name,
          insideCharge: 0,
          outsideCharge: 0,
          deliveryTime: timeStr,
          isFree: true
        });
      } else {
        reply = `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${contextProduct.name}-\u098F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AB\u09CD\u09B0\u09BF! \u09B8\u09AE\u09AF\u09BC \u09B2\u09BE\u0997\u09C7 ${timeStr}\u0964`;
      }
    } else if (templates.standardReply) {
      reply = renderDeliveryReplyTemplate(templates.standardReply, {
        productName: contextProduct?.name || null,
        insideCharge,
        outsideCharge,
        deliveryTime: timeStr,
        isFree: false
      });
    } else if (freePara && freePara.length <= 260) {
      reply = contextProduct ? `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${contextProduct.name} \u098F\u09B0 \u099C\u09A8\u09CD\u09AF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A4\u09A5\u09CD\u09AF:
${freePara}` : freePara;
    } else {
      const summary = formatDeliveryPolicySummaryBn(settings);
      reply = contextProduct ? `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, ${contextProduct.name}-\u098F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C: ${summary}\u0964 \u09B8\u09AE\u09AF\u09BC \u09B2\u09BE\u0997\u09C7 ${timeStr}\u0964` : `\u09AD\u09BE\u0987\u09AF\u09BC\u09BE, \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF ${summary}\u0964 \u09B8\u09AE\u09AF\u09BC \u09B2\u09BE\u0997\u09C7 ${timeStr}\u0964`;
    }
    return {
      reply,
      matchedProductId: contextProduct ? contextProduct.id : null,
      matchedProductName: contextProduct ? contextProduct.name : null,
      intent: contextProduct ? `\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A4\u09A5\u09CD\u09AF \u2014 ${contextProduct.name} (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)` : "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A4\u09A5\u09CD\u09AF (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  const isPriceOrStockQuery = /(দাম|প্রাইস|কত|price|dam|koto|স্টক|আছে|stock|ache|available|বিস্তারিত|ডিটেইল|details)/i.test(
    lower
  );
  if (isPriceOrStockQuery && products.length > 0) {
    const matches = findAllMatchingProducts(lower, products, 5);
    if (matches.length > 0) {
      const topScore = matches[0].score;
      const closeMatches = matches.filter((m) => m.score >= Math.max(5, topScore - 1)).map((m) => m.product);
      const isPluralAsk = /(কোনগুলো|কোন\s*কোন|সব|ধরন|গুলো|list|all)/i.test(lower);
      const selected = !isPluralAsk && (matches.length === 1 || matches[0].score >= matches[1].score + 1) ? [matches[0].product] : closeMatches.slice(0, 4);
      return {
        reply: formatMultiProductReply(selected, settings),
        matchedProductId: selected.length === 1 ? selected[0].id : null,
        matchedProductName: selected.length === 1 ? selected[0].name : null,
        intent: "\u09A6\u09BE\u09AE \u0993 \u09B8\u09CD\u099F\u0995 (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
      };
    }
  }
  if (/(পেমেন্ট|বিকাশ|নগদ|ক্যাশ\s*অন|payment|bkash|nagad|cod|cash\s*on)/i.test(lower)) {
    return {
      reply: `\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09AA\u09A6\u09CD\u09A7\u09A4\u09BF: ${settings.paymentMethods}\u0964`,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09A4\u09A5\u09CD\u09AF (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  if (/(ফোন\s*নম্বর|নাম্বার\s*দেন|কল\s*করব|phone\s*number|contact\s*number|number\s*den)/i.test(lower)) {
    return {
      reply: `\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997\u09C7\u09B0 \u09A8\u09AE\u09CD\u09AC\u09B0: ${settings.orderPhone}\u0964`,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u09A4\u09A5\u09CD\u09AF (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  return null;
}
async function callOpenAiCompatibleProvider(params) {
  const { provider, systemInstruction, userMessage } = params;
  const config = {
    openrouter: {
      apiKey: process.env.OPENROUTER_API_KEY?.trim(),
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: process.env.OPENROUTER_MODEL?.trim() || "google/gemini-2.0-flash-lite-001"
    },
    groq: {
      apiKey: process.env.GROQ_API_KEY?.trim(),
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile"
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY?.trim(),
      endpoint: "https://api.openai.com/v1/chat/completions",
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini"
    },
    deepseek: {
      apiKey: process.env.DEEPSEEK_API_KEY?.trim(),
      endpoint: "https://api.deepseek.com/chat/completions",
      model: process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat"
    }
  };
  const target = config[provider];
  if (!target.apiKey) {
    throw new Error(`${provider} API key not configured`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18e3);
  try {
    const resp = await fetch(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${target.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: target.model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `${systemInstruction}

IMPORTANT: Return ONLY valid JSON with keys: reply (string), matchedProductId (string|null), matchedProductName (string|null), intent (string), escalationCategory ("none"|"discount"|"wholesale"|"both"|"cancel_request"), orderDraft ({action:"none"|"create"|"modify"|"add_item"|"cancel_request", shouldCreateOrder:boolean, targetOrderCode:string|null, customerName:string|null, phone:string|null, address:string|null, quantity:number|null, deliveryArea:"inside_dhaka"|"outside_dhaka"|"unknown", cancelReason:string|null}|null).`
          },
          { role: "user", content: userMessage }
        ]
      }),
      signal: controller.signal
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`${provider} HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
    }
    const data = await resp.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(`${provider} returned empty reply`);
    return content;
  } finally {
    clearTimeout(timer);
  }
}

// server-integrations.ts
function createDefaultExternalIntegrations() {
  return {
    couriers: {
      defaultCourier: "steadfast",
      autoTrackSync: true,
      steadfast: {
        enabled: false,
        baseUrl: "https://portal.packzy.com/api/v1",
        apiKey: "",
        secretKey: "",
        lastSyncAt: null,
        lastError: null
      },
      pathao: {
        enabled: false,
        baseUrl: "https://api-hermes.pathao.com",
        clientId: "",
        clientSecret: "",
        username: "",
        password: "",
        storeId: "",
        lastSyncAt: null,
        lastError: null
      },
      redx: {
        enabled: false,
        baseUrl: "https://openapi.redx.com.bd/v1.0.0-beta",
        apiToken: "",
        storeId: "",
        lastSyncAt: null,
        lastError: null
      }
    },
    telegram: {
      enabled: false,
      botToken: "",
      chatId: "",
      notifyOnNewOrder: true,
      notifyOnCourierDispatch: true,
      notifyOnEscalation: true,
      lastSentAt: null,
      lastError: null
    }
  };
}
function normalizeExternalIntegrations(raw) {
  const def = createDefaultExternalIntegrations();
  if (!raw || typeof raw !== "object") return def;
  const r = raw;
  const c = r.couriers || {};
  const t = r.telegram || {};
  const validDefault = ["steadfast", "pathao", "redx"];
  return {
    couriers: {
      defaultCourier: validDefault.includes(c.defaultCourier) ? c.defaultCourier : "steadfast",
      autoTrackSync: c.autoTrackSync !== false,
      steadfast: { ...def.couriers.steadfast, ...c.steadfast || {} },
      pathao: { ...def.couriers.pathao, ...c.pathao || {} },
      redx: { ...def.couriers.redx, ...c.redx || {} }
    },
    telegram: { ...def.telegram, ...t },
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : void 0
  };
}
function hasConfiguredExternalIntegrations(ext) {
  if (!ext) return false;
  const sf = ext.couriers?.steadfast;
  const pt = ext.couriers?.pathao;
  const rx = ext.couriers?.redx;
  const tg = ext.telegram;
  return Boolean(
    sf?.apiKey?.trim() && sf?.secretKey?.trim() || pt?.clientId?.trim() && pt?.clientSecret?.trim() || rx?.apiToken?.trim() || tg?.botToken?.trim() && tg?.chatId?.trim()
  );
}
function last4(val) {
  const s = (val || "").trim();
  return s.length >= 4 ? s.slice(-4) : "";
}
function getPublicIntegrationsStatus(ext) {
  const sf = ext.couriers.steadfast;
  const pt = ext.couriers.pathao;
  const rx = ext.couriers.redx;
  const tg = ext.telegram;
  const couriers = [
    {
      id: "steadfast",
      label: "Steadfast Courier",
      enabled: sf.enabled,
      configured: Boolean(sf.apiKey.trim() && sf.secretKey.trim()),
      baseUrl: sf.baseUrl,
      storeId: "",
      keyLast4: last4(sf.apiKey),
      lastSyncAt: sf.lastSyncAt,
      lastError: sf.lastError
    },
    {
      id: "pathao",
      label: "Pathao Courier",
      enabled: pt.enabled,
      configured: Boolean(pt.clientId.trim() && pt.clientSecret.trim() && pt.username.trim() && pt.password.trim()),
      baseUrl: pt.baseUrl,
      storeId: pt.storeId,
      keyLast4: last4(pt.clientId),
      lastSyncAt: pt.lastSyncAt,
      lastError: pt.lastError
    },
    {
      id: "redx",
      label: "RedX Courier",
      enabled: rx.enabled,
      configured: Boolean(rx.apiToken.trim()),
      baseUrl: rx.baseUrl,
      storeId: rx.storeId,
      keyLast4: last4(rx.apiToken),
      lastSyncAt: rx.lastSyncAt,
      lastError: rx.lastError
    }
  ];
  const telegram = {
    enabled: tg.enabled,
    configured: Boolean(tg.botToken.trim() && tg.chatId.trim()),
    tokenLast4: last4(tg.botToken),
    chatId: tg.chatId,
    notifyOnNewOrder: tg.notifyOnNewOrder !== false,
    notifyOnCourierDispatch: tg.notifyOnCourierDispatch !== false,
    notifyOnEscalation: tg.notifyOnEscalation !== false,
    lastSentAt: tg.lastSentAt,
    lastError: tg.lastError
  };
  return {
    defaultCourier: ext.couriers.defaultCourier,
    autoTrackSync: ext.couriers.autoTrackSync,
    couriers,
    telegram
  };
}
function cleanBaseUrl(url, fallback) {
  const s = (url || "").trim().replace(/\/+$/, "");
  if (!s) return fallback;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== "https:") return fallback;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "0.0.0.0" || host === "127.0.0.1" || host === "::1" || host === "169.254.169.254" || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) || host.endsWith(".local") || host.endsWith(".internal")) {
      return fallback;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}
function safePhoneForCourier(phone) {
  const normalized = normalizeBdPhoneLocal(phone);
  if (/^01[3-9]\d{8}$/.test(normalized)) return normalized;
  return normalized.slice(-11);
}
async function fetchJsonWithTimeout(url, init, timeoutMs = 15e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text.slice(0, 400) };
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}
async function getPathaoAccessToken(cfg) {
  if (cfg.cachedToken && cfg.tokenExpiresAt && Date.now() < cfg.tokenExpiresAt) {
    return cfg.cachedToken;
  }
  const base = cleanBaseUrl(cfg.baseUrl, "https://api-hermes.pathao.com");
  const res = await fetchJsonWithTimeout(`${base}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: cfg.clientId.trim(),
      client_secret: cfg.clientSecret.trim(),
      username: cfg.username.trim(),
      password: cfg.password.trim(),
      grant_type: "password"
    })
  });
  const token = String(res.data.access_token || "").trim();
  if (!res.ok || !token) {
    const msg = String(res.data.message || res.data.error || `HTTP ${res.status}`);
    throw new Error(`Pathao \u099F\u09CB\u0995\u09C7\u09A8 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF: ${msg}`);
  }
  const expiresInSec = Number(res.data.expires_in) || 3600;
  cfg.cachedToken = token;
  cfg.tokenExpiresAt = Date.now() + Math.max(300, expiresInSec - 120) * 1e3;
  return token;
}
async function dispatchOrderViaCourierApi(ext, provider, order, products = [], deliveryType = "home") {
  const mode = deliveryType === "point" ? "point" : "home";
  const recipientPhone = safePhoneForCourier(order.phone);
  if (recipientPhone.length < 10) {
    throw new Error("\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u09B8\u09A0\u09BF\u0995 \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u0964");
  }
  if (!order.address || order.address.trim().length < 4) {
    throw new Error("\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u0964");
  }
  const baseProductNote = buildCourierProductOnlyNote(order, products) || `${order.productName} ${order.quantity} kg`;
  const productOnlyNote = mode === "point" ? `${baseProductNote} | Point Delivery` : baseProductNote;
  const codAmount = Math.max(0, Math.round(order.totalAmount || 0));
  if (provider === "steadfast") {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) {
      throw new Error("Steadfast Api-Key \u098F\u09AC\u0982 Secret-Key \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964");
    }
    const base2 = cleanBaseUrl(sf.baseUrl, "https://portal.packzy.com/api/v1");
    const res2 = await fetchJsonWithTimeout(`${base2}/create_order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Api-Key": sf.apiKey.trim(),
        "Secret-Key": sf.secretKey.trim()
      },
      body: JSON.stringify({
        invoice: order.orderCode,
        recipient_name: order.customerName || order.senderName || "Customer",
        recipient_phone: recipientPhone,
        recipient_address: order.address.trim(),
        cod_amount: codAmount,
        note: productOnlyNote.slice(0, 250),
        delivery_type: mode === "point" ? 1 : 0
      })
    });
    const consignment = res2.data.consignment || {};
    const rawConsignmentId = consignment.consignment_id ?? res2.data.consignment_id ?? consignment.parcel_id ?? consignment.id ?? "";
    const consignmentId = String(rawConsignmentId || "").trim();
    const trackingCode = String(
      consignment.tracking_code || res2.data.tracking_code || ""
    ).trim();
    if (!res2.ok || !consignmentId && !trackingCode) {
      const errMsg = String(res2.data.message || res2.data.errors || `HTTP ${res2.status}`);
      sf.lastError = errMsg.slice(0, 200);
      throw new Error(`Steadfast \u098F\u09B0\u09B0: ${errMsg}`);
    }
    sf.lastError = null;
    sf.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    return {
      courierName: "Steadfast",
      trackingCode,
      consignmentId,
      courierStatus: String(consignment.status || "in_review"),
      deliveryType: mode
    };
  }
  if (provider === "pathao") {
    const pt = ext.couriers.pathao;
    if (!pt.clientId.trim() || !pt.clientSecret.trim() || !pt.username.trim() || !pt.password.trim()) {
      throw new Error("Pathao API credentials \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964");
    }
    const token = await getPathaoAccessToken(pt);
    const base2 = cleanBaseUrl(pt.baseUrl, "https://api-hermes.pathao.com");
    const storeIdNum = Number(pt.storeId) || 0;
    const res2 = await fetchJsonWithTimeout(`${base2}/aladdin/api/v1/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        store_id: storeIdNum || void 0,
        merchant_order_id: order.orderCode,
        recipient_name: order.customerName || order.senderName || "Customer",
        recipient_phone: recipientPhone,
        recipient_address: order.address.trim(),
        delivery_type: 48,
        item_type: 2,
        special_instruction: mode === "point" ? `Point Delivery / Hub Pickup - ${baseProductNote}`.slice(0, 250) : baseProductNote.slice(0, 250),
        item_quantity: Math.max(1, Math.round(order.quantity || 1)),
        item_weight: 1,
        item_description: baseProductNote.slice(0, 250),
        amount_to_collect: codAmount
      })
    });
    const inner = res2.data.data || {};
    const consignmentId = String(inner.consignment_id || "").trim();
    if (!res2.ok || !consignmentId) {
      const errMsg = String(res2.data.message || `HTTP ${res2.status}`);
      pt.lastError = errMsg.slice(0, 200);
      throw new Error(`Pathao \u098F\u09B0\u09B0: ${errMsg}`);
    }
    pt.lastError = null;
    pt.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    return {
      courierName: "Pathao",
      trackingCode: consignmentId,
      consignmentId,
      courierStatus: String(inner.order_status || "Pending"),
      deliveryType: mode
    };
  }
  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) {
    throw new Error("RedX API Access Token \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964");
  }
  const base = cleanBaseUrl(rx.baseUrl, "https://openapi.redx.com.bd/v1.0.0-beta");
  const res = await fetchJsonWithTimeout(`${base}/parcel`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "API-ACCESS-TOKEN": `Bearer ${rx.apiToken.trim()}`
    },
    body: JSON.stringify({
      customer_name: order.customerName || order.senderName || "Customer",
      customer_phone: recipientPhone,
      delivery_area: order.deliveryArea === "inside_dhaka" ? "Dhaka" : "Outside Dhaka",
      delivery_area_id: 1,
      customer_address: order.address.trim(),
      merchant_invoice_id: order.orderCode,
      cash_collection_amount: codAmount,
      parcel_weight: 1e3,
      instruction: mode === "point" ? `Point Delivery / Hub Pickup - ${baseProductNote}`.slice(0, 250) : baseProductNote.slice(0, 250),
      value: codAmount,
      pickup_store_id: rx.storeId ? Number(rx.storeId) || void 0 : void 0
    })
  });
  const trackingId = String(res.data.tracking_id || "").trim();
  if (!res.ok || !trackingId) {
    const errMsg = String(res.data.message || `HTTP ${res.status}`);
    rx.lastError = errMsg.slice(0, 200);
    throw new Error(`RedX \u098F\u09B0\u09B0: ${errMsg}`);
  }
  rx.lastError = null;
  rx.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
  return {
    courierName: "RedX",
    trackingCode: trackingId,
    consignmentId: trackingId,
    courierStatus: "pickup-pending",
    deliveryType: mode
  };
}
function inferCourierProvider(order, fallback) {
  const n = (order.courierName || "").toLowerCase();
  if (n.includes("steadfast")) return "steadfast";
  if (n.includes("pathao")) return "pathao";
  if (n.includes("redx")) return "redx";
  return fallback;
}
async function fetchCourierTrackingStatus(ext, order) {
  const code = (order.trackingCode || order.consignmentId || "").trim();
  const provider = inferCourierProvider(order, ext.couriers.defaultCourier);
  if (provider === "steadfast") {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) {
      throw new Error("Steadfast API \u0995\u09C0 \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964");
    }
    const base2 = cleanBaseUrl(sf.baseUrl, "https://portal.packzy.com/api/v1");
    const headers = {
      "Api-Key": sf.apiKey.trim(),
      "Secret-Key": sf.secretKey.trim()
    };
    let status2 = "";
    let foundCid = "";
    let foundTrk = "";
    const pickCid = (root, cons) => {
      const candidates = [
        root.consignment_id,
        cons.consignment_id,
        root.parcel_id,
        cons.parcel_id,
        typeof cons.id === "number" ? cons.id : ""
      ];
      for (const c of candidates) {
        const s = String(c ?? "").trim();
        if (s && s !== "0") return s;
      }
      return "";
    };
    if (order.orderCode?.trim()) {
      try {
        const invRes = await fetchJsonWithTimeout(
          `${base2}/status_by_invoice/${encodeURIComponent(order.orderCode.trim())}`,
          { method: "GET", headers }
        );
        if (invRes.ok) {
          const cons = invRes.data.consignment || invRes.data;
          status2 = String(invRes.data.delivery_status || cons.delivery_status || cons.status || "").trim();
          foundCid = pickCid(invRes.data, cons);
          foundTrk = String(invRes.data.tracking_code ?? cons.tracking_code ?? "").trim();
        }
      } catch {
      }
    }
    if ((!status2 || !foundCid) && order.consignmentId?.trim()) {
      try {
        const cidRes = await fetchJsonWithTimeout(
          `${base2}/status_by_cid/${encodeURIComponent(order.consignmentId.trim())}`,
          { method: "GET", headers }
        );
        if (cidRes.ok) {
          const cons = cidRes.data.consignment || cidRes.data;
          status2 = status2 || String(cidRes.data.delivery_status || cons.delivery_status || cons.status || "").trim();
          foundCid = foundCid || pickCid(cidRes.data, cons) || String(order.consignmentId).trim();
          foundTrk = foundTrk || String(cidRes.data.tracking_code ?? cons.tracking_code ?? "").trim();
        }
      } catch {
      }
    }
    if ((!status2 || !foundCid) && code) {
      const res2 = await fetchJsonWithTimeout(`${base2}/status_by_trackingcode/${encodeURIComponent(code)}`, {
        method: "GET",
        headers
      });
      const cons = res2.data.consignment || res2.data;
      if (res2.ok) {
        status2 = status2 || String(res2.data.delivery_status || cons.delivery_status || res2.data.status || "").trim();
        foundCid = foundCid || pickCid(res2.data, cons);
        foundTrk = foundTrk || String(res2.data.tracking_code ?? cons.tracking_code ?? "").trim();
      } else if (!status2) {
        const msg = String(res2.data.message || `HTTP ${res2.status}`);
        sf.lastError = msg.slice(0, 200);
        throw new Error(`Steadfast \u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u098F\u09B0\u09B0: ${msg}`);
      }
    }
    if (!status2 && !foundCid) {
      throw new Error("\u098F\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 Steadfast \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8 \u09AC\u09BE \u09AA\u09BE\u09B0\u09CD\u09B8\u09C7\u09B2 ID \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964");
    }
    sf.lastError = null;
    sf.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    return {
      statusText: status2 || order.courierStatus || "in_review",
      provider,
      consignmentId: foundCid || void 0,
      trackingCode: foundTrk || void 0
    };
  }
  if (!code) {
    throw new Error("\u098F\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u0995\u09CB\u09A8\u09CB \u09AA\u09BE\u09B0\u09CD\u09B8\u09C7\u09B2 / Tracking \u0995\u09CB\u09A1 \u09A8\u09C7\u0987\u0964");
  }
  if (provider === "pathao") {
    const pt = ext.couriers.pathao;
    const token = await getPathaoAccessToken(pt);
    const base2 = cleanBaseUrl(pt.baseUrl, "https://api-hermes.pathao.com");
    const res2 = await fetchJsonWithTimeout(`${base2}/aladdin/api/v1/orders/${encodeURIComponent(code)}/info`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`
      }
    });
    const inner = res2.data.data || {};
    const status2 = String(inner.order_status || "").trim();
    if (!res2.ok || !status2) {
      const msg = String(res2.data.message || `HTTP ${res2.status}`);
      pt.lastError = msg.slice(0, 200);
      throw new Error(`Pathao \u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u098F\u09B0\u09B0: ${msg}`);
    }
    pt.lastError = null;
    pt.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    return { statusText: status2, provider };
  }
  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) {
    throw new Error("RedX API Access Token \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964");
  }
  const base = cleanBaseUrl(rx.baseUrl, "https://openapi.redx.com.bd/v1.0.0-beta");
  const res = await fetchJsonWithTimeout(`${base}/parcel/track/${encodeURIComponent(code)}`, {
    method: "GET",
    headers: { "API-ACCESS-TOKEN": `Bearer ${rx.apiToken.trim()}` }
  });
  const trackingList = Array.isArray(res.data.tracking) ? res.data.tracking : [];
  const latest = trackingList.length > 0 ? trackingList[trackingList.length - 1] : null;
  const status = String(latest?.message_bn || latest?.message_en || res.data.status || "").trim();
  if (!res.ok || !status) {
    const msg = String(res.data.message || `HTTP ${res.status}`);
    rx.lastError = msg.slice(0, 200);
    throw new Error(`RedX \u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u098F\u09B0\u09B0: ${msg}`);
  }
  rx.lastError = null;
  rx.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
  return { statusText: status, provider };
}
async function testCourierConnection(ext, provider) {
  if (provider === "steadfast") {
    const sf = ext.couriers.steadfast;
    if (!sf.apiKey.trim() || !sf.secretKey.trim()) throw new Error("Steadfast Api-Key \u0993 Secret-Key \u09A6\u09BF\u09A8\u0964");
    const base2 = cleanBaseUrl(sf.baseUrl, "https://portal.packzy.com/api/v1");
    const res2 = await fetchJsonWithTimeout(`${base2}/get_balance`, {
      method: "GET",
      headers: {
        "Api-Key": sf.apiKey.trim(),
        "Secret-Key": sf.secretKey.trim()
      }
    });
    if (!res2.ok) throw new Error(String(res2.data.message || `HTTP ${res2.status}`));
    sf.lastError = null;
    sf.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    const bal = res2.data.current_balance;
    return bal !== void 0 ? `\u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2! \u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8 \u09AC\u09CD\u09AF\u09BE\u09B2\u09C7\u09A8\u09CD\u09B8: \u09F3${bal}` : "Steadfast API \u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2!";
  }
  if (provider === "pathao") {
    const pt = ext.couriers.pathao;
    pt.cachedToken = void 0;
    await getPathaoAccessToken(pt);
    pt.lastError = null;
    pt.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    return "Pathao API \u099F\u09CB\u0995\u09C7\u09A8 \u0993 \u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2!";
  }
  const rx = ext.couriers.redx;
  if (!rx.apiToken.trim()) throw new Error("RedX API Access Token \u09A6\u09BF\u09A8\u0964");
  const base = cleanBaseUrl(rx.baseUrl, "https://openapi.redx.com.bd/v1.0.0-beta");
  const res = await fetchJsonWithTimeout(`${base}/pickup/stores`, {
    method: "GET",
    headers: { "API-ACCESS-TOKEN": `Bearer ${rx.apiToken.trim()}` }
  });
  if (!res.ok) throw new Error(String(res.data.message || `HTTP ${res.status}`));
  rx.lastError = null;
  rx.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
  return "RedX API \u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2!";
}
async function sendTelegramAlert(ext, text, opts) {
  const tg = ext.telegram;
  if (!opts?.force && !tg.enabled) return { ok: false };
  if (!tg.botToken.trim() || !tg.chatId.trim()) {
    const err = "Telegram Bot Token \u09AC\u09BE Chat ID \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964";
    tg.lastError = err;
    return { ok: false, error: err };
  }
  try {
    const url = `https://api.telegram.org/bot${tg.botToken.trim()}/sendMessage`;
    const res = await fetchJsonWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: tg.chatId.trim(),
        text: text.slice(0, 3900)
      })
    });
    if (!res.ok || res.data.ok === false) {
      const err = String(res.data.description || `HTTP ${res.status}`);
      tg.lastError = err.slice(0, 200);
      return { ok: false, error: err };
    }
    tg.lastError = null;
    tg.lastSentAt = (/* @__PURE__ */ new Date()).toISOString();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Telegram \u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u098F\u09B0\u09B0";
    tg.lastError = msg.slice(0, 200);
    return { ok: false, error: msg };
  }
}
function formatTelegramOrderMessage(shopName, order) {
  const itemsText = Array.isArray(order.items) && order.items.length > 0 ? order.items.map((it, i) => `${i + 1}. ${it.productName} \xD7 ${it.quantity} = \u09F3${Math.round(it.unitPrice * it.quantity)}`).join("\n") : `${order.productName} \xD7 ${order.quantity}`;
  return [
    `\u{1F6D2} \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u2014 ${shopName}`,
    `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u0982: ${order.orderCode}`,
    `\u09A8\u09BE\u09AE: ${order.customerName}`,
    order.phone ? `\u09AE\u09CB\u09AC\u09BE\u0987\u09B2: ${normalizeBdPhoneLocal(order.phone) || order.phone}` : "",
    order.address ? `\u09A0\u09BF\u0995\u09BE\u09A8\u09BE: ${order.address}` : "",
    "",
    "\u09AA\u09A3\u09CD\u09AF\u09B8\u09AE\u09C2\u09B9:",
    itemsText,
    "",
    `\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C: \u09F3${order.deliveryCharge}`,
    `\u09AE\u09CB\u099F \u09AC\u09BF\u09B2: \u09F3${order.totalAmount}`,
    order.trackingCode ? `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 CN: ${order.courierName} (${order.trackingCode})` : ""
  ].filter((l, idx, arr) => l === "" ? idx > 0 && arr[idx - 1] !== "" : true).join("\n").trim();
}

// src/utils/wholesale.ts
var WHOLESALE_PACK_TYPE_LABELS = {
  loose_sack: "\u09B2\u09C1\u099C \u09AC\u09B8\u09CD\u09A4\u09BE",
  sack: "\u09AC\u09B8\u09CD\u09A4\u09BE",
  packet: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F",
  jar_loose: "\u099C\u09BE\u09B0 (\u09B2\u09C1\u099C)",
  kg: "\u0995\u09C7\u099C\u09BF",
  liter: "\u09B2\u09BF\u099F\u09BE\u09B0",
  pcs: "\u09AA\u09BF\u09B8"
};
var DEFAULT_WHOLESALE_COURIERS = [
  {
    id: "sundarban",
    label: "\u09B8\u09C1\u09A8\u09CD\u09A6\u09B0\u09AC\u09A8 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BF\u09B8",
    enabled: true,
    chargeType: "flat",
    baseCharge: 200,
    perKgCharge: 12,
    note: "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7"
  },
  {
    id: "steadfast",
    label: "\u09B8\u09CD\u099F\u09C7\u09A1\u09AB\u09BE\u09B8\u09CD\u099F \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BF\u09B8",
    enabled: true,
    chargeType: "flat",
    baseCharge: 180,
    perKgCharge: 10,
    note: "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7"
  },
  {
    id: "point_pickup",
    label: "\u0985\u09A8\u09CD\u09AF\u09BE\u09A8\u09CD\u09AF \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF",
    enabled: true,
    chargeType: "flat",
    baseCharge: 150,
    perKgCharge: 8,
    note: "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7"
  }
];
var DEFAULT_WHOLESALE_HEADER_NOTE = "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF/\u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 \u09AE\u09C2\u09B2\u09CD\u09AF\u09C7 \u09A8\u09BF\u09A4\u09C7 \u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09BF\u09A4 \u09AC\u09B8\u09CD\u09A4\u09BE/\u099C\u09BE\u09B0/\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F \u0985\u09A8\u09C1\u09AF\u09BE\u09AF\u09BC\u09C0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964 \u09B8\u09AC \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964";
var DEFAULT_WHOLESALE_CONFIG = {
  enabled: true,
  headerNote: DEFAULT_WHOLESALE_HEADER_NOTE,
  couriers: DEFAULT_WHOLESALE_COURIERS,
  items: []
};
var VALID_COURIER_IDS = ["sundarban", "steadfast", "point_pickup"];
var VALID_PACK_TYPES = [
  "loose_sack",
  "sack",
  "packet",
  "jar_loose",
  "kg",
  "liter",
  "pcs"
];
function sanitizeUnit(val) {
  if (val === "l" || val === "pcs" || val === "kg") return val;
  return "kg";
}
function sanitizePackType(val) {
  if (typeof val === "string" && VALID_PACK_TYPES.includes(val)) {
    return val;
  }
  return "loose_sack";
}
function sanitizeNonNeg(val, fallback = 0, max = 1e7) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n * 100) / 100);
}
function sanitizeOptionalPositive(val, max = 1e7) {
  if (val === void 0 || val === null || val === "") return void 0;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return void 0;
  return Math.min(max, Math.round(n * 100) / 100);
}
function sanitizeOptionalNonNegPct(val) {
  if (val === void 0 || val === null || val === "") return void 0;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return void 0;
  return Math.min(94, Math.round(n * 10) / 10);
}
function normalizeWholesalePack(raw, idx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const p = raw;
  const id = String(p.id || `pack-${idx + 1}`).trim().slice(0, 80) || `pack-${idx + 1}`;
  const packType = sanitizePackType(p.packType);
  const unit = sanitizeUnit(p.unit);
  const packQty = Math.max(0.05, sanitizeNonNeg(p.packQty, 1, 1e5));
  const sellingPrice = sanitizeNonNeg(p.sellingPrice, 0, 1e7);
  const label = typeof p.label === "string" && p.label.trim() ? p.label.trim().slice(0, 120) : `${formatQtyDisplay(packQty, unit)} ${WHOLESALE_PACK_TYPE_LABELS[packType]}`;
  const costPrice = sanitizeOptionalPositive(p.costPrice);
  const minProfitPrice = sanitizeOptionalPositive(p.minProfitPrice);
  const minProfitPercent = sanitizeOptionalNonNegPct(p.minProfitPercent);
  return {
    id,
    label,
    packType,
    packQty,
    unit,
    sellingPrice,
    enabled: p.enabled !== false,
    ...costPrice !== void 0 ? { costPrice } : {},
    ...minProfitPrice !== void 0 ? { minProfitPrice } : {},
    ...minProfitPercent !== void 0 ? { minProfitPercent } : {}
  };
}
function normalizeWholesaleConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawCouriers = Array.isArray(src.couriers) ? src.couriers : [];
  const couriers = VALID_COURIER_IDS.map((cid) => {
    const def = DEFAULT_WHOLESALE_COURIERS.find((c) => c.id === cid);
    const found = rawCouriers.find((c) => c && c.id === cid);
    if (!found) return { ...def };
    return {
      id: cid,
      label: typeof found.label === "string" && found.label.trim() ? found.label.trim().slice(0, 80) : def.label,
      enabled: found.enabled !== false,
      chargeType: found.chargeType === "per_kg" ? "per_kg" : "flat",
      baseCharge: Math.round(sanitizeNonNeg(found.baseCharge, def.baseCharge, 5e4)),
      perKgCharge: sanitizeNonNeg(found.perKgCharge, def.perKgCharge, 5e3),
      note: typeof found.note === "string" && found.note.trim() ? found.note.trim().slice(0, 200) : def.note
    };
  });
  const seenIds = /* @__PURE__ */ new Set();
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items = [];
  for (const r of rawItems) {
    if (!r || typeof r !== "object") continue;
    const pid = String(r.productId || "").trim().slice(0, 128);
    if (!pid || seenIds.has(pid)) continue;
    seenIds.add(pid);
    const packsRaw = Array.isArray(r.packs) ? r.packs : [];
    const seenPackIds = /* @__PURE__ */ new Set();
    const packs = [];
    for (let i = 0; i < packsRaw.length && packs.length < 20; i++) {
      const pk = normalizeWholesalePack(packsRaw[i], i);
      if (!pk || seenPackIds.has(pk.id)) continue;
      seenPackIds.add(pk.id);
      packs.push(pk);
    }
    const firstActivePack = packs.find((pk) => pk.enabled !== false && pk.sellingPrice > 0) || packs[0];
    const unit = firstActivePack ? firstActivePack.unit : sanitizeUnit(r.unit);
    const wholesalePrice = firstActivePack ? firstActivePack.sellingPrice : sanitizeNonNeg(r.wholesalePrice, 0, 1e7);
    const minQty = firstActivePack ? firstActivePack.packQty : Math.max(0.1, sanitizeNonNeg(r.minQty, 10, 1e4));
    const costPrice = sanitizeOptionalPositive(r.costPrice);
    const minProfitPrice = sanitizeOptionalPositive(r.minProfitPrice);
    const minProfitPercent = sanitizeOptionalNonNegPct(r.minProfitPercent);
    const productName = typeof r.productName === "string" && r.productName.trim() ? r.productName.trim().slice(0, 160) : void 0;
    const category = typeof r.category === "string" && r.category.trim() ? r.category.trim().slice(0, 80) : void 0;
    const subtitle = typeof r.subtitle === "string" && r.subtitle.trim() ? r.subtitle.trim().slice(0, 140) : void 0;
    items.push({
      productId: pid,
      ...productName ? { productName } : {},
      ...category ? { category } : {},
      ...subtitle ? { subtitle } : {},
      enabled: r.enabled !== false,
      wholesalePrice,
      minQty,
      unit,
      deliveryNote: typeof r.deliveryNote === "string" ? r.deliveryNote.trim().slice(0, 180) : "",
      ...packs.length > 0 ? { packs } : {},
      ...costPrice !== void 0 ? { costPrice } : {},
      ...minProfitPrice !== void 0 ? { minProfitPrice } : {},
      ...minProfitPercent !== void 0 ? { minProfitPercent } : {},
      updatedAt: typeof r.updatedAt === "string" ? r.updatedAt.slice(0, 60) : void 0
    });
  }
  return {
    enabled: src.enabled !== false,
    headerNote: typeof src.headerNote === "string" ? src.headerNote.trim().slice(0, 750) : DEFAULT_WHOLESALE_HEADER_NOTE,
    couriers,
    items,
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt.slice(0, 60) : void 0
  };
}
function unitLabelBn(unit) {
  if (unit === "l") return "\u09B2\u09BF\u099F\u09BE\u09B0";
  if (unit === "pcs") return "\u09AA\u09BF\u09B8";
  return "\u0995\u09C7\u099C\u09BF";
}
function formatBdtInt(amount) {
  const rounded = Math.round(Number(amount) || 0);
  return `\u09F3${rounded.toLocaleString("en-US")}`;
}
function computeWholesaleCourierCharge(courier, totalWeightQty = 0) {
  if (courier.chargeType === "per_kg") {
    const qty = totalWeightQty > 0 ? totalWeightQty : 1;
    return Math.round(qty * Math.max(0, courier.perKgCharge));
  }
  return Math.round(Math.max(0, courier.baseCharge));
}
function formatCourierRateLabel(courier) {
  if (courier.chargeType === "per_kg") {
    return `\u09F3${formatNumberBn(courier.perKgCharge)}/\u0995\u09C7\u099C\u09BF`;
  }
  return courier.baseCharge === 0 ? "\u09AB\u09CD\u09B0\u09BF" : `\u09F3${formatNumberBn(courier.baseCharge)} (\u09AB\u09CD\u09B2\u09CD\u09AF\u09BE\u099F)`;
}
function getActiveWholesaleEntries(config, products) {
  if (!config || !config.enabled) return [];
  const pMap = /* @__PURE__ */ new Map();
  for (const p of products) pMap.set(p.id, p);
  const out = [];
  for (const r of config.items || []) {
    if (!r.enabled) continue;
    const prod = pMap.get(r.productId);
    const activePacks = Array.isArray(r.packs) ? r.packs.filter((pk) => pk.enabled !== false && pk.sellingPrice > 0) : [];
    if (activePacks.length === 0 && r.wholesalePrice <= 0) continue;
    const name = (r.productName || prod?.name || "").trim();
    if (!name) continue;
    const spec = prod ? parseProductMoqSpec(prod) : null;
    const fallbackPacks = activePacks.length > 0 ? activePacks : [
      {
        id: `legacy-${r.productId}`,
        label: `${formatQtyDisplay(r.minQty, r.unit)} (\u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE)`,
        packType: r.unit === "l" ? "jar_loose" : "loose_sack",
        packQty: r.minQty,
        unit: r.unit,
        sellingPrice: Math.round(r.wholesalePrice * r.minQty),
        enabled: true
      }
    ];
    const displayPacks = activePacks.length > 0 ? activePacks : fallbackPacks.map((pk) => ({
      ...pk,
      sellingPrice: r.wholesalePrice
    }));
    out.push({
      productId: r.productId,
      name,
      category: (r.category || prod?.category || "\u0985\u09A8\u09CD\u09AF\u09BE\u09A8\u09CD\u09AF \u09AA\u09A3\u09CD\u09AF").trim(),
      subtitle: (r.subtitle || "").trim(),
      inStock: prod ? prod.inStock : true,
      retailUnitPrice: spec ? spec.unitPrice : null,
      retailUnitLabel: spec ? spec.unitLabelBn : unitLabelBn(r.unit),
      rule: r,
      packs: activePacks.length > 0 ? activePacks : [
        {
          ...displayPacks[0],
          label: `\u09AA\u09CD\u09B0\u09A4\u09BF ${unitLabelBn(r.unit)} (\u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE ${formatQtyDisplay(r.minQty, r.unit)})`,
          packQty: 1,
          sellingPrice: r.wholesalePrice
        }
      ]
    });
  }
  return out;
}
function matchWholesaleEntry(message, candidates) {
  const norm = normalizeBanglaOrthography(message).trim();
  if (!norm || candidates.length === 0) return null;
  const exact = candidates.find((c) => {
    const pn = normalizeBanglaOrthography(c.name).trim();
    return pn.length >= 3 && norm.includes(pn);
  });
  if (exact) return exact;
  const stop = /* @__PURE__ */ new Set([
    "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF",
    "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09C0",
    "\u09B9\u09CB\u09B2\u09B8\u09C7\u09B2",
    "\u09A6\u09BE\u09AE",
    "\u0995\u09A4",
    "\u0995\u09C7\u099C\u09BF",
    "\u09B2\u09BF\u099F\u09BE\u09B0",
    "\u09AA\u09BF\u09B8",
    "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF",
    "\u099A\u09BE\u09B0\u09CD\u099C",
    "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0",
    "\u0996\u09BE\u099F\u09BF",
    "\u09A6\u09C7\u09B6\u09BF",
    "\u09B2\u09BE\u09B2",
    "\u09AC\u09B8\u09CD\u09A4\u09BE",
    "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F",
    "\u09B2\u09C1\u099C",
    "\u099C\u09BE\u09B0",
    "kg",
    "tk",
    "wholesale",
    "paikari"
  ]);
  let best = null;
  for (const c of candidates) {
    const tokens = normalizeBanglaOrthography(`${c.name} ${c.subtitle}`).split(/[\s\-_|/,()]+/).filter((t) => t.length >= 2 && !stop.has(t));
    let score = 0;
    for (const t of tokens) {
      if (norm.includes(t)) score += t.length >= 3 ? 5 : 3;
    }
    if (/(মুড়ি|মুরি)/.test(norm) && /(মুড়ি|মুরি)/.test(c.name)) score += 6;
    if (/(চিড়া|চিরা)/.test(norm) && /(চিড়া|চিরা)/.test(c.name)) score += 6;
    if (/খই/.test(norm) && /খই/.test(c.name)) score += 6;
    if (/ঘি/.test(norm) && /ঘি/.test(c.name)) score += 6;
    if (/সরিষা|তেল/.test(norm) && /সরিষা|তেল/.test(c.name)) score += 6;
    if (/চিনি/.test(norm) && /চিনি/.test(c.name)) score += 6;
    if (/আটা/.test(norm) && /আটা/.test(c.name)) score += 6;
    if (/ছাতু/.test(norm) && /ছাতু/.test(c.name)) score += 6;
    if (/কাউন/.test(norm) && /কাউন/.test(c.name)) score += 6;
    if (/গাঞ্জি/.test(norm) && /গাঞ্জি/.test(c.name)) score += 6;
    if (/টেপা|বোরো/.test(norm) && /টেপা|বোরো/.test(c.name)) score += 6;
    if (/আমন/.test(norm) && /আমন/.test(c.name) && /চাল/.test(norm) && /চাল/.test(c.name)) score += 6;
    if (score >= 5 && (!best || score > best.score)) {
      best = { c, score };
    }
  }
  return best ? best.c : null;
}
function extractRequestedWholesaleLot(message) {
  const ascii = bnToAsciiDigits(message || "").toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(বস্তা|জার|কার্টন|কেজি|kg|k\.?g\.?|লিটার|liter|ltr|l|পিস|pcs|pc)/i
  );
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0 || qty > 5e4) return null;
  const u = m[2];
  if (/বস্তা/.test(u)) return { qty, kind: "sack" };
  if (/জার/.test(u)) return { qty, kind: "jar" };
  if (/^(লিটার|liter|ltr|l)$/.test(u)) return { qty, kind: "l" };
  if (/^(পিস|pcs|pc|কার্টন)$/.test(u)) return { qty, kind: "pcs" };
  return { qty, kind: "kg" };
}
function formatPublicPackLine(pack, isSinglePack) {
  const icon = isSinglePack ? "\u{1F4E6}" : "*";
  const perUnit = pack.packQty > 1 ? ` (\u09F3${formatNumberBn(Math.round(pack.sellingPrice / pack.packQty * 100) / 100)}/${unitLabelBn(pack.unit)})` : "";
  return `${icon} ${pack.label} \u2014 ${formatBdtInt(pack.sellingPrice)}${perUnit}`;
}
function buildPublicContactFooter(shopName, orderPhone) {
  const cleanPhone = (orderPhone || "01855663845").replace(/[^\d+]/g, "") || "01855663845";
  const localPhone = cleanPhone.startsWith("880") ? `0${cleanPhone.slice(3)}` : cleanPhone;
  const waNum = localPhone.startsWith("01") ? `88${localPhone}` : cleanPhone;
  const brand = (shopName || "FONY BAZAR").trim().toUpperCase();
  return [
    "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501",
    "\u2728 \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u0995\u09CD\u09B0\u09C7\u09A4\u09BE\u09A6\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AC\u09BF\u09B6\u09C7\u09B7 \u09B8\u09C1\u09AC\u09BF\u09A7\u09BE",
    "\u2705 \u0986\u0995\u09B0\u09CD\u09B7\u09A3\u09C0\u09AF\u09BC \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09AE\u09C2\u09B2\u09CD\u09AF",
    "\u2705 \u09B2\u09C1\u099C \u0993 \u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F\u099C\u09BE\u09A4 \u09AA\u09A3\u09CD\u09AF",
    "\u2705 \u09AE\u09BE\u09A8\u09B8\u09AE\u09CD\u09AE\u09A4 \u09AA\u09A3\u09CD\u09AF \u09B8\u09B0\u09AC\u09B0\u09BE\u09B9\u09C7\u09B0 \u09AA\u09CD\u09B0\u09A4\u09BF\u09B6\u09CD\u09B0\u09C1\u09A4\u09BF",
    "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501",
    `\u{1F4DE} \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0993 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997: ${localPhone}`,
    `\u{1F4AC} WhatsApp: https://wa.me/${waNum}`,
    "",
    `\u{1F49C} ${brand}`,
    "\u09B8\u09CD\u09AC\u09BE\u09A6\u09C7 \u09A6\u09C7\u09B6\u09BF, \u0997\u09C1\u09A3\u09C7 \u0996\u09BE\u0981\u099F\u09BF\u0964"
  ].join("\n");
}
function buildWholesaleCatalogReply(config, products, opts) {
  if (!config || !config.enabled) return null;
  const entries = getActiveWholesaleEntries(config, products);
  if (entries.length === 0) return null;
  const activeCouriers = (config.couriers || []).filter((c) => c.enabled);
  const message = (opts?.message || "").trim();
  const matched = message ? matchWholesaleEntry(message, entries) : null;
  const reqLot = message ? extractRequestedWholesaleLot(message) : null;
  const cleanPhone = (opts?.orderPhone || "01855663845").replace(/[^\d+]/g, "") || "01855663845";
  const localPhone = cleanPhone.startsWith("880") ? `0${cleanPhone.slice(3)}` : cleanPhone;
  const waNum = localPhone.startsWith("01") ? `88${localPhone}` : cleanPhone;
  const buildCourierLines = (weightForCalc = 0) => {
    if (activeCouriers.length === 0) return "";
    const rows = activeCouriers.map((c) => {
      const rateStr = weightForCalc > 0 && c.chargeType === "per_kg" ? `${formatBdtInt(computeWholesaleCourierCharge(c, weightForCalc))} (\u09F3${formatNumberBn(c.perKgCharge)}/\u0995\u09C7\u099C\u09BF \xD7 ${formatNumberBn(weightForCalc)})` : formatCourierRateLabel(c);
      return `\u2022 ${c.label}: ${rateStr}${c.note ? ` \u2014 ${c.note}` : ""}`;
    });
    return `

\u{1F69A} \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9):
${rows.join("\n")}`;
  };
  if (matched) {
    const isSingle = matched.packs.length === 1;
    const stockTag = matched.inStock ? "" : " [\u09B8\u09CD\u099F\u0995 \u09B6\u09C7\u09B7]";
    const subLine = matched.subtitle ? `
${matched.subtitle}` : "";
    const noteLine = matched.rule.deliveryNote?.trim() ? `
\u09A8\u09CB\u099F: ${matched.rule.deliveryNote.trim()}` : "";
    const packLines = matched.packs.map((pk) => formatPublicPackLine(pk, isSingle)).join("\n");
    let calcSection = "";
    let calcWeight = 0;
    if (reqLot && reqLot.qty > 0) {
      const wantsPacket = /(প্যাকেট|packet|pkt)/i.test(message);
      const wantsLoose = /(লুজ|loose|বস্তা)/i.test(message) && !wantsPacket;
      const chosenPack = (wantsPacket ? matched.packs.find((pk) => pk.packType === "packet") : wantsLoose ? matched.packs.find((pk) => pk.packType === "loose_sack" || pk.packType === "jar_loose" || pk.packType === "sack") : void 0) || matched.packs[0];
      if (reqLot.kind === "sack" || reqLot.kind === "jar") {
        const lotTotal = Math.round(reqLot.qty * chosenPack.sellingPrice);
        calcWeight = chosenPack.unit === "kg" ? reqLot.qty * chosenPack.packQty : 0;
        calcSection = `

\u{1F9EE} \u0986\u09A8\u09C1\u09AE\u09BE\u09A8\u09BF\u0995 \u09B9\u09BF\u09B8\u09BE\u09AC (${formatNumberBn(reqLot.qty)} \xD7 ${chosenPack.label}):
\u2022 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AE\u09CB\u099F: ${formatBdtInt(lotTotal)}`;
      } else if (reqLot.kind === chosenPack.unit) {
        if (reqLot.qty + 1e-9 >= chosenPack.packQty && chosenPack.packQty > 0) {
          const unitRate = chosenPack.sellingPrice / chosenPack.packQty;
          const total = Math.round(reqLot.qty * unitRate);
          calcWeight = chosenPack.unit === "kg" ? reqLot.qty : 0;
          calcSection = `

\u{1F9EE} \u0986\u09A8\u09C1\u09AE\u09BE\u09A8\u09BF\u0995 \u09B9\u09BF\u09B8\u09BE\u09AC (${formatQtyDisplay(reqLot.qty, chosenPack.unit)} \u2014 ${chosenPack.label} \u09B0\u09C7\u099F\u09C7):
\u2022 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AE\u09CB\u099F: ${formatBdtInt(total)}`;
        } else {
          calcSection = `

\u2139\uFE0F \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09A6\u09B0\u09C7 \u09A8\u09BF\u09A4\u09C7 \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 ${chosenPack.label} \u09A8\u09BF\u09A4\u09C7 \u09B9\u09AC\u09C7 (${formatBdtInt(chosenPack.sellingPrice)})\u0964`;
        }
      }
    }
    return [
      `\u{1F539} *${matched.name}*${stockTag}${subLine}`,
      packLines + noteLine + calcSection,
      buildCourierLines(calcWeight || (matched.packs[0].unit === "kg" ? matched.packs[0].packQty : 0)).trimStart(),
      "",
      `\u{1F4DE} \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0: ${localPhone} | WhatsApp: https://wa.me/${waNum}`
    ].filter((s) => s !== void 0 && s !== null && s !== "").join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  const brandTitle = (opts?.shopName || "FONY BAZAR").trim().toUpperCase();
  const grouped = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    const cat = entry.category || "\u0985\u09A8\u09CD\u09AF\u09BE\u09A8\u09CD\u09AF \u09AA\u09A3\u09CD\u09AF";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(entry);
  }
  const categorySections = [];
  for (const [catName, list] of grouped.entries()) {
    const catIcon = /অন্যান্য/.test(catName) ? "\u{1F33F}" : "\u{1F33E}";
    const blocks = list.map((entry) => {
      const isSingle = entry.packs.length === 1;
      const stockTag = entry.inStock ? "" : " [\u09B8\u09CD\u099F\u0995 \u09B6\u09C7\u09B7]";
      const lines = [`\u{1F539} ${entry.name}${stockTag}`];
      if (entry.subtitle) lines.push(entry.subtitle);
      for (const pk of entry.packs) {
        lines.push(formatPublicPackLine(pk, isSingle));
      }
      if (entry.rule.deliveryNote?.trim()) {
        lines.push(`(${entry.rule.deliveryNote.trim()})`);
      }
      return lines.join("\n");
    });
    categorySections.push(`${catIcon} ${catName}

${blocks.join("\n\n")}`);
  }
  const headerLines = [
    brandTitle,
    "\u{1F33E} \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09AE\u09C2\u09B2\u09CD\u09AF \u09A4\u09BE\u09B2\u09BF\u0995\u09BE",
    "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501",
    "",
    "\u09B8\u09CD\u09AC\u09BE\u09A6\u09C7 \u09A6\u09C7\u09B6\u09BF, \u0997\u09C1\u09A3\u09C7 \u0996\u09BE\u0981\u099F\u09BF\u0964"
  ].join("\n");
  const body = categorySections.join("\n\n\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\n");
  const footer = buildPublicContactFooter(opts?.shopName, opts?.orderPhone);
  return [headerLines, "", body, "", footer].join("\n").trim();
}
function buildWholesaleContextForAi(config, products) {
  const entries = getActiveWholesaleEntries(config, products);
  if (!config || entries.length === 0) return "";
  const rows = entries.map((e, i) => {
    const packsStr = e.packs.map((pk) => {
      const perUnit = pk.packQty > 1 ? ` (\u09F3${formatNumberBn(Math.round(pk.sellingPrice / pk.packQty * 100) / 100)}/${unitLabelBn(pk.unit)})` : "";
      return `${pk.label} = ${formatBdtInt(pk.sellingPrice)}${perUnit}`;
    }).join(" | ");
    const sub = e.subtitle ? ` [${e.subtitle}]` : "";
    const note = e.rule.deliveryNote ? ` | \u09A8\u09CB\u099F: ${e.rule.deliveryNote}` : "";
    return `${i + 1}. ${e.name}${sub} (${e.category}): ${packsStr}${note}`;
  });
  const couriers = (config.couriers || []).filter((c) => c.enabled).map((c) => `${c.label}: ${formatCourierRateLabel(c)} (${c.note})`).join(" | ");
  return `

[\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF / \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09AC\u09BF\u0995\u09CD\u09B0\u09AF\u09BC \u09AE\u09C2\u09B2\u09CD\u09AF \u09A4\u09BE\u09B2\u09BF\u0995\u09BE \u2014 \u0995\u09A0\u09CB\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE: \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8\u09C7 \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u098F\u0987 \u09B2\u09C1\u099C/\u09AC\u09B8\u09CD\u09A4\u09BE/\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099F/\u099C\u09BE\u09B0 \u09AC\u09BF\u0995\u09CD\u09B0\u09AF\u09BC \u09A6\u09BE\u09AE\u0997\u09C1\u09B2\u09CB\u0987 \u09AC\u09B2\u09C1\u09A8\u0964 \u0995\u09CB\u09A8\u09CB \u0995\u09C7\u09A8\u09BE \u09A6\u09BE\u09AE, \u0989\u09CE\u09AA\u09BE\u09A6\u09A8 \u0996\u09B0\u099A, \u09B2\u09BE\u09AD, \u09AC\u09BE \u09B8\u09B0\u09CD\u09AC\u09A8\u09BF\u09AE\u09CD\u09A8 \u09A6\u09BE\u09AE\u09C7\u09B0 \u0995\u09A5\u09BE \u0995\u0996\u09A8\u09CB \u0989\u09B2\u09CD\u09B2\u09C7\u0996 \u09AC\u09BE \u0985\u09A8\u09C1\u09AE\u09BE\u09A8 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE]:
${rows.join("\n")}
\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 (\u09B8\u09AC\u0997\u09C1\u09B2\u09CB \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u2014 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u0985\u09AB\u09BF\u09B8 \u09A5\u09C7\u0995\u09C7 \u09B8\u0982\u0997\u09CD\u09B0\u09B9): ${couriers}
${config.headerNote || ""}`;
}

// src/utils/profitLoss.ts
var DEFAULT_MURI_KEYWORDS = "\u09AE\u09C1\u09A1\u09BC\u09BF,\u09AE\u09C1\u09DC\u09BF,muri,\u09AAuffed rice";
var DEFAULT_PROFIT_LOSS_COURIER_RULES = {
  // Latest Steadfast Courier Bangladesh standard rates (2025–2026)
  homeInsideHalfKg: 65,
  homeInsideDhaka: 75,
  homeSubDhaka: 105,
  homeOutsideHalfKg: 115,
  homeOutsideDhaka: 135,
  homeExtraPerKg: 20,
  // Point Delivery: category per-kg rates (editable anytime)
  pointCalcMode: "per_kg_category",
  pointGeneralPerKgRate: 5,
  pointMuriPerKgRate: 8,
  muriKeywords: DEFAULT_MURI_KEYWORDS,
  // Alternative fallback modes
  pointDiscountFlat: 15,
  pointDiscountPct: 20,
  pointFlatInside: 60,
  pointFlatOutside: 120,
  pointPerKgExtra: 0,
  packagingPerOrder: 0,
  codChargePercent: 1
};
var DEFAULT_PROFIT_LOSS_CONFIG = {
  courierRules: { ...DEFAULT_PROFIT_LOSS_COURIER_RULES },
  dailyEntries: {},
  orderOverrides: {},
  productCostOverrides: {}
};
function clampNonNeg(val, fallback = 0, max = 5e7) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(max, Math.round(n * 100) / 100);
}
function clampOptionalNonNeg(val, max = 5e7) {
  if (val === void 0 || val === null || val === "") return void 0;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return void 0;
  return Math.min(max, Math.round(n * 100) / 100);
}
function sanitizeCalcMode(val) {
  if (val === "per_kg_category" || val === "discount_pct" || val === "flat" || val === "discount_flat") {
    return val;
  }
  return "per_kg_category";
}
function normalizeProfitLossConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const r = src.courierRules && typeof src.courierRules === "object" ? src.courierRules : {};
  const d = DEFAULT_PROFIT_LOSS_COURIER_RULES;
  const muriKeywordsRaw = typeof r.muriKeywords === "string" && r.muriKeywords.trim() ? r.muriKeywords.trim().slice(0, 200) : d.muriKeywords;
  const courierRules = {
    homeInsideHalfKg: Math.round(clampNonNeg(r.homeInsideHalfKg, d.homeInsideHalfKg, 5e4)),
    homeInsideDhaka: Math.round(clampNonNeg(r.homeInsideDhaka, d.homeInsideDhaka, 5e4)),
    homeSubDhaka: Math.round(clampNonNeg(r.homeSubDhaka, d.homeSubDhaka, 5e4)),
    homeOutsideHalfKg: Math.round(clampNonNeg(r.homeOutsideHalfKg, d.homeOutsideHalfKg, 5e4)),
    homeOutsideDhaka: Math.round(clampNonNeg(r.homeOutsideDhaka, d.homeOutsideDhaka, 5e4)),
    homeExtraPerKg: Math.round(clampNonNeg(r.homeExtraPerKg, d.homeExtraPerKg, 5e3)),
    pointCalcMode: sanitizeCalcMode(r.pointCalcMode),
    pointGeneralPerKgRate: clampNonNeg(r.pointGeneralPerKgRate, d.pointGeneralPerKgRate, 5e3),
    pointMuriPerKgRate: clampNonNeg(r.pointMuriPerKgRate, d.pointMuriPerKgRate, 5e3),
    muriKeywords: muriKeywordsRaw,
    pointDiscountFlat: Math.round(clampNonNeg(r.pointDiscountFlat, d.pointDiscountFlat, 5e4)),
    pointDiscountPct: Math.min(95, clampNonNeg(r.pointDiscountPct, d.pointDiscountPct, 95)),
    pointFlatInside: Math.round(clampNonNeg(r.pointFlatInside, d.pointFlatInside, 5e4)),
    pointFlatOutside: Math.round(clampNonNeg(r.pointFlatOutside, d.pointFlatOutside, 5e4)),
    pointPerKgExtra: clampNonNeg(r.pointPerKgExtra, d.pointPerKgExtra, 5e3),
    packagingPerOrder: Math.round(clampNonNeg(r.packagingPerOrder, d.packagingPerOrder, 5e4)),
    codChargePercent: Math.min(20, clampNonNeg(r.codChargePercent, d.codChargePercent, 20))
  };
  const dailyEntries = {};
  if (src.dailyEntries && typeof src.dailyEntries === "object") {
    const keys = Object.keys(src.dailyEntries).slice(-400);
    for (const k of keys) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const e = src.dailyEntries[k];
      if (!e || typeof e !== "object") continue;
      const courierAdj = clampOptionalNonNeg(e.courierAdjustment);
      dailyEntries[k] = {
        date: k,
        fbAdCost: Math.round(clampNonNeg(e.fbAdCost, 0)),
        extraCost: Math.round(clampNonNeg(e.extraCost, 0)),
        ...typeof e.extraNote === "string" && e.extraNote.trim() ? { extraNote: e.extraNote.trim().slice(0, 160) } : {},
        ...courierAdj !== void 0 ? { courierAdjustment: Math.round(courierAdj) } : {}
      };
    }
  }
  const orderOverrides = {};
  if (src.orderOverrides && typeof src.orderOverrides === "object") {
    const keys = Object.keys(src.orderOverrides).slice(-1e3);
    for (const oid of keys) {
      const o = src.orderOverrides[oid];
      if (!o || typeof o !== "object") continue;
      const at = clampOptionalNonNeg(o.actualTotal);
      const cc = clampOptionalNonNeg(o.courierCost);
      const ec = clampOptionalNonNeg(o.extraCost);
      const deliveryMode = o.deliveryMode === "point" || o.deliveryMode === "home" ? o.deliveryMode : void 0;
      const channel = o.channel === "wholesale" || o.channel === "retail" ? o.channel : void 0;
      if (at === void 0 && cc === void 0 && ec === void 0 && !deliveryMode && !channel) continue;
      orderOverrides[String(oid).slice(0, 128)] = {
        orderId: String(oid).slice(0, 128),
        ...at !== void 0 ? { actualTotal: Math.round(at) } : {},
        ...cc !== void 0 ? { courierCost: Math.round(cc) } : {},
        ...ec !== void 0 ? { extraCost: Math.round(ec) } : {},
        ...deliveryMode ? { deliveryMode } : {},
        ...channel ? { channel } : {}
      };
    }
  }
  const productCostOverrides = {};
  if (src.productCostOverrides && typeof src.productCostOverrides === "object") {
    const keys = Object.keys(src.productCostOverrides).slice(-500);
    for (const k of keys) {
      const val = clampOptionalNonNeg(src.productCostOverrides[k], 1e7);
      if (val !== void 0 && val > 0) {
        productCostOverrides[String(k).slice(0, 160)] = val;
      }
    }
  }
  return {
    courierRules,
    dailyEntries,
    orderOverrides,
    productCostOverrides,
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt.slice(0, 60) : void 0
  };
}

// src/utils/inventory.ts
var DEFAULT_INVENTORY_CONFIG = {
  suppliers: [],
  itemStates: [],
  purchases: [],
  payments: [],
  movements: [],
  returns: [],
  orderPurchases: [],
  deductedOrderIds: []
};
var MAX_INVENTORY_SUPPLIERS = 100;
var MAX_INVENTORY_ITEM_STATES = 200;
var MAX_INVENTORY_PURCHASES = 300;
var MAX_INVENTORY_PAYMENTS = 300;
var MAX_INVENTORY_MOVEMENTS = 400;
var MAX_INVENTORY_RETURNS = 200;
var MAX_INVENTORY_ORDER_PURCHASES = 300;
var MAX_DEDUCTED_ORDER_IDS = 500;
function getDhakaDateStr(dateInput = /* @__PURE__ */ new Date()) {
  const dt = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (!Number.isFinite(dt.getTime())) return getDhakaDateStr(/* @__PURE__ */ new Date());
  const dhakaMs = dt.getTime() + 6 * 60 * 60 * 1e3;
  return new Date(dhakaMs).toISOString().slice(0, 10);
}
function roundQty(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 1e3) / 1e3;
}
function roundMoney(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n * 100) / 100);
}
function sanitizeInventoryUnit(raw) {
  if (raw === "l" || raw === "pcs" || raw === "kg") return raw;
  return "kg";
}
function inferProductUnit(product) {
  if (!product) return "kg";
  try {
    const spec = parseProductMoqSpec(product);
    if (spec.unit === "l" || spec.unit === "pcs" || spec.unit === "kg") {
      return spec.unit;
    }
  } catch {
  }
  return "kg";
}
function sanitizeDateStr(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : getDhakaDateStr();
}
function sanitizeMovementType(raw) {
  if (raw === "purchase" || raw === "order_sale" || raw === "order_cancel" || raw === "return_good" || raw === "return_damaged" || raw === "manual_adjust") {
    return raw;
  }
  return "manual_adjust";
}
function sanitizePaymentStatus(raw, paid, total) {
  if (raw === "paid" || raw === "due" || raw === "partial") return raw;
  if (total <= 0 || paid >= total) return "paid";
  if (paid <= 0) return "due";
  return "partial";
}
function sanitizeMethod(raw) {
  if (raw === "bkash" || raw === "nagad" || raw === "bank") return raw;
  return "cash";
}
function sanitizeStockMode(raw) {
  return raw === "supplier" ? "supplier" : "own";
}
function sanitizeSourcingSource(raw) {
  return raw === "own_stock" ? "own_stock" : "supplier";
}
function sanitizeReturnDisposition(raw) {
  if (raw === "restock_good" || raw === "damaged" || raw === "returned_to_supplier") {
    return raw;
  }
  return "none";
}
function trimText(raw, max) {
  return typeof raw === "string" ? raw.trim().slice(0, max) : "";
}
function normalizeInventoryConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const suppliers = Array.isArray(src.suppliers) ? src.suppliers.filter((s) => s && typeof s === "object" && String(s.id || "").trim() && String(s.name || "").trim()).slice(0, MAX_INVENTORY_SUPPLIERS).map((s) => ({
    id: trimText(s.id, 80),
    name: trimText(s.name, 100),
    phone: trimText(s.phone, 30),
    address: trimText(s.address, 200),
    note: trimText(s.note, 250),
    createdAt: trimText(s.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString()
  })) : [];
  const seenStateIds = /* @__PURE__ */ new Set();
  const itemStates = Array.isArray(src.itemStates) ? src.itemStates.filter((it) => it && typeof it === "object" && String(it.productId || "").trim()).slice(0, MAX_INVENTORY_ITEM_STATES).reduce((acc, it) => {
    const pid = trimText(it.productId, 128);
    if (!pid || seenStateIds.has(pid)) return acc;
    seenStateIds.add(pid);
    acc.push({
      productId: pid,
      currentStock: Math.max(0, roundQty(it.currentStock, 0)),
      unit: sanitizeInventoryUnit(it.unit),
      lowStockThreshold: Math.max(0, roundQty(it.lowStockThreshold, 0)),
      avgCostPrice: roundMoney(it.avgCostPrice, 0),
      stockMode: sanitizeStockMode(it.stockMode),
      markedOutOfStock: Boolean(it.markedOutOfStock),
      updatedAt: trimText(it.updatedAt, 60) || void 0
    });
    return acc;
  }, []) : [];
  const purchases = Array.isArray(src.purchases) ? src.purchases.filter((p) => p && typeof p === "object" && String(p.id || "").trim()).slice(0, MAX_INVENTORY_PURCHASES).map((p) => {
    const qty = Math.max(0, roundQty(p.quantity, 0));
    const unitCost = roundMoney(p.unitCost, 0);
    const totalCost = roundMoney(p.totalCost ?? qty * unitCost, 0);
    const paidAmount = Math.min(totalCost, roundMoney(p.paidAmount, 0));
    const dueAmount = Math.max(0, roundMoney(totalCost - paidAmount, 0));
    return {
      id: trimText(p.id, 80),
      createdAt: trimText(p.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString(),
      date: sanitizeDateStr(p.date),
      supplierId: trimText(p.supplierId, 80),
      supplierName: trimText(p.supplierName, 100) || "\u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0995\u09C7\u09A8\u09BE",
      productId: trimText(p.productId, 128),
      productName: trimText(p.productName, 120) || "\u09AA\u09A3\u09CD\u09AF",
      quantity: qty,
      unit: sanitizeInventoryUnit(p.unit),
      unitCost,
      totalCost,
      paidAmount,
      dueAmount,
      paymentStatus: sanitizePaymentStatus(p.paymentStatus, paidAmount, totalCost),
      note: trimText(p.note, 250)
    };
  }) : [];
  const payments = Array.isArray(src.payments) ? src.payments.filter((p) => p && typeof p === "object" && String(p.id || "").trim()).slice(0, MAX_INVENTORY_PAYMENTS).map((p) => ({
    id: trimText(p.id, 80),
    createdAt: trimText(p.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString(),
    date: sanitizeDateStr(p.date),
    supplierId: trimText(p.supplierId, 80),
    supplierName: trimText(p.supplierName, 100),
    amount: roundMoney(p.amount, 0),
    method: sanitizeMethod(p.method),
    note: trimText(p.note, 250)
  })) : [];
  const movements = Array.isArray(src.movements) ? src.movements.filter((m) => m && typeof m === "object" && String(m.id || "").trim()).slice(0, MAX_INVENTORY_MOVEMENTS).map((m) => ({
    id: trimText(m.id, 80),
    createdAt: trimText(m.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString(),
    date: sanitizeDateStr(m.date),
    type: sanitizeMovementType(m.type),
    productId: trimText(m.productId, 128),
    productName: trimText(m.productName, 120) || "\u09AA\u09A3\u09CD\u09AF",
    qtyDelta: roundQty(m.qtyDelta, 0),
    qtyAbs: Math.max(0, roundQty(m.qtyAbs, Math.abs(Number(m.qtyDelta) || 0))),
    unit: sanitizeInventoryUnit(m.unit),
    unitPrice: m.unitPrice !== void 0 ? roundMoney(m.unitPrice, 0) : void 0,
    totalValue: m.totalValue !== void 0 ? roundMoney(m.totalValue, 0) : void 0,
    orderId: trimText(m.orderId, 80) || void 0,
    orderCode: trimText(m.orderCode, 40) || void 0,
    note: trimText(m.note, 250)
  })) : [];
  const returns = Array.isArray(src.returns) ? src.returns.filter((r) => r && typeof r === "object" && String(r.id || "").trim()).slice(0, MAX_INVENTORY_RETURNS).map((r) => ({
    id: trimText(r.id, 80),
    createdAt: trimText(r.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString(),
    date: sanitizeDateStr(r.date),
    orderId: trimText(r.orderId, 80) || void 0,
    orderCode: trimText(r.orderCode, 40) || void 0,
    productId: trimText(r.productId, 128),
    productName: trimText(r.productName, 120) || "\u09AA\u09A3\u09CD\u09AF",
    quantity: Math.max(0, roundQty(r.quantity, 0)),
    unit: sanitizeInventoryUnit(r.unit),
    condition: r.condition === "damaged" ? "damaged" : "good",
    restocked: r.condition !== "damaged" && r.restocked !== false,
    note: trimText(r.note, 250)
  })) : [];
  const seenOrderPurchaseIds = /* @__PURE__ */ new Set();
  const orderPurchases = Array.isArray(src.orderPurchases) ? src.orderPurchases.filter((op) => op && typeof op === "object" && String(op.orderId || "").trim()).slice(0, MAX_INVENTORY_ORDER_PURCHASES).reduce((acc, op) => {
    const orderId = trimText(op.orderId, 80);
    if (!orderId || seenOrderPurchaseIds.has(orderId)) return acc;
    seenOrderPurchaseIds.add(orderId);
    const source = sanitizeSourcingSource(op.source);
    const returnDisposition = sanitizeReturnDisposition(op.returnDisposition);
    const items = Array.isArray(op.items) ? op.items.filter((it) => it && typeof it === "object").slice(0, 30).map((it) => {
      const qty = Math.max(0, roundQty(it.quantity, 0));
      const unitCost = source === "own_stock" ? 0 : roundMoney(it.unitCost, 0);
      const lineCost = source === "own_stock" ? 0 : roundMoney(qty * unitCost, 0);
      return {
        productId: trimText(it.productId, 128),
        productName: trimText(it.productName, 120) || "\u09AA\u09A3\u09CD\u09AF",
        quantity: qty,
        unit: sanitizeInventoryUnit(it.unit),
        unitCost,
        lineCost,
        restockedQty: Math.max(0, roundQty(it.restockedQty, 0))
      };
    }) : [];
    const totalCost = source === "own_stock" ? 0 : roundMoney(
      items.reduce((s, it) => s + it.lineCost, 0),
      0
    );
    const rawPaid = roundMoney(op.paidAmount, 0);
    const paidAmount = source === "own_stock" ? 0 : Math.min(totalCost, rawPaid);
    const dueAmount = source === "own_stock" || returnDisposition === "returned_to_supplier" ? 0 : Math.max(0, roundMoney(totalCost - paidAmount, 0));
    const paymentStatus = source === "own_stock" || returnDisposition === "returned_to_supplier" ? "paid" : sanitizePaymentStatus(op.paymentStatus, paidAmount, totalCost);
    acc.push({
      id: trimText(op.id, 80) || `op-${orderId.slice(0, 12)}`,
      orderId,
      orderCode: trimText(op.orderCode, 40) || orderId,
      orderDate: sanitizeDateStr(op.orderDate),
      customerName: trimText(op.customerName, 120) || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      source,
      supplierId: source === "supplier" ? trimText(op.supplierId, 80) : "",
      supplierName: source === "supplier" ? trimText(op.supplierName, 100) || "\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0" : "\u09A8\u09BF\u099C\u09C7\u09B0 \u09B8\u09CD\u099F\u0995",
      items,
      totalCost,
      saleTotal: roundMoney(op.saleTotal, 0),
      paidAmount,
      dueAmount,
      paymentStatus,
      paymentMethod: sanitizeMethod(op.paymentMethod),
      returnDisposition,
      note: trimText(op.note, 250),
      createdAt: trimText(op.createdAt, 60) || (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: trimText(op.updatedAt, 60) || (/* @__PURE__ */ new Date()).toISOString()
    });
    return acc;
  }, []) : [];
  const deductedOrderIds = Array.isArray(src.deductedOrderIds) ? Array.from(
    new Set(src.deductedOrderIds.map((id) => trimText(id, 80)).filter(Boolean))
  ).slice(-MAX_DEDUCTED_ORDER_IDS) : [];
  return {
    suppliers,
    itemStates,
    purchases,
    payments,
    movements,
    returns,
    orderPurchases,
    deductedOrderIds,
    updatedAt: trimText(src.updatedAt, 60) || void 0
  };
}
function getOrCreateItemState(config, product) {
  const existing = config.itemStates.find((it) => it.productId === product.id);
  if (existing) return existing;
  const created = {
    productId: product.id,
    currentStock: Math.max(0, roundQty(product.stock || 0, 0)),
    unit: inferProductUnit(product),
    lowStockThreshold: 0,
    avgCostPrice: 0,
    stockMode: "own",
    markedOutOfStock: false,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  config.itemStates.push(created);
  return created;
}
function matchProductForOrderItem(products, productId, productName) {
  if (productId) {
    const byId = products.find((p) => p.id === productId);
    if (byId) return byId;
  }
  const cleanName = (productName || "").trim().toLowerCase();
  if (!cleanName) return null;
  const exact = products.find((p) => p.name.trim().toLowerCase() === cleanName);
  if (exact) return exact;
  return products.find(
    (p) => cleanName.includes(p.name.trim().toLowerCase()) || p.name.trim().toLowerCase().includes(cleanName)
  ) || null;
}
function makeMoveId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
function applyOrderDeduction(rawConfig, order, products) {
  const config = normalizeInventoryConfig(rawConfig);
  if (!order.id || order.status === "cancelled") return { config, changed: false };
  if (config.deductedOrderIds.includes(order.id)) return { config, changed: false };
  const items = getEffectiveOrderItems(order);
  if (items.length === 0) return { config, changed: false };
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const dateStr = getDhakaDateStr(order.createdAt || nowIso);
  let matchedAny = false;
  for (const item of items) {
    const qty = Math.max(0, roundQty(item.quantity, 0));
    if (qty <= 0) continue;
    const prod = matchProductForOrderItem(products, item.productId, item.productName);
    const pid = prod ? prod.id : item.productId || `unmatched:${item.productName.slice(0, 40)}`;
    const unit = prod ? getOrCreateItemState(config, prod).unit : "kg";
    let qtyDelta = -qty;
    let isSupplierStock = false;
    if (prod) {
      const state = getOrCreateItemState(config, prod);
      if (state.stockMode === "supplier") {
        isSupplierStock = true;
        qtyDelta = 0;
      } else {
        state.currentStock = Math.max(0, roundQty(state.currentStock - qty, 0));
        state.updatedAt = nowIso;
      }
    }
    config.movements.unshift({
      id: makeMoveId("sale"),
      createdAt: nowIso,
      date: dateStr,
      type: "order_sale",
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note: isSupplierStock ? `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${order.orderCode} (${order.customerName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0"}) \u2022 \u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u09B8\u09CD\u099F\u0995` : `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${order.orderCode} (${order.customerName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0"})`
    });
    matchedAny = true;
  }
  if (matchedAny) {
    config.deductedOrderIds = [...config.deductedOrderIds, order.id].slice(-MAX_DEDUCTED_ORDER_IDS);
    config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    config.updatedAt = nowIso;
  }
  return { config, changed: matchedAny };
}
function restoreCancelledOrder(rawConfig, order, products) {
  const config = normalizeInventoryConfig(rawConfig);
  if (!order.id || !config.deductedOrderIds.includes(order.id)) {
    return { config, changed: false };
  }
  const items = getEffectiveOrderItems(order);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const dateStr = getDhakaDateStr(nowIso);
  for (const item of items) {
    const qty = Math.max(0, roundQty(item.quantity, 0));
    if (qty <= 0) continue;
    const prod = matchProductForOrderItem(products, item.productId, item.productName);
    const pid = prod ? prod.id : item.productId || `unmatched:${item.productName.slice(0, 40)}`;
    const unit = prod ? getOrCreateItemState(config, prod).unit : "kg";
    const originalSale = config.movements.find(
      (m) => m.type === "order_sale" && m.orderId === order.id && m.productId === pid
    );
    const deductedQty = originalSale && originalSale.qtyDelta < 0 ? Math.abs(originalSale.qtyDelta) : 0;
    if (prod && deductedQty > 0) {
      const state = getOrCreateItemState(config, prod);
      state.currentStock = Math.max(0, roundQty(state.currentStock + deductedQty, 0));
      state.updatedAt = nowIso;
    }
    config.movements.unshift({
      id: makeMoveId("cancel"),
      createdAt: nowIso,
      date: dateStr,
      type: "order_cancel",
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta: deductedQty,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note: deductedQty > 0 ? `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CD\u09AF\u09BE\u09A8\u09B8\u09C7\u09B2 \u09AB\u09C7\u09B0\u09A4 (${order.orderCode})` : `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CD\u09AF\u09BE\u09A8\u09B8\u09C7\u09B2 (${order.orderCode}) \u2022 \u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u09B8\u09CD\u099F\u0995`
    });
  }
  config.deductedOrderIds = config.deductedOrderIds.filter((id) => id !== order.id);
  config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
  config.updatedAt = nowIso;
  return { config, changed: true };
}
function upsertOrderPurchaseAtomic(rawConfig, input, order, products) {
  const config = normalizeInventoryConfig(rawConfig);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const list = [...config.orderPurchases || []];
  const prevIdx = list.findIndex((op) => op.orderId === order.id);
  const prev = prevIdx >= 0 ? list[prevIdx] : null;
  if (prev) {
    for (const prevItem of prev.items) {
      const prevRestocked = Math.max(0, roundQty(prevItem.restockedQty || 0, 0));
      if (prevRestocked > 0 && prevItem.productId) {
        const prod = products.find((p) => p.id === prevItem.productId);
        if (prod) {
          const st = getOrCreateItemState(config, prod);
          st.currentStock = Math.max(0, roundQty(st.currentStock - prevRestocked, 0));
          st.updatedAt = nowIso;
        }
      }
    }
  }
  const source = sanitizeSourcingSource(input.source);
  const returnDisposition = sanitizeReturnDisposition(input.returnDisposition);
  const supplierId = source === "supplier" ? trimText(input.supplierId, 80) : "";
  const supplier = supplierId ? config.suppliers.find((s) => s.id === supplierId) : void 0;
  const supplierName = source === "supplier" ? supplier?.name || trimText(input.supplierName, 100) || "\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 (\u09A8\u09BE\u09AE \u09A8\u09C7\u0987)" : "\u09A8\u09BF\u099C\u09C7\u09B0 \u09B8\u09CD\u099F\u0995";
  const items = (input.items || []).slice(0, 30).map((it) => {
    const qty = Math.max(0, roundQty(it.quantity, 0));
    const matched = matchProductForOrderItem(products, it.productId, it.productName);
    const pid = matched ? matched.id : trimText(it.productId, 128);
    const pname = matched ? matched.name : trimText(it.productName, 120) || "\u09AA\u09A3\u09CD\u09AF";
    const unit = sanitizeInventoryUnit(it.unit);
    const unitCost = source === "own_stock" ? 0 : roundMoney(it.unitCost, 0);
    const lineCost = source === "own_stock" ? 0 : roundMoney(qty * unitCost, 0);
    let restockedQty = 0;
    if (returnDisposition === "restock_good" && qty > 0 && matched) {
      const st = getOrCreateItemState(config, matched);
      st.currentStock = Math.max(0, roundQty(st.currentStock + qty, 0));
      st.updatedAt = nowIso;
      restockedQty = qty;
    }
    return {
      productId: pid,
      productName: pname,
      quantity: qty,
      unit,
      unitCost,
      lineCost,
      restockedQty
    };
  }).filter((it) => it.quantity > 0);
  const totalCost = source === "own_stock" ? 0 : roundMoney(
    items.reduce((s, it) => s + it.lineCost, 0),
    0
  );
  let paidAmount = 0;
  if (source === "supplier") {
    if (input.paymentStatus === "paid") {
      paidAmount = totalCost;
    } else if (input.paymentStatus === "partial") {
      paidAmount = Math.min(totalCost, roundMoney(input.paidAmount, 0));
    } else {
      paidAmount = 0;
    }
  }
  const dueAmount = source === "own_stock" || returnDisposition === "returned_to_supplier" ? 0 : Math.max(0, roundMoney(totalCost - paidAmount, 0));
  const paymentStatus = source === "own_stock" || returnDisposition === "returned_to_supplier" ? "paid" : totalCost <= 0 || paidAmount >= totalCost ? "paid" : paidAmount <= 0 ? "due" : "partial";
  const effectiveItemSum = getEffectiveOrderItems(order).reduce(
    (s, it) => s + (it.quantity || 0) * (it.unitPrice || 0),
    0
  );
  const saleTotal = roundMoney(
    effectiveItemSum > 0 ? effectiveItemSum : Math.max(0, (order.totalAmount || 0) - (order.deliveryCharge || 0)),
    0
  );
  const record = {
    id: prev?.id || `op-${order.id.slice(0, 14)}`,
    orderId: order.id,
    orderCode: order.orderCode || order.id,
    orderDate: getDhakaDateStr(order.createdAt || nowIso),
    customerName: trimText(order.customerName || order.senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0", 120),
    source,
    supplierId,
    supplierName,
    items,
    totalCost,
    saleTotal,
    paidAmount,
    dueAmount,
    paymentStatus,
    paymentMethod: sanitizeMethod(input.paymentMethod),
    returnDisposition,
    note: trimText(input.note, 250),
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso
  };
  if (prevIdx >= 0) {
    list[prevIdx] = record;
  } else {
    list.unshift(record);
  }
  config.orderPurchases = list.slice(0, MAX_INVENTORY_ORDER_PURCHASES);
  const prevDisp = prev?.returnDisposition || "none";
  if (returnDisposition !== prevDisp && (returnDisposition === "restock_good" || returnDisposition === "damaged")) {
    const moveDate = getDhakaDateStr(nowIso);
    for (const it of items) {
      config.movements.unshift({
        id: makeMoveId(returnDisposition === "restock_good" ? "oretg" : "oretd"),
        createdAt: nowIso,
        date: moveDate,
        type: returnDisposition === "restock_good" ? "return_good" : "return_damaged",
        productId: it.productId || `unmatched:${it.productName.slice(0, 40)}`,
        productName: it.productName,
        qtyDelta: returnDisposition === "restock_good" ? it.quantity : 0,
        qtyAbs: it.quantity,
        unit: it.unit,
        orderId: order.id,
        orderCode: order.orderCode,
        note: returnDisposition === "restock_good" ? `\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AB\u09C7\u09B0\u09A4: \u09A0\u09BF\u0995 \u0986\u099B\u09C7 (\u09B8\u09CD\u099F\u0995\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4) \u2014 ${order.orderCode}` : `\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AB\u09C7\u09B0\u09A4: \u09A8\u09B7\u09CD\u099F (\u09B8\u09CD\u099F\u0995\u09C7 \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF) \u2014 ${order.orderCode}`
      });
    }
    config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
  }
  config.updatedAt = nowIso;
  return config;
}
function deleteOrderPurchaseAtomic(rawConfig, orderId, products) {
  const config = normalizeInventoryConfig(rawConfig);
  const list = [...config.orderPurchases || []];
  const prev = list.find((op) => op.orderId === orderId);
  if (!prev) return config;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const prevItem of prev.items) {
    const prevRestocked = Math.max(0, roundQty(prevItem.restockedQty || 0, 0));
    if (prevRestocked > 0 && prevItem.productId) {
      const prod = products.find((p) => p.id === prevItem.productId);
      if (prod) {
        const st = getOrCreateItemState(config, prod);
        st.currentStock = Math.max(0, roundQty(st.currentStock - prevRestocked, 0));
        st.updatedAt = nowIso;
      }
    }
  }
  config.orderPurchases = list.filter((op) => op.orderId !== orderId);
  config.updatedAt = nowIso;
  return config;
}

// server.ts
var PRIMARY_OWNER_EMAIL = (process.env.ADMIN_OWNER_EMAIL?.trim() || "techpointitbd@gmail.com").toLowerCase();
var DEFAULT_WORKSPACE_ID = "main-shop";
var PORT = Number(process.env.PORT) || 3e3;
var DATA_DIR = path2.resolve(process.cwd(), "data");
var STORE_FILE = path2.join(DATA_DIR, "store.json");
var STORE_BACKUP_FILE = path2.join(DATA_DIR, "store.backup.json");
var BACKUP_DIR = path2.join(DATA_DIR, "backups");
var MAX_LOGS = 200;
var MAX_ORDERS = 2500;
var MAX_ESCALATIONS = 300;
var MAX_CUSTOMERS = 5e3;
var MAX_CUSTOMER_MESSAGES = 40;
var CONVERSATION_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var MAX_CONVERSATION_TURNS = 20;
function createDefaultMetaCloud() {
  return {
    verifyToken: `barta_${crypto2.randomBytes(12).toString("hex")}`,
    pages: [],
    lastVerifyAt: null,
    verifyCount: 0,
    lastVerifyError: null,
    lastWebhookAt: null,
    webhookCount: 0,
    lastWebhookObject: null,
    lastWebhookPageId: null,
    lastWebhookSummary: null
  };
}
function createDefaultReplyStats() {
  return {
    localRepliesCount: 0,
    aiRepliesCount: 0,
    fallbackRepliesCount: 0,
    lastProvider: "gemini"
  };
}
function createDefaultTeamMembers() {
  return [
    {
      email: PRIMARY_OWNER_EMAIL,
      displayName: "\u09AE\u09C2\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8",
      role: "owner",
      active: true,
      addedBy: PRIMARY_OWNER_EMAIL,
      createdAt: "2025-01-01T00:00:00.000Z"
    }
  ];
}
function todayIsoDate() {
  const nowDhaka = new Date(Date.now() + 6 * 60 * 60 * 1e3);
  return nowDhaka.toISOString().slice(0, 10);
}
function addDaysToIsoDate(baseIso, days) {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? baseIso : todayIsoDate();
  const [y, m, d] = safeBase.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}
function normalizeIsoDate(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : "";
}
function normalizeWorkspaceStatus(raw, active) {
  if (raw === "active" || raw === "paused" || raw === "suspended") return raw;
  return active ? "active" : "paused";
}
function generateShopAccessToken() {
  return `shop_${crypto2.randomBytes(24).toString("hex")}`;
}
function isValidShopAccessToken(raw) {
  return typeof raw === "string" && /^shop_[a-fA-F0-9]{24,96}$/.test(raw.trim());
}
function normalizeWorkspace(raw) {
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `shop-${crypto2.randomBytes(4).toString("hex")}`;
  const isPrimary = id === DEFAULT_WORKSPACE_ID;
  const active = raw.status ? raw.status === "active" : raw.active !== false;
  const status = normalizeWorkspaceStatus(raw.status, active);
  const accessToken = isPrimary ? void 0 : isValidShopAccessToken(raw.accessToken) ? raw.accessToken.trim() : generateShopAccessToken();
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : "\u09A8\u09A4\u09C1\u09A8 \u09B6\u09AA",
    ownerEmail: typeof raw.ownerEmail === "string" ? raw.ownerEmail.trim().toLowerCase() : "",
    createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : (/* @__PURE__ */ new Date()).toISOString(),
    active: status === "active",
    phone: typeof raw.phone === "string" ? raw.phone.trim().slice(0, 30) : "",
    planName: typeof raw.planName === "string" && raw.planName.trim() ? raw.planName.trim().slice(0, 40) : "\u09AE\u09BE\u09B8\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB",
    monthlyFee: Math.max(0, Math.round(Number(raw.monthlyFee) || 0)),
    balanceDue: Math.max(0, Math.round(Number(raw.balanceDue) || 0)),
    totalPaid: Math.max(0, Math.round(Number(raw.totalPaid) || 0)),
    ...typeof raw.lastPaymentAt === "string" && raw.lastPaymentAt ? { lastPaymentAt: raw.lastPaymentAt } : {},
    ...typeof raw.lastPaymentNote === "string" && raw.lastPaymentNote ? { lastPaymentNote: raw.lastPaymentNote.slice(0, 160) } : {},
    expiresAt: normalizeIsoDate(raw.expiresAt),
    reminderDaysBefore: Math.min(60, Math.max(0, Math.round(Number(raw.reminderDaysBefore ?? 7)))),
    autoSuspendOnExpiry: raw.autoSuspendOnExpiry !== false,
    status,
    notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 400) : "",
    ...typeof raw.lastReminderSentAt === "string" && raw.lastReminderSentAt ? { lastReminderSentAt: raw.lastReminderSentAt } : {},
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    ...accessToken ? { accessToken } : {}
  };
}
function createDefaultWorkspaces() {
  return [
    normalizeWorkspace({
      id: DEFAULT_WORKSPACE_ID,
      name: "\u09AE\u09C2\u09B2 \u09B6\u09AA",
      ownerEmail: PRIMARY_OWNER_EMAIL,
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "",
      active: true,
      planName: "\u09AE\u09C2\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995 (\u09B2\u09BE\u0987\u09AB\u099F\u09BE\u0987\u09AE)",
      monthlyFee: 0,
      balanceDue: 0,
      totalPaid: 0,
      expiresAt: "",
      reminderDaysBefore: 7,
      autoSuspendOnExpiry: false,
      status: "active"
    })
  ];
}
function createDefaultPhoneBridge() {
  return {
    enabled: true,
    pairingToken: crypto2.randomBytes(12).toString("hex"),
    ignoreGroups: true,
    cooldownSeconds: 0,
    allowWhatsapp: false,
    allowWhatsappBusiness: true,
    allowMessenger: false,
    allowMetaBusiness: true,
    allowedPages: "",
    ignoredContacts: "",
    lastPingAt: null,
    lastSender: null,
    lastApp: null,
    updatedAt: ""
  };
}
var DEFAULT_STORE = {
  // Never ship hardcoded demo products — real catalog data always restores from permanent cloud storage
  products: [],
  settings: {
    shopName: "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB",
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u098F\u09AC\u0982 \u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7 \u09E8\u2013\u09E9 \u0995\u09BE\u09B0\u09CD\u09AF\u09A6\u09BF\u09AC\u09B8",
    paymentMethods: "\u0995\u09CD\u09AF\u09BE\u09B6 \u0985\u09A8 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09AA\u09A3\u09CD\u09AF \u09A6\u09C7\u0996\u09C7 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F), \u09AC\u09BF\u0995\u09BE\u09B6 \u098F\u09AC\u0982 \u09A8\u0997\u09A6",
    orderPhone: "",
    replyTone: "friendly",
    fallbackInstruction: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09A4\u09C7 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE, \u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u098F\u09AC\u0982 \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u099A\u09BE\u0987\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964 \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09CD\u099F\u0995\u09C7 \u09A8\u09BE \u09A5\u09BE\u0995\u09B2\u09C7 \u09A4\u09BE \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09AA\u09CD\u09B0\u09BF-\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AC\u09BE \u09AC\u09BF\u0995\u09B2\u09CD\u09AA \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u0995\u09A5\u09BE \u09AC\u09B2\u09AC\u09C7\u09A8\u0964",
    knowledgeParagraph: "",
    autoReplyEnabled: true,
    zeroTokenEnabled: true,
    quickReplies: [],
    preferredAiOrder: ["gemini", "openrouter", "groq", "openai", "deepseek"],
    updatedAt: ""
  },
  logs: [],
  orders: [],
  escalations: [],
  customers: {},
  orderCounter: 1001,
  phoneBridge: createDefaultPhoneBridge(),
  teamMembers: createDefaultTeamMembers(),
  workspaces: createDefaultWorkspaces(),
  replyStats: createDefaultReplyStats(),
  metaCloud: createDefaultMetaCloud(),
  integrations: createDefaultExternalIntegrations(),
  deletedProductIds: [],
  deletedOrderIds: [],
  wholesaleConfig: structuredClone(DEFAULT_WHOLESALE_CONFIG),
  inventoryConfig: structuredClone(DEFAULT_INVENTORY_CONFIG),
  financeConfig: structuredClone(DEFAULT_PROFIT_LOSS_CONFIG)
};
function ensureStoreFile() {
  try {
    if (!fs2.existsSync(DATA_DIR)) {
      fs2.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs2.existsSync(STORE_FILE)) {
      if (fs2.existsSync(STORE_BACKUP_FILE)) {
        const backupRaw = fs2.readFileSync(STORE_BACKUP_FILE, "utf-8");
        JSON.parse(backupRaw);
        fs2.writeFileSync(STORE_FILE, backupRaw, "utf-8");
      } else {
        const fresh = structuredClone(DEFAULT_STORE);
        fresh.phoneBridge = createDefaultPhoneBridge();
        fs2.writeFileSync(STORE_FILE, JSON.stringify(fresh, null, 2), "utf-8");
        fs2.writeFileSync(STORE_BACKUP_FILE, JSON.stringify(fresh, null, 2), "utf-8");
        return fresh;
      }
    }
    let raw = fs2.readFileSync(STORE_FILE, "utf-8");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      if (fs2.existsSync(STORE_BACKUP_FILE)) {
        console.error("Primary store.json corrupted; recovering automatically from store.backup.json");
        raw = fs2.readFileSync(STORE_BACKUP_FILE, "utf-8");
        parsed = JSON.parse(raw);
        fs2.writeFileSync(STORE_FILE, raw, "utf-8");
      } else {
        throw new Error("store.json corrupted and no backup copy found");
      }
    }
    const bridge = parsed.phoneBridge ? {
      ...createDefaultPhoneBridge(),
      ...parsed.phoneBridge,
      allowWhatsapp: false,
      allowMessenger: false,
      allowMetaBusiness: parsed.phoneBridge.allowMetaBusiness !== false
    } : createDefaultPhoneBridge();
    if (!bridge.pairingToken) {
      bridge.pairingToken = crypto2.randomBytes(12).toString("hex");
    }
    const teamMembers = Array.isArray(parsed.teamMembers) && parsed.teamMembers.length > 0 ? parsed.teamMembers : createDefaultTeamMembers();
    if (!teamMembers.some((m) => m.email.toLowerCase() === PRIMARY_OWNER_EMAIL)) {
      teamMembers.unshift(createDefaultTeamMembers()[0]);
    }
    return {
      products: Array.isArray(parsed.products) ? parsed.products : structuredClone(DEFAULT_STORE.products),
      settings: parsed.settings ? {
        ...DEFAULT_STORE.settings,
        ...parsed.settings,
        knowledgeParagraph: parsed.settings.knowledgeParagraph || "",
        zeroTokenEnabled: parsed.settings.zeroTokenEnabled !== false,
        quickReplies: Array.isArray(parsed.settings.quickReplies) ? parsed.settings.quickReplies : [],
        preferredAiOrder: Array.isArray(parsed.settings.preferredAiOrder) && parsed.settings.preferredAiOrder.length > 0 ? parsed.settings.preferredAiOrder : ["gemini", "openrouter", "groq", "openai", "deepseek"]
      } : structuredClone(DEFAULT_STORE.settings),
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      escalations: Array.isArray(parsed.escalations) ? parsed.escalations : [],
      customers: parsed.customers && typeof parsed.customers === "object" && !Array.isArray(parsed.customers) ? parsed.customers : {},
      orderCounter: typeof parsed.orderCounter === "number" && parsed.orderCounter >= 1001 ? parsed.orderCounter : 1001,
      phoneBridge: bridge,
      teamMembers,
      workspaces: Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0 ? parsed.workspaces.map((w) => normalizeWorkspace(w)) : createDefaultWorkspaces(),
      replyStats: parsed.replyStats ? { ...createDefaultReplyStats(), ...parsed.replyStats } : createDefaultReplyStats(),
      metaCloud: parsed.metaCloud && typeof parsed.metaCloud === "object" ? {
        verifyToken: typeof parsed.metaCloud.verifyToken === "string" && parsed.metaCloud.verifyToken.trim().length >= 8 ? parsed.metaCloud.verifyToken.trim() : createDefaultMetaCloud().verifyToken,
        pages: Array.isArray(parsed.metaCloud.pages) ? parsed.metaCloud.pages.filter((p) => Boolean(p && p.id && p.accessToken)) : [],
        lastVerifyAt: typeof parsed.metaCloud.lastVerifyAt === "string" ? parsed.metaCloud.lastVerifyAt : null,
        verifyCount: typeof parsed.metaCloud.verifyCount === "number" ? parsed.metaCloud.verifyCount : 0,
        lastVerifyError: typeof parsed.metaCloud.lastVerifyError === "string" ? parsed.metaCloud.lastVerifyError : null,
        lastWebhookAt: typeof parsed.metaCloud.lastWebhookAt === "string" ? parsed.metaCloud.lastWebhookAt : null,
        webhookCount: typeof parsed.metaCloud.webhookCount === "number" ? parsed.metaCloud.webhookCount : 0,
        lastWebhookObject: typeof parsed.metaCloud.lastWebhookObject === "string" ? parsed.metaCloud.lastWebhookObject : null,
        lastWebhookPageId: typeof parsed.metaCloud.lastWebhookPageId === "string" ? parsed.metaCloud.lastWebhookPageId : null,
        lastWebhookSummary: typeof parsed.metaCloud.lastWebhookSummary === "string" ? parsed.metaCloud.lastWebhookSummary : null
      } : createDefaultMetaCloud(),
      integrations: normalizeExternalIntegrations(parsed.integrations),
      deletedProductIds: Array.isArray(parsed.deletedProductIds) ? parsed.deletedProductIds.map((x) => String(x || "")).filter(Boolean).slice(-500) : [],
      deletedOrderIds: Array.isArray(parsed.deletedOrderIds) ? parsed.deletedOrderIds.map((x) => String(x || "")).filter(Boolean).slice(-500) : [],
      wholesaleConfig: normalizeWholesaleConfig(parsed.wholesaleConfig),
      inventoryConfig: normalizeInventoryConfig(parsed.inventoryConfig),
      financeConfig: normalizeProfitLossConfig(parsed.financeConfig)
    };
  } catch (err) {
    console.error("Failed to read store.json, using defaults:", err);
    return structuredClone(DEFAULT_STORE);
  }
}
var store = ensureStoreFile();
function cleanParsedCustomerName(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  s = s.replace(/^[•\-*\s]+/, "");
  s = s.replace(/^(?:কাস্টমার(?:ের)?\s*নাম|নাম|name)\s*[:\-–=]?\s+/i, "");
  s = s.split(/\s+(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location|মোবাইল(?:\s*নম্বর|\s*নাম্বার)?|ফোন(?:\s*নম্বর|\s*নাম্বার)?|phone|নম্বর|নাম্বার|বিশেষ\s*নোট|নোট|note|ডিসকাউন্ট|ছাড়|discount|ডেলিভারি\s*চার্জ)(?=\s|$|[:\-–=.,;|।])/i)[0];
  s = s.split(/(?:\+?88)?0?1[3-9]\d{8}|(?:০১)[৩-৯][০-৯]{8}/)[0];
  s = s.replace(/[,;|।\-–:]+$/g, "").trim();
  if (/^\d{6,}$/.test(bnDigitsToAscii(s).replace(/\D+/g, ""))) return "";
  return s.slice(0, 80);
}
function cleanParsedAddress(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  s = s.replace(/^[•\-*\s]+/, "");
  s = s.replace(/^(?:(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location)\s*[:\-–=]?\s+)+/i, "");
  s = s.split(/\s+(?:মোবাইল(?:\s*নম্বর|\s*নাম্বার)?|ফোন(?:\s*নম্বর|\s*নাম্বার)?|phone|নম্বর|নাম্বার|কাস্টমার(?:ের)?\s*নাম|বিশেষ\s*নোট|নোট|note|ডিসকাউন্ট|ছাড়|discount|ডেলিভারি\s*চার্জ)(?=\s|$|[:\-–=.,;|।])/i)[0];
  s = stripBdPhonesFromText(s);
  s = s.replace(/[,;|।\-–:\s]+$/g, "").replace(/\s{2,}/g, " ").trim();
  return s.slice(0, 260);
}
function syncOrderCounterAndDeduplicateCodes() {
  let maxNum = 1e3;
  for (const o of store.orders) {
    const m = String(o.orderCode || "").match(/(\d+)$/);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let changed = false;
  if (!Number.isFinite(store.orderCounter) || store.orderCounter <= maxNum) {
    store.orderCounter = maxNum + 1;
    changed = true;
  }
  const byCode = /* @__PURE__ */ new Map();
  for (const o of store.orders) {
    const code = String(o.orderCode || "").trim().toUpperCase();
    if (!code) continue;
    const arr = byCode.get(code) || [];
    arr.push(o);
    byCode.set(code, arr);
  }
  for (const [, dupes] of byCode) {
    if (dupes.length <= 1) continue;
    dupes.sort((a, b) => {
      const aHasCourier = Boolean(a.consignmentId || a.trackingCode);
      const bHasCourier = Boolean(b.consignmentId || b.trackingCode);
      if (aHasCourier !== bHasCourier) return aHasCourier ? -1 : 1;
      return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });
    for (let i = 1; i < dupes.length; i++) {
      dupes[i].orderCode = `ORD-${store.orderCounter}`;
      store.orderCounter += 1;
      changed = true;
    }
  }
  for (const o of store.orders) {
    const rawName = String(o.customerName || "");
    if (/\s+ঠিকানা\s+/i.test(rawName)) {
      const splitIdx = rawName.search(/\s+ঠিকানা\s+/i);
      const extractedName = cleanParsedCustomerName(rawName.slice(0, splitIdx));
      const extractedAddr = cleanParsedAddress(rawName.slice(splitIdx));
      if (extractedName && extractedName !== o.customerName) {
        o.customerName = extractedName;
        changed = true;
      }
      if (!o.address && extractedAddr) {
        o.address = extractedAddr;
        changed = true;
      }
    }
    const cleanedAddr = cleanParsedAddress(o.address);
    if (cleanedAddr && cleanedAddr !== o.address && /^(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address)\s*[:\-–=]?\s+/i.test(o.address || "")) {
      o.address = cleanedAddr;
      changed = true;
    }
  }
  return changed;
}
function allocateUniqueOrderCode() {
  const existingCodes = new Set(
    store.orders.map((o) => String(o.orderCode || "").trim().toUpperCase())
  );
  let maxNum = Math.max(1e3, (Number(store.orderCounter) || 1001) - 1);
  for (const code of existingCodes) {
    const m = code.match(/(\d+)$/);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (existingCodes.has(`ORD-${candidate}`)) {
    candidate += 1;
  }
  store.orderCounter = candidate + 1;
  return `ORD-${candidate}`;
}
if (syncOrderCounterAndDeduplicateCodes()) {
  saveStore();
}
function sanitizeCustomerProfile(c) {
  const cleaned = cleanCustomerNameAndPhone(c.displayName, c.phone, c.whatsappProfileName);
  const nextDisplay = cleaned.displayName;
  const nextPhone = cleaned.phone;
  const nextWa = cleaned.whatsappProfileName;
  const nextConfirmed = Boolean(c.nameConfirmedInChat) && !cleaned.nameIsPlaceholder && !isPhoneLikeName(c.displayName);
  const changed = nextDisplay !== (c.displayName || "") || nextPhone !== (c.phone || "") || nextWa !== (c.whatsappProfileName || "") || nextConfirmed !== Boolean(c.nameConfirmedInChat);
  if (!changed) return { profile: c, changed: false };
  return {
    profile: {
      ...c,
      displayName: nextDisplay,
      phone: nextPhone,
      whatsappProfileName: nextWa,
      nameConfirmedInChat: nextConfirmed
    },
    changed: true
  };
}
try {
  let needsCustomerHealSave = false;
  for (const [k, c] of Object.entries(store.customers)) {
    if (!c || typeof c !== "object") continue;
    const res = sanitizeCustomerProfile(c);
    if (res.changed) {
      store.customers[k] = res.profile;
      needsCustomerHealSave = true;
    }
  }
  if (fs2.existsSync(STORE_FILE)) {
    const rawOnDisk = JSON.parse(fs2.readFileSync(STORE_FILE, "utf-8"));
    const rawWorkspaces = Array.isArray(rawOnDisk.workspaces) ? rawOnDisk.workspaces : [];
    const needsTokenSave = rawWorkspaces.some(
      (w) => w.id !== DEFAULT_WORKSPACE_ID && !isValidShopAccessToken(w.accessToken)
    );
    const needsMetaSave = !rawOnDisk.metaCloud || typeof rawOnDisk.metaCloud.verifyToken !== "string" || rawOnDisk.metaCloud.verifyToken.trim().length < 8;
    if (needsTokenSave || needsMetaSave || needsCustomerHealSave) {
      store.workspaces = store.workspaces.map((w) => normalizeWorkspace(w));
      fs2.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf-8");
    }
  }
} catch (err) {
  console.error("Failed to persist startup store normalization:", err);
}
var recentNotificationHashes = /* @__PURE__ */ new Map();
var senderLastReplyAt = /* @__PURE__ */ new Map();
var conversationMemory = /* @__PURE__ */ new Map();
var recentAutoOrderKeys = /* @__PURE__ */ new Map();
var storeRevision = 1;
var lastDailyBackupDate = "";
function writeDailySnapshot(serialized, forceNewName = false) {
  if (!fs2.existsSync(BACKUP_DIR)) {
    fs2.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  const now = /* @__PURE__ */ new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const fileName = forceNewName ? `store-manual-${stamp}.json` : `store-${dateStr}.json`;
  const target = path2.join(BACKUP_DIR, fileName);
  fs2.writeFileSync(target, serialized, "utf-8");
  lastDailyBackupDate = dateStr;
  const files = fs2.readdirSync(BACKUP_DIR).filter((f) => f.endsWith(".json") && f.startsWith("store-")).sort().reverse();
  for (const old of files.slice(30)) {
    try {
      fs2.unlinkSync(path2.join(BACKUP_DIR, old));
    } catch {
    }
  }
  return fileName;
}
function saveStore() {
  storeRevision += 1;
  try {
    if (!fs2.existsSync(DATA_DIR)) {
      fs2.mkdirSync(DATA_DIR, { recursive: true });
    }
    const serialized = JSON.stringify(store, null, 2);
    const tmpFile = `${STORE_FILE}.tmp`;
    fs2.writeFileSync(tmpFile, serialized, "utf-8");
    fs2.renameSync(tmpFile, STORE_FILE);
    const tmpBackup = `${STORE_BACKUP_FILE}.tmp`;
    fs2.writeFileSync(tmpBackup, serialized, "utf-8");
    fs2.renameSync(tmpBackup, STORE_BACKUP_FILE);
    const todayStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    if (lastDailyBackupDate !== todayStr) {
      writeDailySnapshot(serialized, false);
    }
  } catch (err) {
    console.error("Failed to persist store.json:", err);
  }
}
var recentMetaMessageIds = /* @__PURE__ */ new Map();
var recentBotEchoKeys = /* @__PURE__ */ new Map();
function getEffectiveMetaVerifyToken() {
  return (process.env.META_VERIFY_TOKEN || store.metaCloud.verifyToken || "").trim();
}
function getEnabledCloudMetaPageNames() {
  const now = Date.now();
  const maxAgeMs = 24 * 60 * 60 * 1e3;
  return store.metaCloud.pages.filter((p) => {
    if (!p.enabled || !p.subscribed || p.lastError) return false;
    if (!p.lastEventAt) return false;
    const lastTs = Date.parse(p.lastEventAt);
    return Number.isFinite(lastTs) && now - lastTs <= maxAgeMs;
  }).map((p) => p.name.trim()).filter(Boolean);
}
function getPublicMetaCloudStatus() {
  return {
    verifyToken: getEffectiveMetaVerifyToken(),
    verifyTokenFromEnv: Boolean(process.env.META_VERIFY_TOKEN),
    webhookPath: "/api/webhooks/meta",
    whatsappConfigured: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    ),
    envMessengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN),
    lastVerifyAt: store.metaCloud.lastVerifyAt,
    verifyCount: store.metaCloud.verifyCount,
    lastVerifyError: store.metaCloud.lastVerifyError,
    lastWebhookAt: store.metaCloud.lastWebhookAt,
    webhookCount: store.metaCloud.webhookCount,
    lastWebhookObject: store.metaCloud.lastWebhookObject,
    lastWebhookPageId: store.metaCloud.lastWebhookPageId,
    lastWebhookSummary: store.metaCloud.lastWebhookSummary,
    pages: store.metaCloud.pages.map((p) => ({
      id: p.id,
      name: p.name,
      enabled: p.enabled,
      subscribed: p.subscribed,
      tokenLast4: p.accessToken.slice(-4),
      connectedAt: p.connectedAt,
      lastEventAt: p.lastEventAt,
      lastError: p.lastError
    }))
  };
}
function getReadiness() {
  const hasEnabledCloudPage = store.metaCloud.pages.some((p) => p.enabled);
  return {
    whatsappConfigured: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    ),
    messengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN) || hasEnabledCloudPage,
    verifyTokenConfigured: Boolean(getEffectiveMetaVerifyToken()),
    notificationSecretConfigured: Boolean(process.env.NOTIFICATION_WEBHOOK_SECRET)
  };
}
function safeCompare(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto2.timingSafeEqual(bufA, bufB);
}
function getEffectiveWebhookToken() {
  const raw = (process.env.NOTIFICATION_WEBHOOK_SECRET || "").trim();
  if (raw) {
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        const extracted = parsed.searchParams.get("token")?.trim();
        if (extracted) return extracted;
      } catch {
      }
      return store.phoneBridge.pairingToken;
    }
    return raw;
  }
  return store.phoneBridge.pairingToken;
}
function getPublicPhoneBridge() {
  return {
    ...store.phoneBridge,
    pairingToken: getEffectiveWebhookToken(),
    cloudMetaPageNames: getEnabledCloudMetaPageNames()
  };
}
var aiClient = null;
function getAiClient() {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
        retryOptions: { attempts: 1 }
      }
    });
  }
  return aiClient;
}
function detectEscalationCategory(message) {
  const lower = (message || "").toLowerCase();
  const discountRe = /(দাম\s*কমা|কমানো|কমাতে|কমান|কমে\s*দেন|কমে\s*হবে|কমে\s*রাখ|কম\s*দাম|কম\s*রাখ|দরদাম|ডিসকাউন্ট|ছাড়|অফার\s*দাম|discount|bargain|negotiate|reduce\s*price|lower\s*price|best\s*price|last\s*price|kom\s*dam|koman|kome\s*den|kome\s*hobe|kom\s*rakh|char\s*den)/i;
  const wholesaleRe = /(হোলসেল|হোল\s*সেল|পাইকারি|পাইকারী|পাইকার|রিসেলার|রিসেলিং|ডিলার|ডিস্ট্রিবিউটর|বাল্ক|বেশি\s*পিস|অনেক\s*পিস|কার্টন|ডজন|wholesale|paikari|bulk\s*order|reseller|dealer|distributor|dozen|carton|b2b|corporate\s*order)/i;
  const isDiscount = discountRe.test(lower);
  const isWholesale = wholesaleRe.test(lower);
  if (isDiscount && isWholesale) return "both";
  if (isWholesale) return "wholesale";
  if (isDiscount) return "discount";
  return null;
}
function mergeEscalationCategories(a, b) {
  const validA = a && a !== "none" ? a : null;
  const validB = b || null;
  if (!validA && !validB) return null;
  if (validA === "cancel_request" || validB === "cancel_request") return "cancel_request";
  if (validA === "both" || validB === "both") return "both";
  if (validA && validB && validA !== validB) return "both";
  return validA || validB;
}
function extractPhoneFromText(text) {
  return extractBdPhoneFromText(text || "");
}
function normalizePhoneField(raw) {
  const clean = (raw || "").trim();
  if (!clean) return "";
  const extracted = extractBdPhoneFromText(clean);
  if (extracted) return extracted;
  const local = normalizeBdPhoneLocal(clean);
  return local ? local.slice(0, 20) : clean.slice(0, 30);
}
function recordEscalation(params) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const normSender = params.senderName.trim().toLowerCase();
  const extractedPhone = (params.phone || extractPhoneFromText(params.customerMessage) || "").trim();
  const existingIdx = store.escalations.findIndex(
    (e) => e.status === "open" && e.senderName.trim().toLowerCase() === normSender && Date.now() - new Date(e.updatedAt || e.createdAt).getTime() < 30 * 60 * 1e3
  );
  if (existingIdx >= 0) {
    const prev = store.escalations[existingIdx];
    const mergedCat = mergeEscalationCategories(prev.category, params.category) || params.category;
    const updated = {
      ...prev,
      updatedAt: nowIso,
      phone: extractedPhone || prev.phone,
      category: mergedCat,
      customerMessage: `${prev.customerMessage}
${params.customerMessage}`.slice(-600),
      replyMessage: params.replyMessage.slice(0, 450),
      matchedProductName: params.matchedProductName || prev.matchedProductName
    };
    store.escalations.splice(existingIdx, 1);
    store.escalations.unshift(updated);
    saveStore();
    return updated;
  }
  const created = {
    id: `esc-${crypto2.randomUUID().slice(0, 8)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    platform: params.platform,
    source: params.source,
    senderName: params.senderName.trim().slice(0, 80) || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
    phone: normalizePhoneField(extractedPhone),
    category: params.category,
    customerMessage: params.customerMessage.slice(0, 600),
    replyMessage: params.replyMessage.slice(0, 450),
    matchedProductName: params.matchedProductName,
    status: "open",
    teamNote: ""
  };
  store.escalations.unshift(created);
  if (store.escalations.length > MAX_ESCALATIONS) {
    store.escalations = store.escalations.slice(0, MAX_ESCALATIONS);
  }
  saveStore();
  if (store.integrations?.telegram?.enabled && store.integrations.telegram.notifyOnEscalation && store.integrations.telegram.botToken && store.integrations.telegram.chatId) {
    const catLabel = params.category === "cancel_request" ? "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CD\u09AF\u09BE\u09A8\u09B8\u09C7\u09B2 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7" : params.category === "wholesale" ? "\u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 / \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u0985\u09A8\u09C1\u09B0\u09CB\u09A7" : params.category === "discount" ? "\u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F / \u09A6\u09B0\u09A6\u09BE\u09AE" : "\u09AC\u09BF\u09B6\u09C7\u09B7 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7";
    const tgText = [
      `\u26A0\uFE0F ${catLabel} \u2014 ${store.settings.shopName}`,
      `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0: ${created.senderName}`,
      created.phone ? `\u09AE\u09CB\u09AC\u09BE\u0987\u09B2: ${created.phone}` : "",
      created.matchedProductName ? `\u09AA\u09A3\u09CD\u09AF: ${created.matchedProductName}` : "",
      `\u09AE\u09C7\u09B8\u09C7\u099C: ${created.customerMessage.slice(0, 300)}`
    ].filter(Boolean).join("\n");
    void sendTelegramAlert(store.integrations, tgText).then(() => saveStore());
  }
  return created;
}
var TONE_MAP = {
  friendly: "\u09AC\u09A8\u09CD\u09A7\u09C1\u09A4\u09CD\u09AC\u09AA\u09C2\u09B0\u09CD\u09A3, \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u0993 \u09B8\u09CD\u09AC\u09BE\u09AD\u09BE\u09AC\u09BF\u0995 \u09AC\u09BE\u0982\u09B2\u09BE (\u0995\u09A5\u09BE\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE\u09B0 \u09AE\u09A4\u09CB \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0989\u09A4\u09CD\u09A4\u09B0)\u0964",
  formal: "\u09AE\u09BE\u09B0\u09CD\u099C\u09BF\u09A4, \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u0993 \u09B8\u09AE\u09CD\u09AE\u09BE\u09A8\u099C\u09A8\u0995 \u09AC\u09BE\u0982\u09B2\u09BE\u0964",
  concise: "\u0985\u09A4\u09CD\u09AF\u09A8\u09CD\u09A4 \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 (\u09E7\u2013\u09E8 \u09B2\u09BE\u0987\u09A8), \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u099F\u09C1-\u09A6\u09CD\u09AF-\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u0989\u09A4\u09CD\u09A4\u09B0\u0964"
};
function normalizeProductList(products) {
  if (!products.length) return "\u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8\u09C7 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997\u09C7 \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09A8\u09BF\u0964";
  return products.map((p) => {
    const stockText = p.inStock && p.stock > 0 ? `\u09B8\u09CD\u099F\u0995\u09C7 \u0986\u099B\u09C7 (${p.stock} \u099F\u09BF)` : "\u09B8\u09CD\u099F\u0995 \u0986\u0989\u099F (\u09B8\u09BE\u09AE\u09AF\u09BC\u09BF\u0995\u09AD\u09BE\u09AC\u09C7 \u09B6\u09C7\u09B7)";
    const spec = parseProductMoqSpec(p);
    const priceLine = spec.pricingMode === "package" && spec.isMoqManaged ? `  \u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C \u09AE\u09C2\u09B2\u09CD\u09AF: ${spec.packageLabel} = \u09F3${spec.packagePrice} | \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3${spec.unitPrice}/${spec.unitLabelBn} | MOQ: ${spec.moqLabel} | \u09E7\u09E6 \u0995\u09C7\u099C\u09BF Mixed \u0993\u099C\u09A8 \u09AF\u09CB\u0997\u09CD\u09AF: ${spec.eligibleForMixedWeight ? "\u09B9\u09CD\u09AF\u09BE\u0981" : "\u09A8\u09BE (\u09B2\u09BF\u099F\u09BE\u09B0 \u2014 \u0986\u09B2\u09BE\u09A6\u09BE \u09B9\u09BF\u09B8\u09BE\u09AC)"}` : `  \u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF: \u09F3${spec.unitPrice}/${spec.unitLabelBn}${spec.moqQty > 0 ? ` | MOQ: ${spec.moqLabel}` : " | MOQ: \u09A8\u09C7\u0987"}`;
    const freeLine = spec.freeDelivery ? "  \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF: \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u098F\u0987 \u09AA\u09A3\u09CD\u09AF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09F30)" : "";
    const varInfo = spec.variations.length > 0 ? `  \u0989\u09AA\u09B2\u09AC\u09CD\u09A7 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F (\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u099C\u09BF\u099C\u09CD\u099E\u09C7\u09B8 \u0995\u09B0\u09B2\u09C7 \u098F\u0997\u09C1\u09B2\u09CB \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u09AC\u09B2\u09C7 \u09A6\u09BF\u09A8 \u09AF\u09C7 \u098F\u0987 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u098F\u0987 \u098F\u0987 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u0986\u099B\u09C7): ${spec.variations.map((v) => v.price ? `${v.label} (\u09F3${v.price})` : v.label).join(", ")}` : "";
    return [
      `- ID: ${p.id}`,
      `  \u09A8\u09BE\u09AE: ${p.name}`,
      `  SKU: ${p.sku}`,
      `  \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u0997\u09B0\u09BF: ${p.category}`,
      priceLine,
      freeLine,
      varInfo,
      `  \u0985\u09AC\u09B8\u09CD\u09A5\u09BE: ${stockText}`,
      `  \u09A4\u09A5\u09CD\u09AF: ${p.variants || "\u0989\u09B2\u09CD\u09B2\u09C7\u0996 \u09A8\u09C7\u0987"}`,
      `  \u09AC\u09BF\u09AC\u09B0\u09A3: ${p.shortDescription}`
    ].filter(Boolean).join("\n");
  }).join("\n\n");
}
function normalizeCustomerKey(key) {
  return key.trim().toLowerCase().slice(0, 140);
}
function getConversationTurns(key) {
  const norm = normalizeCustomerKey(key);
  const profile = store.customers[norm];
  if (profile && Array.isArray(profile.messages) && profile.messages.length > 0) {
    return profile.messages.slice(-MAX_CONVERSATION_TURNS).map((m) => ({
      role: m.role,
      text: m.text
    }));
  }
  const entry = conversationMemory.get(key);
  if (!entry) return [];
  if (Date.now() - entry.lastAt > CONVERSATION_TTL_MS) {
    conversationMemory.delete(key);
    return [];
  }
  return entry.turns;
}
function appendConversationTurn(key, customerText, assistantText, meta) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const norm = normalizeCustomerKey(key);
  const existing = store.customers[norm];
  const prevMsgs = existing?.messages ?? [];
  const nextMsgs = [
    ...prevMsgs,
    {
      role: "customer",
      text: customerText.slice(0, 400),
      timestamp: nowIso,
      mediaType: meta?.mediaType || "text"
    },
    {
      role: "assistant",
      text: assistantText.slice(0, 450),
      timestamp: nowIso,
      mediaType: "text"
    }
  ].slice(-MAX_CUSTOMER_MESSAGES);
  const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
  const incomingClean = cleanCustomerNameAndPhone(
    meta?.displayName,
    meta?.phone || existingClean?.phone,
    meta?.profileName || (meta?.displayName && !isPhoneLikeName(meta.displayName) ? meta.displayName : "")
  );
  const confirmedCandidate = cleanProfileNameText(meta?.confirmedName || "").slice(0, 80);
  const confirmedIsReal = Boolean(confirmedCandidate) && !isPhoneLikeName(confirmedCandidate) && !isPlaceholderCustomerName(confirmedCandidate);
  const autoRenameEnabled = getAdvancedOptionsFromSettings(store.settings).autoUpdateCustomerNameFromChat;
  const whatsappProfileName = (incomingClean.whatsappProfileName || existingClean?.whatsappProfileName || "").slice(0, 80);
  const nextPhone = incomingClean.phone || existingClean?.phone || "";
  let nextDisplayName = existingClean?.displayName || incomingClean.displayName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0";
  let nextConfirmed = Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder;
  if (autoRenameEnabled && confirmedIsReal) {
    nextDisplayName = confirmedCandidate;
    nextConfirmed = true;
  } else if (!nextConfirmed) {
    if (!incomingClean.nameIsPlaceholder) {
      nextDisplayName = incomingClean.displayName;
    } else if (whatsappProfileName) {
      nextDisplayName = whatsappProfileName;
    } else if (!existingClean || existingClean.nameIsPlaceholder) {
      nextDisplayName = incomingClean.displayName;
    }
  } else if (isPlaceholderCustomerName(nextDisplayName) || isPhoneLikeName(nextDisplayName)) {
    nextDisplayName = whatsappProfileName || incomingClean.displayName;
    nextConfirmed = false;
  }
  store.customers[norm] = {
    ...existing,
    key: norm,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: nextConfirmed,
    platform: meta?.platform || existing?.platform || "whatsapp",
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: (meta?.address || existing?.address || "").slice(0, 260),
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: (existing?.totalMessages || 0) + 1,
    messages: nextMsgs
  };
  const allKeys = Object.keys(store.customers);
  if (allKeys.length > MAX_CUSTOMERS) {
    allKeys.sort(
      (a, b) => String(store.customers[a]?.lastSeenAt || "").localeCompare(String(store.customers[b]?.lastSeenAt || ""))
    );
    const toRemove = allKeys.length - MAX_CUSTOMERS;
    for (let i = 0; i < toRemove; i++) {
      delete store.customers[allKeys[i]];
    }
  }
  conversationMemory.set(key, {
    lastAt: Date.now(),
    turns: nextMsgs.slice(-MAX_CONVERSATION_TURNS).map((m) => ({ role: m.role, text: m.text }))
  });
  saveStore();
}
function isPauseValueActive(val) {
  if (!val) return false;
  if (val === "manual") return true;
  const ts = Date.parse(val);
  return Number.isFinite(ts) && ts > Date.now();
}
function isCustomerAiPaused(convKey, senderName, phone) {
  const normKey = normalizeCustomerKey(convKey || "");
  const exact = normKey ? store.customers[normKey] : void 0;
  if (exact && isPauseValueActive(exact.aiPausedUntil)) {
    return { paused: true, until: exact.aiPausedUntil || null, key: exact.key };
  }
  const normName = (senderName || "").trim().toLowerCase();
  const normPhone = normalizeBdPhoneLocal(phone || "");
  for (const c of Object.values(store.customers)) {
    if (!isPauseValueActive(c.aiPausedUntil)) continue;
    if (normPhone && normalizeBdPhoneLocal(c.phone || "") === normPhone) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
    if (normName && c.displayName.trim().toLowerCase() === normName) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
    if (normName && c.whatsappProfileName && c.whatsappProfileName.trim().toLowerCase() === normName) {
      return { paused: true, until: c.aiPausedUntil || null, key: c.key };
    }
  }
  return { paused: false, until: null, key: null };
}
function appendCustomerOnlyMessage(key, customerText, meta) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const norm = normalizeCustomerKey(key);
  const existing = store.customers[norm];
  const prevMsgs = existing?.messages ?? [];
  const nextMsgs = [
    ...prevMsgs,
    {
      role: "customer",
      text: customerText.slice(0, 400),
      timestamp: nowIso,
      mediaType: meta?.mediaType || "text"
    }
  ].slice(-MAX_CUSTOMER_MESSAGES);
  const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
  const incomingClean = cleanCustomerNameAndPhone(
    meta?.displayName,
    meta?.phone || existingClean?.phone,
    meta?.profileName || (meta?.displayName && !isPhoneLikeName(meta.displayName) ? meta.displayName : "")
  );
  const whatsappProfileName = (incomingClean.whatsappProfileName || existingClean?.whatsappProfileName || "").slice(0, 80);
  const nextPhone = incomingClean.phone || existingClean?.phone || "";
  const hasConfirmedReal = Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder;
  const nextDisplayName = hasConfirmedReal ? existingClean.displayName : !incomingClean.nameIsPlaceholder ? incomingClean.displayName : whatsappProfileName || existingClean?.displayName || incomingClean.displayName;
  store.customers[norm] = {
    ...existing,
    key: norm,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: hasConfirmedReal,
    platform: meta?.platform || existing?.platform || "whatsapp",
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: existing?.address || "",
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: (existing?.totalMessages || 0) + 1,
    messages: nextMsgs
  };
  saveStore();
}
function pauseDurationMinutesToUntil(minutes) {
  return new Date(Date.now() + minutes * 60 * 1e3).toISOString();
}
function setCustomerAiPause(params) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const cleanPhone = normalizeBdPhoneLocal(params.phone || "") || (params.phone || "").trim().slice(0, 30);
  const cleanName = (params.senderName || "").trim().slice(0, 80);
  const platform = params.platform || "whatsapp";
  let rawKey = (params.key || "").trim();
  if (!rawKey) {
    if (cleanName) {
      rawKey = normalizeCustomerKey(`${platform}|${cleanName}`);
    } else if (cleanPhone) {
      rawKey = `phone:${cleanPhone}`;
    } else {
      rawKey = `manual:${crypto2.randomUUID().slice(0, 8)}`;
    }
  }
  const normKey = normalizeCustomerKey(rawKey);
  const existing = store.customers[normKey];
  let aiPausedUntil = "";
  if (params.mode === "resume") {
    aiPausedUntil = "";
  } else if (params.mode === "manual") {
    aiPausedUntil = "manual";
  } else if (params.mode === "15m") {
    aiPausedUntil = pauseDurationMinutesToUntil(15);
  } else if (params.mode === "30m") {
    aiPausedUntil = pauseDurationMinutesToUntil(30);
  } else if (params.mode === "60m") {
    aiPausedUntil = pauseDurationMinutesToUntil(60);
  } else if (params.mode === "2h") {
    aiPausedUntil = pauseDurationMinutesToUntil(120);
  } else if (params.mode === "24h") {
    aiPausedUntil = pauseDurationMinutesToUntil(1440);
  }
  const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
  const incomingClean = cleanCustomerNameAndPhone(
    cleanName,
    cleanPhone || existingClean?.phone,
    existingClean?.whatsappProfileName
  );
  const updated = {
    ...existing,
    key: normKey,
    displayName: existingClean && !existingClean.nameIsPlaceholder ? existingClean.displayName : incomingClean.displayName,
    whatsappProfileName: incomingClean.whatsappProfileName || existingClean?.whatsappProfileName || "",
    platform: existing?.platform || platform,
    phone: incomingClean.phone || existingClean?.phone || "",
    address: existing?.address || "",
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: existing?.lastSeenAt || nowIso,
    totalMessages: existing?.totalMessages || 0,
    messages: existing?.messages || [],
    aiPausedUntil
  };
  store.customers[normKey] = updated;
  saveStore();
  return updated;
}
function getCustomerOrdersContext(senderName, convKey) {
  const normSender = (senderName || "").trim().toLowerCase();
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : void 0;
  const knownPhone = (profile?.phone || "").replace(/\D+/g, "");
  const matchedOrders = store.orders.filter((o) => {
    const orderSender = (o.senderName || "").trim().toLowerCase();
    const orderName = (o.customerName || "").trim().toLowerCase();
    const orderPhone = (o.phone || "").replace(/\D+/g, "");
    if (knownPhone && orderPhone && orderPhone === knownPhone) return true;
    if (normSender && normSender.length >= 2) {
      if (orderSender === normSender || orderName === normSender) return true;
    }
    return false;
  });
  if (matchedOrders.length === 0) return "";
  const statusLabel = {
    pending: "\u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 (\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09C7\u09B0 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE\u09AF\u09BC)",
    confirmed: "\u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1",
    shipped: "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 / \u09AA\u09A5\u09C7 \u0986\u099B\u09C7",
    delivered: "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8",
    cancelled: "\u09AC\u09BE\u09A4\u09BF\u09B2"
  };
  return `

\u098F\u0987 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09AA\u09C2\u09B0\u09CD\u09AC\u09AC\u09B0\u09CD\u09A4\u09C0 \u0993 \u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u0987\u09A4\u09BF\u09B9\u09BE\u09B8 (\u09AA\u09CD\u09B0\u09B6\u09CD\u09A8 \u0995\u09B0\u09B2\u09C7 \u09B8\u09A0\u09BF\u0995 \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8 \u0993 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A4\u09A5\u09CD\u09AF \u09A6\u09BF\u09A8):
${matchedOrders.slice(0, 8).map((o) => {
    const courierParts = [
      o.courierName ? `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0: ${o.courierName}` : "",
      o.trackingCode ? `\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982: ${o.trackingCode}` : "",
      o.courierStatus ? `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ${o.courierStatus}` : ""
    ].filter(Boolean);
    const itemsSummary = Array.isArray(o.items) && o.items.length > 0 ? o.items.map((it) => `${it.productName} \xD7 ${it.quantity}`).join(", ") : `${o.productName} \xD7 ${o.quantity}`;
    return `- ${o.orderCode} | ${itemsSummary} | \u09AE\u09CB\u099F ${o.totalAmount} \u099F\u09BE\u0995\u09BE | \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ${statusLabel[o.status]}${courierParts.length ? ` | ${courierParts.join(", ")}` : ""}${o.phone ? ` | \u09AB\u09CB\u09A8: ${o.phone}` : ""}${o.address ? ` | \u09A0\u09BF\u0995\u09BE\u09A8\u09BE: ${o.address}` : ""}${o.customerProblem ? ` | \u09A8\u09CB\u099F/\u09B8\u09AE\u09B8\u09CD\u09AF\u09BE: ${o.customerProblem}` : ""}`;
  }).join("\n")}`;
}
function getSortedCustomersList() {
  return Object.values(store.customers).map((c) => sanitizeCustomerProfile(c).profile).sort((a, b) => String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || "")));
}
function stripRepeatedGreeting(rawReply, alreadyGreeted) {
  let text = rawReply.replace(/\*\*/g, "").trim();
  if (!alreadyGreeted) return text;
  const patterns = [
    /^(আসসালামু\s*আলাইকুম|ওয়ালাইকুম\s*আসসালাম|হ্যালো|হাই|নমস্কার|Assalamu\s*Alaikum|Wa\s*Alaikum\s*Assalam|Hello|Hi)[!,.\s।]*/i,
    /^[^\n।!?]{0,45}(স্বাগতম|welcome|যোগাযোগ করার জন্য ধন্যবাদ)[!,.\s।]*/i
  ];
  for (let pass = 0; pass < 2; pass++) {
    for (const pat of patterns) {
      const candidate = text.replace(pat, "").trim();
      if (candidate.length >= 6) {
        text = candidate;
      }
    }
  }
  return text.trim();
}
function computeOrderSummary(orders) {
  return {
    total: orders.length,
    pending: orders.filter((o) => o.status === "pending").length,
    confirmed: orders.filter((o) => o.status === "confirmed").length,
    shipped: orders.filter((o) => o.status === "shipped").length,
    delivered: orders.filter((o) => o.status === "delivered").length,
    cancelled: orders.filter((o) => o.status === "cancelled").length,
    revenue: orders.filter((o) => o.status !== "cancelled").reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0)
  };
}
function inferDeliveryArea(address, explicit) {
  if (explicit === "inside_dhaka") return "inside_dhaka";
  if (explicit === "outside_dhaka") return "outside_dhaka";
  const addrLower = `${address || ""}`.toLowerCase();
  const inside = addrLower.includes("\u09A2\u09BE\u0995\u09BE") || addrLower.includes("dhaka") || addrLower.includes("mirpur") || addrLower.includes("dhanmondi") || addrLower.includes("uttara") || addrLower.includes("banani") || addrLower.includes("gulshan") || addrLower.includes("mohammadpur") || addrLower.includes("\u09AE\u09BF\u09B0\u09AA\u09C1\u09B0") || addrLower.includes("\u09A7\u09BE\u09A8\u09AE\u09A8\u09CD\u09A1\u09BF") || addrLower.includes("\u0989\u09A4\u09CD\u09A4\u09B0\u09BE");
  return inside ? "inside_dhaka" : "outside_dhaka";
}
function summarizeOrderItems(items) {
  const safe = items.length > 0 ? items : [{ productId: null, productName: "\u09AA\u09A3\u09CD\u09AF", quantity: 1, unitPrice: 0 }];
  const subtotal = Math.round(
    safe.reduce((sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0.05, Number(it.quantity) || 1), 0)
  );
  const totalQty = Math.round(safe.reduce((sum, it) => sum + Math.max(0.05, Number(it.quantity) || 1), 0) * 1e3) / 1e3;
  const first = safe[0];
  const combinedName = safe.length === 1 ? first.productName : `${first.productName} + \u0986\u09B0\u0993 ${safe.length - 1}\u099F\u09BF`;
  return {
    productId: first.productId,
    productName: combinedName.slice(0, 120),
    quantity: safe.length === 1 ? first.quantity : totalQty,
    unitPrice: safe.length === 1 ? first.unitPrice : Math.round(subtotal / Math.max(0.05, totalQty)),
    subtotal
  };
}
function formatOrderInvoice(order) {
  const items = Array.isArray(order.items) && order.items.length > 0 ? order.items : [
    {
      productId: order.productId,
      productName: order.productName || "\u09AA\u09A3\u09CD\u09AF",
      quantity: Math.max(0.05, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0)
    }
  ];
  const productSummary = items.map((it) => {
    const qty = Math.round(Math.max(0.05, Number(it.quantity) || 1) * 1e3) / 1e3;
    const prod = it.productId ? store.products.find((p) => p.id === it.productId) : null;
    const spec = prod ? parseProductMoqSpec(prod) : null;
    const qtyLabel = spec ? formatQtyDisplay(qty, spec.unit) : `${formatNumberBn(qty)}\u099F\u09BF`;
    return `${it.productName} (${qtyLabel})`;
  }).join(", ");
  const deliveryChargeText = order.deliveryCharge > 0 ? `\u09F3${formatNumberBn(order.deliveryCharge)}` : "\u09AB\u09CD\u09B0\u09BF";
  const discountAmt = Math.max(0, Math.round(Number(order.discount) || 0));
  const lines = [
    `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u0987\u09A1\u09BF: ${order.orderCode}`,
    `\u09A8\u09BE\u09AE: ${order.customerName}`,
    order.phone ? `\u09AB\u09CB\u09A8: ${order.phone}` : "",
    order.address ? `\u09A0\u09BF\u0995\u09BE\u09A8\u09BE: ${order.address}` : "",
    `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u0995\u09C3\u09A4 \u09AA\u09A3\u09CD\u09AF: ${productSummary}`,
    `\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C: ${deliveryChargeText}`,
    discountAmt > 0 ? `\u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F: -\u09F3${formatNumberBn(discountAmt)}` : "",
    order.totalAmount > 0 ? `\u099F\u09CB\u099F\u09BE\u09B2 \u09AC\u09BF\u09B2: \u09F3${formatNumberBn(order.totalAmount)}` : "",
    store.settings.deliveryTime ? `\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B8\u09AE\u09AF\u09BC: ${store.settings.deliveryTime}` : ""
  ];
  return lines.filter(Boolean).join("\n").trim();
}
function createOrderRecord(params) {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(params.quantity) || 1)) * 1e3) / 1e3;
  const spec = params.product ? parseProductMoqSpec(params.product) : null;
  const unitPrice = spec ? resolveVariantPriceForCartItem(spec, qty, `${params.notes || ""} ${params.productName || ""}`).unitPrice : params.product ? params.product.price : 0;
  const items = Array.isArray(params.items) && params.items.length > 0 ? params.items.map((it) => ({
    productId: it.productId || null,
    productName: String(it.productName || "\u09AA\u09A3\u09CD\u09AF").trim().slice(0, 120),
    quantity: Math.round(Math.max(0.05, Math.min(500, Number(it.quantity) || 1)) * 1e3) / 1e3,
    unitPrice: Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100)
  })) : [
    {
      productId: params.product ? params.product.id : null,
      productName: (params.product ? params.product.name : params.productName || "\u09AA\u09A3\u09CD\u09AF").trim().slice(0, 120),
      quantity: qty,
      unitPrice
    }
  ];
  const summary = summarizeOrderItems(items);
  const deliveryArea = inferDeliveryArea(params.address, params.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items,
    products: store.products,
    deliveryArea,
    settings: store.settings
  });
  const deliveryCharge = typeof params.deliveryChargeOverride === "number" && Number.isFinite(params.deliveryChargeOverride) && params.deliveryChargeOverride >= 0 ? Math.round(params.deliveryChargeOverride) : deliveryCalc.charge;
  const discount = typeof params.discount === "number" && Number.isFinite(params.discount) && params.discount > 0 ? Math.min(summary.subtotal + deliveryCharge, Math.round(params.discount)) : 0;
  const totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
  const orderCode = allocateUniqueOrderCode();
  const cleanName = cleanParsedCustomerName(params.customerName || params.senderName) || (params.customerName || params.senderName).trim().slice(0, 80);
  const cleanAddr = cleanParsedAddress(params.address);
  const order = {
    id: `ord-${crypto2.randomUUID().slice(0, 8)}`,
    orderCode,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    platform: params.platform,
    source: params.source,
    senderName: params.senderName.slice(0, 80),
    customerName: cleanName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
    phone: normalizePhoneField(params.phone),
    address: cleanAddr || params.address.trim().slice(0, 260),
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    items,
    deliveryArea,
    deliveryCharge,
    discount,
    totalAmount,
    status: "pending",
    courierName: "",
    trackingCode: "",
    courierStatus: "",
    customerProblem: (params.customerProblem || "").trim().slice(0, 500),
    notes: (params.notes || "").trim().slice(0, 300)
  };
  store.orders.unshift(order);
  if (store.orders.length > MAX_ORDERS) {
    store.orders = store.orders.slice(0, MAX_ORDERS);
  }
  const invDeduct = applyOrderDeduction(store.inventoryConfig, order, store.products);
  if (invDeduct.changed) {
    store.inventoryConfig = invDeduct.config;
  }
  autoTagCustomerOnOrder(order);
  saveStore();
  if (store.integrations?.telegram?.enabled && store.integrations.telegram.notifyOnNewOrder && store.integrations.telegram.botToken && store.integrations.telegram.chatId) {
    const msg = formatTelegramOrderMessage(store.settings.shopName, order);
    void sendTelegramAlert(store.integrations, msg).then(() => saveStore());
  }
  return order;
}
function autoTagCustomerOnOrder(order) {
  const cleanPhone = normalizeBdPhoneLocal(order.phone || "");
  const normSender = (order.senderName || order.customerName || "").trim().toLowerCase();
  let targetKey = null;
  if (cleanPhone) {
    for (const [k, c] of Object.entries(store.customers)) {
      if (normalizeBdPhoneLocal(c.phone || "") === cleanPhone) {
        targetKey = k;
        break;
      }
    }
  }
  if (!targetKey && normSender) {
    for (const [k, c] of Object.entries(store.customers)) {
      if ((c.displayName || "").trim().toLowerCase() === normSender) {
        targetKey = k;
        break;
      }
    }
  }
  if (!targetKey) {
    targetKey = cleanPhone ? `phone:${cleanPhone}` : normalizeCustomerKey(order.customerName || order.senderName || order.orderCode);
  }
  const existing = store.customers[targetKey];
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const matchedOrders = store.orders.filter((o) => {
    if (o.status === "cancelled") return false;
    const op = normalizeBdPhoneLocal(o.phone || "");
    if (cleanPhone && op && op === cleanPhone) return true;
    const on = (o.customerName || "").trim().toLowerCase();
    const os = (o.senderName || "").trim().toLowerCase();
    return Boolean(normSender && (on === normSender || os === normSender));
  });
  const activeCount = Math.max(1, matchedOrders.length);
  const totalSpent = matchedOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
  const nextTags = new Set(Array.isArray(existing?.tags) ? existing.tags : []);
  nextTags.delete("\u09A8\u09A4\u09C1\u09A8");
  if (activeCount >= 2) {
    nextTags.delete("\u09A8\u09A4\u09C1\u09A8 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0");
    nextTags.add("\u09B0\u09BF\u09AA\u09BF\u099F \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0");
  } else {
    nextTags.delete("\u09B0\u09BF\u09AA\u09BF\u099F \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0");
    nextTags.add("\u09A8\u09A4\u09C1\u09A8 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0");
  }
  if (activeCount >= 4 || totalSpent >= 5e3) {
    nextTags.add("VIP");
  }
  const prevLogs = Array.isArray(existing?.interactionLog) ? existing.interactionLog : [];
  const logEntry = {
    id: `ordlog-${crypto2.randomUUID().slice(0, 8)}`,
    text: `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${order.orderCode} (${order.productName}) \u2014 \u09F3${order.totalAmount}`,
    createdAt: nowIso,
    channel: "order"
  };
  const autoRename = getAdvancedOptionsFromSettings(store.settings).autoUpdateCustomerNameFromChat;
  const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
  const orderNameClean = cleanCustomerNameAndPhone(order.customerName, cleanPhone || order.phone, order.senderName);
  const hasRealNameFromOrder = Boolean(
    autoRename && !orderNameClean.nameIsPlaceholder && orderNameClean.displayName.toLowerCase() !== (orderNameClean.whatsappProfileName || "").toLowerCase()
  );
  const whatsappProfileName = (orderNameClean.whatsappProfileName || existingClean?.whatsappProfileName || "").slice(0, 80);
  const nextDisplayName = hasRealNameFromOrder ? orderNameClean.displayName : existingClean && !existingClean.nameIsPlaceholder ? existingClean.displayName : !orderNameClean.nameIsPlaceholder ? orderNameClean.displayName : whatsappProfileName || orderNameClean.displayName;
  const nextPhone = cleanPhone || existingClean?.phone || orderNameClean.phone || "";
  store.customers[targetKey] = {
    ...existing,
    key: targetKey,
    displayName: nextDisplayName.slice(0, 80),
    whatsappProfileName,
    nameConfirmedInChat: hasRealNameFromOrder ? true : Boolean(existing?.nameConfirmedInChat) && !existingClean?.nameIsPlaceholder,
    platform: existing?.platform || order.platform || "whatsapp",
    phone: normalizePhoneField(nextPhone) || nextPhone.slice(0, 30),
    address: order.address || existing?.address || "",
    firstSeenAt: existing?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: existing?.totalMessages || 0,
    messages: existing?.messages || [],
    notes: existing?.notes || "",
    tags: Array.from(nextTags).slice(0, 10),
    followUpDate: existing?.followUpDate || "",
    followUpNote: existing?.followUpNote || "",
    lastContactedAt: nowIso,
    interactionLog: [logEntry, ...prevLogs].slice(0, 100)
  };
}
function getCustomerOrdersList(senderName, convKey) {
  const normSender = (senderName || "").trim().toLowerCase();
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : void 0;
  const knownPhone = (profile?.phone || "").replace(/\D+/g, "");
  const knownWa = (profile?.whatsappProfileName || "").trim().toLowerCase();
  const knownDisplay = (profile?.displayName || "").trim().toLowerCase();
  return store.orders.filter((o) => {
    const orderSender = (o.senderName || "").trim().toLowerCase();
    const orderName = (o.customerName || "").trim().toLowerCase();
    const orderPhone = (o.phone || "").replace(/\D+/g, "");
    if (knownPhone && orderPhone && orderPhone === knownPhone) return true;
    for (const alias of [normSender, knownWa, knownDisplay]) {
      if (alias && alias.length >= 2 && (orderSender === alias || orderName === alias)) {
        return true;
      }
    }
    return false;
  });
}
function getCustomerSavedContact(senderName, convKey, customerOrders) {
  const profile = convKey ? store.customers[normalizeCustomerKey(convKey)] : void 0;
  const orderWithContact = (customerOrders || []).find((o) => (o.phone || "").trim().length >= 8 || (o.address || "").trim().length >= 6);
  const profileClean = profile ? cleanCustomerNameAndPhone(profile.displayName, profile.phone, profile.whatsappProfileName) : null;
  const phone = (profileClean?.phone || orderWithContact?.phone || "").trim();
  const address = (profile?.address || orderWithContact?.address || "").trim();
  const senderClean = cleanCustomerNameAndPhone(senderName, phone);
  const orderNameClean = orderWithContact?.customerName ? cleanCustomerNameAndPhone(orderWithContact.customerName, phone) : null;
  const customerName = ((profile?.nameConfirmedInChat && profileClean && !profileClean.nameIsPlaceholder ? profileClean.displayName : "") || (orderNameClean && !orderNameClean.nameIsPlaceholder ? orderNameClean.displayName : "") || (profileClean && !profileClean.nameIsPlaceholder ? profileClean.displayName : "") || (profileClean?.whatsappProfileName || "") || (!senderClean.nameIsPlaceholder ? senderClean.displayName : "") || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0").trim();
  const deliveryArea = address ? inferDeliveryArea(address, orderWithContact?.deliveryArea) : "unknown";
  return { customerName, phone, address, deliveryArea };
}
function isUsableOrderCustomerName(name) {
  const n = String(name || "").trim();
  if (!n || n.length < 2) return false;
  if (isPlaceholderCustomerName(n) || isPhoneLikeName(n)) return false;
  const low = n.toLowerCase();
  if (/^(কাস্টমার|গ্রাহক|ক্রেতা|customer|user|guest|unknown|ভাই|ভাইয়া|ভাইয়া|আপা|স্যার|ম্যাম|ok|okay|yes|no|জি|জ্বি|হ্যাঁ|হ্যা|না|ওকে)$/i.test(
    low
  )) {
    return false;
  }
  return true;
}
function looksLikeAddressText(text) {
  const s = String(text || "").trim();
  if (s.length < 6) return false;
  return /(?:ঠিকানা|গ্রাম|বাড়ি|বাড়ি|বাসা|হোল্ডিং|রোড|রাস্তা|ব্লক|সেক্টর|পাড়া|পাড়া|মহল্লা|থানা|উপজেলা|জেলা|পোস্ট|ডাকঘর|মার্কেট|বাজার|মসজিদ|মোড়|মোড়|মিরপুর|উত্তরা|ধানমন্ডি|মোহাম্মদপুর|বনানী|গুলশান|বাড্ডা|রামপুরা|খিলগাঁও|যাত্রাবাড়ী|যাত্রাবাড়ি|ডেমরা|কেরানীগঞ্জ|সাভার|আশুলিয়া|গাজীপুর|টঙ্গী|নারায়ণগঞ্জ|নারায়ণগঞ্জ|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|কুমিল্লা|বগুড়া|বগুড়া|ফরিদপুর|টাঙ্গাইল|নরসিংদী|address|house|road|village|thana|district|sector|block|mirpur|uttara|dhanmondi|mohammadpur|banani|gulshan|dhaka|chattogram|chittagong|sylhet|rajshahi|khulna|barishal|rangpur|mymensingh)/i.test(
    s
  );
}
function looksLikeShortStandaloneName(text) {
  const s = String(text || "").trim();
  if (s.length < 2 || s.length > 45) return false;
  if (/[0-9০-৯?؟!৳]/.test(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;
  if (looksLikeAddressText(s)) return false;
  if (/(দাম|কত|টাকা|কেজি|গ্রাম|লিটার|পিস|অর্ডার|order|price|koto|delivery|ডেলিভারি|চার্জ|ফ্রি|চাই|দাও|দেন|দিন|নিব|নেব|কনফার্ম|বাতিল|হ্যাঁ|হ্যা|জ্বি|জি|ওকে|ঠিক|ধন্যবাদ|আসসালামু|সালাম|hello|hi)/i.test(s)) {
    return false;
  }
  return isUsableOrderCustomerName(s);
}
function extractLatestProductAndQtyFromHistory(currentMessage, history, products, aiDraftQty) {
  const direct = findBestMatchingProduct(currentMessage, products, 4);
  if (direct) {
    return {
      product: direct.product,
      quantity: extractRequestedQuantity(currentMessage) || (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null)
    };
  }
  const recentCustomer = history.slice(-10).reverse().filter((t) => t.role === "customer");
  for (const turn of recentCustomer) {
    const hit = findBestMatchingProduct(turn.text, products, 4);
    if (hit) {
      return {
        product: hit.product,
        quantity: extractRequestedQuantity(currentMessage) || extractRequestedQuantity(turn.text) || (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null)
      };
    }
  }
  const ctxProd = resolveContextProductFromHistory(currentMessage, history, products);
  return {
    product: ctxProd,
    quantity: extractRequestedQuantity(currentMessage) || (aiDraftQty && aiDraftQty > 0 ? aiDraftQty : null)
  };
}
function collectVerifiedOrderDetailsFromChat(params) {
  const {
    customerMessage,
    history,
    explicitChatName,
    draftName,
    draftPhone,
    draftAddress,
    savedContact,
    profile,
    reuseSavedAddr,
    products
  } = params;
  const recentCustomerTurns = history.slice(-12).reverse().filter((t) => t.role === "customer");
  const lastAssistantTurn = [...history].reverse().find((t) => t.role === "assistant");
  const allCustomerText = [customerMessage, ...recentCustomerTurns.map((t) => t.text)].join(" ");
  const allCustomerDigits = bnDigitsToAscii(allCustomerText).replace(/\D+/g, "");
  const phoneInCurrentMsg = extractPhoneFromText(customerMessage);
  let realPhone = phoneInCurrentMsg;
  if (!realPhone) {
    for (const t of recentCustomerTurns) {
      const p = extractPhoneFromText(t.text);
      if (p) {
        realPhone = p;
        break;
      }
    }
  }
  if (!realPhone && draftPhone) {
    const draftKey = normalizeOrderPhoneKey(draftPhone);
    if (draftKey.length >= 10 && allCustomerDigits.includes(draftKey)) {
      realPhone = normalizePhoneField(draftPhone);
    }
  }
  if (!realPhone && reuseSavedAddr && savedContact.phone) {
    realPhone = normalizePhoneField(savedContact.phone);
  }
  let realName = "";
  let justGotName = false;
  if (explicitChatName && isUsableOrderCustomerName(explicitChatName)) {
    realName = cleanParsedCustomerName(explicitChatName) || explicitChatName.trim();
    justGotName = true;
  }
  if (!realName && draftName && isUsableOrderCustomerName(draftName)) {
    const cleanedDraftName = cleanParsedCustomerName(draftName);
    const mentionedInCurrent = cleanedDraftName && customerMessage.includes(cleanedDraftName);
    const mentionedInHistory = cleanedDraftName && allCustomerText.includes(cleanedDraftName);
    const alreadyConfirmed = Boolean(profile?.nameConfirmedInChat);
    if (cleanedDraftName && isUsableOrderCustomerName(cleanedDraftName) && (mentionedInCurrent || mentionedInHistory || alreadyConfirmed)) {
      realName = cleanedDraftName;
      if (mentionedInCurrent) justGotName = true;
    }
  }
  if (!realName) {
    for (const t of recentCustomerTurns) {
      const extracted = extractCustomerNameFromText(t.text);
      if (extracted && isUsableOrderCustomerName(extracted)) {
        realName = cleanParsedCustomerName(extracted) || extracted.trim();
        break;
      }
    }
  }
  if (!realName && lastAssistantTurn && /(নাম|name)/i.test(lastAssistantTurn.text) && looksLikeShortStandaloneName(customerMessage) && !findBestMatchingProduct(customerMessage, products, 5)) {
    realName = cleanParsedCustomerName(customerMessage) || customerMessage.trim();
    justGotName = true;
  }
  if (!realName && profile?.nameConfirmedInChat && isUsableOrderCustomerName(savedContact.customerName)) {
    realName = savedContact.customerName.trim();
  }
  let realAddress = "";
  let justGotAddress = false;
  const cleanedDraftAddr = cleanParsedAddress(draftAddress || "");
  if (cleanedDraftAddr.length >= 6 && looksLikeAddressText(cleanedDraftAddr)) {
    realAddress = cleanedDraftAddr;
    if (looksLikeAddressText(customerMessage)) justGotAddress = true;
  }
  if (!realAddress && looksLikeAddressText(customerMessage)) {
    const stripped = cleanParsedAddress(stripBdPhonesFromText(customerMessage)).replace(/(?:নাম|name|কাস্টমার(?:ের)?\s*নাম)\s*[:\-–=]?\s*[^\n,;]+/gi, "").trim();
    if (stripped.length >= 6) {
      realAddress = stripped;
      justGotAddress = true;
    }
  }
  if (!realAddress && cleanedDraftAddr.length >= 6) {
    realAddress = cleanedDraftAddr;
  }
  if (!realAddress) {
    for (const t of recentCustomerTurns) {
      if (looksLikeAddressText(t.text)) {
        const stripped = cleanParsedAddress(stripBdPhonesFromText(t.text));
        if (stripped.length >= 6) {
          realAddress = stripped;
          break;
        }
      }
    }
  }
  if (!realAddress && profile?.address && profile.address.trim().length >= 6) {
    realAddress = profile.address.trim();
  }
  if (!realAddress && reuseSavedAddr && savedContact.address && savedContact.address.trim().length >= 6) {
    realAddress = savedContact.address.trim();
  }
  return {
    name: realName.slice(0, 80),
    phone: normalizePhoneField(realPhone),
    address: realAddress.slice(0, 260),
    hasName: isUsableOrderCustomerName(realName),
    hasPhone: realPhone.replace(/\D+/g, "").length >= 10,
    hasAddress: realAddress.length >= 6,
    justGotName,
    justGotPhone: Boolean(phoneInCurrentMsg),
    justGotAddress
  };
}
function savePartialCustomerDetails(convKey, platform, senderName, effectiveProfileName, details) {
  if (!convKey) return;
  const norm = normalizeCustomerKey(convKey);
  const prev = store.customers[norm];
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const nextAddress = details.hasAddress ? details.address.slice(0, 260) : prev?.address || "";
  const nextDisplayName = details.hasName ? details.name.slice(0, 80) : prev?.displayName || senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0";
  const nextNameConfirmed = Boolean(prev?.nameConfirmedInChat) || details.hasName && details.justGotName;
  if (nextAddress === (prev?.address || "") && nextDisplayName === (prev?.displayName || "") && nextNameConfirmed === Boolean(prev?.nameConfirmedInChat)) {
    return;
  }
  store.customers[norm] = {
    ...prev,
    key: norm,
    displayName: nextDisplayName,
    whatsappProfileName: effectiveProfileName || prev?.whatsappProfileName || "",
    nameConfirmedInChat: nextNameConfirmed,
    platform: prev?.platform || platform,
    phone: prev?.phone || "",
    address: nextAddress,
    firstSeenAt: prev?.firstSeenAt || nowIso,
    lastSeenAt: nowIso,
    totalMessages: prev?.totalMessages || 0,
    messages: prev?.messages || []
  };
  saveStore();
}
function buildMissingOrderInfoReply(params) {
  const gotParts = [];
  if (params.hasName) gotParts.push("\u09A8\u09BE\u09AE");
  if (params.hasPhone) gotParts.push("\u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0");
  if (params.hasAddress) gotParts.push("\u09A0\u09BF\u0995\u09BE\u09A8\u09BE");
  const missingParts = [];
  if (!params.hasName) missingParts.push("\u09A8\u09BE\u09AE");
  if (!params.hasPhone) missingParts.push("\u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0");
  if (!params.hasAddress) missingParts.push("\u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE");
  const greet = params.hasName && params.knownName ? `\u09A7\u09A8\u09CD\u09AF\u09AC\u09BE\u09A6 ${params.knownName}!` : "\u09A7\u09A8\u09CD\u09AF\u09AC\u09BE\u09A6!";
  const gotText = gotParts.length > 0 ? ` \u0986\u09AA\u09A8\u09BE\u09B0 ${gotParts.join(", ")} \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09BF\u0964` : "";
  if (!params.hasProduct) {
    if (missingParts.length > 0) {
      return `${greet}${gotText} \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0995\u09CB\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u099F\u09BF \u0995\u09A4 \u0995\u09C7\u099C\u09BF/\u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A8\u09C7\u09AC\u09C7\u09A8 \u098F\u09AC\u0982 \u0986\u09AA\u09A8\u09BE\u09B0 ${missingParts.join(" \u0993 ")} \u09A6\u09BF\u09A8\u0964`;
    }
    return `${greet}${gotText} \u0995\u09CB\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u099F\u09BF \u0995\u09A4 \u0995\u09C7\u099C\u09BF/\u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A8\u09C7\u09AC\u09C7\u09A8 \u099C\u09BE\u09A8\u09BE\u09B2\u09C7\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09C7 \u09A6\u09BF\u099A\u09CD\u099B\u09BF\u0964`;
  }
  const prodPrefix = params.productName ? ` "${params.productName}"-\u098F\u09B0` : "";
  return `${greet}${gotText}${prodPrefix} \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09A4\u09C7 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 ${missingParts.join(" \u0993 ")} \u09A6\u09BF\u09A8\u0964`;
}
function addOrderItemRecord(order, product, productName, quantity, customerMessage) {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(quantity) || 1)) * 1e3) / 1e3;
  const resolvedName = (product ? product.name : productName || "\u09AA\u09A3\u09CD\u09AF").trim().slice(0, 120);
  const resolvedPrice = product ? parseProductMoqSpec(product).unitPrice : 0;
  const prevItems = Array.isArray(order.items) && order.items.length > 0 ? order.items.map((it) => ({ ...it })) : [
    {
      productId: order.productId,
      productName: order.productName,
      quantity: Math.max(0.05, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0)
    }
  ];
  const existingIdx = prevItems.findIndex(
    (it) => product && it.productId && it.productId === product.id || it.productName.trim().toLowerCase() === resolvedName.toLowerCase()
  );
  if (existingIdx >= 0) {
    prevItems[existingIdx] = {
      ...prevItems[existingIdx],
      quantity: Math.round(Math.min(500, prevItems[existingIdx].quantity + qty) * 1e3) / 1e3,
      unitPrice: prevItems[existingIdx].unitPrice || resolvedPrice
    };
  } else {
    prevItems.push({
      productId: product ? product.id : null,
      productName: resolvedName,
      quantity: qty,
      unitPrice: resolvedPrice
    });
  }
  const summary = summarizeOrderItems(prevItems);
  const deliveryArea = inferDeliveryArea(order.address, order.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items: prevItems,
    products: store.products,
    deliveryArea,
    settings: store.settings
  });
  const deliveryCharge = deliveryCalc.charge;
  const totalAmount = summary.subtotal + deliveryCharge;
  const noteText = `\u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4: ${resolvedName} \xD7 ${qty} (${customerMessage.slice(0, 80)})`;
  const updated = {
    ...order,
    items: prevItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea,
    deliveryCharge,
    totalAmount,
    modificationNote: noteText.slice(0, 260),
    notes: order.notes ? `${order.notes} | ${noteText}`.slice(-300) : noteText.slice(0, 300),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const idx = store.orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    saveStore();
  }
  return updated;
}
function isGenericPlaceholderProductName(name) {
  const n = (name || "").trim().toLowerCase();
  if (!n) return true;
  return n === "\u09AA\u09A3\u09CD\u09AF" || n === "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u0995\u09C3\u09A4 \u09AA\u09A3\u09CD\u09AF" || n === "product" || n === "item" || n === "unknown";
}
function normalizeOrderPhoneKey(phone) {
  const digits = bnDigitsToAscii(String(phone || "")).replace(/\D+/g, "");
  if (!digits) return "";
  return digits.length >= 10 ? digits.slice(-10) : digits;
}
function findRecentPendingOrderForConsolidation(openOrders, params) {
  const cleanPhoneKey = normalizeOrderPhoneKey(params.phone);
  const cleanSender = (params.senderName || "").trim().toLowerCase();
  const candidates = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const o of [...Array.isArray(openOrders) ? openOrders : [], ...store.orders]) {
    if (!o || o.status !== "pending" || seenIds.has(o.id)) continue;
    seenIds.add(o.id);
    candidates.push(o);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt || "") || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt || "") || 0;
    return tb - ta;
  });
  for (const o of candidates) {
    const orderPhoneKey = normalizeOrderPhoneKey(o.phone);
    if (cleanPhoneKey.length >= 8 && orderPhoneKey.length >= 8 && orderPhoneKey === cleanPhoneKey) {
      return o;
    }
  }
  const canMatchByName = cleanSender.length >= 2 && cleanSender !== "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0" && cleanSender !== "customer" && (params.matchByNameWhenNoPhone !== false || cleanPhoneKey.length < 8);
  if (canMatchByName) {
    for (const o of candidates) {
      const orderSender = (o.senderName || "").trim().toLowerCase();
      const orderCustomer = (o.customerName || "").trim().toLowerCase();
      if (orderSender === cleanSender || orderCustomer === cleanSender) {
        const orderPhoneKey = normalizeOrderPhoneKey(o.phone);
        if (cleanPhoneKey.length >= 8 && orderPhoneKey.length >= 8 && orderPhoneKey !== cleanPhoneKey) {
          continue;
        }
        return o;
      }
    }
  }
  return null;
}
function consolidateIntoRecentPendingOrder(existingOrder, params) {
  const nextName = params.customerName && params.customerName.trim() && params.customerName.trim() !== "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0" ? params.customerName.trim().slice(0, 80) : existingOrder.customerName;
  const nextPhone = normalizePhoneField(params.phone || "") || existingOrder.phone;
  const nextAddress = params.address && params.address.trim().length >= 5 ? params.address.trim().slice(0, 260) : existingOrder.address;
  const existingIsPlaceholder = !existingOrder.productId && isGenericPlaceholderProductName(existingOrder.productName);
  const incomingValidItems = params.items.filter(
    (it) => it && (it.productId || !isGenericPlaceholderProductName(it.productName))
  );
  const prevItems = Array.isArray(existingOrder.items) && existingOrder.items.length > 0 ? existingOrder.items.map((it) => ({ ...it })) : [
    {
      productId: existingOrder.productId,
      productName: existingOrder.productName,
      quantity: Math.max(0.05, Number(existingOrder.quantity) || 1),
      unitPrice: Math.max(0, Number(existingOrder.unitPrice) || 0)
    }
  ];
  const isExplicitAddMsg = params.mergeMode === "append" || /(আরও|আরো|সাথে|আরেক|আরও\s*একটা|যোগ\s*কর|এড\s*কর|add|extra|more|plus)/i.test(
    params.customerMessage || ""
  );
  let nextItems;
  if (incomingValidItems.length === 0) {
    nextItems = prevItems;
  } else if (existingIsPlaceholder) {
    nextItems = incomingValidItems.map((it) => ({ ...it }));
  } else {
    const merged = prevItems.map((it) => ({ ...it }));
    for (const incoming of incomingValidItems) {
      const incomingNameLow = String(incoming.productName || "").trim().toLowerCase();
      const matchIdx = merged.findIndex(
        (ex) => incoming.productId && ex.productId && ex.productId === incoming.productId || ex.productName.trim().toLowerCase() === incomingNameLow
      );
      if (matchIdx >= 0) {
        const cur = merged[matchIdx];
        const incomingQty = Math.round(Math.max(0.05, Math.min(500, Number(incoming.quantity) || 1)) * 1e3) / 1e3;
        const nextQty = isExplicitAddMsg ? Math.round(Math.min(500, (Number(cur.quantity) || 0) + incomingQty) * 1e3) / 1e3 : incomingQty;
        const nextUnitPrice = Number(incoming.unitPrice) > 0 ? Number(incoming.unitPrice) : Number(cur.unitPrice) || 0;
        merged[matchIdx] = {
          ...cur,
          productId: cur.productId || incoming.productId || null,
          quantity: nextQty,
          unitPrice: nextUnitPrice
        };
      } else {
        merged.push({
          productId: incoming.productId || null,
          productName: String(incoming.productName || "").trim().slice(0, 120) || "\u09AA\u09A3\u09CD\u09AF",
          quantity: Math.round(Math.max(0.05, Math.min(500, Number(incoming.quantity) || 1)) * 1e3) / 1e3,
          unitPrice: Math.max(0, Number(incoming.unitPrice) || 0)
        });
      }
    }
    nextItems = merged;
  }
  const summary = summarizeOrderItems(nextItems);
  const nextArea = inferDeliveryArea(
    nextAddress,
    params.deliveryArea && params.deliveryArea !== "unknown" ? params.deliveryArea : existingOrder.deliveryArea
  );
  const deliveryCalc = computeDeliveryCharge({
    items: nextItems,
    products: store.products,
    deliveryArea: nextArea,
    settings: store.settings
  });
  const deliveryCharge = typeof params.deliveryChargeOverride === "number" && Number.isFinite(params.deliveryChargeOverride) && params.deliveryChargeOverride >= 0 ? Math.round(params.deliveryChargeOverride) : deliveryCalc.charge;
  const baseDiscount = typeof params.discountOverride === "number" && Number.isFinite(params.discountOverride) && params.discountOverride >= 0 ? Math.round(params.discountOverride) : Math.max(0, Math.round(Number(existingOrder.discount) || 0));
  const discount = Math.min(summary.subtotal + deliveryCharge, baseDiscount);
  const totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
  const noteSource = (params.notes || params.customerMessage || "").trim();
  const updateNote = `\u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4/\u0986\u09AA\u09A1\u09C7\u099F: ${noteSource.slice(0, 90)}`;
  const updated = {
    ...existingOrder,
    customerName: nextName,
    phone: nextPhone,
    address: nextAddress,
    items: nextItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea: nextArea,
    deliveryCharge,
    discount,
    totalAmount,
    modificationNote: updateNote.slice(0, 260),
    notes: existingOrder.notes ? `${existingOrder.notes} | ${updateNote}`.slice(-300) : updateNote.slice(0, 300),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const idx = store.orders.findIndex((o) => o.id === existingOrder.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    autoTagCustomerOnOrder(updated);
    saveStore();
  }
  return updated;
}
function updateOrderQuantityRecord(order, newQty, customerMessage, targetProduct) {
  const qty = Math.round(Math.max(0.05, Math.min(500, Number(newQty) || 1)) * 1e3) / 1e3;
  const prevItems = Array.isArray(order.items) && order.items.length > 0 ? order.items : [
    {
      productId: order.productId,
      productName: order.productName,
      quantity: Math.max(0.05, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0)
    }
  ];
  let targetIdx = 0;
  if (targetProduct) {
    const foundIdx = prevItems.findIndex(
      (it) => it.productId && it.productId === targetProduct.id || it.productName.trim().toLowerCase() === targetProduct.name.trim().toLowerCase()
    );
    if (foundIdx >= 0) targetIdx = foundIdx;
  }
  const oldQty = prevItems[targetIdx].quantity;
  const nextItems = prevItems.map((it, idx2) => {
    if (idx2 !== targetIdx) return it;
    const rescuedPrice = it.unitPrice > 0 ? it.unitPrice : targetProduct ? parseProductMoqSpec(targetProduct).unitPrice : 0;
    return { ...it, quantity: qty, unitPrice: rescuedPrice };
  });
  const summary = summarizeOrderItems(nextItems);
  const deliveryArea = inferDeliveryArea(order.address, order.deliveryArea);
  const deliveryCalc = computeDeliveryCharge({
    items: nextItems,
    products: store.products,
    deliveryArea,
    settings: store.settings
  });
  const deliveryCharge = deliveryCalc.charge;
  const totalAmount = summary.subtotal + deliveryCharge;
  const noteText = `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7\u09C7 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0986\u09AA\u09A1\u09C7\u099F (${prevItems[targetIdx].productName}): \u0986\u0997\u09C7 ${oldQty} \u2192 \u098F\u0996\u09A8 ${qty} (${customerMessage.slice(0, 70)})`;
  const updated = {
    ...order,
    items: nextItems,
    productId: summary.productId,
    productName: summary.productName,
    quantity: summary.quantity,
    unitPrice: summary.unitPrice,
    deliveryArea,
    deliveryCharge,
    totalAmount,
    modificationNote: noteText.slice(0, 260),
    notes: order.notes ? `${order.notes} | ${noteText}`.slice(-300) : noteText.slice(0, 300),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const idx = store.orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    store.orders[idx] = updated;
    saveStore();
  }
  return updated;
}
function flagOrderCancelRequest(params) {
  const { order, platform, source, senderName, phone, customerMessage, replyMessage } = params;
  if (order) {
    const idx = store.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) {
      const prev = store.orders[idx];
      const reason = customerMessage.slice(0, 200);
      store.orders[idx] = {
        ...prev,
        cancelRequested: true,
        cancelReason: reason,
        customerProblem: `\u0995\u09CD\u09AF\u09BE\u09A8\u09B8\u09C7\u09B2 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7: ${reason}`.slice(0, 500),
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      saveStore();
    }
  }
  return recordEscalation({
    platform,
    source,
    senderName,
    phone: phone || order?.phone || extractPhoneFromText(customerMessage),
    category: "cancel_request",
    customerMessage: order ? `[\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${order.orderCode}] ${customerMessage}` : customerMessage,
    replyMessage,
    matchedProductName: order?.productName || null
  });
}
async function generateProductReply(customerMessage, platform, senderName, options) {
  const { settings, products } = store;
  const convKey = options?.conversationKey || "";
  const history = convKey ? getConversationTurns(convKey) : [];
  const alreadyGreeted = history.some(
    (t) => t.role === "assistant" && /(আসসালামু|ওয়ালাইকুম|স্বাগতম|welcome|hello|hi\b)/i.test(t.text)
  );
  const customerOrders = getCustomerOrdersList(senderName, convKey);
  const openOrders = customerOrders.filter((o) => o.status === "pending" || o.status === "confirmed");
  const latestOpenOrder = openOrders[0] || null;
  const hasMediaData = Boolean(options?.mediaBase64 && options?.mediaMimeType);
  const escSource = options?.source === "simulator" ? "simulator" : options?.source === "phone_notification" ? "phone_notification" : "meta_webhook";
  const storedCustomerPhone = convKey ? store.customers[normalizeCustomerKey(convKey)]?.phone || "" : "";
  const senderCleanInfo = cleanCustomerNameAndPhone(senderName, options?.phone || storedCustomerPhone, options?.profileName);
  const profilePhone = senderCleanInfo.phone || storedCustomerPhone;
  const effectiveSenderDisplay = senderCleanInfo.displayName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0";
  const effectiveProfileName = senderCleanInfo.whatsappProfileName || options?.profileName || void 0;
  if (!hasMediaData && detectCancelRequest(customerMessage) && (latestOpenOrder || options?.recordMemory !== false)) {
    const codePart = latestOpenOrder ? ` (${latestOpenOrder.orderCode})` : "";
    const reply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0${codePart} \u09AC\u09BE\u09A4\u09BF\u09B2\u09C7\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7\u099F\u09BF \u0986\u09AE\u09B0\u09BE \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09BF\u0964 \u0986\u09AA\u09BE\u09A4\u09A4 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC \u09B0\u09BE\u0996\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u2014\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8/\u09AE\u09A1\u09BE\u09B0\u09C7\u099F\u09B0 \u099F\u09BF\u09AE \u09A6\u09CD\u09B0\u09C1\u09A4 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C7 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09B8\u09BF\u09A6\u09CD\u09A7\u09BE\u09A8\u09CD\u09A4 \u09A8\u09C7\u09AC\u09C7\u0964`;
    const esc = options?.recordMemory !== false ? flagOrderCancelRequest({
      order: latestOpenOrder,
      platform,
      source: escSource,
      senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      phone: profilePhone || extractPhoneFromText(customerMessage),
      customerMessage,
      replyMessage: reply
    }) : null;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        phone: profilePhone || void 0,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-cancel-guard";
    saveStore();
    return {
      reply,
      matchedProductId: latestOpenOrder?.productId ?? null,
      matchedProductName: latestOpenOrder?.productName ?? null,
      intent: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CD\u09AF\u09BE\u09A8\u09B8\u09C7\u09B2 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7",
      escalationCategory: "cancel_request",
      updatedOrder: latestOpenOrder,
      createdEscalation: esc
    };
  }
  const advOpts = getAdvancedOptionsFromSettings(settings);
  if (!hasMediaData) {
    const quickEscCat = detectEscalationCategory(customerMessage);
    if (quickEscCat === "wholesale" || quickEscCat === "both") {
      const liveWholesaleReply = buildWholesaleCatalogReply(store.wholesaleConfig, products, {
        message: customerMessage,
        shopName: settings.shopName,
        orderPhone: settings.orderPhone
      });
      if (liveWholesaleReply) {
        const reply = quickEscCat === "both" ? `${liveWholesaleReply}

${advOpts.discountReplyText}` : liveWholesaleReply;
        const esc = options?.recordMemory !== false ? recordEscalation({
          platform,
          source: escSource,
          senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          phone: profilePhone || extractPhoneFromText(customerMessage),
          category: quickEscCat,
          customerMessage,
          replyMessage: reply,
          matchedProductName: null
        }) : null;
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply, {
            displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
            profileName: effectiveProfileName,
            phone: profilePhone || void 0,
            platform
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = "local-wholesale-tab";
        saveStore();
        return {
          reply,
          matchedProductId: null,
          matchedProductName: null,
          intent: quickEscCat === "both" ? "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u09A4\u09A5\u09CD\u09AF \u0993 \u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F \u0985\u09A8\u09C1\u09B0\u09CB\u09A7" : "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF / \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 \u09A4\u09A5\u09CD\u09AF (\u099F\u09CD\u09AF\u09BE\u09AC \u09A5\u09C7\u0995\u09C7)",
          escalationCategory: quickEscCat,
          createdEscalation: esc
        };
      }
    }
    if (advOpts.discountEscalationEnabled && (quickEscCat === "discount" || quickEscCat === "wholesale" || quickEscCat === "both")) {
      const reply = quickEscCat === "wholesale" ? advOpts.wholesaleReplyText : advOpts.discountReplyText;
      const esc = options?.recordMemory !== false ? recordEscalation({
        platform,
        source: escSource,
        senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        phone: profilePhone || extractPhoneFromText(customerMessage),
        category: quickEscCat,
        customerMessage,
        replyMessage: reply,
        matchedProductName: null
      }) : null;
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          phone: profilePhone || void 0,
          platform
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "local-discount-escalation";
      saveStore();
      return {
        reply,
        matchedProductId: null,
        matchedProductName: null,
        intent: quickEscCat === "wholesale" ? "\u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 (\u098F\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7)" : "\u09A6\u09BE\u09AE \u0995\u09AE\u09BE\u09A8\u09CB\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 (\u098F\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7)",
        escalationCategory: quickEscCat,
        createdEscalation: esc
      };
    }
  }
  const explicitChatName = !hasMediaData && advOpts.autoUpdateCustomerNameFromChat ? extractCustomerNameFromText(customerMessage) : "";
  if (explicitChatName && convKey && options?.recordMemory !== false) {
    const norm = normalizeCustomerKey(convKey);
    const prev = store.customers[norm];
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const prevClean = cleanCustomerNameAndPhone(
      prev?.displayName || senderName,
      profilePhone || prev?.phone,
      effectiveProfileName || prev?.whatsappProfileName
    );
    store.customers[norm] = {
      ...prev,
      key: norm,
      displayName: explicitChatName.slice(0, 80),
      whatsappProfileName: prevClean.whatsappProfileName,
      nameConfirmedInChat: true,
      platform: prev?.platform || platform,
      phone: prevClean.phone || "",
      address: prev?.address || "",
      firstSeenAt: prev?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: prev?.totalMessages || 0,
      messages: prev?.messages || []
    };
    saveStore();
  }
  const savedContact = getCustomerSavedContact(senderName, convKey, customerOrders);
  const explicitAddToOrder = !hasMediaData && isExplicitAddToExistingOrder(customerMessage);
  const wrongProductComplaint = !hasMediaData && isWrongProductComplaint(customerMessage);
  const reuseSavedAddr = !hasMediaData && isReuseSavedAddressIntent(customerMessage);
  const localProductMatch = !hasMediaData ? findBestMatchingProduct(customerMessage, products, 4) : null;
  const localMsgQty = !hasMediaData ? extractRequestedQuantity(customerMessage) : null;
  if (wrongProductComplaint && latestOpenOrder) {
    const wantedProd = findRequestedProductInComplaint(customerMessage, products) || (localProductMatch && !orderContainsProduct(latestOpenOrder, localProductMatch.product) ? localProductMatch.product : null);
    const wantedText = wantedProd ? `\u0986\u09AA\u09A8\u09BF "${wantedProd.name}" (\u09F3${wantedProd.price}) \u09A8\u09BF\u09A4\u09C7 \u099A\u09BE\u099A\u09CD\u099B\u09C7\u09A8\u2014\u0986\u09AE\u09B0\u09BE \u09B8\u09C7\u099F\u09BF \u09AC\u09C1\u099D\u09A4\u09C7 \u09AA\u09C7\u09B0\u09C7\u099B\u09BF\u0964 \u0986\u09AA\u09A8\u09BF \u099A\u09BE\u0987\u09B2\u09C7 \u09B2\u09BF\u0996\u09C1\u09A8: "\u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B9\u09BF\u09B8\u09C7\u09AC\u09C7 ${wantedProd.name} \u09E7 \u0995\u09C7\u099C\u09BF \u09A6\u09BF\u09A8", \u0985\u09A5\u09AC\u09BE \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (${latestOpenOrder.orderCode}) \u09AC\u09BE\u09A4\u09BF\u09B2 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 \u09AC\u09B2\u09C1\u09A8, \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u099F\u09BF\u09AE \u09A0\u09BF\u0995 \u0995\u09B0\u09C7 \u09A6\u09C7\u09AC\u09C7\u0964` : `\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u099B\u09A8\u09CD\u09A6\u09C7\u09B0 \u09B8\u09A0\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF\u099F\u09BF\u09B0 \u09A8\u09BE\u09AE \u0993 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09B2\u09BF\u0996\u09C7 \u09A6\u09BF\u09A8 (\u09AF\u09C7\u09AE\u09A8: "\u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B9\u09BF\u09B8\u09C7\u09AC\u09C7 \u09E7 \u0995\u09C7\u099C\u09BF \u0998\u09BF \u09A6\u09BF\u09A8")\u2014\u0986\u09AE\u09B0\u09BE \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (${latestOpenOrder.orderCode}) \u0985\u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09BF\u09A4 \u09B0\u09C7\u0996\u09C7 \u09A8\u09A4\u09C1\u09A8 \u0995\u09B0\u09C7 \u09A0\u09BF\u0995 \u0995\u09B0\u09C7 \u09A6\u09C7\u09AC\u0964`;
    const reply = `\u09A6\u09C1\u0983\u0996\u09BF\u09A4 \u09AD\u09C1\u09B2 \u09AC\u09CB\u099D\u09BE\u09AC\u09C1\u099D\u09BF\u09B0 \u099C\u09A8\u09CD\u09AF! \u0986\u09AA\u09A8\u09BE\u09B0 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF (${latestOpenOrder.orderCode}: ${latestOpenOrder.productName} \xD7 ${latestOpenOrder.quantity}) \u0995\u09CB\u09A8\u09CB \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09A8\u09BF\u0964

${wantedText}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-wrong-product-guard";
    saveStore();
    return {
      reply,
      matchedProductId: wantedProd?.id ?? null,
      matchedProductName: wantedProd?.name ?? null,
      intent: "\u09AD\u09C1\u09B2 \u09AA\u09A3\u09CD\u09AF \u09B8\u0982\u09B6\u09CB\u09A7\u09A8 (\u09B8\u09C1\u09B0\u0995\u09CD\u09B7\u09BF\u09A4)"
    };
  }
  const moqAnalysis = !hasMediaData ? analyzeMoqInquiry(customerMessage, products, settings) : null;
  if (moqAnalysis?.verdictCode === "faq" && moqAnalysis.policyFaqReply) {
    const reply = moqAnalysis.policyFaqReply;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-moq-faq";
    saveStore();
    return {
      reply,
      matchedProductId: null,
      matchedProductName: null,
      intent: "MOQ \u09A8\u09C0\u09A4\u09BF\u09AE\u09BE\u09B2\u09BE (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  if (moqAnalysis?.verdictCode === "ambiguity" && moqAnalysis.suggestedReply && !explicitAddToOrder) {
    const reply = moqAnalysis.suggestedReply;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-ambiguity-guard";
    saveStore();
    return {
      reply,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09AA\u09A3\u09CD\u09AF \u09AD\u09CD\u09AF\u09BE\u09B0\u09BF\u09AF\u09BC\u09C7\u09B6\u09A8 \u09AF\u09BE\u099A\u09BE\u0987"
    };
  }
  if (explicitAddToOrder && latestOpenOrder && localProductMatch && options?.autoCreateOrder !== false) {
    const qtyToAdd = localMsgQty || 1;
    const updatedOrder2 = addOrderItemRecord(
      latestOpenOrder,
      localProductMatch.product,
      localProductMatch.product.name,
      qtyToAdd,
      customerMessage
    );
    const reply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 (${updatedOrder2.orderCode}) \u09B8\u09BE\u09A5\u09C7 "${localProductMatch.product.name}" (${qtyToAdd}) \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder2)}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-order-add-item";
    saveStore();
    return {
      reply,
      matchedProductId: localProductMatch.product.id,
      matchedProductName: localProductMatch.product.name,
      intent: "\u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09AA\u09A3\u09CD\u09AF \u09AF\u09C1\u0995\u09CD\u09A4",
      updatedOrder: updatedOrder2
    };
  }
  if (!explicitAddToOrder && reuseSavedAddr && isNewOrderActionPhrase(customerMessage) && localProductMatch && (savedContact.phone.length >= 8 || savedContact.address.length >= 6) && options?.autoCreateOrder !== false && !(moqAnalysis?.enabled && moqAnalysis.items.length > 0)) {
    const orderQty = localMsgQty || 1;
    const targetSpec = parseProductMoqSpec(localProductMatch.product);
    if (moqAnalysis?.enabled && targetSpec.isMoqManaged && orderQty + 1e-9 < targetSpec.moqQty) {
      const rejectedValidation = validateMoqOrder(
        [
          {
            product: localProductMatch.product,
            spec: targetSpec,
            quantity: orderQty,
            rawQtyText: formatQtyDisplay(orderQty, targetSpec.unit),
            unitPrice: targetSpec.unitPrice,
            lineTotal: Math.round(orderQty * targetSpec.unitPrice),
            meetsOwnMoq: false
          }
        ],
        {
          enabled: moqAnalysis.enabled,
          defaultMinKg: moqAnalysis.defaultMinKg,
          mixedThresholdKg: moqAnalysis.thresholdKg,
          mixedFreeAfterItemCount: moqAnalysis.mixedFreeAfterItemCount
        }
      );
      const reply = formatMoqSummaryReply(rejectedValidation, settings);
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          platform
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "local-moq-guard";
      saveStore();
      return {
        reply,
        matchedProductId: localProductMatch.product.id,
        matchedProductName: localProductMatch.product.name,
        intent: "MOQ \u09AF\u09BE\u099A\u09BE\u0987 (\u09B0\u09BF\u099C\u09C7\u0995\u09CD\u099F\u09C7\u09A1)"
      };
    }
    const orderKey = `${senderName || "cust"}|${savedContact.phone || savedContact.address}|${localProductMatch.product.id}|${orderQty}`;
    const lastOrderAt = recentAutoOrderKeys.get(orderKey);
    if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1e3) {
      recentAutoOrderKeys.set(orderKey, Date.now());
      const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
        customerMessage,
        phone: savedContact.phone,
        senderName,
        incomingProduct: localProductMatch.product,
        incomingProductName: localProductMatch.product.name
      });
      if (pendingMergeTarget) {
        const specPrice = parseProductMoqSpec(localProductMatch.product);
        const unitPrice = resolveVariantPriceForCartItem(
          specPrice,
          orderQty,
          `${customerMessage} ${localProductMatch.product.name}`
        ).unitPrice;
        const mergedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: savedContact.customerName,
          phone: savedContact.phone,
          address: savedContact.address,
          deliveryArea: savedContact.deliveryArea,
          items: [
            {
              productId: localProductMatch.product.id,
              productName: localProductMatch.product.name,
              quantity: orderQty,
              unitPrice
            }
          ],
          customerMessage,
          mergeMode: "append"
        });
        const reply2 = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0986\u0997\u09C7\u09B0 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 (${mergedOrder.orderCode}) \u09B8\u09BE\u09A5\u09C7 "${localProductMatch.product.name}" \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(mergedOrder)}`;
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply2, {
            displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
            profileName: effectiveProfileName,
            platform,
            phone: savedContact.phone || void 0,
            address: savedContact.address || void 0
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = "local-pending-order-merge";
        saveStore();
        return {
          reply: reply2,
          matchedProductId: mergedOrder.productId,
          matchedProductName: mergedOrder.productName,
          intent: "\u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 \u09AA\u09A3\u09CD\u09AF \u09AF\u09C1\u0995\u09CD\u09A4",
          updatedOrder: mergedOrder
        };
      }
      const newOrder = createOrderRecord({
        platform,
        source: options?.source || "phone_notification",
        senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        customerName: savedContact.customerName,
        phone: savedContact.phone,
        address: savedContact.address,
        product: localProductMatch.product,
        productName: localProductMatch.product.name,
        quantity: orderQty,
        deliveryArea: savedContact.deliveryArea,
        customerProblem: "",
        notes: `\u0986\u0997\u09C7\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE\u09AF\u09BC \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0: ${customerMessage.slice(0, 120)}`
      });
      const prevNote = latestOpenOrder ? ` (\u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${latestOpenOrder.orderCode} \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1/\u0985\u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09BF\u09A4 \u09B0\u09AF\u09BC\u09C7\u099B\u09C7)` : "";
      const reply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF (${newOrder.orderCode}) \u0986\u09B2\u09BE\u09A6\u09BE\u09AD\u09BE\u09AC\u09C7 \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7${prevNote}!

${formatOrderInvoice(newOrder)}`;
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply, {
          displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          platform,
          phone: savedContact.phone || void 0,
          address: savedContact.address || void 0
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "local-new-order-saved-address";
      saveStore();
      return {
        reply,
        matchedProductId: localProductMatch.product.id,
        matchedProductName: localProductMatch.product.name,
        intent: "\u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (\u0986\u0997\u09C7\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE)",
        createdOrder: newOrder
      };
    }
  }
  const requestedQty = !hasMediaData ? detectQuantityChange(customerMessage) : null;
  const mentionsDifferentProduct = Boolean(
    latestOpenOrder && localProductMatch && !orderContainsProduct(latestOpenOrder, localProductMatch.product)
  );
  if (requestedQty !== null && latestOpenOrder && !mentionsDifferentProduct && !explicitAddToOrder && !wrongProductComplaint && options?.autoCreateOrder !== false) {
    if (moqAnalysis?.enabled) {
      const baseItems = Array.isArray(latestOpenOrder.items) && latestOpenOrder.items.length > 0 ? latestOpenOrder.items : [
        {
          productId: latestOpenOrder.productId,
          productName: latestOpenOrder.productName,
          quantity: latestOpenOrder.quantity,
          unitPrice: latestOpenOrder.unitPrice
        }
      ];
      const targetProdId = localProductMatch?.product.id || latestOpenOrder.productId;
      const simulatedCart = baseItems.map((it) => {
        const prod = products.find((p) => p.id === it.productId || p.name === it.productName);
        if (!prod) return null;
        const spec = parseProductMoqSpec(prod);
        if (!spec.isMoqManaged) return null;
        const nextQty = prod.id === targetProdId ? requestedQty : it.quantity;
        return {
          product: prod,
          spec,
          quantity: nextQty,
          rawQtyText: formatQtyDisplay(nextQty, spec.unit),
          unitPrice: spec.unitPrice,
          lineTotal: Math.round(nextQty * spec.unitPrice),
          meetsOwnMoq: nextQty + 1e-9 >= spec.moqQty
        };
      }).filter((x) => Boolean(x));
      if (simulatedCart.length > 0) {
        const modCheck = validateMoqOrder(simulatedCart, {
          enabled: moqAnalysis.enabled,
          defaultMinKg: moqAnalysis.defaultMinKg,
          mixedThresholdKg: moqAnalysis.thresholdKg,
          mixedFreeAfterItemCount: moqAnalysis.mixedFreeAfterItemCount
        });
        if (!modCheck.accepted) {
          const reply2 = formatMoqSummaryReply(modCheck, settings);
          if (convKey && options?.recordMemory !== false) {
            appendConversationTurn(convKey, customerMessage, reply2, {
              displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
              profileName: effectiveProfileName,
              platform
            });
          }
          store.replyStats.localRepliesCount += 1;
          store.replyStats.lastProvider = "local-moq-guard";
          saveStore();
          return {
            reply: reply2,
            matchedProductId: targetProdId || null,
            matchedProductName: localProductMatch?.product.name || latestOpenOrder.productName,
            intent: "MOQ \u09AF\u09BE\u099A\u09BE\u0987 (\u09B0\u09BF\u099C\u09C7\u0995\u09CD\u099F\u09C7\u09A1)"
          };
        }
      }
    }
    const updatedOrder2 = updateOrderQuantityRecord(
      latestOpenOrder,
      requestedQty,
      customerMessage,
      localProductMatch?.product || null
    );
    const reply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF (${updatedOrder2.orderCode}) \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder2)}`;
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-order-update";
    saveStore();
    return {
      reply,
      matchedProductId: updatedOrder2.productId,
      matchedProductName: updatedOrder2.productName,
      intent: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u09AA\u09A1\u09C7\u099F",
      updatedOrder: updatedOrder2
    };
  }
  const isInfoOnlyQuestion = /(মেয়াদ|এক্সপায়ার|কোয়ালিটি|উপকারিতা|কিভাবে|কীভাবে|কোথায়\s*থেকে|তৈরি|উপাদান|expiry|quality|benefit|how\s*to|ingredients?)/i.test(
    customerMessage
  ) && extractPhoneFromText(customerMessage).length < 10 && !reuseSavedAddr && !/(অর্ডার|order|দাও|দেন|দিন|নিব|নেব|চাই|দাম\s*কত|কত\s*টাকা|মোট\s*কত|বিল\s*কত|price|koto|total|bill)/i.test(
    customerMessage
  );
  if (moqAnalysis?.enabled && moqAnalysis.validation && moqAnalysis.items.length > 0 && !explicitAddToOrder && !wrongProductComplaint && !isInfoOnlyQuestion) {
    const parsedItems = moqAnalysis.items;
    const validation = moqAnalysis.validation;
    const customerProfile = convKey ? store.customers[normalizeCustomerKey(convKey)] : void 0;
    const verifiedDetails = collectVerifiedOrderDetailsFromChat({
      customerMessage,
      history,
      explicitChatName,
      savedContact,
      profile: customerProfile,
      reuseSavedAddr,
      products
    });
    const hasAllRequiredForOrder = verifiedDetails.hasName && verifiedDetails.hasPhone && verifiedDetails.hasAddress;
    const hasAnyContactHintInMsg = verifiedDetails.justGotPhone || verifiedDetails.justGotAddress || verifiedDetails.justGotName || reuseSavedAddr;
    const canConfirmNow = options?.autoCreateOrder !== false && hasAllRequiredForOrder && hasAnyContactHintInMsg;
    if (!validation.accepted) {
      const reply2 = moqAnalysis.suggestedReply || formatMoqSummaryReply(validation, settings);
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply2, {
          displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          platform
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "local-moq-guard";
      saveStore();
      return {
        reply: reply2,
        matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : null,
        matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null,
        intent: "MOQ \u09AF\u09BE\u099A\u09BE\u0987 (\u09B0\u09BF\u099C\u09C7\u0995\u09CD\u099F\u09C7\u09A1)"
      };
    }
    if (options?.autoCreateOrder !== false && hasAnyContactHintInMsg && !hasAllRequiredForOrder) {
      if (convKey && options?.recordMemory !== false) {
        savePartialCustomerDetails(convKey, platform, senderName, effectiveProfileName, verifiedDetails);
      }
      const reply2 = buildMissingOrderInfoReply({
        hasName: verifiedDetails.hasName,
        hasPhone: verifiedDetails.hasPhone,
        hasAddress: verifiedDetails.hasAddress,
        hasProduct: true,
        knownName: verifiedDetails.name,
        productName: parsedItems.map((it) => it.product.name).join(", ")
      });
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, reply2, {
          displayName: verifiedDetails.hasName ? verifiedDetails.name : senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          platform,
          phone: verifiedDetails.hasPhone ? verifiedDetails.phone : void 0
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "local-order-collect-info";
      saveStore();
      return {
        reply: reply2,
        matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : null,
        matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null,
        intent: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF \u09B8\u0982\u0997\u09CD\u09B0\u09B9"
      };
    }
    if (canConfirmNow) {
      const phoneToUse = verifiedDetails.phone;
      const addrToUse = verifiedDetails.address;
      const nameToUse = verifiedDetails.name;
      const orderKey = `${senderName || "cust"}|${phoneToUse}|${parsedItems.map((i) => `${i.product.id}:${i.quantity}`).join(",")}`;
      const lastOrderAt = recentAutoOrderKeys.get(orderKey);
      if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1e3) {
        recentAutoOrderKeys.set(orderKey, Date.now());
        const orderItems = parsedItems.map((it) => ({
          productId: it.product.id,
          productName: it.product.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice
        }));
        const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
          customerMessage,
          phone: phoneToUse,
          senderName,
          incomingProduct: parsedItems.length === 1 ? parsedItems[0].product : null,
          incomingProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null
        });
        if (pendingMergeTarget) {
          const mergedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
            customerName: nameToUse,
            phone: phoneToUse,
            address: addrToUse,
            deliveryArea: addrToUse ? inferDeliveryArea(addrToUse, savedContact.deliveryArea) : savedContact.deliveryArea,
            items: orderItems,
            customerMessage,
            mergeMode: "smart"
          });
          const reply3 = `\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 (${mergedOrder.orderCode}) \u09AA\u09A3\u09CD\u09AF \u0993 \u09A4\u09A5\u09CD\u09AF \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(mergedOrder)}`;
          if (convKey && options?.recordMemory !== false) {
            appendConversationTurn(convKey, customerMessage, reply3, {
              displayName: nameToUse,
              profileName: effectiveProfileName,
              platform,
              phone: phoneToUse || void 0,
              address: addrToUse || void 0
            });
          }
          store.replyStats.localRepliesCount += 1;
          store.replyStats.lastProvider = "local-moq-order-merge";
          saveStore();
          return {
            reply: reply3,
            matchedProductId: mergedOrder.productId,
            matchedProductName: mergedOrder.productName,
            intent: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u09AA\u09A1\u09C7\u099F (\u09A1\u09C1\u09AA\u09CD\u09B2\u09BF\u0995\u09C7\u099F \u09B0\u09CB\u09A7)",
            updatedOrder: mergedOrder
          };
        }
        const newOrder = createOrderRecord({
          platform,
          source: options?.source || "phone_notification",
          senderName: senderName || nameToUse,
          customerName: nameToUse,
          phone: phoneToUse,
          address: addrToUse,
          product: parsedItems[0].product,
          productName: parsedItems[0].product.name,
          quantity: parsedItems[0].quantity,
          items: orderItems,
          deliveryArea: addrToUse ? inferDeliveryArea(addrToUse, savedContact.deliveryArea) : savedContact.deliveryArea,
          notes: `\u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F MOQ \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 (${validation.reason}): ${customerMessage.slice(0, 120)}`
        });
        const reply2 = formatOrderInvoice(newOrder);
        if (convKey && options?.recordMemory !== false) {
          appendConversationTurn(convKey, customerMessage, reply2, {
            displayName: nameToUse,
            profileName: effectiveProfileName,
            platform,
            phone: phoneToUse || void 0,
            address: addrToUse || void 0
          });
        }
        store.replyStats.localRepliesCount += 1;
        store.replyStats.lastProvider = "local-moq-order";
        saveStore();
        return {
          reply: reply2,
          matchedProductId: newOrder.productId,
          matchedProductName: newOrder.productName,
          intent: "\u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F MOQ \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE",
          createdOrder: newOrder
        };
      }
    }
    const reply = moqAnalysis.suggestedReply || formatMoqSummaryReply(validation, settings);
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, reply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.localRepliesCount += 1;
    store.replyStats.lastProvider = "local-moq-summary";
    saveStore();
    return {
      reply,
      matchedProductId: parsedItems.length === 1 ? parsedItems[0].product.id : null,
      matchedProductName: parsedItems.length === 1 ? parsedItems[0].product.name : null,
      intent: validation.reason === "mixed_10kg_rule_ok" ? "\u09E7\u09E6 \u0995\u09C7\u099C\u09BF Mixed Order \u0997\u09CD\u09B0\u09B9\u09A3\u09AF\u09CB\u0997\u09CD\u09AF" : "MOQ \u0993 \u09AE\u09C2\u09B2\u09CD\u09AF \u09B8\u09BE\u09AE\u09BE\u09B0\u09BF"
    };
  }
  if (store.integrations?.couriers?.autoTrackSync && customerOrders.length > 0 && /(ORD-\d+|আমার\s*অর্ডার|অর্ডারের?\s*(অবস্থা|স্ট্যাটাস|আপডেট)|কোথায়\s*আছে|কুরিয়ার|ট্র্যাকিং|tracking|cn\b|kobe\s*pabo|amar\s*order)/i.test(
    customerMessage
  )) {
    const codeMatch = customerMessage.match(/ORD-\d+/i);
    const targetOrder = codeMatch ? customerOrders.find((o) => o.orderCode.toUpperCase() === codeMatch[0].toUpperCase()) : customerOrders.find((o) => Boolean(o.trackingCode)) || customerOrders[0];
    if (targetOrder && targetOrder.trackingCode) {
      try {
        const live = await fetchCourierTrackingStatus(store.integrations, targetOrder);
        const ordIdx = store.orders.findIndex((o) => o.id === targetOrder.id);
        if (ordIdx >= 0) {
          store.orders[ordIdx] = {
            ...store.orders[ordIdx],
            courierStatus: live.statusText,
            consignmentId: live.consignmentId || store.orders[ordIdx].consignmentId || "",
            trackingCode: live.trackingCode || store.orders[ordIdx].trackingCode || "",
            updatedAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          targetOrder.courierStatus = live.statusText;
          targetOrder.consignmentId = store.orders[ordIdx].consignmentId;
          targetOrder.trackingCode = store.orders[ordIdx].trackingCode;
          saveStore();
        }
      } catch {
      }
    }
  }
  if (!hasMediaData) {
    const localHit = tryLocalZeroTokenReply({
      message: customerMessage,
      products,
      settings,
      customerOrders,
      alreadyGreeted,
      history
    });
    if (localHit) {
      if (convKey && options?.recordMemory !== false) {
        appendConversationTurn(convKey, customerMessage, localHit.reply, {
          displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
          profileName: effectiveProfileName,
          platform
        });
      }
      store.replyStats.localRepliesCount += 1;
      store.replyStats.lastProvider = "zero-token-local";
      saveStore();
      return {
        reply: localHit.reply,
        matchedProductId: localHit.matchedProductId,
        matchedProductName: localHit.matchedProductName,
        intent: localHit.intent
      };
    }
  }
  const historyText = history.length > 0 ? `

\u0986\u0997\u09C7\u09B0 \u0995\u09A5\u09CB\u09AA\u0995\u09A5\u09A8 (\u09B6\u09C1\u09B0\u09C1 \u09A5\u09C7\u0995\u09C7 \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09AA\u09B0\u09CD\u09AF\u09A8\u09CD\u09A4 \u2014 \u09AA\u09C1\u09A8\u09B0\u09BE\u09AC\u09C3\u09A4\u09CD\u09A4\u09BF \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE):
${history.map((t) => `${t.role === "customer" ? "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0" : "\u0986\u09AA\u09A8\u09BF"}: ${t.text}`).join("\n")}` : "";
  const customerOrdersText = getCustomerOrdersContext(senderName, convKey);
  const knowledgeBlock = settings.knowledgeParagraph?.trim() ? `

\u09A6\u09CB\u0995\u09BE\u09A8\u09A6\u09BE\u09B0\u09C7\u09B0 \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09B8\u09C7\u09AD \u0995\u09B0\u09BE AI \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE \u0993 \u09A8\u09C0\u09A4\u09BF\u09AE\u09BE\u09B2\u09BE (\u09B8\u09B0\u09CD\u09AC\u09CB\u099A\u09CD\u099A \u0985\u0997\u09CD\u09B0\u09BE\u09A7\u09BF\u0995\u09BE\u09B0 \u2014 \u0986\u09AA\u09A1\u09C7\u099F \u09B8\u09AE\u09AF\u09BC: ${settings.updatedAt || "\u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7"}):
${settings.knowledgeParagraph.trim().slice(0, 5e3)}` : "";
  const platformLabel = platform === "whatsapp" ? "WhatsApp" : platform === "messenger" ? "Facebook Messenger" : "\u09AB\u09CB\u09A8 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 (WhatsApp/Messenger)";
  const greetingRule = history.length > 0 || alreadyGreeted ? '\u09E7. \u0995\u09A0\u09CB\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE: \u0986\u0997\u09C7\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C\u09C7 \u09B8\u09BE\u09B2\u09BE\u09AE \u09AC\u09BE \u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u09AF\u09BC\u09C7 \u0997\u09C7\u099B\u09C7\u0964 \u09A4\u09BE\u0987 \u098F\u09AC\u09BE\u09B0 \u0995\u0996\u09A8\u09CB\u0987 "\u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE\u09C1 \u0986\u09B2\u09BE\u0987\u0995\u09C1\u09AE", "\u0993\u09AF\u09BC\u09BE\u09B2\u09BE\u0987\u0995\u09C1\u09AE \u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE", "\u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE" \u09AC\u09BE \u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A8\u09BE\u09AE \u09AA\u09C1\u09A8\u09B0\u09BE\u09AF\u09BC \u09AC\u09B2\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u09AE\u09C2\u09B2 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8\u09C7\u09B0 \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964' : '\u09E7. \u098F\u099F\u09BF \u09AA\u09CD\u09B0\u09A5\u09AE \u09AE\u09C7\u09B8\u09C7\u099C\u0964 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09B8\u09BE\u09B2\u09BE\u09AE \u09A6\u09BF\u09B2\u09C7 \u09B6\u09C1\u09A7\u09C1 \u099B\u09CB\u099F\u09CD\u099F \u0995\u09B0\u09C7 "\u0993\u09AF\u09BC\u09BE\u09B2\u09BE\u0987\u0995\u09C1\u09AE \u0986\u09B8\u09B8\u09BE\u09B2\u09BE\u09AE!" \u09AC\u09B2\u09C7\u0987 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8; \u09AC\u09A1\u09BC \u09B8\u09CD\u09AC\u09BE\u0997\u09A4\u09AE \u09AC\u09BE\u0995\u09CD\u09AF \u09AC\u09BE \u0985\u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C0\u09AF\u09BC \u09AD\u09C2\u09AE\u09BF\u0995\u09BE \u09B2\u09BF\u0996\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964';
  const mediaHint = options?.mediaType === "image" && !options?.mediaBase64 ? "\n\u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F: \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u098F\u0995\u099F\u09BF \u099B\u09AC\u09BF \u09AA\u09BE\u09A0\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8, \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09A5\u09C7\u0995\u09C7 \u099B\u09AC\u09BF\u099F\u09BF\u09B0 \u09AA\u09C2\u09B0\u09CD\u09A3 \u09AB\u09BE\u0987\u09B2 \u09A6\u09C7\u0996\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8 \u09AF\u09C7 \u099B\u09AC\u09BF\u099F\u09BF \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09C7\u09A8, \u09A6\u09CD\u09B0\u09C1\u09A4 \u09A6\u09C7\u0996\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09C7\u09AC\u09C7\u09A8 \u0985\u09A5\u09AC\u09BE \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE/\u09AA\u09CD\u09B0\u09B6\u09CD\u09A8 \u09B2\u09BF\u0996\u09C7 \u09A6\u09BF\u09B2\u09C7 \u098F\u0996\u09A8\u0987 \u09A6\u09BE\u09AE \u0993 \u09A4\u09A5\u09CD\u09AF \u099C\u09BE\u09A8\u09BE\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964" : options?.mediaType === "voice" && !options?.mediaBase64 ? "\n\u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F: \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u098F\u0995\u099F\u09BF \u09AD\u09AF\u09BC\u09C7\u09B8 \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8, \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09A5\u09C7\u0995\u09C7 \u0985\u09A1\u09BF\u0993\u099F\u09BF \u09B6\u09CB\u09A8\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8 \u09AF\u09C7 \u09AD\u09AF\u09BC\u09C7\u09B8\u099F\u09BF \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09C7\u09A8, \u09B6\u09C1\u09A8\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09C7\u09AC\u09C7\u09A8 \u0985\u09A5\u09AC\u09BE \u09B8\u0982\u0995\u09CD\u09B7\u09C7\u09AA\u09C7 \u09B2\u09BF\u0996\u09C7 \u099C\u09BE\u09A8\u09BE\u09B2\u09C7 \u098F\u0996\u09A8\u0987 \u09A4\u09A5\u09CD\u09AF \u0993 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8 \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09AC\u09C7\u09A8\u0964" : options?.mediaBase64 && options?.mediaMimeType?.startsWith("image/") ? "\n\u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F: \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u098F\u0995\u099F\u09BF \u099B\u09AC\u09BF \u09AA\u09BE\u09A0\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964 \u099B\u09AC\u09BF\u099F\u09BF \u09AE\u09A8\u09CB\u09AF\u09CB\u0997 \u09A6\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u0996\u09C1\u09A8 \u2014 \u09AF\u09A6\u09BF \u098F\u099F\u09BF \u0995\u09CB\u09A8\u09CB \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u099B\u09AC\u09BF \u09B9\u09AF\u09BC \u09A4\u09AC\u09C7 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AE\u09BF\u09B2\u09BF\u09AF\u09BC\u09C7 \u09A6\u09BE\u09AE/\u09B8\u09CD\u099F\u0995 \u09AC\u09B2\u09C1\u09A8; \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8\u09B6\u099F \u09B9\u09B2\u09C7 \u099F\u09CD\u09B0\u09BE\u09A8\u099C\u09C7\u0995\u09B6\u09A8/\u099F\u09BE\u0995\u09BE\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09C7\u0996\u09C7 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09C7\u09B6\u09A8 \u09A6\u09BF\u09A8\u0964" : options?.mediaBase64 && options?.mediaMimeType?.startsWith("audio/") ? "\n\u09AC\u09BF\u09B6\u09C7\u09B7 \u09A8\u09CB\u099F: \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u098F\u0995\u099F\u09BF \u09AD\u09AF\u09BC\u09C7\u09B8 \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964 \u0985\u09A1\u09BF\u0993\u099F\u09BF \u09AE\u09A8\u09CB\u09AF\u09CB\u0997 \u09A6\u09BF\u09AF\u09BC\u09C7 \u09B6\u09C1\u09A8\u09C7 \u09A4\u09BE\u09B0 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8\u09C7\u09B0 \u09B8\u09A0\u09BF\u0995 \u0993 \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u09AC\u09BE\u0982\u09B2\u09BE \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964" : "";
  const systemInstruction = `\u0986\u09AA\u09A8\u09BF "${settings.shopName}" \u098F\u09B0 \u098F\u0995\u099C\u09A8 \u0986\u09A8\u09CD\u09A4\u09B0\u09BF\u0995, \u09AC\u09BE\u09B8\u09CD\u09A4\u09AC \u09AE\u09BE\u09A8\u09C1\u09B7 \u09B8\u09C7\u09B2\u09B8 \u098F\u0995\u09CD\u09B8\u09BF\u0995\u09BF\u0989\u099F\u09BF\u09AD (WhatsApp/Messenger \u099A\u09CD\u09AF\u09BE\u099F)\u0964 \u09AA\u09CD\u09B2\u09CD\u09AF\u09BE\u099F\u09AB\u09B0\u09CD\u09AE: ${platformLabel}${senderName ? ` (\u09AA\u09CD\u09B0\u09C7\u09B0\u0995: ${senderName})` : ""}\u0964

\u09B8\u09B0\u09CD\u09AC\u09CB\u099A\u09CD\u099A \u09A8\u09BF\u09AF\u09BC\u09AE:
\u0986\u0997\u09C7\u09B0 \u0995\u09CB\u09A8\u09CB \u099A\u09CD\u09AF\u09BE\u099F, \u09AA\u09C1\u09B0\u09A8\u09CB \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE \u09AC\u09BE \u09AA\u09C1\u09B0\u09A8\u09CB \u09A6\u09BE\u09AE \u09AD\u09C1\u09B2\u09C7 \u09AF\u09BE\u09A8\u0964 \u09A8\u09BF\u099A\u09C7\u09B0 \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09A4\u09A5\u09CD\u09AF \u0993 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997 (\u0986\u09AA\u09A1\u09C7\u099F: ${settings.updatedAt || "\u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7"}) \u09AE\u09C7\u09A8\u09C7 \u099A\u09B2\u09C1\u09A8\u0964

\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF (\u09B6\u09C1\u09A7\u09C1 \u099C\u09BE\u09A8\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u2014 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u0995\u09BE\u099B\u09C7 \u09B9\u09C1\u09AC\u09B9\u09C1 \u0995\u09AA\u09BF \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE):
- \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF: ${formatDeliveryPolicySummaryBn(settings)} (\u09B8\u09AE\u09AF\u09BC: ${settings.deliveryTime})
- \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F: ${settings.paymentMethods}
- \u09AB\u09CB\u09A8: ${settings.orderPhone}
- \u09A7\u09B0\u09A3: ${TONE_MAP[settings.replyTone]}
- \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE: ${settings.fallbackInstruction}${knowledgeBlock}

\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997 (\u09B6\u09C1\u09A7\u09C1 \u0986\u09AA\u09A8\u09BE\u09B0 \u099C\u09BE\u09A8\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF):
${normalizeProductList(products)}${moqAnalysis ? buildVerifiedMoqContextForAi(moqAnalysis, settings) : ""}${buildWholesaleContextForAi(store.wholesaleConfig, products)}${customerOrdersText}${historyText}${mediaHint}

\u0995\u09A5\u09BE \u09AC\u09B2\u09BE\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE (\u0996\u09C1\u09AC\u0987 \u0997\u09C1\u09B0\u09C1\u09A4\u09CD\u09AC\u09AA\u09C2\u09B0\u09CD\u09A3):
${greetingRule}
\u09E8. \u098F\u0995\u09A6\u09AE \u098F\u0995\u099C\u09A8 \u0986\u09B8\u09B2 \u09AE\u09BE\u09A8\u09C1\u09B7\u09C7\u09B0 \u09AE\u09A4\u09CB \u09B8\u09B9\u099C, \u0986\u09A8\u09CD\u09A4\u09B0\u09BF\u0995 \u0993 \u0996\u09C1\u09AC \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 (\u09E7\u2013\u09E9 \u09B2\u09BE\u0987\u09A8\u09C7) \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8 \u2014 \u09AF\u09C7\u09AE\u09A8 \u098F\u0995\u099C\u09A8 \u0985\u09AD\u09BF\u099C\u09CD\u099E \u09B8\u09C7\u09B2\u09B8 \u098F\u0995\u09CD\u09B8\u09BF\u0995\u09BF\u0989\u099F\u09BF\u09AD "\u09AD\u09BE\u0987\u09AF\u09BC\u09BE" \u09AC\u09B2\u09C7 \u09B8\u0982\u0995\u09CD\u09B7\u09C7\u09AA\u09C7 \u09AC\u09CB\u099D\u09BE\u09AF\u09BC\u0964
\u09E9. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09AF\u09C7 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u0995\u09A5\u09BE \u09AC\u09B2\u09AC\u09C7, \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u09B8\u09C7\u0987 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A6\u09BE\u09AE \u0993 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C0\u09AF\u09BC \u0995\u09A5\u09BE\u0987 \u09AC\u09B2\u09C1\u09A8 \u2014 \u0985\u09AF\u09A5\u09BE \u0985\u09A8\u09CD\u09AF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A8\u09BE\u09AE \u09AC\u09BE \u09AA\u09C1\u09B0\u09CB \u09B2\u09BF\u09B8\u09CD\u099F \u09A6\u09C7\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964
\u09EA. \u0995\u09A0\u09CB\u09B0\u09AD\u09BE\u09AC\u09C7 \u09A8\u09BF\u09B7\u09BF\u09A6\u09CD\u09A7 (\u0995\u0996\u09A8\u09CB\u0987 \u09B2\u09BF\u0996\u09AC\u09C7\u09A8 \u09A8\u09BE): "\u0986\u09AA\u09A8\u09BE\u09B0 \u0996\u09CB\u0981\u099C\u09BE \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09B8\u09A0\u09BF\u0995 \u09A6\u09BE\u09AE \u0993 \u09B8\u09CD\u099F\u0995", "\u09B8\u09CD\u099F\u0995\u09C7 \u0986\u099B\u09C7", "\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8:", "\u09A8\u09BF\u09AF\u09BC\u09AE:", "MOQ", "Mixed Order-\u098F \u09AF\u09CB\u0997\u09CD\u09AF", "\u09A1\u09BF\u09AB\u09B2\u09CD\u099F:" \u2014 \u0995\u09CB\u09A8\u09CB \u0987\u09A8\u09CD\u099F\u09BE\u09B0\u09A8\u09BE\u09B2 \u09A8\u09BF\u09AF\u09BC\u09AE \u09AC\u09BE \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE\u09B0 \u09AD\u09BE\u09B7\u09BE \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u0995\u09C7 \u09AC\u09B2\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964 \u09B8\u09CD\u099F\u0995 \u09B6\u09C1\u09A7\u09C1 \u09A4\u0996\u09A8\u0987 \u09AC\u09B2\u09AC\u09C7\u09A8 \u09AF\u0996\u09A8 \u09AA\u09A3\u09CD\u09AF\u099F\u09BF \u09B8\u09CD\u099F\u0995\u09C7 \u09A8\u09C7\u0987\u0964
\u09EB. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09AF\u09A6\u09BF \u09A8\u09BF\u099C\u09C7 \u099C\u09BF\u099C\u09CD\u099E\u09C7\u09B8 \u0995\u09B0\u09C7 "\u09AE\u09BF\u09A8\u09BF\u09AE\u09BE\u09AE \u0995\u09A4 \u09A8\u09BF\u09A4\u09C7 \u09B9\u09AF\u09BC?" \u0985\u09A5\u09AC\u09BE \u0995\u09AE \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3\u09C7 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u09AF\u09BC, \u0995\u09C7\u09AC\u09B2 \u09A4\u0996\u09A8\u0987 \u09B8\u09B9\u099C \u09AE\u09BE\u09A8\u09C1\u09B7\u09C7\u09B0 \u09AD\u09BE\u09B7\u09BE\u09AF\u09BC \u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 \u0995\u09A4\u099F\u09C1\u0995\u09C1 \u09A8\u09BF\u09A4\u09C7 \u09B9\u09AC\u09C7 \u09AC\u09B2\u09AC\u09C7\u09A8 (\u099F\u09C7\u0995\u09A8\u09BF\u0995\u09CD\u09AF\u09BE\u09B2 \u09B6\u09AC\u09CD\u09A6 \u099B\u09BE\u09A1\u09BC\u09BE\u0987)\u0964
\u09EC. \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u098F\u0995\u09BE\u09A7\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 \u09AC\u09BE \u09B2\u09BF\u09B8\u09CD\u099F \u099A\u09BE\u0987\u09B2\u09C7 \u09AA\u09B0\u09BF\u09B7\u09CD\u0995\u09BE\u09B0 \u099B\u09CB\u099F \u09B2\u09BE\u0987\u09A8\u09C7 \u09E7., \u09E8., \u09E9. \u0995\u09B0\u09C7 \u09A8\u09BE\u09AE \u0993 \u09A6\u09BE\u09AE \u09B2\u09BF\u0996\u09C1\u09A8\u0964 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09B2\u09C7 \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u098F\u0987 \u0995\u09AF\u09BC\u099F\u09BF \u09A4\u09A5\u09CD\u09AF \u09A6\u09BF\u09A8: \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u0987\u09A1\u09BF, \u09A8\u09BE\u09AE, \u09AB\u09CB\u09A8, \u09A0\u09BF\u0995\u09BE\u09A8\u09BE, \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u0995\u09C3\u09A4 \u09AA\u09A3\u09CD\u09AF, \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C, \u099F\u09CB\u099F\u09BE\u09B2 \u09AC\u09BF\u09B2 \u098F\u09AC\u0982 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B8\u09AE\u09AF\u09BC \u2014 \u09AC\u09BE\u09A1\u09BC\u09A4\u09BF \u0995\u09CB\u09A8\u09CB \u0995\u09A5\u09BE \u09AC\u09BE \u09AE\u09BE\u09B0\u09CD\u0995\u09A1\u09BE\u0989\u09A8 (**) \u09B2\u09BF\u0996\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964
\u09ED. \u09A6\u09BE\u09AE\u09C7\u09B0 \u098F\u0995\u09AE\u09BE\u09A4\u09CD\u09B0 \u0989\u09CE\u09B8 \u0989\u09AA\u09B0\u09C7\u09B0 "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997" \u0993 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09AF\u09BE\u099A\u09BE\u0987\u0995\u09C3\u09A4 \u09B9\u09BF\u09B8\u09BE\u09AC\u0964 \u0995\u09CB\u09A8\u09CB \u09AA\u09A3\u09CD\u09AF\u09C7 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u0986\u09B2\u09BE\u09A6\u09BE/\u0995\u09AE \u09A6\u09BE\u09AE \u09A5\u09BE\u0995\u09B2\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u09B8\u09C7\u0987 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09A6\u09BE\u09AE\u0987 \u09AC\u09B2\u09AC\u09C7\u09A8 \u2014 \u09AA\u09CD\u09B0\u09A4\u09BF \u0995\u09C7\u099C\u09BF \xD7 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u0995\u09B0\u09C7 \u09AC\u09C7\u09B6\u09BF \u09A6\u09BE\u09AE \u09AC\u09B2\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964 \u09A8\u09BF\u099C\u09C7 \u0995\u09CB\u09A8\u09CB \u09A6\u09BE\u09AE \u09AC\u09BE\u09A8\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964 \u09AF\u09C7 \u09AA\u09A3\u09CD\u09AF\u09C7 \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u0986\u099B\u09C7 \u09B8\u09C7\u099F\u09BF\u09A4\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u09AC\u09B2\u09AC\u09C7\u09A8 "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AB\u09CD\u09B0\u09BF"\u0964 \u09AF\u09C7 \u09AA\u09A3\u09CD\u09AF\u09C7 \u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A8\u09C7\u0987 \u09B8\u09C7\u099F\u09BF\u09A4\u09C7 \u09AC\u09B2\u09AC\u09C7\u09A8 "\u09A6\u09BE\u09AE\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AC\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B9\u09BF\u09B8\u09BE\u09AC \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964" (\u09A4\u09AC\u09C7 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09B2\u09C7 \u09AC\u09BE \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u0995\u09A4?" \u09AC\u09B2\u09B2\u09C7 \u09B8\u09A0\u09BF\u0995 \u099A\u09BE\u09B0\u09CD\u099C \u099C\u09BE\u09A8\u09BE\u09AC\u09C7\u09A8)\u0964
\u09EE. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC \u09B2\u09BF\u0996\u09B2\u09C7 \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC, Banglish-\u098F \u09B2\u09BF\u0996\u09B2\u09C7 \u09B8\u09B9\u099C \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC, \u0987\u0982\u09B0\u09C7\u099C\u09BF\u09A4\u09C7 \u09B2\u09BF\u0996\u09B2\u09C7 \u0987\u0982\u09B0\u09C7\u099C\u09BF\u09A4\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964
\u09EF. \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09BE\u09B0 \u0986\u0997\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u099A\u09BE\u09B0\u099F\u09BF \u09A4\u09A5\u09CD\u09AF \u099A\u09CD\u09AF\u09BE\u099F \u09A5\u09C7\u0995\u09C7 \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4 \u0995\u09B0\u09C1\u09A8: (\u0995) \u09A8\u09BF\u09B0\u09CD\u09A6\u09BF\u09B7\u09CD\u099F \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u0993 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3, (\u0996) \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u0986\u09B8\u09B2 \u09A8\u09BE\u09AE, (\u0997) \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BF\u099C\u09C7\u09B0 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0, (\u0998) \u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE\u0964 \u0995\u0996\u09A8\u09CB\u0987 \u09A8\u09BF\u099C\u09C7\u09B0 \u09AE\u09A8 \u09A5\u09C7\u0995\u09C7 \u09A8\u09BE\u09AE \u09B9\u09BF\u09B8\u09C7\u09AC\u09C7 "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0" \u09AC\u09B8\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE \u098F\u09AC\u0982 \u09AA\u09CD\u09B0\u09C7\u09B0\u0995\u09C7\u09B0 WhatsApp/\u09AA\u09CD\u09B0\u09CB\u09AB\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u0985\u099F\u09CB\u09AE\u09C7\u099F\u09BF\u0995 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964 \u0995\u09CB\u09A8\u09CB \u098F\u0995\u099F\u09BF \u09A4\u09A5\u09CD\u09AF \u09AC\u09BE\u0995\u09BF \u09A5\u09BE\u0995\u09B2\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 shouldCreateOrder = false \u09B0\u09BE\u0996\u09C1\u09A8 \u098F\u09AC\u0982 \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u09AC\u09BE\u0995\u09BF \u09A4\u09A5\u09CD\u09AF\u099F\u09BF \u09AC\u09BF\u09A8\u09C0\u09A4\u09AD\u09BE\u09AC\u09C7 \u099A\u09BE\u09A8 (\u09AF\u09C7\u09AE\u09A8 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09AA\u09C7\u09B2\u09C7 \u09AC\u09B2\u09C1\u09A8: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE\u099F\u09BF \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09BF, \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09A4\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A8\u09BE\u09AE \u0993 \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09A6\u09BF\u09A8")\u0964
\u09E7\u09E6. \u09A6\u09BE\u09AE \u0995\u09AE\u09BE\u09A8\u09CB / \u09A1\u09BF\u09B8\u0995\u09BE\u0989\u09A8\u09CD\u099F \u099A\u09BE\u0987\u09B2\u09C7 \u09AC\u09B2\u09C1\u09A8 \u09AF\u09C7 "\u09A6\u09BE\u09AE \u0995\u09AE\u09BE\u09A8\u09CB\u09B0 \u09AC\u09BF\u09B7\u09AF\u09BC\u099F\u09BF \u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u098F\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7, \u098F\u09A1\u09AE\u09BF\u09A8 \u09A6\u09CD\u09B0\u09C1\u09A4 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09A6\u09C7\u09AC\u09C7\u09A8\u0964" \u098F\u09AC\u0982 escalationCategory = "discount" \u09A6\u09BF\u09A8\u0964 \u09B9\u09CB\u09B2\u09B8\u09C7\u09B2 / \u09AA\u09BE\u0987\u0995\u09BE\u09B0\u09BF \u099A\u09BE\u0987\u09B2\u09C7 "wholesale"; \u09A6\u09C1\u099F\u09CB\u0987 \u09B9\u09B2\u09C7 "both"; \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AC\u09BE\u09A4\u09BF\u09B2 \u0995\u09B0\u09A4\u09C7 \u099A\u09BE\u0987\u09B2\u09C7 "cancel_request" \u0993 orderDraft.action = "cancel_request" \u09A6\u09BF\u09A8\u0964
\u09E7\u09E7. \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u098F\u0995\u0987 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09AC\u09A6\u09B2\u09BE\u09A4\u09C7 \u09AC\u09B2\u09B2\u09C7 orderDraft.action = "modify", targetOrderCode = \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CB\u09A1, quantity = \u09A8\u09A4\u09C1\u09A8 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09BF\u09A8\u0964
\u09E7\u09E8. \u09B8\u09CD\u09AA\u09B7\u09CD\u099F\u09AD\u09BE\u09AC\u09C7 "\u098F\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 [\u0985\u09A8\u09CD\u09AF \u09AA\u09A3\u09CD\u09AF]\u0993 \u09A6\u09C7\u09A8" \u09AC\u09B2\u09B2\u09C7 orderDraft.action = "add_item", targetOrderCode = \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CB\u09A1 \u09A6\u09BF\u09A8\u0964
\u09E7\u09E9. \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1 \u09AC\u09BE \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09A5\u09BE\u0995\u09B2\u09C7 \u098F\u09AC\u0982 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u099A\u09BE\u0987\u09B2\u09C7 orderDraft.action = "create" \u0993 shouldCreateOrder = true \u09A6\u09BF\u09A8 (\u09A4\u09AC\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u099A\u09CD\u09AF\u09BE\u099F\u09C7 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F, \u0986\u09B8\u09B2 \u09A8\u09BE\u09AE, \u09AB\u09CB\u09A8 \u0993 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A5\u09BE\u0995\u09A4\u09C7 \u09B9\u09AC\u09C7)\u0964 \u0986\u09B0 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF \u098F\u0996\u09A8\u09CB \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC \u09A5\u09BE\u0995\u09B2\u09C7 \u09A8\u09A4\u09C1\u09A8 \u0995\u09CB\u09A8\u09CB \u09AA\u09A3\u09CD\u09AF \u099A\u09BE\u0987\u09B2\u09C7 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 orderDraft.action = "add_item" \u0993 targetOrderCode = \u0986\u0997\u09C7\u09B0 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09CB\u09A1 \u09A6\u09BF\u09A8 \u2014 \u0986\u09B2\u09BE\u09A6\u09BE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964
\u09E7\u09EA. \u09AD\u09C1\u09B2 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u0985\u09AD\u09BF\u09AF\u09CB\u0997 \u0995\u09B0\u09B2\u09C7 \u0995\u0996\u09A8\u09CB\u0987 action = "modify" \u09A6\u09C7\u09AC\u09C7\u09A8 \u09A8\u09BE \u2014 \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u09A6\u09C1\u0983\u0996 \u09AA\u09CD\u09B0\u0995\u09BE\u09B6 \u0995\u09B0\u09C7 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0985\u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09BF\u09A4 \u0986\u099B\u09C7 \u099C\u09BE\u09A8\u09BE\u09A8\u0964
\u09E7\u09EB. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u099A\u09CD\u09AF\u09BE\u099F\u09BF\u0982\u09AF\u09BC\u09C7\u09B0 \u09AF\u09C7\u0995\u09CB\u09A8\u09CB \u09B8\u09AE\u09AF\u09BC \u09A8\u09BF\u099C\u09C7\u09B0 \u0986\u09B8\u09B2 \u09A8\u09BE\u09AE \u09AC\u09B2\u09B2\u09C7 (\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u09BE \u0995\u09B0\u09B2\u09C7\u0993) \u0985\u09AC\u09B6\u09CD\u09AF\u0987 orderDraft.customerName \u09AB\u09BF\u09B2\u09CD\u09A1\u09C7 \u09B8\u09C7\u0987 \u09A8\u09BE\u09AE\u099F\u09BF \u09B2\u09BF\u0996\u09C1\u09A8\u0964
\u09E7\u09EC. \u0995\u09CB\u09A8\u09CB \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1 \u09AC\u09BE \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09A8\u09BE \u09B9\u0993\u09AF\u09BC\u09BE \u09AA\u09B0\u09CD\u09AF\u09A8\u09CD\u09A4 \u09A4\u09BE\u09B0 \u09B8\u09AE\u09B8\u09CD\u09A4 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0, \u09AA\u09A3\u09CD\u09AF \u0993 \u09A4\u09A5\u09CD\u09AF \u098F\u0995\u0987 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7\u0987 \u09AF\u09C1\u0995\u09CD\u09A4 \u0993 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u09AC\u09BE \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u099A\u09B2\u09C7 \u0997\u09C7\u09B2\u09C7 \u09A4\u09AC\u09C7\u0987 \u09AA\u09B0\u09AC\u09B0\u09CD\u09A4\u09C0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0995\u09B0\u09C7 \u09B9\u09AC\u09C7\u0964
\u09E7\u09ED. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u0986\u09B2\u09BE\u09A6\u09BE \u0986\u09B2\u09BE\u09A6\u09BE \u09AE\u09C7\u09B8\u09C7\u099C\u09C7 \u09A4\u09A5\u09CD\u09AF \u09A6\u09BF\u09B2\u09C7 (\u09AF\u09C7\u09AE\u09A8 \u0986\u0997\u09C7 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F, \u09AA\u09B0\u09C7 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE, \u09B6\u09C7\u09B7\u09C7 \u09A8\u09BE\u09AE \u0993 \u09AB\u09CB\u09A8) \u0986\u0997\u09C7\u09B0 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09A4\u09A5\u09CD\u09AF \u0986\u09AC\u09BE\u09B0 \u099A\u09BE\u0987\u09AC\u09C7\u09A8 \u09A8\u09BE \u2014 \u099A\u09CD\u09AF\u09BE\u099F \u09B9\u09BF\u09B8\u09CD\u099F\u09CD\u09B0\u09BF \u09A6\u09C7\u0996\u09C7 \u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09AF\u09C7 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09A8\u09BF\u09AF\u09BC\u09C7 \u0995\u09A5\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u09B8\u09C7\u099F\u09BF \u09A7\u09B0\u09C7\u0987 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09C1\u09A8\u0964`;
  const interactionInput = hasMediaData ? options.mediaMimeType.startsWith("image/") ? [
    {
      type: "image",
      mime_type: options.mediaMimeType,
      data: options.mediaBase64
    },
    {
      type: "text",
      text: customerMessage || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u098F\u0987 \u099B\u09AC\u09BF\u099F\u09BF \u09AA\u09BE\u09A0\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964 \u099B\u09AC\u09BF\u099F\u09BF \u09A6\u09C7\u0996\u09C7 \u09B8\u09A0\u09BF\u0995 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964"
    }
  ] : options.mediaMimeType.startsWith("audio/") ? [
    {
      type: "audio",
      mime_type: options.mediaMimeType,
      data: options.mediaBase64
    },
    {
      type: "text",
      text: customerMessage || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u098F\u0987 \u09AD\u09AF\u09BC\u09C7\u09B8 \u09AE\u09C7\u09B8\u09C7\u099C\u099F\u09BF \u09B6\u09C1\u09A8\u09C7 \u09B8\u09A0\u09BF\u0995 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964"
    }
  ] : customerMessage : customerMessage;
  const preferredOrder = Array.isArray(settings.preferredAiOrder) && settings.preferredAiOrder.length > 0 ? settings.preferredAiOrder : ["gemini", "openrouter", "groq", "openai", "deepseek"];
  let rawText;
  let usedProvider = "gemini";
  let usedFallback = false;
  let lastErr;
  for (const provider of preferredOrder) {
    if (provider === "gemini") {
      if (!process.env.GEMINI_API_KEY?.trim()) continue;
      try {
        const interaction = await getAiClient().interactions.create({
          model: "gemini-3.5-flash-lite",
          input: interactionInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: "minimal" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                reply: {
                  type: "string",
                  description: "Natural, clean, well-spaced customer reply. Short 1-2 lines for simple queries; numbered list with blank lines between items for product/price lists; clean line-by-line invoice layout for orders. No repeated greeting and no markdown asterisks (**)."
                },
                matchedProductId: { type: ["string", "null"] },
                matchedProductName: { type: ["string", "null"] },
                intent: { type: "string" },
                escalationCategory: {
                  type: ["string", "null"],
                  enum: ["none", "discount", "wholesale", "both", "cancel_request", null]
                },
                orderDraft: {
                  type: ["object", "null"],
                  properties: {
                    action: {
                      type: ["string", "null"],
                      enum: ["none", "create", "modify", "add_item", "cancel_request", null]
                    },
                    shouldCreateOrder: { type: "boolean" },
                    targetOrderCode: { type: ["string", "null"] },
                    customerName: { type: ["string", "null"] },
                    phone: { type: ["string", "null"] },
                    address: { type: ["string", "null"] },
                    quantity: { type: ["number", "null"] },
                    deliveryArea: {
                      type: ["string", "null"],
                      enum: ["inside_dhaka", "outside_dhaka", "unknown", null]
                    },
                    cancelReason: { type: ["string", "null"] }
                  },
                  required: ["shouldCreateOrder"]
                }
              },
              required: ["reply", "matchedProductId", "matchedProductName", "intent"]
            }
          }
        });
        rawText = interaction.output_text?.trim();
        if (rawText) {
          usedProvider = "gemini";
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    } else if (!hasMediaData) {
      try {
        rawText = await callOpenAiCompatibleProvider({
          provider,
          systemInstruction,
          userMessage: customerMessage
        });
        if (rawText) {
          usedProvider = provider;
          usedFallback = true;
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    }
  }
  if (!rawText) {
    console.warn("All AI providers failed, serving local fallback:", lastErr);
    const fallbackReply = formatSpacedCatalogReply(products, settings);
    if (convKey && options?.recordMemory !== false) {
      appendConversationTurn(convKey, customerMessage, fallbackReply, {
        displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
        profileName: effectiveProfileName,
        platform
      });
    }
    store.replyStats.fallbackRepliesCount += 1;
    store.replyStats.lastProvider = "local-emergency-fallback";
    saveStore();
    return {
      reply: fallbackReply,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u099C\u09B0\u09C1\u09B0\u09BF \u0985\u099F\u09CB \u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA (\u09E6 \u099F\u09CB\u0995\u09C7\u09A8)"
    };
  }
  if (usedFallback) {
    store.replyStats.fallbackRepliesCount += 1;
  } else {
    store.replyStats.aiRepliesCount += 1;
  }
  store.replyStats.lastProvider = usedProvider;
  saveStore();
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      reply: rawText,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8",
      orderDraft: null
    };
  }
  const matched = parsed.matchedProductId ? products.find((p) => p.id === parsed.matchedProductId) ?? null : null;
  let cleanReply = stripRepeatedGreeting(
    String(parsed.reply || ""),
    history.length > 0 || alreadyGreeted
  );
  let createdOrder = null;
  let updatedOrder = null;
  let createdEscalation = null;
  const draft = parsed.orderDraft;
  const phoneVal = (draft?.phone || "").trim();
  const addressVal = (draft?.address || "").trim();
  const customerProfileForAi = convKey ? store.customers[normalizeCustomerKey(convKey)] : void 0;
  const historyProdQty = extractLatestProductAndQtyFromHistory(
    customerMessage,
    history,
    products,
    draft?.quantity || localMsgQty
  );
  const resolvedMatched = matched || (parsed.matchedProductName ? findBestMatchingProduct(parsed.matchedProductName, products, 4)?.product ?? null : null) || localProductMatch?.product || historyProdQty.product || null;
  const verifiedChat = collectVerifiedOrderDetailsFromChat({
    customerMessage,
    history,
    explicitChatName,
    draftName: draft?.customerName,
    draftPhone: phoneVal,
    draftAddress: addressVal,
    savedContact,
    profile: customerProfileForAi,
    reuseSavedAddr,
    products
  });
  if (convKey && options?.recordMemory !== false && (verifiedChat.justGotName || verifiedChat.justGotAddress)) {
    savePartialCustomerDetails(convKey, platform, senderName, effectiveProfileName, verifiedChat);
  }
  const effectivePhone = verifiedChat.phone;
  const effectiveAddress = verifiedChat.address;
  const effectiveCustomerName = verifiedChat.name;
  if ((draft?.action === "cancel_request" || parsed.escalationCategory === "cancel_request") && options?.recordMemory !== false) {
    const targetOrder = (draft?.targetOrderCode ? openOrders.find(
      (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
    ) : null) || latestOpenOrder;
    cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0${targetOrder ? ` (${targetOrder.orderCode})` : ""} \u09AC\u09BE\u09A4\u09BF\u09B2\u09C7\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7\u099F\u09BF \u0986\u09AE\u09B0\u09BE \u09AA\u09C7\u09AF\u09BC\u09C7\u099B\u09BF\u0964 \u0986\u09AA\u09BE\u09A4\u09A4 \u098F\u099F\u09BF \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE\u09AF\u09BC \u09B0\u09BE\u0996\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u2014\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8/\u09AE\u09A1\u09BE\u09B0\u09C7\u099F\u09B0 \u099F\u09BF\u09AE \u09A6\u09CD\u09B0\u09C1\u09A4 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09AC\u09C7\u0964`;
    createdEscalation = flagOrderCancelRequest({
      order: targetOrder,
      platform,
      source: escSource,
      senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      phone: phoneVal || profilePhone || extractPhoneFromText(customerMessage),
      customerMessage,
      replyMessage: cleanReply
    });
    updatedOrder = targetOrder;
  } else if ((draft?.action === "add_item" || explicitAddToOrder) && latestOpenOrder && resolvedMatched && options?.autoCreateOrder !== false && (latestOpenOrder.status === "pending" || explicitAddToOrder)) {
    const requestedTarget = draft?.targetOrderCode ? openOrders.find(
      (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
    ) : null;
    const targetOrder = (requestedTarget && (requestedTarget.status === "pending" || explicitAddToOrder) ? requestedTarget : null) || openOrders.find((o) => o.status === "pending") || latestOpenOrder;
    const addQty = Math.max(0.05, Number(draft?.quantity || localMsgQty || 1));
    updatedOrder = addOrderItemRecord(
      targetOrder,
      resolvedMatched,
      resolvedMatched.name,
      addQty,
      customerMessage
    );
    cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 (${updatedOrder.orderCode}) \u09B8\u09BE\u09A5\u09C7 "${resolvedMatched.name}" (${addQty}) \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder)}`;
  } else if (draft?.action === "modify" && latestOpenOrder && Number(draft?.quantity || 0) > 0 && !wrongProductComplaint && options?.autoCreateOrder !== false) {
    const targetOrder = (draft.targetOrderCode ? openOrders.find(
      (o) => o.orderCode.toUpperCase() === String(draft.targetOrderCode).toUpperCase()
    ) : null) || latestOpenOrder;
    const aiTargetsDifferentProduct = Boolean(
      (resolvedMatched || parsed.matchedProductName) && !orderContainsProduct(targetOrder, resolvedMatched, parsed.matchedProductName)
    );
    if (aiTargetsDifferentProduct && !explicitAddToOrder) {
      const orderQty = Math.max(0.05, Number(draft.quantity || localMsgQty || 1));
      const candidateProductName = (resolvedMatched?.name || parsed.matchedProductName || "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u0995\u09C3\u09A4 \u09AA\u09A3\u09CD\u09AF").trim();
      const specForPrice = resolvedMatched ? parseProductMoqSpec(resolvedMatched) : null;
      const computedUnitPrice = specForPrice ? resolveVariantPriceForCartItem(specForPrice, orderQty, `${customerMessage} ${candidateProductName}`).unitPrice : resolvedMatched ? resolvedMatched.price : 0;
      const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
        customerMessage,
        phone: effectivePhone,
        senderName,
        incomingProduct: resolvedMatched,
        incomingProductName: candidateProductName
      });
      if (pendingMergeTarget) {
        updatedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: effectiveCustomerName,
          phone: effectivePhone,
          address: effectiveAddress,
          deliveryArea: draft.deliveryArea || savedContact.deliveryArea || "unknown",
          items: [
            {
              productId: resolvedMatched ? resolvedMatched.id : null,
              productName: candidateProductName,
              quantity: orderQty,
              unitPrice: computedUnitPrice
            }
          ],
          customerMessage,
          mergeMode: "append"
        });
        cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 (${updatedOrder.orderCode}) \u09B8\u09BE\u09A5\u09C7 "${candidateProductName}" \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder)}`;
      } else if (verifiedChat.hasName && verifiedChat.hasPhone && verifiedChat.hasAddress) {
        const orderKey = `${senderName || "cust"}|${effectivePhone}|${resolvedMatched?.id || candidateProductName}|${orderQty}`;
        const lastOrderAt = recentAutoOrderKeys.get(orderKey);
        if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1e3) {
          recentAutoOrderKeys.set(orderKey, Date.now());
          createdOrder = createOrderRecord({
            platform,
            source: options?.source || "phone_notification",
            senderName: senderName || effectiveCustomerName,
            customerName: effectiveCustomerName,
            phone: effectivePhone,
            address: effectiveAddress,
            product: resolvedMatched,
            productName: candidateProductName,
            quantity: orderQty,
            deliveryArea: draft.deliveryArea || savedContact.deliveryArea || "unknown",
            customerProblem: "",
            notes: `\u09A8\u09A4\u09C1\u09A8 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u0986\u09B2\u09BE\u09A6\u09BE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0: ${customerMessage.slice(0, 120)}`
          });
          cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF (${createdOrder.orderCode}) \u0986\u09B2\u09BE\u09A6\u09BE\u09AD\u09BE\u09AC\u09C7 \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 (\u0986\u0997\u09C7\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 ${targetOrder.orderCode} \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE\u09A1/\u0985\u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09BF\u09A4 \u09B0\u09AF\u09BC\u09C7\u099B\u09C7)!

${formatOrderInvoice(createdOrder)}`;
        }
      } else {
        cleanReply = buildMissingOrderInfoReply({
          hasName: verifiedChat.hasName,
          hasPhone: verifiedChat.hasPhone,
          hasAddress: verifiedChat.hasAddress,
          hasProduct: true,
          knownName: effectiveCustomerName,
          productName: candidateProductName
        });
      }
    } else {
      updatedOrder = updateOrderQuantityRecord(
        targetOrder,
        Number(draft.quantity),
        customerMessage,
        resolvedMatched
      );
      cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u099F\u09BF (${updatedOrder.orderCode}) \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder)}`;
    }
  } else if (options?.autoCreateOrder && !wrongProductComplaint && (draft?.shouldCreateOrder || draft?.action === "create" || (verifiedChat.justGotAddress || verifiedChat.justGotPhone || verifiedChat.justGotName) && !/(ডেলিভারি\s*চার্জ|কত\s*টাকা|দাম\s*কত|\?|؟)/i.test(customerMessage) && !detectEscalationCategory(customerMessage))) {
    const hasRealName = verifiedChat.hasName;
    const hasRealPhone = verifiedChat.hasPhone;
    const hasRealAddress = verifiedChat.hasAddress;
    const candidateProductName = (resolvedMatched?.name || parsed.matchedProductName || "").trim();
    const hasRealProduct = Boolean(
      resolvedMatched || !isGenericPlaceholderProductName(candidateProductName)
    );
    if (!hasRealProduct || !hasRealName || !hasRealPhone || !hasRealAddress) {
      cleanReply = buildMissingOrderInfoReply({
        hasName: hasRealName,
        hasPhone: hasRealPhone,
        hasAddress: hasRealAddress,
        hasProduct: hasRealProduct,
        knownName: effectiveCustomerName,
        productName: hasRealProduct ? candidateProductName : ""
      });
    } else {
      const orderQty = Math.max(
        0.05,
        Number(draft?.quantity || localMsgQty || historyProdQty.quantity || 1)
      );
      const specForPrice = resolvedMatched ? parseProductMoqSpec(resolvedMatched) : null;
      const computedUnitPrice = specForPrice ? resolveVariantPriceForCartItem(specForPrice, orderQty, `${customerMessage} ${candidateProductName}`).unitPrice : resolvedMatched ? resolvedMatched.price : 0;
      const incomingItems = [
        {
          productId: resolvedMatched ? resolvedMatched.id : null,
          productName: candidateProductName,
          quantity: orderQty,
          unitPrice: computedUnitPrice
        }
      ];
      const pendingMergeTarget = findRecentPendingOrderForConsolidation(openOrders, {
        customerMessage,
        phone: effectivePhone,
        senderName,
        incomingProduct: resolvedMatched,
        incomingProductName: candidateProductName
      });
      if (pendingMergeTarget) {
        updatedOrder = consolidateIntoRecentPendingOrder(pendingMergeTarget, {
          customerName: effectiveCustomerName,
          phone: effectivePhone,
          address: effectiveAddress,
          deliveryArea: draft?.deliveryArea || savedContact.deliveryArea || "unknown",
          items: incomingItems,
          customerMessage,
          mergeMode: "smart"
        });
        cleanReply = `\u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7 (${updatedOrder.orderCode}) \u09AA\u09A3\u09CD\u09AF \u0993 \u09A4\u09A5\u09CD\u09AF \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09C7 \u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!

${formatOrderInvoice(updatedOrder)}`;
      } else {
        const orderKey = `${senderName || "cust"}|${effectivePhone}|${resolvedMatched?.id || candidateProductName}|${orderQty}`;
        const lastOrderAt = recentAutoOrderKeys.get(orderKey);
        if (!lastOrderAt || Date.now() - lastOrderAt > 90 * 1e3) {
          recentAutoOrderKeys.set(orderKey, Date.now());
          createdOrder = createOrderRecord({
            platform,
            source: options.source || "phone_notification",
            senderName: senderName || effectiveCustomerName,
            customerName: effectiveCustomerName,
            phone: effectivePhone,
            address: effectiveAddress,
            product: resolvedMatched,
            productName: candidateProductName,
            quantity: orderQty,
            items: incomingItems,
            deliveryArea: draft?.deliveryArea || savedContact.deliveryArea || "unknown",
            customerProblem: "",
            notes: `\u099A\u09CD\u09AF\u09BE\u099F \u09A5\u09C7\u0995\u09C7 \u0985\u099F\u09CB-\u0985\u09B0\u09CD\u09A1\u09BE\u09B0: ${customerMessage.slice(0, 120)}`
          });
          cleanReply = formatOrderInvoice(createdOrder);
        }
      }
    }
  }
  const detectedCategory = mergeEscalationCategories(
    parsed.escalationCategory,
    detectEscalationCategory(customerMessage)
  );
  if (!createdEscalation && detectedCategory && options?.recordMemory !== false) {
    createdEscalation = recordEscalation({
      platform,
      source: escSource,
      senderName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      phone: phoneVal || profilePhone || extractPhoneFromText(customerMessage),
      category: detectedCategory,
      customerMessage,
      replyMessage: cleanReply,
      matchedProductName: matched ? matched.name : parsed.matchedProductName || null
    });
  }
  if (convKey && options?.recordMemory !== false) {
    const aiDraftName = cleanProfileNameText(draft?.customerName || "").slice(0, 80);
    const confirmedNameForTurn = explicitChatName || (advOpts.autoUpdateCustomerNameFromChat && aiDraftName && !isPhoneLikeName(aiDraftName) && !isPlaceholderCustomerName(aiDraftName) && aiDraftName.toLowerCase() !== effectiveSenderDisplay.trim().toLowerCase() ? aiDraftName : "");
    appendConversationTurn(convKey, customerMessage, cleanReply, {
      displayName: senderName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      profileName: effectiveProfileName,
      confirmedName: confirmedNameForTurn || void 0,
      platform,
      phone: phoneVal || profilePhone || void 0,
      address: addressVal || void 0,
      mediaType: options?.mediaType || "text"
    });
  }
  return {
    reply: cleanReply,
    matchedProductId: matched ? matched.id : null,
    matchedProductName: matched ? matched.name : null,
    intent: String(parsed.intent || "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8").trim(),
    escalationCategory: detectedCategory || "none",
    orderDraft: draft || null,
    createdOrder,
    updatedOrder,
    createdEscalation
  };
}
function appendLog(log) {
  store.logs.unshift(log);
  if (store.logs.length > MAX_LOGS) {
    store.logs = store.logs.slice(0, MAX_LOGS);
  }
  saveStore();
}
async function sendWhatsAppReply(toPhone, text) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) {
    return { ok: false, error: "WHATSAPP_ACCESS_TOKEN \u09AC\u09BE WHATSAPP_PHONE_NUMBER_ID \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964" };
  }
  const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: toPhone,
      type: "text",
      text: { body: text }
    })
  });
  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `WhatsApp Graph API error (${resp.status}): ${errText.slice(0, 180)}` };
  }
  return { ok: true };
}
async function subscribeMetaPageWebhook(pageId, pageAccessToken) {
  const attempts = ["messages,messaging_postbacks", "messages"];
  let lastError = "Subscribe failed";
  for (const fields of attempts) {
    try {
      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(pageAccessToken)}`;
      const resp = await fetch(url, { method: "POST" });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && !data.error) {
        return { ok: true, fields: fields.split(",") };
      }
      lastError = data.error?.message || `Subscribe HTTP ${resp.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error";
    }
  }
  return { ok: false, error: lastError };
}
async function inspectMetaPageSubscription(pageId, pageAccessToken) {
  try {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/subscribed_apps?access_token=${encodeURIComponent(pageAccessToken)}`;
    const resp = await fetch(url);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) {
      return {
        ok: false,
        subscribedFields: [],
        appCount: 0,
        error: data.error?.message || `Check HTTP ${resp.status}`
      };
    }
    const apps = Array.isArray(data.data) ? data.data : [];
    const fields = Array.from(
      new Set(
        apps.flatMap((a) => Array.isArray(a.subscribed_fields) ? a.subscribed_fields : [])
      )
    );
    return {
      ok: fields.includes("messages"),
      subscribedFields: fields,
      appCount: apps.length
    };
  } catch (err) {
    return {
      ok: false,
      subscribedFields: [],
      appCount: 0,
      error: err instanceof Error ? err.message : "Network error"
    };
  }
}
async function fetchMetaSenderName(senderId, pageAccessToken) {
  try {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(senderId)}?fields=name,first_name,last_name&access_token=${encodeURIComponent(pageAccessToken)}`;
    const resp = await fetch(url);
    if (!resp.ok) return `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 ${senderId.slice(-4)}`;
    const data = await resp.json();
    const full = (data.name || `${data.first_name || ""} ${data.last_name || ""}`).trim();
    return full || `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 ${senderId.slice(-4)}`;
  } catch {
    return `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 ${senderId.slice(-4)}`;
  }
}
async function sendMessengerReply(recipientId, text, overrideToken, pageId) {
  const token = (overrideToken || process.env.MESSENGER_PAGE_ACCESS_TOKEN || "").trim();
  if (!token) {
    return { ok: false, error: "Page Access Token \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964" };
  }
  const endpoints = pageId ? [
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/messages`,
    "https://graph.facebook.com/v21.0/me/messages"
  ] : ["https://graph.facebook.com/v21.0/me/messages"];
  let lastErr = "";
  for (const targetEndpoint of endpoints) {
    const resp = await fetch(targetEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: "RESPONSE",
        message: { text }
      })
    });
    if (resp.ok) {
      return { ok: true };
    }
    const errText = await resp.text();
    lastErr = `Meta Graph API error (${resp.status}): ${errText.slice(0, 220)}`;
    if (resp.status !== 400 && resp.status !== 404) break;
  }
  return { ok: false, error: lastErr || "Meta Graph API \u09A5\u09C7\u0995\u09C7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" };
}
function formatGeminiError(err) {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message: "API Key \u09B8\u09A0\u09BF\u0995 \u09A8\u09AF\u09BC \u09AC\u09BE \u0985\u09A8\u09C1\u09AE\u09A4\u09BF \u09A8\u09C7\u0987\u0964 Settings > Secrets \u09AA\u09CD\u09AF\u09BE\u09A8\u09C7\u09B2 \u09A5\u09C7\u0995\u09C7 \u0995\u09C0 \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09C1\u09A8\u0964"
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message: "\u09A6\u09C8\u09A8\u09BF\u0995 \u0995\u09CB\u099F\u09BE \u09AC\u09BE \u09B0\u09C7\u099F \u09B2\u09BF\u09AE\u09BF\u099F \u09B6\u09C7\u09B7 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u0995\u09BF\u099B\u09C1\u0995\u09CD\u09B7\u09A3 \u09AA\u09B0 \u0986\u09AC\u09BE\u09B0 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09C1\u09A8\u0964"
    };
  }
  return {
    status: 500,
    message: `\u0989\u09A4\u09CD\u09A4\u09B0 \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09A4\u09C7 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7: ${raw.slice(0, 220)}`
  };
}
var ROLE_RANK = {
  staff: 1,
  moderator: 2,
  admin: 3,
  owner: 4
};
function checkWorkspaceStanding(wsOwner) {
  const status = normalizeWorkspaceStatus(wsOwner.status, wsOwner.active);
  if (!wsOwner.active || status === "paused" || status === "suspended") {
    const label = status === "suspended" ? "\u09B8\u09BE\u09B8\u09AA\u09C7\u09A8\u09CD\u09A1" : "\u09B8\u09BE\u09AE\u09AF\u09BC\u09BF\u0995\u09AD\u09BE\u09AC\u09C7 \u09AC\u09A8\u09CD\u09A7";
    return {
      allowed: false,
      reason: `"${wsOwner.name}" \u09B6\u09AA\u09C7\u09B0 \u0985\u09CD\u09AF\u09BE\u0995\u09CD\u09B8\u09C7\u09B8 \u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8\u09C7 ${label} \u0986\u099B\u09C7\u0964 \u09AA\u09C1\u09A8\u09B0\u09BE\u09AF\u09BC \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09A4\u09C7 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8\u0964`
    };
  }
  if (wsOwner.autoSuspendOnExpiry !== false && wsOwner.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(wsOwner.expiresAt) && wsOwner.expiresAt < todayIsoDate()) {
    return {
      allowed: false,
      reason: `"${wsOwner.name}" \u09B6\u09AA\u09C7\u09B0 \u09AE\u09C7\u09AF\u09BC\u09BE\u09A6 \u09B6\u09C7\u09B7 \u09B9\u09AF\u09BC\u09C7 \u0997\u09C7\u099B\u09C7 (${wsOwner.expiresAt})\u0964 \u0985\u09CD\u09AF\u09BE\u0995\u09CD\u09B8\u09C7\u09B8 \u099A\u09BE\u09B2\u09C1 \u09B0\u09BE\u0996\u09A4\u09C7 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09B0\u09BF\u09A8\u09BF\u0989 \u0995\u09B0\u09C1\u09A8\u0964`
    };
  }
  return { allowed: true };
}
function findWorkspaceByAccessToken(candidate) {
  if (!isValidShopAccessToken(candidate)) return null;
  const candidateBuf = Buffer.from(candidate.trim(), "utf-8");
  let matched = null;
  for (const ws of store.workspaces) {
    if (ws.id === DEFAULT_WORKSPACE_ID || !isValidShopAccessToken(ws.accessToken)) continue;
    const storedBuf = Buffer.from(ws.accessToken.trim(), "utf-8");
    if (storedBuf.length === candidateBuf.length && crypto2.timingSafeEqual(storedBuf, candidateBuf)) {
      matched = ws;
    }
  }
  return matched;
}
function resolveUserAccess(user) {
  if (!user.emailVerified) {
    return { role: null, reason: "\u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09AD\u09C7\u09B0\u09BF\u09AB\u09BE\u0987\u09A1 Google \u0987\u09AE\u09C7\u0987\u09B2 \u09A6\u09BF\u09AF\u09BC\u09C7 \u09B8\u09BE\u0987\u09A8 \u0987\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" };
  }
  const emailLower = user.email.toLowerCase();
  if (emailLower === PRIMARY_OWNER_EMAIL) return { role: "owner" };
  const wsOwner = store.workspaces.find(
    (w) => w.id !== DEFAULT_WORKSPACE_ID && w.ownerEmail.toLowerCase() === emailLower
  );
  if (wsOwner) {
    const standing = checkWorkspaceStanding(wsOwner);
    if (!standing.allowed) return { role: null, reason: standing.reason };
    return { role: "admin" };
  }
  const member = store.teamMembers.find(
    (m) => m.active && m.email.toLowerCase() === emailLower
  );
  if (member) return { role: member.role };
  return {
    role: null,
    reason: `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F (${user.email}) \u098F\u0987 \u09A6\u09CB\u0995\u09BE\u09A8\u09C7 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09A8\u09AF\u09BC\u0964 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u0995\u09BE\u099B\u09C7 \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u099A\u09BE\u09A8\u0964`
  };
}
function requireDashboardAuth(minRole = "staff", blockShopLink = false) {
  return async (req, res, next) => {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ error: "\u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09A8\u09AF\u09BC \u2014 \u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09B2\u0997\u0987\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    if (token.startsWith("shop_")) {
      const ws = findWorkspaceByAccessToken(token);
      if (!ws) {
        res.status(401).json({ error: "\u09B2\u0997\u0987\u09A8 \u09B2\u09BF\u0982\u0995\u099F\u09BF \u0985\u09AC\u09C8\u09A7 \u09AC\u09BE \u09B0\u09BF\u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u0995\u09BE\u099B \u09A5\u09C7\u0995\u09C7 \u09A8\u09A4\u09C1\u09A8 \u09B2\u09BF\u0982\u0995 \u09A8\u09BF\u09A8\u0964" });
        return;
      }
      const standing = checkWorkspaceStanding(ws);
      if (!standing.allowed) {
        res.status(403).json({ error: standing.reason || "\u098F\u0987 \u09B6\u09AA\u09C7\u09B0 \u0985\u09CD\u09AF\u09BE\u0995\u09CD\u09B8\u09C7\u09B8 \u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8\u09C7 \u09AC\u09A8\u09CD\u09A7 \u0986\u099B\u09C7\u0964" });
        return;
      }
      if (blockShopLink || ROLE_RANK.admin < ROLE_RANK[minRole]) {
        res.status(403).json({ error: "\u098F\u0987 \u0995\u09BE\u099C\u099F\u09BF \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u09AE\u09C2\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09B8\u0982\u09B0\u0995\u09CD\u09B7\u09BF\u09A4\u0964" });
        return;
      }
      req.authUser = {
        uid: `shop-link:${ws.id}`,
        email: ws.ownerEmail,
        emailVerified: true,
        name: ws.name
      };
      req.authRole = "admin";
      req.authViaShopLink = true;
      req.authWorkspace = ws;
      next();
      return;
    }
    const verified = await verifyFirebaseIdToken(token);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ error: "\u09B8\u09C7\u09B6\u09A8 \u09AC\u09C8\u09A7 \u09A8\u09AF\u09BC \u2014 \u09AA\u09C1\u09A8\u09B0\u09BE\u09AF\u09BC \u09B8\u09BE\u0987\u09A8 \u0987\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const access = resolveUserAccess(verified);
    if (!access.role) {
      res.status(403).json({
        error: access.reason || `\u0986\u09AA\u09A8\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F (${verified.email}) \u098F\u0987 \u09A6\u09CB\u0995\u09BE\u09A8\u09C7 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09A8\u09AF\u09BC\u0964 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u09C7\u09B0 \u0995\u09BE\u099B\u09C7 \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u099A\u09BE\u09A8\u0964`
      });
      return;
    }
    const role = access.role;
    if (ROLE_RANK[role] < ROLE_RANK[minRole]) {
      res.status(403).json({ error: "\u098F\u0987 \u0995\u09BE\u099C\u099F\u09BF \u0995\u09B0\u09BE\u09B0 \u0985\u09A8\u09C1\u09AE\u09A4\u09BF \u0986\u09AA\u09A8\u09BE\u09B0 \u09B0\u09CB\u09B2\u09C7 \u09A8\u09C7\u0987\u0964" });
      return;
    }
    req.authUser = verified;
    req.authRole = role;
    req.authViaShopLink = false;
    next();
  };
}
function stripWorkspaceSecret(ws) {
  const { accessToken: _omit, ...rest } = ws;
  return rest;
}
function buildBootstrapResponse(role, viaShopLink = false, authWorkspace) {
  const effectiveRole = role || "owner";
  const safeWorkspaces = viaShopLink && authWorkspace ? [stripWorkspaceSecret(authWorkspace)] : effectiveRole === "owner" ? store.workspaces : store.workspaces.map(stripWorkspaceSecret);
  return {
    products: store.products,
    settings: store.settings,
    logs: store.logs,
    orders: store.orders,
    escalations: store.escalations,
    customers: getSortedCustomersList(),
    readiness: getReadiness(),
    phoneBridge: getPublicPhoneBridge(),
    orderCounter: store.orderCounter,
    revision: storeRevision,
    userRole: effectiveRole,
    authViaShopLink: viaShopLink,
    authEmail: viaShopLink && authWorkspace ? authWorkspace.ownerEmail : void 0,
    authShopName: viaShopLink && authWorkspace ? authWorkspace.name : void 0,
    workspaceId: viaShopLink && authWorkspace ? authWorkspace.id : DEFAULT_WORKSPACE_ID,
    workspaces: safeWorkspaces,
    teamMembers: viaShopLink ? [] : store.teamMembers,
    aiProviders: getAiProvidersStatus(),
    replyStats: store.replyStats,
    wholesaleConfig: normalizeWholesaleConfig(store.wholesaleConfig),
    inventoryConfig: normalizeInventoryConfig(store.inventoryConfig),
    ...ROLE_RANK[effectiveRole] >= ROLE_RANK.admin ? { financeConfig: normalizeProfitLossConfig(store.financeConfig) } : {}
  };
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));
  app.use("/api", (req, res, next) => {
    const p = req.path;
    const isPublicOrTokenAuth = p.startsWith("/webhooks/") || p.startsWith("/mobile/") || p.startsWith("/app-update/") || p.startsWith("/phone-bridge/download/");
    if (isPublicOrTokenAuth) {
      next();
      return;
    }
    let minRole = "staff";
    let blockShopLink = false;
    if (p.startsWith("/workspaces")) {
      minRole = "owner";
      blockShopLink = true;
    } else if (p.startsWith("/team")) {
      minRole = "admin";
      blockShopLink = true;
    } else if (p === "/sync/hydrate" || p === "/integrations/export-for-cloud" || p.startsWith("/backup")) {
      minRole = "admin";
      blockShopLink = true;
    } else if (p === "/settings" || p === "/phone-bridge" || p === "/phone-bridge/rotate-token" || p === "/ai/parse-knowledge" || p === "/ai/apply-delivery-policy" || p === "/ai/apply-advanced-options" || p === "/ai/reset-memory" || p === "/ai/debug-moq" || p === "/wholesale" && req.method !== "GET" || p.startsWith("/inventory") && req.method !== "GET" || p.startsWith("/finance") || p.startsWith("/integrations") || p.startsWith("/products") && req.method !== "GET") {
      minRole = "admin";
    } else if (p === "/simulate" || p === "/logs" || p === "/orders/bulk-delete" || p.startsWith("/orders") && req.method === "DELETE" || p.startsWith("/escalations") && req.method === "DELETE") {
      minRole = "moderator";
    }
    void requireDashboardAuth(minRole, blockShopLink)(req, res, next);
  });
  app.get("/api/team", (_req, res) => {
    res.json({ teamMembers: store.teamMembers });
  });
  app.post("/api/team", (req, res) => {
    const b = req.body ?? {};
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    const displayName = typeof b.displayName === "string" ? b.displayName.trim().slice(0, 80) : "";
    const allowedRoles = ["admin", "moderator", "staff"];
    const role = allowedRoles.includes(b.role) ? b.role : "moderator";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 Google \u0987\u09AE\u09C7\u0987\u09B2 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    if (email === PRIMARY_OWNER_EMAIL) {
      res.status(400).json({ error: "\u09AE\u09C2\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8 \u0987\u09AE\u09C7\u0987\u09B2 \u0987\u09A4\u09BF\u09AE\u09A7\u09CD\u09AF\u09C7\u0987 \u09AF\u09C1\u0995\u09CD\u09A4 \u0986\u099B\u09C7\u0964" });
      return;
    }
    const existingIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === email);
    const member = {
      email,
      displayName: displayName || email.split("@")[0],
      role,
      active: b.active !== false,
      addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (existingIdx >= 0) {
      store.teamMembers[existingIdx] = member;
    } else {
      store.teamMembers.push(member);
    }
    saveStore();
    res.status(201).json({ teamMembers: store.teamMembers });
  });
  app.delete("/api/team/:email", (req, res) => {
    const email = decodeURIComponent(String(req.params.email || "")).trim().toLowerCase();
    if (email === PRIMARY_OWNER_EMAIL) {
      res.status(400).json({ error: "\u09AE\u09C2\u09B2 \u0985\u09CD\u09AF\u09BE\u09A1\u09AE\u09BF\u09A8\u0995\u09C7 \u09AE\u09C1\u099B\u09C7 \u09AB\u09C7\u09B2\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964" });
      return;
    }
    store.teamMembers = store.teamMembers.filter((m) => m.email.toLowerCase() !== email);
    saveStore();
    res.json({ teamMembers: store.teamMembers });
  });
  app.get("/api/workspaces", (_req, res) => {
    res.json({ workspaces: store.workspaces, activeWorkspaceId: DEFAULT_WORKSPACE_ID });
  });
  app.post("/api/workspaces", (req, res) => {
    const b = req.body ?? {};
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
    const ownerEmail = typeof b.ownerEmail === "string" ? b.ownerEmail.trim().toLowerCase() : "";
    if (!name || !ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
      res.status(400).json({ error: "\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A8\u09BE\u09AE \u0993 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09B8\u09A0\u09BF\u0995 Google \u0987\u09AE\u09C7\u0987\u09B2 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const existingWs = store.workspaces.find((w) => w.ownerEmail.toLowerCase() === ownerEmail);
    if (existingWs) {
      res.status(400).json({ error: "\u098F\u0987 Google \u0987\u09AE\u09C7\u0987\u09B2\u09C7 \u0987\u09A4\u09BF\u09AE\u09A7\u09CD\u09AF\u09C7\u0987 \u098F\u0995\u099F\u09BF \u09B6\u09AA \u09A8\u09BF\u09AC\u09A8\u09CD\u09A7\u09BF\u09A4 \u0986\u099B\u09C7\u0964" });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const ws = normalizeWorkspace({
      id: `shop-${crypto2.randomBytes(4).toString("hex")}`,
      name,
      ownerEmail,
      createdAt: nowIso,
      updatedAt: nowIso,
      active: true,
      status: "active",
      phone: typeof b.phone === "string" ? b.phone : "",
      planName: typeof b.planName === "string" && b.planName.trim() ? b.planName : "\u09AE\u09BE\u09B8\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB",
      monthlyFee: Number(b.monthlyFee) || 0,
      balanceDue: Number(b.balanceDue) || 0,
      totalPaid: Number(b.totalPaid) || 0,
      expiresAt: normalizeIsoDate(b.expiresAt) || addDaysToIsoDate(todayIsoDate(), 30),
      reminderDaysBefore: b.reminderDaysBefore !== void 0 ? Number(b.reminderDaysBefore) : 7,
      autoSuspendOnExpiry: b.autoSuspendOnExpiry !== false,
      notes: typeof b.notes === "string" ? b.notes : ""
    });
    store.workspaces.push(ws);
    if (ownerEmail !== PRIMARY_OWNER_EMAIL) {
      const mIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === ownerEmail);
      if (mIdx >= 0) {
        store.teamMembers[mIdx] = { ...store.teamMembers[mIdx], active: true, displayName: name };
      } else {
        store.teamMembers.push({
          email: ownerEmail,
          displayName: name,
          role: "admin",
          active: true,
          addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
          createdAt: nowIso
        });
      }
    }
    saveStore();
    res.status(201).json({
      workspace: ws,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers
    });
  });
  app.put("/api/workspaces/:id", (req, res) => {
    const id = String(req.params.id || "").trim();
    const idx = store.workspaces.findIndex((w) => w.id === id);
    if (idx < 0) {
      res.status(404).json({ error: "\u09B6\u09AA\u099F\u09BF \u0996\u09C1\u0981\u099C\u09C7 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const current = store.workspaces[idx];
    const b = req.body ?? {};
    const isPrimary = current.id === DEFAULT_WORKSPACE_ID;
    const nextName = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 80) : current.name;
    const rawEmail = typeof b.ownerEmail === "string" ? b.ownerEmail.trim().toLowerCase() : current.ownerEmail;
    const nextEmail = isPrimary ? PRIMARY_OWNER_EMAIL : rawEmail;
    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 Google \u0987\u09AE\u09C7\u0987\u09B2 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const duplicate = store.workspaces.find(
      (w) => w.id !== id && w.ownerEmail.toLowerCase() === nextEmail
    );
    if (duplicate) {
      res.status(400).json({ error: "\u098F\u0987 \u0987\u09AE\u09C7\u0987\u09B2\u099F\u09BF \u0985\u09A8\u09CD\u09AF \u098F\u0995\u099F\u09BF \u09B6\u09AA\u09C7 \u0987\u09A4\u09BF\u09AE\u09A7\u09CD\u09AF\u09C7\u0987 \u09AC\u09CD\u09AF\u09AC\u09B9\u09C3\u09A4 \u09B9\u099A\u09CD\u099B\u09C7\u0964" });
      return;
    }
    const nextStatus = isPrimary ? "active" : b.status === "active" || b.status === "paused" || b.status === "suspended" ? b.status : b.active === false ? "paused" : b.active === true ? "active" : current.status || (current.active ? "active" : "paused");
    const updated = normalizeWorkspace({
      ...current,
      name: nextName,
      ownerEmail: nextEmail,
      phone: b.phone !== void 0 ? String(b.phone || "") : current.phone,
      planName: b.planName !== void 0 ? String(b.planName || "\u09AE\u09BE\u09B8\u09BF\u0995 \u09AA\u09CD\u09B0\u09CB") : current.planName,
      monthlyFee: b.monthlyFee !== void 0 ? Math.max(0, Math.round(Number(b.monthlyFee) || 0)) : current.monthlyFee,
      balanceDue: b.balanceDue !== void 0 ? Math.max(0, Math.round(Number(b.balanceDue) || 0)) : current.balanceDue,
      totalPaid: b.totalPaid !== void 0 ? Math.max(0, Math.round(Number(b.totalPaid) || 0)) : current.totalPaid,
      expiresAt: b.expiresAt !== void 0 ? normalizeIsoDate(b.expiresAt) : current.expiresAt,
      reminderDaysBefore: b.reminderDaysBefore !== void 0 ? Math.min(60, Math.max(0, Math.round(Number(b.reminderDaysBefore) || 0))) : current.reminderDaysBefore,
      autoSuspendOnExpiry: isPrimary ? false : b.autoSuspendOnExpiry !== void 0 ? Boolean(b.autoSuspendOnExpiry) : current.autoSuspendOnExpiry,
      status: nextStatus,
      active: nextStatus === "active",
      notes: b.notes !== void 0 ? String(b.notes || "") : current.notes,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    store.workspaces[idx] = updated;
    if (!isPrimary) {
      const oldEmail = current.ownerEmail.toLowerCase();
      if (oldEmail !== nextEmail) {
        store.teamMembers = store.teamMembers.filter((m) => m.email.toLowerCase() !== oldEmail);
      }
      if (nextEmail !== PRIMARY_OWNER_EMAIL) {
        const mIdx = store.teamMembers.findIndex((m) => m.email.toLowerCase() === nextEmail);
        if (mIdx >= 0) {
          store.teamMembers[mIdx] = {
            ...store.teamMembers[mIdx],
            displayName: updated.name,
            active: updated.active
          };
        } else {
          store.teamMembers.push({
            email: nextEmail,
            displayName: updated.name,
            role: "admin",
            active: updated.active,
            addedBy: req.authUser?.email || PRIMARY_OWNER_EMAIL,
            createdAt: (/* @__PURE__ */ new Date()).toISOString()
          });
        }
      }
    }
    saveStore();
    res.json({
      workspace: updated,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers
    });
  });
  app.post("/api/workspaces/:id/action", (req, res) => {
    const id = String(req.params.id || "").trim();
    const idx = store.workspaces.findIndex((w) => w.id === id);
    if (idx < 0) {
      res.status(404).json({ error: "\u09B6\u09AA\u099F\u09BF \u0996\u09C1\u0981\u099C\u09C7 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const current = store.workspaces[idx];
    const isPrimary = current.id === DEFAULT_WORKSPACE_ID;
    const b = req.body ?? {};
    const action = String(b.action || "");
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const next = { ...current, updatedAt: nowIso };
    if (action === "extend") {
      const days = Math.min(3650, Math.max(1, Math.round(Number(b.days) || 30)));
      const today = todayIsoDate();
      const base = current.expiresAt && current.expiresAt > today ? current.expiresAt : today;
      next.expiresAt = addDaysToIsoDate(base, days);
      next.status = "active";
      next.active = true;
      if (b.chargeFee && (current.monthlyFee || 0) > 0) {
        next.balanceDue = (current.balanceDue || 0) + (current.monthlyFee || 0);
      }
    } else if (action === "toggle_status") {
      if (isPrimary) {
        res.status(400).json({ error: "\u09AE\u09C2\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995\u09C7\u09B0 \u09B6\u09AA\u099F\u09BF \u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964" });
        return;
      }
      const requestedStatus = b.status === "active" || b.status === "paused" || b.status === "suspended" ? b.status : current.active ? "paused" : "active";
      next.status = requestedStatus;
      next.active = requestedStatus === "active";
    } else if (action === "record_payment") {
      const amount = Math.round(Number(b.amount) || 0);
      if (amount <= 0) {
        res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u099F\u09BE\u0995\u09BE\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
        return;
      }
      next.totalPaid = (current.totalPaid || 0) + amount;
      next.balanceDue = Math.max(0, (current.balanceDue || 0) - amount);
      next.lastPaymentAt = nowIso;
      next.lastPaymentNote = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 160) : `\u09F3${amount} \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u0997\u09C3\u09B9\u09C0\u09A4`;
      if (b.extendDays && Number(b.extendDays) > 0) {
        const today = todayIsoDate();
        const base = current.expiresAt && current.expiresAt > today ? current.expiresAt : today;
        next.expiresAt = addDaysToIsoDate(base, Math.round(Number(b.extendDays)));
        next.status = "active";
        next.active = true;
      }
    } else if (action === "adjust_balance") {
      const due = Math.max(0, Math.round(Number(b.balanceDue) || 0));
      next.balanceDue = due;
      if (typeof b.note === "string" && b.note.trim()) {
        next.lastPaymentNote = b.note.trim().slice(0, 160);
      }
    } else if (action === "mark_reminded") {
      next.lastReminderSentAt = nowIso;
    } else if (action === "rotate_access_link") {
      if (isPrimary) {
        res.status(400).json({ error: "\u09AE\u09C2\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995\u09C7\u09B0 \u09B6\u09AA Google \u09A6\u09BF\u09AF\u09BC\u09C7\u0987 \u09B2\u0997\u0987\u09A8 \u09B9\u09AF\u09BC\u0964" });
        return;
      }
      next.accessToken = generateShopAccessToken();
    } else {
      res.status(400).json({ error: "\u0985\u09AC\u09C8\u09A7 \u0985\u09CD\u09AF\u09BE\u0995\u09B6\u09A8\u0964" });
      return;
    }
    const normalized = normalizeWorkspace(next);
    store.workspaces[idx] = normalized;
    if (!isPrimary) {
      const mIdx = store.teamMembers.findIndex(
        (m) => m.email.toLowerCase() === normalized.ownerEmail.toLowerCase()
      );
      if (mIdx >= 0) {
        store.teamMembers[mIdx] = { ...store.teamMembers[mIdx], active: normalized.active };
      }
    }
    saveStore();
    res.json({
      workspace: normalized,
      workspaces: store.workspaces,
      teamMembers: store.teamMembers
    });
  });
  app.delete("/api/workspaces/:id", (req, res) => {
    const id = String(req.params.id || "").trim();
    if (id === DEFAULT_WORKSPACE_ID) {
      res.status(400).json({ error: "\u09AE\u09C2\u09B2 \u09AE\u09BE\u09B2\u09BF\u0995\u09C7\u09B0 \u09B6\u09AA\u099F\u09BF \u09AE\u09C1\u099B\u09C7 \u09AB\u09C7\u09B2\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964" });
      return;
    }
    const target = store.workspaces.find((w) => w.id === id);
    if (!target) {
      res.status(404).json({ error: "\u09B6\u09AA\u099F\u09BF \u0996\u09C1\u0981\u099C\u09C7 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    store.workspaces = store.workspaces.filter((w) => w.id !== id);
    if (target.ownerEmail.toLowerCase() !== PRIMARY_OWNER_EMAIL) {
      store.teamMembers = store.teamMembers.filter(
        (m) => m.email.toLowerCase() !== target.ownerEmail.toLowerCase()
      );
    }
    saveStore();
    res.json({ workspaces: store.workspaces, teamMembers: store.teamMembers });
  });
  app.get("/api/bootstrap", (req, res) => {
    res.json(buildBootstrapResponse(req.authRole, Boolean(req.authViaShopLink), req.authWorkspace));
  });
  app.post("/api/sync/hydrate", (req, res) => {
    const b = req.body ?? {};
    if (!b || typeof b !== "object") {
      res.status(400).json({ error: "Invalid sync payload." });
      return;
    }
    const mode = b.mode === "restore" ? "restore" : "merge";
    const replaceProducts = mode === "restore" || b.replaceProducts === true;
    const incomingDeletedProds = mode !== "restore" && Array.isArray(b.deletedProductIds) ? b.deletedProductIds.map((x) => String(x || "").trim()).filter(Boolean) : [];
    const incomingDeletedOrders = mode !== "restore" && Array.isArray(b.deletedOrderIds) ? b.deletedOrderIds.map((x) => String(x || "").trim()).filter(Boolean) : [];
    const deletedProdSet = /* @__PURE__ */ new Set([
      ...mode === "restore" ? [] : Array.isArray(store.deletedProductIds) ? store.deletedProductIds : [],
      ...incomingDeletedProds
    ]);
    const deletedOrderSet = /* @__PURE__ */ new Set([
      ...mode === "restore" ? [] : Array.isArray(store.deletedOrderIds) ? store.deletedOrderIds : [],
      ...incomingDeletedOrders
    ]);
    if (mode !== "restore" && (incomingDeletedProds.length > 0 || incomingDeletedOrders.length > 0)) {
      store.deletedProductIds = Array.from(deletedProdSet).slice(-500);
      store.deletedOrderIds = Array.from(deletedOrderSet).slice(-500);
    }
    const DEFAULT_PRODUCT_IDS = /* @__PURE__ */ new Set([
      "prod-1",
      "prod-2",
      "prod-3",
      ...FONY_BAZAR_PRODUCTS.map((p) => p.id)
    ]);
    const localOnlyDefaultProducts = store.products.length === 0 || store.products.every((p) => DEFAULT_PRODUCT_IDS.has(p.id));
    if (Array.isArray(b.products)) {
      const incomingProducts = b.products.filter((p) => p && typeof p.id === "string" && !deletedProdSet.has(p.id)).slice(0, 200);
      if (replaceProducts || localOnlyDefaultProducts) {
        store.products = incomingProducts;
        if (mode === "restore") {
          store.deletedProductIds = [];
        }
      } else {
        const mergedMap = /* @__PURE__ */ new Map();
        for (const p of incomingProducts) {
          mergedMap.set(p.id, p);
        }
        for (const p of store.products) {
          if (!mergedMap.has(p.id) && !DEFAULT_PRODUCT_IDS.has(p.id) && !deletedProdSet.has(p.id)) {
            mergedMap.set(p.id, p);
          }
        }
        store.products = Array.from(mergedMap.values()).slice(0, 200);
      }
    }
    if (b.wholesaleConfig && typeof b.wholesaleConfig === "object") {
      const incomingWs = normalizeWholesaleConfig(b.wholesaleConfig);
      const localWsTime = store.wholesaleConfig?.updatedAt ? Date.parse(store.wholesaleConfig.updatedAt) || 0 : 0;
      const cloudWsTime = incomingWs.updatedAt ? Date.parse(incomingWs.updatedAt) || 0 : 0;
      const hasLocalItems = Array.isArray(store.wholesaleConfig?.items) && store.wholesaleConfig.items.length > 0;
      if (!hasLocalItems || cloudWsTime >= localWsTime || mode === "restore") {
        store.wholesaleConfig = incomingWs;
      }
    }
    if (b.inventoryConfig && typeof b.inventoryConfig === "object") {
      const incomingInv = normalizeInventoryConfig(b.inventoryConfig);
      const localInvTime = store.inventoryConfig?.updatedAt ? Date.parse(store.inventoryConfig.updatedAt) || 0 : 0;
      const cloudInvTime = incomingInv.updatedAt ? Date.parse(incomingInv.updatedAt) || 0 : 0;
      const localInv = normalizeInventoryConfig(store.inventoryConfig);
      const hasLocalInv = localInv.suppliers.length > 0 || localInv.purchases.length > 0 || localInv.itemStates.length > 0 || localInv.movements.length > 0 || localInv.returns.length > 0 || (localInv.orderPurchases?.length || 0) > 0;
      if (!hasLocalInv || cloudInvTime >= localInvTime || mode === "restore") {
        store.inventoryConfig = incomingInv;
      }
    }
    if (b.integrations && typeof b.integrations === "object") {
      const incomingInt = normalizeExternalIntegrations(b.integrations);
      const localHasInt = hasConfiguredExternalIntegrations(store.integrations);
      const cloudHasInt = hasConfiguredExternalIntegrations(incomingInt);
      const localIntTime = store.integrations?.updatedAt ? Date.parse(store.integrations.updatedAt) || 0 : 0;
      const cloudIntTime = incomingInt.updatedAt ? Date.parse(incomingInt.updatedAt) || 0 : 0;
      if (cloudHasInt && (!localHasInt || cloudIntTime >= localIntTime || mode === "restore")) {
        store.integrations = incomingInt;
      } else if (!localHasInt && !cloudHasInt && (cloudIntTime > localIntTime || mode === "restore")) {
        store.integrations = incomingInt;
      }
    }
    if (b.settings && typeof b.settings === "object") {
      const incomingSettings = b.settings;
      const localKnowledge = (store.settings.knowledgeParagraph || "").trim();
      const cloudKnowledge = typeof incomingSettings.knowledgeParagraph === "string" ? incomingSettings.knowledgeParagraph.trim() : "";
      const localQuickCount = Array.isArray(store.settings.quickReplies) ? store.settings.quickReplies.length : 0;
      const cloudQuickCount = Array.isArray(incomingSettings.quickReplies) ? incomingSettings.quickReplies.length : 0;
      const localUpdatedAt = String(store.settings.updatedAt || "");
      const cloudUpdatedAt = String(incomingSettings.updatedAt || "");
      const isDefaultShopName = (v) => {
        const s = String(v || "").trim();
        return !s || s === "\u099F\u09C7\u0995\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09B6\u09AA \u09AC\u09BF\u09A1\u09BF" || s === "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB" || s === "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u09B6\u09AA";
      };
      const isDefaultPhone = (v) => {
        const s = String(v || "").trim();
        return !s || s === "01700-000000";
      };
      const localNameIsDefault = isDefaultShopName(store.settings.shopName);
      const cloudNameIsReal = !isDefaultShopName(incomingSettings.shopName);
      const localPhoneIsDefault = isDefaultPhone(store.settings.orderPhone);
      const cloudPhoneIsReal = !isDefaultPhone(incomingSettings.orderPhone);
      const useCloudSettings = mode === "restore" || !localUpdatedAt || localNameIsDefault && cloudNameIsReal || cloudUpdatedAt >= localUpdatedAt;
      if (useCloudSettings) {
        store.settings = {
          ...store.settings,
          ...incomingSettings,
          shopName: cloudNameIsReal ? String(incomingSettings.shopName).trim() : localNameIsDefault ? store.settings.shopName : store.settings.shopName,
          orderPhone: cloudPhoneIsReal ? String(incomingSettings.orderPhone).trim() : localPhoneIsDefault ? String(incomingSettings.orderPhone || "").trim() : store.settings.orderPhone,
          knowledgeParagraph: cloudKnowledge || localKnowledge,
          quickReplies: cloudQuickCount > 0 ? incomingSettings.quickReplies : store.settings.quickReplies || [],
          preferredAiOrder: Array.isArray(incomingSettings.preferredAiOrder) && incomingSettings.preferredAiOrder.length > 0 ? incomingSettings.preferredAiOrder : store.settings.preferredAiOrder || [
            "gemini",
            "openrouter",
            "groq",
            "openai",
            "deepseek"
          ],
          updatedAt: cloudUpdatedAt || localUpdatedAt || (/* @__PURE__ */ new Date()).toISOString()
        };
      } else {
        store.settings = {
          ...store.settings,
          shopName: localNameIsDefault && cloudNameIsReal ? String(incomingSettings.shopName).trim() : store.settings.shopName,
          orderPhone: localPhoneIsDefault && cloudPhoneIsReal ? String(incomingSettings.orderPhone).trim() : store.settings.orderPhone,
          knowledgeParagraph: localKnowledge || cloudKnowledge,
          quickReplies: localQuickCount > 0 ? store.settings.quickReplies : Array.isArray(incomingSettings.quickReplies) ? incomingSettings.quickReplies : []
        };
      }
    }
    if (Array.isArray(b.orders)) {
      if (mode === "restore") {
        store.orders = b.orders.slice(0, MAX_ORDERS);
        store.deletedOrderIds = [];
      } else {
        const map = /* @__PURE__ */ new Map();
        for (const o of b.orders) {
          if (o && typeof o.id === "string" && !deletedOrderSet.has(o.id)) map.set(o.id, o);
        }
        for (const o of store.orders) {
          if (deletedOrderSet.has(o.id)) continue;
          const prev = map.get(o.id);
          if (!prev) {
            map.set(o.id, o);
          } else {
            const localTs = String(o.updatedAt || o.createdAt || "");
            const cloudTs = String(prev.updatedAt || prev.createdAt || "");
            const winner = localTs > cloudTs ? o : prev;
            const loser = localTs > cloudTs ? prev : o;
            map.set(o.id, {
              ...winner,
              courierName: winner.courierName || loser.courierName || "",
              trackingCode: winner.trackingCode || loser.trackingCode || "",
              consignmentId: winner.consignmentId || loser.consignmentId || "",
              courierStatus: winner.courierStatus || loser.courierStatus || ""
            });
          }
        }
        store.orders = Array.from(map.values()).sort((a, z) => String(z.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, MAX_ORDERS);
      }
    }
    if (Array.isArray(b.escalations)) {
      if (mode === "restore") {
        store.escalations = b.escalations.slice(0, MAX_ESCALATIONS);
      } else {
        const map = /* @__PURE__ */ new Map();
        for (const e of b.escalations) {
          if (e && typeof e.id === "string") map.set(e.id, e);
        }
        for (const e of store.escalations) {
          const prev = map.get(e.id);
          if (!prev) {
            map.set(e.id, e);
          } else {
            const localTs = String(e.updatedAt || e.createdAt || "");
            const cloudTs = String(prev.updatedAt || prev.createdAt || "");
            if (localTs > cloudTs) map.set(e.id, e);
          }
        }
        store.escalations = Array.from(map.values()).sort((a, z) => String(z.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, MAX_ESCALATIONS);
      }
    }
    if (Array.isArray(b.logs)) {
      if (mode === "restore") {
        store.logs = b.logs.slice(0, MAX_LOGS);
      } else {
        const map = /* @__PURE__ */ new Map();
        for (const l of b.logs) {
          if (l && typeof l.id === "string") map.set(l.id, l);
        }
        for (const l of store.logs) {
          if (l && typeof l.id === "string" && !map.has(l.id)) {
            map.set(l.id, l);
          }
        }
        store.logs = Array.from(map.values()).sort((a, z) => String(z.timestamp || "").localeCompare(String(a.timestamp || ""))).slice(0, MAX_LOGS);
      }
    }
    if (Array.isArray(b.customers)) {
      const nextCustomers = mode === "restore" ? {} : { ...store.customers };
      for (const c of b.customers.slice(0, MAX_CUSTOMERS)) {
        if (!c || typeof c !== "object" || typeof c.key !== "string" || !c.key.trim()) continue;
        const normKey = normalizeCustomerKey(c.key);
        const cloudProfile = sanitizeCustomerProfile(c).profile;
        const existingLocal = nextCustomers[normKey] ? sanitizeCustomerProfile(nextCustomers[normKey]).profile : void 0;
        if (!existingLocal || mode === "restore") {
          nextCustomers[normKey] = cloudProfile;
          continue;
        }
        const msgMap = /* @__PURE__ */ new Map();
        for (const m of Array.isArray(cloudProfile.messages) ? cloudProfile.messages : []) {
          msgMap.set(`${m.role}|${m.timestamp}|${m.text}`, m);
        }
        for (const m of Array.isArray(existingLocal.messages) ? existingLocal.messages : []) {
          msgMap.set(`${m.role}|${m.timestamp}|${m.text}`, m);
        }
        const mergedMessages = Array.from(msgMap.values()).sort((a, z) => String(a.timestamp || "").localeCompare(String(z.timestamp || ""))).slice(-40);
        const cloudNewer = String(cloudProfile.lastSeenAt || "") >= String(existingLocal.lastSeenAt || "");
        const mergedClean = cleanCustomerNameAndPhone(
          cloudNewer ? cloudProfile.displayName || existingLocal.displayName : existingLocal.displayName || cloudProfile.displayName,
          cloudProfile.phone || existingLocal.phone || "",
          cloudProfile.whatsappProfileName || existingLocal.whatsappProfileName || ""
        );
        nextCustomers[normKey] = {
          ...existingLocal,
          ...cloudProfile,
          phone: mergedClean.phone,
          address: cloudProfile.address || existingLocal.address || "",
          displayName: mergedClean.displayName,
          whatsappProfileName: mergedClean.whatsappProfileName,
          nameConfirmedInChat: Boolean(cloudNewer ? cloudProfile.nameConfirmedInChat : existingLocal.nameConfirmedInChat) && !mergedClean.nameIsPlaceholder,
          firstSeenAt: existingLocal.firstSeenAt && existingLocal.firstSeenAt < cloudProfile.firstSeenAt ? existingLocal.firstSeenAt : cloudProfile.firstSeenAt || existingLocal.firstSeenAt,
          lastSeenAt: cloudNewer ? cloudProfile.lastSeenAt || existingLocal.lastSeenAt : existingLocal.lastSeenAt || cloudProfile.lastSeenAt,
          totalMessages: Math.max(
            Number(existingLocal.totalMessages) || 0,
            Number(cloudProfile.totalMessages) || 0,
            mergedMessages.length
          ),
          messages: mergedMessages
        };
      }
      store.customers = nextCustomers;
    }
    if (typeof b.orderCounter === "number" && Number.isFinite(b.orderCounter) && b.orderCounter >= 1001) {
      store.orderCounter = Math.max(store.orderCounter, Math.round(b.orderCounter));
    }
    syncOrderCounterAndDeduplicateCodes();
    if (Array.isArray(b.teamMembers) && b.teamMembers.length > 0) {
      if (mode === "restore") {
        store.teamMembers = b.teamMembers.filter((m) => m && typeof m.email === "string" && m.email.trim()).slice(0, 100);
      } else {
        const tmMap = /* @__PURE__ */ new Map();
        for (const m of b.teamMembers) {
          if (m && typeof m.email === "string" && m.email.trim()) {
            tmMap.set(m.email.trim().toLowerCase(), {
              ...m,
              email: m.email.trim().toLowerCase()
            });
          }
        }
        for (const m of store.teamMembers) {
          const key = m.email.trim().toLowerCase();
          if (!tmMap.has(key)) {
            tmMap.set(key, m);
          }
        }
        store.teamMembers = Array.from(tmMap.values()).slice(0, 100);
      }
      if (!store.teamMembers.some((m) => m.email.toLowerCase() === PRIMARY_OWNER_EMAIL)) {
        store.teamMembers.unshift(createDefaultTeamMembers()[0]);
      }
    }
    if (Array.isArray(b.workspaces) && b.workspaces.length > 0) {
      if (mode === "restore") {
        store.workspaces = b.workspaces.slice(0, 100).map((w) => normalizeWorkspace(w));
      } else {
        const wsMap = /* @__PURE__ */ new Map();
        for (const w of store.workspaces) wsMap.set(w.id, normalizeWorkspace(w));
        for (const rawW of b.workspaces.slice(0, 100)) {
          const localW = typeof rawW.id === "string" ? wsMap.get(rawW.id) : void 0;
          const mergedRaw = localW?.accessToken && !isValidShopAccessToken(rawW.accessToken) ? { ...rawW, accessToken: localW.accessToken } : rawW;
          const cloudW = normalizeWorkspace(mergedRaw);
          const localTs = String(localW?.updatedAt || "");
          const cloudTs = String(cloudW.updatedAt || "");
          if (!localW || !localTs || cloudTs >= localTs) {
            wsMap.set(cloudW.id, cloudW);
          }
        }
        store.workspaces = Array.from(wsMap.values());
      }
      if (!store.workspaces.some((w) => w.id === DEFAULT_WORKSPACE_ID)) {
        store.workspaces.unshift(createDefaultWorkspaces()[0]);
      }
    }
    if (b.phoneBridge && typeof b.phoneBridge === "object") {
      const localPbUpdated = String(store.phoneBridge.updatedAt || "");
      const cloudPbUpdated = String(b.phoneBridge.updatedAt || "");
      const localPing = String(store.phoneBridge.lastPingAt || "");
      const cloudPing = String(b.phoneBridge.lastPingAt || "");
      const preferCloudBridge = mode === "restore" || !localPbUpdated || cloudPbUpdated >= localPbUpdated || !localPbUpdated && cloudPing >= localPing;
      if (preferCloudBridge) {
        store.phoneBridge = {
          ...store.phoneBridge,
          ...b.phoneBridge,
          allowWhatsapp: false,
          allowMessenger: false,
          allowMetaBusiness: b.phoneBridge.allowMetaBusiness !== false,
          pairingToken: typeof b.phoneBridge.pairingToken === "string" && b.phoneBridge.pairingToken.trim() ? b.phoneBridge.pairingToken.trim() : store.phoneBridge.pairingToken,
          updatedAt: cloudPbUpdated || localPbUpdated
        };
      } else {
        store.phoneBridge = {
          ...store.phoneBridge,
          allowedPages: store.phoneBridge.allowedPages || b.phoneBridge.allowedPages || "",
          ignoredContacts: store.phoneBridge.ignoredContacts || b.phoneBridge.ignoredContacts || "",
          pairingToken: store.phoneBridge.pairingToken || (typeof b.phoneBridge.pairingToken === "string" ? b.phoneBridge.pairingToken.trim() : "")
        };
      }
    }
    saveStore();
    res.json({
      ok: true,
      mode,
      ...buildBootstrapResponse(req.authRole, Boolean(req.authViaShopLink), req.authWorkspace)
    });
  });
  app.get("/api/phone-bridge/status", (_req, res) => {
    const phoneLogs = store.logs.filter((l) => l.source === "phone_notification").slice(0, 20);
    res.json({
      phoneBridge: getPublicPhoneBridge(),
      recentPhoneLogs: phoneLogs
    });
  });
  app.put("/api/phone-bridge", (req, res) => {
    const b = req.body ?? {};
    const cooldownRaw = Number(b.cooldownSeconds ?? store.phoneBridge.cooldownSeconds);
    const cooldownSeconds = Number.isNaN(cooldownRaw) ? store.phoneBridge.cooldownSeconds : Math.min(300, Math.max(0, Math.round(cooldownRaw)));
    store.phoneBridge = {
      ...store.phoneBridge,
      enabled: b.enabled !== void 0 ? Boolean(b.enabled) : store.phoneBridge.enabled,
      ignoreGroups: b.ignoreGroups !== void 0 ? Boolean(b.ignoreGroups) : store.phoneBridge.ignoreGroups,
      cooldownSeconds,
      allowWhatsapp: false,
      allowWhatsappBusiness: b.allowWhatsappBusiness !== void 0 ? Boolean(b.allowWhatsappBusiness) : store.phoneBridge.allowWhatsappBusiness,
      allowMessenger: false,
      allowMetaBusiness: b.allowMetaBusiness !== void 0 ? Boolean(b.allowMetaBusiness) : store.phoneBridge.allowMetaBusiness !== false,
      allowedPages: typeof b.allowedPages === "string" ? b.allowedPages.trim().slice(0, 400) : store.phoneBridge.allowedPages,
      ignoredContacts: typeof b.ignoredContacts === "string" ? b.ignoredContacts.trim().slice(0, 400) : store.phoneBridge.ignoredContacts,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });
  app.post("/api/phone-bridge/rotate-token", (_req, res) => {
    store.phoneBridge = {
      ...store.phoneBridge,
      pairingToken: crypto2.randomBytes(12).toString("hex"),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });
  app.get("/api/phone-bridge/download/macrodroid-guide", (req, res) => {
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith("http") ? process.env.APP_URL.replace(/\/$/, "") : `${proto}://${host}`;
    const url = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}&format=text`;
    const content = [
      "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u2014 MacroDroid \u09B0\u09C7\u09A1\u09BF \u09B8\u09C7\u099F\u0986\u09AA \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09BF\u0995\u09BE (Android)",
      "======================================================",
      "",
      '\u09E7. Play Store \u09A5\u09C7\u0995\u09C7 "MacroDroid" \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8 \u098F\u09AC\u0982 Notification Access \u0985\u09A8\u09C1\u09AE\u09A4\u09BF \u09A6\u09BF\u09A8\u0964',
      '\u09E8. "Add Macro" \u098F \u099A\u09BE\u09AA\u09C1\u09A8:',
      "   - Trigger: Device Events \u2192 Notification \u2192 Notification Received",
      "     Select Application: WhatsApp Business, Meta Business Suite",
      "     Text Content: Any",
      "",
      "   - Action 1: Web Interactions \u2192 HTTP Request",
      "     Request Method: POST",
      `     URL: ${url}`,
      "     Content Type: application/json",
      "     Request Body:",
      '       {"app":"{not_app_package}","sender":"{not_title}","message":"{not_text}"}',
      "     Save HTTP Response in String Variable: barta_reply",
      "",
      "   - Action 2: Applications \u2192 Reply to Notification",
      "     Text: {lv=barta_reply}",
      "",
      "\u09E9. Macro \u099F\u09BF Save \u0993 Enable \u0995\u09B0\u09C1\u09A8\u0964 \u09AC\u09CD\u09AF\u09B8 \u2014 \u09AB\u09CB\u09A8 \u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u09A5\u09BE\u0995\u09B2\u09C7 \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8\u09C7 \u09B8\u09BE\u09A5\u09C7 \u09B8\u09BE\u09A5\u09C7 \u0985\u099F\u09CB \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AF\u09BE\u09AC\u09C7\u0964",
      ""
    ].join("\n");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="barta-auto-macrodroid-setup.txt"');
    res.send(content);
  });
  app.get("/api/phone-bridge/download/android-project", async (req, res) => {
    try {
      const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
      const host = req.headers.host || `localhost:${PORT}`;
      const requestedOrigin = typeof req.query.origin === "string" ? req.query.origin.trim() : "";
      const validRequestedOrigin = /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(requestedOrigin) ? requestedOrigin : "";
      const envAppUrl = process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL) ? process.env.APP_URL.replace(/\/$/, "") : "";
      const baseUrl = validRequestedOrigin || envAppUrl || `${proto}://${host}`;
      const webhookUrl = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}`;
      const zipBuffer = await buildAndroidProjectZip({
        shopName: store.settings.shopName,
        webhookUrl,
        allowWhatsapp: false,
        allowWhatsappBusiness: store.phoneBridge.allowWhatsappBusiness,
        allowMessenger: false,
        allowMetaBusiness: store.phoneBridge.allowMetaBusiness !== false,
        ignoreGroups: store.phoneBridge.ignoreGroups,
        allowedPages: store.phoneBridge.allowedPages,
        ignoredContacts: store.phoneBridge.ignoredContacts,
        cooldownSeconds: store.phoneBridge.cooldownSeconds
      });
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="barta-auto-android-apk.zip"');
      res.send(zipBuffer);
    } catch (err) {
      console.error("Failed to build Android project ZIP:", err);
      res.status(500).json({ error: "Android \u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F ZIP \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
    }
  });
  app.get("/api/phone-bridge/download/android-service", (req, res) => {
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith("http") ? process.env.APP_URL.replace(/\/$/, "") : `${proto}://${host}`;
    const endpoint = `${baseUrl}/api/webhooks/notification?token=${encodeURIComponent(getEffectiveWebhookToken())}`;
    const kotlinCode = `package com.bartaauto.bridge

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
import java.util.concurrent.Executors

/**
 * Barta Auto \u2014 Standalone Android Notification Auto-Reply Service
 * Endpoint pre-configured for your store.
 * Enable Notification Access in Android Settings after installing.
 */
class BartaNotificationService : NotificationListenerService() {

    private val executor = Executors.newSingleThreadExecutor()
    private val webhookUrl = "${endpoint}"
    private val allowedPackages = setOf(
        "com.whatsapp.w4b",
        "com.facebook.pages.app"
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        if (!allowedPackages.contains(pkg)) return

        val extras = sbn.notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: return
        val message = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: return
        val isGroup = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        if (message.isEmpty()) return

        val replyAction = findReplyAction(sbn.notification) ?: return

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", pkg)
                    put("sender", sender)
                    put("message", message)
                    put("isGroup", isGroup)
                }

                val conn = (URL(webhookUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    val json = JSONObject(body)
                    val replyText = json.optString("reply", "").trim()
                    if (replyText.isNotEmpty() && !json.optBoolean("skipped", false)) {
                        sendDirectReply(replyAction, replyText)
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    private fun findReplyAction(notification: Notification): Notification.Action? {
        val actions = notification.actions ?: return null
        return actions.firstOrNull { action ->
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
`;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="BartaNotificationService.kt"');
    res.send(kotlinCode);
  });
  app.post("/api/simulate", async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const platformRaw = req.body?.platform;
    const platform = platformRaw === "messenger" ? "messenger" : platformRaw === "notification" ? "notification" : "whatsapp";
    const senderName = typeof req.body?.senderName === "string" && req.body.senderName.trim() ? req.body.senderName.trim().slice(0, 60) : "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 (\u099F\u09C7\u09B8\u09CD\u099F)";
    const rawMediaBase64 = typeof req.body?.mediaBase64 === "string" ? req.body.mediaBase64.trim() : "";
    const rawMediaMimeType = typeof req.body?.mediaMimeType === "string" ? req.body.mediaMimeType.trim() : "";
    const mediaType = rawMediaMimeType.startsWith("image/") ? "image" : rawMediaMimeType.startsWith("audio/") ? "voice" : req.body?.mediaType === "image" || req.body?.mediaType === "voice" || req.body?.mediaType === "video" ? req.body.mediaType : "text";
    const effectiveMessage = message || (mediaType === "image" ? "[\u099B\u09AC\u09BF \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7]" : mediaType === "voice" ? "[\u09AD\u09AF\u09BC\u09C7\u09B8 \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7]" : "");
    if (!effectiveMessage || effectiveMessage.length > 1e3) {
      res.status(400).json({ error: "\u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09E7\u2013\u09E7\u09E6\u09E6\u09E6 \u0985\u0995\u09CD\u09B7\u09B0\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u098F\u0995\u099F\u09BF \u09AE\u09C7\u09B8\u09C7\u099C \u09B2\u09BF\u0996\u09C1\u09A8 \u0985\u09A5\u09AC\u09BE \u099B\u09AC\u09BF/\u09AD\u09AF\u09BC\u09C7\u09B8 \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const startedAt = Date.now();
    try {
      const result = await generateProductReply(effectiveMessage, platform, senderName, {
        conversationKey: `sim|${platform}|${senderName}`,
        source: "simulator",
        recordMemory: true,
        autoCreateOrder: true,
        mediaBase64: rawMediaBase64 || void 0,
        mediaMimeType: rawMediaMimeType || void 0,
        mediaType
      });
      const latencyMs = Date.now() - startedAt;
      const logEntry = {
        id: `log-${crypto2.randomUUID().slice(0, 8)}`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        platform,
        source: "simulator",
        senderName,
        customerMessage: effectiveMessage,
        replyMessage: result.reply,
        matchedProductId: result.matchedProductId,
        matchedProductName: result.matchedProductName,
        intent: result.intent,
        latencyMs,
        status: "simulated"
      };
      appendLog(logEntry);
      const sampleWebhookPayload = platform === "whatsapp" ? {
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                field: "messages",
                value: {
                  messages: [
                    {
                      from: "8801700000000",
                      type: "text",
                      text: { body: message }
                    }
                  ]
                }
              }
            ]
          }
        ]
      } : platform === "messenger" ? {
        object: "page",
        entry: [
          {
            messaging: [
              {
                sender: { id: "PSID_DEMO_12345" },
                message: { text: message }
              }
            ]
          }
        ]
      } : {
        app: "whatsapp",
        sender: senderName,
        message
      };
      res.json({
        log: logEntry,
        webhookPayload: sampleWebhookPayload
      });
    } catch (err) {
      console.error("Simulation error:", err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });
  app.get("/api/meta-cloud/status", (_req, res) => {
    res.json(getPublicMetaCloudStatus());
  });
  app.post("/api/meta-cloud/rotate-verify-token", (_req, res) => {
    store.metaCloud.verifyToken = `barta_${crypto2.randomBytes(12).toString("hex")}`;
    saveStore();
    res.json(getPublicMetaCloudStatus());
  });
  app.post("/api/meta-cloud/connect-token", async (req, res) => {
    const rawToken = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const manualPageId = typeof req.body?.pageId === "string" ? req.body.pageId.replace(/\D/g, "").trim() : "";
    const manualPageName = typeof req.body?.pageName === "string" ? req.body.pageName.trim().slice(0, 80) : "";
    if (rawToken.length < 20) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 Meta Page Access Token \u0985\u09A5\u09AC\u09BE User Access Token \u09AA\u09C7\u09B8\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    try {
      const discovered = [];
      const accountsResp = await fetch(
        `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(rawToken)}`
      );
      if (accountsResp.ok) {
        const accountsData = await accountsResp.json().catch(() => ({}));
        if (Array.isArray(accountsData.data) && accountsData.data.length > 0) {
          for (const p of accountsData.data) {
            if (p.id && p.name && p.access_token) {
              discovered.push({
                id: String(p.id).trim(),
                name: String(p.name).trim(),
                accessToken: String(p.access_token).trim()
              });
            }
          }
        }
      }
      if (discovered.length === 0) {
        const meResp = await fetch(
          `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(rawToken)}`
        );
        const meData = await meResp.json().catch(() => ({}));
        if (meResp.ok && meData.id) {
          discovered.push({
            id: String(meData.id).trim(),
            name: (meData.name || manualPageName || `Facebook Page ${String(meData.id).slice(-4)}`).trim(),
            accessToken: rawToken
          });
        } else {
          const idOnlyResp = await fetch(
            `https://graph.facebook.com/v21.0/me?fields=id&access_token=${encodeURIComponent(rawToken)}`
          );
          const idOnlyData = await idOnlyResp.json().catch(() => ({}));
          if (idOnlyResp.ok && idOnlyData.id) {
            discovered.push({
              id: String(idOnlyData.id).trim(),
              name: manualPageName || store.settings.shopName || `Facebook Page ${String(idOnlyData.id).slice(-4)}`,
              accessToken: rawToken
            });
          } else if (manualPageId.length >= 5) {
            discovered.push({
              id: manualPageId,
              name: manualPageName || store.settings.shopName || `Facebook Page ${manualPageId.slice(-4)}`,
              accessToken: rawToken
            });
          } else {
            const rawErr = meData.error?.message || idOnlyData.error?.message || "";
            const isMissingReadPerm = meData.error?.code === 100 || idOnlyData.error?.code === 100 || rawErr.includes("pages_read_engagement");
            res.status(400).json({
              needsManualPageId: isMissingReadPerm,
              error: isMissingReadPerm ? "\u098F\u0987 \u099F\u09CB\u0995\u09C7\u09A8\u099F\u09BF\u09A4\u09C7 pages_read_engagement \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u09A8\u09BE \u09A5\u09BE\u0995\u09BE\u09AF\u09BC \u09AA\u09C7\u0987\u099C\u09C7\u09B0 \u09A8\u09BE\u09AE \u0993 ID \u0985\u099F\u09CB \u09AA\u09A1\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 \u09A8\u09BF\u099A\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u09AA\u09C7\u0987\u099C\u09C7\u09B0 Page ID \u0993 \u09A8\u09BE\u09AE \u09AC\u09B8\u09BF\u09AF\u09BC\u09C7 \u0986\u09AC\u09BE\u09B0 \u099A\u09BE\u09AA\u09C1\u09A8 (\u0985\u09A5\u09AC\u09BE Token \u09A8\u09C7\u0993\u09AF\u09BC\u09BE\u09B0 \u09B8\u09AE\u09AF\u09BC pages_read_engagement \u099F\u09BF\u0995 \u09A6\u09BF\u09A8)\u0964" : rawErr || "\u099F\u09CB\u0995\u09C7\u09A8\u099F\u09BF \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 \u09A6\u09AF\u09BC\u09BE \u0995\u09B0\u09C7 \u09AE\u09C7\u09AF\u09BC\u09BE\u09A6\u09AF\u09C1\u0995\u09CD\u09A4 \u09B8\u09A0\u09BF\u0995 Meta Access Token \u09A6\u09BF\u09A8\u0964"
            });
            return;
          }
        }
      }
      let subscribedCount = 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      for (const page of discovered) {
        const sub = await subscribeMetaPageWebhook(page.id, page.accessToken);
        if (sub.ok) subscribedCount += 1;
        const existingIdx = store.metaCloud.pages.findIndex((x) => x.id === page.id);
        const record = {
          id: page.id,
          name: page.name,
          accessToken: page.accessToken,
          enabled: true,
          subscribed: sub.ok,
          connectedAt: existingIdx >= 0 ? store.metaCloud.pages[existingIdx].connectedAt : nowIso,
          lastEventAt: existingIdx >= 0 ? store.metaCloud.pages[existingIdx].lastEventAt : null,
          lastError: sub.ok ? null : sub.error || "\u0985\u099F\u09CB-\u09B8\u09BE\u09AC\u09B8\u09CD\u0995\u09CD\u09B0\u09BE\u0987\u09AC \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8 \u09B9\u09AF\u09BC\u09A8\u09BF"
        };
        if (existingIdx >= 0) {
          store.metaCloud.pages[existingIdx] = record;
        } else {
          store.metaCloud.pages.push(record);
        }
      }
      saveStore();
      res.json({
        connectedCount: discovered.length,
        subscribedCount,
        status: getPublicMetaCloudStatus()
      });
    } catch (err) {
      res.status(502).json({
        error: `Meta \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF: ${err instanceof Error ? err.message : "\u09A8\u09C7\u099F\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u0995 \u09A4\u09CD\u09B0\u09C1\u099F\u09BF"}`
      });
    }
  });
  app.patch("/api/meta-cloud/pages/:pageId", async (req, res) => {
    const page = store.metaCloud.pages.find((p) => p.id === req.params.pageId);
    if (!page) {
      res.status(404).json({ error: "\u09AA\u09C7\u0987\u099C\u099F\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    if (typeof req.body?.enabled === "boolean") {
      page.enabled = req.body.enabled;
    }
    let syncNote;
    if (req.body?.resubscribe) {
      const sub = await subscribeMetaPageWebhook(page.id, page.accessToken);
      const check = await inspectMetaPageSubscription(page.id, page.accessToken);
      page.subscribed = sub.ok || check.ok;
      if (sub.ok && check.ok) {
        page.lastError = null;
        syncNote = `\u09B8\u09BE\u09AC\u09B8\u09CD\u0995\u09CD\u09B0\u09BE\u0987\u09AC \u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC (${check.subscribedFields.join(", ")})\u0964`;
      } else if (sub.ok) {
        page.lastError = null;
        syncNote = `\u09AA\u09C7\u0987\u099C \u09B8\u09BE\u09AC\u09B8\u09CD\u0995\u09CD\u09B0\u09BE\u0987\u09AC \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 (${(sub.fields || ["messages"]).join(", ")})\u0964 \u098F\u0996\u09A8 Meta Webhooks-\u098F Callback URL \u0993 Verify Token \u09AD\u09C7\u09B0\u09BF\u09AB\u09BE\u0987 \u0995\u09B0\u09BE \u0986\u099B\u09C7 \u0995\u09BF\u09A8\u09BE \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4 \u0995\u09B0\u09C1\u09A8\u0964`;
      } else {
        page.lastError = sub.error || check.error || "\u09B8\u09BE\u09AC\u09B8\u09CD\u0995\u09CD\u09B0\u09BE\u0987\u09AC \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF";
        syncNote = page.lastError;
      }
    }
    saveStore();
    res.json({ ...getPublicMetaCloudStatus(), syncNote });
  });
  app.delete("/api/meta-cloud/pages/:pageId", (req, res) => {
    const before = store.metaCloud.pages.length;
    store.metaCloud.pages = store.metaCloud.pages.filter((p) => p.id !== req.params.pageId);
    if (store.metaCloud.pages.length === before) {
      res.status(404).json({ error: "\u09AA\u09C7\u0987\u099C\u099F\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    saveStore();
    res.json(getPublicMetaCloudStatus());
  });
  app.get("/api/webhooks/meta", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");
    const expectedToken = getEffectiveMetaVerifyToken();
    if (!expectedToken) {
      res.status(503).send("Meta verify token is not configured.");
      return;
    }
    if (mode === "subscribe" && safeCompare(token, expectedToken)) {
      store.metaCloud.lastVerifyAt = (/* @__PURE__ */ new Date()).toISOString();
      store.metaCloud.verifyCount = (store.metaCloud.verifyCount || 0) + 1;
      store.metaCloud.lastVerifyError = null;
      saveStore();
      res.status(200).send(challenge);
      return;
    }
    store.metaCloud.lastVerifyError = "Meta \u09A5\u09C7\u0995\u09C7 Verify request \u098F\u09B8\u09C7\u099B\u09C7, \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 Verify Token \u09AE\u09C7\u09B2\u09C7\u09A8\u09BF\u0964 \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1\u09C7\u09B0 Verify Token \u0995\u09AA\u09BF \u0995\u09B0\u09C7 \u0986\u09AC\u09BE\u09B0 Verify and Save \u0995\u09B0\u09C1\u09A8\u0964";
    saveStore();
    res.sendStatus(403);
  });
  app.post("/api/webhooks/meta", async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.sendStatus(400);
      return;
    }
    res.sendStatus(200);
    const firstEntryId = Array.isArray(body.entry) && body.entry[0]?.id ? String(body.entry[0].id) : null;
    store.metaCloud.lastWebhookAt = (/* @__PURE__ */ new Date()).toISOString();
    store.metaCloud.webhookCount = (store.metaCloud.webhookCount || 0) + 1;
    store.metaCloud.lastWebhookObject = body.object ? String(body.object) : "unknown";
    store.metaCloud.lastWebhookPageId = firstEntryId;
    if (!store.settings.autoReplyEnabled) {
      store.metaCloud.lastWebhookSummary = "Meta \u09A5\u09C7\u0995\u09C7 \u0987\u09AD\u09C7\u09A8\u09CD\u099F \u098F\u09B8\u09C7\u099B\u09C7, \u0995\u09BF\u09A8\u09CD\u09A4\u09C1 \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1\u09C7 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09B8\u09C1\u0987\u099A \u09AC\u09A8\u09CD\u09A7 \u0986\u099B\u09C7\u0964";
      saveStore();
      return;
    }
    store.metaCloud.lastWebhookSummary = `\u0987\u09AD\u09C7\u09A8\u09CD\u099F \u09B0\u09BF\u09B8\u09BF\u09AD \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 (${store.metaCloud.lastWebhookObject}${firstEntryId ? ` \xB7 ID ${firstEntryId}` : ""})`;
    saveStore();
    const nowMs = Date.now();
    for (const [mid, seenAt] of recentMetaMessageIds) {
      if (nowMs - seenAt > 10 * 60 * 1e3) recentMetaMessageIds.delete(mid);
    }
    if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
          const contacts = Array.isArray(change?.value?.contacts) ? change.value.contacts : [];
          for (const msg of messages) {
            if (msg?.type !== "text" || !msg?.text?.body || !msg?.from) continue;
            const mid = msg?.id ? String(msg.id) : "";
            if (mid && recentMetaMessageIds.has(mid)) continue;
            if (mid) recentMetaMessageIds.set(mid, Date.now());
            const senderPhone = normalizeBdPhoneLocal(String(msg.from)) || String(msg.from);
            const rawWaProfileName = cleanProfileNameText(String(contacts[0]?.profile?.name || ""));
            const waProfileName = rawWaProfileName && !isPhoneLikeName(rawWaProfileName) ? rawWaProfileName : "";
            const senderClean = cleanCustomerNameAndPhone(waProfileName || senderPhone, senderPhone, waProfileName);
            const senderName = senderClean.displayName;
            const textBody = String(msg.text.body).slice(0, 1e3);
            const waConvKey = `wa-cloud:${senderPhone}`;
            const pauseState = isCustomerAiPaused(waConvKey, senderName, senderPhone);
            if (pauseState.paused) {
              appendCustomerOnlyMessage(waConvKey, textBody, {
                displayName: senderName,
                profileName: waProfileName || void 0,
                platform: "whatsapp",
                phone: senderPhone
              });
              appendLog({
                id: `log-${crypto2.randomUUID().slice(0, 8)}`,
                timestamp: (/* @__PURE__ */ new Date()).toISOString(),
                platform: "whatsapp",
                source: "meta_webhook",
                senderName,
                customerMessage: textBody,
                replyMessage: "",
                matchedProductId: null,
                matchedProductName: null,
                intent: "\u09B9\u09BF\u0989\u09AE\u09CD\u09AF\u09BE\u09A8 \u099A\u09CD\u09AF\u09BE\u099F \u099A\u09BE\u09B2\u09C1 (AI \u09AC\u09BF\u09B0\u09A4\u09BF)",
                latencyMs: 0,
                status: "logged"
              });
              continue;
            }
            const startedAt = Date.now();
            try {
              const generated = await generateProductReply(textBody, "whatsapp", senderName, {
                conversationKey: waConvKey,
                source: "phone_notification",
                recordMemory: true,
                autoCreateOrder: true,
                phone: senderPhone,
                profileName: waProfileName || void 0
              });
              const sendRes = await sendWhatsAppReply(senderPhone, generated.reply);
              appendLog({
                id: `log-${crypto2.randomUUID().slice(0, 8)}`,
                timestamp: (/* @__PURE__ */ new Date()).toISOString(),
                platform: "whatsapp",
                source: "meta_webhook",
                senderName,
                customerMessage: textBody,
                replyMessage: generated.reply,
                matchedProductId: generated.matchedProductId,
                matchedProductName: generated.matchedProductName,
                intent: generated.intent,
                latencyMs: Date.now() - startedAt,
                status: sendRes.ok ? "sent" : "logged",
                errorMessage: sendRes.ok ? void 0 : sendRes.error
              });
            } catch (err) {
              console.error("WhatsApp webhook processing error:", err);
              const { message: errMsg } = formatGeminiError(err);
              appendLog({
                id: `log-${crypto2.randomUUID().slice(0, 8)}`,
                timestamp: (/* @__PURE__ */ new Date()).toISOString(),
                platform: "whatsapp",
                source: "meta_webhook",
                senderName,
                customerMessage: textBody,
                replyMessage: "",
                matchedProductId: null,
                matchedProductName: null,
                intent: "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF",
                latencyMs: Date.now() - startedAt,
                status: "failed",
                errorMessage: errMsg
              });
            }
          }
        }
      }
    }
    if (body.object === "page" && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const entryPageId = entry?.id ? String(entry.id) : "";
        const connectedPage = entryPageId ? store.metaCloud.pages.find((p) => p.id === entryPageId) : void 0;
        if (!connectedPage && !process.env.MESSENGER_PAGE_ACCESS_TOKEN) {
          store.metaCloud.lastWebhookSummary = `\u09AA\u09C7\u0987\u099C ID (${entryPageId || "\u0985\u099C\u09BE\u09A8\u09BE"}) \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1\u09C7\u09B0 \u0995\u09CB\u09A8\u09CB \u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u09AA\u09C7\u0987\u099C\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AE\u09C7\u09B2\u09C7\u09A8\u09BF\u0964`;
          saveStore();
          continue;
        }
        if (connectedPage && !connectedPage.enabled) {
          store.metaCloud.lastWebhookSummary = `${connectedPage.name} \u09AA\u09C7\u0987\u099C\u099F\u09BF \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1\u09C7 \u09AC\u09A8\u09CD\u09A7 \u09B0\u09BE\u0996\u09BE \u0986\u099B\u09C7\u0964`;
          saveStore();
          continue;
        }
        const effectivePageToken = connectedPage?.accessToken || process.env.MESSENGER_PAGE_ACCESS_TOKEN || "";
        const messagingEvents = Array.isArray(entry?.messaging) ? entry.messaging.map((ev) => ({ ev, viaStandby: false })) : [];
        const standbyEvents = Array.isArray(entry?.standby) ? entry.standby.map((ev) => ({ ev, viaStandby: true })) : [];
        const events = [...messagingEvents, ...standbyEvents];
        for (const item of events) {
          const event = item.ev;
          if (event?.message?.is_echo) {
            const echoRecipientId = event?.recipient?.id ? String(event.recipient.id) : "";
            const echoText = event?.message?.text ? String(event.message.text).trim().slice(0, 60) : "";
            const echoSig = `${echoRecipientId}|${echoText}`;
            const nowEcho = Date.now();
            for (const [k, t] of recentBotEchoKeys) {
              if (nowEcho - t > 6e4) recentBotEchoKeys.delete(k);
            }
            const isBotOwnEcho = Boolean(echoSig && recentBotEchoKeys.has(echoSig));
            if (isBotOwnEcho) {
              recentBotEchoKeys.delete(echoSig);
              store.metaCloud.lastWebhookSummary = "\u09AA\u09C7\u0987\u099C\u09C7\u09B0 \u0987\u0995\u09CB \u0987\u09AD\u09C7\u09A8\u09CD\u099F \u098F\u09B8\u09C7\u099B\u09C7 (\u09AC\u099F\u09C7\u09B0 \u09A8\u09BF\u099C\u09C7\u09B0 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987)\u0964";
              saveStore();
              continue;
            }
            const pauseMins = getAdvancedOptionsFromSettings(store.settings).humanTakeoverPauseMinutes;
            if (echoRecipientId && pauseMins > 0) {
              const pageConvKey2 = normalizeCustomerKey(`meta-page:${entryPageId || "default"}:${echoRecipientId}`);
              const prevProfile = store.customers[pageConvKey2];
              store.customers[pageConvKey2] = {
                ...prevProfile,
                key: pageConvKey2,
                displayName: prevProfile?.displayName || `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 ${echoRecipientId.slice(-4)}`,
                platform: "messenger",
                phone: prevProfile?.phone || "",
                address: prevProfile?.address || "",
                firstSeenAt: prevProfile?.firstSeenAt || (/* @__PURE__ */ new Date()).toISOString(),
                lastSeenAt: (/* @__PURE__ */ new Date()).toISOString(),
                totalMessages: prevProfile?.totalMessages || 0,
                messages: prevProfile?.messages || [],
                aiPausedUntil: pauseDurationMinutesToUntil(pauseMins)
              };
              store.metaCloud.lastWebhookSummary = `\u0986\u09AA\u09A8\u09BF \u09AE\u09CD\u09AF\u09BE\u09A8\u09C1\u09AF\u09BC\u09BE\u09B2\u09BF \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09A6\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8 \u2014 ${prevProfile?.displayName || echoRecipientId.slice(-4)}-\u098F\u09B0 \u099C\u09A8\u09CD\u09AF AI ${pauseMins} \u09AE\u09BF\u09A8\u09BF\u099F \u09AC\u09BF\u09B0\u09A4\u09BF\u09A4\u09C7 \u09B0\u09BE\u0996\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964`;
              saveStore();
            } else {
              store.metaCloud.lastWebhookSummary = "\u09AA\u09C7\u0987\u099C\u09C7\u09B0 \u0987\u0995\u09CB \u0987\u09AD\u09C7\u09A8\u09CD\u099F \u098F\u09B8\u09C7\u099B\u09C7 (Webhook \u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u099A\u09B2 \u0986\u099B\u09C7)\u0964";
              saveStore();
            }
            continue;
          }
          const mid = event?.message?.mid ? String(event.message.mid) : "";
          if (mid && recentMetaMessageIds.has(mid)) continue;
          if (mid) recentMetaMessageIds.set(mid, Date.now());
          const senderId = event?.sender?.id ? String(event.sender.id) : "";
          const textBody = event?.message?.text ? String(event.message.text).slice(0, 1e3) : "";
          if (!senderId || !textBody) {
            if (item.viaStandby) {
              store.metaCloud.lastWebhookSummary = "Standby \u0987\u09AD\u09C7\u09A8\u09CD\u099F \u098F\u09B8\u09C7\u099B\u09C7 (Meta Business Suite Handover Protocol)\u0964";
              saveStore();
            }
            continue;
          }
          if (connectedPage && senderId === connectedPage.id) continue;
          if (connectedPage) {
            connectedPage.lastEventAt = (/* @__PURE__ */ new Date()).toISOString();
            saveStore();
          }
          const startedAt = Date.now();
          const customerName = effectivePageToken ? await fetchMetaSenderName(senderId, effectivePageToken) : `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 ${senderId.slice(-4)}`;
          const displaySender = connectedPage ? `${customerName} (${connectedPage.name})` : customerName;
          const pageConvKey = `meta-page:${entryPageId || "default"}:${senderId}`;
          const pauseState = isCustomerAiPaused(pageConvKey, customerName);
          if (pauseState.paused) {
            appendCustomerOnlyMessage(pageConvKey, textBody, {
              displayName: customerName,
              platform: "messenger"
            });
            appendLog({
              id: `log-${crypto2.randomUUID().slice(0, 8)}`,
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              platform: "messenger",
              source: "meta_webhook",
              senderName: displaySender,
              customerMessage: textBody,
              replyMessage: "",
              matchedProductId: null,
              matchedProductName: null,
              intent: "\u09B9\u09BF\u0989\u09AE\u09CD\u09AF\u09BE\u09A8 \u099A\u09CD\u09AF\u09BE\u099F \u099A\u09BE\u09B2\u09C1 (AI \u09AC\u09BF\u09B0\u09A4\u09BF)",
              latencyMs: 0,
              status: "logged"
            });
            continue;
          }
          try {
            const generated = await generateProductReply(textBody, "messenger", customerName, {
              conversationKey: pageConvKey,
              source: "phone_notification",
              recordMemory: true,
              autoCreateOrder: true
            });
            recentBotEchoKeys.set(`${senderId}|${generated.reply.trim().slice(0, 60)}`, Date.now());
            const sendRes = await sendMessengerReply(
              senderId,
              generated.reply,
              effectivePageToken,
              connectedPage?.id
            );
            store.metaCloud.lastWebhookSummary = sendRes.ok ? `\u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7: ${customerName}${item.viaStandby ? " (standby)" : ""}` : `\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AC\u09CD\u09AF\u09B0\u09CD\u09A5 (${customerName}${item.viaStandby ? ", standby" : ""}): ${sendRes.error || "\u0985\u099C\u09BE\u09A8\u09BE \u09A4\u09CD\u09B0\u09C1\u099F\u09BF"}`;
            if (connectedPage) {
              connectedPage.lastEventAt = (/* @__PURE__ */ new Date()).toISOString();
              connectedPage.lastError = sendRes.ok ? null : sendRes.error || null;
            }
            saveStore();
            appendLog({
              id: `log-${crypto2.randomUUID().slice(0, 8)}`,
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              platform: "messenger",
              source: "meta_webhook",
              senderName: displaySender,
              customerMessage: textBody,
              replyMessage: generated.reply,
              matchedProductId: generated.matchedProductId,
              matchedProductName: generated.matchedProductName,
              intent: generated.intent,
              latencyMs: Date.now() - startedAt,
              status: sendRes.ok ? "sent" : "logged",
              errorMessage: sendRes.ok ? void 0 : sendRes.error
            });
          } catch (err) {
            console.error("Meta Page webhook processing error:", err);
            const { message: errMsg } = formatGeminiError(err);
            store.metaCloud.lastWebhookSummary = `\u0989\u09A4\u09CD\u09A4\u09B0 \u09A4\u09C8\u09B0\u09BF\u09A4\u09C7 \u09A4\u09CD\u09B0\u09C1\u099F\u09BF: ${errMsg}`;
            if (connectedPage) {
              connectedPage.lastError = errMsg;
            }
            saveStore();
            appendLog({
              id: `log-${crypto2.randomUUID().slice(0, 8)}`,
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              platform: "messenger",
              source: "meta_webhook",
              senderName: displaySender,
              customerMessage: textBody,
              replyMessage: "",
              matchedProductId: null,
              matchedProductName: null,
              intent: "\u09A4\u09CD\u09B0\u09C1\u099F\u09BF",
              latencyMs: Date.now() - startedAt,
              status: "failed",
              errorMessage: errMsg
            });
          }
        }
      }
    }
  });
  app.post("/api/webhooks/notification", async (req, res) => {
    const body = req.body ?? {};
    const format = String(req.query.format ?? "").toLowerCase();
    const providedToken = String(
      req.query.token ?? req.headers["x-webhook-secret"] ?? body?.secret ?? body?.token ?? ""
    ).trim();
    const expectedToken = getEffectiveWebhookToken();
    if (expectedToken && (!providedToken || !safeCompare(providedToken, expectedToken))) {
      res.status(401).json({ error: "\u099F\u09CB\u0995\u09C7\u09A8\u099F\u09BF \u09B8\u09A0\u09BF\u0995 \u09A8\u09AF\u09BC\u0964 \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1 \u09A5\u09C7\u0995\u09C7 \u09A8\u09A4\u09C1\u09A8 URL \u0995\u09AA\u09BF \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const queryObj = body?.query && typeof body.query === "object" ? body.query : null;
    const rawMessage = queryObj?.message ?? body?.message ?? body?.text ?? "";
    const rawSender = queryObj?.sender ?? body?.sender ?? body?.title ?? "";
    const rawApp = String(
      body?.appPackageName ?? body?.messengerPackageName ?? body?.app ?? ""
    ).toLowerCase();
    const isGroup = Boolean(queryObj?.isGroup ?? body?.isGroup ?? false);
    const message = typeof rawMessage === "string" ? rawMessage.trim() : "";
    const senderName = typeof rawSender === "string" && rawSender.trim() ? rawSender.trim().slice(0, 80) : "\u09AB\u09CB\u09A8 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8";
    const rawProfileName = queryObj?.profileName ?? queryObj?.pushName ?? body?.profileName ?? body?.pushName ?? body?.senderProfileName ?? body?.contactName ?? body?.subText ?? "";
    const explicitProfileName = typeof rawProfileName === "string" ? cleanProfileNameText(rawProfileName).slice(0, 80) : "";
    const rawPayloadPhone = queryObj?.phone ?? body?.phone ?? body?.senderPhone ?? "";
    const notificationClean = cleanCustomerNameAndPhone(
      senderName,
      typeof rawPayloadPhone === "string" ? rawPayloadPhone : "",
      explicitProfileName
    );
    const notificationPhone = notificationClean.phone;
    const notificationProfileName = notificationClean.whatsappProfileName || void 0;
    const notificationDisplayName = notificationClean.displayName;
    const isWhatsappBusiness = rawApp.includes("w4b");
    const isMetaBusiness = rawApp.includes("pages.app") || rawApp.includes("pages") || rawApp.includes("biz.suite") || rawApp.includes("business_suite") || rawApp.includes("business suite") || rawApp.includes("meta business");
    const isMessengerApp = !isMetaBusiness && (rawApp.includes("orca") || rawApp.includes("mlite") || rawApp.includes("messenger"));
    const platform = isMetaBusiness || isMessengerApp || rawApp.includes("facebook") ? "messenger" : rawApp.includes("whatsapp") || isWhatsappBusiness ? "whatsapp" : "notification";
    if (!message || message.length > 1e3) {
      res.status(400).json({ error: 'Valid "message" text (1-1000 chars) is required.' });
      return;
    }
    store.phoneBridge.lastPingAt = (/* @__PURE__ */ new Date()).toISOString();
    store.phoneBridge.lastSender = senderName;
    store.phoneBridge.lastApp = isWhatsappBusiness ? "WhatsApp Business" : isMetaBusiness ? "Meta Business Suite" : platform === "messenger" ? "Messenger" : platform === "whatsapp" ? "WhatsApp" : "Notification";
    saveStore();
    if (!store.settings.autoReplyEnabled || !store.phoneBridge.enabled) {
      if (format === "text") {
        res.type("text/plain").send("");
        return;
      }
      res.status(200).json({
        skipped: true,
        reason: "Phone auto-reply is paused.",
        reply: "",
        replies: []
      });
      return;
    }
    const isTestPing = Boolean(body?.isTest);
    if (!isTestPing) {
      if (platform === "whatsapp" && !isWhatsappBusiness) {
        res.status(200).json({
          skipped: true,
          reason: "\u09AA\u09BE\u09B0\u09CD\u09B8\u09CB\u09A8\u09BE\u09B2 WhatsApp \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09BE \u0986\u099B\u09C7 (\u09B6\u09C1\u09A7\u09C1 WhatsApp Business \u099A\u09BE\u09B2\u09C1 \u09A5\u09BE\u0995\u09C7)\u0964",
          reply: "",
          replies: []
        });
        return;
      }
      if (isWhatsappBusiness && !store.phoneBridge.allowWhatsappBusiness) {
        res.status(200).json({ skipped: true, reason: "WhatsApp Business replies disabled.", reply: "", replies: [] });
        return;
      }
      if (isMetaBusiness && store.phoneBridge.allowMetaBusiness === false) {
        res.status(200).json({ skipped: true, reason: "Meta Business Suite replies disabled.", reply: "", replies: [] });
        return;
      }
      if (platform === "messenger" && !isMetaBusiness) {
        res.status(200).json({
          skipped: true,
          reason: "Facebook Messenger \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09BE \u0986\u099B\u09C7 (\u09B6\u09C1\u09A7\u09C1 Meta Business Suite \u0993 WhatsApp Business \u099A\u09BE\u09B2\u09C1 \u09A5\u09BE\u0995\u09C7)\u0964",
          reply: "",
          replies: []
        });
        return;
      }
      if (!isMetaBusiness && isGroup && store.phoneBridge.ignoreGroups) {
        res.status(200).json({ skipped: true, reason: "Group notifications ignored.", reply: "", replies: [] });
        return;
      }
      const contextText = `${senderName} ${String(body?.context ?? body?.title ?? "")}`.toLowerCase();
      const allowList = (store.phoneBridge.allowedPages || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (platform === "messenger" && allowList.length > 0 && !allowList.some((token) => contextText.includes(token))) {
        res.status(200).json({
          skipped: true,
          reason: `\u09A8\u09BF\u09B0\u09CD\u09A6\u09BF\u09B7\u09CD\u099F Facebook \u09AA\u09C7\u0987\u099C \u09A4\u09BE\u09B2\u09BF\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7 (${senderName}).`,
          reply: "",
          replies: []
        });
        return;
      }
      const blockList = (store.phoneBridge.ignoredContacts || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (blockList.length > 0 && blockList.some((token) => contextText.includes(token))) {
        res.status(200).json({
          skipped: true,
          reason: `\u09AC\u09CD\u09B2\u0995 \u0995\u09B0\u09BE \u09A4\u09BE\u09B2\u09BF\u0995\u09BE\u09AD\u09C1\u0995\u09CD\u09A4 \u099A\u09CD\u09AF\u09BE\u099F (${senderName}).`,
          reply: "",
          replies: []
        });
        return;
      }
    }
    const now = Date.now();
    const senderKey = `${platform}|${senderName}`;
    const dedupKey = `${platform}|${senderName}|${message}`;
    if (!isTestPing && (body?.isFromMe === true || body?.direction === "outgoing")) {
      const pauseMins = getAdvancedOptionsFromSettings(store.settings).humanTakeoverPauseMinutes;
      if (pauseMins > 0) {
        const normKey = normalizeCustomerKey(senderKey);
        const existing = store.customers[normKey];
        const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
        store.customers[normKey] = {
          ...existing,
          key: normKey,
          displayName: existingClean && !existingClean.nameIsPlaceholder ? existingClean.displayName : notificationDisplayName.slice(0, 80),
          whatsappProfileName: notificationProfileName || existingClean?.whatsappProfileName || "",
          platform: existing?.platform || platform,
          phone: notificationPhone || existingClean?.phone || "",
          address: existing?.address || "",
          firstSeenAt: existing?.firstSeenAt || (/* @__PURE__ */ new Date()).toISOString(),
          lastSeenAt: (/* @__PURE__ */ new Date()).toISOString(),
          totalMessages: existing?.totalMessages || 0,
          messages: existing?.messages || [],
          aiPausedUntil: pauseDurationMinutesToUntil(pauseMins)
        };
        saveStore();
      }
      res.status(200).json({
        skipped: true,
        reason: "Human takeover pause activated.",
        reply: "",
        replies: []
      });
      return;
    }
    if (!isTestPing) {
      const pauseState = isCustomerAiPaused(senderKey, notificationDisplayName, notificationPhone);
      if (pauseState.paused) {
        appendCustomerOnlyMessage(senderKey, message, {
          displayName: senderName,
          profileName: notificationProfileName,
          phone: notificationPhone || void 0,
          platform
        });
        appendLog({
          id: `log-${crypto2.randomUUID().slice(0, 8)}`,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          platform,
          source: "phone_notification",
          senderName: notificationDisplayName,
          customerMessage: message,
          replyMessage: "",
          matchedProductId: null,
          matchedProductName: null,
          intent: "\u09B9\u09BF\u0989\u09AE\u09CD\u09AF\u09BE\u09A8 \u099A\u09CD\u09AF\u09BE\u099F \u099A\u09BE\u09B2\u09C1 (AI \u09AC\u09BF\u09B0\u09A4\u09BF)",
          latencyMs: 0,
          status: "logged"
        });
        res.status(200).json({
          skipped: true,
          reason: "AI paused for this customer (human takeover active).",
          reply: "",
          replies: []
        });
        return;
      }
      const lastSameMsg = recentNotificationHashes.get(dedupKey);
      if (lastSameMsg && now - lastSameMsg < 3e3) {
        res.status(200).json({ skipped: true, reason: "Duplicate notification ignored.", reply: "", replies: [] });
        return;
      }
      const cooldownMs = Math.max(0, store.phoneBridge.cooldownSeconds) * 1e3;
      const lastReplyTime = senderLastReplyAt.get(senderKey);
      if (cooldownMs > 0 && lastReplyTime && now - lastReplyTime < cooldownMs) {
        res.status(200).json({
          skipped: true,
          reason: `Sender cooldown active (${store.phoneBridge.cooldownSeconds}s).`,
          reply: "",
          replies: []
        });
        return;
      }
      if (recentNotificationHashes.size > 500) recentNotificationHashes.clear();
      if (senderLastReplyAt.size > 500) senderLastReplyAt.clear();
    }
    const mediaBase64 = typeof body?.mediaBase64 === "string" ? body.mediaBase64.trim() : "";
    const mediaMimeType = typeof body?.mediaMimeType === "string" ? body.mediaMimeType.trim() : "";
    const lowerMsg = message.toLowerCase();
    const detectedMediaType = mediaMimeType.startsWith("image/") || body?.mediaType === "image" || /📷|photo|image|sent a photo|একটি ছবি|ছবি পাঠিয়েছেন/.test(lowerMsg) ? "image" : mediaMimeType.startsWith("audio/") || body?.mediaType === "voice" || /🎤|voice message|audio message|ভয়েস মেসেজ|sent a voice/.test(lowerMsg) ? "voice" : body?.mediaType === "video" || /🎥|sent a video|ভিডিও/.test(lowerMsg) ? "video" : "text";
    const startedAt = Date.now();
    try {
      const generated = await generateProductReply(message, platform, senderName, {
        conversationKey: senderKey,
        source: "phone_notification",
        recordMemory: !isTestPing,
        autoCreateOrder: !isTestPing,
        mediaBase64: mediaBase64 || void 0,
        mediaMimeType: mediaMimeType || void 0,
        mediaType: detectedMediaType,
        phone: notificationPhone || void 0,
        profileName: notificationProfileName
      });
      if (!isTestPing) {
        const doneAt = Date.now();
        recentNotificationHashes.set(dedupKey, doneAt);
        senderLastReplyAt.set(senderKey, doneAt);
      }
      appendLog({
        id: `log-${crypto2.randomUUID().slice(0, 8)}`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        platform,
        source: "phone_notification",
        senderName,
        customerMessage: message,
        replyMessage: generated.reply,
        matchedProductId: generated.matchedProductId,
        matchedProductName: generated.matchedProductName,
        intent: generated.intent,
        latencyMs: Date.now() - startedAt,
        status: "sent"
      });
      if (format === "text") {
        res.type("text/plain; charset=utf-8").send(generated.reply);
        return;
      }
      res.json({
        reply: generated.reply,
        matchedProductName: generated.matchedProductName,
        intent: generated.intent,
        createdOrderCode: generated.createdOrder?.orderCode ?? null,
        escalationCategory: generated.escalationCategory ?? "none",
        replies: [{ message: generated.reply }]
      });
    } catch (err) {
      console.error("Notification webhook error:", err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  });
  app.post("/api/products", (req, res) => {
    const b = req.body ?? {};
    const name = typeof b.name === "string" ? b.name.trim() : "";
    const price = Number(b.price);
    const stock = Number(b.stock ?? 0);
    if (!name || Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09A8\u09BE\u09AE \u098F\u09AC\u0982 \u09B8\u09A0\u09BF\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF \u09AA\u09CD\u09B0\u09A6\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const newProduct = {
      id: `prod-${crypto2.randomUUID().slice(0, 8)}`,
      name: name.slice(0, 120),
      sku: String(b.sku || `SKU-${Math.floor(1e3 + Math.random() * 9e3)}`).trim().slice(0, 40),
      category: String(b.category || "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3").trim().slice(0, 60),
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? 0 : stock)),
      inStock: b.inStock !== void 0 ? Boolean(b.inStock) : stock > 0,
      shortDescription: String(b.shortDescription || "").trim().slice(0, 500),
      variants: String(b.variants || "").trim().slice(0, 200),
      imageUrl: typeof b.imageUrl === "string" && b.imageUrl.startsWith("/") ? b.imageUrl : void 0
    };
    store.products.unshift(newProduct);
    saveStore();
    res.status(201).json(newProduct);
  });
  app.put("/api/products/:id", (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const existing = store.products[idx];
    const b = req.body ?? {};
    const price = b.price !== void 0 ? Number(b.price) : existing.price;
    const stock = b.stock !== void 0 ? Number(b.stock) : existing.stock;
    if (Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF \u09AA\u09CD\u09B0\u09A6\u09BE\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const updated = {
      ...existing,
      name: typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 120) : existing.name,
      sku: typeof b.sku === "string" ? b.sku.trim().slice(0, 40) : existing.sku,
      category: typeof b.category === "string" ? b.category.trim().slice(0, 60) : existing.category,
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? existing.stock : stock)),
      inStock: b.inStock !== void 0 ? Boolean(b.inStock) : existing.inStock,
      shortDescription: typeof b.shortDescription === "string" ? b.shortDescription.trim().slice(0, 500) : existing.shortDescription,
      variants: typeof b.variants === "string" ? b.variants.trim().slice(0, 200) : existing.variants
    };
    store.products[idx] = updated;
    saveStore();
    res.json(updated);
  });
  app.delete("/api/products/:id", (req, res) => {
    const targetId = String(req.params.id || "").trim();
    const before = store.products.length;
    store.products = store.products.filter((p) => p.id !== targetId);
    if (store.products.length === before) {
      res.status(404).json({ error: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    store.deletedProductIds = Array.from(
      /* @__PURE__ */ new Set([...store.deletedProductIds || [], targetId])
    ).slice(-500);
    saveStore();
    res.json({ ok: true });
  });
  app.post("/api/products/bulk-delete", (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: "\u09AE\u09C1\u099B\u09A4\u09C7 \u0985\u09A8\u09CD\u09A4\u09A4 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09BF\u09B2\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const deletedIds = store.products.filter((p) => idSet.has(p.id)).map((p) => p.id);
    store.products = store.products.filter((p) => !idSet.has(p.id));
    store.deletedProductIds = Array.from(
      /* @__PURE__ */ new Set([...store.deletedProductIds || [], ...deletedIds])
    ).slice(-500);
    saveStore();
    res.json({ ok: true, deletedIds, deletedCount: deletedIds.length, products: store.products });
  });
  app.post("/api/products/bulk-update", (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: "\u0986\u09AA\u09A1\u09C7\u099F \u0995\u09B0\u09A4\u09C7 \u0985\u09A8\u09CD\u09A4\u09A4 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09BF\u09B2\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const nextCategory = typeof req.body?.category === "string" && req.body.category.trim() ? req.body.category.trim().slice(0, 60) : null;
    const nextInStock = typeof req.body?.inStock === "boolean" ? req.body.inStock : null;
    const nextFreeDelivery = typeof req.body?.freeDelivery === "boolean" ? req.body.freeDelivery : null;
    if (nextCategory === null && nextInStock === null && nextFreeDelivery === null) {
      res.status(400).json({ error: "\u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0995\u09CB\u09A8\u09CB \u0985\u09AA\u09B6\u09A8 \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09A8 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    let updatedCount = 0;
    store.products = store.products.map((p) => {
      if (!idSet.has(p.id)) return p;
      updatedCount += 1;
      let nextVariants = p.variants || "";
      if (nextFreeDelivery !== null) {
        const parts = nextVariants.split("|").map((s) => s.trim()).filter((s) => s && !/^(ফ্রি\s*ডেলিভারি|ডেলিভারি\s*ফ্রি|free\s*delivery)$/i.test(s));
        if (nextFreeDelivery) {
          parts.unshift("\u09AB\u09CD\u09B0\u09BF \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF");
        }
        nextVariants = parts.join(" | ").slice(0, 200);
      }
      return {
        ...p,
        category: nextCategory !== null ? nextCategory : p.category,
        inStock: nextInStock !== null ? nextInStock : p.inStock,
        stock: nextInStock === true && p.stock <= 0 ? 5 : p.stock,
        variants: nextVariants
      };
    });
    saveStore();
    res.json({ ok: true, updatedCount, products: store.products });
  });
  app.put("/api/settings", (req, res) => {
    const b = req.body ?? {};
    const prevPolicySnapshot = {
      knowledgeParagraph: store.settings.knowledgeParagraph || "",
      fallbackInstruction: store.settings.fallbackInstruction,
      replyTone: store.settings.replyTone,
      deliveryInsideDhaka: store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: store.settings.deliveryOutsideDhaka,
      deliveryTime: store.settings.deliveryTime,
      paymentMethods: store.settings.paymentMethods
    };
    const validTones = ["friendly", "formal", "concise"];
    const tone = validTones.includes(b.replyTone) ? b.replyTone : store.settings.replyTone;
    store.settings = {
      shopName: typeof b.shopName === "string" && b.shopName.trim() ? b.shopName.trim().slice(0, 80) : store.settings.shopName,
      deliveryInsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryInsideDhaka ?? store.settings.deliveryInsideDhaka))
      ),
      deliveryOutsideDhaka: Math.max(
        0,
        Math.round(Number(b.deliveryOutsideDhaka ?? store.settings.deliveryOutsideDhaka))
      ),
      deliveryTime: typeof b.deliveryTime === "string" ? b.deliveryTime.trim().slice(0, 140) : store.settings.deliveryTime,
      paymentMethods: typeof b.paymentMethods === "string" ? b.paymentMethods.trim().slice(0, 160) : store.settings.paymentMethods,
      orderPhone: typeof b.orderPhone === "string" ? normalizePhoneField(b.orderPhone) : store.settings.orderPhone,
      replyTone: tone,
      fallbackInstruction: typeof b.fallbackInstruction === "string" ? b.fallbackInstruction.trim().slice(0, 1200) : store.settings.fallbackInstruction,
      knowledgeParagraph: typeof b.knowledgeParagraph === "string" ? b.knowledgeParagraph.trim().slice(0, 1e4) : store.settings.knowledgeParagraph || "",
      autoReplyEnabled: b.autoReplyEnabled !== void 0 ? Boolean(b.autoReplyEnabled) : store.settings.autoReplyEnabled,
      zeroTokenEnabled: b.zeroTokenEnabled !== void 0 ? Boolean(b.zeroTokenEnabled) : store.settings.zeroTokenEnabled !== false,
      quickReplies: Array.isArray(b.quickReplies) ? b.quickReplies.slice(0, 80).map((r) => ({
        id: typeof r.id === "string" && r.id.trim() ? r.id.trim().slice(0, 40) : `qr-${crypto2.randomUUID().slice(0, 6)}`,
        keywords: String(r.keywords || "").trim().slice(0, 200),
        reply: String(r.reply || "").trim().slice(0, 800),
        enabled: r.enabled !== false
      })).filter((r) => r.keywords && r.reply) : store.settings.quickReplies || [],
      preferredAiOrder: Array.isArray(b.preferredAiOrder) ? b.preferredAiOrder.filter(
        (p) => ["gemini", "openrouter", "groq", "openai", "deepseek"].includes(p)
      ) : store.settings.preferredAiOrder || ["gemini", "openrouter", "groq", "openai", "deepseek"],
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const policyChanged = prevPolicySnapshot.knowledgeParagraph !== (store.settings.knowledgeParagraph || "") || prevPolicySnapshot.fallbackInstruction !== store.settings.fallbackInstruction || prevPolicySnapshot.replyTone !== store.settings.replyTone || prevPolicySnapshot.deliveryInsideDhaka !== store.settings.deliveryInsideDhaka || prevPolicySnapshot.deliveryOutsideDhaka !== store.settings.deliveryOutsideDhaka || prevPolicySnapshot.deliveryTime !== store.settings.deliveryTime || prevPolicySnapshot.paymentMethods !== store.settings.paymentMethods;
    if (policyChanged) {
      conversationMemory.clear();
    }
    saveStore();
    res.json({ ...store.settings, memoryReset: policyChanged });
  });
  app.post("/api/ai/reset-memory", (_req, res) => {
    conversationMemory.clear();
    res.json({ ok: true, clearedAt: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app.post("/api/ai/apply-delivery-policy", (req, res) => {
    if (typeof req.body?.text !== "string") {
      res.status(400).json({ error: "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09AA\u09B2\u09BF\u09B8\u09BF \u099F\u09C7\u0995\u09CD\u09B8\u099F \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964" });
      return;
    }
    const cleanText = req.body.text.trim().slice(0, 4e3);
    const parsed = parseFreeformDeliveryPolicy(cleanText);
    if (parsed.insideDhaka !== null) {
      store.settings.deliveryInsideDhaka = parsed.insideDhaka;
    }
    if (parsed.outsideDhaka !== null) {
      store.settings.deliveryOutsideDhaka = parsed.outsideDhaka;
    }
    if (parsed.deliveryTime) {
      store.settings.deliveryTime = parsed.deliveryTime.slice(0, 140);
    }
    let nextParagraph = upsertDeliveryPolicyParagraph(
      store.settings.knowledgeParagraph || "",
      cleanText
    );
    if (parsed.tiers.length > 0 || parsed.freeMinWeightKg !== null || parsed.freeMinAmount !== null) {
      nextParagraph = upsertDeliveryPolicyInParagraph(nextParagraph, {
        tiers: parsed.tiers,
        freeMinWeightKg: parsed.freeMinWeightKg,
        freeMinAmount: parsed.freeMinAmount
      });
    } else if (!cleanText) {
      nextParagraph = upsertDeliveryPolicyInParagraph(nextParagraph, {
        tiers: [],
        freeMinWeightKg: null,
        freeMinAmount: null
      });
    }
    store.settings.knowledgeParagraph = nextParagraph.slice(0, 1e4);
    store.settings.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    conversationMemory.clear();
    saveStore();
    res.json({ ok: true, settings: store.settings, parsed });
  });
  app.post("/api/ai/apply-delivery-reply-templates", (req, res) => {
    const standardReply = typeof req.body?.standardReply === "string" ? req.body.standardReply.trim().slice(0, 700) : "";
    const freeProductReply = typeof req.body?.freeProductReply === "string" ? req.body.freeProductReply.trim().slice(0, 700) : "";
    const nextParagraph = upsertDeliveryReplyTemplates(store.settings.knowledgeParagraph || "", {
      standardReply,
      freeProductReply
    });
    store.settings.knowledgeParagraph = nextParagraph.slice(0, 8e3);
    store.settings.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    conversationMemory.clear();
    saveStore();
    res.json({ ok: true, settings: store.settings });
  });
  app.post("/api/ai/apply-advanced-options", (req, res) => {
    const b = req.body ?? {};
    const nextParagraph = upsertAdvancedAutomationOptions(store.settings.knowledgeParagraph || "", {
      discountEscalationEnabled: b.discountEscalationEnabled !== void 0 ? Boolean(b.discountEscalationEnabled) : void 0,
      discountReplyText: typeof b.discountReplyText === "string" ? b.discountReplyText : void 0,
      wholesaleReplyText: typeof b.wholesaleReplyText === "string" ? b.wholesaleReplyText : void 0,
      humanTakeoverPauseMinutes: b.humanTakeoverPauseMinutes !== void 0 ? b.humanTakeoverPauseMinutes : void 0,
      autoUpdateCustomerNameFromChat: b.autoUpdateCustomerNameFromChat !== void 0 ? Boolean(b.autoUpdateCustomerNameFromChat) : void 0,
      moqRuleEnabled: b.moqRuleEnabled !== void 0 ? Boolean(b.moqRuleEnabled) : void 0,
      moqDefaultMinKg: b.moqDefaultMinKg !== void 0 ? Number(b.moqDefaultMinKg) : void 0,
      moqMixedThresholdKg: b.moqMixedThresholdKg !== void 0 ? Number(b.moqMixedThresholdKg) : void 0,
      moqFreeAfterItemCount: b.moqFreeAfterItemCount !== void 0 ? Number(b.moqFreeAfterItemCount) : void 0
    });
    store.settings.knowledgeParagraph = nextParagraph.slice(0, 8e3);
    store.settings.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    conversationMemory.clear();
    saveStore();
    const options = parseAdvancedAutomationOptions(store.settings.knowledgeParagraph);
    res.json({ ok: true, settings: store.settings, options });
  });
  app.get("/api/wholesale", (_req, res) => {
    res.json(normalizeWholesaleConfig(store.wholesaleConfig));
  });
  app.put("/api/wholesale", (req, res) => {
    const normalized = normalizeWholesaleConfig(req.body);
    normalized.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    store.wholesaleConfig = normalized;
    conversationMemory.clear();
    saveStore();
    res.json({ ok: true, wholesaleConfig: store.wholesaleConfig });
  });
  app.get("/api/finance", (_req, res) => {
    res.json(normalizeProfitLossConfig(store.financeConfig));
  });
  app.put("/api/finance", (req, res) => {
    const normalized = normalizeProfitLossConfig(req.body);
    normalized.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    store.financeConfig = normalized;
    saveStore();
    res.json({ ok: true, financeConfig: store.financeConfig });
  });
  app.get("/api/inventory", (_req, res) => {
    res.json(normalizeInventoryConfig(store.inventoryConfig));
  });
  app.post("/api/inventory/suppliers", (req, res) => {
    const b = req.body ?? {};
    const name = String(b.name || "").trim().slice(0, 100);
    if (!name) {
      res.status(400).json({ error: "\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const existingId = String(b.id || "").trim();
    const existingIdx = existingId ? inv.suppliers.findIndex((s) => s.id === existingId) : -1;
    const phone = String(b.phone || "").trim().slice(0, 30);
    const address = String(b.address || "").trim().slice(0, 200);
    const note = String(b.note || "").trim().slice(0, 250);
    if (existingIdx >= 0) {
      inv.suppliers[existingIdx] = {
        ...inv.suppliers[existingIdx],
        name,
        phone,
        address,
        note
      };
    } else {
      inv.suppliers.unshift({
        id: `sup-${crypto2.randomUUID().slice(0, 8)}`,
        name,
        phone,
        address,
        note,
        createdAt: nowIso
      });
      inv.suppliers = inv.suppliers.slice(0, MAX_INVENTORY_SUPPLIERS);
    }
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.delete("/api/inventory/suppliers/:id", (req, res) => {
    const targetId = String(req.params.id || "").trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    inv.suppliers = inv.suppliers.filter((s) => s.id !== targetId);
    inv.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.post("/api/inventory/purchases", (req, res) => {
    const b = req.body ?? {};
    const productId = String(b.productId || "").trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const quantity = Math.max(0, roundQty(b.quantity, 0));
    const unitCost = roundMoney(b.unitCost, 0);
    if (quantity <= 0) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 (\u0995\u09C7\u099C\u09BF/\u09B2\u09BF\u099F\u09BE\u09B0/\u09AA\u09BF\u09B8) \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const dateStr = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim()) ? b.date.trim() : getDhakaDateStr(nowIso);
    const supplierId = String(b.supplierId || "").trim();
    const supplier = supplierId ? inv.suppliers.find((s) => s.id === supplierId) : void 0;
    const unit = sanitizeInventoryUnit(b.unit);
    const totalCost = roundMoney(quantity * unitCost, 0);
    const rawMode = String(b.paymentStatus || "paid");
    let paidAmount = totalCost;
    if (rawMode === "due") paidAmount = 0;
    else if (rawMode === "partial") paidAmount = Math.min(totalCost, roundMoney(b.paidAmount, 0));
    const dueAmount = Math.max(0, roundMoney(totalCost - paidAmount, 0));
    const paymentStatus = totalCost <= 0 || paidAmount >= totalCost ? "paid" : paidAmount <= 0 ? "due" : "partial";
    const state = getOrCreateItemState(inv, product);
    const oldStock = state.currentStock;
    const oldCost = state.avgCostPrice;
    const newStock = roundQty(oldStock + quantity, 0);
    if (unitCost > 0) {
      state.avgCostPrice = oldStock > 0 && oldCost > 0 ? roundMoney((oldStock * oldCost + quantity * unitCost) / newStock, 0) : unitCost;
    }
    state.currentStock = newStock;
    state.unit = unit;
    state.updatedAt = nowIso;
    const purchaseId = `pur-${crypto2.randomUUID().slice(0, 8)}`;
    inv.purchases.unshift({
      id: purchaseId,
      createdAt: nowIso,
      date: dateStr,
      supplierId: supplier ? supplier.id : "",
      supplierName: supplier ? supplier.name : String(b.supplierName || "\u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0995\u09C7\u09A8\u09BE").trim().slice(0, 100),
      productId: product.id,
      productName: product.name,
      quantity,
      unit,
      unitCost,
      totalCost,
      paidAmount,
      dueAmount,
      paymentStatus,
      note: String(b.note || "").trim().slice(0, 250)
    });
    inv.purchases = inv.purchases.slice(0, MAX_INVENTORY_PURCHASES);
    inv.movements.unshift({
      id: `mv-${crypto2.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      type: "purchase",
      productId: product.id,
      productName: product.name,
      qtyDelta: quantity,
      qtyAbs: quantity,
      unit,
      unitPrice: unitCost,
      totalValue: totalCost,
      note: supplier ? `\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0: ${supplier.name}` : "\u09B8\u09CD\u099F\u0995 \u0995\u09C7\u09A8\u09BE"
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });
  app.delete("/api/inventory/purchases/:id", (req, res) => {
    const targetId = String(req.params.id || "").trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const found = inv.purchases.find((p) => p.id === targetId);
    if (!found) {
      res.status(404).json({ error: "\u0995\u09CD\u09B0\u09AF\u09BC \u098F\u09A8\u09CD\u099F\u09CD\u09B0\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const state = inv.itemStates.find((it) => it.productId === found.productId);
    if (state) {
      state.currentStock = Math.max(0, roundQty(state.currentStock - found.quantity, 0));
      state.updatedAt = nowIso;
    }
    inv.purchases = inv.purchases.filter((p) => p.id !== targetId);
    inv.movements.unshift({
      id: `adj-${crypto2.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: getDhakaDateStr(nowIso),
      type: "manual_adjust",
      productId: found.productId,
      productName: found.productName,
      qtyDelta: -found.quantity,
      qtyAbs: found.quantity,
      unit: found.unit,
      note: "\u0995\u09CD\u09B0\u09AF\u09BC \u098F\u09A8\u09CD\u099F\u09CD\u09B0\u09BF \u09AC\u09BE\u09A4\u09BF\u09B2 \u0995\u09B0\u09C7 \u09B8\u09CD\u099F\u0995 \u09B8\u09AE\u09A8\u09CD\u09AC\u09AF\u09BC"
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.post("/api/inventory/payments", (req, res) => {
    const b = req.body ?? {};
    const supplierId = String(b.supplierId || "").trim();
    const amount = roundMoney(b.amount, 0);
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const supplier = inv.suppliers.find((s) => s.id === supplierId);
    if (!supplier || amount <= 0) {
      res.status(400).json({ error: "\u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u098F\u09AC\u0982 \u09B8\u09A0\u09BF\u0995 \u099F\u09BE\u0995\u09BE\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const dateStr = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim()) ? b.date.trim() : getDhakaDateStr(nowIso);
    const method = b.method === "bkash" || b.method === "nagad" || b.method === "bank" ? b.method : "cash";
    inv.payments.unshift({
      id: `pay-${crypto2.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      supplierId: supplier.id,
      supplierName: supplier.name,
      amount,
      method,
      note: String(b.note || "").trim().slice(0, 250)
    });
    inv.payments = inv.payments.slice(0, MAX_INVENTORY_PAYMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });
  app.delete("/api/inventory/payments/:id", (req, res) => {
    const targetId = String(req.params.id || "").trim();
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    inv.payments = inv.payments.filter((p) => p.id !== targetId);
    inv.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.post("/api/inventory/returns", (req, res) => {
    const b = req.body ?? {};
    const productId = String(b.productId || "").trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const quantity = Math.max(0, roundQty(b.quantity, 0));
    if (quantity <= 0) {
      res.status(400).json({ error: "\u09B0\u09BF\u099F\u09BE\u09B0\u09CD\u09A8\u09C7\u09B0 \u09B8\u09A0\u09BF\u0995 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const condition = b.condition === "damaged" ? "damaged" : "good";
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const dateStr = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim()) ? b.date.trim() : getDhakaDateStr(nowIso);
    const state = getOrCreateItemState(inv, product);
    const unit = b.unit ? sanitizeInventoryUnit(b.unit) : state.unit;
    const orderId = String(b.orderId || "").trim();
    const order = orderId ? store.orders.find((o) => o.id === orderId) : void 0;
    const orderCode = order?.orderCode || String(b.orderCode || "").trim().slice(0, 40);
    if (condition === "good") {
      state.currentStock = roundQty(state.currentStock + quantity, 0);
      state.updatedAt = nowIso;
    }
    inv.returns.unshift({
      id: `ret-${crypto2.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      orderId: order?.id || orderId || void 0,
      orderCode: orderCode || void 0,
      productId: product.id,
      productName: product.name,
      quantity,
      unit,
      condition,
      restocked: condition === "good",
      note: String(b.note || "").trim().slice(0, 250)
    });
    inv.returns = inv.returns.slice(0, MAX_INVENTORY_RETURNS);
    inv.movements.unshift({
      id: `rmv-${crypto2.randomUUID().slice(0, 8)}`,
      createdAt: nowIso,
      date: dateStr,
      type: condition === "good" ? "return_good" : "return_damaged",
      productId: product.id,
      productName: product.name,
      qtyDelta: condition === "good" ? quantity : 0,
      qtyAbs: quantity,
      unit,
      orderId: order?.id || orderId || void 0,
      orderCode: orderCode || void 0,
      note: condition === "good" ? `\u09B0\u09BF\u099F\u09BE\u09B0\u09CD\u09A8 \u09AF\u09BE\u099A\u09BE\u0987: \u09A0\u09BF\u0995 \u0986\u099B\u09C7 (\u09B8\u09CD\u099F\u0995\u09C7 \u09AF\u09C1\u0995\u09CD\u09A4)${orderCode ? ` \u2014 ${orderCode}` : ""}` : `\u09B0\u09BF\u099F\u09BE\u09B0\u09CD\u09A8 \u09AF\u09BE\u099A\u09BE\u0987: \u09A8\u09B7\u09CD\u099F (\u09B8\u09CD\u099F\u0995\u09C7 \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF)${orderCode ? ` \u2014 ${orderCode}` : ""}`
    });
    inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.status(201).json({ ok: true, inventoryConfig: inv });
  });
  app.put("/api/inventory/items/:productId", (req, res) => {
    const productId = String(req.params.productId || "").trim();
    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: "\u09AA\u09A3\u09CD\u09AF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const b = req.body ?? {};
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const state = getOrCreateItemState(inv, product);
    if (b.unit !== void 0) {
      state.unit = sanitizeInventoryUnit(b.unit);
    }
    if (b.lowStockThreshold !== void 0) {
      state.lowStockThreshold = Math.max(0, roundQty(b.lowStockThreshold, 0));
    }
    if (b.avgCostPrice !== void 0) {
      state.avgCostPrice = roundMoney(b.avgCostPrice, 0);
    }
    if (b.stockMode !== void 0) {
      state.stockMode = sanitizeStockMode(b.stockMode);
    }
    if (b.markedOutOfStock !== void 0) {
      state.markedOutOfStock = Boolean(b.markedOutOfStock);
    }
    if (b.currentStock !== void 0) {
      const nextStock = Math.max(0, roundQty(b.currentStock, state.currentStock));
      const diff = roundQty(nextStock - state.currentStock, 0);
      if (diff !== 0) {
        state.currentStock = nextStock;
        inv.movements.unshift({
          id: `adj-${crypto2.randomUUID().slice(0, 8)}`,
          createdAt: nowIso,
          date: getDhakaDateStr(nowIso),
          type: "manual_adjust",
          productId: product.id,
          productName: product.name,
          qtyDelta: diff,
          qtyAbs: Math.abs(diff),
          unit: state.unit,
          note: String(b.note || "\u09B9\u09BE\u09A4\u09C7 \u09B8\u09CD\u099F\u0995 \u09B8\u09AE\u09A8\u09CD\u09AC\u09AF\u09BC").trim().slice(0, 200)
        });
        inv.movements = inv.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
      }
    }
    state.updatedAt = nowIso;
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.post("/api/inventory/bulk-stock-mode", (req, res) => {
    const mode = sanitizeStockMode(req.body?.stockMode);
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    for (const product of store.products) {
      const state = getOrCreateItemState(inv, product);
      state.stockMode = mode;
      if (mode === "supplier" && req.body?.resetOutOfStock === true) {
        state.markedOutOfStock = false;
      }
      state.updatedAt = nowIso;
    }
    inv.updatedAt = nowIso;
    store.inventoryConfig = inv;
    saveStore();
    res.json({ ok: true, inventoryConfig: inv });
  });
  app.put("/api/inventory/order-purchases/:orderId", (req, res) => {
    const orderId = String(req.params.orderId || "").trim();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const b = req.body ?? {};
    const items = Array.isArray(b.items) ? b.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: "\u0985\u09A8\u09CD\u09A4\u09A4 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const paymentStatus = b.paymentStatus === "paid" || b.paymentStatus === "partial" ? b.paymentStatus : "due";
    const paymentMethod = b.paymentMethod === "bkash" || b.paymentMethod === "nagad" || b.paymentMethod === "bank" ? b.paymentMethod : "cash";
    const nextInv = upsertOrderPurchaseAtomic(
      store.inventoryConfig,
      {
        orderId,
        source: sanitizeSourcingSource(b.source),
        supplierId: typeof b.supplierId === "string" ? b.supplierId : "",
        supplierName: typeof b.supplierName === "string" ? b.supplierName : "",
        items: items.map((it) => ({
          productId: typeof it?.productId === "string" ? it.productId : null,
          productName: String(it?.productName || "\u09AA\u09A3\u09CD\u09AF"),
          quantity: Math.max(0, roundQty(it?.quantity, 0)),
          unit: sanitizeInventoryUnit(it?.unit),
          unitCost: roundMoney(it?.unitCost, 0)
        })),
        paymentStatus,
        paidAmount: b.paidAmount !== void 0 ? roundMoney(b.paidAmount, 0) : void 0,
        paymentMethod,
        returnDisposition: sanitizeReturnDisposition(b.returnDisposition),
        note: typeof b.note === "string" ? b.note : ""
      },
      order,
      store.products
    );
    store.inventoryConfig = nextInv;
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });
  app.post("/api/inventory/order-purchases/:orderId/mark-paid", (req, res) => {
    const orderId = String(req.params.orderId || "").trim();
    const order = store.orders.find((o) => o.id === orderId);
    const inv = normalizeInventoryConfig(store.inventoryConfig);
    const existing = (inv.orderPurchases || []).find((op) => op.orderId === orderId);
    if (!order || !existing) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09AA\u09CD\u09B2\u09BE\u09AF\u09BC\u09BE\u09B0 \u09B9\u09BF\u09B8\u09BE\u09AC \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const b = req.body ?? {};
    const status = b.paymentStatus === "due" || b.paymentStatus === "partial" ? b.paymentStatus : "paid";
    const paymentMethod = b.paymentMethod === "bkash" || b.paymentMethod === "nagad" || b.paymentMethod === "bank" ? b.paymentMethod : existing.paymentMethod || "cash";
    const nextInv = upsertOrderPurchaseAtomic(
      inv,
      {
        orderId,
        source: existing.source,
        supplierId: existing.supplierId,
        supplierName: existing.supplierName,
        items: existing.items.map((it) => ({
          productId: it.productId || null,
          productName: it.productName,
          quantity: it.quantity,
          unit: it.unit,
          unitCost: it.unitCost
        })),
        paymentStatus: status,
        paidAmount: status === "partial" ? roundMoney(b.paidAmount, existing.paidAmount) : void 0,
        paymentMethod,
        returnDisposition: existing.returnDisposition,
        note: typeof b.note === "string" ? b.note : existing.note
      },
      order,
      store.products
    );
    store.inventoryConfig = nextInv;
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });
  app.delete("/api/inventory/order-purchases/:orderId", (req, res) => {
    const orderId = String(req.params.orderId || "").trim();
    const nextInv = deleteOrderPurchaseAtomic(store.inventoryConfig, orderId, store.products);
    store.inventoryConfig = nextInv;
    saveStore();
    res.json({ ok: true, inventoryConfig: nextInv });
  });
  app.post("/api/ai/debug-moq", (req, res) => {
    const rawMsg = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 600) : "";
    if (!rawMsg) {
      res.status(400).json({ error: "\u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u098F\u0995\u099F\u09BF \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
      return;
    }
    const analysis = analyzeMoqInquiry(rawMsg, store.products, store.settings);
    const v = analysis.validation;
    const normalizedPhone = extractPhoneFromText(rawMsg);
    const deliveryPair = analysis.items.length > 0 ? computeDeliveryChargePair({
      items: analysis.items.map((it) => ({
        productId: it.product.id,
        productName: it.product.name,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unit: it.spec.unit,
        freeDelivery: it.spec.freeDelivery
      })),
      products: store.products,
      settings: store.settings
    }) : null;
    res.json({
      enabled: analysis.enabled,
      verdictCode: analysis.verdictCode,
      thresholdKg: analysis.thresholdKg,
      defaultMinKg: analysis.defaultMinKg,
      mixedFreeAfterItemCount: analysis.mixedFreeAfterItemCount,
      normalizedPhone,
      cleanedAddressPreview: normalizedPhone ? stripBdPhonesFromText(rawMsg).slice(0, 220) : "",
      items: analysis.items.map((it) => ({
        productId: it.product.id,
        productName: it.product.name,
        rawQtyText: it.rawQtyText,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        unitLabelBn: it.spec.unitLabelBn,
        lineTotal: it.lineTotal,
        meetsOwnMoq: it.meetsOwnMoq,
        moqLabel: it.spec.moqLabel,
        eligibleForMixedWeight: it.spec.eligibleForMixedWeight,
        pricingMode: it.spec.pricingMode,
        freeDelivery: it.spec.freeDelivery
      })),
      eligibleWeightKg: v?.eligibleWeightKg ?? 0,
      oilLiters: v?.oilLiters ?? 0,
      subtotal: v?.subtotal ?? 0,
      deliveryChargeInside: deliveryPair?.inside.charge ?? null,
      deliveryChargeOutside: deliveryPair?.outside.charge ?? null,
      deliveryIsFree: deliveryPair?.isFree ?? false,
      deliveryReasonLabel: deliveryPair?.reasonLabel ?? "",
      remainingKgForMixedRule: v?.remainingKgForMixedRule ?? analysis.thresholdKg,
      remainingItemsForFreeRule: v?.remainingItemsForFreeRule ?? 0,
      accepted: v?.accepted ?? null,
      reason: v?.reason ?? null,
      ambiguities: analysis.ambiguities.map((a) => ({
        groupLabel: a.groupLabel,
        options: a.options.map((o) => o.name)
      })),
      suggestedReply: analysis.suggestedReply
    });
  });
  app.post("/api/catalog/apply-fony-bazar", (_req, res) => {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const presetIds = new Set(FONY_BAZAR_PRODUCTS.map((p) => p.id));
    store.products = FONY_BAZAR_PRODUCTS.map((p) => ({ ...p }));
    store.deletedProductIds = (store.deletedProductIds || []).filter((id) => !presetIds.has(id));
    store.settings = {
      ...store.settings,
      shopName: FONY_BAZAR_BRAND.shopName,
      orderPhone: FONY_BAZAR_BRAND.orderPhone,
      knowledgeParagraph: FONY_BAZAR_KNOWLEDGE_PARAGRAPH,
      updatedAt: nowIso
    };
    saveStore();
    res.json({
      ok: true,
      products: store.products,
      settings: store.settings,
      count: store.products.length
    });
  });
  async function handleParseKnowledge(req, res) {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!rawText || rawText.length < 10) {
      res.status(400).json({ error: "\u0995\u09AE\u09AA\u0995\u09CD\u09B7\u09C7 \u09E7\u09E6 \u0985\u0995\u09CD\u09B7\u09B0\u09C7\u09B0 \u098F\u0995\u099F\u09BF \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
      return;
    }
    try {
      const interaction = await getAiClient().interactions.create({
        model: "gemini-3.5-flash-lite",
        input: rawText.slice(0, 6e3),
        system_instruction: `\u0986\u09AA\u09A8\u09BF \u098F\u0995\u099F\u09BF \u09AC\u09BE\u0982\u09B2\u09BE \u0987-\u0995\u09AE\u09BE\u09B0\u09CD\u09B8 \u09B8\u09C7\u099F\u0986\u09AA \u0985\u09CD\u09AF\u09BE\u09B8\u09BF\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u09A8\u09CD\u099F\u0964 \u09A6\u09CB\u0995\u09BE\u09A8\u09A6\u09BE\u09B0 \u09A4\u09BE\u09B0 \u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09AA\u09A3\u09CD\u09AF, \u09A6\u09BE\u09AE, \u09B8\u09CD\u099F\u0995, \u09B8\u09BE\u0987\u099C/\u0995\u09BE\u09B2\u09BE\u09B0, \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C, \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u098F\u09AC\u0982 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0986\u099A\u09B0\u09A3\u09C7\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE \u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u0986\u0995\u09BE\u09B0\u09C7 \u09B2\u09BF\u0996\u09C7 \u09A6\u09BF\u09AF\u09BC\u09C7\u099B\u09C7\u09A8\u0964 \u098F\u0997\u09C1\u09B2\u09CB \u09A5\u09C7\u0995\u09C7 \u09A8\u09BF\u0996\u09C1\u0981\u09A4 JSON \u09A1\u09BE\u099F\u09BE \u09AC\u09C7\u09B0 \u0995\u09B0\u09C1\u09A8\u0964 \u09AF\u09C7\u09B8\u09AC \u09A4\u09A5\u09CD\u09AF \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB\u09C7 \u09A8\u09C7\u0987 \u09B8\u09C7\u0997\u09C1\u09B2\u09CB null \u09B0\u09BE\u0996\u09C1\u09A8; \u09A8\u09BF\u099C\u09C7 \u09A5\u09C7\u0995\u09C7 \u09A6\u09BE\u09AE \u09AC\u09BE\u09A8\u09BE\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964`,
        generation_config: { thinking_level: "minimal" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              products: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    price: { type: "number" },
                    stock: { type: ["number", "null"] },
                    category: { type: ["string", "null"] },
                    variants: { type: ["string", "null"] },
                    shortDescription: { type: ["string", "null"] }
                  },
                  required: ["name", "price"]
                }
              },
              shopName: { type: ["string", "null"] },
              deliveryInsideDhaka: { type: ["number", "null"] },
              deliveryOutsideDhaka: { type: ["number", "null"] },
              deliveryTime: { type: ["string", "null"] },
              paymentMethods: { type: ["string", "null"] },
              orderPhone: { type: ["string", "null"] },
              behaviorInstruction: { type: ["string", "null"] }
            },
            required: ["products"]
          }
        }
      });
      const parsedText = interaction.output_text?.trim();
      if (!parsedText) {
        res.status(502).json({ error: "AI \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB\u099F\u09BF \u09AC\u09BF\u09B6\u09CD\u09B2\u09C7\u09B7\u09A3 \u0995\u09B0\u09A4\u09C7 \u09AA\u09BE\u09B0\u09C7\u09A8\u09BF\u0964" });
        return;
      }
      const parsed = JSON.parse(parsedText);
      let addedCount = 0;
      let updatedCount = 0;
      for (const item of parsed.products || []) {
        const name = String(item.name || "").trim();
        const price = Math.max(0, Math.round(Number(item.price) || 0));
        if (!name || price <= 0) continue;
        const stockVal = item.stock !== null && item.stock !== void 0 && !Number.isNaN(Number(item.stock)) ? Math.max(0, Math.round(Number(item.stock))) : 20;
        const existingIdx = store.products.findIndex(
          (p) => p.name.trim().toLowerCase() === name.toLowerCase()
        );
        if (existingIdx >= 0) {
          const prev = store.products[existingIdx];
          store.products[existingIdx] = {
            ...prev,
            price,
            stock: item.stock !== null && item.stock !== void 0 ? stockVal : prev.stock,
            inStock: stockVal > 0,
            category: item.category ? item.category.trim().slice(0, 60) : prev.category,
            variants: item.variants ? item.variants.trim().slice(0, 200) : prev.variants,
            shortDescription: item.shortDescription ? item.shortDescription.trim().slice(0, 500) : prev.shortDescription
          };
          updatedCount++;
        } else {
          store.products.unshift({
            id: `prod-${crypto2.randomUUID().slice(0, 8)}`,
            name: name.slice(0, 120),
            sku: `SKU-${Math.floor(1e3 + Math.random() * 9e3)}`,
            category: (item.category || "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3").trim().slice(0, 60),
            price,
            stock: stockVal,
            inStock: stockVal > 0,
            variants: (item.variants || "").trim().slice(0, 200),
            shortDescription: (item.shortDescription || "").trim().slice(0, 500)
          });
          addedCount++;
        }
      }
      store.settings = {
        ...store.settings,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        shopName: typeof parsed.shopName === "string" && parsed.shopName.trim() ? parsed.shopName.trim().slice(0, 80) : store.settings.shopName,
        deliveryInsideDhaka: typeof parsed.deliveryInsideDhaka === "number" && !Number.isNaN(parsed.deliveryInsideDhaka) ? Math.max(0, Math.round(parsed.deliveryInsideDhaka)) : store.settings.deliveryInsideDhaka,
        deliveryOutsideDhaka: typeof parsed.deliveryOutsideDhaka === "number" && !Number.isNaN(parsed.deliveryOutsideDhaka) ? Math.max(0, Math.round(parsed.deliveryOutsideDhaka)) : store.settings.deliveryOutsideDhaka,
        deliveryTime: typeof parsed.deliveryTime === "string" && parsed.deliveryTime.trim() ? parsed.deliveryTime.trim().slice(0, 140) : store.settings.deliveryTime,
        paymentMethods: typeof parsed.paymentMethods === "string" && parsed.paymentMethods.trim() ? parsed.paymentMethods.trim().slice(0, 160) : store.settings.paymentMethods,
        orderPhone: typeof parsed.orderPhone === "string" && parsed.orderPhone.trim() ? parsed.orderPhone.trim().slice(0, 40) : store.settings.orderPhone,
        fallbackInstruction: typeof parsed.behaviorInstruction === "string" && parsed.behaviorInstruction.trim() ? parsed.behaviorInstruction.trim().slice(0, 600) : store.settings.fallbackInstruction,
        knowledgeParagraph: rawText.slice(0, 6e3)
      };
      saveStore();
      res.json({
        addedCount,
        updatedCount,
        products: store.products,
        settings: store.settings
      });
    } catch (err) {
      console.error("Parse knowledge error:", err);
      const { status, message: errMsg } = formatGeminiError(err);
      res.status(status).json({ error: errMsg });
    }
  }
  app.post("/api/ai/parse-knowledge", handleParseKnowledge);
  const VALID_ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"];
  function handleListOrders(_req, res) {
    res.json({
      orders: store.orders,
      summary: computeOrderSummary(store.orders),
      deliveryInsideDhaka: store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: store.settings.deliveryOutsideDhaka
    });
  }
  function sanitizeOrderItems(raw) {
    if (!Array.isArray(raw)) return void 0;
    const cleaned = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry;
      const productId = typeof obj.productId === "string" && obj.productId.trim() ? obj.productId.trim() : null;
      const catalogMatch = productId ? store.products.find((p) => p.id === productId) : void 0;
      const productName = String(obj.productName || catalogMatch?.name || "").trim().slice(0, 120);
      if (!productName) continue;
      const rawQty = Number(obj.quantity);
      const quantity = Math.max(0.05, Math.min(999, Number((Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1).toFixed(2))));
      const unitPriceRaw = obj.unitPrice !== void 0 ? Number(obj.unitPrice) : catalogMatch?.price ?? 0;
      const unitPrice = Math.max(0, Math.round(Number.isNaN(unitPriceRaw) ? catalogMatch?.price ?? 0 : unitPriceRaw));
      cleaned.push({ productId, productName, quantity, unitPrice });
    }
    return cleaned.length > 0 ? cleaned : void 0;
  }
  function handleCreateOrder(req, res) {
    const b = req.body ?? {};
    const customerName = String(b.customerName || "").trim();
    const phone = String(b.phone || "").trim();
    const address = String(b.address || "").trim();
    const productName = String(b.productName || "").trim();
    if (!customerName && !phone) {
      res.status(400).json({ error: "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE \u09AC\u09BE \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const items = sanitizeOrderItems(b.items);
    const product = b.productId ? store.products.find((p) => p.id === b.productId) ?? null : productName ? store.products.find((p) => p.name.toLowerCase().includes(productName.toLowerCase())) ?? null : null;
    const deliveryChargeOverride = b.deliveryCharge !== void 0 && b.deliveryCharge !== null && b.deliveryCharge !== "" && Number.isFinite(Number(b.deliveryCharge)) && Number(b.deliveryCharge) >= 0 ? Math.round(Number(b.deliveryCharge)) : void 0;
    const discountValue = b.discount !== void 0 && b.discount !== null && b.discount !== "" && Number.isFinite(Number(b.discount)) && Number(b.discount) >= 0 ? Math.round(Number(b.discount)) : void 0;
    const deliveryArea = b.deliveryArea === "inside_dhaka" ? "inside_dhaka" : "outside_dhaka";
    const resolvedItems = items && items.length > 0 ? items : [
      {
        productId: product ? product.id : null,
        productName: productName || product?.name || "\u09AA\u09A3\u09CD\u09AF",
        quantity: Math.max(0.05, Number(b.quantity || 1)),
        unitPrice: product ? product.price : 0
      }
    ];
    const existingPending = findRecentPendingOrderForConsolidation(store.orders, {
      phone,
      senderName: customerName || phone,
      customerMessage: String(b.notes || ""),
      matchByNameWhenNoPhone: true
    });
    if (existingPending) {
      const merged = consolidateIntoRecentPendingOrder(existingPending, {
        customerName: customerName || existingPending.customerName,
        phone: phone || existingPending.phone,
        address: address || existingPending.address,
        deliveryArea,
        deliveryChargeOverride,
        discountOverride: discountValue,
        items: resolvedItems,
        customerMessage: String(b.notes || `${resolvedItems.map((i) => i.productName).join(", ")}`),
        notes: String(b.notes || ""),
        mergeMode: "append"
      });
      res.status(200).json({ ...merged, mergedIntoExisting: true });
      return;
    }
    const order = createOrderRecord({
      platform: b.platform === "messenger" ? "messenger" : "whatsapp",
      source: "manual",
      senderName: customerName || phone,
      customerName: customerName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0",
      phone,
      address,
      product,
      productName: productName || product?.name || "\u09AA\u09A3\u09CD\u09AF",
      quantity: Number(b.quantity || 1),
      items,
      deliveryArea,
      deliveryChargeOverride,
      discount: discountValue ?? 0,
      customerProblem: String(b.customerProblem || ""),
      notes: String(b.notes || "")
    });
    res.status(201).json(order);
  }
  function handleUpdateOrder(req, res) {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const existing = store.orders[idx];
    const b = req.body ?? {};
    const status = VALID_ORDER_STATUSES.includes(b.status) ? b.status : existing.status;
    const nextAddress = typeof b.address === "string" ? b.address.trim().slice(0, 260) : existing.address;
    const nextArea = b.deliveryArea === "inside_dhaka" || b.deliveryArea === "outside_dhaka" ? b.deliveryArea : existing.deliveryArea || inferDeliveryArea(nextAddress);
    const nextItems = sanitizeOrderItems(b.items);
    let productId = existing.productId;
    let productName = typeof b.productName === "string" && b.productName.trim() ? b.productName.trim().slice(0, 120) : existing.productName;
    let qty = b.quantity !== void 0 ? Math.max(0.05, Math.min(999, Number((Number(b.quantity) || existing.quantity).toFixed(2)))) : existing.quantity;
    let unitPrice = b.unitPrice !== void 0 ? Math.max(0, Math.round(Number(b.unitPrice) || 0)) : existing.unitPrice;
    let itemsToSave = existing.items;
    let deliveryCharge = b.deliveryCharge !== void 0 ? Math.max(0, Math.round(Number(b.deliveryCharge) || 0)) : existing.deliveryCharge;
    let discount = b.discount !== void 0 && b.discount !== null && b.discount !== "" ? Math.max(0, Math.round(Number(b.discount) || 0)) : Math.max(0, Math.round(Number(existing.discount) || 0));
    let totalAmount = existing.totalAmount;
    if (nextItems) {
      itemsToSave = nextItems;
      const summary = summarizeOrderItems(nextItems);
      productId = summary.productId;
      productName = summary.productName;
      qty = summary.quantity;
      unitPrice = summary.unitPrice;
      if (b.deliveryCharge === void 0 && (b.deliveryArea !== void 0 || summary.subtotal > 0)) {
        deliveryCharge = computeDeliveryCharge({
          items: nextItems,
          products: store.products,
          deliveryArea: nextArea,
          settings: store.settings
        }).charge;
      }
      discount = Math.min(summary.subtotal + deliveryCharge, discount);
      totalAmount = Math.max(0, summary.subtotal + deliveryCharge - discount);
    } else if (b.quantity !== void 0 || b.unitPrice !== void 0 || b.deliveryCharge !== void 0 || b.deliveryArea !== void 0 || b.discount !== void 0) {
      const singleItems = [
        {
          productId,
          productName,
          quantity: qty,
          unitPrice
        }
      ];
      if (b.deliveryCharge === void 0 && b.deliveryArea !== void 0 && unitPrice > 0) {
        deliveryCharge = computeDeliveryCharge({
          items: singleItems,
          products: store.products,
          deliveryArea: nextArea,
          settings: store.settings
        }).charge;
      }
      const sub = unitPrice > 0 ? unitPrice * qty : 0;
      discount = Math.min(sub + deliveryCharge, discount);
      totalAmount = Math.max(0, sub + deliveryCharge - discount);
      itemsToSave = singleItems;
    }
    const updated = {
      ...existing,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      status,
      customerName: typeof b.customerName === "string" && b.customerName.trim() ? b.customerName.trim().slice(0, 80) : existing.customerName,
      phone: typeof b.phone === "string" ? normalizePhoneField(b.phone) : existing.phone,
      address: nextAddress,
      productId,
      productName,
      quantity: qty,
      unitPrice,
      items: itemsToSave,
      deliveryArea: nextArea,
      deliveryCharge,
      discount,
      totalAmount,
      courierName: typeof b.courierName === "string" ? b.courierName.trim().slice(0, 80) : existing.courierName || "",
      trackingCode: typeof b.trackingCode === "string" ? b.trackingCode.trim().slice(0, 80) : existing.trackingCode || "",
      consignmentId: typeof b.consignmentId === "string" ? b.consignmentId.trim().slice(0, 80) : existing.consignmentId || "",
      courierStatus: typeof b.courierStatus === "string" ? b.courierStatus.trim().slice(0, 140) : existing.courierStatus || "",
      customerProblem: typeof b.customerProblem === "string" ? b.customerProblem.trim().slice(0, 500) : existing.customerProblem || "",
      cancelRequested: b.cancelRequested !== void 0 ? Boolean(b.cancelRequested) : status === "cancelled" ? false : Boolean(existing.cancelRequested),
      cancelReason: typeof b.cancelReason === "string" ? b.cancelReason.trim().slice(0, 300) : b.cancelRequested === false || status === "cancelled" ? "" : existing.cancelReason || "",
      modificationNote: typeof b.modificationNote === "string" ? b.modificationNote.trim().slice(0, 300) : existing.modificationNote || "",
      notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 300) : existing.notes
    };
    store.orders[idx] = updated;
    if (existing.status !== "cancelled" && updated.status === "cancelled") {
      const restored = restoreCancelledOrder(store.inventoryConfig, updated, store.products);
      if (restored.changed) store.inventoryConfig = restored.config;
    } else if (existing.status === "cancelled" && updated.status !== "cancelled") {
      const deducted = applyOrderDeduction(store.inventoryConfig, updated, store.products);
      if (deducted.changed) store.inventoryConfig = deducted.config;
    }
    saveStore();
    res.json(updated);
  }
  function handleDeleteOrder(req, res) {
    const targetId = String(req.params.id || "").trim();
    const before = store.orders.length;
    store.orders = store.orders.filter((o) => o.id !== targetId);
    if (store.orders.length === before) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    store.deletedOrderIds = Array.from(
      /* @__PURE__ */ new Set([...store.deletedOrderIds || [], targetId])
    ).slice(-500);
    saveStore();
    res.json({ ok: true });
  }
  app.get("/api/orders", handleListOrders);
  app.post("/api/orders", handleCreateOrder);
  app.post("/api/orders/parse-paragraph", async (req, res) => {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 3e3) : "";
    if (rawText.length < 4) {
      res.status(400).json({ error: "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF\u09B8\u09B9 \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u09B2\u09BF\u0996\u09C1\u09A8 \u09AC\u09BE \u09AA\u09C7\u09B8\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const extractLabeled = (patterns) => {
      for (const re of patterns) {
        const m = rawText.match(re);
        if (m?.[1]?.trim()) return m[1].trim();
      }
      return "";
    };
    const asciiText = bnDigitsToAscii(rawText);
    let customerName = cleanParsedCustomerName(
      extractLabeled([
        /(?:^|[\n,;])[\s•\-*]*?(?:কাস্টমার(?:ের)?\s*নাম|নাম|name)\s*[:\-–=]?\s+([^\n,;|।]+)/i,
        /(?:নাম|name|কাস্টমার)\s*[:\-–=]\s*([^\n,;|।]+)/i
      ])
    );
    let phone = extractPhoneFromText(rawText) || "";
    let address = cleanParsedAddress(
      extractLabeled([
        /(?:^|[\n,;\s])[\s•\-*]*?(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address|লোকেশন|location)\s*[:\-–=]?\s+([^\n।]+)/i,
        /(?:ঠিকানা|address|ডেলিভারি\s*ঠিকানা|লোকেশন|location)\s*[:\-–=]\s*([^\n।]+)/i
      ])
    );
    let notes = extractLabeled([
      /(?:^|[\n,;])[\s•\-*]*?(?:বিশেষ\s*নোট|নোট|note|সমস্যা|মন্তব্য)\s*[:\-–=]\s*([^\n]+)/i
    ]);
    let customDeliveryCharge = null;
    const deliveryMatch = asciiText.match(
      /(?:ডেলিভারি(?:\s*চার্জ)?|delivery(?:\s*charge)?)\s*[:\-–=]?\s*(?:৳|tk\.?\s*)?(\d{1,4})/i
    );
    if (deliveryMatch?.[1]) {
      const dc = Number(deliveryMatch[1]);
      if (Number.isFinite(dc) && dc >= 0 && dc <= 5e3) customDeliveryCharge = Math.round(dc);
    }
    let discountAmount = 0;
    const discountMatch = asciiText.match(
      /(?:ডিসকাউন্ট|ছাড়|ছার|discount|ডিসকাউন্ড)\s*[:\-–=]?\s*(?:৳|tk\.?\s*)?(\d{1,5})/i
    );
    if (discountMatch?.[1]) {
      const d = Number(discountMatch[1]);
      if (Number.isFinite(d) && d > 0 && d <= 1e5) discountAmount = Math.round(d);
    }
    const advMoq = getAdvancedOptionsFromSettings(store.settings);
    const parsedLocalItems = extractOrderItemsFromText(rawText, store.products, advMoq.moqDefaultMinKg);
    let items = parsedLocalItems.map((it) => ({
      productId: it.product.id,
      productName: it.product.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice
    }));
    let usedAi = false;
    const needsAi = Boolean(process.env.GEMINI_API_KEY?.trim()) && (!customerName || !address || items.length === 0 || !phone);
    if (needsAi) {
      try {
        const catalogShort = store.products.slice(0, 60).map((p) => {
          const spec = parseProductMoqSpec(p);
          const varStr = spec.variations.length > 0 ? ` | \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F: ${spec.variations.map((v) => `${v.label}=\u09F3${v.price || spec.unitPrice}`).join(", ")}` : "";
          return `- id:${p.id} | ${p.name} | \u09F3${spec.unitPrice}/${spec.unitLabelBn}${varStr}`;
        }).join("\n");
        const aiRes = await getAiClient().interactions.create({
          model: "gemini-3.5-flash-lite",
          input: `\u09A8\u09BF\u099A\u09C7\u09B0 \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u09A5\u09C7\u0995\u09C7 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF \u09A8\u09BF\u09B0\u09CD\u09AD\u09C1\u09B2\u09AD\u09BE\u09AC\u09C7 \u09AC\u09C7\u09B0 \u0995\u09B0\u09C1\u09A8:

${rawText}`,
          system_instruction: `\u0986\u09AA\u09A8\u09BF \u098F\u0995\u099C\u09A8 \u09A8\u09BF\u09B0\u09CD\u09AD\u09C1\u09B2 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A1\u09C7\u099F\u09BE \u098F\u0995\u09CD\u09B8\u099F\u09CD\u09B0\u09BE\u0995\u09CD\u099F\u09B0\u0964 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997 \u09A5\u09C7\u0995\u09C7 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AE\u09CD\u09AF\u09BE\u099A \u0995\u09B0\u09C1\u09A8 \u098F\u09AC\u0982 \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC JSON \u09A6\u09BF\u09A8:
${catalogShort}

\u09A8\u09BF\u09AF\u09BC\u09AE:
- \u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u0987\u0982\u09B0\u09C7\u099C\u09BF 11 \u09A1\u09BF\u099C\u09BF\u099F (01XXXXXXXXX) \u09A6\u09BF\u09A8\u0964
- \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AE\u09BF\u09B2\u09B2\u09C7 \u09B8\u09A0\u09BF\u0995 productId \u098F\u09AC\u0982 \u09AA\u09CD\u09B0\u09A4\u09BF \u0987\u0989\u09A8\u09BF\u099F\u09C7\u09B0 (\u0995\u09C7\u099C\u09BF/\u09B2\u09BF\u099F\u09BE\u09B0/\u09AA\u09BF\u09B8) \u09A6\u09BE\u09AE unitPrice \u09A6\u09BF\u09A8 (\u0995\u09CB\u09A8\u09CB \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AD\u09C7\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09AA\u09CD\u09AF\u09BE\u0995 \u09A6\u09BE\u09AE \u09A5\u09BE\u0995\u09B2\u09C7 \u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C \u09A6\u09BE\u09AE \xF7 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3 \u09A6\u09BF\u09A8)\u0964
- \u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB\u09C7 \u0995\u09CB\u09A8\u09CB \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09B2\u09C7\u0996\u09BE \u09A5\u09BE\u0995\u09B2\u09C7 customDeliveryCharge \u09A6\u09BF\u09A8, \u09A8\u09BE\u09B9\u09B2\u09C7 null \u09A6\u09BF\u09A8\u0964`,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "object",
            schema: {
              type: "object",
              properties: {
                customerName: { type: ["string", "null"] },
                phone: { type: ["string", "null"] },
                address: { type: ["string", "null"] },
                deliveryArea: {
                  type: ["string", "null"],
                  enum: ["inside_dhaka", "outside_dhaka", "unknown", null]
                },
                customDeliveryCharge: { type: ["number", "null"] },
                notes: { type: ["string", "null"] },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      productId: { type: ["string", "null"] },
                      productName: { type: "string" },
                      quantity: { type: "number" },
                      unitPrice: { type: "number" }
                    },
                    required: ["productName", "quantity"]
                  }
                }
              },
              required: ["items"]
            }
          }
        });
        const rawOut = aiRes.output_text?.trim();
        if (rawOut) {
          const parsedAi = JSON.parse(rawOut);
          usedAi = true;
          if (!customerName && parsedAi.customerName?.trim()) {
            customerName = parsedAi.customerName.trim().slice(0, 80);
          }
          if (!phone && parsedAi.phone?.trim()) {
            phone = normalizePhoneField(parsedAi.phone.trim());
          }
          if (!address && parsedAi.address?.trim()) {
            address = parsedAi.address.trim().slice(0, 260);
          }
          if (!notes && parsedAi.notes?.trim()) {
            notes = parsedAi.notes.trim().slice(0, 260);
          }
          if (customDeliveryCharge === null && typeof parsedAi.customDeliveryCharge === "number" && Number.isFinite(parsedAi.customDeliveryCharge) && parsedAi.customDeliveryCharge >= 0) {
            customDeliveryCharge = Math.round(parsedAi.customDeliveryCharge);
          }
          if (items.length === 0 && Array.isArray(parsedAi.items) && parsedAi.items.length > 0) {
            items = parsedAi.items.filter((it) => it && String(it.productName || "").trim()).map((it) => {
              const matchedProd = (it.productId ? store.products.find((p) => p.id === it.productId) : null) || findBestMatchingProduct(it.productName, store.products, 4)?.product || null;
              const qty = Math.round(Math.max(0.05, Math.min(500, Number(it.quantity) || 1)) * 1e3) / 1e3;
              const spec = matchedProd ? parseProductMoqSpec(matchedProd) : null;
              const catalogPrice = spec ? resolveVariantPriceForCartItem(spec, qty, `${rawText} ${it.productName}`).unitPrice : matchedProd ? matchedProd.price : Math.max(0, Number(it.unitPrice) || 0);
              return {
                productId: matchedProd ? matchedProd.id : null,
                productName: matchedProd ? matchedProd.name : String(it.productName).trim().slice(0, 120),
                quantity: qty,
                unitPrice: catalogPrice > 0 ? catalogPrice : Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100)
              };
            });
          }
        }
      } catch {
      }
    }
    if (!address && rawText.length >= 6) {
      const cleanedAddr = stripBdPhonesFromText(rawText).replace(/(?:নাম|name|ফোন|মোবাইল|phone)\s*[:\-–=]\s*[^\n,]+/gi, "").replace(/\n+/g, ", ").trim();
      if (cleanedAddr.length >= 6 && cleanedAddr.length <= 200) {
        address = cleanedAddr;
      }
    }
    customerName = cleanParsedCustomerName(customerName);
    address = cleanParsedAddress(address);
    const deliveryArea = inferDeliveryArea(address || rawText);
    const subtotal = Math.round(
      items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0)
    );
    const deliveryCalc = computeDeliveryCharge({
      items,
      products: store.products,
      deliveryArea,
      settings: store.settings
    });
    const deliveryCharge = customDeliveryCharge !== null ? customDeliveryCharge : deliveryCalc.charge;
    const cappedDiscount = Math.min(subtotal + deliveryCharge, Math.max(0, discountAmount));
    const totalAmount = Math.max(0, subtotal + deliveryCharge - cappedDiscount);
    const warnings = [];
    if (!customerName) warnings.push("\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF \u2014 \u09A8\u09BF\u099A\u09C7 \u09B2\u09BF\u0996\u09C7 \u09A6\u09BF\u09A8\u0964");
    if (!phone || phone.replace(/\D+/g, "").length < 10) warnings.push("\u09B8\u09A0\u09BF\u0995 \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964");
    if (!address || address.length < 5) warnings.push("\u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u0985\u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u2014 \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09C7 \u09A8\u09BF\u09A8\u0964");
    if (items.length === 0) warnings.push("\u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB\u09C7 \u0995\u09CB\u09A8\u09CB \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AE\u09C7\u09B2\u09C7\u09A8\u09BF \u2014 \u09A8\u09BF\u099A\u09C7 \u09A5\u09C7\u0995\u09C7 \u09B8\u09BF\u09B2\u09C7\u0995\u09CD\u099F \u09AC\u09BE \u09AF\u09CB\u0997 \u0995\u09B0\u09C1\u09A8\u0964");
    res.json({
      customerName: customerName.slice(0, 80),
      phone: normalizePhoneField(phone),
      address: address.slice(0, 260),
      deliveryArea,
      deliveryCharge,
      discount: cappedDiscount,
      customDeliveryCharge: customDeliveryCharge !== null,
      deliveryReasonLabel: customDeliveryCharge !== null ? "\u09AA\u09CD\u09AF\u09BE\u09B0\u09BE\u0997\u09CD\u09B0\u09BE\u09AB \u09A5\u09C7\u0995\u09C7 \u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09BF\u09A4 \u099A\u09BE\u09B0\u09CD\u099C" : deliveryCalc.reasonLabel,
      items,
      subtotal,
      totalAmount,
      notes: notes.slice(0, 260),
      usedAi,
      warnings
    });
  });
  app.put("/api/orders/:id", handleUpdateOrder);
  app.delete("/api/orders/:id", handleDeleteOrder);
  app.post("/api/orders/bulk-status", (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean));
    const status = String(req.body?.status || "");
    if (idSet.size === 0 || !VALID_ORDER_STATUSES.includes(status)) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u098F\u09AC\u0982 \u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8 \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    let updatedCount = 0;
    store.orders = store.orders.map((o) => {
      if (!idSet.has(o.id)) return o;
      updatedCount += 1;
      const updatedOrder = {
        ...o,
        status,
        cancelRequested: status === "cancelled" ? false : o.cancelRequested,
        updatedAt: nowIso
      };
      if (o.status !== "cancelled" && status === "cancelled") {
        const restored = restoreCancelledOrder(store.inventoryConfig, updatedOrder, store.products);
        if (restored.changed) store.inventoryConfig = restored.config;
      } else if (o.status === "cancelled" && status !== "cancelled") {
        const deducted = applyOrderDeduction(store.inventoryConfig, updatedOrder, store.products);
        if (deducted.changed) store.inventoryConfig = deducted.config;
      }
      return updatedOrder;
    });
    saveStore();
    res.json({ ok: true, updatedCount, orders: store.orders });
  });
  app.post("/api/orders/bulk-delete", (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const idSet = new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: "\u09AE\u09C1\u099B\u09A4\u09C7 \u0985\u09A8\u09CD\u09A4\u09A4 \u098F\u0995\u099F\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B8\u09BF\u09B2\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const deletedIds = store.orders.filter((o) => idSet.has(o.id)).map((o) => o.id);
    store.orders = store.orders.filter((o) => !idSet.has(o.id));
    store.deletedOrderIds = Array.from(
      /* @__PURE__ */ new Set([...store.deletedOrderIds || [], ...deletedIds])
    ).slice(-500);
    saveStore();
    res.json({ ok: true, deletedIds, deletedCount: deletedIds.length, orders: store.orders });
  });
  app.post("/api/orders/bulk-dispatch-courier", async (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const uniqueIds = Array.from(
      new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      res.status(400).json({ error: "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u0985\u09A8\u09CD\u09A4\u09A4 \u098F\u0995\u099F\u09BF \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09B8\u09BF\u09B2\u09C7\u0995\u09CD\u099F \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    const requested = String(req.body?.provider || "").trim().toLowerCase();
    const validProviders = ["steadfast", "pathao", "redx"];
    const provider = validProviders.includes(requested) ? requested : store.integrations.couriers.defaultCourier;
    const rawDeliveryType = String(req.body?.deliveryType || "").trim().toLowerCase();
    const deliveryType = rawDeliveryType === "point" ? "point" : "home";
    const deliveryTypeLabel = deliveryType === "point" ? "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF";
    const succeeded = [];
    const skipped = [];
    const failed = [];
    for (const id of uniqueIds.slice(0, 50)) {
      const idx = store.orders.findIndex((o) => o.id === id);
      if (idx === -1) continue;
      const order = store.orders[idx];
      if (order.status === "cancelled") {
        skipped.push({ orderCode: order.orderCode, reason: "\u09AC\u09BE\u09A4\u09BF\u09B2 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0" });
        continue;
      }
      if (order.trackingCode?.trim()) {
        skipped.push({ orderCode: order.orderCode, reason: `\u0987\u09A4\u09BF\u09AE\u09A7\u09CD\u09AF\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB (${order.trackingCode})` });
        continue;
      }
      try {
        const result = await dispatchOrderViaCourierApi(
          store.integrations,
          provider,
          order,
          store.products,
          deliveryType
        );
        const statusWithMode = `${result.courierStatus} \xB7 ${deliveryTypeLabel}`.slice(0, 120);
        const updated = {
          ...order,
          courierName: result.courierName,
          courierDeliveryType: deliveryType,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || "",
          courierStatus: statusWithMode,
          status: order.status === "pending" || order.status === "confirmed" ? "shipped" : order.status,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        store.orders[idx] = updated;
        succeeded.push({
          orderCode: updated.orderCode,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || "",
          courierName: result.courierName,
          deliveryType
        });
      } catch (err) {
        failed.push({
          orderCode: order.orderCode,
          error: err instanceof Error ? err.message : "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A4\u09CD\u09B0\u09C1\u099F\u09BF"
        });
      }
    }
    saveStore();
    if (succeeded.length > 0 && store.integrations.telegram.enabled && store.integrations.telegram.notifyOnCourierDispatch && store.integrations.telegram.botToken && store.integrations.telegram.chatId) {
      const summaryMsg = [
        `\u{1F69A} \u09AC\u09BE\u09B2\u09CD\u0995 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A1\u09BF\u09B8\u09AA\u09CD\u09AF\u09BE\u099A (${deliveryTypeLabel}) \u2014 ${store.settings.shopName}`,
        `\u09B8\u09AB\u09B2: ${succeeded.length}\u099F\u09BF | \u09B8\u09CD\u0995\u09BF\u09AA: ${skipped.length}\u099F\u09BF | \u09AC\u09CD\u09AF\u09B0\u09CD\u09A5: ${failed.length}\u099F\u09BF`,
        ...succeeded.slice(0, 12).map(
          (s) => s.consignmentId ? `\u2022 ${s.orderCode} \u2192 \u09AA\u09BE\u09B0\u09CD\u09B8\u09C7\u09B2 ID: #${s.consignmentId} (${s.courierName})` : `\u2022 ${s.orderCode} (${s.courierName})`
        )
      ].join("\n");
      void sendTelegramAlert(store.integrations, summaryMsg).then(() => saveStore());
    }
    res.json({
      ok: true,
      succeeded,
      skipped,
      failed,
      orders: store.orders
    });
  });
  app.post("/api/orders/:id/dispatch-courier", async (req, res) => {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const order = store.orders[idx];
    const requested = String(req.body?.provider || "").trim().toLowerCase();
    const validProviders = ["steadfast", "pathao", "redx"];
    const provider = validProviders.includes(requested) ? requested : store.integrations.couriers.defaultCourier;
    const rawDeliveryType = String(req.body?.deliveryType || "").trim().toLowerCase();
    const deliveryType = rawDeliveryType === "point" ? "point" : "home";
    const deliveryTypeLabel = deliveryType === "point" ? "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF";
    try {
      const result = await dispatchOrderViaCourierApi(
        store.integrations,
        provider,
        order,
        store.products,
        deliveryType
      );
      const statusWithMode = `${result.courierStatus} \xB7 ${deliveryTypeLabel}`.slice(0, 120);
      const updated = {
        ...order,
        courierName: result.courierName,
        courierDeliveryType: deliveryType,
        trackingCode: result.trackingCode,
        consignmentId: result.consignmentId || "",
        courierStatus: statusWithMode,
        status: order.status === "pending" || order.status === "confirmed" ? "shipped" : order.status,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      store.orders[idx] = updated;
      saveStore();
      if (store.integrations.telegram.enabled && store.integrations.telegram.notifyOnCourierDispatch && store.integrations.telegram.botToken && store.integrations.telegram.chatId) {
        const tgMsg = [
          `\u{1F69A} \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u2014 ${store.settings.shopName}`,
          `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u0982: ${updated.orderCode}`,
          `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0: ${updated.customerName} (${updated.phone})`,
          `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0: ${result.courierName} (${deliveryTypeLabel})`,
          updated.consignmentId ? `\u09AA\u09BE\u09B0\u09CD\u09B8\u09C7\u09B2 / \u0995\u09A8\u09B8\u09BE\u0987\u09A8\u09AE\u09C7\u09A8\u09CD\u099F ID: #${updated.consignmentId}` : "",
          `\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ${result.courierStatus}`,
          `COD \u09AC\u09BF\u09B2: \u09F3${updated.totalAmount}`
        ].filter(Boolean).join("\n");
        void sendTelegramAlert(store.integrations, tgMsg).then(() => saveStore());
      }
      res.json({ ok: true, order: updated, dispatch: result });
    } catch (err) {
      saveStore();
      const msg = err instanceof Error ? err.message : "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964";
      res.status(400).json({ error: msg });
    }
  });
  app.post("/api/orders/:id/sync-tracking", async (req, res) => {
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const order = store.orders[idx];
    try {
      const live = await fetchCourierTrackingStatus(store.integrations, order);
      const savedMode = order.courierDeliveryType || (/পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(order.courierStatus || "")) ? "point" : /হোম ডেলিভারি|home delivery/i.test(String(order.courierStatus || "")) ? "home" : void 0);
      const modeSuffix = savedMode === "point" ? " \xB7 \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : savedMode === "home" ? " \xB7 \u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "";
      const mergedStatus = modeSuffix && !/(পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|হোম ডেলিভারি)/i.test(live.statusText) ? `${live.statusText}${modeSuffix}`.slice(0, 120) : live.statusText;
      const updated = {
        ...order,
        courierDeliveryType: savedMode,
        courierStatus: mergedStatus,
        consignmentId: live.consignmentId || order.consignmentId || "",
        trackingCode: live.trackingCode || order.trackingCode || "",
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      store.orders[idx] = updated;
      saveStore();
      res.json({ ok: true, order: updated, statusText: mergedStatus });
    } catch (err) {
      saveStore();
      const msg = err instanceof Error ? err.message : "\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u0995\u09BF\u0982 \u0986\u09AA\u09A1\u09C7\u099F \u0986\u09A8\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964";
      res.status(400).json({ error: msg });
    }
  });
  app.get("/api/integrations", (_req, res) => {
    res.json(getPublicIntegrationsStatus(store.integrations));
  });
  app.get("/api/integrations/export-for-cloud", (_req, res) => {
    const ext = normalizeExternalIntegrations(store.integrations);
    res.json({
      couriers: ext.couriers,
      telegram: ext.telegram,
      updatedAt: ext.updatedAt || (/* @__PURE__ */ new Date()).toISOString(),
      hasConfigured: hasConfiguredExternalIntegrations(ext)
    });
  });
  app.put("/api/integrations/couriers", (req, res) => {
    const b = req.body ?? {};
    const validProviders = ["steadfast", "pathao", "redx"];
    if (validProviders.includes(b.defaultCourier)) {
      store.integrations.couriers.defaultCourier = b.defaultCourier;
    }
    if (b.autoTrackSync !== void 0) {
      store.integrations.couriers.autoTrackSync = Boolean(b.autoTrackSync);
    }
    if (b.steadfast && typeof b.steadfast === "object") {
      const sf = store.integrations.couriers.steadfast;
      if (b.steadfast.enabled !== void 0) sf.enabled = Boolean(b.steadfast.enabled);
      if (typeof b.steadfast.baseUrl === "string" && b.steadfast.baseUrl.trim()) {
        sf.baseUrl = b.steadfast.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.steadfast.apiKey === "string" && b.steadfast.apiKey.trim()) {
        sf.apiKey = b.steadfast.apiKey.trim().slice(0, 240);
      }
      if (typeof b.steadfast.secretKey === "string" && b.steadfast.secretKey.trim()) {
        sf.secretKey = b.steadfast.secretKey.trim().slice(0, 240);
      }
    }
    if (b.pathao && typeof b.pathao === "object") {
      const pt = store.integrations.couriers.pathao;
      if (b.pathao.enabled !== void 0) pt.enabled = Boolean(b.pathao.enabled);
      if (typeof b.pathao.baseUrl === "string" && b.pathao.baseUrl.trim()) {
        pt.baseUrl = b.pathao.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.pathao.storeId === "string") pt.storeId = b.pathao.storeId.trim().slice(0, 60);
      if (typeof b.pathao.clientId === "string" && b.pathao.clientId.trim()) {
        pt.clientId = b.pathao.clientId.trim().slice(0, 240);
        pt.cachedToken = void 0;
      }
      if (typeof b.pathao.clientSecret === "string" && b.pathao.clientSecret.trim()) {
        pt.clientSecret = b.pathao.clientSecret.trim().slice(0, 240);
        pt.cachedToken = void 0;
      }
      if (typeof b.pathao.username === "string" && b.pathao.username.trim()) {
        pt.username = b.pathao.username.trim().slice(0, 180);
        pt.cachedToken = void 0;
      }
      if (typeof b.pathao.password === "string" && b.pathao.password.trim()) {
        pt.password = b.pathao.password.trim().slice(0, 240);
        pt.cachedToken = void 0;
      }
    }
    if (b.redx && typeof b.redx === "object") {
      const rx = store.integrations.couriers.redx;
      if (b.redx.enabled !== void 0) rx.enabled = Boolean(b.redx.enabled);
      if (typeof b.redx.baseUrl === "string" && b.redx.baseUrl.trim()) {
        rx.baseUrl = b.redx.baseUrl.trim().slice(0, 200);
      }
      if (typeof b.redx.storeId === "string") rx.storeId = b.redx.storeId.trim().slice(0, 60);
      if (typeof b.redx.apiToken === "string" && b.redx.apiToken.trim()) {
        rx.apiToken = b.redx.apiToken.trim().slice(0, 600);
      }
    }
    store.integrations.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    saveStore();
    res.json(getPublicIntegrationsStatus(store.integrations));
  });
  app.post("/api/integrations/couriers/test", async (req, res) => {
    const validProviders = ["steadfast", "pathao", "redx"];
    const provider = String(req.body?.provider || "").trim().toLowerCase();
    if (!validProviders.includes(provider)) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09A8\u09BF\u09B0\u09CD\u09AC\u09BE\u099A\u09A8 \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    try {
      const message = await testCourierConnection(store.integrations, provider);
      saveStore();
      res.json({ ok: true, message, status: getPublicIntegrationsStatus(store.integrations) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09B8\u0982\u09AF\u09CB\u0997 \u09AC\u09CD\u09AF\u09B0\u09CD\u09A5 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964";
      store.integrations.couriers[provider].lastError = msg.slice(0, 200);
      saveStore();
      res.status(400).json({ error: msg });
    }
  });
  app.post("/api/integrations/couriers/sync-all", async (_req, res) => {
    const targets = store.orders.filter(
      (o) => Boolean(o.trackingCode || o.consignmentId) && o.status !== "cancelled" && o.status !== "delivered"
    );
    let updatedCount = 0;
    const errors = [];
    for (const o of targets.slice(0, 30)) {
      try {
        const live = await fetchCourierTrackingStatus(store.integrations, o);
        const idx = store.orders.findIndex((item) => item.id === o.id);
        if (idx >= 0) {
          store.orders[idx] = {
            ...store.orders[idx],
            courierStatus: live.statusText,
            consignmentId: live.consignmentId || store.orders[idx].consignmentId || "",
            trackingCode: live.trackingCode || store.orders[idx].trackingCode || "",
            updatedAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          updatedCount += 1;
        }
      } catch (err) {
        errors.push(`${o.orderCode}: ${err instanceof Error ? err.message : "\u098F\u09B0\u09B0"}`);
      }
    }
    saveStore();
    res.json({
      ok: true,
      totalChecked: targets.length,
      updatedCount,
      errors: errors.slice(0, 10),
      status: getPublicIntegrationsStatus(store.integrations)
    });
  });
  app.put("/api/integrations/telegram", (req, res) => {
    const b = req.body ?? {};
    const tg = store.integrations.telegram;
    if (b.enabled !== void 0) tg.enabled = Boolean(b.enabled);
    if (typeof b.botToken === "string" && b.botToken.trim()) {
      tg.botToken = b.botToken.trim().slice(0, 240);
    }
    if (typeof b.chatId === "string") {
      tg.chatId = b.chatId.trim().slice(0, 80);
    }
    if (b.notifyOnNewOrder !== void 0) tg.notifyOnNewOrder = Boolean(b.notifyOnNewOrder);
    if (b.notifyOnCourierDispatch !== void 0) {
      tg.notifyOnCourierDispatch = Boolean(b.notifyOnCourierDispatch);
    }
    if (b.notifyOnEscalation !== void 0) tg.notifyOnEscalation = Boolean(b.notifyOnEscalation);
    store.integrations.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    saveStore();
    res.json(getPublicIntegrationsStatus(store.integrations));
  });
  app.post("/api/integrations/telegram/test", async (_req, res) => {
    const result = await sendTelegramAlert(
      store.integrations,
      `\u2705 \u099F\u09C7\u09B8\u09CD\u099F \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u2014 ${store.settings.shopName}
\u099F\u09C7\u09B2\u09BF\u0997\u09CD\u09B0\u09BE\u09AE \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0985\u09CD\u09AF\u09BE\u09B2\u09BE\u09B0\u09CD\u099F \u09B8\u09A0\u09BF\u0995\u09AD\u09BE\u09AC\u09C7 \u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!`,
      { force: true }
    );
    saveStore();
    if (!result.ok) {
      res.status(400).json({ error: result.error || "\u099F\u09C7\u09B2\u09BF\u0997\u09CD\u09B0\u09BE\u09AE \u09AE\u09C7\u09B8\u09C7\u099C \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    res.json({
      ok: true,
      message: "\u099F\u09C7\u09B2\u09BF\u0997\u09CD\u09B0\u09BE\u09AE\u09C7 \u099F\u09C7\u09B8\u09CD\u099F \u09AE\u09C7\u09B8\u09C7\u099C \u09B8\u09AB\u09B2\u09AD\u09BE\u09AC\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!",
      status: getPublicIntegrationsStatus(store.integrations)
    });
  });
  app.delete("/api/logs", (_req, res) => {
    store.logs = [];
    saveStore();
    res.json({ ok: true });
  });
  function requireMobileToken(req, res, next) {
    const provided = String(req.query.token ?? req.headers["x-webhook-secret"] ?? "").trim();
    const expected = getEffectiveWebhookToken();
    if (expected && (!provided || !safeCompare(provided, expected))) {
      res.status(401).json({ error: "\u099F\u09CB\u0995\u09C7\u09A8\u099F\u09BF \u09B8\u09A0\u09BF\u0995 \u09A8\u09AF\u09BC\u0964 \u09A1\u09CD\u09AF\u09BE\u09B6\u09AC\u09CB\u09B0\u09CD\u09A1 \u09A5\u09C7\u0995\u09C7 \u09B2\u09BF\u0982\u0995\u099F\u09BF \u0986\u09AC\u09BE\u09B0 \u0995\u09AA\u09BF \u0995\u09B0\u09C1\u09A8\u0964" });
      return;
    }
    next();
  }
  app.get("/api/mobile/orders", requireMobileToken, handleListOrders);
  app.post("/api/mobile/orders", requireMobileToken, handleCreateOrder);
  app.put("/api/mobile/orders/:id", requireMobileToken, handleUpdateOrder);
  app.delete("/api/mobile/orders/:id", requireMobileToken, handleDeleteOrder);
  app.get("/api/mobile/products", requireMobileToken, (_req, res) => {
    res.json({ products: store.products });
  });
  app.post("/api/mobile/products", requireMobileToken, (req, res) => {
    const b = req.body ?? {};
    const name = typeof b.name === "string" ? b.name.trim() : "";
    const price = Number(b.price);
    const stock = Number(b.stock ?? 0);
    if (!name || Number.isNaN(price) || price < 0) {
      res.status(400).json({ error: "\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE \u0993 \u09B8\u09A0\u09BF\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const created = {
      id: `prod-${crypto2.randomUUID().slice(0, 8)}`,
      name: name.slice(0, 120),
      sku: String(b.sku || `SKU-${Math.floor(1e3 + Math.random() * 9e3)}`).trim().slice(0, 40),
      category: String(b.category || "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3").trim().slice(0, 60),
      price: Math.round(price),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? 0 : stock)),
      inStock: b.inStock !== void 0 ? Boolean(b.inStock) : stock > 0,
      shortDescription: String(b.shortDescription || "").trim().slice(0, 500),
      variants: String(b.variants || "").trim().slice(0, 200)
    };
    store.products.unshift(created);
    saveStore();
    res.status(201).json(created);
  });
  app.put("/api/mobile/products/:id", requireMobileToken, (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u09AA\u09A3\u09CD\u09AF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const existing = store.products[idx];
    const b = req.body ?? {};
    const price = b.price !== void 0 ? Number(b.price) : existing.price;
    const stock = b.stock !== void 0 ? Number(b.stock) : existing.stock;
    const updated = {
      ...existing,
      name: typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 120) : existing.name,
      price: Math.max(0, Math.round(Number.isNaN(price) ? existing.price : price)),
      stock: Math.max(0, Math.round(Number.isNaN(stock) ? existing.stock : stock)),
      inStock: b.inStock !== void 0 ? Boolean(b.inStock) : existing.inStock,
      shortDescription: typeof b.shortDescription === "string" ? b.shortDescription.trim().slice(0, 500) : existing.shortDescription
    };
    store.products[idx] = updated;
    saveStore();
    res.json(updated);
  });
  app.delete("/api/mobile/products/:id", requireMobileToken, (req, res) => {
    const targetId = String(req.params.id || "").trim();
    store.products = store.products.filter((p) => p.id !== targetId);
    if (targetId) {
      store.deletedProductIds = Array.from(
        /* @__PURE__ */ new Set([...store.deletedProductIds || [], targetId])
      ).slice(-500);
    }
    saveStore();
    res.json({ ok: true });
  });
  app.get("/api/mobile/settings", requireMobileToken, (_req, res) => {
    res.json(store.settings);
  });
  app.put("/api/mobile/settings", requireMobileToken, (req, res) => {
    const b = req.body ?? {};
    const validTones = ["friendly", "formal", "concise"];
    store.settings = {
      ...store.settings,
      shopName: typeof b.shopName === "string" && b.shopName.trim() ? b.shopName.trim().slice(0, 80) : store.settings.shopName,
      deliveryInsideDhaka: b.deliveryInsideDhaka !== void 0 ? Math.max(0, Math.round(Number(b.deliveryInsideDhaka) || 0)) : store.settings.deliveryInsideDhaka,
      deliveryOutsideDhaka: b.deliveryOutsideDhaka !== void 0 ? Math.max(0, Math.round(Number(b.deliveryOutsideDhaka) || 0)) : store.settings.deliveryOutsideDhaka,
      deliveryTime: typeof b.deliveryTime === "string" ? b.deliveryTime.trim().slice(0, 140) : store.settings.deliveryTime,
      paymentMethods: typeof b.paymentMethods === "string" ? b.paymentMethods.trim().slice(0, 160) : store.settings.paymentMethods,
      orderPhone: typeof b.orderPhone === "string" ? b.orderPhone.trim().slice(0, 40) : store.settings.orderPhone,
      replyTone: validTones.includes(b.replyTone) ? b.replyTone : store.settings.replyTone,
      fallbackInstruction: typeof b.fallbackInstruction === "string" ? b.fallbackInstruction.trim().slice(0, 600) : store.settings.fallbackInstruction,
      knowledgeParagraph: typeof b.knowledgeParagraph === "string" ? b.knowledgeParagraph.trim().slice(0, 6e3) : store.settings.knowledgeParagraph || "",
      autoReplyEnabled: b.autoReplyEnabled !== void 0 ? Boolean(b.autoReplyEnabled) : store.settings.autoReplyEnabled,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    saveStore();
    res.json(store.settings);
  });
  app.get("/api/mobile/bridge", requireMobileToken, (_req, res) => {
    res.json(getPublicPhoneBridge());
  });
  app.put("/api/mobile/bridge", requireMobileToken, (req, res) => {
    const b = req.body ?? {};
    const cooldownRaw = Number(b.cooldownSeconds ?? store.phoneBridge.cooldownSeconds);
    store.phoneBridge = {
      ...store.phoneBridge,
      enabled: b.enabled !== void 0 ? Boolean(b.enabled) : store.phoneBridge.enabled,
      ignoreGroups: b.ignoreGroups !== void 0 ? Boolean(b.ignoreGroups) : store.phoneBridge.ignoreGroups,
      cooldownSeconds: Number.isNaN(cooldownRaw) ? store.phoneBridge.cooldownSeconds : Math.min(300, Math.max(0, Math.round(cooldownRaw))),
      allowWhatsapp: false,
      allowWhatsappBusiness: b.allowWhatsappBusiness !== void 0 ? Boolean(b.allowWhatsappBusiness) : store.phoneBridge.allowWhatsappBusiness,
      allowMessenger: false,
      allowMetaBusiness: b.allowMetaBusiness !== void 0 ? Boolean(b.allowMetaBusiness) : store.phoneBridge.allowMetaBusiness !== false,
      allowedPages: typeof b.allowedPages === "string" ? b.allowedPages.trim().slice(0, 400) : store.phoneBridge.allowedPages,
      ignoredContacts: typeof b.ignoredContacts === "string" ? b.ignoredContacts.trim().slice(0, 400) : store.phoneBridge.ignoredContacts,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    saveStore();
    res.json(getPublicPhoneBridge());
  });
  app.post("/api/mobile/parse-knowledge", requireMobileToken, handleParseKnowledge);
  function getMobileAutomationState() {
    const adv = parseAdvancedAutomationOptions(store.settings.knowledgeParagraph);
    return {
      autoReplyEnabled: store.settings.autoReplyEnabled !== false,
      zeroTokenEnabled: store.settings.zeroTokenEnabled !== false,
      bridgeEnabled: store.phoneBridge.enabled,
      allowWhatsappBusiness: store.phoneBridge.allowWhatsappBusiness,
      allowMetaBusiness: store.phoneBridge.allowMetaBusiness !== false,
      ignoreGroups: store.phoneBridge.ignoreGroups,
      discountEscalationEnabled: adv.discountEscalationEnabled,
      moqRuleEnabled: adv.moqRuleEnabled,
      defaultCourier: store.integrations.couriers.defaultCourier,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  app.get("/api/mobile/automation", requireMobileToken, (_req, res) => {
    res.json(getMobileAutomationState());
  });
  app.put("/api/mobile/automation", requireMobileToken, (req, res) => {
    const b = req.body ?? {};
    const nextSettings = { ...store.settings };
    let settingsChanged = false;
    if (b.autoReplyEnabled !== void 0) {
      nextSettings.autoReplyEnabled = Boolean(b.autoReplyEnabled);
      settingsChanged = true;
    }
    if (b.zeroTokenEnabled !== void 0) {
      nextSettings.zeroTokenEnabled = Boolean(b.zeroTokenEnabled);
      settingsChanged = true;
    }
    if (b.discountEscalationEnabled !== void 0 || b.moqRuleEnabled !== void 0) {
      const currentAdv = parseAdvancedAutomationOptions(nextSettings.knowledgeParagraph);
      nextSettings.knowledgeParagraph = upsertAdvancedAutomationOptions(
        nextSettings.knowledgeParagraph || "",
        {
          ...currentAdv,
          discountEscalationEnabled: b.discountEscalationEnabled !== void 0 ? Boolean(b.discountEscalationEnabled) : currentAdv.discountEscalationEnabled,
          moqRuleEnabled: b.moqRuleEnabled !== void 0 ? Boolean(b.moqRuleEnabled) : currentAdv.moqRuleEnabled
        }
      );
      settingsChanged = true;
    }
    if (settingsChanged) {
      nextSettings.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      store.settings = nextSettings;
    }
    const nextBridge = { ...store.phoneBridge };
    let bridgeChanged = false;
    if (b.bridgeEnabled !== void 0) {
      nextBridge.enabled = Boolean(b.bridgeEnabled);
      bridgeChanged = true;
    }
    if (b.allowWhatsappBusiness !== void 0) {
      nextBridge.allowWhatsappBusiness = Boolean(b.allowWhatsappBusiness);
      bridgeChanged = true;
    }
    if (b.allowMetaBusiness !== void 0) {
      nextBridge.allowMetaBusiness = Boolean(b.allowMetaBusiness);
      bridgeChanged = true;
    }
    if (b.ignoreGroups !== void 0) {
      nextBridge.ignoreGroups = Boolean(b.ignoreGroups);
      bridgeChanged = true;
    }
    if (bridgeChanged) {
      nextBridge.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      store.phoneBridge = nextBridge;
    }
    if (typeof b.defaultCourier === "string") {
      const p = b.defaultCourier.trim().toLowerCase();
      if (["steadfast", "pathao", "redx"].includes(p)) {
        store.integrations.couriers.defaultCourier = p;
      }
    }
    saveStore();
    res.json(getMobileAutomationState());
  });
  app.post(
    "/api/mobile/orders/:id/dispatch-courier",
    requireMobileToken,
    async (req, res) => {
      const idx = store.orders.findIndex((o) => o.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
        return;
      }
      const order = store.orders[idx];
      const requested = String(req.body?.provider || "").trim().toLowerCase();
      const validProviders = ["steadfast", "pathao", "redx"];
      const provider = validProviders.includes(requested) ? requested : store.integrations.couriers.defaultCourier;
      const rawDeliveryType = String(req.body?.deliveryType || "").trim().toLowerCase();
      const deliveryType = rawDeliveryType === "point" ? "point" : "home";
      const deliveryTypeLabel = deliveryType === "point" ? "\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF" : "\u09B9\u09CB\u09AE \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF";
      try {
        const result = await dispatchOrderViaCourierApi(
          store.integrations,
          provider,
          order,
          store.products,
          deliveryType
        );
        const statusWithMode = `${result.courierStatus} \xB7 ${deliveryTypeLabel}`.slice(0, 120);
        const updated = {
          ...order,
          courierName: result.courierName,
          courierDeliveryType: deliveryType,
          trackingCode: result.trackingCode,
          consignmentId: result.consignmentId || "",
          courierStatus: statusWithMode,
          status: order.status === "pending" || order.status === "confirmed" ? "shipped" : order.status,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        store.orders[idx] = updated;
        saveStore();
        if (store.integrations.telegram.enabled && store.integrations.telegram.notifyOnCourierDispatch && store.integrations.telegram.botToken && store.integrations.telegram.chatId) {
          const tgMsg = [
            `\u{1F69A} \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u2014 ${store.settings.shopName}`,
            `\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09A8\u0982: ${updated.orderCode}`,
            `\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0: ${updated.customerName} (${updated.phone})`,
            `\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0: ${result.courierName} (${deliveryTypeLabel})`,
            updated.consignmentId ? `\u09AA\u09BE\u09B0\u09CD\u09B8\u09C7\u09B2 / \u0995\u09A8\u09B8\u09BE\u0987\u09A8\u09AE\u09C7\u09A8\u09CD\u099F ID: #${updated.consignmentId}` : "",
            `\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u099F\u09BE\u09B8: ${result.courierStatus}`,
            `COD \u09AC\u09BF\u09B2: \u09F3${updated.totalAmount}`
          ].filter(Boolean).join("\n");
          void sendTelegramAlert(store.integrations, tgMsg).then(() => saveStore());
        }
        res.json({ ok: true, order: updated, dispatch: result });
      } catch (err) {
        saveStore();
        const msg = err instanceof Error ? err.message : "\u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0\u09C7 \u09AA\u09BE\u09A0\u09BE\u09A4\u09C7 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964";
        res.status(400).json({ error: msg });
      }
    }
  );
  function buildMergedCrmCustomers() {
    const map = /* @__PURE__ */ new Map();
    let healedAny = false;
    for (const c of Object.values(store.customers)) {
      const sanitized = sanitizeCustomerProfile(c);
      if (sanitized.changed) {
        store.customers[c.key] = sanitized.profile;
        healedAny = true;
      }
      const p = sanitized.profile;
      const cleanPhone = normalizeBdPhoneLocal(p.phone || "") || (p.phone || "").trim();
      map.set(p.key, {
        ...p,
        phone: cleanPhone,
        tags: Array.isArray(p.tags) ? p.tags : [],
        notes: p.notes || "",
        followUpDate: p.followUpDate || "",
        followUpNote: p.followUpNote || "",
        lastContactedAt: p.lastContactedAt || "",
        interactionLog: Array.isArray(p.interactionLog) ? p.interactionLog : [],
        orderCount: 0,
        deliveredCount: 0,
        undeliveredCount: 0,
        totalSpent: 0,
        lastOrderAt: null
      });
    }
    if (healedAny) saveStore();
    const findKeyForOrder = (o) => {
      const orderPhone = normalizeBdPhoneLocal(o.phone || "");
      if (orderPhone) {
        for (const [k, v] of map.entries()) {
          if (normalizeBdPhoneLocal(v.phone || "") === orderPhone) return k;
        }
      }
      const byName = normalizeCustomerKey(o.senderName || o.customerName || "");
      if (byName && map.has(byName)) return byName;
      return orderPhone ? `phone:${orderPhone}` : byName || `ord:${o.id}`;
    };
    for (const o of store.orders) {
      const k = findKeyForOrder(o);
      const orderClean = cleanCustomerNameAndPhone(o.customerName, o.phone, o.senderName);
      const cleanPhone = orderClean.phone;
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          displayName: orderClean.displayName,
          whatsappProfileName: orderClean.whatsappProfileName,
          nameConfirmedInChat: !orderClean.nameIsPlaceholder,
          platform: o.platform,
          phone: cleanPhone,
          address: o.address || "",
          firstSeenAt: o.createdAt,
          lastSeenAt: o.updatedAt || o.createdAt,
          totalMessages: 0,
          messages: [],
          tags: [],
          notes: "",
          followUpDate: "",
          followUpNote: "",
          lastContactedAt: "",
          interactionLog: [],
          orderCount: 0,
          deliveredCount: 0,
          undeliveredCount: 0,
          totalSpent: 0,
          lastOrderAt: null
        });
      }
      const entry = map.get(k);
      if (!entry.phone && cleanPhone) entry.phone = cleanPhone;
      if (!entry.address && o.address) entry.address = o.address;
      if (!entry.whatsappProfileName && orderClean.whatsappProfileName) {
        entry.whatsappProfileName = orderClean.whatsappProfileName;
      }
      const entryClean = cleanCustomerNameAndPhone(entry.displayName, entry.phone, entry.whatsappProfileName);
      if (entryClean.nameIsPlaceholder && !orderClean.nameIsPlaceholder) {
        entry.displayName = orderClean.displayName;
      } else if (entryClean.displayName !== entry.displayName) {
        entry.displayName = entryClean.displayName;
      }
      entry.orderCount += 1;
      if (o.status === "delivered") entry.deliveredCount += 1;
      if (o.status === "pending" || o.status === "confirmed" || o.status === "shipped") {
        entry.undeliveredCount += 1;
      }
      if (o.status !== "cancelled") {
        entry.totalSpent += Math.max(0, Number(o.totalAmount) || 0);
      }
      if (!entry.lastOrderAt || o.createdAt > entry.lastOrderAt) {
        entry.lastOrderAt = o.createdAt;
      }
      if (o.createdAt > entry.lastSeenAt) {
        entry.lastSeenAt = o.createdAt;
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || ""))
    );
  }
  function csvCell(val) {
    const s = String(val ?? "").replace(/\r?\n/g, " ");
    return `"${s.replace(/"/g, '""')}"`;
  }
  app.get("/api/customers", (_req, res) => {
    res.json({ customers: getSortedCustomersList() });
  });
  app.get("/api/mobile/customers", requireMobileToken, (_req, res) => {
    res.json({ customers: getSortedCustomersList() });
  });
  app.get("/api/customers/ai-paused", (_req, res) => {
    const paused = Object.values(store.customers).filter((c) => isPauseValueActive(c.aiPausedUntil)).map((c) => ({
      key: c.key,
      displayName: c.displayName,
      phone: c.phone || "",
      platform: c.platform,
      aiPausedUntil: c.aiPausedUntil || ""
    }));
    res.json({ paused });
  });
  app.post("/api/customers/ai-pause", (req, res) => {
    const b = req.body ?? {};
    const rawMode = String(b.mode || "manual").trim();
    const allowedModes = ["15m", "30m", "60m", "2h", "24h", "manual", "resume"];
    const mode = allowedModes.includes(rawMode) ? rawMode : "30m";
    const rawPlatform = String(b.platform || "whatsapp");
    const platform = rawPlatform === "messenger" || rawPlatform === "notification" ? rawPlatform : "whatsapp";
    const customer = setCustomerAiPause({
      key: typeof b.key === "string" ? b.key : void 0,
      senderName: typeof b.senderName === "string" ? b.senderName : void 0,
      platform,
      phone: typeof b.phone === "string" ? b.phone : void 0,
      mode
    });
    res.json({
      ok: true,
      customer,
      aiPaused: isPauseValueActive(customer.aiPausedUntil)
    });
  });
  app.get("/api/crm/customers", (_req, res) => {
    const list = buildMergedCrmCustomers();
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const overdue = list.filter((c) => c.followUpDate && c.followUpDate < today).length;
    const dueToday = list.filter((c) => c.followUpDate && c.followUpDate === today).length;
    const upcoming = list.filter((c) => c.followUpDate && c.followUpDate > today).length;
    const paused = list.filter((c) => isPauseValueActive(c.aiPausedUntil)).length;
    res.json({
      customers: list,
      summary: { total: list.length, overdue, dueToday, upcoming, paused }
    });
  });
  app.post("/api/crm/customers", (req, res) => {
    const b = req.body ?? {};
    const rawDisplayName = String(b.displayName || "").trim().slice(0, 80);
    const rawPhone = String(b.phone || "").trim();
    const cleaned = cleanCustomerNameAndPhone(rawDisplayName, rawPhone);
    const displayName = cleaned.displayName;
    const phone = cleaned.phone;
    if (!rawDisplayName && !phone) {
      res.status(400).json({ error: "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE \u0985\u09AC\u09B6\u09CD\u09AF\u0987 \u09A6\u09BF\u09A8\u0964" });
      return;
    }
    const key = phone ? `phone:${phone}` : normalizeCustomerKey(displayName);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const existing = store.customers[key];
    const tags = Array.isArray(b.tags) ? b.tags.map((t) => String(t || "").trim().slice(0, 30)).filter(Boolean).slice(0, 10) : existing?.tags || [];
    store.customers[key] = {
      ...existing,
      key,
      displayName,
      platform: existing?.platform || "whatsapp",
      phone,
      address: typeof b.address === "string" ? b.address.trim().slice(0, 260) : existing?.address || "",
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 800) : existing?.notes || "",
      tags,
      followUpDate: typeof b.followUpDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.followUpDate.trim()) ? b.followUpDate.trim() : existing?.followUpDate || "",
      followUpNote: typeof b.followUpNote === "string" ? b.followUpNote.trim().slice(0, 300) : existing?.followUpNote || "",
      lastContactedAt: existing?.lastContactedAt || "",
      interactionLog: existing?.interactionLog || [],
      aiPausedUntil: existing?.aiPausedUntil || "",
      whatsappProfileName: existing?.whatsappProfileName || "",
      nameConfirmedInChat: !cleaned.nameIsPlaceholder
    };
    saveStore();
    res.status(201).json({ ok: true, customer: store.customers[key] });
  });
  app.put("/api/crm/customers/:key", (req, res) => {
    const rawKey = decodeURIComponent(req.params.key || "").trim();
    if (!rawKey) {
      res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u0995\u09C0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const b = req.body ?? {};
    const existing = store.customers[rawKey];
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const rawPhone = typeof b.phone === "string" ? b.phone.trim() : existing?.phone || "";
    const requestedName = typeof b.displayName === "string" ? b.displayName.trim() : existing?.displayName || "";
    const existingClean = existing ? cleanCustomerNameAndPhone(existing.displayName, existing.phone, existing.whatsappProfileName) : null;
    const cleaned = cleanCustomerNameAndPhone(
      requestedName || existing?.displayName || "",
      rawPhone,
      existingClean?.whatsappProfileName || ""
    );
    const updated = {
      key: rawKey,
      displayName: cleaned.displayName,
      platform: existing?.platform || "whatsapp",
      phone: cleaned.phone,
      address: typeof b.address === "string" ? b.address.trim().slice(0, 260) : existing?.address || "",
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: existing?.lastSeenAt || nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 800) : existing?.notes || "",
      tags: Array.isArray(b.tags) ? b.tags.map((t) => String(t || "").trim().slice(0, 30)).filter(Boolean).slice(0, 10) : existing?.tags || [],
      followUpDate: b.followUpDate === "" ? "" : typeof b.followUpDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.followUpDate.trim()) ? b.followUpDate.trim() : existing?.followUpDate || "",
      followUpNote: typeof b.followUpNote === "string" ? b.followUpNote.trim().slice(0, 300) : existing?.followUpNote || "",
      lastContactedAt: typeof b.lastContactedAt === "string" ? b.lastContactedAt.trim().slice(0, 40) : existing?.lastContactedAt || "",
      interactionLog: Array.isArray(existing?.interactionLog) ? existing.interactionLog : [],
      aiPausedUntil: existing?.aiPausedUntil || "",
      whatsappProfileName: cleaned.whatsappProfileName,
      nameConfirmedInChat: typeof b.displayName === "string" && b.displayName.trim() ? !cleaned.nameIsPlaceholder : Boolean(existing?.nameConfirmedInChat) && !cleaned.nameIsPlaceholder
    };
    store.customers[rawKey] = updated;
    saveStore();
    res.json({ ok: true, customer: updated });
  });
  app.post("/api/crm/customers/:key/log", (req, res) => {
    const rawKey = decodeURIComponent(req.params.key || "").trim();
    const text = String(req.body?.text || "").trim().slice(0, 400);
    const channelRaw = String(req.body?.channel || "note").toLowerCase();
    const channel = channelRaw === "call" || channelRaw === "whatsapp" || channelRaw === "order" ? channelRaw : "note";
    if (!rawKey || !text) {
      res.status(400).json({ error: "\u0995\u09A5\u09BE \u09AC\u09B2\u09BE\u09B0 \u09AC\u09BF\u09AC\u09B0\u09A3 \u09AC\u09BE \u09A8\u09CB\u099F \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
      return;
    }
    const existing = store.customers[rawKey];
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const entry = {
      id: `log-${crypto2.randomUUID().slice(0, 8)}`,
      text,
      createdAt: nowIso,
      channel
    };
    const prevLogs = Array.isArray(existing?.interactionLog) ? existing.interactionLog : [];
    store.customers[rawKey] = {
      key: rawKey,
      displayName: existing?.displayName || String(req.body?.displayName || "\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0").slice(0, 80),
      platform: existing?.platform || "whatsapp",
      phone: existing?.phone || normalizeBdPhoneLocal(String(req.body?.phone || "")) || "",
      address: existing?.address || String(req.body?.address || "").slice(0, 260),
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
      totalMessages: existing?.totalMessages || 0,
      messages: existing?.messages || [],
      notes: existing?.notes || "",
      tags: existing?.tags || [],
      followUpDate: typeof req.body?.followUpDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.followUpDate.trim()) ? req.body.followUpDate.trim() : existing?.followUpDate || "",
      followUpNote: existing?.followUpNote || "",
      lastContactedAt: nowIso,
      interactionLog: [entry, ...prevLogs].slice(0, 100),
      aiPausedUntil: existing?.aiPausedUntil || "",
      whatsappProfileName: existing?.whatsappProfileName || "",
      nameConfirmedInChat: Boolean(existing?.nameConfirmedInChat)
    };
    saveStore();
    res.status(201).json({ ok: true, customer: store.customers[rawKey], entry });
  });
  app.get("/api/crm/export", (_req, res) => {
    const list = buildMergedCrmCustomers();
    const header = [
      "\u09A8\u09BE\u09AE",
      "\u09AB\u09CB\u09A8",
      "\u09A0\u09BF\u0995\u09BE\u09A8\u09BE",
      "\u09AE\u09CB\u099F \u0985\u09B0\u09CD\u09A1\u09BE\u09B0",
      "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09CD\u09A1",
      "\u099A\u09B2\u09AE\u09BE\u09A8/\u09AA\u09C7\u09A8\u09CD\u09A1\u09BF\u0982",
      "\u09AE\u09CB\u099F \u0996\u09B0\u099A (\u09F3)",
      "\u099F\u09CD\u09AF\u09BE\u0997",
      "\u09AB\u09B2\u09CB\u0986\u09AA \u09A4\u09BE\u09B0\u09BF\u0996",
      "\u09AB\u09B2\u09CB\u0986\u09AA \u09A8\u09CB\u099F",
      "\u09B6\u09C7\u09B7 \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997",
      "\u09A8\u09CB\u099F"
    ].map(csvCell).join(",");
    const rows = list.map(
      (c) => [
        c.displayName,
        c.phone,
        c.address,
        c.orderCount,
        c.deliveredCount,
        c.undeliveredCount,
        c.totalSpent,
        (c.tags || []).join(" | "),
        c.followUpDate || "",
        c.followUpNote || "",
        c.lastContactedAt || c.lastSeenAt || "",
        c.notes || ""
      ].map(csvCell).join(",")
    );
    const csv = "\uFEFF" + [header, ...rows].join("\n");
    const dateStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="crm-customers-${dateStr}.csv"`);
    res.send(csv);
  });
  function getBackupStatus() {
    const primaryStat = fs2.existsSync(STORE_FILE) ? fs2.statSync(STORE_FILE) : null;
    const backupStat = fs2.existsSync(STORE_BACKUP_FILE) ? fs2.statSync(STORE_BACKUP_FILE) : null;
    let snapshots = [];
    if (fs2.existsSync(BACKUP_DIR)) {
      snapshots = fs2.readdirSync(BACKUP_DIR).filter((f) => f.endsWith(".json") && f.startsWith("store-")).map((filename) => {
        const st = fs2.statSync(path2.join(BACKUP_DIR, filename));
        return {
          filename,
          createdAt: st.mtime.toISOString(),
          sizeBytes: st.size
        };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
    }
    return {
      primaryExists: Boolean(primaryStat),
      primarySizeBytes: primaryStat?.size || 0,
      primaryUpdatedAt: primaryStat?.mtime.toISOString() || null,
      backupCopyExists: Boolean(backupStat),
      backupCopySizeBytes: backupStat?.size || 0,
      backupCopyUpdatedAt: backupStat?.mtime.toISOString() || null,
      counts: {
        products: store.products.length,
        orders: store.orders.length,
        customers: buildMergedCrmCustomers().length,
        escalations: store.escalations.length
      },
      snapshots
    };
  }
  app.get("/api/backup/status", (_req, res) => {
    res.json(getBackupStatus());
  });
  app.post("/api/backup/create-snapshot", (_req, res) => {
    try {
      const serialized = JSON.stringify(store, null, 2);
      fs2.writeFileSync(STORE_BACKUP_FILE, serialized, "utf-8");
      const fileName = writeDailySnapshot(serialized, true);
      res.json({ ok: true, filename: fileName, status: getBackupStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "\u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
    }
  });
  app.get("/api/backup/download", (_req, res) => {
    const safeBackup = {
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      app: "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB",
      products: store.products,
      settings: store.settings,
      orders: store.orders,
      escalations: store.escalations,
      customers: store.customers,
      orderCounter: store.orderCounter
    };
    const dateStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="barta-auto-backup-${dateStr}.json"`);
    res.send(JSON.stringify(safeBackup, null, 2));
  });
  app.post("/api/backup/restore", (req, res) => {
    try {
      let incoming = null;
      if (typeof req.body?.snapshotFile === "string" && req.body.snapshotFile.trim()) {
        const cleanName = path2.basename(req.body.snapshotFile.trim());
        if (!/^store-[a-zA-Z0-9._-]+\.json$/.test(cleanName)) {
          res.status(400).json({ error: "\u09B8\u09A0\u09BF\u0995 \u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA \u09AB\u09BE\u0987\u09B2\u09C7\u09B0 \u09A8\u09BE\u09AE \u09A8\u09AF\u09BC\u0964" });
          return;
        }
        const targetPath = path2.join(BACKUP_DIR, cleanName);
        if (!fs2.existsSync(targetPath)) {
          res.status(404).json({ error: "\u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA \u09AB\u09BE\u0987\u09B2\u099F\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
          return;
        }
        incoming = JSON.parse(fs2.readFileSync(targetPath, "utf-8"));
      } else if (req.body?.data && typeof req.body.data === "object") {
        incoming = req.body.data;
      } else {
        res.status(400).json({ error: "\u09B0\u09BF\u09B8\u09CD\u099F\u09CB\u09B0 \u0995\u09B0\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA \u09AB\u09BE\u0987\u09B2 \u09AC\u09BE JSON \u09A6\u09BF\u09A8\u0964" });
        return;
      }
      if (!incoming || !Array.isArray(incoming.products) && !Array.isArray(incoming.orders) && typeof incoming.customers !== "object") {
        res.status(400).json({ error: "\u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA \u09AB\u09BE\u0987\u09B2\u09C7\u09B0 \u0997\u09A0\u09A8 \u09B8\u09A0\u09BF\u0995 \u09A8\u09AF\u09BC\u0964" });
        return;
      }
      writeDailySnapshot(JSON.stringify(store, null, 2), true);
      if (Array.isArray(incoming.products)) store.products = incoming.products;
      if (incoming.settings && typeof incoming.settings === "object") {
        store.settings = { ...store.settings, ...incoming.settings };
      }
      if (Array.isArray(incoming.orders)) store.orders = incoming.orders;
      if (Array.isArray(incoming.escalations)) store.escalations = incoming.escalations;
      if (incoming.customers && typeof incoming.customers === "object" && !Array.isArray(incoming.customers)) {
        store.customers = incoming.customers;
      }
      if (typeof incoming.orderCounter === "number" && incoming.orderCounter >= 1001) {
        store.orderCounter = incoming.orderCounter;
      }
      syncOrderCounterAndDeduplicateCodes();
      saveStore();
      res.json({
        ok: true,
        status: getBackupStatus(),
        products: store.products,
        settings: store.settings,
        orders: store.orders,
        escalations: store.escalations,
        customers: getSortedCustomersList()
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "\u09B0\u09BF\u09B8\u09CD\u099F\u09CB\u09B0 \u0995\u09B0\u09A4\u09C7 \u09B8\u09AE\u09B8\u09CD\u09AF\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964" });
    }
  });
  const VALID_ESCALATION_STATUSES = ["open", "contacted", "resolved"];
  function handleListEscalations(_req, res) {
    res.json({
      escalations: store.escalations,
      openCount: store.escalations.filter((e) => e.status === "open").length
    });
  }
  function handleUpdateEscalation(req, res) {
    const idx = store.escalations.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "\u09B0\u09C7\u0995\u09B0\u09CD\u09A1 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    const existing = store.escalations[idx];
    const b = req.body ?? {};
    const status = VALID_ESCALATION_STATUSES.includes(b.status) ? b.status : existing.status;
    const updated = {
      ...existing,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      status,
      phone: typeof b.phone === "string" ? normalizePhoneField(b.phone) : existing.phone,
      teamNote: typeof b.teamNote === "string" ? b.teamNote.trim().slice(0, 400) : existing.teamNote
    };
    store.escalations[idx] = updated;
    saveStore();
    res.json(updated);
  }
  function handleDeleteEscalation(req, res) {
    const before = store.escalations.length;
    store.escalations = store.escalations.filter((e) => e.id !== req.params.id);
    if (store.escalations.length === before) {
      res.status(404).json({ error: "\u09B0\u09C7\u0995\u09B0\u09CD\u09A1 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    saveStore();
    res.json({ ok: true });
  }
  app.get("/api/escalations", handleListEscalations);
  app.put("/api/escalations/:id", handleUpdateEscalation);
  app.delete("/api/escalations/:id", handleDeleteEscalation);
  app.get("/api/mobile/escalations", requireMobileToken, handleListEscalations);
  app.put("/api/mobile/escalations/:id", requireMobileToken, handleUpdateEscalation);
  app.delete("/api/mobile/escalations/:id", requireMobileToken, handleDeleteEscalation);
  let cachedUpdateMeta = null;
  const UPDATE_CACHE_MS = 12e4;
  function getLocalGradleVersion() {
    try {
      const gradlePath = path2.resolve(process.cwd(), "android-apk/app/build.gradle.kts");
      const raw = fs2.readFileSync(gradlePath, "utf8");
      const codeMatch = raw.match(/versionCode\s*=\s*(\d+)/);
      const nameMatch = raw.match(/versionName\s*=\s*"([^"]+)"/);
      return {
        versionCode: codeMatch ? Number(codeMatch[1]) : 1,
        versionName: nameMatch ? nameMatch[1] : "1.0.0"
      };
    } catch {
      return { versionCode: 1, versionName: "1.0.0" };
    }
  }
  async function fetchLatestReleaseMeta(forceRefresh = false) {
    if (!forceRefresh && cachedUpdateMeta && Date.now() - cachedUpdateMeta.fetchedAt < UPDATE_CACHE_MS) {
      return cachedUpdateMeta;
    }
    const repo = (process.env.GITHUB_REPO || "techpointitbd-star/BARTA-AUTO").trim();
    const ghToken = (process.env.GITHUB_TOKEN || "").trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || "").trim();
    const validDirectOverride = directOverrideUrl.startsWith("https://") ? directOverrideUrl : "";
    const localVer = getLocalGradleVersion();
    const envCode = Number(process.env.APP_LATEST_VERSION_CODE || 0);
    const envName = (process.env.APP_LATEST_VERSION_NAME || "").trim();
    const fallbackReleaseUrl = `https://github.com/${repo}/releases/latest`;
    let meta = {
      fetchedAt: Date.now(),
      versionCode: envCode > 0 ? envCode : localVer.versionCode,
      versionName: envName || localVer.versionName,
      tagName: `v${envName || localVer.versionName}`,
      releaseNotes: "v2.0.0: Obsidian \u09A1\u09BE\u09B0\u09CD\u0995 UI, \u09AB\u09C1\u09B2 \u0985\u099F\u09CB\u09AE\u09C7\u09B6\u09A8 \u0995\u09A8\u09CD\u099F\u09CD\u09B0\u09CB\u09B2 \u0993 \u09B9\u09CB\u09AE/\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u0995\u09C1\u09B0\u09BF\u09AF\u09BC\u09BE\u09B0 \u09AC\u09C1\u0995\u09BF\u0982\u0964",
      githubReleaseUrl: fallbackReleaseUrl,
      assetApiUrl: null,
      browserDownloadUrl: validDirectOverride || null,
      sizeBytes: 0,
      publishedAt: null,
      canDirectDownload: Boolean(validDirectOverride)
    };
    try {
      const headers = {
        Accept: "application/vnd.github+json",
        "User-Agent": "barta-auto-server"
      };
      if (ghToken) {
        headers.Authorization = `Bearer ${ghToken}`;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8e3);
      const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
        signal: controller.signal
      });
      clearTimeout(timer);
      if (ghRes.ok) {
        const rel = await ghRes.json();
        const bodyText = rel.body || "";
        const codeInBody = bodyText.match(/VERSION_CODE\s*[:=]\s*(\d+)/i);
        const codeInTag = (rel.tag_name || "").match(/[-_]b(\d+)$/i);
        const parsedCode = codeInBody ? Number(codeInBody[1]) : codeInTag ? Number(codeInTag[1]) : envCode > 0 ? envCode : localVer.versionCode;
        const cleanTagName = (rel.tag_name || "").replace(/^v/i, "").replace(/[-_]b\d+$/i, "").trim();
        const apkAsset = (rel.assets || []).find((a) => (a.name || "").toLowerCase().endsWith(".apk"));
        const cleanNotes = bodyText.replace(/VERSION_CODE\s*[:=]\s*\d+/gi, "").trim().slice(0, 500);
        meta = {
          fetchedAt: Date.now(),
          versionCode: parsedCode > 0 ? parsedCode : localVer.versionCode,
          versionName: cleanTagName || envName || localVer.versionName,
          tagName: rel.tag_name || `v${localVer.versionName}`,
          releaseNotes: cleanNotes || meta.releaseNotes,
          githubReleaseUrl: rel.html_url || fallbackReleaseUrl,
          assetApiUrl: apkAsset?.url || null,
          browserDownloadUrl: validDirectOverride || apkAsset?.browser_download_url || null,
          sizeBytes: apkAsset?.size || 0,
          publishedAt: rel.published_at || null,
          canDirectDownload: Boolean(validDirectOverride || apkAsset && (ghToken || apkAsset.browser_download_url))
        };
      }
    } catch {
    }
    cachedUpdateMeta = meta;
    return meta;
  }
  app.get("/api/app-update/latest", async (req, res) => {
    const force = req.query.refresh === "1";
    const meta = await fetchLatestReleaseMeta(force);
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
    const host = req.headers.host || `localhost:${PORT}`;
    const envAppUrl = process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL) ? process.env.APP_URL.replace(/\/$/, "") : "";
    const baseUrl = envAppUrl || `${proto}://${host}`;
    res.json({
      versionCode: meta.versionCode,
      versionName: meta.versionName,
      tagName: meta.tagName,
      releaseNotes: meta.releaseNotes,
      downloadUrl: `${baseUrl}/api/app-update/apk`,
      githubReleaseUrl: meta.githubReleaseUrl,
      canDirectDownload: meta.canDirectDownload,
      sizeBytes: meta.sizeBytes,
      publishedAt: meta.publishedAt
    });
  });
  app.get("/api/app-update/apk", async (_req, res) => {
    const meta = await fetchLatestReleaseMeta(false);
    const ghToken = (process.env.GITHUB_TOKEN || "").trim();
    const directOverrideUrl = (process.env.APP_UPDATE_APK_URL || "").trim();
    try {
      const targetUrl = directOverrideUrl.startsWith("https://") ? directOverrideUrl : ghToken && meta.assetApiUrl ? meta.assetApiUrl : meta.browserDownloadUrl;
      if (!targetUrl) {
        res.status(404).json({
          error: "\u098F\u0996\u09A8\u09CB \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1\u09C7\u09B0 APK \u09B0\u09BF\u09B2\u09BF\u099C \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 GitHub \u09B0\u09BF\u09AA\u09CB\u099C\u09BF\u099F\u09B0\u09BF\u099F\u09BF Private \u09B9\u09B2\u09C7 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7 GITHUB_TOKEN \u09A6\u09BF\u09A8 \u0985\u09A5\u09AC\u09BE Releases \u09A5\u09C7\u0995\u09C7 \u098F\u0995\u09AC\u09BE\u09B0 \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u0995\u09B0\u09C1\u09A8\u0964",
          githubReleaseUrl: meta.githubReleaseUrl
        });
        return;
      }
      const headers = {
        "User-Agent": "barta-auto-server"
      };
      if (ghToken && targetUrl === meta.assetApiUrl) {
        headers.Authorization = `Bearer ${ghToken}`;
        headers.Accept = "application/octet-stream";
      } else {
        headers.Accept = "application/vnd.android.package-archive, application/octet-stream, */*";
      }
      const upstream = await fetch(targetUrl, {
        headers,
        redirect: "follow"
      });
      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          error: "GitHub \u09A5\u09C7\u0995\u09C7 APK \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964 \u09B0\u09BF\u09AA\u09CB\u099C\u09BF\u099F\u09B0\u09BF Private \u09B9\u09B2\u09C7 GitHub Token \u09B8\u09C7\u099F \u0995\u09B0\u09C1\u09A8 \u0985\u09A5\u09AC\u09BE \u09A8\u09BF\u099A\u09C7\u09B0 \u09B2\u09BF\u0982\u0995 \u09A5\u09C7\u0995\u09C7 \u09B0\u09BF\u09B2\u09BF\u099C \u09AA\u09C7\u099C \u0996\u09C1\u09B2\u09C1\u09A8\u0964",
          githubReleaseUrl: meta.githubReleaseUrl
        });
        return;
      }
      res.setHeader("Content-Type", "application/vnd.android.package-archive");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="barta-auto-v${meta.versionName}.apk"`
      );
      const contentLen = upstream.headers.get("content-length");
      if (contentLen) {
        res.setHeader("Content-Length", contentLen);
      }
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      console.error("APK update proxy error:", err);
      res.status(502).json({
        error: "APK \u0986\u09AA\u09A1\u09C7\u099F \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09B8\u0982\u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964",
        githubReleaseUrl: meta.githubReleaseUrl
      });
    }
  });
  app.get("/healthz", (_req, res) => {
    res.status(200).send("ok");
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path2.basename(filePath);
          if (base === "index.html" || base === "sw.js" || base === "manifest.webmanifest" || base.startsWith("workbox-")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
          }
        }
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Barta Auto server running on http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
