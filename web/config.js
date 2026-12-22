// Pengaturan yang boleh diubah tanpa menyentuh kode lain.
window.GEOTAG_CONFIG = {
  // Dipakai pada nama file foto.
  filePrefix: 'SanwaGeoTag',

  // Ganti berkas logo.png dengan logo perusahaan (PNG, latar transparan lebih baik).
  logo: 'logo.png',

  // Layanan alamat (OpenStreetMap Nominatim). Batasnya 1 permintaan per detik
  // untuk SELURUH pemakai aplikasi. Aturan: https://operations.osmfoundation.org/policies/nominatim/
  // Isi false untuk mematikan pencarian alamat.
  addressUrl: 'https://nominatim.openstreetmap.org/reverse',

  // Ubin peta. Aturan: https://operations.osmfoundation.org/policies/tiles/
  // Isi false untuk mematikan cuplikan peta.
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapZoom: 18,
  mapCredit: '© OpenStreetMap contributors'
};
