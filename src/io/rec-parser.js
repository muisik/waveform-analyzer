/**
 * UNI-T UTD2152S-E .REC Binary Parser
 * Observed layout from supplied sample recordings (not an official manufacturer specification).
 * Preserves all original raw codes, frame boundaries, BigInt timestamps, and unresolved header bytes.
 */

export const EXPECTED_REC_BYTE_LENGTH = 4208032;
export const EXPECTED_REC_CAPACITY = 1000;
export const EXPECTED_BLOCK_BYTE_LENGTH = 2104;
export const EXPECTED_HEADER_BYTE_LENGTH = 32;
export const EXPECTED_BLOCK_HEADER_BYTE_LENGTH = 504;
export const EXPECTED_SAMPLES_PER_FRAME = 1600;

export const SUPPORTED_V_PER_DIV = Object.freeze([
  0.001, 0.002, 0.005,
  0.01, 0.02, 0.05,
  0.1, 0.2, 0.5,
  1, 2, 5,
  10, 20, 50, 100
]);

/**
 * Compute FNV-1a 32-bit fingerprint of a byte array for fast provenance identification.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function computeByteFingerprint(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Check if a 2104-byte slot contains non-zero data (used to detect stale slots beyond validFrameCount).
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {boolean}
 */
function isSlotNonZero(bytes, offset) {
  const end = offset + EXPECTED_BLOCK_BYTE_LENGTH;
  for (let i = offset; i < end; i++) {
    if (bytes[i] !== 0) return true;
  }
  return false;
}

/**
 * Parse a UNI-T .rec binary buffer into a canonical Recording structure.
 * @param {ArrayBuffer | Uint8Array} inputBuffer
 * @param {string} fileName
 * @param {Object} [options]
 * @param {boolean} [options.isDemo=false]
 * @returns {Object} Canonical REC recording object
 */
export function parseREC(inputBuffer, fileName = 'unnamed.rec', options = {}) {
  if (!inputBuffer) {
    throw new Error('REC dosyası okunamadı: Boş veri tamponu.');
  }

  let buf;
  let byteView;
  if (inputBuffer instanceof ArrayBuffer) {
    buf = inputBuffer;
    byteView = new Uint8Array(buf);
  } else if (ArrayBuffer.isView(inputBuffer)) {
    byteView = new Uint8Array(inputBuffer.buffer, inputBuffer.byteOffset, inputBuffer.byteLength);
    buf = byteView.slice().buffer;
    byteView = new Uint8Array(buf);
  } else {
    throw new Error('REC dosyası okunamadı: Geçersiz ikili (binary) veri türü.');
  }

  const length = byteView.byteLength;
  if (length !== EXPECTED_REC_BYTE_LENGTH) {
    throw new Error(
      `Desteklenmeyen REC dosya boyutu (${length.toLocaleString('tr-TR')} bayt). ` +
      `Bu sürüm yalnızca doğrulanmış 4.208.032 baytlık UTD2152S-E kayıt düzenini destekler.`
    );
  }

  const dv = new DataView(buf);
  const capacity = dv.getUint16(22, true);
  const validFrameCount = dv.getUint16(24, true);

  if (capacity !== EXPECTED_REC_CAPACITY || validFrameCount < 1 || validFrameCount > capacity) {
    throw new Error(
      `REC başlık değerleri beklenen yapıda değil (kapasite: ${capacity}, geçerli kare: ${validFrameCount}).`
    );
  }

  const headerBytes = byteView.slice(0, EXPECTED_HEADER_BYTE_LENGTH);
  const baseTimestampNs = dv.getBigUint64(EXPECTED_HEADER_BYTE_LENGTH + 8, true);
  const frames = [];

  for (let i = 0; i < validFrameCount; i++) {
    const ch = [];
    for (let c = 0; c < 2; c++) {
      const blockOffset = EXPECTED_HEADER_BYTE_LENGTH + (c * EXPECTED_REC_CAPACITY + i) * EXPECTED_BLOCK_BYTE_LENGTH;
      const blockMarker = dv.getUint32(blockOffset, true);
      const pointCount = dv.getUint32(blockOffset + 108, true);

      if (blockMarker !== 1 || pointCount !== EXPECTED_SAMPLES_PER_FRAME) {
        throw new Error(
          `Geçersiz veya desteklenmeyen kare yapısı: Kare ${i + 1}, CH${c + 1} ` +
          `(marker=${blockMarker}, nokta=${pointCount}).`
        );
      }

      const rawScaleCode = dv.getUint16(blockOffset + 386, true);
      const scale = rawScaleCode / 1000;
      const offset = dv.getInt16(blockOffset + 398, true);

      if (!SUPPORTED_V_PER_DIV.includes(scale) || Math.abs(offset) > 512) {
        throw new Error(
          `Tanınmayan kanal kalibrasyonu: Kare ${i + 1}, CH${c + 1} ` +
          `(ölçek=${scale} V/div, ofset=${offset}).`
        );
      }

      const rawTimestampNs = dv.getBigUint64(blockOffset + 8, true);
      const deltaNs = rawTimestampNs - baseTimestampNs;
      const relativeTimeSec = Number(deltaNs) / 1e9;
      const rawSpanNs = dv.getBigUint64(blockOffset + 112, true);
      const channelSpanSec = Number(rawSpanNs) / 1e9;

      const blockHeaderBytes = byteView.slice(blockOffset, blockOffset + EXPECTED_BLOCK_HEADER_BYTE_LENGTH);
      const raw = byteView.slice(
        blockOffset + EXPECTED_BLOCK_HEADER_BYTE_LENGTH,
        blockOffset + EXPECTED_BLOCK_BYTE_LENGTH
      );

      ch.push({
        channelIndex: c,
        channelName: `CH${c + 1}`,
        blockOffset,
        blockMarker,
        pointCount,
        rawScaleCode,
        scale,
        offset,
        rawTimestampNs,
        relativeTimeSec,
        rawSpanNs,
        channelSpanSec,
        blockHeaderBytes,
        raw
      });
    }

    const span = ch[0].channelSpanSec;
    if (!Number.isFinite(span) || span <= 0 || span > 100) {
      throw new Error(`Zaman penceresi alanı doğrulanamadı: Kare ${i + 1} (span=${span}).`);
    }

    if (i > 0 && ch[0].rawTimestampNs <= frames[i - 1].ch[0].rawTimestampNs) {
      throw new Error(`Zaman alanı doğrulanamadı: Kare ${i + 1} zaman sayacı önceki kareden büyük değil.`);
    }

    const ch2MinusCh1Ns = Number(ch[1].rawTimestampNs - ch[0].rawTimestampNs);

    frames.push({
      frameIndex: i,
      frameNumber: i + 1,
      t: ch[0].relativeTimeSec,
      rawTimestampNs: ch[0].rawTimestampNs,
      span,
      rawSpanNs: ch[0].rawSpanNs,
      ch2MinusCh1Ns,
      ch2MinusCh1Us: ch2MinusCh1Ns / 1e3,
      ch
    });
  }

  // Count non-empty stale slots beyond validFrameCount (without parsing them as active data)
  let staleNonEmptySlotsCh1 = 0;
  let staleNonEmptySlotsCh2 = 0;
  for (let i = validFrameCount; i < capacity; i++) {
    const off1 = EXPECTED_HEADER_BYTE_LENGTH + i * EXPECTED_BLOCK_BYTE_LENGTH;
    const off2 = EXPECTED_HEADER_BYTE_LENGTH + (EXPECTED_REC_CAPACITY + i) * EXPECTED_BLOCK_BYTE_LENGTH;
    if (isSlotNonZero(byteView, off1)) staleNonEmptySlotsCh1++;
    if (isSlotNonZero(byteView, off2)) staleNonEmptySlotsCh2++;
  }

  return {
    name: fileName,
    kind: 'REC',
    unit: 'V',
    fs: null,
    isDemo: Boolean(options.isDemo),
    byteLength: length,
    fingerprint: computeByteFingerprint(byteView),
    capacity,
    validFrameCount,
    staleSlotInfo: {
      unusedSlotCount: capacity - validFrameCount,
      staleNonEmptySlotsCh1,
      staleNonEmptySlotsCh2
    },
    headerBytes,
    baseTimestampNs,
    frames
  };
}
