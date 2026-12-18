package win.maxcheese3.framekiosk;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.LinkedHashMap;
import java.util.Map;

public class MainActivity extends Activity {

    static final String PREFS = "kiosk";
    static final String KEY_URL = "url";
    static final String KEY_INTERVAL = "interval";
    static final String KEY_SHUFFLE = "shuffle";
    static final String KEY_KENBURNS = "kenburns";
    static final String KEY_CLOCK = "clock";
    static final String KEY_KEEP_ON = "keep_screen_on";
    static final String KEY_BRIGHTNESS = "brightness";
    static final String KEY_KB_SPEED = "kb_speed";
    static final String KEY_CAPTIONS = "captions";
    static final String KEY_SHOW_TITLE = "show_title";
    static final String KEY_NIGHT_DIM = "night_dim";

    static final String DEFAULT_URL = "http://192.168.50.23:8090/slideshow";
    static final int DEFAULT_INTERVAL = 15;
    static final boolean DEFAULT_SHUFFLE = false;
    static final boolean DEFAULT_KENBURNS = true;
    static final boolean DEFAULT_CLOCK = false;
    static final boolean DEFAULT_KEEP_ON = true;
    static final int DEFAULT_BRIGHTNESS = 0;
    static final float DEFAULT_KB_SPEED = 1.0f;
    static final boolean DEFAULT_CAPTIONS = true;
    static final boolean DEFAULT_SHOW_TITLE = false;
    static final boolean DEFAULT_NIGHT_DIM = false;

    private static final int REQ_SETTINGS = 1;

    private WebView webView;
    private SharedPreferences prefs;
    private SlideshowCache cache;
    private String loadedUrl;
    private long touchDownAt;
    private int maxPointers;
    private long settingsOpenedAt = -2000;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemUi();
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        cache = new SlideshowCache(this);

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        TextView gear = new TextView(this);
        gear.setText("\u2699");
        gear.setTextSize(24);
        gear.setTextColor(0xE6FFFFFF);
        gear.setGravity(Gravity.CENTER);
        gear.setContentDescription("Settings");
        GradientDrawable gearBg = new GradientDrawable();
        gearBg.setColor(0x66000000);
        gearBg.setCornerRadius(dp(28));
        gearBg.setStroke(dp(1), 0x33FFFFFF);
        gear.setBackground(gearBg);
        gear.setAlpha(0.75f);
        FrameLayout.LayoutParams gearLp = new FrameLayout.LayoutParams(
                dp(56), dp(56), Gravity.TOP | Gravity.END);
        gearLp.topMargin = dp(12);
        gearLp.rightMargin = dp(12);
        gear.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openSettings();
            }
        });
        root.addView(gear, gearLp);

        setContentView(root);

        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return cache.intercept(request);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    view.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            view.reload();
                        }
                    }, 10_000);
                }
            }
        });

        webView.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                openSettings();
                return true;
            }
        });

        applyDisplaySettings();
        loadSlideshow();
    }

    private void openSettings() {
        long now = SystemClock.uptimeMillis();
        if (now - settingsOpenedAt < 1500) {
            return;
        }
        settingsOpenedAt = now;
        startActivityForResult(new Intent(this, SettingsActivity.class), REQ_SETTINGS);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SETTINGS && resultCode == RESULT_OK) {
            applyDisplaySettings();
            loadSlideshow();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyDisplaySettings();
    }

    private void loadSlideshow() {
        String url = buildSlideshowUrl(prefs);
        cache.updatePageUrl(url);
        if (!url.equals(loadedUrl)) {
            loadedUrl = url;
            webView.loadUrl(url);
        }
    }

    private void applyDisplaySettings() {
        if (prefs.getBoolean(KEY_KEEP_ON, DEFAULT_KEEP_ON)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }

        int brightness = prefs.getInt(KEY_BRIGHTNESS, DEFAULT_BRIGHTNESS);
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (brightness > 0) {
            lp.screenBrightness = Math.min(1f, Math.max(0.01f, brightness / 100f));
        } else {
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        }
        getWindow().setAttributes(lp);
    }

    static String buildSlideshowUrl(SharedPreferences prefs) {
        return buildUrl(
                prefs.getString(KEY_URL, DEFAULT_URL),
                prefs.getInt(KEY_INTERVAL, DEFAULT_INTERVAL),
                prefs.getBoolean(KEY_SHUFFLE, DEFAULT_SHUFFLE),
                prefs.getBoolean(KEY_KENBURNS, DEFAULT_KENBURNS),
                prefs.getBoolean(KEY_CLOCK, DEFAULT_CLOCK),
                prefs.getFloat(KEY_KB_SPEED, DEFAULT_KB_SPEED),
                prefs.getBoolean(KEY_CAPTIONS, DEFAULT_CAPTIONS),
                prefs.getBoolean(KEY_SHOW_TITLE, DEFAULT_SHOW_TITLE),
                prefs.getBoolean(KEY_NIGHT_DIM, DEFAULT_NIGHT_DIM));
    }

    static String buildUrl(String base, int interval, boolean shuffle, boolean kenBurns, boolean clock,
                             float kbSpeed, boolean captions, boolean showTitle, boolean nightDim) {
        Uri uri = Uri.parse(normalizeUrl(base));
        Map<String, String> overrides = new LinkedHashMap<>();
        overrides.put("interval", String.valueOf(Math.min(600, Math.max(4, interval))));
        overrides.put("shuffle", shuffle ? "1" : "0");
        overrides.put("kenburns", kenBurns ? "1" : "0");
        overrides.put("clock", clock ? "1" : "0");
        float clampedSpeed = Math.min(3f, Math.max(0.4f, kbSpeed));
        overrides.put("kbspeed", clampedSpeed == Math.rint(clampedSpeed)
                ? String.valueOf(Math.round(clampedSpeed))
                : String.valueOf(clampedSpeed));
        overrides.put("captions", captions ? "1" : "0");
        overrides.put("title", showTitle ? "1" : "0");
        overrides.put("nightdim", nightDim ? "1" : "0");

        Uri.Builder builder = uri.buildUpon().clearQuery();
        for (String name : uri.getQueryParameterNames()) {
            if (!overrides.containsKey(name)) {
                builder.appendQueryParameter(name, uri.getQueryParameter(name));
            }
        }
        for (Map.Entry<String, String> entry : overrides.entrySet()) {
            builder.appendQueryParameter(entry.getKey(), entry.getValue());
        }
        return builder.build().toString();
    }

    static String normalizeUrl(String base) {
        String url = base == null ? "" : base.trim();
        if (url.isEmpty()) {
            url = DEFAULT_URL;
        }
        if (!url.matches("(?i)^https?://.*")) {
            url = "http://" + url;
        }
        return url;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                touchDownAt = SystemClock.uptimeMillis();
                maxPointers = 1;
                break;
            case MotionEvent.ACTION_POINTER_DOWN:
                if (ev.getPointerCount() > maxPointers) {
                    maxPointers = ev.getPointerCount();
                }
                break;
            case MotionEvent.ACTION_UP:
                if (maxPointers >= 3 && SystemClock.uptimeMillis() - touchDownAt < 800) {
                    openSettings();
                }
                break;
            default:
                break;
        }
        return super.dispatchTouchEvent(ev);
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemUi();
        }
    }

    @Override
    protected void onDestroy() {
        if (cache != null) cache.stop();
        webView.destroy();
        super.onDestroy();
    }
}
