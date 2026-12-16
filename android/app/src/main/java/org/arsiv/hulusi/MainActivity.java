package org.arsiv.hulusi;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Offline archive host; cloud features remain optional and use the user's key. */
public final class MainActivity extends Activity {
    private static final int REQUEST_MICROPHONE = 4101;
    private static final int REQUEST_IMPORT = 4102;
    private static final int REQUEST_EXPORT = 4103;
    private static final int REQUEST_NATIVE_IMPORT = 4104;
    private static final int MAX_EXPORT_BYTES = 12 * 1024 * 1024;
    private static final int MAX_SPEECH_CHARS = 500000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService fileExecutor = Executors.newSingleThreadExecutor();
    private WebView webView;
    private TextToSpeech tts;
    private Voice localVoice;
    private volatile boolean trustedTopFrame;
    private volatile boolean destroyed;
    private volatile boolean foreground = true;
    private volatile String speechInfo = "{\"ready\":false,\"available\":false,\"voices\":[]}";
    private boolean bridgeInstalled;
    private PermissionRequest microphoneRequest;
    private boolean microphonePermissionInFlight;
    private NativeMicrophone nativeMicrophone;
    private String pendingNativeMicrophoneId;
    private String activeNativeMicrophoneId;
    private boolean webViewBackgroundPaused;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] exportBytes;
    private boolean exportWriting;
    private boolean importPending;
    private SpeechSession speech;
    private long speechSequence;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(244, 245, 239));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(244, 245, 239));
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        configureInsets(root);
        configureWebView();
        nativeMicrophone = new NativeMicrophone(this, new NativeMicrophone.Listener() {
            @Override public void onEvent(final String name, final String id, final String pcm,
                                          final String error, final Runnable consumed) {
                main.post(new Runnable() {
                    @Override public void run() {
                        if (!isTrusted() || !foreground || !id.equals(activeNativeMicrophoneId)) {
                            if (consumed != null) consumed.run();
                            return;
                        }
                        JSONObject value = event("microphone");
                        put(value, "event", name);
                        put(value, "id", id);
                        if (pcm != null) put(value, "pcm", pcm);
                        if (error != null) put(value, "error", error);
                        dispatch(value, consumed);
                        if ("error".equals(name) || "stopped".equals(name)) activeNativeMicrophoneId = null;
                    }
                });
            }
        });
        tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() {
            @Override public void onInit(final int status) {
                main.post(new Runnable() {
                    @Override public void run() { finishSpeechInitialization(status); }
                });
            }
        });
        webView.loadUrl(ArchiveAssetClient.START_URL);
    }

    private void configureInsets(final View root) {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        // Light app chrome needs dark system-bar icons, including Android 15 edge-to-edge.
        int flags = getWindow().getDecorView().getSystemUiVisibility();
        getWindow().getDecorView().setSystemUiVisibility(flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                    view.setPadding(Math.max(bars.left, keyboard.left), Math.max(bars.top, keyboard.top),
                            Math.max(bars.right, keyboard.right), Math.max(bars.bottom, keyboard.bottom));
                } else {
                    view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                            insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
                }
                return insets;
            }
        });
        root.requestApplyInsets();
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);

        final ArchiveAssetClient assetClient = new ArchiveAssetClient(this, new ArchiveAssetClient.ExternalNavigator() {
            @Override public void openExternal(String url) { launchExternal(url); }
        }) {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                boolean internal = ArchiveAssetClient.isInternal(Uri.parse(url));
                trustedTopFrame = internal;
                if (!internal) {
                    removeBridge();
                    view.stopLoading();
                    return;
                }
                installBridge();
            }

            @Override public void onPageFinished(WebView view, String url) {
                trustedTopFrame = ArchiveAssetClient.isInternal(Uri.parse(url));
                if (trustedTopFrame) dispatch(event("speech-ready"));
            }

            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }
        };
        webView.setWebViewClient(assetClient);
        ServiceWorkerController controller = ServiceWorkerController.getInstance();
        controller.getServiceWorkerWebSettings().setAllowFileAccess(false);
        controller.getServiceWorkerWebSettings().setAllowContentAccess(false);
        controller.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return assetClient.intercept(request);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (!isTrusted()) {
                    callback.onReceiveValue(null);
                    return true;
                }
                cancelFileChooser();
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
                try {
                    startActivityForResult(intent, REQUEST_IMPORT);
                } catch (ActivityNotFoundException unavailable) {
                    cancelFileChooser();
                    Toast.makeText(MainActivity.this, "Dosya seçici bulunamadı.", Toast.LENGTH_SHORT).show();
                }
                return true;
            }

            @Override public void onPermissionRequest(final PermissionRequest request) {
                main.post(new Runnable() {
                    @Override public void run() { requestMicrophone(request); }
                });
            }

            @Override public void onPermissionRequestCanceled(final PermissionRequest request) {
                main.post(new Runnable() {
                    @Override public void run() {
                        if (microphoneRequest == request) microphoneRequest = null;
                    }
                });
            }
        });
        // Install before the first document so its initial module can see the bridge.
        trustedTopFrame = true;
        installBridge();
    }

    private boolean isTrusted() { return !destroyed && trustedTopFrame; }

    private void installBridge() {
        if (!bridgeInstalled && !destroyed) {
            webView.addJavascriptInterface(new NativeBridge(), "NativeArchive");
            bridgeInstalled = true;
        }
    }

    private void removeBridge() {
        if (bridgeInstalled && webView != null) {
            webView.removeJavascriptInterface("NativeArchive");
            bridgeInstalled = false;
        }
    }

    public final class NativeBridge {
        @JavascriptInterface public void micStart(final String requestId) {
            if (!isTrusted() || requestId == null || requestId.isEmpty() || requestId.length() > 128) return;
            main.post(new Runnable() {
                @Override public void run() { startNativeMicrophone(requestId); }
            });
        }

        @JavascriptInterface public void micStop() {
            if (!isTrusted()) return;
            main.post(new Runnable() {
                @Override public void run() { stopNativeMicrophone(); }
            });
        }

        @JavascriptInterface public String getSpeechInfo() {
            return isTrusted() ? speechInfo : "{\"ready\":true,\"available\":false,\"voices\":[]}";
        }

        @JavascriptInterface public void ttsSpeak(final String id, final String text, final double rate) {
            if (!isTrusted()) return;
            main.post(new Runnable() {
                @Override public void run() { speak(id, text, rate); }
            });
        }

        @JavascriptInterface public void ttsCancel() {
            if (!isTrusted()) return;
            main.post(new Runnable() {
                @Override public void run() { cancelSpeech(); }
            });
        }

        @JavascriptInterface public void copyText(final String text) {
            if (!isTrusted() || text == null || text.length() > MAX_EXPORT_BYTES) return;
            main.post(new Runnable() {
                @Override public void run() {
                    if (!isTrusted()) return;
                    ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (clipboard != null) clipboard.setPrimaryClip(ClipData.newPlainText("Arşiv", text));
                }
            });
        }

        @JavascriptInterface public void openExternal(final String url) {
            if (!isTrusted() || url == null || url.length() > 8192) return;
            main.post(new Runnable() {
                @Override public void run() { if (isTrusted()) launchExternal(url); }
            });
        }

        @JavascriptInterface public void saveText(final String suggestedName, final String jsonText) {
            if (!isTrusted()) return;
            byte[] bytes = null;
            String failure = null;
            if (jsonText == null || jsonText.length() > MAX_EXPORT_BYTES) {
                failure = "Yedek en fazla 12 MB olabilir.";
            } else {
                byte[] candidate = jsonText.getBytes(StandardCharsets.UTF_8);
                if (candidate.length > MAX_EXPORT_BYTES) {
                    failure = "Yedek en fazla 12 MB olabilir.";
                } else {
                    try {
                        JSONTokener parser = new JSONTokener(jsonText);
                        Object value = parser.nextValue();
                        if (!(value instanceof JSONObject) && !(value instanceof JSONArray)) {
                            throw new JSONException("JSON object or array required");
                        }
                        if (parser.nextClean() != 0) throw new JSONException("Trailing data");
                        bytes = candidate;
                    } catch (JSONException invalid) {
                        failure = "Geçerli bir JSON yedeği gerekli.";
                    }
                }
            }
            final byte[] payload = bytes;
            final String error = failure;
            main.post(new Runnable() {
                @Override public void run() {
                    if (!isTrusted()) return;
                    if (error != null) exportResult(false, error);
                    else beginExport(suggestedName, payload);
                }
            });
        }

        @JavascriptInterface public void loadText() {
            if (!isTrusted()) return;
            main.post(new Runnable() {
                @Override public void run() { if (isTrusted()) beginImport(); }
            });
        }
    }

    private void launchExternal(String url) {
        if (destroyed || url == null) return;
        Uri uri = Uri.parse(url);
        if (!ArchiveAssetClient.isExternalHttps(uri)) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException unavailable) {
            Toast.makeText(this, "Bağlantıyı açacak tarayıcı bulunamadı.", Toast.LENGTH_SHORT).show();
        }
    }

    private void requestMicrophone(PermissionRequest request) {
        if (pendingNativeMicrophoneId != null || activeNativeMicrophoneId != null) {
            request.deny();
            return;
        }
        if (!isTrusted() || !foreground || !ArchiveAssetClient.isInternal(request.getOrigin())) {
            request.deny();
            return;
        }
        boolean audioRequested = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audioRequested = true;
        }
        if (!audioRequested) {
            request.deny();
            return;
        }
        if (microphoneRequest != null) microphoneRequest.deny();
        microphoneRequest = request;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            grantMicrophone();
        } else if (!microphonePermissionInFlight) {
            microphonePermissionInFlight = true;
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, REQUEST_MICROPHONE);
        }
    }

    private void grantMicrophone() {
        PermissionRequest request = microphoneRequest;
        microphoneRequest = null;
        if (request == null) return;
        if (isTrusted() && foreground && ArchiveAssetClient.isInternal(request.getOrigin())
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else request.deny();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_MICROPHONE) {
            microphonePermissionInFlight = false;
            // Runtime permission UI can temporarily pause the activity. Grant only once it resumes.
            if (foreground) {
                if (pendingNativeMicrophoneId != null) finishNativeMicrophonePermission();
                else grantMicrophone();
            }
        }
    }

    private void startNativeMicrophone(String id) {
        if (!isTrusted() || !foreground || nativeMicrophone == null) return;
        stopNativeMicrophone();
        if (microphoneRequest != null) {
            microphoneRequest.deny();
            microphoneRequest = null;
        }
        cancelSpeech();
        pendingNativeMicrophoneId = id;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            finishNativeMicrophonePermission();
        } else if (!microphonePermissionInFlight) {
            microphonePermissionInFlight = true;
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, REQUEST_MICROPHONE);
        }
    }

    private void finishNativeMicrophonePermission() {
        String id = pendingNativeMicrophoneId;
        pendingNativeMicrophoneId = null;
        if (id == null || !isTrusted() || !foreground) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            JSONObject value = event("microphone");
            put(value, "event", "error");
            put(value, "id", id);
            put(value, "error", "Mikrofon izni verilmedi. Android uygulama izinlerinden mikrofonu açın.");
            dispatch(value);
            return;
        }
        activeNativeMicrophoneId = id;
        nativeMicrophone.start(id);
    }

    private void stopNativeMicrophone() {
        String id = activeNativeMicrophoneId != null ? activeNativeMicrophoneId : pendingNativeMicrophoneId;
        activeNativeMicrophoneId = null;
        pendingNativeMicrophoneId = null;
        if (nativeMicrophone != null) nativeMicrophone.stop();
        if (id != null) {
            JSONObject value = event("microphone");
            put(value, "event", "stopped");
            put(value, "id", id);
            dispatch(value);
        }
    }

    private void beginExport(String name, byte[] bytes) {
        if (exportBytes != null || exportWriting || importPending) {
            exportResult(false, "Bir yedek kaydetme işlemi zaten açık.");
            return;
        }
        exportBytes = bytes;
        String safeName = name == null ? "arsiv-yedek.json" : name;
        safeName = safeName.replaceAll("[^\\p{L}\\p{N}._-]", "_");
        if (safeName.length() > 100) safeName = safeName.substring(0, 100);
        if (safeName.isEmpty()) safeName = "arsiv-yedek";
        if (!safeName.toLowerCase(Locale.ROOT).endsWith(".json")) safeName += ".json";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, safeName);
        try {
            startActivityForResult(intent, REQUEST_EXPORT);
        } catch (ActivityNotFoundException unavailable) {
            exportBytes = null;
            exportResult(false, "Dosya kaydetme ekranı bulunamadı.");
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_IMPORT) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            if (callback != null) {
                Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
                callback.onReceiveValue(uri != null && "content".equals(uri.getScheme())
                        ? new Uri[] {uri} : null);
            }
        } else if (requestCode == REQUEST_NATIVE_IMPORT && importPending) {
            final Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
            if (uri == null) {
                importPending = false;
                importResult(null, null);
                return;
            }
            if (!"content".equals(uri.getScheme())) {
                importPending = false;
                importResult(null, "Dosya sağlayıcısı geçerli bir konum vermedi.");
                return;
            }
            fileExecutor.execute(new Runnable() {
                @Override public void run() {
                    String imported = null;
                    String failure = null;
                    try (InputStream stream = getContentResolver().openInputStream(uri);
                         ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                        if (stream == null) throw new IOException("No document stream");
                        byte[] block = new byte[16384];
                        int length;
                        int total = 0;
                        while ((length = stream.read(block)) != -1) {
                            if (length == 0) continue;
                            total += length;
                            if (total > MAX_EXPORT_BYTES) throw new IOException("Too large");
                            buffer.write(block, 0, length);
                        }
                        imported = StandardCharsets.UTF_8.newDecoder()
                                .onMalformedInput(CodingErrorAction.REPORT)
                                .onUnmappableCharacter(CodingErrorAction.REPORT)
                                .decode(ByteBuffer.wrap(buffer.toByteArray())).toString();
                        if (imported.startsWith("\uFEFF")) imported = imported.substring(1);
                        // The existing JS import validator checks strict JSON and its schema before storage.
                        // Avoid org.json's recursive, lenient parser on an untrusted document here.
                    } catch (CharacterCodingException invalid) {
                        imported = null;
                        failure = "UTF-8 biçiminde geçerli bir JSON yedeği seçin.";
                    } catch (IOException | SecurityException unavailable) {
                        imported = null;
                        failure = "Yedek okunamadı; dosya erişimini ve 12 MB sınırını kontrol edin.";
                    }
                    final String text = imported;
                    final String error = failure;
                    main.post(new Runnable() {
                        @Override public void run() {
                            importPending = false;
                            importResult(text, error);
                        }
                    });
                }
            });
        } else if (requestCode == REQUEST_EXPORT && exportBytes != null && !exportWriting) {
            final Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
            if (uri == null) {
                exportBytes = null;
                exportResult(false, null);
                return;
            }
            if (!"content".equals(uri.getScheme())) {
                exportBytes = null;
                exportResult(false, "Dosya sağlayıcısı geçerli bir konum vermedi.");
                return;
            }
            final byte[] bytes = exportBytes;
            exportWriting = true;
            fileExecutor.execute(new Runnable() {
                @Override public void run() {
                    String failure = null;
                    try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                        if (stream == null) throw new IOException("No document stream");
                        stream.write(bytes);
                        stream.flush();
                    } catch (IOException | SecurityException error) {
                        failure = "Yedek dosyası kaydedilemedi.";
                    }
                    final String error = failure;
                    main.post(new Runnable() {
                        @Override public void run() {
                            exportBytes = null;
                            exportWriting = false;
                            exportResult(error == null, error);
                        }
                    });
                }
            });
        }
    }

    private void cancelFileChooser() {
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
    }

    private void beginImport() {
        if (importPending || exportBytes != null || exportWriting) {
            importResult(null, "Başka bir dosya işlemi zaten açık.");
            return;
        }
        importPending = true;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
        try {
            startActivityForResult(intent, REQUEST_NATIVE_IMPORT);
        } catch (ActivityNotFoundException unavailable) {
            importPending = false;
            importResult(null, "Dosya seçme ekranı bulunamadı.");
        }
    }

    private void importResult(String text, String error) {
        JSONObject value = event("import");
        put(value, "success", text != null);
        if (text != null) put(value, "text", text);
        if (error != null) put(value, "error", error);
        dispatch(value);
    }

    private void exportResult(boolean success, String error) {
        JSONObject value = event("export");
        put(value, "success", success);
        if (error != null) put(value, "error", error);
        dispatch(value);
    }

    private void finishSpeechInitialization(int status) {
        if (destroyed || tts == null) return;
        List<Voice> voices = new ArrayList<Voice>();
        if (status == TextToSpeech.SUCCESS) {
            try {
                Set<Voice> installed = tts.getVoices();
                if (installed != null) {
                    for (Voice voice : installed) {
                        if (voice != null && voice.getLocale() != null
                                && "tr".equalsIgnoreCase(voice.getLocale().getLanguage())
                                && !voice.isNetworkConnectionRequired()
                                && (voice.getFeatures() == null || !voice.getFeatures().contains("notInstalled"))) {
                            voices.add(voice);
                        }
                    }
                }
                Collections.sort(voices, new Comparator<Voice>() {
                    @Override public int compare(Voice a, Voice b) {
                        boolean at = "TR".equalsIgnoreCase(a.getLocale().getCountry());
                        boolean bt = "TR".equalsIgnoreCase(b.getLocale().getCountry());
                        if (at != bt) return at ? -1 : 1;
                        int quality = Integer.compare(b.getQuality(), a.getQuality());
                        if (quality != 0) return quality;
                        return a.getName().compareTo(b.getName());
                    }
                });
                for (Voice voice : voices) {
                    if (tts.setVoice(voice) == TextToSpeech.SUCCESS) {
                        localVoice = voice;
                        break;
                    }
                }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(final String utteranceId) {
                        main.post(new Runnable() {
                            @Override public void run() {
                                SpeechSession active = activeSession(utteranceId);
                                if (active != null && !active.started) {
                                    active.started = true;
                                    speechEvent(active.id, "start", 0, null);
                                }
                            }
                        });
                    }

                    @Override public void onDone(final String utteranceId) {
                        main.post(new Runnable() {
                            @Override public void run() {
                                SpeechSession active = activeSession(utteranceId);
                                if (active == null) return;
                                active.offset += active.current.length();
                                if (active.offset < active.text.length()) {
                                    speechEvent(active.id, "boundary", active.offset, null);
                                    speakNext(active);
                                } else {
                                    speech = null;
                                    speechEvent(active.id, "end", active.text.length(), null);
                                }
                            }
                        });
                    }

                    @Override public void onError(String utteranceId) { failUtterance(utteranceId); }
                    @Override public void onError(String utteranceId, int errorCode) { failUtterance(utteranceId); }

                    @Override public void onRangeStart(final String utteranceId, final int start, int end, int frame) {
                        main.post(new Runnable() {
                            @Override public void run() {
                                SpeechSession active = activeSession(utteranceId);
                                if (active != null) {
                                    speechEvent(active.id, "boundary", active.offset
                                            + Math.max(0, Math.min(start, active.current.length())), null);
                                }
                            }
                        });
                    }
                });
            } catch (RuntimeException unavailable) {
                localVoice = null;
            }
        }
        JSONObject info = new JSONObject();
        put(info, "ready", true);
        put(info, "available", localVoice != null);
        JSONArray list = new JSONArray();
        if (localVoice != null) {
            JSONObject voice = new JSONObject();
            put(voice, "name", "Türkçe · cihaz sesi (" + localVoice.getName() + ")");
            put(voice, "lang", "tr-TR");
            put(voice, "voiceURI", localVoice.getName());
            put(voice, "localService", true);
            put(voice, "default", true);
            list.put(voice);
        }
        put(info, "voices", list);
        speechInfo = info.toString();
        dispatch(event("speech-ready"));
    }

    private static final class SpeechSession {
        final String id;
        final String text;
        final long sequence;
        int offset;
        String current;
        String token;
        boolean started;
        SpeechSession(String id, String text, long sequence) {
            this.id = id;
            this.text = text;
            this.sequence = sequence;
        }
    }

    private void speak(String id, String text, double rate) {
        if (!isTrusted() || !foreground) return;
        cancelSpeech();
        if (id == null || id.isEmpty() || id.length() > 128) return;
        if (tts == null || localVoice == null) {
            speechEvent(id, "error", 0, "unavailable");
            return;
        }
        if (text == null || text.length() > MAX_SPEECH_CHARS) {
            speechEvent(id, "error", 0, "text-too-long");
            return;
        }
        if (text.isEmpty()) {
            speechEvent(id, "end", 0, null);
            return;
        }
        if (Double.isNaN(rate) || Double.isInfinite(rate)) rate = 1.0;
        try {
            // Reassert a verified local voice for every request; never fall back to a network voice.
            if (localVoice.isNetworkConnectionRequired() || tts.setVoice(localVoice) != TextToSpeech.SUCCESS) {
                speechEvent(id, "error", 0, "unavailable");
                return;
            }
            tts.setSpeechRate((float) Math.max(0.5, Math.min(rate, 2.0)));
            speech = new SpeechSession(id, text, ++speechSequence);
            speakNext(speech);
        } catch (RuntimeException unavailable) {
            speech = null;
            speechEvent(id, "error", 0, "synthesis");
        }
    }

    private void speakNext(SpeechSession session) {
        if (speech != session || destroyed) return;
        int limit = Math.max(1, TextToSpeech.getMaxSpeechInputLength() - 1);
        int end = Math.min(session.text.length(), session.offset + Math.min(3000, limit));
        if (end < session.text.length()) {
            int split = end;
            int floor = session.offset + Math.max(1, (end - session.offset) / 2);
            while (split > floor) {
                char c = session.text.charAt(split - 1);
                if (Character.isWhitespace(c) || c == '.' || c == '?' || c == '!') break;
                split--;
            }
            if (split > floor) end = split;
            if (end > session.offset && Character.isHighSurrogate(session.text.charAt(end - 1))) end--;
        }
        session.current = session.text.substring(session.offset, end);
        session.token = "archive-" + session.sequence + "-" + session.offset;
        int result;
        try {
            result = tts.speak(session.current, TextToSpeech.QUEUE_FLUSH, null, session.token);
        } catch (RuntimeException unavailable) {
            result = TextToSpeech.ERROR;
        }
        if (result != TextToSpeech.SUCCESS) {
            speech = null;
            speechEvent(session.id, "error", session.offset, "synthesis");
        }
    }

    private SpeechSession activeSession(String utteranceId) {
        return speech != null && speech.token != null && speech.token.equals(utteranceId) ? speech : null;
    }

    private void failUtterance(final String utteranceId) {
        main.post(new Runnable() {
            @Override public void run() {
                SpeechSession active = activeSession(utteranceId);
                if (active == null) return;
                speech = null;
                speechEvent(active.id, "error", active.offset, "synthesis");
            }
        });
    }

    private void cancelSpeech() {
        speech = null;
        if (tts != null) {
            try { tts.stop(); } catch (RuntimeException ignored) { }
        }
    }

    private void speechEvent(String id, String name, int charIndex, String error) {
        JSONObject value = event("speech");
        put(value, "event", name);
        put(value, "id", id);
        put(value, "charIndex", charIndex);
        if (error != null) put(value, "error", error);
        dispatch(value);
    }

    private static JSONObject event(String type) {
        JSONObject value = new JSONObject();
        put(value, "type", type);
        return value;
    }

    private static void put(JSONObject value, String key, Object item) {
        try { value.put(key, item); } catch (JSONException impossible) { throw new IllegalArgumentException(impossible); }
    }

    private void dispatch(final JSONObject value) {
        dispatch(value, null);
    }

    private void dispatch(final JSONObject value, final Runnable consumed) {
        if (!isTrusted() || webView == null) {
            if (consumed != null) consumed.run();
            return;
        }
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post(new Runnable() { @Override public void run() { dispatch(value, consumed); } });
            return;
        }
        String json = value.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        webView.evaluateJavascript("if(typeof window.__archiveNativeEvent==='function')window.__archiveNativeEvent("
                + json + ");", consumed == null ? null : new ValueCallback<String>() {
                    @Override public void onReceiveValue(String ignored) { consumed.run(); }
                });
    }

    private void pauseForBackground() {
        if (webViewBackgroundPaused) return;
        webViewBackgroundPaused = true;
        dispatch(event("background"));
        stopNativeMicrophone();
        cancelSpeech();
        if (microphoneRequest != null && !microphonePermissionInFlight) {
            microphoneRequest.deny();
            microphoneRequest = null;
        }
        if (webView != null) webView.onPause();
    }

    @Override protected void onPause() {
        foreground = false;
        // The runtime microphone dialog can pause us without hiding the app.
        // Do not send JS's end-live signal or suspend its WebView while it is answering that dialog.
        if (!microphonePermissionInFlight) pauseForBackground();
        super.onPause();
    }

    @Override protected void onStop() {
        // Home, app switching, or a full background transition must still stop live audio,
        // including when they happen while a runtime permission request is outstanding.
        if (!foreground) pauseForBackground();
        super.onStop();
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
        webViewBackgroundPaused = false;
        if (microphoneRequest != null && !microphonePermissionInFlight) grantMicrophone();
        if (pendingNativeMicrophoneId != null && !microphonePermissionInFlight) finishNativeMicrophonePermission();
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        destroyed = true;
        stopNativeMicrophone();
        if (nativeMicrophone != null) nativeMicrophone.close();
        trustedTopFrame = false;
        cancelSpeech();
        if (tts != null) {
            try { tts.shutdown(); } catch (RuntimeException ignored) { }
            tts = null;
        }
        cancelFileChooser();
        if (microphoneRequest != null) {
            microphoneRequest.deny();
            microphoneRequest = null;
        }
        exportBytes = null;
        importPending = false;
        fileExecutor.shutdownNow();
        ServiceWorkerController.getInstance().setServiceWorkerClient(null);
        removeBridge();
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.destroy();
            webView = null;
        }
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
