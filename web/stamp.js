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

  function formatTime(date) {
    const day = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    const zone = new Intl.DateTimeFormat('id-ID', { timeZoneName: 'short' }).formatToParts(date).find(p => p.type === 'timeZoneName');
    return `${day}, ${clock(date, true)}${zone ? ' ' + zone.value : ''}`;
  }

  function clock(date, seconds) {
    return [date.getHours(), date.getMinutes(), ...(seconds ? [date.getSeconds()] : [])].map(n => String(n).padStart(2, '0')).join(':');
  }

  // info: { position:{lat,lon,accuracy,time}|null, place:{title,address}|null, placeNote, map, credit, logo, time }
  function drawStamp(ctx, w, h, info) {
    const u = Math.min(w, h) / 100;              // satuan ukuran: 1% sisi pendek
    const pad = 2.6 * u, map = 27 * u, gap = 3 * u;
    ctx.save();
    ctx.textBaseline = 'top';

    if (info.logo) {
      // Alas putih supaya warna logo tetap terbaca di atas foto apa pun.
      const k = Math.min(30 * u / info.logo.naturalWidth, 11 * u / info.logo.naturalHeight);
      const lw = info.logo.naturalWidth * k, lh = info.logo.naturalHeight * k, edge = 1.6 * u;
      ctx.fillStyle = '#fff';
      ctx.fillRect(pad, pad, lw + edge * 2, lh + edge * 2);
      ctx.drawImage(info.logo, pad + edge, pad + edge, lw, lh);
    }

    const hasMap = !!info.map;
    const textX = pad + (hasMap ? map + gap : 0);
    const textW = Math.min(w - textX - pad, 110 * u);
    const rows = [];
    const add = (text, size, weight, color, lines, after) => {
      ctx.font = `${weight} ${size * u}px ${FONT}`;
      wrap(ctx, text, textW, lines).forEach((t, i, all) =>
        rows.push({ t, font: ctx.font, color, h: size * u * 1.28 + (i === all.length - 1 ? after * u : 0) }));
    };
    const p = info.position;
    if (info.place) {
      add(info.place.title, 4.3, 700, '#fff', 2, .7);
      if (info.place.address) add(info.place.address, 3, 400, '#e6e8e6', 3, 1.1);
    } else {
      add(info.placeNote || 'Alamat tidak tersedia', 3.6, 600, '#fff', 2, 1.1);
    }
    if (p) {
      const old = info.time - p.time > 60000 ? `, posisi pukul ${clock(new Date(p.time))}` : '';
      add(`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, 3.3, 600, '#ffd24a', 1, 0);
      add(`Akurasi ±${Math.round(p.accuracy)} m${old}`, 2.7, 400, '#e6e8e6', 1, .8);
    } else {
      add('Menunggu lokasi', 3.3, 600, '#ffd24a', 1, .8);
    }
    add(formatTime(info.time), 3, 400, '#fff', 2, 0);

    const textH = rows.reduce((n, r) => n + r.h, 0);
    const panel = Math.max(textH, hasMap ? map : 0) + pad * 2;
    const top = h - panel;
    ctx.fillStyle = 'rgba(16,19,22,.78)';
    ctx.fillRect(0, top, w, panel);

    if (hasMap) {
      const y = top + (panel - map) / 2;
      ctx.drawImage(info.map, pad, y, map, map);
      drawPin(ctx, pad + map / 2, y + map / 2, 2.4 * u);
      ctx.font = `400 ${1.85 * u}px ${FONT}`;
      const band = 3 * u;
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.fillRect(pad, y + map - band, map, band);
      ctx.fillStyle = '#1b1f22';
      ctx.textAlign = 'right';
      ctx.fillText(info.credit, pad + map - .5 * u, y + map - band + .5 * u, map - u);
      ctx.textAlign = 'left';
    }
    let y = top + (panel - textH) / 2;
    for (const r of rows) { ctx.font = r.font; ctx.fillStyle = r.color; ctx.fillText(r.t, textX, y); y += r.h; }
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
