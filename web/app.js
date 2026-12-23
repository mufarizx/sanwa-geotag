(function () {
  const cfg = window.GEOTAG_CONFIG, geo = window.GeoLocation;
  const android = window.GeotagAndroid;   // hanya ada di aplikasi .apk
  const $ = id => document.getElementById(id);
  const app = $('app'), video = $('video'), overlay = $('overlay'), stage = $('stage'), viewport = $('viewport');
  const MAX_SIDE = 4000;   // Safari di iPhone membatasi kanvas sekitar 16 juta piksel
  const MAX_PENDING = 3;   // foto yang diproses bersamaan, supaya memori ponsel cukup
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let stream = null, facing = 'environment', logo = null, pending = 0, noticeUntil = 0, encoding = Promise.resolve();
  let lastFile = null, photoUrl = null;
  const usedNames = new Set();
  let unsaved = [];        // foto yang gagal masuk Galeri, atau di iPhone yang belum disimpan pemakai

  const show = view => { app.dataset.view = view; };

  function setStatus(text, warn) {
    const el = $('status');
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('warn', !!warn);
  }

  function notice(text, warn, ms = 4000) { noticeUntil = Date.now() + ms; setStatus(text, warn); }

  // ---------- halaman awal: izin ----------
  // Nilainya 'ask', 'granted', 'approximate' (lokasi kurang akurat), atau 'blocked' (hanya bisa diubah di pengaturan).
  const permit = { location: 'ask', camera: 'ask' };
  let earlyStream = null;   // web: kamera yang sudah terbuka saat izin diberikan

  function renderStart(message) {
    for (const [key, id, noun] of [['location', 'btn-location', 'lokasi'], ['camera', 'btn-camera', 'kamera']]) {
      const el = $(id), value = permit[key], done = value === 'granted';
      el.disabled = done;
      el.classList.toggle('done', done);
      el.textContent = done ? `${noun[0].toUpperCase()}${noun.slice(1)} diizinkan`
        : value === 'blocked' && android ? `Izinkan ${noun} di Pengaturan`
        : value === 'approximate' ? 'Izinkan lokasi akurat' : `Izinkan ${noun}`;
    }
    const text = message
      || (permit.location === 'approximate' ? 'Lokasi yang diizinkan baru perkiraan. Pilih Akurat supaya titiknya tepat.' : '')
      || (android && Object.values(permit).includes('blocked') ? 'Di Pengaturan, buka Izin, lalu izinkan Lokasi dengan lokasi akurat dan Kamera.' : '');
    $('start-error').textContent = text;
    $('start-error').hidden = !text;
    if (app.dataset.view === 'start' && permit.location === 'granted' && permit.camera === 'granted') openCamera();
  }

  // Dipanggil oleh kode Android setelah pemakai menjawab, dan setiap kali aplikasi kembali dibuka.
  window.geotagPermissions = next => {
    const before = permit.location;
    Object.assign(permit, next);
    // GPS dinyalakan begitu diizinkan, supaya titiknya sudah siap saat kamera terbuka.
    if (permit.location === 'granted' && before !== 'granted') geo.start(refresh);
    renderStart();
  };

  function locationChanged() {
    if (geo.state.position) permit.location = 'granted';
    else if (geo.state.denied) permit.location = 'blocked';
    if (app.dataset.view === 'start') renderStart(permit.location === 'granted' ? '' : geo.state.error);
    refresh();
  }

  async function browserPermissions() {
    try {
      const [location, camera] = await Promise.all(['geolocation', 'camera'].map(name => navigator.permissions.query({ name })));
      if (location.state === 'granted') { permit.location = 'granted'; geo.start(locationChanged); geo.startCompass(); }
      if (camera.state === 'granted') permit.camera = 'granted';
    } catch { /* browser tidak bisa ditanya: tunggu tombolnya ditekan */ }
    renderStart();
  }

  const insecure = () => !window.isSecureContext && (renderStart('Kamera dan lokasi hanya berfungsi lewat alamat https.'), true);

  $('btn-location').addEventListener('click', () => {
    if (insecure()) return;
    if (android) return permit.location === 'blocked' ? android.openSettings() : android.requestLocation();
    geo.startCompass();
    geo.start(locationChanged);
  });
  $('btn-camera').addEventListener('click', async () => {
    if (insecure()) return;
    if (android) return permit.camera === 'blocked' ? android.openSettings() : android.requestCamera();
    try {
      earlyStream = await getStream();
      permit.camera = 'granted';
      renderStart();
    } catch (e) { renderStart(cameraError(e)); }
  });

  // ---------- kamera ----------
  const getStream = () => navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: facing, width: { ideal: 2560 }, height: { ideal: 1920 } }
  });

  const cameraError = e => e.name !== 'NotAllowedError'
    ? 'Kamera tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera, lalu coba lagi.'
    : android
      ? 'Izin kamera ditolak. Izinkan kamera di Pengaturan ponsel, bagian Aplikasi, lalu kembali ke sini.'
      : 'Izin kamera ditolak. Izinkan kamera di pengaturan situs, lalu coba lagi.';

  async function startCamera() {
    stopCamera();
    $('cam-error').hidden = true;
    if (!navigator.mediaDevices) return cameraFailed('Browser ini tidak bisa membuka kamera di sini. Buka lewat alamat https, atau tekan Kamera ponsel.');
    try {
      const early = earlyStream;
      earlyStream = null;
      const s = early || await getStream();
      if (app.dataset.view !== 'camera' || document.hidden) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
      video.srcObject = s;
      stage.classList.toggle('mirror', facing === 'user');
      await video.play();
    } catch (e) {
      if (e.name === 'AbortError') return;
      cameraFailed(cameraError(e));
    }
    refresh();
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    video.srcObject = null;
  }

  function cameraFailed(text) { $('cam-error-text').textContent = text; $('cam-error').hidden = false; refresh(); }

  // ---------- pratinjau ----------
  function layout() {
    const vw = video.videoWidth || 3, vh = video.videoHeight || 4;
    const k = Math.min(viewport.clientWidth / vw, viewport.clientHeight / vh);
    stage.style.width = vw * k + 'px';
    stage.style.height = vh * k + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    overlay.width = Math.round(vw * k * dpr);
    overlay.height = Math.round(vh * k * dpr);
    refresh();
  }

  function refresh() {
    if (app.dataset.view !== 'camera') return;
    const s = geo.state, ready = !!s.position;
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
    if (overlay.width) GeoStamp.draw(overlay.getContext('2d'), overlay.width, overlay.height, {
      position: s.position, place: s.place, placeNote: s.placeNote || 'Mencari lokasi', map: s.map,
      heading: cameraHeading(), logo, time: new Date()
    });
    $('btn-shutter').disabled = pending >= MAX_PENDING || !ready || !stream || !video.videoWidth;
    $('btn-native').disabled = !ready;
    if (Date.now() < noticeUntil) return;
    if (s.waiting && s.position.accuracy > 20) setStatus(`Memastikan titik foto (±${Math.round(s.position.accuracy)} m). Jangan berpindah dulu.`);
    else if (pending) setStatus('Menyimpan foto');
    else if (s.error && !ready) setStatus(s.error, true);
    else if (!ready) setStatus('Mencari lokasi');
    else if (s.position.accuracy > 20) setStatus(`Akurasi ±${Math.round(s.position.accuracy)} m. Tunggu sebentar agar lebih tepat.`);
    else setStatus(`Lokasi siap, akurasi ±${Math.round(s.position.accuracy)} m`);
  }

  // ---------- foto ----------
  function toCanvas(source, w, h) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    return c;
  }

  // Kompas menunjuk arah kamera belakang; kamera depan menghadap sebaliknya.
  function cameraHeading() {
    const h = geo.heading();
    return h === null ? null : facing === 'user' ? (h + 180) % 360 : h;
  }

  // Foto diproses di belakang layar. Kamera tetap menyala dan foto berikutnya bisa langsung diambil.
  async function process(canvas, heading) {
    const takenAt = new Date();
    const name = fileName(takenAt);
    pending++;
    noticeUntil = 0;
    const located = geo.capture();
    showLast(thumbnail(canvas));
    refresh();
    try {
      const info = await located, ready = Date.now();
      const file = await (encoding = encoding.catch(() => {}).then(() => encode(canvas, info, heading, takenAt, name)));
      const missing = [!info.place && 'alamat', geo.showMap && !info.map && 'peta'].filter(Boolean);
      const note = missing.length ? `, tanpa ${missing.join(' dan ')}` : '';
      const encoded = Date.now(), saved = await save(file), done = Date.now();
      const sec = ms => (ms / 1000).toFixed(1).replace('.', ',');
      // Rincian hanya tampil bila lambat, supaya penyebabnya terlihat dari tangkapan layar.
      const slow = done - takenAt > 3000 ? ` (lokasi ${sec(ready - takenAt)} d, olah ${sec(encoded - ready)} d, tulis ${sec(done - encoded)} d)` : '';
      if (saved) notice(`Foto tersimpan di ${android ? 'Galeri' : 'folder Unduhan'}${note}${slow}`);
      else {
        unsaved.push(file);
        if (android) notice('Foto gagal disimpan. Periksa ruang penyimpanan, lalu ketuk foto di kiri bawah.', true, 8000);
        else notice(`Ketuk foto di kiri bawah untuk menyimpan${note}`, false, 8000);
      }
    } catch (e) {
      console.error(e);
      notice('Foto gagal diproses. Coba lagi.', true);
    }
    pending--;
    showLast();
    refresh();
  }

  // Jangan memakai canvas.toBlob: di Android, Chrome menunda pekerjaannya sampai halaman menganggur, paling lama 4 + 9 detik,
  // dan dengan kamera menyala halaman tidak pernah menganggur. Di worker pekerjaan yang sama langsung dijalankan.
  let jpegWorker = null;
  async function toJpeg(canvas) {
    if (window.OffscreenCanvas && window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(canvas);
        jpegWorker = jpegWorker || new Worker(URL.createObjectURL(new Blob([`onmessage = async e => {
          try {
            const c = new OffscreenCanvas(e.data.width, e.data.height);
            c.getContext('2d').drawImage(e.data, 0, 0);
            e.data.close();
            postMessage(await c.convertToBlob({ type: 'image/jpeg', quality: .92 }));
          } catch (err) { postMessage(null); }
        }`], { type: 'text/javascript' })));
        const blob = await new Promise((ok, fail) => {
          jpegWorker.onmessage = e => ok(e.data);
          jpegWorker.onerror = fail;
          jpegWorker.postMessage(bitmap, [bitmap]);
        });
        if (blob && blob.type === 'image/jpeg') return blob;
      } catch (e) { console.warn('Worker foto gagal', e); }
    }
    const url = canvas.toDataURL('image/jpeg', .92);   // ponsel lama: layar berhenti sebentar, tetapi tetap cepat
    if (!url.startsWith('data:image/jpeg')) throw new Error('toDataURL');
    return (await fetch(url)).blob();
  }

  async function encode(canvas, info, heading, takenAt, name) {
    GeoStamp.draw(canvas.getContext('2d'), canvas.width, canvas.height, { ...info, heading, logo, time: takenAt });
    const raw = await toJpeg(canvas);
    canvas.width = canvas.height = 0;   // memori dilepas sekarang, tidak menunggu browser
    const p = info.position;
    const blob = await GeoExif.addTo(raw, { lat: p.lat, lon: p.lon, accuracy: p.accuracy, heading, fixTime: p.time, takenAt });
    return lastFile = new File([blob], name, { type: 'image/jpeg' });
  }

  function fileName(t) {
    const two = n => String(n).padStart(2, '0');
    const base = `${cfg.filePrefix}_${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}`;
    let name = base;
    for (let n = 2; usedNames.has(name); n++) name = `${base}-${n}`;   // dua foto dalam detik yang sama
    usedNames.add(name);
    return name + '.jpg';
  }

  // ---------- simpan ----------
  const saving = new Map();
  // Dipanggil oleh kode Android setelah foto ditulis ke Galeri.
  window.geotagSaved = (name, ok) => { const done = saving.get(name); saving.delete(name); if (done) done(ok); };

  // true bila foto sudah tersimpan. Safari di iPhone hanya bisa menyimpan lewat ketukan pemakai.
  async function save(file) {
    if (android) {
      const data = await new Promise((ok, fail) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result);
        reader.onerror = () => fail(reader.error);
        reader.readAsDataURL(file);
      });
      return new Promise(done => { saving.set(file.name, done); android.saveImage(data.slice(data.indexOf(',') + 1), file.name); });
    }
    if (ios) return false;
    download(file);
    return true;
  }

  function download(file) {
    const a = document.createElement('a'), url = URL.createObjectURL(file);
    a.href = url; a.download = file.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ---------- foto terakhir ----------
  function thumbnail(source) {
    const size = 168, side = Math.min(source.width, source.height), c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', .8);
  }

  function showLast(src) {
    if (src !== undefined) { $('last').hidden = !src; if (src) $('last').src = src; else $('last').removeAttribute('src'); }
    $('btn-last').disabled = $('last').hidden;
    $('btn-last').classList.toggle('saving', pending > 0);
    $('btn-last').classList.toggle('failed', !pending && unsaved.length > 0);
  }

  // Dipanggil oleh kode Android: gambar kecil foto terbaru di Galeri, atau kosong bila tidak ada.
  window.geotagLastPhoto = src => { if (!pending && !unsaved.length) showLast(src); };

  $('btn-last').addEventListener('click', async () => {
    if (pending) return;
    if (!android) return openReview();
    if (!unsaved.length) { if (!android.openLastPhoto()) notice('Tidak ada aplikasi Galeri di ponsel ini.', true); return; }
    const retry = unsaved;
    unsaved = [];
    pending++;
    showLast();
    for (const file of retry) if (!await save(file)) unsaved.push(file);
    pending--;
    showLast();
    notice(unsaved.length ? 'Foto masih gagal disimpan. Kosongkan ruang penyimpanan dulu.' : 'Foto tersimpan di Galeri', unsaved.length > 0);
  });

  function openReview() {
    if (!lastFile) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(lastFile);
    $('result').src = photoUrl;
    $('btn-save').textContent = unsaved.length > 1 ? `Simpan ${unsaved.length} foto` : 'Simpan foto';
    $('review-status').textContent = ios && unsaved.length ? 'Belum tersimpan. Tekan Simpan, lalu pilih Simpan Gambar.' : 'Foto terakhir';
    stopCamera();
    show('review');
  }

  // Tombol Kembali di Android. true: masih ada foto yang diproses, jadi aplikasi jangan ditutup.
  window.geotagBack = () => pending > 0;

  // ---------- tombol ----------
  function openCamera() {
    show('camera');
    layout();
    startCamera();
    if (android) android.loadLastPhoto();
  }

  $('btn-shutter').addEventListener('click', () => {
    $('blink').animate([{ opacity: .8 }, { opacity: 0 }], 180);
    process(toCanvas(video, video.videoWidth, video.videoHeight), cameraHeading());
  });
  $('btn-flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); });
  $('btn-retry').addEventListener('click', () => { if (!geo.state.position) geo.start(refresh); startCamera(); });
  $('btn-native').addEventListener('click', () => $('native-input').click());
  $('native-input').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    // Foto lama dari galeri tidak boleh diberi lokasi dan waktu sekarang.
    // Di .apk pemeriksaan ini tidak perlu: tombolnya hanya membuka kamera, bukan galeri.
    if (!android && Date.now() - file.lastModified > 5 * 60000)
      return notice('Foto itu bukan foto baru. Ambil foto langsung dari kamera.', true);
    const url = URL.createObjectURL(file), img = new Image();
    try {
      img.src = url;
      await img.decode();
      process(toCanvas(img, img.naturalWidth, img.naturalHeight), null);
    } catch (err) {
      console.error(err);
      notice('Foto gagal dibaca. Coba lagi.', true);
    } finally { URL.revokeObjectURL(url); }
  });
  $('btn-close').addEventListener('click', openCamera);
  $('btn-save').addEventListener('click', async () => {
    const files = unsaved.length ? unsaved : [lastFile];
    if (!ios || !navigator.canShare || !navigator.canShare({ files })) {
      files.forEach(download);
      $('review-status').textContent = 'Foto disimpan ke folder Unduhan';
    } else {
      try { await navigator.share({ files }); }
      catch (e) {
        if (e.name !== 'AbortError') $('review-status').textContent = 'Foto gagal disimpan. Coba lagi.';
        return;
      }
    }
    unsaved = [];
    showLast();
    openCamera();
  });

  video.addEventListener('loadedmetadata', layout);
  video.addEventListener('resize', layout);
  new ResizeObserver(layout).observe(viewport);
  setInterval(refresh, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) geo.resume();
    if (app.dataset.view !== 'camera') return;
    if (document.hidden) return stopCamera();
    if (geo.state.error && !geo.state.position) geo.start(refresh);
    startCamera();
    if (android) android.loadLastPhoto();
  });

  if (!geo.showMap) $('start-info').textContent = 'Foto yang Anda ambil akan memuat koordinat, alamat, dan waktu.';
  if (geo.useGoogle) $('start-privacy').textContent = 'Foto tidak diunggah. Koordinat dikirim ke Google untuk mencari alamat, atau ke OpenStreetMap bila Google tidak tersedia.';

  const img = new Image();
  img.onload = () => { logo = img; refresh(); };
  img.src = cfg.logo;

  if (android) window.geotagPermissions(JSON.parse(android.permissions()));
  else browserPermissions();

  if (!android && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
})();
