// Posisi GPS, alamat, dan cuplikan peta.
(function () {
  const cfg = window.GEOTAG_CONFIG, inApp = !!window.GeotagAndroid;
  // Aturan OpenStreetMap: situs web wajib mengirim Referer, aplikasi Android tidak boleh (dikenali lewat User-Agent).
  const REFERRER = inApp ? 'no-referrer' : 'strict-origin-when-cross-origin';
  const useGoogle = inApp && cfg.appAddressSource === 'google';
  const showMap = !useGoogle && !!(cfg.tileUrl || cfg.satelliteKey);
  const MOVED = 30;            // meter: di atas ini alamat dan peta di pratinjau dicari ulang
  const MOVED_PHOTO = 10;      // meter: batas yang lebih ketat saat foto diambil
  const GOOD_ACCURACY = 20;    // meter: foto menunggu sampai akurasi ini tercapai, paling lama WAIT_ACCURACY
  const WAIT_ACCURACY = 8000;
  const MIN_INTERVAL = 20000;  // jeda minimal pencarian otomatis, sesuai aturan OpenStreetMap
  const CACHE_KEY = 'geotag-alamat-3';

  const state = { position: null, place: null, placeNote: '', map: null, at: null, error: '' };
  let watchId = null, lastLookup = 0, running = null, onChange = () => {};

  function distance(a, b) {
    const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
    return Math.hypot(x, y) * 6371000;
  }

  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch { return []; } }
  function writeCache(list) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(list.slice(-50))); } catch { /* penyimpanan penuh atau diblokir */ } }

  // Alamat Google lewat Geocoder Android. Hasilnya tidak disimpan untuk dipakai ulang, sesuai aturan Google.
  const waitingAddress = new Map();
  let addressId = 0;
  window.geotagAddress = (id, result) => { const done = waitingAddress.get(id); waitingAddress.delete(id); if (done) done(result); };

  async function fetchGooglePlace(pos) {
    const id = ++addressId;
    const a = await new Promise(done => {
      waitingAddress.set(id, done);
      setTimeout(() => window.geotagAddress(id, null), 8000);
      window.GeotagAndroid.findAddress(id, pos.lat, pos.lon);
    });
    if (!a || !a.line) throw new Error('Geocoder tidak memberi alamat');
    // Google kadang mengawali alamat dengan Plus Code, misalnya "GJF5+8Q Sawangan".
    const address = a.line.replace(/^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3},?\s*/, '');
    const title = [...new Set([a.locality || a.subAdminArea, a.adminArea, a.country].filter(Boolean))].join(', ') || address;
    return { title, address, country: (a.countryCode || '').toLowerCase(), credit: 'Google Maps' };
  }

  async function fetchPlace(pos) {
    if (useGoogle) {
      try { return await fetchGooglePlace(pos); }
      catch (e) { console.warn(e.message); }   // misalnya ponsel tanpa layanan Google: pakai OpenStreetMap di bawah
    }
    if (!cfg.addressUrl) return null;
    const cached = readCache().find(c => distance(c, pos) < 8);
    if (cached) return cached.place;
    const url = `${cfg.addressUrl}?format=jsonv2&zoom=18&addressdetails=1&accept-language=id&lat=${pos.lat.toFixed(6)}&lon=${pos.lon.toFixed(6)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), referrerPolicy: REFERRER });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.error || !data.display_name) return null;
    const a = data.address || {};
    // Judul: kecamatan bila OpenStreetMap mencatatnya, kalau tidak wilayah terkecil yang ada.
    const area = a.district ? 'Kecamatan ' + a.district.replace(/^Kec(amatan|\.)?\s+/i, '')
      : a.town || a.village || a.suburb || a.city || a.county || a.regency;
    const title = [...new Set([area, a.state || a.city, a.country].filter(Boolean))].join(', ') || data.display_name;
    const place = { title, address: data.display_name, country: a.country_code || '', credit: showMap ? '' : cfg.mapCredit };
    writeCache([...readCache(), { lat: pos.lat, lon: pos.lon, place }]);
    return place;
  }

  function loadImage(src) {
    return new Promise((ok, fail) => {
      const img = new Image();
      const timer = setTimeout(() => fail(new Error('timeout')), 8000);
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = REFERRER;
      img.onload = () => { clearTimeout(timer); ok(img); };
      img.onerror = () => { clearTimeout(timer); fail(new Error('ubin peta gagal')); };
      img.src = src;
    });
  }

  // Satu cuplikan persegi dengan posisi tepat di tengah. zoom lebih kecil digambar diperbesar, jadi luas areanya tetap.
  async function drawTiles(pos, template, zoom) {
    const size = 400, scale = 2 ** (cfg.mapZoom - zoom), tile = 256 * scale, n = 2 ** zoom, rad = pos.lat * Math.PI / 180;
    const px = (pos.lon + 180) / 360 * n * tile - size / 2;
    const py = (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n * tile - size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d'), jobs = [];
    for (let x = Math.floor(px / tile); x * tile < px + size; x++)
      for (let y = Math.floor(py / tile); y * tile < py + size; y++) {
        const url = template.replace('{z}', zoom).replace('{x}', ((x % n) + n) % n).replace('{y}', y).replace('{key}', encodeURIComponent(cfg.satelliteKey));
        jobs.push(loadImage(url).then(img => ctx.drawImage(img, Math.round(x * tile - px), Math.round(y * tile - py), tile, tile)));
      }
    await Promise.all(jobs);
    return canvas;
  }

  async function fetchMap(pos) {
    if (cfg.satelliteKey) {
      // Citra paling rinci tidak ada di semua tempat, jadi turun sampai dua tingkat.
      for (let zoom = cfg.mapZoom; zoom >= cfg.mapZoom - 2; zoom--) {
        try { return { image: await drawTiles(pos, cfg.satelliteUrl, zoom), credit: cfg.satelliteCredit, satellite: true }; }
        catch { /* coba tingkat berikutnya */ }
      }
    }
    return { image: await drawTiles(pos, cfg.tileUrl, cfg.mapZoom), credit: cfg.mapCredit, satellite: false };
  }

  // ---------- arah kamera ----------
  let heading = null, headingTime = 0;

  function onOrientation(e) {
    let value = null;
    if (typeof e.webkitCompassHeading === 'number') value = e.webkitCompassHeading;           // iPhone
    else if (e.absolute && e.alpha !== null) {
      const r = Math.PI / 180, a = e.alpha * r, b = e.beta * r, g = e.gamma * r;
      const { sin, cos } = Math;
      // Arah kamera belakang (sumbu -z ponsel) pada bidang datar: timur, utara.
      let east = -(cos(a) * sin(g) + sin(a) * sin(b) * cos(g)), north = -(sin(a) * sin(g) - cos(a) * sin(b) * cos(g));
      if (Math.hypot(east, north) < .3) { east = -sin(a) * cos(b); north = cos(a) * cos(b); }  // ponsel rebah: pakai sisi atasnya
      value = Math.atan2(east, north) / r;
    }
    if (value === null || Number.isNaN(value)) return;
    heading = (value + 360) % 360;
    headingTime = Date.now();
  }

  // Dipanggil dari ketukan tombol, karena iPhone dan Chrome baru meminta izin untuk sensor arah.
  function startCompass() {
    const D = window.DeviceOrientationEvent;
    if (inApp || !D) return;   // di .apk arah dibaca langsung dari sensor ponsel
    for (const type of ['deviceorientationabsolute', 'deviceorientation']) window.addEventListener(type, onOrientation);
    if (typeof D.requestPermission === 'function') D.requestPermission().catch(() => {});
  }

  function lookup() {
    if (running) return running;
    const pos = state.position;
    lastLookup = Date.now();
    running = (async () => {
      const [place, map] = await Promise.allSettled([
        fetchPlace(pos),
        showMap ? fetchMap(pos) : null
      ]);
      state.place = place.value || null;
      state.placeNote = state.place ? '' : place.status === 'rejected' ? 'Alamat gagal dimuat, periksa internet' : 'Alamat tidak ditemukan';
      state.map = map.value || null;
      state.complete = place.status === 'fulfilled' && map.status === 'fulfilled';
      state.at = pos;
      running = null;
      onChange();
    })();
    return running;
  }

  const outdated = limit => !state.at || !state.complete || distance(state.at, state.position) > limit;

  const fromBrowser = p => accept({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp });

  function accept(next) {
    const now = state.position;
    state.error = '';
    // Titik yang jauh lebih kasar tidak menggantikan titik bagus yang masih baru.
    if (now && next.time - now.time < 10000 && next.accuracy > now.accuracy * 1.5 && distance(now, next) < next.accuracy) return onChange();
    state.position = next;
    if (outdated(MOVED) && Date.now() - lastLookup > MIN_INTERVAL) {
      if (!state.at) state.placeNote = 'Mencari alamat';
      lookup();
    }
    onChange();
  }

  // Dipanggil oleh kode Android.
  window.geotagLocation = (lat, lon, accuracy, age) => accept({ lat, lon, accuracy, time: Date.now() - age });
  window.geotagLocationFailed = reason => {
    if (reason === 'unavailable') { window.GeoLocation.useBrowser = true; return window.GeoLocation.start(onChange); }
    state.error = reason === 'approximate'
      ? 'Lokasi akurat belum diizinkan. Di Pengaturan ponsel, bagian Aplikasi, Sanwa GeoTag, Izin, Lokasi, nyalakan "Gunakan lokasi akurat".'
      : 'Izin lokasi ditolak. Izinkan lokasi di Pengaturan ponsel, bagian Aplikasi, lalu kembali ke sini.';
    onChange();
  };

  window.GeoLocation = {
    state, showMap, useGoogle,
    startCompass,
    // Derajat dari utara, atau null bila ponsel tidak punya kompas.
    heading() {
      if (inApp) { const h = window.GeotagAndroid.heading(); return h < 0 ? null : h; }
      return Date.now() - headingTime < 3000 ? heading : null;
    },
    start(callback) {
      onChange = callback;
      if (inApp && !this.useBrowser && window.GeotagAndroid.startLocation()) return;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (!navigator.geolocation) { state.error = 'Ponsel ini tidak mendukung lokasi.'; return onChange(); }
      watchId = navigator.geolocation.watchPosition(fromBrowser, err => {
        state.error = err.code === 1
          ? inApp
            ? 'Izin lokasi ditolak. Izinkan lokasi di Pengaturan ponsel, bagian Aplikasi, lalu kembali ke sini.'
            : 'Izin lokasi ditolak. Buka pengaturan situs di browser, izinkan lokasi, lalu muat ulang.'
          : 'Lokasi belum didapat. Nyalakan GPS atau pindah ke tempat terbuka.';
        onChange();
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    },
    // Dipanggil saat foto diambil: segarkan posisi yang lama, lalu tunggu alamat dan peta untuk posisi itu.
    async prepare() {
      const deadline = Date.now() + WAIT_ACCURACY;
      while (state.position.accuracy > GOOD_ACCURACY && Date.now() < deadline) await new Promise(ok => setTimeout(ok, 250));
      if (!inApp && Date.now() - state.position.time > 30000) {
        await new Promise(done => navigator.geolocation.getCurrentPosition(p => { fromBrowser(p); done(); }, done,
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 6000 }));
      }
      if (running) await running;
      if (outdated(MOVED_PHOTO)) await lookup();
      const moved = distance(state.at, state.position) > MOVED;
      return {
        position: state.position,
        place: moved ? null : state.place,
        placeNote: moved ? 'Alamat tidak tersedia' : state.placeNote,
        map: moved ? null : state.map
      };
    }
  };
})();
