/**
 * Digital Square Wave / Pulse Encoder Analyzer (src/analysis/pulse.js)
 *
 * ContextRail: TASK-0013
 * Invariant: Square-wave / pulse encoder analysis evaluates logic plateaus, edges, missing pulses,
 * glitches, duty-cycle drift, plateau ringing, and optional A/B quadrature phase strictly inside
 * frame boundaries without treating legitimate 5 V / 24 V switching edges as analog spikes.
 */

import { quantileSorted } from './local-variation.js';
import {
  normalizeLang,
  getCategoryLabelText,
  getPriorityLabelText,
  getConfidenceLabelText
} from '../i18n/translations.js';

function pulseMedianOf(arr) {
  if (!arr || arr.length === 0) return 0;
  const s = Float64Array.from(arr).sort();
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function pulseGetFrameStepMv(recording, frameConversionParams, c, fi) {
  const p = frameConversionParams && frameConversionParams[c] && frameConversionParams[c][fi];
  if (p && Number.isFinite(p.step) && p.step > 0) return p.step;
  if (p && Number.isFinite(p.knownResolutionMv) && p.knownResolutionMv > 0) return p.knownResolutionMv;
  const f = recording && recording.frames && recording.frames[fi];
  const ch = f && f.ch && f.ch[c];
  if (ch && Number.isFinite(ch.scale) && ch.scale > 0) return ch.scale * 40;
  return null;
}

export function formatPulseFindingReason(meta, lang = 'tr') {
  if (!meta) return '';
  const isEn = normalizeLang(lang) === 'en';
  if (meta.kind === 'pulse_stuck_level') {
    return isEn
      ? `No pulse transitions detected in Frame ${meta.frameNumber} (stuck ${meta.levelLbl}, typical ~${meta.typicalPerFrame} pulses/frame).`
      : `Kare ${meta.frameNumber} içinde hiç darbe geçişi algılanmadı (${meta.levelLbl} seviyesinde takılı, normal ~${meta.typicalPerFrame} darbe/kare).`;
  }
  if (meta.kind === 'pulse_glitch') {
    return isEn
      ? `Narrow spurious pulse / edge bounce (${meta.width} sample${meta.width === 1 ? '' : 's'} vs typical half-width ~${meta.typicalHalf} samples).`
      : `Dar parazit darbesi / kenar sıçraması (${meta.width} örnek; normal yarı darbe ~${meta.typicalHalf} örnek).`;
  }
  if (meta.kind === 'pulse_missing') {
    return isEn
      ? `Extended pulse period ${meta.period} samples (${meta.ratio.toFixed(2)}× median ${meta.medPeriod} — ~${meta.missingEst} missing pulse${meta.missingEst > 1 ? 's' : ''}).`
      : `Uzamış darbe periyodu ${meta.period} örnek (medyan ${meta.medPeriod} örneğin ${meta.ratio.toFixed(2)}× katı — ~${meta.missingEst} kayıp darbe).`;
  }
  if (meta.kind === 'pulse_duty_drift') {
    return isEn
      ? `Duty cycle shifted to ${meta.dutyPct.toFixed(1)}% vs recording median ${meta.medianDutyPct.toFixed(1)}% (Δ=${meta.dutyDiff.toFixed(1)} pp).`
      : `Doluluk oranı (duty) %${meta.dutyPct.toFixed(1)} (medyan %${meta.medianDutyPct.toFixed(1)}, Δ=${meta.dutyDiff.toFixed(1)} puan sapma).`;
  }
  if (meta.kind === 'pulse_plateau_noise') {
    return isEn
      ? `Logic plateau overshoot / ringing ${meta.devMv.toFixed(0)} mV (threshold ${meta.threshMv.toFixed(0)} mV, excluding switching edges).`
      : `Mantık platosu çınlaması / taşma ${meta.devMv.toFixed(0)} mV (eşik ${meta.threshMv.toFixed(0)} mV; geçiş kenarları hariç).`;
  }
  if (meta.kind === 'pulse_quad_miss') {
    return isEn
      ? `Quadrature A/B mismatch: CH2 (B) missing rising transition inside CH1 (A) cycle #${meta.a0 + 1}–${meta.a1 + 1}.`
      : `Kuadratür A/B uyumsuzluğu: CH1 (A) #${meta.a0 + 1}–${meta.a1 + 1} periyodunda CH2 (B) yükselen kenarı eksik.`;
  }
  if (meta.kind === 'pulse_quad_slip') {
    return isEn
      ? `Quadrature A/B phase drift: measured ${meta.phaseDeg.toFixed(0)}° vs expected ~${meta.targetDeg}° (Δ=${meta.phaseErr.toFixed(0)}°).`
      : `Kuadratür A/B faz kayması: ölçülen ${meta.phaseDeg.toFixed(0)}° (beklenen ~${meta.targetDeg}°, Δ=${meta.phaseErr.toFixed(0)}°).`;
  }
  return '';
}

/**
 * Estimate global logic Low/High plateaus and detect whether a channel is a digital square wave / pulse stream.
 * Guarded tightly so sinusoidal/linear Position Output sweeps (high middle-band occupancy) and
 * narrow DC/Noise Monitor signals are never misclassified as pulse encoders.
 */
export function detectPulseWaveformCandidate(frames) {
  if (!frames || frames.length === 0) {
    return { isPulse: false, vLow: 0, vHigh: 0, amplitudeV: 0, railRatio: 0, edgeCount: 0 };
  }

  let total = 0;
  for (let i = 0; i < frames.length; i++) total += frames[i].length;
  if (total < 64) {
    return { isPulse: false, vLow: 0, vHigh: 0, amplitudeV: 0, railRatio: 0, edgeCount: 0 };
  }

  // Subsample evenly up to ~24,000 samples for fast O(n log n) distribution estimation
  const stride = Math.max(1, Math.floor(total / 24000));
  const sampled = [];
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i];
    for (let j = 0; j < a.length; j += stride) sampled.push(a[j]);
  }
  const sorted = Float64Array.from(sampled).sort();
  const vLow = quantileSorted(sorted, 0.05);
  const vHigh = quantileSorted(sorted, 0.95);
  const amplitudeV = vHigh - vLow;

  if (amplitudeV < 1.8) {
    return { isPulse: false, vLow, vHigh, amplitudeV, railRatio: 0, edgeCount: 0 };
  }

  const lowCeil = vLow + 0.20 * amplitudeV;
  const highFloor = vHigh - 0.20 * amplitudeV;
  let nearRail = 0;
  let inLow = 0;
  let inHigh = 0;
  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (v <= lowCeil) {
      nearRail++;
      inLow++;
    } else if (v >= highFloor) {
      nearRail++;
      inHigh++;
    }
  }
  const railRatio = nearRail / sorted.length;
  const bothRailsPopulated = inLow / sorted.length >= 0.08 && inHigh / sorted.length >= 0.08;

  // Count clean Schmitt-trigger hysteresis transitions inside frames
  const threshHigh = vLow + 0.65 * amplitudeV;
  const threshLow = vLow + 0.35 * amplitudeV;
  let edgeCount = 0;
  for (let fi = 0; fi < frames.length; fi++) {
    const a = frames[fi];
    if (!a || a.length < 4) continue;
    let state = a[0] >= (vLow + vHigh) * 0.5 ? 1 : 0;
    for (let k = 1; k < a.length; k++) {
      if (state === 0 && a[k] >= threshHigh) {
        state = 1;
        edgeCount++;
      } else if (state === 1 && a[k] <= threshLow) {
        state = 0;
        edgeCount++;
      }
    }
  }

  const isPulse = amplitudeV >= 1.8 && railRatio >= 0.72 && bothRailsPopulated && edgeCount >= 4;
  return { isPulse, vLow, vHigh, amplitudeV, railRatio, edgeCount };
}

function pulseExtractFrameEdges(vals, threshLow, threshHigh, midV) {
  const n = vals.length;
  const states = new Uint8Array(n);
  const edges = []; // { idx, dir: 1 (rise) | -1 (fall) }
  if (n === 0) return { states, edges };

  let state = vals[0] >= midV ? 1 : 0;
  states[0] = state;
  for (let k = 1; k < n; k++) {
    const v = vals[k];
    if (state === 0 && v >= threshHigh) {
      state = 1;
      edges.push({ idx: k, dir: 1 });
    } else if (state === 1 && v <= threshLow) {
      state = 0;
      edges.push({ idx: k, dir: -1 });
    }
    states[k] = state;
  }
  return { states, edges };
}

function pulseBuildFinding({
  id,
  category,
  channelIndex,
  frameIndex,
  startSampleIndex,
  endSampleIndex,
  peakSampleIndex,
  windowObj,
  frameValues,
  recording,
  stepMv,
  measuredDeviationMv,
  priorityTier,
  exceedsTolerance,
  _pulseMeta,
  flagFrameSet,
  lang
}) {
  const n = frameValues.length;
  const f = recording.frames[frameIndex];
  const s0 = Math.max(0, Math.min(n - 1, startSampleIndex));
  const s1 = Math.max(s0, Math.min(n - 1, endSampleIndex));
  const pk = Math.max(s0, Math.min(s1, peakSampleIndex));
  const startX = windowObj.start + (windowObj.span * s0) / n;
  const endX = windowObj.start + (windowObj.span * s1) / n;
  const peakX = windowObj.start + (windowObj.span * pk) / n;
  const peakY = frameValues[pk];
  const nearSetting = Boolean(flagFrameSet && flagFrameSet.has(frameIndex));
  const conf = getConfidenceLabelText('multi_scale', nearSetting, lang);
  const catLbl = getCategoryLabelText(category, null, lang);
  const score = Math.round((priorityTier === 'high' ? 88 : priorityTier === 'medium' ? 62 : 35) + Math.min(40, measuredDeviationMv / 25));

  return {
    id,
    sourceKind: 'finding',
    channelIndex,
    channelName: `CH${channelIndex + 1}`,
    channels: [`CH${channelIndex + 1}`],
    channelRole: 'pulse',
    category,
    categoryLabel: catLbl,
    triggerReasons: [catLbl],
    triggerCategoryCodes: [category],
    frameIndex,
    frameNumber: frameIndex + 1,
    startSampleIndex: s0,
    endSampleIndex: s1,
    startSampleNumber: s0 + 1,
    endSampleNumber: s1 + 1,
    peakSampleNumber: pk + 1,
    sampleCount: s1 - s0 + 1,
    startX,
    endX,
    centerX: (startX + endX) * 0.5,
    peakX,
    peakY,
    recTimeSec: recording.kind === 'REC' && f ? f.t : null,
    measuredDeviationMv,
    baselineMv: 0,
    baselineRatio: null,
    stepMv,
    lsbEquivalent: stepMv && stepMv > 0 ? measuredDeviationMv / stepMv : null,
    motionCode: 'pulse',
    motionLabel: lang === 'en' ? 'Digital Pulse Stream' : 'Dijital Kare Dalga / Darbe',
    _pulseMeta,
    suspicionReason: formatPulseFindingReason(_pulseMeta, lang),
    otherChannelBehavior: '',
    crossChannelNote: '',
    strokeRegionSummary: '',
    strokeRepeatCount: 0,
    coincidentChannels: false,
    nearSettingChange: nearSetting,
    score,
    priorityTier,
    priorityLabel: getPriorityLabelText(priorityTier, Boolean(exceedsTolerance), false, lang),
    exceedsTolerance: Boolean(exceedsTolerance),
    _confKind: 'multi_scale',
    confidence: conf.confidence,
    confidenceNote: conf.confidenceNote,
    isFaultVerdict: false,
    isPulseFinding: true
  };
}

/**
 * Analyze one channel assigned to the Square Wave / Pulse Encoder (`pulse`) role.
 */
export function analyzePulseChannel({
  recording,
  windows,
  channelValues,
  frameConversionParams,
  channelIndex,
  chTolMv = null,
  flagFrameSet = null,
  blockSize = 64,
  lang = 'tr'
}) {
  const l = normalizeLang(lang);
  const isEn = l === 'en';
  const frames = channelValues[channelIndex] || [];
  const levelProbe = detectPulseWaveformCandidate(frames);

  // Refine exact vLow/vHigh using P5/P95 across all samples (even if amplitude < 1.8 V when user manually forced pulse role)
  let total = 0;
  for (let i = 0; i < frames.length; i++) total += frames[i].length;
  const stride = Math.max(1, Math.floor(total / 24000));
  const sampled = [];
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i];
    for (let j = 0; j < a.length; j += stride) sampled.push(a[j]);
  }
  const sorted = Float64Array.from(sampled).sort();
  const vLow = sorted.length ? quantileSorted(sorted, 0.05) : 0;
  const vHigh = sorted.length ? quantileSorted(sorted, 0.95) : 0;
  const amplitudeV = Math.max(0, vHigh - vLow);
  const amplitudeMv = amplitudeV * 1000;
  const midV = (vLow + vHigh) * 0.5;
  const threshHigh = vLow + 0.65 * amplitudeV;
  const threshLow = vLow + 0.35 * amplitudeV;

  const perFrame = [];
  const allPeriods = [];
  const allHighWidths = [];
  const allLowWidths = [];
  const allDuties = [];
  const framePulseCounts = [];

  for (let fi = 0; fi < frames.length; fi++) {
    const vals = frames[fi];
    const { states, edges } = amplitudeV >= 0.8
      ? pulseExtractFrameEdges(vals, threshLow, threshHigh, midV)
      : { states: new Uint8Array(vals.length), edges: [] };

    const rises = [];
    const falls = [];
    for (let e = 0; e < edges.length; e++) {
      if (edges[e].dir === 1) rises.push(edges[e].idx);
      else falls.push(edges[e].idx);
    }

    const pulses = []; // { riseIdx, fallIdx, nextRiseIdx, period, highW, lowW, dutyPct }
    for (let i = 0; i < rises.length - 1; i++) {
      const r0 = rises[i];
      const r1 = rises[i + 1];
      const fallBetween = falls.find(fl => fl > r0 && fl < r1);
      if (fallBetween === undefined) continue;
      const period = r1 - r0;
      const highW = fallBetween - r0;
      const lowW = r1 - fallBetween;
      const dutyPct = period > 0 ? (highW / period) * 100 : 0;
      pulses.push({ riseIdx: r0, fallIdx: fallBetween, nextRiseIdx: r1, period, highW, lowW, dutyPct });
      allPeriods.push(period);
      allHighWidths.push(highW);
      allLowWidths.push(lowW);
      allDuties.push(dutyPct);
    }

    // Also collect individual half-pulse widths between consecutive opposite edges (catches glitches even outside full cycles)
    const segments = [];
    for (let e = 0; e < edges.length - 1; e++) {
      segments.push({
        startIdx: edges[e].idx,
        endIdx: edges[e + 1].idx,
        width: edges[e + 1].idx - edges[e].idx,
        level: edges[e].dir === 1 ? 1 : 0
      });
    }

    framePulseCounts.push(rises.length);
    perFrame.push({ fi, vals, states, edges, rises, falls, pulses, segments });
  }

  const medianPeriodSamples = allPeriods.length ? pulseMedianOf(allPeriods) : 0;
  const medianHighSamples = allHighWidths.length ? pulseMedianOf(allHighWidths) : 0;
  const medianLowSamples = allLowWidths.length ? pulseMedianOf(allLowWidths) : 0;
  const medianDutyPct = allDuties.length ? pulseMedianOf(allDuties) : 0;
  const medianPulsesPerFrame = framePulseCounts.length ? pulseMedianOf(framePulseCounts) : 0;

  // Nominal period in ms (using frame nominal span, explicitly marked nominal)
  const sampleSpanSec = windows[0] && frames[0] && frames[0].length > 0 ? windows[0].span / frames[0].length : 0;
  const medianPeriodMs = medianPeriodSamples * sampleSpanSec * 1000;

  // Compute edge guard radius so valid rising/falling transitions never trigger plateau noise
  const minHalf = Math.min(medianHighSamples || 20, medianLowSamples || 20);
  const edgeGuard = Math.max(2, Math.min(10, Math.round(minHalf * 0.12)));

  // Build plateau-only lower-plot block metrics (every 64 samples) + detect defects
  const findings = [];
  const plateauBlocks = [];
  let fSeq = 0;
  const nextId = tag => `pulse_${channelIndex}_${tag}_${++fSeq}`;

  const plateauMaxDevs = [];

  for (let fi = 0; fi < perFrame.length; fi++) {
    const pf = perFrame[fi];
    const vals = pf.vals;
    const n = vals.length;
    const w = windows[fi];
    const stepMv = pulseGetFrameStepMv(recording, frameConversionParams, channelIndex, fi);

    // Build edge-mask boolean array for plateau analysis
    const nearEdge = new Uint8Array(n);
    for (let e = 0; e < pf.edges.length; e++) {
      const idx = pf.edges[e].idx;
      const g0 = Math.max(0, idx - edgeGuard);
      const g1 = Math.min(n - 1, idx + edgeGuard);
      for (let k = g0; k <= g1; k++) nearEdge[k] = 1;
    }

    // Estimate exact per-frame high/low medians from interior plateau samples (robust against slight DC offset drift)
    const hiPts = [];
    const loPts = [];
    for (let k = 0; k < n; k++) {
      if (nearEdge[k]) continue;
      if (pf.states[k] === 1) hiPts.push(vals[k]);
      else loPts.push(vals[k]);
    }
    const frameHighV = hiPts.length >= 16 ? pulseMedianOf(hiPts) : vHigh;
    const frameLowV = loPts.length >= 16 ? pulseMedianOf(loPts) : vLow;

    // 1. Stuck / Dead Frame Detection
    if (amplitudeV >= 0.8 && medianPulsesPerFrame >= 3 && pf.edges.length === 0) {
      const levelLbl = vals[Math.floor(n / 2)] >= midV ? 'HIGH' : 'LOW';
      findings.push(
        pulseBuildFinding({
          id: nextId('stuck'),
          category: 'pulse_stuck_level',
          channelIndex,
          frameIndex: fi,
          startSampleIndex: 0,
          endSampleIndex: n - 1,
          peakSampleIndex: Math.floor(n / 2),
          windowObj: w,
          frameValues: vals,
          recording,
          stepMv,
          measuredDeviationMv: amplitudeMv,
          priorityTier: 'high',
          exceedsTolerance: Boolean(chTolMv && amplitudeMv >= chTolMv),
          _pulseMeta: {
            kind: 'pulse_stuck_level',
            frameNumber: fi + 1,
            levelLbl,
            typicalPerFrame: Math.round(medianPulsesPerFrame)
          },
          flagFrameSet,
          lang: l
        })
      );
    }

    // Track already-flagged sample spans inside this frame so a glitch/missing pulse isn't double-counted as duty drift
    const flaggedSpans = [];
    const overlapsFlagged = (a, b) => flaggedSpans.some(([s, e]) => a <= e && b >= s);

    // 2. Glitch / Spurious Narrow Sliver Detection
    const glitchMaxW = Math.max(2, Math.min(Math.floor(minHalf * 0.22), Math.max(3, Math.floor(medianPeriodSamples * 0.10))));
    if (amplitudeV >= 0.8 && medianPeriodSamples >= 12) {
      for (let si = 0; si < pf.segments.length; si++) {
        const seg = pf.segments[si];
        if (seg.width >= 1 && seg.width <= glitchMaxW) {
          flaggedSpans.push([seg.startIdx, seg.endIdx]);
          findings.push(
            pulseBuildFinding({
              id: nextId('glitch'),
              category: 'pulse_glitch',
              channelIndex,
              frameIndex: fi,
              startSampleIndex: Math.max(0, seg.startIdx - 2),
              endSampleIndex: Math.min(n - 1, seg.endIdx + 2),
              peakSampleIndex: Math.floor((seg.startIdx + seg.endIdx) * 0.5),
              windowObj: w,
              frameValues: vals,
              recording,
              stepMv,
              measuredDeviationMv: amplitudeMv,
              priorityTier: 'high',
              exceedsTolerance: Boolean(chTolMv && amplitudeMv >= chTolMv),
              _pulseMeta: {
                kind: 'pulse_glitch',
                width: seg.width,
                typicalHalf: Math.round(minHalf)
              },
              flagFrameSet,
              lang: l
            })
          );
        }
      }
    }

    // 3. Missing Pulse / Period Gap Detection
    if (amplitudeV >= 0.8 && allPeriods.length >= 3 && medianPeriodSamples >= 10) {
      const gapLimit = Math.max(medianPeriodSamples * 1.65, medianPeriodSamples + 8);
      for (let i = 0; i < pf.pulses.length; i++) {
        const p = pf.pulses[i];
        if (p.period >= gapLimit) {
          const ratio = p.period / medianPeriodSamples;
          const missingEst = Math.max(1, Math.round(ratio) - 1);
          flaggedSpans.push([p.riseIdx, p.nextRiseIdx]);
          findings.push(
            pulseBuildFinding({
              id: nextId('missing'),
              category: 'pulse_missing',
              channelIndex,
              frameIndex: fi,
              startSampleIndex: p.riseIdx,
              endSampleIndex: p.nextRiseIdx,
              peakSampleIndex: Math.floor((p.riseIdx + p.nextRiseIdx) * 0.5),
              windowObj: w,
              frameValues: vals,
              recording,
              stepMv,
              measuredDeviationMv: amplitudeMv,
              priorityTier: 'high',
              exceedsTolerance: Boolean(chTolMv && amplitudeMv >= chTolMv),
              _pulseMeta: {
                kind: 'pulse_missing',
                period: p.period,
                ratio,
                medPeriod: Math.round(medianPeriodSamples),
                missingEst
              },
              flagFrameSet,
              lang: l
            })
          );
        }
      }
    }

    // 4. Duty Cycle / Symmetry Drift Detection
    if (amplitudeV >= 0.8 && allDuties.length >= 3 && medianPeriodSamples >= 12) {
      for (let i = 0; i < pf.pulses.length; i++) {
        const p = pf.pulses[i];
        if (overlapsFlagged(p.riseIdx, p.nextRiseIdx)) continue;
        const dutyDiff = Math.abs(p.dutyPct - medianDutyPct);
        if (dutyDiff >= 14.0) {
          flaggedSpans.push([p.riseIdx, p.nextRiseIdx]);
          findings.push(
            pulseBuildFinding({
              id: nextId('duty'),
              category: 'pulse_duty_drift',
              channelIndex,
              frameIndex: fi,
              startSampleIndex: p.riseIdx,
              endSampleIndex: p.nextRiseIdx,
              peakSampleIndex: p.fallIdx,
              windowObj: w,
              frameValues: vals,
              recording,
              stepMv,
              measuredDeviationMv: Math.round(dutyDiff * 10),
              priorityTier: dutyDiff >= 22 ? 'high' : 'medium',
              exceedsTolerance: false,
              _pulseMeta: {
                kind: 'pulse_duty_drift',
                dutyPct: p.dutyPct,
                medianDutyPct,
                dutyDiff
              },
              flagFrameSet,
              lang: l
            })
          );
        }
      }
    }

    // 5. Interior Plateau Ringing / Overshoot / Rail Sag (Strictly excludes valid transitions!)
    const adaptivePlateauLimitMv = Math.max(
      amplitudeMv * 0.14,
      stepMv ? stepMv * 3.0 : 120,
      180
    );
    const plateauThreshMv = chTolMv && chTolMv > 0 ? chTolMv : adaptivePlateauLimitMv;

    let runStart = -1;
    let runEnd = -1;
    let runPeakIdx = -1;
    let runMaxDevMv = 0;

    const flushPlateauRun = () => {
      if (runStart < 0) return;
      if (!overlapsFlagged(runStart, runEnd)) {
        findings.push(
          pulseBuildFinding({
            id: nextId('plateau'),
            category: 'pulse_plateau_noise',
            channelIndex,
            frameIndex: fi,
            startSampleIndex: runStart,
            endSampleIndex: runEnd,
            peakSampleIndex: runPeakIdx,
            windowObj: w,
            frameValues: vals,
            recording,
            stepMv,
            measuredDeviationMv: runMaxDevMv,
            priorityTier: runMaxDevMv >= plateauThreshMv * 1.4 ? 'high' : 'medium',
            exceedsTolerance: Boolean(chTolMv && runMaxDevMv >= chTolMv),
            _pulseMeta: {
              kind: 'pulse_plateau_noise',
              devMv: runMaxDevMv,
              threshMv: plateauThreshMv
            },
            flagFrameSet,
            lang: l
          })
        );
      }
      runStart = -1;
      runEnd = -1;
      runPeakIdx = -1;
      runMaxDevMv = 0;
    };

    const devArrMv = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      if (nearEdge[k]) {
        devArrMv[k] = 0;
        if (runStart >= 0 && k - runEnd > 6) flushPlateauRun();
        continue;
      }
      const refV = pf.states[k] === 1 ? frameHighV : frameLowV;
      const devMv = Math.abs(vals[k] - refV) * 1000;
      devArrMv[k] = devMv;
      if (devMv >= plateauThreshMv) {
        if (runStart < 0) {
          runStart = k;
          runEnd = k;
          runPeakIdx = k;
          runMaxDevMv = devMv;
        } else if (k - runEnd <= 16) {
          runEnd = k;
          if (devMv > runMaxDevMv) {
            runMaxDevMv = devMv;
            runPeakIdx = k;
          }
        } else {
          flushPlateauRun();
          runStart = k;
          runEnd = k;
          runPeakIdx = k;
          runMaxDevMv = devMv;
        }
      } else if (runStart >= 0 && k - runEnd > 16) {
        flushPlateauRun();
      }
    }
    flushPlateauRun();

    // Build clean 64-sample plateau-only block metrics for lower plot
    const bs = Math.max(8, blockSize);
    for (let b0 = 0; b0 < n; b0 += bs) {
      const b1 = Math.min(n, b0 + bs);
      const interiorDevs = [];
      let maxDev = 0;
      for (let k = b0; k < b1; k++) {
        if (nearEdge[k]) continue;
        const d = devArrMv[k];
        interiorDevs.push(d);
        if (d > maxDev) maxDev = d;
      }
      let p90PlateauMv = 0;
      if (interiorDevs.length > 0) {
        const sd = Float64Array.from(interiorDevs).sort();
        p90PlateauMv = quantileSorted(sd, 0.95);
      }
      plateauMaxDevs.push(maxDev);
      const startX = w.start + (w.span * b0) / n;
      const endX = w.start + (w.span * (b1 - 1)) / n;
      plateauBlocks.push({
        frameIndex: fi,
        frameNumber: fi + 1,
        startSampleNumber: b0 + 1,
        endSampleNumber: b1,
        startX,
        endX,
        centerX: (startX + endX) * 0.5,
        p90Mv: p90PlateauMv,
        ppMv: maxDev
      });
    }
  }

  const totalPulses = framePulseCounts.reduce((a, b) => a + b, 0);
  const plateauP90MedMv = plateauBlocks.length ? pulseMedianOf(plateauBlocks.map(b => b.p90Mv)) : 0;
  const plateauP90P95Mv = plateauBlocks.length
    ? quantileSorted(Float64Array.from(plateauBlocks.map(b => b.p90Mv)).sort(), 0.95)
    : 0;
  const plateauMaxMv = plateauMaxDevs.length ? Math.max(...plateauMaxDevs) : 0;

  return {
    channelIndex,
    perFrame,
    findings,
    plateauBlocks,
    summary: {
      isPulse: true,
      autoDetected: levelProbe.isPulse,
      vLow,
      vHigh,
      amplitudeV,
      totalPulses,
      medianPulsesPerFrame,
      medianPeriodSamples,
      medianPeriodMs,
      medianDutyPct,
      plateauP90MedMv,
      plateauP90P95Mv,
      plateauMaxMv,
      quadrature: null
    }
  };
}

function pulseCircularDegDiff(a, b) {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return Math.abs(d);
}

/**
 * Dual-channel Quadrature A/B 90-degree phase & missing-transition check when BOTH channels are `pulse`.
 */
export function analyzeQuadratureAB({ recording, windows, pulseResults, flagFrameSet = null, lang = 'tr' }) {
  const r0 = pulseResults && pulseResults[0];
  const r1 = pulseResults && pulseResults[1];
  if (!r0 || !r1) return { active: false, findings: [] };

  const count0 = r0.summary.totalPulses;
  const count1 = r1.summary.totalPulses;
  if (count0 < 4 || count1 < 4) return { active: false, findings: [] };
  const ratio = Math.max(count0, count1) / Math.max(1, Math.min(count0, count1));
  if (ratio > 2.5) return { active: false, findings: [] };

  const l = normalizeLang(lang);
  const isEn = l === 'en';
  const allPhases = [];
  const cycleRecords = [];

  for (let fi = 0; fi < r0.perFrame.length; fi++) {
    const f0 = r0.perFrame[fi];
    const f1 = r1.perFrame[fi];
    if (!f0 || !f1) continue;
    // Skip dead/stuck frames already reported by pulse_stuck_level to prevent redundant per-cycle spam
    if (f0.edges.length === 0 || f1.edges.length === 0) continue;
    for (let i = 0; i < f0.rises.length - 1; i++) {
      const a0 = f0.rises[i];
      const a1 = f0.rises[i + 1];
      const period = a1 - a0;
      if (period < 6) continue;
      // Ignore cycles already distorted by a missing pulse or narrow glitch on A
      if (
        r0.summary.medianPeriodSamples > 0 &&
        (period > r0.summary.medianPeriodSamples * 1.55 || period < r0.summary.medianPeriodSamples * 0.65)
      ) {
        continue;
      }
      const bMatches = f1.rises.filter(b => b >= a0 && b < a1);
      if (bMatches.length === 1) {
        const phaseDeg = ((bMatches[0] - a0) / period) * 360;
        allPhases.push(phaseDeg);
        cycleRecords.push({ fi, a0, a1, bIdx: bMatches[0], phaseDeg, missingB: false });
      } else if (bMatches.length === 0) {
        cycleRecords.push({ fi, a0, a1, bIdx: null, phaseDeg: null, missingB: true });
      }
    }
  }

  if (allPhases.length < 3) return { active: false, findings: [] };

  // Compute circular median phase angle
  const medPhase = pulseMedianOf(allPhases);
  const dist90 = pulseCircularDegDiff(medPhase, 90);
  const dist270 = pulseCircularDegDiff(medPhase, 270);
  const isQuadrature = Math.min(dist90, dist270) <= 45;
  const targetDeg = dist90 <= dist270 ? 90 : 270;
  const dirLabel = isQuadrature
    ? targetDeg === 90
      ? (isEn ? 'A leads B (~90°)' : 'A önde (~90°)')
      : (isEn ? 'B leads A (~270°)' : 'B önde (~270°)')
    : (isEn ? `Phase ~${Math.round(medPhase)}°` : `Faz ~${Math.round(medPhase)}°`);

  const findings = [];
  let qSeq = 0;
  if (isQuadrature) {
    for (const cyc of cycleRecords) {
      const f1 = r1.perFrame[cyc.fi];
      const w = windows[cyc.fi];
      if (cyc.missingB) {
        findings.push({
          ...pulseBuildFinding({
            id: `pulse_quad_miss_${++qSeq}`,
            category: 'pulse_quadrature_phase',
            channelIndex: 1,
            frameIndex: cyc.fi,
            startSampleIndex: cyc.a0,
            endSampleIndex: cyc.a1,
            peakSampleIndex: Math.floor((cyc.a0 + cyc.a1) * 0.5),
            windowObj: w,
            frameValues: f1.vals,
            recording,
            stepMv: null,
            measuredDeviationMv: r1.summary.amplitudeV * 1000,
            priorityTier: 'high',
            exceedsTolerance: false,
            _pulseMeta: { kind: 'pulse_quad_miss', a0: cyc.a0, a1: cyc.a1 },
            flagFrameSet,
            lang: l
          }),
          channels: ['CH1', 'CH2'],
          coincidentChannels: true
        });
      } else {
        const phaseErr = pulseCircularDegDiff(cyc.phaseDeg, targetDeg);
        if (phaseErr > 35) {
          findings.push({
            ...pulseBuildFinding({
              id: `pulse_quad_slip_${++qSeq}`,
              category: 'pulse_quadrature_phase',
              channelIndex: 1,
              frameIndex: cyc.fi,
              startSampleIndex: cyc.a0,
              endSampleIndex: cyc.a1,
              peakSampleIndex: cyc.bIdx,
              windowObj: w,
              frameValues: f1.vals,
              recording,
              stepMv: null,
              measuredDeviationMv: Math.round(phaseErr * 10),
              priorityTier: phaseErr > 60 ? 'high' : 'medium',
              exceedsTolerance: false,
              _pulseMeta: { kind: 'pulse_quad_slip', phaseDeg: cyc.phaseDeg, targetDeg, phaseErr },
              flagFrameSet,
              lang: l
            }),
            channels: ['CH1', 'CH2'],
            coincidentChannels: true
          });
        }
      }
    }
  }

  const quadSummary = {
    active: true,
    isQuadrature,
    medianPhaseDeg: medPhase,
    targetDeg,
    dirLabel,
    anomalyCount: findings.length
  };
  r0.summary.quadrature = quadSummary;
  r1.summary.quadrature = quadSummary;

  return { ...quadSummary, findings };
}

// ContextRail: TASK-0018
// Invariant: A/B cursor pulse counting strictly counts hysteresis-validated intra-frame rising edges within [xA, xB] and flags multi-frame gaps honestly.
export function countPulseEdgesInRange(windows, frameLengths, pulseFrameRises, xA, xB) {
  if (!windows || !windows.length || !pulseFrameRises) {
    return { counts: [null, null], activeChannels: [], framesSpanned: 0, crossesFrameGap: false };
  }
  const minX = Math.min(xA, xB);
  const maxX = Math.max(xA, xB);
  const eps = 1e-12;
  const counts = [
    Array.isArray(pulseFrameRises[0]) ? 0 : null,
    Array.isArray(pulseFrameRises[1]) ? 0 : null
  ];
  let framesSpanned = 0;

  for (let fi = 0; fi < windows.length; fi++) {
    const w = windows[fi];
    if (!w) continue;
    if (maxX > minX ? (w.end <= minX + eps || w.start >= maxX - eps) : (w.end < minX - eps || w.start > maxX + eps)) {
      continue;
    }
    framesSpanned++;
    const n = frameLengths[fi] || 0;
    if (n <= 0) continue;
    for (let c = 0; c < 2; c++) {
      if (counts[c] === null) continue;
      const rises = pulseFrameRises[c][fi];
      if (!rises || !rises.length) continue;
      for (let i = 0; i < rises.length; i++) {
        const edgeX = w.start + (w.span * rises[i]) / n;
        if (edgeX >= minX - eps && edgeX <= maxX + eps) {
          counts[c]++;
        }
      }
    }
  }

  const activeChannels = [];
  if (counts[0] !== null) activeChannels.push(0);
  if (counts[1] !== null) activeChannels.push(1);

  return {
    counts,
    activeChannels,
    framesSpanned,
    crossesFrameGap: framesSpanned > 1
  };
}
