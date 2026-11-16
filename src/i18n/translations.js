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
      if (norm === 'noise') return 'Noise Monitor';
      if (norm === 'wiper') return 'Position Output';
      return 'Unknown';
    }
    if (norm === 'noise') return 'Noise Kanalı';
    if (norm === 'wiper') return 'Cetvel Çıkışı';
    return 'Bilinmiyor';
  }
  if (variant === 'badge') {
    if (l === 'en') {
      if (norm === 'noise') return 'Noise';
      if (norm === 'wiper') return 'Position';
      return '?';
    }
    if (norm === 'noise') return 'Noise';
    if (norm === 'wiper') return 'Cetvel';
    return '?';
  }
  if (l === 'en') {
    if (norm === 'noise') return 'Noise Monitor';
    if (norm === 'wiper') return 'Position Output';
    return 'Unknown / Undetermined';
  }
  if (norm === 'noise') return 'Noise Kanalı';
  if (norm === 'wiper') return 'Cetvel Çıkışı';
  return 'Bilinmiyor / Belirsiz';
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
      sustained_quant: 'Sürekli Kuantalama / Taban Kalınlığı (1–2 LSB)'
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
      sustained_quant: 'Continuous Quantization / Baseline Thickness (1–2 LSB)'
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
  if (mode === 'pair_spread') {
    return l === 'en'
      ? {
          yAxisTitle: 'Pair Spread (mV)',
          caption: 'Intra-Pair Diff |V[2k]−V[2k+1]| (mV — diagnostic view)',
          lineLabel: 'Max intra-pair diff |V[2k]−V[2k+1]|',
          markerLabel: 'Pair midpoint jump',
          traceYTitle: 'Pair Envelope & Step (mV)'
        }
      : {
          yAxisTitle: 'Çift Farkı (mV)',
          caption: 'Çift-İçi Fark |V[2k]−V[2k+1]| (mV — tanısal gözlem)',
          lineLabel: 'Maks. çift içi fark |V[2k]−V[2k+1]|',
          markerLabel: 'Çift orta-nokta sıçraması',
          traceYTitle: 'Çift Zarfı & Adım (mV)'
        };
  }
  if (mode === 'sample_residual') {
    return l === 'en'
      ? {
          yAxisTitle: 'Residual r_j (mV)',
          caption: 'Per-Sample Detrended Residual r_j (mV)',
          lineLabel: 'Per-sample trend residual r_j (mV)',
          markerLabel: null,
          traceYTitle: 'Trend Residual r_j (mV)'
        }
      : {
          yAxisTitle: 'Residual r_j (mV)',
          caption: 'Nokta Bazlı Trend Sapması r_j (mV)',
          lineLabel: 'Nokta bazlı trend sapması r_j (mV)',
          markerLabel: null,
          traceYTitle: 'Trendden Sapma r_j (mV)'
        };
  }
  if (mode === 'velocity') {
    return l === 'en'
      ? {
          yAxisTitle: 'Slope (V/nom.s)',
          caption: 'Nominal Voltage Slope dV/dt (V/nom.s — not physical velocity)',
          lineLabel: 'Nominal voltage slope dV/dt (V/nom.s)',
          markerLabel: null,
          traceYTitle: 'Nominal Slope (V/nom.s)'
        }
      : {
          yAxisTitle: 'Eğim (V/nom.s)',
          caption: 'Nominal Gerilim Eğimi dV/dt (V/nominal s — fiziksel hız değildir)',
          lineLabel: 'Nominal gerilim eğimi dV/dt (V/nom.s)',
          markerLabel: null,
          traceYTitle: 'Nominal Eğim (V/nom.s)'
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
        ? 'Both channels remain in a narrow voltage band; sweeping position output could not be distinguished.'
        : 'Her iki kanal da dar gerilim aralığında sabit; değişken cetvel çıkışı ayırt edilemedi.';
    return [msg, msg];
  }
  const st = rs.stats;
  const fmtNoise = s =>
    l === 'en'
      ? `Narrow voltage band (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, median ${s.medianV.toFixed(2)} V) · Noise Monitor candidate.`
      : `Dar gerilim bandı (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, medyan ${s.medianV.toFixed(2)} V) · Noise kanalı adayı.`;
  const fmtWiper = s =>
    l === 'en'
      ? `Wide voltage sweep (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, Δ=${s.spanV.toFixed(2)} V) · Position Output candidate.`
      : `Geniş gerilim değişimi (${s.minV.toFixed(2)}–${s.maxV.toFixed(2)} V, Δ=${s.spanV.toFixed(2)} V) · Cetvel çıkış kanalı adayı.`;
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
  const { priorityCounts, rawTriggersCount, groupedCount, layerBMeta, tolExceedCount, prodTolMv } = layerEvalMeta;
  const strokeMm = Number(productConfig && productConfig.strokeMm);
  const isLongStroke = Number.isFinite(strokeMm) && strokeMm >= 300;

  const layerA = {
    ...layerEvalMeta.layerA,
    label:
      l === 'en'
        ? `Layer A (In-Recording Adaptive): ${priorityCounts.high} high, ${priorityCounts.medium} medium, ${priorityCounts.low} low priority zones (${rawTriggersCount} raw triggers → ${groupedCount} grouped)`
        : `Katman A (Kayıt İçi Adaptif): ${priorityCounts.high} yüksek, ${priorityCounts.medium} orta, ${priorityCounts.low} düşük öncelikli bölge (${rawTriggersCount} ham tetik → ${groupedCount} birleşik bölge)`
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
  } else {
    const comps = (layerBMeta.comparisons || []).map(x => {
      let stateLabel = l === 'en' ? 'Matches reference band' : 'Referans bandıyla uyumlu';
      if (x.elevReason === 'p95') {
        stateLabel = l === 'en' ? `${x.ratioP95.toFixed(2)}× above ref P95` : `Referans P95 değerinin ${x.ratioP95.toFixed(2)}× üzerinde`;
      } else if (x.elevReason === 'med') {
        stateLabel = l === 'en' ? `${x.ratioMed.toFixed(2)}× above ref median` : `Referans medyanının ${x.ratioMed.toFixed(2)}× üzerinde`;
      }
      return { ...x, stateLabel };
    });
    const anyElevated = comps.some(x => x.state === 'elevated_vs_reference');
    layerB = {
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
      detail: comps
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
      comparisons: comps
    };
  }

  const layerC = {
    hasTolerance: Boolean(prodTolMv),
    toleranceMv: prodTolMv,
    exceededCount: tolExceedCount,
    status: prodTolMv ? (tolExceedCount > 0 ? 'exceeds_tolerance' : 'within_tolerance') : 'tolerance_unknown',
    label: prodTolMv
      ? tolExceedCount > 0
        ? l === 'en'
          ? `Layer C (Tolerance ${prodTolMv} mV): ${tolExceedCount} finding(s) exceed limit`
          : `Katman C (Mutlak Tolerans ${prodTolMv} mV): ${tolExceedCount} bulgu/özet tolerans üzerinde`
        : l === 'en'
          ? `Layer C (Tolerance ${prodTolMv} mV): All regions within limit`
          : `Katman C (Mutlak Tolerans ${prodTolMv} mV): Tüm bölgeler sınır içinde`
      : l === 'en'
        ? 'Layer C (Tolerance): No product tolerance set — no pass/fail verdict generated'
        : 'Katman C (Mutlak Tolerans): Ürün toleransı tanımlı değil — otomatik sağlam/arıza kararı üretilmedi'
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
    openFileBtn: '📂 Dosya Aç',
    openFileTitle: 'Bilgisayardan .REC veya .CSV osiloskop kaydı aç (Sürükle-bırak destekli)',
    demoLabel: 'Örnek:',
    demoTitle: 'Örnek kayıt seçimi',
    demoWorkOpt: '— Çalışma Dosyası —',
    prodQuickLabel: 'Ürün/Strok:',
    prodQuickTitle: 'Ürün ailesi ve etkin strok seçimi (eşdeğer mm hesabı yalnızca Cetvel Çıkışı kanalına uygulanır)',
    openSettingsBtn: '⚙ Ayarlar',
    openSettingsTitle: 'Görünüm, kanal rolleri, ürün profili, adaptif tarama ve kalibrasyon ayarları',
    openHelpBtn: '📖 Kılavuz / Help',
    openHelpTitle: 'Uygulama Kullanım ve Osiloskop Ölçüm Kılavuzu (TR / EN)',
    fullscreenOn: '⛶ Tam ekrandan çık',
    fullscreenOff: '⛶ Tam ekran',
    fullscreenTitle: 'Grafik ekranını tam ekrana al (ESC ile çık)',

    // Badges
    badgeDemo: 'Örnek Fixture',
    badgeWork: 'Çalışma Dosyası',
    badgeWaiting: 'Dosya Bekleniyor',
    convPrefix: 'Dönüşüm',
    convCsvVerified: 'CSV doğrulamalı',

    // Tab 1 subbar
    resetBtn: '⟲ Tüm Kayıt',
    resetTitle: 'Tüm kayıt görünümüne dön (Kısayol: R)',
    autoYBtn: '↕ Oto Y',
    autoYTitle: 'Görünür sinyale otomatik dikey sığdır (Kısayol: F)',
    ch1YDefault: 'CH1 Y',
    ch2YDefault: 'CH2 Y',
    ch1YTitle: 'CH1 dikey yakın görünüm',
    ch2YTitle: 'CH2 dikey yakın görünüm',
    axisShared: 'Ortak Y',
    axisDual: 'Çift Y Eksen',
    axisModeTitle: 'Ortak ve bağımsız çift dikey eksen arasında geçiş yap',
    viewDivTitle: 'Ekran dikey görüntü ölçeği (V/div — ölçüm verisini değiştirmez)',
    viewCenterLabel: 'Merkez:',
    viewCenterTitle: 'Dikey merkez gerilimi (V)',
    applyDivBtn: 'Uygula',
    applyDivTitle: 'V/div ve merkez gerilimini ekrana uygula',
    cursorABtn: 'İmleç A',
    cursorATitle: 'Üst grafikte tıklanan noktaya A imlecini koy (Shift+Tık)',
    cursorBBtn: 'İmleç B',
    cursorBTitle: 'Üst grafikte tıklanan noktaya B imlecini koy (Alt+Tık)',
    cursorClearTitle: 'A/B ölçüm imleçlerini temizle',
    prevClueBtn: '◀ Bulgu',
    prevClueTitle: 'Önceki öncelikli inceleme bölgesine git',
    nextClueBtn: 'Bulgu ▶',
    nextClueTitle: 'Sonraki öncelikli inceleme bölgesine git',
    markBtn: '📌 İşaretle',
    markTitle: 'Görünür aralığı inceleme notu olarak işaretle',
    exportMenuBtn: '📤 Dışa Aktar ▾',
    exportMenuTitle: 'Grafik veya seçili inceleme bölgesini PNG/PDF kanıt olarak dışa aktar',
    exportVisiblePngBtn: '🖼 Görünür Aralığı PNG Kaydet',
    exportSelectedPngBtn: '🖼 Seçili Bölgeyi PNG Kaydet',
    exportFullPngBtn: '🖼 Tüm Kaydı PNG Kaydet',
    exportSelectedPdfBtn: '📄 Seçili Bölgeyi PDF Kaydet',
    addVisibleFromMenuBtn: '➕ Görünür Aralığı Rapora Ekle',
    openReportFromMenuBtn: '📑 Rapor Hazırla...',
    mouseHint: 'Tekerlek: X/Y Zoom · Shift: X · Ctrl: Y · Orta Tuş: Pan · Sol: Kutu',
    mouseHintTitle: 'Fare kısayolları: Tekerlek=X+Y imleç merkezli zoom · Shift+Tekerlek=Sadece X · Ctrl+Tekerlek=Sadece Y · Orta tuş sürükle=Gezinme (Pan) · Sol sürükle=Kutu Zoom · Çift tık=Otomatik Ölçek',

    // Mark form & Strip & Card
    markVerdictLabel: 'Değerlendirme',
    markNoteLabel: 'İnceleme Notu',
    markNoteDefault: 'İncelenecek bölge',
    markSaveBtn: 'Kaydet',
    markCancelBtn: 'İptal',
    hoverDefault: 'Fareyle sinyal üzerinde gezerek örnek değerini okuyun.',
    candCardMarkBtn: '📌 Notlara Ekle',
    candCardAddReportBtn: '📋 Rapora Ekle',
    candCardAddReportDone: '✓ Raporda',
    candCardGoFindingsBtn: 'Bulgular Sekmesi',
    emptyStripText: "Kayıt açılmadı — '📂 Dosya Aç' ile .REC / .CSV seçin veya pencereye sürükleyip bırakın.",
    emptyPlotText: "İncelemek için '📂 Dosya Aç' butonunu kullanın veya .REC / .CSV dosyasını sürükleyip bırakın.",

    // Tab 2 Findings
    addVisibleToReportBtn: '➕ Aktif Grafik Aralığını Rapora Ekle',
    legendCovered: 'Ölçüm kapsamındaki bölge',
    legendUnmeasured: 'Ölçülmemiş bölge (sağlıklı varsayılmaz)',
    legendHigh: 'Yüksek öncelikli inceleme',
    legendMed: 'Orta/tekrarlı inceleme',
    temporalZonesHeading: 'Zamansal İnceleme Bölgeleri (Orijinal Kayıt Aralıkları)',
    filterTierLabel: 'Öncelik Görünümü',
    filterChLabel: 'Kanal',
    filterCatLabel: 'Bulgu Türü',
    thPriority: 'Öncelik',
    thChannels: 'Kanal(lar)',
    thType: 'Bulgu Türü',
    thRange: 'Kare / Örnek Aralığı',
    thDeviation: 'Ölçülen Sapma',
    thSeparation: 'Normal Karakteristikten Ayrışma',
    thStrokeZone: 'Tekrarlanan / Tahmini Strok Bölgesi',
    thAction: 'İncele & Not',
    manualNotesTitle: 'Manuel İşaretlemeler ve İnceleme Notları',
    manualNotesHint: 'Görünür aralığı veya seçilen bulguyu işaretleyin; tek tıkla grafikte konuma gidin veya CSV olarak aktarın.',
    addMarkFromFindingsBtn: '📌 Aktif Görünümü Notla Ekle',
    exportNotesBtn: '⬇ Notları CSV İndir',
    thMarkRange: 'Aralık (nominal s)',
    thMarkCh: 'Kanal · Kare / Örnek',
    thMarkVerdict: 'Değerlendirme',
    thMarkNote: 'Not',
    thMarkAction: 'İşlem',

    // Tab 3 Info
    flagsHeading: 'Kare Sınırları, Ölçek Değişiklikleri ve Zaman Sayacı Farkları',
    thFlagTrans: 'Kare geçişi',
    thFlagTime: 'REC zaman damgası',
    thFlagFinding: 'Bulgu',
    calVerifyHeading: 'Gerilim Dönüşümü Doğrulaması ve Dışa Aktarma',
    csvCrossLabel: 'Eşlikçi CSV Çapraz Doğrulaması',
    exportScopeLabel: 'Kapsam',
    rawExportBtn: '⬇ Ham Kod + Gerilim CSV İndir',
    exportNotesTab3Btn: '⬇ İnceleme Notları CSV İndir',
    sampleInspHeading: 'Ham Örnek ve ADC Çift Denetçisi',
    frameLabel: 'Kare',
    prevFrameBtn: '◀ Kare',
    gotoFrameBtn: 'Kareye Git',
    nextFrameBtn: 'Kare ▶',
    prevBlockBtn: '◀ Blok',
    nextBlockBtn: 'Blok ▶',
    onlyNotableLabel: 'Yalnızca yüksek sapmalı örnekler',
    pairOrderDisclaimer: 'UNI-T .REC kayıtlarındaki ardışık çiftlerin min/max zarfı olup olmadığı kesinleşmediğinden ham sıra olduğu gibi korunur.',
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
    settingsModalTitle: '⚙ Uygulama ve Analiz Ayarları',
    settingsSubtitle: 'Varsayılan ayarlar ek düzenleme gerektirmeden analiz için seçilmiştir.',
    grp1Legend: '1. Genel ve Görünüm',
    lowerModeLabel: 'Alt Grafik Analiz Modu',
    upperAxisModeLabel: 'Üst Grafik Dikey Eksen Modu',
    viewDivCountLabel: 'Osiloskop Dikey Bölme',
    manualYLabel: 'Manuel Y Alt / Üst Sınırı (V)',
    applyYBtn: 'Y Uygula',
    boundsLabel: 'Kare sınır çizgilerini göster',
    showCluePinsLabel: 'Şüpheli bölge bant ve işaretçilerini göster',
    showMarkersLabel: 'Ham örnek noktalarını göster',
    showTrendLabel: 'Türetilmiş yerel trend çizgisi',
    grp2Legend: '2. Kanal Rolleri (Noise / Cetvel Çıkışı)',
    roleCh1Label: 'CH1 Rolü',
    roleCh2Label: 'CH2 Rolü',
    grp3Legend: '3. Ürün, Strok ve Sağlam Referans Profilleri',
    prodFamilyLabel: 'Ürün Ailesi',
    prodModelLabel: 'Ürün Modeli (Opsiyonel)',
    prodSerialLabel: 'Seri Numarası (Opsiyonel)',
    prodStrokeLabel: 'Etkin Ölçüm Stroku L (mm)',
    prodVminLabel: 'Min. Çıkış Gerilimi Vmin (V)',
    prodVmaxLabel: 'Maks. Çıkış Gerilimi Vmax (V)',
    prodFsLabel: 'Nominal Aralık Vspan (V)',
    prodResLabel: 'Direnç Değeri (kΩ - Bilgi)',
    prodTolLabel: 'İsteğe Bağlı Teknik Tolerans (mV — Katman C)',
    prodReversedLabel: 'Strok yönünü ters çevir (Vmax → %0 · Vmin → %100)',
    refProfLabel: 'Sağlam Referans Profili (Katman B)',
    createRefBtn: '➕ Aktif Kaydı Sağlam Referans Yap',
    deleteRefBtn: 'Referansı Sil',
    grp4Legend: '4. Analiz ve Hassasiyet',
    scanModeLabel: 'Adaptif Tarama Profili (Varsayılan: Dengeli Adaptif)',
    blockSizeLabel: 'Alt Grafik Blok Genişliği (Görünüm için)',
    advThreshSummary: 'İleri düzey manuel eşikler (Yalnızca uzman kullanım için)',
    spikeMinLabel: 'Min. Ani Sıçrama (mV)',
    dropoutMinLabel: 'Min. Seviye Kopması (mV)',
    thickMinLabel: 'Min. Yerel Kalınlık (mV)',
    sustainedMinLabel: 'Sürekli Dalgalanma Sınırı (mV)',
    grp5Legend: '5. İleri Düzey Gerilim Kalibrasyonu (.REC Grup Override)',
    calGroupLabel: 'Kanal ve Ayar Grubu',
    calStepLabel: 'Çözünürlük (mV/kod)',
    calZeroLabel: '0 V Ham Kodu',
    calApplyBtn: 'Dönüşümü Uygula',
    calResetBtn: 'Dosya Varsayılanına Dön',
    settingsFactoryResetBtn: '↺ Fabrika Varsayılanlarına Dön',
    settingsSaveBtn: '💾 Kaydet ve Uygula',
    settingsCancelBtn: 'Kapat',

    // Report Modal
    reportModalTitle: '📑 Teknik İnceleme Raporu Hazırlama',
    reportAssessLabel: 'Teknik Personel Değerlendirmesi (Opsiyonel)',
    reportTechLabel: 'İnceleyen Personel Adı (Opsiyonel)',
    reportNoteLabel: 'Teknik Değerlendirme Notu',
    reportTechPlaceholder: 'Örn: Teknik Servis Müh.',
    reportNotePlaceholder: 'Varsa genel servis gözlemlerini ve test koşullarını ekleyin...',
    reportQueueTitlePrefix: 'Rapora Seçilen İnceleme Bölgeleri',
    reportAddCurrentViewBtn: '➕ Aktif Grafik Bölgesini Ekle',
    reportClearItemsBtn: 'Listeyi Temizle',
    reportFooterDisclaimer: 'Yazılım otomatik sağlam/arızalı kararı vermez. Kanal rolü veya kalibrasyon güncellenirse rapor değerleri otomatik yenilenir.',
    reportGeneratePdfBtn: '📄 PDF Rapor Oluştur',
    reportCloseBtn: 'Kapat',

    // Options
    options: {
      prodPresetQuick: {
        custom: 'Özel / Belirtilmedi',
        std_50_10v: '50 mm (0–10 V)',
        std_100_10v: '100 mm (0–10 V)',
        std_100_5v: '100 mm (0–5 V)',
        std_100_24v: '100 mm (0–24 V)',
        std_200_10v: '200 mm (0–10 V)',
        std_300_10v: '300 mm (0–10 V)',
        std_500_10v: '500 mm (0–10 V)',
        std_1000_10v: '1000 mm (0–10 V)'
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
        repeated_noise_burst: 'Tekrarlayan Noise Kümesi',
        isolated_spike: 'Ani Gerilim Sıçraması',
        sudden_dropout: 'Kontak / Seviye Basamağı',
        local_thickness_increase: 'Yerel Kalınlık Artışı',
        noise_level_shift: 'Noise Seviye Kayması',
        prolonged_instability: 'Uzamış Noise Yükselmesi',
        sustained_high_ripple: 'Sürekli Taban Dalgalanması',
        adc_saturation: 'ADC Ölçüm Sınırı'
      },
      exportScope: {
        all: 'Tüm kayıt',
        visible: 'Görünür aralık'
      },
      lowerMode: {
        variation: '1. Yerel Dalgalanma (P5–P95 & Min–Max mV)',
        outlier: '2. Anlık Sıçrama Farkı (Min–Max − P5–P95 mV)',
        pair_spread: '3. Çift-İçi Fark & Adım (|V[2k]−V[2k+1]| mV)',
        sample_residual: '4. Nokta Bazlı Trend Sapması (Residual r_j mV)',
        velocity: '5. Nominal Gerilim Eğimi (dV/dt V/nom.s)'
      },
      upperAxisMode: {
        shared: 'Ortak Dikey Eksen (V)',
        dual: 'Bağımsız Çift Eksen (CH1 Sol · CH2 Sağ)'
      },
      viewDivCount: {
        '8': '8 div',
        '10': '10 div'
      },
      roleCh: {
        auto: 'Otomatik Öneri',
        noise: 'Noise Kanalı',
        wiper: 'Cetvel Çıkışı (Değişken)',
        unknown: 'Bilinmiyor'
      },
      scanModeSelect: {
        balanced: 'Dengeli Adaptif Tarama (Önerilen Varsayılan)',
        sensitive: 'Hassas Adaptif Tarama',
        strict: 'Yalnızca Belirgin Sapmalar (Yüksek Eşik)'
      },
      blockSizeSelect: {
        '16': '16 nokta',
        '32': '32 nokta',
        '64': '64 nokta (Varsayılan)',
        '128': '128 nokta',
        '256': '256 nokta'
      },
      markVerdict: {
        'İnceleme Adayı': 'İnceleme Adayı',
        'Şüpheli Temas / Noise': 'Şüpheli Temas / Noise',
        'Tekrarlanan Strok Bölgesi': 'Tekrarlanan Strok Bölgesi',
        'Kayıt / Cihaz Ayar Artefaktı': 'Kayıt / Cihaz Ayar Artefaktı',
        'Normal Değişim': 'Normal Değişim'
      },
      reportAssessmentSelect: {
        not_evaluated: 'Değerlendirme yapılmadı (Varsayılan)',
        suitable: 'Uygun',
        not_suitable: 'Uygun değil',
        further_inspection: 'Ek inceleme gerekli'
      }
    }
  },
  en: {
    // Topbar
    tabReview: '📊 Review',
    tabFindingsPrefix: '🔎 Findings',
    tabInfo: '📋 Recording Info',
    openFileBtn: '📂 Open File',
    openFileTitle: 'Open .REC or .CSV oscilloscope recording from computer (Drag & drop supported)',
    demoLabel: 'Sample:',
    demoTitle: 'Sample fixture selection',
    demoWorkOpt: '— Working File —',
    prodQuickLabel: 'Product/Stroke:',
    prodQuickTitle: 'Product family and effective stroke (equivalent mm applies strictly to Position Output)',
    openSettingsBtn: '⚙ Settings',
    openSettingsTitle: 'View, channel roles, product profile, adaptive scanning, and calibration settings',
    openHelpBtn: '📖 Manual / Help',
    openHelpTitle: 'Application User Manual & Oscilloscope Measurement Guide (TR / EN)',
    fullscreenOn: '⛶ Exit Fullscreen',
    fullscreenOff: '⛶ Fullscreen',
    fullscreenTitle: 'Expand waveform screen to fullscreen (ESC to exit)',

    // Badges
    badgeDemo: 'Sample Fixture',
    badgeWork: 'Working File',
    badgeWaiting: 'Waiting for File',
    convPrefix: 'Conversion',
    convCsvVerified: 'CSV cross-checked',

    // Tab 1 subbar
    resetBtn: '⟲ Full Span',
    resetTitle: 'Reset to full recording extent (Shortcut: R)',
    autoYBtn: '↕ Fit Y',
    autoYTitle: 'Auto-fit vertical scale to visible trace (Shortcut: F)',
    ch1YDefault: 'CH1 Y',
    ch2YDefault: 'CH2 Y',
    ch1YTitle: 'Fit vertical scale to CH1',
    ch2YTitle: 'Fit vertical scale to CH2',
    axisShared: 'Shared Y',
    axisDual: 'Dual Y Axes',
    axisModeTitle: 'Toggle between shared single Y axis and independent left/right Y axes',
    viewDivTitle: 'Display vertical grid scale (V/div — never alters measurement data)',
    viewCenterLabel: 'Center:',
    viewCenterTitle: 'Vertical center voltage (V)',
    applyDivBtn: 'Apply',
    applyDivTitle: 'Apply V/div and center voltage to the display grid',
    cursorABtn: 'Cursor A',
    cursorATitle: 'Place Cursor A at clicked sample on upper plot (Shift+Click)',
    cursorBBtn: 'Cursor B',
    cursorBTitle: 'Place Cursor B at clicked sample on upper plot (Alt+Click)',
    cursorClearTitle: 'Clear A/B measurement cursors',
    prevClueBtn: '◀ Finding',
    prevClueTitle: 'Jump to previous prioritized inspection zone',
    nextClueBtn: 'Finding ▶',
    nextClueTitle: 'Jump to next prioritized inspection zone',
    markBtn: '📌 Mark',
    markTitle: 'Bookmark visible range with an inspection note',
    exportMenuBtn: '📤 Export ▾',
    exportMenuTitle: 'Export graph or selected zone as high-DPI PNG / PDF evidence',
    exportVisiblePngBtn: '🖼 Save Visible Range PNG',
    exportSelectedPngBtn: '🖼 Save Selected Zone PNG',
    exportFullPngBtn: '🖼 Save Full Recording PNG',
    exportSelectedPdfBtn: '📄 Save Selected Zone PDF',
    addVisibleFromMenuBtn: '➕ Add Visible Range to Report',
    openReportFromMenuBtn: '📑 Build Report...',
    mouseHint: 'Wheel: X/Y Zoom · Shift: X · Ctrl: Y · Middle Drag: Pan · Left Drag: Box Zoom',
    mouseHintTitle: 'Mouse shortcuts: Wheel=Cursor-centered X+Y zoom · Shift+Wheel=X only · Ctrl+Wheel=Y only · Middle drag=Pan/navigate only · Left drag=Box zoom · Double-click=Auto-scale',

    // Mark form & Strip & Card
    markVerdictLabel: 'Evaluation',
    markNoteLabel: 'Inspection Note',
    markNoteDefault: 'Region to inspect',
    markSaveBtn: 'Save',
    markCancelBtn: 'Cancel',
    hoverDefault: 'Hover over a trace to inspect exact sample value.',
    candCardMarkBtn: '📌 Add to Notes',
    candCardAddReportBtn: '📋 Add to Report',
    candCardAddReportDone: '✓ Queued',
    candCardGoFindingsBtn: 'Findings Tab',
    emptyStripText: "No recording loaded — click '📂 Open File' for .REC / .CSV or drag & drop here.",
    emptyPlotText: "Use '📂 Open File' or drag & drop a .REC / .CSV recording to begin.",

    // Tab 2 Findings
    addVisibleToReportBtn: '➕ Add Active Plot Range to Report',
    legendCovered: 'Measured stroke region',
    legendUnmeasured: 'Unmeasured region (NOT assumed healthy)',
    legendHigh: 'High-priority review',
    legendMed: 'Medium / recurring review',
    temporalZonesHeading: 'Temporal Inspection Regions (Original Recording Ranges)',
    filterTierLabel: 'Priority View',
    filterChLabel: 'Channel',
    filterCatLabel: 'Finding Type',
    thPriority: 'Priority',
    thChannels: 'Channel(s)',
    thType: 'Finding Type',
    thRange: 'Frame / Sample Span',
    thDeviation: 'Measured Deviation',
    thSeparation: 'Separation vs Baseline',
    thStrokeZone: 'Recurring / Estimated Stroke Zone',
    thAction: 'Inspect & Note',
    manualNotesTitle: 'Manual Bookmarks & Inspection Notes',
    manualNotesHint: 'Mark visible ranges or findings; jump back to exact position in one click or export as CSV.',
    addMarkFromFindingsBtn: '📌 Bookmark Active View',
    exportNotesBtn: '⬇ Download Notes CSV',
    thMarkRange: 'Span (nominal s)',
    thMarkCh: 'Channel · Frame / Sample',
    thMarkVerdict: 'Classification',
    thMarkNote: 'Note',
    thMarkAction: 'Action',

    // Tab 3 Info
    flagsHeading: 'Frame Boundaries, Scale Changes & Timestamp Gaps',
    thFlagTrans: 'Frame transition',
    thFlagTime: 'REC timestamp',
    thFlagFinding: 'Observation',
    calVerifyHeading: 'Voltage Conversion Verification & Data Export',
    csvCrossLabel: 'Companion CSV Cross-Check',
    exportScopeLabel: 'Scope',
    rawExportBtn: '⬇ Download Raw Code + Voltage CSV',
    exportNotesTab3Btn: '⬇ Download Notes CSV',
    sampleInspHeading: 'Raw Sample & ADC Pair Inspector',
    frameLabel: 'Frame',
    prevFrameBtn: '◀ Frame',
    gotoFrameBtn: 'Go to Frame',
    nextFrameBtn: 'Frame ▶',
    prevBlockBtn: '◀ Block',
    nextBlockBtn: 'Block ▶',
    onlyNotableLabel: 'High-deviation samples only',
    pairOrderDisclaimer: 'Consecutive pairs in UNI-T .REC files are preserved in original order because min/max envelope pairing is unconfirmed.',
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
    settingsModalTitle: '⚙ Application & Analysis Settings',
    settingsSubtitle: 'Default adaptive settings work out of the box without manual tuning.',
    grp1Legend: '1. General & Display',
    lowerModeLabel: 'Lower Plot Analysis Mode',
    upperAxisModeLabel: 'Upper Plot Vertical Axis Mode',
    viewDivCountLabel: 'Scope Vertical Divisions',
    manualYLabel: 'Manual Y Min / Max Bounds (V)',
    applyYBtn: 'Apply Y',
    boundsLabel: 'Show frame boundary lines',
    showCluePinsLabel: 'Show inspection bands and pins',
    showMarkersLabel: 'Show raw sample points',
    showTrendLabel: 'Derived local trend overlay',
    grp2Legend: '2. Channel Roles (Noise Monitor / Position Output)',
    roleCh1Label: 'CH1 Role',
    roleCh2Label: 'CH2 Role',
    grp3Legend: '3. Product, Stroke & Healthy Reference Profiles',
    prodFamilyLabel: 'Product Family',
    prodModelLabel: 'Product Model (Optional)',
    prodSerialLabel: 'Serial Number (Optional)',
    prodStrokeLabel: 'Effective Measurement Stroke L (mm)',
    prodVminLabel: 'Min. Output Voltage Vmin (V)',
    prodVmaxLabel: 'Max. Output Voltage Vmax (V)',
    prodFsLabel: 'Nominal Span Vspan (V)',
    prodResLabel: 'Resistance (kΩ - Info)',
    prodTolLabel: 'Optional Technical Tolerance (mV — Layer C)',
    prodReversedLabel: 'Reverse stroke polarity (Vmax → 0% · Vmin → 100%)',
    refProfLabel: 'Healthy Reference Profile (Layer B)',
    createRefBtn: '➕ Save Active Recording as Reference',
    deleteRefBtn: 'Delete Reference',
    grp4Legend: '4. Analysis & Sensitivity',
    scanModeLabel: 'Adaptive Scan Profile (Default: Balanced Adaptive)',
    blockSizeLabel: 'Lower Plot Block Size (Display)',
    advThreshSummary: 'Advanced manual thresholds (Expert override)',
    spikeMinLabel: 'Min. Spike / Impulse (mV)',
    dropoutMinLabel: 'Min. Contact Step (mV)',
    thickMinLabel: 'Min. Local Thickness (mV)',
    sustainedMinLabel: 'Sustained Ripple Limit (mV)',
    grp5Legend: '5. Advanced Voltage Calibration (.REC Group Override)',
    calGroupLabel: 'Channel & Setting Group',
    calStepLabel: 'Resolution (mV/code)',
    calZeroLabel: '0 V Raw Code',
    calApplyBtn: 'Apply Override',
    calResetBtn: 'Reset to File Default',
    settingsFactoryResetBtn: '↺ Factory Reset Defaults',
    settingsSaveBtn: '💾 Save & Apply',
    settingsCancelBtn: 'Close',

    // Report Modal
    reportModalTitle: '📑 Technical Waveform Inspection Report Builder',
    reportAssessLabel: 'Technician Evaluation (Optional)',
    reportTechLabel: 'Inspector Name (Optional)',
    reportNoteLabel: 'Technician Evaluation Notes',
    reportTechPlaceholder: 'e.g., Service Engineer',
    reportNotePlaceholder: 'Add general inspection observations and test fixture conditions...',
    reportQueueTitlePrefix: 'Queued Inspection Regions',
    reportAddCurrentViewBtn: '➕ Add Active Plot Range',
    reportClearItemsBtn: 'Clear List',
    reportFooterDisclaimer: 'Software does not auto-judge pass/fail. Values refresh automatically if channel roles or calibration change.',
    reportGeneratePdfBtn: '📄 Generate PDF Report',
    reportCloseBtn: 'Close',

    // Options
    options: {
      prodPresetQuick: {
        custom: 'Custom / Unspecified',
        std_50_10v: '50 mm (0–10 V)',
        std_100_10v: '100 mm (0–10 V)',
        std_100_5v: '100 mm (0–5 V)',
        std_100_24v: '100 mm (0–24 V)',
        std_200_10v: '200 mm (0–10 V)',
        std_300_10v: '300 mm (0–10 V)',
        std_500_10v: '500 mm (0–10 V)',
        std_1000_10v: '1000 mm (0–10 V)'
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
        repeated_noise_burst: 'Repeated Noise Burst Cluster',
        isolated_spike: 'Sharp Voltage Spike',
        sudden_dropout: 'Contact / Level Step',
        local_thickness_increase: 'Local Thickness Increase',
        noise_level_shift: 'Noise Level Shift',
        prolonged_instability: 'Prolonged Noise Elevation',
        sustained_high_ripple: 'Sustained Baseline Ripple',
        adc_saturation: 'ADC Rail Limit'
      },
      exportScope: {
        all: 'Full recording',
        visible: 'Visible range'
      },
      lowerMode: {
        variation: '1. Local Fluctuation (P5–P95 & Min–Max mV)',
        outlier: '2. Impulse Outlier Diff (Min–Max − P5–P95 mV)',
        pair_spread: '3. Intra-Pair Spread (|V[2k]−V[2k+1]| mV)',
        sample_residual: '4. Per-Sample Trend Residual (r_j mV)',
        velocity: '5. Nominal Voltage Slope (dV/dt V/nom.s)'
      },
      upperAxisMode: {
        shared: 'Shared Vertical Axis (V)',
        dual: 'Independent Dual Axes (CH1 Left · CH2 Right)'
      },
      viewDivCount: {
        '8': '8 div',
        '10': '10 div'
      },
      roleCh: {
        auto: 'Auto Suggest',
        noise: 'Noise Monitor',
        wiper: 'Position Output (Sweeping)',
        unknown: 'Unknown'
      },
      scanModeSelect: {
        balanced: 'Balanced Adaptive Scan (Recommended Default)',
        sensitive: 'Sensitive Adaptive Scan',
        strict: 'Pronounced Deviations Only (High Threshold)'
      },
      blockSizeSelect: {
        '16': '16 samples',
        '32': '32 samples',
        '64': '64 samples (Default)',
        '128': '128 samples',
        '256': '256 samples'
      },
      markVerdict: {
        'İnceleme Adayı': 'Inspection Candidate',
        'Şüpheli Temas / Noise': 'Suspected Contact / Noise',
        'Tekrarlanan Strok Bölgesi': 'Recurring Stroke Region',
        'Kayıt / Cihaz Ayar Artefaktı': 'Recording / Scale Artifact',
        'Normal Değişim': 'Normal Variation'
      },
      reportAssessmentSelect: {
        not_evaluated: 'Not evaluated (Default)',
        suitable: 'Suitable (Acceptable)',
        not_suitable: 'Not suitable',
        further_inspection: 'Further inspection required'
      }
    }
  }
});
