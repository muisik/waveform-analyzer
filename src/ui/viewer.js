/**
 * Waveform Analyzer — Three-Tab Desktop & Offline Controller (src/ui/viewer.js)
 *
 * Flow:
 *   Open File -> Select Product/Stroke -> View Signal -> Inspect Grouped Findings -> Record Evaluation
 *
 * UI Structure:
 *   - Tab 1 (İnceleme): Maximized dual synchronized plots, compact stats strip, role-labeled legend, band click zoom
 *   - Tab 2 (Bulgular): Unified grouped findings table, priority filter (never discards low priority), stroke clusters, notes
 *   - Tab 3 (Kayıt Bilgileri): Metadata, frame boundaries, CSV cross-check, micro-sample inspector, exports
 *   - Separate Modal Settings Popup: General/View, Channel Roles, Product & Healthy Reference Profiles, Sensitivity, Calibration
 *   - Custom Cursor-Centered Inverse Wheel Zoom (1/1.2 <-> 1.2), Middle-Button Pan, Box Zoom, Shift+Wheel X, Ctrl+Wheel Y
 */

import { parseREC } from '../io/rec-parser.js';
import { parseCSV } from '../io/csv-parser.js';
import {
  CHANNEL_ROLES,
  normalizeChannelRole,
  DEFAULT_SCANNER_OPTIONS,
  SENSITIVITY_PRESETS
} from '../analysis/events.js';
import {
  PRODUCT_PRESETS,
  getProductPresetById,
  buildReferenceProfileFromSession
} from '../model/profiles.js';
import { locateByNominalX } from '../time/nominal-axis.js';
import { createRecordingSession } from '../model/recording.js';
import { exportMeasurementsCSV } from '../export/measurements.js';
import { exportAnnotationsCSV } from '../export/annotations.js';
import {
  buildEvidenceModel,
  buildInspectionReportModel,
  generateEvidencePngBlob,
  generateEvidencePdfBlob,
  generateInspectionReportPdfBlob,
  triggerBlobDownload
} from '../export/evidence-export.js';
import { initHelpManualController } from './manual-viewer.js';
import {
  UI_I18N,
  normalizeLang,
  getChannelRoleLabelText,
  getConversionStatusLabelText,
  getLowerModeMeta,
  formatPassCountLabelText
} from '../i18n/translations.js';

const $ = id => document.getElementById(id);
const COLORS = ['#2563eb', '#d97706']; // CH1 Blue, CH2 Amber/Orange
const TREND_COLORS = ['#1e3a8a', '#92400e'];
const ZOOM_IN_FACTOR = 1 / 1.2;
const ZOOM_OUT_FACTOR = 1.2;
const SETTINGS_STORAGE_KEY = 'wf_analyzer_settings_v2';

const FACTORY_DEFAULTS = Object.freeze({
  lang: 'tr',
  lowerMode: 'variation',
  upperAxisMode: 'shared',
  viewDivCount: 8,
  bounds: true,
  showCluePins: true,
  showMarkers: false,
  showTrend: false,
  scanMode: 'balanced',
  blockSize: 64,
  scanSpikeMv: 165,
  scanDropoutMv: 210,
  scanInstabMv: 140,
  scanSustainedMv: 140,
  prodPresetId: 'custom',
  prodFamily: 'Genel',
  prodModel: '',
  prodSerial: '',
  prodStrokeMm: null,
  prodVminV: null,
  prodVmaxV: null,
  prodFsV: null,
  prodStrokeReversed: false,
  prodResKOhm: null,
  prodTolMv: null,
  selectedRefProfileId: '',
  referenceProfiles: []
});

const PLOTLY_CONFIG = {
  responsive: true,
  displaylogo: false,
  scrollZoom: false, // Replaced with deterministic cursor-centered exact-inverse wheel handler
  doubleClick: false, // Replaced with deterministic auto-scale double-click handler
  modeBarButtonsToRemove: ['select2d', 'lasso2d']
};

let session = null;
let view = [0, 1];
let yrange = [0, 10];
let y2range = null; // Independent Y range for lower fluctuation plot
let yrangeCh2Dual = [0, 10];
let marks = [];
let changingPlotDepth = 0;
let plotListenersAttached = false;
let customMouseAttached = false;
let visibleChannels = [true, true];
let activeHighlightBlock = null;
let selectedCandidate = null;
let cursorMode = null; // null | 'A' | 'B'
let cursorA = null;
let cursorB = null;
let currentBlockCursorIndex = 0;
let currentClueCursorIndex = -1;
let inspectedNeighborhood = { frameIndex: 0, startSampleIndex: 0, count: 64, peakSampleNumber: null };
let cachedSampleFrame1Csv = null;
let activeTab = 'review'; // 'review' | 'findings' | 'info'
let plotDirty = false;
let activeBandList = []; // Synced with shapes drawn on plot for click hit-testing
let strokeClusterFilterIds = null; // Optional Set of finding ids when filtering by stroke cluster
let activeSpatialGroupId = null;
let reportItems = [];
let appLang = 'tr';
let reportModalLang = 'tr';
let expandedDetailIds = new Set();
let savedRefProfiles = [];
let suppressPlotClickUntil = 0;
let helpController = null;
let scaleApplyBusy = false;
let scaleApplyQueued = false;

function t() {
  return UI_I18N[appLang] || UI_I18N.tr;
}

function localeTag() {
  return appLang === 'en' ? 'en-US' : 'tr-TR';
}

async function runWithPlotLock(fn) {
  changingPlotDepth++;
  try {
    return await fn();
  } finally {
    changingPlotDepth = Math.max(0, changingPlotDepth - 1);
  }
}

function syncSelectOptions(selectId, map) {
  const el = $(selectId);
  if (!el || !map) return;
  const cur = el.value;
  for (const opt of el.options) {
    if (Object.prototype.hasOwnProperty.call(map, opt.value)) {
      opt.textContent = map[opt.value];
    }
  }
  el.value = cur;
}

function applyStaticUiTranslations(lang) {
  const l = normalizeLang(lang);
  const tr = UI_I18N[l] || UI_I18N.tr;
  document.documentElement.lang = l;

  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key && Object.prototype.hasOwnProperty.call(tr, key)) {
      el.textContent = tr[key];
    }
  }
  for (const el of document.querySelectorAll('[data-i18n-title]')) {
    const key = el.getAttribute('data-i18n-title');
    if (key && Object.prototype.hasOwnProperty.call(tr, key)) {
      el.title = tr[key];
    }
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key && Object.prototype.hasOwnProperty.call(tr, key)) {
      el.placeholder = tr[key];
    }
  }

  // Settings numeric/text placeholders
  if ($('prodFamily')) $('prodFamily').placeholder = l === 'en' ? 'e.g., LIN / POS' : 'Örn: LIN / POS';
  if ($('prodModelInput')) $('prodModelInput').placeholder = l === 'en' ? 'e.g., LIN-100-S' : 'Örn: LIN-100-S';
  if ($('prodSerialInput')) $('prodSerialInput').placeholder = l === 'en' ? 'e.g., SN-2026-0412' : 'Örn: SN-2026-0412';
  if ($('prodStrokeMm')) $('prodStrokeMm').placeholder = l === 'en' ? 'e.g., 100' : 'Örn: 100';
  if ($('prodVminV')) $('prodVminV').placeholder = l === 'en' ? 'e.g., 0' : 'Örn: 0';
  if ($('prodVmaxV')) $('prodVmaxV').placeholder = l === 'en' ? 'e.g., 10' : 'Örn: 10';
  if ($('prodResKOhm')) $('prodResKOhm').placeholder = l === 'en' ? 'e.g., 5' : 'Örn: 5';
  if ($('prodTolMv')) $('prodTolMv').placeholder = l === 'en' ? 'Leave blank if unknown' : 'Bilinmiyorsa boş bırakın';
  if ($('ymin')) $('ymin').title = l === 'en' ? 'Min Y (V)' : 'Alt Y (V)';
  if ($('ymax')) $('ymax').title = l === 'en' ? 'Max Y (V)' : 'Üst Y (V)';
  if ($('closeSettingsTopBtn')) $('closeSettingsTopBtn').title = l === 'en' ? 'Close settings (ESC)' : 'Ayarları kapat (ESC)';
  if ($('closeReportTopBtn')) $('closeReportTopBtn').title = l === 'en' ? 'Close (ESC)' : 'Kapat (ESC)';

  if ($('markNoteInput')) {
    const noteVal = $('markNoteInput').value;
    if (noteVal === UI_I18N.tr.markNoteDefault || noteVal === UI_I18N.en.markNoteDefault) {
      $('markNoteInput').value = tr.markNoteDefault;
    }
  }

  // Select options
  if (tr.options) {
    syncSelectOptions('prodPresetQuick', tr.options.prodPresetQuick);
    syncSelectOptions('candFilterTier', tr.options.candFilterTier);
    syncSelectOptions('candFilterCh', tr.options.candFilterCh);
    syncSelectOptions('candFilterCat', tr.options.candFilterCat);
    syncSelectOptions('exportScope', tr.options.exportScope);
    syncSelectOptions('lowerMode', tr.options.lowerMode);
    syncSelectOptions('upperAxisMode', tr.options.upperAxisMode);
    syncSelectOptions('viewDivCount', tr.options.viewDivCount);
    syncSelectOptions('roleCh1', tr.options.roleCh);
    syncSelectOptions('roleCh2', tr.options.roleCh);
    syncSelectOptions('scanModeSelect', tr.options.scanModeSelect);
    syncSelectOptions('blockSizeSelect', tr.options.blockSizeSelect);
    syncSelectOptions('markVerdict', tr.options.markVerdict);
    syncSelectOptions('reportAssessmentSelect', tr.options.reportAssessmentSelect);
  }

  const demoSel = $('demo');
  if (demoSel) {
    for (const opt of demoSel.options) {
      if (opt.value === '') {
        opt.textContent = tr.demoWorkOpt;
      } else {
        opt.textContent = opt.textContent.replace(/\((\d+)\s+(?:kare|frames?)\)/, (_, n) => {
          const count = Number(n);
          const unit = l === 'en' ? (count === 1 ? 'frame' : 'frames') : 'kare';
          return `(${n} ${unit})`;
        });
      }
    }
    if ($('demoWrap') && $('demoWrap').style.display === 'none') {
      demoSel.title = l === 'en' ? 'No embedded sample' : 'Örnek kayıt yok';
    }
  }

  if ($('appLangTrBtn')) $('appLangTrBtn').classList.toggle('active-mode', l === 'tr');
  if ($('appLangEnBtn')) $('appLangEnBtn').classList.toggle('active-mode', l === 'en');

  const fsBtn = $('fullscreen');
  if (fsBtn) {
    const ss = $('scopeShell');
    const isFs = Boolean(document.fullscreenElement === ss || (ss && ss.classList.contains('scope-expanded')));
    fsBtn.textContent = isFs ? tr.fullscreenOn : tr.fullscreenOff;
  }

  if (!$('hoverReadout').dataset.hasData) {
    $('hoverReadout').textContent = tr.hoverDefault;
  }
}

function loadStoredSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...FACTORY_DEFAULTS };
    const parsed = JSON.parse(raw);
    return { ...FACTORY_DEFAULTS, ...parsed };
  } catch (_) {
    return { ...FACTORY_DEFAULTS };
  }
}

function persistSettings() {
  try {
    const payload = {
      lang: appLang,
      lowerMode: $('lowerMode').value,
      upperAxisMode: $('upperAxisMode').value,
      viewDivCount: Number($('viewDivCount').value) || 8,
      bounds: $('bounds').checked,
      showCluePins: $('showCluePins').checked,
      showMarkers: $('showMarkers').checked,
      showTrend: $('showTrend').checked,
      scanMode: $('scanModeSelect').value,
      blockSize: Number($('blockSizeSelect').value) || 64,
      scanSpikeMv: Number($('scanSpikeMv').value) || 165,
      scanDropoutMv: Number($('scanDropoutMv').value) || 210,
      scanInstabMv: Number($('scanInstabMv').value) || 140,
      scanSustainedMv: Number($('scanSustainedMv').value) || 140,
      prodPresetId: $('prodPresetQuick').value || 'custom',
      prodFamily: $('prodFamily').value || 'Genel',
      prodModel: $('prodModelInput').value || '',
      prodSerial: $('prodSerialInput').value || '',
      prodStrokeMm: Number($('prodStrokeMm').value) || null,
      prodVminV: $('prodVminV').value !== '' ? Number($('prodVminV').value) : null,
      prodVmaxV: $('prodVmaxV').value !== '' ? Number($('prodVmaxV').value) : null,
      prodFsV: Number($('prodFsV').value) || null,
      prodStrokeReversed: Boolean($('prodStrokeReversed').checked),
      prodResKOhm: Number($('prodResKOhm').value) || null,
      prodTolMv: Number($('prodTolMv').value) || null,
      selectedRefProfileId: $('refProfileSelect').value || '',
      referenceProfiles: savedRefProfiles
    };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {
    // Ignore storage quota / sandbox restrictions cleanly
  }
}

function applySettingsToDom(cfg) {
  appLang = normalizeLang(cfg.lang);
  reportModalLang = appLang;
  $('lowerMode').value = cfg.lowerMode || 'variation';
  $('upperAxisMode').value = cfg.upperAxisMode || 'shared';
  $('viewDivCount').value = String(cfg.viewDivCount || 8);
  $('bounds').checked = cfg.bounds !== false;
  $('showCluePins').checked = cfg.showCluePins !== false;
  $('showMarkers').checked = Boolean(cfg.showMarkers);
  $('showTrend').checked = Boolean(cfg.showTrend);
  $('scanModeSelect').value = cfg.scanMode || 'balanced';
  $('blockSizeSelect').value = String(cfg.blockSize || 64);
  $('scanSpikeMv').value = String(cfg.scanSpikeMv || 165);
  $('scanDropoutMv').value = String(cfg.scanDropoutMv || 210);
  $('scanInstabMv').value = String(cfg.scanInstabMv || 140);
  $('scanSustainedMv').value = String(cfg.scanSustainedMv || 140);
  $('prodPresetQuick').value = cfg.prodPresetId || 'custom';
  $('prodFamily').value = cfg.prodFamily || 'Genel';
  $('prodModelInput').value = cfg.prodModel || '';
  $('prodSerialInput').value = cfg.prodSerial || '';
  $('prodStrokeMm').value = cfg.prodStrokeMm ? String(cfg.prodStrokeMm) : '';
  $('prodVminV').value = cfg.prodVminV !== null && cfg.prodVminV !== undefined ? String(cfg.prodVminV) : '';
  $('prodVmaxV').value = cfg.prodVmaxV !== null && cfg.prodVmaxV !== undefined ? String(cfg.prodVmaxV) : '';
  $('prodFsV').value = cfg.prodFsV ? String(cfg.prodFsV) : '';
  $('prodStrokeReversed').checked = Boolean(cfg.prodStrokeReversed);
  $('prodResKOhm').value = cfg.prodResKOhm ? String(cfg.prodResKOhm) : '';
  $('prodTolMv').value = cfg.prodTolMv ? String(cfg.prodTolMv) : '';
  savedRefProfiles = Array.isArray(cfg.referenceProfiles) ? cfg.referenceProfiles : [];
  applyStaticUiTranslations(appLang);
  renderRefProfileOptions(cfg.selectedRefProfileId || '');
  updateAxisToggleLabel();
}

function renderRefProfileOptions(selectedId = '') {
  const sel = $('refProfileSelect');
  sel.replaceChildren();
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = appLang === 'en' ? '— No Reference Selected —' : '— Seçili Referans Yok —';
  sel.append(noneOpt);

  for (const prof of savedRefProfiles) {
    const opt = document.createElement('option');
    opt.value = prof.id;
    opt.textContent = prof.name;
    sel.append(opt);
  }
  sel.value = savedRefProfiles.some(p => p.id === selectedId) ? selectedId : '';
  const activeProf = savedRefProfiles.find(p => p.id === sel.value) || null;
  $('refProfileDetail').textContent = activeProf
    ? `${appLang === 'en' ? 'Source' : 'Kaynak'}: ${activeProf.sourceRecordingName} (${activeProf.family || (appLang === 'en' ? 'General' : 'Genel')}${activeProf.strokeMm ? ` · ${activeProf.strokeMm} mm` : ''}${activeProf.resistanceKOhm ? ` · ${activeProf.resistanceKOhm} kΩ` : ''})`
    : appLang === 'en'
      ? 'Load a verified healthy reference recording and create a comparison profile here.'
      : 'Doğrulanmış sağlam referans ölçümünü yükleyip buradan profil oluşturabilirsiniz.';
}

async function decompressBase64Gzip(b64) {
  const binaryStr = atob(b64);
  const compressed = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    compressed[i] = binaryStr.charCodeAt(i);
  }
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const resp = new Response(ds.readable);
    const ab = await resp.arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error('Tarayıcı DecompressionStream desteklemiyor.');
}

async function loadEmbeddedFixture(key) {
  const fixturesMap = window.__WF_EMBEDDED_FIXTURES__;
  if (!fixturesMap || !fixturesMap[key]) {
    throw new Error(`Örnek kayıt bulunamadı: ${key}`);
  }
  const entry = fixturesMap[key];
  const rawBytes = await decompressBase64Gzip(entry.gzipBase64);

  if (entry.kind === 'REC') {
    return parseREC(rawBytes.buffer, entry.name, { isDemo: true });
  }
  const text = new TextDecoder('utf-8').decode(rawBytes);
  return parseCSV(text, entry.name, { isDemo: true });
}

async function getSampleFrame1Companion() {
  if (cachedSampleFrame1Csv) return cachedSampleFrame1Csv;
  if (window.__WF_EMBEDDED_FIXTURES__ && window.__WF_EMBEDDED_FIXTURES__.SAMPLE_FRAME1) {
    try {
      cachedSampleFrame1Csv = await loadEmbeddedFixture('SAMPLE_FRAME1');
      return cachedSampleFrame1Csv;
    } catch (_) {
      return null;
    }
  }
  return null;
}

function getChannelRoleLabel(c) {
  if (!session) return `CH${c + 1}`;
  const eff = normalizeChannelRole(session.effectiveRoles[c]);
  return `CH${c + 1} · ${getChannelRoleLabelText(eff, appLang, 'full')}`;
}

function updateAxisToggleLabel() {
  const tr = t();
  const isDual = $('upperAxisMode').value === 'dual';
  $('axisModeToggleBtn').textContent = isDual ? tr.axisDual : tr.axisShared;
  $('axisModeToggleBtn').classList.toggle('active-mode', isDual);

  if (session) {
    const r0 = normalizeChannelRole(session.effectiveRoles[0]);
    const r1 = normalizeChannelRole(session.effectiveRoles[1]);
    const b0 = r0 === CHANNEL_ROLES.UNKNOWN ? '' : ` ${getChannelRoleLabelText(r0, appLang, 'badge')}`;
    const b1 = r1 === CHANNEL_ROLES.UNKNOWN ? '' : ` ${getChannelRoleLabelText(r1, appLang, 'badge')}`;
    $('ch1Y').textContent = `CH1${b0} Y`;
    $('ch2Y').textContent = `CH2${b1} Y`;
  } else {
    $('ch1Y').textContent = tr.ch1YDefault;
    $('ch2Y').textContent = tr.ch2YDefault;
  }
}

function getAllFindings() {
  return session && session.candidateScan ? session.candidateScan.findings || [] : [];
}

function getPriorityFindingsForPlotAndNav() {
  const all = getAllFindings();
  const priority = all.filter(f => !f.isSustainedSummary && (f.priorityTier === 'high' || f.priorityTier === 'medium'));
  return priority.length > 0 ? priority : all.filter(f => !f.isSustainedSummary).slice(0, 10);
}

function getFilteredFindings() {
  const all = getAllFindings();
  const tierFilter = $('candFilterTier').value;
  if (tierFilter === 'topblocks') return [];

  const chFilter = $('candFilterCh').value;
  const catFilter = $('candFilterCat').value;

  return all.filter(item => {
    if (strokeClusterFilterIds && !strokeClusterFilterIds.has(item.id)) return false;
    if (tierFilter === 'priority' && item.priorityTier === 'low') return false;
    if (tierFilter === 'high' && item.priorityTier !== 'high') return false;
    if (chFilter === '0' && item.channelIndex !== 0) return false;
    if (chFilter === '1' && item.channelIndex !== 1) return false;
    if (chFilter === 'both' && !item.coincidentChannels) return false;
    if (catFilter !== 'all' && item.category !== catFilter) return false;
    return true;
  });
}

function formatEquivSuffix(deltaMv, channelIndex = null) {
  if (!session || !Number.isFinite(deltaMv)) return '';
  const eq = session.formatEquivalentPosition(deltaMv, channelIndex, appLang);
  return eq.formattedText ? ` · ${eq.formattedText}` : '';
}

function formatPointInspectorHtml(pt) {
  if (!pt) return '';
  const isEn = appLang === 'en';
  const chClass = pt.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
  const rawPart =
    pt.rawCode !== null
      ? isEn
        ? `Code: <strong>${pt.rawCode}</strong> (${pt.effectiveStepMv} mV/code)`
        : `Kod: <strong>${pt.rawCode}</strong> (${pt.effectiveStepMv} mV/kod)`
      : pt.effectiveStepMv
        ? isEn
          ? `CSV V (Header step: ${pt.effectiveStepMv} mV)`
          : `CSV V (Başlık adımı: ${pt.effectiveStepMv} mV)`
        : isEn
          ? 'CSV physical V (resolution unknown)'
          : 'CSV fiziksel V (çözünürlük bilinmiyor)';
  const recTimePart = pt.recFrameTimeSec !== null ? ` · REC t: ${pt.recFrameTimeSec.toFixed(3)} s` : '';
  const resPart =
    pt.localResidualMv !== null
      ? ` · ${isEn ? 'Local residual' : 'Yerel sapma'}: ${pt.localResidualMv >= 0 ? '+' : ''}${pt.localResidualMv.toFixed(1)} mV`
      : '';
  const frameWord = isEn ? 'Frame' : 'Kare';

  return (
    `<span class="${chClass}">${pt.channelName}</span> ` +
    `<strong>${pt.voltageV.toFixed(4)} V</strong> · ` +
    `${frameWord} ${pt.frameNumber} #${pt.sampleNumber} @ ${pt.nominalTimeSec.toFixed(4)} s` +
    `${recTimePart} · ${rawPart}${resPart}`
  );
}

function showCandidateCard(cand) {
  selectedCandidate = cand;
  const card = $('selectedCandidateCard');
  const content = $('selectedCandidateContent');
  if (!cand) {
    card.classList.remove('open');
    return;
  }

  const isEn = appLang === 'en';
  const chClass = cand.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
  const devMv = cand.measuredDeviationMv ?? cand.deltaMv ?? 0;
  const lsbVal = cand.lsbEquivalent;
  const eqText = formatEquivSuffix(devMv, cand.channelIndex);
  const lsbText =
    lsbVal !== null && Number.isFinite(lsbVal)
      ? `${lsbVal.toFixed(1)} LSB (${cand.stepMv} mV/${isEn ? 'code' : 'kod'})`
      : isEn
        ? 'LSB unknown (CSV)'
        : 'LSB bilinmiyor (CSV)';
  const ratioText =
    cand.baselineValueMv > 0
      ? `${cand.baselineRatio.toFixed(2)}× ${isEn ? 'baseline' : 'taban'} (${cand.baselineValueMv.toFixed(0)} mV)`
      : '—';
  const strokeText = cand.positionEst && cand.positionEst.displayText
    ? `${cand.positionEst.displayText} (${cand.positionEst.reliabilityLabel})`
    : cand.strokeRegionSummary || (isEn ? 'Undetermined' : 'Belirlenemedi');

  content.innerHTML =
    `<span class="badge ${cand.priorityTier === 'high' ? 'badge-danger' : 'badge-warn'}">${cand.priorityLabel || (isEn ? 'Inspection Zone' : 'İnceleme Bölgesi')}</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Stroke Position:' : 'Strok Konumu:'}</strong> ${strokeText}</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Channel:' : 'Kanal:'}</strong> <span class="${chClass}">${(cand.channels || [cand.channelName]).join('+')}</span> (${getChannelRoleLabelText(cand.channelRole, appLang, 'short')})</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Measured Deviation:' : 'Ölçülen Sapma:'}</strong> ${devMv.toFixed(0)} mV (${lsbText})${eqText}</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Separation:' : 'Ayrışma:'}</strong> ${ratioText}</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Type:' : 'Tür:'}</strong> ${cand.categoryLabel}</span>` +
    `<span class="candidate-card-item"><strong>${isEn ? 'Traceability:' : 'Kayıt İzlenebilirliği:'}</strong> ${isEn ? 'Frame' : 'Kare'} ${cand.frameNumber}, #${cand.startSampleNumber}–${cand.endSampleNumber} (${isEn ? 'Peak' : 'Tepe'} #${cand.peakSampleNumber}) · ${cand.otherChannelBehavior || '—'}</span>`;

  card.classList.add('open');
}

function updateCursorReadout() {
  const el = $('cursorReadout');
  const isEn = appLang === 'en';
  if (!cursorA && !cursorB) {
    el.innerHTML = cursorMode
      ? isEn
        ? `<strong>[Cursor ${cursorMode} active]</strong> Click a sample on the plot.`
        : `<strong>[İmleç ${cursorMode} aktif]</strong> Grafikte bir örneğe tıklayın.`
      : isEn
        ? `<strong>A/B Cursors:</strong> Shift+Click (A) · Alt+Click (B)`
        : `<strong>A/B İmleç:</strong> Shift+Tık (A) · Alt+Tık (B)`;
    return;
  }

  const fPref = isEn ? 'F' : 'K';
  const fmtSingle = (label, c) =>
    `<strong>${label}:</strong> ${c.channelName} ${c.voltageV.toFixed(4)} V (${fPref}${c.frameNumber} #${c.sampleNumber})`;

  if (cursorA && !cursorB) {
    el.innerHTML = `${fmtSingle('A', cursorA)} · <em>${isEn ? 'B unset' : 'B seçilmedi'}</em>`;
    return;
  }
  if (!cursorA && cursorB) {
    el.innerHTML = `<em>${isEn ? 'A unset' : 'A seçilmedi'}</em> · ${fmtSingle('B', cursorB)}`;
    return;
  }

  const dV = cursorB.voltageV - cursorA.voltageV;
  const dMv = dV * 1000;
  const absMv = Math.abs(dMv);
  const dT = cursorB.nominalTimeSec - cursorA.nominalTimeSec;
  const stepMv = cursorA.effectiveStepMv || cursorB.effectiveStepMv || null;
  const lsbText = stepMv ? ` · ${(absMv / stepMv).toFixed(2)} LSB` : '';
  const sameWiperChan =
    cursorA.channelIndex === cursorB.channelIndex ? cursorA.channelIndex : null;
  const eqSuffix = sameWiperChan !== null ? formatEquivSuffix(absMv, sameWiperChan) : '';

  el.innerHTML =
    `${fmtSingle('A', cursorA)} → ${fmtSingle('B', cursorB)} | ` +
    `<strong>ΔV: ${dV >= 0 ? '+' : ''}${dV.toFixed(4)} V (${dMv >= 0 ? '+' : ''}${dMv.toFixed(1)} mV${lsbText}${eqSuffix})</strong> · ` +
    `<strong>Δt: ${(dT * 1000).toFixed(2)} ms</strong>`;
}

function buildTraces() {
  if (!session) return [];
  const out = [];
  const showMarkers = $('showMarkers').checked;
  const showTrend = $('showTrend').checked;
  const showCluePins = $('showCluePins').checked;
  const upperAxisMode = $('upperAxisMode').value;
  const lowerMode = $('lowerMode').value;
  const upperMode = showMarkers ? 'lines+markers' : 'lines';

  const isEn = appLang === 'en';
  const envWord = isEn ? 'Envelope' : 'Zarf';
  const frameWord = isEn ? 'Frame' : 'Kare';
  const ptsWord = isEn ? 'Samples' : 'Noktalar';
  const zoomHint = isEn ? 'Click to zoom into region' : 'Bölgeye yakınlaşmak için tıklayın';
  const zoneBadge = isEn ? 'Inspection Zone' : 'İnceleme Bölgesi';

  for (let c = 0; c < 2; c++) {
    const isVis = visibleChannels[c] ? true : 'legendonly';
    const upper = session.buildUpperRenderTrace(c, view);
    const lower = session.buildLowerVariationTraces(c, lowerMode, view, appLang);
    const group = `ch${c}`;
    const roleLegendName = getChannelRoleLabel(c);
    const chShort = `CH${c + 1}`;
    const yAxisName = upperAxisMode === 'dual' && c === 1 ? 'y3' : 'y';

    const upperTrace = {
      type: 'scatter',
      mode: upperMode,
      x: upper.x,
      y: upper.y,
      yaxis: yAxisName,
      customdata: upper.pointIds,
      name: upper.isDownsampled ? `${roleLegendName} (${envWord})` : roleLegendName,
      legendgroup: group,
      visible: isVis,
      connectgaps: false,
      line: { color: COLORS[c], width: 1.15, simplify: false },
      hovertemplate: `%{y:.4f} V<br>Nominal: %{x:.5f} s<extra>${roleLegendName}</extra>`
    };
    if (showMarkers) {
      upperTrace.marker = { color: COLORS[c], size: 4 };
    }
    out.push(upperTrace);

    if (showTrend) {
      const trend = session.buildDerivedTrendTrace(c);
      out.push({
        type: 'scatter',
        mode: 'lines',
        x: trend.x,
        y: trend.y,
        yaxis: yAxisName,
        name: isEn ? `${chShort} derived local trend` : `${chShort} türetilmiş yerel trend`,
        legendgroup: group,
        showlegend: false,
        visible: isVis,
        connectgaps: false,
        line: { color: TREND_COLORS[c], width: 1.35, dash: 'dot', simplify: false },
        hoverinfo: 'skip'
      });
    }

    out.push({
      type: 'scatter',
      mode: 'lines',
      x: lower.sx,
      y: lower.lineY,
      customdata: lower.blockRefs,
      yaxis: 'y2',
      legendgroup: group,
      showlegend: false,
      visible: isVis,
      name: `${chShort} ${lower.lineLabel}`,
      line: { color: COLORS[c], width: lowerMode === 'sample_residual' ? 1.0 : 1.35, simplify: false },
      connectgaps: false,
      hovertemplate:
        `<strong>%{y:.1f}</strong> (${lower.lineLabel})<br>` +
        `${frameWord} %{customdata[0]} · ${ptsWord} %{customdata[1]}–%{customdata[2]}<extra>${roleLegendName}</extra>`
    });

    if (lower.markerY) {
      out.push({
        type: 'scatter',
        mode: 'markers',
        x: lower.sx,
        y: lower.markerY,
        customdata: lower.blockRefs,
        yaxis: 'y2',
        legendgroup: group,
        showlegend: false,
        visible: isVis,
        name: `${chShort} ${lower.markerLabel}`,
        marker: { color: COLORS[c], size: 4.5, symbol: 'circle-open', opacity: 0.65 },
        hovertemplate:
          `<strong>%{y:.1f} mV</strong> (${lower.markerLabel})<br>` +
          `${frameWord} %{customdata[0]} · ${ptsWord} %{customdata[1]}–%{customdata[2]}<extra>${roleLegendName}</extra>`
      });
    }
  }

  // Clickable region markers synced on BOTH upper panel and lower panel for priority findings
  activeBandList = [];
  if (showCluePins) {
    const plotBands = getPriorityFindingsForPlotAndNav().slice(0, 25);
    activeBandList = plotBands;

    for (let c = 0; c < 2; c++) {
      const chBands = plotBands.filter(item => item.channelIndex === c && Number.isFinite(item.peakX));
      if (!chBands.length) continue;

      const isVis = visibleChannels[c] ? true : 'legendonly';
      const yAxisName = upperAxisMode === 'dual' && c === 1 ? 'y3' : 'y';

      out.push({
        type: 'scatter',
        mode: 'markers',
        x: chBands.map(item => item.peakX),
        y: chBands.map(item => item.peakY),
        yaxis: yAxisName,
        customdata: chBands.map(item => ({ isCluePin: true, candidate: item })),
        name: `CH${c + 1} ${zoneBadge}`,
        legendgroup: `ch${c}`,
        showlegend: false,
        visible: isVis,
        marker: {
          color: COLORS[c],
          size: 7,
          symbol: 'circle-open',
          opacity: 0.85,
          line: { width: 1.8, color: '#dc2626' }
        },
        hovertemplate: chBands.map(
          item =>
            `<strong>[${item.channelName} · ${frameWord} ${item.frameNumber} #${item.startSampleNumber}–${item.endSampleNumber}]</strong><br>` +
            `${item.categoryLabel}: ${item.measuredDeviationMv.toFixed(0)} mV (${item.priorityLabel})<br>` +
            `<em>${zoomHint}</em><extra>${zoneBadge}</extra>`
        )
      });

      // Mirror band center handle onto lower panel so users can click suspected regions in either graph
      out.push({
        type: 'scatter',
        mode: 'markers',
        x: chBands.map(item => (item.startX + item.endX) * 0.5),
        y: chBands.map(item => Math.max(20, item.measuredDeviationMv)),
        yaxis: 'y2',
        customdata: chBands.map(item => ({ isCluePin: true, candidate: item })),
        name: `CH${c + 1} ${isEn ? 'Lower Zone Marker' : 'Alt Bölge İşareti'}`,
        legendgroup: `ch${c}`,
        showlegend: false,
        visible: isVis,
        marker: {
          color: '#dc2626',
          size: 6,
          symbol: 'diamond-open',
          opacity: 0.78
        },
        hovertemplate: chBands.map(
          item =>
            `<strong>[${item.channelName} · ${frameWord} ${item.frameNumber} #${item.startSampleNumber}–${item.endSampleNumber}]</strong><br>` +
            `${item.categoryLabel}: ${item.measuredDeviationMv.toFixed(0)} mV<br>` +
            `<em>${zoomHint}</em><extra>${zoneBadge}</extra>`
        )
      });
    }
  }

  return out;
}

function buildShapes() {
  if (!session) return [];
  const s = [];
  const windows = session.windows;

  if ($('bounds').checked) {
    for (let i = 1; i < windows.length; i++) {
      s.push({
        type: 'line',
        xref: 'x',
        yref: 'paper',
        x0: windows[i].start,
        x1: windows[i].start,
        y0: 0,
        y1: 1,
        line: { color: 'rgba(100,116,139,0.18)', width: 1, dash: 'dot' },
        layer: 'below'
      });
    }
  }

  // Translucent suspected-region bands spanning BOTH upper & lower synchronized plots
  if ($('showCluePins').checked && activeBandList.length > 0) {
    for (const b of activeBandList) {
      const isSelected = selectedCandidate && selectedCandidate.id === b.id;
      const fill = isSelected
        ? 'rgba(220,38,38,0.18)'
        : b.priorityTier === 'high'
          ? 'rgba(220,38,38,0.09)'
          : 'rgba(217,119,6,0.08)';
      const lineColor = isSelected ? '#b91c1c' : b.priorityTier === 'high' ? 'rgba(220,38,38,0.45)' : 'rgba(217,119,6,0.38)';
      s.push({
        type: 'rect',
        xref: 'x',
        yref: 'paper',
        x0: b.startX,
        x1: b.endX,
        y0: 0,
        y1: 1,
        fillcolor: fill,
        line: { color: lineColor, width: isSelected ? 1.6 : 0.8 },
        layer: 'below'
      });
    }
  }

  for (const f of session.flags) {
    s.push({
      type: 'line',
      xref: 'x',
      yref: 'paper',
      x0: f.x,
      x1: f.x,
      y0: 0,
      y1: 1,
      line: { color: '#ea580c', width: 1.5, dash: 'dash' }
    });
  }

  for (const m of marks) {
    s.push({
      type: 'rect',
      xref: 'x',
      yref: 'paper',
      x0: m.a,
      x1: m.b,
      y0: 0,
      y1: 1,
      fillcolor: 'rgba(234,179,8,0.14)',
      line: { color: '#ca8a04', width: 1 },
      layer: 'below'
    });
  }

  if (activeHighlightBlock) {
    s.push({
      type: 'rect',
      xref: 'x',
      yref: 'paper',
      x0: activeHighlightBlock.startX,
      x1: activeHighlightBlock.endX,
      y0: 0,
      y1: 1,
      fillcolor: 'rgba(37,99,235,0.09)',
      line: { color: '#2563eb', width: 1.3, dash: 'dot' },
      layer: 'below'
    });
  }

  if (cursorA) {
    s.push({
      type: 'line',
      xref: 'x',
      yref: 'paper',
      x0: cursorA.nominalTimeSec,
      x1: cursorA.nominalTimeSec,
      y0: 0,
      y1: 1,
      line: { color: '#0284c7', width: 1.6, dash: 'dashdot' }
    });
  }

  if (cursorB) {
    s.push({
      type: 'line',
      xref: 'x',
      yref: 'paper',
      x0: cursorB.nominalTimeSec,
      x1: cursorB.nominalTimeSec,
      y0: 0,
      y1: 1,
      line: { color: '#9333ea', width: 1.6, dash: 'dashdot' }
    });
  }

  return s;
}

function getLowerModeDescription() {
  return getLowerModeMeta($('lowerMode').value, appLang);
}

function buildAnnotations() {
  const lowerMeta = getLowerModeDescription();
  const anns = [
    {
      xref: 'paper',
      yref: 'paper',
      x: 0,
      y: 0.275,
      xanchor: 'left',
      showarrow: false,
      text: lowerMeta.caption,
      font: { size: 11, color: '#475569' }
    }
  ];

  if (cursorA) {
    anns.push({
      xref: 'x',
      yref: 'paper',
      x: cursorA.nominalTimeSec,
      y: 0.99,
      xanchor: 'left',
      yanchor: 'top',
      showarrow: false,
      text: ` A: ${cursorA.voltageV.toFixed(3)}V `,
      bgcolor: '#0284c7',
      font: { size: 11, color: '#ffffff' }
    });
  }

  if (cursorB) {
    anns.push({
      xref: 'x',
      yref: 'paper',
      x: cursorB.nominalTimeSec,
      y: 0.93,
      xanchor: 'left',
      yanchor: 'top',
      showarrow: false,
      text: ` B: ${cursorB.voltageV.toFixed(3)}V `,
      bgcolor: '#9333ea',
      font: { size: 11, color: '#ffffff' }
    });
  }

  return anns;
}

function buildPlotLayout() {
  const upperAxisMode = $('upperAxisMode').value;
  const lowerMeta = getLowerModeDescription();

  const layout = {
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 62, r: upperAxisMode === 'dual' ? 62 : 16, t: 26, b: 40 },
    legend: { orientation: 'h', y: 1.05, x: 0, groupclick: 'togglegroup' },
    hovermode: 'closest',
    dragmode: 'zoom', // Left button drag = box zoom by default
    xaxis: {
      anchor: 'y2',
      title: appLang === 'en' ? 'Nominal recording duration (s)' : 'Nominal kayıt süresi (s)',
      range: view,
      autorange: false,
      gridcolor: '#e2e8f0',
      fixedrange: false
    },
    yaxis: {
      domain: [0.32, 1],
      title: upperAxisMode === 'dual' ? `${getChannelRoleLabel(0)} (V)` : appLang === 'en' ? 'Voltage (V)' : 'Gerilim (V)',
      range: yrange,
      autorange: false,
      gridcolor: '#e2e8f0',
      fixedrange: false
    },
    yaxis2: {
      domain: [0, 0.24],
      title: lowerMeta.yAxisTitle,
      range: y2range || undefined,
      autorange: y2range ? false : true,
      rangemode:
        $('lowerMode').value === 'sample_residual' || $('lowerMode').value === 'velocity'
          ? 'normal'
          : 'tozero',
      gridcolor: '#e2e8f0',
      fixedrange: false
    },
    annotations: buildAnnotations(),
    shapes: buildShapes()
  };

  if (upperAxisMode === 'dual') {
    layout.yaxis3 = {
      domain: [0.32, 1],
      overlaying: 'y',
      side: 'right',
      title: `${getChannelRoleLabel(1)} (V)`,
      range: yrangeCh2Dual,
      autorange: false,
      showgrid: false,
      fixedrange: false
    };
  }

  return layout;
}

/**
 * Render compact channel summary pills (typical, P95, max local fluctuation in mV;
 * equivalent %FS & mm ONLY for Wiper channel, NEVER Noise channel).
 */
function updateCompactSummaryStrip() {
  const strip = $('compactChannelStrip');
  if (!session) return;
  const isEn = appLang === 'en';
  const loc = localeTag();

  const chips = [0, 1].map(c => {
    const s = session.computeVisibleStats(c, view, false);
    const vis = visibleChannels[c];
    const roleLabel = getChannelRoleLabel(c);
    const role = normalizeChannelRole(session.effectiveRoles[c]);
    const pillClass = vis ? 'ch-pill' : 'ch-pill hidden-ch';

    if (!s) {
      return (
        `<span class="${pillClass}" data-toggle-ch="${c}" title="${isEn ? 'Toggle channel visibility' : 'Görünürlüğü aç/kapa'}">` +
        `<span class="ch-pill-dot" style="background:${COLORS[c]}"></span>` +
        `<strong>${roleLabel}</strong>: ${isEn ? 'no data' : 'veri yok'}</span>`
      );
    }

    const typMv = s.medianBlockP90Mv !== null ? `${s.medianBlockP90Mv.toFixed(0)}` : '—';
    const p95Mv = s.p95BlockP90Mv !== null ? `${s.p95BlockP90Mv.toFixed(0)}` : '—';
    const maxMv = s.maxBlockPpMv !== null ? `${s.maxBlockPpMv.toFixed(0)}` : `${s.deltaMv.toFixed(0)}`;
    const maxEq =
      role === CHANNEL_ROLES.WIPER && s.maxBlockPpMv !== null
        ? formatEquivSuffix(s.maxBlockPpMv, c)
        : '';
    const metricPrefix =
      role === CHANNEL_ROLES.WIPER
        ? isEn
          ? 'Detrended P5–P95'
          : 'Trend arınd. P5–P95'
        : isEn
          ? 'Raw block P5–P95'
          : 'Ham blok P5–P95';
    const ppLabel =
      role === CHANNEL_ROLES.WIPER
        ? isEn
          ? 'Detrended max P-P'
          : 'Trend arınd. maks P-P'
        : isEn
          ? 'Raw block max P-P'
          : 'Ham blok maks P-P';
    const tipText = isEn
      ? `Toggle channel (Visible span: ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · Full raw P-P: ${s.deltaMv.toFixed(0)} mV · ${s.n.toLocaleString(loc)} samples)`
      : `Kanalı aç/kapa (Görünür aralık: ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · Tüm aralık ham P-P: ${s.deltaMv.toFixed(0)} mV · ${s.n.toLocaleString(loc)} örnek)`;

    return (
      `<span class="${pillClass}" data-toggle-ch="${c}" title="${tipText}">` +
      `<span class="ch-pill-dot" style="background:${COLORS[c]}"></span>` +
      `<strong>${roleLabel}:</strong> ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · ` +
      `${metricPrefix} med ${typMv} / P95 ${p95Mv} mV · ${ppLabel} ${maxMv} mV${maxEq}` +
      `</span>`
    );
  });

  strip.innerHTML =
    chips.join('') +
    `<span class="hint" style="margin:0">${view[0].toFixed(2)}–${view[1].toFixed(2)} s</span>`;

  for (const el of strip.querySelectorAll('[data-toggle-ch]')) {
    el.onclick = async () => {
      const ci = Number(el.getAttribute('data-toggle-ch'));
      visibleChannels[ci] = !visibleChannels[ci];
      await refreshPlotPreservingViewport();
    };
  }
}

function updateProductSummary() {
  if (!session) return;
  const el = $('prodSummaryText');
  const isEn = appLang === 'en';
  const cfg = session.productConfig;
  const prov = session.candidateScan ? session.candidateScan.provisionalRange : null;
  if (!cfg.fullScaleV && !(cfg.vMaxV > cfg.vMinV) && !cfg.strokeMm && !cfg.toleranceMv) {
    const provHint = prov && prov.usable ? ` ${prov.note}` : '';
    el.textContent = isEn
      ? `When Stroke and Vmin/Vmax are specified, equivalent mm fluctuation is calculated strictly on Position Output (never applied to Noise Monitor).${provHint}`
      : `Strok ve Vmin/Vmax seçildiğinde eşdeğer mm dalgalanması yalnızca Cetvel Çıkışı kanalına uygulanır (Noise kanalına uygulanmaz).${provHint}`;
    return;
  }

  const roles = session.effectiveRoles;
  const parts = [0, 1].map(c => {
    const r = normalizeChannelRole(roles[c]);
    const b = session.candidateScan.channelBaselines[c];
    if (r === CHANNEL_ROLES.NOISE) {
      return isEn
        ? `CH${c + 1} (Noise): med ${b.medianPpMv.toFixed(0)} mV (not converted to mm)`
        : `CH${c + 1} (Noise): med ${b.medianPpMv.toFixed(0)} mV (konuma çevrilmez)`;
    }
    const eq = session.formatEquivalentPosition(b.medianPpMv, c, appLang);
    return `CH${c + 1} (${getChannelRoleLabelText(r, appLang, 'short')}): med ${b.medianPpMv.toFixed(0)} mV (${eq.formattedText || '—'})`;
  });

  const revNote = cfg.strokeReversed ? (isEn ? ' [Reversed polarity active]' : ' [Ters yön aktif]') : '';
  el.textContent = isEn
    ? `${parts.join('  |  ')}${revNote} — Equivalent mm fluctuation is electrical conversion, NOT measured mechanical error.`
    : `${parts.join('  |  ')}${revNote} — Eşdeğer konum dalgalanması ölçülmüş mekanik hata değildir.`;
}

async function setY(range, tickOpts = null) {
  yrange = [range[0], range[1]];
  $('ymin').value = yrange[0].toFixed(4);
  $('ymax').value = yrange[1].toFixed(4);

  const update = {
    'yaxis.range': yrange,
    'yaxis.autorange': false,
    'yaxis.tickmode': tickOpts ? tickOpts.tickmode : 'auto',
    'yaxis.dtick': tickOpts ? tickOpts.dtick : null
  };
  if (tickOpts && tickOpts.tick0 !== undefined) {
    update['yaxis.tick0'] = tickOpts.tick0;
  }
  await runWithPlotLock(() => Plotly.relayout('plot', update));
}

async function applyDisplayScale() {
  if (!session) return;
  scaleApplyQueued = true;
  if (scaleApplyBusy) return;
  scaleApplyBusy = true;
  try {
    while (scaleApplyQueued) {
      scaleApplyQueued = false;
      const div = Number($('viewDiv').value);
      const center = Number($('viewCenter').value);
      const divCount = Number($('viewDivCount').value) || 8;
      if (!Number.isFinite(div) || div <= 0 || !Number.isFinite(center) || !(divCount > 0)) continue;
      const halfSpan = (divCount / 2) * div;
      await setY([center - halfSpan, center + halfSpan], {
        tickmode: 'linear',
        dtick: div,
        tick0: center
      });
    }
  } finally {
    scaleApplyBusy = false;
  }
}

async function fitY(channelIndex = undefined) {
  if (!session) return;

  if ($('upperAxisMode').value === 'dual' && channelIndex === undefined) {
    const s0 = session.computeVisibleStats(0, view, false);
    const s1 = session.computeVisibleStats(1, view, false);
    if (s0) {
      const pad0 = Math.max((s0.max - s0.min) * 0.15, 0.04);
      yrange = [s0.min - pad0, s0.max + pad0];
      $('ymin').value = yrange[0].toFixed(4);
      $('ymax').value = yrange[1].toFixed(4);
    }
    if (s1) {
      const pad1 = Math.max((s1.max - s1.min) * 0.12, 0.04);
      yrangeCh2Dual = [s1.min - pad1, s1.max + pad1];
    }
    await runWithPlotLock(() =>
      Plotly.relayout('plot', {
        'yaxis.range': yrange,
        'yaxis.autorange': false,
        'yaxis3.range': yrangeCh2Dual,
        'yaxis3.autorange': false
      })
    );
    return;
  }

  const targetChannels =
    channelIndex !== undefined
      ? [channelIndex]
      : [0, 1].filter(c => visibleChannels[c]);
  const channelsToUse = targetChannels.length > 0 ? targetChannels : [0, 1];

  const statsList = channelsToUse
    .map(c => session.computeVisibleStats(c, view, false))
    .filter(Boolean);
  if (!statsList.length) return;

  const lo = Math.min(...statsList.map(s => s.min));
  const hi = Math.max(...statsList.map(s => s.max));
  const pad = Math.max((hi - lo) * 0.12, 0.04);
  await setY([lo - pad, hi + pad]);
}

async function zoomX(a, b, highlightBlock = null) {
  if (!session) return;
  const minX = Math.max(0, Math.min(a, b));
  const maxX = Math.min(session.extent[1], Math.max(a, b));
  view = [minX, maxX];
  activeHighlightBlock = highlightBlock;

  const loc = locateByNominalX(session.windows, (minX + maxX) / 2);
  if (loc) {
    $('frame').value = loc.frameNumber;
  }

  await runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
  updateCompactSummaryStrip();
}

async function zoomFrame(frameIndex, around = false) {
  if (!session) return;
  const windows = session.windows;
  const idx = Math.max(0, Math.min(windows.length - 1, frameIndex));
  $('frame').value = idx + 1;
  const startIdx = around ? Math.max(0, idx - 1) : idx;
  if (activeTab !== 'review') await switchTab('review');
  await zoomX(windows[startIdx].start, windows[idx].end, null);
  await fitY();
  renderSampleInspector(idx, 0, session.blockSize, null);
}

async function zoomToBlock(
  frameNumber,
  startSampleNumber,
  endSampleNumber,
  startX,
  endX,
  channelIndex = undefined,
  peakSampleNumber = null
) {
  if (!session) return;
  if (activeTab !== 'review') await switchTab('review');
  const blockSpan = Math.max(0.004, endX - startX);
  const contextPad = blockSpan * 1.5;
  const a = Math.max(0, startX - contextPad);
  const b = Math.min(session.extent[1], endX + contextPad);

  $('frame').value = frameNumber;
  const fWord = appLang === 'en' ? 'Frame' : 'Kare';
  const ptsWord = appLang === 'en' ? 'Samples' : 'Noktalar';
  await zoomX(a, b, {
    startX,
    endX,
    label: `${fWord} ${frameNumber} · ${ptsWord} ${startSampleNumber}–${endSampleNumber}`
  });
  await fitY(channelIndex);

  const count = Math.max(16, Math.min(128, endSampleNumber - startSampleNumber + 1));
  renderSampleInspector(frameNumber - 1, startSampleNumber - 1, count, peakSampleNumber);
}

async function zoomToFinding(item) {
  if (!item) return;
  showCandidateCard(item);
  await zoomToBlock(
    item.frameNumber,
    item.startSampleNumber,
    item.endSampleNumber,
    item.startX,
    item.endX,
    item.coincidentChannels ? undefined : item.channelIndex,
    item.peakSampleNumber
  );
  const pt = session.inspectPoint(
    item.channelIndex,
    item.frameIndex,
    (item.peakSampleNumber || item.startSampleNumber) - 1
  );
  if (pt) {
    $('hoverReadout').innerHTML = formatPointInspectorHtml(pt);
  }
}

async function stepBlock(delta) {
  if (!session) return;
  const blocks = session.blockMetrics[0];
  if (!blocks || !blocks.length) return;

  const center = (view[0] + view[1]) / 2;
  let nearestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < blocks.length; i++) {
    const d = Math.abs(blocks[i].centerX - center);
    if (d < bestDist) {
      bestDist = d;
      nearestIdx = i;
    }
  }
  currentBlockCursorIndex = Math.max(0, Math.min(blocks.length - 1, nearestIdx + delta));
  const target = blocks[currentBlockCursorIndex];
  await zoomToBlock(
    target.frameNumber,
    target.startSampleNumber,
    target.endSampleNumber,
    target.startX,
    target.endX
  );
}

async function stepClue(delta) {
  const cands = getPriorityFindingsForPlotAndNav();
  if (!cands.length) return;
  if (currentClueCursorIndex < 0) {
    currentClueCursorIndex = delta >= 0 ? 0 : cands.length - 1;
  } else {
    currentClueCursorIndex = (currentClueCursorIndex + delta + cands.length) % cands.length;
  }
  const item = cands[currentClueCursorIndex];
  await zoomToFinding(item);
}

function renderSampleInspector(frameIndex, startSampleIndex, count, peakSampleNumber = null) {
  if (!session) return;
  inspectedNeighborhood = { frameIndex, startSampleIndex, count, peakSampleNumber };

  const rows = session.getSampleNeighborhood(frameIndex, startSampleIndex, count);
  const onlyNotable = $('onlyNotableSamples').checked;
  const tbody = $('sampleInspectorTable').querySelector('tbody');
  tbody.replaceChildren();

  const isEn = appLang === 'en';
  const sEnd = startSampleIndex + rows.length;
  $('sampleInspectorTitle').textContent =
    `${isEn ? 'Frame' : 'Kare'} ${frameIndex + 1} · ${isEn ? 'Samples' : 'Noktalar'} #${startSampleIndex + 1}–${sEnd}` +
    (peakSampleNumber ? ` (${isEn ? 'Selected Sample' : 'Seçili Nokta'}: #${peakSampleNumber})` : '');

  const filteredRows = onlyNotable ? rows.filter(r => r.isNotable || r.sampleNumber === peakSampleNumber) : rows;
  const fPref = isEn ? 'F' : 'K';

  for (const r of filteredRows) {
    const tr = document.createElement('tr');
    if (r.isNotable || r.sampleNumber === peakSampleNumber) {
      tr.className = 'notable-sample';
    }
    if (r.sampleNumber === peakSampleNumber) {
      tr.style.fontWeight = '700';
    }

    tr.insertCell().textContent = `${fPref}${r.frameNumber} · #${r.sampleNumber}`;
    tr.insertCell().textContent = `${r.nominalTimeSec.toFixed(6)} s`;
    tr.insertCell().textContent = r.ch1Code !== null ? String(r.ch1Code) : '—';
    tr.insertCell().textContent = `${r.ch1V.toFixed(4)} V`;
    tr.insertCell().textContent = r.ch1ResMv !== null ? `${r.ch1ResMv >= 0 ? '+' : ''}${r.ch1ResMv.toFixed(1)} mV` : '—';
    tr.insertCell().textContent =
      r.ch1PairSpreadMv !== null
        ? `${r.ch1PairSpreadMv.toFixed(0)} mV${r.ch1PairSpreadLsb !== null ? ` (${r.ch1PairSpreadLsb.toFixed(1)} LSB)` : ''}`
        : '—';

    tr.insertCell().textContent = r.ch2Code !== null ? String(r.ch2Code) : '—';
    tr.insertCell().textContent = `${r.ch2V.toFixed(4)} V`;
    tr.insertCell().textContent = r.ch2ResMv !== null ? `${r.ch2ResMv >= 0 ? '+' : ''}${r.ch2ResMv.toFixed(1)} mV` : '—';
    tr.insertCell().textContent =
      r.ch2PairSpreadMv !== null
        ? `${r.ch2PairSpreadMv.toFixed(0)} mV${r.ch2PairSpreadLsb !== null ? ` (${r.ch2PairSpreadLsb.toFixed(1)} LSB)` : ''}`
        : '—';

    const tdCur = tr.insertCell();
    const btnA = document.createElement('button');
    btnA.className = 'sm';
    btnA.textContent = 'A';
    btnA.onclick = async () => {
      const chToUse = visibleChannels[1] ? 1 : 0;
      cursorA = session.inspectPoint(chToUse, frameIndex, r.sampleIndex);
      updateCursorReadout();
      if (activeTab === 'review') {
        await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
      } else {
        plotDirty = true;
      }
    };

    const btnB = document.createElement('button');
    btnB.className = 'sm';
    btnB.style.marginLeft = '4px';
    btnB.textContent = 'B';
    btnB.onclick = async () => {
      const chToUse = visibleChannels[1] ? 1 : 0;
      cursorB = session.inspectPoint(chToUse, frameIndex, r.sampleIndex);
      updateCursorReadout();
      if (activeTab === 'review') {
        await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
      } else {
        plotDirty = true;
      }
    };

    tdCur.append(btnA, btnB);
    tbody.append(tr);
  }

  if (filteredRows.length === 0) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 11;
    td.textContent = appLang === 'en' ? 'No samples match filter in this block.' : 'Bu blokta filtreye uyan örnek yok.';
  }
}

function initCalibrationControls() {
  const sel = $('calGroup');
  const prevKey = sel.value;
  sel.replaceChildren();
  const groups = session ? session.calibrationGroups : new Map();
  const isEn = appLang === 'en';
  const fWord = isEn ? 'frames' : 'kare';
  const offWord = isEn ? 'offset' : 'ofset';

  for (const [key, g] of groups) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = `CH${g.channelIndex + 1} · ${g.scale} V/div · ${offWord} ${g.offset} · ${g.frameNumbers.length} ${fWord}`;
    sel.append(opt);
  }
  if (prevKey && groups.has(prevKey)) sel.value = prevKey;

  const hasGroups = groups.size > 0;
  for (const id of ['calGroup', 'calStep', 'calZero', 'calApply', 'calReset']) {
    $(id).disabled = !hasGroups;
  }
  syncCalibrationReadout();
}

function syncCalibrationReadout() {
  if (!session) return;
  const groups = session.calibrationGroups;
  const key = $('calGroup').value;
  const g = groups.get(key);
  const isEn = appLang === 'en';

  if (!g) {
    $('calInfo').textContent = isEn
      ? 'CSV recordings store direct physical voltage values; raw ADC code conversion is not applied.'
      : 'CSV kaydı doğrudan fiziksel gerilim değerleri içerir; ham ADC kodu dönüşümü uygulanmaz.';
    $('calStatusSummary').textContent = $('calInfo').textContent;
    return;
  }

  const firstFrameIdx = g.frameNumbers[0] - 1;
  const params = session.frameConversionParams[g.channelIndex][firstFrameIdx];
  $('calStep').value = params.step;
  $('calZero').value = params.zero;

  const frameListPreview =
    g.frameNumbers.length <= 12
      ? g.frameNumbers.join(', ')
      : `${g.frameNumbers.slice(0, 10).join(', ')} ... (${g.frameNumbers.length} ${isEn ? 'frames' : 'kare'})`;

  const txt = isEn
    ? `Frames: ${frameListPreview}  |  Formula: V = (raw_code − ${params.zero}) × ${params.step} / 1000  |  Status: ${getConversionStatusLabelText(params.status, 'en')} (${params.status})`
    : `Kareler: ${frameListPreview}  |  Formül: V = (ham_kod − ${params.zero}) × ${params.step} / 1000  |  Durum: ${getConversionStatusLabelText(params.status, 'tr')} (${params.status})`;
  $('calInfo').textContent = txt;
  $('calStatusSummary').textContent = txt;
}

function updateMetadataAndHeader() {
  if (!session) return;
  const rec = session.recording;
  const tr = t();
  const isEn = appLang === 'en';
  const loc = localeTag();

  const srcBadge = $('sourceBadge');
  if (rec.isDemo) {
    srcBadge.className = 'badge badge-demo';
    srcBadge.textContent = tr.badgeDemo;
  } else {
    srcBadge.className = 'badge badge-work';
    srcBadge.textContent = tr.badgeWork;
  }

  const convBadge = $('convBadge');
  convBadge.style.display = 'inline-flex';
  const fPref = isEn ? 'F' : 'K';
  if (rec.kind === 'CSV') {
    convBadge.textContent = `${tr.convPrefix}: csv_voltage`;
  } else if (session.calibrationOverrides.size > 0) {
    convBadge.textContent = `${tr.convPrefix}: manual_unverified`;
  } else if (session.crossCheckReport && session.crossCheckReport.verified) {
    convBadge.textContent = `${tr.convPrefix}: ${tr.convCsvVerified} (${fPref}${session.crossCheckReport.matchedFrameNumber})`;
  } else {
    convBadge.textContent = `${tr.convPrefix}: file_metadata_inferred`;
  }

  const counts = session.candidateScan.priorityCounts || { high: 0, medium: 0, low: 0, total: 0 };
  const prioCount = counts.high + counts.medium;
  $('clueCountBadge').textContent = isEn
    ? `${prioCount} priority / ${counts.total}`
    : `${prioCount} öncelikli / ${counts.total}`;

  const ccEl = $('crossCheckInfo');
  if (session.crossCheckReport) {
    const r = session.crossCheckReport;
    if (r.verified) {
      ccEl.style.color = '#166534';
      ccEl.textContent = isEn
        ? `✓ CSV Cross-Check: All ${r.totalPointCount.toLocaleString(loc)} samples in Frame ${r.matchedFrameNumber} match CSV identically (max diff: ${r.maxAbsDiffV.toExponential(2)} V ≤ 1e-9 V).`
        : `✓ CSV Çapraz Doğrulama: Kare ${r.matchedFrameNumber} içindeki ${r.totalPointCount.toLocaleString(loc)} değerin tamamı CSV ile eşleşti (maks. fark: ${r.maxAbsDiffV.toExponential(2)} V ≤ 1e-9 V).`;
    } else {
      ccEl.style.color = '#9a3412';
      ccEl.textContent = isEn
        ? `⚠ Loaded CSV did not match this REC within 1e-9 V (closest: Frame ${r.bestFrameNumber}, max diff: ${r.maxAbsDiffV.toFixed(4)} V).`
        : `⚠ Yüklenen CSV bu REC kaydıyla 1e-9 V toleransta tam eşleşmedi (en yakın: Kare ${r.bestFrameNumber}, maks. fark: ${r.maxAbsDiffV.toFixed(4)} V).`;
    }
  } else {
    ccEl.textContent = '';
  }

  const metaEl = $('meta');
  metaEl.replaceChildren();
  const totalPerCh = session.totalSamplesPerChannel;
  const ts = session.timestampSummary;

  const staleText =
    rec.staleSlotInfo && (rec.staleSlotInfo.staleNonEmptySlotsCh1 > 0 || rec.staleSlotInfo.staleNonEmptySlotsCh2 > 0)
      ? isEn
        ? `${rec.staleSlotInfo.staleNonEmptySlotsCh1} stale slots ignored`
        : `${rec.staleSlotInfo.staleNonEmptySlotsCh1} eski slot yoksayıldı`
      : isEn
        ? `Capacity: ${rec.capacity} slots`
        : `Kapasite: ${rec.capacity} slot`;

  const step0 = session.candidateScan.channelBaselines[0].typicalStepMv;
  const step1 = session.candidateScan.channelBaselines[1].typicalStepMv;
  const unkWord = isEn ? 'Unknown' : 'Bilinmiyor';
  const stepUnit = isEn ? 'mV/step' : 'mV/adım';
  const resText = `CH1: ${step0 !== null ? `${step0} ${stepUnit}` : unkWord} · CH2: ${step1 !== null ? `${step1} ${stepUnit}` : unkWord}`;

  const cards = isEn
    ? [
        {
          title: 'Source Identity & Fingerprint',
          main: rec.name,
          sub: `${rec.kind} · Fingerprint: ${rec.fingerprint} · ${staleText}`
        },
        {
          title: 'Frame / Sample Count',
          main: `${rec.frames.length} frames · ${totalPerCh.toLocaleString(loc)} samples/ch`,
          sub: `Total ${(totalPerCh * 2).toLocaleString(loc)} values · Lower plot block: ${session.blockSize} pts`
        },
        {
          title: 'Nominal Axis vs REC Timestamp',
          main: `${session.extent[1].toFixed(3)} s nominal`,
          sub: ts
            ? `REC span: ${ts.totalTimestampSpanSec.toFixed(6)} s · Med Δt: ${ts.medianDeltaSec ? ts.medianDeltaSec.toFixed(4) + ' s' : '—'} · CH2−CH1: ${ts.medianCh2MinusCh1Us.toFixed(1)} µs`
            : 'CSV single-screen export (40 kSa/s header)'
        },
        {
          title: 'Voltage Resolution & Channel Roles',
          main: resText,
          sub: `${getChannelRoleLabel(0)} | ${getChannelRoleLabel(1)}`
        },
        {
          title: 'Consecutive Pair Ordering (Frame 1)',
          main: session.pairOrderingSummary
            ? `v[2k]≥v[2k+1]: CH1 ${session.pairOrderingSummary[0].firstGeSecondCount}/${session.pairOrderingSummary[0].totalPairs} · CH2 ${session.pairOrderingSummary[1].firstGeSecondCount}/${session.pairOrderingSummary[1].totalPairs}`
            : '—',
          sub: 'Original sample order preserved (min/max envelope unconfirmed)'
        }
      ]
    : [
        {
          title: 'Kayıt Kaynağı & Kimlik',
          main: rec.name,
          sub: `${rec.kind} · Parmak izi: ${rec.fingerprint} · ${staleText}`
        },
        {
          title: 'Kare / Örnek Sayısı',
          main: `${rec.frames.length} kare · ${totalPerCh.toLocaleString(loc)} örnek/kanal`,
          sub: `Toplam ${(totalPerCh * 2).toLocaleString(loc)} ölçüm · Alt grafik bloku: ${session.blockSize} nokta`
        },
        {
          title: 'Nominal Süre vs REC Zaman Sayacı',
          main: `${session.extent[1].toFixed(3)} s nominal`,
          sub: ts
            ? `REC span: ${ts.totalTimestampSpanSec.toFixed(6)} s · Med Δt: ${ts.medianDeltaSec ? ts.medianDeltaSec.toFixed(4) + ' s' : '—'} · CH2−CH1: ${ts.medianCh2MinusCh1Us.toFixed(1)} µs`
            : 'CSV tek ekran kaydı (40 kSa/s başlık)'
        },
        {
          title: 'Ölçüm Çözünürlüğü ve Kanal Rolleri',
          main: resText,
          sub: `${getChannelRoleLabel(0)} | ${getChannelRoleLabel(1)}`
        },
        {
          title: 'Çift Sırası Gözlemi (Kare 1)',
          main: session.pairOrderingSummary
            ? `v[2k]≥v[2k+1]: CH1 ${session.pairOrderingSummary[0].firstGeSecondCount}/${session.pairOrderingSummary[0].totalPairs} · CH2 ${session.pairOrderingSummary[1].firstGeSecondCount}/${session.pairOrderingSummary[1].totalPairs}`
            : '—',
          sub: 'Min/max zarf ihtimali doğrulanmadığından ham sıra korunur'
        }
      ];

  for (const c of cards) {
    const div = document.createElement('div');
    div.className = 'metric';
    const sm = document.createElement('small');
    sm.textContent = c.title;
    const st = document.createElement('strong');
    st.textContent = c.main;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = c.sub;
    div.append(sm, st, sub);
    metaEl.append(div);
  }

  $('warn').textContent =
    rec.kind === 'REC'
      ? isEn
        ? 'Technical Note: X axis is the nominal oscilloscope screen window (0.5 s/frame), NOT continuous real-time acquisition or mechanical velocity. Noise channel voltage is never converted to position error because its coupling transfer function is unverified. Findings represent prioritized investigation zones rather than pass/fail judgments.'
        : 'Bilgi Notu: X ekseni kayıt sırasına göre nominal ekran penceresidir (0,5 s/kare); kesintisiz fiziksel edinim zamanı veya mekanik hız değildir. Noise kanalının elektriksel kuplaj katsayısı bilinmediğinden bu kanal doğrudan konum hatasına dönüştürülmez. Bulgular otomatik arıza/sağlam hükmü değil, önceliklendirilmiş inceleme bölgeleridir.'
      : isEn
        ? 'Single-frame CSV recording. Synthetic ADC resolution is never fabricated when missing from file headers.'
        : 'CSV tek ekran kaydıdır. Başlıkta Amplitude resolution yoksa yapay ADC çözünürlüğü üretilmez.';

  const eff = session.effectiveRoles;
  const rs = session.roleSuggestion;
  $('roleHint').textContent = isEn
    ? `Active Roles: CH1 = ${getChannelRoleLabelText(eff[0], 'en')} · CH2 = ${getChannelRoleLabelText(eff[1], 'en')} (${rs.reasons[0]})`
    : `Aktif Roller: CH1 = ${getChannelRoleLabelText(eff[0], 'tr')} · CH2 = ${getChannelRoleLabelText(eff[1], 'tr')} (${rs.reasons[0]})`;

  updateAxisToggleLabel();
  updateProductSummary();
  updateCompactSummaryStrip();
}

function updateReportQueueButtons() {
  const cnt = reportItems.length;
  const btn = $('openReportModalBtn');
  const label = appLang === 'en' ? `📑 Report Builder (${cnt})` : `📑 Rapor Hazırla (${cnt})`;
  if (btn) btn.textContent = label;
  const menuBtn = $('openReportFromMenuBtn');
  if (menuBtn) menuBtn.textContent = `${label}...`;
  const cntEl = $('reportQueueCountText');
  if (cntEl) cntEl.textContent = String(cnt);
}

function addTemporalFindingToReport(finding) {
  if (!session || !finding) return;
  const key = `f:${finding.id}`;
  if (!reportItems.some(it => it.key === key)) {
    reportItems.push({
      key,
      kind: 'temporal',
      findingId: finding.id,
      channelIndex: finding.channelIndex,
      startX: finding.startX,
      endX: finding.endX,
      startFrame: finding.frameNumber,
      startSample: finding.startSampleNumber,
      endSample: finding.endSampleNumber,
      title: finding.categoryLabel,
      note: ''
    });
  }
  updateReportQueueButtons();
}

function addSpatialGroupToReport(sg) {
  if (!session || !sg) return;
  const key = `sg:${sg.id}`;
  if (!reportItems.some(it => it.key === key)) {
    const rep = sg.originalRanges[0];
    reportItems.push({
      key,
      kind: 'spatial',
      spatialGroupId: sg.id,
      channelIndex: sg.channelName === 'CH1' ? 0 : 1,
      startX: rep ? rep.startX : session.extent[0],
      endX: rep ? rep.endX : session.extent[1],
      startFrame: rep ? rep.frameNumber : 1,
      startSample: rep ? rep.startSampleNumber : 1,
      endSample: rep ? rep.endSampleNumber : 1,
      title: sg.headline,
      note: ''
    });
  }
  updateReportQueueButtons();
}

function addVisibleRangeToReport(customNote = '') {
  if (!session) return;
  const roles = session.effectiveRoles;
  const noiseIdx = roles[0] === CHANNEL_ROLES.NOISE ? 0 : roles[1] === CHANNEL_ROLES.NOISE ? 1 : 0;
  const pA = locateByNominalX(session.windows, view[0]);
  const pB = locateByNominalX(session.windows, view[1]);
  const startFrame = pA ? pA.frameIndex + 1 : 1;
  const startSample = pA ? pA.sampleIndex + 1 : 1;
  const endFrame = pB ? pB.frameIndex + 1 : session.recording.frames.length;
  const endSample = pB ? pB.sampleIndex + 1 : 1600;
  const key = `m:${view[0].toFixed(4)}-${view[1].toFixed(4)}`;
  if (!reportItems.some(it => it.key === key)) {
    reportItems.push({
      key,
      kind: 'manual',
      channelIndex: noiseIdx,
      startX: view[0],
      endX: view[1],
      startFrame,
      startSample,
      endFrame,
      endSample,
      title: appLang === 'en' ? 'Manual Selected Graph Region' : 'Manuel Seçilen Grafik Bölgesi',
      note: customNote || (appLang === 'en' ? 'Visible range selected by inspector' : 'Kullanıcı tarafından seçilen görünür aralık')
    });
  }
  updateReportQueueButtons();
}

function renderStrokeMapAndSpatialGroups() {
  const trackEl = $('strokeMapTrack');
  const ticksEl = $('strokeMapTicks');
  const metaEl = $('strokeMapMeta');
  const groupsBar = $('spatialGroupsBar');
  const detailCard = $('spatialDetailCard');
  const unlocBar = $('unlocatedFindingsBar');
  if (!session || !trackEl) return;

  const isEn = appLang === 'en';
  const scan = session.candidateScan;
  const cov = scan.strokeCoverage;
  const spatialGroups = scan.spatialGroups || [];
  const unlocated = scan.unlocatedFindings || [];
  const resolved = scan.resolvedVoltageSpan;

  const titleEl = $('strokeMapTitle');
  const isProvisional = Boolean(resolved && resolved.rangeSource === 'provisional_inferred');
  const isUndet = !resolved || !resolved.usable || resolved.rangeSource === 'undetermined';

  if (titleEl) {
    titleEl.textContent = isUndet
      ? isEn
        ? 'Stroke Inspection Map (Output Span Undetermined)'
        : 'Strok İnceleme Haritası (Çıkış Aralığı Belirlenemedi)'
      : isProvisional
        ? isEn
          ? 'Provisional Observed-Span Map (~0–100% Relative · Full Stroke Unverified)'
          : 'Geçici Gözlenen Aralık Haritası (~%0–100 Göreli · Tam Strok Doğrulanmadı)'
        : isEn
          ? 'Stroke Inspection Map (0–100% · Verified Output Span)'
          : 'Strok İnceleme Haritası (%0–100 · Doğrulanmış Çıkış Aralığı)';
  }
  trackEl.classList.toggle('provisional-mode', isProvisional);

  if (resolved && resolved.usable) {
    metaEl.className = resolved.rangeSource === 'user_verified' ? 'badge badge-status' : 'badge badge-warn';
    metaEl.textContent = resolved.rangeLabel;
  } else {
    metaEl.className = 'badge badge-muted';
    metaEl.textContent =
      (scan.provisionalRange && scan.provisionalRange.note) ||
      (isEn ? 'Position span undetermined (Settings → Vmin/Vmax)' : 'Konum aralığı belirlenemedi (Ayarlar → Vmin/Vmax)');
  }

  trackEl.replaceChildren();
  if (cov && cov.usable && cov.visitedBins) {
    const binPct = 100 / cov.binCount;
    for (let i = 0; i < cov.binCount; i++) {
      if (cov.visitedBins[i]) {
        const div = document.createElement('div');
        div.className = 'stroke-map-cov';
        div.style.left = `${(i * binPct).toFixed(2)}%`;
        div.style.width = `${(binPct + 0.1).toFixed(2)}%`;
        trackEl.append(div);
      }
    }
  }

  const evWord = isEn ? 'events' : 'olay';
  for (const sg of spatialGroups) {
    const p0 = Math.max(0, Math.min(99, sg.minPct));
    const p1 = Math.max(p0 + 1.5, Math.min(100, sg.maxPct));
    const band = document.createElement('div');
    band.className = `stroke-map-band tier-${sg.priorityTier}${activeSpatialGroupId === sg.id ? ' active' : ''}`;
    band.style.left = `${p0.toFixed(2)}%`;
    band.style.width = `${Math.max(2.2, p1 - p0).toFixed(2)}%`;
    band.textContent = sg.occurrenceCount > 1 ? `${sg.occurrenceCount}×` : '';
    const passStr = sg.passCountLabel || formatPassCountLabelText(sg.passCountStatus, sg.passCount, appLang);
    band.title = `${sg.headline} (${sg.occurrenceCount} ${evWord} · ${passStr})`;
    band.onclick = () => {
      if (activeSpatialGroupId === sg.id) {
        activeSpatialGroupId = null;
        strokeClusterFilterIds = null;
      } else {
        activeSpatialGroupId = sg.id;
        strokeClusterFilterIds = new Set(sg.findingIds);
        $('candFilterTier').value = 'all';
      }
      renderFindingsTab();
    };
    trackEl.append(band);
  }

  ticksEl.replaceChildren();
  const strokeMm = cov ? cov.strokeMm : null;
  for (let p = 0; p <= 100; p += 20) {
    const span = document.createElement('span');
    if (isProvisional) {
      const mmTag = strokeMm
        ? ` (${isEn ? 'prov. ~' : 'geçici ~'}${Math.round((strokeMm * p) / 100)} mm)`
        : '';
      span.textContent =
        p === 0
          ? isEn
            ? `~0% (observed low)${mmTag}`
            : `~%0 (gözlenen alt)${mmTag}`
          : p === 100
            ? isEn
              ? `~100% (observed high)${mmTag}`
              : `~%100 (gözlenen üst)${mmTag}`
            : isEn
              ? `~${p}%`
              : `~%${p}`;
    } else if (isUndet) {
      span.textContent = strokeMm ? `— (${Math.round((strokeMm * p) / 100)} mm)` : '—';
    } else {
      const pTok = isEn ? `${p}%` : `%${p}`;
      span.textContent = strokeMm ? `${pTok} (${Math.round((strokeMm * p) / 100)} mm)` : pTok;
    }
    ticksEl.append(span);
  }

  const fPref = isEn ? 'F' : 'K';
  unlocBar.replaceChildren();
  if (unlocated.length > 0) {
    unlocBar.textContent = `${isEn ? 'Unlocated events:' : 'Konumu belirlenemeyen olay:'} ${unlocated.length} `;
    for (const u of unlocated.slice(0, 3)) {
      const a = document.createElement('button');
      a.className = 'sm';
      a.textContent = `${fPref}${u.frameNumber}#${u.startSampleNumber}`;
      a.onclick = () => zoomToFinding(u);
      unlocBar.append(a);
    }
  } else {
    unlocBar.textContent = '';
  }

  groupsBar.replaceChildren();
  if (spatialGroups.length > 0) {
    const lbl = document.createElement('strong');
    lbl.textContent = isEn ? 'Spatially Grouped Events:' : 'Konumsal İlişkili Olay Grupları:';
    groupsBar.append(lbl);

    for (const sg of spatialGroups.slice(0, 8)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sm${activeSpatialGroupId === sg.id ? ' active-mode' : ''}`;
      btn.textContent = `${sg.positionLabel} (${sg.occurrenceCount} ${evWord} · ${sg.passCountLabel})`;
      btn.title = sg.headline;
      btn.onclick = () => {
        if (activeSpatialGroupId === sg.id) {
          activeSpatialGroupId = null;
          strokeClusterFilterIds = null;
        } else {
          activeSpatialGroupId = sg.id;
          strokeClusterFilterIds = new Set(sg.findingIds);
          $('candFilterTier').value = 'all';
        }
        renderFindingsTab();
      };
      groupsBar.append(btn);
    }

    if (activeSpatialGroupId) {
      const clr = document.createElement('button');
      clr.className = 'sm';
      clr.textContent = isEn ? 'Clear Group Filter' : 'Grup Filtresini Temizle';
      clr.onclick = () => {
        activeSpatialGroupId = null;
        strokeClusterFilterIds = null;
        renderFindingsTab();
      };
      groupsBar.append(clr);
    }
  } else {
    groupsBar.textContent = isEn ? 'No spatially matching inspection group found.' : 'Konumsal olarak eşleşen inceleme grubu bulunmuyor.';
  }

  const activeSg = activeSpatialGroupId ? spatialGroups.find(g => g.id === activeSpatialGroupId) : null;
  if (activeSg) {
    detailCard.style.display = 'flex';
    detailCard.replaceChildren();
    const headRow = document.createElement('div');
    headRow.className = 'row-between';
    const titleEl2 = document.createElement('strong');
    titleEl2.textContent = isEn
      ? `${activeSg.headline} · Max ${activeSg.maxDeviationMv.toFixed(0)} mV (Typical ${activeSg.typicalDeviationMv.toFixed(0)} mV)`
      : `${activeSg.headline} · Maks. ${activeSg.maxDeviationMv.toFixed(0)} mV (Tipik ${activeSg.typicalDeviationMv.toFixed(0)} mV)`;
    const addBtn = document.createElement('button');
    addBtn.className = 'sm primary';
    addBtn.textContent = isEn ? '📋 Add Group to Report' : '📋 Grubu Rapora Ekle';
    addBtn.onclick = () => addSpatialGroupToReport(activeSg);
    headRow.append(titleEl2, addBtn);

    const metaLine = document.createElement('div');
    metaLine.className = 'hint';
    metaLine.textContent = isEn
      ? `${activeSg.occurrenceCount} event(s) · ${activeSg.passCountLabel} (${activeSg.directions.join(', ') || '—'}) · Triggers: ${activeSg.triggerReasons.join(', ')} · Note: ${activeSg.disclaimer}`
      : `${activeSg.occurrenceCount} ayrı olay · ${activeSg.passCountLabel} (${activeSg.directions.join(', ') || '—'}) · Nedenler: ${activeSg.triggerReasons.join(', ')} · Not: ${activeSg.disclaimer}`;

    const jumpRow = document.createElement('div');
    jumpRow.className = 'row';
    const jLbl = document.createElement('span');
    jLbl.style.fontSize = '12px';
    jLbl.style.fontWeight = '600';
    jLbl.textContent = isEn ? 'Jump to Occurrences:' : 'İlişkili Olaylara Git:';
    jumpRow.append(jLbl);
    for (const r of activeSg.originalRanges) {
      const jb = document.createElement('button');
      jb.className = 'sm';
      jb.textContent = `${fPref}${r.frameNumber} #${r.startSampleNumber}–${r.endSampleNumber} (${Math.round(r.measuredDeviationMv || 0)} mV)`;
      jb.onclick = () => {
        const target = scan.findings.find(f => f.id === r.findingId);
        if (target) zoomToFinding(target);
      };
      jumpRow.append(jb);
    }

    detailCard.append(headRow, metaLine, jumpRow);
  } else {
    detailCard.style.display = 'none';
  }
}

function renderFindingsTab() {
  if (!session || !session.candidateScan) return;
  const isEn = appLang === 'en';
  const scan = session.candidateScan;
  const le = scan.layerEval;

  updateReportQueueButtons();
  renderStrokeMapAndSpatialGroups();

  // Render Layer A/B/C status badges concisely
  $('layerSummaryBadges').innerHTML =
    `<span class="badge badge-status" title="${le.layerA.label}">` +
    (isEn
      ? `Layer A: ${le.layerA.highCount} High · ${le.layerA.mediumCount} Medium · ${le.layerA.lowCount} Low`
      : `Katman A: ${le.layerA.highCount} Yüksek · ${le.layerA.mediumCount} Orta · ${le.layerA.lowCount} Düşük`) +
    `</span>` +
    `<span class="badge ${le.layerB.status === 'elevated_vs_reference' ? 'badge-danger' : 'badge-muted'}" title="${le.layerB.detail}">` +
    (isEn
      ? `Layer B: ${le.layerB.hasReference ? le.layerB.label : 'No Verified Reference'}`
      : `Katman B: ${le.layerB.hasReference ? le.layerB.label : 'Doğrulanmış Referans Yok'}`) +
    `</span>` +
    `<span class="badge ${le.layerC.status === 'exceeds_tolerance' ? 'badge-danger' : 'badge-muted'}" title="${le.layerC.label}">` +
    (isEn
      ? `Layer C: ${le.layerC.hasTolerance ? le.layerC.toleranceMv + ' mV Tol.' : 'Tolerance Unset'}`
      : `Katman C: ${le.layerC.hasTolerance ? le.layerC.toleranceMv + ' mV Tol.' : 'Tolerans Tanımsız'}`) +
    `</span>`;

  // Hide legacy secondary cluster strip (now rendered natively inside #strokeMapPanel)
  $('strokeClusterBar').style.display = 'none';

  const tbody = $('findingsTable').querySelector('tbody');
  tbody.replaceChildren();
  const tierMode = $('candFilterTier').value;
  const fPref = isEn ? 'F' : 'K';

  if (tierMode === 'topblocks') {
    for (const b of scan.topBlocks) {
      const tr = document.createElement('tr');
      tr.className = 'finding-row';
      tr.insertCell().innerHTML = `<span class="badge badge-status">${isEn ? 'Block' : 'Blok'}</span>`;
      const tdCh = tr.insertCell();
      tdCh.className = b.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
      tdCh.textContent = `${b.channelName} (${getChannelRoleLabelText(b.channelRole, appLang, 'short')})`;
      tr.insertCell().textContent = isEn
        ? `Peak Local Variation (${b.motionLabel})`
        : `En Yüksek Yerel Dalgalanma (${b.motionLabel})`;
      tr.insertCell().textContent = `${isEn ? 'Frame' : 'Kare'} ${b.frameNumber} · #${b.startSampleNumber}–${b.endSampleNumber}`;
      const eq = formatEquivSuffix(b.ppShowMv, b.channelIndex);
      tr.insertCell().innerHTML = `<strong>${b.ppShowMv.toFixed(0)} mV</strong> (P5–P95: ${b.p90ShowMv.toFixed(0)} mV)${eq}`;
      tr.insertCell().textContent = b.crossChannelNote;
      tr.insertCell().textContent = '—';
      const tdAct = tr.insertCell();
      const btnGo = document.createElement('button');
      btnGo.className = 'sm primary';
      btnGo.textContent = isEn ? 'Inspect' : 'İncele';
      btnGo.onclick = e => {
        e.stopPropagation();
        zoomToBlock(b.frameNumber, b.startSampleNumber, b.endSampleNumber, b.startX, b.endX, b.channelIndex, b.maxAbsResSampleNumber);
      };
      tdAct.append(btnGo);
      tr.onclick = () => zoomToBlock(b.frameNumber, b.startSampleNumber, b.endSampleNumber, b.startX, b.endX, b.channelIndex, b.maxAbsResSampleNumber);
      tbody.append(tr);
    }
    return;
  }

  const filtered = getFilteredFindings();
  for (const item of filtered) {
    const tr = document.createElement('tr');
    tr.className = 'finding-row';

    const badgeCls =
      item.priorityTier === 'high' ? 'badge-danger' : item.priorityTier === 'medium' ? 'badge-warn' : 'badge-muted';
    const tdPrio = tr.insertCell();
    tdPrio.innerHTML = `<span class="badge ${badgeCls}">${item.priorityLabel}</span> <small>(${item.score})</small>`;

    const tdCh = tr.insertCell();
    tdCh.className = item.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
    tdCh.textContent = `${(item.channels || [item.channelName]).join('+')} (${getChannelRoleLabelText(item.channelRole, appLang, 'short')})`;

    const tdType = tr.insertCell();
    const trigTag =
      item.groupedTriggerCount > 1
        ? isEn
          ? ` · ${item.groupedTriggerCount} triggers merged`
          : ` · ${item.groupedTriggerCount} tetik birleşti`
        : '';
    tdType.innerHTML = `<strong>${item.categoryLabel}</strong><small style="color:#64748b">${trigTag}</small>`;

    const tdLoc = tr.insertCell();
    tdLoc.textContent = `${fPref}${item.frameNumber} · #${item.startSampleNumber}–${item.endSampleNumber} (${isEn ? 'Peak' : 'Tepe'} #${item.peakSampleNumber})`;

    const devMv = item.measuredDeviationMv ?? 0;
    const lsbTxt =
      item.lsbEquivalent !== null
        ? `${item.lsbEquivalent.toFixed(1)} LSB`
        : isEn
          ? 'LSB unknown'
          : 'LSB bilinmiyor';
    const eqTxt = formatEquivSuffix(devMv, item.channelIndex);
    const tdDev = tr.insertCell();
    tdDev.innerHTML = `<strong>${devMv.toFixed(0)} mV</strong> (${lsbTxt})${eqTxt}`;

    const tdSep = tr.insertCell();
    const baseTxt =
      item.baselineValueMv > 0
        ? `${item.baselineRatio.toFixed(2)}× ${isEn ? 'baseline' : 'taban'} (${item.baselineValueMv.toFixed(0)} mV)`
        : '—';
    tdSep.textContent = item.exceedsTolerance
      ? `${baseTxt} · ${isEn ? 'Above Tolerance' : 'Tolerans Üstü'}`
      : baseTxt;

    const tdStroke = tr.insertCell();
    tdStroke.textContent = item.strokeRegionSummary || '—';

    const tdAct = tr.insertCell();
    const btnGo = document.createElement('button');
    btnGo.className = 'sm primary';
    btnGo.textContent = isEn ? 'Inspect' : 'İncele';
    btnGo.onclick = e => {
      e.stopPropagation();
      zoomToFinding(item);
    };

    const btnNote = document.createElement('button');
    btnNote.className = 'sm';
    btnNote.style.marginLeft = '4px';
    btnNote.textContent = isEn ? 'Note' : 'Not';
    btnNote.onclick = e => {
      e.stopPropagation();
      marks.push({
        a: item.startX,
        b: item.endX,
        channel: (item.channels || [item.channelName]).join('+'),
        startFrame: item.frameNumber,
        startSample: item.startSampleNumber,
        endFrame: item.frameNumber,
        endSample: item.endSampleNumber,
        axisType: 'nominal_time_s',
        verdict: isEn ? `Review (${item.categoryLabel})` : `İnceleme (${item.categoryLabel})`,
        note: `${item.channelName} ${fPref}${item.frameNumber} #${item.startSampleNumber}-${item.endSampleNumber}: ${devMv.toFixed(0)} mV`
      });
      renderMarksTable();
      plotDirty = true;
    };

    const btnRpt = document.createElement('button');
    btnRpt.className = 'sm';
    btnRpt.style.marginLeft = '4px';
    btnRpt.textContent = isEn ? '+ Report' : '+ Rapor';
    btnRpt.title = isEn ? 'Add this inspection zone to the PDF report queue' : 'Bu inceleme bölgesini PDF teknik rapor kuyruğuna ekle';
    btnRpt.onclick = e => {
      e.stopPropagation();
      addTemporalFindingToReport(item);
      btnRpt.textContent = isEn ? '✓ Added' : '✓ Eklendi';
    };

    const btnDet = document.createElement('button');
    btnDet.className = 'sm';
    btnDet.style.marginLeft = '4px';
    btnDet.textContent = expandedDetailIds.has(item.id) ? '▲' : 'ⓘ';
    btnDet.title = isEn ? 'Toggle technical details' : 'Teknik ayrıntıyı aç/kapa';
    btnDet.onclick = e => {
      e.stopPropagation();
      if (expandedDetailIds.has(item.id)) expandedDetailIds.delete(item.id);
      else expandedDetailIds.add(item.id);
      renderFindingsTab();
    };

    tdAct.append(btnGo, btnNote, btnRpt, btnDet);
    tr.onclick = () => zoomToFinding(item);
    tbody.append(tr);

    if (expandedDetailIds.has(item.id)) {
      const dtr = document.createElement('tr');
      dtr.className = 'finding-detail-row';
      const dtd = dtr.insertCell();
      dtd.colSpan = 8;
      dtd.innerHTML =
        `<strong>${isEn ? 'Reason:' : 'Neden:'}</strong> ${item.suspicionReason} · ` +
        `<strong>${isEn ? 'Scales:' : 'Ölçekler:'}</strong> ${(item.scalesMatched || []).join(', ') || '—'} · ` +
        `<strong>${isEn ? 'Other Channel:' : 'Diğer Kanal:'}</strong> ${item.otherChannelBehavior || '—'} · ` +
        `<strong>${isEn ? 'Confidence:' : 'Güvenilirlik:'}</strong> ${item.confidenceNote}`;
      tbody.append(dtr);
    }
  }

  if (filtered.length === 0) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 8;
    td.textContent =
      tierMode === 'priority' && scan.findings.length > 0
        ? isEn
          ? `No high or medium priority findings (${scan.findings.length} low-priority observation(s) available — switch filter to 'All Findings' to inspect).`
          : `Yüksek veya orta öncelikli bulgu yok (${scan.findings.length} düşük öncelikli gözlem mevcut — 'Tüm Bulgular' filtresiyle görüntüleyebilirsiniz).`
        : isEn
          ? 'No findings match the selected filters.'
          : 'Seçili filtrelerde bulgu bulunmadı.';
  }
}

function renderFlagsTable() {
  if (!session) return;
  const isEn = appLang === 'en';
  const tb = $('flags').querySelector('tbody');
  tb.replaceChildren();

  for (const f of session.flags) {
    const tr = document.createElement('tr');
    for (const val of [`${f.fromFrameNumber} → ${f.toFrameNumber}`, `${f.t.toFixed(3)} s`, f.notes.join(' · ')]) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.append(td);
    }
    const td = document.createElement('td');
    const b = document.createElement('button');
    b.className = 'sm';
    b.textContent = isEn ? 'Jump to Boundary' : 'Geçişe Git';
    b.onclick = () => zoomFrame(f.i, true);
    td.append(b);
    tr.append(td);
    tb.append(tr);
  }

  if (!session.flags.length) {
    const tr = tb.insertRow();
    const td = tr.insertCell();
    td.colSpan = 4;
    td.textContent = isEn
      ? 'No vertical scale (V/div), offset, or timestamp gap changes detected between frames.'
      : 'Kareler arasında dikey ölçek (V/div), ofset veya zaman sayacı boşluğu saptanmadı.';
  }
}

function renderMarksTable() {
  const isEn = appLang === 'en';
  const tb = $('events').querySelector('tbody');
  tb.replaceChildren();
  const fPref = isEn ? 'F' : 'K';
  const verdictDisplayMap = (UI_I18N[appLang] && UI_I18N[appLang].options && UI_I18N[appLang].options.markVerdict) || {};

  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const tr = tb.insertRow();
    tr.insertCell().textContent = `${m.a.toFixed(3)} – ${m.b.toFixed(3)} s`;
    tr.insertCell().textContent =
      m.startFrame && m.endFrame
        ? `${m.channel || 'CH1+CH2'} · ${fPref}${m.startFrame} (#${m.startSample}) → ${fPref}${m.endFrame} (#${m.endSample})`
        : m.channel || '—';

    const tdVerdict = tr.insertCell();
    const selVerdict = document.createElement('select');
    const baseOpts = [
      ['İnceleme Adayı', verdictDisplayMap['İnceleme Adayı'] || 'İnceleme Adayı'],
      ['Şüpheli Temas / Noise', verdictDisplayMap['Şüpheli Temas / Noise'] || 'Şüpheli Temas / Noise'],
      ['Tekrarlanan Strok Bölgesi', verdictDisplayMap['Tekrarlanan Strok Bölgesi'] || 'Tekrarlanan Strok Bölgesi'],
      ['Kayıt / Cihaz Ayar Artefaktı', verdictDisplayMap['Kayıt / Cihaz Ayar Artefaktı'] || 'Kayıt / Cihaz Ayar Artefaktı'],
      ['Normal Değişim', verdictDisplayMap['Normal Değişim'] || 'Normal Değişim'],
      ['Çözüldü', isEn ? 'Resolved' : 'Çözüldü']
    ];
    for (const [val, lbl] of baseOpts) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = lbl;
      selVerdict.append(o);
    }
    if (!Array.from(selVerdict.options).some(o => o.value === m.verdict)) {
      const o = document.createElement('option');
      o.value = m.verdict || (isEn ? 'Inspection Note' : 'İnceleme Notu');
      o.textContent = m.verdict || (isEn ? 'Inspection Note' : 'İnceleme Notu');
      selVerdict.append(o);
    }
    selVerdict.value = m.verdict || 'İnceleme Adayı';
    selVerdict.onchange = () => {
      m.verdict = selVerdict.value;
    };
    tdVerdict.append(selVerdict);

    const tdNote = tr.insertCell();
    const inpNote = document.createElement('input');
    inpNote.type = 'text';
    inpNote.style.width = '100%';
    inpNote.value = m.note || '';
    inpNote.onchange = () => {
      m.note = inpNote.value;
    };
    tdNote.append(inpNote);

    const td = tr.insertCell();
    const btnGo = document.createElement('button');
    btnGo.className = 'sm';
    btnGo.textContent = isEn ? 'Go' : 'Git';
    btnGo.onclick = async () => {
      await switchTab('review');
      await zoomX(m.a, m.b);
    };

    const btnDel = document.createElement('button');
    btnDel.className = 'sm';
    btnDel.style.marginLeft = '4px';
    btnDel.textContent = isEn ? 'Delete' : 'Sil';
    btnDel.onclick = async () => {
      marks.splice(i, 1);
      renderMarksTable();
      if (activeTab === 'review') {
        await runWithPlotLock(() => Plotly.relayout('plot', { shapes: buildShapes() }));
      } else {
        plotDirty = true;
      }
    };
    td.append(btnGo, btnDel);
  }

  if (!marks.length) {
    const tr = tb.insertRow();
    const td = tr.insertCell();
    td.colSpan = 5;
    td.textContent = isEn ? 'No manual inspection marks added yet.' : 'Henüz manuel inceleme işareti eklenmedi.';
  }
}

async function refreshPlotPreservingViewport() {
  if (!session) return;
  if (activeTab !== 'review') {
    plotDirty = true;
    return;
  }
  const traces = buildTraces();
  await runWithPlotLock(() => Plotly.react('plot', traces, buildPlotLayout(), PLOTLY_CONFIG));
  plotDirty = false;
  updateCompactSummaryStrip();
}

async function switchTab(tabName) {
  if (tabName === activeTab) return;
  activeTab = tabName;

  $('tabBtnReview').classList.toggle('active', tabName === 'review');
  $('tabBtnReview').setAttribute('aria-selected', String(tabName === 'review'));
  $('tabReview').classList.toggle('active', tabName === 'review');

  $('tabBtnFindings').classList.toggle('active', tabName === 'findings');
  $('tabBtnFindings').setAttribute('aria-selected', String(tabName === 'findings'));
  $('tabFindings').classList.toggle('active', tabName === 'findings');

  $('tabBtnInfo').classList.toggle('active', tabName === 'info');
  $('tabBtnInfo').setAttribute('aria-selected', String(tabName === 'info'));
  $('tabInfo').classList.toggle('active', tabName === 'info');

  if (tabName === 'review' && session) {
    await new Promise(r => requestAnimationFrame(r));
    if (plotDirty) {
      await refreshPlotPreservingViewport();
    } else {
      const p = $('plot');
      if (p && p._fullLayout) {
        await runWithPlotLock(async () => {
          await Plotly.Plots.resize(p);
          const rel = {
            'xaxis.range': view,
            'xaxis.autorange': false,
            'yaxis.range': yrange,
            'yaxis.autorange': false
          };
          if (y2range) {
            rel['yaxis2.range'] = y2range;
            rel['yaxis2.autorange'] = false;
          }
          if ($('upperAxisMode').value === 'dual') {
            rel['yaxis3.range'] = yrangeCh2Dual;
            rel['yaxis3.autorange'] = false;
          }
          await Plotly.relayout(p, rel);
        });
      }
    }
  }
}

/**
 * Compute cursor-anchored mathematical inverse zoom range.
 * Factor ZOOM_IN_FACTOR = 1/1.2, ZOOM_OUT_FACTOR = 1.2 -> exact algebraic inverse around fixed anchor.
 */
function scaleRangeAtFraction(curRange, normFraction, factor, boundsLimit = null, minSpan = 1e-6) {
  const span = curRange[1] - curRange[0];
  if (!(span > 0)) return curRange;
  const u = Math.max(0, Math.min(1, normFraction));
  const anchor = curRange[0] + u * span;
  const newSpan = Math.max(minSpan, span * factor);
  let r0 = anchor - u * newSpan;
  let r1 = anchor + (1 - u) * newSpan;

  if (boundsLimit) {
    const [bMin, bMax] = boundsLimit;
    if (newSpan >= bMax - bMin) {
      return [bMin, bMax];
    }
    if (r0 < bMin) {
      r1 = Math.min(bMax, r1 + (bMin - r0));
      r0 = bMin;
    } else if (r1 > bMax) {
      r0 = Math.max(bMin, r0 - (r1 - bMax));
      r1 = bMax;
    }
  }
  return [r0, r1];
}

function getPlotSubplotGeometry(plotEl, clientX, clientY) {
  if (!plotEl || !plotEl._fullLayout || !plotEl._fullLayout.xaxis || !plotEl._fullLayout.yaxis) {
    return null;
  }
  const fl = plotEl._fullLayout;
  const rect = plotEl.getBoundingClientRect();
  const xa = fl.xaxis;
  const ya1 = fl.yaxis;
  const ya2 = fl.yaxis2;

  const relX = clientX - rect.left - xa._offset;
  const relY = clientY - rect.top;
  const inX = relX >= -4 && relX <= xa._length + 4;
  const ux = xa._length > 0 ? Math.max(0, Math.min(1, relX / xa._length)) : 0.5;

  let targetPanel = 'upper';
  let activeYa = ya1;
  if (ya2 && relY >= ya2._offset - 4) {
    targetPanel = 'lower';
    activeYa = ya2;
  } else if (relY < ya1._offset - 4) {
    targetPanel = 'upper';
    activeYa = ya1;
  }

  const yOffsetInSubplot = relY - activeYa._offset;
  const uy = activeYa._length > 0 ? Math.max(0, Math.min(1, 1 - yOffsetInSubplot / activeYa._length)) : 0.5;

  return { fl, xa, ya1, ya2, activeYa, targetPanel, inX, ux, uy };
}

function attachCustomPlotMouseInteractions(plotEl) {
  if (customMouseAttached || !plotEl) return;
  customMouseAttached = true;

  let panState = null;
  let panRafId = 0;
  let pendingPanClient = null;
  let leftDragStart = null;

  // Deterministic Cursor-Centered Wheel Zoom (Exact Inverse: 1/1.2 <-> 1.2)
  plotEl.addEventListener(
    'wheel',
    async e => {
      if (!session || e.deltaY === 0) return;
      const geo = getPlotSubplotGeometry(plotEl, e.clientX, e.clientY);
      if (!geo) return;

      e.preventDefault();
      e.stopPropagation();

      const factor = e.deltaY < 0 ? ZOOM_IN_FACTOR : ZOOM_OUT_FACTOR;
      const zoomOnlyX = e.shiftKey && !e.ctrlKey;
      const zoomOnlyY = e.ctrlKey && !e.shiftKey;
      const doX = zoomOnlyX || !zoomOnlyY;
      const doY = zoomOnlyY || !zoomOnlyX;

      const relayoutPayload = {};

      if (doX) {
        view = scaleRangeAtFraction(view, geo.ux, factor, session.extent, 1e-4);
        relayoutPayload['xaxis.range'] = view;
        relayoutPayload['xaxis.autorange'] = false;
      }

      if (doY) {
        if (geo.targetPanel === 'lower') {
          const curY2 =
            y2range ||
            (geo.ya2 && Array.isArray(geo.ya2.range) ? [Number(geo.ya2.range[0]), Number(geo.ya2.range[1])] : [0, 200]);
          y2range = scaleRangeAtFraction(curY2, geo.uy, factor, null, 1e-2);
          relayoutPayload['yaxis2.range'] = y2range;
          relayoutPayload['yaxis2.autorange'] = false;
        } else {
          yrange = scaleRangeAtFraction(yrange, geo.uy, factor, null, 1e-4);
          $('ymin').value = yrange[0].toFixed(4);
          $('ymax').value = yrange[1].toFixed(4);
          relayoutPayload['yaxis.range'] = yrange;
          relayoutPayload['yaxis.autorange'] = false;
          relayoutPayload['yaxis.tickmode'] = 'auto';
          relayoutPayload['yaxis.dtick'] = null;
          if ($('upperAxisMode').value === 'dual') {
            yrangeCh2Dual = scaleRangeAtFraction(yrangeCh2Dual, geo.uy, factor, null, 1e-4);
            relayoutPayload['yaxis3.range'] = yrangeCh2Dual;
            relayoutPayload['yaxis3.autorange'] = false;
          }
        }
      }

      await runWithPlotLock(() => Plotly.relayout(plotEl, relayoutPayload));

      if (doX && (session.totalSamplesPerChannel > 150000 || $('lowerMode').value === 'sample_residual')) {
        await refreshPlotPreservingViewport();
      } else {
        updateCompactSummaryStrip();
      }
    },
    { passive: false }
  );

  async function applyPanAtClient(clientX, clientY) {
    if (!panState || !session) return;
    const dxPx = clientX - panState.startClientX;
    const dyPx = clientY - panState.startClientY;

    const xSpan = panState.startView[1] - panState.startView[0];
    const dxData = -(dxPx / panState.xLen) * xSpan;
    let nx0 = panState.startView[0] + dxData;
    let nx1 = panState.startView[1] + dxData;
    const maxExt = session.extent[1];
    if (nx0 < 0) {
      nx1 = Math.min(maxExt, nx1 - nx0);
      nx0 = 0;
    } else if (nx1 > maxExt) {
      nx0 = Math.max(0, nx0 - (nx1 - maxExt));
      nx1 = maxExt;
    }
    view = [nx0, nx1];

    const ySpan = panState.startY[1] - panState.startY[0];
    const dyData = (dyPx / panState.yLen) * ySpan;
    const ny0 = panState.startY[0] + dyData;
    const ny1 = panState.startY[1] + dyData;

    const update = {
      'xaxis.range': view,
      'xaxis.autorange': false
    };

    if (panState.targetPanel === 'lower') {
      y2range = [ny0, ny1];
      update['yaxis2.range'] = y2range;
      update['yaxis2.autorange'] = false;
    } else {
      yrange = [ny0, ny1];
      $('ymin').value = yrange[0].toFixed(4);
      $('ymax').value = yrange[1].toFixed(4);
      update['yaxis.range'] = yrange;
      update['yaxis.autorange'] = false;
      if ($('upperAxisMode').value === 'dual') {
        const y3Span = panState.startYDual[1] - panState.startYDual[0];
        const dy3 = (dyPx / panState.yLen) * y3Span;
        yrangeCh2Dual = [panState.startYDual[0] + dy3, panState.startYDual[1] + dy3];
        update['yaxis3.range'] = yrangeCh2Dual;
        update['yaxis3.autorange'] = false;
      }
    }

    await runWithPlotLock(() => Plotly.relayout(plotEl, update));
    updateCompactSummaryStrip();
  }

  function clearMiddlePanState() {
    if (panRafId) {
      cancelAnimationFrame(panRafId);
      panRafId = 0;
    }
    panState = null;
    pendingPanClient = null;
    plotEl.classList.remove('is-middle-panning');
    document.body.style.userSelect = '';
  }

  // Capture-phase intercept BEFORE Plotly's .nsewdrag listener so middle-button ONLY pans.
  // Do NOT call preventDefault() on pointerdown — in Chromium, preventDefault() on pointerdown suppresses
  // compatibility mousedown/mousemove events; stopping propagation here blocks Plotly while mousedown prevents autoscroll.
  plotEl.addEventListener(
    'pointerdown',
    e => {
      if (e.button === 1) {
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    { capture: true }
  );

  plotEl.addEventListener(
    'mousedown',
    e => {
      if (e.button === 1) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (!session) return;
        const geo = getPlotSubplotGeometry(plotEl, e.clientX, e.clientY);
        if (!geo) return;

        const curY2 =
          y2range ||
          (geo.ya2 && Array.isArray(geo.ya2.range) ? [Number(geo.ya2.range[0]), Number(geo.ya2.range[1])] : [0, 200]);

        panState = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          startView: [...view],
          targetPanel: geo.targetPanel,
          startY: geo.targetPanel === 'lower' ? [...curY2] : [...yrange],
          startYDual: [...yrangeCh2Dual],
          xLen: Math.max(1, geo.xa._length),
          yLen: Math.max(1, geo.activeYa._length)
        };
        pendingPanClient = { x: e.clientX, y: e.clientY };
        plotEl.classList.add('is-middle-panning');
        document.body.style.userSelect = 'none';
      } else if (e.button === 0) {
        leftDragStart = { x: e.clientX, y: e.clientY };
      }
    },
    { capture: true }
  );

  plotEl.addEventListener(
    'auxclick',
    e => {
      if (e.button === 1) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    { capture: true }
  );

  window.addEventListener('mousemove', e => {
    if (!panState) return;
    e.preventDefault();
    pendingPanClient = { x: e.clientX, y: e.clientY };
    if (panRafId) return;
    panRafId = requestAnimationFrame(async () => {
      panRafId = 0;
      if (!panState || !pendingPanClient || !session) return;
      await applyPanAtClient(pendingPanClient.x, pendingPanClient.y);
    });
  });

  window.addEventListener(
    'mouseup',
    async e => {
      if (e.button === 0 && leftDragStart) {
        // Clear leftDragStart right after this mouseup/click turn so a box-zoom drag that suppresses 'click' never leaves stale coordinates
        setTimeout(() => {
          leftDragStart = null;
        }, 0);
      }
      if (e.button === 1 && panState) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const finalPos = pendingPanClient || { x: e.clientX, y: e.clientY };
        if (panRafId) {
          cancelAnimationFrame(panRafId);
          panRafId = 0;
        }
        await applyPanAtClient(finalPos.x, finalPos.y);
        clearMiddlePanState();
        if (session && (session.totalSamplesPerChannel > 150000 || $('lowerMode').value === 'sample_residual')) {
          await refreshPlotPreservingViewport();
        } else {
          updateCompactSummaryStrip();
        }
      }
    },
    { capture: true }
  );

  window.addEventListener('blur', clearMiddlePanState);

  // Clicking anywhere inside a translucent suspected-region band zooms right to that band
  plotEl.addEventListener('click', async e => {
    if (!session || e.button !== 0 || cursorMode || e.shiftKey || e.altKey || e.ctrlKey) return;
    if (Date.now() < suppressPlotClickUntil) return;
    if (leftDragStart) {
      const dist = Math.hypot(e.clientX - leftDragStart.x, e.clientY - leftDragStart.y);
      leftDragStart = null;
      if (dist > 5) return; // was a drag/box-zoom
    }
    if (!$('showCluePins').checked || !activeBandList.length) return;

    const geo = getPlotSubplotGeometry(plotEl, e.clientX, e.clientY);
    if (!geo || !geo.inX) return;

    const clickX = view[0] + geo.ux * (view[1] - view[0]);
    const tolX = (view[1] - view[0]) * 0.006;
    const matchedBand = activeBandList.find(b => clickX >= b.startX - tolX && clickX <= b.endX + tolX);
    if (matchedBand) {
      await zoomToFinding(matchedBand);
    }
  });

  // Double-click -> Auto-scale cleanly across X and Y
  plotEl.addEventListener('dblclick', async e => {
    if (!session) return;
    e.preventDefault();
    showCandidateCard(null);
    y2range = null;
    await zoomX(session.extent[0], session.extent[1], null);
    await fitY();
  });
}

function formatEmptyPlotLayout() {
  const tr = t();
  const lm = getLowerModeMeta($('lowerMode') ? $('lowerMode').value : 'variation', appLang);
  const isEn = appLang === 'en';
  return {
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 62, r: 16, t: 26, b: 40 },
    xaxis: { title: isEn ? 'Nominal recording time (s)' : 'Nominal kayıt süresi (s)', range: [0, 1], gridcolor: '#e2e8f0' },
    yaxis: { domain: [0.32, 1], title: isEn ? 'Voltage (V)' : 'Gerilim (V)', range: [0, 10], gridcolor: '#e2e8f0' },
    yaxis2: { domain: [0, 0.24], title: lm.yAxisTitle, range: [0, 200], gridcolor: '#e2e8f0' },
    annotations: [
      {
        xref: 'paper',
        yref: 'paper',
        x: 0.5,
        y: 0.65,
        showarrow: false,
        text: tr.emptyPlotText,
        font: { size: 15, color: '#475569' }
      }
    ]
  };
}

async function renderEmptyNoFileState() {
  const tr = t();
  const demoSel = $('demo');
  if (demoSel) {
    demoSel.replaceChildren();
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = tr.demoWorkOpt;
    demoSel.append(emptyOpt);
  }
  if ($('demoWrap')) {
    $('demoWrap').style.display = 'none';
  }
  $('sourceBadge').className = 'badge badge-status';
  $('sourceBadge').textContent = tr.badgeWaiting;
  $('compactChannelStrip').textContent = tr.emptyStripText;
  if ($('clueCountBadge')) {
    $('clueCountBadge').textContent = '0';
  }
  updateProductSummary();
  await runWithPlotLock(() => Plotly.react('plot', [], formatEmptyPlotLayout(), PLOTLY_CONFIG));
}

function ensurePlotListeners() {
  if (plotListenersAttached) return;
  const plotEl = $('plot');
  if (!plotEl || typeof plotEl.on !== 'function') return;

  attachCustomPlotMouseInteractions(plotEl);

  plotEl.on('plotly_relayout', async e => {
    if (changingPlotDepth > 0 || !session) return;
    let xChanged = false;
    if (e['xaxis.autorange']) {
      view = session.extent.slice();
      activeHighlightBlock = null;
      xChanged = true;
    } else if (Array.isArray(e['xaxis.range'])) {
      view = [Number(e['xaxis.range'][0]), Number(e['xaxis.range'][1])];
      xChanged = true;
    } else if (e['xaxis.range[0]'] !== undefined && e['xaxis.range[1]'] !== undefined) {
      view = [Number(e['xaxis.range[0]']), Number(e['xaxis.range[1]'])];
      xChanged = true;
    }

    if (e['yaxis.range[0]'] !== undefined && e['yaxis.range[1]'] !== undefined) {
      yrange = [Number(e['yaxis.range[0]']), Number(e['yaxis.range[1]'])];
      $('ymin').value = yrange[0].toFixed(4);
      $('ymax').value = yrange[1].toFixed(4);
    } else if (Array.isArray(e['yaxis.range'])) {
      yrange = [Number(e['yaxis.range'][0]), Number(e['yaxis.range'][1])];
      $('ymin').value = yrange[0].toFixed(4);
      $('ymax').value = yrange[1].toFixed(4);
    }

    if (e['yaxis3.range[0]'] !== undefined && e['yaxis3.range[1]'] !== undefined) {
      yrangeCh2Dual = [Number(e['yaxis3.range[0]']), Number(e['yaxis3.range[1]'])];
    } else if (Array.isArray(e['yaxis3.range'])) {
      yrangeCh2Dual = [Number(e['yaxis3.range'][0]), Number(e['yaxis3.range'][1])];
    }

    if (e['yaxis2.autorange']) {
      y2range = null;
    } else if (Array.isArray(e['yaxis2.range'])) {
      y2range = [Number(e['yaxis2.range'][0]), Number(e['yaxis2.range'][1])];
    } else if (e['yaxis2.range[0]'] !== undefined && e['yaxis2.range[1]'] !== undefined) {
      y2range = [Number(e['yaxis2.range[0]']), Number(e['yaxis2.range[1]'])];
    }

    if (xChanged && (session.totalSamplesPerChannel > 150000 || $('lowerMode').value === 'sample_residual')) {
      await refreshPlotPreservingViewport();
    } else {
      updateCompactSummaryStrip();
    }
  });

  plotEl.on('plotly_restyle', () => {
    if (!plotEl.data) return;
    for (const tr of plotEl.data) {
      if (tr.legendgroup === 'ch0' && tr.showlegend !== false) {
        visibleChannels[0] = tr.visible !== 'legendonly' && tr.visible !== false;
      } else if (tr.legendgroup === 'ch1' && tr.showlegend !== false) {
        visibleChannels[1] = tr.visible !== 'legendonly' && tr.visible !== false;
      }
    }
    updateCompactSummaryStrip();
  });

  plotEl.on('plotly_hover', e => {
    if (!session || !e.points || !e.points.length) return;
    const pt = e.points[0];
    const chIdx = pt.data.legendgroup === 'ch1' ? 1 : 0;

    if (pt.customdata && pt.customdata.isCluePin) {
      const cand = pt.customdata.candidate;
      const info = session.inspectPoint(
        cand.channelIndex,
        cand.frameIndex,
        (cand.peakSampleNumber || cand.startSampleNumber) - 1
      );
      if (info) {
        $('hoverReadout').dataset.hasData = '1';
        $('hoverReadout').innerHTML =
          `<strong>[${cand.categoryLabel}]</strong> ` + formatPointInspectorHtml(info);
      }
      return;
    }

    if (pt.data.yaxis === 'y2' && Array.isArray(pt.customdata)) {
      const [frameNum, sStart, sEnd] = pt.customdata;
      const sampleMid = Math.floor((sStart - 1 + sEnd - 1) / 2);
      const info = session.inspectPoint(chIdx, frameNum - 1, sampleMid);
      if (info) {
        $('hoverReadout').dataset.hasData = '1';
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
      }
      return;
    }

    if (typeof pt.customdata === 'number' && pt.customdata >= 0) {
      const frameIdx = Math.floor(pt.customdata / 10000);
      const sampleIdx = pt.customdata % 10000;
      const info = session.inspectPoint(chIdx, frameIdx, sampleIdx);
      if (info) {
        $('hoverReadout').dataset.hasData = '1';
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
      }
    }
  });

  plotEl.on('plotly_click', async e => {
    if (!session || !e.points || !e.points.length) return;
    const pt = e.points[0];
    const chIdx = pt.data.legendgroup === 'ch1' ? 1 : 0;

    if (pt.customdata && pt.customdata.isCluePin) {
      suppressPlotClickUntil = Date.now() + 180;
      await zoomToFinding(pt.customdata.candidate);
      return;
    }

    if (pt.data.yaxis === 'y2' && Array.isArray(pt.customdata)) {
      suppressPlotClickUntil = Date.now() + 180;
      const [frameNum, sStart, sEnd, startX, endX] = pt.customdata;
      await zoomToBlock(frameNum, sStart, sEnd, startX, endX, chIdx);
      return;
    }

    if (typeof pt.customdata === 'number' && pt.customdata >= 0) {
      const frameIdx = Math.floor(pt.customdata / 10000);
      const sampleIdx = pt.customdata % 10000;
      const info = session.inspectPoint(chIdx, frameIdx, sampleIdx);
      if (!info) return;

      const evt = e.event || {};
      let targetCursor = cursorMode;
      if (!targetCursor) {
        if (evt.shiftKey) targetCursor = 'A';
        else if (evt.altKey || evt.ctrlKey) targetCursor = 'B';
      }

      if (targetCursor === 'A') {
        cursorA = info;
        cursorMode = null;
        $('cursorABtn').classList.remove('active-mode');
        updateCursorReadout();
        await runWithPlotLock(() =>
          Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() })
        );
      } else if (targetCursor === 'B') {
        cursorB = info;
        cursorMode = null;
        $('cursorBBtn').classList.remove('active-mode');
        updateCursorReadout();
        await runWithPlotLock(() =>
          Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() })
        );
      } else {
        $('hoverReadout').dataset.hasData = '1';
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
        const bSize = session.blockSize;
        const blockStart = Math.floor(sampleIdx / bSize) * bSize;
        renderSampleInspector(frameIdx, blockStart, bSize, sampleIdx + 1);
      }
    }
  });

  plotListenersAttached = true;
}

function getCurrentProductConfigFromDom() {
  const vminRaw = $('prodVminV').value.trim();
  const vmaxRaw = $('prodVmaxV').value.trim();
  const vMinV = vminRaw !== '' && Number.isFinite(Number(vminRaw)) ? Number(vminRaw) : null;
  const vMaxV = vmaxRaw !== '' && Number.isFinite(Number(vmaxRaw)) ? Number(vmaxRaw) : null;
  let fullScaleV = Number($('prodFsV').value) || null;
  if (vMinV !== null && vMaxV !== null && vMaxV > vMinV) {
    fullScaleV = vMaxV - vMinV;
    $('prodFsV').value = String(fullScaleV);
  }
  return {
    presetId: $('prodPresetQuick').value || 'custom',
    family: $('prodFamily').value.trim() || 'Genel',
    productModel: $('prodModelInput').value.trim(),
    serialNumber: $('prodSerialInput').value.trim(),
    strokeMm: Number($('prodStrokeMm').value) || null,
    vMinV,
    vMaxV,
    fullScaleV,
    strokeReversed: Boolean($('prodStrokeReversed').checked),
    resistanceKOhm: Number($('prodResKOhm').value) || null,
    toleranceMv: Number($('prodTolMv').value) || null
  };
}

function getCurrentScannerOptionsFromDom() {
  const mode = $('scanModeSelect').value || 'balanced';
  const preset = SENSITIVITY_PRESETS[mode] || SENSITIVITY_PRESETS.balanced;
  return {
    ...preset,
    spikeMinMv: Math.max(20, Number($('scanSpikeMv').value) || preset.spikeMinMv),
    stepMinMv: Math.max(40, Number($('scanDropoutMv').value) || preset.stepMinMv),
    thickMinMv: Math.max(40, Number($('scanInstabMv').value) || preset.thickMinMv),
    sustainedRippleMinMv: Math.max(40, Number($('scanSustainedMv').value) || preset.sustainedRippleMinMv)
  };
}

async function loadRecording(recording) {
  let companion = null;
  if (recording.kind === 'REC' && recording.name.toUpperCase().includes('SAMPLE_NOISY')) {
    companion = await getSampleFrame1Companion();
  }

  const chosenBlockSize = Number($('blockSizeSelect').value) || 64;
  const activeRef = savedRefProfiles.find(p => p.id === $('refProfileSelect').value) || null;

  session = createRecordingSession(recording, {
    companionCsvRecording: companion,
    blockSize: chosenBlockSize,
    scannerOptions: getCurrentScannerOptionsFromDom(),
    productConfig: getCurrentProductConfigFromDom(),
    referenceProfile: activeRef,
    lang: appLang
  });

  visibleChannels = [true, true];
  activeHighlightBlock = null;
  y2range = null;
  strokeClusterFilterIds = null;
  activeSpatialGroupId = null;
  reportItems = [];
  expandedDetailIds.clear();
  updateReportQueueButtons();
  showCandidateCard(null);
  cursorA = null;
  cursorB = null;
  cursorMode = null;
  currentClueCursorIndex = -1;
  marks = [];
  $('roleCh1').value = 'auto';
  $('roleCh2').value = 'auto';

  initCalibrationControls();
  updateMetadataAndHeader();
  renderFlagsTable();
  renderMarksTable();
  renderFindingsTab();
  updateCursorReadout();

  $('frame').max = recording.frames.length;
  $('frame').value = 1;
  view = session.extent.slice();

  const s0 = session.computeVisibleStats(0, view);
  const s1 = session.computeVisibleStats(1, view);
  const lo = Math.min(s0 ? s0.min : 0, s1 ? s1.min : 0);
  const hi = Math.max(s0 ? s0.max : 10, s1 ? s1.max : 10);
  const pad = Math.max((hi - lo) * 0.06, 0.04);
  yrange = [lo - pad, hi + pad];

  if (s1) {
    const pad1 = Math.max((s1.max - s1.min) * 0.08, 0.04);
    yrangeCh2Dual = [s1.min - pad1, s1.max + pad1];
  }

  $('ymin').value = yrange[0].toFixed(4);
  $('ymax').value = yrange[1].toFixed(4);

  if (activeTab === 'review') {
    await runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
    plotDirty = false;
  } else {
    plotDirty = true;
  }

  ensurePlotListeners();
  updateCompactSummaryStrip();

  const topCand = session.candidateScan.findings[0];
  if (topCand) {
    renderSampleInspector(
      topCand.frameIndex,
      topCand.startSampleNumber - 1,
      Math.min(128, session.blockSize),
      topCand.peakSampleNumber
    );
  } else {
    renderSampleInspector(0, 0, session.blockSize, null);
  }
}

async function handleUserFile(file) {
  if (!file) return;
  try {
    $('err').textContent = '';
    const isRec = /\.rec$/i.test(file.name);
    const isCsv = /\.csv$/i.test(file.name);
    if (!isRec && !isCsv) {
      throw new Error(
        appLang === 'en'
          ? `Unsupported file extension ("${file.name}"). Only .REC and .CSV files are supported.`
          : `Desteklenmeyen dosya uzantısı ("${file.name}"). Yalnızca .REC ve .CSV dosyaları desteklenir.`
      );
    }
    const parsed = isRec
      ? parseREC(await file.arrayBuffer(), file.name, { isDemo: false })
      : parseCSV(await file.text(), file.name, { isDemo: false });

    $('demo').value = '';
    await loadRecording(parsed);
  } catch (err) {
    $('err').textContent = err.message || String(err);
  }
}

export async function initApp() {
  applySettingsToDom(loadStoredSettings());

  const notifyHostLanguage = lang => {
    if (window.chrome && window.chrome.webview) {
      try {
        window.chrome.webview.postMessage({ type: 'lang-changed', lang });
      } catch (_) {}
    }
  };

  async function setAppLanguage(nextLang, { persist = true, syncHelp = true, force = false } = {}) {
    const normalized = normalizeLang(nextLang);
    if (!force && normalized === appLang) return;
    appLang = normalized;
    reportModalLang = appLang;
    applyStaticUiTranslations(appLang);
    renderRefProfileOptions($('refProfileSelect') ? $('refProfileSelect').value : '');
    updateAxisToggleLabel();
    if (syncHelp && helpController) {
      helpController.setLanguage(appLang, { notify: false });
    }
    notifyHostLanguage(appLang);

    if (session) {
      session.setLanguage(appLang);
      if (selectedCandidate) {
        selectedCandidate = getAllFindings().find(x => x.id === selectedCandidate.id) || selectedCandidate;
      }
      syncCalibrationReadout();
      updateMetadataAndHeader();
      renderFlagsTable();
      renderMarksTable();
      renderFindingsTab();
      updateCursorReadout();
      showCandidateCard(selectedCandidate);
      if ($('hoverReadout') && $('hoverReadout').dataset.hasData) {
        delete $('hoverReadout').dataset.hasData;
        $('hoverReadout').textContent = t().hoverDefault;
      }
      renderSampleInspector(
        inspectedNeighborhood.frameIndex,
        inspectedNeighborhood.startSampleIndex,
        inspectedNeighborhood.count,
        inspectedNeighborhood.peakSampleNumber
      );
      updateCompactSummaryStrip();
      await refreshPlotPreservingViewport();
      if ($('reportModalBackdrop') && $('reportModalBackdrop').classList.contains('open')) {
        renderReportModalContent();
      }
    } else {
      await renderEmptyNoFileState();
    }

    if (persist) {
      persistSettings();
    }
  }

  // Tab Navigation & Help Manual Modal (Preserves active recording, zoom viewport, visibility, selection)
  helpController = initHelpManualController($, nextLang => {
    void setAppLanguage(nextLang, { syncHelp: false });
  });
  helpController.setLanguage(appLang, { notify: false });
  notifyHostLanguage(appLang);

  if ($('appLangTrBtn')) $('appLangTrBtn').onclick = () => setAppLanguage('tr');
  if ($('appLangEnBtn')) $('appLangEnBtn').onclick = () => setAppLanguage('en');

  $('tabBtnReview').onclick = () => switchTab('review');
  $('tabBtnFindings').onclick = () => switchTab('findings');
  $('tabBtnInfo').onclick = () => switchTab('info');

  // Settings Modal Open / Save / Factory Reset / Close (Preserves Viewport)
  const backdrop = $('settingsModalBackdrop');
  const openSettings = () => {
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  };
  const closeSettings = () => {
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  };

  $('openSettingsBtn').onclick = openSettings;
  $('closeSettingsTopBtn').onclick = closeSettings;
  $('settingsCancelBtn').onclick = closeSettings;
  backdrop.onclick = e => {
    if (e.target === backdrop) closeSettings();
  };

  async function applyAllSettingsFromModal() {
    if (session) {
      const r1 = $('roleCh1').value;
      const r2 = $('roleCh2').value;
      session.setChannelRole(0, r1 === 'auto' ? null : r1);
      session.setChannelRole(1, r2 === 'auto' ? null : r2);

      const newBlock = Number($('blockSizeSelect').value) || 64;
      session.setBlockSize(newBlock);
      session.setProductConfig(getCurrentProductConfigFromDom());
      const activeRef = savedRefProfiles.find(p => p.id === $('refProfileSelect').value) || null;
      session.setReferenceProfile(activeRef);
      session.updateScannerOptions(getCurrentScannerOptionsFromDom());

      currentClueCursorIndex = -1;
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      if (selectedCandidate) showCandidateCard(selectedCandidate);
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  }

  $('settingsSaveBtn').onclick = async () => {
    await applyAllSettingsFromModal();
    closeSettings();
  };

  $('settingsFactoryResetBtn').onclick = async () => {
    try {
      localStorage.removeItem(SETTINGS_STORAGE_KEY);
    } catch (_) {}
    applySettingsToDom(FACTORY_DEFAULTS);
    if (session) {
      $('roleCh1').value = 'auto';
      $('roleCh2').value = 'auto';
      session.resetCalibrationOverride();
      await applyAllSettingsFromModal();
      syncCalibrationReadout();
    }
    await setAppLanguage(FACTORY_DEFAULTS.lang, { persist: false, syncHelp: true, force: true });
  };

  // Topbar Product / Stroke Quick Selector
  $('prodPresetQuick').onchange = async () => {
    const preset = getProductPresetById($('prodPresetQuick').value);
    if (preset.id !== 'custom') {
      $('prodFamily').value = preset.family;
      $('prodStrokeMm').value = preset.strokeMm ? String(preset.strokeMm) : '';
      $('prodVminV').value = preset.vMinV !== null && preset.vMinV !== undefined ? String(preset.vMinV) : '';
      $('prodVmaxV').value = preset.vMaxV !== null && preset.vMaxV !== undefined ? String(preset.vMaxV) : '';
      $('prodFsV').value = preset.fullScaleV ? String(preset.fullScaleV) : '';
      $('prodStrokeReversed').checked = Boolean(preset.strokeReversed);
      if (preset.resistanceKOhm) $('prodResKOhm').value = String(preset.resistanceKOhm);
    } else {
      $('prodFamily').value = 'Genel';
      $('prodStrokeMm').value = '';
      $('prodVminV').value = '';
      $('prodVmaxV').value = '';
      $('prodFsV').value = '';
      $('prodStrokeReversed').checked = false;
      $('prodResKOhm').value = '';
    }
    if (session) {
      session.setProductConfig(getCurrentProductConfigFromDom());
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      if (selectedCandidate) {
        const refreshed = getAllFindings().find(x => x.id === selectedCandidate.id) || selectedCandidate;
        showCandidateCard(refreshed);
      }
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  };

  // Reference Profile Creation & Deletion (Layer B)
  $('createRefProfileBtn').onclick = async () => {
    if (!session) return;
    const prof = buildReferenceProfileFromSession(session, getCurrentProductConfigFromDom());
    savedRefProfiles.push(prof);
    renderRefProfileOptions(prof.id);
    session.setReferenceProfile(prof);
    persistSettings();
    renderFindingsTab();
    updateMetadataAndHeader();
  };

  $('deleteRefProfileBtn').onclick = async () => {
    const selId = $('refProfileSelect').value;
    if (!selId) return;
    savedRefProfiles = savedRefProfiles.filter(p => p.id !== selId);
    renderRefProfileOptions('');
    if (session) {
      session.setReferenceProfile(null);
      renderFindingsTab();
    }
    persistSettings();
  };

  $('refProfileSelect').onchange = async () => {
    renderRefProfileOptions($('refProfileSelect').value);
    if (session) {
      const prof = savedRefProfiles.find(p => p.id === $('refProfileSelect').value) || null;
      session.setReferenceProfile(prof);
      renderFindingsTab();
    }
    persistSettings();
  };

  // Scan mode preset updates manual default fields smoothly inside Settings
  $('scanModeSelect').onchange = () => {
    const preset = SENSITIVITY_PRESETS[$('scanModeSelect').value] || SENSITIVITY_PRESETS.balanced;
    $('scanSpikeMv').value = String(preset.spikeMinMv);
    $('scanDropoutMv').value = String(preset.stepMinMv);
    $('scanInstabMv').value = String(preset.thickMinMv);
    $('scanSustainedMv').value = String(preset.sustainedRippleMinMv);
  };

  // Instant Axis Mode Toggle in Tab 1 Subbar
  $('axisModeToggleBtn').onclick = async () => {
    $('upperAxisMode').value = $('upperAxisMode').value === 'dual' ? 'shared' : 'dual';
    updateAxisToggleLabel();
    await refreshPlotPreservingViewport();
    await fitY();
    persistSettings();
  };

  // Selected Region Card Buttons
  $('candCardCloseBtn').onclick = () => showCandidateCard(null);
  $('candCardGoFindingsBtn').onclick = () => switchTab('findings');
  $('candCardMarkBtn').onclick = () => {
    if (!session || !selectedCandidate) return;
    const item = selectedCandidate;
    const devMv = item.measuredDeviationMv ?? item.deltaMv ?? 0;
    const fTag = appLang === 'en' ? 'F' : 'K';
    marks.push({
      a: item.startX,
      b: item.endX,
      channel: (item.channels || [item.channelName]).join('+'),
      startFrame: item.frameNumber,
      startSample: item.startSampleNumber,
      endFrame: item.frameNumber,
      endSample: item.endSampleNumber,
      axisType: 'nominal_time_s',
      verdict: `${t().options.markVerdict['İnceleme Adayı']} (${item.categoryLabel})`,
      note: `${item.channelName} ${fTag}${item.frameNumber} #${item.peakSampleNumber}: ${devMv.toFixed(0)} mV`
    });
    renderMarksTable();
    void runWithPlotLock(() => Plotly.relayout('plot', { shapes: buildShapes() }));
  };
  $('candCardAddReportBtn').onclick = () => {
    if (!session || !selectedCandidate) return;
    addTemporalFindingToReport(selectedCandidate);
    $('candCardAddReportBtn').textContent = t().candCardAddReportDone;
    setTimeout(() => {
      $('candCardAddReportBtn').textContent = t().candCardAddReportBtn;
    }, 1200);
  };

  // File Input & Drag-and-Drop
  $('file').onchange = e => handleUserFile(e.target.files[0]);

  const dropZone = $('dropZone');
  window.addEventListener('dragover', e => {
    e.preventDefault();
    dropZone.classList.add('drop-active');
  });
  window.addEventListener('dragleave', e => {
    if (e.target === document.documentElement || e.target === document.body) {
      dropZone.classList.remove('drop-active');
    }
  });
  window.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drop-active');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleUserFile(e.dataTransfer.files[0]);
    }
  });

  $('demo').onchange = async () => {
    const key = $('demo').value;
    if (!key) return;
    try {
      $('err').textContent = '';
      const rec = await loadEmbeddedFixture(key);
      await loadRecording(rec);
    } catch (err) {
      $('err').textContent = err.message || String(err);
    }
  };

  // Scope Navigation Controls
  $('reset').onclick = async () => {
    if (!session) return;
    showCandidateCard(null);
    y2range = null;
    await zoomX(session.extent[0], session.extent[1], null);
    await fitY();
  };
  $('goto').onclick = () => zoomFrame(Number($('frame').value) - 1);
  $('prevFrame').onclick = () => zoomFrame(Number($('frame').value) - 2);
  $('nextFrame').onclick = () => zoomFrame(Number($('frame').value));
  $('prevBlock').onclick = () => stepBlock(-1);
  $('nextBlock').onclick = () => stepBlock(1);
  $('prevClue').onclick = () => stepClue(-1);
  $('nextClue').onclick = () => stepClue(1);

  $('autoY').onclick = () => fitY();
  $('ch1Y').onclick = () => fitY(0);
  $('ch2Y').onclick = () => fitY(1);
  $('applyY').onclick = () => {
    const a = Number($('ymin').value);
    const b = Number($('ymax').value);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) {
      setY([a, b]);
    }
  };

  $('applyDiv').onclick = applyDisplayScale;
  $('viewDiv').onchange = applyDisplayScale;
  $('viewDivCount').onchange = () => {
    persistSettings();
    return applyDisplayScale();
  };

  // Instant Setting Live Updates
  $('upperAxisMode').onchange = async () => {
    updateAxisToggleLabel();
    await refreshPlotPreservingViewport();
    await fitY();
    persistSettings();
  };
  $('lowerMode').onchange = () => {
    y2range = null;
    refreshPlotPreservingViewport();
    persistSettings();
  };
  $('bounds').onchange = () => {
    if (activeTab === 'review') {
      void runWithPlotLock(() => Plotly.relayout('plot', { shapes: buildShapes() }));
    } else {
      plotDirty = true;
    }
    persistSettings();
  };
  $('showCluePins').onchange = () => {
    refreshPlotPreservingViewport();
    persistSettings();
  };
  $('showMarkers').onchange = () => {
    refreshPlotPreservingViewport();
    persistSettings();
  };
  $('showTrend').onchange = () => {
    refreshPlotPreservingViewport();
    persistSettings();
  };
  $('onlyNotableSamples').onchange = () =>
    renderSampleInspector(
      inspectedNeighborhood.frameIndex,
      inspectedNeighborhood.startSampleIndex,
      inspectedNeighborhood.count,
      inspectedNeighborhood.peakSampleNumber
    );

  // Findings Tab Filters
  $('candFilterTier').onchange = () => renderFindingsTab();
  $('candFilterCh').onchange = () => renderFindingsTab();
  $('candFilterCat').onchange = () => renderFindingsTab();

  // Dual Cursor (A/B) Controls
  $('cursorABtn').onclick = () => {
    cursorMode = cursorMode === 'A' ? null : 'A';
    $('cursorABtn').classList.toggle('active-mode', cursorMode === 'A');
    $('cursorBBtn').classList.remove('active-mode');
    updateCursorReadout();
  };
  $('cursorBBtn').onclick = () => {
    cursorMode = cursorMode === 'B' ? null : 'B';
    $('cursorBBtn').classList.toggle('active-mode', cursorMode === 'B');
    $('cursorABtn').classList.remove('active-mode');
    updateCursorReadout();
  };
  $('cursorClearBtn').onclick = async () => {
    cursorA = null;
    cursorB = null;
    cursorMode = null;
    $('cursorABtn').classList.remove('active-mode');
    $('cursorBBtn').classList.remove('active-mode');
    updateCursorReadout();
    await runWithPlotLock(() =>
      Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() })
    );
  };

  // Manual Calibration Controls in Settings Modal
  $('calGroup').onchange = syncCalibrationReadout;
  $('calApply').onclick = async () => {
    if (!session) return;
    const key = $('calGroup').value;
    const step = Number($('calStep').value);
    const zero = Number($('calZero').value);
    if (!session.setCalibrationOverride(key, step, zero)) return;
    syncCalibrationReadout();
    updateMetadataAndHeader();
    renderFlagsTable();
    renderFindingsTab();
    await refreshPlotPreservingViewport();
  };
  $('calReset').onclick = async () => {
    if (!session) return;
    const key = $('calGroup').value;
    session.resetCalibrationOverride(key);
    syncCalibrationReadout();
    updateMetadataAndHeader();
    renderFlagsTable();
    renderFindingsTab();
    await refreshPlotPreservingViewport();
  };

  // Companion CSV Cross-Check Input in Tab 3
  $('csvCheckFile').onchange = async e => {
    const f = e.target.files[0];
    if (!f || !session) return;
    try {
      $('err').textContent = '';
      const csvRec = parseCSV(await f.text(), f.name, { isDemo: false });
      session.setCompanionCSV(csvRec);
      syncCalibrationReadout();
      updateMetadataAndHeader();
      renderFindingsTab();
      await refreshPlotPreservingViewport();
    } catch (err) {
      $('err').textContent =
        appLang === 'en' ? `CSV validation error: ${err.message}` : `CSV doğrulama hatası: ${err.message}`;
    }
  };

  // Marking & Annotations
  $('mark').onclick = () => {
    $('markForm').classList.toggle('open');
    if ($('markForm').classList.contains('open')) {
      $('markNoteInput').focus();
      $('markNoteInput').select();
    }
  };
  $('addMarkFromFindingsBtn').onclick = async () => {
    await switchTab('review');
    $('markForm').classList.add('open');
    $('markNoteInput').focus();
    $('markNoteInput').select();
  };
  $('markCancelBtn').onclick = () => {
    $('markForm').classList.remove('open');
  };
  $('markSaveBtn').onclick = async () => {
    if (!session) return;
    const note = $('markNoteInput').value.trim() || t().markNoteDefault;
    const verdictRaw = $('markVerdict').value;
    const verdict = (t().options.markVerdict && t().options.markVerdict[verdictRaw]) || verdictRaw;
    const locStart = locateByNominalX(session.windows, view[0]);
    const locEnd = locateByNominalX(session.windows, view[1]);
    marks.push({
      a: view[0],
      b: view[1],
      channel: 'CH1+CH2',
      startFrame: locStart ? locStart.frameNumber : '',
      startSample: locStart ? locStart.sampleNumber : '',
      endFrame: locEnd ? locEnd.frameNumber : '',
      endSample: locEnd ? locEnd.sampleNumber : '',
      axisType: 'nominal_time_s',
      verdict,
      note
    });
    $('markForm').classList.remove('open');
    renderMarksTable();
    if (activeTab === 'review') {
      await runWithPlotLock(() => Plotly.relayout('plot', { shapes: buildShapes() }));
    } else {
      plotDirty = true;
    }
  };

  // CSV Exports
  const triggerNotesExport = () => {
    if (!session) return;
    const csvContent = exportAnnotationsCSV(session, marks);
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.recording.name.replace(/\.[^.]+$/, '')}_inceleme_notlari.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('export').onclick = triggerNotesExport;
  $('exportNotesBtn').onclick = triggerNotesExport;

  $('rawExport').onclick = () => {
    if (!session) return;
    const scope = $('exportScope').value;
    const csvContent = exportMeasurementsCSV(session, {
      nominalRange: scope === 'visible' ? view : null
    });
    const suffix = scope === 'visible' ? '_gorunur_aralik_measurements.csv' : '_measurements.csv';
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = session.recording.name.replace(/\.[^.]+$/, '') + suffix;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Tab 1 Compact Evidence Export Dropdown (Visible PNG, Selected PNG, Full PNG, Selected 1-Page PDF)
  const exportMenuBtn = $('exportMenuBtn');
  const exportPopover = $('exportMenuPopover');
  const closeExportPopover = () => {
    exportPopover.classList.remove('open');
    exportMenuBtn.setAttribute('aria-expanded', 'false');
  };
  exportMenuBtn.onclick = e => {
    e.stopPropagation();
    const nextOpen = !exportPopover.classList.contains('open');
    if (nextOpen) {
      const hasSel = Boolean(selectedCandidate);
      $('exportSelectedPngBtn').disabled = !session || !hasSel;
      $('exportSelectedPdfBtn').disabled = !session || !hasSel;
      $('exportVisiblePngBtn').disabled = !session;
      $('exportFullPngBtn').disabled = !session;
      exportPopover.classList.add('open');
      exportMenuBtn.setAttribute('aria-expanded', 'true');
    } else {
      closeExportPopover();
    }
  };
  document.addEventListener('click', e => {
    if (exportPopover.classList.contains('open') && !e.target.closest('.export-dropdown-wrap')) {
      closeExportPopover();
    }
  });

  async function runEvidenceExport(scope, format) {
    if (!session) return;
    closeExportPopover();
    if (scope === 'selected' && !selectedCandidate) {
      $('err').textContent =
        appLang === 'en'
          ? 'To export a selected region, first click "◀ Finding / Finding ▶" or select a highlighted inspection band on the plot.'
          : 'Seçili bölge dışa aktarma için önce "◀ Bulgu / Bulgu ▶" veya grafikteki kırmızı/turuncu bir inceleme bandını seçin.';
      return;
    }
    try {
      $('err').textContent = '';
      const baseName = session.recording.name.replace(/\.[^.]+$/, '');
      const selMark =
        marks.find(m => selectedCandidate && m.a <= selectedCandidate.endX && m.b >= selectedCandidate.startX) || null;
      const model = buildEvidenceModel(session, {
        scope,
        selectedFinding: scope === 'selected' ? selectedCandidate : null,
        visibleRange: view.slice(),
        lowerMode: $('lowerMode').value,
        cursorA,
        cursorB,
        userNote: selMark ? `${selMark.verdict}: ${selMark.note}` : '',
        lang: appLang
      });

      const opts = { cursorA, cursorB };
      if (format === 'png') {
        const blob = await generateEvidencePngBlob(Plotly, session, model, opts);
        const pngName = appLang === 'en' ? `${baseName}_${scope}_evidence.png` : `${baseName}_${scope}_kanit.png`;
        triggerBlobDownload(blob, pngName);
      } else {
        const blob = await generateEvidencePdfBlob(Plotly, session, model, opts);
        const pdfName = appLang === 'en' ? `${baseName}_inspection_evidence.pdf` : `${baseName}_inceleme_kaniti.pdf`;
        triggerBlobDownload(blob, pdfName);
      }
    } catch (err) {
      $('err').textContent =
        appLang === 'en' ? `Export error: ${err.message || err}` : `Dışa aktarma hatası: ${err.message || err}`;
    }
  }

  $('exportVisiblePngBtn').onclick = () => runEvidenceExport('visible', 'png');
  $('exportSelectedPngBtn').onclick = () => runEvidenceExport('selected', 'png');
  $('exportFullPngBtn').onclick = () => runEvidenceExport('full', 'png');
  $('exportSelectedPdfBtn').onclick = () => runEvidenceExport('selected', 'pdf');
  $('addVisibleFromMenuBtn').onclick = () => {
    closeExportPopover();
    addVisibleRangeToReport();
  };

  // Report Builder Modal Controller (Preserves active recording & viewport)
  const reportBackdrop = $('reportModalBackdrop');
  const renderReportModalContent = () => {
    if (!session) return;
    const model = buildInspectionReportModel(session, reportItems, {
      lang: reportModalLang,
      assessment: $('reportAssessmentSelect').value,
      technicianName: $('reportTechnicianInput').value,
      technicianNote: $('reportTechNoteInput').value
    });

    $('reportLangTrBtn').classList.toggle('active-mode', reportModalLang === 'tr');
    $('reportLangEnBtn').classList.toggle('active-mode', reportModalLang === 'en');
    $('reportModalTitle').textContent =
      reportModalLang === 'en'
        ? '📑 Technical Waveform Inspection Report Builder'
        : '📑 Teknik İnceleme Raporu Hazırlama';
    $('reportProductSummaryBar').textContent =
      reportModalLang === 'en'
        ? `${model.fileName} · Model: ${model.product.modelPart} · Serial: ${model.product.serialPart} · Stroke: ${model.product.strokePart} · Output: ${model.product.rangeText}`
        : `${model.fileName} · Model: ${model.product.modelPart} · Seri: ${model.product.serialPart} · Strok: ${model.product.strokePart} · Çıkış: ${model.product.rangeText}`;

    const listEl = $('reportItemsList');
    listEl.replaceChildren();
    if (model.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.padding = '12px';
      empty.textContent =
        reportModalLang === 'en'
          ? 'No inspection items selected yet. You can still generate an overview-only summary PDF, or add findings/clusters/manual view ranges.'
          : 'Henüz rapora bulgu eklenmedi. Dilerseniz sadece genel özet raporu alabilir veya "+ Aktif Grafik Bölgesini Ekle" / Bulgular listesinden bölge ekleyebilirsiniz.';
      listEl.append(empty);
    } else {
      model.items.forEach((it, idx) => {
        const rawRef = reportItems[idx];
        const card = document.createElement('div');
        card.className = 'report-item-row';

        const top = document.createElement('div');
        top.className = 'row-between';
        const title = document.createElement('strong');
        title.textContent = `${idx + 1}. ${it.headline}`;
        const rm = document.createElement('button');
        rm.className = 'sm';
        rm.textContent = reportModalLang === 'en' ? 'Remove' : 'Kaldır';
        rm.onclick = () => {
          reportItems.splice(idx, 1);
          updateReportQueueButtons();
          renderReportModalContent();
        };
        top.append(title, rm);

        const sub = document.createElement('div');
        sub.className = 'hint';
        const passPart =
          it.passCountLabel || formatPassCountLabelText(it.passStatus || 'undetermined', it.passCount, reportModalLang);
        const evUnit = reportModalLang === 'en' ? 'events' : 'olay';
        sub.textContent =
          `${it.positionLabel} · ${it.maxDeviationMv.toFixed(0)} mV · ${it.occurrenceCount} ${evUnit} / ${passPart} (${it.reliabilityLabel})`;

        const noteInp = document.createElement('input');
        noteInp.type = 'text';
        noteInp.placeholder =
          reportModalLang === 'en'
            ? 'Optional descriptive note for this finding...'
            : 'Bu bulgu için isteğe bağlı açıklama notu...';
        noteInp.value = rawRef.note || '';
        noteInp.onchange = () => {
          rawRef.note = noteInp.value;
        };

        card.append(top, sub, noteInp);
        listEl.append(card);
      });
    }
    updateReportQueueButtons();
  };

  const openReportModal = () => {
    renderReportModalContent();
    reportBackdrop.classList.add('open');
    reportBackdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  };
  const closeReportModal = () => {
    reportBackdrop.classList.remove('open');
    reportBackdrop.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  };

  $('openReportModalBtn').onclick = openReportModal;
  $('openReportFromMenuBtn').onclick = () => {
    closeExportPopover();
    openReportModal();
  };
  $('closeReportTopBtn').onclick = closeReportModal;
  $('reportCloseBtn').onclick = closeReportModal;
  reportBackdrop.onclick = e => {
    if (e.target === reportBackdrop) closeReportModal();
  };
  $('reportLangTrBtn').onclick = () => {
    reportModalLang = 'tr';
    renderReportModalContent();
  };
  $('reportLangEnBtn').onclick = () => {
    reportModalLang = 'en';
    renderReportModalContent();
  };
  $('addVisibleToReportBtn').onclick = () => addVisibleRangeToReport();
  $('reportAddCurrentViewBtn').onclick = () => {
    addVisibleRangeToReport();
    renderReportModalContent();
  };
  $('reportClearItemsBtn').onclick = () => {
    reportItems = [];
    renderReportModalContent();
  };
  $('reportGeneratePdfBtn').onclick = async () => {
    if (!session) return;
    try {
      $('err').textContent = '';
      const model = buildInspectionReportModel(session, reportItems, {
        lang: reportModalLang,
        assessment: $('reportAssessmentSelect').value,
        technicianName: $('reportTechnicianInput').value,
        technicianNote: $('reportTechNoteInput').value
      });
      const blob = await generateInspectionReportPdfBlob(Plotly, session, model, {
        lowerMode: $('lowerMode').value
      });
      const base = session.recording.name.replace(/\.[^.]+$/, '');
      const langSuffix = reportModalLang === 'en' ? 'inspection_report_en' : 'teknik_rapor_tr';
      triggerBlobDownload(blob, `${base}_${langSuffix}.pdf`);
    } catch (err) {
      $('err').textContent =
        appLang === 'en'
          ? `Report generation error: ${err.message || err}`
          : `Rapor oluşturma hatası: ${err.message || err}`;
    }
  };

  const syncSpanFromMinMax = () => {
    const vmin = Number($('prodVminV').value);
    const vmax = Number($('prodVmaxV').value);
    if ($('prodVminV').value !== '' && $('prodVmaxV').value !== '' && Number.isFinite(vmin) && Number.isFinite(vmax) && vmax > vmin) {
      $('prodFsV').value = String(Number((vmax - vmin).toFixed(4)));
    }
  };
  $('prodVminV').addEventListener('input', syncSpanFromMinMax);
  $('prodVmaxV').addEventListener('input', syncSpanFromMinMax);

  // Expose verification helper cleanly without unsafe eval
  window.__WF_TEST_HOOKS__ = {
    getSession: () => session,
    getLanguage: () => appLang,
    setLanguage: lang => setAppLanguage(lang),
    generateEvidencePng: async (scope = 'visible', lang = appLang) => {
      if (!session) return null;
      const model = buildEvidenceModel(session, {
        scope,
        selectedFinding: scope === 'selected' ? selectedCandidate : null,
        visibleRange: view.slice(),
        lowerMode: $('lowerMode').value,
        cursorA,
        cursorB,
        lang
      });
      return await generateEvidencePngBlob(Plotly, session, model, { cursorA, cursorB });
    },
    generateEvidencePdf: async (lang = appLang) => {
      if (!session || !selectedCandidate) return null;
      const model = buildEvidenceModel(session, {
        scope: 'selected',
        selectedFinding: selectedCandidate,
        visibleRange: view.slice(),
        lowerMode: $('lowerMode').value,
        cursorA,
        cursorB,
        lang
      });
      return await generateEvidencePdfBlob(Plotly, session, model, { cursorA, cursorB });
    },
    addVisibleToReport: () => {
      addVisibleRangeToReport();
      return reportItems.length;
    },
    getEvidenceModel: (scope = 'visible', lang = appLang) => {
      if (!session) return null;
      return buildEvidenceModel(session, {
        scope,
        selectedFinding: scope === 'selected' ? selectedCandidate : null,
        visibleRange: view.slice(),
        lowerMode: $('lowerMode').value,
        cursorA,
        cursorB,
        lang
      });
    },
    getReportModel: (lang = appLang, assessment = 'not_evaluated') => {
      if (!session) return null;
      return buildInspectionReportModel(session, reportItems, {
        lang,
        assessment,
        technicianName: $('reportTechnicianInput').value || '',
        technicianNote: $('reportTechNoteInput').value || ''
      });
    },
    generateInspectionReportPdf: async (lang = appLang, assessment = 'not_evaluated') => {
      if (!session) return null;
      const model = buildInspectionReportModel(session, reportItems, {
        lang,
        assessment,
        technicianName: $('reportTechnicianInput').value || '',
        technicianNote: $('reportTechNoteInput').value || ''
      });
      return await generateInspectionReportPdfBlob(Plotly, session, model, { lowerMode: $('lowerMode').value });
    }
  };

  // Keyboard Shortcuts & ESC handlers
  document.addEventListener('keydown', async e => {
    if (e.key === 'Escape' && exportPopover.classList.contains('open')) {
      closeExportPopover();
      return;
    }
    if (e.key === 'Escape' && reportBackdrop.classList.contains('open')) {
      closeReportModal();
      return;
    }
    if (e.key === 'Escape' && helpController && helpController.isOpen()) {
      helpController.close();
      return;
    }
    if (e.key === 'Escape' && backdrop.classList.contains('open')) {
      closeSettings();
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (!session) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey) await zoomFrame(Number($('frame').value) - 2);
      else await stepBlock(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey) await zoomFrame(Number($('frame').value));
      else await stepBlock(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const center = (view[0] + view[1]) / 2;
      const half = Math.max(0.005, ((view[1] - view[0]) / 2) * 0.65);
      await zoomX(center - half, center + half, activeHighlightBlock);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const center = (view[0] + view[1]) / 2;
      const half = ((view[1] - view[0]) / 2) * 1.5;
      await zoomX(center - half, center + half, activeHighlightBlock);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      await fitY();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      showCandidateCard(null);
      y2range = null;
      await zoomX(session.extent[0], session.extent[1], null);
      await fitY();
    }
  });

  // Fullscreen Support preserving X/Y viewport across transitions
  const scopeShell = $('scopeShell');
  const fullscreenButton = $('fullscreen');
  function scopeExpanded() {
    return document.fullscreenElement === scopeShell || scopeShell.classList.contains('scope-expanded');
  }
  let resizeFrame = 0;
  function resizeScope() {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      const p = $('plot');
      if (!p || !p._fullLayout || activeTab !== 'review') return;
      const targetH = scopeExpanded()
        ? Math.max(360, p.parentElement.clientHeight)
        : Math.max(520, window.innerHeight - 165);
      void runWithPlotLock(() =>
        Plotly.relayout(p, {
          height: targetH,
          autosize: true,
          'xaxis.range': view,
          'yaxis.range': yrange
        }).then(() => Plotly.Plots.resize(p))
      ).catch(console.warn);
    });
  }
  function updateScopeFullscreenState() {
    const on = scopeExpanded();
    fullscreenButton.textContent = on ? t().fullscreenOn : t().fullscreenOff;
    fullscreenButton.setAttribute('aria-pressed', String(on));
    resizeScope();
  }
  fullscreenButton.onclick = async () => {
    if (activeTab !== 'review') await switchTab('review');
    if (document.fullscreenElement === scopeShell) {
      await document.exitFullscreen();
      return;
    }
    if (scopeShell.classList.contains('scope-expanded')) {
      scopeShell.classList.remove('scope-expanded');
      document.body.classList.remove('scope-lock');
      updateScopeFullscreenState();
      return;
    }
    try {
      if (!scopeShell.requestFullscreen) throw new Error('fullscreen unavailable');
      await scopeShell.requestFullscreen();
    } catch (_) {
      scopeShell.classList.add('scope-expanded');
      document.body.classList.add('scope-lock');
      updateScopeFullscreenState();
    }
  };
  document.addEventListener('fullscreenchange', updateScopeFullscreenState);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && scopeShell.classList.contains('scope-expanded')) {
      scopeShell.classList.remove('scope-expanded');
      document.body.classList.remove('scope-lock');
      updateScopeFullscreenState();
    }
  });
  window.addEventListener('resize', resizeScope);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (scopeExpanded()) resizeScope();
    }).observe(scopeShell);
  }

  // WebView2 Safe File Transfer Listener
  async function handleWebMessageFile(msg) {
    if (!msg || typeof msg.name !== 'string' || typeof msg.gzipBase64 !== 'string') return;
    try {
      $('err').textContent = '';
      const bytes = await decompressBase64Gzip(msg.gzipBase64);
      const isRec = msg.kind === 'REC' || /\.rec$/i.test(msg.name);
      const parsed = isRec
        ? parseREC(bytes.buffer, msg.name, { isDemo: false })
        : parseCSV(new TextDecoder('utf-8').decode(bytes), msg.name, { isDemo: false });
      $('demo').value = '';
      await loadRecording(parsed);
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage({ type: 'file-opened', name: parsed.name });
      }
    } catch (err) {
      $('err').textContent =
        appLang === 'en' ? `Could not open file: ${err.message || err}` : `Dosya açılamadı: ${err.message || err}`;
    }
  }

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', async event => {
      try {
        const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (msg && msg.type === 'open-file') {
          await handleWebMessageFile(msg);
        }
      } catch (err) {
        $('err').textContent =
          appLang === 'en'
            ? `Message handling error: ${err.message || err}`
            : `İleti işlenemedi: ${err.message || err}`;
      }
    });
  }

  // Initial Recording Boot (Embedded Fixtures or Empty Production State)
  const embeddedMap = window.__WF_EMBEDDED_FIXTURES__ || {};
  const availableKeys = Object.keys(embeddedMap);

  if (availableKeys.length > 0 && embeddedMap.SAMPLE_NOISY) {
    const initialRec = await loadEmbeddedFixture('SAMPLE_NOISY');
    await loadRecording(initialRec);
  } else {
    await renderEmptyNoFileState();
    ensurePlotListeners();
  }

  notifyHostLanguage(appLang);
  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.postMessage({ type: 'app-ready' });
  }
}
