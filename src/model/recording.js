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
import { computeEquivalentPosition, estimateStrokePosition } from './profiles.js';
import { normalizeLang, getLowerModeMeta } from '../i18n/translations.js';

export { computeEquivalentPosition, estimateStrokePosition };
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
        productModel: '',
        serialNumber: '',
        strokeMm: null,
        vMinV: null,
        vMaxV: null,
        fullScaleV: null,
        strokeReversed: false,
        toleranceMv: null,
        toleranceMvCh1: null,
        toleranceMvCh2: null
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
     * Update product parameters (strokeMm, fullScaleV, toleranceMv) and rescan candidates.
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
      const legacyTol =
        newConfig && Number.isFinite(Number(newConfig.toleranceMv)) && Number(newConfig.toleranceMv) > 0
          ? Number(newConfig.toleranceMv)
          : null;
      const parseChanTol = (rawVal) =>
        rawVal !== '' && rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal)) && Number(rawVal) > 0
          ? Number(rawVal)
          : null;
      const hasCh1Key = Boolean(newConfig && Object.prototype.hasOwnProperty.call(newConfig, 'toleranceMvCh1'));
      const hasCh2Key = Boolean(newConfig && Object.prototype.hasOwnProperty.call(newConfig, 'toleranceMvCh2'));
      const toleranceMvCh1 = hasCh1Key ? parseChanTol(newConfig.toleranceMvCh1) : legacyTol;
      const toleranceMvCh2 = hasCh2Key ? parseChanTol(newConfig.toleranceMvCh2) : legacyTol;
      productConfig = {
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
        toleranceMv: legacyTol,
        toleranceMvCh1,
        toleranceMvCh2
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
      const prov = candidateScan ? candidateScan.provisionalRange : null;
      let effCfg = productConfig;
      if ((!effCfg.fullScaleV && !(effCfg.vMaxV > effCfg.vMinV)) && prov && prov.usable && prov.vSpanV > 0) {
        effCfg = { ...effCfg, vMinV: prov.vMinV, vMaxV: prov.vMaxV, fullScaleV: prov.vSpanV };
      }
      const chTol =
        channelIndex === 0
          ? effCfg.toleranceMvCh1 ?? effCfg.toleranceMv
          : channelIndex === 1
            ? effCfg.toleranceMvCh2 ?? effCfg.toleranceMv
            : effCfg.toleranceMv;
      if (chTol !== effCfg.toleranceMv) {
        effCfg = { ...effCfg, toleranceMv: chTol };
      }
      return computeEquivalentPosition(deltaMv, effCfg, role, lang);
    },

    computeWiperPosition(voltageV, lang = currentLang) {
      const prov = candidateScan ? candidateScan.provisionalRange : null;
      return estimateStrokePosition(voltageV, productConfig, prov, lang);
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
      const other = 1 - channelIndex;
      const next = role || null;
      if (next === 'pulse') {
        userRoleOverrides[0] = 'pulse';
        userRoleOverrides[1] = 'pulse';
      } else {
        const otherOverride = userRoleOverrides[other];
        const autoThisIsPulse = Boolean(roleSuggestion && roleSuggestion.roles[channelIndex] === 'pulse');
        if (next === null && autoThisIsPulse && otherOverride && otherOverride !== 'pulse') {
          userRoleOverrides[channelIndex] = 'unknown';
        } else {
          userRoleOverrides[channelIndex] = next;
          const newThisEff =
            userRoleOverrides[channelIndex] || (roleSuggestion && roleSuggestion.roles[channelIndex]);
          const otherEff =
            userRoleOverrides[other] || (roleSuggestion && roleSuggestion.roles[other]);
          if (newThisEff !== 'pulse' && otherEff === 'pulse') {
            userRoleOverrides[other] =
              roleSuggestion && roleSuggestion.roles[other] === 'pulse' ? 'unknown' : null;
          } else if (newThisEff === 'pulse' && otherEff !== 'pulse') {
            userRoleOverrides[other] =
              roleSuggestion && roleSuggestion.roles[other] === 'pulse' ? null : 'pulse';
          }
        }
      }
      runCandidateScan();
    },

    setChannelRoles(role0, role1) {
      const r0 = role0 || null;
      const r1 = role1 || null;
      if (r0 === 'pulse' || r1 === 'pulse') {
        userRoleOverrides[0] = 'pulse';
        userRoleOverrides[1] = 'pulse';
      } else if (!r0 && !r1) {
        userRoleOverrides[0] = null;
        userRoleOverrides[1] = null;
      } else {
        userRoleOverrides[0] = r0 || (roleSuggestion && roleSuggestion.roles[0] === 'pulse' ? 'unknown' : null);
        userRoleOverrides[1] = r1 || (roleSuggestion && roleSuggestion.roles[1] === 'pulse' ? 'unknown' : null);
      }
      runCandidateScan();
      return [
        userRoleOverrides[0] || roleSuggestion.roles[0],
        userRoleOverrides[1] || roleSuggestion.roles[1]
      ];
    },

    // ContextRail: TASK-0017
    // Invariant: Switching global signal mode couples both channels cleanly to Encoder (`pulse/pulse`) or Analog without locking axes.
    setSignalMode(mode) {
      if (mode === 'pulse') {
        userRoleOverrides[0] = 'pulse';
        userRoleOverrides[1] = 'pulse';
      } else {
        const autoIsPulse =
          roleSuggestion &&
          (roleSuggestion.roles[0] === 'pulse' || roleSuggestion.roles[1] === 'pulse');
        userRoleOverrides[0] = autoIsPulse ? 'unknown' : null;
        userRoleOverrides[1] = autoIsPulse ? 'unknown' : null;
      }
      runCandidateScan();
      return [
        userRoleOverrides[0] || roleSuggestion.roles[0],
        userRoleOverrides[1] || roleSuggestion.roles[1]
      ];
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

      const tol0 = candidateScan?.channelBaselines?.[0]?.toleranceMv ?? null;
      const tol1 = candidateScan?.channelBaselines?.[1]?.toleranceMv ?? null;
      const thr0 = tol0 > 0 ? tol0 : (candidateScan?.channelBaselines?.[0]?.autoThresholdMv || 100);
      const thr1 = tol1 > 0 ? tol1 : (candidateScan?.channelBaselines?.[1]?.autoThresholdMv || 100);
      const frameFindings = (candidateScan?.findings || []).filter(f => {
        if (!f || f.isSustainedSummary || f.frameIndex !== frameIndex) return false;
        if (!Number.isFinite(f.startSampleIndex) || !Number.isFinite(f.endSampleIndex)) return false;
        const tolC = f.channelIndex === 0 ? tol0 : tol1;
        return !(tolC > 0 && f.exceedsTolerance === false);
      });
      const rows = [];
      for (let s = sStart; s <= sEnd; s++) {
        const p0 = this.inspectPoint(0, frameIndex, s);
        const p1 = this.inspectPoint(1, frameIndex, s);
        const fMatch0 = frameFindings.filter(f => f.channelIndex === 0 && s >= f.startSampleIndex && s <= f.endSampleIndex);
        const fMatch1 = frameFindings.filter(f => f.channelIndex === 1 && s >= f.startSampleIndex && s <= f.endSampleIndex);
        const isNotableRes0 =
          fMatch0.length > 0 &&
          (fMatch0.some(f => f.peakSampleNumber === s + 1) ||
            (p0.localResidualMv !== null && Math.abs(p0.localResidualMv) >= thr0 * 0.45) ||
            (p0.pairSpreadMv !== null && p0.pairSpreadMv >= thr0 * 0.75));
        const isNotableRes1 =
          fMatch1.length > 0 &&
          (fMatch1.some(f => f.peakSampleNumber === s + 1) ||
            (p1.localResidualMv !== null && Math.abs(p1.localResidualMv) >= thr1 * 0.45) ||
            (p1.pairSpreadMv !== null && p1.pairSpreadMv >= thr1 * 0.75));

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
          isNotable: isNotableRes0 || isNotableRes1
        });
      }
      return rows;
    },

    // ContextRail: TASK-0009
    // Invariant: Tab 3 notable blocks and frame skipping align strictly with active CH1/CH2 tolerance or Auto scan findings.
    getNotableFindingBlocks() {
      const tol0 = candidateScan?.channelBaselines?.[0]?.toleranceMv ?? null;
      const tol1 = candidateScan?.channelBaselines?.[1]?.toleranceMv ?? null;
      const eligible = (candidateScan?.findings || []).filter(f => {
        if (!f || f.isSustainedSummary || !Number.isFinite(f.frameIndex) || !Number.isFinite(f.startSampleIndex)) return false;
        const tolC = f.channelIndex === 0 ? tol0 : tol1;
        return !(tolC > 0 && f.exceedsTolerance === false);
      });
      const bs = Math.max(1, blockSize);
      const byBlockKey = new Map();
      for (const f of eligible) {
        const fi = f.frameIndex;
        const frameArr = values[0]?.[fi];
        if (!frameArr || !frameArr.length) continue;
        const fStart = Math.max(0, Math.min(frameArr.length - 1, f.startSampleIndex));
        const fEnd = Math.max(fStart, Math.min(frameArr.length - 1, Number.isFinite(f.endSampleIndex) ? f.endSampleIndex : fStart));
        const bStartIdx = Math.floor(fStart / bs) * bs;
        const bEndIdx = Math.floor(fEnd / bs) * bs;
        for (let bStart = bStartIdx; bStart <= bEndIdx; bStart += bs) {
          const key = `${fi}:${bStart}`;
          let entry = byBlockKey.get(key);
          if (!entry) {
            entry = { frameIndex: fi, startSampleIndex: bStart, peakSampleNumber: null, maxScore: -1 };
            byBlockKey.set(key, entry);
          }
          const score = f.measuredDeviationMv || 0;
          if (f.peakSampleNumber && f.peakSampleNumber >= bStart + 1 && f.peakSampleNumber <= bStart + bs && score >= entry.maxScore) {
            entry.peakSampleNumber = f.peakSampleNumber;
            entry.maxScore = score;
          }
        }
      }
      const list = Array.from(byBlockKey.values()).sort(
        (a, b) => a.frameIndex - b.frameIndex || a.startSampleIndex - b.startSampleIndex
      );
      const out = [];
      for (const item of list) {
        const rows = this.getSampleNeighborhood(item.frameIndex, item.startSampleIndex, bs);
        const notableRows = rows.filter(r => r.isNotable);
        if (!notableRows.length) continue;
        let peakNum = item.peakSampleNumber;
        if (!peakNum || !notableRows.some(r => r.sampleNumber === peakNum)) {
          let best = notableRows[0];
          let bestAbs = Math.max(Math.abs(best.ch1ResMv || 0), Math.abs(best.ch2ResMv || 0));
          for (const r of notableRows) {
            const a = Math.max(Math.abs(r.ch1ResMv || 0), Math.abs(r.ch2ResMv || 0));
            if (a > bestAbs) {
              bestAbs = a;
              best = r;
            }
          }
          peakNum = best.sampleNumber;
        }
        out.push({
          frameIndex: item.frameIndex,
          startSampleIndex: item.startSampleIndex,
          count: bs,
          peakSampleNumber: peakNum,
          notableCount: notableRows.length
        });
      }
      return out;
    },

    getNotableFrameIndices() {
      const blocks = this.getNotableFindingBlocks();
      const seen = new Set();
      const out = [];
      for (const b of blocks) {
        if (!seen.has(b.frameIndex)) {
          seen.add(b.frameIndex);
          out.push(b.frameIndex);
        }
      }
      return out;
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
      const pulseBlocksAll =
        effRole === 'pulse' && candidateScan && candidateScan.pulseBlocks && candidateScan.pulseBlocks[channelIndex]
          ? candidateScan.pulseBlocks[channelIndex]
          : null;
      const visBlocks = (pulseBlocksAll || blockMetrics[channelIndex]).filter(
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
      if (visBlocks.length > 0 && pulseBlocksAll) {
        const p90Arr = Float64Array.from(visBlocks.map(b => b.p90Mv)).sort();
        const ppArr = Float64Array.from(visBlocks.map(b => b.ppMv)).sort();
        const mid = Math.floor(p90Arr.length / 2);
        const medianOfSorted = arr => (arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);
        medianBlockP90Mv = medianOfSorted(p90Arr);
        p95BlockP90Mv = quantileSorted(p90Arr, 0.95);
        maxBlockP90Mv = p90Arr[p90Arr.length - 1];
        medianBlockPpMv = medianOfSorted(ppArr);
        p95BlockPpMv = quantileSorted(ppArr, 0.95);
        maxBlockPpMv = ppArr[ppArr.length - 1];
        rawBlockP90MedianMv = medianBlockP90Mv;
        rawBlockP90P95Mv = p95BlockP90Mv;
        rawBlockPpMaxMv = maxBlockPpMv;
        detrendedBlockP90MedianMv = medianBlockP90Mv;
        detrendedBlockP90P95Mv = p95BlockP90Mv;
        detrendedBlockPpMaxMv = maxBlockPpMv;
      } else if (visBlocks.length > 0) {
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
      const isOutlier = mode === 'outlier';
      const activeMode = isOutlier ? 'outlier' : 'variation';
      const lowerMeta = getLowerModeMeta(activeMode, l);
      const effRole = userRoleOverrides[channelIndex] || (roleSuggestion && roleSuggestion.roles[channelIndex]) || 'unknown';
      const pulseBlocks =
        effRole === 'pulse' && candidateScan && candidateScan.pulseBlocks && candidateScan.pulseBlocks[channelIndex]
          ? candidateScan.pulseBlocks[channelIndex]
          : null;

      if (pulseBlocks) {
        const sx = [];
        const lineY = [];
        const markerY = [];
        const blockRefs = [];
        let currentFrame = -1;
        for (let k = 0; k < pulseBlocks.length; k++) {
          const b = pulseBlocks[k];
          if (currentFrame !== -1 && b.frameIndex !== currentFrame) {
            sx.push(null);
            lineY.push(null);
            markerY.push(null);
            blockRefs.push(null);
          }
          currentFrame = b.frameIndex;
          sx.push(b.centerX);
          lineY.push(b.p90Mv);
          markerY.push(b.ppMv);
          blockRefs.push([
            b.frameNumber,
            b.startSampleNumber,
            b.endSampleNumber,
            b.startX,
            b.endX,
            b.p90Mv,
            Math.max(0, b.ppMv - b.p90Mv)
          ]);
        }
        return {
          mode: activeMode,
          sx,
          lineY,
          markerY,
          blockRefs,
          p90: lineY,
          pp: markerY,
          lineLabel: l === 'en' ? 'Plateau ripple (P95)' : 'Plato dalgalanması (P95)',
          markerLabel: l === 'en' ? 'Plateau overshoot peak' : 'Plato taşma tepesi',
          yAxisTitle: l === 'en' ? 'Plateau ripple (mV)' : 'Plato dalgalanması (mV)'
        };
      }

      const blocks = blockMetrics[channelIndex];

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

        if (isOutlier) {
          lineY.push(b.outlierDiffMv);
          markerY.push(b.maxMidJumpMv);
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

      if (isOutlier) {
        return {
          mode: 'outlier',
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
