/**
 * Healthy Reference Profiles & Wiper Voltage-to-Stroke Geometry (Sections 6 & 7)
 *
 * Principles:
 *   - Linear potentiometer relation applies strictly to the Wiper Output (`wiper`) channel:
 *       DeltaV = Vspan * Deltax / L
 *       Deltax = DeltaV * L / Vspan
 *   - Noise channel voltage is NEVER directly converted into mechanical position error because its
 *     electrical coupling scheme and transfer function are unverified.
 *   - Provides an extensible structure to create, compare, and store healthy baseline profiles per product/stroke.
 */

import {
  normalizeLang,
  formatEquivPositionText,
  formatResolvedRangeLabel
} from '../i18n/translations.js';

/**
 * Resolve effective Wiper voltage span [vMinV, vMaxV] cleanly without guessing unverified limits.
 * User-entered Vmin/Vmax (or legacy fullScaleV) takes priority; provisionalRange is marked explicitly.
 */
export function resolveVoltageSpanConfig(productConfig, provisionalRange = null, lang = 'tr') {
  const l = normalizeLang(lang);
  const cfg = productConfig || {};
  const hasMin = cfg.vMinV !== null && cfg.vMinV !== undefined && Number.isFinite(Number(cfg.vMinV));
  const hasMax = cfg.vMaxV !== null && cfg.vMaxV !== undefined && Number.isFinite(Number(cfg.vMaxV));
  const strokeMm = Number.isFinite(Number(cfg.strokeMm)) && Number(cfg.strokeMm) > 0 ? Number(cfg.strokeMm) : null;
  const strokeReversed = Boolean(cfg.strokeReversed);

  if (hasMin && hasMax && Number(cfg.vMaxV) > Number(cfg.vMinV)) {
    const vMinV = Number(cfg.vMinV);
    const vMaxV = Number(cfg.vMaxV);
    const res = {
      usable: true,
      vMinV,
      vMaxV,
      vSpanV: vMaxV - vMinV,
      strokeMm,
      strokeReversed,
      rangeSource: 'user_verified'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  const fsV = Number(cfg.fullScaleV);
  if (Number.isFinite(fsV) && fsV > 0) {
    const vMinV = hasMin ? Number(cfg.vMinV) : 0;
    const vMaxV = vMinV + fsV;
    const res = {
      usable: true,
      vMinV,
      vMaxV,
      vSpanV: fsV,
      strokeMm,
      strokeReversed,
      rangeSource: 'user_verified'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  if (provisionalRange && provisionalRange.usable && Number.isFinite(provisionalRange.vSpanV) && provisionalRange.vSpanV > 0) {
    const res = {
      usable: true,
      vMinV: provisionalRange.vMinV,
      vMaxV: provisionalRange.vMaxV,
      vSpanV: provisionalRange.vSpanV,
      strokeMm,
      strokeReversed,
      rangeSource: 'provisional_inferred'
    };
    res.rangeLabel = formatResolvedRangeLabel(res, l);
    return res;
  }

  const res = {
    usable: false,
    vMinV: null,
    vMaxV: null,
    vSpanV: null,
    strokeMm,
    strokeReversed,
    rangeSource: 'undetermined'
  };
  res.rangeLabel = formatResolvedRangeLabel(res, l);
  return res;
}

/**
 * Compute %FS and equivalent position fluctuation (mm) ONLY when applicable (Wiper role).
 */
export function computeEquivalentPosition(deltaMv, productConfig, channelRole = 'wiper', lang = 'tr') {
  const l = normalizeLang(lang);
  if (channelRole === 'noise' || channelRole === 'reference') {
    return {
      pctFs: null,
      equivMm: null,
      exceedsTolerance: false,
      suppressedForRole: true,
      formattedText: ''
    };
  }

  if (!productConfig || !Number.isFinite(deltaMv)) {
    return { pctFs: null, equivMm: null, exceedsTolerance: false, suppressedForRole: false, formattedText: '' };
  }
  const resolved = resolveVoltageSpanConfig(productConfig, null, l);
  const fsV = resolved.usable ? resolved.vSpanV : Number(productConfig.fullScaleV);
  const strokeMm = Number(productConfig.strokeMm);
  const tolMv = Number(productConfig.toleranceMv);

  const hasFs = Number.isFinite(fsV) && fsV > 0;
  const hasStroke = Number.isFinite(strokeMm) && strokeMm > 0;
  const hasTol = Number.isFinite(tolMv) && tolMv > 0;

  const pctFs = hasFs ? (deltaMv / (fsV * 1000)) * 100 : null;
  const equivMm = hasFs && hasStroke ? (deltaMv / (fsV * 1000)) * strokeMm : null;
  const exceedsTolerance = hasTol ? deltaMv > tolMv : false;

  return {
    pctFs,
    equivMm,
    exceedsTolerance,
    suppressedForRole: false,
    formattedText: formatEquivPositionText({ pctFs, equivMm, exceedsTolerance, tolMv: hasTol ? tolMv : null }, l)
  };
}

/**
 * Estimate stroke position & percentage for a Wiper voltage value without silently clamping out-of-range values.
 * Formula: PositionPercent = 100 * (V - Vmin) / (Vmax - Vmin) (or reversed: 100 * (Vmax - V) / (Vmax - Vmin)).
 * @param {number} voltageV
 * @param {Object} productConfig
 * @param {Object | null} [provisionalRange=null]
 * @param {string} [lang='tr']
 */
export function estimateStrokePosition(voltageV, productConfig, provisionalRange = null, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!Number.isFinite(voltageV)) {
    return {
      pctStroke: null,
      estMm: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      label: ''
    };
  }

  const resolved = resolveVoltageSpanConfig(productConfig, provisionalRange, l);
  if (!resolved.usable) {
    return {
      pctStroke: null,
      estMm: null,
      outOfRange: null,
      rangeSource: 'undetermined',
      label: ''
    };
  }

  const rawRatio = resolved.strokeReversed
    ? (resolved.vMaxV - voltageV) / resolved.vSpanV
    : (voltageV - resolved.vMinV) / resolved.vSpanV;
  const pctStroke = rawRatio * 100;
  const outOfRange = pctStroke < -0.05 ? 'below' : pctStroke > 100.05 ? 'above' : null;
  const estMm = resolved.strokeMm !== null ? (resolved.strokeMm * pctStroke) / 100 : null;

  const provisionalPrefix =
    resolved.rangeSource === 'provisional_inferred'
      ? l === 'en'
        ? 'Provisional ~'
        : 'Geçici ~'
      : l === 'en'
        ? 'Approx. '
        : 'Yaklaşık ';
  const oorTag = outOfRange ? (l === 'en' ? ' [Out of range]' : ' [Aralık dışı]') : '';
  const pctStr = l === 'en' ? `${pctStroke.toFixed(1).replace(/\.0$/, '')}%` : `%${pctStroke.toFixed(1).replace(/\.0$/, '')}`;
  const mmStr = estMm !== null ? ` / ${estMm.toFixed(1).replace(/\.0$/, '')} mm` : '';
  const wordStroke = l === 'en' ? 'stroke' : 'strok';

  return {
    pctStroke,
    estMm,
    outOfRange,
    rangeSource: resolved.rangeSource,
    vMinV: resolved.vMinV,
    vMaxV: resolved.vMaxV,
    strokeReversed: resolved.strokeReversed,
    label: `${provisionalPrefix}${pctStr} ${wordStroke}${mmStr}${oorTag}`
  };
}

function channelSummaryFromBaselines(channelIndex, base, role) {
  if (!base) return null;
  return {
    channelIndex,
    role,
    stepMv: base.typicalStepMv ?? null,
    medianP90Mv: base.medianP90Mv,
    p95P90Mv: base.p95P90Mv,
    medianQuadP90Mv: base.medianQuadP90Mv,
    p95QuadP90Mv: base.p95QuadP90Mv,
    medianPpMv: base.medianPpMv,
    p95PpMv: base.p95PpMv,
    maxPpMv: base.maxPpMv
  };
}

/**
 * Build an extensible Healthy Reference Profile directly from a verified healthy RecordingSession.
 * Users can save verified reference measurements per family/stroke/resistance/test setup.
 */
export function buildReferenceProfileFromSession(session, meta = {}) {
  const rec = session.recording;
  const roles = session.effectiveRoles;
  const baselines = (session.candidateScan && session.candidateScan.channelBaselines) || [];

  let noiseStats = null;
  let wiperStats = null;
  for (let c = 0; c < 2; c++) {
    const r = roles[c];
    const sum = channelSummaryFromBaselines(c, baselines[c], r);
    if (!sum) continue;
    if (r === 'noise' || r === 'reference') noiseStats = sum;
    else if (r === 'wiper') wiperStats = sum;
  }

  return {
    schemaVersion: 1,
    id: meta.id || `ref_${rec.fingerprint}_${Date.now()}`,
    name: meta.name || `${rec.name.replace(/\.[^.]+$/, '')}${meta.strokeMm ? ' · ' + meta.strokeMm + ' mm' : ''}`.trim(),
    strokeMm: Number.isFinite(Number(meta.strokeMm)) ? Number(meta.strokeMm) : session.productConfig?.strokeMm || null,
    fullScaleV: Number.isFinite(Number(meta.fullScaleV)) ? Number(meta.fullScaleV) : session.productConfig?.fullScaleV || null,
    testProfile: meta.testProfile || 'Standart 50 ms/div, DC/Noise kontrol',
    sourceRecordingName: rec.name,
    sourceFingerprint: rec.fingerprint,
    createdAt: new Date().toISOString(),
    noiseStats,
    wiperStats
  };
}

/**
 * Serialize a Healthy Reference Profile to portable JSON for archiving/sharing across benches.
 */
export function exportReferenceProfileJson(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new Error('Reference profile object is required.');
  }
  return JSON.stringify(
    {
      wfReferenceProfile: 1,
      ...profile
    },
    null,
    2
  );
}

/**
 * Validate and import a Healthy Reference Profile from exported JSON text.
 */
export function parseImportedReferenceProfile(jsonText, overrideName = '', lang = 'tr') {
  const l = normalizeLang(lang);
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ''));
  } catch (err) {
    throw new Error(l === 'en' ? `Invalid reference JSON file: ${err.message}` : `Geçersiz referans JSON dosyası: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(l === 'en' ? 'Reference JSON must be an object.' : 'Referans JSON bir nesne olmalıdır.');
  }
  const hasStats =
    (parsed.noiseStats && typeof parsed.noiseStats === 'object') ||
    (parsed.wiperStats && typeof parsed.wiperStats === 'object');
  if (!hasStats) {
    throw new Error(
      l === 'en'
        ? 'Reference profile JSON does not contain channel baseline statistics (noiseStats / wiperStats).'
        : 'Referans profili JSON içinde kanal referans istatistikleri (noiseStats / wiperStats) bulunamadı.'
    );
  }
  const cleanName = String(overrideName || parsed.name || '').trim() || (l === 'en' ? 'Imported Reference' : 'İçe Aktarılan Referans');
  const strokeNum = Number(parsed.strokeMm);
  const fsNum = Number(parsed.fullScaleV);
  return {
    schemaVersion: 1,
    id: `ref_imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    strokeMm: Number.isFinite(strokeNum) && strokeNum > 0 ? strokeNum : null,
    fullScaleV: Number.isFinite(fsNum) && fsNum > 0 ? fsNum : null,
    testProfile: typeof parsed.testProfile === 'string' ? parsed.testProfile : '',
    sourceRecordingName: typeof parsed.sourceRecordingName === 'string' ? parsed.sourceRecordingName : cleanName,
    sourceFingerprint: typeof parsed.sourceFingerprint === 'string' ? parsed.sourceFingerprint : 'imported',
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
    noiseStats: parsed.noiseStats || null,
    wiperStats: parsed.wiperStats || null
  };
}

/**
 * Evaluate Layer B (Comparison against selected Verified Healthy Reference Profile).
 */
export function evaluateAgainstReferenceProfile(channelBaselines, effectiveRoles, referenceProfile, productConfig, lang = 'tr') {
  const l = normalizeLang(lang);
  const strokeMm = Number(productConfig && productConfig.strokeMm);
  const isLongStroke = Number.isFinite(strokeMm) && strokeMm >= 300;

  if (!referenceProfile) {
    return {
      hasReference: false,
      status: 'unverified_no_reference',
      label: l === 'en' ? 'No verified reference profile selected' : 'Doğrulanmış referans profili seçilmedi',
      detail:
        isLongStroke
          ? l === 'en'
            ? `Long-stroke product (${strokeMm} mm) — inspect if persistent elevated ripple exists; no fault decision is made without a verified healthy reference.`
            : `Uzun stroklu ürün (${strokeMm} mm) — kalıcı yüksek dalgalanma varsa incelenmelidir; ancak doğrulanmış sağlam referans profili olmadan kesin arıza kararı üretilmez.`
          : l === 'en'
            ? 'No verified healthy reference measurement is loaded for this product family/stroke; analysis relies on in-recording adaptive stability (Layer A).'
            : 'Bu ürün ailesi ve strok grubu için doğrulanmış sağlam referans ölçümü yüklü değil; analiz yalnızca kayıt içi adaptif stabilite (Katman A) temelinde çalıştı.',
      comparisons: []
    };
  }

  const comparisons = [];
  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const base = channelBaselines[c];
    if (!base) continue;
    const refStats =
      role === 'noise' || role === 'reference'
        ? referenceProfile.noiseStats
        : role === 'wiper'
          ? referenceProfile.wiperStats
          : null;

    if (!refStats) continue;

    const currentMed = role === 'wiper' ? base.medianQuadP90Mv : base.medianRawP90Mv ?? base.medianP90Mv;
    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : refStats.medianP90Mv;
    const currentP95 = role === 'wiper' ? base.p95QuadP90Mv : base.p95P90Mv;
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : refStats.p95P90Mv;

    const effRefMed = Math.max(refMed || 0, refStats.stepMv ? refStats.stepMv * 0.8 : 20, 15);
    const effRefP95 = Math.max(refP95 || 0, effRefMed * 1.2);
    const ratioMed = currentMed / effRefMed;
    const ratioP95 = currentP95 / effRefP95;
    const scaleMismatch =
      refStats.stepMv && base.typicalStepMv && Math.abs(refStats.stepMv - base.typicalStepMv) > 1e-6;

    let state = 'within_reference';
    let elevReason = null;
    let stateLabel = l === 'en' ? 'Matches reference band' : 'Referans bandıyla uyumlu';
    if (ratioP95 >= 1.8 && currentP95 - effRefP95 >= 40) {
      state = 'elevated_vs_reference';
      elevReason = 'p95';
      stateLabel = l === 'en' ? `${ratioP95.toFixed(2)}× above ref P95` : `Referans P95 değerinin ${ratioP95.toFixed(2)}× üzerinde`;
    } else if (ratioMed >= 1.5 && currentMed - effRefMed >= 30) {
      state = 'elevated_vs_reference';
      elevReason = 'med';
      stateLabel = l === 'en' ? `${ratioMed.toFixed(2)}× above ref median` : `Referans medyanının ${ratioMed.toFixed(2)}× üzerinde`;
    }

    comparisons.push({
      channelIndex: c,
      channelName: `CH${c + 1}`,
      role,
      currentMedMv: currentMed,
      refMedMv: refMed,
      currentP95Mv: currentP95,
      refP95Mv: refP95,
      ratioMed,
      ratioP95,
      scaleMismatch,
      currentStepMv: base.typicalStepMv,
      refStepMv: refStats.stepMv,
      state,
      elevReason,
      stateLabel
    });
  }

  const anyElevated = comparisons.some(x => x.state === 'elevated_vs_reference');
  return {
    hasReference: true,
    profileName: referenceProfile.name,
    status: anyElevated ? 'elevated_vs_reference' : 'within_reference',
    label: anyElevated
      ? l === 'en'
        ? `Diverges from reference (${referenceProfile.name})`
        : `Referans profilinden ayrışma (${referenceProfile.name})`
      : l === 'en'
        ? `Matches reference (${referenceProfile.name})`
        : `Referans profiliyle uyumlu (${referenceProfile.name})`,
    detail: comparisons
      .map(
        x =>
          `${x.channelName}: med ${x.currentMedMv.toFixed(0)} vs ref ${x.refMedMv.toFixed(0)} mV (${x.stateLabel})` +
          (x.scaleMismatch
            ? l === 'en'
              ? ` [Note: different step ${x.currentStepMv} vs ${x.refStepMv} mV]`
              : ` [Not: farklı adım ${x.currentStepMv} vs ${x.refStepMv} mV]`
            : '')
      )
      .join(' · '),
    comparisons
  };
}

/**
 * Detect localized contiguous block zones exceeding a selected healthy reference profile.
 * Merges consecutive exceeding blocks strictly inside the same frame.
 */
export function detectReferenceDeviationZones(blockMetrics, effectiveRoles, referenceProfile) {
  if (!referenceProfile || !Array.isArray(blockMetrics)) return [];
  const zones = [];

  for (let c = 0; c < 2; c++) {
    const role = effectiveRoles[c];
    const refStats =
      role === 'noise' || role === 'reference'
        ? referenceProfile.noiseStats
        : role === 'wiper'
          ? referenceProfile.wiperStats
          : null;
    const blocks = blockMetrics[c];
    if (!refStats || !Array.isArray(blocks) || !blocks.length) continue;

    const refMed = role === 'wiper' ? refStats.medianQuadP90Mv : refStats.medianP90Mv;
    const refP95 = role === 'wiper' ? refStats.p95QuadP90Mv : refStats.p95P90Mv;
    const refBaseFloor = Math.max(refMed || 0, refStats.stepMv ? refStats.stepMv * 0.8 : 20, 15);
    const refLimitMv = Math.max((refP95 || refBaseFloor) * 1.3, refBaseFloor + 45, 50);

    let active = null;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const spreadMv = role === 'wiper' ? b.quadP90Mv : b.rawP90Mv;
      const ppMv = role === 'wiper' ? b.quadPpMv : b.rawPpMv;
      if (spreadMv < refLimitMv) {
        if (active) {
          zones.push(active);
          active = null;
        }
        continue;
      }

      const ratio = spreadMv / refBaseFloor;
      if (active && active.frameIndex === b.frameIndex && b.startSampleIndex <= active.endSampleIndex + 65) {
        active.endSampleIndex = b.endSampleIndex;
        active.endSampleNumber = b.endSampleNumber;
        active.endX = b.endX;
        active.blockCount++;
        if (spreadMv > active.maxSpreadMv) {
          active.maxSpreadMv = spreadMv;
          active.maxPpMv = Math.max(active.maxPpMv, ppMv);
          active.peakSampleIndex = b.maxAbsQuadResSampleIndex ?? b.startSampleIndex;
          active.peakX = b.centerX;
          active.ratio = ratio;
        } else {
          active.maxPpMv = Math.max(active.maxPpMv, ppMv);
        }
      } else {
        if (active) zones.push(active);
        active = {
          channelIndex: c,
          role,
          frameIndex: b.frameIndex,
          frameNumber: b.frameNumber,
          startSampleIndex: b.startSampleIndex,
          endSampleIndex: b.endSampleIndex,
          startSampleNumber: b.startSampleNumber,
          endSampleNumber: b.endSampleNumber,
          peakSampleIndex: b.maxAbsQuadResSampleIndex ?? b.startSampleIndex,
          startX: b.startX,
          endX: b.endX,
          peakX: b.centerX,
          maxSpreadMv: spreadMv,
          maxPpMv: ppMv,
          refBaselineMv: refBaseFloor,
          ratio,
          blockCount: 1,
          refName: referenceProfile.name || ''
        };
      }
    }
    if (active) zones.push(active);
  }
  return zones;
}
