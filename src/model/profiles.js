/**
 * Healthy Reference Profiles & Wiper Voltage-to-Stroke Geometry (Sections 6 & 7)
 *
 * Principles:
 *   - Linear potentiometer relation applies strictly to the Wiper Output (`wiper`) channel:
 *       DeltaV = Vspan * Deltax / L
 *       Deltax = DeltaV * L / Vspan
 *   - Noise channel voltage is NEVER directly converted into mechanical position error because its
 *     electrical coupling scheme and transfer function are unverified.
 *   - Provides an extensible structure to create, compare, and store healthy baseline profiles per product/stroke.
 */

import {
  normalizeLang,
  formatEquivPositionText,
  formatResolvedRangeLabel
} from '../i18n/translations.js';

/**
 * Resolve effective Wiper voltage span [vMinV, vMaxV] cleanly without guessing unverified limits.
 * User-entered Vmin/Vmax (or legacy fullScaleV) takes priority; provisionalRange is marked explicitly.
 */
export function resolveVoltageSpanConfig(productConfig, provisionalRange = null, lang = 'tr') {
  const l = normalizeLang(lang);
  const cfg = productConfig || {};
  const hasMin = cfg.vMinV !== null && cfg.vMinV !== undefined && Number.isFinite(Number(cfg.vMinV));
  const hasMax = cfg.vMaxV !== null && cfg.vMaxV !== undefined && Number.isFinite(Number(cfg.vMaxV));
  const strokeMm = Number.isFinite(Number(cfg.strokeMm)) && Number(cfg.strokeMm) > 0 ? Number(cfg.strokeMm) : null;
  const strokeReversed = Boolean(cfg.strokeReversed);

  if (hasMin && hasMax && Number(cfg.vMaxV) > Number(cfg.vMinV)) {
    const vMinV = Number(cfg.vMinV);
    const vMaxV = Number(cfg.vMaxV);
    const res = {
      usable: true,
      vMinV,
      vMaxV,
      vSpanV: vMaxV - vMinV,
      strokeMm,
      strokeReversed,
      rangeSource: 'user_verified'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  const fsV = Number(cfg.fullScaleV);
  if (Number.isFinite(fsV) && fsV > 0) {
    const vMinV = hasMin ? Number(cfg.vMinV) : 0;
    const vMaxV = vMinV + fsV;
    const res = {
      usable: true,
      vMinV,
      vMaxV,
      vSpanV: fsV,
      strokeMm,
      strokeReversed,
      rangeSource: 'user_verified'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  if (provisionalRange && provisionalRange.usable && Number.isFinite(provisionalRange.vSpanV) && provisionalRange.vSpanV > 0) {
    const res = {
      usable: true,
      vMinV: provisionalRange.vMinV,
      vMaxV: provisionalRange.vMaxV,
      vSpanV: provisionalRange.vSpanV,
      strokeMm,
      strokeReversed,
      rangeSource: 'provisional_inferred'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  const res = {
    usable: false,
    vMinV: null,
    vMaxV: null,
    vSpanV: null,
    strokeMm,
    strokeReversed,
    rangeSource: 'undetermined'
  };
  res.rangeLabel = formatResolvedRangeLabel(res, l);
  return res;
}

/**
 * Compute %FS and equivalent position fluctuation (mm) ONLY when applicable (Wiper role).
 */
export function computeEquivalentPosition(deltaMv, productConfig, channelRole = 'wiper', lang = 'tr') {
  const l = normalizeLang(lang);
  if (channelRole === 'noise' || channelRole === 'reference') {
    return {
      pctFs: null,
      equivMm: null,
      exceedsTolerance: false,
      suppressedForRole: true,
      formattedText: ''
    };
  }

  if (!productConfig || !Number.isFinite(deltaMv)) {
    return { pctFs: null, equivMm: null, exceedsTolerance: false, suppressedForRole: false, formattedText: '' };
  }
  const resolved = resolveVoltageSpanConfig(productConfig, null, l);
  const fsV = resolved.usable ? resolved.vSpanV : Number(productConfig.fullScaleV);
  const strokeMm = Number(productConfig.strokeMm);
  const tolMv = Number(productConfig.toleranceMv);

  const hasFs = Number.isFinite(fsV) && fsV > 0;
  const hasStroke = Number.isFinite(strokeMm) && strokeMm > 0;
  const hasTol = Number.isFinite(tolMv) && tolMv > 0;

  const pctFs = hasFs ? (deltaMv / (fsV * 1000)) * 100 : null;
  const equivMm = hasFs && hasStroke ? (deltaMv / (fsV * 1000)) * strokeMm : null;
  const exceedsTolerance = hasTol ? deltaMv > tolMv : false;

  return {
    pctFs,
    equivMm,
    exceedsTolerance,
    suppressedForRole: false,
    formattedText: formatEquivPositionText({ pctFs, equivMm, exceedsTolerance, tolMv: hasTol ? tolMv : null }, l)
  };
}

/**
 * Estimate stroke position & percentage for a Wiper voltage value without silently clamping out-of-range values.
 * Formula: PositionPercent = 100 * (V - Vmin) / (Vmax - Vmin) (or reversed: 100 * (Vmax - V) / (Vmax - Vmin)).
 * @param {number} voltageV
 * @param {Object} productConfig
 * @param {Object | null} [provisionalRange=null]
 * @param {string} [lang='tr']
 */
export function estimateStrokePosition(voltageV, productConfig, provisionalRange = null, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!Number.isFinite(voltageV)) {
    return {
      pctStroke: null,
      estMm: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      label: ''
    };
  }

  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange, l);
  if (!resolved.usable) {
    return {
      pctStroke: null,
      estMm: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      label: ''
    };
  }

  const rawRatio = resolved.strokeReversed
    ? (resolved.vMaxV - voltageV) / resolved.vSpanV
    : (voltageV - resolved.vMinV) / resolved.vSpanV;
  const pctStroke = rawRatio * 100;
  const outOfRange = pctStroke < -0.05 ? 'below' : pctStroke > 100.05 ? 'above' : null;
  const estMm = resolved.strokeMm !== null ? (resolved.strokeMm * pctStroke) / 100 : null;

  const provisionalPrefix =
    resolved.rangeSource === 'provisional_inferred'
      ? l === 'en'
        ? 'Provisional ~'
        : 'Geçici ~'
      : l === 'en'
        ? 'Approx. '
        : 'Yaklaşık ';
  const oorTag = outOfRange ? (l === 'en' ? ' [Out of range]' : ' [Aralık dışı]') : '';
  const pctStr = l === 'en' ? `${pctStroke.toFixed(1).replace(/\.0$/, '')}%` : `%${pctStroke.toFixed(1).replace(/\.0$/, '')}`;
  const mmStr = estMm !== null ? ` / ${estMm.toFixed(1).replace(/\.0$/, '')} mm` : '';
  const wordStroke = l === 'en' ? 'stroke' : 'strok';

  return {
    pctStroke,
    estMm,
    outOfRange,
    rangeSource: resolved.rangeSource,
    vMinV: resolved.vMinV,
    vMaxV: resolved.vMaxV,
    strokeReversed: resolved.strokeReversed,
    label: `${provisionalPrefix}${pctStr} ${wordStroke}${mmStr}${oorTag}`
  };
}

function channelSummaryFromBaselines(channelIndex, base, role) {
  if (!base) return null;
  const medRawP90 = base.medianRawP90Mv ?? base.medianP90Mv;
  const p95RawP90 = base.p95RawP90Mv ?? base.p95P90Mv;
  return {
    channelIndex,
    role,
    stepMv: base.typicalStepMv ?? null,
    medianP90Mv: medRawP90,
    p95P90Mv: p95RawP90,
    medianRawP90Mv: medRawP90,
    p95RawP90Mv: p95RawP90,
    maxRawP90Mv: base.maxRawP90Mv ?? null,
    medianQuadP90Mv: base.medianQuadP90Mv,
    p95QuadP90Mv: base.p95QuadP90Mv,
    maxQuadP90Mv: base.maxQuadP90Mv ?? null,
    medianPpMv: base.medianPpMv,
    p95PpMv: base.p95PpMv,
    maxPpMv: base.maxPpMv,
    medianRawPpMv: base.medianRawPpMv ?? base.medianPpMv,
    p95RawPpMv: base.p95RawPpMv ?? base.p95PpMv,
    maxRawPpMv: base.maxRawPpMv ?? base.maxPpMv,
    medianQuadPpMv: base.medianQuadPpMv ?? base.medianPpMv,
    p95QuadPpMv: base.p95QuadPpMv ?? base.p95PpMv,
    maxQuadPpMv: base.maxQuadPpMv ?? base.maxPpMv
  };
}

/**
 * Standard linear potentiometer stroke lengths (mm) and 4 stroke brackets.
 */
export const STANDARD_STROKES_MM = Object.freeze([
  30, 50, 75, 100, 125, 130, 150, 175, 200, 225, 250, 275, 300,
  325, 350, 375, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 1000, 1250
]);

export const STROKE_GROUPS = Object.freeze([
  { id: 'g_0_300', minMm: 0, maxMm: 300, labelTr: '0 – 300 mm', labelEn: '0 – 300 mm' },
  { id: 'g_301_500', minMm: 300, maxMm: 500, labelTr: '301 – 500 mm', labelEn: '301 – 500 mm' },
  { id: 'g_501_1250', minMm: 500, maxMm: 1250, labelTr: '501 – 1250 mm', labelEn: '501 – 1250 mm' },
  { id: 'g_1251_plus', minMm: 1250, maxMm: Infinity, labelTr: '1251+ mm (1250–2000+)', labelEn: '1251+ mm (1250–2000+)' }
]);

export function getStrokeGroupId(strokeMm) {
  const s = Number(strokeMm);
  if (!Number.isFinite(s) || s <= 0) return null;
  if (s <= 300) return 'g_0_300';
  if (s <= 500) return 'g_301_500';
  if (s <= 1250) return 'g_501_1250';
  return 'g_1251_plus';
}

export function getStrokeGroupMeta(strokeOrGroupId, lang = 'tr') {
  const l = normalizeLang(lang);
  const gid = typeof strokeOrGroupId === 'string' && STROKE_GROUPS.some(g => g.id === strokeOrGroupId)
    ? strokeOrGroupId
    : getStrokeGroupId(strokeOrGroupId);
  const g = STROKE_GROUPS.find(x => x.id === gid) || null;
  if (!g) return null;
  return { ...g, label: l === 'en' ? g.labelEn : g.labelTr };
}

function medianNumList(arr) {
  const nums = arr.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function aggregateChannelStatsList(list, fallbackRole) {
  const valid = list.filter(s => s && typeof s === 'object');
  if (!valid.length) return null;
  const keys = [
    'stepMv',
    'medianP90Mv',
    'p95P90Mv',
    'medianRawP90Mv',
    'p95RawP90Mv',
    'maxRawP90Mv',
    'medianQuadP90Mv',
    'p95QuadP90Mv',
    'maxQuadP90Mv',
    'medianPpMv',
    'p95PpMv',
    'maxPpMv',
    'medianRawPpMv',
    'p95RawPpMv',
    'maxRawPpMv',
    'medianQuadPpMv',
    'p95QuadPpMv',
    'maxQuadPpMv'
  ];
  const out = { channelIndex: valid[0].channelIndex ?? 0, role: valid[0].role || fallbackRole };
  for (const k of keys) {
    out[k] = medianNumList(valid.map(s => Number(s[k])).filter(v => Number.isFinite(v)));
  }
  return out;
}

/**
 * Build an extensible Healthy Reference Profile directly from a verified healthy RecordingSession.
 * Enforces mandatory positive strokeMm when meta.requireStroke is set.
 */
export function buildReferenceProfileFromSession(session, meta = {}) {
  const l = normalizeLang(meta.lang || 'tr');
  const rec = session.recording;
  const roles = session.effectiveRoles;
  const baselines = (session.candidateScan && session.candidateScan.channelBaselines) || [];

  const rawStroke = meta.strokeMm !== undefined && meta.strokeMm !== null && meta.strokeMm !== ''
    ? meta.strokeMm
    : session.productConfig?.strokeMm;
  const parsedStroke = Number(rawStroke);
  const validStroke = Number.isFinite(parsedStroke) && parsedStroke > 0 ? parsedStroke : null;
  if (meta.requireStroke && validStroke === null) {
    throw new Error(
      l === 'en'
        ? 'Stroke length (mm) is required to save a healthy reference profile.'
        : 'Sağlam referans profili kaydetmek için Strok (mm) değeri zorunludur.'
    );
  }

  let noiseStats = null;
  let wiperStats = null;
  for (let c = 0; c < 2; c++) {
    const r = roles[c];
    const sum = channelSummaryFromBaselines(c, baselines[c], r);
    if (!sum) continue;
    if (r === 'noise' || r === 'reference') noiseStats = sum;
    else if (r === 'wiper') wiperStats = sum;
  }

  if (!noiseStats && !wiperStats) {
    throw new Error(
      l === 'en'
        ? 'Could not extract baseline noise/wiper statistics from this recording. Check Channel Roles in Section 1.'
        : 'Bu kayıttan temel Noise/Cetvel istatistiği çıkarılamadı. Bölüm 1 içindeki kanal rollerini kontrol edin.'
    );
  }

  const baseName = rec.name.replace(/\.[^.]+$/, '');
  const cleanName = String(meta.name || '').trim() || `${baseName}${validStroke ? ' · ' + validStroke + ' mm' : ''}`.trim();
  const suffix = Math.random().toString(36).slice(2, 6);

  return {
    schemaVersion: 2,
    id: meta.id || `ref_${rec.fingerprint}_${Date.now()}_${suffix}`,
    name: cleanName,
    strokeMm: validStroke,
    strokeGroupId: validStroke ? getStrokeGroupId(validStroke) : null,
    fullScaleV: Number.isFinite(Number(meta.fullScaleV)) ? Number(meta.fullScaleV) : session.productConfig?.fullScaleV || null,
    testProfile: meta.testProfile || 'Standart 50 ms/div, DC/Noise kontrol',
    sourceRecordingName: rec.name,
    sourceFingerprint: rec.fingerprint,
    createdAt: meta.createdAt || new Date().toISOString(),
    noiseStats,
    wiperStats
  };
}

/**
 * Compute an averaged composite reference profile across multiple saved profiles in a stroke group.
 */
export function buildGroupAverageProfile(groupId, groupProfiles = [], lang = 'tr') {
  const l = normalizeLang(lang);
  const meta = STROKE_GROUPS.find(g => g.id === groupId);
  const valid = (Array.isArray(groupProfiles) ? groupProfiles : []).filter(p => p && (p.noiseStats || p.wiperStats));
  if (!meta || !valid.length) return null;
  const repStroke = medianNumList(valid.map(p => Number(p.strokeMm)));
  const lbl = l === 'en' ? meta.labelEn : meta.labelTr;
  return {
    schemaVersion: 2,
    id: `avg_${groupId}`,
    isGroupAverage: true,
    sourceCount: valid.length,
    name: l === 'en' ? `${lbl} Group Average (${valid.length})` : `${lbl} Grup Ortalaması (${valid.length} kayıt)`,
    strokeMm: repStroke,
    strokeGroupId: groupId,
    sourceRecordingName: valid.map(p => p.name).join(', '),
    createdAt: valid[0].createdAt || new Date().toISOString(),
    noiseStats: aggregateChannelStatsList(valid.map(p => p.noiseStats), 'noise'),
    wiperStats: aggregateChannelStatsList(valid.map(p => p.wiperStats), 'wiper')
  };
}

/**
 * Normalize a stored profile entry loaded from disk JSON or localStorage.
 */
export function normalizeStoredReferenceProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hasStats = (raw.noiseStats && typeof raw.noiseStats === 'object') || (raw.wiperStats && typeof raw.wiperStats === 'object');
  if (!hasStats) return null;
  const s = Number(raw.strokeMm);
  const validStroke = Number.isFinite(s) && s > 0 ? s : null;
  const cleanName = String(raw.name || '').trim();
  if (!cleanName || validStroke === null) return null;
  return {
    schemaVersion: 2,
    id: String(raw.id || `ref_st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    name: cleanName,
    strokeMm: validStroke,
    strokeGroupId: getStrokeGroupId(validStroke),
    fullScaleV: Number.isFinite(Number(raw.fullScaleV)) && Number(raw.fullScaleV) > 0 ? Number(raw.fullScaleV) : null,
    testProfile: typeof raw.testProfile === 'string' ? raw.testProfile : '',
    sourceRecordingName: typeof raw.sourceRecordingName === 'string' ? raw.sourceRecordingName : cleanName,
    sourceFingerprint: typeof raw.sourceFingerprint === 'string' ? raw.sourceFingerprint : 'stored',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    noiseStats: raw.noiseStats || null,
    wiperStats: raw.wiperStats || null
  };
}

/**
 * Serialize a single Healthy Reference Profile to portable JSON for archiving/sharing across benches.
 */
export function exportReferenceProfileJson(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('Reference profile object is required.');
  }
  return JSON.stringify(
    {
      schemaVersion: 2,
      wfReferenceProfile: 1,
      ...profile,
      strokeGroupId: profile.strokeGroupId || (profile.strokeMm ? getStrokeGroupId(profile.strokeMm) : null)
    },
    null,
    2
  );
}

/**
 * Serialize a batch of Healthy Reference Profiles into one portable JSON library.
 */
export function exportReferenceLibraryJson(profiles = []) {
  const valid = (Array.isArray(profiles) ? profiles : [])
    .filter(p => p && typeof p === 'object' && !p.isGroupAverage && (p.noiseStats || p.wiperStats));
  return JSON.stringify(
    {
      schemaVersion: 2,
      wfReferenceLibrary: 1,
      exportedAt: new Date().toISOString(),
      count: valid.length,
      profiles: valid.map(p => ({
        ...p,
        strokeGroupId: p.strokeGroupId || (p.strokeMm ? getStrokeGroupId(p.strokeMm) : null)
      }))
    },
    null,
    2
  );
}

/**
 * Validate and import single or batch reference entries from JSON or JSONL text.
 * Supports single object, `{ profiles: [...] }`, raw JSON array, or line-delimited JSONL.
 */
export function parseImportedReferenceEntries(rawText, opts = {}) {
  const l = normalizeLang(opts.lang || 'tr');
  const requireStroke = opts.requireStroke !== false;
  const requireName = opts.requireName !== false;
  const text = String(rawText || '').trim();
  if (!text) {
    throw new Error(l === 'en' ? 'Reference file is empty.' : 'Referans dosyası boş.');
  }

  let items = null;
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.profiles)) items = parsed.profiles;
      else if (Array.isArray(parsed.referenceProfiles)) items = parsed.referenceProfiles;
      else items = [parsed];
    } else {
      throw new Error(l === 'en' ? 'Reference JSON must be an object or array.' : 'Referans JSON bir nesne veya dizi olmalıdır.');
    }
  } catch (jsonErr) {
    // Support newline-delimited JSONL if multi-line JSON objects were supplied
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every(ln => ln.startsWith('{'))) {
      try {
        items = lines.map(ln => JSON.parse(ln));
      } catch (jsonlErr) {
        throw new Error(
          l === 'en' ? `Invalid reference JSON/JSONL file: ${jsonlErr.message}` : `Geçersiz referans JSON/JSONL dosyası: ${jsonlErr.message}`
        );
      }
    } else {
      throw new Error(
        l === 'en' ? `Invalid reference JSON file: ${jsonErr.message}` : `Geçersiz referans JSON dosyası: ${jsonErr.message}`
      );
    }
  }

  if (!items || !items.length) {
    throw new Error(l === 'en' ? 'No reference entries found in JSON.' : 'JSON içinde referans kaydı bulunamadı.');
  }

  const normalized = [];
  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(l === 'en' ? `Invalid entry #${i + 1} in reference file.` : `Referans dosyasındaki #${i + 1} numaralı kayıt geçersiz.`);
    }
    const hasStats =
      (entry.noiseStats && typeof entry.noiseStats === 'object') ||
      (entry.wiperStats && typeof entry.wiperStats === 'object');
    if (!hasStats) {
      throw new Error(
        l === 'en'
          ? 'Reference profile JSON does not contain channel baseline statistics (noiseStats / wiperStats).'
          : 'Referans profili JSON içinde kanal referans istatistikleri (noiseStats / wiperStats) bulunamadı.'
      );
    }

    const override = i === 0 && opts.overrideName ? String(opts.overrideName).trim() : '';
    const rawName = String(override || entry.name || '').trim();
    if (requireName && !rawName) {
      throw new Error(
        l === 'en'
          ? `Entry #${i + 1} is missing mandatory 'name' field.`
          : `#${i + 1} numaralı kayıtta zorunlu 'name' (Ad) alanı eksik.`
      );
    }

    const rawStroke = entry.strokeMm !== undefined && entry.strokeMm !== null && entry.strokeMm !== ''
      ? entry.strokeMm
      : opts.fallbackStrokeMm;
    const strokeNum = Number(rawStroke);
    const validStroke = Number.isFinite(strokeNum) && strokeNum > 0 ? strokeNum : null;
    if (requireStroke && validStroke === null) {
      throw new Error(
        l === 'en'
          ? `Entry #${i + 1} ("${rawName || 'unnamed'}") is missing mandatory positive 'strokeMm' (Stroke mm).`
          : `#${i + 1} numaralı kayıtta ("${rawName || 'adsız'}") zorunlu pozitif 'strokeMm' (Strok mm) değeri eksik.`
      );
    }

    const fsNum = Number(entry.fullScaleV);
    normalized.push({
      schemaVersion: 2,
      id: `ref_imp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      name: rawName || (l === 'en' ? 'Imported Reference' : 'İçe Aktarılan Referans'),
      strokeMm: validStroke,
      strokeGroupId: validStroke ? getStrokeGroupId(validStroke) : null,
      fullScaleV: Number.isFinite(fsNum) && fsNum > 0 ? fsNum : null,
      testProfile: typeof entry.testProfile === 'string' ? entry.testProfile : '',
      sourceRecordingName: typeof entry.sourceRecordingName === 'string' ? entry.sourceRecordingName : (rawName || 'imported.json'),
      sourceFingerprint: typeof entry.sourceFingerprint === 'string' ? entry.sourceFingerprint : 'imported',
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
      noiseStats: entry.noiseStats || null,
      wiperStats: entry.wiperStats || null
    });
  }
  return normalized;
}

/**
 * Validate and import a single Healthy Reference Profile from exported JSON text.
 */
export function parseImportedReferenceProfile(jsonText, overrideName = '', lang = 'tr', opts = {}) {
  const list = parseImportedReferenceEntries(jsonText, {
    overrideName,
    lang,
    requireStroke: opts.requireStroke ?? false,
    requireName: opts.requireName ?? false,
    fallbackStrokeMm: opts.fallbackStrokeMm
  });
  return list[0];
}

/**
 * Evaluate Layer B (Comparison against selected Verified Healthy Reference Profile).
 */
export function isExactSelfReferenceMatch(referenceProfile, channelBaselines, effectiveRoles, recordingFingerprint) {
  if (!referenceProfile || referenceProfile.isGroupAverage || !recordingFingerprint) return false;
  if (!referenceProfile.sourceFingerprint || referenceProfile.sourceFingerprint !== recordingFingerprint) return false;
  let checked = 0;
  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const base = channelBaselines && channelBaselines[c];
    const refStats =
      role === 'noise' || role === 'reference'
        ? referenceProfile.noiseStats
        : role === 'wiper'
          ? referenceProfile.wiperStats
          : null;
    if (!base || !refStats) continue;
    const curMed = role === 'wiper' ? base.medianQuadP90Mv : (base.medianRawP90Mv ?? base.medianP90Mv);
    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : (refStats.medianRawP90Mv ?? refStats.medianP90Mv);
    const curP95 = role === 'wiper' ? base.p95QuadP90Mv : (base.p95RawP90Mv ?? base.p95P90Mv);
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : (refStats.p95RawP90Mv ?? refStats.p95P90Mv);
    if (Math.abs((curMed || 0) - (refMed || 0)) > 0.5 || Math.abs((curP95 || 0) - (refP95 || 0)) > 0.5) {
      return false;
    }
    checked++;
  }
  return checked > 0;
}

export function evaluateAgainstReferenceProfile(
  channelBaselines,
  effectiveRoles,
  referenceProfile,
  productConfig,
  lang = 'tr',
  recordingFingerprint = null
) {
  const l = normalizeLang(lang);
  const strokeMm = Number(productConfig && productConfig.strokeMm);
  const isLongStroke = Number.isFinite(strokeMm) && strokeMm >= 300;

  if (!referenceProfile) {
    return {
      hasReference: false,
      status: 'unverified_no_reference',
      label: l === 'en' ? 'No verified reference profile selected' : 'Doğrulanmış referans profili seçilmedi',
      detail:
        isLongStroke
          ? l === 'en'
            ? `Long-stroke product (${strokeMm} mm) — inspect if persistent elevated ripple exists; no fault decision is made without a verified healthy reference.`
            : `Uzun stroklu ürün (${strokeMm} mm) — kalıcı yüksek dalgalanma varsa incelenmelidir; ancak doğrulanmış sağlam referans profili olmadan kesin arıza kararı üretilmez.`
          : l === 'en'
            ? 'No verified healthy reference measurement is loaded for this product family/stroke; analysis relies on in-recording adaptive stability (Layer A).'
            : 'Bu ürün ailesi ve strok grubu için doğrulanmış sağlam referans ölçümü yüklü değil; analiz yalnızca kayıt içi adaptif stabilite (Katman A) temelinde çalıştı.',
      comparisons: []
    };
  }

  const isExactSelfRef = isExactSelfReferenceMatch(
    referenceProfile,
    channelBaselines,
    effectiveRoles,
    recordingFingerprint
  );

  const comparisons = [];
  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const base = channelBaselines[c];
    if (!base) continue;
    const refStats =
      role === 'noise' || role === 'reference'
        ? referenceProfile.noiseStats
        : role === 'wiper'
          ? referenceProfile.wiperStats
          : null;

    if (!refStats) continue;

    const currentMed = role === 'wiper' ? base.medianQuadP90Mv : (base.medianRawP90Mv ?? base.medianP90Mv);
    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : (refStats.medianRawP90Mv ?? refStats.medianP90Mv);
    const currentP95 = role === 'wiper' ? base.p95QuadP90Mv : (base.p95RawP90Mv ?? base.p95P90Mv);
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : (refStats.p95RawP90Mv ?? refStats.p95P90Mv);

    const effRefMed = Math.max(refMed || 0, refStats.stepMv ? refStats.stepMv * 0.8 : 20, 15);
    const effRefP95 = Math.max(refP95 || 0, effRefMed * 1.2);
    const ratioMed = isExactSelfRef ? 1.0 : currentMed / effRefMed;
    const ratioP95 = isExactSelfRef ? 1.0 : currentP95 / effRefP95;
    const scaleMismatch =
      !isExactSelfRef && refStats.stepMv && base.typicalStepMv && Math.abs(refStats.stepMv - base.typicalStepMv) > 1e-6;

    let state = 'within_reference';
    let elevReason = null;
    let stateLabel = l === 'en' ? 'Matches reference band' : 'Referans bandıyla uyumlu';
    if (!isExactSelfRef) {
      if (ratioP95 >= 1.8 && currentP95 - effRefP95 >= 40) {
        state = 'elevated_vs_reference';
        elevReason = 'p95';
        stateLabel = l === 'en' ? `${ratioP95.toFixed(2)}× above ref P95` : `Referans P95 değerinin ${ratioP95.toFixed(2)}× üzerinde`;
      } else if (ratioMed >= 1.5 && currentMed - effRefMed >= 30) {
        state = 'elevated_vs_reference';
        elevReason = 'med';
        stateLabel = l === 'en' ? `${ratioMed.toFixed(2)}× above ref median` : `Referans medyanının ${ratioMed.toFixed(2)}× üzerinde`;
      }
    }

    comparisons.push({
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      currentMedMv: currentMed,
      refMedMv: refMed,
      currentP95Mv: currentP95,
      refP95Mv: refP95,
      ratioMed,
      ratioP95,
      scaleMismatch,
      currentStepMv: base.typicalStepMv,
      refStepMv: refStats.stepMv,
      state,
      elevReason,
      stateLabel
    });
  }

  const anyElevated = comparisons.some(x => x.state === 'elevated_vs_reference');
  return {
    hasReference: true,
    profileName: referenceProfile.name,
    status: anyElevated ? 'elevated_vs_reference' : 'within_reference',
    label: anyElevated
      ? l === 'en'
        ? `Diverges from reference (${referenceProfile.name})`
        : `Referans profilinden ayrışma (${referenceProfile.name})`
      : l === 'en'
        ? `Matches reference (${referenceProfile.name})`
        : `Referans profiliyle uyumlu (${referenceProfile.name})`,
    detail: comparisons
      .map(
        x =>
          `${x.channelName}: med ${x.currentMedMv.toFixed(0)} vs ref ${x.refMedMv.toFixed(0)} mV (${x.stateLabel})` +
          (x.scaleMismatch
            ? l === 'en'
              ? ` [Note: different step ${x.currentStepMv} vs ${x.refStepMv} mV]`
              : ` [Not: farklı adım ${x.currentStepMv} vs ${x.refStepMv} mV]`
            : '')
      )
      .join(' · '),
    comparisons
  };
}

/**
 * Detect localized contiguous block zones exceeding a selected healthy reference profile.
 * Merges consecutive exceeding blocks strictly inside the same frame.
 */
export function detectReferenceDeviationZones(
  blockMetrics,
  effectiveRoles,
  referenceProfile,
  recordingFingerprint = null,
  channelBaselines = null
) {
  if (!referenceProfile || !Array.isArray(blockMetrics)) return [];
  if (
    channelBaselines
      ? isExactSelfReferenceMatch(referenceProfile, channelBaselines, effectiveRoles, recordingFingerprint)
      : (!referenceProfile.isGroupAverage &&
          recordingFingerprint &&
          referenceProfile.sourceFingerprint &&
          referenceProfile.sourceFingerprint === recordingFingerprint)
  ) {
    return [];
  }
  const zones = [];

  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const refStats =
      role === 'noise' || role === 'reference'
        ? referenceProfile.noiseStats
        : role === 'wiper'
          ? referenceProfile.wiperStats
          : null;
    const blocks = blockMetrics[c];
    if (!refStats || !Array.isArray(blocks) || !blocks.length) continue;

    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : (refStats.medianRawP90Mv ?? refStats.medianP90Mv);
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : (refStats.p95RawP90Mv ?? refStats.p95P90Mv);
    const refMaxP90 = role === 'wiper' ? (refStats.maxQuadP90Mv ?? null) : (refStats.maxRawP90Mv ?? null);
    const refStepMv = Number.isFinite(refStats.stepMv) && refStats.stepMv > 0 ? refStats.stepMv : 0;
    const refBaseFloor = Math.max(refMed || 0, refStepMv ? refStepMv * 0.8 : 20, 15);
    const refLimitMv = Math.max(
      (refP95 || refBaseFloor) * 1.45,
      (refP95 || refBaseFloor) + Math.max(refStepMv * 1.25, 60),
      refMaxP90 ? refMaxP90 * 1.05 : 0,
      refBaseFloor + 60,
      60
    );

    let active = null;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const spreadMv = role === 'wiper' ? b.quadP90Mv : b.rawP90Mv;
      const ppMv = role === 'wiper' ? b.quadPpMv : b.rawPpMv;
      if (spreadMv < refLimitMv) {
        if (active) {
          zones.push(active);
          active = null;
        }
        continue;
      }

      const ratio = spreadMv / refBaseFloor;
      if (active && active.frameIndex === b.frameIndex && b.startSampleIndex <= active.endSampleIndex + 65) {
        active.endSampleIndex = b.endSampleIndex;
        active.endSampleNumber = b.endSampleNumber;
        active.endX = b.endX;
        active.blockCount++;
        if (spreadMv > active.maxSpreadMv) {
          active.maxSpreadMv = spreadMv;
          active.maxPpMv = Math.max(active.maxPpMv, ppMv);
          active.peakSampleIndex = b.maxAbsQuadResSampleIndex ?? b.startSampleIndex;
          active.peakX = b.centerX;
          active.ratio = ratio;
        } else {
          active.maxPpMv = Math.max(active.maxPpMv, ppMv);
        }
      } else {
        if (active) zones.push(active);
        active = {
          channelIndex: c,
          role,
          frameIndex: b.frameIndex,
          frameNumber: b.frameNumber,
          startSampleIndex: b.startSampleIndex,
          endSampleIndex: b.endSampleIndex,
          startSampleNumber: b.startSampleNumber,
          endSampleNumber: b.endSampleNumber,
          peakSampleIndex: b.maxAbsQuadResSampleIndex ?? b.startSampleIndex,
          startX: b.startX,
          endX: b.endX,
          peakX: b.centerX,
          maxSpreadMv: spreadMv,
          maxPpMv: ppMv,
          refBaselineMv: refBaseFloor,
          ratio,
          blockCount: 1,
          refName: referenceProfile.name || ''
        };
      }
    }
    if (active) zones.push(active);
  }
  return zones;
}
