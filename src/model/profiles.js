/**
 * Product Families, Stroke Geometry & Extensible Healthy Reference Profiles (Sections 6 & 7)
 *
 * Principles:
 *   - Linear potentiometer relation applies strictly to the Wiper Output (`wiper`) channel:
 *       DeltaV = Vspan * Deltax / L
 *       Deltax = DeltaV * L / Vspan
 *   - Noise channel voltage is NEVER directly converted into mechanical position error because its
 *     electrical coupling scheme and transfer function are unverified.
 *   - Never fabricates fixed stroke-based noise tolerances without verified field reference data.
 *   - Provides an extensible structure to create, compare, and store healthy baseline profiles by
 *     product family, stroke, resistance, and oscilloscope test conditions.
 */

import { quantileSorted } from '../analysis/local-variation.js';

export const PRODUCT_PRESETS = Object.freeze([
  {
    id: 'custom',
    family: 'Genel',
    label: 'Özel / Belirtilmedi',
    strokeMm: null,
    fullScaleV: null,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_50_10v',
    family: 'Linear / Compact',
    label: '50 mm · 0–10 V (Kısa Strok)',
    strokeMm: 50,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_100_10v',
    family: 'Linear / Compact',
    label: '100 mm · 0–10 V (Standart)',
    strokeMm: 100,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_200_10v',
    family: 'Linear / Compact',
    label: '200 mm · 0–10 V (Orta Strok)',
    strokeMm: 200,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_300_10v',
    family: 'Linear / Rodless',
    label: '300 mm · 0–10 V (Uzun Strok)',
    strokeMm: 300,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_500_10v',
    family: 'Linear / Heavy-Duty',
    label: '500 mm · 0–10 V (Uzun Strok)',
    strokeMm: 500,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  },
  {
    id: 'std_1000_10v',
    family: 'Linear / Long-Stroke',
    label: '1000 mm · 0–10 V (Ekstra Uzun)',
    strokeMm: 1000,
    fullScaleV: 10,
    resistanceKOhm: null,
    toleranceMv: null
  }
]);

export function getProductPresetById(id) {
  return PRODUCT_PRESETS.find(p => p.id === id) || PRODUCT_PRESETS[0];
}

/**
 * Compute %FS and equivalent position fluctuation (mm) ONLY when applicable (Wiper role).
 * @param {number} deltaMv
 * @param {{ strokeMm?: number | null, fullScaleV?: number | null, toleranceMv?: number | null } | null} productConfig
 * @param {string} [channelRole='wiper']
 */
export function computeEquivalentPosition(deltaMv, productConfig, channelRole = 'wiper') {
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
  const fsV = Number(productConfig.fullScaleV);
  const strokeMm = Number(productConfig.strokeMm);
  const tolMv = Number(productConfig.toleranceMv);

  const hasFs = Number.isFinite(fsV) && fsV > 0;
  const hasStroke = Number.isFinite(strokeMm) && strokeMm > 0;
  const hasTol = Number.isFinite(tolMv) && tolMv > 0;

  const pctFs = hasFs ? (deltaMv / (fsV * 1000)) * 100 : null;
  const equivMm = hasFs && hasStroke ? (deltaMv / (fsV * 1000)) * strokeMm : null;
  const exceedsTolerance = hasTol ? deltaMv > tolMv : false;

  const parts = [];
  if (pctFs !== null) parts.push(`%${pctFs.toFixed(2)} FS`);
  if (equivMm !== null) parts.push(`${equivMm.toFixed(2)} mm eşdeğer konum dalgalanması`);
  if (hasTol) {
    parts.push(exceedsTolerance ? `(Tolerans ${tolMv} mV aşıldı)` : `(Tolerans ≤ ${tolMv} mV içinde)`);
  }

  return {
    pctFs,
    equivMm,
    exceedsTolerance,
    suppressedForRole: false,
    formattedText: parts.join(' · ')
  };
}

/**
 * Estimate stroke position & percentage for a Wiper voltage value without claiming mechanical ground truth.
 * @param {number} voltageV
 * @param {{ strokeMm?: number | null, fullScaleV?: number | null }} productConfig
 * @returns {{ pctStroke: number | null, estMm: number | null, label: string }}
 */
export function estimateStrokePosition(voltageV, productConfig) {
  if (!Number.isFinite(voltageV) || !productConfig) {
    return { pctStroke: null, estMm: null, label: '' };
  }
  const fsV = Number(productConfig.fullScaleV);
  const strokeMm = Number(productConfig.strokeMm);
  if (!Number.isFinite(fsV) || fsV <= 0) {
    return { pctStroke: null, estMm: null, label: '' };
  }
  const clampedRatio = Math.max(0, Math.min(1.1, voltageV / fsV));
  const pctStroke = clampedRatio * 100;
  const estMm = Number.isFinite(strokeMm) && strokeMm > 0 ? clampedRatio * strokeMm : null;
  const label =
    estMm !== null
      ? `~${estMm.toFixed(0)} mm (%${pctStroke.toFixed(0)} FS)`
      : `~%${pctStroke.toFixed(0)} FS`;
  return { pctStroke, estMm, label };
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
    name: meta.name || `${meta.family || 'Linear'} ${meta.strokeMm ? meta.strokeMm + 'mm' : ''} Referans (${rec.name})`.trim(),
    family: meta.family || session.productConfig?.family || 'Genel',
    strokeMm: Number.isFinite(Number(meta.strokeMm)) ? Number(meta.strokeMm) : session.productConfig?.strokeMm || null,
    fullScaleV: Number.isFinite(Number(meta.fullScaleV)) ? Number(meta.fullScaleV) : session.productConfig?.fullScaleV || null,
    resistanceKOhm: Number.isFinite(Number(meta.resistanceKOhm)) ? Number(meta.resistanceKOhm) : session.productConfig?.resistanceKOhm || null,
    testProfile: meta.testProfile || 'Standart 50 ms/div, DC/Noise kontrol',
    sourceRecordingName: rec.name,
    sourceFingerprint: rec.fingerprint,
    createdAt: new Date().toISOString(),
    noiseStats,
    wiperStats
  };
}

/**
 * Evaluate Layer B (Comparison against selected Verified Healthy Reference Profile).
 */
export function evaluateAgainstReferenceProfile(channelBaselines, effectiveRoles, referenceProfile, productConfig) {
  const strokeMm = Number(productConfig && productConfig.strokeMm);
  const isLongStroke = Number.isFinite(strokeMm) && strokeMm >= 300;

  if (!referenceProfile) {
    return {
      hasReference: false,
      status: 'unverified_no_reference',
      label: 'Doğrulanmış referans profili seçilmedi',
      detail:
        isLongStroke
          ? `Uzun stroklu ürün (${strokeMm} mm) — kalıcı yüksek dalgalanma varsa incelenmelidir; ancak doğrulanmış sağlam referans profili olmadan kesin arıza kararı üretilmez.`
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
    let stateLabel = 'Referans bandıyla uyumlu';
    if (ratioP95 >= 1.8 && currentP95 - effRefP95 >= 40) {
      state = 'elevated_vs_reference';
      stateLabel = `Referans P95 değerinin ${ratioP95.toFixed(2)}× üzerinde`;
    } else if (ratioMed >= 1.5 && currentMed - effRefMed >= 30) {
      state = 'elevated_vs_reference';
      stateLabel = `Referans medyanının ${ratioMed.toFixed(2)}× üzerinde`;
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
      stateLabel
    });
  }

  const anyElevated = comparisons.some(x => x.state === 'elevated_vs_reference');
  return {
    hasReference: true,
    profileName: referenceProfile.name,
    status: anyElevated ? 'elevated_vs_reference' : 'within_reference',
    label: anyElevated
      ? `Referans profilinden ayrışma (${referenceProfile.name})`
      : `Referans profiliyle uyumlu (${referenceProfile.name})`,
    detail: comparisons
      .map(
        x =>
          `${x.channelName}: med ${x.currentMedMv.toFixed(0)} vs ref ${x.refMedMv.toFixed(0)} mV (${x.stateLabel})` +
          (x.scaleMismatch ? ` [Not: farklı adım ${x.currentStepMv} vs ${x.refStepMv} mV]` : '')
      )
      .join(' · '),
    comparisons
  };
}
