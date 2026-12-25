package com.bartaauto.bridge

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newFixedThreadPool(2)

    private lateinit var tvAppVersion: TextView
    private lateinit var layoutUpdateBanner: LinearLayout
    private lateinit var tvUpdateTitle: TextView
    private lateinit var tvUpdateNotes: TextView
    private lateinit var btnInstallUpdate: Button
    private lateinit var tvUpdateProgress: TextView
    private lateinit var btnCheckUpdate: Button
    private lateinit var tvCheckUpdateStatus: TextView

    private lateinit var tvPermissionStatus: TextView
    private lateinit var tvLastReply: TextView
    private lateinit var tvTestResult: TextView
    private lateinit var etWebhookUrl: EditText
    private lateinit var swEnabled: Switch
    private lateinit var cbWhatsapp: CheckBox
    private lateinit var cbWhatsappBusiness: CheckBox
    private lateinit var cbMessenger: CheckBox
    private lateinit var cbIgnoreGroups: CheckBox
    private lateinit var etAllowedPages: EditText
    private lateinit var etIgnoredContacts: EditText
    private lateinit var btnSaveFilters: Button

    private var pendingDownloadUrl: String? = null
    private var pendingGithubUrl: String? = null
    private var pendingCanDirectDownload: Boolean = false
    private var pendingVersionName: String = ""
    private var downloadedApkFile: File? = null
    private var waitingForInstallPermission: Boolean = false
    private var isDownloadingUpdate: Boolean = false

    private val replyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            refreshLastReply()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvAppVersion = findViewById(R.id.tvAppVersion)
        layoutUpdateBanner = findViewById(R.id.layoutUpdateBanner)
        tvUpdateTitle = findViewById(R.id.tvUpdateTitle)
        tvUpdateNotes = findViewById(R.id.tvUpdateNotes)
        btnInstallUpdate = findViewById(R.id.btnInstallUpdate)
        tvUpdateProgress = findViewById(R.id.tvUpdateProgress)
        btnCheckUpdate = findViewById(R.id.btnCheckUpdate)
        tvCheckUpdateStatus = findViewById(R.id.tvCheckUpdateStatus)

        tvPermissionStatus = findViewById(R.id.tvPermissionStatus)
        tvLastReply = findViewById(R.id.tvLastReply)
        tvTestResult = findViewById(R.id.tvTestResult)
        etWebhookUrl = findViewById(R.id.etWebhookUrl)
        swEnabled = findViewById(R.id.swEnabled)
        cbWhatsapp = findViewById(R.id.cbWhatsapp)
        cbWhatsappBusiness = findViewById(R.id.cbWhatsappBusiness)
        cbMessenger = findViewById(R.id.cbMessenger)
        cbIgnoreGroups = findViewById(R.id.cbIgnoreGroups)
        etAllowedPages = findViewById(R.id.etAllowedPages)
        etIgnoredContacts = findViewById(R.id.etIgnoredContacts)
        btnSaveFilters = findViewById(R.id.btnSaveFilters)

        tvAppVersion.text = "v${getCurrentVersionName()}"

        swEnabled.isChecked = Prefs.isEnabled(this)
        cbWhatsapp.isChecked = Prefs.allowWhatsapp(this)
        cbWhatsappBusiness.isChecked = Prefs.allowWhatsappBusiness(this)
        cbMessenger.isChecked = Prefs.allowMessenger(this)
        cbIgnoreGroups.isChecked = Prefs.ignoreGroups(this)
        etAllowedPages.setText(Prefs.allowedPages(this))
        etIgnoredContacts.setText(Prefs.ignoredContacts(this))
        etWebhookUrl.setText(Prefs.webhookUrl(this))

        swEnabled.setOnCheckedChangeListener { _, isChecked -> Prefs.setEnabled(this, isChecked) }
        cbWhatsapp.setOnCheckedChangeListener { _, isChecked -> Prefs.setAllowWhatsapp(this, isChecked) }
        cbWhatsappBusiness.setOnCheckedChangeListener { _, isChecked -> Prefs.setAllowWhatsappBusiness(this, isChecked) }
        cbMessenger.setOnCheckedChangeListener { _, isChecked -> Prefs.setAllowMessenger(this, isChecked) }
        cbIgnoreGroups.setOnCheckedChangeListener { _, isChecked -> Prefs.setIgnoreGroups(this, isChecked) }
        btnSaveFilters.setOnClickListener {
            Prefs.setAllowedPages(this, etAllowedPages.text.toString())
            Prefs.setIgnoredContacts(this, etIgnoredContacts.text.toString())
            Toast.makeText(this, "পেইজ ও চ্যাট ফিল্টার সেভ হয়েছে", Toast.LENGTH_SHORT).show()
        }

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
            checkForAppUpdate(manual = false)
        }

        findViewById<Button>(R.id.btnTestConnection).setOnClickListener {
            runConnectionTest()
        }

        btnCheckUpdate.setOnClickListener {
            checkForAppUpdate(manual = true)
        }

        btnInstallUpdate.setOnClickListener {
            startInAppUpdateFlow()
        }

        val filter = IntentFilter(Prefs.ACTION_REPLY_LOGGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(replyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(replyReceiver, filter)
        }

        checkForAppUpdate(manual = false)
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionStatus()
        if (isNotificationAccessGranted()) {
            try {
                NotificationListenerService.requestRebind(
                    ComponentName(this, BartaNotificationService::class.java)
                )
            } catch (_: Exception) {
            }
        }
        refreshLastReply()

        if (waitingForInstallPermission) {
            waitingForInstallPermission = false
            val readyFile = downloadedApkFile
            if (canInstallUnknownApps() && readyFile != null && readyFile.exists()) {
                launchApkInstaller(readyFile)
            }
        }
    }

    override fun onDestroy() {
        unregisterReceiver(replyReceiver)
        executor.shutdown()
        super.onDestroy()
    }

    private fun getCurrentVersionCode(): Long {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
        } catch (_: Exception) {
            1L
        }
    }

    private fun getCurrentVersionName(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
        } catch (_: Exception) {
            "1.0.0"
        }
    }

    private fun deriveBaseUrl(): String? {
        val raw = etWebhookUrl.text.toString().trim().ifEmpty { Prefs.webhookUrl(this) }
        if (!raw.startsWith("https://")) return null
        return try {
            val uri = Uri.parse(raw)
            val scheme = uri.scheme ?: return null
            val authority = uri.authority ?: return null
            "$scheme://$authority"
        } catch (_: Exception) {
            null
        }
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

    private fun checkForAppUpdate(manual: Boolean) {
        val baseUrl = deriveBaseUrl()
        if (baseUrl == null) {
            if (manual) {
                showCheckUpdateStatus("প্রথমে সঠিক https:// সার্ভার লিংক সেভ করুন", isError = true)
            }
            return
        }

        if (manual) {
            btnCheckUpdate.isEnabled = false
            showCheckUpdateStatus("নতুন আপডেট যাচাই করা হচ্ছে...", isError = false)
        }

        val checkUrl = if (manual) {
            "$baseUrl/api/app-update/latest?refresh=1"
        } else {
            "$baseUrl/api/app-update/latest"
        }

        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(checkUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 20000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Connection", "close")
                }

                val code = conn.responseCode
                val contentType = (conn.contentType ?: "").lowercase()
                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()
                conn = null

                if (code !in 200..299 || contentType.contains("text/html") || body.trimStart().startsWith("<")) {
                    if (manual) {
                        runOnUiThread {
                            btnCheckUpdate.isEnabled = true
                            showCheckUpdateStatus("আপডেট তথ্য পাওয়া যায়নি (সার্ভার লিংক চেক করুন)", isError = true)
                        }
                    }
                    return@execute
                }

                val json = JSONObject(body)
                val remoteCode = json.optLong("versionCode", 0L)
                val remoteName = json.optString("versionName", "")
                val notes = json.optString("releaseNotes", "").trim()
                val downloadUrl = json.optString("downloadUrl", "").trim()
                val githubUrl = json.optString("githubReleaseUrl", "").trim()
                val canDirect = json.optBoolean("canDirectDownload", false)
                val currentCode = getCurrentVersionCode()

                runOnUiThread {
                    btnCheckUpdate.isEnabled = true
                    if (remoteCode > currentCode && remoteName.isNotEmpty()) {
                        pendingDownloadUrl = downloadUrl
                        pendingGithubUrl = githubUrl
                        pendingCanDirectDownload = canDirect
                        pendingVersionName = remoteName

                        tvUpdateTitle.text = "নতুন আপডেট পাওয়া গেছে (v$remoteName)"
                        tvUpdateNotes.text = notes.ifEmpty { "নতুন উন্নতি ও বাগ ফিক্সসহ আপডেট প্রস্তুত।" }
                        btnInstallUpdate.text = if (canDirect) "এখনই আপডেট করুন" else "রিলিজ পেজ থেকে আপডেট করুন"
                        layoutUpdateBanner.visibility = View.VISIBLE
                        if (manual) {
                            showCheckUpdateStatus("নতুন ভার্সন v$remoteName পাওয়া গেছে — উপরে আপডেট বাটনে চাপ দিন।", isError = false)
                        }
                    } else {
                        layoutUpdateBanner.visibility = View.GONE
                        if (manual) {
                            showCheckUpdateStatus("আপনার অ্যাপটি সর্বশেষ ভার্সনেই (v${getCurrentVersionName()}) আছে।", isError = false)
                        }
                    }
                }
            } catch (_: Exception) {
                if (manual) {
                    runOnUiThread {
                        btnCheckUpdate.isEnabled = true
                        showCheckUpdateStatus("এই মুহূর্তে আপডেট চেক করা যায়নি, একটু পরে আবার চেষ্টা করুন।", isError = true)
                    }
                }
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun startInAppUpdateFlow() {
        if (isDownloadingUpdate) return

        val readyFile = downloadedApkFile
        if (readyFile != null && readyFile.exists() && readyFile.length() > 500_000L) {
            if (!canInstallUnknownApps()) {
                requestUnknownAppsPermission()
                return
            }
            launchApkInstaller(readyFile)
            return
        }

        val dlUrl = pendingDownloadUrl
        val ghUrl = pendingGithubUrl
        if (!pendingCanDirectDownload || dlUrl.isNullOrBlank()) {
            openGithubFallback(ghUrl, "সরাসরি ডাউনলোড লিংক এখনো চালু হয়নি। ব্রাউজার থেকে রিলিজ পেজ খোলা হচ্ছে...")
            return
        }

        isDownloadingUpdate = true
        btnInstallUpdate.isEnabled = false
        showUpdateProgress("ডাউনলোড শুরু হচ্ছে...")

        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                val targetFile = File(updatesDir, "barta-auto-v${pendingVersionName.ifEmpty { "latest" }}.apk")
                if (targetFile.exists()) targetFile.delete()

                conn = (URL(dlUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = true
                    connectTimeout = 20000
                    readTimeout = 60000
                    setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
                }

                val code = conn.responseCode
                if (code !in 200..299) {
                    val errText = conn.errorStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                    conn.disconnect()
                    conn = null
                    runOnUiThread {
                        isDownloadingUpdate = false
                        btnInstallUpdate.isEnabled = true
                        val fallbackMsg = try {
                            JSONObject(errText).optString("error").ifEmpty { "সরাসরি ডাউনলোড করা যায়নি ($code)।" }
                        } catch (_: Exception) {
                            "সরাসরি ডাউনলোড করা যায়নি ($code)।"
                        }
                        showUpdateProgress(fallbackMsg)
                        if (!ghUrl.isNullOrBlank()) {
                            openGithubFallback(ghUrl, fallbackMsg)
                        }
                    }
                    return@execute
                }

                val totalBytes = conn.contentLengthLong
                var downloaded = 0L
                var lastPct = -1

                conn.inputStream.use { input ->
                    FileOutputStream(targetFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (totalBytes > 0L) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {
                                    lastPct = pct
                                    runOnUiThread { showUpdateProgress("ডাউনলোড হচ্ছে... $pct%") }
                                }
                            } else if (downloaded % (256 * 1024) < buffer.size) {
                                val mb = String.format("%.1f", downloaded / (1024.0 * 1024.0))
                                runOnUiThread { showUpdateProgress("ডাউনলোড হচ্ছে... $mb MB") }
                            }
                        }
                        output.flush()
                    }
                }
                conn.disconnect()
                conn = null

                // Verify APK header ("PK") and reasonable file size
                val isZipApk = targetFile.length() > 500_000L && targetFile.inputStream().use { s ->
                    s.read() == 0x50 && s.read() == 0x4B
                }
                if (!isZipApk) {
                    targetFile.delete()
                    runOnUiThread {
                        isDownloadingUpdate = false
                        btnInstallUpdate.isEnabled = true
                        showUpdateProgress("সঠিক APK ফাইল পাওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।")
                    }
                    return@execute
                }

                downloadedApkFile = targetFile
                runOnUiThread {
                    isDownloadingUpdate = false
                    btnInstallUpdate.isEnabled = true
                    btnInstallUpdate.text = "ইনস্টল করুন"
                    showUpdateProgress("ডাউনলোড সম্পন্ন! ইনস্টলার খোলা হচ্ছে...")
                    if (!canInstallUnknownApps()) {
                        requestUnknownAppsPermission()
                    } else {
                        launchApkInstaller(targetFile)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    isDownloadingUpdate = false
                    btnInstallUpdate.isEnabled = true
                    showUpdateProgress("ডাউনলোডে সমস্যা হয়েছে: ${e.message ?: "নেটওয়ার্ক ত্রুটি"}")
                }
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun canInstallUnknownApps(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    private fun requestUnknownAppsPermission() {
        waitingForInstallPermission = true
        showUpdateProgress("আপডেট ইনস্টল করতে পরের স্ক্রিনে 'Allow from this source' চালু করুন।")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        }
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (e: Exception) {
            showUpdateProgress("ইনস্টলার খোলা যায়নি: ${e.message}")
        }
    }

    private fun openGithubFallback(url: String?, message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        if (!url.isNullOrBlank() && url.startsWith("https://")) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            } catch (_: Exception) {
            }
        }
    }

    private fun showUpdateProgress(text: String) {
        tvUpdateProgress.visibility = View.VISIBLE
        tvUpdateProgress.text = text
    }

    private fun showCheckUpdateStatus(text: String, isError: Boolean) {
        tvCheckUpdateStatus.visibility = View.VISIBLE
        tvCheckUpdateStatus.text = text
        tvCheckUpdateStatus.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))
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
            val payload = JSONObject().apply {
                put("app", "com.whatsapp")
                put("sender", "Android APK টেস্ট")
                put("message", "ভাইয়া স্মার্টওয়াচের দাম কত?")
                put("isTest", true)
            }.toString()

            var lastError: Exception? = null
            for (attempt in 0..1) {
                var conn: HttpURLConnection? = null
                try {
                    if (attempt == 1) {
                        runOnUiThread {
                            showTestMessage("সার্ভার চালু হতে একটু সময় নিচ্ছে, আবার চেষ্টা করা হচ্ছে...", isError = false)
                        }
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
                    val contentType = (conn.contentType ?: "").lowercase()
                    val finalUrl = conn.url?.toString() ?: ""
                    val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                        ?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                    conn.disconnect()
                    conn = null

                    if (code in 502..504 && attempt == 0) {
                        lastError = IOException("HTTP $code")
                        continue
                    }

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
                                    showTestMessage("সার্ভার মেসেজ স্কিপ করেছে: ${json.optString("reason")}", isError = true)
                                } else if (reply.isNotEmpty()) {
                                    showTestMessage("সংযোগ সফল!\n$reply", isError = false)
                                } else {
                                    showTestMessage("সার্ভার থেকে কোনো রিপ্লাই টেক্সট আসেনি: $body", isError = true)
                                }
                            } catch (_: Exception) {
                                showTestMessage("সার্ভার থেকে সঠিক JSON আসেনি ($code): ${body.take(120)}", isError = true)
                            }
                        } else {
                            showTestMessage("ত্রুটি ($code): ${body.take(160)}", isError = true)
                        }
                    }
                    return@execute
                } catch (e: SocketTimeoutException) {
                    lastError = e
                } catch (e: IOException) {
                    lastError = e
                } catch (e: Exception) {
                    runOnUiThread {
                        showTestMessage("সংযোগ করা যায়নি: ${e.message}", isError = true)
                    }
                    return@execute
                } finally {
                    try {
                        conn?.disconnect()
                    } catch (_: Exception) {
                    }
                }
            }

            runOnUiThread {
                val msg = if (lastError is SocketTimeoutException) {
                    "সার্ভার সাড়া দিতে দেরি করেছে (timeout)। ফোনের ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।"
                } else {
                    "সংযোগ করা যায়নি: ${lastError?.message ?: "নেটওয়ার্ক সমস্যা"}"
                }
                showTestMessage(msg, isError = true)
            }
        }
    }

    private fun showTestMessage(text: String, isError: Boolean) {
        tvTestResult.visibility = View.VISIBLE
        tvTestResult.text = text
        tvTestResult.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))
    }
}
