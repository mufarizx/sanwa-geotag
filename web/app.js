(function () {
  const cfg = window.GEOTAG_CONFIG, geo = window.GeoLocation;
  const android = window.GeotagAndroid;   // hanya ada di aplikasi .apk
  const $ = id => document.getElementById(id);
  const app = $('app'), video = $('video'), overlay = $('overlay'), stage = $('stage'), viewport = $('viewport');
  const MAX_SIDE = 4000;   // Safari di iPhone membatasi kanvas sekitar 16 juta piksel
  let stream = null, facing = 'environment', logo = null, busy = false, photo = null, photoUrl = null, noticeUntil = 0, reviewNote = '';

  const show = view => { app.dataset.view = view; };

  function setStatus(text, warn) {
    const el = $('status');
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('warn', !!warn);
  }

  // ---------- kamera ----------
  async function startCamera() {
    stopCamera();
    $('cam-error').hidden = true;
    if (!navigator.mediaDevices) return cameraFailed('Browser ini tidak bisa membuka kamera di sini. Buka lewat alamat https, atau tekan Kamera ponsel.');
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: facing, width: { ideal: 2560 }, height: { ideal: 1920 } }
      });
      if (app.dataset.view !== 'camera' || document.hidden) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
      video.srcObject = s;
      stage.classList.toggle('mirror', facing === 'user');
      await video.play();
    } catch (e) {
      if (e.name === 'AbortError') return;
      cameraFailed(e.name === 'NotAllowedError'
        ? android
          ? 'Izin kamera ditolak. Izinkan kamera di Pengaturan ponsel, bagian Aplikasi, lalu kembali ke sini.'
          : 'Izin kamera ditolak. Izinkan kamera di pengaturan situs, atau tekan Kamera ponsel.'
        : 'Kamera tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera, atau tekan Kamera ponsel.');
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
    $('btn-shutter').disabled = busy || !ready || !stream || !video.videoWidth;
    $('btn-native').disabled = busy || !ready;
    $('btn-flip').disabled = busy;
    if (Date.now() < noticeUntil) return;
    if (busy) setStatus(ready && s.position.accuracy > 20 ? `Menunggu lokasi lebih akurat (±${Math.round(s.position.accuracy)} m). Jangan berpindah dulu.` : 'Memproses foto');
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

  async function process(makeCanvas, heading) {
    if (busy) return;
    busy = true;
    noticeUntil = 0;
    const takenAt = new Date();
    try {
      const canvas = await makeCanvas();
      refresh();
      const info = await geo.prepare();
      GeoStamp.draw(canvas.getContext('2d'), canvas.width, canvas.height, { ...info, heading, logo, time: takenAt });
      const raw = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', .92));
      if (!raw) throw new Error('toBlob');
      const p = info.position;
      const blob = await GeoExif.addTo(raw, { lat: p.lat, lon: p.lon, accuracy: p.accuracy, heading, fixTime: p.time, takenAt });
      const two = n => String(n).padStart(2, '0'), t = takenAt;
      const name = `${cfg.filePrefix}_${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}.jpg`;
      openReview(new File([blob], name, { type: 'image/jpeg' }), info);
    } catch (e) {
      if (!e.userText) console.error(e);
      busy = false; refresh();
      noticeUntil = Date.now() + 5000;
      setStatus(e.userText || 'Foto gagal diproses. Coba lagi.', true);
      return;
    }
    busy = false;
  }

  function openReview(file, info) {
    photo = file;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(file);
    $('result').src = photoUrl;
    const missing = [!info.place && 'alamat', geo.showMap && !info.map && 'peta'].filter(Boolean);
    reviewNote = missing.length ? `Foto tanpa ${missing.join(' dan ')}, koordinat tetap tercatat.` : '';
    $('review-status').textContent = android ? 'Menyimpan ke Galeri' : reviewNote || 'Foto siap';
    const canShare = !!android || !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // Di iPhone, foto masuk ke aplikasi Foto lewat lembar Bagikan > Simpan Gambar.
    $('btn-share').hidden = !canShare;
    $('btn-share').textContent = ios ? 'Simpan atau bagikan' : 'Bagikan';
    $('btn-share').className = ios ? 'primary' : 'secondary';
    $('btn-save').hidden = !!android || (ios && canShare);
    $('btn-again').className = android ? 'primary' : 'secondary';
    stopCamera();
    show('review');
    if (android) sendToAndroid(false);
  }

  // Di .apk foto langsung disimpan ke Galeri begitu jadi, sekali per foto. Tombol Simpan muncul hanya bila gagal.
  function sendToAndroid(share) {
    const reader = new FileReader();
    reader.onload = () => {
      const ok = android.saveImage(reader.result.split(',')[1], photo.name, share);
      $('btn-save').hidden = ok;
      $('review-status').textContent = ok ? ['Foto tersimpan di Galeri.', reviewNote].join(' ').trim() : 'Foto gagal disimpan. Periksa ruang penyimpanan dan izin aplikasi.';
    };
    reader.readAsDataURL(photo);
  }

  // Tombol Kembali di Android: dari hasil foto kembali ke kamera.
  window.geotagBack = () => {
    if (app.dataset.view !== 'review') return false;
    openCamera();
    return true;
  };

  // ---------- tombol ----------
  function openCamera() { show('camera'); layout(); startCamera(); }

  $('btn-start').addEventListener('click', () => {
    if (!window.isSecureContext) {
      $('start-error').textContent = 'Kamera dan lokasi hanya berfungsi lewat alamat https.';
      $('start-error').hidden = false;
      return;
    }
    geo.start(refresh);
    geo.startCompass();
    openCamera();
  });
  $('btn-shutter').addEventListener('click', () => process(async () => toCanvas(video, video.videoWidth, video.videoHeight), cameraHeading()));
  $('btn-flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); });
  $('btn-retry').addEventListener('click', () => { geo.start(refresh); startCamera(); });
  $('btn-native').addEventListener('click', () => $('native-input').click());
  $('native-input').addEventListener('change', e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    process(async () => {
      // Foto lama dari galeri tidak boleh diberi lokasi dan waktu sekarang.
      // Di .apk pemeriksaan ini tidak perlu: tombolnya hanya membuka kamera, bukan galeri.
      if (!android && Date.now() - file.lastModified > 5 * 60000)
        throw Object.assign(new Error('foto lama'), { userText: 'Foto itu bukan foto baru. Ambil foto langsung dari kamera.' });
      const url = URL.createObjectURL(file), img = new Image();
      try { img.src = url; await img.decode(); return toCanvas(img, img.naturalWidth, img.naturalHeight); }
      finally { URL.revokeObjectURL(url); }
    });
  });
  $('btn-again').addEventListener('click', openCamera);
  $('btn-save').addEventListener('click', () => {
    if (android) return sendToAndroid(false);
    const a = document.createElement('a');
    a.href = photoUrl; a.download = photo.name;
    document.body.append(a); a.click(); a.remove();
    $('review-status').textContent = 'Foto disimpan ke folder Unduhan';
  });
  $('btn-share').addEventListener('click', async () => {
    if (android) return sendToAndroid(true);
    try { await navigator.share({ files: [photo] }); }
    catch (e) { if (e.name !== 'AbortError') $('review-status').textContent = 'Foto gagal dibagikan. Coba lagi.'; }
  });

  video.addEventListener('loadedmetadata', layout);
  video.addEventListener('resize', layout);
  new ResizeObserver(layout).observe(viewport);
  setInterval(refresh, 1000);
  document.addEventListener('visibilitychange', () => {
    if (app.dataset.view !== 'camera') return;
    if (document.hidden) return stopCamera();
    if (geo.state.error && !geo.state.position) geo.start(refresh);
    if (!busy) startCamera();
  });

  if (!geo.showMap) $('start-info').textContent = 'Foto yang Anda ambil akan memuat koordinat, alamat, dan waktu.';
  if (geo.useGoogle) $('start-privacy').textContent = 'Foto tidak diunggah. Koordinat dikirim ke Google untuk mencari alamat, atau ke OpenStreetMap bila Google tidak tersedia.';

  const img = new Image();
  img.onload = () => { logo = img; refresh(); };
  img.src = cfg.logo;

  if (!android && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
})();
