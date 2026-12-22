# Sanwa GeoTag

Kamera yang menempelkan logo, alamat, koordinat, dan waktu pada foto. Versi web juga menampilkan peta lokasi. Tanpa login. Foto tidak diunggah ke mana pun.

## Memasang di Android

1. Unduh [`rilis/sanwa-geotag-1.3.apk`](rilis/sanwa-geotag-1.3.apk) ke ponsel (Android 8.0 ke atas).
2. Buka berkasnya, lalu izinkan pemasangan dari sumber ini bila diminta.
3. Buka aplikasi, izinkan kamera serta lokasi, dan pilih lokasi "Akurat" (Precise). Setiap foto langsung tersimpan di Galeri, album "Sanwa GeoTag".

Berkas .apk tidak bisa dipasang di iPhone. Untuk iPhone, unggah isi folder `web/` ke hosting https, lalu buka alamatnya di Safari.

## Mengaktifkan citra satelit

Peta tampil di versi web, dan di .apk hanya bila `appAddressSource` di `web/config.js` diisi `osm`. Selama kunci belum diisi, petanya peta jalan OpenStreetMap. Untuk citra satelit Esri:

1. Buat akun [ArcGIS Location Platform](https://location.arcgis.com/) dan buat kunci API dengan izin basemap.
2. Isi `satelliteKey` di `web/config.js`.
3. Bangun ulang .apk dan pasang versi barunya.

Esri [membolehkan](https://doc.esri.com/en/arcgis-online/latest/reference/static-maps.html) cuplikan peta untuk keperluan internal perusahaan asalkan atribusinya tetap tampil. Kunci ini ikut di dalam .apk, jadi jaga agar repository tetap privat.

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

- Alamat di .apk berasal dari Google lewat Android. Bila gagal, dipakai alamat OpenStreetMap. Sumbernya ditulis di foto.
- Alamat dan peta di versi web berasal dari OpenStreetMap. Layanan alamatnya dibatasi 1 permintaan per detik untuk seluruh pemakai, dan aksesnya bisa dicabut sewaktu-waktu. Baca aturan [alamat](https://operations.osmfoundation.org/policies/nominatim/) dan [peta](https://operations.osmfoundation.org/policies/tiles/).
- Titik lokasi di .apk berasal dari layanan lokasi Google di ponsel. Foto menunggu akurasi 20 m paling lama 8 detik; bila belum tercapai, akurasinya ditulis di foto.
- Alamat dari Google tidak boleh dipasang bersama peta selain Google ([aturan](https://cloud.google.com/maps-platform/terms/maps-service-terms)).
- Arah kamera di peta mengikuti kompas ponsel dan bisa meleset di dekat logam. Foto lewat tombol "Kamera ponsel" tidak memuat arah.
- Waktu dan lokasi mengikuti ponsel. Aplikasi ini tidak mendeteksi GPS palsu.
- Tanpa internet, foto tetap memuat koordinat dan waktu, tetapi tanpa alamat dan peta.
- Di iOS 26 ada [laporan](https://developer.apple.com/forums/thread/801146) kamera terputar bila versi web dibuka dari Layar Utama. Bila terjadi, buka lewat Safari atau tekan "Kamera ponsel".
