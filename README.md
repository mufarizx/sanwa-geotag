# Sanwa GeoTag

Kamera yang menempelkan logo, alamat, koordinat, waktu, dan peta lokasi pada foto. Tanpa login. Foto tidak diunggah ke mana pun.

## Memasang di Android

1. Unduh [`rilis/sanwa-geotag-1.0.apk`](rilis/sanwa-geotag-1.0.apk) ke ponsel (Android 8.0 ke atas).
2. Buka berkasnya, lalu izinkan pemasangan dari sumber ini bila diminta.
3. Buka aplikasi dan izinkan kamera serta lokasi. Foto tersimpan di Galeri, album "Sanwa GeoTag".

Berkas .apk tidak bisa dipasang di iPhone. Untuk iPhone, unggah isi folder `web/` ke hosting https, lalu buka alamatnya di Safari.

## Isi repository

- `web/`: tampilan dan logika aplikasi. Dipakai langsung oleh .apk dan oleh versi web.
- `web/config.js`: penyedia alamat dan peta, serta awalan nama berkas foto.
- `web/logo.png`: logo pada foto.
- `android/`: pembungkus Android (kamera, izin lokasi, Galeri, bagikan).
- `rilis/`: berkas .apk siap pasang.

## Membangun .apk

Perlu JDK 17 atau lebih baru, Android SDK 36, dan Gradle 8.14.

```
cd android
gradle assembleRelease
```

Untuk menandatangani, taruh `keystore.properties` dan `sanwa-geotag.jks` di folder `android/`. Keduanya sengaja tidak ada di repository. Pembaruan harus memakai kunci yang sama, kalau tidak ponsel akan menolaknya. Naikkan juga `versionCode` di `android/app/build.gradle` setiap kali merilis.

## Batasan

- Alamat dan peta berasal dari OpenStreetMap. Layanan alamatnya dibatasi 1 permintaan per detik untuk seluruh pemakai, dan aksesnya bisa dicabut sewaktu-waktu. Baca aturan [alamat](https://operations.osmfoundation.org/policies/nominatim/) dan [peta](https://operations.osmfoundation.org/policies/tiles/).
- Waktu dan lokasi mengikuti ponsel. Aplikasi ini tidak mendeteksi GPS palsu.
- Tanpa internet, foto tetap memuat koordinat dan waktu, tetapi tanpa alamat dan peta.
- Di iOS 26 ada [laporan](https://developer.apple.com/forums/thread/801146) kamera terputar bila versi web dibuka dari Layar Utama. Bila terjadi, buka lewat Safari atau tekan "Kamera ponsel".
