/**
 * Local Variation, Detrended Residual & Pair-Envelope Instability Analysis (Section 7)
 *
 * Within each frame and channel, divides samples into configurable blocks (default 64 samples,
 * user-selectable: 16, 32, 64, 128, 256; never crossing frame boundaries).
 * Fits both a linear least-squares trend line and a 2nd-order quadratic turnaround curve:
 *   - p90Mv:          P95(r_lin) - P5(r_lin) in mV (canonical floor((n - 1) * q) quantile rule)
 *   - ppMv:           max(r_lin) - min(r_lin) in mV
 *   - outlierDiffMv:  ppMv - p90Mv (specifically isolates 1–4 sample spikes hidden outside P5–P95!)
 *   - quadP90Mv:      P95(r_quad) - P5(r_quad) in mV (strips smooth mechanical turnaround curvature)
 *   - maxPairSpreadMv / Lsb: widest even-odd sample pair |v[2k] - v[2k+1]| in the block
 *   - maxMidJumpMv / Lsb:    largest pair-midpoint deviation from neighboring pairs (immune to pair alternation)
 */

export const DEFAULT_BLOCK_SIZE = 64;
export const SUPPORTED_BLOCK_SIZES = Object.freeze([16, 32, 64, 128, 256]);

/**
 * Canonical quantile lookup matching prototype v0.6: sorted[Math.floor((n - 1) * q)]
 * @param {Float64Array | number[]} sortedArr
 * @param {number} q
 * @returns {number}
 */
export function quantileSorted(sortedArr, q) {
  const n = sortedArr.length;
  if (n === 0) return 0;
  const idx = Math.floor((n - 1) * q);
  return sortedArr[Math.max(0, Math.min(n - 1, idx))];
}

/**
 * Compute linear & quadratic least-squares residual metrics + pair-level instability metrics
 * for a contiguous slice of a Float64Array within a single frame.
 * @param {Float64Array | number[]} values
 * @param {number} startOffset
 * @param {number} length
 * @returns {Object}
 */
export function computeBlockResidual(values, startOffset = 0, length = values.length - startOffset) {
  const n = Math.min(length, values.length - startOffset);
  if (n < 2) {
    const v0 = n === 1 ? values[startOffset] : 0;
    return {
      p90Mv: 0,
      ppMv: 0,
      outlierDiffMv: 0,
      quadP90Mv: 0,
      quadPpMv: 0,
      meanV: v0,
      slopeVPerSample: 0,
      quadCurvatureV: 0,
      minV: v0,
      maxV: v0,
      maxAbsResMv: 0,
      maxAbsResOffset: 0,
      maxAbsQuadResMv: 0,
      maxAbsQuadResOffset: 0,
      maxPairSpreadMv: 0,
      maxPairSpreadOffset: 0,
      maxMidJumpMv: 0,
      maxMidJumpOffset: 0,
      residualsMv: new Float64Array(n)
    };
  }

  let sum = 0;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let k = 0; k < n; k++) {
    const v = values[startOffset + k];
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
    const dv = values[startOffset + k] - mean;
    num += u * dv;
    den += u * u;
    const qTerm = u * u - u2Mean;
    numQuad += qTerm * dv;
    denQuad += qTerm * qTerm;
  }

  const m = den !== 0 ? num / den : 0;
  const c2 = denQuad !== 0 ? numQuad / denQuad : 0;

  const residualsV = new Float64Array(n);
  const residualsMv = new Float64Array(n);
  const quadResidualsV = new Float64Array(n);

  let minR = Infinity;
  let maxR = -Infinity;
  let minQR = Infinity;
  let maxQR = -Infinity;
  let maxAbsResMv = 0;
  let maxAbsResOffset = 0;
  let maxAbsQuadResMv = 0;
  let maxAbsQuadResOffset = 0;

  for (let k = 0; k < n; k++) {
    const u = k - center;
    const r = values[startOffset + k] - mean - m * u;
    residualsV[k] = r;
    const rMv = r * 1000;
    residualsMv[k] = rMv;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    const absMv = Math.abs(rMv);
    if (absMv > maxAbsResMv) {
      maxAbsResMv = absMv;
      maxAbsResOffset = k;
    }

    const qr = r - c2 * (u * u - u2Mean);
    quadResidualsV[k] = qr;
    if (qr < minQR) minQR = qr;
    if (qr > maxQR) maxQR = qr;
    const absQMv = Math.abs(qr) * 1000;
    if (absQMv > maxAbsQuadResMv) {
      maxAbsQuadResMv = absQMv;
      maxAbsQuadResOffset = k;
    }
  }

  const sortedLinear = Float64Array.from(residualsV).sort();
  const p95 = quantileSorted(sortedLinear, 0.95);
  const p05 = quantileSorted(sortedLinear, 0.05);
  const p90Mv = 1000 * (p95 - p05);
  const ppMv = 1000 * (maxR - minR);
  const outlierDiffMv = Math.max(0, ppMv - p90Mv);

  const sortedQuad = Float64Array.from(quadResidualsV).sort();
  const quadP90Mv = 1000 * (quantileSorted(sortedQuad, 0.95) - quantileSorted(sortedQuad, 0.05));
  const quadPpMv = 1000 * (maxQR - minQR);

  // Pair-level spread |v[2j] - v[2j+1]| and pair-midpoint jump analysis
  let maxPairSpreadMv = 0;
  let maxPairSpreadOffset = 0;
  const pairCount = Math.floor(n / 2);
  const pairMids = new Float64Array(pairCount);

  for (let p = 0; p < pairCount; p++) {
    const idx0 = startOffset + 2 * p;
    const v0 = values[idx0];
    const v1 = values[idx0 + 1];
    const spreadMv = Math.abs(v0 - v1) * 1000;
    if (spreadMv > maxPairSpreadMv) {
      maxPairSpreadMv = spreadMv;
      maxPairSpreadOffset = 2 * p;
    }
    pairMids[p] = (v0 + v1) * 0.5;
  }

  let maxMidJumpMv = 0;
  let maxMidJumpOffset = 0;
  for (let p = 1; p < pairCount - 1; p++) {
    const expectedMid = (pairMids[p - 1] + pairMids[p + 1]) * 0.5;
    const jumpMv = Math.abs(pairMids[p] - expectedMid) * 1000;
    if (jumpMv > maxMidJumpMv) {
      maxMidJumpMv = jumpMv;
      maxMidJumpOffset = 2 * p;
    }
  }

  return {
    p90Mv,
    ppMv,
    outlierDiffMv,
    quadP90Mv,
    quadPpMv,
    meanV: mean,
    slopeVPerSample: m,
    quadCurvatureV: c2,
    minV,
    maxV,
    maxAbsResMv,
    maxAbsResOffset,
    maxAbsQuadResMv,
    maxAbsQuadResOffset,
    maxPairSpreadMv,
    maxPairSpreadOffset,
    maxMidJumpMv,
    maxMidJumpOffset,
    residualsMv
  };
}

/**
 * Compute all block metrics for both channels across all frames.
 * Strictly within each frame (no cross-frame residual computation).
 * @param {Array<Array<Float64Array>>} channelValues [ch0Frames[], ch1Frames[]]
 * @param {Array} windows
 * @param {number} [blockSize=64]
 * @returns {Array<Array<Object>>} [ch0Blocks[], ch1Blocks[]]
 */
export function computeAllBlockMetrics(channelValues, windows, blockSize = DEFAULT_BLOCK_SIZE) {
  const effectiveBlockSize = SUPPORTED_BLOCK_SIZES.includes(blockSize) ? blockSize : DEFAULT_BLOCK_SIZE;
  const result = [[], []];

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

        const stats = computeBlockResidual(arr, j, len);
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
          meanV: stats.meanV,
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
 * Inspect even-odd sample pair ordering within a frame (Section 7: possible min/max pair behavior).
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
