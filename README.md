# Sanwa GeoTag

Kamera yang menempelkan logo, alamat, koordinat, waktu, dan peta lokasi pada foto. Tanpa login. Foto tidak diunggah ke mana pun.

## Memasang di Android

1. Unduh berkas .apk dari [halaman Releases](https://github.com/mufarizx/sanwa-geotag/releases/latest) ke ponsel (Android 8.0 ke atas).
2. Buka berkasnya, lalu izinkan pemasangan dari sumber ini bila diminta.
3. Buka aplikasi, tekan Izinkan lokasi (pilih "Akurat" atau Precise) dan Izinkan kamera. Setelah keduanya diizinkan, aplikasi langsung membuka kamera. Setiap foto langsung tersimpan di Galeri, album "Sanwa GeoTag".

Berkas .apk tidak bisa dipasang di iPhone. Untuk iPhone, unggah isi folder `web/` ke hosting https, lalu buka alamatnya di Safari. Safari tidak bisa menyimpan ke galeri sendiri: ketuk foto di kiri bawah, lalu Simpan foto.

## Citra satelit

Kotak peta di foto memakai citra satelit Esri bila kuncinya terisi. Tanpa kunci, atau bila Esri gagal dihubungi, dipakai peta jalan OpenStreetMap.

1. Di [location.arcgis.com](https://location.arcgis.com/), buka My portal > Content > My content > New item > Developer credentials > API key credentials.
2. Pilih Public application dan No item access. Pada Privileges, centang hanya Basemap styles service dan Static basemap tiles.
3. Isi tanggal kedaluwarsa, paling lama satu tahun. Kosongkan Referrers, karena aplikasi Android tidak mengirimnya.
4. Tempel kuncinya di `web/kunci.js`, lalu bangun ulang .apk.

Setelah kunci kedaluwarsa, foto kembali memakai peta jalan sampai .apk dengan kunci baru dipasang.

Esri [membolehkan](https://doc.esri.com/en/arcgis-online/latest/reference/static-maps.html) cuplikan peta untuk keperluan internal perusahaan asalkan atribusinya tetap tampil. Kunci ini ada di repository dan di dalam .apk, jadi jaga agar repository tetap privat.

## Isi repository

- `web/`: tampilan dan logika aplikasi. Dipakai langsung oleh .apk dan oleh versi web.
- `web/kunci.js`: kunci API Esri.
- `web/config.js`: penyedia alamat dan peta, serta awalan nama berkas foto.
- `web/logo.png`: logo pada foto.
- `rilis/`: berkas .apk siap pasang dan catatannya (`catatan-<versi>.md`). Versi baru di folder ini otomatis terbit di halaman Releases.
- `android/`: pembungkus Android (kamera, izin, lokasi, Galeri).

## Membangun .apk

Perlu JDK 17 atau lebih baru, Android SDK 36, dan Gradle 8.14.

```
cd android
gradle assembleRelease
```

Untuk menandatangani, taruh `keystore.properties` dan `sanwa-geotag.jks` di folder `android/`. Keduanya sengaja tidak ada di repository. Pembaruan harus memakai kunci yang sama, kalau tidak ponsel akan menolaknya. Naikkan juga `versionCode` di `android/app/build.gradle` setiap kali merilis.

## Batasan

- Alamat dan peta jalan berasal dari OpenStreetMap. Alamat Google tersedia lewat `appAddressSource` di `web/config.js`, tetapi peta lalu tidak ditampilkan. Layanan alamatnya dibatasi 1 permintaan per detik untuk seluruh pemakai, dan aksesnya bisa dicabut sewaktu-waktu. Baca aturan [alamat](https://operations.osmfoundation.org/policies/nominatim/) dan [peta](https://operations.osmfoundation.org/policies/tiles/).
- Titik lokasi di .apk berasal dari layanan lokasi Google di ponsel. Foto diproses di belakang layar. Bila GPS baru menyala, foto menunggu akurasi 20 m paling lama 8 detik; bila belum tercapai, akurasinya ditulis di foto.
- Alamat dari Google tidak boleh dipasang bersama peta selain Google ([aturan](https://cloud.google.com/maps-platform/terms/maps-service-terms)).
- Arah kamera di peta mengikuti kompas ponsel dan bisa meleset di dekat logam. Foto lewat tombol "Kamera ponsel", yang muncul bila kamera gagal dibuka, tidak memuat arah.
- Waktu dan lokasi mengikuti ponsel. Aplikasi ini tidak mendeteksi GPS palsu.
- Tanpa internet, foto tetap memuat koordinat dan waktu, tetapi tanpa alamat dan peta.
- Di iOS 26 ada [laporan](https://developer.apple.com/forums/thread/801146) kamera terputar bila versi web dibuka dari Layar Utama. Bila terjadi, buka lewat Safari.
