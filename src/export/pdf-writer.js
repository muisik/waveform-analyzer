/**
 * Offline Pure-JS PDF 1.4 Writer (src/export/pdf-writer.js)
 *
 * Encodes one or more A4 technical report pages (rendered as crisp HiDPI JPEG buffers)
 * into a self-contained, standards-compliant PDF 1.4 binary Uint8Array without any
 * external CDN, server, or third-party PDF library.
 */

function asciiBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function escapePdfString(str) {
  if (!str) return '';
  // Normalize non-ASCII to printable ASCII for standard PDF Info metadata strings
  const mapTr = {
    ğ: 'g', Ğ: 'G', ü: 'u', Ü: 'U', ş: 's', Ş: 'S',
    ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ç: 'c', Ç: 'C',
    '—': '-', '–': '-', '·': '*', '→': '->', '←': '<-', '↔': '<->', '≥': '>=', '≤': '<='
  };
  let normalized = '';
  for (let i = 0; i < String(str).length; i++) {
    const ch = str[i];
    const mapped = mapTr[ch] || ch;
    const code = mapped.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      normalized += mapped;
    } else if (code > 126) {
      normalized += '?';
    }
  }
  return normalized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Decode a `data:image/jpeg;base64,...` URI into raw JPEG bytes.
 * @param {string} dataUrl
 * @returns {Uint8Array}
 */
export function dataUrlToUint8Array(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/**
 * Encode A4 rasterized JPEG pages into a valid PDF 1.4 document.
 * @param {Array<{ jpegBytes: Uint8Array, widthPx: number, heightPx: number }>} pages
 * @param {{ title?: string, subject?: string, author?: string, creator?: string }} [meta]
 * @returns {Uint8Array}
 */
export function encodeImagesToPdfBytes(pages, meta = {}) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('PDF olusturmak icin en az bir sayfa gereklidir.');
  }

  const pageWidthPt = 595.28; // A4 width (210 mm)
  const pageHeightPt = 841.89; // A4 height (297 mm)

  const objects = []; // 1-based via index + 1
  const addObj = parts => {
    objects.push(parts);
    return objects.length;
  };

  // Reserve obj 1 = Catalog, obj 2 = Pages, obj 3 = Info
  addObj([]); // 1
  addObj([]); // 2
  addObj([
    asciiBytes(
      `<< /Title (${escapePdfString(meta.title || 'Waveform Analyzer Report')}) ` +
        `/Subject (${escapePdfString(meta.subject || 'Technical Waveform Inspection Evidence')}) ` +
        `/Author (${escapePdfString(meta.author || 'Waveform Analyzer')}) ` +
        `/Creator (${escapePdfString(meta.creator || 'Waveform Analyzer v1.0.0 (Offline)')}) ` +
        `/Producer (Waveform Analyzer Pure-JS PDF 1.4) >>`
    )
  ]); // 3

  const pageObjNums = [];

  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i];
    if (!pg || !pg.jpegBytes || pg.jpegBytes.length === 0) {
      throw new Error(`Sayfa ${i + 1} goruntusu bos.`);
    }

    const imgNum = addObj([
      asciiBytes(
        `<< /Type /XObject /Subtype /Image /Width ${pg.widthPx} /Height ${pg.heightPx} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`
      ),
      pg.jpegBytes,
      asciiBytes('\nendstream')
    ]);

    const contentStream = `q\n${pageWidthPt.toFixed(2)} 0 0 ${pageHeightPt.toFixed(2)} 0 0 cm\n/Im1 Do\nQ\n`;
    const contentBytes = asciiBytes(contentStream);
    const contentNum = addObj([
      asciiBytes(`<< /Length ${contentBytes.length} >>\nstream\n`),
      contentBytes,
      asciiBytes('\nendstream')
    ]);

    const pageNum = addObj([
      asciiBytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt.toFixed(2)} ${pageHeightPt.toFixed(2)}] ` +
          `/Resources << /XObject << /Im1 ${imgNum} 0 R >> >> /Contents ${contentNum} 0 R >>`
      )
    ]);
    pageObjNums.push(pageNum);
  }

  objects[0] = [asciiBytes('<< /Type /Catalog /Pages 2 0 R >>')];
  objects[1] = [
    asciiBytes(`<< /Type /Pages /Count ${pageObjNums.length} /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] >>`)
  ];

  // Assemble file with exact byte offsets for xref table
  const chunks = [];
  let cursor = 0;
  const pushBytes = u8 => {
    chunks.push(u8);
    cursor += u8.length;
  };
  const pushAscii = s => pushBytes(asciiBytes(s));

  pushAscii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets = [0]; // obj 0 free
  for (let idx = 0; idx < objects.length; idx++) {
    offsets.push(cursor);
    pushAscii(`${idx + 1} 0 obj\n`);
    for (const part of objects[idx]) pushBytes(part);
    pushAscii('\nendobj\n');
  }

  const xrefOffset = cursor;
  pushAscii(`xref\n0 ${objects.length + 1}\n`);
  pushAscii('0000000000 65535 f \r\n');
  for (let i = 1; i < offsets.length; i++) {
    pushAscii(`${String(offsets[i]).padStart(10, '0')} 00000 n \r\n`);
  }

  pushAscii(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const total = new Uint8Array(cursor);
  let pos = 0;
  for (const ch of chunks) {
    total.set(ch, pos);
    pos += ch.length;
  }
  return total;
}
