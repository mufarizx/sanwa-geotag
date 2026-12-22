// Menggambar keterangan foto. Pratinjau dan foto akhir memakai fungsi yang sama.
(function () {
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  function wrap(ctx, text, width, maxLines) {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (!line || ctx.measureText(next).width <= width) { line = next; continue; }
      lines.push(line); line = word;
    }
    if (line) lines.push(line);
    const kept = lines.slice(0, maxLines);
    if (lines.length > maxLines) kept[maxLines - 1] += '…';
    return kept.map(l => {
      if (ctx.measureText(l).width <= width) return l;
      while (l.length > 1 && ctx.measureText(l.replace(/…$/, '') + '…').width > width) l = l.replace(/…$/, '').slice(0, -1);
      return l.replace(/…$/, '') + '…';
    });
  }

  const two = n => String(n).padStart(2, '0');

  // Contoh: Selasa, 22/12/2026 11:19 AM GMT +07:00
  function formatTime(d) {
    const day = new Intl.DateTimeFormat('id-ID', { weekday: 'long' }).format(d);
    const off = -d.getTimezoneOffset(), abs = Math.abs(off);
    return `${day}, ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours() % 12 || 12)}:${two(d.getMinutes())} ` +
      `${d.getHours() < 12 ? 'AM' : 'PM'} GMT ${off < 0 ? '-' : '+'}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
  }

  function box(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // info: { position:{lat,lon,accuracy,time}|null, place:{title,address,country}|null, placeNote,
  //         map:{image,credit,satellite}|null, heading, logo, time }
  function drawStamp(ctx, w, h, info) {
    const u = Math.min(w, h) / 100;              // satuan ukuran: 1% sisi pendek
    const edge = 1.6 * u, pad = 2 * u, gap = 1.4 * u, radius = 1.4 * u;
    const p = info.position, map = info.map ? 25 * u : 0;
    ctx.save();
    ctx.textBaseline = 'top';

    if (info.logo) {
      const k = Math.min(32 * u / info.logo.naturalWidth, 11 * u / info.logo.naturalHeight);
      ctx.drawImage(info.logo, 2.6 * u, 2.6 * u, info.logo.naturalWidth * k, info.logo.naturalHeight * k);
    }

    const panelX = edge + (map ? map + gap : 0);
    const panelW = Math.min(w - panelX - edge, 115 * u);
    const textW = panelW - pad * 2;
    const rows = [];
    const add = (text, size, weight, lines, after = 0) => {
      ctx.font = `${weight} ${size * u}px ${FONT}`;
      wrap(ctx, text, textW, lines).forEach((t, i, all) =>
        rows.push({ t, font: ctx.font, size: size * u, h: size * u * 1.25 + (i === all.length - 1 ? after * u : 0) }));
    };
    if (info.place) {
      add(info.place.title, 4, 600, 2, .8);
      if (info.place.country === 'id') rows[rows.length - 1].flag = true;
      add(info.place.address, 2.75, 400, 4);
    } else {
      add(info.placeNote || 'Alamat tidak tersedia', 3.6, 600, 2, .8);
    }
    if (p) {
      add(`Lat ${p.lat.toFixed(6)}° Long ${p.lon.toFixed(6)}°`, 2.75, 400, 1);
      if (p.accuracy > 20) add(`Akurasi lokasi ±${Math.round(p.accuracy)} m`, 2.75, 400, 1);
      const fix = new Date(p.time);
      if (info.time - p.time > 60000) add(`Posisi terakhir pukul ${two(fix.getHours())}:${two(fix.getMinutes())}`, 2.75, 400, 1);
    } else {
      add('Menunggu lokasi', 2.75, 400, 1);
    }
    add(formatTime(info.time), 2.75, 400, 2);
    // Sumber alamat wajib disebut bila tidak ada peta yang memuatnya.
    if (info.place && info.place.credit) add(info.place.credit, 2.4, 400, 1);

    const textH = rows.reduce((n, r) => n + r.h, 0);
    const panelH = Math.max(textH + pad * 2, map);
    const top = h - edge - panelH;
    if (map) drawMap(ctx, edge, top + panelH - map, map, u, radius, info);

    box(ctx, panelX, top, panelW, panelH, radius);
    ctx.fillStyle = 'rgba(16,19,22,.72)';
    ctx.fill();
    let y = top + (panelH - textH) / 2;
    ctx.fillStyle = '#fff';
    for (const r of rows) {
      ctx.font = r.font;
      ctx.fillStyle = '#fff';
      ctx.fillText(r.t, panelX + pad, y);
      if (r.flag) {
        const fh = r.size * .72, fw = fh * 1.5, end = panelX + pad + ctx.measureText(r.t).width + 1.2 * u;
        if (end + fw < panelX + panelW - .5 * u) {
          ctx.fillStyle = '#e6212a'; ctx.fillRect(end, y + r.size * .12, fw, fh / 2);
          ctx.fillStyle = '#fff'; ctx.fillRect(end, y + r.size * .12 + fh / 2, fw, fh / 2);
        }
      }
      y += r.h;
    }
    ctx.restore();
  }

  function drawMap(ctx, x, y, size, u, radius, info) {
    const cx = x + size / 2, cy = y + size / 2;
    ctx.save();
    box(ctx, x, y, size, size, radius);
    ctx.clip();
    ctx.drawImage(info.map.image, x, y, size, size);
    if (typeof info.heading === 'number') {
      // Kerucut biru: arah kamera menghadap. Utara di atas.
      const a = (info.heading - 90) * Math.PI / 180, r = size * .42, half = Math.PI / 7;
      const fade = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      fade.addColorStop(0, 'rgba(37,99,235,.95)');
      fade.addColorStop(1, 'rgba(37,99,235,.15)');
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a - half, a + half); ctx.closePath();
      ctx.fillStyle = fade; ctx.fill();
    }
    drawPin(ctx, cx, cy, 2.2 * u);
    // Atribusi wajib menurut aturan penyedia peta.
    ctx.font = `400 ${1.7 * u}px ${FONT}`;
    const lines = wrap(ctx, info.map.credit, size - 1.4 * u, 3), band = (lines.length * 2.05 + .6) * u;
    ctx.fillStyle = info.map.satellite ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.88)';
    ctx.fillRect(x, y + size - band, size, band);
    ctx.fillStyle = info.map.satellite ? '#fff' : '#1b1f22';
    lines.forEach((t, i) => ctx.fillText(t, x + .7 * u, y + size - band + (.45 + i * 2.05) * u));
    ctx.restore();
  }

  // Ujung bawah pin tepat di titik koordinat.
  function drawPin(ctx, x, y, r) {
    const cy = y - r * 2.1;
    ctx.beginPath();
    ctx.arc(x, cy, r, Math.PI * .85, Math.PI * .15);
    ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = '#d5281b'; ctx.fill();
    ctx.lineWidth = r * .28; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, cy, r * .36, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }

  window.GeoStamp = { draw: drawStamp };
})();
