package org.arsiv.hulusi;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.util.Base64;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/** Bounded native capture: one worker, one outstanding renderer packet, PCM16LE mono 24 kHz. */
public final class NativeMicrophone {
    public interface Listener {
        void onEvent(String event, String id, String pcm, String error, Runnable consumed);
    }

    private final AudioManager manager;
    private final Listener listener;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicLong generation = new AtomicLong();
    private final AtomicBoolean packetPending = new AtomicBoolean();
    private volatile AudioRecord active;
    private volatile boolean closed;

    public NativeMicrophone(Context context, Listener listener) {
        manager = (AudioManager) context.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
        this.listener = listener;
    }

    public void start(final String id) {
        if (closed) return;
        stop();
        final long token = generation.incrementAndGet();
        worker.execute(new Runnable() {
            @Override public void run() { capture(id, token); }
        });
    }

    public void stop() {
        generation.incrementAndGet();
        AudioRecord record = active;
        if (record != null) {
            try { record.stop(); } catch (RuntimeException ignored) { }
        }
    }

    public void close() {
        closed = true;
        stop();
        worker.shutdownNow();
    }

    private boolean current(long token) { return !closed && generation.get() == token; }

    private void capture(String id, long token) {
        if (!current(token)) return;
        AudioRecord record = null;
        AcousticEchoCanceler echoCanceler = null;
        NoiseSuppressor noiseSuppressor = null;
        AudioFocusRequest focus = null;
        int previousMode = AudioManager.MODE_NORMAL;
        boolean previousSpeaker = false;
        boolean changedAudio = false;
        boolean started = false;
        boolean failed = false;
        try {
            if (manager != null) {
                if (manager.isMicrophoneMute()) {
                    throw new CaptureFailure("Mikrofon cihaz ayarlarında kapalı. Mikrofon gizlilik ayarını kontrol edin.");
                }
                previousMode = manager.getMode();
                previousSpeaker = manager.isSpeakerphoneOn();
                changedAudio = true;
                manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                manager.setSpeakerphoneOn(true);
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        .setOnAudioFocusChangeListener(new AudioManager.OnAudioFocusChangeListener() {
                            @Override public void onAudioFocusChange(int change) { }
                        }).build();
                manager.requestAudioFocus(focus);
            }
            int sampleRate = 0;
            int[] rates = {24000, 48000, 44100, 16000};
            int[] sources = {MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC};
            outer: for (int source : sources) {
                for (int rate : rates) {
                    if (!current(token)) return;
                    AudioRecord candidate = null;
                    try {
                        int minimum = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO,
                                AudioFormat.ENCODING_PCM_16BIT);
                        if (minimum <= 0) continue;
                        candidate = new AudioRecord(source, rate, AudioFormat.CHANNEL_IN_MONO,
                                AudioFormat.ENCODING_PCM_16BIT, Math.max(minimum, rate / 25 * 2 * 4));
                        if (candidate.getState() != AudioRecord.STATE_INITIALIZED) continue;
                        active = candidate;
                        candidate.startRecording();
                        if (candidate.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) continue;
                        record = candidate;
                        candidate = null;
                        sampleRate = rate;
                        break outer;
                    } catch (RuntimeException unavailable) {
                        // Another source/rate can still work on vendor audio stacks.
                    } finally {
                        if (candidate != null) {
                            if (active == candidate) active = null;
                            try { candidate.stop(); } catch (RuntimeException ignored) { }
                            candidate.release();
                        }
                    }
                }
            }
            if (!current(token)) return;
            if (record == null) throw new CaptureFailure("Mikrofon başlatılamadı. Başka bir arama veya kayıt uygulamasını kapatıp yeniden deneyin.");
            // Optional hardware processing prevents the assistant's speaker audio feeding back into its microphone.
            try {
                if (AcousticEchoCanceler.isAvailable()) {
                    echoCanceler = AcousticEchoCanceler.create(record.getAudioSessionId());
                    if (echoCanceler != null) echoCanceler.setEnabled(true);
                }
                if (NoiseSuppressor.isAvailable()) {
                    noiseSuppressor = NoiseSuppressor.create(record.getAudioSessionId());
                    if (noiseSuppressor != null) noiseSuppressor.setEnabled(true);
                }
            } catch (RuntimeException unsupported) { /* Capture remains available without optional effects. */ }
            short[] frame = new short[sampleRate / 25];
            byte[] output = new byte[960 * 2];
            started = true;
            listener.onEvent("started", id, null, null, null);
            int filled = 0;
            while (current(token)) {
                int count = record.read(frame, filled, frame.length - filled, AudioRecord.READ_BLOCKING);
                if (!current(token)) break;
                if (count < 0) throw new CaptureFailure("Mikrofon kaydı kesildi (" + count + "). Diğer ses uygulamalarını kapatıp yeniden deneyin.");
                if (count == 0) continue;
                filled += count;
                if (filled < frame.length) continue;
                if (Build.VERSION.SDK_INT >= 29 && record.getActiveRecordingConfiguration() != null
                        && record.getActiveRecordingConfiguration().isClientSilenced()) {
                    throw new CaptureFailure("Android mikrofonu başka bir uygulama veya gizlilik ayarı nedeniyle sessize aldı.");
                }
                for (int i = 0; i < 960; i++) {
                    double position = (double) i * sampleRate / 24000.0;
                    int left = Math.min((int) position, frame.length - 1);
                    int right = Math.min(left + 1, frame.length - 1);
                    double fraction = position - left;
                    short value = (short) Math.round(frame[left] * (1.0 - fraction) + frame[right] * fraction);
                    output[i * 2] = (byte) value;
                    output[i * 2 + 1] = (byte) (value >> 8);
                }
                filled = 0;
                if (packetPending.compareAndSet(false, true)) {
                    String pcm = Base64.encodeToString(output, Base64.NO_WRAP);
                    listener.onEvent("audio", id, pcm, null, new Runnable() {
                        @Override public void run() { packetPending.set(false); }
                    });
                }
            }
        } catch (SecurityException denied) {
            failed = true;
            if (current(token)) listener.onEvent("error", id, null, "Mikrofon izni gerekli. Android uygulama izinlerini kontrol edin.", null);
        } catch (CaptureFailure failure) {
            failed = true;
            if (current(token)) listener.onEvent("error", id, null, failure.getMessage(), null);
        } catch (RuntimeException failure) {
            failed = true;
            if (current(token)) listener.onEvent("error", id, null,
                    "Mikrofon kullanılamıyor. Sesli aramaları ve diğer kayıt uygulamalarını kapatıp yeniden deneyin.", null);
        } finally {
            if (echoCanceler != null) { try { echoCanceler.release(); } catch (RuntimeException ignored) { } }
            if (noiseSuppressor != null) { try { noiseSuppressor.release(); } catch (RuntimeException ignored) { } }
            if (record != null) {
                if (active == record) active = null;
                try { record.stop(); } catch (RuntimeException ignored) { }
                record.release();
            }
            if (manager != null) {
                if (focus != null) { try { manager.abandonAudioFocusRequest(focus); } catch (RuntimeException ignored) { } }
                if (changedAudio) {
                    try {
                        manager.setSpeakerphoneOn(previousSpeaker);
                        manager.setMode(previousMode);
                    } catch (RuntimeException ignored) { }
                }
            }
            if (started && !failed) listener.onEvent("stopped", id, null, null, null);
        }
    }

    private static final class CaptureFailure extends Exception {
        CaptureFailure(String message) { super(message); }
    }
}
