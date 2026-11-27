package com.nokialauncher.home;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.BatteryManager;
import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** A picture of the user's own Home, shown natively at cold start until the WebView has drawn.
 * The picture is a clean plate: the page hides its live LCD values (time, date, battery fill, notification badge) for the
 * capture frame. At show time native draws the CURRENT time, date and battery level at the exact positions, sizes,
 * colours and fonts the page measured, so the picture matches the real screen. Presentation only: it never grants
 * access. Discarded whenever the app version, window size, density or skin signature differs. No-backup storage.
 */
public final class StartupSnapshot {
    public static final int MAX_TEXTS = 4;
    static final String IMAGE = "startup-snapshot.png", META = "startup-snapshot.meta";
    private static final String ASSET = "^/static/media/[A-Za-z0-9._-]{1,120}\\.(ttf|otf)$";

    /** One live text the page measured: kind time or date, font, device-px size, colour, alignment and its line box. */
    public static final class LiveText {
        public final String kind, font, align; public final boolean bold; public final float size, anchorX, top, height; public final int color;
        LiveText(String kind, String font, boolean bold, float size, int color, String align, float anchorX, float top, float height) {
            this.kind = kind; this.font = font; this.bold = bold; this.size = size; this.color = color;
            this.align = align; this.anchorX = anchorX; this.top = top; this.height = height;
        }
    }

    /** The battery fill: its full track in device px, colour and the page's minimum visible percent. */
    public static final class Battery {
        public final float x, y, width, height; public final int color, minPercent;
        Battery(float x, float y, float width, float height, int color, int minPercent) {
            this.x = x; this.y = y; this.width = width; this.height = height; this.color = color; this.minPercent = minPercent;
        }
    }

    /** Immutable, validated description of the live values to draw over the plate. */
    public static final class Spec {
        public final String skin; public final List<LiveText> texts; public final Battery battery;
        private Spec(String skin, List<LiveText> texts, Battery battery) { this.skin = skin; this.texts = texts; this.battery = battery; }

        /** Parses the page request (or stored meta). Throws IllegalArgumentException on anything unexpected. */
        public static Spec parse(JsonObject json, int width, int height) {
            if (json == null || width <= 0 || height <= 0) throw new IllegalArgumentException("snapshot_spec");
            String skin = string(json, "skin");
            if (!skin.matches("[A-Za-z0-9:._|-]{1,120}")) throw new IllegalArgumentException("snapshot_skin");
            JsonArray array = json.has("texts") && json.get("texts").isJsonArray() ? json.getAsJsonArray("texts") : null;
            if (array == null || array.size() > MAX_TEXTS) throw new IllegalArgumentException("snapshot_texts");
            List<LiveText> texts = new ArrayList<>();
            List<String> kinds = new ArrayList<>();
            for (JsonElement element : array) {
                if (!element.isJsonObject()) throw new IllegalArgumentException("snapshot_text");
                JsonObject t = element.getAsJsonObject();
                String kind = string(t, "kind"), font = string(t, "font"), align = string(t, "align");
                if (!("time".equals(kind) || "date".equals(kind)) || kinds.contains(kind)) throw new IllegalArgumentException("snapshot_kind");
                if (!("monospace".equals(font) || font.matches(ASSET))) throw new IllegalArgumentException("snapshot_font");
                if (!("left".equals(align) || "center".equals(align) || "right".equals(align))) throw new IllegalArgumentException("snapshot_align");
                float size = number(t, "size", 4, 400), anchorX = number(t, "anchorX", 0, width);
                float top = number(t, "top", 0, height), lineHeight = number(t, "height", 1, height);
                if (top + lineHeight > height) throw new IllegalArgumentException("snapshot_text_bounds");
                texts.add(new LiveText(kind, font, bool(t, "bold"), size, color(t), align, anchorX, top, lineHeight));
                kinds.add(kind);
            }
            Battery battery = null;
            if (json.has("battery") && !json.get("battery").isJsonNull()) {
                JsonObject b = json.getAsJsonObject("battery");
                float x = number(b, "x", 0, width), y = number(b, "y", 0, height);
                float w = number(b, "width", 1, width), h = number(b, "height", 1, height);
                if (x + w > width || y + h > height) throw new IllegalArgumentException("snapshot_battery_bounds");
                int min = (int) number(b, "minPercent", 0, 100);
                battery = new Battery(x, y, w, h, color(b), min);
            }
            return new Spec(skin, Collections.unmodifiableList(texts), battery);
        }

        JsonObject toJson() {
            JsonObject root = new JsonObject(); root.addProperty("skin", skin);
            JsonArray array = new JsonArray();
            for (LiveText t : texts) {
                JsonObject o = new JsonObject();
                o.addProperty("kind", t.kind); o.addProperty("font", t.font); o.addProperty("bold", t.bold);
                o.addProperty("size", t.size); o.addProperty("color", t.color & 0xFFFFFF); o.addProperty("align", t.align);
                o.addProperty("anchorX", t.anchorX); o.addProperty("top", t.top); o.addProperty("height", t.height);
                array.add(o);
            }
            root.add("texts", array);
            if (battery != null) {
                JsonObject b = new JsonObject();
                b.addProperty("x", battery.x); b.addProperty("y", battery.y); b.addProperty("width", battery.width);
                b.addProperty("height", battery.height); b.addProperty("color", battery.color & 0xFFFFFF); b.addProperty("minPercent", battery.minPercent);
                root.add("battery", b);
            }
            return root;
        }

        private static String string(JsonObject o, String key) {
            JsonElement e = o.get(key);
            if (e == null || !e.isJsonPrimitive() || !e.getAsJsonPrimitive().isString()) throw new IllegalArgumentException("snapshot_" + key);
            return e.getAsString();
        }
        private static boolean bool(JsonObject o, String key) {
            JsonElement e = o.get(key);
            if (e == null || !e.isJsonPrimitive() || !e.getAsJsonPrimitive().isBoolean()) throw new IllegalArgumentException("snapshot_" + key);
            return e.getAsBoolean();
        }
        private static float number(JsonObject o, String key, float min, float max) {
            JsonElement e = o.get(key);
            if (e == null || !e.isJsonPrimitive() || !e.getAsJsonPrimitive().isNumber()) throw new IllegalArgumentException("snapshot_" + key);
            double v = e.getAsDouble();
            if (!(v >= min && v <= max)) throw new IllegalArgumentException("snapshot_" + key);
            return (float) v;
        }
        private static int color(JsonObject o) {
            float v = number(o, "color", 0, 0xFFFFFF);
            if (v != Math.rint(v)) throw new IllegalArgumentException("snapshot_color");
            return 0xFF000000 | (int) v;
        }
    }

    private StartupSnapshot() { }

    /** Everything that must match for a stored picture to be shown again. */
    public static String signature(int versionCode, int width, int height, int densityDpi, String skin) {
        return "v2|" + versionCode + "|" + width + "x" + height + "|" + densityDpi + "|" + skin;
    }

    /** Same text the page renders: 24-hour "HH:mm" and en-US "EEE, dd MMM". */
    public static String format(String kind, Date now) {
        if ("time".equals(kind)) return new SimpleDateFormat("HH:mm", Locale.US).format(now);
        if ("date".equals(kind)) return new SimpleDateFormat("EEE, dd MMM", Locale.US).format(now);
        throw new IllegalArgumentException("snapshot_kind");
    }

    /** The battery fill width the page uses: max(minPercent, level) percent of the track. */
    public static float batteryFill(Battery battery, int level) {
        int clamped = Math.max(0, Math.min(100, level));
        return battery.width * Math.max(battery.minPercent, clamped) / 100f;
    }

    private static File dir(Context context) { return context.getNoBackupFilesDir(); }

    private static String readMeta(Context context) {
        File meta = new File(dir(context), META);
        if (!meta.isFile() || meta.length() > 16 * 1024) return null;
        byte[] bytes = new byte[(int) meta.length()];
        try (FileInputStream in = new FileInputStream(meta)) {
            int read = 0; while (read < bytes.length) { int n = in.read(bytes, read, bytes.length - read); if (n < 0) return null; read += n; }
        } catch (IOException unreadable) { return null; }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    public static String storedSignature(Context context) {
        String meta = readMeta(context);
        if (meta == null) return null;
        int newline = meta.indexOf('\n');
        return newline < 0 ? null : meta.substring(0, newline);
    }

    /** Off the main thread. Decodes the plate and draws the current live values. Null when absent, stale or unreadable. */
    public static Bitmap load(Context context, int versionCode, int width, int height, int densityDpi) {
        String meta = readMeta(context);
        int newline = meta == null ? -1 : meta.indexOf('\n');
        if (newline < 0) { if (meta != null) clear(context); return null; }
        String signature = meta.substring(0, newline);
        if (!signature.startsWith(signature(versionCode, width, height, densityDpi, ""))) { clear(context); return null; }
        Spec spec;
        try { spec = Spec.parse(JsonParser.parseString(meta.substring(newline + 1)).getAsJsonObject(), width, height); }
        catch (RuntimeException invalid) { clear(context); return null; }
        if (!signature.equals(signature(versionCode, width, height, densityDpi, spec.skin))) { clear(context); return null; }
        File image = new File(dir(context), IMAGE);
        if (!image.isFile() || image.length() > 32L * 1024 * 1024) { clear(context); return null; }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        options.inMutable = true;
        Bitmap bitmap = BitmapFactory.decodeFile(image.getPath(), options);
        if (bitmap == null || bitmap.getWidth() != width || bitmap.getHeight() != height || !bitmap.isMutable()) {
            if (bitmap != null) bitmap.recycle();
            clear(context); return null;
        }
        if (!drawLive(context, bitmap, spec, new Date())) { bitmap.recycle(); return null; }
        return bitmap;
    }

    /** Draws the current values. False when a font cannot be loaded: then nothing is shown rather than a wrong picture. */
    static boolean drawLive(Context context, Bitmap bitmap, Spec spec, Date now) {
        Canvas canvas = new Canvas(bitmap);
        for (LiveText t : spec.texts) {
            Typeface face;
            try {
                face = "monospace".equals(t.font) ? Typeface.MONOSPACE
                        : Typeface.createFromAsset(context.getAssets(), "public" + t.font);
            } catch (RuntimeException missing) { return false; }
            if (t.bold) face = Typeface.create(face, Typeface.BOLD);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
            paint.setTypeface(face); paint.setTextSize(t.size); paint.setColor(t.color);
            paint.setTextAlign("left".equals(t.align) ? Paint.Align.LEFT : "right".equals(t.align) ? Paint.Align.RIGHT : Paint.Align.CENTER);
            Paint.FontMetrics m = paint.getFontMetrics();
            // The page measured the glyph run's line box; centre the native content area in it, as CSS does.
            float baseline = t.top + (t.height - (m.descent - m.ascent)) / 2f - m.ascent;
            canvas.drawText(format(t.kind, now), t.anchorX, baseline, paint);
        }
        if (spec.battery != null) {
            Intent status = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int level = status == null ? -1 : status.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = status == null ? -1 : status.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            int percent = level >= 0 && scale > 0 ? Math.round(level * 100f / scale) : 100;
            Paint fill = new Paint(); fill.setColor(spec.battery.color);
            // Chrome snaps box backgrounds to whole device pixels; do the same so the fill edge matches.
            float left = Math.round(spec.battery.x), top = Math.round(spec.battery.y);
            canvas.drawRect(left, top, Math.round(spec.battery.x + batteryFill(spec.battery, percent)),
                    Math.round(spec.battery.y + spec.battery.height), fill);
        }
        return true;
    }

    /** Off the main thread. Atomic: the image is renamed into place before the meta that admits it. */
    public static boolean save(Context context, Bitmap bitmap, String signature, Spec spec) {
        File folder = dir(context);
        File image = new File(folder, IMAGE), meta = new File(folder, META);
        File imageTmp = new File(folder, IMAGE + ".tmp"), metaTmp = new File(folder, META + ".tmp");
        //noinspection ResultOfMethodCallIgnored
        meta.delete(); // a half-written pair is never admitted
        try (FileOutputStream out = new FileOutputStream(imageTmp)) {
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) return false;
            out.getFD().sync();
        } catch (IOException failed) { imageTmp.delete(); return false; }
        String body = signature + "\n" + new Gson().toJson(spec.toJson());
        try (FileOutputStream out = new FileOutputStream(metaTmp)) {
            out.write(body.getBytes(StandardCharsets.UTF_8)); out.getFD().sync();
        } catch (IOException failed) { imageTmp.delete(); metaTmp.delete(); return false; }
        if (!imageTmp.renameTo(image)) { imageTmp.delete(); metaTmp.delete(); return false; }
        if (!metaTmp.renameTo(meta)) { metaTmp.delete(); return false; }
        return true;
    }

    public static boolean clear(Context context) {
        File folder = dir(context);
        boolean cleared = true;
        for (String name : new String[]{META, IMAGE, META + ".tmp", IMAGE + ".tmp"}) {
            File file = new File(folder, name);
            if (file.exists() && !file.delete()) cleared = false;
        }
        return cleared;
    }

    /** Test seam for the calendar-independent format check. */
    static Date at(int year, int month, int day, int hour, int minute) {
        Calendar c = Calendar.getInstance(); c.clear(); c.set(year, month, day, hour, minute); return c.getTime();
    }
}
