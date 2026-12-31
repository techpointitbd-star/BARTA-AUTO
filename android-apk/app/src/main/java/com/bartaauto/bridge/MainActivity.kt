package com.bartaauto.bridge

import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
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
import java.security.MessageDigest
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newFixedThreadPool(3)

    private lateinit var tvShopName: TextView
    private lateinit var tvAppVersion: TextView

    private lateinit var tabControl: Button
    private lateinit var tabDashboard: Button
    private lateinit var tabOrders: Button
    private lateinit var tabEscalations: Button
    private lateinit var tabProducts: Button
    private lateinit var tabSettings: Button

    private lateinit var scrollNative: ScrollView
    private lateinit var sectionWebDashboard: LinearLayout
    private lateinit var webDashboard: WebView
    private lateinit var tvWebStatus: TextView
    private var webDashboardLoaded: Boolean = false
    private var activeTabIndex: Int = 0

    private lateinit var sectionControl: LinearLayout
    private lateinit var sectionOrders: LinearLayout
    private lateinit var sectionEscalations: LinearLayout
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
    private lateinit var tvAccessibilityStatus: TextView
    private lateinit var tvLastReply: TextView
    private lateinit var tvTestResult: TextView
    private lateinit var etWebhookUrl: EditText
    private lateinit var swAutoReplyMaster: Switch
    private lateinit var swZeroTokenFaq: Switch
    private lateinit var swDiscountHold: Switch
    private lateinit var swMoqRule: Switch
    private lateinit var swEnabled: Switch
    private lateinit var cbWhatsappBusiness: CheckBox
    private lateinit var cbMetaBusiness: CheckBox
    private lateinit var cbIgnoreGroups: CheckBox
    private lateinit var etAllowedPages: EditText
    private lateinit var etIgnoredContacts: EditText
    private lateinit var btnSaveFilters: Button

    // Orders views
    private lateinit var tvOrdersSummary: TextView
    private lateinit var tvOrdersStatus: TextView
    private lateinit var containerOrders: LinearLayout
    private var cachedProducts: JSONArray = JSONArray()
    private var deliveryInsideCharge: Int = 70
    private var deliveryOutsideCharge: Int = 130

    // Escalations (bargaining & wholesale) views
    private lateinit var tvEscalationsSummary: TextView
    private lateinit var tvEscalationsStatus: TextView
    private lateinit var containerEscalations: LinearLayout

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
        tabDashboard = findViewById(R.id.tabDashboard)
        tabOrders = findViewById(R.id.tabOrders)
        tabEscalations = findViewById(R.id.tabEscalations)
        tabProducts = findViewById(R.id.tabProducts)
        tabSettings = findViewById(R.id.tabSettings)

        scrollNative = findViewById(R.id.scrollNative)
        sectionWebDashboard = findViewById(R.id.sectionWebDashboard)
        webDashboard = findViewById(R.id.webDashboard)
        tvWebStatus = findViewById(R.id.tvWebStatus)
        initWebDashboard()

        sectionControl = findViewById(R.id.sectionControl)
        sectionOrders = findViewById(R.id.sectionOrders)
        sectionEscalations = findViewById(R.id.sectionEscalations)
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
        tvAccessibilityStatus = findViewById(R.id.tvAccessibilityStatus)
        tvLastReply = findViewById(R.id.tvLastReply)
        tvTestResult = findViewById(R.id.tvTestResult)
        etWebhookUrl = findViewById(R.id.etWebhookUrl)
        swAutoReplyMaster = findViewById(R.id.swAutoReplyMaster)
        swZeroTokenFaq = findViewById(R.id.swZeroTokenFaq)
        swDiscountHold = findViewById(R.id.swDiscountHold)
        swMoqRule = findViewById(R.id.swMoqRule)
        swEnabled = findViewById(R.id.swEnabled)
        cbWhatsappBusiness = findViewById(R.id.cbWhatsappBusiness)
        cbMetaBusiness = findViewById(R.id.cbMetaBusiness)
        cbIgnoreGroups = findViewById(R.id.cbIgnoreGroups)
        etAllowedPages = findViewById(R.id.etAllowedPages)
        etIgnoredContacts = findViewById(R.id.etIgnoredContacts)
        btnSaveFilters = findViewById(R.id.btnSaveFilters)

        tvOrdersSummary = findViewById(R.id.tvOrdersSummary)
        tvOrdersStatus = findViewById(R.id.tvOrdersStatus)
        containerOrders = findViewById(R.id.containerOrders)

        tvEscalationsSummary = findViewById(R.id.tvEscalationsSummary)
        tvEscalationsStatus = findViewById(R.id.tvEscalationsStatus)
        containerEscalations = findViewById(R.id.containerEscalations)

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
        cbWhatsappBusiness.isChecked = Prefs.allowWhatsappBusiness(this)
        cbMetaBusiness.isChecked = Prefs.allowMetaBusiness(this)
        cbIgnoreGroups.isChecked = Prefs.ignoreGroups(this)
        etAllowedPages.setText(Prefs.allowedPages(this))
        etIgnoredContacts.setText(Prefs.ignoredContacts(this))
        etWebhookUrl.setText(Prefs.webhookUrl(this))

        tabControl.setOnClickListener { selectTab(0) }
        tabDashboard.setOnClickListener {
            selectTab(1)
            ensureWebDashboardLoaded()
        }
        tabOrders.setOnClickListener {
            selectTab(2)
            loadOrdersFromServer()
        }
        tabEscalations.setOnClickListener {
            selectTab(3)
            loadEscalationsFromServer()
        }
        tabProducts.setOnClickListener {
            selectTab(4)
            loadProductsFromServer()
        }
        tabSettings.setOnClickListener {
            selectTab(5)
            loadSettingsFromServer()
        }

        findViewById<Button>(R.id.btnWebBack).setOnClickListener {
            if (webDashboard.canGoBack()) webDashboard.goBack()
        }
        findViewById<Button>(R.id.btnWebReload).setOnClickListener {
            webDashboardLoaded = false
            ensureWebDashboardLoaded(forceReload = true)
        }

        swAutoReplyMaster.setOnCheckedChangeListener { _, isChecked ->
            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("autoReplyEnabled", isChecked))
        }
        swZeroTokenFaq.setOnCheckedChangeListener { _, isChecked ->
            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("zeroTokenEnabled", isChecked))
        }
        swDiscountHold.setOnCheckedChangeListener { _, isChecked ->
            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("discountEscalationEnabled", isChecked))
        }
        swMoqRule.setOnCheckedChangeListener { _, isChecked ->
            if (!suppressBridgePush) pushAutomationToServer(JSONObject().put("moqRuleEnabled", isChecked))
        }
        swEnabled.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setEnabled(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbWhatsappBusiness.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setAllowWhatsappBusiness(this, isChecked)
            if (!suppressBridgePush) pushBridgeToServer(showToast = false)
        }
        cbMetaBusiness.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setAllowMetaBusiness(this, isChecked)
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
            pushAutomationToServer(
                JSONObject()
                    .put("autoReplyEnabled", swAutoReplyMaster.isChecked)
                    .put("zeroTokenEnabled", swZeroTokenFaq.isChecked)
                    .put("discountEscalationEnabled", swDiscountHold.isChecked)
                    .put("moqRuleEnabled", swMoqRule.isChecked)
            )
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

        findViewById<Button>(R.id.btnOpenAccessibility).setOnClickListener {
            try {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_SETTINGS))
            }
        }

        findViewById<Button>(R.id.btnRefreshOrders).setOnClickListener { loadOrdersFromServer() }
        findViewById<Button>(R.id.btnRefreshEscalations).setOnClickListener { loadEscalationsFromServer() }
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

    private fun initWebDashboard() {
        val ws: WebSettings = webDashboard.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.loadWithOverviewMode = true
        ws.useWideViewPort = true
        ws.builtInZoomControls = false
        ws.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webDashboard, true)
        webDashboard.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase() ?: return false
                return if (scheme == "https" || scheme == "http") {
                    false
                } else {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (_: Exception) {
                    }
                    true
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                tvWebStatus.text = "লোড হচ্ছে..."
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                tvWebStatus.text = "পূর্ণ ওয়েব ড্যাশবোর্ড"
                cookieManager.flush()
            }
        }
    }

    private fun resolveDashboardBaseUrl(): String? {
        val raw = Prefs.webhookUrl(this).trim()
        if (!raw.startsWith("https://")) return null
        return try {
            val uri = Uri.parse(raw)
            val authority = uri.authority ?: return null
            "https://$authority/"
        } catch (_: Exception) {
            null
        }
    }

    private fun ensureWebDashboardLoaded(forceReload: Boolean = false) {
        val baseUrl = resolveDashboardBaseUrl()
        if (baseUrl == null) {
            tvWebStatus.text = "সেটিংস ট্যাবে সঠিক https:// সার্ভার লিংক সেভ করুন"
            return
        }
        if (forceReload || !webDashboardLoaded) {
            webDashboardLoaded = true
            webDashboard.loadUrl(baseUrl)
        }
    }

    private fun selectTab(index: Int) {
        activeTabIndex = index
        val isWeb = index == 1
        sectionWebDashboard.visibility = if (isWeb) View.VISIBLE else View.GONE
        scrollNative.visibility = if (isWeb) View.GONE else View.VISIBLE

        val nativeSections = mapOf(
            0 to sectionControl,
            2 to sectionOrders,
            3 to sectionEscalations,
            4 to sectionProducts,
            5 to sectionSettings
        )
        for ((idx, view) in nativeSections) {
            view.visibility = if (idx == index) View.VISIBLE else View.GONE
        }

        val buttons = listOf(tabControl, tabDashboard, tabOrders, tabEscalations, tabProducts, tabSettings)
        for (i in buttons.indices) {
            val active = i == index
            if (active) {
                buttons[i].setBackgroundResource(R.drawable.bg_btn_primary)
                buttons[i].backgroundTintList = null
                buttons[i].setTextColor(getColor(R.color.text_on_accent))
                buttons[i].setTypeface(null, android.graphics.Typeface.BOLD)
            } else {
                buttons[i].setBackgroundColor(android.graphics.Color.TRANSPARENT)
                buttons[i].backgroundTintList = null
                buttons[i].setTextColor(getColor(R.color.text_secondary))
                buttons[i].setTypeface(null, android.graphics.Typeface.NORMAL)
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (activeTabIndex == 1 && webDashboard.canGoBack()) {
            webDashboard.goBack()
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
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

    private fun normalizeBdPhone(raw: String): String {
        val digits = raw.replace(Regex("\\D+"), "")
        if (digits.isEmpty()) return ""
        if (digits.startsWith("880") && digits.length >= 13) return digits
        if (digits.startsWith("01") && digits.length == 11) return "88$digits"
        if (digits.startsWith("1") && digits.length == 10) return "880$digits"
        return digits
    }

    private fun openDialer(phone: String) {
        val clean = phone.replace(Regex("[^\\d+]"), "")
        if (clean.isEmpty()) {
            Toast.makeText(this, "ফোন নম্বর নেই", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean")))
        } catch (_: Exception) {
            Toast.makeText(this, "কল অ্যাপ খোলা যায়নি", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openWhatsAppWithText(phone: String, message: String) {
        val waPhone = normalizeBdPhone(phone)
        if (waPhone.isEmpty()) {
            Toast.makeText(this, "সঠিক ফোন নম্বর নেই", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val encoded = URLEncoder.encode(message, "UTF-8")
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$waPhone?text=$encoded")))
        } catch (_: Exception) {
            Toast.makeText(this, "WhatsApp খোলা যায়নি", Toast.LENGTH_SHORT).show()
        }
    }

    private fun buildOrderWhatsAppMessage(o: JSONObject): String {
        val code = o.optString("orderCode")
        val status = o.optString("status", "pending")
        val statusBn = when (status) {
            "confirmed" -> "কনফার্মড"
            "shipped" -> "কুরিয়ারে / পথে"
            "delivered" -> "ডেলিভার্ড"
            "cancelled" -> "বাতিল"
            else -> "নতুন / পেন্ডিং"
        }
        val sb = StringBuilder()
        sb.append("আসসালামু আলাইকুম! ").append(tvShopName.text.toString()).append(" থেকে আপনার অর্ডারের বিস্তারিত:\n\n")
        sb.append("🧾 অর্ডার নং: ").append(code).append("\n")
        sb.append("📌 স্ট্যাটাস: ").append(statusBn).append("\n")
        sb.append("👤 নাম: ").append(o.optString("customerName")).append("\n")
        val phone = o.optString("phone")
        if (phone.isNotBlank()) sb.append("📞 মোবাইল: ").append(phone).append("\n")
        val addr = o.optString("address")
        if (addr.isNotBlank()) sb.append("📍 ঠিকানা: ").append(addr).append("\n")
        sb.append("\n📦 অর্ডারকৃত পণ্য:\n\n")
        var subtotal = 0
        val itemsArr = o.optJSONArray("items")
        if (itemsArr != null && itemsArr.length() > 0) {
            for (k in 0 until itemsArr.length()) {
                val it = itemsArr.getJSONObject(k)
                val nm = it.optString("productName")
                val q = it.optInt("quantity", 1).coerceAtLeast(1)
                val up = it.optInt("unitPrice", 0).coerceAtLeast(0)
                val lineTotal = up * q
                subtotal += lineTotal
                sb.append("${k + 1}. ").append(nm).append("\n")
                if (up > 0) {
                    sb.append("   ${q} × ৳${up} = ৳${lineTotal}\n\n")
                } else {
                    sb.append("   পরিমাণ: ${q}টি\n\n")
                }
            }
        } else {
            val q = o.optInt("quantity", 1).coerceAtLeast(1)
            val up = o.optInt("unitPrice", 0).coerceAtLeast(0)
            subtotal = up * q
            sb.append("1. ").append(o.optString("productName")).append("\n")
            if (up > 0) {
                sb.append("   ${q} × ৳${up} = ৳${subtotal}\n\n")
            } else {
                sb.append("   পরিমাণ: ${q}টি\n\n")
            }
        }
        val dc = o.optInt("deliveryCharge", 0)
        val total = o.optInt("totalAmount", 0)
        val areaLabel = if (o.optString("deliveryArea") == "inside_dhaka") "ঢাকার ভেতরে" else "ঢাকার বাইরে"
        sb.append("──────────────\n")
        if (subtotal > 0) sb.append("পণ্যের মূল্য: ৳").append(subtotal).append("\n")
        if (dc > 0) sb.append("ডেলিভারি চার্জ (").append(areaLabel).append("): ৳").append(dc).append("\n")
        if (total > 0) sb.append("মোট বিল: ৳").append(total).append("\n")
        val problem = o.optString("customerProblem")
        if (problem.isNotBlank()) sb.append("📝 বিশেষ নোট/সমস্যা: ").append(problem).append("\n")
        sb.append("\nকোনো পরিবর্তন বা প্রশ্ন থাকলে রিপ্লাই করুন। ধন্যবাদ!")
        return sb.toString().trim()
    }

    private fun loadOrdersFromServer() {
        tvOrdersStatus.text = "অর্ডার লোড হচ্ছে..."
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/orders")
                var loadedProducts = cachedProducts
                try {
                    val (pCode, pBody) = mobileApiRequest("GET", "/api/mobile/products")
                    if (pCode in 200..299) {
                        loadedProducts = JSONObject(pBody).optJSONArray("products") ?: JSONArray()
                    }
                } catch (_: Exception) {
                }
                runOnUiThread {
                    cachedProducts = loadedProducts
                    if (code !in 200..299) {
                        tvOrdersStatus.text = "অর্ডার লোড হয়নি ($code): সার্ভার লিংক ও টোকেন চেক করুন।"
                        return@runOnUiThread
                    }
                    val json = JSONObject(body)
                    deliveryInsideCharge = json.optInt("deliveryInsideDhaka", deliveryInsideCharge)
                    deliveryOutsideCharge = json.optInt("deliveryOutsideDhaka", deliveryOutsideCharge)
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
            val phone = o.optString("phone")
            val statusBn = when (status) {
                "confirmed" -> "কনফার্মড"
                "shipped" -> "শিপড / পথে"
                "delivered" -> "ডেলিভার্ড"
                "cancelled" -> "বাতিল"
                else -> "নতুন / পেন্ডিং"
            }

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.bg_card)
                setPadding(pad, pad, pad, pad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = gap }
            }

            val title = TextView(this).apply {
                text = "$code · $statusBn"
                setTextColor(getColor(if (status == "cancelled") R.color.status_error else R.color.brand_teal))
                textSize = 13f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val cust = TextView(this).apply {
                text = "${o.optString("customerName")}${if (phone.isNotBlank()) " · $phone" else ""}"
                setTextColor(getColor(R.color.text_primary))
                textSize = 14f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }

            // Direct Call & WhatsApp buttons row when phone exists
            val contactRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (6 * dp).toInt() }
            }
            if (phone.isNotBlank()) {
                val btnCall = Button(this).apply {
                    text = "📞 কল করুন"
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                    setTextColor(getColor(R.color.text_primary))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {
                        marginEnd = (4 * dp).toInt()
                    }
                    setOnClickListener { openDialer(phone) }
                }
                val btnWa = Button(this).apply {
                    text = "💬 WhatsApp-এ অর্ডার"
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal_soft))
                    setTextColor(getColor(R.color.brand_teal))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1.3f)
                    setOnClickListener { openWhatsAppWithText(phone, buildOrderWhatsAppMessage(o)) }
                }
                contactRow.addView(btnCall)
                contactRow.addView(btnWa)
            }

            val itemsArr = o.optJSONArray("items")
            val itemLines = if (itemsArr != null && itemsArr.length() > 0) {
                val list = mutableListOf<String>()
                for (k in 0 until itemsArr.length()) {
                    val it = itemsArr.getJSONObject(k)
                    val up = it.optInt("unitPrice", 0)
                    val q = it.optInt("quantity", 1)
                    list.add("• ${it.optString("productName")} × $q${if (up > 0) " (৳${up * q})" else ""}")
                }
                list.joinToString("\n")
            } else {
                "• ${o.optString("productName")} × ${o.optInt("quantity", 1)}"
            }

            val details = TextView(this).apply {
                val totalAmt = o.optInt("totalAmount", 0)
                val deliveryAmt = o.optInt("deliveryCharge", 0)
                val addr = o.optString("address")
                val problem = o.optString("customerProblem")
                val courierName = o.optString("courierName")
                val trackingCode = o.optString("trackingCode")
                val courierStatus = o.optString("courierStatus")
                val courierLine = listOf(
                    courierName,
                    if (trackingCode.isNotBlank()) "ট্র্যাকিং: $trackingCode" else "",
                    courierStatus
                ).filter { it.isNotBlank() }.joinToString(" · ")
                text = itemLines +
                    (if (totalAmt > 0) "\nমোট: ৳$totalAmt (ডেলিভারি ৳$deliveryAmt)" else "") +
                    (if (addr.isNotBlank()) "\nঠিকানা: $addr" else "") +
                    (if (problem.isNotBlank()) "\nসমস্যা/নোট: $problem" else "") +
                    (if (courierLine.isNotBlank()) "\nকুরিয়ার: $courierLine" else "")
                setTextColor(getColor(R.color.text_secondary))
                textSize = 12f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (4 * dp).toInt() }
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

            val toolsRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (6 * dp).toInt() }
            }
            val btnEdit = Button(this).apply {
                text = "✏️ অর্ডার এডিট / পণ্য যোগ"
                isAllCaps = false
                textSize = 11f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.text_primary))
                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f).apply {
                    marginEnd = (4 * dp).toInt()
                }
                setOnClickListener { showEditOrderDialog(o) }
            }
            val btnCourier = Button(this).apply {
                text = "🚚 কুরিয়ার তথ্য"
                isAllCaps = false
                textSize = 11f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.brand_teal))
                layoutParams = LinearLayout.LayoutParams(0, (36 * dp).toInt(), 1f)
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
            toolsRow.addView(btnEdit)
            toolsRow.addView(btnCourier)

            card.addView(title)
            card.addView(cust)
            if (phone.isNotBlank()) card.addView(contactRow)
            card.addView(details)
            if (status == "cancelled") {
                val btnRestore = Button(this).apply {
                    text = "↩️ বাতিল অর্ডার আবার ফিরিয়ে আনুন (পেন্ডিং)"
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal))
                    setTextColor(getColor(R.color.surface))
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        (38 * dp).toInt()
                    ).apply { topMargin = (8 * dp).toInt() }
                    setOnClickListener { updateOrderStatus(id, "pending") }
                }
                card.addView(btnRestore)
            }
            card.addView(row)
            card.addView(toolsRow)
            containerOrders.addView(card)
        }
    }

    private fun showEditOrderDialog(order: JSONObject) {
        val orderId = order.optString("id")
        val orderCode = order.optString("orderCode")
        val dp = resources.displayMetrics.density
        val pad = (14 * dp).toInt()

        val scroll = ScrollView(this)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, pad / 2)
        }
        scroll.addView(box)

        val etName = EditText(this).apply {
            hint = "কাস্টমারের নাম"
            setText(order.optString("customerName"))
        }
        val etPhone = EditText(this).apply {
            hint = "মোবাইল নম্বর"
            setText(order.optString("phone"))
        }
        val etAddr = EditText(this).apply {
            hint = "পূর্ণ ঠিকানা"
            setText(order.optString("address"))
        }
        val etProblem = EditText(this).apply {
            hint = "কাস্টমারের সমস্যা / বিশেষ নোট"
            setText(order.optString("customerProblem"))
        }
        val cbInsideDhaka = CheckBox(this).apply {
            text = "ঢাকার ভেতরে (ডেলিভারি ৳$deliveryInsideCharge; আনচেক করলে ৳$deliveryOutsideCharge)"
            isChecked = order.optString("deliveryArea", "outside_dhaka") == "inside_dhaka"
        }

        // Mutable working list of items
        val itemsList = mutableListOf<JSONObject>()
        val existingArr = order.optJSONArray("items")
        if (existingArr != null && existingArr.length() > 0) {
            for (k in 0 until existingArr.length()) {
                val src = existingArr.getJSONObject(k)
                itemsList.add(JSONObject(src.toString()))
            }
        } else {
            itemsList.add(
                JSONObject().apply {
                    put("productId", if (order.isNull("productId")) JSONObject.NULL else order.optString("productId"))
                    put("productName", order.optString("productName", "পণ্য"))
                    put("quantity", order.optInt("quantity", 1).coerceAtLeast(1))
                    put("unitPrice", order.optInt("unitPrice", 0).coerceAtLeast(0))
                }
            )
        }

        val itemsContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val tvTotalPreview = TextView(this).apply {
            setTextColor(getColor(R.color.brand_teal))
            textSize = 13f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, (8 * dp).toInt(), 0, (4 * dp).toInt())
        }

        fun refreshItemViews() {
            itemsContainer.removeAllViews()
            var subtotal = 0
            for (idx in itemsList.indices) {
                val item = itemsList[idx]
                val q = item.optInt("quantity", 1).coerceAtLeast(1)
                val up = item.optInt("unitPrice", 0).coerceAtLeast(0)
                subtotal += q * up

                val itemRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    setPadding(0, (4 * dp).toInt(), 0, (4 * dp).toInt())
                }
                val tvItem = TextView(this).apply {
                    text = "${item.optString("productName")} × $q (৳${up * q})"
                    textSize = 12f
                    setTextColor(getColor(R.color.text_primary))
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                }
                val btnPlus = Button(this).apply {
                    text = "+"
                    textSize = 12f
                    setPadding(0, 0, 0, 0)
                    layoutParams = LinearLayout.LayoutParams((36 * dp).toInt(), (32 * dp).toInt())
                    setOnClickListener {
                        item.put("quantity", (q + 1).coerceAtMost(99))
                        refreshItemViews()
                    }
                }
                val btnMinus = Button(this).apply {
                    text = "-"
                    textSize = 12f
                    setPadding(0, 0, 0, 0)
                    layoutParams = LinearLayout.LayoutParams((36 * dp).toInt(), (32 * dp).toInt())
                    setOnClickListener {
                        if (q > 1) {
                            item.put("quantity", q - 1)
                        } else {
                            itemsList.removeAt(idx)
                        }
                        refreshItemViews()
                    }
                }
                itemRow.addView(tvItem)
                itemRow.addView(btnMinus)
                itemRow.addView(btnPlus)
                itemsContainer.addView(itemRow)
            }
            val dc = if (subtotal > 0) {
                if (cbInsideDhaka.isChecked) deliveryInsideCharge else deliveryOutsideCharge
            } else 0
            tvTotalPreview.text = "সাবটোটাল: ৳$subtotal + ডেলিভারি: ৳$dc = মোট: ৳${subtotal + dc}"
        }

        cbInsideDhaka.setOnCheckedChangeListener { _, _ -> refreshItemViews() }

        val lblItems = TextView(this).apply {
            text = "অর্ডারের পণ্যসমূহ:"
            textSize = 12f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, (8 * dp).toInt(), 0, (4 * dp).toInt())
        }

        box.addView(etName)
        box.addView(etPhone)
        box.addView(etAddr)
        box.addView(etProblem)
        box.addView(cbInsideDhaka)
        box.addView(lblItems)
        box.addView(itemsContainer)

        // Product catalog dropdown to add more products
        if (cachedProducts.length() > 0) {
            val labels = mutableListOf<String>()
            for (pIdx in 0 until cachedProducts.length()) {
                val p = cachedProducts.getJSONObject(pIdx)
                labels.add("${p.optString("name")} — ৳${p.optInt("price", 0)}")
            }
            val spinner = Spinner(this).apply {
                adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, labels)
            }
            val btnAddProd = Button(this).apply {
                text = "+ নির্বাচিত পণ্য যোগ করুন"
                isAllCaps = false
                textSize = 12f
                backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                setTextColor(getColor(R.color.brand_teal))
                setOnClickListener {
                    val pos = spinner.selectedItemPosition
                    if (pos in 0 until cachedProducts.length()) {
                        val chosen = cachedProducts.getJSONObject(pos)
                        val pid = chosen.optString("id")
                        val existing = itemsList.firstOrNull { it.optString("productId") == pid }
                        if (existing != null) {
                            existing.put("quantity", (existing.optInt("quantity", 1) + 1).coerceAtMost(99))
                        } else {
                            itemsList.add(
                                JSONObject().apply {
                                    put("productId", pid)
                                    put("productName", chosen.optString("name"))
                                    put("quantity", 1)
                                    put("unitPrice", chosen.optInt("price", 0))
                                }
                            )
                        }
                        refreshItemViews()
                    }
                }
            }
            box.addView(spinner)
            box.addView(btnAddProd)
        }

        box.addView(tvTotalPreview)
        refreshItemViews()

        AlertDialog.Builder(this)
            .setTitle("$orderCode — অর্ডার এডিট করুন")
            .setView(scroll)
            .setNegativeButton("বাতিল", null)
            .setPositiveButton("সেভ করুন") { _, _ ->
                val itemsJson = JSONArray()
                for (item in itemsList) itemsJson.put(item)
                val payload = JSONObject().apply {
                    put("customerName", etName.text.toString().trim())
                    put("phone", etPhone.text.toString().trim())
                    put("address", etAddr.text.toString().trim())
                    put("customerProblem", etProblem.text.toString().trim())
                    put("deliveryArea", if (cbInsideDhaka.isChecked) "inside_dhaka" else "outside_dhaka")
                    if (itemsJson.length() > 0) put("items", itemsJson)
                }
                executor.execute {
                    try {
                        val (resCode, _) = mobileApiRequest("PUT", "/api/mobile/orders/$orderId", payload)
                        runOnUiThread {
                            if (resCode in 200..299) {
                                Toast.makeText(this@MainActivity, "অর্ডার আপডেট ও ওয়েবসাইটে সিঙ্ক হয়েছে", Toast.LENGTH_SHORT).show()
                                loadOrdersFromServer()
                            } else {
                                Toast.makeText(this@MainActivity, "সেভ হয়নি ($resCode)", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } catch (e: Exception) {
                        runOnUiThread { Toast.makeText(this@MainActivity, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show() }
                    }
                }
            }
            .show()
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
        val scroll = ScrollView(this)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, pad / 2)
        }
        scroll.addView(box)

        val lblMode = TextView(this).apply {
            text = "ডেলিভারি ধরন"
            textSize = 12f
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, (4 * dp).toInt())
        }
        val rgDelivery = android.widget.RadioGroup(this).apply {
            orientation = android.widget.RadioGroup.HORIZONTAL
        }
        val rbHome = android.widget.RadioButton(this).apply {
            id = View.generateViewId()
            text = "হোম ডেলিভারি"
            isChecked = !currentStatus.contains("পয়েন্ট") && !currentStatus.lowercase().contains("point")
        }
        val rbPoint = android.widget.RadioButton(this).apply {
            id = View.generateViewId()
            text = "পয়েন্ট ডেলিভারি"
            isChecked = currentStatus.contains("পয়েন্ট") || currentStatus.lowercase().contains("point")
        }
        rgDelivery.addView(rbHome)
        rgDelivery.addView(rbPoint)

        val providers = listOf("Steadfast", "Pathao", "RedX")
        val spProvider = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, providers)
            val idx = providers.indexOfFirst { it.equals(currentCourier, ignoreCase = true) }
            if (idx >= 0) setSelection(idx)
        }

        val etCourier = EditText(this).apply {
            hint = "কুরিয়ার নাম (ম্যানুয়াল সেভ)"
            setText(currentCourier)
        }
        val etTrack = EditText(this).apply {
            hint = "ট্র্যাকিং কোড"
            setText(currentTracking)
        }
        val etCStatus = EditText(this).apply {
            hint = "স্ট্যাটাস"
            setText(currentStatus)
        }

        box.addView(lblMode)
        box.addView(rgDelivery)
        box.addView(spProvider)
        box.addView(etCourier)
        box.addView(etTrack)
        box.addView(etCStatus)

        AlertDialog.Builder(this)
            .setTitle("$orderCode · কুরিয়ার")
            .setView(scroll)
            .setNegativeButton("বাতিল", null)
            .setNeutralButton("ম্যানুয়াল সেভ") { _, _ ->
                val modeLabel = if (rbPoint.isChecked) "পয়েন্ট ডেলিভারি" else "হোম ডেলিভারি"
                val st = etCStatus.text.toString().trim().ifEmpty { modeLabel }
                val payload = JSONObject().apply {
                    put("status", "shipped")
                    put("courierName", etCourier.text.toString().trim())
                    put("trackingCode", etTrack.text.toString().trim())
                    put("courierStatus", st)
                }
                executor.execute {
                    try {
                        val (resCode, _) = mobileApiRequest("PUT", "/api/mobile/orders/$orderId", payload)
                        runOnUiThread {
                            if (resCode in 200..299) {
                                Toast.makeText(this@MainActivity, "কুরিয়ার তথ্য সেভ হয়েছে", Toast.LENGTH_SHORT).show()
                                loadOrdersFromServer()
                            } else {
                                Toast.makeText(this@MainActivity, "সেভ হয়নি ($resCode)", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } catch (e: Exception) {
                        runOnUiThread { Toast.makeText(this@MainActivity, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show() }
                    }
                }
            }
            .setPositiveButton("API-তে পাঠান") { _, _ ->
                val provider = providers[spProvider.selectedItemPosition].lowercase()
                val deliveryType = if (rbPoint.isChecked) "point" else "home"
                val deliveryLabel = if (rbPoint.isChecked) "পয়েন্ট ডেলিভারি" else "হোম ডেলিভারি"
                val payload = JSONObject().apply {
                    put("provider", provider)
                    put("deliveryType", deliveryType)
                }
                executor.execute {
                    try {
                        val (resCode, body) = mobileApiRequest(
                            "POST",
                            "/api/mobile/orders/$orderId/dispatch-courier",
                            payload
                        )
                        runOnUiThread {
                            if (resCode in 200..299) {
                                Toast.makeText(
                                    this@MainActivity,
                                    "$provider ($deliveryLabel) বুকিং সফল",
                                    Toast.LENGTH_SHORT
                                ).show()
                                loadOrdersFromServer()
                            } else {
                                val errMsg = try {
                                    JSONObject(body).optString("error", "বুকিং হয়নি ($resCode)")
                                } catch (_: Exception) {
                                    "বুকিং হয়নি ($resCode)"
                                }
                                Toast.makeText(this@MainActivity, errMsg, Toast.LENGTH_LONG).show()
                            }
                        }
                    } catch (e: Exception) {
                        runOnUiThread {
                            Toast.makeText(this@MainActivity, "ত্রুটি: ${e.message}", Toast.LENGTH_SHORT).show()
                        }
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

    private fun loadEscalationsFromServer() {
        tvEscalationsStatus.text = "লোড হচ্ছে..."
        executor.execute {
            try {
                val (code, body) = mobileApiRequest("GET", "/api/mobile/escalations")
                runOnUiThread {
                    if (code !in 200..299) {
                        tvEscalationsStatus.text = "লোড হয়নি ($code): সার্ভার লিংক ও টোকেন চেক করুন।"
                        return@runOnUiThread
                    }
                    val json = JSONObject(body)
                    val list = json.optJSONArray("escalations") ?: JSONArray()
                    val openCount = json.optInt("openCount", 0)
                    tvEscalationsSummary.text = "দামাদামি ও হোলসেল (${list.length()}) · অপেক্ষমাণ $openCount"
                    tvEscalationsStatus.text = if (list.length() == 0) {
                        "এখনো কোনো দামাদামি বা হোলসেল রিকোয়েস্ট আসেনি।"
                    } else {
                        "মোট ${list.length()}টি চ্যাট ফলো-আপের জন্য আলাদা করা আছে।"
                    }
                    renderEscalationCards(list)
                }
            } catch (e: Exception) {
                runOnUiThread { tvEscalationsStatus.text = "ত্রুটি: ${e.message ?: "নেটওয়ার্ক সমস্যা"}" }
            }
        }
    }

    private fun renderEscalationCards(list: JSONArray) {
        containerEscalations.removeAllViews()
        val dp = resources.displayMetrics.density
        val pad = (12 * dp).toInt()
        val gap = (10 * dp).toInt()

        for (i in 0 until list.length()) {
            val item = list.getJSONObject(i)
            val id = item.optString("id")
            val sender = item.optString("senderName")
            val phone = item.optString("phone")
            val category = item.optString("category", "discount")
            val status = item.optString("status", "open")
            val catBn = when (category) {
                "wholesale" -> "হোলসেল / পাইকারি"
                "both" -> "দামাদামি ও হোলসেল"
                else -> "দামাদামি / ডিসকাউন্ট"
            }
            val stBn = when (status) {
                "contacted" -> "যোগাযোগ হয়েছে"
                "resolved" -> "সমাধান"
                else -> "অপেক্ষমাণ"
            }

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.bg_card)
                setPadding(pad, pad, pad, pad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = gap }
            }

            val badge = TextView(this).apply {
                text = "$catBn · $stBn"
                setTextColor(getColor(if (status == "open") R.color.status_warn else R.color.brand_teal))
                textSize = 12f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val nameView = TextView(this).apply {
                text = "$sender${if (phone.isNotBlank()) " · $phone" else ""}"
                setTextColor(getColor(R.color.text_primary))
                textSize = 14f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val msgView = TextView(this).apply {
                val prod = item.optString("matchedProductName")
                text = (if (prod.isNotBlank()) "পণ্য: $prod\n" else "") +
                    "কাস্টমার: ${item.optString("customerMessage")}"
                setTextColor(getColor(R.color.text_secondary))
                textSize = 12f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (4 * dp).toInt() }
            }

            card.addView(badge)
            card.addView(nameView)
            card.addView(msgView)

            if (phone.isNotBlank()) {
                val contactRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    ).apply { topMargin = (6 * dp).toInt() }
                }
                val btnCall = Button(this).apply {
                    text = "📞 কল"
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.bg_canvas))
                    setTextColor(getColor(R.color.text_primary))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {
                        marginEnd = (4 * dp).toInt()
                    }
                    setOnClickListener { openDialer(phone) }
                }
                val btnWa = Button(this).apply {
                    text = "💬 WhatsApp"
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.brand_teal_soft))
                    setTextColor(getColor(R.color.brand_teal))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f)
                    setOnClickListener {
                        openWhatsAppWithText(
                            phone,
                            "আসসালামু আলাইকুম $sender! আপনার $catBn সংক্রান্ত মেসেজটি পেয়েছি। আপনি কয় পিস নিতে চান জানালে আমরা সেরা দামটি জানিয়ে দেবো।"
                        )
                    }
                }
                contactRow.addView(btnCall)
                contactRow.addView(btnWa)
                card.addView(contactRow)
            }

            val stRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = (6 * dp).toInt() }
            }
            for ((label, nextSt) in listOf(Pair("যোগাযোগ হয়েছে", "contacted"), Pair("সমাধান", "resolved"))) {
                val btn = Button(this).apply {
                    text = label
                    isAllCaps = false
                    textSize = 11f
                    backgroundTintList = android.content.res.ColorStateList.valueOf(
                        getColor(if (status == nextSt) R.color.brand_teal else R.color.bg_canvas)
                    )
                    setTextColor(getColor(if (status == nextSt) R.color.surface else R.color.text_primary))
                    layoutParams = LinearLayout.LayoutParams(0, (34 * dp).toInt(), 1f).apply {
                        marginEnd = (4 * dp).toInt()
                    }
                    setOnClickListener { updateEscalationStatus(id, nextSt) }
                }
                stRow.addView(btn)
            }
            card.addView(stRow)
            containerEscalations.addView(card)
        }
    }

    private fun updateEscalationStatus(escId: String, status: String) {
        executor.execute {
            try {
                val (code, _) = mobileApiRequest(
                    "PUT",
                    "/api/mobile/escalations/$escId",
                    JSONObject().put("status", status)
                )
                runOnUiThread {
                    if (code in 200..299) {
                        Toast.makeText(this, "আপডেট হয়েছে", Toast.LENGTH_SHORT).show()
                        loadEscalationsFromServer()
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
                    cachedProducts = products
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
                setBackgroundResource(R.drawable.bg_card)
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
                        Prefs.setAllowWhatsapp(this, false)
                        if (j.has("allowWhatsappBusiness")) {
                            val v = j.optBoolean("allowWhatsappBusiness", true)
                            Prefs.setAllowWhatsappBusiness(this, v)
                            cbWhatsappBusiness.isChecked = v
                        }
                        Prefs.setAllowMessenger(this, false)
                        if (j.has("allowMetaBusiness")) {
                            val v = j.optBoolean("allowMetaBusiness", true)
                            Prefs.setAllowMetaBusiness(this, v)
                            cbMetaBusiness.isChecked = v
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
                        if (j.has("cooldownSeconds")) {
                            Prefs.setCooldownMs(this, j.optInt("cooldownSeconds", 0).coerceAtLeast(0) * 1000L)
                        }
                    } finally {
                        suppressBridgePush = false
                    }
                }
            } catch (_: Exception) {
            }
            // Sync unified automation switches from server
            try {
                val (aCode, aBody) = mobileApiRequest("GET", "/api/mobile/automation")
                if (aCode in 200..299) {
                    val aj = JSONObject(aBody)
                    runOnUiThread {
                        suppressBridgePush = true
                        try {
                            if (aj.has("autoReplyEnabled")) swAutoReplyMaster.isChecked = aj.optBoolean("autoReplyEnabled", true)
                            if (aj.has("zeroTokenEnabled")) swZeroTokenFaq.isChecked = aj.optBoolean("zeroTokenEnabled", true)
                            if (aj.has("discountEscalationEnabled")) swDiscountHold.isChecked = aj.optBoolean("discountEscalationEnabled", true)
                            if (aj.has("moqRuleEnabled")) swMoqRule.isChecked = aj.optBoolean("moqRuleEnabled", true)
                        } finally {
                            suppressBridgePush = false
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun pushAutomationToServer(patch: JSONObject) {
        val raw = Prefs.webhookUrl(this)
        if (!raw.startsWith("https://")) return
        executor.execute {
            try {
                mobileApiRequest("PUT", "/api/mobile/automation", patch)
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
            put("allowWhatsapp", false)
            put("allowWhatsappBusiness", Prefs.allowWhatsappBusiness(this@MainActivity))
            put("allowMessenger", false)
            put("allowMetaBusiness", Prefs.allowMetaBusiness(this@MainActivity))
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

    private fun isAccessibilityEnabled(): Boolean {
        if (MetaReplyBridge.isServiceConnected()) return true
        val cn = ComponentName(this, BartaAccessibilityService::class.java)
        val flat = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
        return flat != null && (flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString()))
    }

    private fun refreshPermissionStatus() {
        if (isNotificationAccessGranted()) {
            tvPermissionStatus.text = "চালু আছে — অটো-রিপ্লাইয়ের জন্য প্রস্তুত"
            tvPermissionStatus.setTextColor(getColor(R.color.brand_teal))
        } else {
            tvPermissionStatus.text = "বন্ধ আছে — নিচের বাটনে চাপ দিয়ে চালু করুন"
            tvPermissionStatus.setTextColor(getColor(R.color.status_warn))
        }

        if (isAccessibilityEnabled()) {
            tvAccessibilityStatus.text = "চালু আছে — Meta Business Suite অটো-ওপেন প্রস্তুত"
            tvAccessibilityStatus.setTextColor(getColor(R.color.brand_teal))
        } else {
            tvAccessibilityStatus.text = "বন্ধ আছে — Meta Business Suite-এ অটো-রিপ্লাই চাইলে চালু করুন"
            tvAccessibilityStatus.setTextColor(getColor(R.color.status_warn))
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
            verifyAndInstallApk(readyFile)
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
                    verifyAndInstallApk(targetFile)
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

    private fun verifyAndInstallApk(apkFile: File) {
        val currentCode = getCurrentVersionCode()
        val archiveCode = getApkVersionCode(apkFile)
        if (archiveCode != null && archiveCode <= currentCode) {
            showUpdateProgress("ডাউনলোড করা ফাইলটি নতুন ভার্সন নয় (v${pendingVersionName})।")
            return
        }

        val installedSha = getInstalledCertSha256()
        val apkSha = getApkCertSha256(apkFile)
        if (!installedSha.isNullOrBlank() && !apkSha.isNullOrBlank() && !installedSha.equals(apkSha, ignoreCase = true)) {
            showUpdateProgress("সিগনেচার ভিন্ন হওয়ায় সরাসরি আপডেট করা যাচ্ছে না। নিচের নির্দেশনা দেখুন।")
            showSignatureConflictDialog()
            return
        }

        showUpdateProgress("ডাউনলোড সম্পন্ন! ইনস্টলার খোলা হচ্ছে...")
        if (!canInstallUnknownApps()) {
            requestUnknownAppsPermission()
        } else {
            launchApkInstaller(apkFile)
        }
    }

    private fun getApkVersionCode(apkFile: File): Long? {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageArchiveInfo(apkFile.absolutePath, 0)
            } ?: return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode
            else @Suppress("DEPRECATION") info.versionCode.toLong()
        } catch (_: Exception) {
            null
        }
    }

    private fun getInstalledCertSha256(): String? {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            }
            extractCertSha256(info)
        } catch (_: Exception) {
            null
        }
    }

    private fun getApkCertSha256(apkFile: File): String? {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageArchiveInfo(apkFile.absolutePath, PackageManager.GET_SIGNATURES)
            } ?: return null
            extractCertSha256(info)
        } catch (_: Exception) {
            null
        }
    }

    private fun extractCertSha256(info: PackageInfo): String? {
        val certBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = info.signingInfo ?: return null
            val sigs = if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners else signingInfo.signingCertificateHistory
            sigs?.firstOrNull()?.toByteArray()
        } else {
            @Suppress("DEPRECATION")
            info.signatures?.firstOrNull()?.toByteArray()
        } ?: return null

        val digest = MessageDigest.getInstance("SHA-256").digest(certBytes)
        return digest.joinToString(":") { b -> "%02X".format(b) }
    }

    private fun showSignatureConflictDialog() {
        val serverLink = Prefs.webhookUrl(this).trim()
        val downloadLink = pendingDownloadUrl?.takeIf { it.startsWith("https://") }
            ?: pendingGithubUrl?.takeIf { it.startsWith("https://") }

        val message = "আগের ভার্সনটি (v${getCurrentVersionName()}) ভিন্ন সিগনেচার কী দিয়ে তৈরি হওয়ায় Android সরাসরি ওভাররাইট করতে দেয় না।\n\n" +
            "সমাধান (মাত্র একবার): আপনার সার্ভার লিংক কপি করে পুরোনো অ্যাপটি আনইনস্টল করুন, তারপর নতুন ভার্সনটি ইনস্টল করুন। আপনার সব পণ্য, অর্ডার ও সেটিংস ক্লাউডে সম্পূর্ণ নিরাপদ আছে।"

        AlertDialog.Builder(this)
            .setTitle("একবার আনইনস্টল করে আপডেট করুন")
            .setMessage(message)
            .setPositiveButton("লিংক কপি ও আনইনস্টল") { _, _ ->
                if (serverLink.isNotEmpty()) {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("Barta Auto Link", serverLink))
                    Toast.makeText(this, "সার্ভার লিংক কপি হয়েছে! আনইনস্টল শেষে নতুন APK ইনস্টল করে পেস্ট করুন।", Toast.LENGTH_LONG).show()
                }
                try {
                    val uninstallIntent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName")).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(uninstallIntent)
                } catch (_: Exception) {
                    Toast.makeText(this, "সেটিংস থেকে অ্যাপটি আনইনস্টল করুন।", Toast.LENGTH_LONG).show()
                }
            }
            .setNeutralButton("ব্রাউজারে ডাউনলোড") { _, _ ->
                if (downloadLink != null) {
                    openGithubFallback(downloadLink, "ব্রাউজারে নতুন APK ডাউনলোড শুরু হচ্ছে...")
                } else {
                    Toast.makeText(this, "ডাউনলোড লিংক পাওয়া যায়নি।", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("পরে করব", null)
            .show()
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
                put("app", "com.whatsapp.w4b")
                put("sender", "Android APK টেস্ট")
                put("message", "আসসালামু আলাইকুম, আপনাদের পণ্যের দাম কত?")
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
