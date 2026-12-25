package com.bartaauto.bridge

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
            } catch (e: Exception) {
                runOnUiThread {
                    showTestMessage("সংযোগ করা যায়নি: ${e.message}", isError = true)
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
