/**
 * Adaptive Multi-Scale Stability Analysis, Event Grouping & Layer A/B/C Evaluation (Sections 2, 6, 7, 8, 9, 10)
 *
 * Principles:
 *   - Role-aware terminology: 'noise' (Sabit / Gürültü Kanalı), 'wiper' (Konum / Hareket Çıkışı), 'unknown' (Genel Sinyal).
 *   - Multi-scale overlapping window analysis within frame boundaries (W = 16, 64, 256).
 *   - Stratified robust adaptive baselines (median + 1.4826 * MAD) by:
 *       (channel, role, active frameConversionParams step_mV, motion regime).
 *   - Noise channel trend removal NEVER hides real level shifts or prolonged broadband instability.
 *   - Wiper channel uses quadratic detrending to separate smooth motion & turnarounds from electrical instability.
 *   - Fixes Section 9 bugs:
 *       * LSB always uses active frameConversionParams.step (manual calibration consistent across everything).
 *       * Never fabricates ADC resolution when CSV header lacks step resolution (lsbEquivalent = null).
 *       * Separates absolute high ripple from relative thickening (relative ratio strictly > 1.0; never 0.91x).
 *       * Does not compute adc_saturation voltage deviation as clipCount * stepMv.
 *       * Does not promote pair alternation spread into false local_instability verdicts.
 *       * Scores priority by physical amplitude (mV / %FS) & adaptive separation rather than bare scope-dependent LSB.
 *   - Groups adjacent/overlapping intra-frame anomalies into unified Inspection Zones with baseline-return guard,
 *     never merging across unverified frame boundaries, and clusters repeated Noise zones by Wiper voltage region.
 */

import {
  quantileSorted,
  computeMultiScaleChannelWindows,
  MULTI_SCALE_SPECS
} from './local-variation.js';
import {
  resolveVoltageSpanConfig,
  estimateStrokePosition,
  evaluateAgainstReferenceProfile,
  detectReferenceDeviationZones
} from '../model/profiles.js';
import {
  inferProvisionalWiperRange,
  computeStrokeCoverage,
  estimateFindingPosition,
  buildSpatialFindingGroups
} from './position.js';
import {
  detectPulseWaveformCandidate,
  analyzePulseChannel,
  analyzeQuadratureAB,
  formatPulseFindingReason
} from './pulse.js';
import {
  normalizeLang,
  getSensitivityPresetLabelText,
  getPriorityLabelText,
  getCategoryLabelText,
  getConfidenceLabelText,
  getMotionStateLabelText,
  formatBoundaryNotes,
  formatRoleSuggestionReasons,
  formatCompanionSummary,
  formatFindingReasonText,
  formatLayerEvalTexts,
  formatDirectionLabelText,
  formatReliabilityLabelText,
  formatPositionDisplayText,
  formatProvisionalRangeNote,
  formatResolvedRangeLabel,
  formatSpatialGroupTexts
} from '../i18n/translations.js';

export const CHANNEL_ROLES = Object.freeze({
  UNKNOWN: 'unknown',
  NOISE: 'noise',
  WIPER: 'wiper',
  PULSE: 'pulse'
});

export function normalizeChannelRole(role) {
  if (role === 'reference' || role === 'noise') return CHANNEL_ROLES.NOISE;
  if (role === 'wiper') return CHANNEL_ROLES.WIPER;
  if (role === 'pulse') return CHANNEL_ROLES.PULSE;
  return CHANNEL_ROLES.UNKNOWN;
}

export const CHANNEL_ROLE_LABELS = Object.freeze({
  unknown: 'Genel Sinyal',
  noise: 'Sabit / Gürültü Kanalı',
  reference: 'Sabit / Gürültü Kanalı',
  wiper: 'Konum / Hareket Çıkışı',
  pulse: 'Kare Dalga / Enkoder'
});

/**
 * Developer-documented adaptive sensitivity presets (Section 4).
 * Default ('balanced') runs adaptive multi-scale scanning requiring zero manual user tuning.
 */
export const SENSITIVITY_PRESETS = Object.freeze({
  sensitive: {
    mode: 'sensitive',
    label: 'Hassas Adaptif Tarama',
    spikeMadZ: 3.4,
    spikeRatio: 1.55,
    spikeMinMv: 140,
    spikeMinLsb: 2.0,
    stepMinMv: 180,
    stepMinLsb: 2.6,
    stepMadZ: 4.0,
    thickRatio: 1.35,
    thickMadZ: 2.6,
    thickMinMv: 120,
    levelShiftMinMv: 100,
    levelShiftZ: 3.5,
    prolongedRatio: 1.45,
    sustainedRippleMinMv: 120
  },
  balanced: {
    mode: 'balanced',
    label: 'Dengeli Adaptif Tarama (Varsayılan)',
    spikeMadZ: 4.0,
    spikeRatio: 1.75,
    spikeMinMv: 165,
    spikeMinLsb: 2.3,
    stepMinMv: 210,
    stepMinLsb: 3.0,
    stepMadZ: 4.5,
    thickRatio: 1.45,
    thickMadZ: 3.2,
    thickMinMv: 140,
    levelShiftMinMv: 130,
    levelShiftZ: 4.2,
    prolongedRatio: 1.55,
    sustainedRippleMinMv: 140
  },
  strict: {
    mode: 'strict',
    label: 'Yalnızca Belirgin Sapmalar (Yüksek Eşik)',
    spikeMadZ: 5.5,
    spikeRatio: 2.3,
    spikeMinMv: 260,
    spikeMinLsb: 3.4,
    stepMinMv: 300,
    stepMinLsb: 4.0,
    stepMadZ: 6.0,
    thickRatio: 1.85,
    thickMadZ: 4.5,
    thickMinMv: 200,
    levelShiftMinMv: 200,
    levelShiftZ: 5.5,
    prolongedRatio: 1.9,
    sustainedRippleMinMv: 220
  }
});

export const DEFAULT_SCANNER_OPTIONS = Object.freeze({
  ...SENSITIVITY_PRESETS.balanced,
  topBlocksCount: 10,
  spatialTolerancePct: 5
});

function medianSorted(sortedArr) {
  const n = sortedArr.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sortedArr[mid] : (sortedArr[mid - 1] + sortedArr[mid]) / 2;
}

function medianAndMad(values) {
  if (!values || values.length === 0) return { median: 0, mad: 0, p95: 0, max: 0 };
  const sorted = Float64Array.from(values).sort();
  const med = medianSorted(sorted);
  const absDevs = new Float64Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) absDevs[i] = Math.abs(sorted[i] - med);
  absDevs.sort();
  const mad = 1.4826 * medianSorted(absDevs);
  const p95 = quantileSorted(sorted, 0.95);
  const max = sorted[sorted.length - 1];
  return { median: med, mad, p95, max };
}

function medianOfArray(arr) {
  if (!arr || !arr.length) return 0;
  const sorted = Float64Array.from(arr).sort();
  return medianSorted(sorted);
}

/**
 * Detect frame boundary flags: V/div scale changes, offset changes, and timestamp gap candidates (FR-13).
 * Strictly separated from intra-frame measurement discontinuities.
 */
export function detectBoundaryFlags(recording, windows, channelValues = null, lang = 'tr') {
  const l = normalizeLang(lang);
  const flags = [];
  if (!recording || recording.frames.length < 2) return flags;

  for (let i = 1; i < recording.frames.length; i++) {
    const prev = recording.frames[i - 1];
    const curr = recording.frames[i];
    const dt = curr.t - prev.t;
    const types = [];
    const scaleChanges = [];
    let hasTimestampGap = false;

    for (let c = 0; c < 2; c++) {
      const a = prev.ch[c];
      const b = curr.ch[c];
      if (a.scale !== b.scale || a.offset !== b.offset) {
        let medPrev = null;
        let medCurr = null;
        if (channelValues && channelValues[c] && channelValues[c][i - 1] && channelValues[c][i]) {
          medPrev = medianOfArray(channelValues[c][i - 1]);
          medCurr = medianOfArray(channelValues[c][i]);
        }
        scaleChanges.push({
          c,
          oldScale: a.scale,
          newScale: b.scale,
          oldOffset: a.offset,
          newOffset: b.offset,
          medPrev,
          medCurr
        });
        types.push('scale_or_offset_change');
      }
    }

    if (dt > prev.span * 1.1) {
      hasTimestampGap = true;
      types.push('timestamp_gap_candidate');
    }

    if (scaleChanges.length > 0 || hasTimestampGap) {
      const flag = {
        i,
        fromFrameNumber: i,
        toFrameNumber: i + 1,
        transitionLabel: `${i} → ${i + 1}`,
        t: curr.t,
        prevT: prev.t,
        dt,
        prevSpan: prev.span,
        x: windows[i].start,
        types,
        scaleChanges,
        hasTimestampGap
      };
      flag.notes = formatBoundaryNotes(flag, l);
      flags.push(flag);
    }
  }

  return flags;
}

/**
 * Automatically suggest channel roles (Noise Kanalı vs Cetvel Çıkışı vs Bilinmiyor) from signal behavior.
 * Channel index and color NEVER dictate role.
 */
export function suggestChannelRoles(recording, channelValues, blockMetrics, lang = 'tr') {
  const l = normalizeLang(lang);
  const stats = [0, 1].map(c => {
    const frames = channelValues[c] || [];
    let totalPoints = 0;
    for (let i = 0; i < frames.length; i++) totalPoints += frames[i].length;

    if (totalPoints === 0) {
      return { totalPoints: 0, minV: 0, maxV: 0, spanV: 0, p90SpanV: 0, medianV: 0, activeRampRatio: 0 };
    }

    const all = new Float64Array(totalPoints);
    let offset = 0;
    for (let i = 0; i < frames.length; i++) {
      all.set(frames[i], offset);
      offset += frames[i].length;
    }
    const sorted = all.slice().sort();
    const minV = sorted[0];
    const maxV = sorted[sorted.length - 1];
    const spanV = maxV - minV;
    const p90SpanV = quantileSorted(sorted, 0.95) - quantileSorted(sorted, 0.05);
    const medianV = quantileSorted(sorted, 0.5);

    const blocks = (blockMetrics && blockMetrics[c]) || [];
    let rampBlocks = 0;
    for (let b = 0; b < blocks.length; b++) {
      if (Math.abs(blocks[b].slopeVPerSec) > 0.8) rampBlocks++;
    }
    const activeRampRatio = blocks.length > 0 ? rampBlocks / blocks.length : 0;

    return {
      totalPoints,
      minV,
      maxV,
      spanV,
      p90SpanV,
      medianV,
      activeRampRatio
    };
  });

  if (recording.frames.length < 2 || stats[0].totalPoints < 3200) {
    const out = {
      roles: [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN],
      reasonKind: 'insufficient',
      stats
    };
    out.reasons = formatRoleSuggestionReasons(out, l);
    return out;
  }

  const pulseProbes = [0, 1].map(c => detectPulseWaveformCandidate(channelValues[c] || []));
  const isMoving0 = stats[0].spanV >= 2.0 && stats[0].p90SpanV >= 1.0;
  const isMoving1 = stats[1].spanV >= 2.0 && stats[1].p90SpanV >= 1.0;

  if (pulseProbes[0].isPulse || pulseProbes[1].isPulse) {
    // ContextRail: TASK-0018
    // Invariant: Each channel is assigned its own detected role independently (allowing mixed Pulse + Analog without forced coupling).
    const roles = [0, 1].map(c => {
      if (pulseProbes[c].isPulse) return CHANNEL_ROLES.PULSE;
      const moving = c === 0 ? isMoving0 : isMoving1;
      if (!moving && stats[c].spanV < 2.0) return CHANNEL_ROLES.NOISE;
      if (moving) return CHANNEL_ROLES.WIPER;
      return CHANNEL_ROLES.UNKNOWN;
    });
    const out = {
      roles,
      reasonKind: 'pulse_detected',
      stats,
      pulseProbes
    };
    out.reasons = formatRoleSuggestionReasons(out, l);
    return out;
  }

  if ((isMoving0 && isMoving1) || (!isMoving0 && !isMoving1)) {
    const out = {
      roles: [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN],
      reasonKind: isMoving0 && isMoving1 ? 'both_moving' : 'both_static',
      stats
    };
    out.reasons = formatRoleSuggestionReasons(out, l);
    return out;
  }

  if (!isMoving0 && isMoving1) {
    const out = {
      roles: [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER],
      reasonKind: 'ch0_noise_ch1_wiper',
      stats
    };
    out.reasons = formatRoleSuggestionReasons(out, l);
    return out;
  }

  const out = {
    roles: [CHANNEL_ROLES.WIPER, CHANNEL_ROLES.NOISE],
    reasonKind: 'ch1_noise_ch0_wiper',
    stats
  };
  out.reasons = formatRoleSuggestionReasons(out, l);
  return out;
}

/**
 * Describe nominal voltage slope state without claiming physical mechanical velocity or Hz.
 */
export function classifyBlockMotion(block, lang = 'tr') {
  const l = normalizeLang(lang);
  const slope = block.slopeVPerSec || 0;
  const curvatureDiff = (block.p90Mv || 0) - (block.quadP90Mv || 0);
  if (curvatureDiff > 80 && curvatureDiff > (block.quadP90Mv || 0) * 0.6) {
    return { code: 'turnaround', slope, label: getMotionStateLabelText('turnaround', slope, l) };
  }
  if (slope > 1.2) {
    return { code: 'forward_ramp', slope, label: getMotionStateLabelText('forward_ramp', slope, l) };
  }
  if (slope < -1.2) {
    return { code: 'reverse_ramp', slope, label: getMotionStateLabelText('reverse_ramp', slope, l) };
  }
  return { code: 'static', slope, label: getMotionStateLabelText('static', slope, l) };
}

function getMotionRegimeKey(win, role) {
  if (role === CHANNEL_ROLES.NOISE) return 'noise_all';
  const motion = classifyBlockMotion(win);
  if (motion.code === 'static') return 'static';
  if (motion.code === 'turnaround') return 'turnaround';
  return 'moving';
}

/**
 * Extract active step resolution (mV/LSB) strictly from Layer 2 frameConversionParams or declared CSV header.
 * Returns null when unknown (NEVER fabricates ADC resolution).
 */
function getActiveFrameStepMv(recording, frameConversionParams, channelIndex, frameIndex) {
  const params =
    frameConversionParams &&
    frameConversionParams[channelIndex] &&
    frameConversionParams[channelIndex][frameIndex];
  if (params && Number.isFinite(params.step) && params.step > 0) {
    return params.step;
  }
  if (params && Number.isFinite(params.knownResolutionMv) && params.knownResolutionMv > 0) {
    return params.knownResolutionMv;
  }
  const f = recording.frames[frameIndex];
  const ch = f && f.ch[channelIndex];
  if (ch && ch.headerMeta && Number.isFinite(ch.headerMeta.resolutionMv) && ch.headerMeta.resolutionMv > 0) {
    return ch.headerMeta.resolutionMv;
  }
  return null;
}

/**
 * Build same-setting contiguous frame segment IDs so DC scale/offset changes do not trigger fake intra-segment level shifts.
 */
function buildContiguousCalSegments(recording, frameConversionParams, channelIndex) {
  const segIds = new Int32Array(recording.frames.length);
  const segKeys = [];
  let curSeg = -1;
  let prevKey = null;

  for (let i = 0; i < recording.frames.length; i++) {
    const ch = recording.frames[i].ch[channelIndex];
    const stepMv = getActiveFrameStepMv(recording, frameConversionParams, channelIndex, i);
    const params =
      frameConversionParams && frameConversionParams[channelIndex] && frameConversionParams[channelIndex][i];
    const zero = params && params.zero !== null && params.zero !== undefined ? params.zero : '';
    const key = `${stepMv ?? 'unk'}:${ch.offset ?? ''}:${zero}`;
    if (key !== prevKey) {
      curSeg++;
      prevKey = key;
      segKeys.push(key);
    }
    segIds[i] = curSeg;
  }
  return { segIds, segKeys };
}

/**
 * Describe companion channel's synchronous state (noting uncertainty cleanly).
 */
function extractCompanionMeta(valuesArr, nominalStart, nominalEnd, sampleStartIdx, sampleEndIdx, chanIndex, role) {
  if (!valuesArr || !valuesArr.length) return { empty: true, chanIndex, role };
  const i0 = Math.max(0, Math.min(valuesArr.length - 1, sampleStartIdx));
  const i1 = Math.max(i0, Math.min(valuesArr.length - 1, sampleEndIdx));
  let minV = Infinity;
  let maxV = -Infinity;
  let sum = 0;
  const count = i1 - i0 + 1;
  for (let k = i0; k <= i1; k++) {
    const v = valuesArr[k];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    sum += v;
  }
  const meanV = sum / count;
  const ppMv = (maxV - minV) * 1000;
  const dtNom = Math.max(1e-6, nominalEnd - nominalStart);
  const approxSlope = count >= 2 ? (valuesArr[i1] - valuesArr[i0]) / dtNom : 0;
  const isMoving = Math.abs(approxSlope) >= 1.2 || ppMv >= 400;
  return { empty: false, chanIndex, role, minV, maxV, meanV, ppMv, approxSlope, isMoving };
}

/**
 * Physical-magnitude priority scoring (Sections 6 & 9):
 * Same physical excursion (e.g. 500 mV) gets comparable priority regardless of oscilloscope V/div,
 * augmented by adaptive separation (MAD z-score), repeatability across scales, and optional %FS / Layer C tolerance.
 */
function scoreAndPrioritize({
  category,
  measuredMv,
  stepMv,
  baselineRatio,
  madZ,
  scaleCount,
  sampleSpanCount,
  isNearSettingChange,
  role,
  productConfig,
  channelTolMv = null,
  hasDropoutStep,
  hasSaturation
}) {
  const effMeasuredMv = Math.round(measuredMv * 100) / 100;
  const resolvedSpan = resolveVoltageSpanConfig(productConfig, null);
  const fullScaleV = resolvedSpan.usable ? resolvedSpan.vSpanV : productConfig && Number(productConfig.fullScaleV);
  const tolMv =
    Number.isFinite(Number(channelTolMv)) && Number(channelTolMv) > 0
      ? Number(channelTolMv)
      : productConfig && Number(productConfig.toleranceMv);
  const pctFs = Number.isFinite(fullScaleV) && fullScaleV > 0 ? (effMeasuredMv / (fullScaleV * 1000)) * 100 : null;
  const exceedsTol = Number.isFinite(tolMv) && tolMv > 0 && effMeasuredMv > tolMv;

  if (Number.isFinite(tolMv) && tolMv > 0) {
    const tolRatio = effMeasuredMv / tolMv;
    let score = Math.round(Math.max(15, Math.min(99, 45 + (tolRatio - 1) * 38)));
    if (hasSaturation) score = Math.max(score, 85);
    const priorityTier = hasSaturation || exceedsTol || effMeasuredMv >= tolMv ? 'high' : 'low';
    const lsb = stepMv && stepMv > 0 ? effMeasuredMv / stepMv : null;
    const nearQuantBorder = lsb !== null && lsb <= 2.4;
    const priorityLabel = getPriorityLabelText(priorityTier, exceedsTol || effMeasuredMv >= tolMv, nearQuantBorder, 'tr');
    return { score, priorityTier, priorityLabel, exceedsTol: exceedsTol || effMeasuredMv >= tolMv, lsb, nearQuantBorder };
  }

  // Base physical prominence in mV (scale-independent, smooth 0..44 curve across 80..700 mV)
  let physPoints = Math.min(44, Math.max(0, (effMeasuredMv - 80) / 14));
  if (role === CHANNEL_ROLES.WIPER && pctFs !== null) {
    physPoints = Math.max(physPoints, Math.min(44, pctFs * 6.5));
  }

  const zPoints = Math.min(20, Math.max(0, madZ - 2.5) * 2.8);
  const ratioPoints = Math.min(20, Math.max(0, baselineRatio - 1.3) * 5.2);
  const multiScaleBonus = scaleCount >= 2 ? 7 : 0;
  const repeatBonus = category === 'repeated_noise_burst' || category === 'noise_level_shift' ? 5 : 0;
  const tolBonus = exceedsTol ? 20 : 0;
  const settingPenalty = isNearSettingChange ? 8 : 0;

  // Quantization uncertainty penalty ONLY when signal amplitude barely exceeds 2 LSB
  const lsb = stepMv && stepMv > 0 ? effMeasuredMv / stepMv : null;
  const nearQuantBorder = lsb !== null && lsb <= 2.4;
  const quantPenalty = nearQuantBorder ? 18 : 0;

  let score = Math.round(
    Math.max(10, Math.min(99, physPoints + zPoints + ratioPoints + multiScaleBonus + repeatBonus + tolBonus - settingPenalty - quantPenalty))
  );

  if (hasSaturation) score = Math.max(score, 85);
  if (hasDropoutStep && effMeasuredMv >= 280) score = Math.min(99, score + 6);

  let priorityTier = 'low';

  if (exceedsTol || hasSaturation) {
    priorityTier = 'high';
  } else if (nearQuantBorder && effMeasuredMv < 220 && category !== 'sudden_dropout') {
    priorityTier = 'low';
  } else if (
    score >= 66 ||
    effMeasuredMv >= 460 ||
    (hasDropoutStep && effMeasuredMv >= 380)
  ) {
    priorityTier = 'high';
  } else if (score >= 46 && effMeasuredMv >= 165) {
    priorityTier = 'medium';
  }

  void sampleSpanCount;
  const priorityLabel = getPriorityLabelText(priorityTier, exceedsTol, nearQuantBorder, 'tr');
  return { score, priorityTier, priorityLabel, exceedsTol, lsb, nearQuantBorder };
}

/**
 * Unified Adaptive Multi-Scale Stability Scanner & Event Grouping Engine.
 */
export function scanInspectionCandidates(
  recording,
  channelValues,
  blockMetrics,
  flags,
  effectiveRoles,
  windows,
  userOptions = {},
  productConfig = null,
  frameConversionParams = null,
  referenceProfile = null
) {
  const lang = normalizeLang(userOptions && userOptions.lang);
  const modeKey =
    userOptions.mode && SENSITIVITY_PRESETS[userOptions.mode] ? userOptions.mode : 'balanced';
  const preset = SENSITIVITY_PRESETS[modeKey];
  const opts = { ...DEFAULT_SCANNER_OPTIONS, ...preset, ...userOptions };
  if (userOptions.spikeMinMv !== undefined && userOptions.spikeMinMv > 0) {
    opts.spikeMinMv = userOptions.spikeMinMv;
  }

  const normalizedRoles = [
    normalizeChannelRole(effectiveRoles && effectiveRoles[0]),
    normalizeChannelRole(effectiveRoles && effectiveRoles[1])
  ];

  const wiperChannelIdx =
    normalizedRoles[0] === CHANNEL_ROLES.WIPER
      ? 0
      : normalizedRoles[1] === CHANNEL_ROLES.WIPER
        ? 1
        : null;
  const provisionalRange = inferProvisionalWiperRange(recording, channelValues, wiperChannelIdx, lang);
  const resolvedVoltageSpan = resolveVoltageSpanConfig(productConfig, provisionalRange, lang);
  const strokeCoverage = computeStrokeCoverage(
    recording,
    channelValues,
    wiperChannelIdx,
    productConfig,
    provisionalRange
  );

  const legacyTol =
    productConfig && Number.isFinite(Number(productConfig.toleranceMv)) && Number(productConfig.toleranceMv) > 0
      ? Number(productConfig.toleranceMv)
      : null;
  const prodTolMvByCh = [0, 1].map(c => {
    const raw = productConfig ? (c === 0 ? productConfig.toleranceMvCh1 : productConfig.toleranceMvCh2) : undefined;
    if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) > 0) {
      return Number(raw);
    }
    return raw === null ? null : legacyTol;
  });
  const anyTolSet = prodTolMvByCh[0] !== null || prodTolMvByCh[1] !== null;
  const prodTolMv = anyTolSet ? (prodTolMvByCh[0] ?? prodTolMvByCh[1]) : null;

  const flagFrameSet = new Set();
  for (const f of flags || []) {
    flagFrameSet.add(f.i);
    flagFrameSet.add(f.i - 1);
  }

  // Compute multi-scale sliding windows (W = 16, 64, and W = 256 for Noise channel) strictly within frame boundaries
  const multiScaleByChannel = [0, 1].map(c => {
    const byScale = {};
    const role = normalizedRoles[c];
    for (const spec of MULTI_SCALE_SPECS) {
      if (spec.scaleTag === 'macro' && role !== CHANNEL_ROLES.NOISE) {
        byScale[spec.scaleTag] = null;
        continue;
      }
      byScale[spec.scaleTag] = computeMultiScaleChannelWindows(channelValues[c], windows, spec);
    }
    return byScale;
  });

  // Compute channel-level & stratified adaptive baselines (grouped by active step_mV, role, motion regime)
  const channelBaselines = [0, 1].map(c => {
    const role = normalizedRoles[c];
    const blocks = blockMetrics[c] || [];
    const medWindows = multiScaleByChannel[c].medium;

    const stepsUsed = [];
    for (let fi = 0; fi < recording.frames.length; fi++) {
      const st = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
      if (st !== null) stepsUsed.push(st);
    }
    const resolutionKnown = stepsUsed.length > 0;
    const typicalStepMv = resolutionKnown ? medianOfArray(stepsUsed) : null;

    const p90Stats = medianAndMad(blocks.map(b => b.p90Mv));
    const quadP90Stats = medianAndMad(blocks.map(b => b.quadP90Mv));
    const quadPpStats = medianAndMad(blocks.map(b => b.quadPpMv));
    const ppStats = medianAndMad(blocks.map(b => b.ppMv));
    const rawP90Stats = medianAndMad(blocks.map(b => b.rawP90Mv));
    const rawPpStats = medianAndMad(blocks.map(b => b.rawPpMv));

    // Stratified baselines by (scaleTag, stepKey, motionRegimeKey) and pooled fallback by (scaleTag, stepKey)
    const strata = new Map();
    for (const spec of MULTI_SCALE_SPECS) {
      const wins = multiScaleByChannel[c][spec.scaleTag];
      if (!wins) continue;
      const byStepPool = new Map();
      const byStratum = new Map();

      for (const w of wins) {
        const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, w.frameIndex);
        const stepKey = stepMv !== null ? String(stepMv) : 'unk';
        const motionKey = getMotionRegimeKey(w, role);
        const fullKey = `${stepKey}|${motionKey}`;

        if (!byStepPool.has(stepKey)) byStepPool.set(stepKey, []);
        byStepPool.get(stepKey).push(w);

        if (!byStratum.has(fullKey)) byStratum.set(fullKey, []);
        byStratum.get(fullKey).push(w);
      }

      const summarizePool = list => {
        const spreadList = list.map(x => (role === CHANNEL_ROLES.NOISE ? x.rawP90Mv : x.quadP90Mv));
        const ppList = list.map(x => (role === CHANNEL_ROLES.NOISE ? x.rawPpMv : x.quadPpMv));
        const devList = list.map(x =>
          role === CHANNEL_ROLES.NOISE ? x.maxRawDevFromMedianMv : x.maxAbsQuadResMv
        );
        const madList = list.map(x => (role === CHANNEL_ROLES.NOISE ? x.rawIqrMv * 0.74 : x.quadMadMv));
        return {
          count: list.length,
          spread: medianAndMad(spreadList),
          pp: medianAndMad(ppList),
          dev: medianAndMad(devList),
          localSigma: medianAndMad(madList)
        };
      };

      const stepFallbackMap = new Map();
      for (const [k, list] of byStepPool) {
        stepFallbackMap.set(k, summarizePool(list));
      }

      const strataMap = new Map();
      for (const [k, list] of byStratum) {
        if (list.length >= 6) {
          strataMap.set(k, summarizePool(list));
        }
      }

      strata.set(spec.scaleTag, { strataMap, stepFallbackMap });
    }

    // Per-contiguous-calibration-segment DC location baseline (prevents mid-recording scale switches from polluting DC baseline)
    const { segIds } = buildContiguousCalSegments(recording, frameConversionParams, c);
    const segMedsBySeg = new Map();
    for (const w of medWindows) {
      const sid = segIds[w.frameIndex];
      if (!segMedsBySeg.has(sid)) segMedsBySeg.set(sid, []);
      segMedsBySeg.get(sid).push(w.medianV);
    }
    const segmentBaselines = new Map();
    for (const [sid, meds] of segMedsBySeg) {
      const mStat = medianAndMad(meds);
      segmentBaselines.set(sid, {
        medianV: mStat.median,
        madMv: Math.max(10, mStat.mad * 1000)
      });
    }

    const useRawCanonical = role !== CHANNEL_ROLES.WIPER;
    const chTolMv = prodTolMvByCh[c];
    const modeScale = modeKey === 'sensitive' ? 0.85 : modeKey === 'strict' ? 1.4 : 1.0;
    const ownSpreadStats = useRawCanonical ? rawP90Stats : quadP90Stats;
    const ownPpStats = useRawCanonical ? rawPpStats : quadPpStats;
    const quantStepFloor = typicalStepMv ? typicalStepMv * 2.4 : 25;
    const autoThresholdMv = Math.round(
      Math.max(quantStepFloor, ownPpStats.median * 1.3 + ownPpStats.mad, 40) * modeScale
    );
    const autoSpikeFloorMv = Math.round(
      Math.max(
        typicalStepMv ? typicalStepMv * opts.spikeMinLsb : 25,
        ownSpreadStats.median * 1.15 * modeScale,
        40 * modeScale
      )
    );
    const autoStepFloorMv = Math.round(
      Math.max(
        typicalStepMv ? typicalStepMv * opts.stepMinLsb : 35,
        ownSpreadStats.median * 1.5 * modeScale,
        50 * modeScale
      )
    );
    const autoThickFloorMv = Math.round(
      Math.max(
        typicalStepMv ? typicalStepMv * 2.4 : 25,
        ownSpreadStats.median * 1.15 * modeScale,
        35 * modeScale
      )
    );
    const autoLevelShiftFloorMv = Math.round(
      Math.max(
        typicalStepMv ? typicalStepMv * 2.4 : 30,
        ownSpreadStats.median * 1.15 * modeScale,
        40 * modeScale
      )
    );
    const autoProlongedFloorMv = autoThickFloorMv;

    const sustainedTriggerMv = chTolMv !== null && chTolMv > 0
      ? chTolMv
      : typicalStepMv
        ? Math.round(Math.max(typicalStepMv * 5.5, ownPpStats.median * 1.8 + 3.0 * ownPpStats.mad, autoThresholdMv * 1.25))
        : Math.round(autoThresholdMv * 1.5);
    const highRippleBlockCount = blocks.filter(b =>
      (useRawCanonical ? b.rawPpMv : b.quadPpMv) >= sustainedTriggerMv
    ).length;
    const highRippleRatio = blocks.length > 0 ? highRippleBlockCount / blocks.length : 0;

    return {
      channelIndex: c,
      role,
      resolutionKnown,
      typicalStepMv,
      toleranceMv: chTolMv,
      autoThresholdMv,
      autoSpikeFloorMv,
      autoStepFloorMv,
      autoThickFloorMv,
      autoLevelShiftFloorMv,
      autoProlongedFloorMv,
      medianP90Mv: p90Stats.median,
      p95P90Mv: p90Stats.p95,
      medianQuadP90Mv: quadP90Stats.median,
      p95QuadP90Mv: quadP90Stats.p95,
      maxQuadP90Mv: quadP90Stats.max,
      medianQuadPpMv: quadPpStats.median,
      p95QuadPpMv: quadPpStats.p95,
      maxQuadPpMv: quadPpStats.max,
      medianPpMv: ppStats.median,
      p95PpMv: ppStats.p95,
      maxPpMv: ppStats.max,
      medianRawP90Mv: rawP90Stats.median,
      p95RawP90Mv: rawP90Stats.p95,
      maxRawP90Mv: rawP90Stats.max,
      medianRawPpMv: rawPpStats.median,
      p95RawPpMv: rawPpStats.p95,
      maxRawPpMv: rawPpStats.max,
      canonicalMetricKind: useRawCanonical ? 'raw' : 'detrended',
      canonicalP90MedMv: useRawCanonical ? rawP90Stats.median : quadP90Stats.median,
      canonicalP90P95Mv: useRawCanonical ? rawP90Stats.p95 : quadP90Stats.p95,
      canonicalPpMedMv: useRawCanonical ? rawPpStats.median : quadPpStats.median,
      canonicalPpP95Mv: useRawCanonical ? rawPpStats.p95 : quadPpStats.p95,
      canonicalPpMaxMv: useRawCanonical ? rawPpStats.max : quadPpStats.max,
      sustainedLimitMv: sustainedTriggerMv,
      highRippleBlockCount,
      highRippleRatio,
      strata,
      segIds,
      segmentBaselines
    };
  });

  const rawTriggers = [];
  const channelFindingsSummaryOnly = [];
  const pulseResults = [null, null];
  const pulseFindings = [];

  function lookupBaseline(base, scaleTag, stepMv, motionKey) {
    const pack = base.strata.get(scaleTag);
    const stepKey = stepMv !== null ? String(stepMv) : 'unk';
    const fullKey = `${stepKey}|${motionKey}`;
    return pack.strataMap.get(fullKey) || pack.stepFallbackMap.get(stepKey);
  }

  for (let c = 0; c < 2; c++) {
    const otherC = 1 - c;
    const role = normalizedRoles[c];
    const base = channelBaselines[c];
    const chTolMv = prodTolMvByCh[c];

    // A. ADC Saturation runs (contiguous runs inside each frame; NEVER computes clipCount * stepMv!)
    for (let fi = 0; fi < recording.frames.length; fi++) {
      const f = recording.frames[fi];
      const w = windows[fi];
      const ch = f.ch[c];
      const vals = channelValues[c][fi];
      if (!ch.raw) continue;

      const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
      let clipStart = -1;
      let clipCount = 0;
      let firstClip = -1;
      let lastClip = -1;
      let minV = Infinity;
      let maxV = -Infinity;
      for (let s = 0; s < ch.raw.length; s++) {
        const v = vals[s];
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
        if (ch.raw[s] <= 1 || ch.raw[s] >= 254) {
          if (clipStart < 0) clipStart = s;
          if (firstClip < 0) firstClip = s;
          lastClip = s;
          clipCount++;
        }
      }

      if (clipCount > 0) {
        const frameExcursionMv = (maxV - minV) * 1000;
        const peakX = w.start + (w.span * firstClip) / vals.length;
        const clipPct = (clipCount / ch.raw.length) * 100;
        const _reasonMeta = { kind: 'adc_saturation', clipCount, clipPct, minV, maxV };
        rawTriggers.push({
          triggerType: 'adc_saturation',
          category: 'adc_saturation',
          categoryLabel: getCategoryLabelText('adc_saturation', null, lang),
          scaleTag: 'frame',
          channelIndex: c,
          frameIndex: fi,
          frameNumber: fi + 1,
          startSampleIndex: firstClip,
          endSampleIndex: lastClip,
          peakSampleIndex: firstClip,
          startX: w.start + (w.span * firstClip) / vals.length,
          endX: w.start + (w.span * lastClip) / vals.length,
          peakX,
          peakY: vals[firstClip],
          measuredDeviationMv: frameExcursionMv,
          stepMv,
          baselineValueMv: frameExcursionMv,
          baselineRatio: 1,
          madZScore: 5,
          saturatedSampleCount: clipCount,
          _reasonMeta,
          reasonText: formatFindingReasonText(_reasonMeta, lang),
          nearSettingChange: flagFrameSet.has(fi)
        });
      }
    }

    // Dedicated Square Wave / Pulse Encoder branch: evaluates digital logic timing & plateau ringing
    // strictly inside frame boundaries instead of misclassifying 5 V / 24 V switching edges as analog spikes.
    if (role === CHANNEL_ROLES.PULSE) {
      const pRes = analyzePulseChannel({
        recording,
        windows,
        channelValues,
        frameConversionParams,
        channelIndex: c,
        chTolMv,
        flagFrameSet,
        blockSize: 64,
        lang
      });
      pulseResults[c] = pRes;
      if (base) {
        base.canonicalMetricKind = 'pulse_plateau';
        base.canonicalP90MedMv = pRes.summary.plateauP90MedMv;
        base.canonicalP90P95Mv = pRes.summary.plateauP90P95Mv;
        base.canonicalPpMedMv = pRes.summary.plateauP90MedMv;
        base.canonicalPpP95Mv = pRes.summary.plateauP90P95Mv;
        base.canonicalPpMaxMv = pRes.summary.plateauMaxMv;
        base.medianPpMv = pRes.summary.plateauP90MedMv;
        base.p95PpMv = pRes.summary.plateauP90P95Mv;
        base.maxPpMv = pRes.summary.plateauMaxMv;
        base.autoThresholdMv = Math.round(
          Math.max(pRes.summary.amplitudeV * 1000 * 0.14, base.typicalStepMv ? base.typicalStepMv * 3.0 : 120, 180)
        );
        base.pulseSummary = pRes.summary;
      }
      for (const pf of pRes.findings) pulseFindings.push(pf);
      continue;
    }

    // ContextRail: TASK-0007
    // Invariant: Explicit CH1/CH2 tolerance pools run deterministic NMS before thresholding so raising Tol never increases finding count.
    // B. Fixed Intra-Frame NMS Tolerance Pool (when CH Tolerance mV is explicitly set -> monotonic in Tol!)
    //    or Independent Channel Adaptive Multi-Scale Detection (when CH Tolerance is unset)
    if (chTolMv !== null && chTolMv > 0) {
      const medWins = multiScaleByChannel[c].medium || [];
      const winsByFrame = new Map();
      for (let wi = 0; wi < medWins.length; wi++) {
        const win = medWins[wi];
        let arr = winsByFrame.get(win.frameIndex);
        if (!arr) {
          arr = [];
          winsByFrame.set(win.frameIndex, arr);
        }
        arr.push(win);
      }

      for (const [fi, frameWins] of winsByFrame) {
        const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
        const vals = channelValues[c][fi];
        const wObj = windows[fi];
        const cands = frameWins.map(win => {
          const devMv = role === CHANNEL_ROLES.WIPER ? win.quadPpMv : win.rawPpMv;
          const spreadMv = role === CHANNEL_ROLES.WIPER ? win.quadP90Mv : win.rawP90Mv;
          const peakIdx =
            role === CHANNEL_ROLES.WIPER ? win.maxAbsQuadResSampleIndex : win.maxRawDevFromMedianSampleIndex;
          return { win, devMv, spreadMv, peakIdx };
        });
        // Order deterministically independent of chTolMv so greedy NMS yields a fixed local-peak pool
        cands.sort((a, b) => b.devMv - a.devMv || a.win.startSampleIndex - b.win.startSampleIndex);

        const framePeaks = [];
        for (let ci = 0; ci < cands.length; ci++) {
          const cand = cands[ci];
          let suppressed = false;
          for (let ki = 0; ki < framePeaks.length; ki++) {
            if (Math.abs(cand.peakIdx - framePeaks[ki].peakIdx) < 48) {
              suppressed = true;
              break;
            }
          }
          if (!suppressed) framePeaks.push(cand);
        }

        framePeaks.sort((a, b) => a.win.startSampleIndex - b.win.startSampleIndex);
        for (let ki = 0; ki < framePeaks.length; ki++) {
          const { win, devMv, spreadMv, peakIdx } = framePeaks[ki];
          if (devMv < chTolMv) continue;
          const _reasonMeta = {
            kind: 'tolerance_exceedance',
            devMv,
            spreadMv,
            tolMv: chTolMv,
            ratio: devMv / chTolMv
          };
          rawTriggers.push({
            triggerType: 'tolerance_exceedance',
            category: 'tolerance_exceedance',
            categoryLabel: getCategoryLabelText('tolerance_exceedance', null, lang),
            scaleTag: 'medium',
            channelIndex: c,
            frameIndex: fi,
            frameNumber: fi + 1,
            startSampleIndex: win.startSampleIndex,
            endSampleIndex: win.endSampleIndex,
            peakSampleIndex: peakIdx,
            startX: win.startX,
            endX: win.endX,
            peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
            peakY: vals[peakIdx],
            measuredDeviationMv: devMv,
            stepMv,
            baselineValueMv: chTolMv,
            baselineRatio: devMv / chTolMv,
            madZScore: 3.0,
            _reasonMeta,
            reasonText: formatFindingReasonText(_reasonMeta, lang),
            nearSettingChange: flagFrameSet.has(fi)
          });
        }
      }
    } else {
      // Multi-Scale Sliding Window Detection (W = 16, 64, and W = 256 for Noise — strict intra-frame)
      for (const scaleTag of ['micro', 'medium', 'macro']) {
        const wins = multiScaleByChannel[c][scaleTag];
        if (!wins) continue;

        for (let wi = 0; wi < wins.length; wi++) {
          const win = wins[wi];
          const fi = win.frameIndex;
          const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
          const motionKey = getMotionRegimeKey(win, role);
          const ref = lookupBaseline(base, scaleTag, stepMv, motionKey);
          if (!ref) continue;

          const quantFloor = stepMv ? stepMv * 1.1 : 22;
          const vals = channelValues[c][fi];

          // 1. Short Impulse / Spike Check (Micro W=16 & Medium W=64)
          if (scaleTag === 'micro' || scaleTag === 'medium') {
            const spikeDevMv = role === CHANNEL_ROLES.NOISE ? win.maxRawDevFromMedianMv : win.maxAbsQuadResMv;
            const devMv = role === CHANNEL_ROLES.NOISE ? win.rawPpMv : win.quadPpMv;
            const peakIdx = role === CHANNEL_ROLES.NOISE ? win.maxRawDevFromMedianSampleIndex : win.maxAbsQuadResSampleIndex;
            const baseMedSpread = Math.max(quantFloor, ref.spread.median);
            const robustSigma = Math.max(quantFloor * 0.55, ref.spread.mad);
            const madZ = (spikeDevMv - baseMedSpread) / robustSigma;
            const ratio = spikeDevMv / baseMedSpread;
            const minMvFloor = Math.max(
              base.autoSpikeFloorMv,
              stepMv ? stepMv * opts.spikeMinLsb : 0
            );

            // Compare BOTH deviation from median and full window excursion against minMvFloor
            const peakOutlier =
              role === CHANNEL_ROLES.NOISE
                ? Math.max(win.maxRawDevFromMedianMv, devMv * 0.85)
                : Math.max(win.maxAbsQuadResMv, win.outlierDiffMv);
            const ppRatio = devMv / Math.max(quantFloor, ref.pp.median);
            const clearImpulseHit =
              (ratio >= opts.spikeRatio && madZ >= opts.spikeMadZ) ||
              (ppRatio >= 2.75 && (!stepMv || (devMv >= stepMv * 4.5 && (stepMv >= 60 || ppRatio >= 3.2))));

            if (peakOutlier >= minMvFloor && clearImpulseHit) {
              const wObj = windows[fi];
              const _reasonMeta = {
                kind: 'isolated_spike',
                spikeDevMv,
                winLen: scaleTag === 'micro' ? 16 : 64,
                devMv
              };
              rawTriggers.push({
                triggerType: 'isolated_spike',
                category: 'isolated_spike',
                categoryLabel: getCategoryLabelText('isolated_spike', null, lang),
                scaleTag,
                channelIndex: c,
                frameIndex: fi,
                frameNumber: fi + 1,
                startSampleIndex: win.startSampleIndex,
                endSampleIndex: win.endSampleIndex,
                peakSampleIndex: peakIdx,
                startX: win.startX,
                endX: win.endX,
                peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
                peakY: vals[peakIdx],
                measuredDeviationMv: devMv,
                peakFromMedianMv: spikeDevMv,
                stepMv,
                baselineValueMv: Math.max(quantFloor, ref.pp.median),
                baselineRatio: devMv / Math.max(quantFloor, ref.pp.median),
                madZScore: madZ,
                _reasonMeta,
                reasonText: formatFindingReasonText(_reasonMeta, lang),
                nearSettingChange: flagFrameSet.has(fi)
              });
            }
          }

          // 2. Contact Dropout / Level Step Discontinuity Check (W=16 & W=64 — resistant to 1-sample spike & smooth ramp!)
          if (scaleTag === 'micro' || scaleTag === 'medium') {
            const stepFloorMv = Math.max(
              base.autoStepFloorMv,
              stepMv ? stepMv * opts.stepMinLsb : 0
            );
            // For Wiper moving fast, require stepShift to clearly exceed block residual MAD
            const localNoiseFloor = Math.max(quantFloor, ref.localSigma.median * 3.0);
            const stepThreshold = Math.max(stepFloorMv, localNoiseFloor);

            if (win.stepShiftMv >= stepThreshold && win.quadMadMv < win.stepShiftMv * 0.45) {
              const wObj = windows[fi];
              const peakIdx = win.stepShiftSampleIndex;
              const madZ = (win.stepShiftMv - ref.localSigma.median) / Math.max(20, ref.localSigma.mad);
              const _reasonMeta = { kind: 'sudden_dropout', stepShiftMv: win.stepShiftMv };
              rawTriggers.push({
                triggerType: 'sudden_dropout',
                category: 'sudden_dropout',
                categoryLabel: getCategoryLabelText('sudden_dropout', null, lang),
                scaleTag,
                channelIndex: c,
                frameIndex: fi,
                frameNumber: fi + 1,
                startSampleIndex: win.startSampleIndex,
                endSampleIndex: win.endSampleIndex,
                peakSampleIndex: peakIdx,
                startX: win.startX,
                endX: win.endX,
                peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
                peakY: vals[peakIdx],
                measuredDeviationMv: win.stepShiftMv,
                stepMv,
                baselineValueMv: Math.max(quantFloor, ref.spread.median),
                baselineRatio: win.stepShiftMv / Math.max(quantFloor, ref.spread.median),
                madZScore: Math.max(opts.stepMadZ, madZ),
                _reasonMeta,
                reasonText: formatFindingReasonText(_reasonMeta, lang),
                nearSettingChange: flagFrameSet.has(fi)
              });
            }
          }

          // 3. Relative Local Thickening (W=64 — strictly > 1.0x baseline on consistent spread metric; NEVER pair-driven!)
          if (scaleTag === 'medium') {
            const spreadMv = role === CHANNEL_ROLES.NOISE ? win.rawP90Mv : win.quadP90Mv;
            const baseMedSpread = Math.max(quantFloor, ref.spread.median);
            const sigmaSpread = Math.max(quantFloor * 0.5, ref.spread.mad);
            const ratio = spreadMv / baseMedSpread;
            const madZ = (spreadMv - baseMedSpread) / sigmaSpread;
            const minMvThick = Math.max(
              base.autoThickFloorMv,
              stepMv ? stepMv * 2.4 : 0
            );

            if (
              ratio >= opts.thickRatio &&
              madZ >= opts.thickMadZ &&
              spreadMv >= minMvThick
            ) {
              const wObj = windows[fi];
              const peakIdx =
                role === CHANNEL_ROLES.NOISE ? win.maxRawDevFromMedianSampleIndex : win.maxAbsQuadResSampleIndex;
              const _reasonMeta = { kind: 'local_thickness_increase', spreadMv, baseMedSpread, ratio, madZ };
              rawTriggers.push({
                triggerType: 'local_thickness_increase',
                category: 'local_thickness_increase',
                categoryLabel: getCategoryLabelText('local_thickness_increase', null, lang),
                scaleTag,
                channelIndex: c,
                frameIndex: fi,
                frameNumber: fi + 1,
                startSampleIndex: win.startSampleIndex,
                endSampleIndex: win.endSampleIndex,
                peakSampleIndex: peakIdx,
                startX: win.startX,
                endX: win.endX,
                peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
                peakY: vals[peakIdx],
                measuredDeviationMv: spreadMv,
                stepMv,
                baselineValueMv: baseMedSpread,
                baselineRatio: ratio,
                madZScore: madZ,
                _reasonMeta,
                reasonText: formatFindingReasonText(_reasonMeta, lang),
                nearSettingChange: flagFrameSet.has(fi)
              });
            }
          }

          // 4. Noise Channel Macro Prolonged Instability & DC Level Shift (W=256 / W=64 — NEVER detrends away real noise shifts!)
          if (role === CHANNEL_ROLES.NOISE && scaleTag === 'macro') {
            const segId = base.segIds[fi];
            const segBase = base.segmentBaselines.get(segId);
            const levelShiftMv = segBase ? Math.abs(win.medianV - segBase.medianV) * 1000 : 0;
            const levelSigma = segBase ? segBase.madMv : 20;
            const levelZ = levelShiftMv / levelSigma;
            const minShiftFloor = Math.max(base.autoLevelShiftFloorMv, stepMv ? stepMv * 2.4 : 0);

            if (levelShiftMv >= minShiftFloor && levelZ >= opts.levelShiftZ) {
              const wObj = windows[fi];
              const peakIdx = win.maxRawDevFromMedianSampleIndex;
              const _reasonMeta = {
                kind: 'noise_level_shift',
                winMedianV: win.medianV,
                segMedianV: segBase.medianV,
                levelShiftMv
              };
              rawTriggers.push({
                triggerType: 'noise_level_shift',
                category: 'noise_level_shift',
                categoryLabel: getCategoryLabelText('noise_level_shift', null, lang),
                scaleTag,
                channelIndex: c,
                frameIndex: fi,
                frameNumber: fi + 1,
                startSampleIndex: win.startSampleIndex,
                endSampleIndex: win.endSampleIndex,
                peakSampleIndex: peakIdx,
                startX: win.startX,
                endX: win.endX,
                peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
                peakY: vals[peakIdx],
                measuredDeviationMv: levelShiftMv,
                stepMv,
                baselineValueMv: segBase.madMv,
                baselineRatio: levelShiftMv / Math.max(20, segBase.madMv),
                madZScore: levelZ,
                _reasonMeta,
                reasonText: formatFindingReasonText(_reasonMeta, lang),
                nearSettingChange: flagFrameSet.has(fi)
              });
            }

            // Prolonged noise elevation across 256 samples (captures slow/sustained bursts)
            const macroSpread = win.rawP90Mv;
            const baseMacro = Math.max(quantFloor, ref.spread.median);
            const macroZ = (macroSpread - baseMacro) / Math.max(quantFloor * 0.5, ref.spread.mad);
            const macroRatio = macroSpread / baseMacro;
            if (
              macroRatio >= opts.prolongedRatio &&
              macroZ >= 2.8 &&
              macroSpread >= base.autoProlongedFloorMv
            ) {
              const wObj = windows[fi];
              const peakIdx = win.maxRawDevFromMedianSampleIndex;
              const _reasonMeta = {
                kind: 'prolonged_instability',
                macroSpread,
                macroRatio,
                rawPpMv: win.rawPpMv
              };
              rawTriggers.push({
                triggerType: 'prolonged_instability',
                category: 'prolonged_instability',
                categoryLabel: getCategoryLabelText('prolonged_instability', null, lang),
                scaleTag,
                channelIndex: c,
                frameIndex: fi,
                frameNumber: fi + 1,
                startSampleIndex: win.startSampleIndex,
                endSampleIndex: win.endSampleIndex,
                peakSampleIndex: peakIdx,
                startX: win.startX,
                endX: win.endX,
                peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
                peakY: vals[peakIdx],
                measuredDeviationMv: win.rawPpMv,
                stepMv,
                baselineValueMv: baseMacro,
                baselineRatio: macroRatio,
                madZScore: macroZ,
                _reasonMeta,
                reasonText: formatFindingReasonText(_reasonMeta, lang),
                nearSettingChange: flagFrameSet.has(fi)
              });
            }
          }
        }
      }
    }

    // C. Recording-wide Sustained High Ripple Summary (evaluated strictly per-channel against own baseline or CH Tol)
    const blocks = blockMetrics[c] || [];
    if (blocks.length > 0) {
      const refSpreadMed = base.canonicalP90MedMv;
      const ownMedianPp = base.canonicalPpMedMv;
      const effectiveTrigger = chTolMv !== null && chTolMv > 0
        ? chTolMv
        : base.sustainedLimitMv;

      if (ownMedianPp >= effectiveTrigger || (chTolMv && refSpreadMed >= chTolMv)) {
        const staticPool = blocks.filter(b => Math.abs(b.slopeVPerSec) < 1.2);
        const pool = staticPool.length > 0 ? staticPool : blocks;
        const sortedPool = pool.slice().sort((a, b) => a.ppMv - b.ppMv);
        const repBlock = sortedPool[Math.floor((sortedPool.length - 1) * 0.75)] || pool[0];
        const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, repBlock.frameIndex);
        const lsb = stepMv ? ownMedianPp / stepMv : null;
        const spreadLsb = stepMv ? refSpreadMed / stepMv : null;
        const quantBorder = lsb !== null && (lsb <= 2.4 || (spreadLsb !== null && spreadLsb <= 2.4));
        const f = recording.frames[repBlock.frameIndex];
        const vals = channelValues[c][repBlock.frameIndex];
        const wObj = windows[repBlock.frameIndex];
        const peakIdx = repBlock.maxAbsQuadResSampleIndex;

        const longStroke =
          productConfig && Number.isFinite(Number(productConfig.strokeMm)) && Number(productConfig.strokeMm) >= 300;
        const _sustMeta = {
          kind: 'sustained_high_ripple',
          longStrokeWiper: Boolean(longStroke && role === CHANNEL_ROLES.WIPER),
          strokeMm: productConfig && productConfig.strokeMm,
          quantBorder,
          stepMv,
          scale: f.ch[c].scale || '?',
          medianPpMv: ownMedianPp,
          refSpreadMed,
          p95PpMv: base.canonicalPpP95Mv
        };
        const sustTexts = formatFindingReasonText(_sustMeta, lang);
        const sustSubVariant = quantBorder ? 'sustained_quant' : null;
        const sustConfKind = quantBorder ? 'sustained_quant' : 'sustained_consistent';
        const sustCompMeta = extractCompanionMeta(
          channelValues[otherC][repBlock.frameIndex],
          repBlock.startX,
          repBlock.endX,
          repBlock.startSampleIndex,
          repBlock.endSampleIndex,
          otherC,
          normalizedRoles[otherC]
        );
        const sustCompStr = formatCompanionSummary(sustCompMeta, lang);
        const sustExceeds = Boolean(chTolMv && (ownMedianPp >= chTolMv || refSpreadMed >= chTolMv));
        const sustTier = sustExceeds ? 'high' : quantBorder ? 'low' : 'medium';
        const sustConf = getConfidenceLabelText(sustConfKind, false, lang);

        channelFindingsSummaryOnly.push({
          id: `sustained-ch${c + 1}`,
          sourceKind: 'finding',
          channelIndex: c,
          channelName: `CH${c + 1}`,
          channels: [`CH${c + 1}`],
          channelRole: role,
          frameIndex: repBlock.frameIndex,
          frameNumber: repBlock.frameNumber,
          startSampleIndex: repBlock.startSampleIndex,
          endSampleIndex: repBlock.endSampleIndex,
          startSampleNumber: repBlock.startSampleNumber,
          endSampleNumber: repBlock.endSampleNumber,
          peakSampleNumber: peakIdx + 1,
          startX: repBlock.startX,
          endX: repBlock.endX,
          peakX: wObj.start + (wObj.span * peakIdx) / vals.length,
          peakY: vals[peakIdx],
          category: 'sustained_high_ripple',
          subVariant: sustSubVariant,
          categoryLabel: getCategoryLabelText('sustained_high_ripple', sustSubVariant, lang),
          measuredDeviationMv: ownMedianPp,
          lsbEquivalent: lsb,
          stepMv,
          baselineValueMv: refSpreadMed,
          baselineRatio: refSpreadMed > 0 ? ownMedianPp / refSpreadMed : 1,
          madZScore: 2.0,
          triggerReasons: [getCategoryLabelText('sustained_high_ripple', sustSubVariant, lang)],
          _sustMeta,
          _compMeta: sustCompMeta,
          _confKind: sustConfKind,
          _nearQuantBorder: quantBorder,
          suspicionReason: sustTexts.suspicionReason,
          otherChannelBehavior: sustCompStr,
          crossChannelNote: sustCompStr,
          nearSettingChange: false,
          score: sustExceeds ? 86 : quantBorder ? 28 : 54,
          priorityTier: sustTier,
          exceedsTolerance: sustExceeds,
          priorityLabel: getPriorityLabelText(sustTier, sustExceeds, quantBorder, lang),
          confidence: sustConf.confidence,
          confidenceNote: sustTexts.strokeNote,
          positionEst: estimateFindingPosition({
            values: channelValues,
            wiperChannelIdx,
            frameIndex: repBlock.frameIndex,
            startSampleIndex: repBlock.startSampleIndex,
            endSampleIndex: repBlock.endSampleIndex,
            isWholeRecording: true,
            stepMv: wiperChannelIdx !== null ? getActiveFrameStepMv(recording, frameConversionParams, wiperChannelIdx, repBlock.frameIndex) : null,
            productConfig,
            provisionalRange,
            coverage: strokeCoverage,
            dtFrameSpanSec: f.span,
            lang
          }),
          strokeRegionSummary: '',
          groupedTriggerCount: 1,
          isSustainedSummary: true,
          isFaultVerdict: false
        });
        const lastSust = channelFindingsSummaryOnly[channelFindingsSummaryOnly.length - 1];
        if (lastSust.positionEst) lastSust.strokeRegionSummary = lastSust.positionEst.displayText;
      }
    }
    multiScaleByChannel[c] = null;
  }

  // =========================================================================
  // Event Grouping Engine (Section 8)
  // Cluster intra-frame adjacent/overlapping triggers on the same channel ONLY when:
  //   1. Strictly within the SAME frame (never cross unverified frame boundaries)
  //   2. Overlapping OR short gap (<= 16 samples always; 17..48 samples ONLY if gap does not return to quiet baseline)
  // =========================================================================
  rawTriggers.sort((a, b) => {
    if (a.channelIndex !== b.channelIndex) return a.channelIndex - b.channelIndex;
    if (a.frameIndex !== b.frameIndex) return a.frameIndex - b.frameIndex;
    return a.startSampleIndex - b.startSampleIndex;
  });

  function didGapReturnToBaseline(trigA, trigB) {
    const c = trigA.channelIndex;
    const fi = trigA.frameIndex;
    const gapStart = trigA.endSampleIndex + 1;
    const gapEnd = trigB.startSampleIndex - 1;
    const gapLen = gapEnd - gapStart + 1;
    if (gapLen <= 16) return false; // contiguous burst (e.g., F8 #1459..#1464)
    if (gapLen > 48) return true; // far apart -> separate inspection zones

    // Keep incompatible saturation runs isolated unless touching
    if (trigA.category === 'adc_saturation' || trigB.category === 'adc_saturation') return true;

    const vals = channelValues[c][fi];
    const base = channelBaselines[c];
    const role = normalizedRoles[c];
    const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
    const medRef = lookupBaseline(base, 'medium', stepMv, role === CHANNEL_ROLES.NOISE ? 'noise_all' : 'static');
    if (!medRef || !vals) return true;

    let minG = Infinity;
    let maxG = -Infinity;
    for (let s = gapStart; s <= gapEnd; s++) {
      if (vals[s] < minG) minG = vals[s];
      if (vals[s] > maxG) maxG = vals[s];
    }
    const gapSpreadMv = (maxG - minG) * 1000;
    const quietUpper = Math.max(medRef.pp.median * 1.35, medRef.pp.median + 2.5 * medRef.pp.mad, stepMv ? stepMv * 2.2 : 60);
    // If gap spread stayed quiet (below quietUpper), signal returned to baseline -> DO NOT chain!
    return gapSpreadMv <= quietUpper;
  }

  const clusteredZones = [];
  for (const trig of rawTriggers) {
    const prev = clusteredZones.length > 0 ? clusteredZones[clusteredZones.length - 1] : null;
    const sameFrameSameChan =
      prev && prev.channelIndex === trig.channelIndex && prev.frameIndex === trig.frameIndex;

    let shouldMerge = false;
    if (sameFrameSameChan) {
      const hasTolPrev = prev.categories.has('tolerance_exceedance');
      const isTolCur = trig.category === 'tolerance_exceedance';
      const hasSatPrev = prev.categories.has('adc_saturation');
      const isSatCur = trig.category === 'adc_saturation';
      if (hasTolPrev || isTolCur) {
        shouldMerge = false; // Fixed NMS tolerance peaks NEVER chain into variable-count blobs
      } else if (hasSatPrev || isSatCur) {
        shouldMerge = hasSatPrev && isSatCur && trig.startSampleIndex <= prev.endSampleIndex + 1;
      } else if (trig.startSampleIndex <= prev.endSampleIndex + 1) {
        shouldMerge = true;
      } else if (trig.startSampleIndex <= prev.endSampleIndex + 48) {
        shouldMerge = !didGapReturnToBaseline(prev, trig);
      }
    }

    if (shouldMerge) {
      prev.triggers.push(trig);
      prev.startSampleIndex = Math.min(prev.startSampleIndex, trig.startSampleIndex);
      prev.endSampleIndex = Math.max(prev.endSampleIndex, trig.endSampleIndex);
      if (trig.measuredDeviationMv > prev.maxDeviationMv) {
        prev.maxDeviationMv = trig.measuredDeviationMv;
        prev.peakSampleIndex = trig.peakSampleIndex;
        prev.peakX = trig.peakX;
        prev.peakY = trig.peakY;
        prev.dominantTrigger = trig;
      }
      if (trig.madZScore > prev.maxMadZ) prev.maxMadZ = trig.madZScore;
      if (trig.baselineRatio > prev.maxRatio) prev.maxRatio = trig.baselineRatio;
      prev.categories.add(trig.category);
      prev.categoryLabels.add(trig.categoryLabel);
      prev.scales.add(trig.scaleTag);
      prev.nearSettingChange = prev.nearSettingChange || trig.nearSettingChange;
      if (trig.saturatedSampleCount) {
        prev.saturatedSampleCount = Math.max(prev.saturatedSampleCount || 0, trig.saturatedSampleCount);
      }
    } else {
      clusteredZones.push({
        channelIndex: trig.channelIndex,
        frameIndex: trig.frameIndex,
        startSampleIndex: trig.startSampleIndex,
        endSampleIndex: trig.endSampleIndex,
        peakSampleIndex: trig.peakSampleIndex,
        peakX: trig.peakX,
        peakY: trig.peakY,
        maxDeviationMv: trig.measuredDeviationMv,
        maxMadZ: trig.madZScore,
        maxRatio: trig.baselineRatio,
        dominantTrigger: trig,
        triggers: [trig],
        categories: new Set([trig.category]),
        categoryLabels: new Set([trig.categoryLabel]),
        scales: new Set([trig.scaleTag]),
        nearSettingChange: trig.nearSettingChange,
        saturatedSampleCount: trig.saturatedSampleCount || 0
      });
    }
  }

  // Format final grouped inspection findings
  const groupedFindings = clusteredZones.map(z => {
    const c = z.channelIndex;
    const otherC = 1 - c;
    const fi = z.frameIndex;
    const role = normalizedRoles[c];
    const otherRole = normalizedRoles[otherC];
    const f = recording.frames[fi];
    const w = windows[fi];
    const vals = channelValues[c][fi];
    const n = vals.length;
    const stepMv = z.dominantTrigger.stepMv;

    const startX = w.start + (w.span * z.startSampleIndex) / n;
    const endX = w.start + (w.span * z.endSampleIndex) / n;
    const isBurstCluster =
      role === CHANNEL_ROLES.NOISE &&
      z.triggers.length >= 2 &&
      !z.categories.has('adc_saturation') &&
      (z.categories.has('isolated_spike') || z.categories.has('noise_level_shift') || z.categories.has('local_thickness_increase'));

    let finalCategory = z.dominantTrigger.category;
    let finalSubVariant = null;
    if (role === CHANNEL_ROLES.WIPER && z.categories.has('sudden_dropout')) {
      finalCategory = 'sudden_dropout';
      finalSubVariant = 'wiper_dropout';
    } else if (z.categories.size > 1 && z.categories.has('isolated_spike') && z.triggers.filter(t => t.category === 'isolated_spike').length >= 2) {
      if (role === CHANNEL_ROLES.WIPER) {
        finalCategory = 'isolated_spike';
        finalSubVariant = 'wiper_spike';
      } else {
        finalCategory = 'repeated_noise_burst';
        finalSubVariant = 'noise_repeat_shift';
      }
    } else if (isBurstCluster && z.triggers.filter(t => t.category === 'isolated_spike').length >= 2) {
      finalCategory = 'repeated_noise_burst';
    }
    const finalCategoryLabel = getCategoryLabelText(finalCategory, finalSubVariant, lang);

    const otherVals = channelValues[otherC][fi];
    const _compMeta = extractCompanionMeta(
      otherVals,
      startX,
      endX,
      z.startSampleIndex,
      z.endSampleIndex,
      otherC,
      otherRole
    );
    const otherBehavior = formatCompanionSummary(_compMeta, lang);

    // Robust Position Output estimate (strictly intra-frame around center / multi-anchor for prolonged events)
    const wiperStepMv =
      wiperChannelIdx !== null
        ? getActiveFrameStepMv(recording, frameConversionParams, wiperChannelIdx, fi)
        : null;
    const positionEst = estimateFindingPosition({
      values: channelValues,
      wiperChannelIdx,
      frameIndex: fi,
      startSampleIndex: z.startSampleIndex,
      endSampleIndex: z.endSampleIndex,
      peakSampleIndex: z.peakSampleIndex,
      isWholeRecording: false,
      stepMv: wiperStepMv,
      productConfig,
      provisionalRange,
      coverage: strokeCoverage,
      dtFrameSpanSec: f.span,
      lang
    });

    let wiperSpanInfo = null;
    if (wiperChannelIdx !== null && channelValues[wiperChannelIdx][fi]) {
      const wArr = channelValues[wiperChannelIdx][fi];
      let wMin = Infinity;
      let wMax = -Infinity;
      let wSum = 0;
      const cnt = Math.max(1, z.endSampleIndex - z.startSampleIndex + 1);
      for (let s = z.startSampleIndex; s <= z.endSampleIndex; s++) {
        const v = wArr[s];
        if (v < wMin) wMin = v;
        if (v > wMax) wMax = v;
        wSum += v;
      }
      const wMean = positionEst.voltageCenterV ?? (wSum / cnt);
      const wSlope = positionEst.slopeVPerNomSec ?? 0;
      const dirCode = positionEst.directionCode || (wSlope > 1.2 ? 'forward' : wSlope < -1.2 ? 'reverse' : 'stationary');
      const dirLabel = positionEst.directionLabel || formatDirectionLabelText(dirCode, lang);
      wiperSpanInfo = {
        meanV: wMean,
        minV: positionEst.voltageMinV ?? wMin,
        maxV: positionEst.voltageMaxV ?? wMax,
        rawMinV: wMin,
        rawMaxV: wMax,
        slopeVPerNomSec: wSlope,
        directionCode: dirCode,
        directionLabel: dirLabel,
        strokeLabel: positionEst.displayText || `${wMean.toFixed(2)} V`,
        pctStroke: positionEst.pctCenter,
        estMm: positionEst.mmCenter,
        reliability: positionEst.reliability,
        reliabilityLabel: positionEst.reliabilityLabel,
        outOfRange: positionEst.outOfRange
      };
    }

    const scoring = scoreAndPrioritize({
      category: finalCategory,
      measuredMv: z.maxDeviationMv,
      stepMv,
      baselineRatio: z.maxRatio,
      madZ: z.maxMadZ,
      scaleCount: z.scales.size,
      sampleSpanCount: z.endSampleIndex - z.startSampleIndex + 1,
      isNearSettingChange: z.nearSettingChange,
      role,
      productConfig,
      channelTolMv: prodTolMvByCh[c],
      hasDropoutStep: z.categories.has('sudden_dropout'),
      hasSaturation: z.categories.has('adc_saturation')
    });

    const triggerCategoryCodes = Array.from(z.categories);
    const reasonsArr = triggerCategoryCodes.map(cat => getCategoryLabelText(cat, null, lang));
    const scaleTagsArr = Array.from(z.scales);
    const lsb = stepMv && stepMv > 0 ? z.maxDeviationMv / stepMv : null;
    const _confKind = z.nearSettingChange
      ? 'near_setting'
      : z.scales.size >= 2 || z.triggers.length >= 2
        ? 'multi_scale'
        : scoring.nearQuantBorder
          ? 'quant_border'
          : 'single_scale';
    const confTexts = getConfidenceLabelText(_confKind, z.nearSettingChange, lang);

    return {
      id: `zone-ch${c + 1}-f${fi + 1}-s${z.startSampleIndex + 1}-${z.endSampleIndex + 1}`,
      sourceKind: 'finding',
      channelIndex: c,
      channelName: `CH${c + 1}`,
      channels: [`CH${c + 1}`],
      channelRole: role,
      frameIndex: fi,
      frameNumber: fi + 1,
      startSampleIndex: z.startSampleIndex,
      endSampleIndex: z.endSampleIndex,
      startSampleNumber: z.startSampleIndex + 1,
      endSampleNumber: z.endSampleIndex + 1,
      peakSampleNumber: z.peakSampleIndex + 1,
      startX,
      endX,
      peakX: z.peakX,
      peakY: z.peakY,
      recTimeSec: recording.kind === 'REC' ? f.t : null,
      category: finalCategory,
      subVariant: finalSubVariant,
      categoryLabel: finalCategoryLabel,
      triggerCategoryCodes,
      triggerReasons: reasonsArr,
      scalesMatched: scaleTagsArr,
      groupedTriggerCount: z.triggers.length,
      saturatedSampleCount: z.saturatedSampleCount,
      measuredDeviationMv: z.maxDeviationMv,
      deltaMv: z.maxDeviationMv,
      stepMv,
      lsbEquivalent: lsb,
      baselineValueMv: z.dominantTrigger.baselineValueMv,
      baselineRatio: z.maxRatio,
      madZScore: z.maxMadZ,
      _reasonMeta: z.dominantTrigger._reasonMeta,
      _compMeta,
      _confKind,
      _nearQuantBorder: scoring.nearQuantBorder,
      suspicionReason: z.dominantTrigger.reasonText,
      otherChannelBehavior: otherBehavior,
      crossChannelNote: otherBehavior,
      wiperSpanInfo,
      positionEst,
      strokeRegionSummary: '',
      strokeRepeatCount: 0,
      coincidentChannels: false,
      nearSettingChange: z.nearSettingChange,
      score: scoring.score,
      priorityTier: scoring.priorityTier,
      priorityLabel: getPriorityLabelText(scoring.priorityTier, scoring.exceedsTol, scoring.nearQuantBorder, lang),
      exceedsTolerance: scoring.exceedsTol,
      confidence: confTexts.confidence,
      confidenceNote: confTexts.confidenceNote,
      isFaultVerdict: false
    };
  });

  // Coincident channel check (if CH1 and CH2 trigger in the SAME frame and overlapping sample windows)
  for (let i = 0; i < groupedFindings.length; i++) {
    for (let j = i + 1; j < groupedFindings.length; j++) {
      const a = groupedFindings[i];
      const b = groupedFindings[j];
      if (a.frameIndex === b.frameIndex && a.channelIndex !== b.channelIndex) {
        const overlap =
          Math.min(a.endSampleIndex, b.endSampleIndex) - Math.max(a.startSampleIndex, b.startSampleIndex);
        if (overlap >= -16) {
          a.coincidentChannels = true;
          b.coincidentChannels = true;
          if (!a.channels.includes(b.channelName)) a.channels = ['CH1', 'CH2'];
          if (!b.channels.includes(a.channelName)) b.channels = ['CH1', 'CH2'];
          a.score = Math.min(99, a.score + 5);
          b.score = Math.min(99, b.score + 5);
        }
      }
    }
  }

  // Layer 2 Grouping: Cluster repeated anomalies recurring at similar physical stroke locations across passes
  const spatialResult = buildSpatialFindingGroups(
    groupedFindings,
    channelValues,
    wiperChannelIdx,
    productConfig,
    provisionalRange,
    Number.isFinite(Number(opts.spatialTolerancePct)) ? Number(opts.spatialTolerancePct) : 5,
    lang
  );
  const spatialGroups = spatialResult.spatialGroups;
  const unlocatedFindings = spatialResult.unlocatedFindings;

  // Backwards-compatible repeated strokeClusters derived cleanly from verified spatial groups (>= 2 events & >= 2 frames/passes)
  const strokeClusters = spatialGroups
    .filter(sg => sg.occurrenceCount >= 2)
    .map(sg => ({
      id: sg.id,
      meanWiperV: null,
      minWiperV: null,
      maxWiperV: null,
      minPct: sg.minPct,
      maxPct: sg.maxPct,
      occurrenceCount: sg.occurrenceCount,
      passCount: sg.passCount,
      frameNumbers: Array.from(new Set(sg.originalRanges.map(r => r.frameNumber))).sort((a, b) => a - b),
      bidirectional: sg.directions.length >= 2,
      estimatedStrokeLabel: sg.positionLabel,
      summary: sg.headline,
      findingIds: sg.findingIds
    }));

  // Reference Profile Localized Deviations (Katman B zones rendered distinctly as reference class)
  const pulseBlocksArr = pulseResults.map(r => (r ? r.plateauBlocks : null));
  const refZones = detectReferenceDeviationZones(blockMetrics, normalizedRoles, referenceProfile, pulseBlocksArr);
  const referenceFindings = refZones.map(rz => {
    const c = rz.channelIndex;
    const otherC = 1 - c;
    const fi = rz.frameIndex;
    const vals = channelValues[c][fi];
    const f = recording.frames[fi];
    const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, fi);
    const lsb = stepMv ? rz.maxPpMv / stepMv : null;
    const _reasonMeta = {
      kind: 'reference_deviation',
      spreadMv: rz.maxSpreadMv,
      ppMv: rz.maxPpMv,
      refBaselineMv: rz.refBaselineMv,
      ratio: rz.ratio,
      refName: rz.refName
    };
    const _compMeta = extractCompanionMeta(
      channelValues[otherC][fi],
      rz.startX,
      rz.endX,
      rz.startSampleIndex,
      rz.endSampleIndex,
      otherC,
      normalizedRoles[otherC]
    );
    const compStr = formatCompanionSummary(_compMeta, lang);
    const wiperStepMv =
      wiperChannelIdx !== null
        ? getActiveFrameStepMv(recording, frameConversionParams, wiperChannelIdx, fi)
        : null;
    const posEst = estimateFindingPosition({
      values: channelValues,
      wiperChannelIdx,
      frameIndex: fi,
      startSampleIndex: rz.startSampleIndex,
      endSampleIndex: rz.endSampleIndex,
      peakSampleIndex: rz.peakSampleIndex,
      isWholeRecording: false,
      stepMv: wiperStepMv,
      productConfig,
      provisionalRange,
      coverage: strokeCoverage,
      dtFrameSpanSec: f.span,
      lang
    });
    const tier = rz.ratio >= 2.0 ? 'high' : 'medium';
    const score = Math.min(95, Math.round(55 + rz.ratio * 12));
    return {
      id: `ref-ch${c + 1}-f${fi + 1}-s${rz.startSampleNumber}-${rz.endSampleNumber}`,
      sourceKind: 'reference',
      channelIndex: c,
      channelName: `CH${c + 1}`,
      channels: [`CH${c + 1}`],
      channelRole: rz.role,
      frameIndex: fi,
      frameNumber: rz.frameNumber,
      startSampleIndex: rz.startSampleIndex,
      endSampleIndex: rz.endSampleIndex,
      startSampleNumber: rz.startSampleNumber,
      endSampleNumber: rz.endSampleNumber,
      peakSampleNumber: rz.peakSampleIndex + 1,
      startX: rz.startX,
      endX: rz.endX,
      peakX: rz.peakX,
      peakY: vals ? vals[rz.peakSampleIndex] : 0,
      recTimeSec: recording.kind === 'REC' ? f.t : null,
      category: 'reference_deviation',
      subVariant: null,
      categoryLabel: getCategoryLabelText('reference_deviation', null, lang),
      triggerCategoryCodes: ['reference_deviation'],
      triggerReasons: [getCategoryLabelText('reference_deviation', null, lang)],
      scalesMatched: ['medium'],
      groupedTriggerCount: rz.blockCount,
      saturatedSampleCount: 0,
      measuredDeviationMv: rz.maxPpMv,
      deltaMv: rz.maxPpMv,
      stepMv,
      lsbEquivalent: lsb,
      baselineValueMv: rz.refBaselineMv,
      baselineRatio: rz.ratio,
      madZScore: 3.0,
      _reasonMeta,
      _compMeta,
      _confKind: 'multi_scale',
      _nearQuantBorder: false,
      suspicionReason: formatFindingReasonText(_reasonMeta, lang),
      otherChannelBehavior: compStr,
      crossChannelNote: compStr,
      wiperSpanInfo: null,
      positionEst: posEst,
      strokeRegionSummary: posEst ? posEst.displayText : '',
      strokeRepeatCount: 0,
      coincidentChannels: false,
      nearSettingChange: flagFrameSet.has(fi),
      score,
      priorityTier: tier,
      priorityLabel: getPriorityLabelText(tier, false, false, lang),
      exceedsTolerance: Boolean(prodTolMvByCh[c] && rz.maxPpMv >= prodTolMvByCh[c]),
      confidence: getConfidenceLabelText('multi_scale', flagFrameSet.has(fi), lang).confidence,
      confidenceNote: getConfidenceLabelText('multi_scale', flagFrameSet.has(fi), lang).confidenceNote,
      isFaultVerdict: false
    };
  });

  // Optional dual-channel Quadrature A/B verification when BOTH channels are Square Wave / Pulse Encoder
  const quadratureResult =
    pulseResults[0] && pulseResults[1]
      ? analyzeQuadratureAB({ recording, windows, pulseResults, flagFrameSet, lang })
      : { active: false, findings: [] };
  if (quadratureResult.findings && quadratureResult.findings.length > 0) {
    for (const qf of quadratureResult.findings) pulseFindings.push(qf);
  }

  // Merge grouped localized findings + pulse findings + optional recording-level sustained ripple summaries + localized reference deviations
  const allFindings = [...groupedFindings, ...pulseFindings, ...channelFindingsSummaryOnly, ...referenceFindings].sort(
    (a, b) => b.score - a.score || b.measuredDeviationMv - a.measuredDeviationMv
  );

  const priorityCounts = {
    high: allFindings.filter(f => f.priorityTier === 'high').length,
    medium: allFindings.filter(f => f.priorityTier === 'medium').length,
    low: allFindings.filter(f => f.priorityTier === 'low').length,
    total: allFindings.length,
    rawTriggersCount: rawTriggers.length + pulseFindings.length
  };

  // Top 10 High Local Variation Blocks (filtered cleanly with consistent metrics for diagnostic fallback)
  const allBlocksWithContext = [];
  for (let c = 0; c < 2; c++) {
    const otherC = 1 - c;
    const role = normalizedRoles[c];
    const otherRole = normalizedRoles[otherC];
    const pulseBlocks = role === CHANNEL_ROLES.PULSE && pulseResults[c] ? pulseResults[c].plateauBlocks : null;
    const blocks = pulseBlocks || blockMetrics[c] || [];
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      const f = recording.frames[b.frameIndex];
      const stepMv = getActiveFrameStepMv(recording, frameConversionParams, c, b.frameIndex);
      const motion = pulseBlocks
        ? { code: 'pulse', slope: 0, label: lang === 'en' ? 'Digital Pulse Stream' : 'Dijital Kare Dalga / Darbe' }
        : classifyBlockMotion(b, lang);
      const metricMv = pulseBlocks ? b.ppMv : (role === CHANNEL_ROLES.NOISE ? b.rawPpMv : b.quadPpMv);
      const p90ShowMv = pulseBlocks ? b.p90Mv : (role === CHANNEL_ROLES.NOISE ? b.rawP90Mv : b.quadP90Mv);
      const startSampleIdx = pulseBlocks ? b.startSampleNumber - 1 : b.startSampleIndex;
      const endSampleIdx = pulseBlocks ? b.endSampleNumber - 1 : b.endSampleIndex;
      const _compMeta = extractCompanionMeta(
        channelValues[otherC][b.frameIndex],
        b.startX,
        b.endX,
        startSampleIdx,
        endSampleIdx,
        otherC,
        otherRole
      );
      allBlocksWithContext.push({
        ...b,
        channelName: `CH${c + 1}`,
        channelRole: role,
        recTimeSec: recording.kind === 'REC' ? f.t : null,
        stepMv,
        p90ShowMv,
        ppShowMv: metricMv,
        p90Lsb: stepMv ? (b.p90Mv || 0) / stepMv : null,
        ppLsb: stepMv ? (b.ppMv || 0) / stepMv : null,
        outlierLsb: stepMv && b.outlierDiffMv ? b.outlierDiffMv / stepMv : null,
        motionLabel: motion.label,
        motionCode: motion.code,
        motionSlope: motion.slope,
        _compMeta,
        crossChannelNote: formatCompanionSummary(_compMeta, lang),
        nearSettingChange: flagFrameSet.has(b.frameIndex)
      });
    }
  }

  const topBlocks = allBlocksWithContext
    .slice()
    .sort((a, b) => b.ppShowMv + b.p90ShowMv - (a.ppShowMv + a.p90ShowMv))
    .slice(0, opts.topBlocksCount);

  // Layer A / B / C Independent Evaluation Summary (Section 6)
  const layerBMeta = evaluateAgainstReferenceProfile(channelBaselines, normalizedRoles, referenceProfile, productConfig, lang);
  const ch1TolMv = prodTolMvByCh[0];
  const ch2TolMv = prodTolMvByCh[1];
  const ch1AutoMv = channelBaselines[0] ? channelBaselines[0].autoThresholdMv : null;
  const ch2AutoMv = channelBaselines[1] ? channelBaselines[1].autoThresholdMv : null;
  const tolExceedCount = anyTolSet ? allFindings.filter(f => f.exceedsTolerance).length : 0;
  const _layerEvalMeta = {
    priorityCounts,
    rawTriggersCount: rawTriggers.length,
    groupedCount: groupedFindings.length,
    layerA: {
      highCount: priorityCounts.high,
      mediumCount: priorityCounts.medium,
      lowCount: priorityCounts.low,
      ch1AutoMv,
      ch2AutoMv
    },
    layerBMeta,
    tolExceedCount,
    prodTolMv,
    ch1TolMv,
    ch2TolMv,
    ch1AutoMv,
    ch2AutoMv
  };
  const layerEval = formatLayerEvalTexts(_layerEvalMeta, referenceProfile, productConfig, lang);

  return {
    lang,
    mode: modeKey,
    modeLabel: getSensitivityPresetLabelText(modeKey, lang),
    optionsUsed: opts,
    findings: allFindings,
    candidates: allFindings, // preserved alias for API continuity
    groupedFindings,
    spatialGroups,
    unlocatedFindings,
    provisionalRange,
    resolvedVoltageSpan,
    strokeCoverage,
    wiperChannelIdx,
    priorityCounts,
    strokeClusters,
    topBlocks,
    channelBaselines,
    pulseSummaries: pulseResults.map(r => (r ? r.summary : null)),
    pulseBlocks: pulseResults.map(r => (r ? r.plateauBlocks : null)),
    pulseFrameRises: pulseResults.map(r => (r ? r.perFrame.map(pf => pf.rises) : null)),
    quadratureSummary: quadratureResult.active ? quadratureResult : null,
    _layerEvalMeta,
    layerEval
  };
}

/**
 * Re-localize all user-facing labels/messages on an existing RecordingSession's
 * boundary flags, role suggestion, and candidate scan results in O(findings) (< 1 ms)
 * without re-running heavy multi-scale sliding-window computation.
 */
export function localizeEventsAndScan(scan, flags, roleSuggestion, referenceProfile, productConfig, lang = 'tr') {
  const l = normalizeLang(lang);

  for (const fl of flags || []) {
    fl.notes = formatBoundaryNotes(fl, l);
  }

  if (roleSuggestion) {
    roleSuggestion.reasons = formatRoleSuggestionReasons(roleSuggestion, l);
  }

  if (!scan) return scan;
  scan.lang = l;
  scan.modeLabel = getSensitivityPresetLabelText(scan.mode, l);

  if (scan.provisionalRange) {
    scan.provisionalRange.note = formatProvisionalRangeNote(scan.provisionalRange, l);
  }
  if (scan.resolvedVoltageSpan) {
    scan.resolvedVoltageSpan.rangeLabel = formatResolvedRangeLabel(scan.resolvedVoltageSpan, l);
  }
  if (scan.quadratureSummary && scan.quadratureSummary.active) {
    const qs = scan.quadratureSummary;
    qs.dirLabel = qs.isQuadrature
      ? qs.targetDeg === 90
        ? (l === 'en' ? 'A leads B (~90°)' : 'A önde (~90°)')
        : (l === 'en' ? 'B leads A (~270°)' : 'B önde (~270°)')
      : (l === 'en' ? `Phase ~${Math.round(qs.medianPhaseDeg)}°` : `Faz ~${Math.round(qs.medianPhaseDeg)}°`);
  }

  for (const f of scan.findings || []) {
    f.categoryLabel = getCategoryLabelText(f.category, f.subVariant || null, l);
    f.priorityLabel = getPriorityLabelText(f.priorityTier, f.exceedsTolerance, f._nearQuantBorder, l);

    if (f._pulseMeta) {
      f.triggerReasons = [f.categoryLabel];
      f.motionLabel = l === 'en' ? 'Digital Pulse Stream' : 'Dijital Kare Dalga / Darbe';
      f.suspicionReason = formatPulseFindingReason(f._pulseMeta, l);
      const cTxt = getConfidenceLabelText(f._confKind || 'multi_scale', f.nearSettingChange, l);
      f.confidence = cTxt.confidence;
      f.confidenceNote = cTxt.confidenceNote;
    } else if (f._sustMeta) {
      const sTxt = formatFindingReasonText(f._sustMeta, l);
      f.suspicionReason = sTxt.suspicionReason;
      f.confidenceNote = sTxt.strokeNote;
      f.triggerReasons = [f.categoryLabel];
      f.confidence = getConfidenceLabelText(f._confKind, false, l).confidence;
    } else {
      if (f.triggerCategoryCodes) {
        f.triggerReasons = f.triggerCategoryCodes.map(c => getCategoryLabelText(c, null, l));
      }
      if (f._reasonMeta) {
        f.suspicionReason = formatFindingReasonText(f._reasonMeta, l);
      }
      if (f._confKind) {
        const cTxt = getConfidenceLabelText(f._confKind, f.nearSettingChange, l);
        f.confidence = cTxt.confidence;
        f.confidenceNote = cTxt.confidenceNote;
      }
    }

    if (f._compMeta) {
      const cs = formatCompanionSummary(f._compMeta, l);
      f.otherChannelBehavior = cs;
      f.crossChannelNote = cs;
    }

    if (f.positionEst) {
      f.positionEst.reliabilityLabel = formatReliabilityLabelText(f.positionEst.reliability, l);
      if (f.positionEst.directionCode) {
        f.positionEst.directionLabel = formatDirectionLabelText(f.positionEst.directionCode, l);
      }
      f.positionEst.displayText = formatPositionDisplayText(f.positionEst, l);
    }

    if (f.wiperSpanInfo) {
      if (f.wiperSpanInfo.directionCode) {
        f.wiperSpanInfo.directionLabel = formatDirectionLabelText(f.wiperSpanInfo.directionCode, l);
      }
      f.wiperSpanInfo.reliabilityLabel = formatReliabilityLabelText(f.wiperSpanInfo.reliability, l);
      f.wiperSpanInfo.strokeLabel = (f.positionEst && f.positionEst.displayText) || `${f.wiperSpanInfo.meanV.toFixed(2)} V`;
    }
  }

  const sgById = new Map();
  for (const sg of scan.spatialGroups || []) {
    const loc = formatSpatialGroupTexts(sg, l);
    sg.positionLabel = loc.positionLabel;
    sg.headline = loc.headline;
    sg.passCountLabel = loc.passCountLabel;
    sg.priorityLabel = loc.priorityLabel;
    sg.directions = loc.directions;
    sg.triggerReasons = loc.triggerReasons;
    sg.disclaimer = loc.disclaimer;
    for (const r of sg.originalRanges || []) {
      if (r.directionCode) r.directionLabel = formatDirectionLabelText(r.directionCode, l);
      if (r.reliability) r.reliabilityLabel = formatReliabilityLabelText(r.reliability, l);
    }
    for (const fid of sg.findingIds || []) {
      sgById.set(fid, sg);
    }
  }

  const evWord = l === 'en' ? 'events' : 'olay';
  for (const f of scan.findings || []) {
    if (f.isSustainedSummary) {
      if (f.positionEst) f.strokeRegionSummary = f.positionEst.displayText;
      continue;
    }
    const sg = sgById.get(f.id);
    if (sg) {
      f.spatialPassCountLabel = sg.passCountLabel;
      f.strokeRegionSummary = `${sg.positionLabel} (${sg.occurrenceCount} ${evWord} · ${sg.passCountLabel})`;
    } else if (f.positionEst) {
      f.strokeRegionSummary = `${f.positionEst.displayText} [${f.positionEst.reliabilityLabel}]`;
    }
  }

  for (const sc of scan.strokeClusters || []) {
    const sg = (scan.spatialGroups || []).find(g => g.id === sc.id);
    if (sg) {
      sc.estimatedStrokeLabel = sg.positionLabel;
      sc.summary = sg.headline;
    }
  }

  for (const tb of scan.topBlocks || []) {
    if (tb.motionCode) tb.motionLabel = getMotionStateLabelText(tb.motionCode, tb.motionSlope || 0, l);
    if (tb._compMeta) tb.crossChannelNote = formatCompanionSummary(tb._compMeta, l);
  }

  if (scan._layerEvalMeta) {
    scan.layerEval = formatLayerEvalTexts(scan._layerEvalMeta, referenceProfile, productConfig, l);
  }
  return scan;
}
