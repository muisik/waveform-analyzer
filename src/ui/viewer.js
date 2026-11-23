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
  STROKE_GROUPS,
  REFERENCE_KINDS,
  PULSE_REF_GROUP_ID,
  getReferenceProfileKind,
  formatPulseVoltageClass,
  getStrokeGroupId,
  getStrokeGroupMeta,
  buildReferenceProfileFromSession,
  buildGroupAverageProfile,
  normalizeStoredReferenceProfile,
  exportReferenceProfileJson,
  exportReferenceLibraryJson,
  parseImportedReferenceEntries
} from '../model/profiles.js';
import { locateByNominalX } from '../time/nominal-axis.js';
import { createRecordingSession } from '../model/recording.js';
import { exportAnnotationsCSV } from '../export/annotations.js';
import {
  buildEvidenceModel,
  buildInspectionReportModel,
  computeHeaderTheme,
  generateEvidencePngBlob,
  generateEvidencePdfBlob,
  generateInspectionReportPdfBlob,
  renderPrintableReportInto,
  triggerBlobDownload
} from '../export/evidence-export.js';
import {
  getPhotoCropPreset,
  formatPhotoByteSize,
  renderCroppedPhotoToCanvas,
  exportCompressedCroppedPhoto
} from '../export/photo-crop.js';
import { initHelpManualController } from './manual-viewer.js';
import {
  UI_I18N,
  normalizeLang,
  getChannelRoleLabelText,
  getLowerModeMeta,
  formatPassCountLabelText
} from '../i18n/translations.js';

const $ = id => document.getElementById(id);
const COLORS = ['#2563eb', '#d97706']; // CH1 Blue, CH2 Amber/Orange
const ZOOM_IN_FACTOR = 1 / 1.2;
const ZOOM_OUT_FACTOR = 1.2;
const FIXED_DIV_COUNT = 10;
const SETTINGS_STORAGE_KEY = 'wf_analyzer_settings_v2';

const FIXED_BLOCK_SIZE = 64;

const DEFAULT_BRAND_CONFIG = Object.freeze({
  companyName: '',
  logoDataUrl: '',
  logoHeightPx: 26,
  showNameWithLogo: false,
  logoLightBg: false,
  headerColor: '#0f172a'
});

const FACTORY_DEFAULTS = Object.freeze({
  lang: 'tr',
  lowerMode: 'variation',
  bounds: true,
  showCluePins: true,
  showRefPins: true,
  showMarkPins: true,
  scanMode: 'balanced',
  prodStrokeMm: null,
  prodTolCh1Mv: null,
  prodTolCh2Mv: null,
  selectedRefProfileId: '',
  referenceProfiles: [],
  brand: { ...DEFAULT_BRAND_CONFIG }
});

const PLOTLY_CONFIG = {
  responsive: true,
  displayModeBar: false,
  displaylogo: false,
  scrollZoom: false, // Replaced with deterministic cursor-centered exact-inverse wheel handler
  doubleClick: false // Replaced with deterministic auto-scale double-click handler
};

let session = null;
let view = [0, 1];
let yrange = [0, 10];
let y2range = null; // Independent Y range for lower fluctuation plot
let marks = [];
let lowerMode = 'variation'; // 'variation' | 'outlier'
let signalMode = 'analog'; // 'analog' | 'pulse' (controls plot navigation mode without locking channel roles)
let committedStrokeRaw = '';
let committedTolCh1Raw = '';
let committedTolCh2Raw = '';
let lastAutoScanMode = 'balanced';
let showFrameBounds = true;
let showCluePins = true;
let showRefPins = true;
let showMarkPins = true;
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
const SAMPLE_PAGE_SIZE = 64;
let inspectedNeighborhood = { frameIndex: 0, startSampleIndex: 0, count: SAMPLE_PAGE_SIZE, pageIndex: 0, peakSampleNumber: null };
let cachedSampleFrame1Csv = null;
let activeTab = 'review'; // 'review' | 'findings' | 'info'
let plotDirty = false;
let activeBandList = []; // Synced with shapes drawn on plot for click hit-testing
let strokeClusterFilterIds = null; // Optional Set of finding ids when filtering by stroke cluster
let activeSpatialGroupId = null;
let reportItems = [];
let findingAnnotations = new Map();
let pendingMarkTarget = null;
let appLang = 'tr';
let expandedDetailIds = new Set();
let savedRefProfiles = [];
let selectedRefProfileId = '';
let activeRefCategory = REFERENCE_KINDS.ANALOG; // 'analog' | 'pulse'
let openRefAccordionIds = new Set(['g_0_300']);
let renamingRefId = null;
let pendingRecImportQueue = [];
let renderPendingRecImportCard = () => {};
let desktopRefStorePath = '';
let brandConfig = { ...DEFAULT_BRAND_CONFIG };
let desktopBrandStoreReady = false;
let desktopRefStoreReady = false;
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

function parseOptionalPositiveNum(raw) {
  const normalized = String(raw || '').trim().replace(',', '.');
  if (!normalized) return null;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function setInlineBtnLabels(btn, mainTxt, hoverTxt) {
  const m = btn.querySelector('.set-main');
  const h = btn.querySelector('.set-hover');
  if (m && h) {
    m.textContent = mainTxt;
    h.textContent = hoverTxt;
  } else {
    btn.textContent = mainTxt;
  }
}

function syncSingleInputSetUi(inp, btn, committedRaw, committedTitleKey, setTitleKey) {
  if (!inp || !btn) return;
  const cur = inp.value.trim();
  const hasCommit = Boolean(committedRaw);
  const isDirty = cur !== committedRaw;
  btn.hidden = false;
  if (isDirty) {
    btn.dataset.state = 'dirty';
    setInlineBtnLabels(btn, 'Set', 'Set');
    btn.title = t()[setTitleKey] || 'Uygula (Enter)';
    inp.classList.remove('is-committed');
    inp.classList.add('is-dirty');
  } else if (hasCommit) {
    btn.dataset.state = 'committed';
    setInlineBtnLabels(btn, '✓', '✕');
    btn.title = t().inputClearTitle || t()[committedTitleKey] || 'Temizle / sıfırla';
    inp.classList.remove('is-dirty');
    inp.classList.add('is-committed');
  } else {
    btn.dataset.state = 'empty';
    setInlineBtnLabels(btn, '↵', '↵');
    btn.title = t().inputEmptyTitle || 'Değer yazıp Set veya Enter ile uygulayın';
    inp.classList.remove('is-dirty', 'is-committed');
  }
}

function syncProdConfirmButtons() {
  syncSingleInputSetUi($('prodStrokeMm'), $('confirmStrokeBtn'), committedStrokeRaw, 'strokeCommittedTitle', 'strokeSetBtnTitle');
  syncSingleInputSetUi($('prodTolCh1Mv'), $('confirmTolCh1Btn'), committedTolCh1Raw, 'tolCommittedTitle', 'tolSetBtnTitle');
  syncSingleInputSetUi($('prodTolCh2Mv'), $('confirmTolCh2Btn'), committedTolCh2Raw, 'tolCommittedTitle', 'tolSetBtnTitle');
  const sel = $('scanModeSelect');
  const box = $('scanModeBox');
  const ctrlWrap = sel ? sel.closest('.scan-mode-ctrl') : null;
  if (sel) {
    const hasAnyTol =
      parseOptionalPositiveNum(committedTolCh1Raw) !== null ||
      parseOptionalPositiveNum(committedTolCh2Raw) !== null;
    sel.disabled = false;
    sel.classList.toggle('tol-overridden', hasAnyTol);
    if (box) box.classList.toggle('is-manual', hasAnyTol);
    if (hasAnyTol) {
      sel.selectedIndex = -1;
    } else {
      sel.value = lastAutoScanMode;
    }
    const tip = hasAnyTol ? t().scanModeTolActiveTitle : t().scanModeAutoTitle;
    sel.title = tip;
    if (ctrlWrap) ctrlWrap.title = tip;
  }
}

function computePlotTargetHeight() {
  const wrap = $('plotWrap');
  if (wrap && wrap.clientHeight > 140) {
    return Math.max(180, wrap.clientHeight - 8);
  }
  return Math.max(180, window.innerHeight - 170);
}

let resizeFrame = 0;
function resizeScope() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    const p = $('plot');
    const wrap = $('plotWrap');
    if (!p || !p._fullLayout || activeTab !== 'review') return;
    const targetH = computePlotTargetHeight();
    const targetW = wrap ? wrap.clientWidth : 0;
    const curH = p._fullLayout.height || 0;
    const curW = p._fullLayout.width || 0;
    if (Math.abs(curH - targetH) <= 2 && (!targetW || Math.abs(curW - targetW) <= 2)) {
      return;
    }
    const rel = {
      height: targetH,
      autosize: true,
      'xaxis.range': view,
      'yaxis.range': yrange
    };
    if (y2range) {
      rel['yaxis2.range'] = y2range;
      rel['yaxis2.autorange'] = false;
    }
    void runWithPlotLock(() =>
      Plotly.relayout(p, rel).then(() => Plotly.Plots.resize(p))
    ).catch(console.warn);
  });
}

function syncSelectOptions(selectId, map) {
  const el = $(selectId);
  if (!el || !map) return;
  const curIdx = el.selectedIndex;
  const cur = el.value;
  for (const opt of el.options) {
    if (Object.prototype.hasOwnProperty.call(map, opt.value)) {
      opt.textContent = map[opt.value];
    }
  }
  if (curIdx < 0) {
    el.selectedIndex = -1;
  } else {
    el.value = cur;
  }
}

function hasAnyPulseRole() {
  if (!session || !Array.isArray(session.effectiveRoles)) return false;
  return session.effectiveRoles.some(r => normalizeChannelRole(r) === CHANNEL_ROLES.PULSE);
}

function areAllChannelsPulse() {
  if (!session || !Array.isArray(session.effectiveRoles)) return false;
  return session.effectiveRoles.every(r => normalizeChannelRole(r) === CHANNEL_ROLES.PULSE);
}

function isPulseSignalMode() {
  return signalMode === 'pulse';
}

function syncPlotOverlayUiButtons() {
  const tr = t();
  const pulseActive = isPulseSignalMode();
  const allPulse = areAllChannelsPulse();

  const sigBtn = $('signalModeToggleBtn');
  if (sigBtn) {
    if ($('signalModeCurVal')) {
      $('signalModeCurVal').textContent = pulseActive ? tr.signalModePulse : tr.signalModeAnalog;
    }
    if ($('signalModeNextVal')) {
      $('signalModeNextVal').textContent = pulseActive ? tr.signalModeToAnalogHint : tr.signalModeToPulseHint;
    }
    sigBtn.title = pulseActive ? tr.signalModeToAnalogTitle : tr.signalModeToPulseTitle;
    sigBtn.classList.toggle('is-pulse-active', pulseActive);
    sigBtn.setAttribute('aria-pressed', String(pulseActive));
  }

  const modeBtn = $('lowerModeToggleBtn');
  if (modeBtn) {
    if (allPulse) {
      if ($('lowerModeCurVal')) $('lowerModeCurVal').textContent = tr.lowerModePlateauBtn;
      if ($('lowerModeNextVal')) $('lowerModeNextVal').textContent = '';
      modeBtn.title = tr.lowerModePlateauTitle;
      modeBtn.disabled = true;
      modeBtn.classList.add('is-locked');
      modeBtn.classList.remove('just-toggled');
      modeBtn.setAttribute('aria-pressed', 'false');
    } else {
      const isOut = lowerMode === 'outlier';
      if ($('lowerModeCurVal')) {
        $('lowerModeCurVal').textContent = isOut ? tr.lowerModeOutBtn : tr.lowerModeVarBtn;
      }
      if ($('lowerModeNextVal')) {
        $('lowerModeNextVal').textContent = isOut ? tr.lowerModeToVarHint : tr.lowerModeToOutHint;
      }
      modeBtn.title = isOut ? tr.lowerModeToVarTitle : tr.lowerModeToOutTitle;
      modeBtn.disabled = false;
      modeBtn.classList.remove('is-locked');
      modeBtn.setAttribute('aria-pressed', String(isOut));
    }
  }

  const mh = $('mouseHint');
  if (mh) {
    mh.textContent = pulseActive ? tr.mouseHintPulse : tr.mouseHint;
    mh.title = pulseActive ? tr.mouseHintPulse : tr.mouseHintTitle;
  }
  if ($('toggleCluePinsBtn')) {
    $('toggleCluePinsBtn').classList.toggle('active-mode', showCluePins);
    $('toggleCluePinsBtn').setAttribute('aria-pressed', String(showCluePins));
  }
  if ($('toggleRefPinsBtn')) {
    $('toggleRefPinsBtn').classList.toggle('active-mode', showRefPins);
    $('toggleRefPinsBtn').setAttribute('aria-pressed', String(showRefPins));
  }
  if ($('toggleMarkPinsBtn')) {
    $('toggleMarkPinsBtn').classList.toggle('active-mode', showMarkPins);
    $('toggleMarkPinsBtn').setAttribute('aria-pressed', String(showMarkPins));
  }
  if ($('toggleBoundsBtn')) {
    $('toggleBoundsBtn').classList.toggle('active-mode', showFrameBounds);
    $('toggleBoundsBtn').setAttribute('aria-pressed', String(showFrameBounds));
  }
}

const FLAG_SVGS = Object.freeze({
  tr: '<svg viewBox="0 0 18 12" width="16" height="11"><rect width="18" height="12" rx="1.5" fill="#e30a17"/><circle cx="7.4" cy="6" r="3" fill="#fff"/><circle cx="8.2" cy="6" r="2.4" fill="#e30a17"/><polygon points="10.8,6 12.9,5.3 12.1,6 12.9,6.7" fill="#fff"/></svg>',
  en: '<svg viewBox="0 0 18 12" width="16" height="11"><rect width="18" height="12" rx="1.5" fill="#012169"/><path d="M0 0 L18 12 M18 0 L0 12" stroke="#fff" stroke-width="2.2"/><path d="M0 0 L18 12 M18 0 L0 12" stroke="#c8102e" stroke-width="1"/><path d="M9 0 V12 M0 6 H18" stroke="#fff" stroke-width="3.2"/><path d="M9 0 V12 M0 6 H18" stroke="#c8102e" stroke-width="1.8"/></svg>'
});

function syncFullscreenButtonVisual(isFs) {
  const tr = t();
  const fsBtn = $('fullscreen');
  if (!fsBtn) return;
  fsBtn.setAttribute('aria-pressed', String(isFs));
  fsBtn.title = isFs ? tr.fullscreenOn : tr.fullscreenOff;
  fsBtn.setAttribute('aria-label', isFs ? tr.fullscreenOn : tr.fullscreenOff);
  const svg = $('fullscreenSvg');
  if (svg) {
    svg.innerHTML = isFs
      ? '<polyline points="5 2 5 5 2 5"></polyline><polyline points="14 5 11 5 11 2"></polyline><polyline points="11 14 11 11 14 11"></polyline><polyline points="2 11 5 11 5 14"></polyline>'
      : '<polyline points="2 6 2 2 6 2"></polyline><polyline points="10 2 14 2 14 6"></polyline><polyline points="14 10 14 14 10 14"></polyline><polyline points="6 14 2 14 2 10"></polyline>';
  }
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

  // Numeric/text placeholders
  if ($('prodStrokeMm')) $('prodStrokeMm').placeholder = 'mm';
  if ($('prodTolCh1Mv')) $('prodTolCh1Mv').placeholder = 'mV';
  if ($('prodTolCh2Mv')) $('prodTolCh2Mv').placeholder = 'mV';
  if ($('refProfileNameInput')) $('refProfileNameInput').placeholder = l === 'en' ? 'e.g., LIN-100 Healthy' : 'Örn: LIN-100 Sağlam';
  if ($('refProfileStrokeInput')) $('refProfileStrokeInput').placeholder = l === 'en' ? 'mm (Required)' : 'mm (Zorunlu)';
  if ($('closeSettingsTopBtn')) $('closeSettingsTopBtn').title = l === 'en' ? 'Close settings (ESC)' : 'Ayarları kapat (ESC)';
  if ($('closeReportTopBtn')) $('closeReportTopBtn').title = l === 'en' ? 'Close (ESC)' : 'Kapat (ESC)';
  if ($('closePhotoCropTopBtn')) $('closePhotoCropTopBtn').title = l === 'en' ? 'Close (ESC)' : 'Kapat (ESC)';

  if ($('markNoteInput')) {
    const noteVal = $('markNoteInput').value;
    if (noteVal === UI_I18N.tr.markNoteDefault || noteVal === UI_I18N.en.markNoteDefault) {
      $('markNoteInput').value = tr.markNoteDefault;
    }
  }

  // Select options
  if (tr.options) {
    syncSelectOptions('candFilterSource', tr.options.candFilterSource);
    syncSelectOptions('candFilterTier', tr.options.candFilterTier);
    syncSelectOptions('candFilterCh', tr.options.candFilterCh);
    syncSelectOptions('candFilterCat', tr.options.candFilterCat);
    syncSelectOptions('roleCh1', tr.options.roleCh);
    syncSelectOptions('roleCh2', tr.options.roleCh);
    syncSelectOptions('scanModeSelect', tr.options.scanModeSelect);
    syncSelectOptions('markVerdict', tr.options.markVerdict);
    syncSelectOptions('candCardVerdictSelect', tr.options.markVerdict);
    syncSelectOptions('reportAssessmentSelect', tr.options.reportAssessmentSelect);
    syncSelectOptions('photoCropQualitySelect', tr.options.photoCropQuality);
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
  if ($('activeLangFlag')) $('activeLangFlag').innerHTML = FLAG_SVGS[l] || FLAG_SVGS.tr;

  const ss = $('scopeShell');
  const isFs = Boolean(document.fullscreenElement === ss || (ss && ss.classList.contains('scope-expanded')));
  syncFullscreenButtonVisual(isFs);
  syncPlotOverlayUiButtons();

  if (!$('hoverReadout').dataset.hasData) {
    $('hoverReadout').textContent = tr.hoverDefault;
  }
  applyBrandToUi();
}

function normalizeLocalBrandConfig(raw) {
  const b = raw && typeof raw === 'object' ? raw : {};
  const hex = typeof b.headerColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.headerColor.trim())
    ? b.headerColor.trim()
    : DEFAULT_BRAND_CONFIG.headerColor;
  const h = Number(b.logoHeightPx);
  return {
    companyName: typeof b.companyName === 'string' ? b.companyName.trim().slice(0, 80) : '',
    logoDataUrl: typeof b.logoDataUrl === 'string' && b.logoDataUrl.startsWith('data:image/') ? b.logoDataUrl : '',
    logoHeightPx: Number.isFinite(h) ? Math.max(20, Math.min(36, Math.round(h))) : DEFAULT_BRAND_CONFIG.logoHeightPx,
    showNameWithLogo: Boolean(b.showNameWithLogo),
    logoLightBg: Boolean(b.logoLightBg),
    headerColor: hex
  };
}

function applyBrandToUi() {
  const cfg = brandConfig;
  const theme = computeHeaderTheme(cfg.headerColor);
  const rootStyle = document.documentElement.style;
  document.documentElement.dataset.headerTheme = theme.mode;
  rootStyle.setProperty('--header-bg', theme.bg);
  rootStyle.setProperty('--header-text', theme.text);
  rootStyle.setProperty('--header-muted', theme.muted);
  rootStyle.setProperty('--header-border', theme.border);
  rootStyle.setProperty('--header-surface', theme.surface);
  rootStyle.setProperty('--header-surface-hover', theme.surfaceHover);
  rootStyle.setProperty('--header-ctrl-border', theme.ctrlBorder);
  rootStyle.setProperty('--header-ctrl-text', theme.ctrlText);
  rootStyle.setProperty('--header-tabs-bg', theme.tabsBg);
  rootStyle.setProperty('--header-tabs-border', theme.tabsBorder);
  rootStyle.setProperty('--header-tab-text', theme.tabText);
  rootStyle.setProperty('--header-tab-hover-bg', theme.tabHoverBg);
  rootStyle.setProperty('--header-tab-hover-text', theme.tabHoverText);
  rootStyle.setProperty('--header-logo-outline', theme.logoOutlineFilter);
  rootStyle.setProperty('--header-logo-backing', theme.logoBackingBg);
  rootStyle.setProperty('--header-logo-backing-border', theme.logoBackingBorder);

  const hasLogo = Boolean(cfg.logoDataUrl);
  const showCompany = Boolean(cfg.companyName && (!hasLogo || cfg.showNameWithLogo));

  const applyLogoPair = (wrapEl, imgEl, compEl, sepEl, titleEl) => {
    if (wrapEl && imgEl) {
      if (hasLogo) {
        wrapEl.style.display = 'inline-flex';
        wrapEl.classList.toggle('has-light-bg', Boolean(cfg.logoLightBg));
        imgEl.src = cfg.logoDataUrl;
        imgEl.alt = cfg.companyName || 'Logo';
        imgEl.style.height = `${cfg.logoHeightPx}px`;
      } else {
        wrapEl.style.display = 'none';
        wrapEl.classList.remove('has-light-bg');
        imgEl.removeAttribute('src');
      }
    }
    if (compEl) {
      compEl.textContent = showCompany ? cfg.companyName : '';
      compEl.style.display = showCompany ? 'inline' : 'none';
    }
    if (sepEl) {
      sepEl.style.display = showCompany ? 'inline' : 'none';
    }
    if (titleEl) {
      titleEl.textContent = 'Waveform Analyzer';
    }
  };

  applyLogoPair($('brandLogoWrap'), $('brandLogo'), $('brandCompanyText'), $('brandSep'), $('brandTitleText'));
  applyLogoPair($('brandPreviewLogoWrap'), $('brandPreviewLogo'), $('brandPreviewCompany'), $('brandPreviewSep'), $('brandPreviewTitle'));

  if ($('brandHeaderPreview')) {
    $('brandHeaderPreview').style.background = theme.bg;
    $('brandHeaderPreview').style.color = theme.text;
    $('brandHeaderPreview').style.borderColor = theme.border;
  }
  if ($('brandThemeModeBadge')) {
    const tr = t();
    $('brandThemeModeBadge').textContent = theme.isLight ? tr.brandThemeLightBadge : tr.brandThemeDarkBadge;
    $('brandThemeModeBadge').className = theme.isLight ? 'badge badge-status' : 'badge badge-muted';
  }
  if ($('brandCompanyNameInput') && document.activeElement !== $('brandCompanyNameInput')) {
    $('brandCompanyNameInput').value = cfg.companyName;
  }
  if ($('brandHeaderColorPreviewDot')) {
    $('brandHeaderColorPreviewDot').style.background = theme.bg;
  }
  if ($('brandHeaderColorInput') && document.activeElement !== $('brandHeaderColorInput')) {
    $('brandHeaderColorInput').value = theme.bg.toUpperCase();
  }
  if (typeof syncBrandColorPickerVisuals === 'function') {
    syncBrandColorPickerVisuals(theme.bg);
  }
  if ($('brandLogoHeightInput')) $('brandLogoHeightInput').value = String(cfg.logoHeightPx);
  if ($('brandLogoHeightVal')) $('brandLogoHeightVal').textContent = `${cfg.logoHeightPx} px`;
  if ($('brandShowNameWithLogo')) $('brandShowNameWithLogo').checked = Boolean(cfg.showNameWithLogo);
  if ($('brandLogoLightBg')) $('brandLogoLightBg').checked = Boolean(cfg.logoLightBg);
  if ($('brandLogoClearBtn')) $('brandLogoClearBtn').style.display = hasLogo ? '' : 'none';
  for (const sw of document.querySelectorAll('#brandColorSwatches .color-swatch')) {
    sw.classList.toggle('active', String(sw.dataset.color || '').toLowerCase() === theme.bg.toLowerCase());
  }
}

let syncBrandColorPickerVisuals = null;

function loadStoredSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...FACTORY_DEFAULTS, brand: { ...DEFAULT_BRAND_CONFIG } };
    const parsed = JSON.parse(raw);
    return {
      ...FACTORY_DEFAULTS,
      ...parsed,
      brand: normalizeLocalBrandConfig(parsed.brand)
    };
  } catch (_) {
    return { ...FACTORY_DEFAULTS, brand: { ...DEFAULT_BRAND_CONFIG } };
  }
}

function resolveActiveReferenceProfile() {
  if (!selectedRefProfileId) return null;
  if (selectedRefProfileId.startsWith('avg_')) {
    const gid = selectedRefProfileId.slice(4);
    if (gid === PULSE_REF_GROUP_ID) {
      const list = savedRefProfiles.filter(p => getReferenceProfileKind(p) === REFERENCE_KINDS.PULSE);
      return buildGroupAverageProfile(PULSE_REF_GROUP_ID, list, appLang);
    }
    const list = savedRefProfiles.filter(
      p => getReferenceProfileKind(p) === REFERENCE_KINDS.ANALOG && (p.strokeGroupId || getStrokeGroupId(p.strokeMm)) === gid
    );
    return buildGroupAverageProfile(gid, list, appLang);
  }
  return savedRefProfiles.find(p => p.id === selectedRefProfileId) || null;
}

function syncRefStoreToDesktopHost() {
  if (!desktopRefStoreReady) return;
  if (window.chrome && window.chrome.webview) {
    try {
      window.chrome.webview.postMessage({
        type: 'ref-store-save',
        selectedRefProfileId,
        profiles: savedRefProfiles
      });
    } catch (_) {}
  }
}

function syncBrandStoreToDesktopHost() {
  if (!desktopBrandStoreReady) return;
  if (window.chrome && window.chrome.webview) {
    try {
      window.chrome.webview.postMessage({
        type: 'brand-store-save',
        brand: brandConfig
      });
    } catch (_) {}
  }
}

function persistSettings() {
  try {
    const payload = {
      lang: appLang,
      lowerMode,
      bounds: showFrameBounds,
      showCluePins,
      showRefPins,
      showMarkPins,
      scanMode: lastAutoScanMode,
      prodStrokeMm: parseOptionalPositiveNum(committedStrokeRaw),
      prodTolCh1Mv: parseOptionalPositiveNum(committedTolCh1Raw),
      prodTolCh2Mv: parseOptionalPositiveNum(committedTolCh2Raw),
      selectedRefProfileId: selectedRefProfileId || '',
      referenceProfiles: savedRefProfiles,
      brand: brandConfig
    };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {
    // Ignore storage quota / sandbox restrictions cleanly
  }
  syncRefStoreToDesktopHost();
  syncBrandStoreToDesktopHost();
}

function applySettingsToDom(cfg) {
  appLang = normalizeLang(cfg.lang);
  lowerMode = cfg.lowerMode === 'outlier' ? 'outlier' : 'variation';
  showFrameBounds = cfg.bounds !== false;
  showCluePins = cfg.showCluePins !== false;
  showRefPins = cfg.showRefPins !== false;
  showMarkPins = cfg.showMarkPins !== false;
  lastAutoScanMode = cfg.scanMode && cfg.scanMode !== 'manual' ? cfg.scanMode : 'balanced';
  $('scanModeSelect').value = lastAutoScanMode;
  $('prodStrokeMm').value = cfg.prodStrokeMm ? String(cfg.prodStrokeMm) : '';
  const initTol1 = cfg.prodTolCh1Mv !== undefined ? cfg.prodTolCh1Mv : cfg.prodTolMv;
  const initTol2 = cfg.prodTolCh2Mv !== undefined ? cfg.prodTolCh2Mv : cfg.prodTolMv;
  if ($('prodTolCh1Mv')) $('prodTolCh1Mv').value = initTol1 ? String(initTol1) : '';
  if ($('prodTolCh2Mv')) $('prodTolCh2Mv').value = initTol2 ? String(initTol2) : '';
  committedStrokeRaw = $('prodStrokeMm').value.trim();
  committedTolCh1Raw = $('prodTolCh1Mv') ? $('prodTolCh1Mv').value.trim() : '';
  committedTolCh2Raw = $('prodTolCh2Mv') ? $('prodTolCh2Mv').value.trim() : '';
  syncProdConfirmButtons();
  const incoming = Array.isArray(cfg.referenceProfiles) ? cfg.referenceProfiles : savedRefProfiles;
  savedRefProfiles = incoming.map(normalizeStoredReferenceProfile).filter(Boolean);
  selectedRefProfileId = cfg.selectedRefProfileId || '';
  if (selectedRefProfileId && !resolveActiveReferenceProfile()) {
    selectedRefProfileId = '';
  }
  brandConfig = normalizeLocalBrandConfig(cfg.brand);
  applyBrandToUi();
  applyStaticUiTranslations(appLang);
  syncPlotOverlayUiButtons();
  updateStrokeGroupPreview();
  renderRefProfileLibrary();
}

function formatRefDateLabel(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(localeTag(), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function setRefFeedback(message = '', tone = '') {
  const el = $('refProfileFeedback');
  if (!el) return;
  el.className = 'ref-feedback' + (tone ? ` is-${tone}` : '');
  el.textContent = message || '';
}

function updateStrokeGroupPreview(
  inpEl = $('refProfileStrokeInput'),
  badgeEl = $('refStrokeGroupPreview')
) {
  const inp = inpEl && typeof inpEl.value === 'string' ? inpEl : $('refProfileStrokeInput');
  const badge = badgeEl && badgeEl.nodeType === 1 ? badgeEl : $('refStrokeGroupPreview');
  if (!badge || !inp) return;
  const isMainForm = inp === $('refProfileStrokeInput');
  if (isMainForm && activeRefCategory === REFERENCE_KINDS.PULSE) {
    badge.className = 'badge badge-status ref-group-preview';
    badge.textContent =
      appLang === 'en' ? 'Category: Square Wave / Encoder (No stroke)' : 'Kategori: Kare Dalga / Enkoder (Strok gerekmez)';
    return;
  }
  const n = parseOptionalPositiveNum(inp.value);
  const meta = n !== null ? getStrokeGroupMeta(n, appLang) : null;
  if (!meta) {
    badge.className = 'badge badge-muted ref-group-preview';
    badge.textContent = appLang === 'en' ? 'Group: Stroke required' : 'Grup: Strok zorunlu';
    return;
  }
  badge.className = 'badge badge-status ref-group-preview';
  badge.textContent = `${appLang === 'en' ? 'Group' : 'Grup'}: ${meta.label}`;
}

function updateRefActiveSessionBar() {
  const bar = $('refActiveSessionBar');
  if (!bar) return;
  const isEn = appLang === 'en';
  if (session && session.recording) {
    const fc = session.recording.frames ? session.recording.frames.length : 0;
    bar.className = 'ref-session-status has-session';
    bar.textContent = isEn
      ? `✓ Active Recording: ${session.recording.name} (${fc} ${fc === 1 ? 'frame' : 'frames'})`
      : `✓ Aktif Kayıt: ${session.recording.name} (${fc} kare)`;
  } else {
    bar.className = 'ref-session-status no-session';
    bar.textContent = isEn
      ? '⚠ No recording loaded — to use "Save Active Recording", open a .REC/.CSV via Open File first, or click "Import" below to load one directly.'
      : '⚠ Aktif kayıt yüklü değil — "Aktif Kaydı Kaydet" için önce Dosya Aç ile .REC/.CSV açın veya alttaki "İçe Aktar" tuşunu kullanın.';
  }
}

function downloadSingleReferenceProfile(prof) {
  if (!prof) return;
  const slug = (prof.name || 'wf_reference')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'wf_reference';
  const blob = new Blob([exportReferenceProfileJson(prof)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `${slug}.wfref.json`);
}

function renderRefProfileLibrary() {
  const isEn = appLang === 'en';
  updateRefActiveSessionBar();
  const analogProfiles = savedRefProfiles.filter(p => getReferenceProfileKind(p) === REFERENCE_KINDS.ANALOG);
  const pulseProfiles = savedRefProfiles.filter(p => getReferenceProfileKind(p) === REFERENCE_KINDS.PULSE);
  const isPulseTab = activeRefCategory === REFERENCE_KINDS.PULSE;

  if ($('refKindAnalogBtn')) {
    $('refKindAnalogBtn').classList.toggle('active', !isPulseTab);
    $('refKindAnalogBtn').setAttribute('aria-selected', String(!isPulseTab));
  }
  if ($('refKindPulseBtn')) {
    $('refKindPulseBtn').classList.toggle('active', isPulseTab);
    $('refKindPulseBtn').classList.add('is-pulse');
    $('refKindPulseBtn').setAttribute('aria-selected', String(isPulseTab));
  }
  if ($('refKindAnalogCount')) $('refKindAnalogCount').textContent = String(analogProfiles.length);
  if ($('refKindPulseCount')) $('refKindPulseCount').textContent = String(pulseProfiles.length);

  if ($('refProfileStrokeWrap')) {
    $('refProfileStrokeWrap').style.display = isPulseTab ? 'none' : '';
  }
  if ($('refProfileNameInput')) {
    $('refProfileNameInput').placeholder = isPulseTab
      ? isEn
        ? 'e.g., 24V A/B Encoder Healthy'
        : 'Örn: 24V A/B Enkoder Sağlam'
      : isEn
        ? 'e.g., LIN-100 Healthy'
        : 'Örn: LIN-100 Sağlam';
  }
  updateStrokeGroupPreview();
  if (pendingRecImportQueue.length > 0 && pendingRecImportQueue[0].profileKind === REFERENCE_KINDS.ANALOG) {
    updateStrokeGroupPreview($('refPendingStrokeInput'), $('refPendingGroupPreview'));
  }

  const activeProf = resolveActiveReferenceProfile();
  if (selectedRefProfileId && !activeProf) selectedRefProfileId = '';

  const applySelection = async nextId => {
    selectedRefProfileId = nextId === selectedRefProfileId ? '' : nextId;
    renamingRefId = null;
    renderRefProfileLibrary();
    if (session) {
      session.setReferenceProfile(resolveActiveReferenceProfile());
      updateMetadataAndHeader();
      renderFindingsTab();
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  };

  const activeBar = $('refActiveBar');
  if (activeBar) {
    activeBar.replaceChildren();
    activeBar.className = 'ref-active-bar' + (activeProf ? ' has-active' : '');
    const lbl = document.createElement('span');
    if (activeProf) {
      const actKind = getReferenceProfileKind(activeProf);
      let kindDesc = '';
      if (actKind === REFERENCE_KINDS.PULSE) {
        const vCls = activeProf.pulseStats ? formatPulseVoltageClass(activeProf.pulseStats.amplitudeV) : '';
        kindDesc = isEn
          ? ` · Square Wave / Encoder${vCls && vCls !== '—' ? ` · ${vCls}` : ''}`
          : ` · Kare Dalga / Enkoder${vCls && vCls !== '—' ? ` · ${vCls}` : ''}`;
      } else {
        const grp = getStrokeGroupMeta(activeProf.strokeGroupId || activeProf.strokeMm, appLang);
        kindDesc = `${activeProf.strokeMm ? ` · ${activeProf.strokeMm} mm` : ''}${grp ? ` · ${grp.label}` : ''}`;
      }
      lbl.textContent = isEn
        ? `✓ Active Reference (Layer B): ${activeProf.name}${kindDesc}`
        : `✓ Aktif Referans (Katman B): ${activeProf.name}${kindDesc}`;
      const clrBtn = document.createElement('button');
      clrBtn.id = 'clearActiveRefBtn';
      clrBtn.type = 'button';
      clrBtn.className = 'sm';
      clrBtn.textContent = isEn ? '✕ Clear Selection' : '✕ Seçimi Kaldır';
      clrBtn.onclick = () => void applySelection('');
      activeBar.append(lbl, clrBtn);
    } else {
      lbl.className = 'hint';
      lbl.style.margin = '0';
      lbl.textContent = isEn
        ? 'No healthy reference active — select a saved record or group average below to enable purple Layer B deviation checks.'
        : 'Aktif sağlam referans seçili değil — mor referans sapması taraması (Katman B) için aşağıdan bir kayıt veya grup ortalaması seçin.';
      activeBar.append(lbl);
    }
  }

  if ($('exportAllRefProfilesBtn')) {
    $('exportAllRefProfilesBtn').disabled = savedRefProfiles.length === 0;
  }

  const footer = $('refStorageFooter');
  if (footer) {
    footer.textContent = desktopRefStorePath
      ? `${isEn ? 'Persistent Desktop JSON Archive' : 'Kalıcı Yerel JSON Deposu'}: ${desktopRefStorePath} (${analogProfiles.length} ${isEn ? 'analog' : 'analog'} · ${pulseProfiles.length} ${isEn ? 'encoder' : 'enkoder'})`
      : `${isEn ? 'Browser Local Storage' : 'Tarayıcı Yerel Depolama'}: ${savedRefProfiles.length} ${isEn ? 'saved records' : 'kayıt'} (${analogProfiles.length} ${isEn ? 'analog' : 'analog'} · ${pulseProfiles.length} ${isEn ? 'encoder' : 'enkoder'})`;
  }

  const container = $('refAccordionsContainer');
  if (!container) return;
  container.replaceChildren();

  const buildProfileRow = prof => {
    const isAct = selectedRefProfileId === prof.id;
    const isPulseProf = getReferenceProfileKind(prof) === REFERENCE_KINDS.PULSE;
    const row = document.createElement('div');
    row.className = 'ref-item-row' + (isAct ? ' is-active' : '');
    row.dataset.refId = prof.id;

    const info = document.createElement('div');
    info.className = 'ref-item-info';
    if (renamingRefId !== prof.id) {
      info.title = isEn ? 'Click to activate/deactivate this reference' : 'Bu referansı seçmek/kaldırmak için tıklayın';
      info.onclick = () => void applySelection(prof.id);
    }

    const topLine = document.createElement('div');
    topLine.className = 'ref-item-top';
    const dot = document.createElement('span');
    dot.textContent = isAct ? '●' : '○';
    dot.style.color = isAct ? '#6d28d9' : '#64748b';
    topLine.append(dot);

    if (renamingRefId === prof.id) {
      const inlineWrap = document.createElement('span');
      inlineWrap.className = 'ref-inline-rename';
      const editInp = document.createElement('input');
      editInp.type = 'text';
      editInp.value = prof.name;
      const commitRename = () => {
        const next = editInp.value.trim();
        if (!next) {
          editInp.focus();
          return;
        }
        prof.name = next;
        renamingRefId = null;
        renderRefProfileLibrary();
        if (session && selectedRefProfileId === prof.id) {
          session.setReferenceProfile(prof);
          updateMetadataAndHeader();
          renderFindingsTab();
          void refreshPlotPreservingViewport();
        }
        persistSettings();
      };
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'sm primary';
      okBtn.textContent = '✓';
      okBtn.onclick = e => { e.stopPropagation(); commitRename(); };
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sm';
      cancelBtn.textContent = '✕';
      cancelBtn.onclick = e => { e.stopPropagation(); renamingRefId = null; renderRefProfileLibrary(); };
      editInp.addEventListener('click', e => e.stopPropagation());
      editInp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        else if (e.key === 'Escape') { e.preventDefault(); renamingRefId = null; renderRefProfileLibrary(); }
      });
      inlineWrap.append(editInp, okBtn, cancelBtn);
      topLine.append(inlineWrap);
      requestAnimationFrame(() => editInp.focus());
    } else {
      const nameStrong = document.createElement('strong');
      nameStrong.textContent = prof.name;
      topLine.append(nameStrong);
    }

    const kindBadge = document.createElement('span');
    kindBadge.className = isPulseProf ? 'badge badge-status' : 'badge badge-muted';
    kindBadge.textContent = isPulseProf
      ? formatPulseVoltageClass(prof.pulseStats?.amplitudeV)
      : `${prof.strokeMm} mm`;
    const dateSpan = document.createElement('span');
    dateSpan.className = 'hint';
    dateSpan.style.margin = '0';
    dateSpan.style.fontSize = '11px';
    dateSpan.textContent = formatRefDateLabel(prof.createdAt);
    topLine.append(kindBadge, dateSpan);

    const metaLine = document.createElement('div');
    metaLine.className = 'ref-item-meta';
    const srcText = prof.sourceRecordingName ? ` · ${prof.sourceRecordingName}` : '';
    if (isPulseProf && prof.pulseStats) {
      const ps = prof.pulseStats;
      const ampStr =
        Number.isFinite(ps.vLow) && Number.isFinite(ps.vHigh)
          ? `${ps.vLow.toFixed(2)}–${ps.vHigh.toFixed(2)} V`
          : `${(ps.amplitudeV || 0).toFixed(1)} V`;
      const dutyStr = Number.isFinite(ps.medianDutyPct)
        ? (isEn ? `Duty ${ps.medianDutyPct.toFixed(1)}%` : `Duty %${ps.medianDutyPct.toFixed(1)}`)
        : 'Duty —';
      const platP95 = Number.isFinite(ps.plateauP90P95Mv) ? ps.plateauP90P95Mv.toFixed(0) : '0';
      const platMax = Number.isFinite(ps.plateauMaxMv) ? ps.plateauMaxMv.toFixed(0) : '0';
      const quadStr = ps.quadrature && ps.quadrature.isQuadrature ? ' · A/B ~90°' : '';
      metaLine.textContent = isEn
        ? `${ampStr} · ${dutyStr} · Plateau P95 ${platP95} / Max ${platMax} mV${quadStr}${srcText}`
        : `${ampStr} · ${dutyStr} · Plato P95 ${platP95} / Maks ${platMax} mV${quadStr}${srcText}`;
    } else {
      const nMed = prof.noiseStats?.medianP90Mv !== undefined && prof.noiseStats?.medianP90Mv !== null ? prof.noiseStats.medianP90Mv.toFixed(0) : '—';
      const nP95 = prof.noiseStats?.p95P90Mv !== undefined && prof.noiseStats?.p95P90Mv !== null ? prof.noiseStats.p95P90Mv.toFixed(0) : '—';
      const wMed = prof.wiperStats?.medianQuadP90Mv !== undefined && prof.wiperStats?.medianQuadP90Mv !== null ? prof.wiperStats.medianQuadP90Mv.toFixed(0) : '—';
      metaLine.textContent = `Noise med ${nMed} / P95 ${nP95} mV · ${isEn ? 'Wiper med' : 'Cetvel med'} ${wMed} mV${srcText}`;
    }

    info.append(topLine, metaLine);

    const actions = document.createElement('div');
    actions.className = 'ref-item-actions';

    const renBtn = document.createElement('button');
    renBtn.type = 'button';
    renBtn.className = 'sm ref-row-rename-btn';
    renBtn.textContent = isEn ? 'Rename' : 'Adlandır';
    renBtn.title = isEn ? 'Rename reference' : 'Referansı yeniden adlandır';
    renBtn.onclick = e => {
      e.stopPropagation();
      renamingRefId = prof.id;
      renderRefProfileLibrary();
    };

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'sm ref-row-export-btn';
    expBtn.textContent = isEn ? 'Export' : 'Dışa Aktar';
    expBtn.title = isEn ? 'Export JSON' : 'JSON Dışa Aktar';
    expBtn.onclick = e => {
      e.stopPropagation();
      downloadSingleReferenceProfile(prof);
    };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'sm ref-row-delete-btn';
    delBtn.textContent = isEn ? 'Delete' : 'Sil';
    delBtn.title = isEn ? 'Delete reference' : 'Referansı sil';
    delBtn.onclick = async e => {
      e.stopPropagation();
      savedRefProfiles = savedRefProfiles.filter(x => x.id !== prof.id);
      if (renamingRefId === prof.id) renamingRefId = null;
      if (selectedRefProfileId === prof.id) selectedRefProfileId = '';
      renderRefProfileLibrary();
      if (session) {
        session.setReferenceProfile(resolveActiveReferenceProfile());
        updateMetadataAndHeader();
        renderFindingsTab();
        await refreshPlotPreservingViewport();
      }
      persistSettings();
    };

    actions.append(renBtn, expBtn, delBtn);
    row.append(info, actions);
    return row;
  };

  if (isPulseTab) {
    const panel = document.createElement('div');
    panel.className = 'ref-pulse-panel';
    panel.dataset.groupId = PULSE_REF_GROUP_ID;

    const list = pulseProfiles
      .slice()
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    if (list.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'hint';
      emptyDiv.style.padding = '12px';
      emptyDiv.style.margin = '0';
      emptyDiv.textContent = isEn
        ? 'No saved Square Wave / Pulse Encoder references yet. Open a healthy encoder recording (5 V TTL / 24 V HTL) and click "Save Active Recording" or "Import".'
        : 'Henüz kayıtlı Kare Dalga / Enkoder referansı yok. Sağlam bir enkoder kaydı (5 V TTL / 24 V HTL) açıp "Aktif Kaydı Kaydet" veya "İçe Aktar" ile ekleyebilirsiniz.';
      panel.append(emptyDiv);
    } else {
      if (list.length >= 2) {
        const avgProf = buildGroupAverageProfile(PULSE_REF_GROUP_ID, list, appLang);
        if (avgProf && avgProf.pulseStats) {
          const avgRow = document.createElement('div');
          const isAvgAct = selectedRefProfileId === avgProf.id;
          avgRow.className = 'ref-item-row ref-group-avg-row' + (isAvgAct ? ' is-active' : '');
          const avgInfo = document.createElement('div');
          avgInfo.className = 'ref-item-info';
          avgInfo.onclick = () => void applySelection(avgProf.id);

          const topLine = document.createElement('div');
          topLine.className = 'ref-item-top';
          const mark = document.createElement('span');
          mark.textContent = isAvgAct ? '●' : '○';
          mark.style.color = isAvgAct ? '#6d28d9' : '#64748b';
          const nm = document.createElement('strong');
          nm.textContent = `📊 ${avgProf.name}`;
          topLine.append(mark, nm);

          const ps = avgProf.pulseStats;
          const metaLine = document.createElement('div');
          metaLine.className = 'ref-item-meta';
          metaLine.textContent = isEn
            ? `Median baseline across ${list.length} encoder records · ${(ps.amplitudeV || 0).toFixed(1)} V · Duty ${(ps.medianDutyPct || 0).toFixed(1)}% · Plateau P95 ${(ps.plateauP90P95Mv || 0).toFixed(0)} mV`
            : `${list.length} enkoder kaydının ortak medyanı · ${(ps.amplitudeV || 0).toFixed(1)} V · Duty %${(ps.medianDutyPct || 0).toFixed(1)} · Plato P95 ${(ps.plateauP90P95Mv || 0).toFixed(0)} mV`;
          avgInfo.append(topLine, metaLine);

          const avgActBtn = document.createElement('button');
          avgActBtn.type = 'button';
          avgActBtn.className = 'sm' + (isAvgAct ? ' active-mode' : '');
          avgActBtn.textContent = isAvgAct ? (isEn ? 'Active' : 'Aktif') : (isEn ? 'Use Avg' : 'Ortalamayı Kullan');
          avgActBtn.onclick = () => void applySelection(avgProf.id);
          avgRow.append(avgInfo, avgActBtn);
          panel.append(avgRow);
        }
      }
      for (const prof of list) {
        panel.append(buildProfileRow(prof));
      }
    }
    container.append(panel);
    return;
  }

  for (const grp of STROKE_GROUPS) {
    const grpLabel = isEn ? grp.labelEn : grp.labelTr;
    const list = analogProfiles
      .filter(p => (p.strokeGroupId || getStrokeGroupId(p.strokeMm)) === grp.id)
      .slice()
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const details = document.createElement('details');
    details.className = 'ref-accordion';
    details.dataset.groupId = grp.id;
    const hasActiveInGroup = Boolean(
      activeProf &&
        getReferenceProfileKind(activeProf) === REFERENCE_KINDS.ANALOG &&
        (activeProf.strokeGroupId || getStrokeGroupId(activeProf.strokeMm)) === grp.id
    );
    if (openRefAccordionIds.has(grp.id) || hasActiveInGroup) {
      details.open = true;
    }
    details.addEventListener('toggle', () => {
      if (details.open) openRefAccordionIds.add(grp.id);
      else openRefAccordionIds.delete(grp.id);
    });

    const summary = document.createElement('summary');
    summary.className = 'ref-accordion-header';
    const leftSum = document.createElement('span');
    leftSum.className = 'ref-acc-left';
    const arrow = document.createElement('span');
    arrow.className = 'ref-acc-arrow';
    arrow.textContent = '▶';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = grpLabel;
    leftSum.append(arrow, titleSpan);

    const rightSum = document.createElement('span');
    rightSum.className = 'row';
    rightSum.style.gap = '6px';
    if (hasActiveInGroup) {
      const actTag = document.createElement('span');
      actTag.className = 'badge badge-ref';
      actTag.textContent = isEn ? 'Active' : 'Aktif';
      rightSum.append(actTag);
    }
    const cntBadge = document.createElement('span');
    cntBadge.className = list.length > 0 ? 'badge badge-status' : 'badge badge-muted';
    cntBadge.textContent = isEn
      ? `${list.length} ${list.length === 1 ? 'record' : 'records'}`
      : `${list.length} kayıt`;
    rightSum.append(cntBadge);
    summary.append(leftSum, rightSum);

    const body = document.createElement('div');
    body.className = 'ref-accordion-body';

    if (list.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'hint';
      emptyDiv.style.padding = '8px 10px';
      emptyDiv.style.margin = '0';
      emptyDiv.textContent = isEn
        ? 'No saved references in this stroke bracket yet.'
        : 'Bu strok aralığında henüz kayıtlı referans yok.';
      body.append(emptyDiv);
    } else {
      if (list.length >= 2) {
        const avgProf = buildGroupAverageProfile(grp.id, list, appLang);
        if (avgProf) {
          const avgRow = document.createElement('div');
          const isAvgAct = selectedRefProfileId === avgProf.id;
          avgRow.className = 'ref-item-row ref-group-avg-row' + (isAvgAct ? ' is-active' : '');
          const avgInfo = document.createElement('div');
          avgInfo.className = 'ref-item-info';
          avgInfo.onclick = () => void applySelection(avgProf.id);

          const topLine = document.createElement('div');
          topLine.className = 'ref-item-top';
          const mark = document.createElement('span');
          mark.textContent = isAvgAct ? '●' : '○';
          mark.style.color = isAvgAct ? '#6d28d9' : '#64748b';
          const nm = document.createElement('strong');
          nm.textContent = `📊 ${avgProf.name}`;
          topLine.append(mark, nm);

          const metaLine = document.createElement('div');
          metaLine.className = 'ref-item-meta';
          const nMed = avgProf.noiseStats?.medianP90Mv?.toFixed(0) ?? '—';
          const nP95 = avgProf.noiseStats?.p95P90Mv?.toFixed(0) ?? '—';
          const wMed = avgProf.wiperStats?.medianQuadP90Mv?.toFixed(0) ?? '—';
          metaLine.textContent = isEn
            ? `Median baseline across ${list.length} records · Noise med ${nMed} / P95 ${nP95} mV · Wiper med ${wMed} mV`
            : `${list.length} kaydın ortak medyanı · Noise med ${nMed} / P95 ${nP95} mV · Cetvel med ${wMed} mV`;
          avgInfo.append(topLine, metaLine);

          const avgActBtn = document.createElement('button');
          avgActBtn.type = 'button';
          avgActBtn.className = 'sm' + (isAvgAct ? ' active-mode' : '');
          avgActBtn.textContent = isAvgAct ? (isEn ? 'Active' : 'Aktif') : (isEn ? 'Use Avg' : 'Ortalamayı Kullan');
          avgActBtn.onclick = () => void applySelection(avgProf.id);
          avgRow.append(avgInfo, avgActBtn);
          body.append(avgRow);
        }
      }

      for (const prof of list) {
        body.append(buildProfileRow(prof));
      }
    }

    details.append(summary, body);
    container.append(details);
  }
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

function getAllFindings() {
  return session && session.candidateScan ? session.candidateScan.findings || [] : [];
}

function getPriorityFindingsForPlotAndNav() {
  const all = getAllFindings();
  const out = [];
  if (showCluePins) {
    const stdAll = all.filter(f => f.sourceKind !== 'reference' && f.sourceKind !== 'manual' && !f.isSustainedSummary);
    const stdPrio = stdAll.filter(f => f.priorityTier === 'high' || f.priorityTier === 'medium');
    const stdPick = (stdPrio.length > 0 ? stdPrio : stdAll.slice(0, 10)).slice(0, 25);
    out.push(...stdPick);
  }
  if (showRefPins) {
    const refAll = all.filter(f => f.sourceKind === 'reference');
    out.push(...refAll);
  }
  if (showMarkPins && marks.length > 0) {
    out.push(...marks);
  }
  out.sort((a, b) => {
    const ax = Number.isFinite(a.peakX) ? a.peakX : (a.startX ?? a.a ?? 0);
    const bx = Number.isFinite(b.peakX) ? b.peakX : (b.startX ?? b.a ?? 0);
    return ax - bx;
  });
  return out;
}

function getUnifiedFilteredItems() {
  const allFindings = getAllFindings();
  const sourceFilter = ($('candFilterSource') && $('candFilterSource').value) || 'all';
  const tierFilter = $('candFilterTier').value;
  if (tierFilter === 'topblocks') return [];

  const chFilter = $('candFilterCh').value;
  const catFilter = $('candFilterCat').value;

  const combined = [...allFindings, ...marks];
  return combined.filter(item => {
    const srcKind = item.sourceKind || 'finding';
    if (sourceFilter !== 'all' && srcKind !== sourceFilter) return false;

    if (srcKind === 'manual') {
      if (catFilter !== 'all') return false;
      if (chFilter === '0' && item.channelIndex !== 0 && item.channel !== 'CH1+CH2') return false;
      if (chFilter === '1' && item.channelIndex !== 1 && item.channel !== 'CH1+CH2') return false;
      if (chFilter === 'both' && item.channel !== 'CH1+CH2') return false;
      return true;
    }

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

function getItemReportKey(item) {
  if (!item) return '';
  return item.sourceKind === 'manual' ? `mark:${item.id}` : `f:${item.id}`;
}

function isItemInReport(item) {
  const key = getItemReportKey(item);
  return Boolean(key && reportItems.some(it => it.key === key));
}

function getItemNoteAndVerdict(item) {
  if (!item) return { verdict: 'İnceleme Adayı', note: '' };
  if (item.sourceKind === 'manual') {
    return { verdict: item.verdict || 'İnceleme Adayı', note: item.note || '' };
  }
  const saved = findingAnnotations.get(item.id);
  return {
    verdict: (saved && saved.verdict) || 'İnceleme Adayı',
    note: (saved && saved.note) || ''
  };
}

function setItemNoteAndVerdict(item, verdict, note, { skipFindingsRender = false } = {}) {
  if (!item) return;
  if (item.sourceKind === 'manual') {
    if (verdict !== undefined && verdict !== null) item.verdict = verdict;
    if (note !== undefined && note !== null) item.note = note;
  } else {
    const prev = findingAnnotations.get(item.id) || { verdict: item.categoryLabel || 'Otomatik', note: '' };
    findingAnnotations.set(item.id, {
      verdict: verdict || prev.verdict || item.categoryLabel || 'Otomatik',
      note: note !== undefined && note !== null ? note : prev.note
    });
  }
  const key = getItemReportKey(item);
  const queued = reportItems.find(it => it.key === key);
  if (queued) {
    const vText = item.sourceKind === 'manual' ? (item.verdict ? `${item.verdict}: ` : '') : '';
    const nText = item.sourceKind === 'manual' ? item.note || '' : (findingAnnotations.get(item.id)?.note || '');
    queued.note = nText ? `${vText}${nText}` : '';
  }
  if (!skipFindingsRender && activeTab === 'findings') {
    renderFindingsTab();
  }
}

function syncItemReportState(item, shouldInclude) {
  if (!session || !item) return;
  const key = getItemReportKey(item);
  const idx = reportItems.findIndex(it => it.key === key);
  const { verdict, note } = getItemNoteAndVerdict(item);
  const noteStr = note ? (item.sourceKind === 'manual' ? `${verdict ? verdict + ': ' : ''}${note}` : note) : item.sourceKind === 'manual' ? verdict : '';
  if (shouldInclude) {
    if (idx === -1) {
      if (item.sourceKind === 'manual') {
        reportItems.push({
          key,
          kind: 'manual',
          channelIndex: Number.isFinite(item.channelIndex) ? item.channelIndex : 0,
          startX: item.a,
          endX: item.b,
          startFrame: Number(item.startFrame) || 1,
          startSample: Number(item.startSample) || 1,
          endFrame: Number(item.endFrame) || Number(item.startFrame) || 1,
          endSample: Number(item.endSample) || Number(item.startSample) || 1,
          title: verdict || (appLang === 'en' ? 'Manual Inspection Mark' : 'Manuel İnceleme İşareti'),
          note: noteStr
        });
      } else {
        addTemporalFindingToReport(item, noteStr);
        return;
      }
    } else {
      reportItems[idx].note = noteStr;
    }
  } else if (idx !== -1) {
    reportItems.splice(idx, 1);
  }
  updateReportQueueButtons();
}

function deleteManualMarkById(markId) {
  const idx = marks.findIndex(m => m.id === markId);
  if (idx === -1) return;
  marks.splice(idx, 1);
  const rIdx = reportItems.findIndex(it => it.key === `mark:${markId}`);
  if (rIdx !== -1) reportItems.splice(rIdx, 1);
  updateReportQueueButtons();
  updateMetadataAndHeader();
  renderFindingsTab();
  if (selectedCandidate && selectedCandidate.id === markId) {
    showCandidateCard(null);
  }
  if (activeTab === 'review') {
    void runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
  } else {
    plotDirty = true;
  }
}

function showCandidateCard(cand) {
  selectedCandidate = cand;
  const card = $('selectedCandidateCard');
  const content = $('selectedCandidateContent');
  if (!cand) {
    card.classList.remove('open');
    resizeScope();
    return;
  }

  const isEn = appLang === 'en';
  const isManual = cand.sourceKind === 'manual';
  const isRef = cand.sourceKind === 'reference';
  const chClass = cand.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
  const devMv = cand.measuredDeviationMv ?? cand.deltaMv ?? 0;

  let badgeCls = 'badge-warn';
  let badgeTxt = cand.priorityLabel || (isEn ? 'Inspection Zone' : 'İnceleme Bölgesi');
  if (isManual) {
    badgeCls = 'badge-mark';
    badgeTxt = cand.isPoint ? (isEn ? 'Manual Point' : 'Manuel Nokta') : (isEn ? 'Manual Mark' : 'Manuel İşaret');
  } else if (isRef) {
    badgeCls = 'badge-ref';
    badgeTxt = isEn ? 'Healthy Ref. Deviation' : 'Referans Sapması';
  } else if (cand.priorityTier === 'high') {
    badgeCls = 'badge-danger';
  }

  const strokeText = cand.positionEst && cand.positionEst.displayText
    ? `${cand.positionEst.displayText} (${cand.positionEst.reliabilityLabel})`
    : cand.strokeRegionSummary || (isEn ? 'Undetermined' : 'Belirlenemedi');

  if (isManual) {
    const spanTxt = cand.isPoint
      ? `${cand.a.toFixed(4)} s (${isEn ? 'Frame' : 'Kare'} ${cand.startFrame || '—'} #${cand.startSample || '—'})`
      : `${cand.a.toFixed(3)}–${cand.b.toFixed(3)} s (${isEn ? 'Frame' : 'Kare'} ${cand.startFrame || '—'}→${cand.endFrame || '—'})`;
    content.innerHTML =
      `<span class="badge ${badgeCls}">${badgeTxt}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Stroke:' : 'Strok:'}</strong> ${strokeText}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Channel:' : 'Kanal:'}</strong> ${cand.channel || 'CH1+CH2'}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Span:' : 'Aralık:'}</strong> ${spanTxt}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Local Span:' : 'Yerel Salınım:'}</strong> ${devMv.toFixed(0)} mV</span>`;
  } else {
    const lsbVal = cand.lsbEquivalent;
    const eqText = formatEquivSuffix(devMv, cand.channelIndex);
    const lsbText =
      lsbVal !== null && Number.isFinite(lsbVal)
        ? `${lsbVal.toFixed(1)} LSB (${cand.stepMv} mV/${isEn ? 'code' : 'kod'})`
        : isEn
          ? 'LSB unknown (CSV)'
          : 'LSB bilinmiyor (CSV)';
    const escCardHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const ratioText =
      cand.isPulseFinding
        ? escCardHtml(cand.suspicionReason || '—')
        : cand.baselineValueMv > 0
          ? `${cand.baselineRatio.toFixed(2)}× ${isEn ? 'baseline' : 'taban'} (${cand.baselineValueMv.toFixed(0)} mV)`
          : '—';
    const posItem = cand.isPulseFinding
      ? ''
      : `<span class="candidate-card-item"><strong>${isEn ? 'Stroke Position:' : 'Strok Konumu:'}</strong> ${strokeText}</span>`;
    const sepLbl = cand.isPulseFinding ? (isEn ? 'Detail:' : 'Detay:') : (isEn ? 'Separation:' : 'Ayrışma:');
    content.innerHTML =
      `<span class="badge ${badgeCls}">${badgeTxt}</span>` +
      posItem +
      `<span class="candidate-card-item"><strong>${isEn ? 'Channel:' : 'Kanal:'}</strong> <span class="${chClass}">${(cand.channels || [cand.channelName]).join('+')}</span> (${getChannelRoleLabelText(cand.channelRole, appLang, 'short')})</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Measured Deviation:' : 'Ölçülen Sapma:'}</strong> ${devMv.toFixed(0)} mV (${lsbText})${eqText}</span>` +
      `<span class="candidate-card-item"><strong>${sepLbl}</strong> ${ratioText}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Type:' : 'Tür:'}</strong> ${cand.categoryLabel}</span>` +
      `<span class="candidate-card-item"><strong>${isEn ? 'Traceability:' : 'Kayıt İzlenebilirliği:'}</strong> ${isEn ? 'Frame' : 'Kare'} ${cand.frameNumber}, #${cand.startSampleNumber}–${cand.endSampleNumber} (${isEn ? 'Peak' : 'Tepe'} #${cand.peakSampleNumber})${cand.otherChannelBehavior ? ` · ${cand.otherChannelBehavior}` : ''}</span>`;
  }

  // Sync unified note, report toggle, and manual-only classification dropdown + delete button on card
  const { verdict, note } = getItemNoteAndVerdict(cand);
  const verdictSel = $('candCardVerdictSelect');
  if (verdictSel) {
    if (isManual) {
      verdictSel.style.display = '';
      if (!Array.from(verdictSel.options).some(o => o.value === verdict)) {
        const opt = document.createElement('option');
        opt.value = verdict;
        opt.textContent = verdict;
        verdictSel.append(opt);
      }
      verdictSel.value = verdict;
    } else {
      verdictSel.style.display = 'none';
    }
  }
  if ($('candCardNoteInput')) {
    $('candCardNoteInput').value = note;
    $('candCardNoteInput').placeholder = t().candCardNotePlaceholder || '';
  }
  if ($('candCardAddReportBtn')) {
    const queued = isItemInReport(cand);
    $('candCardAddReportBtn').textContent = queued ? t().candCardAddReportDone : t().candCardAddReportBtn;
    $('candCardAddReportBtn').classList.toggle('active-mode', queued);
  }
  if ($('candCardDeleteMarkBtn')) {
    $('candCardDeleteMarkBtn').style.display = isManual ? '' : 'none';
  }

  card.classList.add('open');
  resizeScope();
}

function formatWiperPointPositionTag(cursorPt) {
  if (!session || !cursorPt) return '';
  const role0 = normalizeChannelRole(session.effectiveRoles[0]);
  const role1 = normalizeChannelRole(session.effectiveRoles[1]);
  const wiperIdx = role0 === CHANNEL_ROLES.WIPER ? 0 : role1 === CHANNEL_ROLES.WIPER ? 1 : null;
  const refPt =
    cursorPt.channelIndex === wiperIdx
      ? cursorPt
      : wiperIdx !== null
        ? session.inspectPoint(wiperIdx, cursorPt.frameIndex, cursorPt.sampleIndex)
        : null;
  if (!refPt) return '';
  const pos = session.computeWiperPosition(refPt.voltageV, appLang);
  if (!pos || pos.pctStroke === null) return '';
  const pctStr = appLang === 'en' ? `${pos.pctStroke.toFixed(1)}%` : `%${pos.pctStroke.toFixed(1)}`;
  if (pos.estMm !== null) {
    return ` · <strong>${pos.estMm.toFixed(1)} mm</strong> (${pctStr})`;
  }
  return ` · <strong>${pctStr}</strong>`;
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
    `<strong>${label}:</strong> ${c.channelName} ${c.voltageV.toFixed(4)} V${formatWiperPointPositionTag(c)} (${fPref}${c.frameNumber} #${c.sampleNumber})`;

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

  let pulseCountHtml = '';
  if (session && typeof session.countPulsesInRange === 'function') {
    const ps = session.countPulsesInRange(cursorA.nominalTimeSec, cursorB.nominalTimeSec);
    if (ps && ps.activeChannels.length === 2) {
      const gapNote = ps.crossesFrameGap ? (isEn ? ' (in-frame sum)' : ' (kare içi toplam)') : '';
      pulseCountHtml = isEn
        ? ` · <strong>Pulses: CH1 ${ps.counts[0]} / CH2 ${ps.counts[1]}${gapNote}</strong>`
        : ` · <strong>Darbe: CH1 ${ps.counts[0]} / CH2 ${ps.counts[1]}${gapNote}</strong>`;
    } else if (ps && ps.activeChannels.length === 1) {
      const ch = ps.activeChannels[0];
      const gapNote = ps.crossesFrameGap ? (isEn ? ' (in-frame sum)' : ' (kare içi toplam)') : '';
      pulseCountHtml = isEn
        ? ` · <strong>Pulses (CH${ch + 1}): ${ps.counts[ch]}${gapNote}</strong>`
        : ` · <strong>Darbe (CH${ch + 1}): ${ps.counts[ch]}${gapNote}</strong>`;
    }
  }

  el.innerHTML =
    `${fmtSingle('A', cursorA)} → ${fmtSingle('B', cursorB)} | ` +
    `<strong>ΔV: ${dV >= 0 ? '+' : ''}${dV.toFixed(4)} V (${dMv >= 0 ? '+' : ''}${dMv.toFixed(1)} mV${lsbText}${eqSuffix})</strong> · ` +
    `<strong>Δt: ${(dT * 1000).toFixed(2)} ms</strong>${pulseCountHtml}`;
}

function buildTraces() {
  if (!session) return [];
  const out = [];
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
    const yAxisName = 'y';

    out.push({
      type: 'scatter',
      mode: 'lines',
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
    });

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
      line: { color: COLORS[c], width: 1.35, simplify: false },
      connectgaps: false,
      hovertemplate:
        `<b>%{y:.1f}</b> (${lower.lineLabel})<br>` +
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
          `<b>%{y:.1f} mV</b> (${lower.markerLabel})<br>` +
          `${frameWord} %{customdata[0]} · ${ptsWord} %{customdata[1]}–%{customdata[2]}<extra>${roleLegendName}</extra>`
      });
    }
  }

  // Clickable region markers synced on BOTH upper & lower panels (red findings + purple healthy-ref deviations)
  const navItems = getPriorityFindingsForPlotAndNav();
  const plotBands = navItems.filter(item => item.sourceKind !== 'manual');
  activeBandList = plotBands;

  if (plotBands.length > 0 && (showCluePins || showRefPins)) {
    for (let c = 0; c < 2; c++) {
      const chBands = plotBands.filter(item => item.channelIndex === c && Number.isFinite(item.peakX));
      if (!chBands.length) continue;
      const isVis = visibleChannels[c] ? true : 'legendonly';

      const stdBands = showCluePins ? chBands.filter(item => item.sourceKind !== 'reference') : [];
      const refBands = showRefPins ? chBands.filter(item => item.sourceKind === 'reference') : [];

      if (stdBands.length) {
        out.push({
          type: 'scatter',
          mode: 'markers',
          x: stdBands.map(item => item.peakX),
          y: stdBands.map(item => item.peakY),
          yaxis: 'y',
          customdata: stdBands.map(item => ({ isCluePin: true, candidate: item })),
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
          hovertemplate: stdBands.map(
            item =>
              `<b>[${item.channelName} · ${frameWord} ${item.frameNumber} #${item.startSampleNumber}–${item.endSampleNumber}]</b><br>` +
              `${item.categoryLabel}: ${item.measuredDeviationMv.toFixed(0)} mV (${item.priorityLabel})<br>` +
              `<i>${zoomHint}</i><extra>${zoneBadge}</extra>`
          )
        });

        out.push({
          type: 'scatter',
          mode: 'markers',
          x: stdBands.map(item => (item.startX + item.endX) * 0.5),
          y: stdBands.map(item => Math.max(20, item.measuredDeviationMv)),
          yaxis: 'y2',
          customdata: stdBands.map(item => ({ isCluePin: true, candidate: item })),
          name: `CH${c + 1} ${isEn ? 'Lower Zone Marker' : 'Alt Bölge İşareti'}`,
          legendgroup: `ch${c}`,
          showlegend: false,
          visible: isVis,
          marker: { color: '#dc2626', size: 6, symbol: 'diamond-open', opacity: 0.78 },
          hovertemplate: stdBands.map(
            item =>
              `<b>[${item.channelName} · ${frameWord} ${item.frameNumber} #${item.startSampleNumber}–${item.endSampleNumber}]</b><br>` +
              `${item.categoryLabel}: ${item.measuredDeviationMv.toFixed(0)} mV<br>` +
              `<i>${zoomHint}</i><extra>${zoneBadge}</extra>`
          )
        });
      }

      if (refBands.length) {
        const refBadge = isEn ? 'Healthy Ref Deviation' : 'Referans Sapması';
        out.push({
          type: 'scatter',
          mode: 'markers',
          x: refBands.map(item => item.peakX),
          y: refBands.map(item => item.peakY),
          yaxis: 'y',
          customdata: refBands.map(item => ({ isCluePin: true, candidate: item })),
          name: `CH${c + 1} ${refBadge}`,
          legendgroup: `ch${c}`,
          showlegend: false,
          visible: isVis,
          marker: {
            color: '#7c3aed',
            size: 8,
            symbol: 'diamond-open',
            opacity: 0.9,
            line: { width: 1.8, color: '#7c3aed' }
          },
          hovertemplate: refBands.map(
            item =>
              `<b>[${refBadge} · ${item.channelName} · ${frameWord} ${item.frameNumber}]</b><br>` +
              `${item.categoryLabel}: ${item.measuredDeviationMv.toFixed(0)} mV<br>` +
              `<i>${zoomHint}</i><extra>${refBadge}</extra>`
          )
        });

        out.push({
          type: 'scatter',
          mode: 'markers',
          x: refBands.map(item => (item.startX + item.endX) * 0.5),
          y: refBands.map(item => Math.max(20, item.measuredDeviationMv)),
          yaxis: 'y2',
          customdata: refBands.map(item => ({ isCluePin: true, candidate: item })),
          name: `CH${c + 1} ${refBadge} (y2)`,
          legendgroup: `ch${c}`,
          showlegend: false,
          visible: isVis,
          marker: { color: '#7c3aed', size: 6, symbol: 'diamond', opacity: 0.8 },
          hovertemplate: refBands.map(
            item =>
              `<b>[${refBadge} · ${item.channelName} · ${frameWord} ${item.frameNumber}]</b><br>` +
              `${item.measuredDeviationMv.toFixed(0)} mV<br>` +
              `<i>${zoomHint}</i><extra>${refBadge}</extra>`
          )
        });
      }
    }
  }

  // Gold user manual mark pins (toggled independently via showMarkPins)
  const pinMarks = showMarkPins ? marks.filter(m => Number.isFinite(m.peakX) && Number.isFinite(m.peakY)) : [];
  if (pinMarks.length > 0) {
    const manualTag = isEn ? 'Manual Mark' : 'Manuel İşaret';
    out.push({
      type: 'scatter',
      mode: 'markers',
      x: pinMarks.map(m => m.peakX),
      y: pinMarks.map(m => m.peakY),
      yaxis: 'y',
      customdata: pinMarks.map(m => ({ isCluePin: true, isManualMark: true, candidate: m })),
      name: manualTag,
      showlegend: false,
      marker: {
        color: '#eab308',
        size: 10,
        symbol: 'star',
        line: { width: 1.2, color: '#854d0e' }
      },
      hovertemplate: pinMarks.map(
        m =>
          `<b>[${manualTag}]</b> ${m.note || m.verdict || ''}<br>` +
          `${m.isPoint ? m.a.toFixed(4) + ' s' : m.a.toFixed(3) + '–' + m.b.toFixed(3) + ' s'}<extra>${manualTag}</extra>`
      )
    });
  }

  return out;
}

function buildShapes() {
  if (!session) return [];
  const s = [];
  const windows = session.windows;

  if (showFrameBounds) {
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

  // Translucent suspected-region & reference-deviation bands spanning BOTH upper & lower plots
  if ((showCluePins || showRefPins) && activeBandList.length > 0) {
    for (const b of activeBandList) {
      const isRef = b.sourceKind === 'reference';
      if (isRef && !showRefPins) continue;
      if (!isRef && !showCluePins) continue;
      const isSelected = selectedCandidate && selectedCandidate.id === b.id;
      const fill = isRef
        ? isSelected
          ? 'rgba(124,58,237,0.22)'
          : 'rgba(124,58,237,0.12)'
        : isSelected
          ? 'rgba(220,38,38,0.18)'
          : b.priorityTier === 'high'
            ? 'rgba(220,38,38,0.09)'
            : 'rgba(217,119,6,0.08)';
      const lineColor = isRef
        ? isSelected
          ? '#6d28d9'
          : 'rgba(124,58,237,0.65)'
        : isSelected
          ? '#b91c1c'
          : b.priorityTier === 'high'
            ? 'rgba(220,38,38,0.45)'
            : 'rgba(217,119,6,0.38)';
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

  if (showMarkPins) {
    for (const m of marks) {
      const isSel = selectedCandidate && selectedCandidate.id === m.id;
      if (m.isPoint) {
        s.push({
          type: 'line',
          xref: 'x',
          yref: 'paper',
          x0: m.a,
          x1: m.a,
          y0: 0,
          y1: 1,
          line: { color: isSel ? '#a16207' : '#ca8a04', width: isSel ? 2.2 : 1.5, dash: 'dot' }
        });
      } else {
        s.push({
          type: 'rect',
          xref: 'x',
          yref: 'paper',
          x0: m.a,
          x1: m.b,
          y0: 0,
          y1: 1,
          fillcolor: isSel ? 'rgba(234,179,8,0.24)' : 'rgba(234,179,8,0.14)',
          line: { color: isSel ? '#a16207' : '#ca8a04', width: isSel ? 1.8 : 1 },
          layer: 'below'
        });
      }
    }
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
  return getLowerModeMeta(areAllChannelsPulse() ? 'pulse_plateau' : lowerMode, appLang);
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
  const lowerMeta = getLowerModeDescription();
  const pulseMode = isPulseSignalMode();

  const layout = {
    height: computePlotTargetHeight(),
    autosize: true,
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 62, r: 16, t: 32, b: 40 },
    legend: { orientation: 'h', y: 1.07, x: 0, groupclick: 'togglegroup' },
    hovermode: 'closest',
    dragmode: 'zoom', // Analog: 2D box zoom | Encoder: full-height horizontal time-strip curtain (yaxis fixedrange during drag only)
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
      title: appLang === 'en' ? 'Voltage (V)' : 'Gerilim (V)',
      range: yrange,
      autorange: false,
      gridcolor: '#e2e8f0',
      fixedrange: pulseMode
    },
    yaxis2: {
      domain: [0, 0.24],
      title: lowerMeta.yAxisTitle,
      range: y2range || undefined,
      autorange: y2range ? false : true,
      rangemode: 'tozero',
      gridcolor: '#e2e8f0',
      fixedrange: pulseMode
    },
    annotations: buildAnnotations(),
    shapes: buildShapes()
  };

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

    const pulseSum =
      role === CHANNEL_ROLES.PULSE && session.candidateScan && session.candidateScan.pulseSummaries
        ? session.candidateScan.pulseSummaries[c]
        : null;
    if (pulseSum) {
      const periodStr = pulseSum.medianPeriodMs > 0
        ? (pulseSum.medianPeriodMs >= 1
            ? `${pulseSum.medianPeriodMs.toFixed(2)} ms`
            : `${(pulseSum.medianPeriodMs * 1000).toFixed(0)} µs`)
        : '—';
      const quadStr =
        c === 1 && pulseSum.quadrature && pulseSum.quadrature.active
          ? ` · ${pulseSum.quadrature.dirLabel}`
          : '';
      const plateauPeak = s.maxBlockPpMv !== null ? `${s.maxBlockPpMv.toFixed(0)}` : `${pulseSum.plateauMaxMv.toFixed(0)}`;
      const tipText = isEn
        ? `Toggle channel · Square Wave / Pulse Encoder: ${pulseSum.vLow.toFixed(2)}–${pulseSum.vHigh.toFixed(2)} V · ${pulseSum.totalPulses} pulses · Median Duty ${pulseSum.medianDutyPct.toFixed(1)}% · Nominal Period ~${periodStr} · Plateau Ripple med ${pulseSum.plateauP90MedMv.toFixed(0)} / max ${plateauPeak} mV`
        : `Kanalı aç/kapa · Kare Dalga / Enkoder: ${pulseSum.vLow.toFixed(2)}–${pulseSum.vHigh.toFixed(2)} V · ${pulseSum.totalPulses} darbe · Medyan Duty %${pulseSum.medianDutyPct.toFixed(1)} · Nominal Periyot ~${periodStr} · Plato Dalgalanması med ${pulseSum.plateauP90MedMv.toFixed(0)} / maks ${plateauPeak} mV`;
      return (
        `<span class="${pillClass}" data-toggle-ch="${c}" title="${tipText}">` +
        `<span class="ch-pill-dot" style="background:${COLORS[c]}"></span>` +
        `<strong>${roleLabel}:</strong> ${pulseSum.vLow.toFixed(2)}–${pulseSum.vHigh.toFixed(2)} V · ` +
        `${pulseSum.totalPulses} ${isEn ? 'pulses' : 'darbe'} · Duty ${isEn ? `${pulseSum.medianDutyPct.toFixed(1)}%` : `%${pulseSum.medianDutyPct.toFixed(1)}`} · ` +
        `${isEn ? 'Plateau' : 'Plato'} ${plateauPeak} mV${quadStr}` +
        `</span>`
      );
    }

    const typMv = s.medianBlockP90Mv !== null ? `${s.medianBlockP90Mv.toFixed(0)}` : '—';
    const p95Mv = s.p95BlockP90Mv !== null ? `${s.p95BlockP90Mv.toFixed(0)}` : '—';
    const maxMv = s.maxBlockPpMv !== null ? `${s.maxBlockPpMv.toFixed(0)}` : `${s.deltaMv.toFixed(0)}`;
    const maxEq =
      role === CHANNEL_ROLES.WIPER && s.maxBlockPpMv !== null
        ? formatEquivSuffix(s.maxBlockPpMv, c)
        : '';
    const tr = t();
    const metricPrefix = role === CHANNEL_ROLES.WIPER ? tr.stripWiperBase : tr.stripNoiseBase;
    const ppLabel = role === CHANNEL_ROLES.WIPER ? tr.stripWiperPeak : tr.stripNoisePeak;
    const tipText = isEn
      ? `Toggle channel · Visible: ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · ${role === CHANNEL_ROLES.WIPER ? 'Detrended' : 'Raw'} 64-pt P5–P95 med ${typMv} / P95 ${p95Mv} mV · Block max P-P ${maxMv} mV (Full span raw P-P: ${s.deltaMv.toFixed(0)} mV · ${s.n.toLocaleString(loc)} pts)`
      : `Kanalı aç/kapa · Görünür: ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · ${role === CHANNEL_ROLES.WIPER ? 'Trend arındırılmış' : 'Ham'} 64 örnekli blok P5–P95 med ${typMv} / P95 ${p95Mv} mV · Blok maks P-P ${maxMv} mV (Tüm aralık ham P-P: ${s.deltaMv.toFixed(0)} mV · ${s.n.toLocaleString(loc)} örnek)`;

    return (
      `<span class="${pillClass}" data-toggle-ch="${c}" title="${tipText}">` +
      `<span class="ch-pill-dot" style="background:${COLORS[c]}"></span>` +
      `<strong>${roleLabel}:</strong> ${s.min.toFixed(2)}–${s.max.toFixed(2)} V · ` +
      `${metricPrefix} ${typMv} (P95: ${p95Mv}) mV · ${ppLabel} ${maxMv} mV${maxEq}` +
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
  updateRefActiveSessionBar();
  if (!session) {
    if ($('prodSummaryText')) $('prodSummaryText').textContent = '';
    return;
  }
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
    if (r === CHANNEL_ROLES.NOISE || r === CHANNEL_ROLES.PULSE) {
      const rLbl = r === CHANNEL_ROLES.PULSE ? (isEn ? 'Pulse' : 'Enkoder') : 'Noise';
      return isEn
        ? `CH${c + 1} (${rLbl}): med ${b.medianPpMv.toFixed(0)} mV (not converted to mm)`
        : `CH${c + 1} (${rLbl}): med ${b.medianPpMv.toFixed(0)} mV (konuma çevrilmez)`;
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
      if (!Number.isFinite(div) || div <= 0) continue;

      const vis = [0, 1].filter(c => visibleChannels[c]);
      const chs = vis.length > 0 ? vis : [0, 1];
      const statsList = chs.map(c => session.computeVisibleStats(c, view, false)).filter(Boolean);
      let center = (yrange[0] + yrange[1]) * 0.5;
      if (statsList.length > 0) {
        const lo = Math.min(...statsList.map(s => s.min));
        const hi = Math.max(...statsList.map(s => s.max));
        center = (lo + hi) * 0.5;
      }
      if (!Number.isFinite(center)) center = 5;

      const halfSpan = (FIXED_DIV_COUNT / 2) * div;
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
  if (item.sourceKind === 'manual') {
    const totalSpan = session ? Math.max(1e-6, session.extent[1] - session.extent[0]) : 1;
    const spanW = Math.max(0, (item.b ?? item.a) - item.a);
    if (item.isPoint || spanW < 1e-6) {
      const pad = Math.max(0.02, Math.min(0.25, totalSpan * 0.025));
      await zoomX(
        Math.max(session ? session.extent[0] : 0, item.a - pad),
        Math.min(session ? session.extent[1] : item.a + pad, item.a + pad),
        null
      );
    } else {
      await zoomX(item.a, item.b, null);
    }
    await fitY();
    return;
  }
  const fitBothPulseRails = Boolean(item.isPulseFinding && item.category !== 'pulse_plateau_noise');
  await zoomToBlock(
    item.frameNumber,
    item.startSampleNumber,
    item.endSampleNumber,
    item.startX,
    item.endX,
    item.coincidentChannels || fitBothPulseRails ? undefined : item.channelIndex,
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

function buildPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const pages = new Set([0, totalPages - 1, currentPage]);
  if (currentPage - 1 >= 0) pages.add(currentPage - 1);
  if (currentPage + 1 < totalPages) pages.add(currentPage + 1);
  if (currentPage <= 2) {
    pages.add(1);
    pages.add(2);
    pages.add(3);
  }
  if (currentPage >= totalPages - 3) {
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
    pages.add(totalPages - 4);
  }
  const sorted = Array.from(pages).filter(p => p >= 0 && p < totalPages).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push('…');
    out.push(sorted[i]);
  }
  return out;
}

function refreshSampleInspectorIfActive() {
  if (!session) return;
  const onlyNotable = Boolean($('onlyNotableSamples') && $('onlyNotableSamples').checked);
  renderSampleInspector(
    inspectedNeighborhood.frameIndex,
    inspectedNeighborhood.startSampleIndex,
    SAMPLE_PAGE_SIZE,
    inspectedNeighborhood.peakSampleNumber,
    { pageIndex: inspectedNeighborhood.pageIndex, autoJumpNotable: onlyNotable }
  );
}

function renderSampleInspector(
  frameIndex,
  startSampleIndex = 0,
  _count = SAMPLE_PAGE_SIZE,
  peakSampleNumber = null,
  opts = {}
) {
  if (!session) return;
  const pageSize = SAMPLE_PAGE_SIZE;
  const totalFrames = session.recording.frames.length;
  let clampedFrame = Math.max(0, Math.min(totalFrames - 1, frameIndex));
  const onlyNotable = Boolean($('onlyNotableSamples') && $('onlyNotableSamples').checked);
  const notableFrames = typeof session.getNotableFrameIndices === 'function' ? session.getNotableFrameIndices() : [];

  if (onlyNotable && opts.autoJumpNotable && notableFrames.length > 0 && !notableFrames.includes(clampedFrame)) {
    const nextNotable = notableFrames.find(fi => fi >= clampedFrame);
    clampedFrame = nextNotable !== undefined ? nextNotable : notableFrames[0];
    startSampleIndex = 0;
    peakSampleNumber = null;
  }

  const frameLen = Math.max(1, session.values[0][clampedFrame].length);
  const bs = Math.max(1, session.blockSize);
  const scroller = $('sampleInspectorScroll');
  const prevScrollTop = scroller ? scroller.scrollTop : 0;

  const allFrameRows = session.getSampleNeighborhood(clampedFrame, 0, frameLen);
  let maxRes0 = 0;
  let maxRes1 = 0;
  const notableRows = [];
  for (const r of allFrameRows) {
    if (r.ch1ResMv !== null) maxRes0 = Math.max(maxRes0, Math.abs(r.ch1ResMv));
    if (r.ch2ResMv !== null) maxRes1 = Math.max(maxRes1, Math.abs(r.ch2ResMv));
    if (r.isNotable) notableRows.push(r);
  }

  const activeRows = onlyNotable ? notableRows : allFrameRows;
  const totalPages = Math.max(1, Math.ceil(activeRows.length / pageSize));
  let resolvedPage = 0;
  if (Number.isInteger(opts.pageIndex)) {
    resolvedPage = Math.max(0, Math.min(totalPages - 1, opts.pageIndex));
  } else if (peakSampleNumber) {
    const pos = activeRows.findIndex(r => r.sampleNumber === peakSampleNumber);
    resolvedPage = pos >= 0 ? Math.floor(pos / pageSize) : 0;
  } else if (!onlyNotable && startSampleIndex > 0) {
    resolvedPage = Math.max(0, Math.min(totalPages - 1, Math.floor(startSampleIndex / pageSize)));
  }

  const pageOffset = resolvedPage * pageSize;
  const pageRows = activeRows.slice(pageOffset, pageOffset + pageSize);
  const firstSampleIdx = pageRows.length ? pageRows[0].sampleIndex : 0;
  inspectedNeighborhood = {
    frameIndex: clampedFrame,
    startSampleIndex: firstSampleIdx,
    count: pageSize,
    pageIndex: resolvedPage,
    peakSampleNumber
  };
  if ($('frame')) $('frame').value = clampedFrame + 1;

  const tbody = $('sampleInspectorTable').querySelector('tbody');
  tbody.replaceChildren();

  const isEn = appLang === 'en';
  const prevFrameBtn = $('prevFrame');
  const nextFrameBtn = $('nextFrame');
  if (prevFrameBtn && nextFrameBtn) {
    if (onlyNotable) {
      prevFrameBtn.disabled = notableFrames.length === 0;
      nextFrameBtn.disabled = notableFrames.length === 0;
      prevFrameBtn.title = isEn ? 'Previous flagged frame (clean frames skipped)' : 'Önceki sapmalı kare (temiz kareler otomatik atlanır)';
      nextFrameBtn.title = isEn ? 'Next flagged frame (clean frames skipped)' : 'Sonraki sapmalı kare (temiz kareler otomatik atlanır)';
    } else {
      prevFrameBtn.disabled = clampedFrame <= 0;
      nextFrameBtn.disabled = clampedFrame >= totalFrames - 1;
      prevFrameBtn.title = isEn ? 'Previous frame' : 'Önceki kare';
      nextFrameBtn.title = isEn ? 'Next frame' : 'Sonraki kare';
    }
  }

  if (onlyNotable) {
    const nfPos = notableFrames.indexOf(clampedFrame);
    const nfTag = nfPos >= 0
      ? (isEn ? ` (${nfPos + 1}/${notableFrames.length} flagged frames)` : ` (${nfPos + 1}/${notableFrames.length} sapmalı kare)`)
      : '';
    $('sampleInspectorTitle').textContent = isEn
      ? `Frame ${clampedFrame + 1}/${totalFrames} · ${notableRows.length} notable${nfTag}`
      : `Kare ${clampedFrame + 1}/${totalFrames} · ${notableRows.length} sapmalı${nfTag}`;
  } else {
    $('sampleInspectorTitle').textContent = isEn
      ? `Frame ${clampedFrame + 1}/${totalFrames} · ${frameLen} samples` + (peakSampleNumber ? ` (Peak #${peakSampleNumber})` : '')
      : `Kare ${clampedFrame + 1}/${totalFrames} · ${frameLen} örnek` + (peakSampleNumber ? ` (Seçili #${peakSampleNumber})` : '');
  }

  const peakBadge = $('sampleInspectorPeakBadge');
  if (peakBadge) {
    peakBadge.className = notableRows.length > 0 ? 'badge badge-warn' : 'badge badge-muted';
    peakBadge.textContent = isEn
      ? `CH1 Max ±${maxRes0.toFixed(0)} mV · CH2 Max ±${maxRes1.toFixed(0)} mV · ${notableRows.length} notable (${notableFrames.length} frames)`
      : `CH1 Maks ±${maxRes0.toFixed(0)} mV · CH2 Maks ±${maxRes1.toFixed(0)} mV · ${notableRows.length} sapmalı (${notableFrames.length} karede)`;
  }

  const filteredRows = pageRows;
  const fPref = isEn ? 'F' : 'K';
  const rowTip = isEn ? 'Click row to open this sample on the Review waveform plot' : 'Bu örneği İnceleme grafiğinde açmak için satıra tıklayın';

  for (const r of filteredRows) {
    const isCurA = Boolean(cursorA && cursorA.frameIndex === clampedFrame && cursorA.sampleIndex === r.sampleIndex);
    const isCurB = Boolean(cursorB && cursorB.frameIndex === clampedFrame && cursorB.sampleIndex === r.sampleIndex);
    const tr = document.createElement('tr');
    tr.className = 'sample-row';
    if (r.isNotable) tr.classList.add('notable-sample');
    if (r.sampleNumber === peakSampleNumber || isCurA || isCurB) tr.classList.add('selected-sample');
    if (r.sampleNumber === peakSampleNumber) tr.style.fontWeight = '700';
    tr.title = rowTip;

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
    btnA.className = 'sm' + (isCurA ? ' active-mode' : '');
    btnA.type = 'button';
    btnA.textContent = 'A';
    btnA.title = isEn ? 'Place Cursor A without leaving tab' : 'Sekmeden çıkmadan A imlecini koy';
    btnA.onclick = async e => {
      e.stopPropagation();
      const chToUse = visibleChannels[1] ? 1 : 0;
      cursorA = session.inspectPoint(chToUse, clampedFrame, r.sampleIndex);
      updateCursorReadout();
      plotDirty = true;
      renderSampleInspector(clampedFrame, firstSampleIdx, pageSize, peakSampleNumber, { pageIndex: resolvedPage });
    };

    const btnB = document.createElement('button');
    btnB.className = 'sm' + (isCurB ? ' active-mode' : '');
    btnB.type = 'button';
    btnB.style.marginLeft = '4px';
    btnB.textContent = 'B';
    btnB.title = isEn ? 'Place Cursor B without leaving tab' : 'Sekmeden çıkmadan B imlecini koy';
    btnB.onclick = async e => {
      e.stopPropagation();
      const chToUse = visibleChannels[1] ? 1 : 0;
      cursorB = session.inspectPoint(chToUse, clampedFrame, r.sampleIndex);
      updateCursorReadout();
      plotDirty = true;
      renderSampleInspector(clampedFrame, firstSampleIdx, pageSize, peakSampleNumber, { pageIndex: resolvedPage });
    };

    tdCur.append(btnA, btnB);
    tr.onclick = async () => {
      const w = session.windows[clampedFrame];
      const blkStart = Math.floor(r.sampleIndex / bs) * bs;
      const blkEnd = Math.min(frameLen - 1, blkStart + bs - 1);
      const startX = w.start + ((w.end - w.start) * blkStart) / frameLen;
      const endX = w.start + ((w.end - w.start) * (blkEnd + 1)) / frameLen;
      await zoomToBlock(clampedFrame + 1, blkStart + 1, blkEnd + 1, startX, endX, undefined, r.sampleNumber);
    };
    tbody.append(tr);
  }

  if (filteredRows.length === 0) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 11;
    td.className = 'sample-empty-msg';
    if (notableFrames.length === 0) {
      td.textContent = isEn
        ? 'No sample across the entire recording exceeds the active tolerance / detection threshold.'
        : 'Seçili tolerans veya tarama eşiğine göre tüm kayıtta yüksek sapmalı örnek bulunmadı.';
    } else {
      td.textContent = isEn
        ? `No samples in this frame exceed the active threshold (${notableFrames.length} flagged frame(s) exist). Click "Frame ▶" to jump to the next flagged frame.`
        : `Bu karede aktif toleransı / tarama eşiğini aşan örnek yok (toplam ${notableFrames.length} sapmalı kare mevcut). "Kare ▶" tuşuyla doğrudan sıradaki sapmalı kareye geçebilirsiniz.`;
    }
  }

  // Bottom-left info + bottom-right numbered pagination bar
  const pageInfoEl = $('samplePageInfo');
  if (pageInfoEl) {
    if (activeRows.length === 0) {
      pageInfoEl.textContent = isEn ? '0 rows' : '0 satır';
    } else {
      const shownFrom = pageOffset + 1;
      const shownTo = pageOffset + filteredRows.length;
      const firstNum = filteredRows[0].sampleNumber;
      const lastNum = filteredRows[filteredRows.length - 1].sampleNumber;
      pageInfoEl.textContent = onlyNotable
        ? isEn
          ? `Showing ${shownFrom}–${shownTo} of ${activeRows.length} notable samples · Page ${resolvedPage + 1} / ${totalPages}`
          : `Gösterilen: ${shownFrom}–${shownTo} / ${activeRows.length} sapmalı örnek · Sayfa ${resolvedPage + 1} / ${totalPages}`
        : isEn
          ? `Samples #${firstNum}–#${lastNum} of ${activeRows.length} · Page ${resolvedPage + 1} / ${totalPages}`
          : `Noktalar #${firstNum}–#${lastNum} / ${activeRows.length} · Sayfa ${resolvedPage + 1} / ${totalPages}`;
    }
  }

  const pagEl = $('samplePagination');
  if (pagEl) {
    pagEl.replaceChildren();
    const goPage = p => {
      if (scroller) scroller.scrollTop = 0;
      renderSampleInspector(clampedFrame, 0, pageSize, peakSampleNumber, { pageIndex: p });
    };
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'page-btn';
    prevBtn.textContent = '‹';
    prevBtn.disabled = resolvedPage <= 0 || activeRows.length === 0;
    prevBtn.title = isEn ? 'Previous page' : 'Önceki sayfa';
    prevBtn.onclick = () => goPage(resolvedPage - 1);
    pagEl.append(prevBtn);

    const items = buildPaginationItems(resolvedPage, totalPages);
    for (const item of items) {
      if (item === '…') {
        const ell = document.createElement('span');
        ell.className = 'page-ellipsis';
        ell.textContent = '…';
        pagEl.append(ell);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'page-btn' + (item === resolvedPage ? ' active-page' : '');
        btn.dataset.page = String(item + 1);
        btn.textContent = String(item + 1);
        btn.disabled = activeRows.length === 0;
        btn.onclick = () => goPage(item);
        pagEl.append(btn);
      }
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'page-btn';
    nextBtn.textContent = '›';
    nextBtn.disabled = resolvedPage >= totalPages - 1 || activeRows.length === 0;
    nextBtn.title = isEn ? 'Next page' : 'Sonraki sayfa';
    nextBtn.onclick = () => goPage(resolvedPage + 1);
    pagEl.append(nextBtn);
  }

  if (scroller) scroller.scrollTop = opts.resetScroll ? 0 : prevScrollTop;
}

function inspectFrameInTab3(frameIdx) {
  if (!session) return;
  const idx = Math.max(0, Math.min(session.recording.frames.length - 1, frameIdx));
  renderSampleInspector(idx, 0, SAMPLE_PAGE_SIZE, null, { pageIndex: 0, resetScroll: true });
}

function stepFrameInTab3(delta) {
  if (!session) return;
  const onlyNotable = Boolean($('onlyNotableSamples') && $('onlyNotableSamples').checked);
  if (onlyNotable && typeof session.getNotableFrameIndices === 'function') {
    const notableFrames = session.getNotableFrameIndices();
    if (!notableFrames.length) return;
    const curFi = inspectedNeighborhood.frameIndex;
    let targetFi = null;
    if (delta >= 0) {
      targetFi = notableFrames.find(fi => fi > curFi);
      if (targetFi === undefined) targetFi = notableFrames[0];
    } else {
      for (let i = notableFrames.length - 1; i >= 0; i--) {
        if (notableFrames[i] < curFi) {
          targetFi = notableFrames[i];
          break;
        }
      }
      if (targetFi === null) targetFi = notableFrames[notableFrames.length - 1];
    }
    renderSampleInspector(targetFi, 0, SAMPLE_PAGE_SIZE, null, { pageIndex: 0, resetScroll: true });
    return;
  }
  const nextFi = Math.max(0, Math.min(session.recording.frames.length - 1, inspectedNeighborhood.frameIndex + delta));
  renderSampleInspector(nextFi, 0, SAMPLE_PAGE_SIZE, null, { pageIndex: 0, resetScroll: true });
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

  const counts = session.candidateScan.priorityCounts || { high: 0, medium: 0, low: 0, total: 0 };
  const prioCount = counts.high + counts.medium;
  const totalNavCount = prioCount + marks.length;
  $('clueCountBadge').textContent = String(totalNavCount);
  if ($('tabBtnFindings')) {
    $('tabBtnFindings').title = isEn
      ? `${prioCount} prioritized / ${counts.total} total findings · ${marks.length} manual marks`
      : `${prioCount} öncelikli / ${counts.total} toplam bulgu · ${marks.length} manuel işaret`;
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
    st.title = c.main;
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = c.sub;
    sub.title = c.sub;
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

function addTemporalFindingToReport(finding, customNote = '') {
  if (!session || !finding) return;
  const key = `f:${finding.id}`;
  const ann = findingAnnotations.get(finding.id);
  const noteVal = customNote || (ann && ann.note) || '';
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
      note: noteVal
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

  const ch1Auto = le.layerA && le.layerA.ch1AutoMv ? `CH1 ~${le.layerA.ch1AutoMv}` : 'CH1 —';
  const ch2Auto = le.layerA && le.layerA.ch2AutoMv ? `CH2 ~${le.layerA.ch2AutoMv}` : 'CH2 —';
  $('layerSummaryBadges').innerHTML =
    `<span class="badge badge-status" title="${le.layerA.label}">` +
    (isEn
      ? `Layer A: ${le.layerA.highCount} High · ${le.layerA.mediumCount} Med · ${le.layerA.lowCount} Low (${ch1Auto} / ${ch2Auto} mV)`
      : `Katman A: ${le.layerA.highCount} Yüksek · ${le.layerA.mediumCount} Orta · ${le.layerA.lowCount} Düşük (${ch1Auto} / ${ch2Auto} mV)`) +
    `</span>` +
    `<span class="badge ${le.layerB.status === 'elevated_vs_reference' ? 'badge-danger' : le.layerB.status === 'kind_mismatch' ? 'badge-warn' : 'badge-muted'}" title="${le.layerB.detail}">` +
    (isEn
      ? `Layer B: ${le.layerB.hasReference ? le.layerB.label : 'No Verified Reference'}`
      : `Katman B: ${le.layerB.hasReference ? le.layerB.label : 'Doğrulanmış Referans Yok'}`) +
    `</span>` +
    `<span class="badge ${le.layerC.status === 'exceeds_tolerance' ? 'badge-danger' : 'badge-muted'}" title="${le.layerC.label}">` +
    (isEn
      ? `Layer C: ${le.layerC.hasTolerance ? (le.layerC.tolDesc || le.layerC.toleranceMv + ' mV') + ' Tol.' : 'Auto CH1/CH2'}`
      : `Katman C: ${le.layerC.hasTolerance ? (le.layerC.tolDesc || le.layerC.toleranceMv + ' mV') + ' Tol.' : 'Oto CH1/CH2'}`) +
    `</span>`;

  if ($('clearAllMarksBtn')) {
    $('clearAllMarksBtn').disabled = marks.length === 0;
  }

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
      tr.insertCell().textContent = '—';
      const tdAct = tr.insertCell();
      const btnGo = document.createElement('button');
      btnGo.className = 'sm primary';
      btnGo.textContent = isEn ? 'Inspect' : 'İncele';
      btnGo.onclick = async e => {
        e.stopPropagation();
        await switchTab('review');
        await zoomToBlock(b.frameNumber, b.startSampleNumber, b.endSampleNumber, b.startX, b.endX, b.channelIndex, b.maxAbsResSampleNumber);
      };
      tdAct.append(btnGo);
      tr.onclick = async () => {
        await switchTab('review');
        await zoomToBlock(b.frameNumber, b.startSampleNumber, b.endSampleNumber, b.startX, b.endX, b.channelIndex, b.maxAbsResSampleNumber);
      };
      tbody.append(tr);
    }
    return;
  }

  const filtered = getUnifiedFilteredItems();
  const MAX_RENDER = 400;
  const renderList = filtered.slice(0, MAX_RENDER);
  const verdictDisplayMap = (UI_I18N[appLang] && UI_I18N[appLang].options && UI_I18N[appLang].options.markVerdict) || {};

  for (const item of renderList) {
    const srcKind = item.sourceKind || 'finding';
    const isManual = srcKind === 'manual';
    const isRef = srcKind === 'reference';
    const tr = document.createElement('tr');
    tr.className = 'finding-row';

    // 1. Öncelik / Sınıf badge
    const tdPrio = tr.insertCell();
    if (isManual) {
      const mLbl = item.isPoint ? (isEn ? 'Manual Point' : 'Manuel Nokta') : (isEn ? 'Manual Mark' : 'Manuel İşaret');
      tdPrio.innerHTML = `<span class="badge badge-mark">${mLbl}</span>`;
    } else if (isRef) {
      const rLbl = isEn ? 'Ref. Deviation' : 'Referans Sapması';
      tdPrio.innerHTML = `<span class="badge badge-ref">${rLbl}</span>`;
    } else {
      const badgeCls =
        item.priorityTier === 'high' ? 'badge-danger' : item.priorityTier === 'medium' ? 'badge-warn' : 'badge-muted';
      tdPrio.innerHTML = `<span class="badge ${badgeCls}">${item.priorityLabel}</span> <small>(${item.score})</small>`;
    }

    // 2. Kanal
    const tdCh = tr.insertCell();
    tdCh.className = item.channelIndex === 0 ? 'ch1-text' : item.channelIndex === 1 ? 'ch2-text' : '';
    if (isManual) {
      tdCh.textContent = item.channel || 'CH1+CH2';
    } else {
      tdCh.textContent = `${(item.channels || [item.channelName]).join('+')} (${getChannelRoleLabelText(item.channelRole, appLang, 'short')})`;
    }

    // 3. Tür (Manuel satırlarda sınıflandırma seçimi; otomatiklerde salt sınıf etiketi)
    const tdType = tr.insertCell();
    if (isManual) {
      const selVerdict = document.createElement('select');
      selVerdict.className = 'sm';
      const baseKeys = [
        'İnceleme Adayı',
        'Şüpheli Temas / Noise',
        'Tekrarlanan Strok Bölgesi',
        'Kayıt / Cihaz Ayar Artefaktı',
        'Normal Değişim',
        'Çözüldü'
      ];
      for (const vk of baseKeys) {
        const o = document.createElement('option');
        o.value = vk;
        o.textContent = verdictDisplayMap[vk] || vk;
        selVerdict.append(o);
      }
      if (item.verdict && !Array.from(selVerdict.options).some(o => o.value === item.verdict)) {
        const o = document.createElement('option');
        o.value = item.verdict;
        o.textContent = item.verdict;
        selVerdict.append(o);
      }
      selVerdict.value = item.verdict || 'İnceleme Adayı';
      selVerdict.onclick = e => e.stopPropagation();
      selVerdict.onchange = () => {
        setItemNoteAndVerdict(item, selVerdict.value, item.note || '', { skipFindingsRender: true });
        if (selectedCandidate && selectedCandidate.id === item.id) showCandidateCard(item);
      };
      tdType.append(selVerdict);
    } else {
      const trigTag =
        item.groupedTriggerCount > 1
          ? isEn
            ? ` · ${item.groupedTriggerCount} triggers`
            : ` · ${item.groupedTriggerCount} tetik`
          : '';
      tdType.innerHTML = `<strong>${item.categoryLabel}</strong><small style="color:#64748b">${trigTag}</small>`;
    }

    // 4. Kare / Örnek / Zaman Aralığı
    const tdLoc = tr.insertCell();
    if (isManual) {
      const spanS = item.isPoint ? `${item.a.toFixed(4)} s` : `${item.a.toFixed(3)}–${item.b.toFixed(3)} s`;
      const fPart =
        item.startFrame && item.startSample
          ? item.endFrame && item.endFrame !== item.startFrame
            ? ` (${fPref}${item.startFrame}#${item.startSample}→${fPref}${item.endFrame}#${item.endSample})`
            : ` (${fPref}${item.startFrame} #${item.startSample})`
          : '';
      tdLoc.textContent = `${spanS}${fPart}`;
    } else {
      tdLoc.textContent = `${fPref}${item.frameNumber} · #${item.startSampleNumber}–${item.endSampleNumber} (${isEn ? 'Peak' : 'Tepe'} #${item.peakSampleNumber})`;
    }

    // 5. Ölçülen Sapma
    const devMv = item.measuredDeviationMv ?? item.deltaMv ?? 0;
    const tdDev = tr.insertCell();
    if (isManual) {
      tdDev.innerHTML = devMv > 0 ? `<strong>${devMv.toFixed(0)} mV</strong>` : '—';
    } else {
      const lsbTxt =
        item.lsbEquivalent !== null
          ? `${item.lsbEquivalent.toFixed(1)} LSB`
          : isEn
            ? 'LSB unknown'
            : 'LSB bilinmiyor';
      const eqTxt = formatEquivSuffix(devMv, item.channelIndex);
      tdDev.innerHTML = `<strong>${devMv.toFixed(0)} mV</strong> (${lsbTxt})${eqTxt}`;
    }

    // 6. Ayrışma / Bağlam
    const tdSep = tr.insertCell();
    if (isManual) {
      tdSep.textContent = item.isPoint ? (isEn ? 'Cursor/point note' : 'Tek nokta işareti') : (isEn ? 'Range bookmark' : 'Bölge işareti');
    } else if (item.isPulseFinding) {
      tdSep.textContent = item.suspicionReason || '—';
    } else {
      const baseTxt =
        item.baselineValueMv > 0
          ? `${item.baselineRatio.toFixed(2)}× ${isEn ? 'baseline' : 'taban'} (${item.baselineValueMv.toFixed(0)} mV)`
          : '—';
      tdSep.textContent = item.exceedsTolerance
        ? `${baseTxt} · ${isEn ? 'Above Tolerance' : 'Tolerans Üstü'}`
        : baseTxt;
    }

    // 7. Strok Konumu
    const tdStroke = tr.insertCell();
    tdStroke.textContent =
      item.strokeRegionSummary || (item.positionEst && item.positionEst.displayText) || '—';

    // 8. İnceleme Notu (Birleşik satır içi düzenlenebilir alan)
    const tdNote = tr.insertCell();
    const { verdict: curVerdict, note: curNote } = getItemNoteAndVerdict(item);
    const inpNote = document.createElement('input');
    inpNote.type = 'text';
    inpNote.className = 'table-note-input';
    inpNote.value = curNote;
    inpNote.placeholder = t().candCardNotePlaceholder || '';
    inpNote.onclick = e => e.stopPropagation();
    const commitRowNote = () => {
      setItemNoteAndVerdict(item, isManual ? item.verdict : curVerdict, inpNote.value, { skipFindingsRender: true });
      if (selectedCandidate && selectedCandidate.id === item.id && $('candCardNoteInput')) {
        $('candCardNoteInput').value = inpNote.value;
      }
    };
    inpNote.addEventListener('input', commitRowNote);
    inpNote.addEventListener('change', commitRowNote);
    tdNote.append(inpNote);

    // 9. İşlemler
    const tdAct = tr.insertCell();
    const btnGo = document.createElement('button');
    btnGo.className = 'sm primary';
    btnGo.textContent = isEn ? 'Inspect' : 'İncele';
    btnGo.onclick = async e => {
      e.stopPropagation();
      showCandidateCard(item);
      await switchTab('review');
      await zoomToFinding(item);
    };

    const inRpt = isItemInReport(item);
    const btnRpt = document.createElement('button');
    btnRpt.className = inRpt ? 'sm active-mode' : 'sm';
    btnRpt.style.marginLeft = '4px';
    btnRpt.textContent = inRpt ? (isEn ? '✓ Added' : '✓ Raporda') : (isEn ? '+ Report' : '+ Rapor');
    btnRpt.title = isEn ? 'Add or remove this inspection zone in PDF report queue' : 'Bu inceleme bölgesini PDF teknik rapor kuyruğuna ekle/çıkar';
    btnRpt.onclick = e => {
      e.stopPropagation();
      syncItemReportState(item, !isItemInReport(item));
      const nowQueued = isItemInReport(item);
      btnRpt.textContent = nowQueued ? (isEn ? '✓ Added' : '✓ Raporda') : (isEn ? '+ Report' : '+ Rapor');
      btnRpt.className = nowQueued ? 'sm active-mode' : 'sm';
    };

    tdAct.append(btnGo, btnRpt);

    if (isManual) {
      const btnDel = document.createElement('button');
      btnDel.className = 'sm';
      btnDel.style.marginLeft = '4px';
      btnDel.textContent = isEn ? 'Delete' : 'Sil';
      btnDel.title = isEn ? 'Delete manual mark' : 'Manuel işareti kaldır';
      btnDel.onclick = e => {
        e.stopPropagation();
        deleteManualMarkById(item.id);
      };
      tdAct.append(btnDel);
    } else {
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
      tdAct.append(btnDet);
    }

    tr.onclick = async () => {
      showCandidateCard(item);
      await switchTab('review');
      await zoomToFinding(item);
    };
    tbody.append(tr);

    if (!isManual && expandedDetailIds.has(item.id)) {
      const dtr = document.createElement('tr');
      dtr.className = 'finding-detail-row';
      const dtd = dtr.insertCell();
      dtd.colSpan = 9;
      dtd.innerHTML =
        `<strong>${isEn ? 'Reason:' : 'Neden:'}</strong> ${item.suspicionReason} · ` +
        `<strong>${isEn ? 'Scales:' : 'Ölçekler:'}</strong> ${(item.scalesMatched || []).join(', ') || '—'} · ` +
        `<strong>${isEn ? 'Other Channel:' : 'Diğer Kanal:'}</strong> ${item.otherChannelBehavior || '—'} · ` +
        `<strong>${isEn ? 'Confidence:' : 'Güvenilirlik:'}</strong> ${item.confidenceNote}`;
      tbody.append(dtr);
    }
  }

  if (filtered.length > MAX_RENDER) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 9;
    td.className = 'hint';
    td.textContent = isEn
      ? `Showing first ${MAX_RENDER} of ${filtered.length} matching items — increase Tol (mV) or narrow filter to inspect the rest.`
      : `${filtered.length} eşleşen kaydın ilk ${MAX_RENDER} tanesi gösteriliyor — kalanları görmek için Tol (mV) yükseltin veya filtre daraltın.`;
  }

  if (filtered.length === 0) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 9;
    td.textContent =
      tierMode === 'priority' && scan.findings.length > 0
        ? isEn
          ? `No high or medium priority findings (${scan.findings.length} low-priority observation(s) available — switch filter to 'All Findings' to inspect).`
          : `Yüksek veya orta öncelikli bulgu yok (${scan.findings.length} düşük öncelikli gözlem mevcut — 'Tüm Bulgular' filtresiyle görüntüleyebilirsiniz).`
        : isEn
          ? 'No findings or marks match the selected filters.'
          : 'Seçili filtrelerde bulgu veya işaret bulunmadı.';
  }
}

function refreshPlotOrMarkDirty() {
  if (activeTab === 'review') {
    void runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
  } else {
    plotDirty = true;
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

  if ($('reviewSubbarGroup')) {
    $('reviewSubbarGroup').style.display = tabName === 'review' ? '' : 'none';
  }
  if ($('scopeSubbar')) {
    $('scopeSubbar').style.display = tabName === 'review' ? '' : 'none';
  }

  $('tabBtnReview').classList.toggle('active', tabName === 'review');
  $('tabBtnReview').setAttribute('aria-selected', String(tabName === 'review'));
  $('tabReview').classList.toggle('active', tabName === 'review');

  $('tabBtnFindings').classList.toggle('active', tabName === 'findings');
  $('tabBtnFindings').setAttribute('aria-selected', String(tabName === 'findings'));
  $('tabFindings').classList.toggle('active', tabName === 'findings');

  $('tabBtnInfo').classList.toggle('active', tabName === 'info');
  $('tabBtnInfo').setAttribute('aria-selected', String(tabName === 'info'));
  $('tabInfo').classList.toggle('active', tabName === 'info');

  if (tabName === 'review') {
    await new Promise(r => requestAnimationFrame(r));
    if (!session) {
      resizeScope();
    } else if (plotDirty) {
      await refreshPlotPreservingViewport();
    } else {
      const p = $('plot');
      if (p && p._fullLayout) {
        const targetH = computePlotTargetHeight();
        await runWithPlotLock(async () => {
          const rel = {
            height: targetH,
            autosize: true,
            'xaxis.range': view,
            'xaxis.autorange': false,
            'yaxis.range': yrange,
            'yaxis.autorange': false
          };
          if (y2range) {
            rel['yaxis2.range'] = y2range;
            rel['yaxis2.autorange'] = false;
          }
          await Plotly.relayout(p, rel);
          await Plotly.Plots.resize(p);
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
      const pulseMode = isPulseSignalMode();
      let doX;
      let doY;
      if (pulseMode) {
        // Encoder mode: plain Wheel = Horizontal (X) time zoom; Ctrl+Wheel = Y-only; Shift+Wheel = X+Y proportional
        if (e.ctrlKey && !e.shiftKey) {
          doX = false;
          doY = true;
        } else if (e.shiftKey && !e.ctrlKey) {
          doX = true;
          doY = true;
        } else {
          doX = true;
          doY = false;
        }
      } else {
        // Analog mode: plain Wheel = X+Y proportional; Shift+Wheel = X-only; Ctrl+Wheel = Y-only
        const zoomOnlyX = e.shiftKey && !e.ctrlKey;
        const zoomOnlyY = e.ctrlKey && !e.shiftKey;
        doX = zoomOnlyX || !zoomOnlyY;
        doY = zoomOnlyY || !zoomOnlyX;
      }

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
          relayoutPayload['yaxis.range'] = yrange;
          relayoutPayload['yaxis.autorange'] = false;
          relayoutPayload['yaxis.tickmode'] = 'auto';
          relayoutPayload['yaxis.dtick'] = null;
        }
      }

      await runWithPlotLock(() => Plotly.relayout(plotEl, relayoutPayload));

      if (doX && session.totalSamplesPerChannel > 150000) {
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
      update['yaxis.range'] = yrange;
      update['yaxis.autorange'] = false;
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
        if (session && session.totalSamplesPerChannel > 150000) {
          await refreshPlotPreservingViewport();
        } else {
          updateCompactSummaryStrip();
        }
      }
    },
    { capture: true }
  );

  window.addEventListener('blur', clearMiddlePanState);

  // Easy click-anywhere A/B cursor placement + translucent band click-to-zoom
  plotEl.addEventListener('click', async e => {
    if (!session || e.button !== 0) return;
    if (Date.now() < suppressPlotClickUntil) return;
    if (leftDragStart) {
      const dist = Math.hypot(e.clientX - leftDragStart.x, e.clientY - leftDragStart.y);
      leftDragStart = null;
      if (dist > 5) return; // was a drag/box-zoom
    }

    const geo = getPlotSubplotGeometry(plotEl, e.clientX, e.clientY);
    if (!geo || !geo.inX) return;

    let targetCursor = cursorMode;
    if (!targetCursor) {
      if (e.shiftKey) targetCursor = 'A';
      else if (e.altKey || e.ctrlKey) targetCursor = 'B';
    }

    if (targetCursor === 'A' || targetCursor === 'B') {
      const clickX = view[0] + geo.ux * (view[1] - view[0]);
      const loc = locateByNominalX(session.windows, clickX);
      if (!loc) return;
      const vis = [0, 1].filter(c => visibleChannels[c]);
      const candidates = (vis.length > 0 ? vis : [0, 1])
        .map(c => session.inspectPoint(c, loc.frameIndex, loc.sampleIndex))
        .filter(Boolean);
      if (!candidates.length) return;

      let chosen = candidates[0];
      if (candidates.length > 1 && geo.targetPanel === 'upper' && geo.activeYa && Array.isArray(geo.activeYa.range)) {
        const [ry0, ry1] = geo.activeYa.range;
        const clickY = ry0 + geo.uy * (ry1 - ry0);
        candidates.sort((p1, p2) => Math.abs(p1.voltageV - clickY) - Math.abs(p2.voltageV - clickY));
        chosen = candidates[0];
      }

      suppressPlotClickUntil = Date.now() + 200;
      if (targetCursor === 'A') {
        cursorA = chosen;
        $('cursorABtn').classList.remove('active-mode');
      } else {
        cursorB = chosen;
        $('cursorBBtn').classList.remove('active-mode');
      }
      cursorMode = null;
      updateCursorReadout();
      await runWithPlotLock(() =>
        Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() })
      );
      return;
    }

    const clickX = view[0] + geo.ux * (view[1] - view[0]);
    const tolX = (view[1] - view[0]) * 0.008;
    const matchedMark = showMarkPins ? marks.find(m => clickX >= m.a - tolX && clickX <= m.b + tolX) : null;
    if (matchedMark) {
      showCandidateCard(matchedMark);
      return;
    }
    if ((!showCluePins && !showRefPins) || !activeBandList.length) return;
    const matchedBand = activeBandList.find(b => {
      if (b.sourceKind === 'reference' && !showRefPins) return false;
      if (b.sourceKind !== 'reference' && !showCluePins) return false;
      return clickX >= b.startX - tolX && clickX <= b.endX + tolX;
    });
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
  const lm = getLowerModeMeta(lowerMode, appLang);
  const isEn = appLang === 'en';
  return {
    height: computePlotTargetHeight(),
    autosize: true,
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 62, r: 16, t: 32, b: 40 },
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
    } else if (Array.isArray(e['yaxis.range'])) {
      yrange = [Number(e['yaxis.range'][0]), Number(e['yaxis.range'][1])];
    }

    if (e['yaxis2.autorange']) {
      y2range = null;
    } else if (Array.isArray(e['yaxis2.range'])) {
      y2range = [Number(e['yaxis2.range'][0]), Number(e['yaxis2.range'][1])];
    } else if (e['yaxis2.range[0]'] !== undefined && e['yaxis2.range[1]'] !== undefined) {
      y2range = [Number(e['yaxis2.range[0]']), Number(e['yaxis2.range[1]'])];
    }

    if (xChanged && session.totalSamplesPerChannel > 150000) {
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
    if (Date.now() < suppressPlotClickUntil) return;
    const evt = e.event || {};
    if (cursorMode || evt.shiftKey || evt.altKey || evt.ctrlKey) return;
    const pt = e.points[0];
    const chIdx = pt.data.legendgroup === 'ch1' ? 1 : 0;

    if (pt.customdata && pt.customdata.isCluePin) {
      suppressPlotClickUntil = Date.now() + 180;
      if (pt.customdata.isManualMark) {
        showCandidateCard(pt.customdata.candidate);
      } else {
        await zoomToFinding(pt.customdata.candidate);
      }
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
      $('hoverReadout').dataset.hasData = '1';
      $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
      const bSize = session.blockSize;
      const blockStart = Math.floor(sampleIdx / bSize) * bSize;
      renderSampleInspector(frameIdx, blockStart, bSize, sampleIdx + 1);
    }
  });

  plotListenersAttached = true;
}

function getCurrentProductConfigFromDom() {
  const rawSerial = $('reportSerialInput') ? $('reportSerialInput').value.trim() : '';
  const defaultSerial = session && session.recording ? session.recording.name.replace(/\.[^.]+$/, '') : '';
  return {
    productModel: '',
    serialNumber: rawSerial || defaultSerial,
    strokeMm: parseOptionalPositiveNum(committedStrokeRaw),
    vMinV: null,
    vMaxV: null,
    fullScaleV: null,
    strokeReversed: false,
    toleranceMv: null,
    toleranceMvCh1: parseOptionalPositiveNum(committedTolCh1Raw),
    toleranceMvCh2: parseOptionalPositiveNum(committedTolCh2Raw)
  };
}

function getCurrentScannerOptionsFromDom() {
  const mode = lastAutoScanMode && SENSITIVITY_PRESETS[lastAutoScanMode] ? lastAutoScanMode : 'balanced';
  const preset = SENSITIVITY_PRESETS[mode] || SENSITIVITY_PRESETS.balanced;
  return { ...preset };
}

async function loadRecording(recording) {
  let companion = null;
  if (recording.kind === 'REC' && recording.name.toUpperCase().includes('SAMPLE_NOISY')) {
    companion = await getSampleFrame1Companion();
  }

  const activeRef = resolveActiveReferenceProfile();

  if ($('reportSerialInput')) {
    $('reportSerialInput').value = recording.name.replace(/\.[^.]+$/, '');
  }

  session = createRecordingSession(recording, {
    companionCsvRecording: companion,
    blockSize: FIXED_BLOCK_SIZE,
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
  if (Array.isArray(reportItems)) {
    for (const ri of reportItems) {
      if (ri && ri._origPhotoObjUrl) {
        try { URL.revokeObjectURL(ri._origPhotoObjUrl); } catch (_) {}
      }
    }
  }
  reportItems = [];
  findingAnnotations.clear();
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
  signalMode = hasAnyPulseRole() ? 'pulse' : 'analog';
  syncPlotOverlayUiButtons();

  updateMetadataAndHeader();
  renderFindingsTab();
  updateCursorReadout();
  if ($('hoverReadout')) {
    delete $('hoverReadout').dataset.hasData;
    $('hoverReadout').textContent = t().hoverDefault;
  }

  $('frame').max = recording.frames.length;
  $('frame').value = 1;
  view = session.extent.slice();

  const s0 = session.computeVisibleStats(0, view);
  const s1 = session.computeVisibleStats(1, view);
  const lo = Math.min(s0 ? s0.min : 0, s1 ? s1.min : 0);
  const hi = Math.max(s0 ? s0.max : 10, s1 ? s1.max : 10);
  const pad = Math.max((hi - lo) * 0.06, 0.04);
  yrange = [lo - pad, hi + pad];

  if (activeTab === 'review') {
    await runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
    plotDirty = false;
  } else {
    plotDirty = true;
  }

  ensurePlotListeners();
  updateCompactSummaryStrip();
  resizeScope();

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

  async function setAppLanguage(nextLang, { persist = true, force = false } = {}) {
    const normalized = normalizeLang(nextLang);
    if (!force && normalized === appLang) return;
    appLang = normalized;
    applyStaticUiTranslations(appLang);
    syncProdConfirmButtons();
    renderRefProfileLibrary();
    if (helpController) {
      helpController.setLanguage(appLang);
    }
    notifyHostLanguage(appLang);

    if (session) {
      session.setLanguage(appLang);
      if (selectedCandidate) {
        selectedCandidate =
          getAllFindings().find(x => x.id === selectedCandidate.id) ||
          marks.find(m => m.id === selectedCandidate.id) ||
          selectedCandidate;
      }
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      showCandidateCard(selectedCandidate);
      if ($('hoverReadout') && $('hoverReadout').dataset.hasData) {
        delete $('hoverReadout').dataset.hasData;
        $('hoverReadout').textContent = t().hoverDefault;
      }
      refreshSampleInspectorIfActive();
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
  helpController = initHelpManualController($);
  helpController.setLanguage(appLang);
  notifyHostLanguage(appLang);

  const langMenuBtn = $('langMenuBtn');
  const langPopover = $('langMenuPopover');
  const closeLangPopover = () => {
    if (langPopover) langPopover.classList.remove('open');
    if (langMenuBtn) langMenuBtn.setAttribute('aria-expanded', 'false');
  };
  if (langMenuBtn && langPopover) {
    langMenuBtn.onclick = e => {
      e.stopPropagation();
      const next = !langPopover.classList.contains('open');
      langPopover.classList.toggle('open', next);
      langMenuBtn.setAttribute('aria-expanded', String(next));
    };
    document.addEventListener('click', e => {
      if (langPopover.classList.contains('open') && !e.target.closest('.lang-dropdown-wrap')) {
        closeLangPopover();
      }
    });
  }
  if ($('appLangTrBtn')) $('appLangTrBtn').onclick = () => { closeLangPopover(); void setAppLanguage('tr'); };
  if ($('appLangEnBtn')) $('appLangEnBtn').onclick = () => { closeLangPopover(); void setAppLanguage('en'); };

  $('tabBtnReview').onclick = () => switchTab('review');
  $('tabBtnFindings').onclick = () => switchTab('findings');
  $('tabBtnInfo').onclick = () => switchTab('info');

  // Settings Modal Open / Save / Factory Reset / Close (Preserves Viewport)
  const backdrop = $('settingsModalBackdrop');
  const openSettings = () => {
    setRefFeedback('');
    renamingRefId = null;
    pendingRecImportQueue = [];
    renderPendingRecImportCard();
    if (session) {
      activeRefCategory = hasAnyPulseRole() ? REFERENCE_KINDS.PULSE : REFERENCE_KINDS.ANALOG;
    } else {
      const actProf = resolveActiveReferenceProfile();
      if (actProf) activeRefCategory = getReferenceProfileKind(actProf);
    }
    if ($('refProfileStrokeInput')) {
      $('refProfileStrokeInput').value = committedStrokeRaw || '';
    }
    updateStrokeGroupPreview();
    renderRefProfileLibrary();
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
      session.setChannelRoles(r1 === 'auto' ? null : r1, r2 === 'auto' ? null : r2);
      signalMode = hasAnyPulseRole() ? 'pulse' : 'analog';

      session.setProductConfig(getCurrentProductConfigFromDom());
      const activeRef = resolveActiveReferenceProfile();
      session.setReferenceProfile(activeRef);
      session.updateScannerOptions(getCurrentScannerOptionsFromDom());

      currentClueCursorIndex = -1;
      syncPlotOverlayUiButtons();
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      if (selectedCandidate) showCandidateCard(selectedCandidate);
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  }

  $('settingsSaveBtn').onclick = async () => {
    await applyAllSettingsFromModal();
    closeSettings();
  };

  $('settingsFactoryResetBtn').onclick = async () => {
    const keepRefs = savedRefProfiles.slice();
    try {
      localStorage.removeItem(SETTINGS_STORAGE_KEY);
    } catch (_) {}
    applySettingsToDom({ ...FACTORY_DEFAULTS, brand: { ...DEFAULT_BRAND_CONFIG }, referenceProfiles: keepRefs });
    if (session) {
      $('roleCh1').value = 'auto';
      $('roleCh2').value = 'auto';
      await applyAllSettingsFromModal();
    }
    await setAppLanguage(FACTORY_DEFAULTS.lang, { persist: false, force: true });
  };

  // Section 1: Brand & Report Theme live controls + offline HSV/HEX/EyeDropper/WinForms Color Picker
  const hexToHsv = hex => {
    const clean = /^#[0-9a-fA-F]{6}$/.test(String(hex || '').trim()) ? hex.trim() : '#0f172a';
    const r = parseInt(clean.slice(1, 3), 16) / 255;
    const g = parseInt(clean.slice(3, 5), 16) / 255;
    const b = parseInt(clean.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  };
  const hsvToHex = (h, s, v) => {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const to2 = n => Math.max(0, Math.min(255, Math.round((n + m) * 255))).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  };

  let pickerHsv = hexToHsv(brandConfig.headerColor);
  const drawSvCanvas = () => {
    const cv = $('brandSvCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const w = cv.width;
    const h = cv.height;
    ctx.fillStyle = `hsl(${Math.round(pickerHsv.h)}, 100%, 50%)`;
    ctx.fillRect(0, 0, w, h);
    const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
    whiteGrad.addColorStop(0, 'rgba(255,255,255,1)');
    whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = whiteGrad;
    ctx.fillRect(0, 0, w, h);
    const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
    blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
    blackGrad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = blackGrad;
    ctx.fillRect(0, 0, w, h);

    const mk = $('brandSvMarker');
    if (mk) {
      mk.style.left = `${Math.max(0, Math.min(100, pickerHsv.s * 100))}%`;
      mk.style.top = `${Math.max(0, Math.min(100, (1 - pickerHsv.v) * 100))}%`;
    }
    if ($('brandHueSlider')) {
      $('brandHueSlider').value = String(Math.round(pickerHsv.h));
    }
  };
  syncBrandColorPickerVisuals = hex => {
    pickerHsv = hexToHsv(hex);
    drawSvCanvas();
  };
  const closeColorPopover = () => {
    const pop = $('brandColorPopover');
    if (pop) pop.classList.remove('open');
    if ($('brandHeaderColorBtn')) $('brandHeaderColorBtn').setAttribute('aria-expanded', 'false');
  };

  if ($('brandHeaderColorBtn') && $('brandColorPopover')) {
    $('brandHeaderColorBtn').onclick = e => {
      e.stopPropagation();
      const pop = $('brandColorPopover');
      const openNext = !pop.classList.contains('open');
      pop.classList.toggle('open', openNext);
      $('brandHeaderColorBtn').setAttribute('aria-expanded', openNext ? 'true' : 'false');
      if (openNext) {
        pickerHsv = hexToHsv(brandConfig.headerColor);
        drawSvCanvas();
      }
    };
    document.addEventListener('click', e => {
      const pop = $('brandColorPopover');
      if (pop && pop.classList.contains('open') && !e.target.closest('.color-picker-wrap')) {
        closeColorPopover();
      }
    });
  }
  if ($('brandColorDoneBtn')) {
    $('brandColorDoneBtn').onclick = () => closeColorPopover();
  }
  if ($('brandSvCanvas')) {
    const svCv = $('brandSvCanvas');
    let svDragging = false;
    const pickFromEvent = ev => {
      const rect = svCv.getBoundingClientRect();
      const s = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const v = Math.max(0, Math.min(1, 1 - (ev.clientY - rect.top) / Math.max(1, rect.height)));
      pickerHsv = { h: pickerHsv.h, s, v };
      const nextHex = hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v);
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: nextHex });
      applyBrandToUi();
    };
    svCv.addEventListener('pointerdown', ev => {
      svDragging = true;
      svCv.setPointerCapture?.(ev.pointerId);
      pickFromEvent(ev);
    });
    svCv.addEventListener('pointermove', ev => {
      if (svDragging) pickFromEvent(ev);
    });
    const endSvDrag = () => { svDragging = false; };
    svCv.addEventListener('pointerup', endSvDrag);
    svCv.addEventListener('pointercancel', endSvDrag);
  }
  if ($('brandHueSlider')) {
    $('brandHueSlider').oninput = () => {
      pickerHsv = { h: Number($('brandHueSlider').value) || 0, s: pickerHsv.s, v: pickerHsv.v };
      const nextHex = hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v);
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: nextHex });
      applyBrandToUi();
    };
  }
  if ($('brandEyedropperBtn')) {
    if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
      $('brandEyedropperBtn').style.display = '';
      $('brandEyedropperBtn').onclick = async () => {
        try {
          const ed = new window.EyeDropper();
          const res = await ed.open();
          if (res && typeof res.sRGBHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(res.sRGBHex)) {
            brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: res.sRGBHex });
            applyBrandToUi();
          }
        } catch (_) {
          // User pressed ESC / cancelled eyedropper
        }
      };
    }
  }
  if ($('brandWinColorBtn')) {
    if (window.chrome && window.chrome.webview) {
      $('brandWinColorBtn').style.display = '';
      $('brandWinColorBtn').onclick = () => {
        try {
          window.chrome.webview.postMessage({ type: 'pick-color', currentColor: brandConfig.headerColor });
        } catch (_) {}
      };
    }
  }

  if ($('brandCompanyNameInput')) {
    $('brandCompanyNameInput').oninput = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, companyName: $('brandCompanyNameInput').value });
      applyBrandToUi();
    };
  }
  if ($('brandHeaderColorInput')) {
    $('brandHeaderColorInput').oninput = () => {
      let raw = $('brandHeaderColorInput').value.trim();
      if (raw && !raw.startsWith('#')) raw = '#' + raw;
      if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
        brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: raw });
        applyBrandToUi();
      }
    };
    $('brandHeaderColorInput').onblur = () => {
      $('brandHeaderColorInput').value = brandConfig.headerColor.toUpperCase();
    };
  }
  for (const sw of document.querySelectorAll('#brandColorSwatches .color-swatch')) {
    sw.onclick = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: sw.dataset.color });
      applyBrandToUi();
      closeColorPopover();
    };
  }
  if ($('brandResetColorBtn')) {
    $('brandResetColorBtn').onclick = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: DEFAULT_BRAND_CONFIG.headerColor });
      applyBrandToUi();
      closeColorPopover();
    };
  }
  if ($('brandLogoUploadBtn') && $('brandLogoFileInput')) {
    $('brandLogoUploadBtn').onclick = () => $('brandLogoFileInput').click();
    $('brandLogoFileInput').onchange = e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) {
        $('err').textContent =
          appLang === 'en' ? 'Logo file must be 2 MB or smaller.' : 'Logo dosyası 2 MB veya daha küçük olmalıdır.';
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        if (res.startsWith('data:image/')) {
          brandConfig = normalizeLocalBrandConfig({ ...brandConfig, logoDataUrl: res });
          applyBrandToUi();
          persistSettings();
        }
      };
      reader.readAsDataURL(f);
      e.target.value = '';
    };
  }
  if ($('brandLogoClearBtn')) {
    $('brandLogoClearBtn').onclick = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, logoDataUrl: '' });
      applyBrandToUi();
      persistSettings();
    };
  }
  if ($('brandLogoHeightInput')) {
    $('brandLogoHeightInput').oninput = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, logoHeightPx: Number($('brandLogoHeightInput').value) });
      applyBrandToUi();
    };
  }
  if ($('brandShowNameWithLogo')) {
    $('brandShowNameWithLogo').onchange = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, showNameWithLogo: $('brandShowNameWithLogo').checked });
      applyBrandToUi();
    };
  }
  if ($('brandLogoLightBg')) {
    $('brandLogoLightBg').onchange = () => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, logoLightBg: $('brandLogoLightBg').checked });
      applyBrandToUi();
    };
  }

  // Topbar Product / Stroke / Tolerance Live Controls
  async function applyProductConfigQuickUpdate() {
    if (session) {
      session.setProductConfig(getCurrentProductConfigFromDom());
      currentClueCursorIndex = -1;
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      if (selectedCandidate) {
        const refreshed = getAllFindings().find(x => x.id === selectedCandidate.id) || selectedCandidate;
        showCandidateCard(refreshed);
      }
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  }

  const commitStrokeInput = async () => {
    const parsed = parseOptionalPositiveNum($('prodStrokeMm').value);
    committedStrokeRaw = parsed !== null ? String(parsed) : '';
    $('prodStrokeMm').value = committedStrokeRaw;
    syncProdConfirmButtons();
    await applyProductConfigQuickUpdate();
  };

  const commitTolCh1Input = async () => {
    const parsed = parseOptionalPositiveNum($('prodTolCh1Mv').value);
    committedTolCh1Raw = parsed !== null ? String(parsed) : '';
    $('prodTolCh1Mv').value = committedTolCh1Raw;
    syncProdConfirmButtons();
    await applyProductConfigQuickUpdate();
  };

  const commitTolCh2Input = async () => {
    const parsed = parseOptionalPositiveNum($('prodTolCh2Mv').value);
    committedTolCh2Raw = parsed !== null ? String(parsed) : '';
    $('prodTolCh2Mv').value = committedTolCh2Raw;
    syncProdConfirmButtons();
    await applyProductConfigQuickUpdate();
  };

  const handleInlineIconClick = (inp, btn, commitFn) => {
    if (!inp || !btn) return;
    if (btn.dataset.state === 'committed') {
      inp.value = '';
      void commitFn();
    } else if (btn.dataset.state === 'dirty') {
      void commitFn();
    } else {
      inp.focus();
    }
  };

  const sanitizeNumericStrokeInput = inp => {
    if (!inp) return;
    const clean = String(inp.value || '').replace(/\D+/g, '').slice(0, 4);
    if (clean !== inp.value) inp.value = clean;
  };
  $('prodStrokeMm').addEventListener('input', () => {
    sanitizeNumericStrokeInput($('prodStrokeMm'));
    syncProdConfirmButtons();
  });
  $('prodStrokeMm').addEventListener('change', () => {
    sanitizeNumericStrokeInput($('prodStrokeMm'));
    syncProdConfirmButtons();
  });
  $('prodTolCh1Mv').addEventListener('input', syncProdConfirmButtons);
  $('prodTolCh1Mv').addEventListener('change', syncProdConfirmButtons);
  $('prodTolCh2Mv').addEventListener('input', syncProdConfirmButtons);
  $('prodTolCh2Mv').addEventListener('change', syncProdConfirmButtons);
  $('confirmStrokeBtn').onclick = () => handleInlineIconClick($('prodStrokeMm'), $('confirmStrokeBtn'), commitStrokeInput);
  $('confirmTolCh1Btn').onclick = () => handleInlineIconClick($('prodTolCh1Mv'), $('confirmTolCh1Btn'), commitTolCh1Input);
  $('confirmTolCh2Btn').onclick = () => handleInlineIconClick($('prodTolCh2Mv'), $('confirmTolCh2Btn'), commitTolCh2Input);
  $('prodStrokeMm').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitStrokeInput();
    }
  });
  $('prodTolCh1Mv').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitTolCh1Input();
    }
  });
  $('prodTolCh2Mv').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitTolCh2Input();
    }
  });

  if ($('refProfileStrokeInput')) {
    $('refProfileStrokeInput').addEventListener('input', () => {
      sanitizeNumericStrokeInput($('refProfileStrokeInput'));
      updateStrokeGroupPreview();
    });
    $('refProfileStrokeInput').addEventListener('change', () => {
      sanitizeNumericStrokeInput($('refProfileStrokeInput'));
      updateStrokeGroupPreview();
    });
  }

  if ($('refKindAnalogBtn')) {
    $('refKindAnalogBtn').onclick = () => {
      activeRefCategory = REFERENCE_KINDS.ANALOG;
      setRefFeedback('');
      renderRefProfileLibrary();
    };
  }
  if ($('refKindPulseBtn')) {
    $('refKindPulseBtn').onclick = () => {
      activeRefCategory = REFERENCE_KINDS.PULSE;
      setRefFeedback('');
      renderRefProfileLibrary();
    };
  }

  async function addAndActivateReferenceProfiles(profilesList, feedbackMessage) {
    const validItems = Array.isArray(profilesList) ? profilesList.filter(Boolean) : [];
    if (!validItems.length) return;
    for (const item of validItems) {
      savedRefProfiles.push(item);
      if (item.strokeGroupId && getReferenceProfileKind(item) === REFERENCE_KINDS.ANALOG) {
        openRefAccordionIds.add(item.strokeGroupId);
      }
    }
    const lastAdded = validItems[validItems.length - 1];
    activeRefCategory = getReferenceProfileKind(lastAdded);
    selectedRefProfileId = lastAdded.id;
    renderRefProfileLibrary();
    persistSettings();
    if (feedbackMessage) setRefFeedback(feedbackMessage, 'ok');
    if (session) {
      session.setReferenceProfile(lastAdded);
      renderFindingsTab();
      updateMetadataAndHeader();
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    }
  }

  renderPendingRecImportCard = () => {
    const card = $('refPendingImportCard');
    if (!card) return;
    if (!pendingRecImportQueue.length) {
      card.style.display = 'none';
      return;
    }
    const cur = pendingRecImportQueue[0];
    const isPulsePending = cur.profileKind === REFERENCE_KINDS.PULSE;
    const totalLeft = pendingRecImportQueue.length;
    card.style.display = '';
    if ($('refPendingTitleEl')) {
      $('refPendingTitleEl').textContent = isPulsePending
        ? appLang === 'en'
          ? 'Single Encoder Recording Import (Name Confirmation)'
          : 'Tekil Enkoder Kaydı İçe Aktarma (Ad Onayı)'
        : t().refPendingTitle;
    }
    if ($('refPendingImportFile')) {
      $('refPendingImportFile').textContent = totalLeft > 1 ? `${cur.fileName} (+${totalLeft - 1})` : cur.fileName;
    }
    if ($('refPendingNameInput')) {
      $('refPendingNameInput').value = cur.defaultName || '';
    }
    if ($('refPendingStrokeWrap')) {
      $('refPendingStrokeWrap').style.display = isPulsePending ? 'none' : '';
    }
    if ($('refPendingStrokeInput')) {
      $('refPendingStrokeInput').value = isPulsePending ? '' : committedStrokeRaw || '';
    }
    if (isPulsePending && $('refPendingGroupPreview')) {
      $('refPendingGroupPreview').className = 'badge badge-status ref-group-preview';
      $('refPendingGroupPreview').textContent =
        appLang === 'en'
          ? `Square Wave / Encoder${cur.voltageLabel ? ` · ${cur.voltageLabel}` : ''}`
          : `Kare Dalga / Enkoder${cur.voltageLabel ? ` · ${cur.voltageLabel}` : ''}`;
    } else {
      updateStrokeGroupPreview($('refPendingStrokeInput'), $('refPendingGroupPreview'));
    }
    if (!isPulsePending && $('refPendingStrokeInput') && !$('refPendingStrokeInput').value) {
      $('refPendingStrokeInput').focus();
    } else if ($('refPendingNameInput')) {
      $('refPendingNameInput').focus();
      $('refPendingNameInput').select();
    }
  };

  if ($('refPendingStrokeInput')) {
    const syncPendingGroup = () => {
      sanitizeNumericStrokeInput($('refPendingStrokeInput'));
      updateStrokeGroupPreview($('refPendingStrokeInput'), $('refPendingGroupPreview'));
    };
    $('refPendingStrokeInput').addEventListener('input', syncPendingGroup);
    $('refPendingStrokeInput').addEventListener('change', syncPendingGroup);
  }

  if ($('confirmPendingRefImportBtn')) {
    $('confirmPendingRefImportBtn').onclick = async () => {
      if (!pendingRecImportQueue.length) return;
      const cur = pendingRecImportQueue[0];
      const isPulsePending = cur.profileKind === REFERENCE_KINDS.PULSE;
      try {
        setRefFeedback('');
        const rawName = $('refPendingNameInput') ? $('refPendingNameInput').value.trim() : '';
        if (!rawName) {
          if ($('refPendingNameInput')) $('refPendingNameInput').focus();
          throw new Error(
            appLang === 'en'
              ? 'Please enter a Reference Name for this imported recording.'
              : 'İçe aktarılan bu kayıt için bir Referans Adı girin.'
          );
        }
        const rawStroke = $('refPendingStrokeInput') ? $('refPendingStrokeInput').value.trim() : '';
        const strokeMm = isPulsePending ? null : parseOptionalPositiveNum(rawStroke);
        const cfg = { ...getCurrentProductConfigFromDom(), strokeMm };
        const prof = buildReferenceProfileFromSession(cur.tmpSession, {
          ...cfg,
          profileKind: cur.profileKind,
          strokeMm,
          requireStroke: !isPulsePending,
          lang: appLang,
          name: rawName
        });
        pendingRecImportQueue.shift();
        renderPendingRecImportCard();
        await addAndActivateReferenceProfiles(
          [prof],
          isPulsePending
            ? appLang === 'en'
              ? `Saved "${prof.name}" (${formatPulseVoltageClass(prof.pulseStats?.amplitudeV)}) to Square Wave / Encoder.`
              : `"${prof.name}" (${formatPulseVoltageClass(prof.pulseStats?.amplitudeV)}) kaydedildi → Kare Dalga / Enkoder.`
            : appLang === 'en'
              ? `Saved "${prof.name}" (${prof.strokeMm} mm) to group ${getStrokeGroupMeta(prof.strokeMm, 'en')?.label}.`
              : `"${prof.name}" (${prof.strokeMm} mm) kaydedildi → Grup: ${getStrokeGroupMeta(prof.strokeMm, 'tr')?.label}.`
        );
      } catch (err) {
        setRefFeedback(err.message || String(err), 'error');
        if (!isPulsePending && $('refPendingStrokeInput') && !$('refPendingStrokeInput').value.trim()) {
          $('refPendingStrokeInput').focus();
        }
      }
    };
  }

  if ($('cancelPendingRefImportBtn')) {
    $('cancelPendingRefImportBtn').onclick = () => {
      if (pendingRecImportQueue.length) pendingRecImportQueue.shift();
      setRefFeedback('');
      renderPendingRecImportCard();
    };
  }

  // Healthy Reference Profile Library (Analog 4 Stroke Accordions | Square Wave / Pulse Encoder Category)
  $('createRefProfileBtn').onclick = async () => {
    setRefFeedback('');
    if (!session) {
      setRefFeedback(
        appLang === 'en'
          ? 'No active .REC or .CSV recording is open — click "Open File" first, or use "Import" next to this button to pick a file directly.'
          : 'Aktif bir .REC veya .CSV kaydı açık değil — önce üstten "Dosya Aç" ile sağlam bir kayıt yükleyin veya yanındaki "İçe Aktar" ile dosya seçin.',
        'error'
      );
      return;
    }
    try {
      const isPulseTab = activeRefCategory === REFERENCE_KINDS.PULSE;
      const cfg = getCurrentProductConfigFromDom();
      const customName = $('refProfileNameInput') ? $('refProfileNameInput').value.trim() : '';
      const rawStrokeInp = $('refProfileStrokeInput') ? $('refProfileStrokeInput').value.trim() : '';
      const explicitStroke = isPulseTab ? null : parseOptionalPositiveNum(rawStrokeInp);
      const prof = buildReferenceProfileFromSession(session, {
        ...cfg,
        profileKind: activeRefCategory,
        strokeMm: explicitStroke,
        requireStroke: !isPulseTab,
        lang: appLang,
        name: customName || undefined
      });
      if ($('refProfileNameInput')) $('refProfileNameInput').value = '';
      await addAndActivateReferenceProfiles(
        [prof],
        isPulseTab
          ? appLang === 'en'
            ? `Saved "${prof.name}" (${formatPulseVoltageClass(prof.pulseStats?.amplitudeV)}) to Square Wave / Encoder.`
            : `"${prof.name}" (${formatPulseVoltageClass(prof.pulseStats?.amplitudeV)}) kaydedildi → Kare Dalga / Enkoder.`
          : appLang === 'en'
            ? `Saved "${prof.name}" (${prof.strokeMm} mm) to group ${getStrokeGroupMeta(prof.strokeMm, 'en')?.label}.`
            : `"${prof.name}" (${prof.strokeMm} mm) kaydedildi → Grup: ${getStrokeGroupMeta(prof.strokeMm, 'tr')?.label}.`
      );
    } catch (err) {
      setRefFeedback(err.message || String(err), 'error');
      if (activeRefCategory === REFERENCE_KINDS.ANALOG && $('refProfileStrokeInput')) {
        $('refProfileStrokeInput').focus();
      }
    }
  };

  $('importRefProfileBtn').onclick = () => {
    setRefFeedback('');
    if ($('importRefFileInput')) $('importRefFileInput').click();
  };

  $('importRefFileInput').onchange = async e => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    try {
      setRefFeedback('');
      $('err').textContent = '';
      const customName = $('refProfileNameInput') ? $('refProfileNameInput').value.trim() : '';
      const jsonProfiles = [];
      const recQueueItems = [];

      for (const f of files) {
        if (/\.(json|jsonl)$/i.test(f.name)) {
          const parsedEntries = parseImportedReferenceEntries(await f.text(), {
            overrideName: files.length === 1 ? customName : '',
            requireName: true,
            requireStroke: true,
            lang: appLang
          });
          jsonProfiles.push(...parsedEntries);
        } else if (/\.rec$/i.test(f.name) || /\.csv$/i.test(f.name)) {
          const isRec = /\.rec$/i.test(f.name);
          const rec = isRec
            ? parseREC(await f.arrayBuffer(), f.name, { isDemo: false })
            : parseCSV(await f.text(), f.name, { isDemo: false });
          const cfg = { ...getCurrentProductConfigFromDom() };
          const tmpSession = createRecordingSession(rec, {
            blockSize: FIXED_BLOCK_SIZE,
            scannerOptions: getCurrentScannerOptionsFromDom(),
            productConfig: cfg,
            lang: appLang
          });
          const detectedKind = tmpSession.effectiveRoles.includes(CHANNEL_ROLES.PULSE)
            ? REFERENCE_KINDS.PULSE
            : REFERENCE_KINDS.ANALOG;
          // Verify channel baseline extraction succeeds before queuing
          const probeProf = buildReferenceProfileFromSession(tmpSession, {
            ...cfg,
            profileKind: detectedKind,
            strokeMm: detectedKind === REFERENCE_KINDS.ANALOG ? 100 : null,
            requireStroke: false,
            lang: appLang,
            name: f.name
          });
          recQueueItems.push({
            fileName: f.name,
            tmpSession,
            profileKind: detectedKind,
            voltageLabel:
              detectedKind === REFERENCE_KINDS.PULSE && probeProf.pulseStats
                ? formatPulseVoltageClass(probeProf.pulseStats.amplitudeV)
                : '',
            defaultName: f.name.replace(/\.[^.]+$/, '')
          });
        } else {
          throw new Error(
            appLang === 'en'
              ? `Unsupported reference file ("${f.name}"). Use .json, .jsonl, .REC, or .CSV.`
              : `Desteklenmeyen referans dosyası ("${f.name}"). Yalnızca .json, .jsonl, .REC veya .CSV seçin.`
          );
        }
      }

      if (jsonProfiles.length > 0) {
        if ($('refProfileNameInput')) $('refProfileNameInput').value = '';
        await addAndActivateReferenceProfiles(
          jsonProfiles,
          appLang === 'en'
            ? `Imported and stored ${jsonProfiles.length} reference profile(s) automatically.`
            : `${jsonProfiles.length} referans profili otomatik olarak kategorize edilip kaydedildi.`
        );
      }

      if (recQueueItems.length > 0) {
        pendingRecImportQueue.push(...recQueueItems);
        activeRefCategory = recQueueItems[0].profileKind;
        renderRefProfileLibrary();
        renderPendingRecImportCard();
        if (!jsonProfiles.length) {
          const firstIsPulse = recQueueItems[0].profileKind === REFERENCE_KINDS.PULSE;
          setRefFeedback(
            firstIsPulse
              ? appLang === 'en'
                ? 'Encoder recording detected — confirm Reference Name in the box below (no stroke required).'
                : 'Enkoder kaydı algılandı — aşağıdaki onay kutusundan Referans Adını doğrulayıp kaydedin (strok gerekmez).'
              : appLang === 'en'
                ? 'Please confirm Reference Name and Stroke (mm) in the confirmation box below.'
                : 'Aşağıdaki onay kutusundan Referans Adı ve Strok (mm) bilgisini doğrulayıp kaydedin.',
            'ok'
          );
        }
      }
    } catch (err) {
      setRefFeedback(err.message || String(err), 'error');
    } finally {
      e.target.value = '';
    }
  };

  if ($('exportAllRefProfilesBtn')) {
    $('exportAllRefProfilesBtn').onclick = () => {
      if (!savedRefProfiles.length) return;
      const blob = new Blob([exportReferenceLibraryJson(savedRefProfiles)], { type: 'application/json;charset=utf-8' });
      const stamp = new Date().toISOString().slice(0, 10);
      const fname = appLang === 'en' ? `wf_reference_library_${stamp}.json` : `wf_referans_kutuphanesi_${stamp}.json`;
      triggerBlobDownload(blob, fname);
    };
  }

  // Subbar Auto Sensitivity Selector (Hassas / Dengeli / Yüksek Eşik; selecting clears manual Tol limits)
  $('scanModeSelect').onchange = async () => {
    const val = $('scanModeSelect').value;
    lastAutoScanMode = SENSITIVITY_PRESETS[val] ? val : 'balanced';
    committedTolCh1Raw = '';
    committedTolCh2Raw = '';
    if ($('prodTolCh1Mv')) $('prodTolCh1Mv').value = '';
    if ($('prodTolCh2Mv')) $('prodTolCh2Mv').value = '';
    syncProdConfirmButtons();
    if (session) {
      session.setProductConfig(getCurrentProductConfigFromDom());
      session.updateScannerOptions(getCurrentScannerOptionsFromDom());
      currentClueCursorIndex = -1;
      updateMetadataAndHeader();
      renderFindingsTab();
      if (selectedCandidate) {
        const refreshed = getAllFindings().find(x => x.id === selectedCandidate.id) || marks.find(m => m.id === selectedCandidate.id) || selectedCandidate;
        showCandidateCard(refreshed);
      }
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    }
    persistSettings();
  };

  // Unified Selected Region Card Controls (Findings, Reference Deviations, Manual Marks)
  $('candCardCloseBtn').onclick = () => showCandidateCard(null);
  $('candCardGoFindingsBtn').onclick = () => switchTab('findings');
  if ($('candCardVerdictSelect')) {
    $('candCardVerdictSelect').onchange = () => {
      if (!selectedCandidate) return;
      const curNote = $('candCardNoteInput') ? $('candCardNoteInput').value : '';
      setItemNoteAndVerdict(selectedCandidate, $('candCardVerdictSelect').value, curNote);
    };
  }
  if ($('candCardNoteInput')) {
    const syncCardNote = () => {
      if (!selectedCandidate) return;
      const isMan = selectedCandidate.sourceKind === 'manual';
      const curVerdict = isMan && $('candCardVerdictSelect')
        ? $('candCardVerdictSelect').value
        : (selectedCandidate.categoryLabel || 'Otomatik');
      setItemNoteAndVerdict(selectedCandidate, curVerdict, $('candCardNoteInput').value);
    };
    $('candCardNoteInput').addEventListener('input', syncCardNote);
    $('candCardNoteInput').addEventListener('change', syncCardNote);
  }
  $('candCardAddReportBtn').onclick = () => {
    if (!session || !selectedCandidate) return;
    syncItemReportState(selectedCandidate, !isItemInReport(selectedCandidate));
    showCandidateCard(selectedCandidate);
  };
  if ($('candCardDeleteMarkBtn')) {
    $('candCardDeleteMarkBtn').onclick = () => {
      if (!selectedCandidate || selectedCandidate.sourceKind !== 'manual') return;
      deleteManualMarkById(selectedCandidate.id);
    };
  }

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

  // Tab 3 Local Sample Inspector Controls (strictly stay inside Tab 3; row click navigates to Review plot)
  $('reset').onclick = async () => {
    if (!session) return;
    showCandidateCard(null);
    y2range = null;
    await zoomX(session.extent[0], session.extent[1], null);
    await fitY();
  };
  $('goto').onclick = () => inspectFrameInTab3(Number($('frame').value) - 1);
  if ($('frame')) {
    $('frame').addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        inspectFrameInTab3(Number($('frame').value) - 1);
      }
    });
  }
  $('prevFrame').onclick = () => stepFrameInTab3(-1);
  $('nextFrame').onclick = () => stepFrameInTab3(1);
  $('prevClue').onclick = () => stepClue(-1);
  $('nextClue').onclick = () => stepClue(1);

  $('autoY').onclick = () => fitY();
  $('viewDiv').onchange = applyDisplayScale;

  // Global Analysis Signal Mode Single Flip Toggle (Analog <-> Encoder; auto-detected on load, freely switchable anytime without locking channel roles)
  const signalModeBtn = $('signalModeToggleBtn');
  if (signalModeBtn) {
    signalModeBtn.onclick = async () => {
      if (!session) return;
      const nextMode = isPulseSignalMode() ? 'analog' : 'pulse';
      signalMode = nextMode;
      const appliedRoles = session.setSignalMode(nextMode);
      if ($('roleCh1') && $('roleCh2')) {
        const rs = session.roleSuggestion ? session.roleSuggestion.roles : ['unknown', 'unknown'];
        for (let c = 0; c < 2; c++) {
          const el = c === 0 ? $('roleCh1') : $('roleCh2');
          if (appliedRoles[c] === rs[c]) {
            el.value = 'auto';
          } else {
            el.value = appliedRoles[c];
          }
        }
      }
      y2range = null;
      currentClueCursorIndex = -1;
      showCandidateCard(null);
      signalModeBtn.classList.add('just-toggled');
      syncPlotOverlayUiButtons();
      updateMetadataAndHeader();
      renderFindingsTab();
      updateCursorReadout();
      refreshSampleInspectorIfActive();
      await refreshPlotPreservingViewport();
    };
    signalModeBtn.addEventListener('mouseleave', () => {
      signalModeBtn.classList.remove('just-toggled');
    });
  }

  // Compact Lower Mode Single Flip Toggle (Analog or Mixed: dual Fluctuation <-> Outliers | Both-Pulse Encoder: single locked Plateau mV)
  const lowerModeBtn = $('lowerModeToggleBtn');
  if (lowerModeBtn) {
    lowerModeBtn.onclick = () => {
      if (areAllChannelsPulse()) return;
      lowerMode = lowerMode === 'outlier' ? 'variation' : 'outlier';
      y2range = null;
      lowerModeBtn.classList.add('just-toggled');
      syncPlotOverlayUiButtons();
      void refreshPlotPreservingViewport();
      persistSettings();
    };
    lowerModeBtn.addEventListener('mouseleave', () => {
      lowerModeBtn.classList.remove('just-toggled');
    });
  }

  $('toggleBoundsBtn').onclick = () => {
    showFrameBounds = !showFrameBounds;
    syncPlotOverlayUiButtons();
    if (activeTab === 'review') {
      void runWithPlotLock(() => Plotly.relayout('plot', { shapes: buildShapes() }));
    } else {
      plotDirty = true;
    }
    persistSettings();
  };

  $('toggleCluePinsBtn').onclick = () => {
    showCluePins = !showCluePins;
    syncPlotOverlayUiButtons();
    void refreshPlotPreservingViewport();
    persistSettings();
  };
  if ($('toggleRefPinsBtn')) {
    $('toggleRefPinsBtn').onclick = () => {
      showRefPins = !showRefPins;
      syncPlotOverlayUiButtons();
      void refreshPlotPreservingViewport();
      persistSettings();
    };
  }
  if ($('toggleMarkPinsBtn')) {
    $('toggleMarkPinsBtn').onclick = () => {
      showMarkPins = !showMarkPins;
      syncPlotOverlayUiButtons();
      void refreshPlotPreservingViewport();
      persistSettings();
    };
  }
  $('onlyNotableSamples').onchange = () =>
    renderSampleInspector(
      inspectedNeighborhood.frameIndex,
      0,
      SAMPLE_PAGE_SIZE,
      null,
      { pageIndex: 0, autoJumpNotable: true, resetScroll: true }
    );

  // Findings Tab Filters
  if ($('candFilterSource')) $('candFilterSource').onchange = () => renderFindingsTab();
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

  // Unified Marking & Annotations (Point if 1 cursor, Interval if A&B, Visible View if none; syncs plot + report + list)
  const prepareMarkTarget = () => {
    const isEn = appLang === 'en';
    if (cursorA && cursorB) {
      const first = cursorA.nominalTimeSec <= cursorB.nominalTimeSec ? cursorA : cursorB;
      const second = first === cursorA ? cursorB : cursorA;
      pendingMarkTarget = {
        a: first.nominalTimeSec,
        b: second.nominalTimeSec,
        isPoint: Math.abs(second.nominalTimeSec - first.nominalTimeSec) < 1e-9,
        peakX: first.nominalTimeSec,
        peakY: first.voltageV,
        channelIndex: first.channelIndex,
        channel: first.channelIndex === second.channelIndex ? first.channelName : 'CH1+CH2'
      };
      if ($('markTargetBadge')) $('markTargetBadge').textContent = isEn ? 'Cursor A–B Span' : 'A–B İmleç Aralığı';
    } else if (cursorA || cursorB) {
      const c = cursorA || cursorB;
      const tag = cursorA ? 'A' : 'B';
      pendingMarkTarget = {
        a: c.nominalTimeSec,
        b: c.nominalTimeSec,
        isPoint: true,
        peakX: c.nominalTimeSec,
        peakY: c.voltageV,
        channelIndex: c.channelIndex,
        channel: c.channelName
      };
      if ($('markTargetBadge')) $('markTargetBadge').textContent = isEn ? `Single Point (${tag})` : `Tek Nokta (${tag})`;
    } else {
      const midX = (view[0] + view[1]) * 0.5;
      const locMid = session ? locateByNominalX(session.windows, midX) : null;
      const noiseCh = session && normalizeChannelRole(session.effectiveRoles[0]) === CHANNEL_ROLES.NOISE ? 0 : 1;
      const midPt = session && locMid ? session.inspectPoint(noiseCh, locMid.frameIndex, locMid.sampleIndex) : null;
      pendingMarkTarget = {
        a: view[0],
        b: view[1],
        isPoint: false,
        peakX: midX,
        peakY: midPt ? midPt.voltageV : (yrange[0] + yrange[1]) * 0.5,
        channelIndex: noiseCh,
        channel: 'CH1+CH2'
      };
      if ($('markTargetBadge')) $('markTargetBadge').textContent = isEn ? 'Visible Graph Span' : 'Görünür Grafik Aralığı';
    }
  };

  $('mark').onclick = () => {
    if (!session) return;
    prepareMarkTarget();
    $('markForm').classList.toggle('open');
    if ($('markForm').classList.contains('open')) {
      $('markNoteInput').focus();
      $('markNoteInput').select();
    }
  };
  $('addMarkFromFindingsBtn').onclick = async () => {
    if (!session) return;
    await switchTab('review');
    prepareMarkTarget();
    $('markForm').classList.add('open');
    $('markNoteInput').focus();
    $('markNoteInput').select();
  };
  $('markCancelBtn').onclick = () => {
    $('markForm').classList.remove('open');
  };
  $('markSaveBtn').onclick = async () => {
    if (!session) return;
    if (!pendingMarkTarget) prepareMarkTarget();
    const tgt = pendingMarkTarget;
    const note = $('markNoteInput').value.trim() || t().markNoteDefault;
    const verdictRaw = $('markVerdict').value;
    const verdict = (t().options.markVerdict && t().options.markVerdict[verdictRaw]) || verdictRaw;
    const locStart = locateByNominalX(session.windows, tgt.a);
    const locEnd = locateByNominalX(session.windows, tgt.b);
    const stStats = session.computeVisibleStats(tgt.channelIndex, [tgt.a, Math.max(tgt.a + 1e-6, tgt.b)], false);
    const devMv = stStats ? stStats.deltaMv : 0;

    // Optional Wiper position context for manual mark
    let posEst = null;
    const wIdx = normalizeChannelRole(session.effectiveRoles[0]) === CHANNEL_ROLES.WIPER
      ? 0
      : normalizeChannelRole(session.effectiveRoles[1]) === CHANNEL_ROLES.WIPER
        ? 1
        : null;
    if (wIdx !== null && locStart) {
      const wPt = session.inspectPoint(wIdx, locStart.frameIndex, locStart.sampleIndex);
      if (wPt) {
        const p = session.computeWiperPosition(wPt.voltageV, appLang);
        if (p && p.pctStroke !== null) {
          posEst = {
            displayText: p.label,
            reliabilityLabel: appLang === 'en' ? 'Observed cursor/window point' : 'Gözlenen konum noktası'
          };
        }
      }
    }

    const newMark = {
      id: `mark-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceKind: 'manual',
      isPoint: Boolean(tgt.isPoint),
      a: tgt.a,
      b: tgt.b,
      peakX: tgt.peakX,
      peakY: tgt.peakY,
      channelIndex: tgt.channelIndex,
      channel: tgt.channel || 'CH1+CH2',
      channelRole: normalizeChannelRole(session.effectiveRoles[tgt.channelIndex]),
      measuredDeviationMv: devMv,
      positionEst: posEst,
      startFrame: locStart ? locStart.frameNumber : '',
      startSample: locStart ? locStart.sampleNumber : '',
      endFrame: locEnd ? locEnd.frameNumber : '',
      endSample: locEnd ? locEnd.sampleNumber : '',
      axisType: 'nominal_time_s',
      verdict,
      note
    };
    marks.push(newMark);
    if ($('markIncludeReport') && $('markIncludeReport').checked) {
      syncItemReportState(newMark, true);
    }
    $('markForm').classList.remove('open');
    updateMetadataAndHeader();
    renderFindingsTab();
    if (activeTab === 'review') {
      await runWithPlotLock(() => Plotly.react('plot', buildTraces(), buildPlotLayout(), PLOTLY_CONFIG));
    } else {
      plotDirty = true;
    }
  };

  if ($('clearAllMarksBtn')) {
    $('clearAllMarksBtn').onclick = () => {
      if (!marks.length) return;
      marks = [];
      reportItems = reportItems.filter(it => !String(it.key || '').startsWith('mark:'));
      if (selectedCandidate && selectedCandidate.sourceKind === 'manual') {
        showCandidateCard(null);
      }
      updateReportQueueButtons();
      updateMetadataAndHeader();
      renderFindingsTab();
      refreshPlotOrMarkDirty();
    };
  }

  // Unified Notes & Findings CSV Export (Manual Marks + Technician-annotated Auto Findings/Ref Deviations)
  const triggerNotesExport = () => {
    if (!session) return;
    const annotatedFindings = [];
    for (const f of getAllFindings()) {
      const ann = findingAnnotations.get(f.id);
      if (ann && ann.note && ann.note.trim()) {
        annotatedFindings.push({
          a: f.startX,
          b: f.endX,
          startFrame: f.frameNumber,
          startSample: f.startSampleNumber,
          endFrame: f.frameNumber,
          endSample: f.endSampleNumber,
          verdict: f.categoryLabel || ann.verdict || 'Otomatik',
          note: ann.note.trim()
        });
      }
    }
    const csvContent = exportAnnotationsCSV(session, [...marks, ...annotatedFindings]);
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.recording.name.replace(/\.[^.]+$/, '')}_inceleme_notlari.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('exportNotesBtn').onclick = triggerNotesExport;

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
      const ann = selectedCandidate ? getItemNoteAndVerdict(selectedCandidate) : null;
      const selMark =
        marks.find(m => selectedCandidate && m.a <= selectedCandidate.endX && m.b >= selectedCandidate.startX) || null;
      const evNote =
        ann && ann.note
          ? `${ann.verdict}: ${ann.note}`
          : selMark
            ? `${selMark.verdict}: ${selMark.note}`
            : '';
      const model = buildEvidenceModel(session, {
        scope,
        selectedFinding: scope === 'selected' ? selectedCandidate : null,
        visibleRange: view.slice(),
        lowerMode,
        cursorA,
        cursorB,
        userNote: evNote,
        brand: brandConfig,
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

  const autoFillReportItems = ({ replace = false } = {}) => {
    if (!session || !session.candidateScan) return 0;
    if (replace) reportItems = [];
    const MAX_AUTO_ITEMS = 12;
    const scan = session.candidateScan;
    const coveredFindingIds = new Set();
    const tierRank = tier => (tier === 'high' ? 0 : tier === 'medium' ? 1 : 2);

    // 1. Add spatial repeat groups first (highest priority & largest deviation first)
    const sgs = (scan.spatialGroups || [])
      .slice()
      .sort((a, b) => tierRank(a.priorityTier) - tierRank(b.priorityTier) || (b.maxDeviationMv || 0) - (a.maxDeviationMv || 0));
    for (const sg of sgs) {
      if (reportItems.length >= MAX_AUTO_ITEMS) break;
      const key = `sg:${sg.id}`;
      for (const fid of sg.findingIds || []) coveredFindingIds.add(fid);
      if (reportItems.some(it => it.key === key)) continue;
      const rep = (sg.originalRanges || [])[0];
      const noteParts = [];
      for (const fid of sg.findingIds || []) {
        const ann = findingAnnotations.get(fid);
        if (ann && (ann.note || (ann.verdict && ann.verdict !== 'İnceleme Adayı'))) {
          const txt = ann.note ? `${ann.verdict}: ${ann.note}` : ann.verdict;
          if (!noteParts.includes(txt)) noteParts.push(txt);
        }
      }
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
        note: noteParts.join(' · ')
      });
    }

    // 2. Add standalone / unlocated automatic findings & localized reference deviations not already covered
    const extraFindings = (scan.findings || [])
      .filter(f => !f.isSustainedSummary && !coveredFindingIds.has(f.id) && (f.priorityTier === 'high' || f.priorityTier === 'medium' || f.sourceKind === 'reference'))
      .sort((a, b) => tierRank(a.priorityTier) - tierRank(b.priorityTier) || (b.measuredDeviationMv || 0) - (a.measuredDeviationMv || 0));
    for (const f of extraFindings) {
      if (reportItems.length >= MAX_AUTO_ITEMS) break;
      const key = `f:${f.id}`;
      if (reportItems.some(it => it.key === key)) continue;
      const ann = findingAnnotations.get(f.id);
      const noteVal = ann && ann.note
        ? (ann.verdict && ann.verdict !== 'İnceleme Adayı' ? `${ann.verdict}: ${ann.note}` : ann.note)
        : (ann && ann.verdict && ann.verdict !== 'İnceleme Adayı' ? ann.verdict : '');
      reportItems.push({
        key,
        kind: 'temporal',
        findingId: f.id,
        channelIndex: f.channelIndex,
        startX: f.startX,
        endX: f.endX,
        startFrame: f.frameNumber,
        startSample: f.startSampleNumber,
        endSample: f.endSampleNumber,
        title: f.categoryLabel,
        note: noteVal
      });
    }

    // 3. Add manual gold marks preserving verdict + note
    for (const m of marks) {
      if (reportItems.length >= MAX_AUTO_ITEMS) break;
      const key = `mark:${m.id}`;
      if (reportItems.some(it => it.key === key)) continue;
      const pA = locateByNominalX(session.windows, m.a);
      const pB = locateByNominalX(session.windows, m.b);
      const noteText = m.note ? `${m.verdict}: ${m.note}` : m.verdict;
      reportItems.push({
        key,
        kind: 'manual',
        channelIndex: m.channelIndex ?? 0,
        startX: m.a,
        endX: m.b,
        startFrame: pA ? pA.frameIndex + 1 : 1,
        startSample: pA ? pA.sampleIndex + 1 : 1,
        endFrame: pB ? pB.frameIndex + 1 : session.recording.frames.length,
        endSample: pB ? pB.sampleIndex + 1 : 1600,
        title: m.verdict || (appLang === 'en' ? 'Manual Mark' : 'Manuel İşaret'),
        note: noteText || ''
      });
    }

    updateReportQueueButtons();
    return reportItems.length;
  };

  const buildSuggestedReportFilename = () => {
    const rawSerial = $('reportSerialInput') ? $('reportSerialInput').value.trim() : '';
    const fallbackBase = session && session.recording ? session.recording.name.replace(/\.[^.]+$/, '') : 'Waveform';
    const slug = (rawSerial || fallbackBase)
      .replace(/[^a-zA-Z0-9_\u00C0-\u024F-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 72) || 'Waveform';
    return appLang === 'en' ? `${slug}_Technical_Report_EN.pdf` : `${slug}_Teknik_Rapor_TR.pdf`;
  };

  const setReportModalAlert = msg => {
    const al = $('reportModalAlert');
    if (!al) return;
    if (msg) {
      al.textContent = `⚠ ${msg}`;
      al.style.display = 'block';
    } else {
      al.textContent = '';
      al.style.display = 'none';
    }
  };

  // Interactive Offline Finding Photo Crop & Compress Editor (TASK-0020)
  const photoCropBackdrop = $('photoCropModalBackdrop');
  const photoCropCanvas = $('photoCropCanvas');
  const photoFileInput = $('reportPhotoFileInput');
  let photoPickTargetIdx = -1;
  let cropSession = null; // { itemIdx, img, objUrl, ownsObjUrl, fileName, originalByteLength, presetId, zoom, panX, panY, rotationDeg, compressionMode, lastRect, sizeTimer }

  const revokeItemOrigPhotoUrl = item => {
    if (item && item._origPhotoObjUrl) {
      try { URL.revokeObjectURL(item._origPhotoObjUrl); } catch (_) {}
      delete item._origPhotoObjUrl;
      delete item._origPhotoMeta;
    }
  };

  const getCropStageDims = presetId => {
    if (presetId === '16:9') return { w: 496, h: 279 };
    if (presetId === '1:1') return { w: 336, h: 336 };
    return { w: 448, h: 336 }; // 4:3 default
  };

  const updatePhotoCropSizeBadge = () => {
    if (!cropSession || !$('photoCropSizeBadge')) return;
    try {
      const res = exportCompressedCroppedPhoto(cropSession.img, cropSession.presetId, {
        zoom: cropSession.zoom,
        panX: cropSession.panX,
        panY: cropSession.panY,
        rotationDeg: cropSession.rotationDeg,
        compressionMode: cropSession.compressionMode,
        originalByteLength: cropSession.originalByteLength
      });
      const outSz = formatPhotoByteSize(res.byteLength);
      if (cropSession.originalByteLength && cropSession.originalByteLength > res.byteLength) {
        const origSz = formatPhotoByteSize(cropSession.originalByteLength);
        const savedPct = Math.max(0, Math.round((1 - res.byteLength / cropSession.originalByteLength) * 100));
        $('photoCropSizeBadge').textContent =
          `${res.width}×${res.height} px · ${origSz} → ~${outSz}` +
          (savedPct >= 5 ? (appLang === 'en' ? ` (-${savedPct}%)` : ` (-%${savedPct})`) : '');
      } else {
        $('photoCropSizeBadge').textContent = `${res.width}×${res.height} px · ~${outSz}`;
      }
    } catch (_) {
      const p = getPhotoCropPreset(cropSession.presetId);
      $('photoCropSizeBadge').textContent = `${p.outWidth}×${p.outHeight} px`;
    }
  };

  const schedulePhotoCropSizeBadge = () => {
    if (!cropSession) return;
    if (cropSession.sizeTimer) clearTimeout(cropSession.sizeTimer);
    cropSession.sizeTimer = setTimeout(() => {
      if (cropSession) {
        cropSession.sizeTimer = null;
        updatePhotoCropSizeBadge();
      }
    }, 120);
  };

  const renderPhotoCropStage = ({ immediateSize = false } = {}) => {
    if (!cropSession || !photoCropCanvas) return;
    const dims = getCropStageDims(cropSession.presetId);
    photoCropCanvas.style.width = `${dims.w}px`;
    photoCropCanvas.style.height = `${dims.h}px`;
    cropSession.lastRect = renderCroppedPhotoToCanvas(cropSession.img, photoCropCanvas, cropSession.presetId, {
      zoom: cropSession.zoom,
      panX: cropSession.panX,
      panY: cropSession.panY,
      rotationDeg: cropSession.rotationDeg,
      previewWidth: dims.w,
      previewHeight: dims.h
    });
    if ($('photoCropZoomSlider')) $('photoCropZoomSlider').value = String(cropSession.zoom.toFixed(2));
    if ($('photoCropZoomVal')) $('photoCropZoomVal').textContent = `${cropSession.zoom.toFixed(2)}×`;
    if ($('photoCropQualitySelect')) $('photoCropQualitySelect').value = cropSession.compressionMode;
    document.querySelectorAll('#photoCropPresetGroup .photo-crop-preset-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === cropSession.presetId);
    });
    if (immediateSize) updatePhotoCropSizeBadge();
    else schedulePhotoCropSizeBadge();
  };

  const closePhotoCropModal = ({ keepOrigUrl = false } = {}) => {
    if (cropSession) {
      if (cropSession.sizeTimer) clearTimeout(cropSession.sizeTimer);
      if (!keepOrigUrl && cropSession.ownsObjUrl && cropSession.objUrl) {
        try { URL.revokeObjectURL(cropSession.objUrl); } catch (_) {}
      }
      cropSession = null;
    }
    if (photoCropBackdrop) {
      photoCropBackdrop.classList.remove('open');
      photoCropBackdrop.setAttribute('aria-hidden', 'true');
    }
  };

  const openPhotoCropperWithSource = (itemIdx, srcOpts) => {
    const rawRef = reportItems[itemIdx];
    if (!rawRef || !photoCropBackdrop) return;
    const img = new Image();
    img.onload = () => {
      closePhotoCropModal({ keepOrigUrl: true });
      const prevMeta = srcOpts.reuseMeta || {};
      cropSession = {
        itemIdx,
        img,
        objUrl: srcOpts.objUrl || null,
        ownsObjUrl: Boolean(srcOpts.ownsObjUrl),
        fileName: srcOpts.fileName || prevMeta.fileName || '',
        originalByteLength: srcOpts.originalByteLength || prevMeta.originalByteLength || 0,
        presetId: prevMeta.presetId || '4:3',
        zoom: Number.isFinite(Number(prevMeta.zoom)) ? Number(prevMeta.zoom) : 1,
        panX: Number.isFinite(Number(prevMeta.panX)) ? Number(prevMeta.panX) : 0,
        panY: Number.isFinite(Number(prevMeta.panY)) ? Number(prevMeta.panY) : 0,
        rotationDeg: Number.isFinite(Number(prevMeta.rotationDeg)) ? Number(prevMeta.rotationDeg) : 0,
        compressionMode: prevMeta.compressionMode || 'balanced',
        lastRect: null,
        sizeTimer: null
      };
      if ($('photoCropCaptionInput')) {
        $('photoCropCaptionInput').value = prevMeta.caption !== undefined ? prevMeta.caption : (rawRef.photo?.caption || '');
      }
      renderPhotoCropStage({ immediateSize: true });
      photoCropBackdrop.classList.add('open');
      photoCropBackdrop.setAttribute('aria-hidden', 'false');
    };
    img.onerror = () => {
      if (srcOpts.ownsObjUrl && srcOpts.objUrl) {
        try { URL.revokeObjectURL(srcOpts.objUrl); } catch (_) {}
      }
      setReportModalAlert(
        appLang === 'en'
          ? 'Could not decode selected image. Please choose a valid JPG, PNG, WebP, or BMP photo.'
          : 'Seçilen görsel okunamadı. Lütfen geçerli bir JPG, PNG, WebP veya BMP fotoğraf seçin.'
      );
    };
    img.src = srcOpts.imageSrc;
  };

  const triggerPhotoPickerForItem = itemIdx => {
    photoPickTargetIdx = itemIdx;
    if (photoFileInput) {
      photoFileInput.value = '';
      photoFileInput.click();
    }
  };

  if (photoFileInput) {
    photoFileInput.onchange = () => {
      const f = photoFileInput.files && photoFileInput.files[0];
      photoFileInput.value = '';
      if (!f || photoPickTargetIdx < 0 || !reportItems[photoPickTargetIdx]) return;
      if (f.size > 25 * 1024 * 1024) {
        setReportModalAlert(
          appLang === 'en'
            ? 'Selected image exceeds 25 MB limit.'
            : 'Seçilen fotoğraf 25 MB sınırını aşıyor.'
        );
        return;
      }
      setReportModalAlert('');
      const objUrl = URL.createObjectURL(f);
      const prevPhoto = reportItems[photoPickTargetIdx].photo;
      openPhotoCropperWithSource(photoPickTargetIdx, {
        imageSrc: objUrl,
        objUrl,
        ownsObjUrl: true,
        fileName: f.name,
        originalByteLength: f.size,
        reuseMeta: {
          presetId: prevPhoto?.presetId || '4:3',
          compressionMode: prevPhoto?.compressionMode || 'balanced',
          caption: prevPhoto?.caption || ''
        }
      });
    };
  }

  // Interactive drag-to-pan + wheel zoom inside the Crop Stage
  if (photoCropCanvas) {
    let cropDrag = null;
    photoCropCanvas.addEventListener('mousedown', e => {
      if (!cropSession || e.button !== 0) return;
      e.preventDefault();
      cropDrag = {
        startX: e.clientX,
        startY: e.clientY,
        startPanX: cropSession.panX,
        startPanY: cropSession.panY
      };
      photoCropCanvas.classList.add('is-dragging');
    });
    window.addEventListener('mousemove', e => {
      if (!cropDrag || !cropSession || !cropSession.lastRect) return;
      const r = cropSession.lastRect;
      const cRect = photoCropCanvas.getBoundingClientRect();
      const dxPx = e.clientX - cropDrag.startX;
      const dyPx = e.clientY - cropDrag.startY;
      // Moving mouse right pulls image right -> source crop window moves left (negative sx)
      const dxSrc = -(dxPx / Math.max(1, cRect.width)) * r.sw;
      const dySrc = -(dyPx / Math.max(1, cRect.height)) * r.sh;
      if (r.maxTravelX > 1e-3) {
        cropSession.panX = Math.max(-1, Math.min(1, cropDrag.startPanX + dxSrc / (r.maxTravelX * 0.5)));
      }
      if (r.maxTravelY > 1e-3) {
        cropSession.panY = Math.max(-1, Math.min(1, cropDrag.startPanY + dySrc / (r.maxTravelY * 0.5)));
      }
      renderPhotoCropStage({ immediateSize: false });
    });
    window.addEventListener('mouseup', () => {
      if (cropDrag) {
        cropDrag = null;
        photoCropCanvas.classList.remove('is-dragging');
      }
    });
    photoCropCanvas.addEventListener(
      'wheel',
      e => {
        if (!cropSession) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        cropSession.zoom = Math.max(1, Math.min(5, Number((cropSession.zoom + delta).toFixed(2))));
        renderPhotoCropStage({ immediateSize: false });
      },
      { passive: false }
    );
  }

  document.querySelectorAll('#photoCropPresetGroup .photo-crop-preset-btn').forEach(btn => {
    btn.onclick = () => {
      if (!cropSession) return;
      cropSession.presetId = btn.dataset.preset || '4:3';
      renderPhotoCropStage({ immediateSize: true });
    };
  });
  if ($('photoCropZoomSlider')) {
    $('photoCropZoomSlider').oninput = () => {
      if (!cropSession) return;
      cropSession.zoom = Math.max(1, Math.min(5, Number($('photoCropZoomSlider').value) || 1));
      renderPhotoCropStage({ immediateSize: false });
    };
  }
  if ($('photoCropZoomInBtn')) {
    $('photoCropZoomInBtn').onclick = () => {
      if (!cropSession) return;
      cropSession.zoom = Math.max(1, Math.min(5, Number((cropSession.zoom + 0.25).toFixed(2))));
      renderPhotoCropStage({ immediateSize: true });
    };
  }
  if ($('photoCropZoomOutBtn')) {
    $('photoCropZoomOutBtn').onclick = () => {
      if (!cropSession) return;
      cropSession.zoom = Math.max(1, Math.min(5, Number((cropSession.zoom - 0.25).toFixed(2))));
      renderPhotoCropStage({ immediateSize: true });
    };
  }
  if ($('photoCropRotateBtn')) {
    $('photoCropRotateBtn').onclick = () => {
      if (!cropSession) return;
      cropSession.rotationDeg = (cropSession.rotationDeg + 90) % 360;
      cropSession.panX = 0;
      cropSession.panY = 0;
      renderPhotoCropStage({ immediateSize: true });
    };
  }
  if ($('photoCropResetBtn')) {
    $('photoCropResetBtn').onclick = () => {
      if (!cropSession) return;
      cropSession.zoom = 1;
      cropSession.panX = 0;
      cropSession.panY = 0;
      cropSession.rotationDeg = 0;
      renderPhotoCropStage({ immediateSize: true });
    };
  }
  if ($('photoCropQualitySelect')) {
    $('photoCropQualitySelect').onchange = () => {
      if (!cropSession) return;
      cropSession.compressionMode = $('photoCropQualitySelect').value || 'balanced';
      renderPhotoCropStage({ immediateSize: true });
    };
  }
  if ($('photoCropPickOtherBtn')) {
    $('photoCropPickOtherBtn').onclick = () => {
      if (!cropSession) return;
      triggerPhotoPickerForItem(cropSession.itemIdx);
    };
  }
  if ($('photoCropApplyBtn')) {
    $('photoCropApplyBtn').onclick = () => {
      if (!cropSession) return;
      const targetItem = reportItems[cropSession.itemIdx];
      if (!targetItem) {
        closePhotoCropModal();
        return;
      }
      const caption = $('photoCropCaptionInput') ? $('photoCropCaptionInput').value.trim() : '';
      const compressed = exportCompressedCroppedPhoto(cropSession.img, cropSession.presetId, {
        zoom: cropSession.zoom,
        panX: cropSession.panX,
        panY: cropSession.panY,
        rotationDeg: cropSession.rotationDeg,
        compressionMode: cropSession.compressionMode,
        originalByteLength: cropSession.originalByteLength,
        caption,
        fileName: cropSession.fileName
      });
      if (compressed) {
        if (cropSession.ownsObjUrl && cropSession.objUrl) {
          if (targetItem._origPhotoObjUrl && targetItem._origPhotoObjUrl !== cropSession.objUrl) {
            try { URL.revokeObjectURL(targetItem._origPhotoObjUrl); } catch (_) {}
          }
          targetItem._origPhotoObjUrl = cropSession.objUrl;
        }
        targetItem._origPhotoMeta = {
          fileName: cropSession.fileName,
          originalByteLength: cropSession.originalByteLength,
          presetId: cropSession.presetId,
          zoom: cropSession.zoom,
          panX: cropSession.panX,
          panY: cropSession.panY,
          rotationDeg: cropSession.rotationDeg,
          compressionMode: cropSession.compressionMode,
          caption
        };
        targetItem.photo = compressed;
      }
      closePhotoCropModal({ keepOrigUrl: true });
      renderReportModalContent();
    };
  }
  if ($('photoCropCancelBtn')) $('photoCropCancelBtn').onclick = () => closePhotoCropModal();
  if ($('closePhotoCropTopBtn')) $('closePhotoCropTopBtn').onclick = () => closePhotoCropModal();
  if (photoCropBackdrop) {
    photoCropBackdrop.onclick = e => {
      if (e.target === photoCropBackdrop) closePhotoCropModal();
    };
  }

  const renderReportModalContent = () => {
    const isEn = appLang === 'en';
    $('reportModalTitle').textContent = isEn
      ? '📑 Technical Waveform Inspection Report Builder'
      : '📑 Teknik İnceleme Raporu Hazırlama';

    if (!session) {
      const noRecMsg = t().reportNoSessionMsg;
      setReportModalAlert(noRecMsg);
      $('reportProductSummaryBar').textContent = isEn
        ? 'No recording loaded — open a .REC or .CSV file to build a technical report.'
        : 'Aktif kayıt yüklü değil — teknik rapor hazırlamak için önce bir .REC veya .CSV dosyası açın.';
      const listEl = $('reportItemsList');
      if (listEl) {
        listEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'hint';
        empty.style.padding = '12px';
        empty.textContent = noRecMsg;
        listEl.append(empty);
      }
      updateReportQueueButtons();
      return;
    }

    setReportModalAlert('');
    const model = buildInspectionReportModel(session, reportItems, {
      lang: appLang,
      assessment: $('reportAssessmentSelect').value,
      technicianName: $('reportTechnicianInput').value,
      technicianNote: $('reportTechNoteInput').value,
      brand: brandConfig
    });

    $('reportProductSummaryBar').textContent = isEn
      ? `${model.fileName} · Model / Serial: ${model.product.modelSerialPart} · Stroke: ${model.product.strokePart} · Output: ${model.product.rangeText}`
      : `${model.fileName} · Model / Seri: ${model.product.modelSerialPart} · Strok: ${model.product.strokePart} · Çıkış: ${model.product.rangeText}`;

    const listEl = $('reportItemsList');
    listEl.replaceChildren();
    if (model.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.padding = '12px';
      empty.textContent = isEn
        ? 'No inspection items selected yet. Click "✨ Auto-Fill Findings" or "+ Add Active Plot Range", or generate an overview-only PDF.'
        : 'Henüz rapora bulgu eklenmedi. "✨ Bulguları Otomatik Doldur" veya "+ Aktif Grafik Bölgesini Ekle" tuşunu kullanabilir ya da genel özet raporu alabilirsiniz.';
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
        rm.textContent = isEn ? 'Remove' : 'Kaldır';
        rm.onclick = () => {
          revokeItemOrigPhotoUrl(reportItems[idx]);
          reportItems.splice(idx, 1);
          updateReportQueueButtons();
          if (selectedCandidate) showCandidateCard(selectedCandidate);
          renderReportModalContent();
        };
        top.append(title, rm);

        const sub = document.createElement('div');
        sub.className = 'hint';
        const passPart =
          it.passCountLabel || formatPassCountLabelText(it.passStatus || 'undetermined', it.passCount, appLang);
        const evUnit = isEn ? 'events' : 'olay';
        sub.textContent =
          `${it.positionLabel} · ${it.maxDeviationMv.toFixed(0)} mV · ${it.occurrenceCount} ${evUnit} / ${passPart} (${it.reliabilityLabel})`;

        const noteInp = document.createElement('input');
        noteInp.type = 'text';
        noteInp.placeholder = isEn
          ? 'Optional descriptive note for this finding...'
          : 'Bu bulgu için isteğe bağlı açıklama notu...';
        noteInp.value = rawRef.note || '';
        noteInp.onchange = () => {
          rawRef.note = noteInp.value;
        };

        // Per-finding optional photo attachment & preset cropper strip
        const photoBar = document.createElement('div');
        photoBar.className = 'report-item-photo-bar';
        if (rawRef.photo && rawRef.photo.dataUrl) {
          const prevWrap = document.createElement('div');
          prevWrap.className = 'report-item-photo-preview';
          const thumb = document.createElement('img');
          thumb.className = 'report-item-photo-thumb';
          thumb.src = rawRef.photo.dataUrl;
          thumb.alt = rawRef.photo.caption || rawRef.photo.fileName || 'Finding photo';
          const pMeta = document.createElement('div');
          pMeta.className = 'report-item-photo-meta';
          const szLine = document.createElement('span');
          szLine.textContent = `${rawRef.photo.presetId} · ${rawRef.photo.width}×${rawRef.photo.height} · ${formatPhotoByteSize(rawRef.photo.byteLength)}`;
          pMeta.append(szLine);
          if (rawRef.photo.caption) {
            const capEl = document.createElement('span');
            capEl.className = 'photo-cap';
            capEl.textContent = rawRef.photo.caption;
            capEl.title = rawRef.photo.caption;
            pMeta.append(capEl);
          }
          prevWrap.append(thumb, pMeta);

          const pBtns = document.createElement('div');
          pBtns.className = 'row';
          pBtns.style.gap = '4px';

          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'sm report-photo-edit-btn';
          editBtn.textContent = isEn ? '✂ Crop' : '✂ Düzenle';
          editBtn.onclick = () => {
            const srcUrl = rawRef._origPhotoObjUrl || rawRef.photo.dataUrl;
            openPhotoCropperWithSource(idx, {
              imageSrc: srcUrl,
              objUrl: rawRef._origPhotoObjUrl || null,
              ownsObjUrl: false,
              fileName: rawRef._origPhotoMeta?.fileName || rawRef.photo.fileName || '',
              originalByteLength: rawRef._origPhotoMeta?.originalByteLength || rawRef.photo.originalByteLength || rawRef.photo.byteLength,
              reuseMeta: rawRef._origPhotoMeta || {
                presetId: rawRef.photo.presetId,
                compressionMode: rawRef.photo.compressionMode,
                caption: rawRef.photo.caption
              }
            });
          };

          const repBtn = document.createElement('button');
          repBtn.type = 'button';
          repBtn.className = 'sm report-photo-replace-btn';
          repBtn.textContent = isEn ? '🔄 Replace' : '🔄 Değiştir';
          repBtn.onclick = () => triggerPhotoPickerForItem(idx);

          const delPhotoBtn = document.createElement('button');
          delPhotoBtn.type = 'button';
          delPhotoBtn.className = 'sm report-photo-remove-btn';
          delPhotoBtn.textContent = '✕';
          delPhotoBtn.title = isEn ? 'Remove attached photo' : 'Ekli fotoğrafı kaldır';
          delPhotoBtn.onclick = () => {
            revokeItemOrigPhotoUrl(rawRef);
            delete rawRef.photo;
            renderReportModalContent();
          };

          pBtns.append(editBtn, repBtn, delPhotoBtn);
          photoBar.append(prevWrap, pBtns);
        } else {
          const addPhotoBtn = document.createElement('button');
          addPhotoBtn.type = 'button';
          addPhotoBtn.className = 'sm report-photo-add-btn';
          addPhotoBtn.textContent = isEn ? '📷 Attach Photo' : '📷 Fotoğraf Ekle';
          addPhotoBtn.onclick = () => triggerPhotoPickerForItem(idx);
          const pHint = document.createElement('span');
          pHint.className = 'hint';
          pHint.style.margin = '0';
          pHint.textContent = isEn
            ? 'Optional (auto preset crop & JPEG compression)'
            : 'İsteğe bağlı (öntanımlı oran kırpma & sıkıştırma)';
          photoBar.append(addPhotoBtn, pHint);
        }

        card.append(top, sub, noteInp, photoBar);
        listEl.append(card);
      });
    }
    updateReportQueueButtons();
  };

  const openReportModal = () => {
    if (session && reportItems.length === 0) {
      autoFillReportItems();
    }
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
  $('addVisibleToReportBtn').onclick = () => addVisibleRangeToReport();
  if ($('reportAutoFillBtn')) {
    $('reportAutoFillBtn').onclick = () => {
      if (!session) {
        setReportModalAlert(t().reportNoSessionMsg);
        return;
      }
      autoFillReportItems({ replace: false });
      renderReportModalContent();
    };
  }
  $('reportAddCurrentViewBtn').onclick = () => {
    if (!session) {
      setReportModalAlert(t().reportNoSessionMsg);
      return;
    }
    addVisibleRangeToReport();
    renderReportModalContent();
  };
  $('reportClearItemsBtn').onclick = () => {
    if (Array.isArray(reportItems)) {
    for (const ri of reportItems) {
      if (ri && ri._origPhotoObjUrl) {
        try { URL.revokeObjectURL(ri._origPhotoObjUrl); } catch (_) {}
      }
    }
  }
  reportItems = [];
    if (selectedCandidate) showCandidateCard(selectedCandidate);
    renderReportModalContent();
  };
  $('reportGeneratePdfBtn').onclick = async () => {
    if (!session) {
      setReportModalAlert(t().reportNoSessionMsg);
      const bodyEl = $('reportModal') ? $('reportModal').querySelector('.modal-body') : null;
      if (bodyEl) bodyEl.scrollTop = 0;
      return;
    }
    setReportModalAlert('');
    const genBtn = $('reportGeneratePdfBtn');
    const prevText = genBtn ? genBtn.textContent : '';
    try {
      $('err').textContent = '';
      if (genBtn) {
        genBtn.disabled = true;
        genBtn.textContent = appLang === 'en' ? '⏳ Preparing PDF...' : '⏳ PDF Hazırlanıyor...';
      }
      const model = buildInspectionReportModel(session, reportItems, {
        lang: appLang,
        assessment: $('reportAssessmentSelect').value,
        technicianName: $('reportTechnicianInput').value,
        technicianNote: $('reportTechNoteInput').value,
        brand: brandConfig
      });
      const printRoot = $('printReportRoot');
      const suggestedName = buildSuggestedReportFilename();
      await renderPrintableReportInto(printRoot, Plotly, session, model, { lowerMode });

      if (window.chrome && window.chrome.webview) {
        // Desktop WebView2 host saves crisp selectable vector PDF directly via CoreWebView2.PrintToPdfAsync
        window.chrome.webview.postMessage({
          type: 'print-report-pdf',
          suggestedName
        });
      } else {
        // Standalone offline HTML browser: vector A4 print/Save as PDF with suggested filename as document.title
        const prevTitle = document.title;
        document.title = suggestedName.replace(/\.pdf$/i, '');
        const cleanup = () => {
          document.title = prevTitle;
          if (printRoot) printRoot.replaceChildren();
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        window.print();
        setTimeout(cleanup, 3000);
      }
    } catch (err) {
      $('err').textContent =
        appLang === 'en'
          ? `Report generation error: ${err.message || err}`
          : `Rapor oluşturma hatası: ${err.message || err}`;
    } finally {
      if (genBtn) {
        genBtn.disabled = false;
        genBtn.textContent = prevText;
      }
    }
  };

  if ($('reportSerialInput')) {
    $('reportSerialInput').oninput = () => {
      if (session) {
        session.setProductConfig(getCurrentProductConfigFromDom());
        if (reportBackdrop.classList.contains('open')) renderReportModalContent();
      }
    };
  }

  // Expose verification helper cleanly without unsafe eval
  window.__WF_TEST_HOOKS__ = {
    getSession: () => session,
    getLanguage: () => appLang,
    setLanguage: lang => setAppLanguage(lang),
    getBrandConfig: () => ({ ...brandConfig }),
    setBrandConfig: next => {
      brandConfig = normalizeLocalBrandConfig({ ...brandConfig, ...(next || {}) });
      applyBrandToUi();
      persistSettings();
      return { ...brandConfig };
    },
    autoFillReport: (replace = false) => autoFillReportItems({ replace }),
    generateEvidencePng: async (scope = 'visible', lang = appLang) => {
      if (!session) return null;
      const model = buildEvidenceModel(session, {
        scope,
        selectedFinding: scope === 'selected' ? selectedCandidate : null,
        visibleRange: view.slice(),
        lowerMode,
        cursorA,
        cursorB,
        brand: brandConfig,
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
        lowerMode,
        cursorA,
        cursorB,
        brand: brandConfig,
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
        lowerMode,
        cursorA,
        cursorB,
        brand: brandConfig,
        lang
      });
    },
    getReportModel: (lang = appLang, assessment = 'not_evaluated') => {
      if (!session) return null;
      return buildInspectionReportModel(session, reportItems, {
        lang,
        assessment,
        technicianName: $('reportTechnicianInput').value || '',
        technicianNote: $('reportTechNoteInput').value || '',
        brand: brandConfig
      });
    },
    preparePrintableReport: async (lang = appLang, assessment = 'not_evaluated') => {
      if (!session) return null;
      const model = buildInspectionReportModel(session, reportItems, {
        lang,
        assessment,
        technicianName: $('reportTechnicianInput').value || '',
        technicianNote: $('reportTechNoteInput').value || '',
        brand: brandConfig
      });
      const printRoot = $('printReportRoot');
      await renderPrintableReportInto(printRoot, Plotly, session, model, { lowerMode });
      return {
        suggestedName: buildSuggestedReportFilename(),
        itemCount: model.items.length,
        textLength: printRoot ? printRoot.textContent.length : 0
      };
    },
    generateInspectionReportPdf: async (lang = appLang, assessment = 'not_evaluated') => {
      if (!session) return null;
      const model = buildInspectionReportModel(session, reportItems, {
        lang,
        assessment,
        technicianName: $('reportTechnicianInput').value || '',
        technicianNote: $('reportTechNoteInput').value || '',
        brand: brandConfig
      });
      return await generateInspectionReportPdfBlob(Plotly, session, model, { lowerMode });
    }
  };

  // Keyboard Shortcuts & ESC handlers
  document.addEventListener('keydown', async e => {
    if (e.key === 'Escape' && exportPopover.classList.contains('open')) {
      closeExportPopover();
      return;
    }
    if (e.key === 'Escape' && photoCropBackdrop && photoCropBackdrop.classList.contains('open')) {
      closePhotoCropModal();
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
  function updateScopeFullscreenState() {
    const on = scopeExpanded();
    syncFullscreenButtonVisual(on);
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
    const ro = new ResizeObserver(() => resizeScope());
    ro.observe(scopeShell);
    if ($('plotWrap')) ro.observe($('plotWrap'));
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
        if (!msg) return;
        if (msg.type === 'open-file') {
          await handleWebMessageFile(msg);
        } else if (msg.type === 'ref-store-loaded') {
          desktopRefStoreReady = true;
          desktopRefStorePath = msg.path || '';
          const diskProfiles = Array.isArray(msg.profiles)
            ? msg.profiles.map(normalizeStoredReferenceProfile).filter(Boolean)
            : [];
          if (diskProfiles.length > 0) {
            savedRefProfiles = diskProfiles;
            selectedRefProfileId = typeof msg.selectedRefProfileId === 'string' ? msg.selectedRefProfileId : '';
            if (selectedRefProfileId && !resolveActiveReferenceProfile()) {
              selectedRefProfileId = '';
            }
          } else if (savedRefProfiles.length > 0) {
            syncRefStoreToDesktopHost();
          }
          renderRefProfileLibrary();
          if (session) {
            const active = resolveActiveReferenceProfile();
            session.setReferenceProfile(active);
            updateMetadataAndHeader();
            renderFindingsTab();
            await refreshPlotPreservingViewport();
          }
        } else if (msg.type === 'brand-store-loaded') {
          desktopBrandStoreReady = true;
          if (msg.brand && typeof msg.brand === 'object') {
            const loadedBrand = normalizeLocalBrandConfig(msg.brand);
            if (loadedBrand.companyName || loadedBrand.logoDataUrl || loadedBrand.headerColor !== DEFAULT_BRAND_CONFIG.headerColor) {
              brandConfig = loadedBrand;
              applyBrandToUi();
            } else if (brandConfig.companyName || brandConfig.logoDataUrl || brandConfig.headerColor !== DEFAULT_BRAND_CONFIG.headerColor) {
              syncBrandStoreToDesktopHost();
            }
          }
        } else if (msg.type === 'color-picked') {
          if (typeof msg.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.color)) {
            brandConfig = normalizeLocalBrandConfig({ ...brandConfig, headerColor: msg.color });
            applyBrandToUi();
            const pop = $('brandColorPopover');
            if (pop) pop.classList.remove('open');
          }
        } else if (msg.type === 'report-pdf-done') {
          const printRoot = $('printReportRoot');
          if (printRoot) printRoot.replaceChildren();
          if (msg.ok === false && msg.error && msg.error !== 'cancelled') {
            $('err').textContent =
              appLang === 'en' ? `PDF save error: ${msg.error}` : `PDF kaydetme hatası: ${msg.error}`;
          }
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
