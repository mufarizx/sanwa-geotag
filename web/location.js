// Posisi GPS, alamat, dan cuplikan peta.
(function () {
  const cfg = window.GEOTAG_CONFIG, inApp = !!window.GeotagAndroid;
  // Aturan OpenStreetMap: situs web wajib mengirim Referer, aplikasi Android tidak boleh (dikenali lewat User-Agent).
  const REFERRER = inApp ? 'no-referrer' : 'strict-origin-when-cross-origin';
  const MOVED = 30;            // meter: di atas ini alamat dan peta dicari ulang
  const MIN_INTERVAL = 20000;  // jeda minimal pencarian otomatis, sesuai aturan OpenStreetMap
  const CACHE_KEY = 'geotag-alamat';

  const state = { position: null, place: null, placeNote: '', map: null, at: null, error: '' };
  let watchId = null, lastLookup = 0, running = null, onChange = () => {};

  function distance(a, b) {
    const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
    return Math.hypot(x, y) * 6371000;
  }

  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch { return []; } }
  function writeCache(list) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(list.slice(-50))); } catch { /* penyimpanan penuh atau diblokir */ } }

  async function fetchPlace(pos) {
    const cached = readCache().find(c => distance(c, pos) < 15);
    if (cached) return cached.place;
    const url = `${cfg.addressUrl}?format=jsonv2&zoom=18&addressdetails=1&accept-language=id&lat=${pos.lat.toFixed(6)}&lon=${pos.lon.toFixed(6)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), referrerPolicy: REFERRER });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.error || !data.display_name) return null;
    const a = data.address || {};
    const road = [a.road, a.house_number && 'No. ' + a.house_number].filter(Boolean).join(' ');
    const title = data.name || road || a.neighbourhood || a.village || a.suburb || data.display_name.split(',')[0];
    // Judul tidak diulang di baris alamat.
    const parts = data.display_name.split(', ');
    if (parts[0] === title) parts.shift();
    const place = { title, address: parts.join(', ') };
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

  async function fetchMap(pos) {
    const size = 400, z = cfg.mapZoom, n = 2 ** z, rad = pos.lat * Math.PI / 180;
    const px = (pos.lon + 180) / 360 * n * 256 - size / 2;
    const py = (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n * 256 - size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d'), jobs = [];
    for (let x = Math.floor(px / 256); x * 256 < px + size; x++)
      for (let y = Math.floor(py / 256); y * 256 < py + size; y++) {
        const url = cfg.tileUrl.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y);
        jobs.push(loadImage(url).then(img => ctx.drawImage(img, Math.round(x * 256 - px), Math.round(y * 256 - py), 256, 256)));
      }
    await Promise.all(jobs);
    return canvas;
  }

  function lookup() {
    if (running) return running;
    const pos = state.position;
    lastLookup = Date.now();
    running = (async () => {
      const [place, map] = await Promise.allSettled([
        cfg.addressUrl ? fetchPlace(pos) : null,
        cfg.tileUrl ? fetchMap(pos) : null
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

  const outdated = () => !state.at || !state.complete || distance(state.at, state.position) > MOVED;

  function accept(p) {
    state.position = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp };
    state.error = '';
    if (outdated() && Date.now() - lastLookup > MIN_INTERVAL) {
      if (!state.at) state.placeNote = 'Mencari alamat';
      lookup();
    }
    onChange();
  }

  window.GeoLocation = {
    state,
    start(callback) {
      onChange = callback;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (!navigator.geolocation) { state.error = 'Ponsel ini tidak mendukung lokasi.'; return onChange(); }
      watchId = navigator.geolocation.watchPosition(accept, err => {
        state.error = err.code === 1
          ? inApp
            ? 'Izin lokasi ditolak. Izinkan lokasi di Pengaturan ponsel, bagian Aplikasi, lalu kembali ke sini.'
            : 'Izin lokasi ditolak. Buka pengaturan situs di browser, izinkan lokasi, lalu muat ulang.'
          : 'Lokasi belum didapat. Nyalakan GPS atau pindah ke tempat terbuka.';
        onChange();
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    },
    // Dipanggil saat foto diambil: segarkan posisi yang lama, lalu tunggu alamat dan peta untuk posisi itu.
    async prepare() {
      if (Date.now() - state.position.time > 30000) {
        await new Promise(done => navigator.geolocation.getCurrentPosition(p => { accept(p); done(); }, done,
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 6000 }));
      }
      if (running) await running;
      if (outdated()) await lookup();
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
