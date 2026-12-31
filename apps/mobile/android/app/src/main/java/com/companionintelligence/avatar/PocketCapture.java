package com.companionintelligence.avatar;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import java.io.IOException;

/** Android-only PCM source. Neither a path nor an audio buffer can be supplied by the WebView. */
final class PocketCapture {
    private final AudioRecord record;
    private AcousticEchoCanceler echo;
    private boolean stopped;

    static boolean needsPermission() { return true; }

    // PocketMic checks RECORD_AUDIO immediately before construction and on resume.
    @SuppressLint("MissingPermission")
    PocketCapture(Context context) throws IOException {
        int channel = AudioFormat.CHANNEL_IN_MONO;
        int format = AudioFormat.ENCODING_PCM_16BIT;
        int min = AudioRecord.getMinBufferSize(16000, channel, format);
        if (min <= 0) throw new IOException();
        record = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000, channel, format,
                Math.max(16000, min * 2));
        if (record.getState() != AudioRecord.STATE_INITIALIZED) {
            record.release();
            throw new IOException();
        }
    }

    synchronized void start() throws IOException {
        if (stopped) throw new IOException();
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                echo = AcousticEchoCanceler.create(record.getAudioSessionId());
                if (echo != null) echo.setEnabled(true);
            }
        } catch (RuntimeException unavailable) {
            // Some voice-communication routes already manage echo cancellation.
        }
        record.startRecording();
        if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IOException();
    }

    void read(byte[] frame) throws IOException {
        for (int at = 0; at < frame.length;) {
            int n = record.read(frame, at, frame.length - at, AudioRecord.READ_BLOCKING);
            if (n <= 0) throw new IOException();
            at += n;
        }
    }

    synchronized void stop() {
        if (stopped) return;
        stopped = true;
        try { record.stop(); } catch (IllegalStateException alreadyStopped) { /* No input to stop. */ }
    }

    synchronized void close() {
        try {
            stop();
            if (echo != null) echo.release();
        } finally { record.release(); }
    }
}
