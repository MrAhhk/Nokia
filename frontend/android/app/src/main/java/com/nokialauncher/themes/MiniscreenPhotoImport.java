package com.nokialauncher.themes;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.exifinterface.media.ExifInterface;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;

/**
 * One system picker and one decode per Home bridge. The system picker pauses Home normally.
 * Destroy invalidates the call and interrupts the worker. JavaScript owns the committed crop.
 */
public final class MiniscreenPhotoImport {
    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PluginCall pending;
    private CancellationSignal readSignal;

    public MiniscreenPhotoImport(Context context) {
        app = context.getApplicationContext();
    }

    public void pick(PluginCall call, java.util.function.Consumer<Intent> launch) {
        if (pending != null) {
            call.reject("photo_import_busy");
            return;
        }
        pending = call;
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            launch.accept(picker);
        } catch (RuntimeException unavailable) {
            pending = null;
            call.reject("photo_picker_unavailable");
        }
    }

    public void onResult(PluginCall call, ActivityResult result, BooleanSupplier allowed) {
        if (call == null || pending != call || readSignal != null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            finish(call, cancelled(), null);
            return;
        }
        Intent resultData = result.getData();
        Uri uri = resultData == null ? null : resultData.getData();
        if (uri == null || !"content".equals(uri.getScheme()) || !allowed.getAsBoolean()) {
            finish(call, null, "photo_import_unavailable");
            return;
        }
        CancellationSignal signal = new CancellationSignal();
        readSignal = signal;
        worker.execute(() -> {
            JSObject imported = null;
            try {
                imported = normalize(uri, signal);
            } catch (IOException | RuntimeException | OutOfMemoryError invalid) {
                // Provider and decoder errors may include photo names or paths.
            }
            JSObject photo = imported;
            main.post(() -> {
                if (pending != call) return;
                if (photo == null || !allowed.getAsBoolean()) {
                    finish(call, null, "photo_import_failed");
                } else {
                    finish(call, photo, null);
                }
            });
        });
    }

    public void destroy() {
        CancellationSignal signal = readSignal;
        finish(pending, null, "plugin_destroyed");
        worker.shutdownNow();
        if (signal != null) {
            // Content-provider cancellation and a pipe close can call into provider I/O.
            // Keep both off the Activity teardown path.
            new Thread(signal::cancel, "nokia-photo-cancel").start();
        }
    }

    private void finish(PluginCall call, JSObject result, String error) {
        if (call == null || pending != call) return;
        pending = null;
        readSignal = null;
        if (error == null) call.resolve(result);
        else call.reject(error);
    }

    private static JSObject cancelled() {
        JSObject result = new JSObject();
        result.put("cancelled", true);
        return result;
    }

    private JSObject normalize(Uri uri, CancellationSignal signal) throws IOException {
        File source = File.createTempFile("miniscreen-source-", ".tmp", app.getCacheDir());
        try {
            try (AssetFileDescriptor asset = app.getContentResolver().openAssetFileDescriptor(uri, "r", signal)) {
                if (asset == null || asset.getLength() > PhotoImportLimits.MAX_SOURCE_BYTES) {
                    throw new IOException("photo_source_limit");
                }
                try (InputStream input = asset.createInputStream(); FileOutputStream output = new FileOutputStream(source)) {
                    signal.setOnCancelListener(() -> {
                        try { input.close(); } catch (IOException ignored) {}
                    });
                    try {
                        signal.throwIfCanceled();
                        PhotoImportLimits.copy(input, output, PhotoImportLimits.MAX_SOURCE_BYTES);
                    } finally {
                        signal.setOnCancelListener(null);
                    }
                }
            }
            signal.throwIfCanceled();
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(source.getPath(), bounds);
            if (!PhotoImportLimits.validDimensions(bounds.outWidth, bounds.outHeight)) {
                throw new IOException("photo_dimensions");
            }
            BitmapFactory.Options decode = new BitmapFactory.Options();
            decode.inSampleSize = PhotoImportLimits.sampleSize(bounds.outWidth, bounds.outHeight);
            Bitmap sampled = BitmapFactory.decodeFile(source.getPath(), decode);
            if (sampled == null) throw new IOException("photo_decode_failed");
            try {
                return encode(sampled, orientation(source), signal);
            } finally {
                sampled.recycle();
            }
        } finally {
            source.delete();
        }
    }

    private static Matrix orientation(File source) {
        Matrix result = new Matrix();
        try {
            ExifInterface exif = new ExifInterface(source);
            if (exif.isFlipped()) result.setScale(-1, 1);
            result.postRotate(exif.getRotationDegrees());
        } catch (IOException | RuntimeException unsupported) {
            result.reset();
        }
        return result;
    }

    private JSObject encode(Bitmap sampled, Matrix transform, CancellationSignal signal) throws IOException {
        File jpeg = File.createTempFile("miniscreen-preview-", ".jpg", app.getCacheDir());
        try {
            int longest = Math.max(sampled.getWidth(), sampled.getHeight());
            float scale = Math.min(1f, (float) PhotoImportLimits.MAX_EDGE / longest);
            transform.postScale(scale, scale);
            for (int sizeAttempt = 0; sizeAttempt < 4; sizeAttempt++) {
                signal.throwIfCanceled();
                Bitmap preview = Bitmap.createBitmap(sampled, 0, 0, sampled.getWidth(), sampled.getHeight(), transform, true);
                try {
                    for (int quality : new int[]{90, 76, 62, 48}) {
                        signal.throwIfCanceled();
                        try (FileOutputStream output = new FileOutputStream(jpeg)) {
                            if (!preview.compress(Bitmap.CompressFormat.JPEG, quality, output)) {
                                throw new IOException("photo_encode_failed");
                            }
                        }
                        if (PhotoImportLimits.fitsDataUrl(jpeg.length())) return export(jpeg);
                    }
                } finally {
                    if (preview != sampled) preview.recycle();
                }
                transform.postScale(0.75f, 0.75f);
            }
            throw new IOException("photo_result_limit");
        } finally {
            jpeg.delete();
        }
    }

    private static JSObject export(File jpeg) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream((int) jpeg.length());
        try (FileInputStream input = new FileInputStream(jpeg)) {
            PhotoImportLimits.copy(input, bytes, (int) jpeg.length());
        }
        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("dataUrl", PhotoImportLimits.DATA_URL_PREFIX + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        result.put("revision", UUID.randomUUID().toString());
        return result;
    }
}
