package win.maxcheese3.framekiosk;

import android.content.Context;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

final class SlideshowCache {

    private static final String TAG = "FrameKioskCache";
    private static final long SYNC_INTERVAL_SECONDS = 60;
    private static final int CONNECT_TIMEOUT_MS = 5000;
    private static final int READ_TIMEOUT_MS = 15000;

    private final File dir;
    private final File imagesDir;
    private final File pageFile;
    private final File listFile;
    private final File baseFile;
    private final Object lock = new Object();

    private ScheduledExecutorService executor;
    private volatile String pageUrl;
    private volatile String origin;
    private volatile String pagePath;
    private volatile boolean ready;
    private volatile boolean stopped;
    private int generation;

    SlideshowCache(Context context) {
        dir = new File(context.getApplicationContext().getFilesDir(), "slideshow-cache");
        imagesDir = new File(dir, "images");
        pageFile = new File(dir, "slideshow.html");
        listFile = new File(dir, "slideshow.json");
        baseFile = new File(dir, "base.txt");
        dir.mkdirs();
        imagesDir.mkdirs();
    }

    void updatePageUrl(String url) {
        String normalized = MainActivity.normalizeUrl(url);
        Uri uri = Uri.parse(normalized);
        String newOrigin = originOf(uri);
        String path = uri.getPath();
        if (path == null || path.isEmpty()) path = "/";
        if (newOrigin == null) return;
        String newBase = newOrigin + path + "#2";

        synchronized (lock) {
            String diskBase = readBase();
            boolean cleared = false;
            if (!newBase.equals(diskBase)) {
                generation += 1;
                clearChildren(dir);
                try {
                    writeFile(baseFile, newBase.getBytes(StandardCharsets.UTF_8));
                } catch (IOException e) {
                    Log.w(TAG, "could not write cache base: " + e.getMessage());
                }
                ready = false;
                cleared = true;
            }

            pageUrl = normalized;
            origin = newOrigin;
            pagePath = path;
            ready = pageFile.isFile() && listFile.isFile();

            if (cleared && executor != null) {
                executor.shutdownNow();
                executor = null;
            }
            startLocked();
        }
    }

    void stop() {
        synchronized (lock) {
            stopped = true;
            if (executor != null) {
                executor.shutdownNow();
                executor = null;
            }
        }
    }

    WebResourceResponse intercept(WebResourceRequest request) {
        if (request == null || !"GET".equalsIgnoreCase(request.getMethod())) return null;
        Uri uri = request.getUrl();
        if (uri == null) return null;

        String currentOrigin = origin;
        String currentPath = pagePath;
        if (!ready || currentOrigin == null || currentPath == null) return null;
        if (!currentOrigin.equals(originOf(uri))) return null;

        String path = uri.getPath();
        if (path == null) return null;

        if (path.equals(currentPath)) {
            WebResourceResponse response = response(pageFile, "text/html", "UTF-8", "no-store");
            if (response != null) Log.i(TAG, "cache hit: page");
            return response;
        }
        if (path.equals("/api/slideshow")) {
            WebResourceResponse response = response(listFile, "application/json", "UTF-8", "no-store");
            if (response != null) Log.i(TAG, "cache hit: list");
            return response;
        }
        if (path.startsWith("/files/") || path.startsWith("/frame/")) {
            String name = uri.getLastPathSegment();
            if (name == null || !safeName(name)) return null;
            String mime = mimeFor(name);
            if (mime == null) return null;
            File file = new File(imagesDir, name);
            if (!file.isFile()) return null;
            return response(file, mime, null, "public, max-age=31536000, immutable");
        }
        return null;
    }

    private void startLocked() {
        if (executor != null) return;
        stopped = false;
        executor = Executors.newSingleThreadScheduledExecutor();
        executor.scheduleWithFixedDelay(new Runnable() {
            @Override
            public void run() {
                if (!stopped) sync();
            }
        }, 0, SYNC_INTERVAL_SECONDS, TimeUnit.SECONDS);
    }

    private void sync() {
        String localOrigin;
        String localPage;
        int gen;
        synchronized (lock) {
            if (stopped) return;
            localOrigin = origin;
            localPage = pageUrl;
            gen = generation;
            if (localOrigin == null || localPage == null) return;
            imagesDir.mkdirs();
        }

        try {
            byte[] listBytes = fetch(localOrigin + "/api/slideshow");
            JSONObject root = new JSONObject(new String(listBytes, StandardCharsets.UTF_8));
            JSONArray photos = root.optJSONArray("photos");
            if (photos == null) throw new IOException("slideshow list has no photos array");

            Set<String> names = new HashSet<>();
            int added = 0;
            for (int i = 0; i < photos.length(); i++) {
                JSONObject photo = photos.optJSONObject(i);
                if (photo == null) continue;
                String raw = photo.optString("frameUrl", "");
                if (raw.isEmpty()) raw = photo.optString("url", "");
                if (raw.isEmpty()) continue;
                String absolute = absoluteUrl(localOrigin, raw);
                String name = Uri.parse(absolute).getLastPathSegment();
                if (!safeName(name)) throw new IOException("unexpected image name");
                names.add(name);
                File target = new File(imagesDir, name);
                if (!target.isFile() || target.length() == 0) {
                    writeFile(target, fetch(absolute));
                    added += 1;
                }
            }

            byte[] pageBytes = fetch(localPage);

            synchronized (lock) {
                if (stopped || gen != generation) return;
                writeFile(pageFile, pageBytes);
                writeFile(listFile, listBytes);
                ready = true;
                int removed = prune(names);
                Log.i(TAG, "sync ok: " + names.size() + " photos, " + added + " new, " + removed + " removed");
            }
        } catch (Exception e) {
            Log.w(TAG, "sync failed: " + e.getMessage());
        }
    }

    private static String absoluteUrl(String origin, String raw) {
        if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
        if (!raw.startsWith("/")) raw = "/" + raw;
        return origin + raw;
    }

    private static String originOf(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) return null;
        int port = uri.getPort();
        return scheme.toLowerCase() + "://" + host.toLowerCase() + (port >= 0 ? ":" + port : "");
    }

    private static boolean safeName(String name) {
        if (name == null || name.contains("..")) return false;
        return name.matches("[A-Za-z0-9_-][A-Za-z0-9._-]*");
    }

    private static String mimeFor(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        return null;
    }

    private static WebResourceResponse response(File file, String mime, String encoding, String cacheControl) {
        if (!file.isFile()) return null;
        try {
            Map<String, String> headers = new HashMap<>();
            if (cacheControl != null) headers.put("Cache-Control", cacheControl);
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, new FileInputStream(file));
        } catch (IOException e) {
            return null;
        }
    }

    private static byte[] fetch(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setUseCaches(false);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "FrameKiosk/1.2");
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("HTTP " + status + " for " + address);
            try (InputStream input = connection.getInputStream()) {
                return readAll(input);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int read;
        while ((read = input.read(buffer)) != -1) {
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    private String readBase() {
        if (!baseFile.isFile()) return null;
        try (InputStream input = new FileInputStream(baseFile)) {
            return new String(readAll(input), StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            return null;
        }
    }

    private static void writeFile(File target, byte[] data) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
            throw new IOException("could not create cache directory");
        }
        File tmp = new File(parent, target.getName() + "." + System.nanoTime() + ".tmp");
        try (FileOutputStream output = new FileOutputStream(tmp)) {
            output.write(data);
            output.getFD().sync();
        }
        if (!tmp.renameTo(target)) {
            if (target.exists() && !target.delete()) throw new IOException("could not replace cache file");
            if (!tmp.renameTo(target)) throw new IOException("could not move cache file");
        }
    }

    private int prune(Set<String> names) {
        int removed = 0;
        File[] children = imagesDir.listFiles();
        if (children == null) return 0;
        for (File child : children) {
            if (!child.isFile() || !names.contains(child.getName())) {
                if (child.delete()) removed += 1;
            }
        }
        return removed;
    }

    private static void clearChildren(File file) {
        File[] children = file.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) {
                clearChildren(child);
                child.delete();
            } else {
                child.delete();
            }
        }
    }
}
