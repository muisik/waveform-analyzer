/**
 * Offline Finding Photo Preset Cropper & JPEG Compressor (src/export/photo-crop.js)
 *
 * Pure zero-dependency crop geometry + HTML5 canvas downscale/JPEG compression
 * locked to predefined layout-safe aspect-ratio presets so attached physical photos
 * embed crisply inside A4 PDF finding cards without ever distorting report geometry.
 */

// ContextRail: TASK-0020
// Invariant: Finding photo crops are strictly locked to predefined layout-safe aspect presets, clamped inside image bounds, and JPEG-compressed offline to keep single-file A4 PDF reports compact.
export const PHOTO_CROP_PRESETS = Object.freeze([
  Object.freeze({
    id: '4:3',
    ratio: 4 / 3,
    outWidth: 960,
    outHeight: 720,
    labelTr: '4:3 Standart',
    labelEn: '4:3 Standard'
  }),
  Object.freeze({
    id: '16:9',
    ratio: 16 / 9,
    outWidth: 1024,
    outHeight: 576,
    labelTr: '16:9 Geniş',
    labelEn: '16:9 Wide'
  }),
  Object.freeze({
    id: '1:1',
    ratio: 1,
    outWidth: 760,
    outHeight: 760,
    labelTr: '1:1 Kare',
    labelEn: '1:1 Square'
  })
]);

export const PHOTO_COMPRESSION_MODES = Object.freeze({
  high: Object.freeze({ id: 'high', quality: 0.88, maxBytes: 260 * 1024 }),
  balanced: Object.freeze({ id: 'balanced', quality: 0.78, maxBytes: 150 * 1024 }),
  compact: Object.freeze({ id: 'compact', quality: 0.64, maxBytes: 85 * 1024 })
});

export function getPhotoCropPreset(presetId) {
  return PHOTO_CROP_PRESETS.find(p => p.id === presetId) || PHOTO_CROP_PRESETS[0];
}

export function normalizePhotoRotation(deg) {
  const n = Math.round(Number(deg) || 0);
  const mod = ((n % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

/**
 * Compute deterministic source crop rectangle inside rotated image coordinates.
 * Guarantees 100% image coverage (no blank margins) and strict clamping inside bounds.
 */
export function computeCropSourceRect(naturalW, naturalH, presetId = '4:3', opts = {}) {
  const nw = Math.max(1, Number(naturalW) || 1);
  const nh = Math.max(1, Number(naturalH) || 1);
  const preset = getPhotoCropPreset(presetId);
  const rotationDeg = normalizePhotoRotation(opts.rotationDeg);
  const swapped = rotationDeg === 90 || rotationDeg === 270;
  const effW = swapped ? nh : nw;
  const effH = swapped ? nw : nh;

  const zoom = Math.max(1, Math.min(5, Number(opts.zoom) || 1));
  const panX = Math.max(-1, Math.min(1, Number(opts.panX) || 0));
  const panY = Math.max(-1, Math.min(1, Number(opts.panY) || 0));

  // Maximal centered crop matching preset.ratio inside [effW, effH] at zoom = 1
  const imgRatio = effW / effH;
  let baseCropW;
  let baseCropH;
  if (imgRatio >= preset.ratio) {
    baseCropH = effH;
    baseCropW = effH * preset.ratio;
  } else {
    baseCropW = effW;
    baseCropH = effW / preset.ratio;
  }

  const sw = Math.max(1, baseCropW / zoom);
  const sh = Math.max(1, baseCropH / zoom);
  const maxTravelX = Math.max(0, effW - sw);
  const maxTravelY = Math.max(0, effH - sh);
  const sx = Math.max(0, Math.min(maxTravelX, maxTravelX * 0.5 + panX * (maxTravelX * 0.5)));
  const sy = Math.max(0, Math.min(maxTravelY, maxTravelY * 0.5 + panY * (maxTravelY * 0.5)));

  return {
    presetId: preset.id,
    ratio: preset.ratio,
    outWidth: preset.outWidth,
    outHeight: preset.outHeight,
    naturalW: nw,
    naturalH: nh,
    effW,
    effH,
    rotationDeg,
    zoom,
    panX,
    panY,
    sx,
    sy,
    sw,
    sh,
    maxTravelX,
    maxTravelY
  };
}

export function estimateDataUrlByteLength(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return 0;
  const b64 = dataUrl.slice(idx + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

export function formatPhotoByteSize(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${Math.round(b)} B`;
}

export function normalizeFindingPhoto(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const url = typeof raw.dataUrl === 'string' ? raw.dataUrl.trim() : '';
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)) return null;
  const preset = getPhotoCropPreset(raw.presetId);
  const w = Number.isFinite(Number(raw.width)) && Number(raw.width) > 0 ? Math.round(Number(raw.width)) : preset.outWidth;
  const h = Number.isFinite(Number(raw.height)) && Number(raw.height) > 0 ? Math.round(Number(raw.height)) : preset.outHeight;
  const byteLength = Number.isFinite(Number(raw.byteLength)) && Number(raw.byteLength) > 0
    ? Math.round(Number(raw.byteLength))
    : estimateDataUrlByteLength(url);
  return {
    dataUrl: url,
    presetId: preset.id,
    ratio: preset.ratio,
    width: w,
    height: h,
    byteLength,
    originalByteLength: Number.isFinite(Number(raw.originalByteLength)) ? Math.round(Number(raw.originalByteLength)) : byteLength,
    compressionMode: PHOTO_COMPRESSION_MODES[raw.compressionMode] ? raw.compressionMode : 'balanced',
    quality: Number.isFinite(Number(raw.quality)) ? Number(raw.quality) : 0.78,
    caption: typeof raw.caption === 'string' ? raw.caption.trim().slice(0, 140) : '',
    fileName: typeof raw.fileName === 'string' ? raw.fileName.trim().slice(0, 120) : ''
  };
}

/**
 * Render an image onto an offscreen canvas rotated by 0/90/180/270 deg,
 * crop strictly to the computed preset rect, and export a compressed JPEG data URL.
 */
export function renderCroppedPhotoToCanvas(imgEl, targetCanvas, presetId = '4:3', opts = {}) {
  const nw = imgEl.naturalWidth || imgEl.width || 1;
  const nh = imgEl.naturalHeight || imgEl.height || 1;
  const rect = computeCropSourceRect(nw, nh, presetId, opts);
  const outW = opts.previewWidth || rect.outWidth;
  const outH = opts.previewHeight || rect.outHeight;

  targetCanvas.width = outW;
  targetCanvas.height = outH;
  const ctx = targetCanvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scaleX = outW / rect.sw;
  const scaleY = outH / rect.sh;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.translate(-rect.sx, -rect.sy);

  // Draw the source image into the rotated [0..effW, 0..effH] coordinate frame
  if (rect.rotationDeg === 90) {
    ctx.translate(rect.effW, 0);
    ctx.rotate(Math.PI / 2);
  } else if (rect.rotationDeg === 180) {
    ctx.translate(rect.effW, rect.effH);
    ctx.rotate(Math.PI);
  } else if (rect.rotationDeg === 270) {
    ctx.translate(0, rect.effH);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(imgEl, 0, 0, nw, nh);
  ctx.restore();

  return rect;
}

/**
 * Produce the final compressed JPEG data URL for PDF embedding, stepping JPEG quality down
 * automatically if the encoded payload exceeds the chosen compression mode's byte ceiling.
 */
export function exportCompressedCroppedPhoto(imgEl, presetId = '4:3', opts = {}) {
  const mode = PHOTO_COMPRESSION_MODES[opts.compressionMode] || PHOTO_COMPRESSION_MODES.balanced;
  const canvas = document.createElement('canvas');
  const rect = renderCroppedPhotoToCanvas(imgEl, canvas, presetId, opts);

  let q = mode.quality;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  let byteLength = estimateDataUrlByteLength(dataUrl);

  while (byteLength > mode.maxBytes && q > 0.46) {
    q = Math.max(0.45, Number((q - 0.08).toFixed(2)));
    dataUrl = canvas.toDataURL('image/jpeg', q);
    byteLength = estimateDataUrlByteLength(dataUrl);
  }

  return normalizeFindingPhoto({
    dataUrl,
    presetId: rect.presetId,
    width: rect.outWidth,
    height: rect.outHeight,
    byteLength,
    originalByteLength: opts.originalByteLength || byteLength,
    compressionMode: mode.id,
    quality: q,
    caption: opts.caption || '',
    fileName: opts.fileName || ''
  });
}
