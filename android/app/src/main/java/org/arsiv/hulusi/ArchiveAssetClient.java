package org.arsiv.hulusi;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Serves bundled files on a secure, same-origin URL without enabling file access. */
public class ArchiveAssetClient extends WebViewClient {
    public static final String HOST = "appassets.androidplatform.net";
    public static final String ORIGIN = "https://" + HOST;
    public static final String START_URL = ORIGIN + "/index.html";
    private static final String CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; "
            + "connect-src 'self' https://api.openai.com wss://api.openai.com; "
            + "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

    public interface ExternalNavigator {
        void openExternal(String url);
    }

    private final AssetManager assets;
    private final ExternalNavigator navigator;

    public ArchiveAssetClient(Context context, ExternalNavigator navigator) {
        this.assets = context.getApplicationContext().getAssets();
        this.navigator = navigator;
    }

    public static boolean isInternal(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && HOST.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null;
    }

    public static boolean isExternalHttps(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && uri.getHost() != null && !uri.getHost().isEmpty()
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443)
                && !isInternal(uri);
    }

    private boolean allowNavigation(Uri uri, boolean mainFrame) {
        if (isInternal(uri)) return true;
        if (mainFrame && isExternalHttps(uri) && navigator != null) {
            navigator.openExternal(uri.toString());
        }
        return false;
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !allowNavigation(request.getUrl(), request.isForMainFrame());
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return !allowNavigation(Uri.parse(url), true);
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return intercept(request);
    }

    /** Shared with ServiceWorkerClient so workers cannot bypass local routing. */
    public WebResourceResponse intercept(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (isInternal(uri) && !"GET".equals(request.getMethod()) && !"HEAD".equals(request.getMethod())) {
            return error(405, "Method Not Allowed");
        }
        return intercept(uri);
    }

    public WebResourceResponse intercept(Uri uri) {
        if (!isInternal(uri)) {
            // Optional cloud features use only this provider, with the user's key.
            if (isExternalHttps(uri) && "api.openai.com".equalsIgnoreCase(uri.getHost())) return null;
            return error(403, "Forbidden");
        }
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        if (!safePath(path)) return error(403, "Forbidden");
        try {
            InputStream input = assets.open("web" + path, AssetManager.ACCESS_STREAMING);
            String mime = mimeType(path);
            String encoding = isText(mime) ? "UTF-8" : null;
            return new WebResourceResponse(mime, encoding, 200, "OK", headers(), input);
        } catch (IOException missing) {
            return error(404, "Not Found");
        }
    }

    private static boolean safePath(String path) {
        if (!path.startsWith("/") || path.indexOf('\\') >= 0) return false;
        for (int i = 0; i < path.length(); i++) {
            char c = path.charAt(i);
            if (c < 32 || c == 127) return false;
        }
        // Uri.getPath() decodes percent escapes before these checks.
        for (String part : path.split("/", -1)) {
            if (".".equals(part) || "..".equals(part)) return false;
        }
        return true;
    }

    private static Map<String, String> headers() {
        Map<String, String> result = new HashMap<String, String>();
        result.put("Content-Security-Policy", CSP);
        result.put("X-Content-Type-Options", "nosniff");
        result.put("Referrer-Policy", "strict-origin-when-cross-origin");
        result.put("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
        result.put("Cache-Control", "no-cache");
        return result;
    }

    private static WebResourceResponse error(int code, String reason) {
        byte[] message = reason.getBytes(StandardCharsets.UTF_8);
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, headers(),
                new ByteArrayInputStream(message));
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/") || "application/javascript".equals(mime)
                || "application/json".equals(mime) || "image/svg+xml".equals(mime)
                || "application/xml".equals(mime);
    }

    private static String mimeType(String path) {
        String name = path.toLowerCase(Locale.ROOT);
        if (name.endsWith(".html") || name.endsWith(".htm")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "application/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".json") || name.endsWith(".map")) return "application/json";
        if (name.endsWith(".wasm")) return "application/wasm";
        // .gz payloads are decompressed explicitly by the archive worker, not HTTP.
        if (name.endsWith(".gz")) return "application/gzip";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".ico")) return "image/x-icon";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".woff")) return "font/woff";
        if (name.endsWith(".ttf")) return "font/ttf";
        if (name.endsWith(".txt")) return "text/plain";
        if (name.endsWith(".xml")) return "application/xml";
        if (name.endsWith(".mp3")) return "audio/mpeg";
        if (name.endsWith(".wav")) return "audio/wav";
        if (name.endsWith(".ogg")) return "audio/ogg";
        if (name.endsWith(".webm")) return "audio/webm";
        if (name.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }
}
