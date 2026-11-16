/**
 * Robust Position Output Estimator & Spatial Stroke Grouping (src/analysis/position.js)
 *
 * Principles:
 *   - Raw measured sample arrays are NEVER modified, smoothed, or overwritten.
 *   - All position estimations live in derived metadata only.
 *   - Estimation neighborhoods are strictly bounded within a single frame [0 .. frameLen-1];
 *     NEVER interpolates across unverified frame boundaries or acquisition gaps.
 *   - Accounts for isolated spikes, burst corruption, turnarounds, non-zero Vmin,
 *     reverse stroke direction, out-of-range voltages (NEVER silently clamps to 0% or 100%),
 *     and insufficient stroke motion (never assumes full stroke when range is unverified).
 */

import { resolveVoltageSpanConfig, estimateStrokePosition } from '../model/profiles.js';
import { quantileSorted } from './local-variation.js';

export const POSITION_RELIABILITY = Object.freeze({
  GOOD: 'estimated_good',
  LOW_CONFIDENCE: 'low_confidence_corruption',
  UNDETERMINED: 'undetermined'
});

export const POSITION_RELIABILITY_LABELS = Object.freeze({
  tr: {
    estimated_good: 'Uygun veriyle tahmin edildi',
    low_confidence_corruption: 'Sinyal bozulması nedeniyle düşük güvenli tahmin',
    undetermined: 'Belirlenemedi'
  },
  en: {
    estimated_good: 'Estimated from reliable data',
    low_confidence_corruption: 'Low-confidence estimate due to signal corruption',
    undetermined: 'Undetermined'
  }
});

function medianSortedArr(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const m = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

function medianOf(nums) {
  if (!nums || nums.length === 0) return 0;
  const s = Float64Array.from(nums).sort();
  return medianSortedArr(s);
}

function solve3x3(A, b) {
  // Gaussian elimination with partial pivoting for small 3x3 weighted least squares
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]]
  ];
  for (let col = 0; col < 3; col++) {
    let piv = col;
    let best = Math.abs(M[col][col]);
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > best) {
        best = Math.abs(M[r][col]);
        piv = r;
      }
    }
    if (best < 1e-12) return null;
    if (piv !== col) {
      const tmp = M[col];
      M[col] = M[piv];
      M[piv] = tmp;
    }
    const diag = M[col][col];
    for (let j = col; j < 4; j++) M[col][j] /= diag;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j < 4; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

function fitWeightedQuadratic(xs, ys, ws) {
  const A = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];
  const b = [0, 0, 0];
  for (let i = 0; i < xs.length; i++) {
    const w = ws[i];
    if (w <= 0) continue;
    const x1 = xs[i];
    const x2 = x1 * x1;
    const x3 = x2 * x1;
    const x4 = x2 * x2;
    const y = ys[i];
    A[0][0] += w;
    A[0][1] += w * x1;
    A[0][2] += w * x2;
    A[1][2] += w * x3;
    A[2][2] += w * x4;
    b[0] += w * y;
    b[1] += w * x1 * y;
    b[2] += w * x2 * y;
  }
  A[1][0] = A[0][1];
  A[1][1] = A[0][2];
  A[2][0] = A[0][2];
  A[2][1] = A[1][2];
  return solve3x3(A, b);
}

function fitTheilSen(xs, ys) {
  const n = xs.length;
  if (n === 0) return { slope: 0, intercept: 0 };
  if (n === 1) return { slope: 0, intercept: ys[0] };
  const slopes = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[j] - xs[i];
      if (Math.abs(dx) < 1) continue;
      slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  const slope = slopes.length ? medianOf(slopes) : 0;
  const intercepts = new Array(n);
  for (let i = 0; i < n; i++) intercepts[i] = ys[i] - slope * xs[i];
  const intercept = medianOf(intercepts);
  return { slope, intercept };
}

/**
 * Infer a provisional observed voltage range from the Wiper channel across valid frames.
 * Uses local 5-point moving medians inside frames so isolated electrical spikes do NOT dictate full-stroke bounds.
 * Marks `usable: false` when sweep motion is too small (< 0.8 V) to represent meaningful travel.
 */
export function inferProvisionalWiperRange(recording, values, wiperChannelIdx) {
  if (
    wiperChannelIdx !== 0 &&
    wiperChannelIdx !== 1 ||
    !recording ||
    !recording.frames.length ||
    !values ||
    !values[wiperChannelIdx]
  ) {
    return {
      usable: false,
      reason: 'no_wiper_channel',
      vMinV: null,
      vMaxV: null,
      vSpanV: null,
      rangeSource: 'undetermined',
      note: 'Cetvel Çıkışı kanalı belirlenemediği için geçici gerilim aralığı hesaplanamadı.'
    };
  }

  const samples = [];
  let minFiltered = Infinity;
  let maxFiltered = -Infinity;

  for (let fi = 0; fi < values[wiperChannelIdx].length; fi++) {
    const arr = values[wiperChannelIdx][fi];
    const n = arr.length;
    if (n === 0) continue;
    if (n < 5) {
      const m = medianOf(arr);
      samples.push(m);
      if (m < minFiltered) minFiltered = m;
      if (m > maxFiltered) maxFiltered = m;
      continue;
    }

    const stride = n > 1000 ? 2 : 1;
    const win5 = new Float64Array(5);
    for (let k = 2; k <= n - 3; k += stride) {
      win5[0] = arr[k - 2];
      win5[1] = arr[k - 1];
      win5[2] = arr[k];
      win5[3] = arr[k + 1];
      win5[4] = arr[k + 2];
      win5.sort();
      const med = win5[2];
      samples.push(med);
      if (med < minFiltered) minFiltered = med;
      if (med > maxFiltered) maxFiltered = med;
    }
  }

  if (samples.length < 4 || !Number.isFinite(minFiltered) || !Number.isFinite(maxFiltered)) {
    return {
      usable: false,
      reason: 'insufficient_samples',
      vMinV: null,
      vMaxV: null,
      vSpanV: null,
      rangeSource: 'undetermined',
      note: 'Geçici aralık çıkarımı için yeterli temiz örnek bulunamadı.'
    };
  }

  const sorted = Float64Array.from(samples).sort();
  const p01 = quantileSorted(sorted, 0.005);
  const p99 = quantileSorted(sorted, 0.995);
  const robustMin = Math.max(minFiltered, p01);
  const robustMax = Math.min(maxFiltered, p99);
  const observedSpan = maxFiltered - minFiltered;
  const spanV = robustMax > robustMin ? robustMax - robustMin : observedSpan;

  if (observedSpan < 0.8 || spanV < 0.8) {
    return {
      usable: false,
      reason: 'insufficient_stroke_motion',
      observedMinV: minFiltered,
      observedMaxV: maxFiltered,
      observedSpanV: observedSpan,
      vMinV: null,
      vMaxV: null,
      vSpanV: null,
      rangeSource: 'undetermined',
      note: `Cetvel gerilimi ${minFiltered.toFixed(2)}–${maxFiltered.toFixed(2)} V (fark ${observedSpan.toFixed(2)} V): yeterli strok hareketi gözlenmedi. Tam strok varsayımı yapılmaz; lütfen Ayarlar'dan Vmin/Vmax girin.`
    };
  }

  return {
    usable: true,
    reason: 'observed_sweep',
    observedMinV: minFiltered,
    observedMaxV: maxFiltered,
    vMinV: robustMin,
    vMaxV: robustMax,
    vSpanV: spanV,
    rangeSource: 'provisional_inferred',
    note: `Kayıt dağılımından türetilmiş geçici aralık (${robustMin.toFixed(2)}–${robustMax.toFixed(2)} V) — tam strok varsayımı yapılmaz.`
  };
}

/**
 * Robustly estimate true Position Output voltage at `sampleIndex` inside a single frame.
 * Starts at ±5 samples and widens adaptively up to ±21 within frame boundaries [0..n-1] if corrupted.
 * Separates stationary segments, monotonic ramps, smooth turnarounds, and single/burst corruption.
 */
export function estimateVoltageAtSampleRobust(frameValues, sampleIndex, stepMv = null) {
  if (!frameValues || frameValues.length === 0) {
    return {
      voltageV: null,
      rawVoltageV: null,
      reliability: POSITION_RELIABILITY.UNDETERMINED,
      slopeVPerSample: 0,
      isTurnaround: false,
      halfWidthUsed: 0,
      outlierCount: 0,
      windowCount: 0,
      centerCorrupted: false,
      uncertaintyV: null
    };
  }

  const n = frameValues.length;
  const c = Math.max(0, Math.min(n - 1, Math.round(sampleIndex)));
  const rawCenter = frameValues[c];
  const baseFloorV = stepMv && Number.isFinite(stepMv) && stepMv > 0 ? Math.max(0.025, (stepMv / 1000) * 1.8) : 0.035;

  const halfWidths = [5, 11, 21];
  let bestResult = null;

  for (const halfW of halfWidths) {
    const start = Math.max(0, c - halfW);
    const end = Math.min(n - 1, c + halfW);
    const len = end - start + 1;
    if (len < 3) {
      const m = medianOf(frameValues.slice(start, end + 1));
      return {
        voltageV: m,
        rawVoltageV: rawCenter,
        reliability: POSITION_RELIABILITY.LOW_CONFIDENCE,
        slopeVPerSample: 0,
        isTurnaround: false,
        halfWidthUsed: halfW,
        outlierCount: 0,
        windowCount: len,
        centerCorrupted: Math.abs(rawCenter - m) > baseFloorV * 2.5,
        uncertaintyV: baseFloorV * 2
      };
    }

    const xs = new Array(len);
    const ys = new Array(len);
    for (let i = 0; i < len; i++) {
      xs[i] = start + i - c;
      ys[i] = frameValues[start + i];
    }

    // 1. Seed weights against local 3-point impulse jumps (preserves smooth curves & ramps while spotting spikes)
    const seedWeights = new Array(len).fill(1);
    for (let i = 0; i < len; i++) {
      const left = i > 0 ? ys[i - 1] : ys[i + 1];
      const right = i < len - 1 ? ys[i + 1] : ys[i - 1];
      const interp = 0.5 * (left + right);
      const dev = Math.abs(ys[i] - interp);
      const span = Math.abs(right - left);
      if (dev > Math.max(baseFloorV * 3.0, span * 1.4 + baseFloorV)) {
        seedWeights[i] = 0.05;
      }
    }

    // 2. Fit robust Theil-Sen linear model on window (re-fit after dropping obvious linear outliers if enough remain)
    const ts = fitTheilSen(xs, ys);
    const linRes = xs.map((dx, i) => Math.abs(ys[i] - (ts.intercept + ts.slope * dx)));
    const linMad = Math.max(baseFloorV, 1.4826 * medianOf(linRes));
    const linThreshold = Math.max(baseFloorV * 2.6, 3.5 * linMad);

    // 3. Test for smooth parabolic turnaround via seeded IRLS quadratic fit
    let isTurnaround = false;
    let quadPredCenter = null;
    let quadMad = Infinity;
    let quadInlierMask = null;

    if (len >= 7) {
      let w = seedWeights.slice();
      let coeffs = fitWeightedQuadratic(xs, ys, w);
      for (let iter = 0; iter < 3 && coeffs; iter++) {
        const res = xs.map((dx, i) => Math.abs(ys[i] - (coeffs[0] + coeffs[1] * dx + coeffs[2] * dx * dx)));
        const rMad = Math.max(baseFloorV * 0.8, 1.4826 * medianOf(res));
        const cutoff = Math.max(baseFloorV * 2.5, 3.6 * rMad);
        w = res.map((r, i) => {
          if (r > cutoff) return 0;
          const u = r / Math.max(cutoff, 1e-6);
          const bw = 1 - u * u;
          return (bw * bw) * (seedWeights[i] < 0.2 ? 0.35 : 1);
        });
        coeffs = fitWeightedQuadratic(xs, ys, w);
      }

      if (coeffs && Number.isFinite(coeffs[0])) {
        const qResAll = xs.map((dx, i) => Math.abs(ys[i] - (coeffs[0] + coeffs[1] * dx + coeffs[2] * dx * dx)));
        quadMad = Math.max(baseFloorV * 0.5, 1.4826 * medianOf(qResAll));
        const qThresh = Math.max(baseFloorV * 2.4, 3.4 * quadMad);
        quadInlierMask = qResAll.map(r => r <= qThresh);
        const qInliers = quadInlierMask.filter(Boolean).length;
        const curvSpanV = Math.abs(coeffs[2]) * halfW * halfW;

        if (
          qInliers >= Math.max(5, Math.ceil(len * 0.6)) &&
          curvSpanV >= Math.max(baseFloorV * 1.4, 0.04) &&
          quadMad < linMad * 0.55
        ) {
          isTurnaround = true;
          quadPredCenter = coeffs[0];
        }
      }
    }

    // 4. Choose clean model (Turnaround Quadratic vs Stationary Median vs Moving Theil-Sen Linear)
    let inlierIndices = [];
    let estV = rawCenter;
    let estSlope = ts.slope;
    let modelMad = linMad;

    if (isTurnaround && quadInlierMask && quadPredCenter !== null) {
      for (let i = 0; i < len; i++) {
        if (quadInlierMask[i]) inlierIndices.push(i);
      }
      estV = quadPredCenter;
      estSlope = 0; // turnaround apex
      modelMad = quadMad;
    } else {
      for (let i = 0; i < len; i++) {
        if (linRes[i] <= linThreshold) inlierIndices.push(i);
      }

      if (inlierIndices.length >= 3) {
        const cleanX = inlierIndices.map(i => xs[i]);
        const cleanY = inlierIndices.map(i => ys[i]);
        const cleanTs = fitTheilSen(cleanX, cleanY);
        const cleanRes = cleanX.map((dx, k) => Math.abs(cleanY[k] - (cleanTs.intercept + cleanTs.slope * dx)));
        modelMad = Math.max(baseFloorV, 1.4826 * medianOf(cleanRes));

        // Re-gate outliers tightly using cleaned scale
        const tightThresh = Math.max(baseFloorV * 2.5, 3.6 * modelMad);
        const finalCleanIdx = [];
        for (let i = 0; i < len; i++) {
          if (Math.abs(ys[i] - (cleanTs.intercept + cleanTs.slope * xs[i])) <= tightThresh) {
            finalCleanIdx.push(i);
          }
        }
        inlierIndices = finalCleanIdx.length >= 3 ? finalCleanIdx : inlierIndices;

        const finalY = inlierIndices.map(i => ys[i]);
        const finalX = inlierIndices.map(i => xs[i]);
        const refinedTs = fitTheilSen(finalX, finalY);
        estSlope = refinedTs.slope;
        const totalLinearChange = Math.abs(refinedTs.slope * Math.max(1, len - 1));

        // In stationary / flat plateau regions, pure robust median eliminates slope jitter
        if (totalLinearChange <= Math.max(0.035, modelMad * 1.8)) {
          estV = medianOf(finalY);
          estSlope = 0;
        } else {
          estV = refinedTs.intercept; // evaluated strictly at dx = 0
        }
      }
    }

    const cleanCount = inlierIndices.length;
    const outlierCount = len - cleanCount;
    const outlierFrac = outlierCount / len;
    const cLocalIdx = c - start;
    const centerCorrupted = !inlierIndices.includes(cLocalIdx);

    // Check immediate core [c-2..c+2] clean support
    let coreClean = 0;
    for (let i = 0; i < inlierIndices.length; i++) {
      if (Math.abs(xs[inlierIndices[i]]) <= 2) coreClean++;
    }

    bestResult = {
      voltageV: Number.isFinite(estV) ? estV : null,
      rawVoltageV: rawCenter,
      slopeVPerSample: estSlope,
      isTurnaround,
      halfWidthUsed: halfW,
      outlierCount,
      windowCount: len,
      cleanCount,
      coreClean,
      outlierFrac,
      modelMad,
      centerCorrupted,
      uncertaintyV: Math.max(baseFloorV, modelMad * (centerCorrupted ? 2.0 : 1.2)),
      reliability: POSITION_RELIABILITY.GOOD
    };

    // Determine if we need adaptive expansion due to cluster corruption right at/around center
    const needsWider =
      halfW < 21 &&
      (cleanCount < 4 || outlierFrac > 0.25 || modelMad > 0.45 || (centerCorrupted && coreClean < 3));
    if (!needsWider) break;
  }

  if (
    !bestResult ||
    bestResult.cleanCount < 4 ||
    bestResult.outlierFrac >= 0.38 ||
    bestResult.modelMad > 0.45 ||
    bestResult.voltageV === null
  ) {
    return {
      voltageV: null,
      rawVoltageV: rawCenter,
      reliability: POSITION_RELIABILITY.UNDETERMINED,
      slopeVPerSample: 0,
      isTurnaround: false,
      halfWidthUsed: bestResult ? bestResult.halfWidthUsed : 0,
      outlierCount: bestResult ? bestResult.outlierCount : 0,
      windowCount: bestResult ? bestResult.windowCount : 0,
      centerCorrupted: true,
      uncertaintyV: null
    };
  }

  // Classify reliability cleanly (single-sample isolated spike retains good reliability if neighborhood >= 80% clean!)
  let reliability = POSITION_RELIABILITY.GOOD;
  if (
    bestResult.outlierFrac >= 0.2 ||
    (bestResult.centerCorrupted && bestResult.outlierCount >= 2) ||
    bestResult.coreClean < 2
  ) {
    reliability = POSITION_RELIABILITY.LOW_CONFIDENCE;
  }

  bestResult.reliability = reliability;
  return bestResult;
}

/**
 * Compute measured stroke coverage across 50 discrete 2% stroke bins [0..100%] from clean Wiper values.
 * Strictly separates visited bins from unmeasured regions (never marks unmeasured zones as healthy).
 */
export function computeStrokeCoverage(recording, values, wiperChannelIdx, productConfig, provisionalRange = null) {
  const numBins = 50; // 2% per bin
  const visitedBins = new Uint8Array(numBins);
  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange);

  if (
    !resolved.usable ||
    (wiperChannelIdx !== 0 && wiperChannelIdx !== 1) ||
    !values ||
    !values[wiperChannelIdx]
  ) {
    return {
      usable: false,
      binCount: numBins,
      visitedBins,
      coveredFraction: 0,
      minVisitedPct: null,
      maxVisitedPct: null,
      minVisitedMm: null,
      maxVisitedMm: null,
      hasOutOfRange: false,
      rangeSource: 'undetermined',
      vMinV: null,
      vMaxV: null,
      strokeMm: resolved.strokeMm,
      strokeReversed: resolved.strokeReversed
    };
  }

  let minPct = Infinity;
  let maxPct = -Infinity;
  let hasOutOfRange = false;
  const vSpan = resolved.vSpanV;

  for (let fi = 0; fi < values[wiperChannelIdx].length; fi++) {
    const arr = values[wiperChannelIdx][fi];
    const n = arr.length;
    if (n === 0) continue;
    const stride = n > 1000 ? 4 : 1;
    for (let i = 0; i < n; i += stride) {
      // Use quick local 3-point check when inside bounds so isolated spikes do not fake full stroke coverage
      let v = arr[i];
      if (i > 0 && i < n - 1) {
        const a = arr[i - 1];
        const b = arr[i];
        const c = arr[i + 1];
        v = a > b ? (b > c ? b : a > c ? c : a) : (b < c ? b : a < c ? c : a);
      }
      const pct = resolved.strokeReversed
        ? ((resolved.vMaxV - v) / vSpan) * 100
        : ((v - resolved.vMinV) / vSpan) * 100;
      if (pct < minPct) minPct = pct;
      if (pct > maxPct) maxPct = pct;
      if (pct < -0.05 || pct > 100.05) hasOutOfRange = true;
      if (pct >= -1 && pct <= 101) {
        const bi = Math.max(0, Math.min(numBins - 1, Math.floor(Math.max(0, Math.min(99.99, pct)) / 2)));
        visitedBins[bi] = 1;
      }
    }
  }

  let visitedCount = 0;
  for (let i = 0; i < numBins; i++) if (visitedBins[i]) visitedCount++;
  const coveredFraction = visitedCount / numBins;

  return {
    usable: Number.isFinite(minPct) && Number.isFinite(maxPct),
    binCount: numBins,
    visitedBins,
    coveredFraction,
    minVisitedPct: Number.isFinite(minPct) ? minPct : null,
    maxVisitedPct: Number.isFinite(maxPct) ? maxPct : null,
    minVisitedMm: Number.isFinite(minPct) && resolved.strokeMm ? (resolved.strokeMm * minPct) / 100 : null,
    maxVisitedMm: Number.isFinite(maxPct) && resolved.strokeMm ? (resolved.strokeMm * maxPct) / 100 : null,
    hasOutOfRange,
    rangeSource: resolved.rangeSource,
    vMinV: resolved.vMinV,
    vMaxV: resolved.vMaxV,
    strokeMm: resolved.strokeMm,
    strokeReversed: resolved.strokeReversed
  };
}

function fmtNum(v, decimals = 1) {
  if (!Number.isFinite(v)) return '—';
  const s = v.toFixed(decimals);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

/**
 * Estimate stroke position or stroke region for a finding (localized center vs prolonged multi-anchor range vs whole-recording).
 */
export function estimateFindingPosition(opts) {
  const {
    values,
    wiperChannelIdx,
    frameIndex,
    startSampleIndex,
    endSampleIndex,
    peakSampleIndex,
    isWholeRecording = false,
    stepMv = null,
    productConfig = null,
    provisionalRange = null,
    coverage = null,
    dtFrameSpanSec = 0.5
  } = opts;

  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange);
  const langTr = POSITION_RELIABILITY_LABELS.tr;

  // Whole-recording baseline summaries are never pinned to an arbitrary point
  if (isWholeRecording) {
    if (coverage && coverage.usable && coverage.minVisitedPct !== null && coverage.maxVisitedPct !== null) {
      const spanPct = coverage.maxVisitedPct - coverage.minVisitedPct;
      const pctText = `%${fmtNum(coverage.minVisitedPct, 0)}–${fmtNum(coverage.maxVisitedPct, 0)}`;
      const mmText =
        coverage.minVisitedMm !== null && coverage.maxVisitedMm !== null
          ? ` / ${fmtNum(coverage.minVisitedMm, 0)}–${fmtNum(coverage.maxVisitedMm, 0)} mm`
          : '';
      const scopeLabel =
        spanPct >= 60
          ? `Strok genelinde (${pctText}${mmText} kapsamı)`
          : `İncelenen strok aralığında (${pctText}${mmText})`;
      return {
        mode: 'full_recording',
        isWholeRecording: true,
        isRange: true,
        pctMin: coverage.minVisitedPct,
        pctMax: coverage.maxVisitedPct,
        pctCenter: (coverage.minVisitedPct + coverage.maxVisitedPct) / 2,
        mmMin: coverage.minVisitedMm,
        mmMax: coverage.maxVisitedMm,
        mmCenter:
          coverage.minVisitedMm !== null && coverage.maxVisitedMm !== null
            ? (coverage.minVisitedMm + coverage.maxVisitedMm) / 2
            : null,
        outOfRange: coverage.hasOutOfRange ? 'mixed' : null,
        rangeSource: resolved.rangeSource,
        reliability:
          resolved.rangeSource === 'user_verified'
            ? POSITION_RELIABILITY.GOOD
            : POSITION_RELIABILITY.LOW_CONFIDENCE,
        reliabilityLabel:
          resolved.rangeSource === 'user_verified'
            ? langTr.estimated_good
            : langTr.low_confidence_corruption,
        uncertaintyPct: 3,
        displayText: scopeLabel
      };
    }

    return {
      mode: 'full_recording',
      isWholeRecording: true,
      isRange: false,
      pctMin: null,
      pctMax: null,
      pctCenter: null,
      mmMin: null,
      mmMax: null,
      mmCenter: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      reliability: POSITION_RELIABILITY.UNDETERMINED,
      reliabilityLabel: langTr.undetermined,
      uncertaintyPct: null,
      displayText: 'Konum belirlenemedi (çıkış aralığı veya yeterli hareket yok)'
    };
  }

  if (
    (wiperChannelIdx !== 0 && wiperChannelIdx !== 1) ||
    !values ||
    !values[wiperChannelIdx] ||
    !values[wiperChannelIdx][frameIndex]
  ) {
    return {
      mode: 'unavailable',
      isWholeRecording: false,
      isRange: false,
      pctMin: null,
      pctMax: null,
      pctCenter: null,
      mmMin: null,
      mmMax: null,
      mmCenter: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      reliability: POSITION_RELIABILITY.UNDETERMINED,
      reliabilityLabel: langTr.undetermined,
      uncertaintyPct: null,
      displayText: 'Konum belirlenemedi (Cetvel Çıkışı kanalı tanımsız)'
    };
  }

  const wArr = values[wiperChannelIdx][frameIndex];
  const n = wArr.length;
  const s0 = Math.max(0, Math.min(n - 1, startSampleIndex));
  const s1 = Math.max(s0, Math.min(n - 1, endSampleIndex));
  const spanSamples = s1 - s0 + 1;
  const isProlonged = spanSamples > 48;

  // Evaluate along multiple clean sub-anchors for prolonged events (catches turnarounds cleanly)
  const anchors = [];
  if (isProlonged) {
    const count = Math.min(9, Math.max(5, Math.ceil(spanSamples / 40)));
    for (let k = 0; k < count; k++) {
      const idx = Math.round(s0 + (k / (count - 1)) * (s1 - s0));
      anchors.push(estimateVoltageAtSampleRobust(wArr, idx, stepMv));
    }
  } else {
    const cIdx = Number.isFinite(peakSampleIndex) && peakSampleIndex >= s0 && peakSampleIndex <= s1
      ? peakSampleIndex
      : Math.round((s0 + s1) / 2);
    anchors.push(estimateVoltageAtSampleRobust(wArr, cIdx, stepMv));
  }

  const valid = anchors.filter(a => a && a.voltageV !== null && a.reliability !== POSITION_RELIABILITY.UNDETERMINED);
  if (valid.length === 0 || !resolved.usable) {
    // Preserve raw Wiper voltage info even when percentage range is undetermined
    const rawVoltages = [];
    for (let s = s0; s <= s1; s++) rawVoltages.push(wArr[s]);
    const medV = medianOf(rawVoltages);
    return {
      mode: isProlonged ? 'prolonged' : 'point',
      isWholeRecording: false,
      isRange: isProlonged,
      voltageCenterV: valid.length ? valid[Math.floor(valid.length / 2)].voltageV : medV,
      voltageMinV: Math.min(...rawVoltages),
      voltageMaxV: Math.max(...rawVoltages),
      pctMin: null,
      pctMax: null,
      pctCenter: null,
      mmMin: null,
      mmMax: null,
      mmCenter: null,
      outOfRange: null,
      rangeSource: resolved.rangeSource,
      reliability: POSITION_RELIABILITY.UNDETERMINED,
      reliabilityLabel: langTr.undetermined,
      uncertaintyPct: null,
      displayText: resolved.usable
        ? 'Konum belirlenemedi (şiddetli sinyal bozulması)'
        : `Konum belirlenemedi (~${medV.toFixed(2)} V · çıkış aralığı eksik veya hareket yetersiz)`
    };
  }

  const estVolts = valid.map(a => a.voltageV);
  const minV = Math.min(...estVolts);
  const maxV = Math.max(...estVolts);
  const centerA = valid[Math.floor(valid.length / 2)];
  const centerV = centerA.voltageV;

  const pMinEst = estimateStrokePosition(minV, productConfig, provisionalRange);
  const pMaxEst = estimateStrokePosition(maxV, productConfig, provisionalRange);
  const pCenterEst = estimateStrokePosition(centerV, productConfig, provisionalRange);

  const pctLo = Math.min(pMinEst.pctStroke, pMaxEst.pctStroke);
  const pctHi = Math.max(pMinEst.pctStroke, pMaxEst.pctStroke);
  const mmLo =
    pMinEst.estMm !== null && pMaxEst.estMm !== null ? Math.min(pMinEst.estMm, pMaxEst.estMm) : null;
  const mmHi =
    pMinEst.estMm !== null && pMaxEst.estMm !== null ? Math.max(pMinEst.estMm, pMaxEst.estMm) : null;

  const hasLowConfAnchor = valid.some(a => a.reliability === POSITION_RELIABILITY.LOW_CONFIDENCE);
  const droppedFraction = (anchors.length - valid.length) / anchors.length;
  const reliability =
    hasLowConfAnchor || droppedFraction >= 0.34
      ? POSITION_RELIABILITY.LOW_CONFIDENCE
      : POSITION_RELIABILITY.GOOD;

  const maxUncV = Math.max(...valid.map(a => a.uncertaintyV || 0.04));
  const uncertaintyPct = resolved.vSpanV > 0 ? Math.max(1.5, Math.min(20, (maxUncV / resolved.vSpanV) * 100 + 1.5)) : 5;

  const oor = pCenterEst.outOfRange || pMinEst.outOfRange || pMaxEst.outOfRange;
  const oorSuffix = oor ? ' (Nominal aralık dışı)' : '';
  const provPrefix = resolved.rangeSource === 'provisional_inferred' ? 'Geçici ~' : 'Yaklaşık ';

  let displayText;
  if (isProlonged && Math.abs(pctHi - pctLo) >= 1.0) {
    const pctPart = `%${fmtNum(pctLo, 1)}–${fmtNum(pctHi, 1)} strok`;
    const mmPart = mmLo !== null && mmHi !== null ? ` / ${fmtNum(mmLo, 1)}–${fmtNum(mmHi, 1)} mm` : '';
    displayText = `${provPrefix}${pctPart}${mmPart}${oorSuffix}`;
  } else {
    const pctPart = `%${fmtNum(pCenterEst.pctStroke, 1)} strok`;
    const mmPart = pCenterEst.estMm !== null ? ` / ${fmtNum(pCenterEst.estMm, 1)} mm` : '';
    displayText = `${provPrefix}${pctPart}${mmPart}${oorSuffix}`;
  }

  // Direction along stroke (inverting sign if user configured strokeReversed)
  const rawSlopePerSample =
    anchors.length >= 2 && s1 > s0
      ? (estVolts[estVolts.length - 1] - estVolts[0]) / (s1 - s0)
      : centerA.slopeVPerSample;
  const secPerSample = dtFrameSpanSec > 0 && n > 0 ? dtFrameSpanSec / n : 0.0003125;
  const rawSlopeVPerSec = rawSlopePerSample / secPerSample;
  const logicalSlope = resolved.strokeReversed ? -rawSlopeVPerSec : rawSlopeVPerSec;

  const dirCode =
    logicalSlope > 0.65 ? 'forward' : logicalSlope < -0.65 ? 'reverse' : 'stationary';
  const dirLabel =
    dirCode === 'forward'
      ? 'İleri hareket (+%)'
      : dirCode === 'reverse'
        ? 'Geri hareket (−%)'
        : 'Sabit / yön değişimi';

  return {
    mode: isProlonged ? 'prolonged' : 'point',
    isWholeRecording: false,
    isRange: isProlonged && Math.abs(pctHi - pctLo) >= 1.0,
    voltageMinV: minV,
    voltageMaxV: maxV,
    voltageCenterV: centerV,
    pctMin: pctLo,
    pctMax: pctHi,
    pctCenter: pCenterEst.pctStroke,
    mmMin: mmLo,
    mmMax: mmHi,
    mmCenter: pCenterEst.estMm,
    outOfRange: oor,
    rangeSource: resolved.rangeSource,
    reliability,
    reliabilityLabel: langTr[reliability],
    uncertaintyPct,
    slopeVPerNomSec: rawSlopeVPerSec,
    directionCode: dirCode,
    directionLabel: dirLabel,
    displayText
  };
}

/**
 * Segment continuous Wiper sweep trajectory into independent pass IDs strictly when real motion or
 * direction reversals are verified. NEVER increments pass count solely due to frame-number gaps on
 * stationary signals. Marks pass counts as undetermined when motion/direction cannot be verified.
 */
function assignTrajectoryPassIds(findings, values, wiperChannelIdx, strokeReversed = false) {
  const emptyResult = { passMap: new Map(), frameMotion: [], globalVerifiedMotion: false };
  if (
    (wiperChannelIdx !== 0 && wiperChannelIdx !== 1) ||
    !values ||
    !values[wiperChannelIdx] ||
    findings.length === 0
  ) {
    return emptyResult;
  }

  // Analyze per-frame Wiper sweep motion amplitude & direction polarity cleanly using robust edge medians
  const frameMotion = [];
  let anyFrameMoving = false;
  for (let fi = 0; fi < values[wiperChannelIdx].length; fi++) {
    const arr = values[wiperChannelIdx][fi];
    if (!arr || arr.length < 4) {
      frameMotion.push({ dir: 'stat', s0: 'stat', s1: 'stat', midTurn: false, spanV: 0, hasMotion: false });
      continue;
    }
    const q = Math.floor(arr.length / 4);
    const vStart = medianOf(arr.slice(0, Math.min(arr.length, 16)));
    const vMid = medianOf(arr.slice(Math.max(0, 2 * q - 8), Math.min(arr.length, 2 * q + 8)));
    const vEnd = medianOf(arr.slice(Math.max(0, arr.length - 16)));
    const spanV = Math.max(Math.abs(vMid - vStart), Math.abs(vEnd - vMid), Math.abs(vEnd - vStart));
    const sign = strokeReversed ? -1 : 1;
    const d1 = (vMid - vStart) * sign;
    const d2 = (vEnd - vMid) * sign;
    const dirOf = d => (d > 0.25 ? 'fwd' : d < -0.25 ? 'rev' : 'stat');
    const s0 = dirOf(d1);
    const s1 = dirOf(d2);
    const midTurn = s0 !== 'stat' && s1 !== 'stat' && s0 !== s1;
    const hasMotion = spanV >= 0.35 || s0 !== 'stat' || s1 !== 'stat';
    if (hasMotion) anyFrameMoving = true;
    const overallDir = midTurn ? 'turn' : dirOf((vEnd - vStart) * sign) !== 'stat' ? dirOf((vEnd - vStart) * sign) : (s0 !== 'stat' ? s0 : s1);
    frameMotion.push({ dir: overallDir, s0, s1, midTurn, spanV, hasMotion });
  }

  const passMap = new Map();
  const sorted = findings
    .slice()
    .sort((a, b) => a.frameIndex - b.frameIndex || a.startSampleIndex - b.startSampleIndex);

  let currentPassId = 1;
  let lastMovingDir = null;
  let lastMovingPosPct = null;
  let lastFrameIdx = -1;

  for (const f of sorted) {
    const pe = f.positionEst;
    if (!pe || pe.pctCenter === null) continue;
    const fmCurr = frameMotion[f.frameIndex] || { dir: 'stat', s0: 'stat', s1: 'stat', midTurn: false, hasMotion: false };
    const fMovingDir =
      pe.directionCode === 'forward'
        ? 'fwd'
        : pe.directionCode === 'reverse'
          ? 'rev'
          : fmCurr.s0 !== 'stat' && !fmCurr.midTurn
            ? fmCurr.s0
            : 'stat';
    const eventHasMotion = fMovingDir !== 'stat' || fmCurr.hasMotion;

    if (lastFrameIdx >= 0 && eventHasMotion && lastMovingDir !== null) {
      let reversalObservedBetween = false;
      for (let k = Math.min(lastFrameIdx + 1, f.frameIndex); k <= f.frameIndex; k++) {
        const fm = frameMotion[k];
        if (!fm) continue;
        if (fm.midTurn || (fm.dir !== 'stat' && fm.dir !== lastMovingDir)) {
          reversalObservedBetween = true;
          break;
        }
      }
      const reversedDirect = fMovingDir !== 'stat' && fMovingDir !== lastMovingDir;
      const jumpedBackOnSameDir =
        fMovingDir !== 'stat' &&
        lastMovingDir === fMovingDir &&
        lastMovingPosPct !== null &&
        ((fMovingDir === 'fwd' && pe.pctCenter < lastMovingPosPct - 12) ||
          (fMovingDir === 'rev' && pe.pctCenter > lastMovingPosPct + 12));

      if (reversedDirect || reversalObservedBetween || jumpedBackOnSameDir) {
        currentPassId++;
      }
    }

    passMap.set(f.id, { passId: currentPassId, verifiedMotion: eventHasMotion });
    if (fMovingDir !== 'stat') {
      lastMovingDir = fMovingDir;
      lastMovingPosPct = pe.pctCenter;
    } else if (fmCurr.hasMotion) {
      lastMovingPosPct = pe.pctCenter;
    }
    lastFrameIdx = f.frameIndex;
  }

  return { passMap, frameMotion, globalVerifiedMotion: anyFrameMoving };
}

/**
 * Layer 2 Grouping: Group repeated Noise (and localized) anomalies recurring around similar
 * stroke positions across separate passes into shared Spatial Inspection Groups.
 * Distinct from temporal `groupedFindings`. Separates undetermined-location findings cleanly.
 */
export function buildSpatialFindingGroups(groupedFindings, values, wiperChannelIdx, productConfig, provisionalRange, tolerancePct = 5) {
  const unlocatedFindings = [];
  const locatableEvents = [];

  for (const f of groupedFindings) {
    if (f.category === 'sustained_high_ripple') {
      continue; // whole-recording sustained baseline belongs in channel summary, not point cluster
    }
    const pe = f.positionEst;
    if (!pe || pe.pctCenter === null || pe.reliability === POSITION_RELIABILITY.UNDETERMINED) {
      unlocatedFindings.push(f);
    } else if (f.channelRole !== 'wiper' || f.category !== 'adc_saturation') {
      // Primary spatial repetition clusters Noise anomalies (and localized Wiper events if standalone)
      locatableEvents.push(f);
    }
  }

  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange);
  const { passMap } = assignTrajectoryPassIds(locatableEvents, values, wiperChannelIdx, resolved.strokeReversed);

  // Order by pctCenter so spatial single-linkage clustering merges adjacent stroke positions deterministically
  const sortedByPos = locatableEvents
    .slice()
    .sort((a, b) => a.positionEst.pctCenter - b.positionEst.pctCenter);

  const clusters = [];
  for (const f of sortedByPos) {
    const pe = f.positionEst;
    const effTol = Math.min(
      9,
      Math.max(
        tolerancePct,
        tolerancePct + (pe.reliability === POSITION_RELIABILITY.LOW_CONFIDENCE ? 2.0 : 0)
      )
    );

    const last = clusters[clusters.length - 1];
    if (last) {
      const distToAnchor = Math.abs(pe.pctCenter - last.anchorPct);
      const distToNearest = pe.pctCenter - last.maxPct;
      const newSpan = Math.max(last.maxPct, pe.pctMax) - Math.min(last.minPct, pe.pctMin);
      if (distToNearest <= effTol && distToAnchor <= effTol * 1.4 && newSpan <= Math.max(tolerancePct * 2.5, 16)) {
        last.members.push(f);
        last.minPct = Math.min(last.minPct, pe.pctMin);
        last.maxPct = Math.max(last.maxPct, pe.pctMax);
        last.anchorPct =
          last.members.reduce((s, m) => s + m.positionEst.pctCenter, 0) / last.members.length;
        continue;
      }
    }

    clusters.push({
      anchorPct: pe.pctCenter,
      minPct: pe.pctMin,
      maxPct: pe.pctMax,
      members: [f]
    });
  }

  const strokeMm = resolved.strokeMm;
  const spatialGroups = clusters.map((c, idx) => {
    const members = c.members.slice().sort((a, b) => b.measuredDeviationMv - a.measuredDeviationMv);
    const maxDevMv = Math.max(...members.map(m => m.measuredDeviationMv || 0));
    const typicalDevMv = medianOf(members.map(m => m.measuredDeviationMv || 0));

    const passEntries = members.map(m => passMap.get(m.id)).filter(Boolean);
    const anyMotionVerified = passEntries.some(p => p.verifiedMotion);
    const uniquePasses = new Set(passEntries.map(p => p.passId));
    const passCountStatus = anyMotionVerified && uniquePasses.size >= 1 ? 'verified' : 'undetermined';
    const passCount = passCountStatus === 'verified' ? uniquePasses.size : null;
    const passCountLabel =
      passCountStatus === 'verified'
        ? `${passCount} geçiş`
        : 'Geçiş sayısı belirlenemedi';

    const dirs = new Set(
      members
        .map(m => m.positionEst?.directionLabel)
        .filter(Boolean)
    );
    const reasons = Array.from(new Set(members.map(m => m.categoryLabel)));
    const hasHigh = members.some(m => m.priorityTier === 'high');
    const hasMed = members.some(m => m.priorityTier === 'medium');
    const priorityTier = hasHigh ? 'high' : hasMed ? 'medium' : 'low';
    const priorityLabel =
      priorityTier === 'high' ? 'Yüksek' : priorityTier === 'medium' ? 'Orta' : 'Düşük';

    const pctText =
      Math.abs(c.maxPct - c.minPct) < 1.0
        ? `%${fmtNum(c.anchorPct, 1)}`
        : `%${fmtNum(c.minPct, 1)}–${fmtNum(c.maxPct, 1)}`;
    const minMm = strokeMm !== null ? (strokeMm * c.minPct) / 100 : null;
    const maxMm = strokeMm !== null ? (strokeMm * c.maxPct) / 100 : null;
    const mmText =
      minMm !== null && maxMm !== null
        ? Math.abs(maxMm - minMm) < 0.8
          ? ` / ${fmtNum((minMm + maxMm) / 2, 1)} mm`
          : ` / ${fmtNum(minMm, 1)}–${fmtNum(maxMm, 1)} mm`
        : '';

    const dominantRole = members[0].channelRole;
    const roleTitle = dominantRole === 'noise' ? 'Noise Monitor' : 'Cetvel Çıkışı';
    const headline =
      members.length >= 2
        ? `${roleTitle} — ${pctText} strok bölgesinde tekrarlayan kararsızlık`
        : `${roleTitle} — ${pctText} strok bölgesinde ${members[0].categoryLabel.toLowerCase()}`;

    const outOfRange = members.some(m => Boolean(m.positionEst?.outOfRange));
    const lowConfOnly = members.every(m => m.positionEst?.reliability !== POSITION_RELIABILITY.GOOD);
    const rangeSource = members[0].positionEst?.rangeSource || resolved.rangeSource;
    const provTag = rangeSource === 'provisional_inferred' ? ' (geçici gözlenen aralık)' : '';

    return {
      id: `spatial-${idx + 1}-${Math.round(c.minPct)}-${Math.round(c.maxPct)}`,
      channelRole: dominantRole,
      channelName: members[0].channelName,
      minPct: c.minPct,
      maxPct: c.maxPct,
      anchorPct: c.anchorPct,
      minMm,
      maxMm,
      outOfRange,
      rangeSource,
      reliability: lowConfOnly ? POSITION_RELIABILITY.LOW_CONFIDENCE : POSITION_RELIABILITY.GOOD,
      positionLabel: `${rangeSource === 'provisional_inferred' ? 'Geçici ~' : 'Yaklaşık '}${pctText} strok${mmText}${outOfRange ? ' [Aralık dışı]' : ''}${provTag}`,
      headline,
      occurrenceCount: members.length,
      passCount,
      passCountStatus,
      passCountLabel,
      directions: Array.from(dirs),
      maxDeviationMv: maxDevMv,
      typicalDeviationMv: typicalDevMv,
      triggerReasons: reasons,
      priorityTier,
      priorityLabel,
      maxScore: Math.max(...members.map(m => m.score || 0)),
      findingIds: members.map(m => m.id),
      representativeFindingId: members[0].id,
      originalRanges: members.map(m => ({
        findingId: m.id,
        frameNumber: m.frameNumber,
        startSampleNumber: m.startSampleNumber,
        endSampleNumber: m.endSampleNumber,
        peakSampleNumber: m.peakSampleNumber,
        startX: m.startX,
        endX: m.endX,
        recTimeSec: m.recTimeSec,
        measuredDeviationMv: m.measuredDeviationMv,
        pctCenter: m.positionEst?.pctCenter ?? null,
        directionLabel: m.positionEst?.directionLabel || '—',
        reliabilityLabel: m.positionEst?.reliabilityLabel || '—'
      })),
      disclaimer:
        'Aynı strok bölgesinde gruplanan olaylar tekrar eden elektriksel inceleme bölgesidir; kesinlikle tek bir fiziksel arızadan kaynaklandığı iddia edilmez.'
    };
  });

  // Link back cleanly onto grouped findings without overwriting their individual temporal fields
  const groupByFindingId = new Map();
  for (const sg of spatialGroups) {
    for (const fid of sg.findingIds) {
      groupByFindingId.set(fid, sg);
    }
  }
  for (const f of groupedFindings) {
    const sg = groupByFindingId.get(f.id);
    if (sg) {
      f.spatialGroupId = sg.id;
      f.spatialRepeatCount = sg.occurrenceCount;
      f.spatialPassCount = sg.passCount;
      f.spatialPassCountStatus = sg.passCountStatus;
      f.spatialPassCountLabel = sg.passCountLabel;
      f.strokeRegionSummary = `${sg.positionLabel} (${sg.occurrenceCount} olay · ${sg.passCountLabel})`;
    } else if (f.positionEst) {
      f.spatialGroupId = null;
      f.spatialRepeatCount = 0;
      f.spatialPassCount = null;
      f.spatialPassCountStatus = 'undetermined';
      f.spatialPassCountLabel = '—';
      f.strokeRegionSummary = `${f.positionEst.displayText} [${f.positionEst.reliabilityLabel}]`;
    }
  }

  return {
    spatialGroups: spatialGroups.sort(
      (a, b) => (b.occurrenceCount > 1) - (a.occurrenceCount > 1) || b.maxScore - a.maxScore || b.maxDeviationMv - a.maxDeviationMv
    ),
    unlocatedFindings,
    toleranceUsedPct: tolerancePct
  };
}
