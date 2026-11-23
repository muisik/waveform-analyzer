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
import { normalizeFindingPhoto } from './photo-crop.js';
import {
  getChannelRoleLabelText,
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
  return getChannelRoleLabelText(norm, lang, 'full');
}

function normalizeBrandConfig(raw) {
  const b = raw && typeof raw === 'object' ? raw : {};
  const hex = typeof b.headerColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.headerColor.trim())
    ? b.headerColor.trim()
    : '#0f172a';
  const h = Number(b.logoHeightPx);
  return {
    companyName: typeof b.companyName === 'string' ? b.companyName.trim().slice(0, 80) : '',
    logoDataUrl: typeof b.logoDataUrl === 'string' && b.logoDataUrl.startsWith('data:image/') ? b.logoDataUrl : '',
    logoHeightPx: Number.isFinite(h) ? Math.max(20, Math.min(36, Math.round(h))) : 26,
    showNameWithLogo: Boolean(b.showNameWithLogo),
    logoLightBg: Boolean(b.logoLightBg),
    headerColor: hex
  };
}

/**
 * Compute WCAG relative-luminance adaptive header theme tokens (Dark vs Light)
 * plus a razor-thin alpha-following logo contour so header controls and same-color logos
 * remain legible on any user-chosen color (including pure white or dark navy).
 *
 * ContextRail: TASK-0015
 * Invariant: Any header hex color deterministically derives contrasting text, control surfaces,
 * borders, PDF banner ink, and a subtle alpha-following thin logo outline without hiding content.
 */
export function computeHeaderTheme(hexColor) {
  const bg = typeof hexColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(hexColor.trim())
    ? hexColor.trim().toLowerCase()
    : '#0f172a';
  const r = parseInt(bg.slice(1, 3), 16);
  const g = parseInt(bg.slice(3, 5), 16);
  const b = parseInt(bg.slice(5, 7), 16);
  const lin = c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const isLight = luminance >= 0.34;

  if (isLight) {
    return {
      bg,
      luminance,
      isLight: true,
      mode: 'light',
      text: '#0f172a',
      muted: '#334155',
      border: 'rgba(15, 23, 42, 0.16)',
      surface: 'rgba(15, 23, 42, 0.06)',
      surfaceHover: 'rgba(15, 23, 42, 0.13)',
      ctrlBorder: 'rgba(15, 23, 42, 0.24)',
      ctrlText: '#0f172a',
      tabsBg: 'rgba(15, 23, 42, 0.07)',
      tabsBorder: 'rgba(15, 23, 42, 0.18)',
      tabText: '#334155',
      tabHoverBg: 'rgba(15, 23, 42, 0.12)',
      tabHoverText: '#0f172a',
      logoOutlineFilter:
        'drop-shadow(0.6px 0 0 rgba(15, 23, 42, 0.52)) ' +
        'drop-shadow(-0.6px 0 0 rgba(15, 23, 42, 0.52)) ' +
        'drop-shadow(0 0.6px 0 rgba(15, 23, 42, 0.52)) ' +
        'drop-shadow(0 -0.6px 0 rgba(15, 23, 42, 0.52))',
      logoBackingBg: 'rgba(15, 23, 42, 0.08)',
      logoBackingBorder: 'rgba(15, 23, 42, 0.18)',
      canvasTitle: '#0f172a',
      canvasSubtitle: '#475569',
      canvasBorder: '#cbd5e1'
    };
  }

  return {
    bg,
    luminance,
    isLight: false,
    mode: 'dark',
    text: '#f8fafc',
    muted: 'rgba(241, 245, 249, 0.84)',
    border: 'rgba(255, 255, 255, 0.16)',
    surface: 'rgba(255, 255, 255, 0.11)',
    surfaceHover: 'rgba(255, 255, 255, 0.20)',
    ctrlBorder: 'rgba(255, 255, 255, 0.26)',
    ctrlText: '#f1f5f9',
    tabsBg: 'rgba(15, 23, 42, 0.34)',
    tabsBorder: 'rgba(255, 255, 255, 0.22)',
    tabText: '#e2e8f0',
    tabHoverBg: 'rgba(255, 255, 255, 0.16)',
    tabHoverText: '#ffffff',
    logoOutlineFilter:
      'drop-shadow(0.6px 0 0 rgba(255, 255, 255, 0.64)) ' +
      'drop-shadow(-0.6px 0 0 rgba(255, 255, 255, 0.64)) ' +
      'drop-shadow(0 0.6px 0 rgba(255, 255, 255, 0.64)) ' +
      'drop-shadow(0 -0.6px 0 rgba(255, 255, 255, 0.64))',
    logoBackingBg: 'rgba(255, 255, 255, 0.94)',
    logoBackingBorder: 'rgba(255, 255, 255, 0.35)',
    canvasTitle: '#ffffff',
    canvasSubtitle: '#cbd5e1',
    canvasBorder: null
  };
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

  const rawModel = String(cfg.productModel || '').trim();
  const rawSerial = String(cfg.serialNumber || '').trim();
  const modelPart = rawModel || rawSerial || (lang === 'en' ? 'Unspecified' : 'Belirtilmedi');
  const serialPart = rawSerial || (lang === 'en' ? 'Unspecified' : 'Girilmedi');
  const modelSerialPart =
    rawModel && rawSerial && rawModel.toLowerCase() !== rawSerial.toLowerCase()
      ? `${rawModel} / ${rawSerial}`
      : rawSerial || rawModel || (lang === 'en' ? 'Unspecified' : 'Belirtilmedi');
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
    modelSerialPart,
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
    let pulseSpanText = '';
    if (typeof session.countPulsesInRange === 'function') {
      const ps = session.countPulsesInRange(a.nominalTimeSec, b.nominalTimeSec);
      if (ps && ps.activeChannels.length === 2) {
        const gapNote = ps.crossesFrameGap ? (lang === 'en' ? ' (in-frame sum)' : ' (kare içi toplam)') : '';
        pulseSpanText = lang === 'en'
          ? ` · Pulses: CH1 ${ps.counts[0]} / CH2 ${ps.counts[1]}${gapNote}`
          : ` · Darbe: CH1 ${ps.counts[0]} / CH2 ${ps.counts[1]}${gapNote}`;
      } else if (ps && ps.activeChannels.length === 1) {
        const ch = ps.activeChannels[0];
        const gapNote = ps.crossesFrameGap ? (lang === 'en' ? ' (in-frame sum)' : ' (kare içi toplam)') : '';
        pulseSpanText = lang === 'en'
          ? ` · Pulses (CH${ch + 1}): ${ps.counts[ch]}${gapNote}`
          : ` · Darbe (CH${ch + 1}): ${ps.counts[ch]}${gapNote}`;
      }
    }
    cursorInfo = {
      aLabel: `A: ${a.channelName} ${a.voltageV.toFixed(4)} V (${fPref}${a.frameNumber} #${a.sampleNumber})`,
      bLabel: `B: ${b.channelName} ${b.voltageV.toFixed(4)} V (${fPref}${b.frameNumber} #${b.sampleNumber})`,
      deltaLabel: `ΔV: ${dV >= 0 ? '+' : ''}${dV.toFixed(4)} V (${dMv >= 0 ? '+' : ''}${dMv.toFixed(1)} mV${lsbText}${eqText}) · Nominal Δt: ${(dT * 1000).toFixed(2)} ms${pulseSpanText}`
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
      ? 'Nominal time axis comes from oscilloscope window parameters and is NOT verified continuous real-time acquisition. Equivalent mm converts ONLY Position / Motion Output voltage variation; DC / Noise Monitor voltage is never converted to position error. Raw data preserved without smoothing.'
      : 'Nominal zaman ekseni osiloskop kare pencere ayarından türetilir ve kesintisiz fiziksel edinim zamanı olarak doğrulanmamıştır. Eşdeğer mm yalnızca Konum / Hareket Çıkışı için geçerlidir; Sabit / Gürültü kanalı gerilimi konum hatasına çevrilmez. Ham ölçüm değerleri yumuşatma yapılmadan korunmuştur.';

  const brand = normalizeBrandConfig(opts.brand);
  const titleText = brand.companyName ? `${brand.companyName} · Waveform Analyzer` : 'Waveform Analyzer';

  return {
    lang,
    scope,
    scopeTitle,
    title: titleText,
    brand,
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

  const items = reportItems.map(it => {
    const rehydrated = rehydrateReportItem(session, it, lang);
    delete rehydrated._origPhotoObjUrl;
    delete rehydrated._origPhotoMeta;
    rehydrated.photo = normalizeFindingPhoto(it && it.photo);
    return rehydrated;
  });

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

    const isPulse = role === CHANNEL_ROLES.PULSE;
    const pulseSum = isPulse && scan.pulseSummaries ? scan.pulseSummaries[c] : null;
    // Canonical consistency across Main Screen, Evidence PNG, and PDF Report:
    // Noise -> Raw block P5-P95 (median/P95) + Raw block max P-P; Wiper -> Detrended block P5-P95 + Detrended block max P-P;
    // Pulse -> Logic plateau ripple (excluding legitimate switching edges) + digital pulse summary.
    const p90MedMv = isPulse && pulseSum
      ? pulseSum.plateauP90MedMv
      : (base.canonicalP90MedMv ?? (isWiper ? base.medianQuadP90Mv : base.medianRawP90Mv));
    const p90P95Mv = isPulse && pulseSum
      ? pulseSum.plateauP90P95Mv
      : (base.canonicalP90P95Mv ?? (isWiper ? base.p95QuadP90Mv : base.p95RawP90Mv));
    const blockMaxPpMv = isPulse && pulseSum
      ? pulseSum.plateauMaxMv
      : (base.canonicalPpMaxMv ?? (visAll ? visAll.maxBlockPpMv : base.maxPpMv));
    const rawBlockPpMaxMv = base.maxRawPpMv ?? (visAll ? visAll.rawBlockPpMaxMv : null);
    const detrendedBlockPpMaxMv = base.maxQuadPpMv ?? (visAll ? visAll.detrendedBlockPpMaxMv : null);
    const metricBasisLabel = isPulse
      ? lang === 'en'
        ? 'Plateau ripple'
        : 'Plato dalgalanması'
      : isWiper
        ? lang === 'en'
          ? 'Detrended block (quadratic)'
          : 'Trend arındırılmış blok'
        : lang === 'en'
          ? 'Raw block'
          : 'Ham blok';
    const eqMed = isPulse && pulseSum
      ? {
          formattedText: lang === 'en'
            ? `${pulseSum.totalPulses} pulses · Duty ${pulseSum.medianDutyPct.toFixed(1)}%${pulseSum.quadrature && pulseSum.quadrature.active ? ` · ${pulseSum.quadrature.dirLabel}` : ''} (not mm)`
            : `${pulseSum.totalPulses} darbe · Duty %${pulseSum.medianDutyPct.toFixed(1)}${pulseSum.quadrature && pulseSum.quadrature.active ? ` · ${pulseSum.quadrature.dirLabel}` : ''} (mm çevrilmez)`
        }
      : isWiper
        ? (() => {
            const res = computeEquivalentPosition(p90MedMv, session.productConfig, 'wiper', lang, scan.provisionalRange);
            const hasStroke = Number.isFinite(Number(session.productConfig?.strokeMm)) && Number(session.productConfig.strokeMm) > 0;
            if (res.formattedText) {
              return {
                ...res,
                formattedText: hasStroke
                  ? res.formattedText
                  : `${res.formattedText} (${lang === 'en' ? 'stroke not set' : 'strok girilmedi'})`
              };
            }
            return {
              formattedText: hasStroke
                ? (lang === 'en' ? 'Span undetermined' : 'Çıkış aralığı belirsiz')
                : (lang === 'en' ? 'Stroke not set' : 'Strok girilmedi')
            };
          })()
        : { formattedText: lang === 'en' ? 'Not converted to mm' : 'mm konumuna çevrilmez' };

    return {
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      roleLabel: getRoleDisplay(role, lang),
      metricKind: isPulse ? 'pulse_plateau' : (isWiper ? 'detrended' : 'raw'),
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
      pulseSummary: pulseSum || null,
      equivText: eqMed.formattedText || '—'
    };
  });

  const limitations =
    lang === 'en'
      ? [
          'Software does NOT automatically classify products as pass or fail. Technician evaluation defaults to "Not evaluated".',
          'Estimated stroke percentages reflect Position / Motion Output electrical measurements; unmeasured stroke zones are NOT assumed healthy.',
          'DC / Noise Monitor signal fluctuations are never converted to millimeter errors because the test fixture transfer function is unverified.',
          'Nominal time is derived from oscilloscope frame parameters and does not prove continuous gap-free real-time capture.'
        ]
      : [
          'Yazılım otomatik olarak sağlam / arızalı kararı üretmez. Değerlendirme alanı varsayılan olarak "Değerlendirme yapılmadı" başlar.',
          'Tahmini strok yüzdeleri Konum / Hareket Çıkışı geriliminden hesaplanır; ölçüm kapsamı dışındaki strok bölgeleri sağlıklı olarak işaretlenmez.',
          'Test düzeneğinin elektriksel transfer fonksiyonu doğrulanmadığından Sabit / Gürültü Kanalı gerilimi milimetre konum hatasına çevrilmez.',
          'Nominal zaman ekseni osiloskop kare penceresinden hesaplanır ve kesintisiz fiziksel edinim kanıtı olarak sunulmaz.'
        ];

  const brand = normalizeBrandConfig(reportOpts.brand);
  const baseTitle = lang === 'en' ? 'Technical Waveform Inspection Report' : 'Teknik Waveform İnceleme Raporu';
  const cfg = session.productConfig || {};
  const activeRefName =
    session.referenceProfile && session.referenceProfile.name ? session.referenceProfile.name : '';

  return {
    lang,
    brand,
    title: brand.companyName ? `${brand.companyName} — ${baseTitle}` : baseTitle,
    reportSubtitle: baseTitle,
    generatedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    fileName: rec.name,
    recordingKind: rec.kind,
    frameCount: rec.frames.length,
    samplesPerChannel: session.totalSamplesPerChannel,
    nominalSpanSec: extentBounds[1] - extentBounds[0],
    overviewRangeX: extentBounds,
    product: prodSummary,
    analysisContext: {
      tolCh1Mv: Number.isFinite(Number(cfg.toleranceMvCh1)) && Number(cfg.toleranceMvCh1) > 0 ? Number(cfg.toleranceMvCh1) : null,
      tolCh2Mv: Number.isFinite(Number(cfg.toleranceMvCh2)) && Number(cfg.toleranceMvCh2) > 0 ? Number(cfg.toleranceMvCh2) : null,
      referenceName: activeRefName
    },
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

async function renderDualPlotDataUrl(Plotly, session, rangeX, opts = {}) {
  if (typeof document === 'undefined' || !Plotly) {
    throw new Error('Plotly veya DOM mevcut değil.');
  }
  const host = document.createElement('div');
  const widthPx = opts.widthPx || 1440;
  const heightPx = opts.heightPx || 620;
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${widthPx}px;height:${heightPx}px;background:#ffffff;pointer-events:none;`;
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
      width: widthPx,
      height: heightPx,
      margin: { l: 68, r: 22, t: 32, b: 46 },
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#ffffff',
      font: { color: '#0f172a', family: 'Segoe UI, Arial, sans-serif', size: 12 },
      legend: { orientation: 'h', x: 0, y: 1.09, bgcolor: 'rgba(255,255,255,0.9)' },
      xaxis: {
        anchor: 'y2',
        range: rangeX,
        title: { text: opts.lang === 'en' ? 'Nominal Time Axis (s) — scope window' : 'Nominal Zaman Ekseni (s) — kare penceresi', font: { size: 12 }, standoff: 6 },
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
        domain: [0.0, 0.37],
        autorange: true,
        title: {
          text: roles.every(r => r === CHANNEL_ROLES.PULSE)
            ? (opts.lang === 'en' ? 'Plateau Ripple (mV)' : 'Plato Dalgalanması (mV)')
            : (opts.lang === 'en' ? 'Fluctuation (mV)' : 'Dalgalanma (mV)'),
          font: { size: 12 }
        },
        gridcolor: '#e2e8f0',
        linecolor: '#94a3b8',
        mirror: true
      },
      shapes,
      annotations
    };

    await Plotly.newPlot(host, traces, layout, { staticPlot: true });
    return await Plotly.toImage(host, { format: 'png', width: widthPx, height: heightPx, scale: opts.scale || 2 });
  } finally {
    try {
      Plotly.purge(host);
    } catch (_) {}
    host.remove();
  }
}

async function renderDualPlotImage(Plotly, session, rangeX, opts = {}) {
  const dataUrl = await renderDualPlotDataUrl(Plotly, session, rangeX, opts);
  return await loadHtmlImage(dataUrl);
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
    ctx.textAlign = p === 100 ? 'right' : p === 0 ? 'left' : 'center';
    ctx.fillText(lbl, tx, barY + barH + 28);
  }
  ctx.textAlign = 'left';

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

  // Header band (adaptive dark/light contrast from WCAG luminance)
  const brand = normalizeBrandConfig(model.brand);
  const hTheme = computeHeaderTheme(brand.headerColor);
  ctx.fillStyle = hTheme.bg;
  ctx.fillRect(0, 0, widthPx, 118);
  if (hTheme.canvasBorder) {
    ctx.fillStyle = hTheme.canvasBorder;
    ctx.fillRect(0, 116, widthPx, 2);
  }
  ctx.fillStyle = hTheme.canvasTitle;
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.fillText(model.title, M, 50);
  ctx.font = '22px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = hTheme.canvasSubtitle;
  ctx.fillText(model.scopeTitle, M, 86);
  ctx.font = '20px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(model.generatedAt, widthPx - M, 50);
  ctx.fillText(`${model.fileName} (${model.recordingKind})`, widthPx - M, 86);
  ctx.textAlign = 'left';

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
  ctx.fillText(`${lang === 'en' ? 'Model / Serial:' : 'Model / Seri:'} ${model.product.modelSerialPart}`, M + 20, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Effective Stroke:' : 'Etkin Strok:'} ${model.product.strokePart}`, col2X, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Output Range:' : 'Çıkış Aralığı:'} ${model.product.rangeText}`, M + 20, y + 96);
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

  const totalPagesEst = reportModel.items.length <= 1 ? 1 : 1 + Math.ceil(reportModel.items.length / 2);

  const createPageCanvas = pageNum => {
    const c = document.createElement('canvas');
    c.width = W_PX;
    c.height = H_PX;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W_PX, H_PX);

    const brand = normalizeBrandConfig(reportModel.brand);
    const hTheme = computeHeaderTheme(brand.headerColor);
    ctx.fillStyle = hTheme.bg;
    ctx.fillRect(0, 0, W_PX, 108);
    if (hTheme.canvasBorder) {
      ctx.fillStyle = hTheme.canvasBorder;
      ctx.fillRect(0, 106, W_PX, 2);
    }
    ctx.fillStyle = hTheme.canvasTitle;
    ctx.font = 'bold 31px "Segoe UI", Arial, sans-serif';
    ctx.fillText(reportModel.title, M, 46);
    ctx.font = '19px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = hTheme.canvasSubtitle;
    ctx.fillText(`${reportModel.fileName} · ${reportModel.generatedAt}`, M, 82);
    ctx.textAlign = 'right';
    ctx.fillText(`${lang === 'en' ? 'Page' : 'Sayfa'} ${pageNum} / ${totalPagesEst}`, W_PX - M, 82);
    ctx.textAlign = 'left';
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
  ctx.fillText(`${lang === 'en' ? 'Model / Serial:' : 'Model / Seri:'} ${reportModel.product.modelSerialPart}   |   ${lang === 'en' ? 'Stroke:' : 'Etkin Strok:'} ${reportModel.product.strokePart}`, M + 18, y + 66);
  ctx.fillText(`${lang === 'en' ? 'Output Range:' : 'Çıkış Aralığı:'} ${reportModel.product.rangeText}`, M + 18, y + 96);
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

  const singleNoPhoto =
    reportModel.items.length === 0 ||
    (reportModel.items.length === 1 && !(reportModel.items[0].photo && reportModel.items[0].photo.dataUrl));

  if (singleNoPhoto) {
    drawEvaluationAndLimitations(ctx, Math.min(y + 10, H_PX - 330));
    pages.push({
      jpegBytes: dataUrlToUint8Array(p1.canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: W_PX,
      heightPx: H_PX
    });
  } else {
    // Multi-page: finish Page 1 with Evaluation + Limitations summary box, then flow findings cleanly vertically
    drawEvaluationAndLimitations(ctx, Math.min(y + 20, H_PX - 330));
    pages.push({
      jpegBytes: dataUrlToUint8Array(p1.canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: W_PX,
      heightPx: H_PX
    });

    let pageIdx = 2;
    let pg = createPageCanvas(pageIdx);
    let py = 130;

    for (let idx = 0; idx < reportModel.items.length; idx++) {
      const it = reportModel.items[idx];
      const hasPhoto = Boolean(it.photo && it.photo.dataUrl);
      const plotH = hasPhoto ? 410 : 465;
      const photoBandH = hasPhoto ? (it.photo.caption ? 470 : 436) : 0;
      const detailH = it.note ? 164 : 136;
      const neededH = 32 + plotH + photoBandH + 10 + detailH + 26;

      if (py > 130 && py + neededH > H_PX - 95) {
        pages.push({
          jpegBytes: dataUrlToUint8Array(pg.canvas.toDataURL('image/jpeg', 0.94)),
          widthPx: W_PX,
          heightPx: H_PX
        });
        pageIdx++;
        pg = createPageCanvas(pageIdx);
        py = 130;
      }

      pg.ctx.fillStyle = '#0f172a';
      pg.ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
      pg.ctx.fillText(`#${idx + 1} · ${it.headline}`, M, py + 22);
      py += 32;

      const hl = it.representativeFinding
        ? { startX: it.representativeFinding.startX, endX: it.representativeFinding.endX }
        : null;
      const zoomImg = await renderDualPlotImage(Plotly, session, it.rangeX, {
        lang,
        lowerMode: opts.lowerMode || 'variation',
        highlight: hl,
        widthPx: 1440,
        heightPx: 430
      });
      pg.ctx.drawImage(zoomImg, M, py, CW, plotH);
      pg.ctx.strokeStyle = '#ef4444';
      pg.ctx.strokeRect(M, py, CW, plotH);
      py += plotH;

      if (hasPhoto) {
        try {
          const pImg = await loadImageFromDataUrl(it.photo.dataUrl);
          pg.ctx.fillStyle = '#f8fafc';
          pg.ctx.strokeStyle = '#cbd5e1';
          pg.ctx.fillRect(M, py, CW, photoBandH);
          pg.ctx.strokeRect(M, py, CW, photoBandH);
          const pad = 16;
          const capSpace = it.photo.caption ? 34 : 0;
          const availH = photoBandH - pad * 2 - capSpace;
          const ratio = pImg.naturalWidth / Math.max(1, pImg.naturalHeight);
          let dh = availH;
          let dw = dh * ratio;
          if (dw > CW - pad * 4) {
            dw = CW - pad * 4;
            dh = dw / ratio;
          }
          const dx = M + (CW - dw) * 0.5;
          const dy = py + pad + (availH - dh) * 0.5;
          pg.ctx.fillStyle = '#ffffff';
          pg.ctx.fillRect(dx - 6, dy - 6, dw + 12, dh + 12);
          pg.ctx.strokeStyle = '#cbd5e1';
          pg.ctx.strokeRect(dx - 6, dy - 6, dw + 12, dh + 12);
          pg.ctx.drawImage(pImg, dx, dy, dw, dh);
          if (it.photo.caption) {
            pg.ctx.fillStyle = '#334155';
            pg.ctx.font = '16px "Segoe UI", Arial, sans-serif';
            const prevAlign = pg.ctx.textAlign;
            pg.ctx.textAlign = 'center';
            pg.ctx.fillText(it.photo.caption.slice(0, 120), M + CW * 0.5, py + photoBandH - 14);
            pg.ctx.textAlign = prevAlign;
          }
        } catch (_) {}
        py += photoBandH;
      }
      py += 10;

      pg.ctx.fillStyle = '#f8fafc';
      pg.ctx.strokeStyle = '#cbd5e1';
      pg.ctx.fillRect(M, py, CW, detailH);
      pg.ctx.strokeRect(M, py, CW, detailH);
      pg.ctx.fillStyle = '#1e293b';
      pg.ctx.font = '17.5px "Segoe UI", Arial, sans-serif';
      pg.ctx.fillText(`${lang === 'en' ? 'Position:' : 'Konum:'} ${it.positionLabel}   |   ${lang === 'en' ? 'Reliability:' : 'Güvenilirlik:'} ${it.reliabilityLabel}`, M + 16, py + 30);
      const fPref = lang === 'en' ? 'F' : 'K';
      const evWord = lang === 'en' ? 'event(s)' : 'olay';
      const passTxt = it.passCountLabel || (it.passCount ? (lang === 'en' ? `${it.passCount} pass(es)` : `${it.passCount} geçiş`) : lang === 'en' ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi');
      pg.ctx.fillText(`${lang === 'en' ? 'Max Deviation:' : 'En Büyük Sapma:'} ${it.maxDeviationMv.toFixed(0)} mV   |   ${lang === 'en' ? 'Repeatability:' : 'Tekrar:'} ${it.occurrenceCount} ${evWord} / ${passTxt} (${it.directionsText})`, M + 16, py + 58);
      let rowY = py + 86;
      if (it.note) {
        pg.ctx.fillStyle = '#92400e';
        pg.ctx.fillText(`${lang === 'en' ? 'Inspector Note:' : 'İnceleme Notu:'} ${it.note}`, M + 16, rowY);
        rowY += 28;
      }
      pg.ctx.fillStyle = '#475569';
      pg.ctx.font = '15.5px "Segoe UI", Arial, sans-serif';
      const traceSummary = it.traceabilityRows
        .slice(0, 4)
        .map(r => `${fPref}${r.frameNumber}#${r.startSampleNumber}-${r.endSampleNumber}(${Math.round(r.measuredDeviationMv || 0)}mV)`)
        .join(' · ');
      pg.ctx.fillText(`${lang === 'en' ? 'Original Ranges:' : 'Orijinal Kayıt Aralıkları:'} ${traceSummary}${it.totalTracesCount > 4 ? ` (+${it.totalTracesCount - 4})` : ''}`, M + 16, rowY);
      if (it.disclaimer) {
        drawWrappedText(pg.ctx, it.disclaimer, M + 16, rowY + 24, CW - 32, 20, 1);
      }
      py += detailH + 26;
    }

    pages.push({
      jpegBytes: dataUrlToUint8Array(pg.canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: W_PX,
      heightPx: H_PX
    });
  }

  const pdfBytes = encodeImagesToPdfBytes(pages, {
    title: reportModel.title,
    subject: `${reportModel.fileName} (${reportModel.assessmentLabel})`
  });
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

/**
 * ContextRail: TASK-0011
 * Invariant: Inspection report renders continuous-flow selectable vector HTML for native WebView2 PrintToPdfAsync / browser print with zero rasterized text.
 */
export async function renderPrintableReportInto(targetEl, Plotly, session, reportModel, opts = {}) {
  if (!targetEl || typeof document === 'undefined') {
    throw new Error('Printable report container is unavailable.');
  }
  const lang = reportModel.lang === 'en' ? 'en' : 'tr';
  const isEn = lang === 'en';
  const brand = normalizeBrandConfig(reportModel.brand);
  const lowerMode = opts.lowerMode || 'variation';

  // Render overview + zoomed finding plots as crisp high-DPI PNG data URLs
  const overviewDataUrl = await renderDualPlotDataUrl(
    Plotly,
    session,
    reportModel.overviewRangeX || getExtentBounds(session),
    { lang, lowerMode, widthPx: 1440, heightPx: 620, scale: 2 }
  );

  const findingPlotUrls = [];
  for (const it of reportModel.items || []) {
    const hl = it.representativeFinding
      ? { startX: it.representativeFinding.startX, endX: it.representativeFinding.endX }
      : null;
    const url = await renderDualPlotDataUrl(Plotly, session, it.rangeX, {
      lang,
      lowerMode,
      highlight: hl,
      widthPx: 1440,
      heightPx: 410,
      scale: 2
    });
    findingPlotUrls.push(url);
  }

  targetEl.replaceChildren();
  const hTheme = computeHeaderTheme(brand.headerColor);
  targetEl.dataset.prHeaderTheme = hTheme.mode;
  targetEl.style.setProperty('--pr-header-bg', hTheme.bg);
  targetEl.style.setProperty('--pr-header-text', hTheme.text);
  targetEl.style.setProperty('--pr-header-muted', hTheme.muted);
  targetEl.style.setProperty('--pr-header-border', hTheme.border);
  targetEl.style.setProperty('--pr-logo-outline', hTheme.logoOutlineFilter);
  targetEl.style.setProperty('--pr-logo-backing', hTheme.logoBackingBg);

  // Dynamic @page margin boxes for localized "Sayfa X / Y" / "Page X / Y" footer on every PDF page
  const escCssStr = s => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
  const footerBrandPrefix = brand.companyName ? `${brand.companyName} · Waveform Analyzer` : 'Waveform Analyzer';
  const footerLeftTxt = escCssStr(`${footerBrandPrefix} · ${reportModel.fileName}`);
  const pageWord = isEn ? 'Page ' : 'Sayfa ';
  const dynStyle = document.createElement('style');
  dynStyle.id = 'prDynamicPageStyle';
  dynStyle.textContent = `@page { size: A4 portrait; margin: 9mm 9mm 13mm 9mm; @bottom-left { content: "${footerLeftTxt}"; font: 7.5pt "Segoe UI", system-ui, Arial, sans-serif; color: #64748b; vertical-align: top; padding-top: 3mm; } @bottom-right { content: "${pageWord}" counter(page) " / " counter(pages); font: 600 8pt "Segoe UI", system-ui, Arial, sans-serif; color: #334155; vertical-align: top; padding-top: 3mm; } }`;
  targetEl.append(dynStyle);

  // Report Header Banner (Brand color + frameless/light-bg logo + company name)
  const header = createEl('header', 'pr-header');
  const hLeft = createEl('div', 'pr-header-left');
  if (brand.logoDataUrl) {
    const lWrap = createEl('span', 'pr-logo-wrap' + (brand.logoLightBg ? ' has-light-bg' : ''));
    const lImg = createEl('img', 'pr-logo-img');
    lImg.src = brand.logoDataUrl;
    lImg.alt = brand.companyName || 'Logo';
    lImg.style.height = `${Math.max(20, Math.min(36, brand.logoHeightPx))}px`;
    lWrap.append(lImg);
    hLeft.append(lWrap);
  }
  const titleBlock = createEl('div', 'pr-title-block');
  const brandLine = brand.companyName && (!brand.logoDataUrl || brand.showNameWithLogo)
    ? `${brand.companyName} · Waveform Analyzer`
    : 'Waveform Analyzer';
  titleBlock.append(createEl('div', 'pr-brand-name', brandLine));
  titleBlock.append(createEl('div', 'pr-report-title', reportModel.reportSubtitle || reportModel.title));
  hLeft.append(titleBlock);

  const hRight = createEl('div', 'pr-header-right');
  hRight.append(
    createEl('div', '', `${reportModel.fileName} (${reportModel.recordingKind})`),
    createEl('div', '', reportModel.generatedAt)
  );
  header.append(hLeft, hRight);
  targetEl.append(header);

  // Product & Recording Summary
  const sec1 = createEl('section', 'pr-section pr-section-keep');
  sec1.append(createEl('h2', 'pr-sec-title', isEn ? 'Product & Recording Summary' : 'Ürün ve Kayıt Bilgileri'));
  const metaBox = createEl('div', 'pr-meta-box');
  const addMeta = (lbl, val, span2 = false) => {
    const row = createEl('div', 'pr-meta-item' + (span2 ? ' span-2' : ''));
    row.append(createEl('span', 'pr-meta-lbl', lbl), createEl('span', 'pr-meta-val', val));
    metaBox.append(row);
  };
  addMeta(isEn ? 'Model / Serial:' : 'Model / Seri:', reportModel.product.modelSerialPart);
  addMeta(isEn ? 'Effective Stroke:' : 'Etkin Strok:', reportModel.product.strokePart);
  addMeta(
    isEn ? 'File / Frames:' : 'Dosya / Kare:',
    `${reportModel.fileName} (${reportModel.recordingKind}, ${reportModel.frameCount} ${isEn ? 'frames' : 'kare'}, ${reportModel.samplesPerChannel.toLocaleString(isEn ? 'en-US' : 'tr-TR')} ${isEn ? 'samples/ch' : 'örnek/kn'})`
  );
  const ctxInfo = reportModel.analysisContext || {};
  const tolParts = [];
  if (ctxInfo.tolCh1Mv) tolParts.push(`CH1 ${ctxInfo.tolCh1Mv} mV`);
  if (ctxInfo.tolCh2Mv) tolParts.push(`CH2 ${ctxInfo.tolCh2Mv} mV`);
  const modeStr = tolParts.length > 0
    ? `${isEn ? 'Manual Tol' : 'Manuel Tol'}: ${tolParts.join(' · ')}`
    : isEn ? 'Adaptive auto scan' : 'Otomatik adaptif tarama';
  const refStr = ctxInfo.referenceName ? ` · ${isEn ? 'Ref' : 'Ref'}: ${ctxInfo.referenceName}` : '';
  addMeta(isEn ? 'Analysis Mode:' : 'Analiz Modu:', `${modeStr}${refStr}`);
  addMeta(isEn ? 'Output Range:' : 'Çıkış Aralığı:', reportModel.product.rangeText, true);
  sec1.append(metaBox);
  targetEl.append(sec1);

  // Overall Waveform
  const sec2 = createEl('section', 'pr-section pr-section-keep');
  sec2.append(createEl('h2', 'pr-sec-title', isEn ? 'Overall Recording Waveform' : 'Genel Waveform Görünümü'));
  const ovFrame = createEl('div', 'pr-plot-frame');
  const ovImgEl = createEl('img', 'pr-plot-img pr-overview-img');
  ovImgEl.src = overviewDataUrl;
  ovImgEl.alt = isEn ? 'Overall recording waveform' : 'Genel kayıt grafiği';
  ovFrame.append(ovImgEl);
  sec2.append(ovFrame);
  targetEl.append(sec2);

  // Channel Stability Summary
  const sec3 = createEl('section', 'pr-section pr-section-keep');
  sec3.append(createEl('h2', 'pr-sec-title', isEn ? 'Channel Stability Summary' : 'Kanal Bazlı Stabilite Özeti'));
  const tbl = createEl('table', 'pr-stability-table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  const cols = isEn
    ? ['Channel & Role', 'Step / Voltage', 'Block P5–P95 (med / P95)', 'Block Max P-P', 'Full Raw P-P', 'Equiv. Position']
    : ['Kanal ve Rol', 'Adım / Gerilim', 'Blok P5–P95 (med / P95)', 'Blok Maks P-P', 'Tüm Aralık P-P', 'Konum Karşılığı'];
  for (const h of cols) hr.append(createEl('th', '', h));
  thead.append(hr);
  const tbody = document.createElement('tbody');
  for (let i = 0; i < (reportModel.channelStability || []).length; i++) {
    const cs = reportModel.channelStability[i];
    const tr = document.createElement('tr');
    const stepStr = cs.stepMv ? `${cs.stepMv} mV/LSB` : 'CSV';
    const voltSpan = cs.fullMinV !== null && cs.fullMaxV !== null ? `${cs.fullMinV.toFixed(2)}–${cs.fullMaxV.toFixed(2)} V` : '—';
    const spanPp = cs.fullRangeRawPpMv !== null ? `${cs.fullRangeRawPpMv.toFixed(0)} mV` : '—';
    tr.append(
      createEl('td', i === 0 ? 'pr-ch1' : 'pr-ch2', `${cs.channelName} (${cs.roleLabel})`),
      createEl('td', '', `${stepStr} · ${voltSpan}`),
      createEl('td', '', `${cs.metricBasisLabel}: ${cs.medianRippleMv.toFixed(0)} / ${cs.p95RippleMv.toFixed(0)} mV`),
      createEl('td', '', `${cs.blockMaxPpMv.toFixed(0)} mV`),
      createEl('td', '', spanPp),
      createEl('td', '', cs.equivText || '—')
    );
    tbody.append(tr);
  }
  tbl.append(thead, tbody);
  sec3.append(tbl);
  targetEl.append(sec3);

  // Pure HTML Stroke Map (Zero clipping, selectable text)
  const cov = reportModel.strokeCoverage;
  const isProv = Boolean(cov && cov.rangeSource === 'provisional_inferred');
  const isUndet = !cov || !cov.usable || cov.rangeSource === 'undetermined';
  const sec4 = createEl('section', 'pr-section pr-section-keep');
  const sCard = createEl('div', 'pr-stroke-card' + (isProv ? ' is-provisional' : ''));
  const mapTitle = isUndet
    ? isEn
      ? 'Stroke Inspection Map (Output Span Undetermined)'
      : 'Strok İnceleme Haritası (Çıkış Aralığı Belirlenemedi)'
    : isProv
      ? isEn
        ? 'Provisional Observed-Span Map (~0–100% Relative · Full Stroke Unverified)'
        : 'Geçici Gözlenen Aralık Haritası (~%0–100 Göreli · Tam Strok Doğrulanmadı)'
      : isEn
        ? 'Estimated Stroke Inspection Map (0–100% · Verified Output Span)'
        : 'Tahmini Strok İnceleme Haritası (%0–100 · Doğrulanmış Çıkış Aralığı)';
  sCard.append(createEl('div', 'pr-stroke-head', mapTitle));

  const bar = createEl('div', 'pr-stroke-bar');
  if (cov && cov.usable && cov.visitedBins) {
    const nBins = cov.binCount || cov.visitedBins.length;
    let runStart = -1;
    for (let i = 0; i <= nBins; i++) {
      const visited = i < nBins && Boolean(cov.visitedBins[i]);
      if (visited && runStart === -1) runStart = i;
      else if (!visited && runStart !== -1) {
        const seg = createEl('div', 'pr-stroke-cov');
        seg.style.left = `${(runStart / nBins) * 100}%`;
        seg.style.width = `${((i - runStart) / nBins) * 100}%`;
        bar.append(seg);
        runStart = -1;
      }
    }
  }
  for (const sg of reportModel.spatialGroups || []) {
    const p0 = Math.max(0, Math.min(100, sg.minPct));
    const p1 = Math.max(p0 + 1.2, Math.min(100, sg.maxPct));
    const bEl = createEl('div', `pr-stroke-band tier-${sg.priorityTier || 'medium'}`);
    bEl.style.left = `${p0}%`;
    bEl.style.width = `${Math.max(1.2, p1 - p0)}%`;
    bar.append(bEl);
  }
  sCard.append(bar);

  const ticks = createEl('div', 'pr-stroke-ticks');
  const strokeMm = cov && cov.strokeMm;
  for (let p = 0; p <= 100; p += 20) {
    let lbl;
    if (isProv) {
      const mmTag = strokeMm ? ` (${isEn ? 'prov. ~' : 'geçici ~'}${Math.round((strokeMm * p) / 100)} mm)` : '';
      lbl =
        p === 0
          ? isEn ? `~0% low${mmTag}` : `~%0 alt${mmTag}`
          : p === 100
            ? isEn ? `~100% high${mmTag}` : `~%100 üst${mmTag}`
            : isEn ? `~${p}%` : `~%${p}`;
    } else {
      lbl = isEn
        ? strokeMm ? `${p}% (${Math.round((strokeMm * p) / 100)} mm)` : `${p}%`
        : strokeMm ? `%${p} (${Math.round((strokeMm * p) / 100)} mm)` : `%${p}`;
    }
    ticks.append(createEl('span', '', lbl));
  }
  sCard.append(ticks);

  sCard.append(
    createEl(
      'div',
      'pr-stroke-note',
      isProv
        ? isEn
          ? 'NOTE: Provisional span from observed sweep ONLY (Vmin–Vmax not manually verified; full mechanical stroke % is not assumed).'
          : 'NOT: Kullanıcı Vmin–Vmax girmediğinden geçici gözlenen aralık gösterilir (tam mekanik strok % varsayılmaz).'
        : isEn
          ? 'Light blue = measured stroke span · Gray = unmeasured (NOT assumed healthy) · Red/Amber = inspection bands'
          : 'Açık mavi = ölçüm kapsanan aralık · Gri = ölçülmemiş (sağlıklı sayılmaz) · Kırmızı/Turuncu = inceleme bantları'
    )
  );
  sec4.append(sCard);
  targetEl.append(sec4);

  // Continuous-Flow Selected Inspection Regions (~3 cards per A4 page, numbered #1, #2, #3...)
  const sec5 = createEl('section', 'pr-section');
  sec5.append(
    createEl(
      'h2',
      'pr-sec-title',
      isEn
        ? `Inspection Findings & Zoomed Evidence (${(reportModel.items || []).length})`
        : `İnceleme Bulguları ve Yakınlaştırılmış Grafikler (${(reportModel.items || []).length})`
    )
  );

  if (!reportModel.items || reportModel.items.length === 0) {
    sec5.append(
      createEl(
        'div',
        'pr-meta-box',
        isEn
          ? 'No individual finding was queued; this is an overview-only technical summary.'
          : 'Bu rapora tekil bulgu seçilmeden genel özet oluşturuldu.'
      )
    );
  } else {
    const listWrap = createEl('div', 'pr-findings-list');
    const fPref = isEn ? 'F' : 'K';
    const evWord = isEn ? 'event(s)' : 'olay';
    reportModel.items.forEach((it, idx) => {
      const hasPhoto = Boolean(it.photo && it.photo.dataUrl);
      const card = createEl('article', 'pr-finding-card' + (hasPhoto ? ' has-photo' : ''));

      const fHead = createEl('div', 'pr-finding-head');
      fHead.append(
        createEl('span', '', `#${idx + 1} · ${it.headline}`),
        createEl('span', 'pr-finding-dev-pill', `${Math.round(it.maxDeviationMv || 0)} mV`)
      );

      const fPlot = createEl('div', 'pr-finding-plot');
      const fImg = createEl('img', 'pr-finding-img');
      fImg.src = findingPlotUrls[idx];
      fImg.alt = `#${idx + 1} ${it.headline}`;
      fPlot.append(fImg);

      let photoBand = null;
      if (hasPhoto) {
        photoBand = createEl('div', 'pr-finding-photo-band');
        const presetCls =
          it.photo.presetId === '16:9'
            ? ' preset-169'
            : it.photo.presetId === '1:1'
              ? ' preset-11'
              : '';
        const photoBox = createEl('div', `pr-finding-photo-box${presetCls}`);
        const photoImg = createEl('img', 'pr-finding-photo-img');
        photoImg.src = it.photo.dataUrl;
        photoImg.alt = it.photo.caption || `#${idx + 1} ${isEn ? 'Inspection photo' : 'İnceleme fotoğrafı'}`;
        photoBox.append(photoImg);
        photoBand.append(photoBox);
        if (it.photo.caption) {
          photoBand.append(createEl('div', 'pr-finding-photo-caption', it.photo.caption));
        }
      }

      const fDetails = createEl('div', 'pr-finding-details');
      const passTxt =
        it.passCountLabel ||
        (it.passCount
          ? isEn ? `${it.passCount} pass(es)` : `${it.passCount} geçiş`
          : isEn ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi');

      const row1 = createEl('div', 'pr-finding-row');
      row1.append(
        createEl('span', '', `${isEn ? 'Position:' : 'Konum:'} ${it.positionLabel}`),
        createEl('span', '', `|  ${isEn ? 'Reliability:' : 'Güvenilirlik:'} ${it.reliabilityLabel}`),
        createEl('span', '', `|  ${isEn ? 'Repeat:' : 'Tekrar:'} ${it.occurrenceCount} ${evWord} / ${passTxt}${it.directionsText && it.directionsText !== '—' ? ` (${it.directionsText})` : ''}`)
      );
      fDetails.append(row1);

      if (it.note) {
        fDetails.append(
          createEl('div', 'pr-finding-note', `${isEn ? 'Inspector Note:' : 'İnceleme Notu:'} ${it.note}`)
        );
      }

      const traceSummary = (it.traceabilityRows || [])
        .slice(0, 5)
        .map(r => `${fPref}${r.frameNumber}#${r.startSampleNumber}-${r.endSampleNumber} (${Math.round(r.measuredDeviationMv || 0)} mV)`)
        .join(' · ');
      const extraCnt = (it.totalTracesCount || 0) > 5 ? ` (+${it.totalTracesCount - 5})` : '';
      fDetails.append(
        createEl(
          'div',
          'pr-finding-trace',
          `${isEn ? 'Original Ranges:' : 'Orijinal Kayıt Aralıkları:'} ${traceSummary}${extraCnt}` +
            (it.disclaimer ? ` — ${it.disclaimer}` : '')
        )
      );

      if (photoBand) card.append(fHead, fPlot, photoBand, fDetails);
      else card.append(fHead, fPlot, fDetails);
      listWrap.append(card);
    });
    sec5.append(listWrap);
  }
  targetEl.append(sec5);

  // Conclusion, Technician Evaluation & Measurement Limitations (Continuous flow, kept together)
  const sec6 = createEl('section', 'pr-section pr-section-keep');
  sec6.append(createEl('h2', 'pr-sec-title', isEn ? 'Conclusion & Evaluation' : 'Sonuç ve Değerlendirme'));
  const evalBox = createEl('div', 'pr-eval-box');
  evalBox.append(
    createEl(
      'div',
      'pr-eval-title',
      `${isEn ? 'Technician Evaluation:' : 'Teknik Personel Değerlendirmesi:'} ${reportModel.assessmentLabel}`
    )
  );
  if (reportModel.technicianName) {
    evalBox.append(createEl('div', '', `${isEn ? 'Inspector:' : 'Değerlendiren:'} ${reportModel.technicianName}`));
  }
  evalBox.append(
    createEl(
      'div',
      '',
      `${isEn ? 'Notes:' : 'Değerlendirme Notu:'} ${reportModel.technicianNote || (isEn ? 'None recorded.' : 'Not girilmedi.')}`
    )
  );

  const limBox = createEl('div', 'pr-limits-box');
  limBox.append(
    createEl('div', 'pr-limits-title', isEn ? 'Measurement & Analysis Limitations' : 'Ölçüm ve Analiz Sınırlamaları')
  );
  const ul = document.createElement('ul');
  for (const lim of reportModel.limitations || []) {
    ul.append(createEl('li', '', lim));
  }
  limBox.append(ul);

  const endRule = createEl(
    'div',
    'pr-end-rule',
    isEn
      ? `End of Report · ${reportModel.fileName} · ${reportModel.generatedAt}`
      : `Rapor Sonu · ${reportModel.fileName} · ${reportModel.generatedAt}`
  );

  sec6.append(evalBox, limBox, endRule);
  targetEl.append(sec6);

  // Wait until every embedded data-URI <img> has finished decoding before printing!
  const imgs = Array.from(targetEl.querySelectorAll('img'));
  await Promise.all(
    imgs.map(im =>
      im.complete
        ? Promise.resolve()
        : new Promise(res => {
            im.onload = () => res();
            im.onerror = () => res();
          })
    )
  );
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
