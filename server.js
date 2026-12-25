// server.ts
import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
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
async function buildAndroidProjectZip(opts) {
  const zip = new JSZip();
  const root = zip.folder("barta-auto-android-apk");
  if (!root) {
    throw new Error("Failed to initialize ZIP archive.");
  }
  const safeShopName = opts.shopName.trim() || "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u09B6\u09AA";
  const safeUrl = opts.webhookUrl.trim();
  const cooldownMs = Math.max(0, opts.cooldownSeconds) * 1e3;
  root.file(
    "settings.gradle.kts",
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
    "build.gradle.kts",
    `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`
  );
  root.file(
    "gradle.properties",
    `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`
  );
  root.file(
    ".github/workflows/build-apk.yml",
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
    "app/build.gradle.kts",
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
    "app/src/main/AndroidManifest.xml",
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
    "app/src/main/res/values/strings.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB</string>
    <string name="service_label">\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987</string>
    <string name="default_shop_name">${escapeXml(safeShopName)}</string>
    <string name="default_webhook_url">${escapeXml(safeUrl)}</string>
</resources>
`
  );
  root.file(
    "app/src/main/res/values/colors.xml",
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
    "app/src/main/res/values/styles.xml",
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
    "app/src/main/res/layout/activity_main.xml",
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
            android:text="\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB"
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
                android:text="\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u0985\u09CD\u09AF\u09BE\u0995\u09CD\u09B8\u09C7\u09B8 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE"
                android:textColor="@color/text_secondary"
                android:textSize="12sp" />

            <TextView
                android:id="@+id/tvPermissionStatus"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:layout_marginTop="4dp"
                android:text="\u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7..."
                android:textColor="@color/text_primary"
                android:textSize="16sp"
                android:textStyle="bold" />

            <Button
                android:id="@+id/btnOpenPermission"
                android:layout_width="match_parent"
                android:layout_height="48dp"
                android:layout_marginTop="12dp"
                android:backgroundTint="@color/brand_teal"
                android:text="\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"
                android:textAllCaps="false"
                android:textColor="@color/surface"
                android:textSize="14sp" />

            <Button
                android:id="@+id/btnBatterySettings"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:layout_marginTop="8dp"
                android:backgroundTint="@color/bg_canvas"
                android:text="\u09AC\u09CD\u09AF\u09BE\u099F\u09BE\u09B0\u09BF \u0985\u09AA\u09CD\u099F\u09BF\u09AE\u09BE\u0987\u099C\u09C7\u09B6\u09A8 \u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09C1\u09A8 (\u09AC\u09CD\u09AF\u09BE\u0995\u0997\u09CD\u09B0\u09BE\u0989\u09A8\u09CD\u09A1)"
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
                android:text="\u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u099A\u09BE\u09B2\u09C1 \u09B0\u09BE\u0996\u09C1\u09A8"
                android:textColor="@color/text_primary"
                android:textSize="15sp"
                android:textStyle="bold" />

            <CheckBox
                android:id="@+id/cbWhatsapp"
                android:layout_width="match_parent"
                android:layout_height="44dp"
                android:text="WhatsApp \u0993 WhatsApp Business"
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
                android:text="\u0997\u09CD\u09B0\u09C1\u09AA \u099A\u09CD\u09AF\u09BE\u099F\u09C7\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C \u09AC\u09BE\u09A6 \u09A6\u09BF\u09A8"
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
                android:text="\u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B2\u09BF\u0982\u0995 (\u0986\u0997\u09C7 \u09A5\u09C7\u0995\u09C7\u0987 \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u0986\u099B\u09C7)"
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
                    android:text="\u09B2\u09BF\u0982\u0995 \u09B8\u09C7\u09AD \u0995\u09B0\u09C1\u09A8"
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
                    android:text="\u0995\u09BE\u09A8\u09C7\u0995\u09B6\u09A8 \u099F\u09C7\u09B8\u09CD\u099F"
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
                android:text="\u09B8\u09B0\u09CD\u09AC\u09B6\u09C7\u09B7 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987"
                android:textColor="@color/text_secondary"
                android:textSize="12sp" />

            <TextView
                android:id="@+id/tvLastReply"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="6dp"
                android:text="\u098F\u0996\u09A8\u09CB \u0995\u09CB\u09A8\u09CB \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8\u09C7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09A8\u09BF\u0964"
                android:textColor="@color/text_primary"
                android:textSize="13sp" />
        </LinearLayout>

    </LinearLayout>
</ScrollView>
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
    "app/src/main/java/com/bartaauto/bridge/BartaNotificationService.kt",
    `package com.bartaauto.bridge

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
                        val summary = "$time \xB7 $sender\\n\u09AE\u09C7\u09B8\u09C7\u099C: $message\\n\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987: $replyText"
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
`
  );
  root.file(
    "app/src/main/java/com/bartaauto/bridge/MainActivity.kt",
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
                Toast.makeText(this, "\u09B8\u09A0\u09BF\u0995 https:// \u09B2\u09BF\u0982\u0995 \u09A6\u09BF\u09A8", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            Prefs.setWebhookUrl(this, url)
            Toast.makeText(this, "\u09B2\u09BF\u0982\u0995 \u09B8\u0982\u09B0\u0995\u09CD\u09B7\u09A3 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7", Toast.LENGTH_SHORT).show()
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
            tvPermissionStatus.text = "\u099A\u09BE\u09B2\u09C1 \u0986\u099B\u09C7 \u2014 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987\u09AF\u09BC\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4"
            tvPermissionStatus.setTextColor(getColor(R.color.brand_teal))
        } else {
            tvPermissionStatus.text = "\u09AC\u09A8\u09CD\u09A7 \u0986\u099B\u09C7 \u2014 \u09A8\u09BF\u099A\u09C7\u09B0 \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09AF\u09BC\u09C7 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"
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
            showTestMessage("\u09B8\u09A0\u09BF\u0995 https:// \u09B2\u09BF\u0982\u0995 \u09A6\u09BF\u09A8", isError = true)
            return
        }
        Prefs.setWebhookUrl(this, targetUrl)
        showTestMessage("\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09BE \u09B9\u099A\u09CD\u099B\u09C7...", isError = false)

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("app", "com.whatsapp")
                    put("sender", "Android APK \u099F\u09C7\u09B8\u09CD\u099F")
                    put("message", "\u09AD\u09BE\u0987\u09AF\u09BC\u09BE \u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F\u0993\u09AF\u09BC\u09BE\u099A\u09C7\u09B0 \u09A6\u09BE\u09AE \u0995\u09A4?")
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
                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()

                runOnUiThread {
                    if (code in 200..299) {
                        val reply = try {
                            JSONObject(body).optString("reply", "").ifBlank { "\u09B8\u09AB\u09B2\u09AD\u09BE\u09AC\u09C7 \u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!" }
                        } catch (_: Exception) {
                            "\u09B8\u09AB\u09B2\u09AD\u09BE\u09AC\u09C7 \u09B8\u0982\u09AF\u09C1\u0995\u09CD\u09A4 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7!"
                        }
                        showTestMessage("\u09B8\u0982\u09AF\u09CB\u0997 \u09B8\u09AB\u09B2!\\n$reply", isError = false)
                    } else {
                        showTestMessage("\u09A4\u09CD\u09B0\u09C1\u099F\u09BF ($code): $body", isError = true)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    showTestMessage("\u09B8\u0982\u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF: \${e.message}", isError = true)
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
    "README_BANGLA.md",
    `# \u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u2014 \u09A8\u09BF\u099C\u09B8\u09CD\u09AC Android APK \u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F

\u098F\u0987 \u09AB\u09CB\u09B2\u09CD\u09A1\u09BE\u09B0\u09C7 \u0986\u09AA\u09A8\u09BE\u09B0 \u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 (${safeShopName}) \u099C\u09A8\u09CD\u09AF \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4 Android Studio (Kotlin) \u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u0986\u099B\u09C7\u0964 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09CD\u099F\u09CB\u09B0\u09C7\u09B0 \u09B2\u09BE\u0987\u09AD Webhook URL \u098F\u09AC\u0982 \u099F\u09CB\u0995\u09C7\u09A8 \u0986\u0997\u09C7 \u09A5\u09C7\u0995\u09C7\u0987 \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u2014\u0995\u09CB\u09A8\u09CB \u0995\u09CB\u09A1 \u098F\u09A1\u09BF\u099F \u0995\u09B0\u09A4\u09C7 \u09B9\u09AC\u09C7 \u09A8\u09BE!

## \u0989\u09AA\u09BE\u09AF\u09BC \u09E7: \u0995\u09AE\u09CD\u09AA\u09BF\u0989\u099F\u09BE\u09B0\u09C7 \u09AD\u09BE\u09B0\u09C0 \u09B8\u09AB\u099F\u0993\u09AF\u09BC\u09CD\u09AF\u09BE\u09B0 \u099B\u09BE\u09A1\u09BC\u09BE\u0987 APK \u09AC\u09BE\u09A8\u09BE\u09A8 (\u09B8\u09AC\u099A\u09C7\u09AF\u09BC\u09C7 \u09B8\u09B9\u099C)
\u09E7. GitHub-\u098F \u098F\u0995\u099F\u09BF \u09AB\u09CD\u09B0\u09BF \u09A8\u09A4\u09C1\u09A8 \u09AA\u09CD\u09B0\u09BE\u0987\u09AD\u09C7\u099F Repository \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09C1\u09A8\u0964
\u09E8. \u098F\u0987 ZIP-\u098F\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7\u09B0 \u09B8\u09AC \u09AB\u09BE\u0987\u09B2 \u09B8\u09C7\u0996\u09BE\u09A8\u09C7 \u0986\u09AA\u09B2\u09CB\u09A1 \u0995\u09B0\u09C1\u09A8 (\u09B8\u09A4\u09B0\u09CD\u0995 \u09A5\u09BE\u0995\u09C1\u09A8 \u09AF\u09C7\u09A8 \`.github/workflows/build-apk.yml\` \u09AB\u09BE\u0987\u09B2\u099F\u09BF\u0993 \u0986\u09AA\u09B2\u09CB\u09A1 \u09B9\u09AF\u09BC)\u0964
\u09E9. Repository-\u098F\u09B0 **Actions** \u099F\u09CD\u09AF\u09BE\u09AC\u09C7 \u09AF\u09BE\u09A8 \u2192 **Build Barta Auto APK** \u09B8\u09CD\u09AC\u09AF\u09BC\u0982\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09AD\u09BE\u09AC\u09C7 \u099A\u09BE\u09B2\u09C1 \u09B9\u09AC\u09C7\u0964
\u09EA. \u09E8\u2013\u09E9 \u09AE\u09BF\u09A8\u09BF\u099F \u09AA\u09B0 \u09AC\u09BF\u09B2\u09CD\u09A1 \u09B6\u09C7\u09B7 \u09B9\u09B2\u09C7 **Artifacts \u2192 barta-auto-apk** \u09A5\u09C7\u0995\u09C7 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0987\u09A8\u09B8\u09CD\u099F\u09B2\u09AF\u09CB\u0997\u09CD\u09AF \`app-debug.apk\` \u09A1\u09BE\u0989\u09A8\u09B2\u09CB\u09A1 \u0995\u09B0\u09C1\u09A8!

## \u0989\u09AA\u09BE\u09AF\u09BC \u09E8: Android Studio \u09A6\u09BF\u09AF\u09BC\u09C7 APK \u09AC\u09BE\u09A8\u09BE\u09A8
\u09E7. Android Studio-\u09A4\u09C7 \u098F\u0987 \`barta-auto-android-apk\` \u09AB\u09CB\u09B2\u09CD\u09A1\u09BE\u09B0\u099F\u09BF Open \u0995\u09B0\u09C1\u09A8\u0964
\u09E8. Gradle sync \u09B6\u09C7\u09B7 \u09B9\u09B2\u09C7 \u09AE\u09C7\u09A8\u09C1 \u09A5\u09C7\u0995\u09C7 **Build \u2192 Build Bundle(s) / APK(s) \u2192 Build APK(s)** \u099A\u09BE\u09AA\u09C1\u09A8\u0964
\u09E9. \u09A4\u09C8\u09B0\u09BF \u09B9\u0993\u09AF\u09BC\u09BE \`app/build/outputs/apk/debug/app-debug.apk\` \u09AB\u09BE\u0987\u09B2\u099F\u09BF \u09AB\u09CB\u09A8\u09C7 \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8\u0964

## \u09AB\u09CB\u09A8\u09C7 \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09BE\u09B0 \u09AA\u09B0 (\u09E7 \u09AE\u09BF\u09A8\u09BF\u099F\u09C7\u09B0 \u0995\u09BE\u099C)
\u09E7. \u0985\u09CD\u09AF\u09BE\u09AA\u099F\u09BF \u0996\u09C1\u09B2\u09C7 **"\u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u09AA\u09BE\u09B0\u09AE\u09BF\u09B6\u09A8 \u099A\u09BE\u09B2\u09C1 \u0995\u09B0\u09C1\u09A8"** \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09AF\u09BC\u09C7 **\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB** \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09A8 \u0995\u09B0\u09C1\u09A8\u0964
\u09E8. Xiaomi / Samsung / Oppo / Vivo \u09AB\u09CB\u09A8\u09C7 **"\u09AC\u09CD\u09AF\u09BE\u099F\u09BE\u09B0\u09BF \u0985\u09AA\u09CD\u099F\u09BF\u09AE\u09BE\u0987\u099C\u09C7\u09B6\u09A8 \u09AC\u09A8\u09CD\u09A7 \u0995\u09B0\u09C1\u09A8"** \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09AF\u09BC\u09C7 **Unrestricted / No restrictions** \u09B8\u09C7\u099F \u0995\u09B0\u09C1\u09A8, \u09AF\u09BE\u09A4\u09C7 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09A8 \u09AC\u09A8\u09CD\u09A7 \u09A5\u09BE\u0995\u09B2\u09C7\u0993 \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u099A\u09BE\u09B2\u09C1 \u09A5\u09BE\u0995\u09C7\u0964
\u09E9. **"\u0995\u09BE\u09A8\u09C7\u0995\u09B6\u09A8 \u099F\u09C7\u09B8\u09CD\u099F"** \u09AC\u09BE\u099F\u09A8\u09C7 \u099A\u09BE\u09AA \u09A6\u09BF\u09AF\u09BC\u09C7 \u09AF\u09BE\u099A\u09BE\u0987 \u0995\u09B0\u09C1\u09A8\u0964 \u09AC\u09CD\u09AF\u09B8\u2014\u098F\u0996\u09A8 \u09B9\u09CB\u09AF\u09BC\u09BE\u099F\u09B8\u0985\u09CD\u09AF\u09BE\u09AA \u0993 \u09AE\u09C7\u09B8\u09C7\u099E\u09CD\u099C\u09BE\u09B0\u09C7 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 \u0986\u09B8\u09BE \u09AE\u09BE\u09A4\u09CD\u09B0 \u0985\u099F\u09CB-\u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987 \u099A\u09B2\u09C7 \u09AF\u09BE\u09AC\u09C7!
`
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// server.ts
var PORT = Number(process.env.PORT) || 3e3;
var DATA_DIR = path.resolve(process.cwd(), "data");
var STORE_FILE = path.join(DATA_DIR, "store.json");
var MAX_LOGS = 200;
function createDefaultPhoneBridge() {
  return {
    enabled: true,
    pairingToken: crypto.randomBytes(12).toString("hex"),
    ignoreGroups: true,
    cooldownSeconds: 15,
    allowWhatsapp: true,
    allowMessenger: true,
    lastPingAt: null,
    lastSender: null,
    lastApp: null
  };
}
var DEFAULT_STORE = {
  products: [
    {
      id: "prod-1",
      name: "\u09AE\u09CD\u09AF\u09BE\u099F \u09AC\u09CD\u09B2\u09CD\u09AF\u09BE\u0995 \u09B8\u09CD\u09AE\u09BE\u09B0\u09CD\u099F\u0993\u09AF\u09BC\u09BE\u099A Pro S9",
      sku: "SW-S9-BLK",
      category: "\u0997\u09CD\u09AF\u09BE\u099C\u09C7\u099F \u0993 \u0987\u09B2\u09C7\u0995\u099F\u09CD\u09B0\u09A8\u09BF\u0995\u09CD\u09B8",
      price: 2450,
      stock: 18,
      inStock: true,
      shortDescription: "\u09AC\u09CD\u09B2\u09C1\u099F\u09C1\u09A5 \u0995\u09B2\u09BF\u0982, \u09B9\u09BE\u09B0\u09CD\u099F \u09B0\u09C7\u099F \u0993 \u09B8\u09CD\u09B2\u09BF\u09AA \u09AE\u09A8\u09BF\u099F\u09B0, IP68 \u0993\u09AF\u09BC\u09BE\u099F\u09BE\u09B0 \u09B0\u09C7\u099C\u09BF\u09B8\u09CD\u099F\u09CD\u09AF\u09BE\u09A8\u09CD\u099F \u098F\u09AC\u0982 \u098F\u0995\u09AC\u09BE\u09B0 \u099A\u09BE\u09B0\u09CD\u099C\u09C7 \u09EB\u2013\u09ED \u09A6\u09BF\u09A8 \u09AC\u09CD\u09AF\u09BE\u099F\u09BE\u09B0\u09BF \u09AC\u09CD\u09AF\u09BE\u0995\u0986\u09AA\u0964 \u09B8\u09BE\u09A5\u09C7 \u09EC \u09AE\u09BE\u09B8\u09C7\u09B0 \u09B8\u09BE\u09B0\u09CD\u09AD\u09BF\u09B8 \u0993\u09AF\u09BC\u09BE\u09B0\u09C7\u09A8\u09CD\u099F\u09BF\u0964",
      variants: "\u0995\u09BE\u09B2\u09BE\u09B0: \u09AE\u09CD\u09AF\u09BE\u099F \u09AC\u09CD\u09B2\u09CD\u09AF\u09BE\u0995, \u09B8\u09BF\u09B2\u09AD\u09BE\u09B0 | \u09B8\u09CD\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u09AA: \u09B8\u09BF\u09B2\u09BF\u0995\u09A8 \u0993 \u09AE\u09CD\u09AF\u09BE\u0997\u09A8\u09C7\u099F\u09BF\u0995",
      imageUrl: "/src/assets/images/product_smartwatch_1798173543768.jpg"
    },
    {
      id: "prod-2",
      name: "\u0993\u09AF\u09BC\u09CD\u09AF\u09BE\u09B0\u09B2\u09C7\u09B8 \u0987\u09AF\u09BC\u09BE\u09B0\u09AC\u09BE\u09A1\u09B8 ANC Lite",
      sku: "EB-ANC-WHT",
      category: "\u0985\u09A1\u09BF\u0993 \u09A1\u09BF\u09AD\u09BE\u0987\u09B8",
      price: 1650,
      stock: 32,
      inStock: true,
      shortDescription: "\u0985\u09CD\u09AF\u09BE\u0995\u09CD\u099F\u09BF\u09AD \u09A8\u09AF\u09BC\u09C7\u099C \u0995\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8\u09C7\u09B2\u09C7\u09B6\u09A8, \u0995\u09CD\u09B2\u09BF\u09AF\u09BC\u09BE\u09B0 \u0995\u09B2 \u09AE\u09BE\u0987\u0995\u09CD\u09B0\u09CB\u09AB\u09CB\u09A8, \u099F\u09BE\u0987\u09AA-\u09B8\u09BF \u09AB\u09BE\u09B8\u09CD\u099F \u099A\u09BE\u09B0\u09CD\u099C\u09BF\u0982 \u0995\u09C7\u09B8 \u098F\u09AC\u0982 \u098F\u0995\u099F\u09BE\u09A8\u09BE \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u09AA\u09CD\u09B2\u09C7\u09AC\u09CD\u09AF\u09BE\u0995 \u09B8\u09AE\u09AF\u09BC\u0964",
      variants: "\u0995\u09BE\u09B2\u09BE\u09B0: \u09AE\u09CD\u09AF\u09BE\u099F \u09B9\u09CB\u09AF\u09BC\u09BE\u0987\u099F, \u099A\u09BE\u09B0\u0995\u09CB\u09B2 \u09AC\u09CD\u09B2\u09CD\u09AF\u09BE\u0995",
      imageUrl: "/src/assets/images/product_earbuds_1798173543442.jpg"
    },
    {
      id: "prod-3",
      name: "\u09B9\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1\u0995\u09CD\u09B0\u09BE\u09AB\u099F\u09C7\u09A1 \u09B2\u09C7\u09A6\u09BE\u09B0 \u09AC\u09BE\u0987\u09AB\u09CB\u09B2\u09CD\u09A1 \u0993\u09AF\u09BC\u09BE\u09B2\u09C7\u099F",
      sku: "WL-ESP-01",
      category: "\u09AB\u09CD\u09AF\u09BE\u09B6\u09A8 \u0993 \u098F\u0995\u09CD\u09B8\u09C7\u09B8\u09B0\u09BF\u099C",
      price: 890,
      stock: 0,
      inStock: false,
      shortDescription: "\u09E7\u09E6\u09E6% \u0986\u09B8\u09B2 \u09AB\u09C1\u09B2-\u0997\u09CD\u09B0\u09C7\u0987\u09A8 \u0997\u09B0\u09C1\u09B0 \u099A\u09BE\u09AE\u09A1\u09BC\u09BE\u09AF\u09BC \u09A4\u09C8\u09B0\u09BF \u09B8\u09CD\u09B2\u09BF\u09AE \u0993\u09AF\u09BC\u09BE\u09B2\u09C7\u099F\u0964 \u09EC\u099F\u09BF \u0995\u09BE\u09B0\u09CD\u09A1 \u09B8\u09CD\u09B2\u099F, \u09E8\u099F\u09BF \u09A8\u09CB\u099F \u0995\u09AE\u09CD\u09AA\u09BE\u09B0\u09CD\u099F\u09AE\u09C7\u09A8\u09CD\u099F \u098F\u09AC\u0982 RFID \u09B8\u09C1\u09B0\u0995\u09CD\u09B7\u09BE\u0964",
      variants: "\u0995\u09BE\u09B2\u09BE\u09B0: \u09A1\u09BE\u09B0\u09CD\u0995 \u098F\u09B8\u09AA\u09CD\u09B0\u09C7\u09B8\u09CB \u09AC\u09CD\u09B0\u09BE\u0989\u09A8, \u099F\u09CD\u09AF\u09BE\u09A8",
      imageUrl: "/src/assets/images/product_leather_wallet_1798173551397.jpg"
    }
  ],
  settings: {
    shopName: "\u099F\u09C7\u0995\u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09B6\u09AA \u09AC\u09BF\u09A1\u09BF",
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: "\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7 \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u098F\u09AC\u0982 \u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7 \u09E8\u2013\u09E9 \u0995\u09BE\u09B0\u09CD\u09AF\u09A6\u09BF\u09AC\u09B8",
    paymentMethods: "\u0995\u09CD\u09AF\u09BE\u09B6 \u0985\u09A8 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF (\u09AA\u09A3\u09CD\u09AF \u09A6\u09C7\u0996\u09C7 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F), \u09AC\u09BF\u0995\u09BE\u09B6 \u098F\u09AC\u0982 \u09A8\u0997\u09A6",
    orderPhone: "01700-000000",
    replyTone: "friendly",
    fallbackInstruction: "\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0995\u09A8\u09AB\u09BE\u09B0\u09CD\u09AE \u0995\u09B0\u09A4\u09C7 \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09A8\u09BE\u09AE, \u09AA\u09C2\u09B0\u09CD\u09A3 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE \u098F\u09AC\u0982 \u09AE\u09CB\u09AC\u09BE\u0987\u09B2 \u09A8\u09AE\u09CD\u09AC\u09B0 \u099A\u09BE\u0987\u09A4\u09C7 \u09B9\u09AC\u09C7\u0964 \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B8\u09CD\u099F\u0995\u09C7 \u09A8\u09BE \u09A5\u09BE\u0995\u09B2\u09C7 \u09A4\u09BE \u09A8\u09AE\u09CD\u09B0\u09AD\u09BE\u09AC\u09C7 \u099C\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09AA\u09CD\u09B0\u09BF-\u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AC\u09BE \u09AC\u09BF\u0995\u09B2\u09CD\u09AA \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u0995\u09A5\u09BE \u09AC\u09B2\u09AC\u09C7\u09A8\u0964",
    autoReplyEnabled: true
  },
  logs: [],
  phoneBridge: createDefaultPhoneBridge()
};
function ensureStoreFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_FILE)) {
      const fresh = structuredClone(DEFAULT_STORE);
      fresh.phoneBridge = createDefaultPhoneBridge();
      fs.writeFileSync(STORE_FILE, JSON.stringify(fresh, null, 2), "utf-8");
      return fresh;
    }
    const raw = fs.readFileSync(STORE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    const bridge = parsed.phoneBridge ? { ...createDefaultPhoneBridge(), ...parsed.phoneBridge } : createDefaultPhoneBridge();
    if (!bridge.pairingToken) {
      bridge.pairingToken = crypto.randomBytes(12).toString("hex");
    }
    return {
      products: Array.isArray(parsed.products) ? parsed.products : structuredClone(DEFAULT_STORE.products),
      settings: parsed.settings ? { ...DEFAULT_STORE.settings, ...parsed.settings } : structuredClone(DEFAULT_STORE.settings),
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      phoneBridge: bridge
    };
  } catch (err) {
    console.error("Failed to read store.json, using defaults:", err);
    return structuredClone(DEFAULT_STORE);
  }
}
var store = ensureStoreFile();
var recentNotificationHashes = /* @__PURE__ */ new Map();
var senderLastReplyAt = /* @__PURE__ */ new Map();
function saveStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist store.json:", err);
  }
}
function getReadiness() {
  return {
    whatsappConfigured: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    ),
    messengerConfigured: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN),
    verifyTokenConfigured: Boolean(process.env.META_VERIFY_TOKEN),
    notificationSecretConfigured: Boolean(process.env.NOTIFICATION_WEBHOOK_SECRET)
  };
}
function safeCompare(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
var aiClient = null;
function getAiClient() {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return aiClient;
}
var TONE_MAP = {
  friendly: "\u09AC\u09A8\u09CD\u09A7\u09C1\u09A4\u09CD\u09AC\u09AA\u09C2\u09B0\u09CD\u09A3, \u0986\u09A8\u09CD\u09A4\u09B0\u09BF\u0995 \u098F\u09AC\u0982 \u09AA\u09CD\u09B0\u09AB\u09C7\u09B6\u09A8\u09BE\u09B2 \u09AC\u09BE\u0982\u09B2\u09BE (\u09B8\u09BE\u09B2\u09BE\u09AE \u09AC\u09BE \u09B6\u09C1\u09AD\u09C7\u099A\u09CD\u099B\u09BE\u09B8\u09B9 \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u0989\u09A4\u09CD\u09A4\u09B0)\u0964",
  formal: "\u09AE\u09BE\u09B0\u09CD\u099C\u09BF\u09A4, \u0986\u09A8\u09C1\u09B7\u09CD\u09A0\u09BE\u09A8\u09BF\u0995 \u098F\u09AC\u0982 \u09B8\u09AE\u09CD\u09AE\u09BE\u09A8\u099C\u09A8\u0995 \u09AC\u09BE\u0982\u09B2\u09BE\u0964",
  concise: "\u09B8\u09B0\u09BE\u09B8\u09B0\u09BF, \u0985\u09A4\u09CD\u09AF\u09A8\u09CD\u09A4 \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 \u0993 \u09AA\u09AF\u09BC\u09C7\u09A8\u09CD\u099F-\u0986\u0995\u09BE\u09B0\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0\u0964"
};
function normalizeProductList(products) {
  if (!products.length) return "\u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8\u09C7 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997\u09C7 \u0995\u09CB\u09A8\u09CB \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AF\u09CB\u0997 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09A8\u09BF\u0964";
  return products.map((p) => {
    const stockText = p.inStock && p.stock > 0 ? `\u09B8\u09CD\u099F\u0995\u09C7 \u0986\u099B\u09C7 (${p.stock} \u099F\u09BF)` : "\u09B8\u09CD\u099F\u0995 \u0986\u0989\u099F (\u09B8\u09BE\u09AE\u09AF\u09BC\u09BF\u0995\u09AD\u09BE\u09AC\u09C7 \u09B6\u09C7\u09B7)";
    return [
      `- ID: ${p.id}`,
      `  \u09A8\u09BE\u09AE: ${p.name}`,
      `  SKU: ${p.sku}`,
      `  \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u0997\u09B0\u09BF: ${p.category}`,
      `  \u09AE\u09C2\u09B2\u09CD\u09AF: ${p.price} \u099F\u09BE\u0995\u09BE`,
      `  \u0985\u09AC\u09B8\u09CD\u09A5\u09BE: ${stockText}`,
      `  \u09AD\u09CD\u09AF\u09BE\u09B0\u09BF\u09AF\u09BC\u09C7\u09A8\u09CD\u099F: ${p.variants || "\u0989\u09B2\u09CD\u09B2\u09C7\u0996 \u09A8\u09C7\u0987"}`,
      `  \u09AC\u09BF\u09AC\u09B0\u09A3: ${p.shortDescription}`
    ].join("\n");
  }).join("\n\n");
}
async function generateProductReply(customerMessage, platform, senderName) {
  const { settings, products } = store;
  const platformLabel = platform === "whatsapp" ? "WhatsApp" : platform === "messenger" ? "Facebook Messenger" : "\u09AB\u09CB\u09A8 \u09A8\u09CB\u099F\u09BF\u09AB\u09BF\u0995\u09C7\u09B6\u09A8 (WhatsApp/Messenger)";
  const systemInstruction = `\u0986\u09AA\u09A8\u09BF "${settings.shopName}" \u098F\u09B0 \u098F\u0995\u099C\u09A8 \u09A6\u0995\u09CD\u09B7, \u09A8\u09BF\u09B0\u09CD\u09AD\u09B0\u09AF\u09CB\u0997\u09CD\u09AF \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09B8\u09BE\u09AA\u09CB\u09B0\u09CD\u099F \u0993 \u09B8\u09C7\u09B2\u09B8 \u09B0\u09BF\u09AA\u09CD\u09B0\u09C7\u099C\u09C7\u09A8\u09CD\u099F\u09C7\u099F\u09BF\u09AD\u0964
\u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0\u09C7\u09B0 \u09AE\u09C7\u09B8\u09C7\u099C\u099F\u09BF \u098F\u09B8\u09C7\u099B\u09C7 ${platformLabel} \u09A5\u09C7\u0995\u09C7${senderName ? ` (\u09AA\u09CD\u09B0\u09C7\u09B0\u0995: ${senderName})` : ""}\u0964

\u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF \u0993 \u09A8\u09C0\u09A4\u09BF\u09AE\u09BE\u09B2\u09BE:
- \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C (\u09A2\u09BE\u0995\u09BE\u09B0 \u09AD\u09C7\u09A4\u09B0\u09C7): ${settings.deliveryInsideDhaka} \u099F\u09BE\u0995\u09BE
- \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u099A\u09BE\u09B0\u09CD\u099C (\u09A2\u09BE\u0995\u09BE\u09B0 \u09AC\u09BE\u0987\u09B0\u09C7): ${settings.deliveryOutsideDhaka} \u099F\u09BE\u0995\u09BE
- \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09B8\u09AE\u09AF\u09BC: ${settings.deliveryTime}
- \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09AA\u09A6\u09CD\u09A7\u09A4\u09BF: ${settings.paymentMethods}
- \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997\u09C7\u09B0 \u09A8\u09AE\u09CD\u09AC\u09B0: ${settings.orderPhone}
- \u0995\u09A5\u09BE\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE\u09B0 \u09A7\u09B0\u09A3: ${TONE_MAP[settings.replyTone]}
- \u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE: ${settings.fallbackInstruction}

\u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997:
${normalizeProductList(products)}

\u0995\u09A0\u09CB\u09B0 \u09A8\u09BF\u09AF\u09BC\u09AE:
\u09E7. \u09B6\u09C1\u09A7\u09C1\u09AE\u09BE\u09A4\u09CD\u09B0 \u0989\u09AA\u09B0\u09C7\u09B0 \u0995\u09CD\u09AF\u09BE\u099F\u09BE\u09B2\u0997 \u098F\u09AC\u0982 \u09A6\u09CB\u0995\u09BE\u09A8\u09C7\u09B0 \u09A4\u09A5\u09CD\u09AF \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964 \u0995\u09CB\u09A8\u09CB \u09A6\u09BE\u09AE \u09AC\u09BE \u09A4\u09A5\u09CD\u09AF \u09A8\u09BF\u099C\u09C7 \u09AC\u09BE\u09A8\u09BF\u09AF\u09BC\u09C7 \u09AC\u09B2\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964
\u09E8. \u0995\u09BE\u09B8\u09CD\u099F\u09AE\u09BE\u09B0 \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC \u09B2\u09BF\u0996\u09B2\u09C7 \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC, Banglish-\u098F \u09B2\u09BF\u0996\u09B2\u09C7 \u09B8\u09B9\u099C \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC (\u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C7 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BE\u09AE \u0987\u0982\u09B0\u09C7\u099C\u09BF\u09A4\u09C7 \u09B0\u09C7\u0996\u09C7), \u098F\u09AC\u0982 \u0987\u0982\u09B0\u09C7\u099C\u09BF\u09A4\u09C7 \u09B2\u09BF\u0996\u09B2\u09C7 \u0987\u0982\u09B0\u09C7\u099C\u09BF\u09A4\u09C7 \u0989\u09A4\u09CD\u09A4\u09B0 \u09A6\u09BF\u09A8\u0964
\u09E9. \u09B9\u09CB\u09AF\u09BC\u09BE\u099F\u09B8\u0985\u09CD\u09AF\u09BE\u09AA \u09AC\u09BE \u09AE\u09C7\u09B8\u09C7\u099E\u09CD\u099C\u09BE\u09B0\u09C7 \u09AA\u09A1\u09BC\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u0989\u09A4\u09CD\u09A4\u09B0\u099F\u09BF \u09AA\u09B0\u09BF\u09B7\u09CD\u0995\u09BE\u09B0, \u09B8\u0982\u0995\u09CD\u09B7\u09BF\u09AA\u09CD\u09A4 (\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3\u09A4 \u09E8\u2013\u09EB \u09B2\u09BE\u0987\u09A8) \u0993 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0995\u09BE\u099C\u09C7\u09B0 \u09B0\u09BE\u0996\u09C1\u09A8\u0964 \u0985\u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C0\u09AF\u09BC \u09AD\u09C2\u09AE\u09BF\u0995\u09BE \u09AC\u09BE \u09AE\u09BE\u09B0\u09CD\u0995\u09A1\u09BE\u0989\u09A8 \u09B8\u09CD\u099F\u09BE\u09B0 \u099A\u09BF\u09B9\u09CD\u09A8 (**) \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u0995\u09B0\u09AC\u09C7\u09A8 \u09A8\u09BE\u0964
\u09EA. \u09AF\u09A6\u09BF \u0995\u09CB\u09A8\u09CB \u09A8\u09BF\u09B0\u09CD\u09A6\u09BF\u09B7\u09CD\u099F \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F\u09C7\u09B0 \u09B8\u09BE\u09A5\u09C7 \u09AE\u09C7\u09B2\u09C7, \u09A4\u09BE\u09B0 \u09B8\u09A0\u09BF\u0995 id \u098F\u09AC\u0982 \u09A8\u09BE\u09AE matchedProductId \u0993 matchedProductName \u098F \u09A6\u09BF\u09A8, \u09A8\u09A4\u09C1\u09AC\u09BE null \u09A6\u09BF\u09A8\u0964`;
  const interaction = await getAiClient().interactions.create({
    model: "gemini-helium",
    input: customerMessage,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: "low" },
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          reply: {
            type: "string",
            description: "The exact ready-to-send customer reply message without markdown asterisks."
          },
          matchedProductId: {
            type: ["string", "null"],
            description: "Exact ID of the matching product from the catalog, or null if none matched."
          },
          matchedProductName: {
            type: ["string", "null"],
            description: "Name of the matched product from the catalog, or null if none matched."
          },
          intent: {
            type: "string",
            description: "Short Bengali label for customer intent, e.g., \u09A6\u09BE\u09AE \u099C\u09BE\u09A8\u09A4\u09C7 \u099A\u09BE\u0993\u09AF\u09BC\u09BE, \u09B8\u09CD\u099F\u0995 \u09AF\u09BE\u099A\u09BE\u0987, \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF \u09A4\u09A5\u09CD\u09AF, \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u0986\u0997\u09CD\u09B0\u09B9, \u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8."
          }
        },
        required: ["reply", "matchedProductId", "matchedProductName", "intent"]
      }
    }
  });
  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Gemini API returned an empty response.");
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      reply: rawText,
      matchedProductId: null,
      matchedProductName: null,
      intent: "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8"
    };
  }
  const matched = parsed.matchedProductId ? products.find((p) => p.id === parsed.matchedProductId) ?? null : null;
  return {
    reply: String(parsed.reply || "").trim(),
    matchedProductId: matched ? matched.id : null,
    matchedProductName: matched ? matched.name : null,
    intent: String(parsed.intent || "\u09B8\u09BE\u09A7\u09BE\u09B0\u09A3 \u09AA\u09CD\u09B0\u09B6\u09CD\u09A8").trim()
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
async function sendMessengerReply(recipientId, text) {
  const token = process.env.MESSENGER_PAGE_ACCESS_TOKEN;
  if (!token) {
    return { ok: false, error: "MESSENGER_PAGE_ACCESS_TOKEN \u09B8\u09C7\u099F \u0995\u09B0\u09BE \u09A8\u09C7\u0987\u0964" };
  }
  const resp = await fetch(`https://graph.facebook.com/v21.0/me/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text }
    })
  });
  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `Messenger Graph API error (${resp.status}): ${errText.slice(0, 180)}` };
  }
  return { ok: true };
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
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/bootstrap", (_req, res) => {
    res.json({
      products: store.products,
      settings: store.settings,
      logs: store.logs,
      readiness: getReadiness(),
      phoneBridge: store.phoneBridge
    });
  });
  app.get("/api/phone-bridge/status", (_req, res) => {
    const phoneLogs = store.logs.filter((l) => l.source === "phone_notification").slice(0, 20);
    res.json({
      phoneBridge: store.phoneBridge,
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
      allowWhatsapp: b.allowWhatsapp !== void 0 ? Boolean(b.allowWhatsapp) : store.phoneBridge.allowWhatsapp,
      allowMessenger: b.allowMessenger !== void 0 ? Boolean(b.allowMessenger) : store.phoneBridge.allowMessenger
    };
    saveStore();
    res.json(store.phoneBridge);
  });
  app.post("/api/phone-bridge/rotate-token", (_req, res) => {
    store.phoneBridge = {
      ...store.phoneBridge,
      pairingToken: crypto.randomBytes(12).toString("hex")
    };
    saveStore();
    res.json(store.phoneBridge);
  });
  app.get("/api/phone-bridge/download/macrodroid-guide", (req, res) => {
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
    const host = req.headers.host || `localhost:${PORT}`;
    const baseUrl = process.env.APP_URL?.startsWith("http") ? process.env.APP_URL.replace(/\/$/, "") : `${proto}://${host}`;
    const url = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}&format=text`;
    const content = [
      "\u09AC\u09BE\u09B0\u09CD\u09A4\u09BE \u0985\u099F\u09CB \u2014 MacroDroid \u09B0\u09C7\u09A1\u09BF \u09B8\u09C7\u099F\u0986\u09AA \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09BF\u0995\u09BE (Android)",
      "======================================================",
      "",
      '\u09E7. Play Store \u09A5\u09C7\u0995\u09C7 "MacroDroid" \u0987\u09A8\u09B8\u09CD\u099F\u09B2 \u0995\u09B0\u09C1\u09A8 \u098F\u09AC\u0982 Notification Access \u0985\u09A8\u09C1\u09AE\u09A4\u09BF \u09A6\u09BF\u09A8\u0964',
      '\u09E8. "Add Macro" \u098F \u099A\u09BE\u09AA\u09C1\u09A8:',
      "   - Trigger: Device Events \u2192 Notification \u2192 Notification Received",
      "     Select Application: WhatsApp, WhatsApp Business, Messenger",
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
      const webhookUrl = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}`;
      const zipBuffer = await buildAndroidProjectZip({
        shopName: store.settings.shopName,
        webhookUrl,
        allowWhatsapp: store.phoneBridge.allowWhatsapp,
        allowMessenger: store.phoneBridge.allowMessenger,
        ignoreGroups: store.phoneBridge.ignoreGroups,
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
    const endpoint = `${baseUrl}/api/webhooks/notification?token=${store.phoneBridge.pairingToken}`;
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
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.facebook.orca"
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
    if (!message || message.length > 1e3) {
      res.status(400).json({ error: "\u0985\u09A8\u09C1\u0997\u09CD\u09B0\u09B9 \u0995\u09B0\u09C7 \u09E7\u2013\u09E7\u09E6\u09E6\u09E6 \u0985\u0995\u09CD\u09B7\u09B0\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u098F\u0995\u099F\u09BF \u09AE\u09C7\u09B8\u09C7\u099C \u09B2\u09BF\u0996\u09C1\u09A8\u0964" });
      return;
    }
    const startedAt = Date.now();
    try {
      const result = await generateProductReply(message, platform, senderName);
      const latencyMs = Date.now() - startedAt;
      const logEntry = {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        platform,
        source: "simulator",
        senderName,
        customerMessage: message,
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
  app.get("/api/webhooks/meta", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");
    const expectedToken = process.env.META_VERIFY_TOKEN || "";
    if (!expectedToken) {
      res.status(503).send("META_VERIFY_TOKEN is not configured on the server.");
      return;
    }
    if (mode === "subscribe" && safeCompare(token, expectedToken)) {
      res.status(200).send(challenge);
      return;
    }
    res.sendStatus(403);
  });
  app.post("/api/webhooks/meta", async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.sendStatus(400);
      return;
    }
    res.sendStatus(200);
    if (!store.settings.autoReplyEnabled) {
      return;
    }
    if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
          const contacts = Array.isArray(change?.value?.contacts) ? change.value.contacts : [];
          for (const msg of messages) {
            if (msg?.type !== "text" || !msg?.text?.body || !msg?.from) continue;
            const senderPhone = String(msg.from);
            const senderName = String(contacts[0]?.profile?.name || senderPhone);
            const textBody = String(msg.text.body).slice(0, 1e3);
            const startedAt = Date.now();
            try {
              const generated = await generateProductReply(textBody, "whatsapp", senderName);
              const sendRes = await sendWhatsAppReply(senderPhone, generated.reply);
              appendLog({
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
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
                id: `log-${crypto.randomUUID().slice(0, 8)}`,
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
        const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
        for (const event of events) {
          if (event?.message?.is_echo) continue;
          const senderId = event?.sender?.id ? String(event.sender.id) : "";
          const textBody = event?.message?.text ? String(event.message.text).slice(0, 1e3) : "";
          if (!senderId || !textBody) continue;
          const startedAt = Date.now();
          try {
            const generated = await generateProductReply(textBody, "messenger", `Messenger ${senderId.slice(-4)}`);
            const sendRes = await sendMessengerReply(senderId, generated.reply);
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              platform: "messenger",
              source: "meta_webhook",
              senderName: `User ${senderId.slice(-4)}`,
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
            console.error("Messenger webhook processing error:", err);
            const { message: errMsg } = formatGeminiError(err);
            appendLog({
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              platform: "messenger",
              source: "meta_webhook",
              senderName: `User ${senderId.slice(-4)}`,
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
    const envSecret = process.env.NOTIFICATION_WEBHOOK_SECRET || "";
    const providedToken = String(
      req.query.token ?? req.headers["x-webhook-secret"] ?? body?.secret ?? body?.token ?? ""
    );
    const expectedToken = envSecret || store.phoneBridge.pairingToken;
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
    const platform = rawApp.includes("orca") || rawApp.includes("messenger") || rawApp.includes("facebook") ? "messenger" : rawApp.includes("whatsapp") || rawApp.includes("w4b") ? "whatsapp" : "notification";
    if (!message || message.length > 1e3) {
      res.status(400).json({ error: 'Valid "message" text (1-1000 chars) is required.' });
      return;
    }
    store.phoneBridge.lastPingAt = (/* @__PURE__ */ new Date()).toISOString();
    store.phoneBridge.lastSender = senderName;
    store.phoneBridge.lastApp = platform === "whatsapp" ? "WhatsApp" : platform === "messenger" ? "Messenger" : "Notification";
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
    if (platform === "whatsapp" && !store.phoneBridge.allowWhatsapp) {
      res.status(200).json({ skipped: true, reason: "WhatsApp replies disabled.", reply: "", replies: [] });
      return;
    }
    if (platform === "messenger" && !store.phoneBridge.allowMessenger) {
      res.status(200).json({ skipped: true, reason: "Messenger replies disabled.", reply: "", replies: [] });
      return;
    }
    if (isGroup && store.phoneBridge.ignoreGroups) {
      res.status(200).json({ skipped: true, reason: "Group notifications ignored.", reply: "", replies: [] });
      return;
    }
    const isTestPing = Boolean(body?.isTest);
    const now = Date.now();
    if (!isTestPing) {
      const dedupKey = `${platform}|${senderName}|${message}`;
      const lastSameMsg = recentNotificationHashes.get(dedupKey);
      if (lastSameMsg && now - lastSameMsg < 1e4) {
        res.status(200).json({ skipped: true, reason: "Duplicate notification ignored.", reply: "", replies: [] });
        return;
      }
      recentNotificationHashes.set(dedupKey, now);
      const cooldownMs = Math.max(0, store.phoneBridge.cooldownSeconds) * 1e3;
      const senderKey = `${platform}|${senderName}`;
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
      senderLastReplyAt.set(senderKey, now);
      if (recentNotificationHashes.size > 500) recentNotificationHashes.clear();
      if (senderLastReplyAt.size > 500) senderLastReplyAt.clear();
    }
    const startedAt = Date.now();
    try {
      const generated = await generateProductReply(message, platform, senderName);
      appendLog({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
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
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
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
    const before = store.products.length;
    store.products = store.products.filter((p) => p.id !== req.params.id);
    if (store.products.length === before) {
      res.status(404).json({ error: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    saveStore();
    res.json({ ok: true });
  });
  app.put("/api/settings", (req, res) => {
    const b = req.body ?? {};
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
      orderPhone: typeof b.orderPhone === "string" ? b.orderPhone.trim().slice(0, 40) : store.settings.orderPhone,
      replyTone: tone,
      fallbackInstruction: typeof b.fallbackInstruction === "string" ? b.fallbackInstruction.trim().slice(0, 400) : store.settings.fallbackInstruction,
      autoReplyEnabled: b.autoReplyEnabled !== void 0 ? Boolean(b.autoReplyEnabled) : store.settings.autoReplyEnabled
    };
    saveStore();
    res.json(store.settings);
  });
  app.delete("/api/logs", (_req, res) => {
    store.logs = [];
    saveStore();
    res.json({ ok: true });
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
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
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
