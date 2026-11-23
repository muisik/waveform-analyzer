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
export function computeEquivalentPosition(deltaMv, productConfig, channelRole = 'wiper', lang = 'tr', provisionalRange = null) {
  const l = normalizeLang(lang);
  if (channelRole === 'noise' || channelRole === 'reference' || channelRole === 'pulse') {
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
  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange, l);
  const fsV = resolved.usable ? resolved.vSpanV : Number(productConfig.fullScaleV);
  const strokeMm = Number(productConfig.strokeMm);
  const tolMv = Number(productConfig.toleranceMv);

  const hasFs = Number.isFinite(fsV) && fsV > 0;
  const hasStroke = Number.isFinite(strokeMm) && strokeMm > 0;
  const hasTol = Number.isFinite(tolMv) && tolMv > 0;

  const pctFs = hasFs ? (deltaMv / (fsV * 1000)) * 100 : null;
  const equivMm = hasFs && hasStroke ? (deltaMv / (fsV * 1000)) * strokeMm : null;
  const exceedsTolerance = hasTol ? deltaMv > tolMv : false;
  const rawFormatted = formatEquivPositionText({ pctFs, equivMm, exceedsTolerance, tolMv: hasTol ? tolMv : null }, l);
  const formattedText =
    rawFormatted && resolved.rangeSource === 'provisional_inferred' ? `~${rawFormatted}` : rawFormatted;

  return {
    pctFs,
    equivMm,
    exceedsTolerance,
    suppressedForRole: false,
    isProvisional: resolved.rangeSource === 'provisional_inferred',
    formattedText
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
 * Standard linear transducer / potentiometer stroke lengths (mm) and 4 stroke brackets.
 */
export const STANDARD_STROKES_MM = Object.freeze([
  30, 50, 75, 100, 125, 130, 150, 175, 200, 225, 250, 275, 300,
  325, 350, 375, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 1000, 1250
]);

export const STROKE_GROUPS = Object.freeze([
  { id: 'g_0_300', minMm: 0, maxMm: 300, labelTr: '0 – 300 mm', labelEn: '0 – 300 mm' },
  { id: 'g_301_500', minMm: 300, maxMm: 500, labelTr: '301 – 500 mm', labelEn: '301 – 500 mm' },
  { id: 'g_501_1250', minMm: 500, maxMm: 1250, labelTr: '501 – 1250 mm', labelEn: '501 – 1250 mm' },
  { id: 'g_1251_plus', minMm: 1250, maxMm: Infinity, labelTr: '1251 mm ve Üstü', labelEn: '1251 mm & Above' }
]);

export const REFERENCE_KINDS = Object.freeze({
  ANALOG: 'analog',
  PULSE: 'pulse'
});

export const PULSE_REF_GROUP_ID = 'g_pulse';

// ContextRail: TASK-0019
// Invariant: Legacy stored reference profiles without `profileKind` default cleanly to `'analog'`; pulse profiles carry `profileKind: 'pulse'` and require no stroke.
export function getReferenceProfileKind(profile) {
  if (!profile || typeof profile !== 'object') return REFERENCE_KINDS.ANALOG;
  if (profile.profileKind === REFERENCE_KINDS.PULSE) return REFERENCE_KINDS.PULSE;
  if (profile.profileKind === REFERENCE_KINDS.ANALOG) return REFERENCE_KINDS.ANALOG;
  if (profile.pulseStats && !profile.noiseStats && !profile.wiperStats) return REFERENCE_KINDS.PULSE;
  return REFERENCE_KINDS.ANALOG;
}

export function formatPulseVoltageClass(amplitudeV) {
  const a = Number(amplitudeV);
  if (!Number.isFinite(a) || a <= 0) return '—';
  if (a >= 3.8 && a <= 6.5) return '5 V TTL';
  if (a >= 9.5 && a <= 14.5) return '12 V';
  if (a >= 19.0 && a <= 29.0) return '24 V HTL';
  return `${a.toFixed(1)} V`;
}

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

function aggregatePulseStatsList(list) {
  const valid = list.filter(s => s && typeof s === 'object');
  if (!valid.length) return null;
  const keys = [
    'stepMv',
    'vLow',
    'vHigh',
    'amplitudeV',
    'medianDutyPct',
    'plateauP90MedMv',
    'plateauP90P95Mv',
    'plateauMaxMv',
    'medianPulsesPerFrame'
  ];
  const out = {
    channelCount: Math.max(...valid.map(s => Number(s.channelCount) || 1))
  };
  for (const k of keys) {
    out[k] = medianNumList(valid.map(s => Number(s[k])).filter(v => Number.isFinite(v)));
  }
  const quads = valid.map(s => s.quadrature).filter(q => q && q.isQuadrature);
  if (quads.length) {
    out.quadrature = {
      isQuadrature: true,
      medianPhaseDeg: medianNumList(quads.map(q => Number(q.medianPhaseDeg)).filter(v => Number.isFinite(v))),
      targetDeg: medianNumList(quads.map(q => Number(q.targetDeg)).filter(v => Number.isFinite(v)))
    };
  } else {
    out.quadrature = null;
  }
  return out;
}

/**
 * Build an extensible Healthy Reference Profile directly from a verified healthy RecordingSession.
 * Analog profiles enforce mandatory positive strokeMm when meta.requireStroke is set;
 * Square Wave / Pulse Encoder profiles (`profileKind === 'pulse'`) do not require strokeMm.
 */
export function buildReferenceProfileFromSession(session, meta = {}) {
  const l = normalizeLang(meta.lang || 'tr');
  const rec = session.recording;
  const roles = session.effectiveRoles;
  const baselines = (session.candidateScan && session.candidateScan.channelBaselines) || [];
  const pulseSummaries = (session.candidateScan && session.candidateScan.pulseSummaries) || [null, null];

  let noiseStats = null;
  let wiperStats = null;
  const pulseChannels = [];
  for (let c = 0; c < 2; c++) {
    const r = roles[c];
    if (r === 'pulse' && pulseSummaries[c]) {
      const ps = pulseSummaries[c];
      pulseChannels.push({
        channelIndex: c,
        stepMv: baselines[c]?.typicalStepMv ?? null,
        vLow: ps.vLow,
        vHigh: ps.vHigh,
        amplitudeV: ps.amplitudeV,
        medianDutyPct: ps.medianDutyPct,
        plateauP90MedMv: ps.plateauP90MedMv ?? 0,
        plateauP90P95Mv: ps.plateauP90P95Mv ?? 0,
        plateauMaxMv: ps.plateauMaxMv ?? 0,
        medianPulsesPerFrame: ps.medianPulsesPerFrame ?? 0,
        quadrature: ps.quadrature
          ? {
              isQuadrature: Boolean(ps.quadrature.isQuadrature),
              medianPhaseDeg: ps.quadrature.medianPhaseDeg ?? null,
              targetDeg: ps.quadrature.targetDeg ?? null
            }
          : null
      });
      continue;
    }
    const sum = channelSummaryFromBaselines(c, baselines[c], r);
    if (!sum) continue;
    if (r === 'noise' || r === 'reference') noiseStats = sum;
    else if (r === 'wiper') wiperStats = sum;
  }

  let pulseStats = null;
  if (pulseChannels.length > 0) {
    const quad = pulseChannels.find(pc => pc.quadrature && pc.quadrature.isQuadrature)?.quadrature || null;
    pulseStats = {
      channelCount: pulseChannels.length,
      stepMv: medianNumList(pulseChannels.map(pc => Number(pc.stepMv)).filter(v => Number.isFinite(v))),
      vLow: medianNumList(pulseChannels.map(pc => pc.vLow)),
      vHigh: medianNumList(pulseChannels.map(pc => pc.vHigh)),
      amplitudeV: medianNumList(pulseChannels.map(pc => pc.amplitudeV)),
      medianDutyPct: medianNumList(pulseChannels.map(pc => pc.medianDutyPct)),
      plateauP90MedMv: medianNumList(pulseChannels.map(pc => pc.plateauP90MedMv)),
      plateauP90P95Mv: medianNumList(pulseChannels.map(pc => pc.plateauP90P95Mv)),
      plateauMaxMv: Math.max(...pulseChannels.map(pc => pc.plateauMaxMv || 0)),
      medianPulsesPerFrame: medianNumList(pulseChannels.map(pc => pc.medianPulsesPerFrame)),
      quadrature: quad,
      channels: pulseChannels
    };
  }

  const requestedKind = meta.profileKind === REFERENCE_KINDS.PULSE
    ? REFERENCE_KINDS.PULSE
    : meta.profileKind === REFERENCE_KINDS.ANALOG
      ? REFERENCE_KINDS.ANALOG
      : null;

  let profileKind;
  if (requestedKind === REFERENCE_KINDS.PULSE) {
    if (!pulseStats) {
      throw new Error(
        l === 'en'
          ? 'Could not extract Square Wave / Pulse Encoder statistics from this recording. Switch Mode to Encoder or verify Channel Roles in Section 2.'
          : 'Bu kayıttan Kare Dalga / Enkoder istatistiği çıkarılamadı. Modu Enkoder yapın veya Bölüm 2 içindeki kanal rollerini kontrol edin.'
      );
    }
    profileKind = REFERENCE_KINDS.PULSE;
  } else if (requestedKind === REFERENCE_KINDS.ANALOG) {
    if (!noiseStats && !wiperStats) {
      throw new Error(
        l === 'en'
          ? 'Could not extract Analog Noise / Position baseline statistics from this recording. Check Channel Roles in Section 2.'
          : 'Bu kayıttan Analog Gürültü / Konum istatistiği çıkarılamadı. Bölüm 2 içindeki kanal rollerini kontrol edin.'
      );
    }
    profileKind = REFERENCE_KINDS.ANALOG;
  } else if (pulseStats && !noiseStats && !wiperStats) {
    profileKind = REFERENCE_KINDS.PULSE;
  } else if (noiseStats || wiperStats) {
    profileKind = REFERENCE_KINDS.ANALOG;
  } else if (pulseStats) {
    profileKind = REFERENCE_KINDS.PULSE;
  } else {
    throw new Error(
      l === 'en'
        ? 'Could not extract baseline Analog or Pulse Encoder statistics from this recording. Check Channel Roles in Section 2.'
        : 'Bu kayıttan temel Analog veya Enkoder istatistiği çıkarılamadı. Bölüm 2 içindeki kanal rollerini kontrol edin.'
    );
  }

  const rawStroke = meta.strokeMm !== undefined && meta.strokeMm !== null && meta.strokeMm !== ''
    ? meta.strokeMm
    : session.productConfig?.strokeMm;
  const parsedStroke = Number(rawStroke);
  const validStroke = Number.isFinite(parsedStroke) && parsedStroke > 0 ? parsedStroke : null;
  if (profileKind === REFERENCE_KINDS.ANALOG && meta.requireStroke && validStroke === null) {
    throw new Error(
      l === 'en'
        ? 'Stroke length (mm) is required to save an Analog healthy reference profile.'
        : 'Analog sağlam referans profili kaydetmek için Strok (mm) değeri zorunludur.'
    );
  }

  const baseName = rec.name.replace(/\.[^.]+$/, '');
  const cleanName =
    String(meta.name || '').trim() ||
    (profileKind === REFERENCE_KINDS.PULSE
      ? `${baseName}${pulseStats ? ' · ' + formatPulseVoltageClass(pulseStats.amplitudeV) : ''}`.trim()
      : `${baseName}${validStroke ? ' · ' + validStroke + ' mm' : ''}`.trim());
  const suffix = Math.random().toString(36).slice(2, 6);

  return {
    schemaVersion: 2,
    profileKind,
    id: meta.id || `ref_${rec.fingerprint}_${Date.now()}_${suffix}`,
    name: cleanName,
    strokeMm: profileKind === REFERENCE_KINDS.PULSE ? null : validStroke,
    strokeGroupId: profileKind === REFERENCE_KINDS.PULSE ? PULSE_REF_GROUP_ID : (validStroke ? getStrokeGroupId(validStroke) : null),
    fullScaleV:
      profileKind === REFERENCE_KINDS.PULSE
        ? (pulseStats ? Number(pulseStats.amplitudeV.toFixed(2)) : null)
        : (Number.isFinite(Number(meta.fullScaleV)) ? Number(meta.fullScaleV) : session.productConfig?.fullScaleV || null),
    testProfile:
      meta.testProfile ||
      (profileKind === REFERENCE_KINDS.PULSE ? 'Kare Dalga / Enkoder referansı' : 'Standart 50 ms/div, DC/Noise kontrol'),
    sourceRecordingName: rec.name,
    sourceFingerprint: rec.fingerprint,
    createdAt: meta.createdAt || new Date().toISOString(),
    noiseStats: profileKind === REFERENCE_KINDS.ANALOG ? noiseStats : null,
    wiperStats: profileKind === REFERENCE_KINDS.ANALOG ? wiperStats : null,
    pulseStats: profileKind === REFERENCE_KINDS.PULSE ? pulseStats : null
  };
}

/**
 * Compute an averaged composite reference profile across multiple saved profiles in a stroke group or pulse category.
 */
export function buildGroupAverageProfile(groupId, groupProfiles = [], lang = 'tr') {
  const l = normalizeLang(lang);
  if (groupId === PULSE_REF_GROUP_ID) {
    const valid = (Array.isArray(groupProfiles) ? groupProfiles : []).filter(
      p => p && getReferenceProfileKind(p) === REFERENCE_KINDS.PULSE && p.pulseStats
    );
    if (!valid.length) return null;
    const pulseStats = aggregatePulseStatsList(valid.map(p => p.pulseStats));
    if (!pulseStats) return null;
    return {
      schemaVersion: 2,
      profileKind: REFERENCE_KINDS.PULSE,
      id: `avg_${PULSE_REF_GROUP_ID}`,
      isGroupAverage: true,
      sourceCount: valid.length,
      name:
        l === 'en'
          ? `Square Wave / Encoder Group Average (${valid.length})`
          : `Kare Dalga / Enkoder Grup Ortalaması (${valid.length} kayıt)`,
      strokeMm: null,
      strokeGroupId: PULSE_REF_GROUP_ID,
      sourceRecordingName: valid.map(p => p.name).join(', '),
      createdAt: valid[0].createdAt || new Date().toISOString(),
      noiseStats: null,
      wiperStats: null,
      pulseStats
    };
  }

  const meta = STROKE_GROUPS.find(g => g.id === groupId);
  const valid = (Array.isArray(groupProfiles) ? groupProfiles : []).filter(
    p => p && getReferenceProfileKind(p) === REFERENCE_KINDS.ANALOG && (p.noiseStats || p.wiperStats)
  );
  if (!meta || !valid.length) return null;
  const repStroke = medianNumList(valid.map(p => Number(p.strokeMm)));
  const lbl = l === 'en' ? meta.labelEn : meta.labelTr;
  return {
    schemaVersion: 2,
    profileKind: REFERENCE_KINDS.ANALOG,
    id: `avg_${groupId}`,
    isGroupAverage: true,
    sourceCount: valid.length,
    name: l === 'en' ? `${lbl} Group Average (${valid.length})` : `${lbl} Grup Ortalaması (${valid.length} kayıt)`,
    strokeMm: repStroke,
    strokeGroupId: groupId,
    sourceRecordingName: valid.map(p => p.name).join(', '),
    createdAt: valid[0].createdAt || new Date().toISOString(),
    noiseStats: aggregateChannelStatsList(valid.map(p => p.noiseStats), 'noise'),
    wiperStats: aggregateChannelStatsList(valid.map(p => p.wiperStats), 'wiper'),
    pulseStats: null
  };
}

/**
 * Normalize a stored profile entry loaded from disk JSON or localStorage.
 */
export function normalizeStoredReferenceProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = getReferenceProfileKind(raw);
  const cleanName = String(raw.name || '').trim();
  if (!cleanName) return null;

  if (kind === REFERENCE_KINDS.PULSE) {
    if (!raw.pulseStats || typeof raw.pulseStats !== 'object') return null;
    return {
      schemaVersion: 2,
      profileKind: REFERENCE_KINDS.PULSE,
      id: String(raw.id || `ref_pst_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
      name: cleanName,
      strokeMm: null,
      strokeGroupId: PULSE_REF_GROUP_ID,
      fullScaleV: Number.isFinite(Number(raw.fullScaleV)) && Number(raw.fullScaleV) > 0 ? Number(raw.fullScaleV) : null,
      testProfile: typeof raw.testProfile === 'string' ? raw.testProfile : '',
      sourceRecordingName: typeof raw.sourceRecordingName === 'string' ? raw.sourceRecordingName : cleanName,
      sourceFingerprint: typeof raw.sourceFingerprint === 'string' ? raw.sourceFingerprint : 'stored',
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      noiseStats: null,
      wiperStats: null,
      pulseStats: raw.pulseStats
    };
  }

  const hasStats = (raw.noiseStats && typeof raw.noiseStats === 'object') || (raw.wiperStats && typeof raw.wiperStats === 'object');
  if (!hasStats) return null;
  const s = Number(raw.strokeMm);
  const validStroke = Number.isFinite(s) && s > 0 ? s : null;
  if (validStroke === null) return null;
  return {
    schemaVersion: 2,
    profileKind: REFERENCE_KINDS.ANALOG,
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
    wiperStats: raw.wiperStats || null,
    pulseStats: null
  };
}

/**
 * Serialize a single Healthy Reference Profile to portable JSON for archiving/sharing across benches.
 */
export function exportReferenceProfileJson(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('Reference profile object is required.');
  }
  const kind = getReferenceProfileKind(profile);
  return JSON.stringify(
    {
      schemaVersion: 2,
      wfReferenceProfile: 1,
      ...profile,
      profileKind: kind,
      strokeGroupId: kind === REFERENCE_KINDS.PULSE ? PULSE_REF_GROUP_ID : (profile.strokeGroupId || (profile.strokeMm ? getStrokeGroupId(profile.strokeMm) : null))
    },
    null,
    2
  );
}

/**
 * Serialize a batch of Healthy Reference Profiles into one portable JSON library.
 */
export function exportReferenceLibraryJson(profiles = []) {
  const valid = (Array.isArray(profiles) ? profiles : []).filter(
    p => p && typeof p === 'object' && !p.isGroupAverage && (p.noiseStats || p.wiperStats || p.pulseStats)
  );
  return JSON.stringify(
    {
      schemaVersion: 2,
      wfReferenceLibrary: 1,
      exportedAt: new Date().toISOString(),
      count: valid.length,
      profiles: valid.map(p => {
        const kind = getReferenceProfileKind(p);
        return {
          ...p,
          profileKind: kind,
          strokeGroupId: kind === REFERENCE_KINDS.PULSE ? PULSE_REF_GROUP_ID : (p.strokeGroupId || (p.strokeMm ? getStrokeGroupId(p.strokeMm) : null))
        };
      })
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
    const kind = getReferenceProfileKind(entry);
    const hasPulse = entry.pulseStats && typeof entry.pulseStats === 'object';
    const hasAnalog =
      (entry.noiseStats && typeof entry.noiseStats === 'object') ||
      (entry.wiperStats && typeof entry.wiperStats === 'object');
    if (kind === REFERENCE_KINDS.PULSE ? !hasPulse : !hasAnalog) {
      throw new Error(
        l === 'en'
          ? 'Reference profile JSON does not contain channel baseline statistics (noiseStats / wiperStats / pulseStats).'
          : 'Referans profili JSON içinde kanal referans istatistikleri (noiseStats / wiperStats / pulseStats) bulunamadı.'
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
    if (kind === REFERENCE_KINDS.ANALOG && requireStroke && validStroke === null) {
      throw new Error(
        l === 'en'
          ? `Entry #${i + 1} ("${rawName || 'unnamed'}") is missing mandatory positive 'strokeMm' (Stroke mm).`
          : `#${i + 1} numaralı kayıtta ("${rawName || 'adsız'}") zorunlu pozitif 'strokeMm' (Strok mm) değeri eksik.`
      );
    }

    const fsNum = Number(entry.fullScaleV);
    normalized.push({
      schemaVersion: 2,
      profileKind: kind,
      id: `ref_imp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      name: rawName || (l === 'en' ? 'Imported Reference' : 'İçe Aktarılan Referans'),
      strokeMm: kind === REFERENCE_KINDS.PULSE ? null : validStroke,
      strokeGroupId: kind === REFERENCE_KINDS.PULSE ? PULSE_REF_GROUP_ID : (validStroke ? getStrokeGroupId(validStroke) : null),
      fullScaleV: Number.isFinite(fsNum) && fsNum > 0 ? fsNum : null,
      testProfile: typeof entry.testProfile === 'string' ? entry.testProfile : '',
      sourceRecordingName: typeof entry.sourceRecordingName === 'string' ? entry.sourceRecordingName : (rawName || 'imported.json'),
      sourceFingerprint: typeof entry.sourceFingerprint === 'string' ? entry.sourceFingerprint : 'imported',
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
      noiseStats: kind === REFERENCE_KINDS.ANALOG ? (entry.noiseStats || null) : null,
      wiperStats: kind === REFERENCE_KINDS.ANALOG ? (entry.wiperStats || null) : null,
      pulseStats: kind === REFERENCE_KINDS.PULSE ? entry.pulseStats : null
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
export function evaluateAgainstReferenceProfile(
  channelBaselines,
  effectiveRoles,
  referenceProfile,
  productConfig,
  lang = 'tr'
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

  const refKind = getReferenceProfileKind(referenceProfile);
  const comparisons = [];
  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const base = channelBaselines[c];
    if (!base) continue;

    if (role === 'pulse' && refKind === REFERENCE_KINDS.PULSE && referenceProfile.pulseStats && base.pulseSummary) {
      const ps = base.pulseSummary;
      const refP = referenceProfile.pulseStats;
      const currentMed = ps.plateauP90MedMv ?? 0;
      const currentP95 = ps.plateauP90P95Mv ?? 0;
      const currentMax = ps.plateauMaxMv ?? 0;
      const refMed = refP.plateauP90MedMv ?? 0;
      const refP95 = refP.plateauP90P95Mv ?? 0;
      const refMax = refP.plateauMaxMv ?? 0;
      const effRefMed = Math.max(refMed, refP.stepMv ? refP.stepMv * 0.8 : 20, 20);
      const effRefP95 = Math.max(refP95, effRefMed * 1.25);
      const ratioMed = currentMed / effRefMed;
      const ratioP95 = currentP95 / effRefP95;
      const refAmp = Number(refP.amplitudeV) || 0;
      const ampDiffPct = refAmp > 0.5 ? (Math.abs((ps.amplitudeV || 0) - refAmp) / refAmp) * 100 : 0;
      const dutyDiff =
        Number.isFinite(ps.medianDutyPct) && Number.isFinite(refP.medianDutyPct)
          ? Math.abs(ps.medianDutyPct - refP.medianDutyPct)
          : 0;
      const scaleMismatch =
        refP.stepMv && base.typicalStepMv && Math.abs(refP.stepMv - base.typicalStepMv) > 1e-6;

      let state = 'within_reference';
      let elevReason = null;
      let stateLabel = l === 'en' ? 'Matches encoder reference' : 'Enkoder referansıyla uyumlu';
      if (ampDiffPct >= 15) {
        state = 'elevated_vs_reference';
        elevReason = 'amplitude';
        stateLabel =
          l === 'en'
            ? `Rail amplitude ${(ps.amplitudeV || 0).toFixed(1)} V vs ref ${refAmp.toFixed(1)} V (${ampDiffPct.toFixed(0)}% diff)`
            : `Ray genliği ${(ps.amplitudeV || 0).toFixed(1)} V vs ref ${refAmp.toFixed(1)} V (%${ampDiffPct.toFixed(0)} fark)`;
      } else if (currentMax > Math.max(refMax * 1.05, effRefP95 + Math.max((refP.stepMv || 0) * 1.25, 80), 80)) {
        state = 'elevated_vs_reference';
        elevReason = 'plateau_peak';
        stateLabel =
          l === 'en'
            ? `Plateau overshoot ${currentMax.toFixed(0)} mV vs ref max ${refMax.toFixed(0)} mV`
            : `Plato taşması ${currentMax.toFixed(0)} mV vs ref maks ${refMax.toFixed(0)} mV`;
      } else if (ratioP95 >= 1.8 && currentP95 - effRefP95 >= 60) {
        state = 'elevated_vs_reference';
        elevReason = 'p95';
        stateLabel = l === 'en' ? `${ratioP95.toFixed(2)}× above ref plateau P95` : `Referans plato P95 değerinin ${ratioP95.toFixed(2)}× üzerinde`;
      } else if (ratioMed >= 1.5 && currentMed - effRefMed >= 40) {
        state = 'elevated_vs_reference';
        elevReason = 'med';
        stateLabel = l === 'en' ? `${ratioMed.toFixed(2)}× above ref plateau median` : `Referans plato medyanının ${ratioMed.toFixed(2)}× üzerinde`;
      } else if (dutyDiff >= 10) {
        state = 'elevated_vs_reference';
        elevReason = 'duty';
        stateLabel =
          l === 'en'
            ? `Duty ${ps.medianDutyPct.toFixed(1)}% vs ref ${refP.medianDutyPct.toFixed(1)}%`
            : `Doluluk %${ps.medianDutyPct.toFixed(1)} vs ref %${refP.medianDutyPct.toFixed(1)}`;
      }

      comparisons.push({
        channelIndex: c,
        channelName: `CH${c + 1}`,
        role,
        profileKind: REFERENCE_KINDS.PULSE,
        currentMedMv: currentMed,
        refMedMv: refMed,
        currentP95Mv: currentP95,
        refP95Mv: refP95,
        currentMaxMv: currentMax,
        refMaxMv: refMax,
        currentAmpV: ps.amplitudeV,
        refAmpV: refAmp,
        ampDiffPct,
        currentDutyPct: ps.medianDutyPct,
        refDutyPct: refP.medianDutyPct,
        ratioMed,
        ratioP95,
        scaleMismatch,
        currentStepMv: base.typicalStepMv,
        refStepMv: refP.stepMv,
        state,
        elevReason,
        stateLabel
      });
      continue;
    }

    const refStats =
      refKind === REFERENCE_KINDS.ANALOG
        ? role === 'noise' || role === 'reference'
          ? referenceProfile.noiseStats
          : role === 'wiper'
            ? referenceProfile.wiperStats
            : null
        : null;

    if (!refStats) continue;

    const currentMed = role === 'wiper' ? base.medianQuadP90Mv : (base.medianRawP90Mv ?? base.medianP90Mv);
    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : (refStats.medianRawP90Mv ?? refStats.medianP90Mv);
    const currentP95 = role === 'wiper' ? base.p95QuadP90Mv : (base.p95RawP90Mv ?? base.p95P90Mv);
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : (refStats.p95RawP90Mv ?? refStats.p95P90Mv);

    const effRefMed = Math.max(refMed || 0, refStats.stepMv ? refStats.stepMv * 0.8 : 20, 15);
    const effRefP95 = Math.max(refP95 || 0, effRefMed * 1.2);
    const ratioMed = currentMed / effRefMed;
    const ratioP95 = currentP95 / effRefP95;
    const scaleMismatch =
      refStats.stepMv && base.typicalStepMv && Math.abs(refStats.stepMv - base.typicalStepMv) > 1e-6;

    let state = 'within_reference';
    let elevReason = null;
    let stateLabel = l === 'en' ? 'Matches reference band' : 'Referans bandıyla uyumlu';
    if (ratioP95 >= 1.8 && currentP95 - effRefP95 >= 40) {
      state = 'elevated_vs_reference';
      elevReason = 'p95';
      stateLabel = l === 'en' ? `${ratioP95.toFixed(2)}× above ref P95` : `Referans P95 değerinin ${ratioP95.toFixed(2)}× üzerinde`;
    } else if (ratioMed >= 1.5 && currentMed - effRefMed >= 30) {
      state = 'elevated_vs_reference';
      elevReason = 'med';
      stateLabel = l === 'en' ? `${ratioMed.toFixed(2)}× above ref median` : `Referans medyanının ${ratioMed.toFixed(2)}× üzerinde`;
    }

    comparisons.push({
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      profileKind: REFERENCE_KINDS.ANALOG,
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

  if (comparisons.length === 0) {
    return {
      hasReference: true,
      profileName: referenceProfile.name,
      profileKind: refKind,
      status: 'kind_mismatch',
      label:
        l === 'en'
          ? `Reference category mismatch (${referenceProfile.name})`
          : `Referans kategorisi kayıtla uyuşmuyor (${referenceProfile.name})`,
      detail:
        refKind === REFERENCE_KINDS.PULSE
          ? l === 'en'
            ? 'Selected reference is a Square Wave / Pulse Encoder profile, while active channels have analog roles.'
            : 'Seçili referans Kare Dalga / Enkoder kategorisinde; aktif kayıtta Enkoder rolünde kanal yok.'
          : l === 'en'
            ? 'Selected reference is an Analog (Stroke) profile, while active channels do not have matching Analog roles.'
            : 'Seçili referans Analog / Cetvel kategorisinde; aktif kayıtta eşleşen Analog kanal yok.',
      comparisons: []
    };
  }

  const anyElevated = comparisons.some(x => x.state === 'elevated_vs_reference');
  return {
    hasReference: true,
    profileName: referenceProfile.name,
    profileKind: refKind,
    status: anyElevated ? 'elevated_vs_reference' : 'within_reference',
    label: anyElevated
      ? l === 'en'
        ? `Diverges from reference (${referenceProfile.name})`
        : `Referans profilinden ayrışma (${referenceProfile.name})`
      : l === 'en'
        ? `Matches reference (${referenceProfile.name})`
        : `Referans profiliyle uyumlu (${referenceProfile.name})`,
    detail: comparisons
      .map(x => {
        const core =
          x.profileKind === REFERENCE_KINDS.PULSE
            ? `${x.channelName}: ${(x.currentAmpV || 0).toFixed(1)} V · ${l === 'en' ? 'plateau' : 'plato'} ${x.currentP95Mv.toFixed(0)} vs ref ${x.refP95Mv.toFixed(0)} mV (${x.stateLabel})`
            : `${x.channelName}: med ${x.currentMedMv.toFixed(0)} vs ref ${x.refMedMv.toFixed(0)} mV (${x.stateLabel})`;
        return (
          core +
          (x.scaleMismatch
            ? l === 'en'
              ? ` [Note: different step ${x.currentStepMv} vs ${x.refStepMv} mV]`
              : ` [Not: farklı adım ${x.currentStepMv} vs ${x.refStepMv} mV]`
            : '')
        );
      })
      .join(' · '),
    comparisons
  };
}

/**
 * Detect localized contiguous block zones exceeding a selected healthy reference profile.
 * Supports both Analog (rawP90/quadP90) and Square Wave / Pulse Encoder (edge-excluded plateauBlocks) pure-math ceilings.
 * ContextRail: TASK-0019
 * Invariant: Layer B compares identical metrics against reference max ceiling + step margin with zero fingerprint bypass across Analog and Pulse categories.
 */
export function detectReferenceDeviationZones(blockMetrics, effectiveRoles, referenceProfile, pulseBlocks = null) {
  if (!referenceProfile || !Array.isArray(blockMetrics)) return [];
  const zones = [];
  const refKind = getReferenceProfileKind(referenceProfile);

  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];

    if (role === 'pulse' && refKind === REFERENCE_KINDS.PULSE && referenceProfile.pulseStats) {
      const pBlocks = Array.isArray(pulseBlocks) ? pulseBlocks[c] : null;
      if (!Array.isArray(pBlocks) || !pBlocks.length) continue;
      const refP = referenceProfile.pulseStats;
      const refMed = refP.plateauP90MedMv ?? 0;
      const refP95 = refP.plateauP90P95Mv ?? 0;
      const refMax = refP.plateauMaxMv ?? 0;
      const refStepMv = Number.isFinite(refP.stepMv) && refP.stepMv > 0 ? refP.stepMv : 0;
      const refBaseFloor = Math.max(refMed, refStepMv ? refStepMv * 0.8 : 20, 20);
      const refLimitMv = Math.max(
        (refP95 || refBaseFloor) * 1.45,
        (refP95 || refBaseFloor) + Math.max(refStepMv * 1.25, 80),
        refMax ? refMax * 1.05 : 0,
        refBaseFloor + 80,
        80
      );

      let active = null;
      for (let i = 0; i < pBlocks.length; i++) {
        const b = pBlocks[i];
        const metricMv = Math.max(b.p90Mv || 0, b.ppMv || 0);
        if (metricMv < refLimitMv) {
          if (active) {
            zones.push(active);
            active = null;
          }
          continue;
        }
        const s0 = Math.max(0, (b.startSampleNumber || 1) - 1);
        const s1 = Math.max(s0, (b.endSampleNumber || 1) - 1);
        const ratio = metricMv / refBaseFloor;
        if (active && active.frameIndex === b.frameIndex && s0 <= active.endSampleIndex + 65) {
          active.endSampleIndex = s1;
          active.endSampleNumber = b.endSampleNumber;
          active.endX = b.endX;
          active.blockCount++;
          if (metricMv > active.maxSpreadMv) {
            active.maxSpreadMv = metricMv;
            active.maxPpMv = Math.max(active.maxPpMv, b.ppMv || metricMv);
            active.peakSampleIndex = Math.round((s0 + s1) * 0.5);
            active.peakX = b.centerX;
            active.ratio = ratio;
          } else {
            active.maxPpMv = Math.max(active.maxPpMv, b.ppMv || metricMv);
          }
        } else {
          if (active) zones.push(active);
          active = {
            channelIndex: c,
            role,
            frameIndex: b.frameIndex,
            frameNumber: b.frameNumber,
            startSampleIndex: s0,
            endSampleIndex: s1,
            startSampleNumber: b.startSampleNumber,
            endSampleNumber: b.endSampleNumber,
            peakSampleIndex: Math.round((s0 + s1) * 0.5),
            startX: b.startX,
            endX: b.endX,
            peakX: b.centerX,
            maxSpreadMv: metricMv,
            maxPpMv: b.ppMv || metricMv,
            refBaselineMv: refBaseFloor,
            ratio,
            blockCount: 1,
            refName: referenceProfile.name || ''
          };
        }
      }
      if (active) zones.push(active);
      continue;
    }

    if (refKind !== REFERENCE_KINDS.ANALOG) continue;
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
