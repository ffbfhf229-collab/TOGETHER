package app.together.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import java.util.ArrayList;

/** A sandboxed client for the shared platform; no local database or JavaScript bridge. */
public class MainActivity extends Activity {
    private WebView web;
    private LinearLayout offline;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest media;
    private GeolocationPermissions.Callback location;
    private String locationOrigin;
    private final Uri origin = Uri.parse(BuildConfig.APP_URL);

    private boolean own(Uri uri) {
        return origin.getScheme().equalsIgnoreCase(uri.getScheme()) && origin.getHost().equalsIgnoreCase(uri.getHost()) && origin.getPort() == uri.getPort();
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(5, 6, 10));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 6, 10));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(android.view.Gravity.CENTER);
        offline.setBackgroundColor(Color.rgb(5, 6, 10));
        TextView heading = new TextView(this); heading.setText(R.string.offline);
        heading.setTextColor(Color.WHITE); heading.setTextSize(24); heading.setGravity(17);
        offline.addView(heading);
        Button retry = new Button(this); retry.setText(R.string.retry);
        retry.setOnClickListener(v -> { offline.setVisibility(View.GONE); web.loadUrl(BuildConfig.APP_URL + "/home"); });
        offline.addView(retry); offline.setVisibility(View.GONE);
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> { if (web.canGoBack()) web.goBack(); else finish(); });
        // Android 15/16 edge-to-edge: keep controls outside the status/navigation bars.
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom); return insets;
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUserAgentString(settings.getUserAgentString() + " TOGETHER-Android/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (own(uri)) return false;
                boolean checkout = "https".equals(uri.getScheme()) && ("checkout.stripe.com".equals(uri.getHost()) || "billing.stripe.com".equals(uri.getHost()))
                    && view.getUrl() != null && own(Uri.parse(view.getUrl()));
                if (checkout) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (android.content.ActivityNotFoundException ignored) { }
                    return true;
                }
                if (request.hasGesture() && ("https".equals(uri.getScheme()) || "mailto".equals(uri.getScheme()) || "tel".equals(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (android.content.ActivityNotFoundException ignored) { }
                }
                return true;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) offline.setVisibility(View.VISIBLE);
            }
            // Default certificate handling cancels invalid TLS; never override it.
            @Override public void onPageFinished(WebView view, String url) { CookieManager.getInstance().flush(); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (web.getUrl() == null || !own(Uri.parse(web.getUrl()))) return false;
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                try { startActivityForResult(params.createIntent(), 100); }
                catch (android.content.ActivityNotFoundException error) { chooser.onReceiveValue(null); chooser = null; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!own(request.getOrigin())) { request.deny(); return; }
                if (media != null) media.deny();
                media = request;
                ArrayList<String> permissions = new ArrayList<>();
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) permissions.add(Manifest.permission.RECORD_AUDIO);
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) permissions.add(Manifest.permission.CAMERA);
                }
                if (permissions.isEmpty()) { request.deny(); media = null; return; }
                requestPermissions(permissions.toArray(new String[0]), 101);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) { if (media == request) media = null; }
            @Override public void onGeolocationPermissionsShowPrompt(String requestedOrigin, GeolocationPermissions.Callback callback) {
                if (!own(Uri.parse(requestedOrigin))) { callback.invoke(requestedOrigin, false, false); return; }
                if (location != null) location.invoke(locationOrigin, false, false);
                location = callback; locationOrigin = requestedOrigin;
                requestPermissions(new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }, 102);
            }
            @Override public void onGeolocationPermissionsHidePrompt() { location = null; }
        });
        if (state == null || web.restoreState(state) == null) web.loadUrl(BuildConfig.APP_URL + "/home");
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == 101 && media != null) {
            ArrayList<String> allowed = new ArrayList<>();
            for (String resource : media.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) allowed.add(resource);
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) allowed.add(resource);
            }
            if (web.getUrl() != null && own(Uri.parse(web.getUrl())) && !allowed.isEmpty()) media.grant(allowed.toArray(new String[0])); else media.deny();
            media = null;
        }
        if (code == 102 && location != null) {
            boolean allowed = web.getUrl() != null && own(Uri.parse(web.getUrl())) && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            location.invoke(locationOrigin, allowed, false); location = null;
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 100 && chooser != null) { chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); chooser = null; }
    }
    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("GestureBackNavigation") // API 33+ uses the dispatcher registered in onCreate.
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onSaveInstanceState(Bundle state) { web.saveState(state); super.onSaveInstanceState(state); }
    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        if (media != null) media.deny();
        if (location != null) location.invoke(locationOrigin, false, false);
        web.destroy(); super.onDestroy();
    }
}
