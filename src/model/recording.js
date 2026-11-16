/**
 * Canonical Recording Session Model (src/model/recording.js)
 * Coordinates Raw Data (Layer 1) -> Calibrated Physical Voltages (Layer 2) -> Analysis & View Helpers (Layer 3).
 * Uses TypedArrays (Uint8Array, Float64Array) and O(1) index-based point lookup for 3.2M+ point scalability.
 * Supports configurable block sizes (16..256), multi-mode lower panel analysis, optional product parameters
 * for equivalent position fluctuation (%FS and mm), and sample-level micro-inspection.
 */

import {
  convertChannelFrame,
  extractCalibrationGroups,
  crossCheckWithCSV,
  CONVERSION_STATUS_LABELS
} from '../calibration/voltage.js';
import { buildNominalAxis, sampleNominalX, locateByNominalX } from '../time/nominal-axis.js';
import {
  computeAllBlockMetrics,
  analyzePairOrdering,
  quantileSorted,
  DEFAULT_BLOCK_SIZE,
  SUPPORTED_BLOCK_SIZES
} from '../analysis/local-variation.js';
import {
  detectBoundaryFlags,
  suggestChannelRoles,
  scanInspectionCandidates,
  localizeEventsAndScan
} from '../analysis/events.js';
import { computeEquivalentPosition } from './profiles.js';
import { normalizeLang, getLowerModeMeta } from '../i18n/translations.js';

export { computeEquivalentPosition };
export const MAX_RAW_RENDER_POINTS_PER_CHANNEL = 150000;

/**
 * Create and manage a complete analytical session for a parsed REC or CSV recording.
 */
export function createRecordingSession(recording, options = {}) {
  const calibrationOverrides = new Map();
  let companionCsv = options.companionCsvRecording || null;
  let crossCheckReport = companionCsv ? crossCheckWithCSV(recording, companionCsv) : null;
  let userRoleOverrides = [null, null];
  let scannerOptions = { ...(options.scannerOptions || {}) };
  let currentLang = normalizeLang(options.lang || scannerOptions.lang);
  let referenceProfile = options.referenceProfile || null;
  let productConfig = options.productConfig
    ? { ...options.productConfig }
    : {
        presetId: 'custom',
        family: 'Genel',
        productModel: '',
        serialNumber: '',
        strokeMm: null,
        vMinV: null,
        vMaxV: null,
        fullScaleV: null,
        strokeReversed: false,
        resistanceKOhm: null,
        toleranceMv: null
      };
  let blockSize = SUPPORTED_BLOCK_SIZES.includes(options.blockSize)
    ? options.blockSize
    : DEFAULT_BLOCK_SIZE;

  const nominalAxis = buildNominalAxis(recording);
  const windows = nominalAxis.windows;
  const extent = nominalAxis.extent;
  const calGroups = extractCalibrationGroups(recording);

  let values = [[], []];
  let frameConversionParams = [[], []];
  let blockMetrics = [[], []];
  let flags = [];
  let roleSuggestion = null;
  let candidateScan = null;
  let pairOrderingSummary = null;

  if (recording.frames.length > 0) {
    const f0 = recording.frames[0];
    pairOrderingSummary = [0, 1].map(c => {
      const src = f0.ch[c].raw || f0.ch[c].v;
      return analyzePairOrdering(src);
    });
  }

  function runCandidateScan() {
    const effectiveRoles = [
      userRoleOverrides[0] || roleSuggestion.roles[0],
      userRoleOverrides[1] || roleSuggestion.roles[1]
    ];
    candidateScan = scanInspectionCandidates(
      recording,
      values,
      blockMetrics,
      flags,
      effectiveRoles,
      windows,
      { ...scannerOptions, lang: currentLang },
      productConfig,
      frameConversionParams,
      referenceProfile
    );
  }

  function recalculate() {
    values = [[], []];
    frameConversionParams = [[], []];
    const crossCheckedKeys = crossCheckReport ? crossCheckReport.crossCheckedKeys : null;

    for (let i = 0; i < recording.frames.length; i++) {
      const f = recording.frames[i];
      for (let c = 0; c < 2; c++) {
        const res = convertChannelFrame(f.ch[c], c, calibrationOverrides, crossCheckedKeys, i);
        values[c].push(res.voltages);
        frameConversionParams[c].push(res.params);
      }
    }

    blockMetrics = computeAllBlockMetrics(values, windows, blockSize);
    flags = detectBoundaryFlags(recording, windows, values, currentLang);
    roleSuggestion = suggestChannelRoles(recording, values, blockMetrics, currentLang);
    runCandidateScan();
  }

  recalculate();

  return {
    get recording() {
      return recording;
    },
    get windows() {
      return windows;
    },
    get extent() {
      return extent;
    },
    get timestampSummary() {
      return nominalAxis.timestampSummary;
    },
    get totalSamplesPerChannel() {
      return nominalAxis.totalSamplesPerChannel;
    },
    get values() {
      return values;
    },
    get frameConversionParams() {
      return frameConversionParams;
    },
    get calibrationGroups() {
      return calGroups;
    },
    get calibrationOverrides() {
      return calibrationOverrides;
    },
    get crossCheckReport() {
      return crossCheckReport;
    },
    get blockSize() {
      return blockSize;
    },
    get blockMetrics() {
      return blockMetrics;
    },
    get flags() {
      return flags;
    },
    get roleSuggestion() {
      return roleSuggestion;
    },
    get effectiveRoles() {
      return [
        userRoleOverrides[0] || roleSuggestion.roles[0],
        userRoleOverrides[1] || roleSuggestion.roles[1]
      ];
    },
    get candidateScan() {
      return candidateScan;
    },
    get pairOrderingSummary() {
      return pairOrderingSummary;
    },
    get productConfig() {
      return { ...productConfig };
    },
    get referenceProfile() {
      return referenceProfile;
    },

    /**
     * Update optional product parameters (presetId, family, strokeMm, fullScaleV, resistanceKOhm, toleranceMv) and rescan candidates.
     */
    setProductConfig(newConfig) {
      const rawMin = newConfig && newConfig.vMinV !== '' && newConfig.vMinV !== null && newConfig.vMinV !== undefined ? Number(newConfig.vMinV) : null;
      const rawMax = newConfig && newConfig.vMaxV !== '' && newConfig.vMaxV !== null && newConfig.vMaxV !== undefined ? Number(newConfig.vMaxV) : null;
      let vMinV = Number.isFinite(rawMin) ? rawMin : null;
      let vMaxV = Number.isFinite(rawMax) ? rawMax : null;
      let fullScaleV =
        newConfig && Number.isFinite(Number(newConfig.fullScaleV)) && Number(newConfig.fullScaleV) > 0
          ? Number(newConfig.fullScaleV)
          : null;
      if (vMinV !== null && vMaxV !== null && vMaxV > vMinV) {
        fullScaleV = vMaxV - vMinV;
      } else if (fullScaleV !== null && (vMinV === null || vMaxV === null)) {
        vMinV = vMinV !== null ? vMinV : 0;
        vMaxV = vMinV + fullScaleV;
      }
      productConfig = {
        presetId: (newConfig && newConfig.presetId) || productConfig.presetId || 'custom',
        family: (newConfig && newConfig.family) || productConfig.family || 'Genel',
        productModel: newConfig && typeof newConfig.productModel === 'string' ? newConfig.productModel.trim() : productConfig.productModel || '',
        serialNumber: newConfig && typeof newConfig.serialNumber === 'string' ? newConfig.serialNumber.trim() : productConfig.serialNumber || '',
        strokeMm:
          newConfig && Number.isFinite(Number(newConfig.strokeMm)) && Number(newConfig.strokeMm) > 0
            ? Number(newConfig.strokeMm)
            : null,
        vMinV,
        vMaxV,
        fullScaleV,
        strokeReversed: Boolean(newConfig && newConfig.strokeReversed),
        resistanceKOhm:
          newConfig && Number.isFinite(Number(newConfig.resistanceKOhm)) && Number(newConfig.resistanceKOhm) > 0
            ? Number(newConfig.resistanceKOhm)
            : null,
        toleranceMv:
          newConfig && Number.isFinite(Number(newConfig.toleranceMv)) && Number(newConfig.toleranceMv) > 0
            ? Number(newConfig.toleranceMv)
            : null
      };
      runCandidateScan();
      return { ...productConfig };
    },

    setReferenceProfile(profile) {
      referenceProfile = profile || null;
      runCandidateScan();
      return candidateScan;
    },

    get language() {
      return currentLang;
    },

    setLanguage(lang) {
      const next = normalizeLang(lang);
      currentLang = next;
      scannerOptions.lang = next;
      localizeEventsAndScan(candidateScan, flags, roleSuggestion, referenceProfile, productConfig, next);
      return next;
    },

    formatEquivalentPosition(deltaMv, channelIndex = null, lang = currentLang) {
      const role =
        channelIndex === 0 || channelIndex === 1
          ? userRoleOverrides[channelIndex] || roleSuggestion.roles[channelIndex]
          : 'wiper';
      return computeEquivalentPosition(deltaMv, productConfig, role, lang);
    },

    setBlockSize(newSize) {
      const parsed = Number(newSize);
      if (!SUPPORTED_BLOCK_SIZES.includes(parsed) || parsed === blockSize) return false;
      blockSize = parsed;
      blockMetrics = computeAllBlockMetrics(values, windows, blockSize);
      runCandidateScan();
      return true;
    },

    setCalibrationOverride(groupKey, stepMv, zeroCode) {
      if (!calGroups.has(groupKey)) return false;
      if (!Number.isFinite(stepMv) || stepMv <= 0 || !Number.isFinite(zeroCode)) return false;
      calibrationOverrides.set(groupKey, { step: stepMv, zero: zeroCode });
      recalculate();
      return true;
    },

    resetCalibrationOverride(groupKey) {
      if (groupKey) {
        calibrationOverrides.delete(groupKey);
      } else {
        calibrationOverrides.clear();
      }
      recalculate();
    },

    setCompanionCSV(csvRec) {
      companionCsv = csvRec;
      crossCheckReport = companionCsv ? crossCheckWithCSV(recording, companionCsv) : null;
      recalculate();
      return crossCheckReport;
    },

    setChannelRole(channelIndex, role) {
      if (channelIndex !== 0 && channelIndex !== 1) return;
      userRoleOverrides[channelIndex] = role || null;
      runCandidateScan();
    },

    updateScannerOptions(newOpts) {
      scannerOptions = { ...scannerOptions, ...newOpts };
      runCandidateScan();
      return candidateScan;
    },

    getScannerOptions() {
      return { ...scannerOptions };
    },

    inspectPoint(channelIndex, frameIndex, sampleIndex) {
      if (
        channelIndex < 0 ||
        channelIndex > 1 ||
        frameIndex < 0 ||
        frameIndex >= recording.frames.length
      ) {
        return null;
      }
      const f = recording.frames[frameIndex];
      const w = windows[frameIndex];
      const arr = values[channelIndex][frameIndex];
      if (!arr || sampleIndex < 0 || sampleIndex >= arr.length) return null;

      const ch = f.ch[channelIndex];
      const params = frameConversionParams[channelIndex][frameIndex];
      const nominalX = sampleNominalX(w, sampleIndex);
      const blocksPerFrame = Math.ceil(arr.length / blockSize);
      const blockIdx = Math.floor(sampleIndex / blockSize);
      const frameBlockStartIdx = frameIndex * blocksPerFrame;
      const block = blockMetrics[channelIndex][frameBlockStartIdx + blockIdx] || null;
      const offsetInBlock = sampleIndex % blockSize;
      const localResidualMv =
        block && block.residualsMv && offsetInBlock < block.residualsMv.length
          ? block.residualsMv[offsetInBlock]
          : null;

      const pairBaseIdx = sampleIndex - (sampleIndex % 2);
      const pairSpreadMv =
        pairBaseIdx + 1 < arr.length
          ? Math.abs(arr[pairBaseIdx] - arr[pairBaseIdx + 1]) * 1000
          : 0;
      const activeStepMv =
        params.step !== null && params.step !== undefined
          ? params.step
          : params.knownResolutionMv || null;
      const pairSpreadLsb = activeStepMv ? pairSpreadMv / activeStepMv : null;

      return {
        channelIndex,
        channelName: `CH${channelIndex + 1}`,
        frameIndex,
        frameNumber: frameIndex + 1,
        sampleIndex,
        sampleNumber: sampleIndex + 1,
        globalSampleNumber: frameIndex * w.sampleCount + sampleIndex + 1,
        nominalTimeSec: nominalX,
        recFrameTimeSec: recording.kind === 'REC' ? f.t : null,
        recChannelTimeSec: recording.kind === 'REC' ? ch.relativeTimeSec : null,
        ch2MinusCh1Us: recording.kind === 'REC' ? f.ch2MinusCh1Us : null,
        voltageV: arr[sampleIndex],
        voltageMv: arr[sampleIndex] * 1000,
        rawCode: ch.raw ? ch.raw[sampleIndex] : null,
        fileScaleVPerDiv: ch.scale,
        fileOffsetCode: ch.offset,
        effectiveStepMv: activeStepMv,
        effectiveZeroCode: params.zero,
        conversionStatus: params.status,
        conversionStatusLabel: CONVERSION_STATUS_LABELS[params.status] || params.status,
        blockP90Mv: block ? block.p90Mv : null,
        blockQuadP90Mv: block ? block.quadP90Mv : null,
        blockPpMv: block ? block.ppMv : null,
        blockOutlierDiffMv: block ? block.outlierDiffMv : null,
        localResidualMv,
        pairSpreadMv,
        pairSpreadLsb
      };
    },

    inspectAtNominalX(channelIndex, nominalX) {
      const loc = locateByNominalX(windows, nominalX);
      if (!loc) return null;
      return this.inspectPoint(channelIndex, loc.frameIndex, loc.sampleIndex);
    },

    getSampleNeighborhood(frameIndex, startSampleIndex = 0, count = 64) {
      if (frameIndex < 0 || frameIndex >= recording.frames.length) return [];
      const f = recording.frames[frameIndex];
      const w = windows[frameIndex];
      const v0 = values[0][frameIndex];
      const n = v0.length;
      const sStart = Math.max(0, Math.min(n - 1, startSampleIndex));
      const sEnd = Math.min(n - 1, sStart + count - 1);

      const rows = [];
      for (let s = sStart; s <= sEnd; s++) {
        const p0 = this.inspectPoint(0, frameIndex, s);
        const p1 = this.inspectPoint(1, frameIndex, s);
        const isNotableRes0 = p0.localResidualMv !== null && (p0.effectiveStepMv ? Math.abs(p0.localResidualMv) / p0.effectiveStepMv >= 2.2 : Math.abs(p0.localResidualMv) >= 100);
        const isNotableRes1 = p1.localResidualMv !== null && (p1.effectiveStepMv ? Math.abs(p1.localResidualMv) / p1.effectiveStepMv >= 2.2 : Math.abs(p1.localResidualMv) >= 100);

        rows.push({
          frameNumber: frameIndex + 1,
          sampleIndex: s,
          sampleNumber: s + 1,
          isPairStart: s % 2 === 0,
          nominalTimeSec: sampleNominalX(w, s),
          ch1Code: f.ch[0].raw ? f.ch[0].raw[s] : null,
          ch1V: p0.voltageV,
          ch1ResMv: p0.localResidualMv,
          ch1PairSpreadMv: p0.pairSpreadMv,
          ch1PairSpreadLsb: p0.pairSpreadLsb,
          ch2Code: f.ch[1].raw ? f.ch[1].raw[s] : null,
          ch2V: p1.voltageV,
          ch2ResMv: p1.localResidualMv,
          ch2PairSpreadMv: p1.pairSpreadMv,
          ch2PairSpreadLsb: p1.pairSpreadLsb,
          isNotable:
            isNotableRes0 ||
            isNotableRes1 ||
            (p0.pairSpreadLsb && p0.pairSpreadLsb >= 3.0) ||
            (p1.pairSpreadLsb && p1.pairSpreadLsb >= 3.0)
        });
      }
      return rows;
    },

    computeVisibleStats(channelIndex, viewRange = extent, includeDistribution = false) {
      const [vStart, vEnd] = viewRange;
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      let n = 0;
      const collected = includeDistribution ? [] : null;

      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        if (w.end < vStart || w.start > vEnd) continue;
        const a = values[channelIndex][i];
        const len = a.length;
        const j0 = Math.max(0, Math.ceil(((vStart - w.start) / (w.end - w.start)) * len));
        const j1 = Math.min(len - 1, Math.floor(((vEnd - w.start) / (w.end - w.start)) * len));

        for (let j = j0; j <= j1; j++) {
          const v = a[j];
          if (v < min) min = v;
          if (v > max) max = v;
          sum += v;
          n++;
          if (collected) collected.push(v);
        }
      }

      if (n === 0) return null;

      const mean = sum / n;
      let median = null;
      let p90SpanMv = null;

      if (collected && collected.length > 0) {
        const sorted = Float64Array.from(collected).sort();
        const mid = Math.floor(sorted.length / 2);
        median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        p90SpanMv = (quantileSorted(sorted, 0.95) - quantileSorted(sorted, 0.05)) * 1000;
      }

      const effRole = userRoleOverrides[channelIndex] || (roleSuggestion && roleSuggestion.roles[channelIndex]) || 'unknown';
      const visBlocks = blockMetrics[channelIndex].filter(
        b => b.endX >= vStart && b.startX <= vEnd
      );
      let medianBlockP90Mv = null;
      let p95BlockP90Mv = null;
      let maxBlockP90Mv = null;
      let medianBlockPpMv = null;
      let p95BlockPpMv = null;
      let maxBlockPpMv = null;
      let rawBlockP90MedianMv = null;
      let rawBlockP90P95Mv = null;
      let rawBlockPpMaxMv = null;
      let detrendedBlockP90MedianMv = null;
      let detrendedBlockP90P95Mv = null;
      let detrendedBlockPpMaxMv = null;
      if (visBlocks.length > 0) {
        const rawP90Arr = Float64Array.from(visBlocks.map(b => b.rawP90Mv)).sort();
        const quadP90Arr = Float64Array.from(visBlocks.map(b => b.quadP90Mv)).sort();
        const rawPpArr = Float64Array.from(visBlocks.map(b => b.rawPpMv)).sort();
        const quadPpArr = Float64Array.from(visBlocks.map(b => b.quadPpMv)).sort();
        const mid = Math.floor(rawP90Arr.length / 2);
        const medianOfSorted = arr => (arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);

        rawBlockP90MedianMv = medianOfSorted(rawP90Arr);
        rawBlockP90P95Mv = quantileSorted(rawP90Arr, 0.95);
        rawBlockPpMaxMv = rawPpArr[rawPpArr.length - 1];

        detrendedBlockP90MedianMv = medianOfSorted(quadP90Arr);
        detrendedBlockP90P95Mv = quantileSorted(quadP90Arr, 0.95);
        detrendedBlockPpMaxMv = quadPpArr[quadPpArr.length - 1];

        const useRaw = effRole !== 'wiper';
        medianBlockP90Mv = useRaw ? rawBlockP90MedianMv : detrendedBlockP90MedianMv;
        p95BlockP90Mv = useRaw ? rawBlockP90P95Mv : detrendedBlockP90P95Mv;
        maxBlockP90Mv = useRaw ? rawP90Arr[rawP90Arr.length - 1] : quadP90Arr[quadP90Arr.length - 1];
        medianBlockPpMv = useRaw ? medianOfSorted(rawPpArr) : medianOfSorted(quadPpArr);
        p95BlockPpMv = useRaw ? quantileSorted(rawPpArr, 0.95) : quantileSorted(quadPpArr, 0.95);
        maxBlockPpMv = useRaw ? rawBlockPpMaxMv : detrendedBlockPpMaxMv;
      }

      return {
        channelIndex,
        min,
        max,
        mean,
        delta: max - min,
        deltaV: max - min,
        deltaMv: (max - min) * 1000,
        fullRangeRawPpMv: (max - min) * 1000,
        n,
        median,
        p90SpanMv,
        metricKind: effRole !== 'wiper' ? 'raw' : 'detrended',
        medianBlockP90Mv,
        p95BlockP90Mv,
        maxBlockP90Mv,
        medianBlockPpMv,
        p95BlockPpMv,
        maxBlockPpMv,
        rawBlockP90MedianMv,
        rawBlockP90P95Mv,
        rawBlockPpMaxMv,
        detrendedBlockP90MedianMv,
        detrendedBlockP90P95Mv,
        detrendedBlockPpMaxMv
      };
    },

    buildUpperRenderTrace(channelIndex, viewRange = extent, maxPoints = MAX_RAW_RENDER_POINTS_PER_CHANNEL) {
      const [vStart, vEnd] = viewRange;

      let visibleFrames = 0;
      let visiblePoints = 0;
      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        if (w.end >= vStart && w.start <= vEnd) {
          visibleFrames++;
          visiblePoints += w.sampleCount;
        }
      }

      const needsDownsample = this.totalSamplesPerChannel > maxPoints && visiblePoints > maxPoints;
      const x = [];
      const y = [];
      const pointIds = [];

      if (!needsDownsample) {
        const filterByView = this.totalSamplesPerChannel > maxPoints;
        for (let i = 0; i < windows.length; i++) {
          const w = windows[i];
          if (filterByView && (w.end < vStart || w.start > vEnd)) continue;
          const a = values[channelIndex][i];
          const n = a.length;
          const span = w.span;
          const start = w.start;

          for (let j = 0; j < n; j++) {
            x.push(start + (span * j) / n);
            y.push(a[j]);
            pointIds.push(i * 10000 + j);
          }
          x.push(null);
          y.push(null);
          pointIds.push(-1);
        }
        return { x, y, pointIds, isDownsampled: false, renderedPoints: y.length };
      }

      const targetBucketsPerFrame = Math.max(16, Math.floor(maxPoints / Math.max(1, visibleFrames * 2)));

      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        if (w.end < vStart || w.start > vEnd) continue;
        const a = values[channelIndex][i];
        const n = a.length;
        const span = w.span;
        const start = w.start;
        const bucketSize = Math.max(1, Math.ceil(n / targetBucketsPerFrame));

        for (let bStart = 0; bStart < n; bStart += bucketSize) {
          const bEnd = Math.min(n, bStart + bucketSize);
          let minVal = Infinity;
          let maxVal = -Infinity;
          let minIdx = bStart;
          let maxIdx = bStart;

          for (let j = bStart; j < bEnd; j++) {
            const v = a[j];
            if (v < minVal) {
              minVal = v;
              minIdx = j;
            }
            if (v > maxVal) {
              maxVal = v;
              maxIdx = j;
            }
          }

          if (minIdx === maxIdx) {
            x.push(start + (span * minIdx) / n);
            y.push(minVal);
            pointIds.push(i * 10000 + minIdx);
          } else if (minIdx < maxIdx) {
            x.push(start + (span * minIdx) / n);
            y.push(minVal);
            pointIds.push(i * 10000 + minIdx);
            x.push(start + (span * maxIdx) / n);
            y.push(maxVal);
            pointIds.push(i * 10000 + maxIdx);
          } else {
            x.push(start + (span * maxIdx) / n);
            y.push(maxVal);
            pointIds.push(i * 10000 + maxIdx);
            x.push(start + (span * minIdx) / n);
            y.push(minVal);
            pointIds.push(i * 10000 + minIdx);
          }
        }

        x.push(null);
        y.push(null);
        pointIds.push(-1);
      }

      return { x, y, pointIds, isDownsampled: true, renderedPoints: y.length };
    },

    buildLowerVariationTraces(channelIndex, mode = 'variation', viewRange = extent, lang = currentLang) {
      const l = normalizeLang(lang);
      const lowerMeta = getLowerModeMeta(mode, l);
      const blocks = blockMetrics[channelIndex];

      if (mode === 'sample_residual') {
        const [vStart, vEnd] = viewRange;
        const sx = [];
        const sy = [];
        const blockRefs = [];
        let visFrames = 0;
        for (let i = 0; i < windows.length; i++) {
          if (windows[i].end >= vStart && windows[i].start <= vEnd) visFrames++;
        }
        const step = visFrames > 45 ? 2 : 1;

        let currentFrame = -1;
        for (let k = 0; k < blocks.length; k++) {
          const b = blocks[k];
          const w = windows[b.frameIndex];
          if (w.end < vStart || w.start > vEnd) continue;
          if (currentFrame !== -1 && b.frameIndex !== currentFrame) {
            sx.push(null);
            sy.push(null);
            blockRefs.push(null);
          }
          currentFrame = b.frameIndex;
          const resArr = b.residualsMv;
          const ref = [
            b.frameNumber,
            b.startSampleNumber,
            b.endSampleNumber,
            b.startX,
            b.endX,
            b.quadP90Mv,
            b.outlierDiffMv
          ];
          for (let j = 0; j < resArr.length; j += step) {
            const sampleIdx = b.startSampleIndex + j;
            sx.push(w.start + (w.span * sampleIdx) / w.sampleCount);
            sy.push(resArr[j]);
            blockRefs.push(ref);
          }
        }
        return {
          mode,
          sx,
          lineY: sy,
          markerY: null,
          blockRefs,
          lineLabel: lowerMeta.lineLabel,
          markerLabel: lowerMeta.markerLabel,
          yAxisTitle: lowerMeta.traceYTitle
        };
      }

      const sx = [];
      const lineY = [];
      const markerY = [];
      const blockRefs = [];

      let currentFrame = -1;
      for (let k = 0; k < blocks.length; k++) {
        const b = blocks[k];
        if (currentFrame !== -1 && b.frameIndex !== currentFrame) {
          sx.push(null);
          lineY.push(null);
          markerY.push(null);
          blockRefs.push(null);
        }
        currentFrame = b.frameIndex;
        sx.push(b.centerX);

        if (mode === 'outlier') {
          lineY.push(b.outlierDiffMv);
          markerY.push(b.maxMidJumpMv);
        } else if (mode === 'pair_spread') {
          lineY.push(b.maxPairSpreadMv);
          markerY.push(b.maxMidJumpMv);
        } else if (mode === 'velocity') {
          lineY.push(b.slopeVPerSec);
          markerY.push(null);
        } else {
          lineY.push(b.p90Mv);
          markerY.push(b.ppMv);
        }

        blockRefs.push([
          b.frameNumber,
          b.startSampleNumber,
          b.endSampleNumber,
          b.startX,
          b.endX,
          b.quadP90Mv,
          b.outlierDiffMv
        ]);
      }

      if (mode === 'outlier' || mode === 'pair_spread') {
        return {
          mode,
          sx,
          lineY,
          markerY,
          blockRefs,
          p90: lineY,
          pp: markerY,
          lineLabel: lowerMeta.lineLabel,
          markerLabel: lowerMeta.markerLabel,
          yAxisTitle: lowerMeta.traceYTitle
        };
      }
      if (mode === 'velocity') {
        return {
          mode,
          sx,
          lineY,
          markerY: null,
          blockRefs,
          p90: lineY,
          pp: lineY,
          lineLabel: lowerMeta.lineLabel,
          markerLabel: null,
          yAxisTitle: lowerMeta.traceYTitle
        };
      }

      return {
        mode: 'variation',
        sx,
        lineY,
        markerY,
        blockRefs,
        p90: lineY,
        pp: markerY,
        lineLabel: lowerMeta.lineLabel,
        markerLabel: lowerMeta.markerLabel,
        yAxisTitle: lowerMeta.traceYTitle
      };
    },

    buildDerivedTrendTrace(channelIndex) {
      const x = [];
      const y = [];
      const blocks = blockMetrics[channelIndex];

      let currentFrame = -1;
      for (let k = 0; k < blocks.length; k++) {
        const b = blocks[k];
        if (currentFrame !== -1 && b.frameIndex !== currentFrame) {
          x.push(null);
          y.push(null);
        }
        currentFrame = b.frameIndex;
        const center = (b.sampleCount - 1) / 2;
        const yStart = b.meanV + b.slopeVPerSample * (0 - center);
        const yEnd = b.meanV + b.slopeVPerSample * (b.sampleCount - 1 - center);
        x.push(b.startX, b.endX, null);
        y.push(yStart, yEnd, null);
      }

      return { x, y, isDerived: true };
    }
  };
}
