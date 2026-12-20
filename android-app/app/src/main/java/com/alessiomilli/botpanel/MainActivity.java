package com.alessiomilli.botpanel;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "bot_panel_prefs";
    private static final String KEY_PANEL_URL = "panel_url";

    private SharedPreferences prefs;
    private WebView webView;
    private LinearLayout root;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        getWindow().setStatusBarColor(Color.parseColor("#0f1217"));
        getWindow().setNavigationBarColor(Color.parseColor("#0f1217"));

        String savedUrl = prefs.getString(KEY_PANEL_URL, "");
        if (savedUrl != null && savedUrl.startsWith("https://")) {
            showPanel(savedUrl);
        } else {
            showSetupScreen("");
        }
    }

    private String normalizeUrl(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("https://") && !s.startsWith("http://")) {
            s = "https://" + s;
        }
        if (s.startsWith("http://")) {
            s = "https://" + s.substring("http://".length());
        }
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        if (!s.endsWith("/panel") && !s.endsWith("/qr")) {
            s = s + "/panel";
        }
        return s;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void showSetupScreen(String prefill) {
        webView = null;
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#0f1217"));
        root.setPadding(dp(24), dp(24), dp(24), dp(24));

        TextView title = new TextView(this);
        title.setText("Bot Panel");
        title.setTextColor(Color.WHITE);
        title.setTextSize(26);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        root.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Inserisci il link HTTPS del tuo bot su Render (es. https://whatsapp-bot.onrender.com)");
        subtitle.setTextColor(Color.parseColor("#94a3b8"));
        subtitle.setTextSize(14);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subParams.topMargin = dp(8);
        subParams.bottomMargin = dp(20);
        root.addView(subtitle, subParams);

        EditText input = new EditText(this);
        input.setHint("https://tuo-bot.onrender.com");
        input.setHintTextColor(Color.parseColor("#64748b"));
        input.setTextColor(Color.WHITE);
        input.setBackgroundColor(Color.parseColor("#181c24"));
        input.setPadding(dp(14), dp(14), dp(14), dp(14));
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(prefill);
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        inputParams.bottomMargin = dp(14);
        root.addView(input, inputParams);

        Button saveBtn = new Button(this);
        saveBtn.setText("Apri pannello");
        saveBtn.setTextColor(Color.parseColor("#052e16"));
        saveBtn.setBackgroundColor(Color.parseColor("#22c55e"));
        saveBtn.setTypeface(null, Typeface.BOLD);
        saveBtn.setOnClickListener(v -> {
            String normalized = normalizeUrl(input.getText().toString());
            if (!normalized.startsWith("https://") || !normalized.contains(".")) {
                Toast.makeText(this, "Inserisci un link HTTPS valido", Toast.LENGTH_SHORT).show();
                return;
            }
            prefs.edit().putString(KEY_PANEL_URL, normalized).apply();
            showPanel(normalized);
        });
        root.addView(saveBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);
    }

    private void showPanel(String url) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setBackgroundColor(Color.parseColor("#0f1217"));

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#181c24"));
        topBar.setPadding(dp(12), dp(6), dp(12), dp(6));

        TextView barTitle = new TextView(this);
        barTitle.setText("Bot Panel");
        barTitle.setTextColor(Color.WHITE);
        barTitle.setTextSize(15);
        barTitle.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        topBar.addView(barTitle, titleParams);

        Button reloadBtn = new Button(this);
        reloadBtn.setText("Aggiorna");
        reloadBtn.setTextSize(12);
        reloadBtn.setTextColor(Color.WHITE);
        reloadBtn.setBackgroundColor(Color.parseColor("#2d3748"));
        LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(34));
        btnParams.rightMargin = dp(6);
        reloadBtn.setOnClickListener(v -> {
            if (webView != null) webView.reload();
        });
        topBar.addView(reloadBtn, btnParams);

        Button changeBtn = new Button(this);
        changeBtn.setText("Link");
        changeBtn.setTextSize(12);
        changeBtn.setTextColor(Color.WHITE);
        changeBtn.setBackgroundColor(Color.parseColor("#2d3748"));
        changeBtn.setOnClickListener(v -> showSetupScreen(prefs.getString(KEY_PANEL_URL, "")));
        topBar.addView(changeBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(34)));

        container.addView(topBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0f1217"));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }
        });

        webView.loadUrl(url);
        container.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(container);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
