/**
 * Evidence PNG & Semi-Automatic Technical Inspection PDF Exporter (src/export/evidence-export.js)
 *
 * Separates:
 *   1. Pure canonical model builders (`buildEvidenceModel`, `buildInspectionReportModel`) that run
 *      deterministically in Node tests and browser/WebView2 without modifying session or raw data.
 *   2. Offscreen high-DPI white-background Plotly renderer + structured canvas compositor producing
 *      clean downloadable PNG (`image/png`) and single-page / multi-page A4 PDF (`application/pdf`).
 *
 * Strictly guarantees:
 *   - NEVER mutates active chart viewport (`view`, `yrange`, `y2range`).
 *   - NEVER alters, smooths, or invents raw measurement samples.
 *   - NEVER converts Noise Monitor channel voltages into millimeter position errors.
 *   - NEVER auto-judges product pass/fail; Technician Assessment defaults to 'not_evaluated'.
 */

import { CHANNEL_ROLES, normalizeChannelRole } from '../analysis/events.js';
import { computeEquivalentPosition, resolveVoltageSpanConfig } from '../model/profiles.js';
import { POSITION_RELIABILITY_LABELS } from '../analysis/position.js';
import { dataUrlToUint8Array, encodeImagesToPdfBytes } from './pdf-writer.js';
import {
  getCategoryLabelText,
  formatPositionDisplayText,
  formatDirectionLabelText,
  formatSpatialGroupTexts
} from '../i18n/translations.js';

export const TECHNICIAN_ASSESSMENTS = Object.freeze({
  not_evaluated: { tr: 'Değerlendirme yapılmadı', en: 'Not evaluated' },
  suitable: { tr: 'Uygun', en: 'Suitable (Acceptable)' },
  not_suitable: { tr: 'Uygun değil', en: 'Not suitable' },
  further_inspection: { tr: 'Ek inceleme gerekli', en: 'Further inspection required' }
});

export function getAssessmentLabel(code, lang = 'tr') {
  const item = TECHNICIAN_ASSESSMENTS[code] || TECHNICIAN_ASSESSMENTS.not_evaluated;
  return item[lang] || item.tr;
}

function getRoleDisplay(role, lang = 'tr') {
  const norm = normalizeChannelRole(role);
  if (lang === 'en') {
    return norm === 'noise' ? 'Noise Monitor' : norm === 'wiper' ? 'Position Output' : 'Unknown';
  }
  return norm === 'noise' ? 'Noise Kanalı' : norm === 'wiper' ? 'Cetvel Çıkışı' : 'Bilinmiyor';
}

function computeRangeStatsForChannel(session, channelIndex, rangeX, lang = 'tr') {
  const { recording, windows, values, frameConversionParams } = session;
  let minV = Infinity;
  let maxV = -Infinity;
  let sampleCount = 0;
  let minFrame = Infinity;
  let maxFrame = -1;
  let firstSampleNum = null;
  let lastSampleNum = null;
  const scales = new Set();
  const steps = new Set();
  const fPrefix = lang === 'en' ? 'F' : 'K';

  for (let fi = 0; fi < recording.frames.length; fi++) {
    const w = windows[fi];
    if (w.end < rangeX[0] || w.start > rangeX[1]) continue;
    const arr = values[channelIndex][fi];
    const n = arr.length;
    const params = frameConversionParams[channelIndex][fi];
    const ch = recording.frames[fi].ch[channelIndex];
    if (ch && ch.scale) scales.add(`${ch.scale} V/div`);
    if (params && params.step) steps.add(`${params.step} mV/LSB`);

    for (let j = 0; j < n; j++) {
      const tx = w.start + (w.span * j) / n;
      if (tx < rangeX[0] || tx > rangeX[1]) continue;
      const v = arr[j];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      sampleCount++;
      if (fi + 1 < minFrame) minFrame = fi + 1;
      if (fi + 1 > maxFrame) maxFrame = fi + 1;
      if (firstSampleNum === null) firstSampleNum = `${fPrefix}${fi + 1} #${j + 1}`;
      lastSampleNum = `${fPrefix}${fi + 1} #${j + 1}`;
    }
  }

  if (sampleCount === 0 || !Number.isFinite(minV)) {
    return {
      minV: null,
      maxV: null,
      ppMv: null,
      sampleCount: 0,
      frameSpanText: '—',
      sampleSpanText: '—',
      scaleText: '—',
      resolutionText: lang === 'en' ? 'Unknown' : 'Bilinmiyor'
    };
  }

  const locale = lang === 'en' ? 'en-US' : 'tr-TR';
  const fWord = lang === 'en' ? 'Frame' : 'Kare';
  const sampWord = lang === 'en' ? 'samples' : 'örnek';
  return {
    minV,
    maxV,
    ppMv: (maxV - minV) * 1000,
    sampleCount,
    frameSpanText: minFrame === maxFrame ? `${fWord} ${minFrame}` : `${fWord} ${minFrame}–${maxFrame}`,
    sampleSpanText: `${firstSampleNum} → ${lastSampleNum} (${sampleCount.toLocaleString(locale)} ${sampWord})`,
    scaleText: Array.from(scales).join(', ') || (lang === 'en' ? 'CSV / Unknown' : 'CSV / Bilinmiyor'),
    resolutionText: Array.from(steps).join(', ') || (lang === 'en' ? 'Unknown (CSV)' : 'Bilinmiyor (CSV)')
  };
}

function buildProductSummaryStrings(session, lang = 'tr') {
  const cfg = session.productConfig || {};
  const prov = session.candidateScan ? session.candidateScan.provisionalRange : null;
  const resolved = resolveVoltageSpanConfig(cfg, prov);

  const modelPart = [cfg.family, cfg.productModel].filter(Boolean).join(' · ') || (lang === 'en' ? 'Unspecified' : 'Belirtilmedi');
  const serialPart = cfg.serialNumber || (lang === 'en' ? 'Unspecified' : 'Girilmedi');
  const strokePart = cfg.strokeMm ? `${cfg.strokeMm} mm` : (lang === 'en' ? 'Unspecified' : 'Belirtilmedi');

  let rangeText;
  if (resolved.rangeSource === 'user_verified') {
    rangeText = `${resolved.vMinV}–${resolved.vMaxV} V${resolved.strokeReversed ? (lang === 'en' ? ' (Reversed)' : ' (Ters Strok)') : ''}`;
  } else if (resolved.rangeSource === 'provisional_inferred') {
    rangeText =
      lang === 'en'
        ? `~${resolved.vMinV.toFixed(2)}–${resolved.vMaxV.toFixed(2)} V (Provisional observed — full stroke not assumed)`
        : `~${resolved.vMinV.toFixed(2)}–${resolved.vMaxV.toFixed(2)} V (Geçici gözlenen — tam strok varsayılmaz)`;
  } else {
    rangeText = lang === 'en' ? 'Undetermined / Unspecified' : 'Belirlenemedi / Girilmedi';
  }

  return {
    modelPart,
    serialPart,
    strokePart,
    rangeText,
    resolved
  };
}

function getExtentBounds(session) {
  const ext = session && session.extent;
  if (Array.isArray(ext) && ext.length >= 2) {
    return [Number(ext[0]) || 0, Number(ext[1]) || 1];
  }
  const scalar = Number(ext);
  return [0, Number.isFinite(scalar) && scalar > 0 ? scalar : 1];
}

/**
 * Build pure canonical evidence model for a single PNG or 1-page PDF export.
 */
export function buildEvidenceModel(session, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'tr';
  const scope = opts.scope || 'visible'; // 'visible' | 'selected' | 'full'
  const sel = opts.selectedFinding || null;
  const rec = session.recording;
  const extentBounds = getExtentBounds(session);
  const visibleRange = Array.isArray(opts.visibleRange) ? opts.visibleRange.slice() : extentBounds.slice();
  const lowerMode = opts.lowerMode || 'variation';

  let rangeX;
  if (scope === 'full') {
    rangeX = extentBounds.slice();
  } else if (scope === 'selected' && sel) {
    const span = Math.max(0.02, sel.endX - sel.startX);
    const pad = Math.max(0.06, span * 1.4);
    rangeX = [Math.max(extentBounds[0], sel.startX - pad), Math.min(extentBounds[1], sel.endX + pad)];
  } else {
    rangeX = visibleRange;
  }

  const roles = session.effectiveRoles.map(normalizeChannelRole);
  const prodSummary = buildProductSummaryStrings(session, lang);
  const channels = [0, 1].map(c => {
    const stats = computeRangeStatsForChannel(session, c, rangeX, lang);
    const visStats =
      typeof session.computeVisibleStats === 'function'
        ? session.computeVisibleStats(c, rangeX, false)
        : null;
    const role = roles[c];
    const isWiper = role === CHANNEL_ROLES.WIPER;
    const blockBasisLabel = isWiper
      ? lang === 'en'
        ? 'Detrended block (quadratic)'
        : 'Trend arındırılmış blok'
      : lang === 'en'
        ? 'Raw block'
        : 'Ham blok';
    // NEVER convert Noise Monitor voltage into mm position error!
    const eqPos =
      isWiper && stats.ppMv !== null
        ? computeEquivalentPosition(stats.ppMv, session.productConfig, 'wiper', lang)
        : { equivMm: null, formattedText: '' };

    return {
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      roleLabel: getRoleDisplay(role, lang),
      ...stats,
      metricKind: isWiper ? 'detrended' : 'raw',
      metricBasisLabel: blockBasisLabel,
      blockP90MedianMv: visStats ? visStats.medianBlockP90Mv : null,
      blockP90P95Mv: visStats ? visStats.p95BlockP90Mv : null,
      blockPpMaxMv: visStats ? visStats.maxBlockPpMv : null,
      rawBlockPpMaxMv: visStats ? visStats.rawBlockPpMaxMv : null,
      detrendedBlockPpMaxMv: visStats ? visStats.detrendedBlockPpMaxMv : null,
      equivMmText:
        isWiper && eqPos.equivMm !== null
          ? `${eqPos.equivMm.toFixed(2)} mm (${lang === 'en' ? 'equiv. fluctuation' : 'eşdeğer konum dalgalanması'})`
          : role === CHANNEL_ROLES.NOISE
            ? lang === 'en'
              ? 'Not converted to mm (transfer function unverified)'
              : 'mm konum hatasına çevrilmez'
            : '—'
    };
  });

  // Cursors inside range
  let cursorInfo = null;
  if (opts.cursorA && opts.cursorB) {
    const a = opts.cursorA;
    const b = opts.cursorB;
    const dV = b.voltageV - a.voltageV;
    const dMv = dV * 1000;
    const dT = b.nominalTimeSec - a.nominalTimeSec;
    const stepMv = a.effectiveStepMv || b.effectiveStepMv || null;
    const lsbText = stepMv ? ` · ${(Math.abs(dMv) / stepMv).toFixed(2)} LSB` : '';
    let eqText = '';
    if (a.channelIndex === b.channelIndex && roles[a.channelIndex] === CHANNEL_ROLES.WIPER) {
      const eq = computeEquivalentPosition(Math.abs(dMv), session.productConfig, 'wiper', lang);
      if (eq.equivMm !== null) eqText = ` · ${eq.equivMm.toFixed(2)} mm`;
    }
    const fPref = lang === 'en' ? 'F' : 'K';
    cursorInfo = {
      aLabel: `A: ${a.channelName} ${a.voltageV.toFixed(4)} V (${fPref}${a.frameNumber} #${a.sampleNumber})`,
      bLabel: `B: ${b.channelName} ${b.voltageV.toFixed(4)} V (${fPref}${b.frameNumber} #${b.sampleNumber})`,
      deltaLabel: `ΔV: ${dV >= 0 ? '+' : ''}${dV.toFixed(4)} V (${dMv >= 0 ? '+' : ''}${dMv.toFixed(1)} mV${lsbText}${eqText}) · Nominal Δt: ${(dT * 1000).toFixed(2)} ms`
    };
  }

  let highlightSection = null;
  if (sel) {
    const posEst = sel.positionEst || null;
    const relMap = POSITION_RELIABILITY_LABELS[lang] || POSITION_RELIABILITY_LABELS.tr;
    const reliabilityText = posEst ? relMap[posEst.reliability] || posEst.reliabilityLabel : (lang === 'en' ? 'Undetermined' : 'Belirlenemedi');
    const role = sel.channelRole || roles[sel.channelIndex] || 'unknown';
    const eqSel =
      role === CHANNEL_ROLES.WIPER && sel.measuredDeviationMv
        ? computeEquivalentPosition(sel.measuredDeviationMv, session.productConfig, 'wiper', lang)
        : { equivMm: null };
    const fWord = lang === 'en' ? 'Frame' : 'Kare';
    const peakWord = lang === 'en' ? 'Peak' : 'Tepe';

    highlightSection = {
      startX: sel.startX,
      endX: sel.endX,
      headline: sel.categoryLabel || (lang === 'en' ? 'Inspection Zone' : 'İnceleme Bölgesi'),
      channelLabel: `${(sel.channels || [sel.channelName]).join('+')} (${getRoleDisplay(role, lang)})`,
      strokePositionText: (posEst && posEst.displayText) || sel.strokeRegionSummary || (lang === 'en' ? 'Undetermined' : 'Belirlenemedi'),
      reliabilityText,
      traceabilityText:
        `${fWord} ${sel.frameNumber} · #${sel.startSampleNumber}–${sel.endSampleNumber}` +
        (sel.peakSampleNumber ? ` (${peakWord} #${sel.peakSampleNumber})` : '') +
        ` · Nominal: ${sel.startX.toFixed(3)}–${sel.endX.toFixed(3)} s` +
        (sel.recTimeSec !== null && sel.recTimeSec !== undefined ? ` · REC t=${sel.recTimeSec.toFixed(3)} s` : ''),
      deviationText:
        `${(sel.measuredDeviationMv ?? 0).toFixed(0)} mV` +
        (sel.lsbEquivalent !== null && sel.lsbEquivalent !== undefined ? ` (${sel.lsbEquivalent.toFixed(1)} LSB)` : '') +
        (eqSel.equivMm !== null ? ` · ${eqSel.equivMm.toFixed(2)} mm` : '')
    };
  }

  const scopeTitle =
    lang === 'en'
      ? scope === 'full'
        ? 'Full Recording Overview'
        : scope === 'selected'
          ? 'Selected Inspection Region Evidence'
          : 'Visible Graph Range Evidence'
      : scope === 'full'
        ? 'Tüm Kayıt Genel Görünümü'
        : scope === 'selected'
          ? 'Seçili İnceleme Bölgesi Teknik Kanıtı'
          : 'Görünür Grafik Aralığı Teknik Kanıtı';

  const limitationsText =
    lang === 'en'
      ? 'Nominal time axis comes from oscilloscope window parameters and is NOT verified continuous real-time acquisition. Equivalent mm converts ONLY Position Output voltage variation; Noise Monitor voltage is never converted to position error. Raw data preserved without smoothing.'
      : 'Nominal zaman ekseni osiloskop kare pencere ayarından türetilir ve kesintisiz fiziksel edinim zamanı olarak doğrulanmamıştır. Eşdeğer mm yalnızca Cetvel Çıkışı için geçerlidir; Noise kanalı gerilimi konum hatasına çevrilmez. Ham ölçüm değerleri yumuşatma yapılmadan korunmuştur.';

  return {
    lang,
    scope,
    scopeTitle,
    title: 'Waveform Analyzer',
    generatedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    fileName: rec.name,
    recordingKind: rec.kind,
    totalFrames: rec.frames.length,
    rangeX,
    nominalRangeText:
      lang === 'en'
        ? `${rangeX[0].toFixed(3)} – ${rangeX[1].toFixed(3)} s (Nominal ${rec.kind === 'REC' ? 'frame window' : 'axis'})`
        : `${rangeX[0].toFixed(3)} – ${rangeX[1].toFixed(3)} s (Nominal ${rec.kind === 'REC' ? 'kare penceresi' : 'ekseni'})`,
    frameRangeText: channels[0].sampleCount >= channels[1].sampleCount ? channels[0].frameSpanText : channels[1].frameSpanText,
    sampleRangeText: channels[0].sampleCount >= channels[1].sampleCount ? channels[0].sampleSpanText : channels[1].sampleSpanText,
    lowerMode,
    product: prodSummary,
    channels,
    highlightSection,
    cursorInfo,
    userNote: (opts.userNote || '').trim(),
    limitationsText
  };
}

/**
 * Re-hydrate a queued report item against live `session` state (channel roles, calibration, product parameters)
 * so changes made after clicking "Add to Report" update report figures rather than leaving stale values silently.
 */
function rehydrateReportItem(session, item, lang = 'tr') {
  const roles = session.effectiveRoles.map(normalizeChannelRole);
  const scan = session.candidateScan;
  const relMap = POSITION_RELIABILITY_LABELS[lang] || POSITION_RELIABILITY_LABELS.tr;

  if (item.kind === 'spatial' && item.spatialGroupId) {
    const sg = (scan.spatialGroups || []).find(g => g.id === item.spatialGroupId);
    if (sg) {
      const members = sg.findingIds.map(fid => scan.findings.find(f => f.id === fid)).filter(Boolean);
      const rep = scan.findings.find(f => f.id === sg.representativeFindingId) || members[0];
      const sgLoc = formatSpatialGroupTexts(sg, lang);
      return {
        ...item,
        staleNotice: false,
        headline: sgLoc.headline,
        positionLabel: sgLoc.positionLabel,
        reliabilityLabel: relMap[sg.reliability] || sg.reliability,
        occurrenceCount: sg.occurrenceCount,
        passCount: sg.passCount,
        passCountStatus: sg.passCountStatus || 'undetermined',
        passCountLabel: sgLoc.passCountLabel,
        rangeSource: sg.rangeSource || 'undetermined',
        directionsText: sgLoc.directions.join(', ') || '—',
        maxDeviationMv: sg.maxDeviationMv,
        typicalDeviationMv: sg.typicalDeviationMv,
        representativeFinding: rep || null,
        traceabilityRows: sg.originalRanges.slice(0, 6),
        totalTracesCount: sg.originalRanges.length,
        disclaimer: sgLoc.disclaimer,
        rangeX: rep
          ? [
              Math.max(getExtentBounds(session)[0], rep.startX - Math.max(0.06, rep.endX - rep.startX)),
              Math.min(getExtentBounds(session)[1], rep.endX + Math.max(0.06, rep.endX - rep.startX))
            ]
          : [item.startX, item.endX]
      };
    }
  }

  if (item.findingId) {
    const liveFinding = (scan.findings || []).find(f => f.id === item.findingId);
    if (liveFinding) {
      const role = roles[liveFinding.channelIndex];
      const posEst = liveFinding.positionEst;
      const rolePrefix = getRoleDisplay(role, lang);
      const posTxt = posEst ? formatPositionDisplayText(posEst, lang) : (lang === 'en' ? 'Position undetermined' : 'Konum belirlenemedi');
      const catLabel = getCategoryLabelText(liveFinding.category, liveFinding.subVariant || null, lang);
      const pad = Math.max(0.06, (liveFinding.endX - liveFinding.startX) * 1.4);
      return {
        ...item,
        staleNotice: false,
        headline: `${rolePrefix} — ${posTxt} (${catLabel})`,
        positionLabel: posTxt,
        reliabilityLabel: posEst ? relMap[posEst.reliability] || posEst.reliabilityLabel : relMap.undetermined,
        occurrenceCount: liveFinding.spatialRepeatCount || 1,
        passCount: liveFinding.spatialPassCount ?? null,
        passCountStatus: liveFinding.spatialPassCountStatus || 'undetermined',
        passCountLabel:
          liveFinding.spatialPassCountStatus === 'verified' && liveFinding.spatialPassCount !== null
            ? lang === 'en'
              ? `${liveFinding.spatialPassCount} pass(es)`
              : `${liveFinding.spatialPassCount} geçiş`
            : lang === 'en'
              ? 'Pass count undetermined'
              : 'Geçiş sayısı belirlenemedi',
        rangeSource: posEst ? posEst.rangeSource : 'undetermined',
        directionsText: posEst?.directionCode ? formatDirectionLabelText(posEst.directionCode, lang) : (posEst?.directionLabel || '—'),
        maxDeviationMv: liveFinding.measuredDeviationMv,
        typicalDeviationMv: liveFinding.measuredDeviationMv,
        representativeFinding: liveFinding,
        traceabilityRows: [
          {
            frameNumber: liveFinding.frameNumber,
            startSampleNumber: liveFinding.startSampleNumber,
            endSampleNumber: liveFinding.endSampleNumber,
            peakSampleNumber: liveFinding.peakSampleNumber,
            startX: liveFinding.startX,
            endX: liveFinding.endX,
            recTimeSec: liveFinding.recTimeSec,
            measuredDeviationMv: liveFinding.measuredDeviationMv
          }
        ],
        totalTracesCount: 1,
        disclaimer: '',
        rangeX: [
          Math.max(getExtentBounds(session)[0], liveFinding.startX - pad),
          Math.min(getExtentBounds(session)[1], liveFinding.endX + pad)
        ]
      };
    }
  }

  // Manual graph selection or raw-range fallback: re-compute live min/max/pp/position from session range
  const rx = [item.startX, item.endX];
  const primaryCh = item.channelIndex === 0 || item.channelIndex === 1 ? item.channelIndex : roles[0] === 'noise' ? 0 : 1;
  const st = computeRangeStatsForChannel(session, primaryCh, rx, lang);
  const wiperIdx = roles[0] === 'wiper' ? 0 : roles[1] === 'wiper' ? 1 : null;
  let posTxt = lang === 'en' ? 'Manual range' : 'Manuel inceleme bölgesi';
  let relTxt = relMap.undetermined;
  if (wiperIdx !== null) {
    const wSt = computeRangeStatsForChannel(session, wiperIdx, rx, lang);
    if (wSt.minV !== null && wSt.maxV !== null) {
      const meanV = 0.5 * (wSt.minV + wSt.maxV);
      const prov = scan ? scan.provisionalRange : null;
      const span = resolveVoltageSpanConfig(session.productConfig, prov, lang);
      if (span.usable) {
        const pct = span.strokeReversed ? ((span.vMaxV - meanV) / span.vSpanV) * 100 : ((meanV - span.vMinV) / span.vSpanV) * 100;
        const mm = span.strokeMm !== null ? ` / ${(span.strokeMm * pct / 100).toFixed(1)} mm` : '';
        posTxt = lang === 'en' ? `${pct.toFixed(1)}% stroke${mm}` : `%${pct.toFixed(1)} strok${mm}`;
        relTxt = span.rangeSource === 'user_verified' ? relMap.estimated_good : relMap.low_confidence_corruption;
      } else {
        posTxt = lang === 'en' ? `~${meanV.toFixed(2)} V (span unspecified)` : `~${meanV.toFixed(2)} V (aralık girilmedi)`;
      }
    }
  }

  return {
    ...item,
    staleNotice: item.kind !== 'manual',
    headline:
      item.kind === 'manual'
        ? `${getRoleDisplay(roles[primaryCh], lang)} — ${posTxt} (${lang === 'en' ? 'Manual Range' : 'Manuel Seçim'})`
        : `${item.title || (lang === 'en' ? 'Selected Region' : 'Seçili Bölge')} (${lang === 'en' ? 'Recomputed from raw range' : 'Ham aralıktan güncellendi'})`,
    positionLabel: posTxt,
    reliabilityLabel: relTxt,
    occurrenceCount: 1,
    passCount: null,
    passCountStatus: 'undetermined',
    passCountLabel: lang === 'en' ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi',
    rangeSource: 'manual',
    directionsText: '—',
    maxDeviationMv: st.ppMv ?? 0,
    typicalDeviationMv: st.ppMv ?? 0,
    representativeFinding: null,
    traceabilityRows: [
      {
        frameNumber: item.startFrame || '?',
        startSampleNumber: item.startSample || 1,
        endSampleNumber: item.endSample || 1,
        startX: rx[0],
        endX: rx[1],
        measuredDeviationMv: st.ppMv ?? 0
      }
    ],
    totalTracesCount: 1,
    disclaimer: '',
    rangeX: rx
  };
}

/**
 * Build structured semi-automatic Inspection Report model with all 8 required sections.
 */
export function buildInspectionReportModel(session, reportItems = [], reportOpts = {}) {
  const lang = reportOpts.lang === 'en' ? 'en' : 'tr';
  const assessmentCode = TECHNICIAN_ASSESSMENTS[reportOpts.assessment] ? reportOpts.assessment : 'not_evaluated';
  const assessmentLabel = getAssessmentLabel(assessmentCode, lang);
  const rec = session.recording;
  const scan = session.candidateScan;
  const roles = session.effectiveRoles.map(normalizeChannelRole);
  const prodSummary = buildProductSummaryStrings(session, lang);

  const items = reportItems.map(it => rehydrateReportItem(session, it, lang));

  const extentBounds = getExtentBounds(session);
  const channelStability = [0, 1].map(c => {
    const base = scan.channelBaselines[c];
    const role = roles[c];
    const isWiper = role === CHANNEL_ROLES.WIPER;
    const statsAll = computeRangeStatsForChannel(session, c, extentBounds);
    const visAll =
      typeof session.computeVisibleStats === 'function'
        ? session.computeVisibleStats(c, extentBounds, false)
        : null;

    // Canonical consistency across Main Screen, Evidence PNG, and PDF Report:
    // Noise -> Raw block P5-P95 (median/P95) + Raw block max P-P; Wiper -> Detrended block P5-P95 + Detrended block max P-P
    const p90MedMv = base.canonicalP90MedMv ?? (isWiper ? base.medianQuadP90Mv : base.medianRawP90Mv);
    const p90P95Mv = base.canonicalP90P95Mv ?? (isWiper ? base.p95QuadP90Mv : base.p95RawP90Mv);
    const blockMaxPpMv = base.canonicalPpMaxMv ?? (visAll ? visAll.maxBlockPpMv : base.maxPpMv);
    const rawBlockPpMaxMv = base.maxRawPpMv ?? (visAll ? visAll.rawBlockPpMaxMv : null);
    const detrendedBlockPpMaxMv = base.maxQuadPpMv ?? (visAll ? visAll.detrendedBlockPpMaxMv : null);
    const metricBasisLabel = isWiper
      ? lang === 'en'
        ? 'Detrended block (quadratic)'
        : 'Trend arındırılmış blok'
      : lang === 'en'
        ? 'Raw block'
        : 'Ham blok';
    const eqMed = isWiper
      ? computeEquivalentPosition(p90MedMv, session.productConfig, 'wiper')
      : { formattedText: lang === 'en' ? 'Not converted to mm' : 'mm konumuna çevrilmez' };

    return {
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      roleLabel: getRoleDisplay(role, lang),
      metricKind: isWiper ? 'detrended' : 'raw',
      metricBasisLabel,
      stepMv: base.typicalStepMv,
      medianRippleMv: p90MedMv,
      p95RippleMv: p90P95Mv,
      blockMaxPpMv,
      maxPpMv: blockMaxPpMv,
      rawBlockPpMaxMv,
      detrendedBlockPpMaxMv,
      fullRangeRawPpMv: statsAll.ppMv,
      fullMinV: statsAll.minV,
      fullMaxV: statsAll.maxV,
      equivText: eqMed.formattedText || '—'
    };
  });

  const limitations =
    lang === 'en'
      ? [
          'Software does NOT automatically classify products as pass or fail. Technician evaluation defaults to "Not evaluated".',
          'Estimated stroke percentages reflect Position Output electrical measurements; unmeasured stroke zones are NOT assumed healthy.',
          'Noise Monitor signal fluctuations are never converted to millimeter errors because the test fixture transfer function is unverified.',
          'Nominal time is derived from oscilloscope frame parameters and does not prove continuous gap-free real-time capture.'
        ]
      : [
          'Yazılım otomatik olarak sağlam / arızalı kararı üretmez. Değerlendirme alanı varsayılan olarak "Değerlendirme yapılmadı" başlar.',
          'Tahmini strok yüzdeleri Cetvel Çıkışı geriliminden hesaplanır; ölçüm kapsamı dışındaki strok bölgeleri sağlıklı olarak işaretlenmez.',
          'Test düzeneğinin elektriksel transfer fonksiyonu henüz doğrulanmadığından Noise Kanalı gerilimi milimetre konum hatasına çevrilmez.',
          'Nominal zaman ekseni osiloskop kare penceresinden hesaplanır ve kesintisiz fiziksel edinim kanıtı olarak sunulmaz.'
        ];

  return {
    lang,
    title: lang === 'en' ? 'Technical Waveform Inspection Report' : 'Teknik Waveform İnceleme Raporu',
    generatedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    fileName: rec.name,
    recordingKind: rec.kind,
    frameCount: rec.frames.length,
    samplesPerChannel: session.totalSamplesPerChannel,
    nominalSpanSec: extentBounds[1] - extentBounds[0],
    overviewRangeX: extentBounds,
    product: prodSummary,
    channelStability,
    strokeCoverage: scan.strokeCoverage || null,
    spatialGroups: scan.spatialGroups || [],
    unlocatedCount: (scan.unlocatedFindings || []).length,
    items,
    assessmentCode,
    assessmentLabel,
    technicianName: (reportOpts.technicianName || '').trim(),
    technicianNote: (reportOpts.technicianNote || '').trim(),
    limitations
  };
}

// ---------------------------------------------------------------------------
// Offscreen White-Background Plotly Rasterizer + Technical Canvas Compositor
// ---------------------------------------------------------------------------

async function renderDualPlotImage(Plotly, session, rangeX, opts = {}) {
  if (typeof document === 'undefined' || !Plotly) {
    throw new Error('Plotly veya DOM mevcut değil.');
  }
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1440px;height:620px;background:#ffffff;pointer-events:none;';
  document.body.appendChild(host);

  try {
    const roles = session.effectiveRoles.map(normalizeChannelRole);
    const lowerMode = opts.lowerMode || 'variation';
    const colors = ['#1d4ed8', '#d97706'];
    const traces = [];

    for (let c = 0; c < 2; c++) {
      const upper = session.buildUpperRenderTrace(c, rangeX);
      const lower = session.buildLowerVariationTraces(c, lowerMode, rangeX, opts.lang || 'tr');
      const rLabel = `CH${c + 1} (${getRoleDisplay(roles[c], opts.lang || 'tr')})`;
      const envTag = opts.lang === 'en' ? 'Envelope' : 'Zarf';

      traces.push({
        type: 'scatter',
        mode: 'lines',
        x: upper.x,
        y: upper.y,
        yaxis: 'y',
        name: upper.isDownsampled ? `${rLabel} (${envTag})` : rLabel,
        connectgaps: false,
        line: { color: colors[c], width: 1.4, simplify: false }
      });
      traces.push({
        type: 'scatter',
        mode: 'lines',
        x: lower.sx,
        y: lower.lineY,
        yaxis: 'y2',
        name: `${rLabel} ${opts.lang === 'en' ? 'Fluctuation' : 'Dalgalanma'}`,
        showlegend: false,
        connectgaps: false,
        line: { color: colors[c], width: 1.4, simplify: false }
      });
    }

    const shapes = [];
    const annotations = [];
    if (opts.highlight && Number.isFinite(opts.highlight.startX) && Number.isFinite(opts.highlight.endX)) {
      const h = opts.highlight;
      shapes.push(
        {
          type: 'rect',
          xref: 'x',
          yref: 'y domain',
          x0: h.startX,
          x1: h.endX,
          y0: 0,
          y1: 1,
          fillcolor: 'rgba(220, 38, 38, 0.14)',
          line: { color: '#dc2626', width: 1.6 }
        },
        {
          type: 'rect',
          xref: 'x',
          yref: 'y2 domain',
          x0: h.startX,
          x1: h.endX,
          y0: 0,
          y1: 1,
          fillcolor: 'rgba(220, 38, 38, 0.14)',
          line: { color: '#dc2626', width: 1.6 }
        }
      );
      annotations.push({
        x: 0.5 * (h.startX + h.endX),
        y: 0.98,
        xref: 'x',
        yref: 'y domain',
        text: opts.lang === 'en' ? 'Inspected Zone' : 'İnceleme Bölgesi',
        showarrow: false,
        font: { size: 11, color: '#991b1b', family: 'Segoe UI, sans-serif' },
        bgcolor: 'rgba(255,255,255,0.9)',
        bordercolor: '#dc2626',
        borderwidth: 1,
        borderpad: 3
      });
    }

    for (const [label, cur] of [['A', opts.cursorA], ['B', opts.cursorB]]) {
      if (cur && cur.nominalTimeSec >= rangeX[0] && cur.nominalTimeSec <= rangeX[1]) {
        const col = label === 'A' ? '#0f766e' : '#7c3aed';
        shapes.push({
          type: 'line',
          xref: 'x',
          yref: 'paper',
          x0: cur.nominalTimeSec,
          x1: cur.nominalTimeSec,
          y0: 0,
          y1: 1,
          line: { color: col, width: 1.5, dash: 'dash' }
        });
        annotations.push({
          x: cur.nominalTimeSec,
          y: 1.0,
          xref: 'x',
          yref: 'y domain',
          text: `${label}: ${cur.voltageV.toFixed(3)}V`,
          showarrow: false,
          font: { size: 10, color: col },
          bgcolor: '#ffffff',
          bordercolor: col,
          borderwidth: 1
        });
      }
    }

    const layout = {
      width: 1440,
      height: opts.heightPx || 620,
      margin: { l: 74, r: 28, t: 38, b: 54 },
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#ffffff',
      font: { color: '#0f172a', family: 'Segoe UI, Arial, sans-serif', size: 12 },
      legend: { orientation: 'h', x: 0, y: 1.09, bgcolor: 'rgba(255,255,255,0.9)' },
      xaxis: {
        range: rangeX,
        title: { text: opts.lang === 'en' ? 'Nominal Time Axis (s) — scope window' : 'Nominal Zaman Ekseni (s) — kare penceresi', font: { size: 12 } },
        gridcolor: '#e2e8f0',
        linecolor: '#94a3b8',
        mirror: true
      },
      yaxis: {
        domain: [0.43, 0.99],
        autorange: true,
        title: { text: opts.lang === 'en' ? 'Voltage (V)' : 'Gerilim (V)', font: { size: 12 } },
        gridcolor: '#e2e8f0',
        linecolor: '#94a3b8',
        mirror: true
      },
      yaxis2: {
        domain: [0.02, 0.36],
        autorange: true,
        title: { text: opts.lang === 'en' ? 'Fluctuation (mV)' : 'Dalgalanma (mV)', font: { size: 12 } },
        gridcolor: '#e2e8f0',
        linecolor: '#94a3b8',
        mirror: true
      },
      shapes,
      annotations
    };

    await Plotly.newPlot(host, traces, layout, { staticPlot: true });
    const dataUrl = await Plotly.toImage(host, { format: 'png', width: 1440, height: opts.heightPx || 620, scale: 2 });
    return await loadHtmlImage(dataUrl);
  } finally {
    try {
      Plotly.purge(host);
    } catch (_) {}
    host.remove();
  }
}

function loadHtmlImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = e => reject(e);
    img.src = src;
  });
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 10) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let curY = y;
  let count = 0;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      line = words[i];
      curY += lineHeight;
      count++;
      if (count >= maxLines - 1) {
        const rem = [line, ...words.slice(i + 1)].join(' ');
        ctx.fillText(rem.slice(0, 140), x, curY);
        return curY + lineHeight;
      }
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function drawStrokeMapCanvas(ctx, x, y, w, h, coverage, spatialGroups, lang = 'tr') {
  const isProvisional = Boolean(coverage && coverage.rangeSource === 'provisional_inferred');
  const isUndet = !coverage || !coverage.usable || coverage.rangeSource === 'undetermined';

  ctx.fillStyle = isProvisional ? '#fffbeb' : '#ffffff';
  ctx.strokeStyle = isProvisional ? '#d97706' : '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = isProvisional ? '#92400e' : '#0f172a';
  ctx.font = 'bold 23px "Segoe UI", Arial, sans-serif';
  const titleText = isUndet
    ? lang === 'en'
      ? 'Stroke Inspection Map (Nominal Vmin–Vmax Undetermined)'
      : 'Strok İnceleme Haritası (Çıkış Aralığı Belirlenemedi)'
    : isProvisional
      ? lang === 'en'
        ? 'Provisional Observed-Span Map (~0–100% Relative · Full Stroke Unverified)'
        : 'Geçici Gözlenen Aralık Haritası (~%0–100 Göreli · Tam Strok Doğrulanmadı)'
      : lang === 'en'
        ? 'Estimated Stroke Inspection Map (%0–100 · Verified Output Span)'
        : 'Tahmini Strok İnceleme Haritası (%0–100 · Doğrulanmış Çıkış Aralığı)';
  ctx.fillText(titleText, x + 22, y + 34);

  const barX = x + 32;
  const barW = w - 64;
  const barY = y + 58;
  const barH = 44;

  // Unmeasured base (light gray — NEVER colored green/healthy!)
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.strokeStyle = isProvisional ? '#d97706' : '#94a3b8';
  ctx.lineWidth = 1.5;
  if (isProvisional) ctx.setLineDash([8, 5]);
  ctx.strokeRect(barX, barY, barW, barH);
  ctx.setLineDash([]);

  // Measured coverage band
  if (coverage && coverage.usable && coverage.visitedBins) {
    const binW = barW / coverage.binCount;
    for (let i = 0; i < coverage.binCount; i++) {
      if (coverage.visitedBins[i]) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(barX + i * binW, barY + 2, binW + 0.5, barH - 4);
      }
    }
  }

  // Draw inspection zones from spatialGroups
  for (const sg of spatialGroups || []) {
    const p0 = Math.max(0, Math.min(100, sg.minPct));
    const p1 = Math.max(p0 + 1.4, Math.min(100, sg.maxPct));
    const bx = barX + (p0 / 100) * barW;
    const bw = Math.max(8, ((p1 - p0) / 100) * barW);
    ctx.fillStyle =
      sg.priorityTier === 'high'
        ? 'rgba(220, 38, 38, 0.72)'
        : sg.priorityTier === 'medium'
          ? 'rgba(217, 119, 6, 0.65)'
          : 'rgba(100, 116, 139, 0.45)';
    ctx.fillRect(bx, barY + 4, bw, barH - 8);
  }

  // Axis ticks: clearly mark ~% (observed relative) when provisional, exact % (+ mm) only when verified
  ctx.fillStyle = isProvisional ? '#92400e' : '#334155';
  ctx.font = '17px "Segoe UI", Arial, sans-serif';
  const strokeMm = coverage && coverage.strokeMm;
  for (let p = 0; p <= 100; p += 20) {
    const tx = barX + (p / 100) * barW;
    ctx.beginPath();
    ctx.moveTo(tx, barY + barH);
    ctx.lineTo(tx, barY + barH + 8);
    ctx.stroke();
    let lbl;
    if (isProvisional) {
      const mmTag = strokeMm
        ? ` (${lang === 'en' ? 'prov. ~' : 'geçici ~'}${Math.round((strokeMm * p) / 100)}mm)`
        : '';
      lbl =
        p === 0
          ? lang === 'en'
            ? `~0% (low)${mmTag}`
            : `~%0 alt${mmTag}`
          : p === 100
            ? lang === 'en'
              ? `~100% (high)${mmTag}`
              : `~%100 üst${mmTag}`
            : lang === 'en'
              ? `~${p}%`
              : `~%${p}`;
    } else {
      lbl = lang === 'en'
        ? strokeMm ? `${p}% (${Math.round((strokeMm * p) / 100)}mm)` : `${p}%`
        : strokeMm ? `%${p} (${Math.round((strokeMm * p) / 100)}mm)` : `%${p}`;
    }
    const offset = p === 100 ? (isProvisional ? -105 : -65) : p === 0 ? 0 : -28;
    ctx.fillText(lbl, tx + offset, barY + barH + 28);
  }

  ctx.fillStyle = isProvisional ? '#b45309' : '#64748b';
  ctx.font = '15.5px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    isProvisional
      ? lang === 'en'
        ? 'WARNING: Provisional span from observed sweep ONLY (Vmin–Vmax not user-verified; NOT full mechanical stroke %).'
        : 'UYARI: Kullanıcı Vmin–Vmax girmediğinden geçici gözlenen aralık gösterilir (tam mekanik strok % değildir).'
      : lang === 'en'
        ? 'Light blue = measured stroke span · Gray = unmeasured (NOT assumed healthy) · Red/Amber = inspection bands'
        : 'Açık mavi = ölçüm kapsanan aralık · Gri = ölçülmemiş (sağlıklı sayılmaz) · Kırmızı/Turuncu = inceleme bantları',
    barX,
    y + h - 14
  );
}

/**
 * Draw crisp white single-evidence A4/wide sheet onto canvas (shared by both PNG and 1-page Evidence PDF).
 */
async function renderEvidenceCanvas(Plotly, session, model, widthPx, heightPx, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  const lang = model.lang;
  const M = 56;
  const W = widthPx - M * 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Header band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, widthPx, 118);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.fillText(model.title, M, 50);
  ctx.font = '22px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(model.scopeTitle, M, 86);
  ctx.font = '20px "Segoe UI", Arial, sans-serif';
  ctx.fillText(model.generatedAt, widthPx - M - 240, 50);
  ctx.fillText(`${model.fileName} (${model.recordingKind})`, widthPx - M - 380, 86);

  let y = 148;

  // Product & Recording Provenance Box
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.fillRect(M, y, W, 178);
  ctx.strokeRect(M, y, W, 178);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  ctx.fillText(lang === 'en' ? '1. Product, Recording & Traceability Parameters' : '1. Ürün, Kayıt ve Teknik İzlenebilirlik Bilgileri', M + 20, y + 32);

  ctx.font = '19px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#1e293b';
  const col2X = M + W * 0.52;
  ctx.fillText(`${lang === 'en' ? 'Product:' : 'Ürün Modeli:'} ${model.product.modelPart}`, M + 20, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Serial No:' : 'Seri No:'} ${model.product.serialPart}`, col2X, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Effective Stroke:' : 'Etkin Strok:'} ${model.product.strokePart}`, M + 20, y + 96);
  ctx.fillText(`${lang === 'en' ? 'Output Range:' : 'Çıkış Aralığı:'} ${model.product.rangeText}`, col2X, y + 96);
  ctx.fillText(`${lang === 'en' ? 'Frames / Samples:' : 'Kare / Örnek:'} ${model.frameRangeText} · ${model.sampleRangeText}`, M + 20, y + 126);
  ctx.fillText(`${lang === 'en' ? 'Nominal Window:' : 'Nominal Aralık:'} ${model.nominalRangeText}`, M + 20, y + 156);

  y += 200;

  // Selected inspection zone card (if present)
  if (model.highlightSection) {
    const hs = model.highlightSection;
    ctx.fillStyle = '#fef2f2';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.fillRect(M, y, W, 148);
    ctx.strokeRect(M, y, W, 148);

    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 23px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${hs.channelLabel} — ${hs.strokePositionText}`, M + 20, y + 34);

    ctx.fillStyle = '#1e293b';
    ctx.font = '19px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${lang === 'en' ? 'Finding:' : 'Bulgu Türü:'} ${hs.headline}   |   ${lang === 'en' ? 'Measured Deviation:' : 'Ölçülen Sapma:'} ${hs.deviationText}`, M + 20, y + 68);
    ctx.fillText(`${lang === 'en' ? 'Position Reliability:' : 'Konum Güvenilirliği:'} ${hs.reliabilityText}`, M + 20, y + 98);
    ctx.fillStyle = '#475569';
    ctx.font = '17px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${lang === 'en' ? 'Traceability:' : 'İzlenebilirlik:'} ${hs.traceabilityText}`, M + 20, y + 128);
    y += 170;
  }

  // High-DPI Dual Plot Image
  const plotImgH = heightPx > 2200 ? 790 : 760;
  const img = await renderDualPlotImage(Plotly, session, model.rangeX, {
    lang,
    lowerMode: model.lowerMode,
    highlight: model.highlightSection,
    cursorA: opts.cursorA,
    cursorB: opts.cursorB,
    heightPx: 620
  });
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.drawImage(img, M, y, W, plotImgH);
  ctx.strokeRect(M, y, W, plotImgH);
  y += plotImgH + 22;

  // Channel measurement summaries (2 columns)
  const cardW = (W - 22) / 2;
  const cardH = 180;
  for (let c = 0; c < 2; c++) {
    const ch = model.channels[c];
    const cx = M + c * (cardW + 22);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = c === 0 ? '#3b82f6' : '#d97706';
    ctx.lineWidth = 2;
    ctx.fillRect(cx, y, cardW, cardH);
    ctx.strokeRect(cx, y, cardW, cardH);

    ctx.fillStyle = c === 0 ? '#1d4ed8' : '#b45309';
    ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${ch.channelName} · ${ch.roleLabel}`, cx + 18, y + 30);

    ctx.fillStyle = '#0f172a';
    ctx.font = '17.5px "Segoe UI", Arial, sans-serif';
    const minStr = ch.minV !== null ? `${ch.minV.toFixed(3)} V` : '—';
    const maxStr = ch.maxV !== null ? `${ch.maxV.toFixed(3)} V` : '—';
    const fullPpStr = ch.ppMv !== null ? `${ch.ppMv.toFixed(0)} mV` : '—';
    const p90MedStr = ch.blockP90MedianMv !== null ? `${ch.blockP90MedianMv.toFixed(0)}` : '—';
    const p90P95Str = ch.blockP90P95Mv !== null ? `${ch.blockP90P95Mv.toFixed(0)}` : '—';
    const blkPpStr = ch.blockPpMaxMv !== null ? `${ch.blockPpMaxMv.toFixed(0)} mV` : '—';

    ctx.fillText(`Min: ${minStr} · Max: ${maxStr} · ${lang === 'en' ? 'Raw Span P-P:' : 'Ham Aralık P-P:'} ${fullPpStr}`, cx + 18, y + 62);
    ctx.fillText(`${ch.metricBasisLabel}: P5–P95 med ${p90MedStr} / P95 ${p90P95Str} mV · Blok maks P-P: ${blkPpStr}`, cx + 18, y + 92);
    ctx.fillText(`${lang === 'en' ? 'Scale / Step:' : 'Ölçek / Adım:'} ${ch.scaleText} · ${ch.resolutionText}`, cx + 18, y + 122);
    ctx.fillStyle = ch.role === 'noise' ? '#64748b' : '#0f766e';
    ctx.font = '16.5px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${lang === 'en' ? 'Position Metric:' : 'Konum Karşılığı:'} ${ch.equivMmText}`, cx + 18, y + 152);
  }
  y += cardH + 16;

  if (model.cursorInfo) {
    ctx.fillStyle = '#f0fdf4';
    ctx.strokeStyle = '#16a34a';
    ctx.fillRect(M, y, W, 74);
    ctx.strokeRect(M, y, W, 74);
    ctx.fillStyle = '#14532d';
    ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${model.cursorInfo.aLabel}   |   ${model.cursorInfo.bLabel}`, M + 18, y + 30);
    ctx.font = '18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(model.cursorInfo.deltaLabel, M + 18, y + 58);
    y += 92;
  }

  if (model.userNote) {
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#d97706';
    ctx.fillRect(M, y, W, 68);
    ctx.strokeRect(M, y, W, 68);
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${lang === 'en' ? 'Inspector Note:' : 'İnceleme Notu:'} ${model.userNote}`, M + 18, y + 40);
    y += 84;
  }

  // Limitations footer pinned near bottom
  const footY = heightPx - 110;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(M, footY, W, 82);
  ctx.fillStyle = '#475569';
  ctx.font = '16px "Segoe UI", Arial, sans-serif';
  drawWrappedText(ctx, `${lang === 'en' ? 'Limitations:' : 'Sınırlamalar:'} ${model.limitationsText}`, M + 16, footY + 26, W - 32, 22, 3);

  return canvas;
}

/**
 * Generate clean high-resolution PNG Blob for Visible / Selected / Full graph export.
 */
export async function generateEvidencePngBlob(Plotly, session, model, opts = {}) {
  const heightPx = model.highlightSection ? 1680 : 1520;
  const canvas = await renderEvidenceCanvas(Plotly, session, model, 1860, heightPx, opts);
  return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

/**
 * Generate clean 1-page A4 PDF Blob for single inspection region / evidence.
 */
export async function generateEvidencePdfBlob(Plotly, session, model, opts = {}) {
  const canvas = await renderEvidenceCanvas(Plotly, session, model, 1860, 2630, opts);
  const jpegBytes = dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.94));
  const pdfBytes = encodeImagesToPdfBytes(
    [{ jpegBytes, widthPx: 1860, heightPx: 2630 }],
    { title: `${model.title} — ${model.fileName}`, subject: model.scopeTitle }
  );
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

/**
 * Generate compact semi-automatic multi-section A4 Inspection Report PDF Blob (1 page if <=1 finding,
 * multi-page automatically paginated when >= 2 findings).
 */
export async function generateInspectionReportPdfBlob(Plotly, session, reportModel, opts = {}) {
  const pages = [];
  const W_PX = 1860;
  const H_PX = 2630;
  const M = 56;
  const CW = W_PX - M * 2;
  const lang = reportModel.lang;

  const createPageCanvas = pageNum => {
    const c = document.createElement('canvas');
    c.width = W_PX;
    c.height = H_PX;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W_PX, H_PX);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W_PX, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 31px "Segoe UI", Arial, sans-serif';
    ctx.fillText(reportModel.title, M, 46);
    ctx.font = '19px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`${reportModel.fileName} · ${reportModel.generatedAt}`, M, 82);
    ctx.fillText(`${lang === 'en' ? 'Page' : 'Sayfa'} ${pageNum}`, W_PX - M - 95, 82);
    return { canvas: c, ctx };
  };

  // --- PAGE 1 ---
  const p1 = createPageCanvas(1);
  const ctx = p1.ctx;
  let y = 132;

  // Section 1: Product & Recording Info
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.fillRect(M, y, CW, 160);
  ctx.strokeRect(M, y, CW, 160);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  ctx.fillText(lang === 'en' ? '1. Product & Recording Summary' : '1. Ürün ve Kayıt Bilgileri', M + 18, y + 32);
  ctx.font = '18px "Segoe UI", Arial, sans-serif';
  ctx.fillText(`${lang === 'en' ? 'Model:' : 'Model:'} ${reportModel.product.modelPart}   |   ${lang === 'en' ? 'Serial:' : 'Seri No:'} ${reportModel.product.serialPart}`, M + 18, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Stroke:' : 'Etkin Strok:'} ${reportModel.product.strokePart}   |   ${lang === 'en' ? 'Nominal Output:' : 'Çıkış Aralığı:'} ${reportModel.product.rangeText}`, M + 18, y + 96);
  ctx.fillText(`${lang === 'en' ? 'File:' : 'Dosya:'} ${reportModel.fileName} (${reportModel.recordingKind}, ${reportModel.frameCount} ${lang === 'en' ? 'frames' : 'kare'}, ${reportModel.samplesPerChannel.toLocaleString()} ${lang === 'en' ? 'samples/ch' : 'örnek/kn'})`, M + 18, y + 128);
  y += 176;

  // Section 2: Overview Waveform Scope
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  ctx.fillText(lang === 'en' ? '2. Overall Recording Waveform' : '2. Genel Waveform Görünümü', M, y + 22);
  y += 32;
  const overviewH = reportModel.items.length <= 1 ? 395 : 510;
  const ovImg = await renderDualPlotImage(Plotly, session, reportModel.overviewRangeX || getExtentBounds(session), {
    lang,
    lowerMode: opts.lowerMode || 'variation',
    heightPx: 500
  });
  ctx.drawImage(ovImg, M, y, CW, overviewH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(M, y, CW, overviewH);
  y += overviewH + 16;

  // Section 3: Channel Stability Summary (100% consistent with Main Screen & PNG cards, explicitly separating P5-P95, Raw P-P, Detrended P-P)
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  ctx.fillText(lang === 'en' ? '3. Channel Stability Summary' : '3. Kanal Bazlı Stabilite Özeti', M, y + 22);
  y += 30;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(M, y, CW, 166);
  ctx.strokeRect(M, y, CW, 166);
  for (let i = 0; i < 2; i++) {
    const cs = reportModel.channelStability[i];
    const ry = y + 32 + i * 76;
    ctx.fillStyle = i === 0 ? '#1d4ed8' : '#b45309';
    ctx.font = 'bold 18.5px "Segoe UI", Arial, sans-serif';
    const stepStr = cs.stepMv ? `${cs.stepMv} mV/LSB` : 'CSV';
    const spanPp = cs.fullRangeRawPpMv !== null ? `${cs.fullRangeRawPpMv.toFixed(0)} mV` : '—';
    const voltSpan = cs.fullMinV !== null && cs.fullMaxV !== null ? `${cs.fullMinV.toFixed(2)}–${cs.fullMaxV.toFixed(2)} V` : '—';
    ctx.fillText(`${cs.channelName} (${cs.roleLabel}) [${stepStr}] · ${voltSpan}`, M + 18, ry);
    ctx.fillStyle = '#1e293b';
    ctx.font = '17.5px "Segoe UI", Arial, sans-serif';
    const blkPpLabel = cs.metricKind === 'detrended' ? (lang === 'en' ? 'Detrended blk max P-P' : 'Trend arınd. blok maks P-P') : (lang === 'en' ? 'Raw blk max P-P' : 'Ham blok maks P-P');
    ctx.fillText(
      `${cs.metricBasisLabel} P5–P95: med ${cs.medianRippleMv.toFixed(0)} / P95 ${cs.p95RippleMv.toFixed(0)} mV · ${blkPpLabel}: ${cs.blockMaxPpMv.toFixed(0)} mV · ${lang === 'en' ? 'Full raw P-P' : 'Tüm aralık ham P-P'}: ${spanPp} · ${cs.equivText}`,
      M + 22,
      ry + 28
    );
  }
  y += 180;

  // Section 4: Stroke Map
  drawStrokeMapCanvas(ctx, M, y, CW, 178, reportModel.strokeCoverage, reportModel.spatialGroups, lang);
  y += 196;

  // Compact 1-page layout when <= 1 finding is selected!
  if (reportModel.items.length === 1) {
    const it = reportModel.items[0];
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
    ctx.fillText(lang === 'en' ? '5. Selected Finding & Zoomed Evidence' : '5. Seçili İnceleme Bölgesi ve Yakınlaştırılmış Grafik', M, y + 22);
    y += 32;

    const hl = it.representativeFinding ? { startX: it.representativeFinding.startX, endX: it.representativeFinding.endX } : null;
    const zoomImg = await renderDualPlotImage(Plotly, session, it.rangeX, {
      lang,
      lowerMode: opts.lowerMode || 'variation',
      highlight: hl,
      heightPx: 460
    });
    const zoomH = 420;
    ctx.drawImage(zoomImg, M, y, CW, zoomH);
    ctx.strokeStyle = '#ef4444';
    ctx.strokeRect(M, y, CW, zoomH);
    y += zoomH + 14;

    ctx.fillStyle = '#fef2f2';
    ctx.fillRect(M, y, CW, 165);
    ctx.strokeRect(M, y, CW, 165);
    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
    ctx.fillText(it.headline, M + 18, y + 30);
    ctx.fillStyle = '#1e293b';
    ctx.font = '18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(
      `${lang === 'en' ? 'Estimated Location:' : 'Tahmini Konum:'} ${it.positionLabel}   |   ${lang === 'en' ? 'Max Deviation:' : 'En Büyük Sapma:'} ${it.maxDeviationMv.toFixed(0)} mV`,
      M + 18,
      y + 62
    );
    const fWord = lang === 'en' ? 'Frame' : 'Kare';
    const fPref = lang === 'en' ? 'F' : 'K';
    const passTxt = it.passCountLabel || (it.passCount ? (lang === 'en' ? `${it.passCount} pass(es)` : `${it.passCount} geçiş`) : lang === 'en' ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi');
    ctx.fillText(
      `${lang === 'en' ? 'Repeatability:' : 'Tekrarlanma:'} ${it.occurrenceCount} ${lang === 'en' ? 'event(s)' : 'olay'} / ${passTxt}   |   ${lang === 'en' ? 'Reliability:' : 'Konum Güvenilirliği:'} ${it.reliabilityLabel}`,
      M + 18,
      y + 92
    );
    const t0 = it.traceabilityRows[0];
    if (t0) {
      ctx.fillStyle = '#475569';
      ctx.font = '16px "Segoe UI", Arial, sans-serif';
      ctx.fillText(
        `${lang === 'en' ? 'Traceability:' : 'İzlenebilirlik:'} ${fWord} ${t0.frameNumber} · #${t0.startSampleNumber}–${t0.endSampleNumber} · Nominal ${t0.startX.toFixed(3)}–${t0.endX.toFixed(3)} s` +
          (it.note ? ` · ${lang === 'en' ? 'Note:' : 'Not:'} ${it.note}` : ''),
        M + 18,
        y + 124
      );
    }
    if (it.disclaimer) {
      ctx.fillText(it.disclaimer.slice(0, 118), M + 18, y + 150);
    }
    y += 182;
  } else if (reportModel.items.length === 0) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(M, y, CW, 80);
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(M, y, CW, 80);
    ctx.fillStyle = '#475569';
    ctx.font = '18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(
      lang === 'en' ? '5. No individual finding was added to this summary report.' : '5. Bu rapora tekil bulgu seçilmeden genel özet oluşturuldu.',
      M + 18,
      y + 46
    );
    y += 96;
  }

  // Draw Evaluation + Limitations helper
  const drawEvaluationAndLimitations = (targetCtx, startY) => {
    let curY = startY;
    targetCtx.fillStyle = '#fffbeb';
    targetCtx.strokeStyle = '#d97706';
    targetCtx.lineWidth = 2;
    targetCtx.fillRect(M, curY, CW, 138);
    targetCtx.strokeRect(M, curY, CW, 138);
    targetCtx.fillStyle = '#92400e';
    targetCtx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
    targetCtx.fillText(
      `${lang === 'en' ? 'Technician Evaluation:' : 'Teknik Personel Değerlendirmesi:'} ${reportModel.assessmentLabel}`,
      M + 18,
      curY + 32
    );
    targetCtx.fillStyle = '#1e293b';
    targetCtx.font = '18px "Segoe UI", Arial, sans-serif';
    if (reportModel.technicianName) {
      targetCtx.fillText(`${lang === 'en' ? 'Inspector:' : 'Değerlendiren:'} ${reportModel.technicianName}`, M + 18, curY + 62);
    }
    drawWrappedText(
      targetCtx,
      `${lang === 'en' ? 'Notes:' : 'Değerlendirme Notu:'} ${reportModel.technicianNote || (lang === 'en' ? 'None recorded.' : 'Not girilmedi.')}`,
      M + 18,
      curY + (reportModel.technicianName ? 92 : 66),
      CW - 36,
      24,
      2
    );
    curY += 154;

    targetCtx.fillStyle = '#f1f5f9';
    targetCtx.fillRect(M, curY, CW, 152);
    targetCtx.fillStyle = '#334155';
    targetCtx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
    targetCtx.fillText(lang === 'en' ? 'Measurement & Analysis Limitations' : 'Ölçüm ve Analiz Sınırlamaları', M + 18, curY + 28);
    targetCtx.font = '15px "Segoe UI", Arial, sans-serif';
    let ly = curY + 54;
    for (const lim of reportModel.limitations) {
      targetCtx.fillText(`• ${lim}`, M + 18, ly);
      ly += 24;
    }
  };

  if (reportModel.items.length <= 1) {
    drawEvaluationAndLimitations(ctx, Math.min(y + 10, H_PX - 330));
    pages.push({
      jpegBytes: dataUrlToUint8Array(p1.canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: W_PX,
      heightPx: H_PX
    });
  } else {
    // Multi-page: finish Page 1 with Evaluation + Limitations summary box, then put 2 findings per subsequent page
    drawEvaluationAndLimitations(ctx, Math.min(y + 20, H_PX - 330));
    pages.push({
      jpegBytes: dataUrlToUint8Array(p1.canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: W_PX,
      heightPx: H_PX
    });

    for (let i = 0; i < reportModel.items.length; i += 2) {
      const pageIdx = Math.floor(i / 2) + 2;
      const pg = createPageCanvas(pageIdx);
      let py = 136;

      for (let slot = 0; slot < 2 && i + slot < reportModel.items.length; slot++) {
        const it = reportModel.items[i + slot];
        pg.ctx.fillStyle = '#0f172a';
        pg.ctx.font = 'bold 22px "Segoe UI", Arial, sans-serif';
        pg.ctx.fillText(`#${i + slot + 1} · ${it.headline}`, M, py + 24);
        py += 38;

        const hl = it.representativeFinding
          ? { startX: it.representativeFinding.startX, endX: it.representativeFinding.endX }
          : null;
        const zoomImg = await renderDualPlotImage(Plotly, session, it.rangeX, {
          lang,
          lowerMode: opts.lowerMode || 'variation',
          highlight: hl,
          heightPx: 480
        });
        pg.ctx.drawImage(zoomImg, M, py, CW, 560);
        pg.ctx.strokeStyle = '#ef4444';
        pg.ctx.strokeRect(M, py, CW, 560);
        py += 574;

        pg.ctx.fillStyle = '#f8fafc';
        pg.ctx.strokeStyle = '#cbd5e1';
        pg.ctx.fillRect(M, py, CW, 240);
        pg.ctx.strokeRect(M, py, CW, 240);
        pg.ctx.fillStyle = '#1e293b';
        pg.ctx.font = '18px "Segoe UI", Arial, sans-serif';
        pg.ctx.fillText(`${lang === 'en' ? 'Position:' : 'Konum:'} ${it.positionLabel}   |   ${lang === 'en' ? 'Reliability:' : 'Güvenilirlik:'} ${it.reliabilityLabel}`, M + 18, py + 34);
        const fPref = lang === 'en' ? 'F' : 'K';
        const evWord = lang === 'en' ? 'event(s)' : 'olay';
        const passTxt = it.passCountLabel || (it.passCount ? (lang === 'en' ? `${it.passCount} pass(es)` : `${it.passCount} geçiş`) : lang === 'en' ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi');
        pg.ctx.fillText(`${lang === 'en' ? 'Max Deviation:' : 'En Büyük Sapma:'} ${it.maxDeviationMv.toFixed(0)} mV   |   ${lang === 'en' ? 'Repeatability:' : 'Tekrar:'} ${it.occurrenceCount} ${evWord} / ${passTxt} (${it.directionsText})`, M + 18, py + 66);
        if (it.note) {
          pg.ctx.fillStyle = '#92400e';
          pg.ctx.fillText(`${lang === 'en' ? 'Inspector Note:' : 'İnceleme Notu:'} ${it.note}`, M + 18, py + 98);
        }
        pg.ctx.fillStyle = '#475569';
        pg.ctx.font = '16px "Segoe UI", Arial, sans-serif';
        const traceSummary = it.traceabilityRows
          .slice(0, 4)
          .map(r => `${fPref}${r.frameNumber}#${r.startSampleNumber}-${r.endSampleNumber}(${Math.round(r.measuredDeviationMv || 0)}mV)`)
          .join(' · ');
        pg.ctx.fillText(`${lang === 'en' ? 'Original Ranges:' : 'Orijinal Kayıt Aralıkları:'} ${traceSummary}${it.totalTracesCount > 4 ? ` (+${it.totalTracesCount - 4})` : ''}`, M + 18, py + 134);
        if (it.disclaimer) {
          drawWrappedText(pg.ctx, it.disclaimer, M + 18, py + 168, CW - 36, 22, 2);
        }
        py += 290;
      }

      pages.push({
        jpegBytes: dataUrlToUint8Array(pg.canvas.toDataURL('image/jpeg', 0.94)),
        widthPx: W_PX,
        heightPx: H_PX
      });
    }
  }

  const pdfBytes = encodeImagesToPdfBytes(pages, {
    title: reportModel.title,
    subject: `${reportModel.fileName} (${reportModel.assessmentLabel})`
  });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}
