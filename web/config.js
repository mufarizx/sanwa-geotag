// Pengaturan yang boleh diubah tanpa menyentuh kode lain.
window.GEOTAG_CONFIG = {
  // Dipakai pada nama file foto.
  filePrefix: 'SanwaGeoTag',

  // Ganti berkas logo.png dengan logo perusahaan (PNG, latar transparan lebih baik).
  logo: 'logo.png',

  // Sumber alamat di .apk: 'google' (lewat Android, tanpa kunci) atau 'osm'.
  // Dengan 'google' peta tidak ditampilkan, karena Google melarang alamatnya dipasang bersama peta lain:
  // https://cloud.google.com/maps-platform/terms/maps-service-terms (bagian Android Geocoder)
  // Versi web selalu memakai OpenStreetMap dengan peta.
  appAddressSource: 'osm',

  // Layanan alamat (OpenStreetMap Nominatim). Batasnya 1 permintaan per detik
  // untuk SELURUH pemakai aplikasi. Aturan: https://operations.osmfoundation.org/policies/nominatim/
  // Isi false untuk mematikan pencarian alamat.
  addressUrl: 'https://nominatim.openstreetmap.org/reverse',

  // Citra satelit Esri World Imagery. Perlu kunci API dari akun ArcGIS Location Platform.
  // Selama kunci kosong, foto memakai peta jalan OpenStreetMap di bawah.
  // Aturan pemakaian citra di foto: https://doc.esri.com/en/arcgis-online/latest/reference/static-maps.html
  // Kunci diisi di web/kunci.js.
  satelliteKey: ((window.GEOTAG_KEYS || {}).satellite || '').trim(),
  satelliteUrl: 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false&token={key}',
  satelliteCredit: 'Powered by Esri | Esri, Vantor, Earthstar Geographics, GIS User Community',

  // Peta jalan. Aturan: https://operations.osmfoundation.org/policies/tiles/
  // Isi false untuk mematikan cuplikan peta.
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapZoom: 18,
  mapCredit: '© OpenStreetMap contributors'
};
