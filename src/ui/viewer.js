/**
 * Waveform Analyzer — Simplified Oscilloscope UI & Progressive Disclosure Controller (src/ui/viewer.js)
 *
 * Main Screen Flow:
 *   Open File -> View Signal -> Zoom -> Inspect Suspected Region -> Measure
 * Progressive Disclosure:
 *   Advanced analysis modes, block size, thresholds, product parameters (%FS / equivalent mm),
 *   candidate tables, micro-sample inspector, metadata, and calibration are hidden by default
 *   inside #advancedDrawer and accessible via #toggleAdvancedBtn.
 */

import { parseREC } from '../io/rec-parser.js';
import { parseCSV } from '../io/csv-parser.js';
import { CONVERSION_STATUS_LABELS } from '../calibration/voltage.js';
import {
  CHANNEL_ROLE_LABELS,
  DEFAULT_SCANNER_OPTIONS,
  SENSITIVITY_PRESETS
} from '../analysis/events.js';
import { locateByNominalX } from '../time/nominal-axis.js';
import { createRecordingSession } from '../model/recording.js';
import { exportMeasurementsCSV } from '../export/measurements.js';
import { exportAnnotationsCSV } from '../export/annotations.js';

const $ = id => document.getElementById(id);
const COLORS = ['#2563eb', '#d97706']; // CH1 Blue, CH2 Amber/Orange
const TREND_COLORS = ['#1e3a8a', '#92400e'];

const PLOTLY_CONFIG = {
  responsive: true,
  displaylogo: false,
  scrollZoom: true,
  doubleClick: 'reset+autosize',
  modeBarButtonsToRemove: ['select2d', 'lasso2d']
};

let session = null;
let view = [0, 1];
let yrange = [0, 10];
let y2range = null;
let yrangeCh2Dual = [0, 10];
let marks = [];
let changingPlot = false;
let plotListenersAttached = false;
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
  } else {
    const text = new TextDecoder('utf-8').decode(rawBytes);
    return parseCSV(text, entry.name, { isDemo: true });
  }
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

function getFilteredCandidates() {
  if (!session || !session.candidateScan) return [];
  const chFilter = $('candFilterCh').value;
  const sevFilter = $('candFilterSev').value;
  const catFilter = $('candFilterCat').value;

  return session.candidateScan.candidates.filter(item => {
    if (chFilter !== 'all' && String(item.channelIndex) !== chFilter) return false;
    if (sevFilter !== 'all' && item.severity !== sevFilter) return false;
    if (catFilter !== 'all' && item.category !== catFilter) return false;
    return true;
  });
}

function formatEquivSuffix(deltaMv) {
  if (!session) return '';
  const eq = session.formatEquivalentPosition(deltaMv);
  return eq.formattedText ? ` · ${eq.formattedText}` : '';
}

function formatPointInspectorHtml(pt) {
  if (!pt) return '';
  const chClass = pt.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
  const rawPart =
    pt.rawCode !== null
      ? `Kod: <strong>${pt.rawCode}</strong> (${pt.effectiveStepMv} mV/kod)`
      : `CSV fiziksel V`;
  const recTimePart =
    pt.recFrameTimeSec !== null
      ? ` · REC t: ${pt.recFrameTimeSec.toFixed(3)} s`
      : '';
  const resPart =
    pt.localResidualMv !== null
      ? ` · Yerel sapma: ${pt.localResidualMv >= 0 ? '+' : ''}${pt.localResidualMv.toFixed(1)} mV`
      : '';

  return (
    `<span class="${chClass}">${pt.channelName}</span> ` +
    `<strong>${pt.voltageV.toFixed(4)} V</strong> · ` +
    `Kare ${pt.frameNumber} #${pt.sampleNumber} @ ${pt.nominalTimeSec.toFixed(4)} s` +
    `${recTimePart} · ${rawPart}${resPart}`
  );
}

/**
 * Display the concise Clicked Candidate Card (Section 6:
 * Kanal, Konum: kare ve örnek no, Ölçülen sapma (mV + %FS/mm), LSB karşılığı, Şüphe nedeni, Diğer kanalın eşzamanlı davranışı).
 */
function showCandidateCard(cand) {
  selectedCandidate = cand;
  const card = $('selectedCandidateCard');
  const content = $('selectedCandidateContent');
  if (!cand) {
    card.classList.remove('open');
    return;
  }

  const chClass = cand.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
  const devMv = cand.measuredDeviationMv ?? cand.deltaMv ?? 0;
  const lsbVal = cand.lsbEquivalent ?? (cand.stepMv ? devMv / cand.stepMv : null);
  const eqText = formatEquivSuffix(devMv);
  const lsbText = lsbVal !== null ? `${lsbVal.toFixed(1)} LSB (${cand.stepMv || '?'} mV/kod)` : '—';
  const reasonText = cand.suspicionReason || cand.metricText;
  const otherText = cand.otherChannelBehavior || cand.crossChannelNote || '—';

  content.innerHTML =
    `<span class="badge badge-warn">İnceleme Adayı</span>` +
    `<span class="candidate-card-item"><strong>Kanal:</strong> <span class="${chClass}">${cand.channelName}</span></span>` +
    `<span class="candidate-card-item"><strong>Konum:</strong> Kare ${cand.frameNumber}, Örnek #${cand.peakSampleNumber || cand.startSampleNumber} (Blok #${cand.startSampleNumber}–${cand.endSampleNumber})</span>` +
    `<span class="candidate-card-item"><strong>Ölçülen Sapma:</strong> ${devMv.toFixed(0)} mV${eqText}</span>` +
    `<span class="candidate-card-item"><strong>LSB Karşılığı:</strong> ${lsbText}</span>` +
    `<span class="candidate-card-item"><strong>Şüphe Nedeni:</strong> ${cand.categoryLabel} — ${reasonText}</span>` +
    `<span class="candidate-card-item"><strong>Diğer Kanal:</strong> ${otherText}</span>`;

  card.classList.add('open');
}

function updateCursorReadout() {
  const el = $('cursorReadout');
  if (!cursorA && !cursorB) {
    el.innerHTML = cursorMode
      ? `<strong>[İmleç ${cursorMode} aktif]</strong> Grafikte bir örneğe tıklayın.`
      : `<strong>A/B İmleç:</strong> Shift+Tık (A) · Alt+Tık (B)`;
    return;
  }

  const fmtSingle = (label, c) =>
    `<strong>${label}:</strong> ${c.channelName} ${c.voltageV.toFixed(4)} V (K${c.frameNumber} #${c.sampleNumber})`;

  if (cursorA && !cursorB) {
    el.innerHTML = `${fmtSingle('A', cursorA)} · <em>B seçilmedi</em>`;
    return;
  }
  if (!cursorA && cursorB) {
    el.innerHTML = `<em>A seçilmedi</em> · ${fmtSingle('B', cursorB)}`;
    return;
  }

  const dV = cursorB.voltageV - cursorA.voltageV;
  const dMv = dV * 1000;
  const absMv = Math.abs(dMv);
  const dT = cursorB.nominalTimeSec - cursorA.nominalTimeSec;
  const stepMv = cursorA.effectiveStepMv || cursorB.effectiveStepMv || null;
  const lsbText = stepMv ? ` · ${(absMv / stepMv).toFixed(2)} LSB` : '';
  const eqSuffix = formatEquivSuffix(absMv);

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

  for (let c = 0; c < 2; c++) {
    const isVis = visibleChannels[c] ? true : 'legendonly';
    const upper = session.buildUpperRenderTrace(c, view);
    const lower = session.buildLowerVariationTraces(c, lowerMode, view);
    const group = `ch${c}`;
    const chName = `CH${c + 1}`;
    const yAxisName = upperAxisMode === 'dual' && c === 1 ? 'y3' : 'y';

    const upperTrace = {
      type: 'scatter',
      mode: upperMode,
      x: upper.x,
      y: upper.y,
      yaxis: yAxisName,
      customdata: upper.pointIds,
      name: upper.isDownsampled ? `${chName} (Özet zarf)` : chName,
      legendgroup: group,
      visible: isVis,
      connectgaps: false,
      line: { color: COLORS[c], width: 1.15, simplify: false },
      hovertemplate: `%{y:.4f} V<br>Nominal: %{x:.5f} s<extra>${chName}</extra>`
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
        name: `${chName} türetilmiş yerel trend`,
        legendgroup: group,
        showlegend: false,
        visible: isVis,
        connectgaps: false,
        line: { color: TREND_COLORS[c], width: 1.4, dash: 'dot', simplify: false },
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
      name: `${chName} ${lower.lineLabel}`,
      line: { color: COLORS[c], width: lowerMode === 'sample_residual' ? 1.0 : 1.4, simplify: false },
      connectgaps: false,
      hovertemplate:
        `<strong>%{y:.1f}</strong> (${lower.lineLabel})<br>` +
        `Kare %{customdata[0]} · Noktalar %{customdata[1]}–%{customdata[2]}<extra>${chName}</extra>`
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
        name: `${chName} ${lower.markerLabel}`,
        marker: { color: COLORS[c], size: 5, symbol: 'circle-open', opacity: 0.7 },
        hovertemplate:
          `<strong>%{y:.1f} mV</strong> (${lower.markerLabel})<br>` +
          `Kare %{customdata[0]} · Noktalar %{customdata[1]}–%{customdata[2]}<extra>${chName}</extra>`
      });
    }
  }

  // Small, subtle, non-distracting localized event markers on the plot (Section 6)
  if (showCluePins) {
    const filteredCands = getFilteredCandidates()
      .filter(item => item.category !== 'sustained_high_ripple')
      .slice(0, 20);
    for (let c = 0; c < 2; c++) {
      const chCands = filteredCands.filter(item => item.channelIndex === c && Number.isFinite(item.peakX));
      if (!chCands.length) continue;

      const isVis = visibleChannels[c] ? true : 'legendonly';
      const yAxisName = upperAxisMode === 'dual' && c === 1 ? 'y3' : 'y';

      out.push({
        type: 'scatter',
        mode: 'markers',
        x: chCands.map(item => item.peakX),
        y: chCands.map(item => item.peakY),
        yaxis: yAxisName,
        customdata: chCands.map(item => ({
          isCluePin: true,
          candidate: item
        })),
        name: `CH${c + 1} İnceleme Adayları`,
        legendgroup: `ch${c}`,
        showlegend: false,
        visible: isVis,
        marker: {
          color: COLORS[c],
          size: 6,
          symbol: 'circle-open',
          opacity: 0.75,
          line: { width: 1.8, color: '#dc2626' }
        },
        hovertemplate: chCands.map(
          item =>
            `<strong>[${item.channelName} · Kare ${item.frameNumber} #${item.peakSampleNumber}]</strong><br>` +
            `${item.categoryLabel}: ${(item.measuredDeviationMv || item.deltaMv).toFixed(0)} mV<br>` +
            `<em>Yakınlaşmak ve detayı görmek için tıklayın</em><extra>Aday</extra>`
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
        line: { color: 'rgba(100,116,139,0.20)', width: 1, dash: 'dot' },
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
      line: { color: '#2563eb', width: 1.2, dash: 'dot' },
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
  const mode = $('lowerMode').value;
  if (mode === 'outlier') {
    return {
      yAxisTitle: 'Sıçrama Farkı (mV)',
      caption: 'Yerel Sıçrama Farkı (Min–Max − P5–P95 · mV)'
    };
  }
  if (mode === 'pair_spread') {
    return {
      yAxisTitle: 'Çift Farkı (mV)',
      caption: 'Çift-İçi Fark |V[2k]−V[2k+1]| (mV)'
    };
  }
  if (mode === 'sample_residual') {
    return {
      yAxisTitle: 'Residual r_j (mV)',
      caption: 'Nokta Bazlı Trendden Sapma r_j (mV)'
    };
  }
  if (mode === 'velocity') {
    return {
      yAxisTitle: 'Eğim (V/nom.s)',
      caption: 'Nominal Gerilim Eğimi dV/dt (V/nominal s — gerçek mekanik hız değildir)'
    };
  }
  return {
    yAxisTitle: 'Yerel dalgalanma (mV)',
    caption: 'Yerel Sinyal Dalgalanması (P5–P95 çizgisi ve min–max noktaları · mV)'
  };
}

function buildAnnotations() {
  const lowerMeta = getLowerModeDescription();
  const anns = [
    {
      xref: 'paper',
      yref: 'paper',
      x: 0,
      y: 0.28,
      xanchor: 'left',
      showarrow: false,
      text: lowerMeta.caption,
      font: { size: 11.5, color: '#475569' }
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
  const dragMode = $('dragModeSelect').value;
  const lowerMeta = getLowerModeDescription();

  let plotlyDragMode = 'zoom';
  let xFixed = false;
  let yFixed = false;
  if (dragMode === 'pan') {
    plotlyDragMode = 'pan';
  } else if (dragMode === 'x') {
    plotlyDragMode = 'zoom';
    yFixed = true;
  } else if (dragMode === 'y') {
    plotlyDragMode = 'zoom';
    xFixed = true;
  }

  const layout = {
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    margin: { l: 64, r: upperAxisMode === 'dual' ? 64 : 18, t: 24, b: 42 },
    legend: { orientation: 'h', y: 1.04, x: 0, groupclick: 'togglegroup' },
    hovermode: 'closest',
    dragmode: plotlyDragMode,
    xaxis: {
      anchor: 'y2',
      title: 'Nominal kayıt süresi (s)',
      range: view,
      autorange: false,
      gridcolor: '#e2e8f0',
      fixedrange: xFixed
    },
    yaxis: {
      domain: [0.32, 1],
      title: upperAxisMode === 'dual' ? 'CH1 Gerilim (V)' : 'Gerilim (V)',
      range: yrange,
      autorange: false,
      gridcolor: '#e2e8f0',
      fixedrange: yFixed
    },
    yaxis2: {
      domain: [0, 0.24],
      title: lowerMeta.yAxisTitle,
      range: y2range || undefined,
      autorange: y2range ? false : true,
      rangemode: $('lowerMode').value === 'sample_residual' || $('lowerMode').value === 'velocity' ? 'normal' : 'tozero',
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
      title: 'CH2 Gerilim (V)',
      range: yrangeCh2Dual,
      autorange: false,
      showgrid: false,
      fixedrange: yFixed
    };
  }

  return layout;
}

function updateStats() {
  if (!session) return;
  const detailed = $('detailedStats').checked;

  const parts = [0, 1].map(c => {
    const visTag = visibleChannels[c] ? '' : ' [Gizli]';
    const s = session.computeVisibleStats(c, view, detailed);
    if (!s) return `CH${c + 1}${visTag}: veri yok`;

    const eqSuffix = formatEquivSuffix(s.deltaMv);
    let base =
      `CH${c + 1}${visTag}: ${s.min.toFixed(3)}–${s.max.toFixed(3)} V ` +
      `(Δ ${s.delta.toFixed(3)} V / ${s.deltaMv.toFixed(0)} mV${eqSuffix}) · ` +
      `${s.n.toLocaleString('tr-TR')} nokta`;

    if (detailed && s.medianBlockP90Mv !== null) {
      base += ` · Yerel P5–P95 med: ${s.medianBlockP90Mv.toFixed(0)} mV`;
    }
    return base;
  });

  $('statsText').textContent =
    `Aralık: ${view[0].toFixed(3)}–${view[1].toFixed(3)} s  |  ${parts.join('  |  ')}`;
}

function updateProductSummary() {
  if (!session) return;
  const el = $('prodSummaryText');
  const cfg = session.productConfig;
  if (!cfg.fullScaleV && !cfg.strokeMm && !cfg.toleranceMv) {
    el.textContent = '';
    return;
  }

  const b0 = session.candidateScan.channelBaselines[0];
  const b1 = session.candidateScan.channelBaselines[1];
  const eq0 = session.formatEquivalentPosition(b0.medianPpMv);
  const eq1 = session.formatEquivalentPosition(b1.medianPpMv);

  el.textContent =
    `Ürün Eşdeğer Dalgalanma Özeti: ` +
    `CH1 medyan min–max ${b0.medianPpMv.toFixed(0)} mV (${eq0.formattedText || '—'})  |  ` +
    `CH2 medyan min–max ${b1.medianPpMv.toFixed(0)} mV (${eq1.formattedText || '—'}) ` +
    `— Not: Bu değerler gerilimden türetilmiş eşdeğer konum dalgalanmasıdır; ölçülmüş mekanik konum veya lineerite hatası değildir.`;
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
  changingPlot = true;
  await Plotly.relayout('plot', update);
  changingPlot = false;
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
    changingPlot = true;
    await Plotly.relayout('plot', {
      'yaxis.range': yrange,
      'yaxis.autorange': false,
      'yaxis3.range': yrangeCh2Dual,
      'yaxis3.autorange': false
    });
    changingPlot = false;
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

  changingPlot = true;
  const traces = buildTraces();
  await Plotly.react('plot', traces, buildPlotLayout(), PLOTLY_CONFIG);
  changingPlot = false;
  updateStats();
}

async function zoomFrame(frameIndex, around = false) {
  if (!session) return;
  const windows = session.windows;
  const idx = Math.max(0, Math.min(windows.length - 1, frameIndex));
  $('frame').value = idx + 1;
  const startIdx = around ? Math.max(0, idx - 1) : idx;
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
  const blockSpan = Math.max(0.004, endX - startX);
  const contextPad = blockSpan * 1.5;
  const a = Math.max(0, startX - contextPad);
  const b = Math.min(session.extent[1], endX + contextPad);

  $('frame').value = frameNumber;
  await zoomX(a, b, {
    startX,
    endX,
    label: `Kare ${frameNumber} · Noktalar ${startSampleNumber}–${endSampleNumber}`
  });
  await fitY(channelIndex);

  const count = Math.max(16, endSampleNumber - startSampleNumber + 1);
  renderSampleInspector(frameNumber - 1, startSampleNumber - 1, count, peakSampleNumber);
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
  const cands = getFilteredCandidates();
  if (!cands.length) return;
  if (currentClueCursorIndex < 0) {
    currentClueCursorIndex = delta >= 0 ? 0 : cands.length - 1;
  } else {
    currentClueCursorIndex = (currentClueCursorIndex + delta + cands.length) % cands.length;
  }
  const item = cands[currentClueCursorIndex];
  showCandidateCard(item);
  await zoomToBlock(
    item.frameNumber,
    item.startSampleNumber,
    item.endSampleNumber,
    item.startX,
    item.endX,
    item.channelIndex,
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

function renderSampleInspector(frameIndex, startSampleIndex, count, peakSampleNumber = null) {
  if (!session) return;
  inspectedNeighborhood = { frameIndex, startSampleIndex, count, peakSampleNumber };

  const rows = session.getSampleNeighborhood(frameIndex, startSampleIndex, count);
  const onlyNotable = $('onlyNotableSamples').checked;
  const tbody = $('sampleInspectorTable').querySelector('tbody');
  tbody.replaceChildren();

  const sEnd = startSampleIndex + rows.length;
  $('sampleInspectorTitle').textContent =
    `Kare ${frameIndex + 1} · Noktalar #${startSampleIndex + 1}–${sEnd}` +
    (peakSampleNumber ? ` (Seçili Nokta: #${peakSampleNumber})` : '');

  const filteredRows = onlyNotable ? rows.filter(r => r.isNotable || r.sampleNumber === peakSampleNumber) : rows;

  for (const r of filteredRows) {
    const tr = document.createElement('tr');
    if (r.isNotable || r.sampleNumber === peakSampleNumber) {
      tr.className = 'notable-sample';
    }
    if (r.sampleNumber === peakSampleNumber) {
      tr.style.fontWeight = '700';
    }

    tr.insertCell().textContent = `K${r.frameNumber} · #${r.sampleNumber}`;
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
      await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
    };

    const btnB = document.createElement('button');
    btnB.className = 'sm';
    btnB.style.marginLeft = '4px';
    btnB.textContent = 'B';
    btnB.onclick = async () => {
      const chToUse = visibleChannels[1] ? 1 : 0;
      cursorB = session.inspectPoint(chToUse, frameIndex, r.sampleIndex);
      updateCursorReadout();
      await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
    };

    tdCur.append(btnA, btnB);
    tbody.append(tr);
  }

  if (filteredRows.length === 0) {
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 11;
    td.textContent = 'Bu blokta filtreye uyan örnek yok.';
  }
}

function initCalibrationControls() {
  const sel = $('calGroup');
  sel.replaceChildren();
  const groups = session ? session.calibrationGroups : new Map();

  for (const [key, g] of groups) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = `CH${g.channelIndex + 1} · ${g.scale} V/div · ofset ${g.offset} · ${g.frameNumbers.length} kare`;
    sel.append(opt);
  }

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

  if (!g) {
    $('calInfo').textContent = 'CSV kaydı doğrudan fiziksel gerilim değerleri içerir; ham ADC kodu dönüşümü uygulanmaz.';
    return;
  }

  const firstFrameIdx = g.frameNumbers[0] - 1;
  const params = session.frameConversionParams[g.channelIndex][firstFrameIdx];
  $('calStep').value = params.step;
  $('calZero').value = params.zero;

  const frameListPreview =
    g.frameNumbers.length <= 12
      ? g.frameNumbers.join(', ')
      : `${g.frameNumbers.slice(0, 10).join(', ')} ... (${g.frameNumbers.length} kare)`;

  $('calInfo').textContent =
    `Kareler: ${frameListPreview}  |  Formül: V = (ham_kod − ${params.zero}) × ${params.step} / 1000  |  ` +
    `Durum: ${CONVERSION_STATUS_LABELS[params.status] || params.status} (${params.status})`;
}

function updateMetadataAndHeader() {
  if (!session) return;
  const rec = session.recording;

  const srcBadge = $('sourceBadge');
  if (rec.isDemo) {
    srcBadge.className = 'badge badge-demo';
    srcBadge.textContent = 'Örnek Fixture';
  } else {
    srcBadge.className = 'badge badge-work';
    srcBadge.textContent = 'Çalışma Dosyası';
  }

  const convBadge = $('convBadge');
  if (rec.kind === 'CSV') {
    convBadge.textContent = 'Dönüşüm: csv_voltage';
  } else if (session.calibrationOverrides.size > 0) {
    convBadge.textContent = 'Dönüşüm: manual_unverified';
  } else if (session.crossCheckReport && session.crossCheckReport.verified) {
    convBadge.textContent = `Dönüşüm: csv_cross_checked (Kare ${session.crossCheckReport.matchedFrameNumber})`;
  } else {
    convBadge.textContent = 'Dönüşüm: file_metadata_inferred';
  }

  const allCands = session.candidateScan ? session.candidateScan.candidates : [];
  $('clueCountBadge').textContent = `${allCands.length} aday`;

  const ccEl = $('crossCheckInfo');
  if (session.crossCheckReport) {
    const r = session.crossCheckReport;
    if (r.verified) {
      ccEl.style.color = '#166534';
      ccEl.textContent =
        `✓ CSV Çapraz Doğrulama: Kare ${r.matchedFrameNumber} içindeki ${r.totalPointCount.toLocaleString('tr-TR')} değerin tamamı ` +
        `CSV ile eşleşti (maks. fark: ${r.maxAbsDiffV.toExponential(2)} V ≤ 1e-9 V).`;
    } else {
      ccEl.style.color = '#9a3412';
      ccEl.textContent =
        `⚠ Yüklenen CSV bu REC kaydıyla 1e-9 V toleransta tam eşleşmedi (en yakın: Kare ${r.bestFrameNumber}, maks. fark: ${r.maxAbsDiffV.toFixed(4)} V).`;
    }
  } else {
    ccEl.textContent = '';
  }

  const metaEl = $('meta');
  metaEl.replaceChildren();

  const totalPerCh = session.totalSamplesPerChannel;
  const totalAll = totalPerCh * 2;
  const ts = session.timestampSummary;

  const staleText =
    rec.staleSlotInfo && (rec.staleSlotInfo.staleNonEmptySlotsCh1 > 0 || rec.staleSlotInfo.staleNonEmptySlotsCh2 > 0)
      ? `${rec.staleSlotInfo.staleNonEmptySlotsCh1} eski slot yoksayıldı`
      : `Kapasite: ${rec.capacity} slot`;

  const cards = [
    {
      title: 'Kayıt Kaynağı & Kimlik',
      main: rec.name,
      sub: `${rec.kind} · Parmak izi: ${rec.fingerprint} · ${staleText}`
    },
    {
      title: 'Geçerli Kare / Örnek Sayısı',
      main: `${rec.frames.length} kare · ${totalPerCh.toLocaleString('tr-TR')} nokta/kanal`,
      sub: `Toplam ${totalAll.toLocaleString('tr-TR')} ölçüm · Blok: ${session.blockSize} nokta`
    },
    {
      title: 'Nominal Toplam Pencere',
      main: `${session.extent[1].toFixed(3)} s`,
      sub: `Kare başına ${rec.frames[0].span.toFixed(3)} s nominal ekran penceresi`
    },
    {
      title: 'REC Zaman Sayacı (Göreli)',
      main: ts ? `${ts.totalTimestampSpanSec.toFixed(6)} s` : 'Yok (CSV)',
      sub: ts
        ? `Medyan Δt: ${ts.medianDeltaSec ? ts.medianDeltaSec.toFixed(4) + ' s' : '—'} · Max Δt: ${ts.maxDeltaSec ? ts.maxDeltaSec.toFixed(3) + ' s' : '—'} · CH2−CH1: ${ts.medianCh2MinusCh1Us.toFixed(1)} µs`
        : `Örnekleme başlığı: ${(rec.fs / 1000).toFixed(0)} kSa/s`
    },
    {
      title: 'Çift Sırası Gözlemi (Kare 1)',
      main: session.pairOrderingSummary
        ? `v[2k]≥v[2k+1]: CH1 ${session.pairOrderingSummary[0].firstGeSecondCount}/${session.pairOrderingSummary[0].totalPairs} · CH2 ${session.pairOrderingSummary[1].firstGeSecondCount}/${session.pairOrderingSummary[1].totalPairs}`
        : '—',
      sub: 'Min/max zarfı olup olmadığı kesinleşmediğinden ham sıra korunur'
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
      ? 'Not: Kareler kayıt sırasıyla nominal ekran süresinde (0,5 s/kare) gösterilir; gerçek kesintisiz edinim zamanı değildir. ' +
        'UNI-T kayıtlarındaki ardışık çiftlerin min/max zarfı olup olmadığı kesinleşmediğinden ham kayıt dizisi olduğu gibi korunur. ' +
        'Grafikteki işaretçiler arıza kararı değil, inceleme adayıdır.'
      : 'CSV tek ekran kaydıdır. X ekseni Time Base × 10 ekran penceresi varsayımıyla oluşturulmuştur.';

  const rs = session.roleSuggestion;
  const eff = session.effectiveRoles;
  $('roleHint').textContent =
    `CH1 = ${CHANNEL_ROLE_LABELS[eff[0]]} · CH2 = ${CHANNEL_ROLE_LABELS[eff[1]]} (${rs.reasons[1]})`;

  updateProductSummary();
}

function renderAnalysisTables() {
  if (!session) return;
  const scan = session.candidateScan;

  const candTbody = $('candidatesTable').querySelector('tbody');
  candTbody.replaceChildren();

  const filtered = getFilteredCandidates();

  for (const item of filtered) {
    const tr = document.createElement('tr');
    tr.title = item.confidenceNote;

    const tdCh = tr.insertCell();
    tdCh.className = item.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
    tdCh.textContent = item.channelName;

    const tdLoc = tr.insertCell();
    tdLoc.innerHTML =
      `<strong>Kare ${item.frameNumber} · #${item.peakSampleNumber || item.startSampleNumber}</strong><br>` +
      `<small style="color:#64748b">Blok #${item.startSampleNumber}–${item.endSampleNumber}</small>`;

    const tdReason = tr.insertCell();
    tdReason.innerHTML =
      `<strong>${item.categoryLabel}</strong>` +
      (item.nearSettingChange ? `<br><span class="badge badge-warn">Ayar geçişine yakın</span>` : '');

    const devMv = item.measuredDeviationMv ?? item.deltaMv ?? 0;
    const eqSuffix = formatEquivSuffix(devMv);
    const lsbVal = item.lsbEquivalent !== undefined ? `${item.lsbEquivalent.toFixed(1)} LSB` : '';
    const tdDetail = tr.insertCell();
    tdDetail.innerHTML =
      `<strong>${devMv.toFixed(0)} mV</strong> (${lsbVal}${eqSuffix})<br>` +
      `<small style="color:#475569">${item.suspicionReason || item.metricText}</small><br>` +
      `<small style="color:#0f766e">Diğer kanal: ${item.otherChannelBehavior || item.crossChannelNote || '—'}</small>`;

    const tdAct = tr.insertCell();
    const btnZoom = document.createElement('button');
    btnZoom.className = 'sm primary';
    btnZoom.textContent = 'İncele';
    btnZoom.onclick = () => {
      showCandidateCard(item);
      zoomToBlock(
        item.frameNumber,
        item.startSampleNumber,
        item.endSampleNumber,
        item.startX,
        item.endX,
        item.channelIndex,
        item.peakSampleNumber
      );
    };

    const btnMark = document.createElement('button');
    btnMark.className = 'sm';
    btnMark.style.marginLeft = '4px';
    btnMark.textContent = 'Not';
    btnMark.onclick = () => {
      marks.push({
        a: item.startX,
        b: item.endX,
        channel: item.channelName,
        startFrame: item.frameNumber,
        startSample: item.startSampleNumber,
        endFrame: item.frameNumber,
        endSample: item.endSampleNumber,
        axisType: 'nominal_time_s',
        verdict: `İnceleme Adayı (${item.categoryLabel})`,
        note: `${item.channelName} Kare ${item.frameNumber} #${item.peakSampleNumber}: ${devMv.toFixed(0)} mV (${lsbVal})`
      });
      renderMarksTable();
      Plotly.relayout('plot', { shapes: buildShapes() });
    };

    tdAct.append(btnZoom, btnMark);
    candTbody.append(tr);
  }

  if (filtered.length === 0) {
    const tr = candTbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 5;
    td.textContent = 'Seçili filtrelerde inceleme adayı bulunmadı.';
  }

  // Top 10 Local Variation Blocks Table
  const topTbody = $('topBlocksTable').querySelector('tbody');
  topTbody.replaceChildren();

  for (const b of scan.topBlocks) {
    const tr = document.createElement('tr');

    const tdCh = tr.insertCell();
    tdCh.className = b.channelIndex === 0 ? 'ch1-text' : 'ch2-text';
    tdCh.textContent = b.channelName;

    const tdLoc = tr.insertCell();
    tdLoc.textContent = `Kare ${b.frameNumber} · #${b.startSampleNumber}–${b.endSampleNumber}`;

    const tdP90 = tr.insertCell();
    tdP90.innerHTML = `<strong>${b.p90Mv.toFixed(1)} mV</strong>`;

    const eqPp = formatEquivSuffix(b.ppMv);
    const tdPp = tr.insertCell();
    tdPp.innerHTML = `<strong>${b.ppMv.toFixed(1)} mV</strong>${eqPp ? `<br><small>${eqPp.slice(3)}</small>` : ''}`;

    const tdMot = tr.insertCell();
    tdMot.innerHTML =
      `${b.motionLabel}` +
      (b.crossChannelNote ? `<br><small style="color:#64748b">${b.crossChannelNote}</small>` : '');

    const tdAct = tr.insertCell();
    const btnGo = document.createElement('button');
    btnGo.className = 'sm';
    btnGo.textContent = 'Bloğa Git';
    btnGo.onclick = () =>
      zoomToBlock(
        b.frameNumber,
        b.startSampleNumber,
        b.endSampleNumber,
        b.startX,
        b.endX,
        b.channelIndex,
        b.maxAbsResSampleNumber
      );
    tdAct.append(btnGo);
    topTbody.append(tr);
  }
}

function renderFlagsTable() {
  if (!session) return;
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
    b.textContent = 'Geçişe Git';
    b.onclick = () => zoomFrame(f.i, true);
    td.append(b);
    tr.append(td);
    tb.append(tr);
  }

  if (!session.flags.length) {
    const tr = tb.insertRow();
    const td = tr.insertCell();
    td.colSpan = 4;
    td.textContent = 'Kareler arasında dikey ölçek (V/div), ofset veya zaman sayacı boşluğu saptanmadı.';
  }
}

function renderMarksTable() {
  const tb = $('events').querySelector('tbody');
  tb.replaceChildren();

  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const tr = tb.insertRow();
    tr.insertCell().textContent = `${m.a.toFixed(3)} – ${m.b.toFixed(3)} s`;
    tr.insertCell().textContent =
      m.startFrame && m.endFrame
        ? `Kare ${m.startFrame} (#${m.startSample}) → Kare ${m.endFrame} (#${m.endSample})`
        : '—';
    tr.insertCell().textContent = m.verdict || 'İnceleme Notu';
    tr.insertCell().textContent = m.note;

    const td = tr.insertCell();
    const btnGo = document.createElement('button');
    btnGo.className = 'sm';
    btnGo.textContent = 'Git';
    btnGo.onclick = () => zoomX(m.a, m.b);

    const btnDel = document.createElement('button');
    btnDel.className = 'sm';
    btnDel.style.marginLeft = '4px';
    btnDel.textContent = 'Sil';
    btnDel.onclick = () => {
      marks.splice(i, 1);
      renderMarksTable();
      Plotly.relayout('plot', { shapes: buildShapes() });
    };
    td.append(btnGo, btnDel);
  }

  if (!marks.length) {
    const tr = tb.insertRow();
    const td = tr.insertCell();
    td.colSpan = 5;
    td.textContent = 'Henüz manuel inceleme işareti eklenmedi.';
  }
}

async function refreshPlotPreservingViewport() {
  if (!session) return;
  const traces = buildTraces();
  changingPlot = true;
  await Plotly.react('plot', traces, buildPlotLayout(), PLOTLY_CONFIG);
  changingPlot = false;
  updateStats();
}

function ensurePlotListeners() {
  if (plotListenersAttached) return;
  const plotEl = $('plot');
  if (!plotEl || typeof plotEl.on !== 'function') return;

  plotEl.on('plotly_relayout', async e => {
    if (changingPlot || !session) return;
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
      updateStats();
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
    updateStats();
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
        $('hoverReadout').innerHTML =
          `<strong>[Aday: ${cand.categoryLabel}]</strong> ` + formatPointInspectorHtml(info);
      }
      return;
    }

    if (pt.data.yaxis === 'y2' && Array.isArray(pt.customdata)) {
      const [frameNum, sStart, sEnd] = pt.customdata;
      const sampleMid = Math.floor((sStart - 1 + sEnd - 1) / 2);
      const info = session.inspectPoint(chIdx, frameNum - 1, sampleMid);
      if (info) {
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
      }
      return;
    }

    if (typeof pt.customdata === 'number' && pt.customdata >= 0) {
      const frameIdx = Math.floor(pt.customdata / 10000);
      const sampleIdx = pt.customdata % 10000;
      const info = session.inspectPoint(chIdx, frameIdx, sampleIdx);
      if (info) {
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
      }
    }
  });

  plotEl.on('plotly_click', async e => {
    if (!session || !e.points || !e.points.length) return;
    const pt = e.points[0];
    const chIdx = pt.data.legendgroup === 'ch1' ? 1 : 0;

    // Click on a suspected event marker -> zoom to region & show concise summary card (Section 6)
    if (pt.customdata && pt.customdata.isCluePin) {
      const cand = pt.customdata.candidate;
      showCandidateCard(cand);
      await zoomToBlock(
        cand.frameNumber,
        cand.startSampleNumber,
        cand.endSampleNumber,
        cand.startX,
        cand.endX,
        cand.channelIndex,
        cand.peakSampleNumber
      );
      return;
    }

    // Click on bottom panel -> zoom directly to that block
    if (pt.data.yaxis === 'y2' && Array.isArray(pt.customdata)) {
      const [frameNum, sStart, sEnd, startX, endX] = pt.customdata;
      await zoomToBlock(frameNum, sStart, sEnd, startX, endX, chIdx);
      return;
    }

    // Click on upper panel -> place Cursor A/B or inspect sample neighborhood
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
        await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
      } else if (targetCursor === 'B') {
        cursorB = info;
        cursorMode = null;
        $('cursorBBtn').classList.remove('active-mode');
        updateCursorReadout();
        await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
      } else {
        $('hoverReadout').innerHTML = formatPointInspectorHtml(info);
        const bSize = session.blockSize;
        const blockStart = Math.floor(sampleIdx / bSize) * bSize;
        renderSampleInspector(frameIdx, blockStart, bSize, sampleIdx + 1);
      }
    }
  });

  plotListenersAttached = true;
}

async function loadRecording(recording) {
  let companion = null;
  if (recording.kind === 'REC' && recording.name.toUpperCase().includes('SAMPLE_NOISY')) {
    companion = await getSampleFrame1Companion();
  }

  const chosenBlockSize = Number($('blockSizeSelect').value) || 64;
  const chosenScanMode = $('scanModeSelect').value || 'sensitive';
  const strokeMm = Number($('prodStrokeMm').value) || null;
  const fullScaleV = Number($('prodFsV').value) || null;
  const toleranceMv = Number($('prodTolMv').value) || null;

  session = createRecordingSession(recording, {
    companionCsvRecording: companion,
    blockSize: chosenBlockSize,
    scannerOptions: SENSITIVITY_PRESETS[chosenScanMode] || SENSITIVITY_PRESETS.sensitive,
    productConfig: { strokeMm, fullScaleV, toleranceMv }
  });

  visibleChannels = [true, true];
  activeHighlightBlock = null;
  y2range = null;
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
  renderAnalysisTables();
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

  const traces = buildTraces();
  changingPlot = true;
  await Plotly.react('plot', traces, buildPlotLayout(), PLOTLY_CONFIG);
  changingPlot = false;

  ensurePlotListeners();
  updateStats();

  const topCand = session.candidateScan.candidates[0];
  if (topCand) {
    renderSampleInspector(
      topCand.frameIndex,
      topCand.startSampleNumber - 1,
      session.blockSize,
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
      throw new Error(`Desteklenmeyen dosya uzantısı ("${file.name}"). Yalnızca .REC ve .CSV dosyaları desteklenir.`);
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
  // Progressive Disclosure Drawer Toggle
  const advDrawer = $('advancedDrawer');
  const advBtn = $('toggleAdvancedBtn');
  advBtn.onclick = () => {
    const isOpen = advDrawer.classList.toggle('open');
    advDrawer.setAttribute('aria-hidden', String(!isOpen));
    advBtn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      advDrawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  // Candidate Card Close & Add Note Buttons
  $('candCardCloseBtn').onclick = () => showCandidateCard(null);
  $('candCardMarkBtn').onclick = () => {
    if (!session || !selectedCandidate) return;
    const item = selectedCandidate;
    const devMv = item.measuredDeviationMv ?? item.deltaMv ?? 0;
    marks.push({
      a: item.startX,
      b: item.endX,
      channel: item.channelName,
      startFrame: item.frameNumber,
      startSample: item.startSampleNumber,
      endFrame: item.frameNumber,
      endSample: item.endSampleNumber,
      axisType: 'nominal_time_s',
      verdict: `İnceleme Adayı (${item.categoryLabel})`,
      note: `${item.channelName} Kare ${item.frameNumber} #${item.peakSampleNumber}: ${devMv.toFixed(0)} mV`
    });
    renderMarksTable();
    Plotly.relayout('plot', { shapes: buildShapes() });
  };

  // Optional Product Info Panel (Section 7)
  $('prodApplyBtn').onclick = async () => {
    if (!session) return;
    session.setProductConfig({
      strokeMm: Number($('prodStrokeMm').value) || null,
      fullScaleV: Number($('prodFsV').value) || null,
      toleranceMv: Number($('prodTolMv').value) || null
    });
    updateMetadataAndHeader();
    renderAnalysisTables();
    updateCursorReadout();
    if (selectedCandidate) showCandidateCard(selectedCandidate);
    await refreshPlotPreservingViewport();
  };

  $('prodClearBtn').onclick = async () => {
    if (!session) return;
    $('prodStrokeMm').value = '';
    $('prodFsV').value = '';
    $('prodTolMv').value = '';
    session.setProductConfig({ strokeMm: null, fullScaleV: null, toleranceMv: null });
    updateMetadataAndHeader();
    renderAnalysisTables();
    updateCursorReadout();
    if (selectedCandidate) showCandidateCard(selectedCandidate);
    await refreshPlotPreservingViewport();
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

  // Navigation Controls
  $('reset').onclick = async () => {
    if (!session) return;
    showCandidateCard(null);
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

  // Advanced View & Analysis Mode Selectors
  $('dragModeSelect').onchange = () => refreshPlotPreservingViewport();
  $('upperAxisMode').onchange = async () => {
    await refreshPlotPreservingViewport();
    await fitY();
  };
  $('lowerMode').onchange = () => {
    y2range = null;
    refreshPlotPreservingViewport();
  };

  $('blockSizeSelect').onchange = async () => {
    if (!session) return;
    session.setBlockSize(Number($('blockSizeSelect').value));
    currentClueCursorIndex = -1;
    updateMetadataAndHeader();
    renderAnalysisTables();
    renderSampleInspector(inspectedNeighborhood.frameIndex, 0, session.blockSize, null);
    await refreshPlotPreservingViewport();
  };

  // Y-Axis & Display V/div Controls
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

  $('applyDiv').onclick = async () => {
    const div = Number($('viewDiv').value);
    const center = Number($('viewCenter').value);
    const divCount = Number($('viewDivCount').value) || 8;
    if (!(div > 0) || !Number.isFinite(center)) return;
    const halfSpan = (divCount / 2) * div;
    await setY([center - halfSpan, center + halfSpan], {
      tickmode: 'linear',
      dtick: div,
      tick0: center
    });
  };

  $('plot').addEventListener('dblclick', () => {
    Plotly.relayout('plot', { 'yaxis.dtick': null, 'yaxis.tickmode': 'auto' });
  });

  // View Overlay Checkboxes
  $('bounds').onchange = () => Plotly.relayout('plot', { shapes: buildShapes() });
  $('showCluePins').onchange = () => refreshPlotPreservingViewport();
  $('showMarkers').onchange = () => refreshPlotPreservingViewport();
  $('showTrend').onchange = () => refreshPlotPreservingViewport();
  $('detailedStats').onchange = () => updateStats();
  $('onlyNotableSamples').onchange = () =>
    renderSampleInspector(
      inspectedNeighborhood.frameIndex,
      inspectedNeighborhood.startSampleIndex,
      inspectedNeighborhood.count,
      inspectedNeighborhood.peakSampleNumber
    );

  // Channel Role Selectors
  const onRoleChange = async () => {
    if (!session) return;
    const r1 = $('roleCh1').value;
    const r2 = $('roleCh2').value;
    session.setChannelRole(0, r1 === 'auto' ? null : r1);
    session.setChannelRole(1, r2 === 'auto' ? null : r2);
    updateMetadataAndHeader();
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };
  $('roleCh1').onchange = onRoleChange;
  $('roleCh2').onchange = onRoleChange;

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
    await Plotly.relayout('plot', { shapes: buildShapes(), annotations: buildAnnotations() });
  };

  // Manual Calibration Controls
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
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };
  $('calReset').onclick = async () => {
    if (!session) return;
    const key = $('calGroup').value;
    session.resetCalibrationOverride(key);
    syncCalibrationReadout();
    updateMetadataAndHeader();
    renderFlagsTable();
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };

  // Companion CSV Cross-Check Input
  $('csvCheckFile').onchange = async e => {
    const f = e.target.files[0];
    if (!f || !session) return;
    try {
      $('err').textContent = '';
      const csvRec = parseCSV(await f.text(), f.name, { isDemo: false });
      session.setCompanionCSV(csvRec);
      syncCalibrationReadout();
      updateMetadataAndHeader();
      await refreshPlotPreservingViewport();
    } catch (err) {
      $('err').textContent = `CSV doğrulama hatası: ${err.message}`;
    }
  };

  // Candidate Scanner Sensitivity Preset & Filters
  $('scanModeSelect').onchange = async () => {
    if (!session) return;
    const mode = $('scanModeSelect').value;
    const preset = SENSITIVITY_PRESETS[mode] || SENSITIVITY_PRESETS.sensitive;
    $('scanSpikeMv').value = preset.outlierMinMv;
    $('scanDropoutMv').value = preset.dropoutMinMv;
    $('scanInstabMv').value = preset.instabilityMinMv;
    $('scanRefMv').value = preset.refSwingMinMv;
    session.updateScannerOptions(preset);
    currentClueCursorIndex = -1;
    updateMetadataAndHeader();
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };

  const onFilterChange = async () => {
    currentClueCursorIndex = -1;
    renderAnalysisTables();
    if ($('showCluePins').checked) {
      await refreshPlotPreservingViewport();
    }
  };
  $('candFilterCh').onchange = onFilterChange;
  $('candFilterSev').onchange = onFilterChange;
  $('candFilterCat').onchange = onFilterChange;

  $('scanApply').onclick = async () => {
    if (!session) return;
    session.updateScannerOptions({
      outlierMinMv: Math.max(10, Number($('scanSpikeMv').value) || 165),
      dropoutMinMv: Math.max(20, Number($('scanDropoutMv').value) || 240),
      instabilityMinMv: Math.max(20, Number($('scanInstabMv').value) || 215),
      refSwingMinMv: Math.max(40, Number($('scanRefMv').value) || 280)
    });
    currentClueCursorIndex = -1;
    updateMetadataAndHeader();
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };

  $('scanReset').onclick = async () => {
    if (!session) return;
    $('scanModeSelect').value = 'sensitive';
    const preset = SENSITIVITY_PRESETS.sensitive;
    $('scanSpikeMv').value = preset.outlierMinMv;
    $('scanDropoutMv').value = preset.dropoutMinMv;
    $('scanInstabMv').value = preset.instabilityMinMv;
    $('scanRefMv').value = preset.refSwingMinMv;
    session.updateScannerOptions(DEFAULT_SCANNER_OPTIONS);
    currentClueCursorIndex = -1;
    updateMetadataAndHeader();
    renderAnalysisTables();
    await refreshPlotPreservingViewport();
  };

  // Marking & Annotations
  $('mark').onclick = () => {
    $('markForm').classList.toggle('open');
    if ($('markForm').classList.contains('open')) {
      $('markNoteInput').focus();
      $('markNoteInput').select();
    }
  };
  $('markCancelBtn').onclick = () => {
    $('markForm').classList.remove('open');
  };
  $('markSaveBtn').onclick = () => {
    if (!session) return;
    const note = $('markNoteInput').value.trim() || 'İncelenecek bölge';
    const verdict = $('markVerdict').value;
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
    Plotly.relayout('plot', { shapes: buildShapes() });
  };

  // CSV Exports
  $('export').onclick = () => {
    if (!session) return;
    const csvContent = exportAnnotationsCSV(session, marks);
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.recording.name.replace(/\.[^.]+$/, '')}_inceleme_notlari.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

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

  // Keyboard Shortcuts
  document.addEventListener('keydown', async e => {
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
      await zoomX(session.extent[0], session.extent[1], null);
      await fitY();
    }
  });

  // Fullscreen Support (FR-09: keeps main plot, lower plot, legend, and scale/center controls together)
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
      if (!p || !p._fullLayout) return;
      const targetH = scopeExpanded()
        ? Math.max(360, p.clientHeight)
        : Math.max(540, window.innerHeight - 122);
      Plotly.relayout(p, { height: targetH, autosize: true })
        .then(() => Plotly.Plots.resize(p))
        .catch(console.warn);
    });
  }
  function updateScopeFullscreenState() {
    const on = scopeExpanded();
    fullscreenButton.textContent = on ? '⛶ Tam ekrandan çık' : '⛶ Tam ekran';
    fullscreenButton.setAttribute('aria-pressed', String(on));
    resizeScope();
  }
  fullscreenButton.onclick = async () => {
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
      $('err').textContent = `Dosya açılamadı: ${err.message || err}`;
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
        $('err').textContent = `İleti işlenemedi: ${err.message || err}`;
      }
    });
  }

  const embeddedMap = window.__WF_EMBEDDED_FIXTURES__ || {};
  const availableKeys = Object.keys(embeddedMap);

  if (availableKeys.length > 0 && embeddedMap.SAMPLE_NOISY) {
    const initialRec = await loadEmbeddedFixture('SAMPLE_NOISY');
    await loadRecording(initialRec);
  } else {
    // Production build without embedded company demo fixtures
    const demoSel = $('demo');
    demoSel.replaceChildren();
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '— Çalışma Dosyası —';
    demoSel.append(emptyOpt);
    if (demoSel.parentElement) {
      demoSel.parentElement.style.display = 'none';
    }
    $('sourceBadge').className = 'badge badge-status';
    $('sourceBadge').textContent = 'Dosya Bekleniyor';
    $('statsText').textContent =
      "Kayıt açılmadı — '📂 Dosya Aç' ile .REC / .CSV seçin veya pencereye sürükleyip bırakın.";
    await Plotly.react(
      'plot',
      [],
      {
        paper_bgcolor: '#ffffff',
        plot_bgcolor: '#ffffff',
        margin: { l: 64, r: 18, t: 24, b: 42 },
        xaxis: { title: 'Nominal kayıt süresi (s)', range: [0, 1], gridcolor: '#e2e8f0' },
        yaxis: { domain: [0.32, 1], title: 'Gerilim (V)', range: [0, 10], gridcolor: '#e2e8f0' },
        yaxis2: { domain: [0, 0.24], title: 'Yerel dalgalanma (mV)', range: [0, 200], gridcolor: '#e2e8f0' },
        annotations: [
          {
            xref: 'paper',
            yref: 'paper',
            x: 0.5,
            y: 0.65,
            showarrow: false,
            text: "İncelemek için '📂 Dosya Aç' butonunu kullanın veya .REC / .CSV dosyasını sürükleyip bırakın.",
            font: { size: 15, color: '#475569' }
          }
        ]
      },
      PLOTLY_CONFIG
    );
  }

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.postMessage({ type: 'app-ready' });
  }
}
