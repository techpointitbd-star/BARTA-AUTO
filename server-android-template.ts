import JSZip from 'jszip';

export interface AndroidProjectOptions {
  shopName: string;
  webhookUrl: string;
  allowWhatsapp: boolean;
  allowMessenger: boolean;
  ignoreGroups: boolean;
  cooldownSeconds: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r|\n/g, ' ');
}

export async function buildAndroidProjectZip(opts: AndroidProjectOptions): Promise<Buffer> {
  const zip = new JSZip();
  const root = zip.folder('barta-auto-android-apk');
  if (!root) {
    throw new Error('Failed to initialize ZIP archive.');
  }

  const safeShopName = opts.shopName.trim() || 'বার্তা অটো শপ';
  const safeUrl = opts.webhookUrl.trim();
  const cooldownMs = Math.max(0, opts.cooldownSeconds) * 1000;

  root.file(
    'settings.gradle.kts',
    `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "BartaAuto"
include(":app")
`
  );

  root.file(
    'build.gradle.kts',
    `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`
  );

  root.file(
    'gradle.properties',
    `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`
  );

  root.file(
    '.github/workflows/build-apk.yml',
    `name: Build Barta Auto APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout project
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.10.2'

      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: barta-auto-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          retention-days: 30
`
  );

  root.file(
    'app/build.gradle.kts',
    `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.bartaauto.bridge"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bartaauto.bridge"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
`
  );

  root.file(
    'app/src/main/AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false"
        android:theme="@style/Theme.BartaAuto">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".BartaNotificationService"
            android:label="@string/service_label"
            android:exported="true"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>

    </application>
</manifest>
`
  );

  root.file(
    'app/src/main/res/values/strings.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">বার্তা অটো</string>
    <string name="service_label">বার্তা অটো নোটিফিকেশন রিপ্লাই</string>
    <string name="default_shop_name">${escapeXml(safeShopName)}</string>
    <string name="default_webhook_url">${escapeXml(safeUrl)}</string>
</resources>
`
  );

  root.file(
    'app/src/main/res/values/colors.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="bg_canvas">#F8FAFC</color>
    <color name="surface">#FFFFFF</color>
    <color name="border_subtle">#E2E8F0</color>
    <color name="text_primary">#0F172A</color>
    <color name="text_secondary">#64748B</color>
    <color name="brand_teal">#0F766E</color>
    <color name="brand_teal_soft">#F0FDFA</color>
    <color name="status_warn">#B45309</color>
    <color name="status_error">#B91C1C</color>
</resources>
`
  );

  root.file(
    'app/src/main/res/values/styles.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.BartaAuto" parent="Theme.AppCompat.Light.NoActionBar">
        <item name="colorPrimary">@color/brand_teal</item>
        <item name="colorPrimaryDark">@color/brand_teal</item>
        <item name="colorAccent">@color/brand_teal</item>
        <item name="android:windowBackground">@color/bg_canvas</item>
        <item name="android:statusBarColor">@color/surface</item>
        <item name="android:windowLightStatusBar">true</item>
    </style>
</resources>
`
  );

  root.file(
    'app/src/main/res/layout/activity_main.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<ScrollView xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@color/bg_canvas"
    android:fillViewport="true">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        android:padding="20dp">

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="বার্তা অটো"
            android:textColor="@color/text_primary"
            android:textSize="24sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/tvShopName"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="2dp"
            android:text="@string/default_shop_name"
            android:textColor="@color/text_secondary"
            android:textSize="14sp" />

        <!-- Permission Card -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="20dp"
            android:background="@color/surface"
            android:orientation="vertical"
            android:padding="16dp">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="নোটিফিকেশন অ্যাক্সেস অবস্থা"
                android:textColor="@color/text_secondary"
                android:textSize="12sp" />

            <TextView
                android:id="@+id/tvPermissionStatus"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:layout_marginTop="4dp"
                android:text="যাচাই করা হচ্ছে..."
                android:textColor="@color/text_primary"
                android:textSize="16sp"
                android:textStyle="bold" />

            <Button
                android:id="@+id/btnOpenPermission"
                android:layout_width="match_parent"
                android:layout_height="48dp"
                android:layout_marginTop="12dp"
                android:backgroundTint="@color/brand_teal"
                android:text="নোটিফিকেশন পারমিশন চালু করুন"
                android:textAllCaps="false"
                android:textColor="@color/surface"
                android:textSize="14sp" />

            <Button
                android:id="@+id/btnBatterySettings"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:layout_marginTop="8dp"
                android:backgroundTint="@color/bg_canvas"
                android:text="ব্যাটারি অপ্টিমাইজেশন বন্ধ করুন (ব্যাকগ্রাউন্ড)"
                android:textAllCaps="false"
                android:textColor="@color/text_primary"
                android:textSize="13sp" />
        </LinearLayout>

        <!-- Controls Card -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:background="@color/surface"
            android:orientation="vertical"
            android:padding="16dp">

            <Switch
                android:id="@+id/swEnabled"
                android:layout_width="match_parent"
                android:layout_height="48dp"
                android:text="অটো-রিপ্লাই চালু রাখুন"
                android:textColor="@color/text_primary"
                android:textSize="15sp"
                android:textStyle="bold" />

            <CheckBox
                android:id="@+id/cbWhatsapp"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:text="WhatsApp ও WhatsApp Business"
                android:textColor="@color/text_primary"
                android:textSize="14sp" />

            <CheckBox
                android:id="@+id/cbMessenger"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:text="Facebook Messenger"
                android:textColor="@color/text_primary"
                android:textSize="14sp" />

            <CheckBox
                android:id="@+id/cbIgnoreGroups"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:text="গ্রুপ চ্যাটের মেসেজ বাদ দিন"
                android:textColor="@color/text_primary"
                android:textSize="14sp" />
        </LinearLayout>

        <!-- Webhook URL Card -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:background="@color/surface"
            android:orientation="vertical"
            android:padding="16dp">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="সংযুক্ত সার্ভার লিংক (আগে থেকেই সেট করা আছে)"
                android:textColor="@color/text_secondary"
                android:textSize="12sp" />

            <EditText
                android:id="@+id/etWebhookUrl"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="8dp"
                android:background="@color/bg_canvas"
                android:inputType="textUri"
                android:padding="12dp"
                android:textColor="@color/text_primary"
                android:textSize="12sp" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="10dp"
                android:orientation="horizontal">

                <Button
                    android:id="@+id/btnSaveUrl"
                    android:layout_width="0dp"
                    android:layout_height="46dp"
                    android:layout_marginEnd="6dp"
                    android:layout_weight="1"
                    android:backgroundTint="@color/text_primary"
                    android:text="লিংক সেভ করুন"
                    android:textAllCaps="false"
                    android:textColor="@color/surface"
                    android:textSize="13sp" />

                <Button
                    android:id="@+id/btnTestConnection"
                    android:layout_width="0dp"
                    android:layout_height="46dp"
                    android:layout_marginStart="6dp"
                    android:layout_weight="1"
                    android:backgroundTint="@color/brand_teal"
                    android:text="কানেকশন টেস্ট"
                    android:textAllCaps="false"
                    android:textColor="@color/surface"
                    android:textSize="13sp" />
            </LinearLayout>

            <TextView
                android:id="@+id/tvTestResult"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="10dp"
                android:textColor="@color/text_secondary"
                android:textSize="13sp"
                android:visibility="gone" />
        </LinearLayout>

        <!-- Last Activity Card -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:background="@color/surface"
            android:orientation="vertical"
            android:padding="16dp">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="সর্বশেষ অটো-রিপ্লাই"
                android:textColor="@color/text_secondary"
                android:textSize="12sp" />

            <TextView
                android:id="@+id/tvLastReply"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="6dp"
                android:text="এখনো কোনো নোটিফিকেশনে রিপ্লাই পাঠানো হয়নি।"
                android:textColor="@color/text_primary"
                android:textSize="13sp" />
        </LinearLayout>

    </LinearLayout>
</ScrollView>
`
  );

  root.file(
    'app/src/main/java/com/bartaauto/bridge/Prefs.kt',
    `package com.bartaauto.bridge

import android.content.Context

object Prefs {
    private const val FILE = "barta_auto_prefs"
    const val ACTION_REPLY_LOGGED = "com.bartaauto.bridge.REPLY_LOGGED"

    private const val KEY_ENABLED = "enabled"
    private const val KEY_WHATSAPP = "allow_whatsapp"
    private const val KEY_MESSENGER = "allow_messenger"
    private const val KEY_IGNORE_GROUPS = "ignore_groups"
    private const val KEY_WEBHOOK_URL = "webhook_url"
    private const val KEY_LAST_REPLY = "last_reply"
    private const val KEY_COOLDOWN_MS = "cooldown_ms"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ENABLED, true)
    fun setEnabled(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_ENABLED, value).apply()

    fun allowWhatsapp(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_WHATSAPP, ${opts.allowWhatsapp})
    fun setAllowWhatsapp(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_WHATSAPP, value).apply()

    fun allowMessenger(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_MESSENGER, ${opts.allowMessenger})
    fun setAllowMessenger(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_MESSENGER, value).apply()

    fun ignoreGroups(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_IGNORE_GROUPS, ${opts.ignoreGroups})
    fun setIgnoreGroups(ctx: Context, value: Boolean) = prefs(ctx).edit().putBoolean(KEY_IGNORE_GROUPS, value).apply()

    fun cooldownMs(ctx: Context): Long = prefs(ctx).getLong(KEY_COOLDOWN_MS, ${cooldownMs}L)

    fun webhookUrl(ctx: Context): String {
        val saved = prefs(ctx).getString(KEY_WEBHOOK_URL, null)
        return if (!saved.isNullOrBlank()) saved else "${escapeKotlinString(safeUrl)}"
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

  root.file(
    'app/src/main/java/com/bartaauto/bridge/BartaNotificationService.kt',
    `package com.bartaauto.bridge

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Build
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
    private val sentReplies = ConcurrentHashMap<String, Long>()

    override fun onListenerConnected() {
        super.onListenerConnected()
        if (Prefs.lastReply(this).isBlank()) {
            recordStatus("লিসেনার চালু হয়েছে — নতুন মেসেজের অপেক্ষায়")
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (!Prefs.isEnabled(this)) return

        val pkg = sbn.packageName ?: return
        val isWhatsapp = pkg == "com.whatsapp" || pkg == "com.whatsapp.w4b"
        val isMessenger = pkg == "com.facebook.orca" || pkg == "com.facebook.mlite"
        if (!isWhatsapp && !isMessenger) return
        if (isWhatsapp && !Prefs.allowWhatsapp(this)) return
        if (isMessenger && !Prefs.allowMessenger(this)) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = notification.extras ?: return
        val extracted = extractSenderAndMessage(extras)
        if (extracted == null) {
            recordStatus("স্কিপ ($pkg): নোটিফিকেশনে মেসেজ টেক্সট পাওয়া যায়নি (লক স্ক্রিনে প্রিভিউ অন আছে কি না দেখুন)")
            return
        }

        val sender = extracted.first
        val message = extracted.second

        if (isSystemPlaceholder(message)) return

        val isGroup = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        } else {
            false
        }
        if (isGroup && Prefs.ignoreGroups(this)) {
            recordStatus("স্কিপ ($sender): গ্রুপ চ্যাটের মেসেজ বাদ দেওয়া হয়েছে")
            return
        }

        val now = System.currentTimeMillis()
        val lastSent = sentReplies[message]
        if (lastSent != null && now - lastSent < 30_000L) return

        val replyAction = findReplyAction(notification)
        if (replyAction == null) {
            recordStatus("স্কিপ ($sender · $pkg): এই নোটিফিকেশনে Direct Reply বাটন নেই")
            return
        }

        val dedupKey = "$pkg|$sender|$message"
        val lastSame = recentMessages[dedupKey]
        if (lastSame != null && now - lastSame < 10_000L) return
        recentMessages[dedupKey] = now

        val cooldownMs = Prefs.cooldownMs(this)
        val senderKey = "$pkg|$sender"
        val lastReplyAt = senderCooldowns[senderKey]
        if (cooldownMs > 0L && lastReplyAt != null && now - lastReplyAt < cooldownMs) {
            recordStatus("বিরতি ($sender): কিছুক্ষণ আগেই রিপ্লাই পাঠানো হয়েছে")
            return
        }
        senderCooldowns[senderKey] = now

        if (recentMessages.size > 300) recentMessages.clear()
        if (senderCooldowns.size > 300) senderCooldowns.clear()
        if (sentReplies.size > 300) sentReplies.clear()

        val targetUrl = Prefs.webhookUrl(this)
        if (!targetUrl.startsWith("https://")) {
            recordStatus("ত্রুটি: সঠিক https:// সার্ভার লিংক সেট করা নেই")
            return
        }

        recordStatus("মেসেজ পাওয়া গেছে ($sender): $message — উত্তর আনা হচ্ছে...")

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
                val bodyStream = if (code in 200..299) conn.inputStream else conn.errorStream
                val responseText = bodyStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()

                if (code !in 200..299) {
                    recordStatus("সার্ভার ত্রুটি ($code): \${responseText.take(120)}")
                    return@execute
                }

                val json = JSONObject(responseText)
                val skipped = json.optBoolean("skipped", false)
                val replyText = json.optString("reply", "").trim()

                if (skipped) {
                    recordStatus("সার্ভার স্কিপ করেছে ($sender): \${json.optString("reason")}")
                    return@execute
                }

                if (replyText.isNotEmpty()) {
                    sentReplies[replyText] = System.currentTimeMillis()
                    sendDirectReply(replyAction, replyText)
                    recordStatus("সফল ($sender)\\nমেসেজ: $message\\nরিপ্লাই: $replyText")
                } else {
                    recordStatus("সার্ভার থেকে খালি রিপ্লাই এসেছে ($sender)")
                }
            } catch (e: Exception) {
                recordStatus("ত্রুটি ($sender): \${e.message ?: "অজানা সমস্যা"}")
            }
        }
    }

    private fun extractSenderAndMessage(extras: Bundle): Pair<String, String>? {
        val defaultTitle = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val convTitle = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()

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

        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val plainText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val text = plainText.ifEmpty { bigText }
        val sender = defaultTitle.ifEmpty { convTitle }
        if (sender.isNotEmpty() && text.isNotEmpty()) {
            return Pair(sender, text)
        }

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
`
  );

  root.file(
    'app/src/main/java/com/bartaauto/bridge/MainActivity.kt',
    `package com.bartaauto.bridge

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()

    private lateinit var tvPermissionStatus: TextView
    private lateinit var tvLastReply: TextView
    private lateinit var tvTestResult: TextView
    private lateinit var etWebhookUrl: EditText
    private lateinit var swEnabled: Switch
    private lateinit var cbWhatsapp: CheckBox
    private lateinit var cbMessenger: CheckBox
    private lateinit var cbIgnoreGroups: CheckBox

    private val replyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            refreshLastReply()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvPermissionStatus = findViewById(R.id.tvPermissionStatus)
        tvLastReply = findViewById(R.id.tvLastReply)
        tvTestResult = findViewById(R.id.tvTestResult)
        etWebhookUrl = findViewById(R.id.etWebhookUrl)
        swEnabled = findViewById(R.id.swEnabled)
        cbWhatsapp = findViewById(R.id.cbWhatsapp)
        cbMessenger = findViewById(R.id.cbMessenger)
        cbIgnoreGroups = findViewById(R.id.cbIgnoreGroups)

        swEnabled.isChecked = Prefs.isEnabled(this)
        cbWhatsapp.isChecked = Prefs.allowWhatsapp(this)
        cbMessenger.isChecked = Prefs.allowMessenger(this)
        cbIgnoreGroups.isChecked = Prefs.ignoreGroups(this)
        etWebhookUrl.setText(Prefs.webhookUrl(this))

        swEnabled.setOnCheckedChangeListener { _, isChecked -> Prefs.setEnabled(this, isChecked) }
        cbWhatsapp.setOnCheckedChangeListener { _, isChecked -> Prefs.setAllowWhatsapp(this, isChecked) }
        cbMessenger.setOnCheckedChangeListener { _, isChecked -> Prefs.setAllowMessenger(this, isChecked) }
        cbIgnoreGroups.setOnCheckedChangeListener { _, isChecked -> Prefs.setIgnoreGroups(this, isChecked) }

        findViewById<Button>(R.id.btnOpenPermission).setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }

        findViewById<Button>(R.id.btnBatterySettings).setOnClickListener {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_SETTINGS))
            }
        }

        findViewById<Button>(R.id.btnSaveUrl).setOnClickListener {
            val url = etWebhookUrl.text.toString().trim()
            if (!url.startsWith("https://")) {
                Toast.makeText(this, "সঠিক https:// লিংক দিন", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            Prefs.setWebhookUrl(this, url)
            Toast.makeText(this, "লিংক সংরক্ষণ হয়েছে", Toast.LENGTH_SHORT).show()
        }

        findViewById<Button>(R.id.btnTestConnection).setOnClickListener {
            runConnectionTest()
        }

        val filter = IntentFilter(Prefs.ACTION_REPLY_LOGGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(replyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(replyReceiver, filter)
        }
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionStatus()
        refreshLastReply()
    }

    override fun onDestroy() {
        unregisterReceiver(replyReceiver)
        executor.shutdown()
        super.onDestroy()
    }

    private fun isNotificationAccessGranted(): Boolean {
        val cn = ComponentName(this, BartaNotificationService::class.java)
        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners")
        return flat != null && flat.contains(cn.flattenToString())
    }

    private fun refreshPermissionStatus() {
        if (isNotificationAccessGranted()) {
            tvPermissionStatus.text = "চালু আছে — অটো-রিপ্লাইয়ের জন্য প্রস্তুত"
            tvPermissionStatus.setTextColor(getColor(R.color.brand_teal))
        } else {
            tvPermissionStatus.text = "বন্ধ আছে — নিচের বাটনে চাপ দিয়ে চালু করুন"
            tvPermissionStatus.setTextColor(getColor(R.color.status_warn))
        }
    }

    private fun refreshLastReply() {
        val last = Prefs.lastReply(this)
        if (last.isNotBlank()) {
            tvLastReply.text = last
        }
    }

    private fun runConnectionTest() {
        val targetUrl = etWebhookUrl.text.toString().trim()
        if (!targetUrl.startsWith("https://")) {
            showTestMessage("সঠিক https:// লিংক দিন", isError = true)
            return
        }
        Prefs.setWebhookUrl(this, targetUrl)
        showTestMessage("সার্ভারের সাথে যাচাই করা হচ্ছে...", isError = false)

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", "com.whatsapp")
                    put("sender", "Android APK টেস্ট")
                    put("message", "ভাইয়া স্মার্টওয়াচের দাম কত?")
                    put("isTest", true)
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
                val contentType = (conn.contentType ?: "").lowercase()
                val finalUrl = conn.url?.toString() ?: ""
                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()

                runOnUiThread {
                    if (finalUrl.contains("accounts.google.com") || contentType.contains("text/html") || body.trimStart().startsWith("<")) {
                        showTestMessage(
                            "সার্ভার লগইন পেজ ফেরত দিয়েছে — এটি প্রিভিউ লিংক। অ্যাপটি Publish করে সেই পাবলিক লিংকটি কপি করে বসান।",
                            isError = true
                        )
                        return@runOnUiThread
                    }
                    if (code in 200..299) {
                        try {
                            val json = JSONObject(body)
                            val skipped = json.optBoolean("skipped", false)
                            val reply = json.optString("reply", "").trim()
                            if (skipped) {
                                showTestMessage("সার্ভার মেসেজ স্কিপ করেছে: \${json.optString("reason")}", isError = true)
                            } else if (reply.isNotEmpty()) {
                                showTestMessage("সংযোগ সফল!\\n$reply", isError = false)
                            } else {
                                showTestMessage("সার্ভার থেকে কোনো রিপ্লাই টেক্সট আসেনি: $body", isError = true)
                            }
                        } catch (_: Exception) {
                            showTestMessage("সার্ভার থেকে সঠিক JSON আসেনি ($code): \${body.take(120)}", isError = true)
                        }
                    } else {
                        showTestMessage("ত্রুটি ($code): \${body.take(160)}", isError = true)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    showTestMessage("সংযোগ করা যায়নি: \${e.message}", isError = true)
                }
            }
        }
    }

    private fun showTestMessage(text: String, isError: Boolean) {
        tvTestResult.visibility = View.VISIBLE
        tvTestResult.text = text
        tvTestResult.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))
    }
}
`
  );

  root.file(
    'README_BANGLA.md',
    `# বার্তা অটো — নিজস্ব Android APK প্রজেক্ট

এই ফোল্ডারে আপনার দোকানের (${safeShopName}) জন্য সম্পূর্ণ প্রস্তুত Android Studio (Kotlin) প্রজেক্ট দেওয়া আছে। আপনার স্টোরের লাইভ Webhook URL এবং টোকেন আগে থেকেই যুক্ত করা হয়েছে—কোনো কোড এডিট করতে হবে না!

## উপায় ১: কম্পিউটারে ভারী সফটওয়্যার ছাড়াই APK বানান (সবচেয়ে সহজ)
১. GitHub-এ একটি ফ্রি নতুন প্রাইভেট Repository তৈরি করুন।
২. এই ZIP-এর ভেতরের সব ফাইল সেখানে আপলোড করুন (সতর্ক থাকুন যেন \`.github/workflows/build-apk.yml\` ফাইলটিও আপলোড হয়)।
৩. Repository-এর **Actions** ট্যাবে যান → **Build Barta Auto APK** স্বয়ংক্রিয়ভাবে চালু হবে।
৪. ২–৩ মিনিট পর বিল্ড শেষ হলে **Artifacts → barta-auto-apk** থেকে সরাসরি ইনস্টলযোগ্য \`app-debug.apk\` ডাউনলোড করুন!

## উপায় ২: Android Studio দিয়ে APK বানান
১. Android Studio-তে এই \`barta-auto-android-apk\` ফোল্ডারটি Open করুন।
২. Gradle sync শেষ হলে মেনু থেকে **Build → Build Bundle(s) / APK(s) → Build APK(s)** চাপুন।
৩. তৈরি হওয়া \`app/build/outputs/apk/debug/app-debug.apk\` ফাইলটি ফোনে ইনস্টল করুন।

## ফোনে ইনস্টল করার পর (১ মিনিটের কাজ)
১. অ্যাপটি খুলে **"নোটিফিকেশন পারমিশন চালু করুন"** বাটনে চাপ দিয়ে **বার্তা অটো** অনুমোদন করুন।
২. Xiaomi / Samsung / Oppo / Vivo ফোনে **"ব্যাটারি অপ্টিমাইজেশন বন্ধ করুন"** বাটনে চাপ দিয়ে **Unrestricted / No restrictions** সেট করুন, যাতে স্ক্রিন বন্ধ থাকলেও ২৪ ঘণ্টা অটো-রিপ্লাই চালু থাকে।
৩. **"কানেকশন টেস্ট"** বাটনে চাপ দিয়ে যাচাই করুন। ব্যস—এখন হোয়াটসঅ্যাপ ও মেসেঞ্জারে নোটিফিকেশন আসা মাত্র অটো-রিপ্লাই চলে যাবে!
`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
