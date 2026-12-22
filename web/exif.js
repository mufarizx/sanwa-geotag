// Menulis metadata GPS dan waktu (EXIF) ke JPEG, supaya aplikasi galeri dan peta mengenali lokasinya.
(function () {
  const ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, BYTE = 1, UNDEFINED = 7;
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
  const ascii = s => [...s].map(c => c.charCodeAt(0) & 0x7f).concat(0);
  const pad = n => String(n).padStart(2, '0');

  function dms(value) {
    const total = Math.round(Math.abs(value) * 3600 * 1000);
    return [[Math.floor(total / 3600000), 1], [Math.floor(total % 3600000 / 60000), 1], [total % 60000, 1000]];
  }

  // Satu IFD: [tag, tipe, nilai[]]. Nilai yang lebih dari 4 byte diletakkan setelah tabel.
  function ifd(entries, start) {
    entries = entries.slice().sort((a, b) => a[0] - b[0]);
    const table = 2 + entries.length * 12 + 4;
    const extra = entries.reduce((n, [, t, v]) => { const s = SIZE[t] * v.length; return n + (s > 4 ? s + s % 2 : 0); }, 0);
    const view = new DataView(new ArrayBuffer(table + extra));
    view.setUint16(0, entries.length);
    let data = table;
    entries.forEach(([tag, type, values], i) => {
      const at = 2 + i * 12, size = SIZE[type] * values.length;
      view.setUint16(at, tag); view.setUint16(at + 2, type); view.setUint32(at + 4, values.length);
      let p = at + 8;
      if (size > 4) { view.setUint32(at + 8, start + data); p = data; data += size + size % 2; }
      for (const v of values) {
        if (type === SHORT) view.setUint16(p, v);
        else if (type === LONG) view.setUint32(p, v);
        else if (type === RATIONAL) { view.setUint32(p, v[0]); view.setUint32(p + 4, v[1]); }
        else view.setUint8(p, v);
        p += SIZE[type];
      }
    });
    return new Uint8Array(view.buffer);
  }

  function buildSegment({ lat, lon, accuracy, heading, fixTime, takenAt }) {
    const t = takenAt, g = new Date(fixTime);
    const local = `${t.getFullYear()}:${pad(t.getMonth() + 1)}:${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
    const off = -t.getTimezoneOffset(), abs = Math.abs(off);
    const zone = `${off < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    const exifTags = [[0x9000, UNDEFINED, [48, 50, 51, 50]], [0x9003, ASCII, ascii(local)], [0x9004, ASCII, ascii(local)], [0x9011, ASCII, ascii(zone)]];
    const gpsTags = [
      [0, BYTE, [2, 3, 0, 0]],
      [1, ASCII, ascii(lat < 0 ? 'S' : 'N')], [2, RATIONAL, dms(lat)],
      [3, ASCII, ascii(lon < 0 ? 'W' : 'E')], [4, RATIONAL, dms(lon)],
      [7, RATIONAL, [[g.getUTCHours(), 1], [g.getUTCMinutes(), 1], [g.getUTCSeconds(), 1]]],
      [0x1d, ASCII, ascii(`${g.getUTCFullYear()}:${pad(g.getUTCMonth() + 1)}:${pad(g.getUTCDate())}`)],
      [0x1f, RATIONAL, [[Math.round(accuracy * 100), 100]]]
    ];
    if (typeof heading === 'number') gpsTags.push([0x10, ASCII, ascii('M')], [0x11, RATIONAL, [[Math.round(heading * 100) % 36000, 100]]]);
    const main = (e, gps) => ifd([[0x0112, SHORT, [1]], [0x0131, ASCII, ascii('Sanwa GeoTag')], [0x0132, ASCII, ascii(local)], [0x8769, LONG, [e]], [0x8825, LONG, [gps]]], 8);
    const exifAt = 8 + main(0, 0).length;
    const exif = ifd(exifTags, exifAt);
    const gpsAt = exifAt + exif.length;
    const gps = ifd(gpsTags, gpsAt);
    const head = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8];
    const body = [...head, ...main(exifAt, gpsAt), ...exif, ...gps];
    const len = body.length + 2;
    return new Uint8Array([0xff, 0xe1, len >> 8, len & 255, ...body]);
  }

  window.GeoExif = {
    async addTo(blob, info) {
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if (head[0] !== 0xff || head[1] !== 0xd8) return blob;
      return new Blob([blob.slice(0, 2), buildSegment(info), blob.slice(2)], { type: 'image/jpeg' });
    }
  };
})();
