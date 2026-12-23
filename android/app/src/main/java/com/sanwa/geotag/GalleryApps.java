package com.sanwa.geotag;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;

/** Memilih aplikasi Galeri, supaya Android tidak menampilkan pilihan "Buka dengan". */
final class GalleryApps {
    // Galeri bawaan tiap merek. Google Photos di bawah, karena di banyak ponsel ia hanya pelengkap.
    private static final List<String> KNOWN = Arrays.asList(
            "com.miui.gallery",            // Xiaomi, Redmi, POCO
            "com.sec.android.gallery3d",   // Samsung
            "com.coloros.gallery3d",       // OPPO, realme
            "com.oneplus.gallery",
            "com.vivo.gallery",
            "com.gallery20",               // Infinix, Tecno, itel
            "com.huawei.photos",
            "com.hihonor.photos",
            "com.nothing.gallery",
            "com.android.gallery3d",
            "com.google.android.apps.photos",
            "com.miui.mediaviewer");       // penampil foto Xiaomi, bila Galerinya tidak menerima foto

    /** Aplikasi yang bisa membuka foto. */
    static final class Viewer {
        final String packageName;
        final String activity;
        final boolean system;

        Viewer(String packageName, String activity, boolean system) {
            this.packageName = packageName;
            this.activity = activity;
            this.system = system;
        }
    }

    private GalleryApps() { }

    /**
     * Urutan yang dicoba: galeri yang dikenal, lalu aplikasi bawaan lain yang mendaftarkan diri sebagai galeri.
     * Penyunting foto, pengelola berkas, dan sejenisnya tidak ikut.
     */
    static List<Viewer> inOrder(List<Viewer> viewers, Collection<String> galleries) {
        List<Viewer> order = new ArrayList<>();
        for (String known : KNOWN)
            for (Viewer v : viewers) if (v.packageName.equals(known)) order.add(v);
        for (Viewer v : viewers)
            if (v.system && galleries.contains(v.packageName) && !KNOWN.contains(v.packageName)) order.add(v);
        return order;
    }
}
