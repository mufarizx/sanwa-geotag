package com.sanwa.geotag;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.IntentSender;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.util.Size;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Menampilkan halaman dari folder web/ dan memberinya kamera, lokasi, dan Galeri. */
public class MainActivity extends Activity {
    private static final String TAG = "SanwaGeoTag";
    // Domain yang disediakan Google khusus untuk aset lokal, supaya halaman dianggap https.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ALBUM = "Sanwa GeoTag";
    private static final int REQUEST_PERMISSIONS = 1;
    private static final int REQUEST_PHOTO = 2;
    private static final int REQUEST_SETTINGS = 3;

    private WebView web;
    private final ArrayDeque<Ask> asks = new ArrayDeque<>();
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private volatile Uri lastPhoto;
    private final Set<String> blocked = ConcurrentHashMap.newKeySet();
    private ValueCallback<Uri[]> photoCallback;
    private File photoFile;
    private SensorManager sensors;
    private volatile float heading = -1;
    private FusedLocationProviderClient fused;
    private boolean wantsLocation;
    private boolean receivingLocation;
    private boolean askedSettings;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        fused = LocationServices.getFusedLocationProviderClient(this);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.background));
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setTextZoom(100);
        // OpenStreetMap mewajibkan aplikasi mengenalkan diri dengan namanya sendiri.
        settings.setUserAgentString(TAG + "/" + BuildConfig.VERSION_NAME + " (Android)");
        web.addJavascriptInterface(new Bridge(), "GeotagAndroid");
        web.setWebViewClient(new LocalPages());
        web.setWebChromeClient(new Permissions());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        sensors = getSystemService(SensorManager.class);
        Sensor rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotation != null) sensors.registerListener(compass, rotation, SensorManager.SENSOR_DELAY_UI);
        if (wantsLocation && has(Manifest.permission.ACCESS_FINE_LOCATION)) receiveLocation();
        // Izin bisa berubah selama aplikasi ditinggal, misalnya dari Pengaturan.
        sendPermissions(null);
    }

    @Override
    protected void onPause() {
        sensors.unregisterListener(compass);
        heading = -1;
        if (receivingLocation) fused.removeLocationUpdates(locations);
        receivingLocation = false;
        super.onPause();
    }

    /** Arah kamera belakang dari utara, dalam derajat. */
    private final SensorEventListener compass = new SensorEventListener() {
        private final float[] r = new float[9];

        @Override
        public void onSensorChanged(SensorEvent event) {
            SensorManager.getRotationMatrixFromVector(r, event.values);
            double east = -r[2], north = -r[5];
            if (Math.hypot(east, north) < 0.3) { // ponsel rebah: pakai arah sisi atasnya
                east = r[1];
                north = r[4];
            }
            heading = (float) ((Math.toDegrees(Math.atan2(east, north)) + 360) % 360);
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) { }
    };

    @Override
    protected void onDestroy() {
        files.shutdown();
        web.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.geotagBack && window.geotagBack())", handled -> {
            // Foto yang masih diproses tetap diselesaikan di latar belakang.
            if ("true".equals(handled)) moveTaskToBack(true);
            else finish();
        });
    }

    // ---------- halaman lokal ----------

    private class LocalPages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath() == null ? "" : url.getPath().substring(1);
            try {
                return new WebResourceResponse(mimeType(path), "utf-8", getAssets().open(path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        // Halaman ini punya akses ke Galeri, jadi alamat lain tidak boleh dibuka di dalamnya.
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !HOST.equals(request.getUrl().getHost());
        }

        // Android bisa menghentikan proses halaman saat memori habis. Tanpa ini seluruh aplikasi ikut tertutup.
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e(TAG, "Proses halaman berhenti, crash=" + detail.didCrash());
            if (view == web) recreate();
            return true;
        }
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    // ---------- izin, kamera, lokasi ----------

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasLocation() {
        return has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    private static final String[] LOCATION = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
    // Sampai Android 9 menulis ke Galeri perlu izin tersendiri, diminta bersama kamera.
    private static final String[] CAMERA = Build.VERSION.SDK_INT < 29
            ? new String[]{Manifest.permission.CAMERA, Manifest.permission.WRITE_EXTERNAL_STORAGE}
            : new String[]{Manifest.permission.CAMERA};

    private static class Ask {
        final String[] permissions;
        final Runnable next;

        Ask(String[] permissions, Runnable next) {
            this.permissions = permissions;
            this.next = next;
        }
    }

    /** Meminta izin yang belum ada, lalu menjalankan next. Android hanya menerima satu permintaan pada satu waktu. */
    private void withPermissions(String[] permissions, Runnable next) {
        asks.add(new Ask(permissions, next));
        if (asks.size() == 1) nextAsk();
    }

    private void nextAsk() {
        while (!asks.isEmpty()) {
            for (String p : asks.peek().permissions) {
                if (has(p)) continue;
                requestPermissions(asks.peek().permissions, REQUEST_PERMISSIONS);
                return;
            }
            asks.poll().next.run();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != REQUEST_PERMISSIONS || asks.isEmpty()) return;
        asks.poll().next.run();
        nextAsk();
    }

    /** asked: izin yang baru saja dijawab. Bila tetap ditolak dan Android tidak mau bertanya lagi, statusnya blocked. */
    private JSONObject permissions(String asked) {
        String location = has(Manifest.permission.ACCESS_FINE_LOCATION) ? "granted"
                : isBlocked(asked, Manifest.permission.ACCESS_FINE_LOCATION) ? "blocked"
                : hasLocation() ? "approximate" : "ask";
        String camera = has(Manifest.permission.CAMERA) ? "granted"
                : isBlocked(asked, Manifest.permission.CAMERA) ? "blocked" : "ask";
        try {
            return new JSONObject().put("location", location).put("camera", camera);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private boolean isBlocked(String asked, String permission) {
        if (permission.equals(asked)) {
            if (shouldShowRequestPermissionRationale(permission)) blocked.remove(permission);
            else blocked.add(permission);
        }
        return blocked.contains(permission);
    }

    private void sendPermissions(String asked) {
        web.evaluateJavascript("window.geotagPermissions && window.geotagPermissions(" + permissions(asked) + ")", null);
    }

    // ---------- lokasi ----------

    // Layanan lokasi Google, sumber titik yang sama dengan yang dipakai Google Maps di ponsel ini.
    private final LocationRequest locationRequest = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000)
            .setMinUpdateIntervalMillis(500)
            .setWaitForAccurateLocation(true)
            .build();

    private final LocationCallback locations = new LocationCallback() {
        @Override
        public void onLocationResult(LocationResult result) {
            Location l = result.getLastLocation();
            if (l == null || !l.hasAccuracy()) return;
            long age = (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000;
            web.evaluateJavascript(String.format(Locale.US, "window.geotagLocation(%.7f,%.7f,%.1f,%d)",
                    l.getLatitude(), l.getLongitude(), l.getAccuracy(), Math.max(0, age)), null);
        }
    };

    private void startLocation() {
        withPermissions(LOCATION, () -> {
            if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                // Lokasi perkiraan bisa meleset beberapa kilometer, jadi tidak dipakai.
                locationFailed(hasLocation() ? "approximate" : "denied");
                return;
            }
            wantsLocation = true;
            receiveLocation();
            askForAccurateSettings();
        });
    }

    @SuppressWarnings("MissingPermission") // pemanggil sudah memeriksa izin
    private void receiveLocation() {
        if (receivingLocation) return;
        receivingLocation = true;
        fused.requestLocationUpdates(locationRequest, locations, Looper.getMainLooper()).addOnFailureListener(this, e -> {
            Log.e(TAG, "Layanan lokasi Google gagal", e);
            receivingLocation = false;
            wantsLocation = false;
            locationFailed("unavailable");
        });
    }

    /** Menawarkan dialog Android untuk menyalakan lokasi dan "Akurasi Lokasi" bila mati. Sekali saja per pembukaan aplikasi. */
    private void askForAccurateSettings() {
        if (askedSettings) return;
        askedSettings = true;
        LocationSettingsRequest settings = new LocationSettingsRequest.Builder().addLocationRequest(locationRequest).setAlwaysShow(true).build();
        LocationServices.getSettingsClient(this).checkLocationSettings(settings).addOnFailureListener(this, e -> {
            if (!(e instanceof ResolvableApiException)) return;
            try {
                ((ResolvableApiException) e).startResolutionForResult(this, REQUEST_SETTINGS);
            } catch (IntentSender.SendIntentException ignored) {
                Log.w(TAG, "Dialog pengaturan lokasi tidak bisa dibuka");
            }
        });
    }

    @SuppressWarnings("deprecation") // versi tanpa listener hanya dipakai sebelum Android 13
    private void findAddress(int id, double lat, double lon) {
        if (!Geocoder.isPresent()) {
            sendAddress(id, null);
            return;
        }
        Geocoder geocoder = new Geocoder(this, new Locale("id", "ID"));
        if (Build.VERSION.SDK_INT >= 33) {
            geocoder.getFromLocation(lat, lon, 1, new Geocoder.GeocodeListener() {
                @Override
                public void onGeocode(List<Address> found) {
                    sendAddress(id, found);
                }

                @Override
                public void onError(String message) {
                    Log.w(TAG, "Alamat Google gagal: " + message);
                    sendAddress(id, null);
                }
            });
            return;
        }
        new Thread(() -> {
            List<Address> found = null;
            try {
                found = geocoder.getFromLocation(lat, lon, 1);
            } catch (IOException e) {
                Log.w(TAG, "Alamat Google gagal", e);
            }
            sendAddress(id, found);
        }).start();
    }

    private void sendAddress(int id, List<Address> found) {
        String json = "null";
        if (found != null && !found.isEmpty()) {
            Address a = found.get(0);
            try {
                json = new JSONObject()
                        .put("line", a.getAddressLine(0))
                        .put("locality", a.getLocality())
                        .put("subAdminArea", a.getSubAdminArea())
                        .put("adminArea", a.getAdminArea())
                        .put("country", a.getCountryName())
                        .put("countryCode", a.getCountryCode())
                        .toString();
            } catch (JSONException e) {
                Log.e(TAG, "Alamat tidak bisa dibaca", e);
            }
        }
        String script = "window.geotagAddress(" + id + "," + json + ")";
        runOnUiThread(() -> web.evaluateJavascript(script, null));
    }

    private void locationFailed(String reason) {
        web.evaluateJavascript("window.geotagLocationFailed('" + reason + "')", null);
    }

    private class Permissions extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean cameraOnly = request.getResources().length == 1
                    && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0]);
            if (!cameraOnly || !HOST.equals(request.getOrigin().getHost())) {
                request.deny();
                return;
            }
            withPermissions(CAMERA, () -> {
                if (has(Manifest.permission.CAMERA)) request.grant(request.getResources());
                else request.deny();
            });
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            withPermissions(LOCATION, () -> callback.invoke(origin, hasLocation(), false));
        }

        // Tombol "Kamera ponsel": membuka aplikasi kamera bawaan, bukan galeri.
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (photoCallback != null) photoCallback.onReceiveValue(null);
            photoCallback = callback;
            withPermissions(CAMERA, MainActivity.this::openPhoneCamera);
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private void openPhoneCamera() {
        try {
            File dir = new File(getCacheDir(), "kamera");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            photoFile = new File(dir, System.currentTimeMillis() + ".jpg");
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".files", photoFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, REQUEST_PHOTO);
        } catch (ActivityNotFoundException | SecurityException e) {
            Log.e(TAG, "Kamera bawaan tidak bisa dibuka", e);
            finishPhoto(null);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != REQUEST_PHOTO) return;
        boolean taken = result == RESULT_OK && photoFile != null && photoFile.length() > 0;
        finishPhoto(taken ? new Uri[]{FileProvider.getUriForFile(this, getPackageName() + ".files", photoFile)} : null);
    }

    private void finishPhoto(Uri[] uris) {
        if (photoCallback != null) photoCallback.onReceiveValue(uris);
        photoCallback = null;
    }

    // ---------- Galeri ----------

    private class Bridge {
        /** {"location": "ask|granted|approximate|blocked", "camera": "ask|granted|blocked"} */
        @JavascriptInterface
        public String permissions() {
            return MainActivity.this.permissions(null).toString();
        }

        /** Jawabannya dikirim ke window.geotagPermissions. */
        @JavascriptInterface
        public void requestLocation() {
            runOnUiThread(() -> withPermissions(LOCATION, () -> sendPermissions(Manifest.permission.ACCESS_FINE_LOCATION)));
        }

        @JavascriptInterface
        public void requestCamera() {
            runOnUiThread(() -> withPermissions(CAMERA, () -> sendPermissions(Manifest.permission.CAMERA)));
        }

        @JavascriptInterface
        public void openSettings() {
            runOnUiThread(() -> {
                blocked.clear();
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
            });
        }

        /** false bila ponsel tidak punya layanan Google; halaman lalu memakai lokasi dari WebView. */
        @JavascriptInterface
        public boolean startLocation() {
            if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(MainActivity.this) != ConnectionResult.SUCCESS) return false;
            runOnUiThread(MainActivity.this::startLocation);
            return true;
        }

        /** Hasilnya dikirim ke window.geotagAddress. */
        @JavascriptInterface
        public void findAddress(int id, double lat, double lon) {
            MainActivity.this.findAddress(id, lat, lon);
        }

        /** -1 bila ponsel tidak punya kompas. */
        @JavascriptInterface
        public float heading() {
            return heading;
        }

        /** Menulis foto di latar belakang. Hasilnya dikirim ke window.geotagSaved. */
        @JavascriptInterface
        public void saveImage(String base64, String name) {
            files.execute(() -> {
                boolean ok = false;
                try {
                    lastPhoto = saveToGallery(Base64.decode(base64, Base64.DEFAULT), new File(name).getName());
                    ok = true;
                } catch (IOException | RuntimeException e) {
                    Log.e(TAG, "Foto gagal disimpan", e);
                }
                send("window.geotagSaved(" + JSONObject.quote(name) + "," + ok + ")");
            });
        }

        /** Gambar kecil foto terbaru dikirim ke window.geotagLastPhoto, kosong bila tidak ada. */
        @JavascriptInterface
        public void loadLastPhoto() {
            files.execute(() -> {
                String image = "";
                try {
                    lastPhoto = findLastPhoto();
                    if (lastPhoto != null) image = "data:image/jpeg;base64," + thumbnail(lastPhoto);
                } catch (IOException | RuntimeException e) {
                    Log.w(TAG, "Foto terakhir tidak bisa dibaca", e);
                }
                send("window.geotagLastPhoto('" + image + "')");
            });
        }

        /** Membuka foto terakhir di aplikasi Galeri. */
        @JavascriptInterface
        public boolean openLastPhoto() {
            Uri photo = lastPhoto;
            if (photo == null) return false;
            Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(photo, "image/jpeg")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            for (GalleryApps.Viewer app : galleryApps(view))
                if (open(new Intent(view).setClassName(app.packageName, app.activity))) return true;
            return open(view);   // galeri tidak dikenali: Android yang menawarkan pilihan
        }
    }

    private boolean open(Intent intent) {
        try {
            startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            Log.w(TAG, "Tidak bisa dibuka: " + intent.getComponent(), e);
            return false;
        }
    }

    private List<GalleryApps.Viewer> galleryApps(Intent view) {
        PackageManager packages = getPackageManager();
        Set<String> galleries = new HashSet<>();
        Intent gallery = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_GALLERY);
        for (ResolveInfo r : packages.queryIntentActivities(gallery, 0)) galleries.add(r.activityInfo.packageName);
        List<GalleryApps.Viewer> viewers = new ArrayList<>();
        for (ResolveInfo r : packages.queryIntentActivities(view, PackageManager.MATCH_DEFAULT_ONLY)) {
            ActivityInfo a = r.activityInfo;
            boolean system = (a.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
            if (a.exported) viewers.add(new GalleryApps.Viewer(a.packageName, a.name, system));
        }
        return GalleryApps.inOrder(viewers, galleries);
    }

    private void send(String script) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript(script, null);
        });
    }

    /** Foto terbaru buatan aplikasi ini yang masih ada di Galeri. */
    @SuppressWarnings("deprecation")
    private Uri findLastPhoto() {
        String folder = Build.VERSION.SDK_INT >= 29 ? MediaStore.Images.Media.RELATIVE_PATH : MediaStore.Images.Media.DATA;
        try (Cursor c = getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                new String[]{MediaStore.Images.Media._ID}, folder + " LIKE ?", new String[]{"%/" + ALBUM + "/%"},
                MediaStore.Images.Media._ID + " DESC")) {
            if (c == null || !c.moveToFirst()) return null;
            return ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c.getLong(0));
        }
    }

    @SuppressWarnings("deprecation")
    private String thumbnail(Uri photo) throws IOException {
        Bitmap small = Build.VERSION.SDK_INT >= 29
                ? getContentResolver().loadThumbnail(photo, new Size(256, 256), null)
                : MediaStore.Images.Thumbnails.getThumbnail(getContentResolver(), ContentUris.parseId(photo),
                        MediaStore.Images.Thumbnails.MINI_KIND, null);
        if (small == null) throw new IOException("Gambar kecil kosong");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        small.compress(Bitmap.CompressFormat.JPEG, 80, out);
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    @SuppressWarnings("deprecation")
    private Uri saveToGallery(byte[] jpeg, String name) throws IOException {
        ContentResolver resolver = getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        if (Build.VERSION.SDK_INT >= 29) {
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + ALBUM);
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Album tidak bisa dibuat");
            values.put(MediaStore.Images.Media.DATA, new File(dir, name).getPath());
        }
        Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Galeri menolak foto");
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IOException("Galeri menolak foto");
            out.write(jpeg);
        } catch (IOException e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
        }
        return uri;
    }
}
