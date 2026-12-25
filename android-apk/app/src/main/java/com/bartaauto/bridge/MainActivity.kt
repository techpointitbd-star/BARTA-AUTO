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
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newFixedThreadPool(3)

    private lateinit var tvShopName: TextView
    private lateinit var tvAppVersion: TextView

    private lateinit var tabControl: Button
    private lateinit var tabOrders: Button
    private lateinit var tabProducts: Button
    private lateinit var tabSettings: Button

    private lateinit var sectionControl: LinearLayout
    private lateinit var sectionOrders: LinearLayout
    private lateinit var sectionProducts: LinearLayout
    private lateinit var sectionSettings: LinearLayout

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

    // Orders views
    private lateinit var tvOrdersSummary: TextView
    private lateinit var tvOrdersStatus: TextView
    private lateinit var containerOrders: LinearLayout

    // Products views
    private lateinit var etKnowledgeParagraph: EditText
    private lateinit var btnParseKnowledge: Button
    private lateinit var tvKnowledgeStatus: TextView
    private lateinit var etNewProdName: EditText
    private lateinit var etNewProdPrice: EditText
    private lateinit var etNewProdStock: EditText
    private lateinit var etNewProdDesc: EditText
    private lateinit var tvProductsStatus: TextView
    private lateinit var containerProducts: LinearLayout
    private var suppressBridgePush: Boolean = false

    // Settings views
    private lateinit var etShopName: EditText
    private lateinit var etDeliveryInside: EditText
    private lateinit var etDeliveryOutside: EditText
    private lateinit var etOrderPhone: EditText
    private lateinit var etDeliveryTime: EditText
    private lateinit var etReplyInstruction: EditText
    private lateinit var tvSettingsStatus: TextView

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

        tvShopName = findViewById(R.id.tvShopName)
        tvAppVersion = findViewById(R.id.tvAppVersion)

        tabControl = findViewById(R.id.tabControl)
        tabOrders = findViewById(R.id.tabOrders)
        tabProducts = findViewById(R.id.tabProducts)
        tabSettings = findViewById(R.id.tabSettings)

        sectionControl = findViewById(R.id.sectionControl)
        sectionOrders = findViewById(R.id.sectionOrders)
        sectionProducts = findViewById(R.id.sectionProducts)
        sectionSettings = findViewById(R.id.sectionSettings)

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

        tvOrdersSummary = findViewById(R.id.tvOrdersSummary)
        tvOrdersStatus = findViewById(R.id.tvOrdersStatus)
        containerOrders = findViewById(R.id.containerOrders)

        etKnowledgeParagraph = findViewById(R.id.etKnowledgeParagraph)
        btnParseKnowledge = findViewById(R.id.btnParseKnowledge)
        tvKnowledgeStatus = findViewById(R.id.tvKnowledgeStatus)
        etNewProdName = findViewById(R.id.etNewProdName)
        etNewProdPrice = findViewById(R.id.etNewProdPrice)
        etNewProdStock = findViewById(R.id.etNewProdStock)
        etNewProdDesc = findViewById(R.id.etNewProdDesc)
        tvProductsStatus = findViewById(R.id.tvProductsStatus)
        containerProducts = findViewById(R.id.containerProducts)

        etShopName = findViewById(R.id.etShopName)
        etDeliveryInside = findViewById(R.id.etDeliveryInside)
        etDeliveryOutside = findViewById(R.id.etDeliveryOutside)
        etOrderPhone = findViewById(R.id.etOrderPhone)
        etDeliveryTime = findViewById(R.id.etDeliveryTime)
        etReplyInstruction = findViewById(R.id.etReplyInstruction)
        tvSettingsStatus = findViewById(R.id.tvSettingsStatus)

        tvAppVersion.text = "v${getCurrentVersionName()}"

        swEnabled.isChecked = Prefs.isEnabled(this)
        cbWhatsapp.isChecked = Prefs.allowWhatsapp(this)
        cbWhatsappBusiness.isChecked = Prefs.allowWhatsappBusiness(this)
        cbMessenger.isChecked = Prefs.allowMessenger(this)
        cbIgnoreGroups.isChecked = Prefs.ignoreGroups(this)
        etAllowedPages.setText(Prefs.allowedPages(this))
        etIgnoredContacts.setText(Prefs.ignoredContacts(this))
        etWebhookUrl.setText(Prefs.webhookUrl(this))

        tabControl.setOnClickListener { selectTab(0) }
        tabOrders.setOnClickListener {
            selectTab(1)
            loadOrdersFromServer()
        }
        tabProducts.setOnClickListener {
            selectTab(2)
            loadProductsFromServer()
        }
        tabSettings.setOnClickListener {
            selectTab(3)
            loadSettingsFromServer()
        }

        swEnabled.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setEnabled(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbWhatsapp.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setAllowWhatsapp(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbWhatsappBusiness.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setAllowWhatsappBusiness(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbMessenger.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setAllowMessenger(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbIgnoreGroups.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setIgnoreGroups(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        btnSaveFilters.setOnClickListener {
            Prefs.setAllowedPages(this, etAllowedPages.text.toString())
            Prefs.setIgnoredContacts(this, etIgnoredContacts.text.toString())
            pushBridgeToServer(showToast = true)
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

        findViewById<Button>(R.id.btnRefreshOrders).setOnClickListener { loadOrdersFromServer() }
        findViewById<Button>(R.id.btnRefreshProducts).setOnClickListener { loadProductsFromServer() }
        btnParseKnowledge.setOnClickListener { parseKnowledgeParagraphOnServer() }
        findViewById<Button>(R.id.btnAddProduct).setOnClickListener { addProductOnServer() }
        findViewById<Button>(R.id.btnSaveShopSettings).setOnClickListener { saveSettingsToServer() }

        findViewById<Button>(R.id.btnSaveUrl).setOnClickListener {
            val url = etWebhookUrl.text.toString().trim()
            if (!url.startsWith("https://")) {
                Toast.makeText(this, "সঠিক https:// লিংক দিন", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            Prefs.setWebhookUrl(this, url)
            Toast.makeText(this, "লিংক সংরক্ষণ হয়েছে", Toast.LENGTH_SHORT).show()
            checkForAppUpdate(manual = false)
            syncBridgeFromServer()
            loadSettingsFromServer()
        }

        findViewById<Button>(R.id.btnTestConnection).setOnClickListener { runConnectionTest() }
        btnCheckUpdate.setOnClickListener { checkForAppUpdate(manual = true) }
        btnInstallUpdate.setOnClickListener { startInAppUpdateFlow() }

        val filter = IntentFilter(Prefs.ACTION_REPLY_LOGGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(replyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(replyReceiver, filter)
        }

        checkForAppUpdate(manual = false)
        syncBridgeFromServer()
        loadSettingsFromServer()
    }

    private fun selectTab(index: Int) {
        val sections = listOf(sectionControl, sectionOrders, sectionProducts, sectionSettings)
        val buttons = listOf(tabControl, tabOrders, tabProducts, tabSettings)
        for (i in sections.indices) {
            sections[i].visibility = if (i == index) View.VISIBLE else View.GONE
            val active = i == index
            buttons[i].backgroundTintList = android.content.res.ColorStateList.valueOf(
                getColor(if (active) R.color.brand_teal else R.color.bg_canvas)
            )
            buttons[i].setTextColor(getColor(if (active) R.color.surface else R.color.text_primary))
        }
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
        syncBridgeFromServer()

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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode
            else @Suppress("DEPRECATION") info.versionCode.toLong()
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

    private fun deriveBaseAndToken(): Pair<String, String>? {
        val raw = etWebhookUrl.text.toString().trim().ifEmpty { Prefs.webhookUrl(this) }
        if (!raw.startsWith("https://")) return null
        return try {
            val uri = Uri.parse(raw)
            val scheme = uri.scheme ?: return null
            val authority = uri.authority ?: return null
            val token = uri.getQueryParameter("token").orEmpty()
            Pair("$scheme://$authority", token)
        } catch (_: Exception) {
            null
        }
    }

    private fun mobileApiRequest(
        method: String,
        path: String,
        bodyJson: JSONObject? = null
    ): Pair<Int, String> {
        val pair = deriveBaseAndToken() ?: throw IOException("সঠিক https:// সার্ভার লিংক সেট করা নেই")
        val sep = if (path.contains("?")) "&" else "?"
        val tokenEnc = URLEncoder.encode(pair.second, "UTF-8")
        val url = "${pair.first}$path${sep}token=$tokenEnc"
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15000
            readTimeout = 30000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Connection", "close")
            if (bodyJson != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
            }
        }
        try {
            if (bodyJson != null) {
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { w ->
                    w.write(bodyJson.toString())
                    w.flush()
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
            return Pair(code, text)
        } finally {
            conn.disconnect()
        }
    }

    private fun loadOrdersFromServer() {
        tvOrdersStatus.text = "অর্ডার লোড হচ্ছে..."
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/orders")
                runOnUiThread {
                    if (code !in 200..299) {
                        tvOrdersStatus.text = "অর্ডার লোড হয়নি ($code): সার্ভার লিংক ও টোকেন চেক করুন।"
                        return@runOnUiThread
                    }
                    val json = JSONObject(body)
                    val orders = json.optJSONArray("orders") ?: JSONArray()
                    val summary = json.optJSONObject("summary")
                    val total = summary?.optInt("total", orders.length()) ?: orders.length()
                    val pending = summary?.optInt("pending", 0) ?: 0
                    val rev = summary?.optInt("revenue", 0) ?: 0
                    tvOrdersSummary.text = "মোট $total · পেন্ডিং $pending · ৳$rev"
                    tvOrdersStatus.text = if (orders.length() == 0) {
                        "এখনো কোনো অর্ডার নেই। চ্যাটে ফোন ও ঠিকানা দিলেই অটো-অর্ডার আসবে।"
                    } else {
                        "মোট ${orders.length()}টি অর্ডার দেখাচ্ছে।"
                    }
                    renderOrderCards(orders)
                }
            } catch (e: Exception) {
                runOnUiThread { tvOrdersStatus.text = "ত্রুটি: ${e.message ?: "নেটওয়ার্ক সমস্যা"}" }
            }
        }
    }

    private fun renderOrderCards(orders: JSONArray) {
        containerOrders.removeAllViews()
        val dp = resources.displayMetrics.density
        val pad = (12 * dp).toInt()
        val gap = (10 * dp).toInt()

        for (i in 0 until orders.length()) {
            val o = orders.getJSONObject(i)
            val id = o.optString("id")
            val code = o.optString("orderCode")
            val status = o.optString("status", "pending")
            val statusBn = when (status) {
                "confirmed" -> "কনফার্মড"
                "shipped" -> "শিপড / পথে"
                "delivered" -> "ডেলিভার্ড"
                "cancelled" -> "বাতিল"
                else -> "নতুন / পেন্ডিং"
            }

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(getColor(R.color.surface))
                setPadding(pad, pad, pad, pad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = gap }
            }

            val title = TextView(this).apply {
                text = "$code · $statusBn"
                setTextColor(getColor(R.color.brand_teal))
                textSize = 13f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val cust = TextView(this).apply {
                val phone = o.optString("phone")
                text = "${o.optString("customerName")}${if (phone.isNotBlank()) " · $phone" else ""}"
                setTextColor(getColor(R.color.text_primary))
                textSize = 14f
            }
            val details = TextView(this).apply {
                val totalAmt = o.optInt("totalAmount", 0)
                val addr = o.optString("address")
                val courierName = o.optString("courierName")
                val trackingCode = o.optString("trackingCode")
                val courierStatus = o.optString("courierStatus")
                val courierLine = listOf(
                    courierName,
                    if (trackingCode.isNotBlank()) "ট্র্যাকিং: $trackingCode" else "",
                    courierStatus
                ).filter { it.isNotBlank() }.joinToString(" · ")
                text = "${o.optString("productName")} × ${o.optInt("quantity", 1)}" +
                    (if (totalAmt > 0) " · ৳$totalAmt" else "") +
                    (if (addr.isNotBlank()) "\n$addr" else "") +
                    (if (courierLine.isNotBlank()) "\nকুরিয়ার: $courierLine" else "")
                setTextColor(getColor(R.color.text_secondary))
                textSize = 12f
            }

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (8 * dp).toInt() }
            }

            val actions = listOf(
                Pair("কনফার্ম", "confirmed"),
                Pair("কুরিয়ারে", "shipped"),
                Pair("ডেলিভার্ড", "delivered"),
                Pair("বাতিল", "cancelled")
            )
            for ((label, nextStatus) in actions) {
                val btn = Button(this).apply {
                    text = label
                    isAllCaps = false
                    textSize = 10f
                    setPadding(0, 0, 0, 0)
                    backgroundTintList = android.content.res.ColorStateList.valueOf(
                        getColor(if (status == nextStatus) R.color.brand_teal else R.color.bg_canvas)
                    )
                    setTextColor(getColor(if (status == nextStatus) R.color.surface else R.color.text_primary))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {
                        marginEnd = (4 * dp).toInt()
                    }
                    setOnClickListener { updateOrderStatus(id, nextStatus) }
                }
                row.addView(btn)
            }

            val btnCourier = Button(this).apply {
                text = "কুরিয়ার ও ট্র্যাকিং তথ্য সেট করুন"
                isAllCaps = false
                textSize = 11f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.brand_teal))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    (36 * dp).toInt()
                ).apply { topMargin = (6 * dp).toInt() }
                setOnClickListener {
                    showCourierDialog(
                        id,
                        code,
                        o.optString("courierName"),
                        o.optString("trackingCode"),
                        o.optString("courierStatus")
                    )
                }
            }

            card.addView(title)
            card.addView(cust)
            card.addView(details)
            card.addView(row)
            card.addView(btnCourier)
            containerOrders.addView(card)
        }
    }

    private fun showCourierDialog(
        orderId: String,
        orderCode: String,
        currentCourier: String,
        currentTracking: String,
        currentStatus: String
    ) {
        val dp = resources.displayMetrics.density
        val pad = (16 * dp).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
        }
        val etCourier = EditText(this).apply {
            hint = "কুরিয়ারের নাম (Steadfast / Pathao / RedX)"
            setText(currentCourier)
        }
        val etTrack = EditText(this).apply {
            hint = "ট্র্যাকিং কোড / কনসাইনমেন্ট আইডি"
            setText(currentTracking)
        }
        val etCStatus = EditText(this).apply {
            hint = "স্ট্যাটাস (যেমন: ট্রানজিটে আছে)"
            setText(currentStatus)
        }
        box.addView(etCourier)
        box.addView(etTrack)
        box.addView(etCStatus)

        AlertDialog.Builder(this)
            .setTitle("$orderCode — কুরিয়ার তথ্য")
            .setView(box)
            .setNegativeButton("বাতিল", null)
            .setPositiveButton("সেভ করুন") { _, _ ->
                val payload = JSONObject().apply {
                    put("status", "shipped")
                    put("courierName", etCourier.text.toString().trim())
                    put("trackingCode", etTrack.text.toString().trim())
                    put("courierStatus", etCStatus.text.toString().trim())
                }
                executor.execute {
                    try {
                        val (resCode, _) = mobileApiRequest("PUT", "/api/mobile/orders/$orderId", payload)
                        runOnUiThread {
                            if (resCode in 200..299) {
                                Toast.makeText(this, "কুরিয়ার তথ্য সেভ ও ওয়েবসাইটে সিঙ্ক হয়েছে", Toast.LENGTH_SHORT).show()
                                loadOrdersFromServer()
                            } else {
                                Toast.makeText(this, "সেভ হয়নি ($resCode)", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } catch (e: Exception) {
                        runOnUiThread { Toast.makeText(this, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show() }
                    }
                }
            }
            .show()
    }

    private fun updateOrderStatus(orderId: String, status: String) {
        executor.execute {
            try {
                val (code, _) = mobileApiRequest(
                    "PUT",
                    "/api/mobile/orders/$orderId",
                    JSONObject().put("status", status)
                )
                runOnUiThread {
                    if (code in 200..299) {
                        Toast.makeText(this, "অর্ডার স্ট্যাটাস আপডেট হয়েছে", Toast.LENGTH_SHORT).show()
                        loadOrdersFromServer()
                    } else {
                        Toast.makeText(this, "আপডেট হয়নি ($code)", Toast.LENGTH_SHORT).show()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread { Toast.makeText(this, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show() }
            }
        }
    }

    private fun loadProductsFromServer() {
        tvProductsStatus.visibility = View.VISIBLE
        tvProductsStatus.text = "পণ্য লোড হচ্ছে..."
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/products")
                runOnUiThread {
                    if (code !in 200..299) {
                        tvProductsStatus.text = "পণ্য লোড হয়নি ($code)।"
                        return@runOnUiThread
                    }
                    val products = JSONObject(body).optJSONArray("products") ?: JSONArray()
                    tvProductsStatus.text = "মোট ${products.length()}টি পণ্য।"
                    renderProductCards(products)
                }
            } catch (e: Exception) {
                runOnUiThread { tvProductsStatus.text = "ত্রুটি: ${e.message}" }
            }
        }
    }

    private fun renderProductCards(products: JSONArray) {
        containerProducts.removeAllViews()
        val dp = resources.displayMetrics.density
        val pad = (12 * dp).toInt()
        val gap = (10 * dp).toInt()

        for (i in 0 until products.length()) {
            val p = products.getJSONObject(i)
            val id = p.optString("id")
            val inStock = p.optBoolean("inStock", true)

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(getColor(R.color.surface))
                setPadding(pad, pad, pad, pad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = gap }
            }

            val nameView = TextView(this).apply {
                text = p.optString("name")
                setTextColor(getColor(R.color.text_primary))
                textSize = 14f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val metaView = TextView(this).apply {
                val stockLabel = if (inStock) "স্টক আছে (${p.optInt("stock", 0)})" else "স্টক শেষ"
                text = "৳${p.optInt("price", 0)} · $stockLabel"
                setTextColor(getColor(if (inStock) R.color.brand_teal else R.color.status_error))
                textSize = 12f
            }

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (8 * dp).toInt() }
            }

            val btnToggle = Button(this).apply {
                text = if (inStock) "স্টক শেষ করুন" else "স্টক চালু করুন"
                isAllCaps = false
                textSize = 11f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.text_primary))
                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f).apply {
                    marginEnd = (6 * dp).toInt()
                }
                setOnClickListener {
                    executor.execute {
                        mobileApiRequest("PUT", "/api/mobile/products/$id", JSONObject().put("inStock", !inStock))
                        runOnUiThread { loadProductsFromServer() }
                    }
                }
            }
            val btnDel = Button(this).apply {
                text = "মুছুন"
                isAllCaps = false
                textSize = 11f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.status_error))
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, (36 * dp).toInt())
                setOnClickListener {
                    executor.execute {
                        mobileApiRequest("DELETE", "/api/mobile/products/$id")
                        runOnUiThread { loadProductsFromServer() }
                    }
                }
            }
            row.addView(btnToggle)
            row.addView(btnDel)
            card.addView(nameView)
            card.addView(metaView)
            card.addView(row)
            containerProducts.addView(card)
        }
    }

    private fun addProductOnServer() {
        val name = etNewProdName.text.toString().trim()
        val price = etNewProdPrice.text.toString().trim().toIntOrNull() ?: -1
        val stock = etNewProdStock.text.toString().trim().toIntOrNull() ?: 10
        val desc = etNewProdDesc.text.toString().trim()
        if (name.isEmpty() || price < 0) {
            Toast.makeText(this, "পণ্যের নাম ও সঠিক দাম দিন", Toast.LENGTH_SHORT).show()
            return
        }
        val payload = JSONObject().apply {
            put("name", name)
            put("price", price)
            put("stock", stock)
            put("inStock", stock > 0)
            put("shortDescription", desc)
        }
        executor.execute {
            try {
                val (code, _) = mobileApiRequest("POST", "/api/mobile/products", payload)
                runOnUiThread {
                    if (code in 200..299) {
                        etNewProdName.setText("")
                        etNewProdPrice.setText("")
                        etNewProdStock.setText("")
                        etNewProdDesc.setText("")
                        Toast.makeText(this, "পণ্য যোগ হয়েছে", Toast.LENGTH_SHORT).show()
                        loadProductsFromServer()
                    } else {
                        Toast.makeText(this, "পণ্য যোগ হয়নি ($code)", Toast.LENGTH_SHORT).show()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread { Toast.makeText(this, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show() }
            }
        }
    }

    private fun syncBridgeFromServer() {
        val raw = Prefs.webhookUrl(this)
        if (!raw.startsWith("https://")) return
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/bridge")
                if (code !in 200..299) return@execute
                val j = JSONObject(body)
                runOnUiThread {
                    suppressBridgePush = true
                    try {
                        if (j.has("enabled")) {
                            val v = j.optBoolean("enabled", true)
                            Prefs.setEnabled(this, v)
                            swEnabled.isChecked = v
                        }
                        if (j.has("allowWhatsapp")) {
                            val v = j.optBoolean("allowWhatsapp", true)
                            Prefs.setAllowWhatsapp(this, v)
                            cbWhatsapp.isChecked = v
                        }
                        if (j.has("allowWhatsappBusiness")) {
                            val v = j.optBoolean("allowWhatsappBusiness", true)
                            Prefs.setAllowWhatsappBusiness(this, v)
                            cbWhatsappBusiness.isChecked = v
                        }
                        if (j.has("allowMessenger")) {
                            val v = j.optBoolean("allowMessenger", true)
                            Prefs.setAllowMessenger(this, v)
                            cbMessenger.isChecked = v
                        }
                        if (j.has("ignoreGroups")) {
                            val v = j.optBoolean("ignoreGroups", true)
                            Prefs.setIgnoreGroups(this, v)
                            cbIgnoreGroups.isChecked = v
                        }
                        if (j.has("allowedPages")) {
                            val v = j.optString("allowedPages", "")
                            Prefs.setAllowedPages(this, v)
                            if (!etAllowedPages.hasFocus()) etAllowedPages.setText(v)
                        }
                        if (j.has("ignoredContacts")) {
                            val v = j.optString("ignoredContacts", "")
                            Prefs.setIgnoredContacts(this, v)
                            if (!etIgnoredContacts.hasFocus()) etIgnoredContacts.setText(v)
                        }
                    } finally {
                        suppressBridgePush = false
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun pushBridgeToServer(showToast: Boolean) {
        val raw = Prefs.webhookUrl(this)
        if (!raw.startsWith("https://")) {
            if (showToast) Toast.makeText(this, "আগে সার্ভার লিংক সেভ করুন", Toast.LENGTH_SHORT).show()
            return
        }
        val payload = JSONObject().apply {
            put("enabled", Prefs.isEnabled(this@MainActivity))
            put("allowWhatsapp", Prefs.allowWhatsapp(this@MainActivity))
            put("allowWhatsappBusiness", Prefs.allowWhatsappBusiness(this@MainActivity))
            put("allowMessenger", Prefs.allowMessenger(this@MainActivity))
            put("ignoreGroups", Prefs.ignoreGroups(this@MainActivity))
            put("allowedPages", Prefs.allowedPages(this@MainActivity))
            put("ignoredContacts", Prefs.ignoredContacts(this@MainActivity))
        }
        executor.execute {
            try {
                val (code, _) = mobileApiRequest("PUT", "/api/mobile/bridge", payload)
                if (showToast) {
                    runOnUiThread {
                        if (code in 200..299) {
                            Toast.makeText(this, "ফিল্টার সেভ ও ওয়েবসাইটে সিঙ্ক হয়েছে", Toast.LENGTH_SHORT).show()
                        } else {
                            Toast.makeText(this, "ফোনে সেভ হয়েছে, সার্ভারে সিঙ্ক হয়নি ($code)", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            } catch (_: Exception) {
                if (showToast) {
                    runOnUiThread {
                        Toast.makeText(this, "ফোনে সেভ হয়েছে (ইন্টারনেট/সার্ভার সংযোগ চেক করুন)", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    private fun parseKnowledgeParagraphOnServer() {
        val text = etKnowledgeParagraph.text.toString().trim()
        if (text.length < 10) {
            tvKnowledgeStatus.visibility = View.VISIBLE
            tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))
            tvKnowledgeStatus.text = "কমপক্ষে ১০ অক্ষরের একটি প্যারাগ্রাফ লিখুন।"
            return
        }
        btnParseKnowledge.isEnabled = false
        tvKnowledgeStatus.visibility = View.VISIBLE
        tvKnowledgeStatus.setTextColor(getColor(R.color.brand_teal))
        tvKnowledgeStatus.text = "AI বিশ্লেষণ করে পণ্য ও নিয়ম সাজাচ্ছে..."
        executor.execute {
            try {
                val (code, body) = mobileApiRequest(
                    "POST",
                    "/api/mobile/parse-knowledge",
                    JSONObject().put("text", text)
                )
                runOnUiThread {
                    btnParseKnowledge.isEnabled = true
                    if (code in 200..299) {
                        val j = JSONObject(body)
                        val added = j.optInt("addedCount", 0)
                        val updated = j.optInt("updatedCount", 0)
                        tvKnowledgeStatus.setTextColor(getColor(R.color.brand_teal))
                        tvKnowledgeStatus.text = "সফল! নতুন ${added}টি পণ্য যোগ ও ${updated}টি আপডেট হয়েছে (ওয়েবসাইটেও সিঙ্ক হয়েছে)।"
                        loadProductsFromServer()
                        loadSettingsFromServer()
                    } else {
                        tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))
                        tvKnowledgeStatus.text = "বিশ্লেষণ হয়নি ($code)।"
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    btnParseKnowledge.isEnabled = true
                    tvKnowledgeStatus.setTextColor(getColor(R.color.status_error))
                    tvKnowledgeStatus.text = "ত্রুটি: ${e.message}"
                }
            }
        }
    }

    private fun loadSettingsFromServer() {
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/settings")
                if (code !in 200..299) return@execute
                val json = JSONObject(body)
                runOnUiThread {
                    val shop = json.optString("shopName")
                    if (shop.isNotBlank()) {
                        tvShopName.text = shop
                        etShopName.setText(shop)
                    }
                    etDeliveryInside.setText(json.optInt("deliveryInsideDhaka", 70).toString())
                    etDeliveryOutside.setText(json.optInt("deliveryOutsideDhaka", 130).toString())
                    etOrderPhone.setText(json.optString("orderPhone"))
                    etDeliveryTime.setText(json.optString("deliveryTime"))
                    etReplyInstruction.setText(json.optString("fallbackInstruction"))
                    val para = json.optString("knowledgeParagraph")
                    if (para.isNotBlank() && !etKnowledgeParagraph.hasFocus()) {
                        etKnowledgeParagraph.setText(para)
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun saveSettingsToServer() {
        val payload = JSONObject().apply {
            put("shopName", etShopName.text.toString().trim())
            put("deliveryInsideDhaka", etDeliveryInside.text.toString().trim().toIntOrNull() ?: 70)
            put("deliveryOutsideDhaka", etDeliveryOutside.text.toString().trim().toIntOrNull() ?: 130)
            put("orderPhone", etOrderPhone.text.toString().trim())
            put("deliveryTime", etDeliveryTime.text.toString().trim())
            put("fallbackInstruction", etReplyInstruction.text.toString().trim())
        }
        tvSettingsStatus.visibility = View.VISIBLE
        tvSettingsStatus.text = "সেভ হচ্ছে..."
        executor.execute {
            try {
                val (code, _) = mobileApiRequest("PUT", "/api/mobile/settings", payload)
                runOnUiThread {
                    if (code in 200..299) {
                        val s = etShopName.text.toString().trim()
                        if (s.isNotEmpty()) tvShopName.text = s
                        tvSettingsStatus.text = "দোকানের তথ্য সার্ভারে সেভ হয়েছে।"
                        tvSettingsStatus.setTextColor(getColor(R.color.brand_teal))
                    } else {
                        tvSettingsStatus.text = "সেভ হয়নি ($code)।"
                        tvSettingsStatus.setTextColor(getColor(R.color.status_error))
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    tvSettingsStatus.text = "ত্রুটি: ${e.message}"
                    tvSettingsStatus.setTextColor(getColor(R.color.status_error))
                }
            }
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
        if (last.isNotBlank()) tvLastReply.text = last
    }

    private fun checkForAppUpdate(manual: Boolean) {
        val pair = deriveBaseAndToken()
        if (pair == null) {
            if (manual) showCheckUpdateStatus("প্রথমে সঠিক https:// সার্ভার লিংক সেভ করুন", isError = true)
            return
        }
        val baseUrl = pair.first

        if (manual) {
            btnCheckUpdate.isEnabled = false
            showCheckUpdateStatus("নতুন আপডেট যাচাই করা হচ্ছে...", isError = false)
        }

        val checkUrl = if (manual) "$baseUrl/api/app-update/latest?refresh=1" else "$baseUrl/api/app-update/latest"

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
                            showCheckUpdateStatus("আপডেট তথ্য পাওয়া যায়নি", isError = true)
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
                        if (manual) showCheckUpdateStatus("নতুন ভার্সন v$remoteName পাওয়া গেছে — উপরে চাপ দিন।", isError = false)
                    } else {
                        layoutUpdateBanner.visibility = View.GONE
                        if (manual) showCheckUpdateStatus("আপনার অ্যাপটি সর্বশেষ ভার্সনেই (v${getCurrentVersionName()}) আছে।", isError = false)
                    }
                }
            } catch (_: Exception) {
                if (manual) {
                    runOnUiThread {
                        btnCheckUpdate.isEnabled = true
                        showCheckUpdateStatus("এই মুহূর্তে আপডেট চেক করা যায়নি।", isError = true)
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
            openGithubFallback(ghUrl, "ব্রাউজার থেকে রিলিজ পেজ খোলা হচ্ছে...")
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
                    conn.disconnect()
                    conn = null
                    runOnUiThread {
                        isDownloadingUpdate = false
                        btnInstallUpdate.isEnabled = true
                        openGithubFallback(ghUrl, "সরাসরি ডাউনলোড করা যায়নি ($code)। রিলিজ পেজ খোলা হচ্ছে...")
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
                            }
                        }
                        output.flush()
                    }
                }
                conn.disconnect()
                conn = null

                val isZipApk = targetFile.length() > 500_000L && targetFile.inputStream().use { s ->
                    s.read() == 0x50 && s.read() == 0x4B
                }
                if (!isZipApk) {
                    targetFile.delete()
                    runOnUiThread {
                        isDownloadingUpdate = false
                        btnInstallUpdate.isEnabled = true
                        showUpdateProgress("সঠিক APK ফাইল পাওয়া যায়নি।")
                    }
                    return@execute
                }

                downloadedApkFile = targetFile
                runOnUiThread {
                    isDownloadingUpdate = false
                    btnInstallUpdate.isEnabled = true
                    btnInstallUpdate.text = "ইনস্টল করুন"
                    showUpdateProgress("ডাউনলোড সম্পন্ন! ইনস্টলার খোলা হচ্ছে...")
                    if (!canInstallUnknownApps()) requestUnknownAppsPermission()
                    else launchApkInstaller(targetFile)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    isDownloadingUpdate = false
                    btnInstallUpdate.isEnabled = true
                    showUpdateProgress("ডাউনলোডে সমস্যা: ${e.message ?: "নেটওয়ার্ক ত্রুটি"}")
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
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) packageManager.canRequestPackageInstalls() else true
    }

    private fun requestUnknownAppsPermission() {
        waitingForInstallPermission = true
        showUpdateProgress("ইনস্টল করতে পরের স্ক্রিনে 'Allow from this source' চালু করুন।")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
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
                        runOnUiThread { showTestMessage("সার্ভার চালু হচ্ছে, আবার চেষ্টা করা হচ্ছে...", isError = false) }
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
                            showTestMessage("এটি প্রিভিউ লিংক — Publish করা পাবলিক লিংক বসান।", isError = true)
                            return@runOnUiThread
                        }
                        if (code in 200..299) {
                            try {
                                val json = JSONObject(body)
                                val reply = json.optString("reply", "").trim()
                                if (reply.isNotEmpty()) showTestMessage("সংযোগ সফল!\n$reply", isError = false)
                                else showTestMessage("রিপ্লাই খালি এসেছে।", isError = true)
                            } catch (_: Exception) {
                                showTestMessage("JSON ত্রুটি ($code)", isError = true)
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
                } finally {
                    try {
                        conn?.disconnect()
                    } catch (_: Exception) {
                    }
                }
            }
            runOnUiThread {
                showTestMessage("সংযোগ করা যায়নি: ${lastError?.message ?: "timeout"}", isError = true)
            }
        }
    }

    private fun showTestMessage(text: String, isError: Boolean) {
        tvTestResult.visibility = View.VISIBLE
        tvTestResult.text = text
        tvTestResult.setTextColor(getColor(if (isError) R.color.status_error else R.color.brand_teal))
    }
}
