package id.my.cyclopon.rider

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.content.res.ColorStateList
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private enum class Tab { COCKPIT, RIDER, LIVE_MAP }

    private lateinit var riderWebView: WebView
    private lateinit var liveMapWebView: WebView
    private lateinit var webProgressBar: ProgressBar
    private lateinit var webErrorContainer: LinearLayout
    private lateinit var btnWebRetry: Button
    private lateinit var btnBackToCockpit: Button
    private lateinit var cockpitContainer: View
    private lateinit var statusPill: MaterialCardView
    private lateinit var tvRiderStatus: TextView
    private lateinit var tvBibBadge: TextView
    private lateinit var tvGpsMeta: TextView
    private lateinit var tvStatusBadge: TextView
    private lateinit var ivStatusDot: ImageView
    private lateinit var tvErrorBanner: TextView
    private lateinit var tvMetricSent: TextView
    private lateinit var tvMetricQueued: TextView
    private lateinit var tvMetricLastFix: TextView
    private lateinit var tvMetricMode: TextView
    private lateinit var tvMetricAccuracy: TextView
    private lateinit var btnOpenRiderLogin: Button
    private lateinit var btnRefreshWeb: View
    private lateinit var btnToggleGps: MaterialButton
    private lateinit var btnBattery: Button
    private lateinit var btnLocationPermission: Button
    private lateinit var bottomNav: BottomNavigationView
    private var syncingBottomNav: Boolean = false

    private lateinit var queueDb: LocationQueueDb
    private var currentTab: Tab = Tab.COCKPIT
    private var tabSelectionInitialized: Boolean = false
    private var riderLoadedUrl: String = ""
    private var liveMapLoadedUrl: String = ""
    private var liveMapEventId: Int = -1
    private var riderHasError: Boolean = false
    private var liveMapHasError: Boolean = false

    companion object {
        private const val STATE_CURRENT_TAB = "state_current_tab"
        private const val STATE_RIDER_URL = "state_rider_url"
        private const val STATE_LIVE_MAP_URL = "state_live_map_url"
        private const val STATE_LIVE_MAP_EVENT_ID = "state_live_map_event_id"
        private const val STATE_RIDER_WEB = "state_rider_web"
        private const val STATE_LIVE_MAP_WEB = "state_live_map_web"
    }

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingStartAfterPermission = false
    private var riderScreenAwake = false

    private val syncHandler = Handler(Looper.getMainLooper())
    private val preloadWebTabsRunnable = Runnable {
        if (isFinishing || isDestroyed) return@Runnable
        // Warm the heaviest first-load tab (Live Map) first, then Cockpit.
        preloadLiveMapIfNeeded()
        syncHandler.postDelayed({
            if (!isFinishing && !isDestroyed) preloadRiderTabIfNeeded()
        }, 650L)
    }
    private val syncRunnable = object : Runnable {
        override fun run() {
            syncRiderConfigFromWebView()
            updateStatusBar()
            syncHandler.postDelayed(this, 3500L)
        }
    }

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            updateStatusBar()
            publishNativeLocation()
        }
    }

    private var lastPublishedLocation = ""

    private fun publishNativeLocation(force: Boolean = false) {
        if (!::riderWebView.isInitialized) return
        val uri = runCatching { Uri.parse(riderWebView.url ?: "") }.getOrNull() ?: return
        if (uri.scheme != "https" || uri.host != "cyclopon.my.id") return
        val tracking = TrackingPrefs.isTracking(this)
        val state = JSONObject().put("tracking", tracking)
            .put("eventId", TrackingPrefs.getEventId(this))
            .put("bib", TrackingPrefs.getBib(this))
        if (tracking) state.put("location", TrackingPrefs.getLocationSnapshot(this) ?: JSONObject.NULL)
        val encoded = state.toString()
        if (!force && encoded == lastPublishedLocation) return
        lastPublishedLocation = encoded
        riderWebView.evaluateJavascript("""
            if (location.origin === 'https://cyclopon.my.id') {
                window.CycloPonNativeLocation = JSON.parse(${JSONObject.quote(encoded)});
                window.dispatchEvent(new CustomEvent('cyclopon-native-location', {detail: window.CycloPonNativeLocation}));
            }
        """.trimIndent(), null)
    }

    private val foregroundPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true
        val coarseGranted = results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (fineGranted || coarseGranted) {
            if (pendingStartAfterPermission) {
                pendingStartAfterPermission = false
                requestBackgroundIfNeededAndStart()
            }
        } else {
            pendingStartAfterPermission = false
            Toast.makeText(
                this,
                "Izin lokasi wajib diberikan agar GPS CycloPon dapat melacak rute.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val req = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (req != null) {
            if (granted) {
                req.grant(req.resources)
            } else {
                req.deny()
                Toast.makeText(this, "Izin kamera ditolak. Scanner QR tidak bisa dibuka.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        if (result.resultCode == RESULT_OK) {
            val data = result.data
            val uris = when {
                data?.clipData != null -> Array(data.clipData!!.itemCount) { idx ->
                    data.clipData!!.getItemAt(idx).uri
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
            cb.onReceiveValue(uris)
        } else {
            cb.onReceiveValue(null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            window.navigationBarColor = ContextCompat.getColor(this, R.color.cp_on_surface)
        }
        setupWindowInsets()

        queueDb = LocationQueueDb(this)
        riderWebView = findViewById(R.id.riderWebView)
        liveMapWebView = findViewById(R.id.liveMapWebView)
        webProgressBar = findViewById(R.id.webProgressBar)
        webErrorContainer = findViewById(R.id.webErrorContainer)
        btnWebRetry = findViewById(R.id.btnWebRetry)
        btnBackToCockpit = findViewById(R.id.btnBackToCockpit)
        cockpitContainer = findViewById(R.id.cockpitContainer)
        statusPill = findViewById(R.id.statusPill)
        tvRiderStatus = findViewById(R.id.tvRiderStatus)
        tvBibBadge = findViewById(R.id.tvBibBadge)
        tvGpsMeta = findViewById(R.id.tvGpsMeta)
        tvStatusBadge = findViewById(R.id.tvStatusBadge)
        ivStatusDot = findViewById(R.id.ivStatusDot)
        tvErrorBanner = findViewById(R.id.tvErrorBanner)
        tvMetricSent = findViewById(R.id.tvMetricSent)
        tvMetricQueued = findViewById(R.id.tvMetricQueued)
        tvMetricLastFix = findViewById(R.id.tvMetricLastFix)
        tvMetricMode = findViewById(R.id.tvMetricMode)
        tvMetricAccuracy = findViewById(R.id.tvMetricAccuracy)
        btnOpenRiderLogin = findViewById(R.id.btnOpenRiderLogin)
        btnRefreshWeb = findViewById(R.id.btnRefreshWeb)
        btnToggleGps = findViewById(R.id.btnToggleGps)
        btnBattery = findViewById(R.id.btnBattery)
        btnLocationPermission = findViewById(R.id.btnLocationPermission)
        bottomNav = findViewById(R.id.bottomNav)

        setupWebView(riderWebView, Tab.RIDER)
        setupWebView(liveMapWebView, Tab.LIVE_MAP)
        setupControls()
        setupBottomNav()
        setupBackNavigation()

        if (savedInstanceState == null) {
            selectTab(Tab.COCKPIT)
        } else {
            savedInstanceState.getBundle(STATE_RIDER_WEB)?.let { riderWebView.restoreState(it) }
            savedInstanceState.getBundle(STATE_LIVE_MAP_WEB)?.let { liveMapWebView.restoreState(it) }
            riderLoadedUrl = savedInstanceState.getString(STATE_RIDER_URL, "")
            liveMapLoadedUrl = savedInstanceState.getString(STATE_LIVE_MAP_URL, "")
            liveMapEventId = savedInstanceState.getInt(STATE_LIVE_MAP_EVENT_ID, -1)
            val savedTabName = savedInstanceState.getString(STATE_CURRENT_TAB, Tab.COCKPIT.name)
            val restoredTab = runCatching { Tab.valueOf(savedTabName) }.getOrDefault(Tab.COCKPIT)
            selectTab(restoredTab)
        }
        updateStatusBar()
        // Preload hidden WebView tabs after the native GPS screen has painted so
        // the first switch to Cockpit / Live Map does not pay the cold-start.
        syncHandler.postDelayed(preloadWebTabsRunnable, 350L)
    }

    override fun onResume() {
        super.onResume()
        val filter = IntentFilter(TrackingService.ACTION_STATUS_CHANGED)
        ContextCompat.registerReceiver(this, statusReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        syncHandler.post(syncRunnable)
        updateStatusBar()
        publishNativeLocation(true)
    }

    override fun onPause() {
        syncHandler.removeCallbacks(syncRunnable)
        try {
            unregisterReceiver(statusReceiver)
        } catch (_: Exception) {
        }
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        val riderBundle = Bundle()
        riderWebView.saveState(riderBundle)
        val mapBundle = Bundle()
        liveMapWebView.saveState(mapBundle)
        outState.putBundle(STATE_RIDER_WEB, riderBundle)
        outState.putBundle(STATE_LIVE_MAP_WEB, mapBundle)
        outState.putString(STATE_CURRENT_TAB, currentTab.name)
        outState.putString(STATE_RIDER_URL, riderLoadedUrl)
        outState.putString(STATE_LIVE_MAP_URL, liveMapLoadedUrl)
        outState.putInt(STATE_LIVE_MAP_EVENT_ID, liveMapEventId)
    }

    override fun onDestroy() {
        syncHandler.removeCallbacks(syncRunnable)
        syncHandler.removeCallbacks(preloadWebTabsRunnable)
        syncHandler.removeCallbacksAndMessages(null)
        destroyWebView(riderWebView)
        destroyWebView(liveMapWebView)
        super.onDestroy()
    }

    private fun isLandingPageUrl(uri: Uri): Boolean {
        val host = uri.host?.lowercase() ?: return false
        if (host != "cyclopon.my.id" && !host.endsWith(".cyclopon.my.id")) return false
        val path = uri.path ?: ""
        return path.isEmpty() || path == "/"
    }

    private fun destroyWebView(view: WebView) {
        try {
            view.stopLoading()
            view.loadUrl("about:blank")
            view.removeAllViews()
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            view.destroy()
        } catch (_: Exception) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView(targetView: WebView, ownerTab: Tab) {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(targetView, true)

        targetView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setGeolocationEnabled(true)
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString CycloPonRiderAPK/0.1"
        }

        targetView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val trustedRiderPage = ownerTab == Tab.RIDER && request?.isForMainFrame == true &&
                    view?.url?.let { Uri.parse(it).let { page -> page.scheme == "https" && page.host == "cyclopon.my.id" } } == true
                if (trustedRiderPage && uri.scheme == "cyclopon") {
                    when (uri.host) {
                        "gps" -> selectTab(Tab.COCKPIT)
                        "screen" -> if (uri.getQueryParameter("active") == "1") {
                            riderScreenAwake = true
                            if (currentTab == Tab.RIDER) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        } else {
                            riderScreenAwake = false
                            window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        }
                        "sos-tracking" -> if (TrackingPrefs.isTracking(this@MainActivity)) {
                            val intent = Intent(this@MainActivity, TrackingService::class.java)
                                .setAction(TrackingService.ACTION_SOS_MODE)
                                .putExtra("active", uri.getQueryParameter("active") == "1")
                            startService(intent)
                        }
                    }
                    return true
                }
                val host = uri.host?.lowercase() ?: ""
                if (host == "cyclopon.my.id" || host.endsWith(".cyclopon.my.id")) {
                    if (isLandingPageUrl(uri)) {
                        runOnUiThread { selectTab(Tab.COCKPIT) }
                        return true
                    }
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (url.isNullOrBlank()) return
                val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
                if (isLandingPageUrl(uri) && currentTab == ownerTab) {
                    if (ownerTab == Tab.LIVE_MAP) {
                        liveMapLoadedUrl = ""
                        liveMapEventId = -1
                    } else if (ownerTab == Tab.RIDER) {
                        riderLoadedUrl = ""
                    }
                    runOnUiThread { selectTab(Tab.COCKPIT) }
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                setTabError(ownerTab, false)
                if (currentTab == ownerTab) {
                    webErrorContainer.visibility = View.GONE
                    targetView.visibility = View.VISIBLE
                    webProgressBar.visibility = View.VISIBLE
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (currentTab == ownerTab) {
                    webProgressBar.visibility = View.GONE
                }
                if (!getTabError(ownerTab)) {
                    injectApkTheme(targetView)
                    if (ownerTab == Tab.RIDER) {
                        publishNativeLocation(true)
                        syncRiderConfigFromWebView()
                    }
                }
                updateStatusBar()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    setTabError(ownerTab, true)
                    if (currentTab == ownerTab) {
                        webProgressBar.visibility = View.GONE
                        targetView.visibility = View.GONE
                        webErrorContainer.visibility = View.VISIBLE
                    }
                }
            }
        }

        targetView.webChromeClient = object : WebChromeClient() {
            override fun onJsAlert(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                if (isFinishing || isDestroyed) {
                    result?.cancel()
                    return true
                }
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message ?: "")
                    .setPositiveButton("OK") { _, _ -> result?.confirm() }
                    .setOnCancelListener { result?.cancel() }
                    .show()
                return true
            }

            override fun onJsConfirm(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                if (isFinishing || isDestroyed) {
                    result?.cancel()
                    return true
                }
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message ?: "")
                    .setPositiveButton("Ya") { _, _ -> result?.confirm() }
                    .setNegativeButton("Batal") { _, _ -> result?.cancel() }
                    .setOnCancelListener { result?.cancel() }
                    .show()
                return true
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (currentTab != ownerTab) return
                webProgressBar.progress = newProgress
                webProgressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
            }
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (hasForegroundLocation()) {
                    callback?.invoke(origin, true, false)
                } else {
                    foregroundPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                    callback?.invoke(origin, false, false)
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                val req = request ?: return
                val needsCamera = req.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                if (!needsCamera) {
                    req.deny()
                    return
                }
                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED
                ) {
                    req.grant(req.resources)
                } else {
                    pendingWebPermissionRequest = req
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    filePathCallback = null
                    false
                }
            }
        }
    }

    private fun setupControls() {
        btnToggleGps.setOnClickListener {
            if (TrackingPrefs.isTracking(this)) {
                AlertDialog.Builder(this)
                    .setTitle("Hentikan Pelacakan GPS?")
                    .setMessage("GPS latar belakang akan berhenti mengirim posisi Anda ke Live Map.")
                    .setPositiveButton("Stop GPS") { _, _ ->
                        TrackingService.stop(this)
                        updateStatusBar()
                    }
                    .setNegativeButton("Batal", null)
                    .show()
            } else {
                startTrackingFlow()
            }
        }

        btnBattery.setOnClickListener {
            openBatteryOptimizationPrompt()
        }

        btnLocationPermission.setOnClickListener {
            openAppSettings()
        }

        btnOpenRiderLogin.setOnClickListener {
            selectTab(Tab.RIDER)
        }

        statusPill.setOnClickListener {
            selectTab(Tab.COCKPIT)
        }

        btnRefreshWeb.setOnClickListener {
            val activeTab = currentTab
            val targetView = activeWebView() ?: return@setOnClickListener
            setTabError(activeTab, false)
            webErrorContainer.visibility = View.GONE
            targetView.visibility = View.VISIBLE
            webProgressBar.visibility = View.VISIBLE
            targetView.reload()
        }

        btnWebRetry.setOnClickListener {
            val activeTab = currentTab
            val targetView = activeWebView() ?: return@setOnClickListener
            val targetUrl = if (activeTab == Tab.RIDER) riderLoadedUrl else liveMapLoadedUrl
            setTabError(activeTab, false)
            webErrorContainer.visibility = View.GONE
            targetView.visibility = View.VISIBLE
            webProgressBar.visibility = View.VISIBLE
            if (targetUrl.isNotBlank()) {
                targetView.loadUrl(targetUrl)
            } else {
                targetView.reload()
            }
        }

        btnBackToCockpit.setOnClickListener {
            selectTab(Tab.COCKPIT)
        }
    }

    private fun setupWindowInsets() {
        val root = findViewById<View>(R.id.rootContainer)
        val appBar = findViewById<View>(R.id.appBarLayout)
        val navBar = findViewById<BottomNavigationView>(R.id.bottomNav)
        ViewCompat.setOnApplyWindowInsetsListener(appBar) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.updatePadding(top = bars.top)
            insets
        }
        ViewCompat.setOnApplyWindowInsetsListener(navBar) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.updatePadding(left = bars.left, right = bars.right, bottom = bars.bottom)
            insets
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            navBar.visibility = if (imeVisible) View.GONE else View.VISIBLE
            view.updatePadding(bottom = if (imeVisible) imeBottom else 0)
            insets
        }
    }

    private fun setupBottomNav() {
        bottomNav.setOnItemSelectedListener { item ->
            if (syncingBottomNav) return@setOnItemSelectedListener true
            when (item.itemId) {
                R.id.nav_cockpit -> selectTab(Tab.COCKPIT)
                R.id.nav_rider -> selectTab(Tab.RIDER)
                R.id.nav_live_map -> selectTab(Tab.LIVE_MAP)
            }
            true
        }
    }

    private fun activeWebView(): WebView? = when (currentTab) {
        Tab.RIDER -> riderWebView
        Tab.LIVE_MAP -> liveMapWebView
        Tab.COCKPIT -> null
    }

    private fun getTabError(tab: Tab): Boolean = when (tab) {
        Tab.RIDER -> riderHasError
        Tab.LIVE_MAP -> liveMapHasError
        Tab.COCKPIT -> false
    }

    private fun setTabError(tab: Tab, hasError: Boolean) {
        when (tab) {
            Tab.RIDER -> riderHasError = hasError
            Tab.LIVE_MAP -> liveMapHasError = hasError
            Tab.COCKPIT -> Unit
        }
    }

    private fun resetTabAnimations() {
        listOf(cockpitContainer, riderWebView, liveMapWebView, webErrorContainer).forEach { view ->
            view.animate().cancel()
            view.alpha = 1f
            view.translationY = 0f
        }
    }

    private fun animateTabIn(view: View) {
        view.animate().cancel()
        val lift = 6f * resources.displayMetrics.density
        view.alpha = 0f
        view.translationY = lift
        view.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(160L)
            .setInterpolator(DecelerateInterpolator(1.5f))
            .start()
    }

    private fun selectTab(tab: Tab) {
        val previousTab = currentTab
        val shouldAnimate = tabSelectionInitialized && previousTab != tab
        tabSelectionInitialized = true
        resetTabAnimations()

        if (tab != Tab.RIDER) window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else if (riderScreenAwake) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        currentTab = tab
        val menuId = when (tab) {
            Tab.COCKPIT -> R.id.nav_cockpit
            Tab.RIDER -> R.id.nav_rider
            Tab.LIVE_MAP -> R.id.nav_live_map
        }
        if (bottomNav.selectedItemId != menuId) {
            syncingBottomNav = true
            bottomNav.selectedItemId = menuId
            syncingBottomNav = false
        }

        if (tab == Tab.COCKPIT) {
            cockpitContainer.visibility = View.VISIBLE
            riderWebView.visibility = View.INVISIBLE
            liveMapWebView.visibility = View.INVISIBLE
            webProgressBar.visibility = View.GONE
            webErrorContainer.visibility = View.GONE
            btnRefreshWeb.visibility = View.GONE
            if (shouldAnimate) animateTabIn(cockpitContainer)
            updateStatusBar()
            return
        }

        val activeEventId = TrackingPrefs.getEventId(this)
        if (tab == Tab.LIVE_MAP && activeEventId <= 0) {
            Toast.makeText(
                this,
                "Login rider terlebih dahulu untuk membuka Live Map.",
                Toast.LENGTH_SHORT
            ).show()
            selectTab(Tab.RIDER)
            return
        }

        cockpitContainer.visibility = View.GONE
        btnRefreshWeb.visibility = View.VISIBLE
        val targetView = if (tab == Tab.RIDER) riderWebView else liveMapWebView
        val otherView = if (tab == Tab.RIDER) liveMapWebView else riderWebView
        otherView.visibility = View.INVISIBLE

        val desiredUrl = when (tab) {
            Tab.RIDER -> {
                if (TrackingPrefs.getDeviceId(this).isNotBlank()) {
                    "https://cyclopon.my.id/rider/cockpit"
                } else {
                    TrackingPrefs.DEFAULT_WEB_URL
                }
            }
            Tab.LIVE_MAP -> "https://cyclopon.my.id/watch/$activeEventId"
            Tab.COCKPIT -> TrackingPrefs.DEFAULT_WEB_URL
        }

        val currentLoaded = if (tab == Tab.RIDER) riderLoadedUrl else liveMapLoadedUrl
        val eventChanged = tab == Tab.LIVE_MAP && liveMapEventId != activeEventId
        val needsInitialLoad = targetView.url.isNullOrBlank() || currentLoaded.isBlank() || eventChanged

        val showingError = getTabError(tab) && !eventChanged
        if (showingError) {
            targetView.visibility = View.INVISIBLE
            webErrorContainer.visibility = View.VISIBLE
            webProgressBar.visibility = View.GONE
        } else {
            if (eventChanged) setTabError(tab, false)
            webErrorContainer.visibility = View.GONE
            targetView.visibility = View.VISIBLE
            val stillLoading = needsInitialLoad || targetView.progress < 100
            webProgressBar.progress = targetView.progress
            webProgressBar.visibility = if (stillLoading) View.VISIBLE else View.GONE
        }
        if (shouldAnimate) {
            animateTabIn(if (showingError) webErrorContainer else targetView)
        }

        if (needsInitialLoad) {
            if (tab == Tab.RIDER) {
                riderLoadedUrl = desiredUrl
            } else {
                liveMapLoadedUrl = desiredUrl
                liveMapEventId = activeEventId
            }
            targetView.loadUrl(desiredUrl)
        }
    }

    private fun preloadLiveMapIfNeeded() {
        if (isFinishing || isDestroyed || liveMapHasError) return
        val activeEventId = TrackingPrefs.getEventId(this)
        if (activeEventId <= 0) return
        if (liveMapLoadedUrl.isNotBlank() && liveMapEventId == activeEventId) return
        val url = "https://cyclopon.my.id/watch/$activeEventId"
        liveMapLoadedUrl = url
        liveMapEventId = activeEventId
        liveMapWebView.loadUrl(url)
    }

    private fun preloadRiderTabIfNeeded() {
        if (isFinishing || isDestroyed || riderHasError) return
        if (!riderWebView.url.isNullOrBlank() || riderLoadedUrl.isNotBlank()) return
        val url = if (TrackingPrefs.getDeviceId(this).isNotBlank()) {
            "https://cyclopon.my.id/rider/cockpit"
        } else {
            TrackingPrefs.DEFAULT_WEB_URL
        }
        riderLoadedUrl = url
        riderWebView.loadUrl(url)
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val activeView = activeWebView()
                if (activeView != null && activeView.canGoBack()) {
                    activeView.goBack()
                } else if (currentTab != Tab.COCKPIT) {
                    selectTab(Tab.COCKPIT)
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun startTrackingFlow() {
        val deviceId = TrackingPrefs.getDeviceId(this)
        if (deviceId.isBlank()) {
            Toast.makeText(
                this,
                "Silakan login BIB & PIN rider terlebih dahulu.",
                Toast.LENGTH_LONG
            ).show()
            selectTab(Tab.RIDER)
            return
        }

        if (!hasForegroundLocation()) {
            pendingStartAfterPermission = true
            val perms = mutableListOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            foregroundPermissionLauncher.launch(perms.toTypedArray())
            return
        }

        requestBackgroundIfNeededAndStart()
    }

    private fun requestBackgroundIfNeededAndStart() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val bgGranted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            if (!bgGranted) {
                AlertDialog.Builder(this)
                    .setTitle("Izin Lokasi Latar Belakang")
                    .setMessage(
                        "Agar GPS tetap hemat baterai dan aktif saat layar HP mati di saku jersey, " +
                            "pilih \"Izinkan sepanjang waktu\" di pengaturan izin lokasi, lalu kembali ke aplikasi ini."
                    )
                    .setPositiveButton("Buka Pengaturan") { _, _ ->
                        startTrackingNow()
                        openAppSettings()
                    }
                    .setNegativeButton("Mulai Dulu") { _, _ ->
                        startTrackingNow()
                    }
                    .show()
                return
            }
        }
        startTrackingNow()
    }

    private fun startTrackingNow() {
        TrackingPrefs.resetCounters(this)
        TrackingService.start(this)
        updateStatusBar()
        Toast.makeText(this, "GPS Native aktif (hemat baterai).", Toast.LENGTH_SHORT).show()
    }

    private fun openBatteryOptimizationPrompt() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            if (pm != null && pm.isIgnoringBatteryOptimizations(packageName)) {
                Toast.makeText(
                    this,
                    "Optimasi baterai sudah dimatikan untuk CycloPon Rider.",
                    Toast.LENGTH_SHORT
                ).show()
                return
            }
            try {
                @SuppressLint("BatteryLife")
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
                return
            } catch (_: Exception) {
            }
        }
        openAppSettings()
    }

    private fun openAppSettings() {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
            }
            startActivity(intent)
        } catch (_: Exception) {
        }
    }

    private fun hasForegroundLocation(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
        return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
    }

    private val apkNativeCss: String by lazy {
        assets.open("apk-native.css").bufferedReader().use { it.readText() }
    }

    private fun injectApkTheme(targetView: WebView) {
        val cssLiteral = JSONObject.quote(apkNativeCss)
        val script = """
            (function() {
                try {
                    var root = document.documentElement;
                    if (!root) return;
                    root.classList.add('cp-apk');
                    var style = document.getElementById('cp-apk-native-style');
                    if (!style) {
                        style = document.createElement('style');
                        style.id = 'cp-apk-native-style';
                        (document.head || root).appendChild(style);
                    }
                    style.textContent = $cssLiteral;
                    try { localStorage.setItem('cyclopon_cockpit_night', 'false'); } catch (e) {}
                    var stripNight = function() {
                        document.body.classList.remove('night-mode');
                        var c = document.querySelector('.cockpit-container');
                        if (c) c.classList.remove('night-mode');
                        var b = document.querySelector('.cockpit-bottom-bar');
                        if (b) b.classList.remove('night-mode');
                    };
                    stripNight();
                    setTimeout(stripNight, 200);
                    setTimeout(stripNight, 700);
                    var kick = function() {
                        stripNight();
                        window.dispatchEvent(new Event('resize'));
                    };
                    kick();
                    setTimeout(kick, 120);
                    setTimeout(kick, 400);
                } catch (e) {}
            })();
        """.trimIndent()
        targetView.evaluateJavascript(script, null)
    }

    private fun syncRiderConfigFromWebView() {
        val loadedUrl = riderWebView.url ?: ""
        if (loadedUrl.isBlank() || !loadedUrl.contains("cyclopon.my.id", ignoreCase = true)) {
            return
        }

        val script = """
            (function() {
                try {
                    const config = sessionStorage.getItem('riderConfig') || localStorage.getItem('riderConfig');
                    if (config) {
                        sessionStorage.removeItem('cycloponRiderLoggedOut');
                        return config;
                    }
                    if (sessionStorage.getItem('cycloponRiderLoggedOut') === '1') {
                        sessionStorage.removeItem('cycloponRiderLoggedOut');
                        return '__cyclopon_logout__';
                    }
                    return '';
                } catch (e) {
                    return '';
                }
            })();
        """.trimIndent()

        riderWebView.evaluateJavascript(script) { raw ->
            if (raw.isNullOrBlank() || raw == "null" || raw == "\"\"") {
                TrackingPrefs.clearRiderIfNotTracking(this)
                return@evaluateJavascript
            }
            try {
                // evaluateJavascript returns a JSON-encoded string literal
                val unquoted = org.json.JSONTokener(raw).nextValue() as? String ?: return@evaluateJavascript
                if (unquoted == "__cyclopon_logout__") {
                    if (TrackingPrefs.isTracking(this)) {
                        TrackingService.stop(this)
                        TrackingPrefs.setTracking(this, false)
                    }
                    TrackingPrefs.clearRiderIfNotTracking(this)
                    updateStatusBar()
                    return@evaluateJavascript
                }
                if (unquoted.isBlank()) {
                    TrackingPrefs.clearRiderIfNotTracking(this)
                    return@evaluateJavascript
                }
                val cfg = JSONObject(unquoted)
                val rider = cfg.optJSONObject("rider") ?: return@evaluateJavascript
                val event = cfg.optJSONObject("event") ?: return@evaluateJavascript
                val eventId = event.optInt("id", 0)
                val eventName = event.optString("name", "")
                val bib = rider.optString("bib", "")
                val riderName = rider.optString("name", "")
                if (eventId > 0 && bib.isNotBlank()) {
                    TrackingPrefs.saveRider(this, eventId, eventName, bib, riderName)
                    runOnUiThread { preloadLiveMapIfNeeded() }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun updateStatusBar() {
        val active = TrackingPrefs.isTracking(this)
        val bib = TrackingPrefs.getBib(this)
        val riderName = TrackingPrefs.getRiderName(this)
        val eventName = TrackingPrefs.getEventName(this)
        val sent = TrackingPrefs.getSentCount(this)
        val queued = queueDb.count()
        val lastFix = TrackingPrefs.getLastFixTime(this)
        val mode = TrackingPrefs.getLastMode(this)
        val lastErr = TrackingPrefs.getLastError(this)
        val lastAcc = TrackingPrefs.getLastAccuracyM(this)

        tvMetricSent.text = sent.toString()
        tvMetricQueued.text = queued.toString()
        tvMetricLastFix.text = if (lastFix.isNotBlank()) lastFix else "Belum ada"
        tvMetricMode.text = if (active) mode else "Siaga"
        tvMetricAccuracy.text = if (active && lastAcc >= 0f) {
            "±${Math.round(lastAcc)} m"
        } else {
            "Belum ada"
        }

        if (lastErr.isNotBlank()) {
            tvErrorBanner.visibility = View.VISIBLE
            tvErrorBanner.text = "Kendala terakhir: $lastErr"
        } else {
            tvErrorBanner.visibility = View.GONE
        }

        val batteryUnrestricted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            pm?.isIgnoringBatteryOptimizations(packageName) == true
        } else {
            true
        }
        btnBattery.text = if (batteryUnrestricted) {
            "Optimasi Baterai: Tanpa Batas"
        } else {
            "Optimasi Baterai: Perlu Diatur"
        }

        val bgLocationGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            hasForegroundLocation()
        }
        btnLocationPermission.text = when {
            bgLocationGranted -> "Izin Lokasi: Sepanjang Waktu"
            hasForegroundLocation() -> "Izin Lokasi: Saat Dipakai"
            else -> "Izin Lokasi: Belum Diizinkan"
        }

        if (active) {
            val activeColor = ContextCompat.getColor(this, R.color.cp_status_active)
            ivStatusDot.imageTintList = ColorStateList.valueOf(activeColor)
            tvStatusBadge.setTextColor(ContextCompat.getColor(this, R.color.cp_on_primary_container))
            statusPill.setCardBackgroundColor(ContextCompat.getColor(this, R.color.cp_primary_container))
            tvStatusBadge.text = "AKTIF"
            tvRiderStatus.setTextColor(ContextCompat.getColor(this, R.color.cp_on_surface))
            if (bib.isNotBlank()) {
                tvBibBadge.text = "BIB #$bib"
                tvBibBadge.visibility = View.VISIBLE
                tvRiderStatus.text = if (riderName.isNotBlank()) riderName else "Rider"
            } else {
                tvBibBadge.visibility = View.GONE
                tvRiderStatus.text = "Pelacakan GPS Aktif"
            }
            tvGpsMeta.text = if (eventName.isNotBlank()) {
                "Event: $eventName · GPS latar belakang aktif"
            } else {
                "GPS latar belakang berjalan hemat baterai."
            }
            btnOpenRiderLogin.visibility = View.GONE
            btnToggleGps.text = "Stop GPS"
            btnToggleGps.setIconResource(R.drawable.ic_square)
            btnToggleGps.backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(this, R.color.cp_error))
            btnToggleGps.setTextColor(ContextCompat.getColor(this, R.color.cp_on_error))
            btnToggleGps.setIconTint(ColorStateList.valueOf(ContextCompat.getColor(this, R.color.cp_on_error)))
            btnToggleGps.contentDescription = "Hentikan pelacakan GPS latar belakang"
        } else {
            val idleColor = ContextCompat.getColor(this, R.color.cp_status_idle)
            ivStatusDot.imageTintList = ColorStateList.valueOf(idleColor)
            tvStatusBadge.setTextColor(ContextCompat.getColor(this, R.color.cp_on_secondary_container))
            statusPill.setCardBackgroundColor(ContextCompat.getColor(this, R.color.cp_secondary_container))
            tvStatusBadge.text = "SIAGA"
            tvRiderStatus.setTextColor(ContextCompat.getColor(this, R.color.cp_on_surface))
            if (bib.isNotBlank()) {
                tvBibBadge.text = "BIB #$bib"
                tvBibBadge.visibility = View.VISIBLE
                tvRiderStatus.text = if (riderName.isNotBlank()) riderName else "Rider"
                tvGpsMeta.text = if (eventName.isNotBlank()) {
                    "Event: $eventName"
                } else {
                    "Tekan Mulai GPS untuk memulai pelacakan."
                }
                btnOpenRiderLogin.text = "Buka Cockpit"
                btnOpenRiderLogin.visibility = View.VISIBLE
            } else {
                tvBibBadge.visibility = View.GONE
                tvRiderStatus.text = "Belum Login Rider"
                tvGpsMeta.text = "Masuk menggunakan BIB & PIN untuk mengaktifkan pelacakan GPS."
                btnOpenRiderLogin.text = "Masuk sebagai Rider"
                btnOpenRiderLogin.visibility = View.VISIBLE
            }
            btnToggleGps.text = "Mulai GPS"
            btnToggleGps.setIconResource(R.drawable.ic_play)
            btnToggleGps.backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(this, R.color.cp_primary))
            btnToggleGps.setTextColor(ContextCompat.getColor(this, R.color.cp_on_primary))
            btnToggleGps.setIconTint(ColorStateList.valueOf(ContextCompat.getColor(this, R.color.cp_on_primary)))
            btnToggleGps.contentDescription = "Mulai pelacakan GPS latar belakang"
        }
    }
}
