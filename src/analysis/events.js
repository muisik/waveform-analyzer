/**
 * Boundary Flags, Channel Role Suggestion, Slope Context &
 * Unified Background Signal Instability & Candidate Engine (Section 5, 6, 7)
 *
 * Principles:
 *   - Runs all 6 detection checks together in the background without forcing the user to pick an algorithm:
 *       1. Belirgin ani gerilim sıçraması (isolated_spike)
 *       2. Kontak kesintisi veya seviye kopması (sudden_dropout)
 *       3. Yerel sinyal kalınlığında belirgin artış (local_instability)
 *       4. Sürekli yüksek gerilim dalgalanması (sustained_high_ripple)
 *       5. Referans veya besleme kanalındaki kararsızlık (reference_variation)
 *       6. Ölçüm sınırına ulaşma (adc_saturation)
 *   - Does NOT unconditionally treat 1–2 LSB as healthy: evaluates absolute mV magnitude, oscilloscope
 *     V/div resolution (step_mV), and optional user-supplied product fluctuation tolerance together.
 *   - Does NOT present nominal time slope as real mechanical velocity.
 *   - Does NOT claim quadratic trend removal or pair analysis provides a guaranteed mechanical/electrical separation.
 *   - Does NOT present severity as a confirmed fault grade without product tolerances and field validation.
 */

import { quantileSorted } from './local-variation.js';
import { defaultCalParams } from '../calibration/voltage.js';

export const CHANNEL_ROLES = Object.freeze({
  UNKNOWN: 'unknown',
  REFERENCE: 'reference',
  WIPER: 'wiper'
});

export const CHANNEL_ROLE_LABELS = Object.freeze({
  unknown: 'Bilinmiyor / Belirsiz',
  reference: 'Besleme / Sabit Referans Adayı',
  wiper: 'Cetvel Çıkışı / Değişken Sinyal Adayı'
});

export const SENSITIVITY_PRESETS = Object.freeze({
  sensitive: {
    mode: 'sensitive',
    label: 'Hassas Tarama (Küçük sapmalar dahil)',
    outlierMinLsb: 2.3,
    outlierMinMv: 165,
    midJumpMinLsb: 1.15,
    pairSpreadMinLsb: 4.0,
    instabilityFactor: 1.32,
    instabilityMinLsb: 2.8,
    instabilityMinMv: 215,
    dropoutMinLsb: 4.0,
    dropoutMinMv: 240,
    refSwingMinLsb: 6.0,
    refSwingMinMv: 280,
    sustainedRippleMinMv: 120
  },
  balanced: {
    mode: 'balanced',
    label: 'Dengeli Tarama (Varsayılan)',
    outlierMinLsb: 2.6,
    outlierMinMv: 185,
    midJumpMinLsb: 1.4,
    pairSpreadMinLsb: 4.5,
    instabilityFactor: 1.42,
    instabilityMinLsb: 3.0,
    instabilityMinMv: 230,
    dropoutMinLsb: 5.0,
    dropoutMinMv: 300,
    refSwingMinLsb: 7.0,
    refSwingMinMv: 320,
    sustainedRippleMinMv: 150
  },
  strict: {
    mode: 'strict',
    label: 'Yalnızca Belirgin Sapmalar (Yüksek eşik)',
    outlierMinLsb: 3.8,
    outlierMinMv: 260,
    midJumpMinLsb: 2.5,
    pairSpreadMinLsb: 7.0,
    instabilityFactor: 2.0,
    instabilityMinLsb: 5.0,
    instabilityMinMv: 320,
    dropoutMinLsb: 7.0,
    dropoutMinMv: 460,
    refSwingMinLsb: 11.0,
    refSwingMinMv: 480,
    sustainedRippleMinMv: 240
  }
});

export const DEFAULT_SCANNER_OPTIONS = Object.freeze({
  ...SENSITIVITY_PRESETS.sensitive,
  spikeMinMv: 165,
  spikeMinLsb: 2.3,
  topBlocksCount: 10
});

function medianOfArray(arr) {
  if (!arr || !arr.length) return 0;
  const sorted = Float64Array.from(arr).sort();
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Detect frame boundary flags: V/div scale changes, offset changes, and timestamp gap candidates (FR-13).
 * Strictly separated from intra-frame measurement discontinuities.
 */
export function detectBoundaryFlags(recording, windows, channelValues = null) {
  const flags = [];
  if (!recording || recording.frames.length < 2) return flags;

  for (let i = 1; i < recording.frames.length; i++) {
    const prev = recording.frames[i - 1];
    const curr = recording.frames[i];
    const dt = curr.t - prev.t;
    const notes = [];
    const types = [];

    for (let c = 0; c < 2; c++) {
      const a = prev.ch[c];
      const b = curr.ch[c];
      if (a.scale !== b.scale || a.offset !== b.offset) {
        let medInfo = '';
        if (channelValues && channelValues[c] && channelValues[c][i - 1] && channelValues[c][i]) {
          const medPrev = medianOfArray(channelValues[c][i - 1]);
          const medCurr = medianOfArray(channelValues[c][i]);
          medInfo = ` (medyan ${medPrev.toFixed(2)} V → ${medCurr.toFixed(2)} V)`;
        }
        notes.push(
          `CH${c + 1} ayar değişimi: ${a.scale} → ${b.scale} V/div, ofset ${a.offset} → ${b.offset}${medInfo}`
        );
        types.push('scale_or_offset_change');
      }
    }

    if (dt > prev.span * 1.1) {
      notes.push(
        `Zaman damgası aralığı ${dt.toFixed(3)} s (nominal pencere ${prev.span.toFixed(3)} s; edinim boşluğu olduğu doğrulanmadı)`
      );
      types.push('timestamp_gap_candidate');
    }

    if (notes.length > 0) {
      flags.push({
        i,
        fromFrameNumber: i,
        toFrameNumber: i + 1,
        transitionLabel: `${i} → ${i + 1}`,
        t: curr.t,
        prevT: prev.t,
        dt,
        x: windows[i].start,
        types,
        notes
      });
    }
  }

  return flags;
}

/**
 * Automatically suggest channel roles from observed signal behavior (Section 7).
 */
export function suggestChannelRoles(recording, channelValues, blockMetrics) {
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
    return {
      roles: [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN],
      reasons: [
        'Tek kare / kısa kayıt — otomatik rol önerisi için uzun dönem veri yetersiz.',
        'Tek kare / kısa kayıt — otomatik rol önerisi için uzun dönem veri yetersiz.'
      ],
      stats
    };
  }

  const isMoving0 = stats[0].spanV >= 2.0 && stats[0].p90SpanV >= 1.0;
  const isMoving1 = stats[1].spanV >= 2.0 && stats[1].p90SpanV >= 1.0;

  if ((isMoving0 && isMoving1) || (!isMoving0 && !isMoving1)) {
    const msg =
      isMoving0 && isMoving1
        ? 'Her iki kanalda da geniş gerilim değişimi var; fiziksel bağlantı bilinmeden rol ayrımı yapılamaz.'
        : 'Her iki kanal da dar gerilim aralığında sabit; değişken cetvel çıkışı ayırt edilemedi.';
    return {
      roles: [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN],
      reasons: [msg, msg],
      stats
    };
  }

  if (!isMoving0 && isMoving1) {
    return {
      roles: [CHANNEL_ROLES.REFERENCE, CHANNEL_ROLES.WIPER],
      reasons: [
        `Dar gerilim bandı (${stats[0].minV.toFixed(2)}–${stats[0].maxV.toFixed(2)} V, medyan ${stats[0].medianV.toFixed(2)} V) · Besleme/referans adayı.`,
        `Geniş gerilim değişimi (${stats[1].minV.toFixed(2)}–${stats[1].maxV.toFixed(2)} V, Δ=${stats[1].spanV.toFixed(2)} V) · Cetvel çıkış sinyali adayı.`
      ],
      stats
    };
  }

  return {
    roles: [CHANNEL_ROLES.WIPER, CHANNEL_ROLES.REFERENCE],
    reasons: [
      `Geniş gerilim değişimi (${stats[0].minV.toFixed(2)}–${stats[0].maxV.toFixed(2)} V, Δ=${stats[0].spanV.toFixed(2)} V) · Cetvel çıkış sinyali adayı.`,
      `Dar gerilim bandı (${stats[1].minV.toFixed(2)}–${stats[1].maxV.toFixed(2)} V, medyan ${stats[1].medianV.toFixed(2)} V) · Besleme/referans adayı.`
    ],
    stats
  };
}

/**
 * Describe a block's nominal voltage slope state without claiming it is a real physical velocity.
 */
export function classifyBlockMotion(block) {
  const slope = block.slopeVPerSec;
  const curvatureDiff = block.p90Mv - block.quadP90Mv;
  if (curvatureDiff > 80 && curvatureDiff > block.quadP90Mv * 0.6) {
    return { code: 'turnaround', label: 'Eğim yön değişimi / eğrilik bölgesi' };
  }
  if (slope > 1.2) {
    return { code: 'forward_ramp', label: `Yükselen gerilim eğimi (+${slope.toFixed(1)} V/nom.s)` };
  }
  if (slope < -1.2) {
    return { code: 'reverse_ramp', label: `Alçalan gerilim eğimi (${slope.toFixed(1)} V/nom.s)` };
  }
  return { code: 'static', label: 'Sabit / düşük eğimli bölge' };
}

/**
 * Non-verdict candidate prominence tier (never presented as confirmed fault severity).
 */
function classifyCandidateProminence(lsbRatio, baselineRatio) {
  if (lsbRatio >= 4.5 || baselineRatio >= 2.1) {
    return { severity: 'high', severityLabel: 'Belirgin Aday', badgeClass: 'badge-danger' };
  }
  if (lsbRatio >= 3.0 || baselineRatio >= 1.5) {
    return { severity: 'medium', severityLabel: 'Orta Aday', badgeClass: 'badge-warn' };
  }
  return { severity: 'low', severityLabel: 'İnceleme Adayı', badgeClass: 'badge-status' };
}

/**
 * Describe the OTHER channel's simultaneous behavior in the same window.
 */
function describeOtherChannelBehavior(otherBlock, otherChanIndex) {
  if (!otherBlock) return 'Diğer kanal bilgisi yok';
  const chName = `CH${otherChanIndex + 1}`;
  const motion = classifyBlockMotion(otherBlock);
  if (Math.abs(otherBlock.slopeVPerSec) >= 6.0) {
    return `${chName} aynı pencerede dik eğimli değişim gösteriyor (${otherBlock.slopeVPerSec >= 0 ? '+' : ''}${otherBlock.slopeVPerSec.toFixed(1)} V/nom.s, ort. ${otherBlock.meanV.toFixed(2)} V, min–max ${otherBlock.ppMv.toFixed(0)} mV)`;
  }
  if (Math.abs(otherBlock.slopeVPerSec) >= 1.2) {
    return `${chName} aynı pencerede değişiyor: ${motion.label} (ort. ${otherBlock.meanV.toFixed(2)} V, min–max ${otherBlock.ppMv.toFixed(0)} mV)`;
  }
  return `${chName} aynı pencerede sabit (${otherBlock.meanV.toFixed(2)} V, yerel min–max ${otherBlock.ppMv.toFixed(0)} mV)`;
}

/**
 * Unified Background Signal Instability & Candidate Engine.
 * Evaluates:
 *   1. Belirgin ani gerilim sıçraması (isolated_spike)
 *   2. Kontak kesintisi veya seviye kopması (sudden_dropout)
 *   3. Yerel sinyal kalınlığında belirgin artış (local_instability)
 *   4. Sürekli yüksek gerilim dalgalanması (sustained_high_ripple)
 *   5. Referans veya besleme kanalındaki kararsızlık (reference_variation)
 *   6. Ölçüm sınırına ulaşma (adc_saturation)
 */
export function scanInspectionCandidates(
  recording,
  channelValues,
  blockMetrics,
  flags,
  effectiveRoles,
  windows,
  userOptions = {},
  productConfig = null
) {
  const modeKey = userOptions.mode && SENSITIVITY_PRESETS[userOptions.mode] ? userOptions.mode : 'sensitive';
  const preset = SENSITIVITY_PRESETS[modeKey];
  const opts = { ...DEFAULT_SCANNER_OPTIONS, ...preset, ...userOptions };

  if (userOptions.spikeMinMv !== undefined && userOptions.outlierMinMv === undefined) {
    opts.outlierMinMv = userOptions.spikeMinMv;
  }

  // If user configured a product fluctuation tolerance (mV), respect it in candidate thresholds
  const prodTolMv =
    productConfig && Number.isFinite(productConfig.toleranceMv) && productConfig.toleranceMv > 0
      ? productConfig.toleranceMv
      : null;

  const flagFrameSet = new Set();
  for (const f of flags || []) {
    flagFrameSet.add(f.i);
    flagFrameSet.add(f.i - 1);
  }

  const channelBaselines = [0, 1].map(c => {
    const blocks = blockMetrics[c] || [];
    const p90List = blocks.map(b => b.p90Mv);
    const quadP90List = blocks.map(b => b.quadP90Mv);
    const ppList = blocks.map(b => b.ppMv);
    const pairSpreadList = blocks.map(b => b.maxPairSpreadMv);

    const medianP90Mv = medianOfArray(p90List);
    const medianQuadP90Mv = medianOfArray(quadP90List);
    const medianPpMv = medianOfArray(ppList);
    const medianPairSpreadMv = medianOfArray(pairSpreadList);

    let stepMv = 40;
    if (recording.kind === 'REC' && recording.frames.length > 0) {
      const steps = recording.frames.map(f => defaultCalParams(f.ch[c].scale, f.ch[c].offset).stepMv);
      stepMv = medianOfArray(steps);
    }

    // Count how many blocks exceed sustained ripple threshold or product tolerance
    const sustainedLimitMv = prodTolMv || opts.sustainedRippleMinMv || 120;
    const highRippleBlockCount = blocks.filter(b => b.ppMv >= sustainedLimitMv).length;
    const highRippleRatio = blocks.length > 0 ? highRippleBlockCount / blocks.length : 0;

    return {
      channelIndex: c,
      medianP90Mv,
      medianQuadP90Mv,
      medianPpMv,
      medianPairSpreadMv,
      typicalStepMv: stepMv,
      sustainedLimitMv,
      highRippleBlockCount,
      highRippleRatio
    };
  });

  const rawCandidates = [];

  for (let c = 0; c < 2; c++) {
    const otherC = 1 - c;
    const role = (effectiveRoles && effectiveRoles[c]) || CHANNEL_ROLES.UNKNOWN;
    const base = channelBaselines[c];
    const blocks = blockMetrics[c] || [];
    const otherBlocks = blockMetrics[otherC] || [];

    // Check 0: Sustained High Voltage Fluctuation across the recording (Section 5:
    // "Sinyalin doğal olarak kalın olması tek başına arıza değildir. Ancak sürekli kalın olması da sağlıklı olduğunu göstermez.
    // 1–2 LSB değişimini koşulsuz olarak normal kabul etme.")
    if (blocks.length > 0) {
      const sustainedTriggerMv = prodTolMv || opts.sustainedRippleMinMv || 120;
      if (base.medianPpMv >= sustainedTriggerMv || (prodTolMv && base.medianP90Mv >= prodTolMv)) {
        // Pick a representative static/typical block near the 75th percentile of ppMv
        // so it reflects the sustained ripple level rather than colliding with an isolated spike block
        const staticBlocks = blocks.filter(b => Math.abs(b.slopeVPerSec) < 1.2);
        const pool = staticBlocks.length > 0 ? staticBlocks : blocks;
        const sortedPool = pool.slice().sort((a, b) => a.ppMv - b.ppMv);
        const repBlock = sortedPool[Math.floor((sortedPool.length - 1) * 0.75)] || pool[0];
        const repOther = otherBlocks[blocks.indexOf(repBlock)] || null;
        const f = recording.frames[repBlock.frameIndex];
        const w = windows[repBlock.frameIndex];
        const vals = channelValues[c][repBlock.frameIndex];
        const stepMv = f.ch[c].scale ? f.ch[c].scale * 40 : base.typicalStepMv;
        const peakIdx = repBlock.maxAbsResSampleIndex;
        const peakX = w.start + (w.span * peakIdx) / vals.length;
        const peakY = vals[peakIdx];
        const medLsb = stepMv > 0 ? base.medianPpMv / stepMv : 0;
        const otherBehavior = describeOtherChannelBehavior(repOther, otherC);

        rawCandidates.push({
          id: `sustained-ch${c + 1}-f${repBlock.frameNumber}-b${repBlock.startSampleNumber}`,
          channelIndex: c,
          channelName: `CH${c + 1}`,
          frameIndex: repBlock.frameIndex,
          frameNumber: repBlock.frameNumber,
          startSampleNumber: repBlock.startSampleNumber,
          endSampleNumber: repBlock.endSampleNumber,
          peakSampleNumber: peakIdx + 1,
          startX: repBlock.startX,
          endX: repBlock.endX,
          peakX,
          peakY,
          lowerY: repBlock.ppMv,
          recTimeSec: recording.kind === 'REC' ? f.t : null,
          category: 'sustained_high_ripple',
          categoryLabel: 'Sürekli Yüksek Gerilim Dalgalanması',
          severity: prodTolMv && base.medianPpMv >= prodTolMv ? 'high' : 'medium',
          severityLabel: prodTolMv && base.medianPpMv >= prodTolMv ? 'Tolerans Üstü Aday' : 'Sürekli Dalgalanma Adayı',
          measuredDeviationMv: base.medianPpMv,
          lsbEquivalent: medLsb,
          stepMv,
          suspicionReason:
            `Kayıt genelinde medyan blok dalgalanması ${base.medianPpMv.toFixed(0)} mV (P5–P95: ${base.medianP90Mv.toFixed(0)} mV, ` +
            `blokların %${(base.highRippleRatio * 100).toFixed(0)}'inde ≥${sustainedTriggerMv} mV). ` +
            (stepMv >= 40
              ? `1–2 LSB (${stepMv}–${stepMv * 2} mV) osiloskop dikey ölçek çözünürlüğünden (${f.ch[c].scale || '?'} V/div) veya sürekli sinyal gürültüsünden kaynaklanabilir; tek başına sağlıklı kabul edilmemelidir.`
              : `Sürekli yüksek sinyal kalınlığı ürün toleransıyla birlikte değerlendirilmelidir.`),
          otherChannelBehavior: otherBehavior,
          metricText: `Genel medyan min–max: ${base.medianPpMv.toFixed(0)} mV (${medLsb.toFixed(1)} LSB) · Bu blokta: ${repBlock.ppMv.toFixed(0)} mV`,
          thresholdText: prodTolMv ? `Ürün toleransı ≥ ${prodTolMv} mV` : `Sürekli dalgalanma ≥ ${sustainedTriggerMv} mV`,
          crossChannelNote: otherBehavior,
          deltaMv: repBlock.ppMv,
          score: prodTolMv && base.medianPpMv >= prodTolMv ? 88 : 68,
          nearSettingChange: flagFrameSet.has(repBlock.frameIndex),
          confidenceNote:
            'Sinyalin kayıt boyunca sürekli kalın olması kaba V/div ölçeğinden, besleme gürültüsünden veya direnç yolu genel aşınmasından kaynaklanabilir.',
          isFaultVerdict: false
        });
      }
    }

    // 1. Frame-level check: ADC Measurement Limit / Saturation (raw code <= 1 or >= 254)
    for (let fi = 0; fi < recording.frames.length; fi++) {
      const f = recording.frames[fi];
      const w = windows[fi];
      const ch = f.ch[c];
      const vals = channelValues[c][fi];
      const stepMv = ch.scale ? ch.scale * 40 : base.typicalStepMv;
      const nearSettingChange = flagFrameSet.has(fi);

      if (ch.raw) {
        let clipCount = 0;
        let firstClipSample = -1;
        let lastClipSample = -1;
        for (let s = 0; s < ch.raw.length; s++) {
          const code = ch.raw[s];
          if (code <= 1 || code >= 254) {
            if (firstClipSample < 0) firstClipSample = s;
            lastClipSample = s;
            clipCount++;
          }
        }
        if (clipCount > 0) {
          const peakSampleIdx = firstClipSample;
          const peakX = w.start + (w.span * peakSampleIdx) / vals.length;
          const peakY = vals[peakSampleIdx];
          rawCandidates.push({
            id: `clip-ch${c + 1}-f${fi + 1}`,
            channelIndex: c,
            channelName: `CH${c + 1}`,
            frameIndex: fi,
            frameNumber: fi + 1,
            startSampleNumber: firstClipSample + 1,
            endSampleNumber: lastClipSample + 1,
            peakSampleNumber: peakSampleIdx + 1,
            startX: peakX,
            endX: w.start + (w.span * Math.max(firstClipSample + 1, lastClipSample)) / vals.length,
            peakX,
            peakY,
            lowerY: clipCount * stepMv,
            recTimeSec: recording.kind === 'REC' ? f.t : null,
            category: 'adc_saturation',
            categoryLabel: 'Ölçüm Sınırına Ulaşma (ADC Doyum)',
            severity: 'high',
            severityLabel: 'Belirgin Aday',
            measuredDeviationMv: clipCount * stepMv,
            lsbEquivalent: clipCount,
            stepMv,
            suspicionReason: `${clipCount} örnekte ham ADC kodu alt/üst ölçüm sınırına (0–1 veya 254–255) ulaştı.`,
            otherChannelBehavior: 'Aynı karede diğer kanal incelenmeli',
            metricText: `${clipCount} örnek uç ADC kodunda (≤1 veya ≥254)`,
            thresholdText: 'Ham kod ∈ [0..1] veya [254..255]',
            crossChannelNote: '',
            deltaMv: clipCount * stepMv,
            score: 95,
            nearSettingChange,
            confidenceNote:
              'Osiloskop dikey ölçeği/ofseti sinyale dar gelmiş veya sinyal besleme/toprak sınırına dayanmış olabilir.',
            isFaultVerdict: false
          });
        }
      }
    }

    // 2. Block-level multi-signal analysis
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      const otherB = otherBlocks[bi] || null;
      const fi = b.frameIndex;
      const f = recording.frames[fi];
      const w = windows[fi];
      const ch = f.ch[c];
      const vals = channelValues[c][fi];
      const stepMv = ch.scale ? ch.scale * 40 : base.typicalStepMv;
      const nearSettingChange = flagFrameSet.has(fi);
      const motion = classifyBlockMotion(b);
      const otherBehavior = describeOtherChannelBehavior(otherB, otherC);

      const outlierLsb = stepMv > 0 ? b.outlierDiffMv / stepMv : 0;
      const midJumpLsb = stepMv > 0 ? b.maxMidJumpMv / stepMv : 0;
      const pairSpreadLsb = stepMv > 0 ? b.maxPairSpreadMv / stepMv : 0;
      const quadRatio = base.medianQuadP90Mv > 0 ? b.quadP90Mv / base.medianQuadP90Mv : 1;
      const quadLsb = stepMv > 0 ? b.quadP90Mv / stepMv : 0;

      // 2A. Belirgin Ani Gerilim Sıçraması (Isolated Spike / Outlier)
      const effOutlierMinMv = prodTolMv ? Math.min(opts.outlierMinMv, prodTolMv) : opts.outlierMinMv;
      const isOutlierHit =
        (b.outlierDiffMv >= effOutlierMinMv && outlierLsb >= opts.outlierMinLsb) ||
        (midJumpLsb >= opts.midJumpMinLsb && b.maxMidJumpMv >= effOutlierMinMv * 0.75);

      if (isOutlierHit) {
        const peakSampleIdx =
          midJumpLsb >= opts.midJumpMinLsb ? b.maxMidJumpSampleIndex : b.maxAbsQuadResSampleIndex;
        const peakX = w.start + (w.span * peakSampleIdx) / vals.length;
        const peakY = vals[peakSampleIdx];
        const effMv = Math.max(b.outlierDiffMv, b.maxMidJumpMv);
        const effLsb = stepMv > 0 ? effMv / stepMv : 0;
        const sev = classifyCandidateProminence(effLsb, effMv / Math.max(40, base.medianP90Mv));

        rawCandidates.push({
          id: `spike-ch${c + 1}-f${fi + 1}-b${b.startSampleNumber}`,
          channelIndex: c,
          channelName: `CH${c + 1}`,
          frameIndex: fi,
          frameNumber: fi + 1,
          startSampleNumber: b.startSampleNumber,
          endSampleNumber: b.endSampleNumber,
          peakSampleNumber: peakSampleIdx + 1,
          startX: b.startX,
          endX: b.endX,
          peakX,
          peakY,
          lowerY: b.ppMv,
          recTimeSec: recording.kind === 'REC' ? f.t : null,
          category: 'isolated_spike',
          categoryLabel: 'Belirgin Ani Gerilim Sıçraması',
          severity: sev.severity,
          severityLabel: sev.severityLabel,
          measuredDeviationMv: b.ppMv,
          lsbEquivalent: stepMv > 0 ? b.ppMv / stepMv : 0,
          stepMv,
          suspicionReason:
            `Blok içindeki genel dalgalanma bandının (P5–P95: ${b.p90Mv.toFixed(0)} mV) dışına taşan ${b.outlierDiffMv.toFixed(0)} mV ` +
            `(${outlierLsb.toFixed(1)} LSB) kısa süreli ani gerilim sıçraması (${motion.label}).`,
          otherChannelBehavior: otherBehavior,
          metricText:
            `Nokta #${peakSampleIdx + 1}: Min–Max=${b.ppMv.toFixed(0)} mV (${(b.ppMv / stepMv).toFixed(1)} LSB) · ` +
            `P5–P95=${b.p90Mv.toFixed(0)} mV · Sapma farkı=${b.outlierDiffMv.toFixed(0)} mV (${outlierLsb.toFixed(1)} LSB)`,
          thresholdText: `Sapma farkı ≥ ${opts.outlierMinLsb} LSB (${effOutlierMinMv} mV)`,
          crossChannelNote: otherBehavior,
          deltaMv: effMv,
          score: Math.min(99, Math.round(effLsb * 14 + (b.ppMv / Math.max(40, base.medianPpMv)) * 12)),
          nearSettingChange,
          confidenceNote: `Kısa süreli ani gerilim sıçraması adayı. ${otherBehavior}`,
          isFaultVerdict: false
        });
      }

      // 2B. Yerel Sinyal Kalınlığında Belirgin Artış (Local Instability / Envelope Broadening)
      const effInstabMinMv = prodTolMv ? Math.min(opts.instabilityMinMv, prodTolMv) : opts.instabilityMinMv;
      const isThicknessHit =
        (b.quadP90Mv >= effInstabMinMv && quadLsb >= opts.instabilityMinLsb && quadRatio >= opts.instabilityFactor) ||
        (pairSpreadLsb >= opts.pairSpreadMinLsb && b.maxPairSpreadMv > base.medianPairSpreadMv * 1.25);

      if (isThicknessHit) {
        const isPairDriven = pairSpreadLsb >= opts.pairSpreadMinLsb && b.maxPairSpreadMv > b.quadP90Mv;
        const peakSampleIdx = isPairDriven ? b.maxPairSpreadSampleIndex : b.maxAbsQuadResSampleIndex;
        const peakX = w.start + (w.span * peakSampleIdx) / vals.length;
        const peakY = vals[peakSampleIdx];
        const devMv = isPairDriven ? b.maxPairSpreadMv : b.quadP90Mv;
        const devLsb = stepMv > 0 ? devMv / stepMv : 0;
        const sev = classifyCandidateProminence(devLsb, quadRatio);

        rawCandidates.push({
          id: `instab-ch${c + 1}-f${fi + 1}-b${b.startSampleNumber}`,
          channelIndex: c,
          channelName: `CH${c + 1}`,
          frameIndex: fi,
          frameNumber: fi + 1,
          startSampleNumber: b.startSampleNumber,
          endSampleNumber: b.endSampleNumber,
          peakSampleNumber: peakSampleIdx + 1,
          startX: b.startX,
          endX: b.endX,
          peakX,
          peakY,
          lowerY: b.p90Mv,
          recTimeSec: recording.kind === 'REC' ? f.t : null,
          category: 'local_instability',
          categoryLabel: 'Yerel Sinyal Kalınlığında Artış',
          severity: sev.severity,
          severityLabel: sev.severityLabel,
          measuredDeviationMv: devMv,
          lsbEquivalent: devLsb,
          stepMv,
          suspicionReason:
            `Yerel sinyal kalınlığı bu pencerede ${devMv.toFixed(0)} mV (${devLsb.toFixed(1)} LSB, min–max: ${b.ppMv.toFixed(0)} mV) seviyesine yükseldi ` +
            `(kanal medyanının ${quadRatio.toFixed(2)}× katı · yardımcı trend arındırmalı tahmin).`,
          otherChannelBehavior: otherBehavior,
          metricText:
            `Yerel P5–P95 = ${b.p90Mv.toFixed(0)} mV (Yardımcı eğrilik arındırmalı: ${b.quadP90Mv.toFixed(0)} mV / ${devLsb.toFixed(1)} LSB · ` +
            `Min–Max: ${b.ppMv.toFixed(0)} mV)`,
          thresholdText: `≥ ${opts.instabilityFactor}× medyan (${base.medianQuadP90Mv.toFixed(0)} mV) ve ≥ ${effInstabMinMv} mV`,
          crossChannelNote: otherBehavior,
          deltaMv: devMv,
          score: Math.min(96, Math.round(quadRatio * 32 + devLsb * 5)),
          nearSettingChange,
          confidenceNote: `Yerel sinyal kalınlığında artış adayı. ${otherBehavior}`,
          isFaultVerdict: false
        });
      }

      // 2C. Kontak Kesintisi veya Seviye Kopması (Sudden Step / Dropout inside frame)
      const dropoutThresholdMv = Math.max(opts.dropoutMinMv, opts.dropoutMinLsb * stepMv);
      let maxStepMv = 0;
      let maxStepIdx = b.startSampleIndex;
      for (let s = b.startSampleIndex + 2; s <= b.endSampleIndex; s++) {
        const step1 = Math.abs(vals[s] - vals[s - 1]) * 1000;
        const step2 = Math.abs(vals[s] - vals[s - 2]) * 1000;
        const effectiveStep = Math.min(step1, step2);
        if (effectiveStep > maxStepMv) {
          maxStepMv = effectiveStep;
          maxStepIdx = s;
        }
      }

      if (maxStepMv >= dropoutThresholdMv) {
        const stepLsb = stepMv > 0 ? maxStepMv / stepMv : 0;
        const peakX = w.start + (w.span * maxStepIdx) / vals.length;
        const peakY = vals[maxStepIdx];
        const sev = classifyCandidateProminence(stepLsb, stepLsb / 3);

        rawCandidates.push({
          id: `dropout-ch${c + 1}-f${fi + 1}-s${maxStepIdx + 1}`,
          channelIndex: c,
          channelName: `CH${c + 1}`,
          frameIndex: fi,
          frameNumber: fi + 1,
          startSampleNumber: b.startSampleNumber,
          endSampleNumber: b.endSampleNumber,
          peakSampleNumber: maxStepIdx + 1,
          startX: b.startX,
          endX: b.endX,
          peakX,
          peakY,
          lowerY: maxStepMv,
          recTimeSec: recording.kind === 'REC' ? f.t : null,
          category: 'sudden_dropout',
          categoryLabel: 'Kontak Kesintisi / Seviye Kopması Adayı',
          severity: sev.severity,
          severityLabel: sev.severityLabel,
          measuredDeviationMv: maxStepMv,
          lsbEquivalent: stepLsb,
          stepMv,
          suspicionReason: `Aynı kare içinde ardışık örnek çiftleri arasında ${maxStepMv.toFixed(0)} mV (${stepLsb.toFixed(1)} LSB) ani gerilim kopması/basamağı saptandı.`,
          otherChannelBehavior: otherBehavior,
          metricText: `Nokta #${maxStepIdx + 1}: Kare içi ${maxStepMv.toFixed(0)} mV ani seviye basamağı (${stepLsb.toFixed(1)} LSB)`,
          thresholdText: `≥ ${dropoutThresholdMv.toFixed(0)} mV (${opts.dropoutMinLsb} LSB)`,
          crossChannelNote: otherBehavior,
          deltaMv: maxStepMv,
          score: Math.min(99, Math.round(stepLsb * 14)),
          nearSettingChange,
          confidenceNote: `Kare sınırından bağımsız, kare içi seviye kopması veya kontak kesintisi adayı. ${otherBehavior}`,
          isFaultVerdict: false
        });
      }

      // 2D. Referans veya Besleme Kanalındaki Kararsızlık
      if (role === CHANNEL_ROLES.REFERENCE) {
        const blockSwingMv = (b.maxV - b.minV) * 1000;
        const blockSwingLsb = stepMv > 0 ? blockSwingMv / stepMv : 0;
        const refThresholdMv = Math.max(opts.refSwingMinMv, opts.refSwingMinLsb * stepMv);

        if (blockSwingMv >= refThresholdMv) {
          const peakSampleIdx = b.maxAbsResSampleIndex;
          const peakX = w.start + (w.span * peakSampleIdx) / vals.length;
          const peakY = vals[peakSampleIdx];
          const sev = classifyCandidateProminence(blockSwingLsb * 0.7, blockSwingMv / refThresholdMv);

          rawCandidates.push({
            id: `ref-ch${c + 1}-f${fi + 1}-b${b.startSampleNumber}`,
            channelIndex: c,
            channelName: `CH${c + 1}`,
            frameIndex: fi,
            frameNumber: fi + 1,
            startSampleNumber: b.startSampleNumber,
            endSampleNumber: b.endSampleNumber,
            peakSampleNumber: peakSampleIdx + 1,
            startX: b.startX,
            endX: b.endX,
            peakX,
            peakY,
            lowerY: b.ppMv,
            recTimeSec: recording.kind === 'REC' ? f.t : null,
            category: 'reference_variation',
            categoryLabel: 'Referans / Besleme Kanalı Kararsızlığı',
            severity: sev.severity,
            severityLabel: sev.severityLabel,
            measuredDeviationMv: blockSwingMv,
            lsbEquivalent: blockSwingLsb,
            stepMv,
            suspicionReason:
              `Referans/besleme adayı kanalda pencere içi ${blockSwingMv.toFixed(0)} mV (${b.minV.toFixed(2)}–${b.maxV.toFixed(2)} V · ${blockSwingLsb.toFixed(1)} LSB) gerilim değişimi.`,
            otherChannelBehavior: otherBehavior,
            metricText: `Blok içi ΔV = ${blockSwingMv.toFixed(0)} mV (${b.minV.toFixed(2)}–${b.maxV.toFixed(2)} V · ${blockSwingLsb.toFixed(1)} LSB)`,
            thresholdText: `≥ ${refThresholdMv.toFixed(0)} mV (${opts.refSwingMinLsb} LSB)`,
            crossChannelNote: otherBehavior,
            deltaMv: blockSwingMv,
            score: Math.min(95, Math.round(blockSwingLsb * 6)),
            nearSettingChange,
            confidenceNote: `Referans veya besleme kanalında kararsızlık/kuplaj adayı. ${otherBehavior}`,
            isFaultVerdict: false
          });
        }
      }
    }
  }

  // Deduplicate candidates per (channelIndex, frameIndex, startSampleNumber), keeping highest score
  const byBlockKey = new Map();
  for (const cand of rawCandidates) {
    const key =
      cand.category === 'sustained_high_ripple'
        ? `sustained:${cand.channelIndex}`
        : `${cand.channelIndex}:${cand.frameIndex}:${cand.startSampleNumber}`;
    const existing = byBlockKey.get(key);
    if (!existing) {
      byBlockKey.set(key, cand);
    } else if (cand.score > existing.score) {
      cand.secondaryCategoryLabel = existing.categoryLabel;
      byBlockKey.set(key, cand);
    } else if (!existing.secondaryCategoryLabel && cand.categoryLabel !== existing.categoryLabel) {
      existing.secondaryCategoryLabel = cand.categoryLabel;
    }
  }

  const candidates = Array.from(byBlockKey.values()).sort(
    (a, b) => b.score - a.score || b.deltaMv - a.deltaMv
  );

  // Build Top 10 Local Variation Blocks across channels
  const allBlocksWithContext = [];
  for (let c = 0; c < 2; c++) {
    const otherC = 1 - c;
    const blocks = blockMetrics[c] || [];
    const otherBlocks = blockMetrics[otherC] || [];
    const base = channelBaselines[c];
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      const otherB = otherBlocks[bi] || null;
      const f = recording.frames[b.frameIndex];
      const stepMv = f.ch[c].scale ? f.ch[c].scale * 40 : base.typicalStepMv;
      const motion = classifyBlockMotion(b);
      allBlocksWithContext.push({
        ...b,
        channelName: `CH${c + 1}`,
        recTimeSec: recording.kind === 'REC' ? f.t : null,
        stepMv,
        p90Lsb: stepMv > 0 ? b.p90Mv / stepMv : null,
        ppLsb: stepMv > 0 ? b.ppMv / stepMv : null,
        outlierLsb: stepMv > 0 ? b.outlierDiffMv / stepMv : null,
        pairSpreadLsb: stepMv > 0 ? b.maxPairSpreadMv / stepMv : null,
        motionLabel: motion.label,
        motionCode: motion.code,
        crossChannelNote: describeOtherChannelBehavior(otherB, otherC),
        nearSettingChange: flagFrameSet.has(b.frameIndex)
      });
    }
  }

  const topBlocks = allBlocksWithContext
    .slice()
    .sort((a, b) => (b.quadP90Mv + b.outlierDiffMv * 0.8) - (a.quadP90Mv + a.outlierDiffMv * 0.8))
    .slice(0, opts.topBlocksCount);

  return {
    mode: modeKey,
    modeLabel: preset.label,
    optionsUsed: opts,
    candidates,
    topBlocks,
    channelBaselines
  };
}
