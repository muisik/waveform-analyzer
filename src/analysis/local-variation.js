/**
 * Local Variation, Detrended Residual, Robust MAD & Multi-Scale Window Engine (Sections 6, 9, 10)
 *
 * Strictly stays within single frame boundaries (never crosses frame boundaries).
 * Provides:
 *   - computeBlockResidual: full per-block linear & quadratic least-squares residuals + robust MAD/IQR + step checks
 *   - computeAllBlockMetrics: non-overlapping blocks (16..256) for lower-panel visualization & micro-inspector
 *   - computeMultiScaleWindowStats: allocation-light overlapping sliding windows (W = 16, 64, 256)
 *   - analyzePairOrdering: diagnostic even-odd pair ordering inspection (never assumes confirmed min/max semantics)
 */

export const DEFAULT_BLOCK_SIZE = 64;
export const SUPPORTED_BLOCK_SIZES = Object.freeze([16, 32, 64, 128, 256]);
export const MULTI_SCALE_SPECS = Object.freeze([
  Object.freeze({ windowSize: 16, hopSize: 8, scaleTag: 'micro' }),
  Object.freeze({ windowSize: 64, hopSize: 32, scaleTag: 'medium' }),
  Object.freeze({ windowSize: 256, hopSize: 128, scaleTag: 'macro' })
]);

/**
 * Canonical quantile lookup matching prototype v0.6: sorted[Math.floor((n - 1) * q)]
 * @param {Float64Array | number[]} sortedArr
 * @param {number} q
 * @param {number} [len]
 * @returns {number}
 */
export function quantileSorted(sortedArr, q, len = sortedArr.length) {
  const n = len;
  if (n === 0) return 0;
  const idx = Math.floor((n - 1) * q);
  return sortedArr[Math.max(0, Math.min(n - 1, idx))];
}

function median4Around(values, idx) {
  const a = values[idx];
  const b = values[idx + 1];
  const c = values[idx + 2];
  const d = values[idx + 3];
  // fast sorting network for 4 numbers
  let x0 = a < b ? a : b;
  let x1 = a < b ? b : a;
  let x2 = c < d ? c : d;
  let x3 = c < d ? d : c;
  const min1 = x0 < x2 ? x0 : x2;
  const max1 = x1 > x3 ? x1 : x3;
  const midA = x0 > x2 ? x0 : x2;
  const midB = x1 < x3 ? x1 : x3;
  void min1;
  void max1;
  return (midA + midB) * 0.5;
}

function copyAndSortFast(src, dst, n) {
  for (let i = 0; i < n; i++) dst[i] = src[i];
  if (n <= 64) {
    for (let i = 1; i < n; i++) {
      const key = dst[i];
      let j = i - 1;
      while (j >= 0 && dst[j] > key) {
        dst[j + 1] = dst[j];
        j--;
      }
      dst[j + 1] = key;
    }
    return dst;
  }
  dst.subarray(0, n).sort();
  return dst;
}

function sortInPlaceFast(buf, n) {
  if (n <= 64) {
    for (let i = 1; i < n; i++) {
      const key = buf[i];
      let j = i - 1;
      while (j >= 0 && buf[j] > key) {
        buf[j + 1] = buf[j];
        j--;
      }
      buf[j + 1] = key;
    }
    return buf;
  }
  buf.subarray(0, n).sort();
  return buf;
}

class WindowScratch {
  constructor(maxN = 256) {
    this.linMv = new Float64Array(maxN);
    this.quadMv = new Float64Array(maxN);
    this.rawV = new Float64Array(maxN);
    this.sortBuf = new Float64Array(maxN);
    this.absBuf = new Float64Array(maxN);
  }
  ensure(n) {
    if (n <= this.linMv.length) return;
    this.linMv = new Float64Array(n);
    this.quadMv = new Float64Array(n);
    this.rawV = new Float64Array(n);
    this.sortBuf = new Float64Array(n);
    this.absBuf = new Float64Array(n);
  }
}

const sharedScratch = new WindowScratch(256);

/**
 * Core statistical analyzer for a single intra-frame window slice.
 * Optionally allocates `residualsMv` Float64Array only when requested by block metrics.
 */
export function analyzeWindowSlice(values, startOffset = 0, length = values.length - startOffset, scratch = sharedScratch, includeResiduals = false) {
  const n = Math.min(length, values.length - startOffset);
  if (n < 2) {
    const v0 = n === 1 ? values[startOffset] : 0;
    return {
      n,
      p90Mv: 0,
      ppMv: 0,
      outlierDiffMv: 0,
      quadP90Mv: 0,
      quadPpMv: 0,
      rawP90Mv: 0,
      rawPpMv: 0,
      rawIqrMv: 0,
      madMv: 0,
      quadMadMv: 0,
      meanV: v0,
      medianV: v0,
      slopeVPerSample: 0,
      quadCurvatureV: 0,
      minV: v0,
      maxV: v0,
      maxAbsResMv: 0,
      maxAbsResOffset: 0,
      maxAbsQuadResMv: 0,
      maxAbsQuadResOffset: 0,
      maxRawDevFromMedianMv: 0,
      maxRawDevFromMedianOffset: 0,
      maxQuadDevFromMedianMv: 0,
      stepShiftMv: 0,
      stepShiftOffset: 0,
      maxPairSpreadMv: 0,
      maxPairSpreadOffset: 0,
      maxMidJumpMv: 0,
      maxMidJumpOffset: 0,
      residualsMv: includeResiduals ? new Float64Array(n) : null
    };
  }

  scratch.ensure(n);
  const linMv = scratch.linMv;
  const quadMv = scratch.quadMv;
  const rawV = scratch.rawV;
  const sortBuf = scratch.sortBuf;
  const absBuf = scratch.absBuf;

  let sum = 0;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let k = 0; k < n; k++) {
    const v = values[startOffset + k];
    rawV[k] = v;
    sum += v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const mean = sum / n;
  const center = (n - 1) / 2;

  let num = 0;
  let den = 0;
  let numQuad = 0;
  let denQuad = 0;
  const u2Mean = (n * n - 1) / 12;

  for (let k = 0; k < n; k++) {
    const u = k - center;
    const dv = rawV[k] - mean;
    num += u * dv;
    den += u * u;
    const qTerm = u * u - u2Mean;
    numQuad += qTerm * dv;
    denQuad += qTerm * qTerm;
  }

  const m = den !== 0 ? num / den : 0;
  const c2 = denQuad !== 0 ? numQuad / denQuad : 0;

  let minRMv = Infinity;
  let maxRMv = -Infinity;
  let minQRMv = Infinity;
  let maxQRMv = -Infinity;
  let maxAbsResMv = 0;
  let maxAbsResOffset = 0;
  let maxAbsQuadResMv = 0;
  let maxAbsQuadResOffset = 0;

  for (let k = 0; k < n; k++) {
    const u = k - center;
    const r = rawV[k] - mean - m * u;
    const rMv = r * 1000;
    linMv[k] = rMv;
    if (rMv < minRMv) minRMv = rMv;
    if (rMv > maxRMv) maxRMv = rMv;
    const absMv = Math.abs(rMv);
    if (absMv > maxAbsResMv) {
      maxAbsResMv = absMv;
      maxAbsResOffset = k;
    }

    const qrMv = (r - c2 * (u * u - u2Mean)) * 1000;
    quadMv[k] = qrMv;
    if (qrMv < minQRMv) minQRMv = qrMv;
    if (qrMv > maxQRMv) maxQRMv = qrMv;
    const absQMv = Math.abs(qrMv);
    if (absQMv > maxAbsQuadResMv) {
      maxAbsQuadResMv = absQMv;
      maxAbsQuadResOffset = k;
    }
  }

  // Raw quantiles & robust median
  copyAndSortFast(rawV, sortBuf, n);
  const medianV = quantileSorted(sortBuf, 0.5, n);
  const rawP90Mv = 1000 * (quantileSorted(sortBuf, 0.95, n) - quantileSorted(sortBuf, 0.05, n));
  const rawIqrMv = 1000 * (quantileSorted(sortBuf, 0.75, n) - quantileSorted(sortBuf, 0.25, n));
  const rawPpMv = 1000 * (maxV - minV);

  let maxRawDevFromMedianMv = 0;
  let maxRawDevFromMedianOffset = 0;
  for (let k = 0; k < n; k++) {
    const dev = Math.abs(rawV[k] - medianV) * 1000;
    if (dev > maxRawDevFromMedianMv) {
      maxRawDevFromMedianMv = dev;
      maxRawDevFromMedianOffset = k;
    }
  }

  // Linear residual quantiles & MAD
  copyAndSortFast(linMv, sortBuf, n);
  const medLinMv = quantileSorted(sortBuf, 0.5, n);
  const p90Mv = quantileSorted(sortBuf, 0.95, n) - quantileSorted(sortBuf, 0.05, n);
  const ppMv = maxRMv - minRMv;
  const outlierDiffMv = Math.max(0, ppMv - p90Mv);

  for (let k = 0; k < n; k++) absBuf[k] = Math.abs(linMv[k] - medLinMv);
  sortInPlaceFast(absBuf, n);
  const madMv = 1.4826 * quantileSorted(absBuf, 0.5, n);

  // Quadratic residual quantiles & MAD
  copyAndSortFast(quadMv, sortBuf, n);
  const medQuadMv = quantileSorted(sortBuf, 0.5, n);
  const quadP90Mv = quantileSorted(sortBuf, 0.95, n) - quantileSorted(sortBuf, 0.05, n);
  const quadPpMv = maxQRMv - minQRMv;

  let maxQuadDevFromMedianMv = 0;
  for (let k = 0; k < n; k++) {
    const qDev = Math.abs(quadMv[k] - medQuadMv);
    if (qDev > maxQuadDevFromMedianMv) maxQuadDevFromMedianMv = qDev;
    absBuf[k] = qDev;
  }
  sortInPlaceFast(absBuf, n);
  const quadMadMv = 1.4826 * quantileSorted(absBuf, 0.5, n);

  // Persistent intra-window step / dropout shift using 4-sample robust plateaus
  // A 1-sample spike leaves median4 unchanged; a pure ramp subtracts ramp continuation; a real dropout/step peaks cleanly.
  let stepShiftMv = 0;
  let stepShiftOffset = 0;
  if (n >= 10) {
    const outerSpan = Math.max(1, n - 4);
    const medStart = median4Around(rawV, 0);
    const medEnd = median4Around(rawV, n - 4);
    const outerSlope = (medEnd - medStart) / outerSpan;

    const stepInc = n >= 128 ? 4 : n >= 64 ? 2 : 1;
    for (let k = 4; k <= n - 4; k += stepInc) {
      const leftMed = median4Around(rawV, k - 4);
      const rightMed = median4Around(rawV, k);
      const expectedStepFromRamp = outerSlope * 4;
      const netStepMv = Math.abs((rightMed - leftMed) - expectedStepFromRamp) * 1000;
      if (netStepMv > stepShiftMv) {
        stepShiftMv = netStepMv;
        stepShiftOffset = k;
      }
    }
  }

  // Diagnostic pair-level spread & pair-midpoint jump (kept separated from physical oscillation claims)
  let maxPairSpreadMv = 0;
  let maxPairSpreadOffset = 0;
  const pairCount = Math.floor(n / 2);
  let prevMid = 0;
  let curMid = 0;
  let maxMidJumpMv = 0;
  let maxMidJumpOffset = 0;

  for (let p = 0; p < pairCount; p++) {
    const v0 = rawV[2 * p];
    const v1 = rawV[2 * p + 1];
    const spreadMv = Math.abs(v0 - v1) * 1000;
    if (spreadMv > maxPairSpreadMv) {
      maxPairSpreadMv = spreadMv;
      maxPairSpreadOffset = 2 * p;
    }
    const nextMid = (v0 + v1) * 0.5;
    if (p >= 2) {
      const expectedMid = (prevMid + nextMid) * 0.5;
      const jumpMv = Math.abs(curMid - expectedMid) * 1000;
      if (jumpMv > maxMidJumpMv) {
        maxMidJumpMv = jumpMv;
        maxMidJumpOffset = 2 * (p - 1);
      }
    }
    prevMid = curMid;
    curMid = nextMid;
  }

  return {
    n,
    p90Mv,
    ppMv,
    outlierDiffMv,
    quadP90Mv,
    quadPpMv,
    rawP90Mv,
    rawPpMv,
    rawIqrMv,
    madMv,
    quadMadMv,
    meanV: mean,
    medianV,
    slopeVPerSample: m,
    quadCurvatureV: c2,
    minV,
    maxV,
    maxAbsResMv,
    maxAbsResOffset,
    maxAbsQuadResMv,
    maxAbsQuadResOffset,
    maxRawDevFromMedianMv,
    maxRawDevFromMedianOffset,
    maxQuadDevFromMedianMv,
    stepShiftMv,
    stepShiftOffset,
    maxPairSpreadMv,
    maxPairSpreadOffset,
    maxMidJumpMv,
    maxMidJumpOffset,
    residualsMv: includeResiduals ? Float64Array.from(linMv.subarray(0, n)) : null
  };
}

/**
 * Compute linear & quadratic least-squares residual metrics for a contiguous intra-frame slice.
 * @param {Float64Array | number[]} values
 * @param {number} [startOffset=0]
 * @param {number} [length=values.length - startOffset]
 * @returns {Object}
 */
export function computeBlockResidual(values, startOffset = 0, length = values.length - startOffset) {
  return analyzeWindowSlice(values, startOffset, length, sharedScratch, true);
}

/**
 * Compute all non-overlapping block metrics for both channels across all frames.
 * Strictly within each frame (no cross-frame residual computation).
 * @param {Array<Array<Float64Array>>} channelValues [ch0Frames[], ch1Frames[]]
 * @param {Array} windows
 * @param {number} [blockSize=64]
 * @returns {Array<Array<Object>>} [ch0Blocks[], ch1Blocks[]]
 */
export function computeAllBlockMetrics(channelValues, windows, blockSize = DEFAULT_BLOCK_SIZE) {
  const effectiveBlockSize = SUPPORTED_BLOCK_SIZES.includes(blockSize) ? blockSize : DEFAULT_BLOCK_SIZE;
  const result = [[], []];
  const scratch = new WindowScratch(effectiveBlockSize);

  for (let c = 0; c < 2; c++) {
    const frames = channelValues[c];
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      const arr = frames[i];
      const n = arr.length;
      const span = w.span;

      for (let j = 0; j < n; j += effectiveBlockSize) {
        const len = Math.min(effectiveBlockSize, n - j);
        if (len < 2) continue;

        const stats = analyzeWindowSlice(arr, j, len, scratch, true);
        const startX = w.start + (span * j) / n;
        const endX = w.start + (span * (j + len - 1)) / n;
        const centerX = w.start + (span * (j + (len - 1) / 2)) / n;
        const sampleIntervalNominal = span / n;
        const slopeVPerSec = sampleIntervalNominal > 0 ? stats.slopeVPerSample / sampleIntervalNominal : 0;

        result[c].push({
          channelIndex: c,
          frameIndex: i,
          frameNumber: i + 1,
          blockIndexInFrame: Math.floor(j / effectiveBlockSize),
          blockSize: effectiveBlockSize,
          startSampleIndex: j,
          endSampleIndex: j + len - 1,
          startSampleNumber: j + 1,
          endSampleNumber: j + len,
          sampleCount: len,
          startX,
          endX,
          centerX,
          p90Mv: stats.p90Mv,
          ppMv: stats.ppMv,
          outlierDiffMv: stats.outlierDiffMv,
          quadP90Mv: stats.quadP90Mv,
          quadPpMv: stats.quadPpMv,
          rawP90Mv: stats.rawP90Mv,
          rawPpMv: stats.rawPpMv,
          rawIqrMv: stats.rawIqrMv,
          madMv: stats.madMv,
          quadMadMv: stats.quadMadMv,
          meanV: stats.meanV,
          medianV: stats.medianV,
          minV: stats.minV,
          maxV: stats.maxV,
          slopeVPerSample: stats.slopeVPerSample,
          slopeVPerSec,
          maxAbsResMv: stats.maxAbsResMv,
          maxAbsResSampleIndex: j + stats.maxAbsResOffset,
          maxAbsResSampleNumber: j + stats.maxAbsResOffset + 1,
          maxAbsQuadResMv: stats.maxAbsQuadResMv,
          maxAbsQuadResSampleIndex: j + stats.maxAbsQuadResOffset,
          maxAbsQuadResSampleNumber: j + stats.maxAbsQuadResOffset + 1,
          maxRawDevFromMedianMv: stats.maxRawDevFromMedianMv,
          maxRawDevFromMedianSampleIndex: j + stats.maxRawDevFromMedianOffset,
          maxRawDevFromMedianSampleNumber: j + stats.maxRawDevFromMedianOffset + 1,
          maxQuadDevFromMedianMv: stats.maxQuadDevFromMedianMv,
          stepShiftMv: stats.stepShiftMv,
          stepShiftSampleIndex: j + stats.stepShiftOffset,
          stepShiftSampleNumber: j + stats.stepShiftOffset + 1,
          maxPairSpreadMv: stats.maxPairSpreadMv,
          maxPairSpreadSampleIndex: j + stats.maxPairSpreadOffset,
          maxPairSpreadSampleNumber: j + stats.maxPairSpreadOffset + 1,
          maxMidJumpMv: stats.maxMidJumpMv,
          maxMidJumpSampleIndex: j + stats.maxMidJumpOffset,
          maxMidJumpSampleNumber: j + stats.maxMidJumpOffset + 1,
          residualsMv: stats.residualsMv
        });
      }
    }
  }

  return result;
}

/**
 * Compute allocation-light overlapping multi-scale window descriptors for a single channel across all frames.
 * Used by the adaptive multi-scale stability scanner (W = 16, 64, 256).
 * Strictly never crosses frame boundaries.
 */
export function computeMultiScaleChannelWindows(frames, windows, scaleSpec) {
  const { windowSize, hopSize, scaleTag } = scaleSpec;
  const scratch = new WindowScratch(windowSize);
  const out = [];

  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    const arr = frames[i];
    const n = arr.length;
    const span = w.span;
    const sampleIntervalNominal = span / n;

    if (n < 4) continue;
    const effWin = Math.min(windowSize, n);
    const effHop = Math.max(2, Math.min(hopSize, effWin));

    for (let j = 0; j < n; j += effHop) {
      const remaining = n - j;
      const start = remaining < effWin && j > 0 ? Math.max(0, n - effWin) : j;
      const len = Math.min(effWin, n - start);
      if (len < 4) break;

      const stats = analyzeWindowSlice(arr, start, len, scratch, false);
      out.push({
        scaleTag,
        windowSize: len,
        frameIndex: i,
        frameNumber: i + 1,
        startSampleIndex: start,
        endSampleIndex: start + len - 1,
        startSampleNumber: start + 1,
        endSampleNumber: start + len,
        startX: w.start + (span * start) / n,
        endX: w.start + (span * (start + len - 1)) / n,
        slopeVPerSec: sampleIntervalNominal > 0 ? stats.slopeVPerSample / sampleIntervalNominal : 0,
        p90Mv: stats.p90Mv,
        ppMv: stats.ppMv,
        outlierDiffMv: stats.outlierDiffMv,
        quadP90Mv: stats.quadP90Mv,
        quadPpMv: stats.quadPpMv,
        rawP90Mv: stats.rawP90Mv,
        rawPpMv: stats.rawPpMv,
        rawIqrMv: stats.rawIqrMv,
        madMv: stats.madMv,
        quadMadMv: stats.quadMadMv,
        meanV: stats.meanV,
        medianV: stats.medianV,
        minV: stats.minV,
        maxV: stats.maxV,
        maxAbsResMv: stats.maxAbsResMv,
        maxAbsResSampleIndex: start + stats.maxAbsResOffset,
        maxAbsQuadResMv: stats.maxAbsQuadResMv,
        maxAbsQuadResSampleIndex: start + stats.maxAbsQuadResOffset,
        maxRawDevFromMedianMv: stats.maxRawDevFromMedianMv,
        maxRawDevFromMedianSampleIndex: start + stats.maxRawDevFromMedianOffset,
        maxQuadDevFromMedianMv: stats.maxQuadDevFromMedianMv,
        stepShiftMv: stats.stepShiftMv,
        stepShiftSampleIndex: start + stats.stepShiftOffset
      });

      if (start + len >= n) break;
    }
  }

  return out;
}

/**
 * Inspect even-odd sample pair ordering within a frame (Section 10: unverified pair storage check).
 * @param {Uint8Array | Float64Array | number[]} arr
 * @returns {{ totalPairs: number, firstGeSecondCount: number, firstLeSecondCount: number, ratioFirstGeSecond: number }}
 */
export function analyzePairOrdering(arr) {
  const totalPairs = Math.floor(arr.length / 2);
  if (totalPairs === 0) {
    return { totalPairs: 0, firstGeSecondCount: 0, firstLeSecondCount: 0, ratioFirstGeSecond: 0 };
  }
  let firstGeSecondCount = 0;
  let firstLeSecondCount = 0;
  for (let k = 0; k < totalPairs; k++) {
    const a = arr[2 * k];
    const b = arr[2 * k + 1];
    if (a >= b) firstGeSecondCount++;
    if (a <= b) firstLeSecondCount++;
  }
  return {
    totalPairs,
    firstGeSecondCount,
    firstLeSecondCount,
    ratioFirstGeSecond: firstGeSecondCount / totalPairs
  };
}
