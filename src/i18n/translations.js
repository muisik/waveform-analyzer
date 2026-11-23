/**
 * Unified Bilingual Internationalization (i18n) Registry & Formatters (TR / EN)
 *
 * Centralizes all UI strings, tooltips, select options, analytical labels, position summaries,
 * and report/evidence translations so switching TR <-> EN reactively updates the entire app
 * (tabs, plots, findings, settings, exports, desktop shell, and integrated Help manual)
 * without altering raw sample arrays or active zoom/viewport state.
 */

export const SUPPORTED_LANGS = Object.freeze(['tr', 'en']);

export function normalizeLang(lang) {
  return lang === 'en' ? 'en' : 'tr';
}

function fmtShortNum(v, decimals = 1) {
  if (!Number.isFinite(v)) return '—';
  const s = v.toFixed(decimals);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

// ---------------------------------------------------------------------------
// 1. Canonical Domain Labels (Roles, Statuses, Priorities, Categories, Motion)
// ---------------------------------------------------------------------------

export function getChannelRoleLabelText(role, lang = 'tr', variant = 'full') {
  const l = normalizeLang(lang);
  const norm = role === 'reference' ? 'noise' : role;
  if (variant === 'short') {
    if (l === 'en') {
      if (norm === 'noise') return 'DC / Noise';
      if (norm === 'wiper') return 'Position / Motion';
      if (norm === 'pulse') return 'Pulse / Encoder';
      return 'Generic';
    }
    if (norm === 'noise') return 'Sabit / Gürültü';
    if (norm === 'wiper') return 'Konum / Hareket';
    if (norm === 'pulse') return 'Kare / Enkoder';
    return 'Genel Sinyal';
  }
  if (variant === 'badge') {
    if (l === 'en') {
      if (norm === 'noise') return 'Noise';
      if (norm === 'wiper') return 'Position';
      if (norm === 'pulse') return 'Pulse';
      return 'Generic';
    }
    if (norm === 'noise') return 'Gürültü';
    if (norm === 'wiper') return 'Konum';
    if (norm === 'pulse') return 'Enkoder';
    return 'Genel';
  }
  if (l === 'en') {
    if (norm === 'noise') return 'DC / Noise Monitor';
    if (norm === 'wiper') return 'Position / Motion Output';
    if (norm === 'pulse') return 'Square Wave / Pulse Encoder';
    return 'Generic Signal';
  }
  if (norm === 'noise') return 'Sabit / Gürültü Kanalı';
  if (norm === 'wiper') return 'Konum / Hareket Çıkışı';
  if (norm === 'pulse') return 'Kare Dalga / Enkoder';
  return 'Genel Sinyal';
}

export function getConversionStatusLabelText(status, lang = 'tr') {
  const l = normalizeLang(lang);
  const map = {
    tr: {
      file_metadata_inferred: 'Dosya başlığına dayalı dönüşüm (çıkarımsal)',
      csv_cross_checked: 'CSV ile çapraz doğrulandı (≤ 1e-9 V)',
      manual_unverified: 'Kullanıcı manuel dönüşümü — doğrulanmadı',
      csv_voltage: 'CSV fiziksel gerilim verisi'
    },
    en: {
      file_metadata_inferred: 'File header conversion (inferred)',
      csv_cross_checked: 'Cross-checked against CSV (≤ 1e-9 V)',
      manual_unverified: 'User manual override — unverified',
      csv_voltage: 'CSV physical voltage values'
    }
  };
  return (map[l] && map[l][status]) || status || (l === 'en' ? 'Unknown' : 'Bilinmiyor');
}

export function getSensitivityPresetLabelText(mode, lang = 'tr') {
  const l = normalizeLang(lang);
  const map = {
    tr: {
      sensitive: 'Hassas Adaptif Tarama',
      balanced: 'Dengeli Adaptif Tarama (Varsayılan)',
      strict: 'Yalnızca Belirgin Sapmalar (Yüksek Eşik)'
    },
    en: {
      sensitive: 'Sensitive Adaptive Scan',
      balanced: 'Balanced Adaptive Scan (Default)',
      strict: 'Pronounced Deviations Only (High Threshold)'
    }
  };
  return (map[l] && map[l][mode]) || map[l].balanced;
}

export function getPriorityLabelText(tier, exceedsTol = false, nearQuantBorder = false, lang = 'tr') {
  const l = normalizeLang(lang);
  if (tier === 'high') {
    if (exceedsTol) return l === 'en' ? 'High Priority · Above Tolerance' : 'Yüksek Öncelik · Tolerans Üstü';
    return l === 'en' ? 'High Priority' : 'Yüksek Öncelik';
  }
  if (tier === 'medium') {
    return l === 'en' ? 'Medium Priority' : 'Orta Öncelik';
  }
  if (nearQuantBorder) {
    return l === 'en' ? 'Low Priority (LSB Resolution Floor)' : 'Düşük Öncelikli (Ölçüm Adımı Sınırı)';
  }
  return l === 'en' ? 'Low Priority' : 'Düşük Öncelikli';
}

export function getPriorityShortLabelText(tier, lang = 'tr') {
  const l = normalizeLang(lang);
  if (tier === 'high') return l === 'en' ? 'High' : 'Yüksek';
  if (tier === 'medium') return l === 'en' ? 'Medium' : 'Orta';
  return l === 'en' ? 'Low' : 'Düşük';
}

export function getCategoryLabelText(category, subVariant = null, lang = 'tr') {
  const l = normalizeLang(lang);
  const table = {
    tr: {
      adc_saturation: 'Ölçüm Sınırına Ulaşma (ADC Doyum)',
      isolated_spike: 'Ani Gerilim Sıçraması / Darbe',
      wiper_spike: 'Tekrarlayan Cetvel Sıçraması',
      sudden_dropout: 'Seviye Kopması / Kontak Basamağı Adayı',
      wiper_dropout: 'Kontak Kesintisi / Seviye Basamağı Adayı',
      local_thickness_increase: 'Yerel Sinyal Kalınlığında Artış',
      noise_level_shift: 'Noise Seviye Kayması / Düşük Frekanslı Kararsızlık',
      noise_repeat_shift: 'Tekrarlayan Ani Değişim / Noise Kümesi',
      repeated_noise_burst: 'Tekrarlayan Noise Kümesi',
      prolonged_instability: 'Sürekli / Uzamış Noise Yükselmesi',
      sustained_high_ripple: 'Sürekli Yüksek Gerilim Dalgalanması',
      sustained_quant: 'Sürekli Kuantalama / Taban Kalınlığı (1–2 LSB)',
      tolerance_exceedance: 'Tolerans Üstü Sapma (Tol mV)',
      reference_deviation: 'Referans Profilinden Ayrışma',
      pulse_missing: 'Kayıp Darbe / Uzamış Periyot',
      pulse_glitch: 'Parazit Darbesi / Kenar Sıçraması',
      pulse_duty_drift: 'Doluluk Oranı (Duty) Kayması',
      pulse_plateau_noise: 'Plato Çınlaması / Taşma',
      pulse_stuck_level: 'Sabit Seviyede Takılma / Sinyal Yok',
      pulse_quadrature_phase: 'Kuadratür A/B Faz Uyumsuzluğu'
    },
    en: {
      adc_saturation: 'ADC Measurement Rail / Clipping Limit',
      isolated_spike: 'Sharp Voltage Spike / Impulse',
      wiper_spike: 'Repeated Position Output Spike',
      sudden_dropout: 'Level Drop / Contact Step Candidate',
      wiper_dropout: 'Contact Dropout / Step Discontinuity Candidate',
      local_thickness_increase: 'Local Signal Thickness Increase',
      noise_level_shift: 'Noise Level Shift / Low-Frequency Instability',
      noise_repeat_shift: 'Repeated Transient / Noise Cluster',
      repeated_noise_burst: 'Repeated Noise Burst Cluster',
      prolonged_instability: 'Prolonged / Sustained Noise Elevation',
      sustained_high_ripple: 'Sustained Elevated Voltage Ripple',
      sustained_quant: 'Continuous Quantization / Baseline Thickness (1–2 LSB)',
      tolerance_exceedance: 'Above Tolerance Threshold (Tol mV)',
      reference_deviation: 'Deviation vs Healthy Reference',
      pulse_missing: 'Missing Pulse / Extended Period',
      pulse_glitch: 'Spurious Pulse Glitch / Edge Bounce',
      pulse_duty_drift: 'Duty Cycle / Symmetry Drift',
      pulse_plateau_noise: 'Logic Plateau Ringing / Overshoot',
      pulse_stuck_level: 'Stuck Logic Level / Dead Frame',
      pulse_quadrature_phase: 'Quadrature A/B Phase Mismatch'
    }
  };
  const key = subVariant && table[l][subVariant] ? subVariant : category;
  return table[l][key] || category || '';
}

export function getConfidenceLabelText(kind, nearSettingChange = false, lang = 'tr') {
  const l = normalizeLang(lang);
  let base;
  if (kind === 'near_setting') {
    base = l === 'en' ? 'Low / Caution (Near V/div or offset transition)' : 'Düşük / Dikkat (Ayar geçişine yakın kare)';
  } else if (kind === 'multi_scale') {
    base = l === 'en' ? 'High (Multi-scale / repeated confirmation)' : 'Yüksek (Çok ölçekli / tekrarlı teyit)';
  } else if (kind === 'quant_border') {
    base = l === 'en' ? 'Medium (Quantization step boundary)' : 'Orta (Ölçek adımı sınırı)';
  } else if (kind === 'sustained_quant') {
    base = l === 'en' ? 'Medium (Scope LSB resolution floor)' : 'Orta (Ölçek Çözünürlüğü Sınırı)';
  } else if (kind === 'sustained_consistent') {
    base = l === 'en' ? 'High (Consistent across recording)' : 'Yüksek (Tüm Kayıt Tutarlı)';
  } else {
    base = l === 'en' ? 'Medium (Single-scale candidate)' : 'Orta (Tek ölçek adayı)';
  }
  const settingSuffix = nearSettingChange
    ? l === 'en'
      ? ' · V/div or offset change observed in adjacent frame.'
      : ' · Yakın karede V/div/ofset değişimi gözlendi.'
    : '';
  return {
    confidence: base,
    confidenceNote: `${base}${settingSuffix}`
  };
}

export function getMotionStateLabelText(code, slope = 0, lang = 'tr') {
  const l = normalizeLang(lang);
  if (code === 'turnaround') {
    return l === 'en' ? 'Turnaround / curvature region' : 'Yön değişimi / eğrilik bölgesi';
  }
  if (code === 'forward_ramp') {
    return l === 'en' ? `Rising voltage slope (+${slope.toFixed(1)} V/nom.s)` : `Artan gerilim eğimi (+${slope.toFixed(1)} V/nom.s)`;
  }
  if (code === 'reverse_ramp') {
    return l === 'en' ? `Falling voltage slope (${slope.toFixed(1)} V/nom.s)` : `Azalan gerilim eğimi (${slope.toFixed(1)} V/nom.s)`;
  }
  return l === 'en' ? 'Stationary / low-slope region' : 'Sabit / düşük eğimli bölge';
}

export function getLowerModeMeta(mode, lang = 'tr') {
  const l = normalizeLang(lang);
  if (mode === 'pulse_plateau') {
    return l === 'en'
      ? {
          yAxisTitle: 'Plateau ripple (mV)',
          caption: 'Logic Plateau Ripple (Switching Edges Excluded · mV)',
          lineLabel: 'Plateau ripple (P95)',
          markerLabel: 'Plateau overshoot peak',
          traceYTitle: 'Plateau ripple (mV)'
        }
      : {
          yAxisTitle: 'Plato dalgalanması (mV)',
          caption: 'Mantık Platosu Dalgalanması (Geçiş Kenarları Hariç · mV)',
          lineLabel: 'Plato dalgalanması (P95)',
          markerLabel: 'Plato taşma tepesi',
          traceYTitle: 'Plato dalgalanması (mV)'
        };
  }
  if (mode === 'outlier') {
    return l === 'en'
      ? {
          yAxisTitle: 'Outlier / Spike Diff (mV)',
          caption: 'Local Outlier Margin (Min–Max − P5–P95 · mV)',
          lineLabel: 'Outlier margin (Min–Max − P5–P95)',
          markerLabel: 'Pair midpoint jump',
          traceYTitle: 'Outlier / Spike Diff (mV)'
        }
      : {
          yAxisTitle: 'Sıçrama Farkı (mV)',
          caption: 'Yerel Sıçrama Farkı (Min–Max − P5–P95 · mV)',
          lineLabel: 'Outlier farkı (Min–Max − P5–P95)',
          markerLabel: 'Çift orta-nokta sıçraması',
          traceYTitle: 'Outlier / Darbe Farkı (mV)'
        };
  }
  return l === 'en'
    ? {
        yAxisTitle: 'Local variation (mV)',
        caption: 'Local Signal Fluctuation (P5–P95 line and min–max peaks · mV)',
        lineLabel: 'Local spread (P5–P95)',
        markerLabel: 'Full range (min–max)',
        traceYTitle: 'Local variation (mV)'
      }
    : {
        yAxisTitle: 'Yerel dalgalanma (mV)',
        caption: 'Yerel Sinyal Dalgalanması (P5–P95 çizgisi ve min–max noktaları · mV)',
        lineLabel: 'Yerel değişim (P5–P95)',
        markerLabel: 'Tam aralık (min–max)',
        traceYTitle: 'Yerel dalgalanma (mV)'
      };
}

// ---------------------------------------------------------------------------
// 2. Parameterized Analysis Sentence Formatters
// ---------------------------------------------------------------------------

export function formatPassCountLabelText(status, count, lang = 'tr') {
  const l = normalizeLang(lang);
  if (status === 'verified' && count !== null && count !== undefined) {
    return l === 'en' ? `${count} pass(es)` : `${count} geçiş`;
  }
  return l === 'en' ? 'Pass count undetermined' : 'Geçiş sayısı belirlenemedi';
}

export function formatDirectionLabelText(dirCode, lang = 'tr') {
  const l = normalizeLang(lang);
  if (dirCode === 'forward') return l === 'en' ? 'Forward sweep (+%)' : 'İleri hareket (+%)';
  if (dirCode === 'reverse') return l === 'en' ? 'Reverse sweep (-%)' : 'Geri hareket (−%)';
  return l === 'en' ? 'Stationary / turnaround' : 'Sabit / yön değişimi';
}

export function formatReliabilityLabelText(relCode, lang = 'tr') {
  const l = normalizeLang(lang);
  const map = {
    tr: {
      estimated_good: 'Uygun veriyle tahmin edildi',
      low_confidence_corruption: 'Sinyal bozulması nedeniyle düşük güvenli tahmin',
      undetermined: 'Belirlenemedi'
    },
    en: {
      estimated_good: 'Estimated from reliable data',
      low_confidence_corruption: 'Low-confidence estimate due to signal corruption',
      undetermined: 'Undetermined'
    }
  };
  return (map[l] && map[l][relCode]) || map[l].undetermined;
}

export function formatEquivPositionText(partsMeta, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!partsMeta) return '';
  const { pctFs, equivMm, exceedsTolerance, tolMv } = partsMeta;
  const parts = [];
  if (pctFs !== null && pctFs !== undefined) {
    parts.push(l === 'en' ? `${pctFs.toFixed(2)}% FS` : `%${pctFs.toFixed(2)} FS`);
  }
  if (equivMm !== null && equivMm !== undefined) {
    parts.push(
      l === 'en'
        ? `${equivMm.toFixed(2)} mm eq. position fluctuation`
        : `${equivMm.toFixed(2)} mm eşdeğer konum dalgalanması`
    );
  }
  if (Number.isFinite(tolMv) && tolMv > 0) {
    parts.push(
      exceedsTolerance
        ? l === 'en'
          ? `(Exceeds ${tolMv} mV tolerance)`
          : `(Tolerans ${tolMv} mV aşıldı)`
        : l === 'en'
          ? `(Within ≤ ${tolMv} mV tolerance)`
          : `(Tolerans ≤ ${tolMv} mV içinde)`
    );
  }
  return parts.join(' · ');
}

export function formatResolvedRangeLabel(spanMeta, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!spanMeta || !spanMeta.usable) {
    return l === 'en' ? 'Output range undetermined' : 'Çıkış aralığı belirlenemedi';
  }
  if (spanMeta.rangeSource === 'user_verified') {
    return l === 'en'
      ? `${spanMeta.vMinV}–${spanMeta.vMaxV} V (Verified range)`
      : `${spanMeta.vMinV}–${spanMeta.vMaxV} V (Doğrulanmış aralık)`;
  }
  return l === 'en'
    ? `~${spanMeta.vMinV.toFixed(2)}–${spanMeta.vMaxV.toFixed(2)} V (Provisional observed span — full stroke not assumed)`
    : `~${spanMeta.vMinV.toFixed(2)}–${spanMeta.vMaxV.toFixed(2)} V (Geçici gözlenen aralık — tam strok varsayılmaz)`;
}

export function formatProvisionalRangeNote(provMeta, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!provMeta) return '';
  if (provMeta.reason === 'no_wiper_channel') {
    return l === 'en'
      ? 'Provisional voltage range could not be inferred because the Position Output channel is undetermined.'
      : 'Cetvel Çıkışı kanalı belirlenemediği için geçici gerilim aralığı hesaplanamadı.';
  }
  if (provMeta.reason === 'insufficient_samples') {
    return l === 'en'
      ? 'Not enough clean samples to infer a provisional output range.'
      : 'Geçici aralık çıkarımı için yeterli temiz örnek bulunamadı.';
  }
  if (provMeta.reason === 'insufficient_stroke_motion') {
    return l === 'en'
      ? `Position signal ${provMeta.observedMinV.toFixed(2)}–${provMeta.observedMaxV.toFixed(2)} V (span ${provMeta.observedSpanV.toFixed(2)} V): insufficient stroke sweep observed. Full stroke is not assumed; enter Vmin/Vmax in Settings.`
      : `Cetvel gerilimi ${provMeta.observedMinV.toFixed(2)}–${provMeta.observedMaxV.toFixed(2)} V (fark ${provMeta.observedSpanV.toFixed(2)} V): yeterli strok hareketi gözlenmedi. Tam strok varsayımı yapılmaz; lütfen Ayarlar'dan Vmin/Vmax girin.`;
  }
  return l === 'en'
    ? `Provisional span inferred from recording (${provMeta.vMinV.toFixed(2)}–${provMeta.vMaxV.toFixed(2)} V) — full mechanical stroke is NOT assumed.`
    : `Kayıt dağılımından türetilmiş geçici aralık (${provMeta.vMinV.toFixed(2)}–${provMeta.vMaxV.toFixed(2)} V) — tam strok varsayımı yapılmaz.`;
}

export function formatPositionDisplayText(pos, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!pos) return '';
  if (pos.isWholeRecording) {
    if (pos.pctMin !== null && pos.pctMax !== null) {
      const spanPct = pos.pctMax - pos.pctMin;
      const pctText = l === 'en'
        ? `${fmtShortNum(pos.pctMin, 0)}–${fmtShortNum(pos.pctMax, 0)}%`
        : `%${fmtShortNum(pos.pctMin, 0)}–${fmtShortNum(pos.pctMax, 0)}`;
      const mmText =
        pos.mmMin !== null && pos.mmMax !== null
          ? ` / ${fmtShortNum(pos.mmMin, 0)}–${fmtShortNum(pos.mmMax, 0)} mm`
          : '';
      return spanPct >= 60
        ? l === 'en'
          ? `Across stroke (${pctText}${mmText} span)`
          : `Strok genelinde (${pctText}${mmText} kapsamı)`
        : l === 'en'
          ? `Within scanned span (${pctText}${mmText})`
          : `İncelenen strok aralığında (${pctText}${mmText})`;
    }
    return l === 'en'
      ? 'Position undetermined (no verified output span or insufficient motion)'
      : 'Konum belirlenemedi (çıkış aralığı veya yeterli hareket yok)';
  }

  if (pos.mode === 'unavailable') {
    return l === 'en'
      ? 'Position undetermined (Position Output channel undefined)'
      : 'Konum belirlenemedi (Cetvel Çıkışı kanalı tanımsız)';
  }

  if (pos.pctCenter === null || pos.pctMin === null) {
    if (pos.rangeSource && pos.voltageCenterV !== null && pos.voltageCenterV !== undefined) {
      return pos.reasonCode === 'corrupted'
        ? l === 'en'
          ? 'Position undetermined (severe signal corruption)'
          : 'Konum belirlenemedi (şiddetli sinyal bozulması)'
        : l === 'en'
          ? `Position undetermined (~${pos.voltageCenterV.toFixed(2)} V · missing output span or insufficient sweep)`
          : `Konum belirlenemedi (~${pos.voltageCenterV.toFixed(2)} V · çıkış aralığı eksik veya hareket yetersiz)`;
    }
    return l === 'en' ? 'Position undetermined' : 'Konum belirlenemedi';
  }

  const oorSuffix = pos.outOfRange ? (l === 'en' ? ' (Outside nominal range)' : ' (Nominal aralık dışı)') : '';
  const provPrefix =
    pos.rangeSource === 'provisional_inferred'
      ? l === 'en'
        ? 'Provisional ~'
        : 'Geçici ~'
      : l === 'en'
        ? 'Approx. '
        : 'Yaklaşık ';

  if (pos.isRange && pos.pctMax !== null && Math.abs(pos.pctMax - pos.pctMin) >= 1.0) {
    const pctPart =
      l === 'en'
        ? `${fmtShortNum(pos.pctMin, 1)}–${fmtShortNum(pos.pctMax, 1)}% stroke`
        : `%${fmtShortNum(pos.pctMin, 1)}–${fmtShortNum(pos.pctMax, 1)} strok`;
    const mmPart =
      pos.mmMin !== null && pos.mmMax !== null
        ? ` / ${fmtShortNum(pos.mmMin, 1)}–${fmtShortNum(pos.mmMax, 1)} mm`
        : '';
    return `${provPrefix}${pctPart}${mmPart}${oorSuffix}`;
  }

  const pctPart = l === 'en' ? `${fmtShortNum(pos.pctCenter, 1)}% stroke` : `%${fmtShortNum(pos.pctCenter, 1)} strok`;
  const mmPart = pos.mmCenter !== null && pos.mmCenter !== undefined ? ` / ${fmtShortNum(pos.mmCenter, 1)} mm` : '';
  return `${provPrefix}${pctPart}${mmPart}${oorSuffix}`;
}

export function formatBoundaryNotes(flag, lang = 'tr') {
  const l = normalizeLang(lang);
  const notes = [];
  for (const sc of flag.scaleChanges || []) {
    let medInfo = '';
    if (sc.medPrev !== null && sc.medCurr !== null) {
      medInfo =
        l === 'en'
          ? ` (median ${sc.medPrev.toFixed(2)} V → ${sc.medCurr.toFixed(2)} V)`
          : ` (medyan ${sc.medPrev.toFixed(2)} V → ${sc.medCurr.toFixed(2)} V)`;
    }
    notes.push(
      l === 'en'
        ? `CH${sc.c + 1} setting change: ${sc.oldScale} → ${sc.newScale} V/div, offset ${sc.oldOffset} → ${sc.newOffset}${medInfo}`
        : `CH${sc.c + 1} ayar değişimi: ${sc.oldScale} → ${sc.newScale} V/div, ofset ${sc.oldOffset} → ${sc.newOffset}${medInfo}`
    );
  }
  if (flag.hasTimestampGap) {
    notes.push(
      l === 'en'
        ? `Timestamp gap ${flag.dt.toFixed(3)} s (nominal window ${flag.prevSpan.toFixed(3)} s; capture discontinuity unverified)`
        : `Zaman damgası aralığı ${flag.dt.toFixed(3)} s (nominal pencere ${flag.prevSpan.toFixed(3)} s; edinim boşluğu olduğu doğrulanmadı)`
    );
  }
  return notes;
}

export function formatRoleSuggestionReasons(rs, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!rs || !rs.reasonKind) return rs?.reasons || ['', ''];
  if (rs.reasonKind === 'insufficient') {
    const msg =
      l === 'en'
        ? 'Single frame / short recording — insufficient data for automatic role suggestion.'
        : 'Tek kare / kısa kayıt — otomatik rol önerisi için uzun dönem veri yetersiz.';
    return [msg, msg];
  }
  if (rs.reasonKind === 'both_moving') {
    const msg =
      l === 'en'
        ? 'Wide voltage swing on both channels; roles cannot be separated without test-rig info.'
        : 'Her iki kanalda da geniş gerilim değişimi var; fiziksel bağlantı bilinmeden rol ayrımı yapılamaz.';
    return [msg, msg];
  }
  if (rs.reasonKind === 'both_static') {
    const msg =
      l === 'en'
        ? 'Both channels remain in a narrow voltage band; sweeping position/motion output could not be distinguished.'
        : 'Her iki kanal da dar gerilim aralığında sabit; değişken konum/hareket çıkışı ayırt edilemedi.';
    return [msg, msg];
  }
  const st = rs.stats;
  const fmtNoise = s =>
    l === 'en'
      ? `Narrow voltage band (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, median ${s.medianV.toFixed(2)} V) · DC / Noise Monitor candidate.`
      : `Dar gerilim bandı (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, medyan ${s.medianV.toFixed(2)} V) · Sabit / Gürültü Kanalı adayı.`;
  const fmtWiper = s =>
    l === 'en'
      ? `Wide voltage sweep (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, Δ=${s.spanV.toFixed(2)} V) · Position / Motion Output candidate.`
      : `Geniş gerilim değişimi (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, Δ=${s.spanV.toFixed(2)} V) · Konum / Hareket Çıkışı adayı.`;
  const fmtPulse = (s, pr) =>
    l === 'en'
      ? `Two-level digital square wave (${pr.vLow.toFixed(2)}–${pr.vHigh.toFixed(2)} V, ${pr.edgeCount} edges, ${Math.round(pr.railRatio * 100)}% on logic rails) · Square Wave / Pulse Encoder candidate.`
      : `İki seviyeli dijital kare dalga (${pr.vLow.toFixed(2)}–${pr.vHigh.toFixed(2)} V, ${pr.edgeCount} geçiş, %${Math.round(pr.railRatio * 100)} mantık seviyesinde) · Kare Dalga / Enkoder adayı.`;
  if (rs.reasonKind === 'pulse_detected') {
    const probes = rs.pulseProbes || [];
    return [0, 1].map(c => {
      if (rs.roles && rs.roles[c] === 'pulse' && probes[c]) return fmtPulse(st[c], probes[c]);
      if (rs.roles && rs.roles[c] === 'noise') return fmtNoise(st[c]);
      if (rs.roles && rs.roles[c] === 'wiper') return fmtWiper(st[c]);
      return l === 'en' ? 'Generic channel (companion to digital pulse channel).' : 'Genel kanal (dijital kare dalga kanalının yanında).';
    });
  }
  if (rs.reasonKind === 'ch0_noise_ch1_wiper') {
    return [fmtNoise(st[0]), fmtWiper(st[1])];
  }
  return [fmtWiper(st[0]), fmtNoise(st[1])];
}

export function formatCompanionSummary(meta, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!meta || meta.empty) {
    return l === 'en' ? 'Companion channel data unavailable' : 'Diğer kanal verisi yok';
  }
  const roleTag =
    meta.role === 'wiper'
      ? l === 'en'
        ? 'Position'
        : 'Cetvel'
      : meta.role === 'noise'
        ? 'Noise'
        : meta.role === 'pulse'
          ? (l === 'en' ? 'Pulse' : 'Enkoder')
          : '';
  const chPrefix = roleTag ? `CH${meta.chanIndex + 1} (${roleTag})` : `CH${meta.chanIndex + 1}`;
  if (meta.isMoving) {
    const dir =
      meta.approxSlope > 1.2
        ? l === 'en'
          ? 'rising slope'
          : 'artan eğim'
        : meta.approxSlope < -1.2
          ? l === 'en'
            ? 'falling slope'
            : 'azalan eğim'
          : l === 'en'
            ? 'varying'
            : 'değişken';
    return l === 'en'
      ? `${chPrefix}: ${meta.minV.toFixed(2)}–${meta.maxV.toFixed(2)} V (avg ${meta.meanV.toFixed(2)} V, ${dir})`
      : `${chPrefix}: ${meta.minV.toFixed(2)}–${meta.maxV.toFixed(2)} V (ort. ${meta.meanV.toFixed(2)} V, ${dir})`;
  }
  return l === 'en'
    ? `${chPrefix}: steady ~${meta.meanV.toFixed(2)} V (local span ${meta.ppMv.toFixed(0)} mV)`
    : `${chPrefix}: sabit ~${meta.meanV.toFixed(2)} V (yerel aralık ${meta.ppMv.toFixed(0)} mV)`;
}

export function formatFindingReasonText(meta, lang = 'tr') {
  const l = normalizeLang(lang);
  if (!meta) return '';
  if (meta.kind === 'adc_saturation') {
    return l === 'en'
      ? `${meta.clipCount} samples (${meta.clipPct.toFixed(1)}%) at raw ADC clipping limit (code ≤1 or ≥254); frame range ${meta.minV.toFixed(2)}–${meta.maxV.toFixed(2)} V.`
      : `${meta.clipCount} örnek (%${meta.clipPct.toFixed(1)}) ham ADC ölçüm sınırında (kod ≤1 veya ≥254); kare gerilim aralığı ${meta.minV.toFixed(2)}–${meta.maxV.toFixed(2)} V.`;
  }
  if (meta.kind === 'isolated_spike') {
    return l === 'en'
      ? `Sharp deviation of ${meta.spikeDevMv.toFixed(0)} mV from local baseline median (${meta.winLen}-sample window); window peak-to-peak ${meta.devMv.toFixed(0)} mV.`
      : `Yerel taban medyanından ${meta.spikeDevMv.toFixed(0)} mV (${meta.winLen} örnek penceresi) keskin sapma; toplam pencere aralığı ${meta.devMv.toFixed(0)} mV.`;
  }
  if (meta.kind === 'sudden_dropout') {
    return l === 'en'
      ? `Persistent ${meta.stepShiftMv.toFixed(0)} mV level step/break between adjacent 4-sample plateaus within the same frame (slope removed).`
      : `Aynı kare içinde 4 örnekli komşu platolar arasında ${meta.stepShiftMv.toFixed(0)} mV kalıcı seviye kırılması/basamağı saptandı (eğim katkısı arındırıldı).`;
  }
  if (meta.kind === 'local_thickness_increase') {
    return l === 'en'
      ? `Local P5–P95 signal thickness increased to ${meta.spreadMv.toFixed(0)} mV (${meta.ratio.toFixed(2)}× of regime median ${meta.baseMedSpread.toFixed(0)} mV, +${meta.madZ.toFixed(1)} MAD).`
      : `P5–P95 yerel sinyal kalınlığı ${meta.spreadMv.toFixed(0)} mV seviyesine çıktı (benzer rejim medyanı ${meta.baseMedSpread.toFixed(0)} mV'nin ${meta.ratio.toFixed(2)}× katı, +${meta.madZ.toFixed(1)} MAD).`;
  }
  if (meta.kind === 'noise_level_shift') {
    return l === 'en'
      ? `Within the same scale/offset segment, window median shifted to ${meta.winMedianV.toFixed(3)} V (${meta.levelShiftMv.toFixed(0)} mV away from segment median ${meta.segMedianV.toFixed(3)} V).`
      : `Aynı ayar segmentinde pencere medyan gerilimi ${meta.winMedianV.toFixed(3)} V değerine kaydı (segment medyanı ${meta.segMedianV.toFixed(3)} V'den ${meta.levelShiftMv.toFixed(0)} mV sapma).`;
  }
  if (meta.kind === 'prolonged_instability') {
    return l === 'en'
      ? `P5–P95 spread remained elevated at ${meta.macroSpread.toFixed(0)} mV across a 256-sample macro window (${meta.macroRatio.toFixed(2)}× baseline, min–max ${meta.rawPpMv.toFixed(0)} mV).`
      : `256 örnekli makropencerede P5–P95 dalgalanma ${meta.macroSpread.toFixed(0)} mV (${meta.macroRatio.toFixed(2)}× taban, min–max ${meta.rawPpMv.toFixed(0)} mV) seviyesinde kaldı.`;
  }
  if (meta.kind === 'tolerance_exceedance') {
    return l === 'en'
      ? `Measured excursion reached ${meta.devMv.toFixed(0)} mV (P5–P95 ${meta.spreadMv.toFixed(0)} mV), exceeding user tolerance threshold ${meta.tolMv.toFixed(0)} mV (${meta.ratio.toFixed(2)}×).`
      : `Ölçülen salınım ${meta.devMv.toFixed(0)} mV (P5–P95 ${meta.spreadMv.toFixed(0)} mV) ile belirlenen ${meta.tolMv.toFixed(0)} mV tolerans eşiğini aştı (${meta.ratio.toFixed(2)}×).`;
  }
  if (meta.kind === 'reference_deviation') {
    return l === 'en'
      ? `Local P5–P95 fluctuation reached ${meta.spreadMv.toFixed(0)} mV (${meta.ratio.toFixed(2)}× healthy reference ${meta.refName ? '"' + meta.refName + '" ' : ''}${meta.refBaselineMv.toFixed(0)} mV, peak-to-peak ${meta.ppMv.toFixed(0)} mV).`
      : `Yerel P5–P95 dalgalanma ${meta.spreadMv.toFixed(0)} mV ile sağlam referans ${meta.refName ? '"' + meta.refName + '" ' : ''}(${meta.refBaselineMv.toFixed(0)} mV) seviyesinin ${meta.ratio.toFixed(2)}× üzerine çıktı (P-P ${meta.ppMv.toFixed(0)} mV).`;
  }
  if (meta.kind === 'sustained_high_ripple') {
    const strokeNote =
      meta.longStrokeWiper
        ? l === 'en'
          ? `Long-stroke product (${meta.strokeMm} mm): sustained high ripple warrants inspection, but is not a fault verdict without a verified healthy reference.`
          : `Uzun stroklu ürün (${meta.strokeMm} mm): sürekli yüksek dalgalanma özellikle incelenmelidir; ancak doğrulanmış sağlam referans olmadan kesin arıza kararı değildir.`
        : meta.quantBorder && meta.stepMv
          ? l === 'en'
            ? `1–2 LSB (${meta.stepMv}–${meta.stepMv * 2} mV) is within oscilloscope vertical quantization resolution (${meta.scale || '?'} V/div); not pass or fail on its own.`
            : `1–2 LSB (${meta.stepMv}–${meta.stepMv * 2} mV) osiloskop dikey ölçeği (${meta.scale || '?'} V/div) kuantalama sınırı içindedir; tek başına sağlıklı veya arızalı sayılmaz.`
          : l === 'en'
            ? 'Sustained elevated ripple observed across the recording; evaluate alongside product tolerance and healthy reference.'
            : 'Kayıt genelinde sürekli yüksek dalgalanma gözlendi; ürün toleransı ve sağlam referansla birlikte değerlendirilmelidir.';
    return {
      suspicionReason:
        l === 'en'
          ? `Median block min–max excursion is ${meta.medianPpMv.toFixed(0)} mV (P5–P95 median ${meta.refSpreadMed.toFixed(0)} mV · P95 peak ${meta.p95PpMv.toFixed(0)} mV). ${strokeNote}`
          : `Kayıt genelinde medyan blok min–max dalgalanması ${meta.medianPpMv.toFixed(0)} mV (P5–P95 medyanı ${meta.refSpreadMed.toFixed(0)} mV · P95 tepe: ${meta.p95PpMv.toFixed(0)} mV). ${strokeNote}`,
      strokeNote
    };
  }
  return '';
}

export function formatSpatialGroupTexts(sg, lang = 'tr') {
  const l = normalizeLang(lang);
  const pctText =
    Math.abs(sg.maxPct - sg.minPct) < 1.0
      ? l === 'en'
        ? `${fmtShortNum(sg.anchorPct, 1)}%`
        : `%${fmtShortNum(sg.anchorPct, 1)}`
      : l === 'en'
        ? `${fmtShortNum(sg.minPct, 1)}–${fmtShortNum(sg.maxPct, 1)}%`
        : `%${fmtShortNum(sg.minPct, 1)}–${fmtShortNum(sg.maxPct, 1)}`;
  const mmText =
    sg.minMm !== null && sg.maxMm !== null
      ? Math.abs(sg.maxMm - sg.minMm) < 0.8
        ? ` / ${fmtShortNum((sg.minMm + sg.maxMm) / 2, 1)} mm`
        : ` / ${fmtShortNum(sg.minMm, 1)}–${fmtShortNum(sg.maxMm, 1)} mm`
      : '';

  const roleTitle = getChannelRoleLabelText(sg.channelRole, l, 'short');
  const repCatLabel = getCategoryLabelText(sg.repCategory, sg.repSubVariant, l);
  const headline =
    sg.occurrenceCount >= 2
      ? l === 'en'
        ? `${roleTitle} — recurring instability around ${pctText} stroke`
        : `${roleTitle} — ${pctText} strok bölgesinde tekrarlayan kararsızlık`
      : l === 'en'
        ? `${roleTitle} — ${repCatLabel.toLowerCase()} around ${pctText} stroke`
        : `${roleTitle} — ${pctText} strok bölgesinde ${repCatLabel.toLowerCase()}`;

  const provPrefix =
    sg.rangeSource === 'provisional_inferred'
      ? l === 'en'
        ? 'Provisional ~'
        : 'Geçici ~'
      : l === 'en'
        ? 'Approx. '
        : 'Yaklaşık ';
  const oorTag = sg.outOfRange ? (l === 'en' ? ' [Out of range]' : ' [Aralık dışı]') : '';
  const provTag =
    sg.rangeSource === 'provisional_inferred'
      ? l === 'en'
        ? ' (provisional observed range)'
        : ' (geçici gözlenen aralık)'
      : '';

  return {
    positionLabel:
      l === 'en'
        ? `${provPrefix}${pctText} stroke${mmText}${oorTag}${provTag}`
        : `${provPrefix}${pctText} strok${mmText}${oorTag}${provTag}`,
    headline,
    passCountLabel: formatPassCountLabelText(sg.passCountStatus, sg.passCount, l),
    priorityLabel: getPriorityShortLabelText(sg.priorityTier, l),
    directions: (sg.directionCodes || []).map(dc => formatDirectionLabelText(dc, l)),
    triggerReasons: (sg.triggerMetaList || []).map(tm => getCategoryLabelText(tm.category, tm.subVariant, l)),
    disclaimer:
      l === 'en'
        ? 'Events grouped around a stroke region indicate recurring electrical anomalies for review; this does NOT prove a single physical defect cause.'
        : 'Aynı strok bölgesinde gruplanan olaylar tekrar eden elektriksel inceleme bölgesidir; kesinlikle tek bir fiziksel arızadan kaynaklandığı iddia edilmez.'
  };
}

export function formatLayerEvalTexts(layerEvalMeta, referenceProfile, productConfig, lang = 'tr') {
  const l = normalizeLang(lang);
  const {
    priorityCounts,
    rawTriggersCount,
    groupedCount,
    layerBMeta,
    tolExceedCount,
    prodTolMv,
    ch1TolMv = null,
    ch2TolMv = null,
    ch1AutoMv = null,
    ch2AutoMv = null
  } = layerEvalMeta;
  const strokeMm = Number(productConfig && productConfig.strokeMm);
  const isLongStroke = Number.isFinite(strokeMm) && strokeMm >= 300;
  const effCh1Tol = ch1TolMv ?? prodTolMv ?? null;
  const effCh2Tol = ch2TolMv ?? prodTolMv ?? null;
  const hasAnyTol = Boolean((effCh1Tol && effCh1Tol > 0) || (effCh2Tol && effCh2Tol > 0));
  const autoTag =
    ch1AutoMv || ch2AutoMv
      ? l === 'en'
        ? ` · Auto CH1 ~${ch1AutoMv ?? '—'} / CH2 ~${ch2AutoMv ?? '—'} mV`
        : ` · Oto CH1 ~${ch1AutoMv ?? '—'} / CH2 ~${ch2AutoMv ?? '—'} mV`
      : '';

  const layerA = {
    ...layerEvalMeta.layerA,
    label:
      l === 'en'
        ? `Layer A (In-Recording Independent): ${priorityCounts.high} high, ${priorityCounts.medium} medium, ${priorityCounts.low} low priority zones (${rawTriggersCount} triggers → ${groupedCount} grouped${autoTag})`
        : `Katman A (Kayıt İçi Kanal Bazlı): ${priorityCounts.high} yüksek, ${priorityCounts.medium} orta, ${priorityCounts.low} düşük öncelikli bölge (${rawTriggersCount} tetik → ${groupedCount} bölge${autoTag})`
  };

  let layerB;
  if (!referenceProfile || !layerBMeta || !layerBMeta.hasReference) {
    layerB = {
      ...(layerBMeta || {}),
      hasReference: false,
      status: 'unverified_no_reference',
      label: l === 'en' ? 'No verified reference profile selected' : 'Doğrulanmış referans profili seçilmedi',
      detail: isLongStroke
        ? l === 'en'
          ? `Long-stroke product (${strokeMm} mm) — inspect if persistent elevated ripple exists; no fault decision is made without a verified healthy reference.`
          : `Uzun stroklu ürün (${strokeMm} mm) — kalıcı yüksek dalgalanma varsa incelenmelidir; ancak doğrulanmış sağlam referans profili olmadan kesin arıza kararı üretilmez.`
        : l === 'en'
          ? 'No verified healthy reference measurement is loaded for this product family/stroke; analysis relies on in-recording adaptive stability (Layer A).'
          : 'Bu ürün ailesi ve strok grubu için doğrulanmış sağlam referans ölçümü yüklü değil; analiz yalnızca kayıt içi adaptif stabilite (Katman A) temelinde çalıştı.',
      comparisons: []
    };
  } else if (layerBMeta.status === 'kind_mismatch') {
    const isPulseRef = layerBMeta.profileKind === 'pulse';
    layerB = {
      hasReference: true,
      profileName: referenceProfile.name,
      profileKind: layerBMeta.profileKind || 'analog',
      status: 'kind_mismatch',
      label:
        l === 'en'
          ? `Reference category mismatch (${referenceProfile.name})`
          : `Referans kategorisi kayıtla uyuşmuyor (${referenceProfile.name})`,
      detail: isPulseRef
        ? l === 'en'
          ? 'Selected reference is a Square Wave / Pulse Encoder profile, while active channels have analog roles.'
          : 'Seçili referans Kare Dalga / Enkoder kategorisinde; aktif kayıtta Enkoder rolünde kanal yok.'
        : l === 'en'
          ? 'Selected reference is an Analog (Stroke) profile, while active channels do not have matching Analog roles.'
          : 'Seçili referans Analog / Cetvel kategorisinde; aktif kayıtta eşleşen Analog kanal yok.',
      comparisons: []
    };
  } else {
    const comps = (layerBMeta.comparisons || []).map(x => {
      const isPulseComp = x.profileKind === 'pulse';
      let stateLabel = isPulseComp
        ? l === 'en'
          ? 'Matches encoder reference'
          : 'Enkoder referansıyla uyumlu'
        : l === 'en'
          ? 'Matches reference band'
          : 'Referans bandıyla uyumlu';
      if (x.elevReason === 'amplitude') {
        stateLabel =
          l === 'en'
            ? `Rail amplitude ${(x.currentAmpV || 0).toFixed(1)} V vs ref ${(x.refAmpV || 0).toFixed(1)} V (${(x.ampDiffPct || 0).toFixed(0)}% diff)`
            : `Ray genliği ${(x.currentAmpV || 0).toFixed(1)} V vs ref ${(x.refAmpV || 0).toFixed(1)} V (%${(x.ampDiffPct || 0).toFixed(0)} fark)`;
      } else if (x.elevReason === 'plateau_peak') {
        stateLabel =
          l === 'en'
            ? `Plateau overshoot ${(x.currentMaxMv || 0).toFixed(0)} mV vs ref max ${(x.refMaxMv || 0).toFixed(0)} mV`
            : `Plato taşması ${(x.currentMaxMv || 0).toFixed(0)} mV vs ref maks ${(x.refMaxMv || 0).toFixed(0)} mV`;
      } else if (x.elevReason === 'duty') {
        stateLabel =
          l === 'en'
            ? `Duty ${(x.currentDutyPct || 0).toFixed(1)}% vs ref ${(x.refDutyPct || 0).toFixed(1)}%`
            : `Doluluk %${(x.currentDutyPct || 0).toFixed(1)} vs ref %${(x.refDutyPct || 0).toFixed(1)}`;
      } else if (x.elevReason === 'p95') {
        stateLabel = isPulseComp
          ? l === 'en'
            ? `${x.ratioP95.toFixed(2)}× above ref plateau P95`
            : `Referans plato P95 değerinin ${x.ratioP95.toFixed(2)}× üzerinde`
          : l === 'en'
            ? `${x.ratioP95.toFixed(2)}× above ref P95`
            : `Referans P95 değerinin ${x.ratioP95.toFixed(2)}× üzerinde`;
      } else if (x.elevReason === 'med') {
        stateLabel = isPulseComp
          ? l === 'en'
            ? `${x.ratioMed.toFixed(2)}× above ref plateau median`
            : `Referans plato medyanının ${x.ratioMed.toFixed(2)}× üzerinde`
          : l === 'en'
            ? `${x.ratioMed.toFixed(2)}× above ref median`
            : `Referans medyanının ${x.ratioMed.toFixed(2)}× üzerinde`;
      }
      return { ...x, stateLabel };
    });
    const anyElevated = comps.some(x => x.state === 'elevated_vs_reference');
    layerB = {
      hasReference: true,
      profileName: referenceProfile.name,
      profileKind: layerBMeta.profileKind || 'analog',
      status: anyElevated ? 'elevated_vs_reference' : 'within_reference',
      label: anyElevated
        ? l === 'en'
          ? `Diverges from reference (${referenceProfile.name})`
          : `Referans profilinden ayrışma (${referenceProfile.name})`
        : l === 'en'
          ? `Matches reference (${referenceProfile.name})`
          : `Referans profiliyle uyumlu (${referenceProfile.name})`,
      detail: comps
        .map(x => {
          const core =
            x.profileKind === 'pulse'
              ? `${x.channelName}: ${(x.currentAmpV || 0).toFixed(1)} V · ${l === 'en' ? 'plateau' : 'plato'} ${x.currentP95Mv.toFixed(0)} vs ref ${x.refP95Mv.toFixed(0)} mV (${x.stateLabel})`
              : `${x.channelName}: med ${x.currentMedMv.toFixed(0)} vs ref ${x.refMedMv.toFixed(0)} mV (${x.stateLabel})`;
          return (
            core +
            (x.scaleMismatch
              ? l === 'en'
                ? ` [Note: different step ${x.currentStepMv} vs ${x.refStepMv} mV]`
                : ` [Not: farklı adım ${x.currentStepMv} vs ${x.refStepMv} mV]`
              : '')
          );
        })
        .join(' · '),
      comparisons: comps
    };
  }

  const tolDescParts = [];
  if (effCh1Tol) tolDescParts.push(`CH1 ${effCh1Tol} mV`);
  else if (hasAnyTol && ch1AutoMv) tolDescParts.push(`CH1 ${l === 'en' ? 'Auto' : 'Oto'} ~${ch1AutoMv} mV`);
  if (effCh2Tol) tolDescParts.push(`CH2 ${effCh2Tol} mV`);
  else if (hasAnyTol && ch2AutoMv) tolDescParts.push(`CH2 ${l === 'en' ? 'Auto' : 'Oto'} ~${ch2AutoMv} mV`);
  const tolDesc = tolDescParts.join(' · ') || (prodTolMv ? `${prodTolMv} mV` : '');

  const layerC = {
    hasTolerance: hasAnyTol,
    toleranceMv: effCh1Tol || effCh2Tol || prodTolMv || null,
    ch1TolMv: effCh1Tol,
    ch2TolMv: effCh2Tol,
    tolDesc,
    exceededCount: tolExceedCount,
    status: hasAnyTol ? (tolExceedCount > 0 ? 'exceeds_tolerance' : 'within_tolerance') : 'tolerance_unknown',
    label: hasAnyTol
      ? tolExceedCount > 0
        ? l === 'en'
          ? `Layer C (Tolerance ${tolDesc}): ${tolExceedCount} finding(s) exceed limit`
          : `Katman C (Mutlak Tolerans ${tolDesc}): ${tolExceedCount} bulgu/özet sınır üzerinde`
        : l === 'en'
          ? `Layer C (Tolerance ${tolDesc}): All regions within limit`
          : `Katman C (Mutlak Tolerans ${tolDesc}): Tüm bölgeler sınır içinde`
      : l === 'en'
        ? `Layer C (Tolerance): Unset (Auto CH1 ~${ch1AutoMv ?? '—'} / CH2 ~${ch2AutoMv ?? '—'} mV)`
        : `Katman C (Mutlak Tolerans): Tanımsız (Oto CH1 ~${ch1AutoMv ?? '—'} / CH2 ~${ch2AutoMv ?? '—'} mV)`
  };

  return { layerA, layerB, layerC };
}

// ---------------------------------------------------------------------------
// 3. Static UI Dictionary & Select Option Translations
// ---------------------------------------------------------------------------

export const UI_I18N = Object.freeze({
  tr: {
    // Topbar
    tabReview: '📊 İnceleme',
    tabFindingsPrefix: '🔎 Bulgular',
    tabInfo: '📋 Kayıt Bilgileri',
    openFileBtn: 'Dosya Aç',
    openFileTitle: 'Bilgisayardan .REC veya .CSV osiloskop kaydı aç (Sürükle-bırak destekli)',
    demoLabel: 'Örnek:',
    demoTitle: 'Örnek kayıt seçimi',
    demoWorkOpt: '— Çalışma Dosyası —',
    prodQuickLabel: 'Strok:',
    strokeQuickTitle: 'Etkin ölçüm stroku L (mm) — değiştirdikten sonra Set veya Enter ile uygulayın',
    strokeSetBtnTitle: 'Strok değerini uygula (Enter)',
    strokeCommittedTitle: 'Strok değeri aktif — tıklayarak temizleyebilir veya düzenleyebilirsiniz',
    inputEmptyTitle: 'Değer yazıp Set veya Enter ile uygulayın',
    inputClearTitle: 'Aktif değeri temizle / sıfırla',
    tolCh1QuickLabel: 'CH1 Tol:',
    tolCh1QuickTitle: 'CH1 mutlak tolerans eşiği (mV) — boş bırakılırsa CH1 kendi verisinden otomatik eşik çıkarır',
    tolCh2QuickLabel: 'CH2 Tol:',
    tolCh2QuickTitle: 'CH2 mutlak tolerans eşiği (mV) — boş bırakılırsa CH2 kendi verisinden otomatik eşik çıkarır',
    tolSetBtnTitle: 'Tolerans eşiğini uygula (Enter)',
    tolCommittedTitle: 'Tolerans eşiği aktif — tıklayarak silebilirsiniz',
    scanModePrefix: 'Oto:',
    scanManualHint: 'Manuel',
    scanModeAutoTitle: 'Tolerans girilmediğinde otomatik adaptif hassasiyet; seçince manuel toleransları temizler',
    scanModeTolActiveTitle: 'Manuel tolerans aktif — otomatik hassasiyete dönmek için buradan seçim yapabilirsiniz',
    openSettingsBtn: 'Ayarlar',
    openSettingsTitle: 'Kanal rolleri ve sağlam referans profilleri',
    openHelpTitle: 'Yardım / Help',
    langMenuTitle: 'Dil / Language',
    fullscreenOn: 'Tam ekrandan çık (ESC)',
    fullscreenOff: 'Tam ekran (ESC ile çık)',
    fullscreenTitle: 'Grafik ekranını tam ekrana al (ESC ile çık)',

    // Badges
    badgeDemo: 'Örnek Fixture',
    badgeWork: 'Çalışma Dosyası',
    badgeWaiting: 'Dosya Bekleniyor',

    // Tab 1 subbar
    resetBtn: '⟲ Tüm Kayıt',
    resetTitle: 'Tüm kayıt görünümüne dön (Kısayol: R)',
    autoYBtn: '↕ Oto Y',
    autoYTitle: 'Görünür sinyallere otomatik ortak dikey ölçek sığdır (Kısayol: F)',
    viewDivTitle: 'Ekran dikey görüntü ölçeği (10 div · V/div — görünür sinyali otomatik ortalar, veriyi değiştirmez)',
    signalModePrefix: 'Mod:',
    signalModeAnalog: 'Analog',
    signalModePulse: 'Enkoder',
    signalModeToPulseHint: '→ Enkoder',
    signalModeToAnalogHint: '→ Analog',
    signalModeToPulseTitle: 'Aktif analiz modu: Analog (Konum / Gürültü / Genel) · Tıklayarak Enkoder (Kare Dalga · iki kanal) moduna geçin',
    signalModeToAnalogTitle: 'Aktif analiz modu: Enkoder (Kare Dalga · iki kanal) · Tıklayarak Analog moda geçin',
    lowerModePrefix: 'Alt Grafik:',
    lowerModeVarBtn: 'Dalgalanma',
    lowerModeOutBtn: 'Sıçrama',
    lowerModePlateauBtn: 'Plato (mV)',
    lowerModeToOutHint: '→ Sıçrama',
    lowerModeToVarHint: '→ Dalgalanma',
    lowerModeToOutTitle: 'Şu anki alt grafik: Dalgalanma (P5–P95) · Tıklayınca Sıçrama moduna geçer',
    lowerModeToVarTitle: 'Şu anki alt grafik: Anlık Sıçrama Farkı · Tıklayınca Dalgalanma moduna geçer',
    lowerModePlateauTitle: 'Enkoder modunda alt grafik sabit olarak mantık platosu dalgalanmasını gösterir (geçiş kenarları hariç).',
    stripNoiseBase: 'Zemin',
    stripNoisePeak: 'En büyük darbe',
    stripWiperBase: 'Pürüz',
    stripWiperPeak: 'En büyük pürüz',
    toggleCluePinsBtn: 'Şüpheliler',
    toggleCluePinsTitle: 'Şüpheli bölge bant ve işaretçilerini göster/gizle',
    toggleRefPinsBtn: 'Referanslar',
    toggleRefPinsTitle: 'Sağlam referanstan sapan mor bölgeleri ve işaretçileri göster/gizle',
    toggleMarkPinsBtn: 'İşaretler',
    toggleMarkPinsTitle: 'Manuel eklenen sarı işaretleri göster/gizle',
    toggleBoundsBtn: 'Kare Sınırları',
    toggleBoundsTitle: 'Kare sınır çizgilerini göster/gizle',
    cursorABtn: 'İmleç A',
    cursorATitle: 'Grafik üzerinde tıklanan noktaya A imlecini koy (Shift+Tık)',
    cursorBBtn: 'İmleç B',
    cursorBTitle: 'Grafik üzerinde tıklanan noktaya B imlecini koy (Alt+Tık)',
    cursorClearTitle: 'A/B ölçüm imleçlerini temizle',
    prevClueBtn: '◀ Bulgu',
    prevClueTitle: 'Önceki işaret/bulgu/referans bölgesine git',
    nextClueBtn: 'Bulgu ▶',
    nextClueTitle: 'Sonraki işaret/bulgu/referans bölgesine git',
    markBtn: '📌 İşaretle',
    markTitle: 'Seçili imleç/aralığı sarı işaret olarak ekle (Bulgular sekmesinde listelenir)',
    exportMenuBtn: '📤 Dışa Aktar ▾',
    exportMenuTitle: 'Grafik veya seçili inceleme bölgesini PNG/PDF kanıt olarak dışa aktar',
    exportVisiblePngBtn: '🖼 Görünür Aralığı PNG Kaydet',
    exportSelectedPngBtn: '🖼 Seçili Bölgeyi PNG Kaydet',
    exportFullPngBtn: '🖼 Tüm Kaydı PNG Kaydet',
    exportSelectedPdfBtn: '📄 Seçili Bölgeyi PDF Kaydet',
    addVisibleFromMenuBtn: '➕ Görünür Aralığı Rapora Ekle',
    openReportFromMenuBtn: '📑 Rapor Hazırla...',
    mouseHint: 'Tekerlek: X/Y Zoom · Shift: X · Ctrl: Y · Orta Tuş: Pan · Sol: Kutu',
    mouseHintPulse: 'Tekerlek: Yatay (X) Zum · Ctrl: Y · Shift: X/Y · Orta Tuş: Pan · Sol: Yatay Şerit',
    mouseHintTitle: 'Fare kısayolları: Tekerlek=İmleç merkezli zoom · Shift/Ctrl=Eksen seçimi · Orta tuş sürükle=Gezinme (Pan) · Sol sürükle=Kutu/Şerit Zoom · Çift tık=Otomatik Ölçek',

    // Mark form & Strip & Card
    markVerdictLabel: 'Değerlendirme',
    markNoteLabel: 'İnceleme Notu',
    markNoteDefault: 'İncelenecek bölge',
    markSaveBtn: 'Kaydet',
    markCancelBtn: 'İptal',
    hoverDefault: 'Fareyle sinyal üzerinde gezerek örnek değerini okuyun.',
    candCardAddReportBtn: '📋 Rapora Ekle',
    candCardAddReportDone: '✓ Raporda',
    candCardDeleteMarkBtn: '🗑 İşareti Sil',
    candCardNotePlaceholder: 'Bu bölge için inceleme notu yazın...',
    candCardGoFindingsBtn: 'Bulgular Sekmesi',
    emptyStripText: "Kayıt açılmadı — '📂 Dosya Aç' ile .REC / .CSV seçin veya pencereye sürükleyip bırakın.",
    emptyPlotText: "İncelemek için '📂 Dosya Aç' butonunu kullanın veya .REC / .CSV dosyasını sürükleyip bırakın.",

    // Tab 2 Findings
    addVisibleToReportBtn: '➕ Aktif Grafik Aralığını Rapora Ekle',
    legendCovered: 'Ölçüm kapsamındaki bölge',
    legendUnmeasured: 'Ölçülmemiş bölge (sağlıklı varsayılmaz)',
    legendHigh: 'Yüksek öncelikli inceleme',
    legendMed: 'Orta/tekrarlı inceleme',
    temporalZonesHeading: 'Birleşik İnceleme Bölgeleri (Şüpheliler · Referans Sapmaları · Manuel İşaretler)',
    filterSourceLabel: 'Kaynak / Renk',
    filterTierLabel: 'Öncelik Görünümü',
    filterChLabel: 'Kanal',
    filterCatLabel: 'Bulgu Türü',
    thPriority: 'Öncelik / Sınıf',
    thChannels: 'Kanal(lar)',
    thType: 'Bulgu / İşaret Türü',
    thRange: 'Kare / Örnek Aralığı',
    thDeviation: 'Ölçülen Sapma',
    thSeparation: 'Ayrışma / Bağlam',
    thStrokeZone: 'Tekrarlanan / Strok Konumu',
    thNote: 'İnceleme Notu',
    thAction: 'İşlemler',
    addMarkFromFindingsBtn: '📌 Aktif Görünümü İşaretle',
    clearAllMarksBtn: '🧹 İşaretleri Temizle',
    exportNotesBtn: '⬇ Not / Bulgu CSV İndir',

    // Tab 3 Info
    sampleInspHeading: 'Ham Örnek ve ADC Denetçisi',
    frameLabel: 'Kare',
    prevFrameBtn: '◀ Kare',
    gotoFrameBtn: 'Git',
    nextFrameBtn: 'Kare ▶',
    onlyNotableLabel: 'Yalnızca yüksek sapmalı örnekler',
    sampleInspectorHint: 'Kare tuşları bu sekmede gezinir; "Yalnızca yüksek sapmalı örnekler" açıkken sapmasız kareler otomatik atlanır. Bir satıra tıkladığınızda o örneği İnceleme grafiğinde açar; A / B tuşları sekmeden çıkmadan imleç bırakır.',
    thSiPoint: 'Kare · Nokta #',
    thSiNom: 'Nominal (s)',
    thSiCh1Code: 'CH1 Ham Kod',
    thSiCh1V: 'CH1 Gerilim (V)',
    thSiCh1Dev: 'CH1 Sapma (mV)',
    thSiCh1Pair: 'CH1 Çift Farkı',
    thSiCh2Code: 'CH2 Ham Kod',
    thSiCh2V: 'CH2 Gerilim (V)',
    thSiCh2Dev: 'CH2 Sapma (mV)',
    thSiCh2Pair: 'CH2 Çift Farkı',
    thSiCursor: 'İmleç',

    // Settings Modal
    settingsModalTitle: '⚙ Uygulama Ayarları',
    settingsSubtitle: 'Marka/rapor görünümünü, kanal rollerini ve sağlam referans profillerini yönetin.',
    grpBrandLegend: '1. Marka ve Rapor Teması',
    grpRoleLegend: '2. Kanal Rolleri (Sabit-Gürültü / Konum / Kare Dalga-Enkoder / Genel)',
    roleCh1Label: 'CH1 Rolü',
    roleCh2Label: 'CH2 Rolü',
    grpRefLegend: '3. Sağlam Referans Profilleri (Katman B)',
    refKindAnalogTab: 'Analog / Cetvel (Strok Grupları)',
    refKindPulseTab: 'Kare Dalga / Enkoder',
    refProfNameLabel: 'Referans Adı',
    refProfStrokeLabel: 'Strok (mm · Zorunlu) *',
    createRefBtn: '➕ Aktif Kaydı Kaydet',
    importRefBtn: '📂 İçe Aktar (.json / .rec / .csv)',
    exportAllRefBtn: '💾 Toplu JSON Dışa Aktar',
    refPendingTitle: 'Tekil Kayıt İçe Aktarma (Ad & Strok Onayı)',
    refPendingNameLabel: 'Referans Adı *',
    refPendingStrokeLabel: 'Strok (mm · Zorunlu) *',
    confirmRefImportBtn: '✓ Referans Olarak Kaydet',
    cancelRefImportBtn: '✕ İptal',
    brandCompanyNameLabel: 'Firma / Marka Adı (Opsiyonel)',
    brandCompanyNamePlaceholder: 'Örn: Firma veya Laboratuvar Adı',
    brandLogoLabel: 'Üst Çubuk ve PDF Rapor Logosu',
    brandLogoUploadBtn: '🖼 Logo Yükle (PNG/SVG)',
    brandLogoClearBtn: '✕ Logoyu Kaldır',
    brandLogoHint: 'Yatay (~2.5:1 – 4:1) şeffaf PNG/SVG önerilir. Aynı renk zeminle karışmaması için logoya otomatik ince dış çizgi uygulanır.',
    brandLogoHeightLabel: 'Logo Yüksekliği',
    brandShowNameWithLogoLabel: 'Logo yanında firma adını göster',
    brandLogoLightBgLabel: 'Logo arkasına kontrast zemin ekle',
    brandHeaderColorLabel: 'Üst Çubuk ve Rapor Teması (Koyu / Açık Kontrast)',
    brandThemeDarkBadge: 'Koyu Tema',
    brandThemeLightBadge: 'Açık Tema',
    brandCustomColorBtnTitle: 'Özel renk seç (palet / HEX / ekrandan damlalık)',
    brandEyedropperBtn: '💧 Ekrandan Seç',
    brandWinColorBtn: '🎨 Sistem Paleti',
    brandColorDoneBtn: 'Tamam',
    brandResetColorBtn: 'Varsayılan',
    settingsFactoryResetBtn: '↺ Fabrika Varsayılanlarına Dön',
    settingsSaveBtn: '💾 Kaydet ve Uygula',
    settingsCancelBtn: 'Kapat',
    reportNoSessionMsg: 'Henüz bir osiloskop kaydı yüklenmedi. PDF rapor oluşturmak için önce "Dosya Aç" ile bir .REC veya .CSV dosyası açın.',

    // Report Modal
    reportModalTitle: '📑 Teknik İnceleme Raporu Hazırlama',
    reportAssessLabel: 'Teknik Personel Değerlendirmesi (Opsiyonel)',
    reportSerialLabel: 'Model / Seri No (Opsiyonel)',
    reportSerialPlaceholder: 'Dosya adı veya seri no (ör. SN-2026-0412)',
    reportTechLabel: 'İnceleyen Personel Adı (Opsiyonel)',
    reportNoteLabel: 'Teknik Değerlendirme Notu',
    reportTechPlaceholder: 'Örn: Teknik Servis Müh.',
    reportNotePlaceholder: 'Varsa genel servis gözlemlerini ve test koşullarını ekleyin...',
    reportQueueTitlePrefix: 'Rapora Seçilen İnceleme Bölgeleri',
    reportAutoFillBtn: '✨ Bulguları Otomatik Doldur',
    reportAddCurrentViewBtn: '➕ Aktif Grafik Bölgesini Ekle',
    reportClearItemsBtn: 'Listeyi Temizle',
    reportFooterDisclaimer: 'Yazılım otomatik sağlam/arızalı kararı vermez. Kanal rolü veya kalibrasyon güncellenirse rapor değerleri otomatik yenilenir.',
    reportGeneratePdfBtn: '📄 PDF Rapor Oluştur',
    reportCloseBtn: 'Kapat',
    photoCropModalTitle: '✂ Bulgu Fotoğrafı Kırp ve Sıkıştır',
    photoPreset43: '4:3 Standart',
    photoPreset169: '16:9 Geniş',
    photoPreset11: '1:1 Kare',
    photoCropStageHint: 'Sürükleyerek konumlandırın · Fare tekerleği veya kaydırıcı ile yakınlaştırın',
    photoCropZoomLabel: 'Yakınlaştırma',
    photoCropRotateBtn: '↻ 90° Döndür',
    photoCropResetBtn: '↺ Sıfırla',
    photoCropQualityLabel: 'Sıkıştırma:',
    photoCropCaptionLabel: 'Fotoğraf Alt Yazısı (Opsiyonel)',
    photoCropCaptionPlaceholder: 'Örn: 120 mm bölgesinde temas yüzeyi aşınması',
    photoCropPickOtherBtn: '📂 Başka Fotoğraf Seç',
    photoCropApplyBtn: '✓ Kırp ve Bulguya Ekle',
    photoCropCancelBtn: 'İptal',

    // Options
    options: {
      candFilterSource: {
        all: 'Tümü (Kırmızı + Mor + Sarı)',
        finding: 'Kırmızı/Turuncu: Otomatik Bulgular',
        reference: 'Mor: Referans Sapmaları',
        manual: 'Sarı: Manuel İşaretler'
      },
      candFilterTier: {
        priority: 'Öncelikli Bulgular (Yüksek + Orta)',
        high: 'Yalnızca Yüksek Öncelikli',
        all: 'Tüm Bulgular (Düşük Öncelikliler Dahil)',
        topblocks: 'En Yüksek Dalgalı Bloklar (Klasik Top 10)'
      },
      candFilterCh: {
        all: 'Tüm Kanallar',
        '0': 'CH1',
        '1': 'CH2',
        both: 'Eşzamanlı (CH1+CH2)'
      },
      candFilterCat: {
        all: 'Tüm Türler',
        tolerance_exceedance: 'Tolerans Üstü Sapma',
        reference_deviation: 'Referans Sapması',
        repeated_noise_burst: 'Tekrarlayan Noise Kümesi',
        isolated_spike: 'Ani Gerilim Sıçraması',
        sudden_dropout: 'Kontak / Seviye Basamağı',
        local_thickness_increase: 'Yerel Kalınlık Artışı',
        noise_level_shift: 'Noise Seviye Kayması',
        prolonged_instability: 'Uzamış Noise Yükselmesi',
        sustained_high_ripple: 'Sürekli Taban Dalgalanması',
        adc_saturation: 'ADC Ölçüm Sınırı',
        pulse_missing: 'Kayıp Darbe / Uzamış Periyot',
        pulse_glitch: 'Parazit Darbesi / Kenar Sıçraması',
        pulse_duty_drift: 'Doluluk Oranı (Duty) Kayması',
        pulse_plateau_noise: 'Plato Çınlaması / Taşma',
        pulse_stuck_level: 'Sabit Seviyede Takılma',
        pulse_quadrature_phase: 'Kuadratür A/B Faz Uyumsuzluğu'
      },
      roleCh: {
        auto: 'Otomatik Öneri',
        noise: 'Sabit / Gürültü Kanalı',
        wiper: 'Konum / Hareket Çıkışı',
        pulse: 'Kare Dalga / Enkoder',
        unknown: 'Genel Sinyal'
      },
      scanModeSelect: {
        sensitive: 'Hassas',
        balanced: 'Dengeli',
        strict: 'Yüksek Eşik'
      },
      markVerdict: {
        'İnceleme Adayı': 'İnceleme Adayı',
        'Şüpheli Temas / Noise': 'Şüpheli Temas / Noise',
        'Tekrarlanan Strok Bölgesi': 'Tekrarlanan Strok Bölgesi',
        'Kayıt / Cihaz Ayar Artefaktı': 'Kayıt / Cihaz Ayar Artefaktı',
        'Normal Değişim': 'Normal Değişim',
        'Çözüldü': 'Çözüldü'
      },
      reportAssessmentSelect: {
        not_evaluated: 'Değerlendirme yapılmadı (Varsayılan)',
        suitable: 'Uygun',
        not_suitable: 'Uygun değil',
        further_inspection: 'Ek inceleme gerekli'
      },
      photoCropQuality: {
        high: 'Yüksek (≤260 KB)',
        balanced: 'Dengeli (≤150 KB)',
        compact: 'Küçük (≤85 KB)'
      }
    }
  },
  en: {
    // Topbar
    tabReview: '📊 Review',
    tabFindingsPrefix: '🔎 Findings',
    tabInfo: '📋 Recording Info',
    openFileBtn: 'Open File',
    openFileTitle: 'Open .REC or .CSV oscilloscope recording from computer (Drag & drop supported)',
    demoLabel: 'Sample:',
    demoTitle: 'Sample fixture selection',
    demoWorkOpt: '— Working File —',
    prodQuickLabel: 'Stroke:',
    strokeQuickTitle: 'Effective stroke length L (mm) — click Set or press Enter to apply',
    strokeSetBtnTitle: 'Apply stroke length (Enter)',
    strokeCommittedTitle: 'Stroke length active — click to clear or edit',
    inputEmptyTitle: 'Enter value then click Set or press Enter',
    inputClearTitle: 'Clear / reset active value',
    tolCh1QuickLabel: 'CH1 Tol:',
    tolCh1QuickTitle: 'CH1 tolerance limit (mV) — leave empty to derive CH1 adaptive floor from CH1 data',
    tolCh2QuickLabel: 'CH2 Tol:',
    tolCh2QuickTitle: 'CH2 tolerance limit (mV) — leave empty to derive CH2 adaptive floor from CH2 data',
    tolSetBtnTitle: 'Apply tolerance threshold (Enter)',
    tolCommittedTitle: 'Tolerance threshold active — click to clear',
    scanModePrefix: 'Auto:',
    scanManualHint: 'Manual',
    scanModeAutoTitle: 'Auto adaptive sensitivity; choosing an auto mode clears manual Tol thresholds',
    scanModeTolActiveTitle: 'Manual tolerance active — choose an Auto option to clear and return to adaptive scanning',
    openSettingsBtn: 'Settings',
    openSettingsTitle: 'Channel roles and healthy reference profiles',
    openHelpTitle: 'Help / User Manual',
    langMenuTitle: 'Language / Dil',
    fullscreenOn: 'Exit Fullscreen (ESC)',
    fullscreenOff: 'Fullscreen (ESC to exit)',
    fullscreenTitle: 'Expand waveform screen to fullscreen (ESC to exit)',

    // Badges
    badgeDemo: 'Sample Fixture',
    badgeWork: 'Working File',
    badgeWaiting: 'Waiting for File',

    // Tab 1 subbar
    resetBtn: '⟲ Full Span',
    resetTitle: 'Reset to full recording extent (Shortcut: R)',
    autoYBtn: '↕ Fit Y',
    autoYTitle: 'Auto-fit shared vertical scale across visible traces (Shortcut: F)',
    viewDivTitle: 'Display vertical grid scale (10 div · V/div — auto-centers on visible signal, never alters data)',
    signalModePrefix: 'Mode:',
    signalModeAnalog: 'Analog',
    signalModePulse: 'Encoder',
    signalModeToPulseHint: '→ Encoder',
    signalModeToAnalogHint: '→ Analog',
    signalModeToPulseTitle: 'Active analysis mode: Analog (Position / Noise / Generic) · Click to switch to Encoder (Square Wave · both channels) mode',
    signalModeToAnalogTitle: 'Active analysis mode: Encoder (Square Wave · both channels) · Click to switch to Analog mode',
    lowerModePrefix: 'Lower Plot:',
    lowerModeVarBtn: 'Fluctuation',
    lowerModeOutBtn: 'Outliers',
    lowerModePlateauBtn: 'Plateau (mV)',
    lowerModeToOutHint: '→ Outliers',
    lowerModeToVarHint: '→ Fluctuation',
    lowerModeToOutTitle: 'Current lower plot: Local Fluctuation · Click to switch to Outliers',
    lowerModeToVarTitle: 'Current lower plot: Outliers Diff · Click to switch to Local Fluctuation',
    lowerModePlateauTitle: 'In Encoder mode, the lower plot displays logic plateau ripple (switching edges excluded).',
    stripNoiseBase: 'Baseline',
    stripNoisePeak: 'Peak burst',
    stripWiperBase: 'Ripple',
    stripWiperPeak: 'Peak ripple',
    toggleCluePinsBtn: 'Suspected',
    toggleCluePinsTitle: 'Show/hide inspection bands and pins',
    toggleRefPinsBtn: 'References',
    toggleRefPinsTitle: 'Show/hide purple healthy-reference deviation zones and pins',
    toggleMarkPinsBtn: 'Marks',
    toggleMarkPinsTitle: 'Show/hide yellow manual inspection marks',
    toggleBoundsBtn: 'Frame Bounds',
    toggleBoundsTitle: 'Show/hide frame boundary vertical lines',
    cursorABtn: 'Cursor A',
    cursorATitle: 'Place Cursor A anywhere on plot (Shift+Click)',
    cursorBBtn: 'Cursor B',
    cursorBTitle: 'Place Cursor B anywhere on plot (Alt+Click)',
    cursorClearTitle: 'Clear A/B measurement cursors',
    prevClueBtn: '◀ Finding',
    prevClueTitle: 'Jump to previous mark / finding / reference region',
    nextClueBtn: 'Finding ▶',
    nextClueTitle: 'Jump to next mark / finding / reference region',
    markBtn: '📌 Mark',
    markTitle: 'Mark selected cursor/range on graph (listed in Findings tab)',
    exportMenuBtn: '📤 Export ▾',
    exportMenuTitle: 'Export graph or selected zone as high-DPI PNG / PDF evidence',
    exportVisiblePngBtn: '🖼 Save Visible Range PNG',
    exportSelectedPngBtn: '🖼 Save Selected Zone PNG',
    exportFullPngBtn: '🖼 Save Full Recording PNG',
    exportSelectedPdfBtn: '📄 Save Selected Zone PDF',
    addVisibleFromMenuBtn: '➕ Add Visible Range to Report',
    openReportFromMenuBtn: '📑 Build Report...',
    mouseHint: 'Wheel: X/Y Zoom · Shift: X · Ctrl: Y · Middle Drag: Pan · Left Drag: Box Zoom',
    mouseHintPulse: 'Wheel: Horizontal (X) Zoom · Ctrl: Y · Shift: X/Y · Middle Drag: Pan · Left Drag: Time Strip',
    mouseHintTitle: 'Mouse shortcuts: Wheel=Cursor-centered zoom · Shift/Ctrl=Axis override · Middle drag=Pan · Left drag=Box/Strip zoom · Double-click=Auto-scale',

    // Mark form & Strip & Card
    markVerdictLabel: 'Evaluation',
    markNoteLabel: 'Inspection Note',
    markNoteDefault: 'Region to inspect',
    markSaveBtn: 'Save',
    markCancelBtn: 'Cancel',
    hoverDefault: 'Hover over a trace to inspect exact sample value.',
    candCardAddReportBtn: '📋 Add to Report',
    candCardAddReportDone: '✓ Queued',
    candCardDeleteMarkBtn: '🗑 Delete Mark',
    candCardNotePlaceholder: 'Enter note for this region...',
    candCardGoFindingsBtn: 'Findings Tab',
    emptyStripText: "No recording loaded — click '📂 Open File' for .REC / .CSV or drag & drop here.",
    emptyPlotText: "Use '📂 Open File' or drag & drop a .REC / .CSV recording to begin.",

    // Tab 2 Findings
    addVisibleToReportBtn: '➕ Add Active Plot Range to Report',
    legendCovered: 'Measured stroke region',
    legendUnmeasured: 'Unmeasured region (NOT assumed healthy)',
    legendHigh: 'High-priority review',
    legendMed: 'Medium / recurring review',
    temporalZonesHeading: 'Unified Inspection Regions (Findings · Reference Deviations · Manual Marks)',
    filterSourceLabel: 'Source / Color',
    filterTierLabel: 'Priority View',
    filterChLabel: 'Channel',
    filterCatLabel: 'Finding Type',
    thPriority: 'Priority / Class',
    thChannels: 'Channel(s)',
    thType: 'Finding / Mark Type',
    thRange: 'Frame / Sample Span',
    thDeviation: 'Measured Deviation',
    thSeparation: 'Separation / Context',
    thStrokeZone: 'Recurring / Stroke Position',
    thNote: 'Inspection Note',
    thAction: 'Actions',
    addMarkFromFindingsBtn: '📌 Bookmark Active View',
    clearAllMarksBtn: '🧹 Clear Manual Marks',
    exportNotesBtn: '⬇ Download Notes & Findings CSV',

    // Tab 3 Info
    sampleInspHeading: 'Raw Sample & ADC Inspector',
    frameLabel: 'Frame',
    prevFrameBtn: '◀ Frame',
    gotoFrameBtn: 'Go',
    nextFrameBtn: 'Frame ▶',
    onlyNotableLabel: 'High-deviation samples only',
    sampleInspectorHint: 'Frame buttons navigate inside this tab; when "High-deviation samples only" is checked, clean frames are skipped automatically. Click a row to open that sample on the Review plot; A / B buttons set cursors without leaving this tab.',
    thSiPoint: 'Frame · Sample #',
    thSiNom: 'Nominal (s)',
    thSiCh1Code: 'CH1 Raw Code',
    thSiCh1V: 'CH1 Voltage (V)',
    thSiCh1Dev: 'CH1 Dev (mV)',
    thSiCh1Pair: 'CH1 Pair Diff',
    thSiCh2Code: 'CH2 Raw Code',
    thSiCh2V: 'CH2 Voltage (V)',
    thSiCh2Dev: 'CH2 Dev (mV)',
    thSiCh2Pair: 'CH2 Pair Diff',
    thSiCursor: 'Cursor',

    // Settings Modal
    settingsModalTitle: '⚙ Application Settings',
    settingsSubtitle: 'Configure brand/report appearance, channel roles, and healthy reference profiles.',
    grpBrandLegend: '1. Brand & Report Theme',
    grpRoleLegend: '2. Channel Roles (DC-Noise / Position / Square Wave-Pulse / Generic)',
    roleCh1Label: 'CH1 Role',
    roleCh2Label: 'CH2 Role',
    grpRefLegend: '3. Healthy Reference Profiles (Layer B)',
    refKindAnalogTab: 'Analog / Position (Stroke Groups)',
    refKindPulseTab: 'Square Wave / Encoder',
    refProfNameLabel: 'Reference Name',
    refProfStrokeLabel: 'Stroke (mm · Required) *',
    createRefBtn: '➕ Save Active Recording',
    importRefBtn: '📂 Import (.json / .rec / .csv)',
    exportAllRefBtn: '💾 Export Batch JSON',
    refPendingTitle: 'Single Recording Import (Name & Stroke Confirmation)',
    refPendingNameLabel: 'Reference Name *',
    refPendingStrokeLabel: 'Stroke (mm · Required) *',
    confirmRefImportBtn: '✓ Save as Reference',
    cancelRefImportBtn: '✕ Cancel',
    brandCompanyNameLabel: 'Company / Brand Name (Optional)',
    brandCompanyNamePlaceholder: 'e.g., Company or Test Lab Name',
    brandLogoLabel: 'Topbar & PDF Report Logo',
    brandLogoUploadBtn: '🖼 Upload Logo (PNG/SVG)',
    brandLogoClearBtn: '✕ Remove Logo',
    brandLogoHint: 'Horizontal (~2.5:1 – 4:1) transparent PNG/SVG recommended. A subtle thin outer contour keeps same-color logos legible against the header.',
    brandLogoHeightLabel: 'Logo Height',
    brandShowNameWithLogoLabel: 'Show company name next to logo',
    brandLogoLightBgLabel: 'Add logo contrast backing',
    brandHeaderColorLabel: 'Header & Report Theme (Auto Dark / Light)',
    brandThemeDarkBadge: 'Dark Theme',
    brandThemeLightBadge: 'Light Theme',
    brandCustomColorBtnTitle: 'Pick custom color (palette / HEX / screen eyedropper)',
    brandEyedropperBtn: '💧 Pick from Screen',
    brandWinColorBtn: '🎨 System Picker',
    brandColorDoneBtn: 'Done',
    brandResetColorBtn: 'Reset',
    settingsFactoryResetBtn: '↺ Factory Reset Defaults',
    settingsSaveBtn: '💾 Save & Apply',
    settingsCancelBtn: 'Close',
    reportNoSessionMsg: 'No oscilloscope recording is loaded yet. Open a .REC or .CSV file first via "Open File" before generating a PDF report.',

    // Report Modal
    reportModalTitle: '📑 Technical Waveform Inspection Report Builder',
    reportAssessLabel: 'Technician Evaluation (Optional)',
    reportSerialLabel: 'Model / Serial No (Optional)',
    reportSerialPlaceholder: 'Filename or serial (e.g. SN-2026-0412)',
    reportTechLabel: 'Inspector Name (Optional)',
    reportNoteLabel: 'Technician Evaluation Notes',
    reportTechPlaceholder: 'e.g., Service Engineer',
    reportNotePlaceholder: 'Add general inspection observations and test fixture conditions...',
    reportQueueTitlePrefix: 'Queued Inspection Regions',
    reportAutoFillBtn: '✨ Auto-Fill Findings',
    reportAddCurrentViewBtn: '➕ Add Active Plot Range',
    reportClearItemsBtn: 'Clear List',
    reportFooterDisclaimer: 'Software does not auto-judge pass/fail. Values refresh automatically if channel roles or calibration change.',
    reportGeneratePdfBtn: '📄 Generate PDF Report',
    reportCloseBtn: 'Close',
    photoCropModalTitle: '✂ Crop & Compress Finding Photo',
    photoPreset43: '4:3 Standard',
    photoPreset169: '16:9 Wide',
    photoPreset11: '1:1 Square',
    photoCropStageHint: 'Drag image to pan · Scroll mouse wheel or drag slider to zoom',
    photoCropZoomLabel: 'Zoom',
    photoCropRotateBtn: '↻ Rotate 90°',
    photoCropResetBtn: '↺ Reset',
    photoCropQualityLabel: 'Compression:',
    photoCropCaptionLabel: 'Photo Caption (Optional)',
    photoCropCaptionPlaceholder: 'e.g., Worn wiper contact surface near 120 mm',
    photoCropPickOtherBtn: '📂 Choose Different Photo',
    photoCropApplyBtn: '✓ Crop & Attach to Finding',
    photoCropCancelBtn: 'Cancel',

    // Options
    options: {
      candFilterSource: {
        all: 'All (Red + Purple + Gold)',
        finding: 'Red/Orange: Auto Findings',
        reference: 'Purple: Reference Deviations',
        manual: 'Gold: Manual Marks'
      },
      candFilterTier: {
        priority: 'Prioritized Findings (High + Medium)',
        high: 'High Priority Only',
        all: 'All Findings (Including Low Priority)',
        topblocks: 'Highest Variation Blocks (Classic Top 10)'
      },
      candFilterCh: {
        all: 'All Channels',
        '0': 'CH1',
        '1': 'CH2',
        both: 'Coincident (CH1+CH2)'
      },
      candFilterCat: {
        all: 'All Types',
        tolerance_exceedance: 'Above Tolerance (Tol mV)',
        reference_deviation: 'Healthy Reference Deviation',
        repeated_noise_burst: 'Repeated Noise Burst Cluster',
        isolated_spike: 'Sharp Voltage Spike',
        sudden_dropout: 'Contact / Level Step',
        local_thickness_increase: 'Local Thickness Increase',
        noise_level_shift: 'Noise Level Shift',
        prolonged_instability: 'Prolonged Noise Elevation',
        sustained_high_ripple: 'Sustained Baseline Ripple',
        adc_saturation: 'ADC Rail Limit',
        pulse_missing: 'Missing Pulse / Period Gap',
        pulse_glitch: 'Pulse Glitch / Edge Bounce',
        pulse_duty_drift: 'Duty Cycle Drift',
        pulse_plateau_noise: 'Plateau Ringing / Overshoot',
        pulse_stuck_level: 'Stuck Logic Level',
        pulse_quadrature_phase: 'Quadrature A/B Phase Mismatch'
      },
      roleCh: {
        auto: 'Auto Suggest',
        noise: 'DC / Noise Monitor',
        wiper: 'Position / Motion Output',
        pulse: 'Square Wave / Pulse Encoder',
        unknown: 'Generic Signal'
      },
      scanModeSelect: {
        sensitive: 'Sensitive',
        balanced: 'Balanced',
        strict: 'Strict'
      },
      markVerdict: {
        'İnceleme Adayı': 'Inspection Candidate',
        'Şüpheli Temas / Noise': 'Suspected Contact / Noise',
        'Tekrarlanan Strok Bölgesi': 'Recurring Stroke Region',
        'Kayıt / Cihaz Ayar Artefaktı': 'Recording / Scale Artifact',
        'Normal Değişim': 'Normal Variation',
        'Çözüldü': 'Resolved'
      },
      reportAssessmentSelect: {
        not_evaluated: 'Not evaluated (Default)',
        suitable: 'Suitable (Acceptable)',
        not_suitable: 'Not suitable',
        further_inspection: 'Further inspection required'
      },
      photoCropQuality: {
        high: 'High (≤260 KB)',
        balanced: 'Balanced (≤150 KB)',
        compact: 'Compact (≤85 KB)'
      }
    }
  }
});
