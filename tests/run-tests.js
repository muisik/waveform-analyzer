/**
 * Comprehensive Automated Test Suite (Section 8 & Section 11)
 * Runs fixture regression, negative parser tests, calibration/view invariants,
 * residual/candidate unit tests, and 3.2M-point (1000-frame) performance benchmarks.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { parseREC, EXPECTED_REC_BYTE_LENGTH } from '../src/io/rec-parser.js';
import { parseCSV } from '../src/io/csv-parser.js';
import {
  convertChannelFrame,
  crossCheckWithCSV,
  CONVERSION_STATUS,
  calGroupKey
} from '../src/calibration/voltage.js';
import { computeBlockResidual } from '../src/analysis/local-variation.js';
import { CHANNEL_ROLES, SENSITIVITY_PRESETS } from '../src/analysis/events.js';
import { createRecordingSession, computeEquivalentPosition } from '../src/model/recording.js';
import {
  REFERENCE_KINDS,
  PULSE_REF_GROUP_ID,
  getReferenceProfileKind,
  formatPulseVoltageClass,
  getStrokeGroupId,
  buildReferenceProfileFromSession,
  buildGroupAverageProfile,
  normalizeStoredReferenceProfile,
  estimateStrokePosition,
  exportReferenceProfileJson,
  exportReferenceLibraryJson,
  parseImportedReferenceProfile,
  parseImportedReferenceEntries
} from '../src/model/profiles.js';
import {
  POSITION_RELIABILITY,
  inferProvisionalWiperRange,
  estimateVoltageAtSampleRobust,
  estimateFindingPosition,
  buildSpatialFindingGroups
} from '../src/analysis/position.js';
import { encodeImagesToPdfBytes } from '../src/export/pdf-writer.js';
import {
  PHOTO_CROP_PRESETS,
  computeCropSourceRect,
  estimateDataUrlByteLength,
  formatPhotoByteSize,
  normalizeFindingPhoto
} from '../src/export/photo-crop.js';
import { buildEvidenceModel, buildInspectionReportModel, computeHeaderTheme } from '../src/export/evidence-export.js';
import { exportMeasurementsCSV } from '../src/export/measurements.js';
import { getChannelRoleLabelText, getLowerModeMeta } from '../src/i18n/translations.js';
import { exportAnnotationsCSV } from '../src/export/annotations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const fixturesDir = path.join(rootDir, 'fixtures');

let passed = 0;
function test(name, fn) {
  const t0 = performance.now();
  fn();
  const dt = (performance.now() - t0).toFixed(1);
  passed++;
  console.log(`  [PASS] ${name} (${dt} ms)`);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function median(arr) {
  const s = Float64Array.from(arr).sort();
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

console.log('=== Waveform Analyzer — Test Suite ===\n');

// ---------------------------------------------------------------------------
// 1. Fixture Regression Tests (Section 8)
// ---------------------------------------------------------------------------
console.log('1. Fixture Regression Tests (Section 8)');

const rawClean = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_CLEAN.rec'));
const rawNoisy = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_NOISY.rec'));
const rawFrame1 = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_FRAME1.csv'));

test('SHA-256 hashes of deterministic synthetic fixtures match specification', () => {
  assert.equal(sha256(rawClean), '3d43c6ed5ccececd41313c5cb7d1a8e68d6a23334876924363cdfaf39564e403');
  assert.equal(sha256(rawNoisy), '80f10a7373625d8b0bdaaa63909ca7f12c0335fa1cf986b2d96e2a6b8f72bf26');
  assert.equal(sha256(rawFrame1), 'a51351aa045f5ba01292d893502fd84d6d27ee3efacae65246c462083beb8e03');
});

const recClean = parseREC(rawClean, 'SAMPLE_CLEAN.rec');
const recNoisy = parseREC(rawNoisy, 'SAMPLE_NOISY.rec');
const csvFrame1 = parseCSV(rawFrame1.toString('utf8'), 'SAMPLE_FRAME1.csv');

const sessionClean = createRecordingSession(recClean);
const sessionNoisy = createRecordingSession(recNoisy, { companionCsvRecording: csvFrame1 });
const sessionFrame1 = createRecordingSession(csvFrame1);

test('SAMPLE_CLEAN regression metrics (36 frames, 57,600 samples/ch, timestamps, voltage ranges, 30->31 scale change)', () => {
  assert.equal(recClean.validFrameCount, 36);
  assert.equal(sessionClean.totalSamplesPerChannel, 57600);
  assert.equal(sessionClean.extent[1], 18.0);
  assert.equal(recClean.staleSlotInfo.staleNonEmptySlotsCh1, 0);
  assert.equal(recClean.staleSlotInfo.staleNonEmptySlotsCh2, 0);

  const ts = sessionClean.timestampSummary;
  assert.ok(Math.abs(ts.totalTimestampSpanSec - 13.895) < 1e-6);
  assert.ok(Math.abs(ts.medianDeltaSec - 0.397) < 1e-6);

  const sCh1 = sessionClean.computeVisibleStats(0);
  const sCh2 = sessionClean.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 4.44) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 5.28) < 1e-9);
  assert.ok(Math.abs(sCh2.min - 0.08) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 9.92) < 1e-9);

  // Frame 30 (idx 29) -> Frame 31 (idx 30) scale change transition (1 V/div -> 2 V/div)
  assert.equal(recClean.frames[29].ch[0].scale, 1);
  assert.equal(recClean.frames[30].ch[0].scale, 2);
  assert.equal(sessionClean.flags.length, 1);
  assert.equal(sessionClean.flags[0].fromFrameNumber, 30);
  assert.equal(sessionClean.flags[0].toFrameNumber, 31);
});

test('SAMPLE_NOISY regression metrics (24 valid frames, 12 stale slots ignored, 38,400 samples/ch, voltage ranges)', () => {
  assert.equal(recNoisy.validFrameCount, 24);
  assert.equal(recNoisy.frames.length, 24);
  assert.equal(sessionNoisy.totalSamplesPerChannel, 38400);
  assert.equal(sessionNoisy.extent[1], 12.0);

  // Stale slots 25..36 (12 slots per channel) detected in diagnostic metadata but excluded from frames
  assert.equal(recNoisy.staleSlotInfo.staleNonEmptySlotsCh1, 12);
  assert.equal(recNoisy.staleSlotInfo.staleNonEmptySlotsCh2, 12);

  const ts = sessionNoisy.timestampSummary;
  assert.ok(Math.abs(ts.totalTimestampSpanSec - 9.131) < 1e-6);
  assert.ok(Math.abs(ts.medianDeltaSec - 0.397) < 1e-6);

  const sCh1 = sessionNoisy.computeVisibleStats(0);
  const sCh2 = sessionNoisy.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 5.16) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 5.84) < 1e-9);
  assert.ok(Math.abs(sCh2.min - 0.08) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 9.92) < 1e-9);
});

test('SAMPLE_FRAME1 CSV regression & 3,200-value cross-check against SAMPLE_NOISY Frame 1 within 1e-9 V', () => {
  assert.equal(csvFrame1.validFrameCount, 1);
  assert.equal(sessionFrame1.totalSamplesPerChannel, 1600);
  assert.equal(sessionFrame1.extent[1], 0.5);

  const sCh1 = sessionFrame1.computeVisibleStats(0);
  const sCh2 = sessionFrame1.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 5.48) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 5.64) < 1e-9);
  assert.ok(Math.abs(sCh1.mean - 5.56) < 1e-2);
  assert.ok(Math.abs(sCh2.min - 0.08) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 1.60) < 1e-9);

  const report = sessionNoisy.crossCheckReport;
  assert.equal(report.verified, true);
  assert.equal(report.matchedFrameNumber, 1);
  assert.equal(report.matchedPointCount, 3200);
  assert.equal(report.totalPointCount, 3200);
  assert.ok(report.maxAbsDiffV <= 1e-9);

  // Frame 1 provenance status upgraded to csv_cross_checked, Frame 2 remains file_metadata_inferred
  assert.equal(sessionNoisy.frameConversionParams[0][0].status, CONVERSION_STATUS.CSV_CROSS_CHECKED);
  assert.equal(sessionNoisy.frameConversionParams[1][0].status, CONVERSION_STATUS.CSV_CROSS_CHECKED);
  assert.equal(sessionNoisy.frameConversionParams[0][1].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);

  // Pair ordering observation on SAMPLE_NOISY Frame 1 (800/800 on CH1, 800/800 on CH2)
  assert.equal(sessionNoisy.pairOrderingSummary[0].firstGeSecondCount, 800);
  assert.equal(sessionNoisy.pairOrderingSummary[1].firstGeSecondCount, 800);
});

// ---------------------------------------------------------------------------
// 2. Negative Parser Tests (Section 11)
// ---------------------------------------------------------------------------
console.log('\n2. Negative Parser Tests (Section 11)');

test('Rejects truncated or wrong-sized REC buffer', () => {
  assert.throws(() => parseREC(new Uint8Array(1024)), /Desteklenmeyen REC dosya boyutu/);
  assert.throws(() => parseREC(null), /Boş veri tamponu/);
});

test('Rejects REC with zero or excessive validFrameCount or wrong capacity', () => {
  const badZero = Buffer.from(rawNoisy);
  badZero.writeUInt16LE(0, 24);
  assert.throws(() => parseREC(badZero), /REC başlık değerleri beklenen yapıda değil/);

  const badExcess = Buffer.from(rawNoisy);
  badExcess.writeUInt16LE(1001, 24);
  assert.throws(() => parseREC(badExcess), /REC başlık değerleri beklenen yapıda değil/);

  const badCap = Buffer.from(rawNoisy);
  badCap.writeUInt16LE(500, 22);
  assert.throws(() => parseREC(badCap), /REC başlık değerleri beklenen yapıda değil/);
});

test('Rejects REC with unrecognized scale, scale=0, or excessive offset', () => {
  const badScaleZero = Buffer.from(rawNoisy);
  badScaleZero.writeUInt16LE(0, 32 + 386);
  assert.throws(() => parseREC(badScaleZero), /Tanınmayan kanal kalibrasyonu/);

  const badScaleWeird = Buffer.from(rawNoisy);
  badScaleWeird.writeUInt16LE(333, 32 + 386);
  assert.throws(() => parseREC(badScaleWeird), /Tanınmayan kanal kalibrasyonu/);

  const badOffset = Buffer.from(rawNoisy);
  badOffset.writeInt16LE(900, 32 + 398);
  assert.throws(() => parseREC(badOffset), /Tanınmayan kanal kalibrasyonu/);
});

test('Rejects REC with corrupt block marker, point count, or span', () => {
  const badMarker = Buffer.from(rawNoisy);
  badMarker.writeUInt32LE(99, 32);
  assert.throws(() => parseREC(badMarker), /Geçersiz veya desteklenmeyen kare yapısı/);

  const badPoints = Buffer.from(rawNoisy);
  badPoints.writeUInt32LE(800, 32 + 108);
  assert.throws(() => parseREC(badPoints), /Geçersiz veya desteklenmeyen kare yapısı/);

  const badSpan = Buffer.from(rawNoisy);
  badSpan.writeBigUInt64LE(0n, 32 + 112);
  assert.throws(() => parseREC(badSpan), /Zaman penceresi alanı doğrulanamadı/);
});

test('Rejects malformed CSV inputs (missing headers, bad unit, missing column, count mismatch, NaN)', () => {
  assert.throws(() => parseCSV(''), /Boş veya geçersiz/);
  assert.throws(() => parseCSV('Random,Header\n1,2'), /Beklenen UNI-T CSV başlığı bulunamadı/);
  assert.throws(
    () => parseCSV('Time Base:50ms\nSampling Rate:40kSa/s\nData Uint:ohm\nData points:2\n1,2\n3,4'),
    /CSV gerilim birimi tanınmadı/
  );
  assert.throws(
    () => parseCSV('\uFEFFTime Base:50ms\nSampling Rate:40kSa/s\nData Uint:mv\nData points:2\n100\n200,300'),
    /İki kanal sütunu bekleniyor/
  );
  assert.throws(
    () => parseCSV('Time Base:50ms\nSampling Rate:40kSa/s\nData Uint:mv\nData points:2\n100,abc\n200,300'),
    /geçersiz sayısal değer/
  );
  assert.throws(
    () => parseCSV('Time Base:50ms\nSampling Rate:40kSa/s\nData Uint:mv\nData points:5\n100,200\n300,400'),
    /CSV nokta sayısı başlıkla eşleşmiyor/
  );
});

// ---------------------------------------------------------------------------
// 3. Invariant & Calibration / Export Round-Trip Tests (Section 11)
// ---------------------------------------------------------------------------
console.log('\n3. Invariants, Manual Calibration & Export Round-Trip Tests (Section 11)');

test('Manual calibration affects only selected group, marks manual_unverified, and reset restores exact values', () => {
  const s = createRecordingSession(recClean);
  // SAMPLE_CLEAN has two CH1 groups: 0:1:80 (frames 1..30) and 0:2:80 (frames 31..36)
  const key1V = calGroupKey(0, 1, 80);

  const origFrame1Val0 = s.values[0][0][0];
  const origFrame31Val0 = s.values[0][30][0];
  const origCh2Val0 = s.values[1][0][0];

  // Override only 0:1:80
  s.setCalibrationOverride(key1V, 100, 20);
  assert.notEqual(s.values[0][0][0], origFrame1Val0);
  assert.equal(s.frameConversionParams[0][0].status, CONVERSION_STATUS.MANUAL_UNVERIFIED);

  // Other group (0:2:80) and CH2 remain completely untouched
  assert.equal(s.values[0][30][0], origFrame31Val0);
  assert.equal(s.frameConversionParams[0][30].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);
  assert.equal(s.values[1][0][0], origCh2Val0);

  // Reset restores exact bit-identical voltages
  s.resetCalibrationOverride(key1V);
  assert.equal(s.values[0][0][0], origFrame1Val0);
  assert.equal(s.frameConversionParams[0][0].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);
});

test('Measurements CSV export preserves all raw codes, voltages, and provenance without fabricating CSV raw codes', () => {
  // Single frame range export on SAMPLE_NOISY Frame 1
  const csvOut = exportMeasurementsCSV(sessionNoisy, { nominalRange: [0, 0.5] });
  const lines = csvOut.split('\r\n');
  assert.equal(lines.length, 1 + 3200); // header + 1600 * 2 channels
  const firstRow = lines[1].split(',');
  assert.equal(firstRow[0], '1'); // frame 1
  assert.equal(firstRow[1], '1'); // sample 1
  assert.equal(firstRow[4], '1'); // CH1
  assert.equal(firstRow[5], String(recNoisy.frames[0].ch[0].raw[0])); // exact raw code round-trip
  assert.equal(firstRow[11], 'csv_cross_checked');

  // CSV source export has empty raw_code (never fabricated)
  const csvFromCsv = exportMeasurementsCSV(sessionFrame1);
  const csvLines = csvFromCsv.split('\r\n');
  assert.equal(csvLines.length, 1 + 3200);
  const rowFromCsv = csvLines[1].split(',');
  assert.equal(rowFromCsv[5], ''); // raw_code is empty
  assert.equal(rowFromCsv[11], 'csv_voltage');

  // Annotations export includes provenance fingerprint and axis type
  const annCsv = exportAnnotationsCSV(sessionNoisy, [
    { a: 9.5, b: 10.0, startFrame: 20, startSample: 1, endFrame: 20, endSample: 1600, verdict: 'İnceleme Adayı', note: 'CH1 640mV dalgalanma' }
  ]);
  assert.ok(annCsv.includes('SAMPLE_NOISY.rec'));
  assert.ok(annCsv.includes('CH1 640mV dalgalanma'));
});

// ---------------------------------------------------------------------------
// 4. Residual, Turnaround Curvature & Candidate Unit Tests (Section 11)
// ---------------------------------------------------------------------------
console.log('\n4. Metric & Candidate Scanner Unit Tests (Section 11)');

test('Constant signal and pure linear ramp produce ~0 mV residual; spike increases residual width', () => {
  const constant64 = new Float64Array(64).fill(5.0);
  const resConst = computeBlockResidual(constant64);
  assert.ok(resConst.p90Mv < 1e-9);
  assert.ok(resConst.ppMv < 1e-9);

  const ramp64 = Float64Array.from({ length: 64 }, (_, i) => 1.0 + i * 0.05);
  const resRamp = computeBlockResidual(ramp64);
  assert.ok(resRamp.p90Mv < 1e-9);
  assert.ok(resRamp.ppMv < 1e-9);

  // Inject single spike onto linear ramp
  const spikedRamp = ramp64.slice();
  spikedRamp[32] += 0.8; // +800 mV spike
  const resSpike = computeBlockResidual(spikedRamp);
  assert.ok(resSpike.ppMv > 750);
  assert.equal(resSpike.maxAbsResOffset, 32);
});

test('Smooth direction reversal (parabolic turnaround) has ~0 quadratic residual and is not misclassified as instability', () => {
  // Simulate smooth turnaround peak: v(k) = 8.0 - 0.002 * (k - 31.5)^2
  const turnaround64 = Float64Array.from({ length: 64 }, (_, k) => 8.0 - 0.002 * (k - 31.5) ** 2);
  const resTurn = computeBlockResidual(turnaround64);
  assert.ok(resTurn.p90Mv > 500, 'Linear residual sees parabolic curvature');
  assert.ok(resTurn.quadP90Mv < 1e-6, 'Quadratic residual removes smooth turnaround curvature completely');
});

test('Short/single-frame data returns safe UNKNOWN (Generic) channel role; multi-frame fixture suggests noise/wiper', () => {
  assert.deepEqual(sessionFrame1.roleSuggestion.roles, [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN]);
  assert.deepEqual(sessionNoisy.roleSuggestion.roles, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);
});

test('Adaptive multi-scale scanner detects all synthetic fixture targets, fixes 0.9x ratio bugs, and clusters bursts', () => {
  assert.equal(sessionClean.candidateScan.findings.length, 1, 'SAMPLE_CLEAN should have 1 high finding');
  assert.ok(sessionNoisy.candidateScan.findings.length >= 5, 'SAMPLE_NOISY should have prioritized grouped findings');

  // Verify SAMPLE_CLEAN CH1 Frame 24 #981 (600 mV spike) is detected with highest priority
  const f24Clue = sessionClean.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 24 && c.startSampleNumber <= 981 && c.endSampleNumber >= 981
  );
  assert.ok(f24Clue, 'SAMPLE_CLEAN CH1 Frame 24 #981 spike clue should be detected');
  assert.equal(f24Clue.priorityTier, 'high');
  assert.ok(f24Clue.measuredDeviationMv >= 500, `Expected >=500 mV on F24 #981, got ${f24Clue.measuredDeviationMv}`);
  assert.ok(f24Clue.otherChannelBehavior.includes('CH2'), 'Other channel behavior must be included');
  assert.ok(f24Clue.suspicionReason.length > 0, 'Suspicion reason must be included');
  assert.ok(Number.isFinite(f24Clue.lsbEquivalent) && f24Clue.lsbEquivalent > 0);

  // Verify SAMPLE_NOISY CH1 F20 #1541 (640 mV), F16 #521 (560 mV), F8 #641 (480 mV) grouped cleanly
  const f20Clue = sessionNoisy.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 20 && c.startSampleNumber <= 1541 && c.endSampleNumber >= 1541
  );
  assert.ok(f20Clue && f20Clue.measuredDeviationMv >= 600, 'SAMPLE_NOISY CH1 F20 #1541 (640 mV) must be high priority');

  const f16Clue = sessionNoisy.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 16 && c.startSampleNumber <= 521 && c.endSampleNumber >= 521
  );
  assert.ok(f16Clue && f16Clue.measuredDeviationMv >= 520, 'SAMPLE_NOISY CH1 F16 #521 (560 mV) must be high priority');

  const f8Matches = sessionNoisy.candidateScan.findings.filter(
    c => c.channelIndex === 0 && c.frameNumber === 8 && c.endSampleNumber >= 638 && c.startSampleNumber <= 644
  );
  assert.equal(f8Matches.length, 1, 'SAMPLE_NOISY CH1 F8 repeated burst should merge into 1 grouped finding');
  assert.ok(f8Matches[0].measuredDeviationMv >= 440);

  // Section 9: Zero <= 1.0x false local_thickness_increase bugs & SAMPLE_NOISY CH2 natural quantization not promoted to high fault
  for (const s of [sessionClean, sessionNoisy]) {
    const badRatio = s.candidateScan.findings.filter(
      f => f.category === 'local_thickness_increase' && f.baselineRatio <= 1.0
    );
    assert.equal(badRatio.length, 0, 'Relative thickening ratio must strictly exceed 1.0x');
  }
  const ch2High = sessionNoisy.candidateScan.findings.filter(f => f.channelIndex === 1 && f.priorityTier === 'high');
  assert.equal(ch2High.length, 0, 'SAMPLE_NOISY CH2 natural ripple must not raise high-priority alerts');

  // Verify Section 7 Equivalent Position Fluctuation calculation applies ONLY to wiper, NEVER noise
  const eqWiper = computeEquivalentPosition(160, { strokeMm: 100, fullScaleV: 10, toleranceMv: 100 }, 'wiper');
  assert.ok(Math.abs(eqWiper.pctFs - 1.6) < 1e-9);
  assert.ok(Math.abs(eqWiper.equivMm - 1.6) < 1e-9);
  assert.equal(eqWiper.exceedsTolerance, true);
  assert.ok(eqWiper.formattedText.includes('1.60 mm eşdeğer konum dalgalanması'));

  const eqNoise = computeEquivalentPosition(160, { strokeMm: 100, fullScaleV: 10, toleranceMv: 100 }, 'noise');
  assert.equal(eqNoise.suppressedForRole, true);
  assert.equal(eqNoise.equivMm, null);
  assert.equal(eqNoise.formattedText, '');

  // Verify supported lower-panel analysis modes (variation & outlier) & dynamic block sizes
  for (const mode of ['variation', 'outlier']) {
    const tr = sessionNoisy.buildLowerVariationTraces(1, mode, [0, 2.0]);
    assert.equal(tr.mode, mode);
    assert.ok(tr.sx.length > 0 && tr.lineY.length > 0);
  }
  const s = createRecordingSession(recNoisy);
  s.setBlockSize(16);
  assert.equal(s.blockMetrics[0].length, 24 * (1600 / 16));
  assert.equal(s.getSampleNeighborhood(19, 1536, 16).length, 16);
});

test('Synthetic signals: baseline-return grouping guard, dropout vs ramp, noise shift, scale invariance, manual cal & Layer B reference', () => {
  const makeRec = (fnCh1, fnCh2, scale1 = 1, scale2 = 2, frameCount = 6, maxCode = 253) => {
    const step1 = scale1 / 25;
    const step2 = scale2 / 25;
    const frames = [];
    for (let fi = 0; fi < frameCount; fi++) {
      const r1 = new Uint8Array(1600);
      const r2 = new Uint8Array(1600);
      for (let k = 0; k < 1600; k++) {
        const v1 = fnCh1(fi, k);
        const v2 = fnCh2(fi, k);
        r1[k] = Math.max(255 - maxCode, Math.min(maxCode, Math.round(v1 / step1 + 32)));
        r2[k] = Math.max(255 - maxCode, Math.min(maxCode, Math.round(v2 / step2 + 78)));
      }
      frames.push({
        frameIndex: fi,
        frameNumber: fi + 1,
        t: fi * 0.4,
        rawTimestampNs: BigInt(fi) * 400000000n,
        span: 0.5,
        rawSpanNs: 500000000n,
        ch2MinusCh1Us: -60,
        ch: [
          { channelIndex: 0, channelName: 'CH1', scale: scale1, offset: 96, raw: r1, relativeTimeSec: fi * 0.4 },
          { channelIndex: 1, channelName: 'CH2', scale: scale2, offset: 50, raw: r2, relativeTimeSec: fi * 0.4 }
        ]
      });
    }
    return { name: 'SYNTH.rec', kind: 'REC', unit: 'V', fs: null, isDemo: false, fingerprint: 'synth001', capacity: 1000, validFrameCount: frameCount, staleSlotInfo: null, frames };
  };

  // A. Pure smooth turnaround + ramp on wiper + quiet flat noise -> ZERO high/medium findings
  const recClean = makeRec(
    () => 5.0,
    (fi, k) => 5.0 - 4.0 * Math.pow((k - 800) / 800, 2)
  );
  const sessClean = createRecordingSession(recClean);
  assert.equal(sessClean.candidateScan.priorityCounts.high, 0);
  assert.equal(sessClean.candidateScan.priorityCounts.medium, 0);

  // B. Grouping & baseline-return guard + step/dropout + DC noise shift + saturation cap (not clipCount*stepMv!)
  const recFaults = makeRec(
    (fi, k) => {
      let v = 5.0;
      if (fi === 2 && (k === 200 || k === 210)) v += 0.52; // closely spaced within 10 samples -> MUST merge to 1 zone
      if (fi === 2 && k === 900) v += 0.52; // 690 samples away across quiet baseline -> MUST remain separate zone!
      if (fi === 3 && k >= 400 && k < 550) v += 0.28; // DC noise shift preserved (not smoothed away!)
      return v;
    },
    (fi, k) => {
      let v = 1.0 + (k / 1600) * 6.0;
      if (fi === 4 && k >= 600 && k < 630) v -= 1.2; // sustained contact dropout step during ramp
      return v;
    }
  );
  const sessFaults = createRecordingSession(recFaults);
  const f2Ch1 = sessFaults.candidateScan.findings.filter(x => x.channelIndex === 0 && x.frameNumber === 3);
  assert.equal(f2Ch1.length, 2, 'Close spikes #200&#210 must merge into 1 while far #900 remains separate');
  const f3Shift = sessFaults.candidateScan.findings.find(x => x.channelIndex === 0 && x.frameNumber === 4);
  assert.ok(f3Shift, 'Noise DC level shift should be preserved instead of detrended away');
  const f4Dropout = sessFaults.candidateScan.findings.find(x => x.channelIndex === 1 && x.frameNumber === 5);
  assert.ok(f4Dropout && f4Dropout.category === 'sudden_dropout' && f4Dropout.priorityTier === 'high');

  // C. Scale invariance: exact same 500 mV fault recorded at 1 V/div vs 2 V/div gets matching high priority
  const spikeAt = (sc) => createRecordingSession(makeRec(
    (fi, k) => 4.8 + (fi === 2 && k === 500 ? 0.52 : 0),
    (fi, k) => (k / 1600) * 8.0,
    sc,
    2
  ));
  const hit1V = spikeAt(1).candidateScan.findings.find(x => x.frameNumber === 3 && x.channelIndex === 0);
  const hit2V = spikeAt(2).candidateScan.findings.find(x => x.frameNumber === 3 && x.channelIndex === 0);
  assert.ok(hit1V && hit2V);
  assert.equal(hit1V.priorityTier, hit2V.priorityTier, 'Same physical fault at different V/div must keep consistent priority tier');

  // D. Manual calibration updates active stepMv & LSB consistently across all findings
  const sCal = spikeAt(1);
  sCal.setCalibrationOverride('0:1:96', 80, 32); // change CH1 from 40 -> 80 mV/LSB
  const hitCal = sCal.candidateScan.findings.find(x => x.frameNumber === 3 && x.channelIndex === 0);
  assert.ok(hitCal && Math.abs(hitCal.stepMv - 80) < 1e-6, 'Manual calibration must update active stepMv in findings');

  // E. CSV without resolution header leaves lsbEquivalent = null (never fabricates fake ADC step)
  const csvNoRes = parseCSV('Time Base:50ms\nSampling Rate:40kSa/s\nData Uint:mv\nData points:10\n100,200\n100,200\n100,200\n100,200\n100,800\n100,200\n100,200\n100,200\n100,200\n100,200', 'no_res.csv');
  const sCsvNoRes = createRecordingSession(csvNoRes);
  assert.equal(sCsvNoRes.candidateScan.channelBaselines[0].typicalStepMv, null);

  // F. ADC saturation deviation is true voltage excursion, NOT clipCount * stepMv
  const satRec = makeRec((fi, k) => (fi === 1 && k >= 100 && k < 300 ? 15 : 4.8), (fi, k) => (k / 1600) * 8.0, 1, 2, 6, 255);
  const sSat = createRecordingSession(satRec);
  const satHit = sSat.candidateScan.findings.find(x => x.category === 'adc_saturation');
  assert.ok(satHit && satHit.saturatedSampleCount === 200);
  assert.ok(satHit.measuredDeviationMv < 6000, 'ADC saturation deviation must be physical V excursion, not clipCount * stepMv');

  // G. Layer B reference comparison: healthy profile flags elevated noise recording
  const refProf = buildReferenceProfileFromSession(sessClean, { name: 'Clean Ref 100mm', family: 'LIN', strokeMm: 100 });
  const noisyRec = makeRec((fi, k) => 5.0 + ((k % 2 === 0 ? 0.16 : -0.16)), (fi, k) => (k / 1600) * 8.0);
  const sNoisy = createRecordingSession(noisyRec, { referenceProfile: refProf });
  assert.equal(sNoisy.candidateScan.layerEval.layerB.status, 'elevated_vs_reference');
});

// ---------------------------------------------------------------------------
// 5. Performance & Scalability Benchmark: 3.2M Values (1,000 Frames) (Section 11)
// ---------------------------------------------------------------------------
console.log('\n5. Performance Benchmark: 1,000 Frames × 1,600 Samples × 2 Channels = 3,200,000 Values');

test('Synthesizes, parses, analyzes, and renders 1,000-frame (3.2M value) REC recording with raw preservation', () => {
  const synthBuf = Buffer.alloc(EXPECTED_REC_BYTE_LENGTH);
  rawClean.copy(synthBuf, 0, 0, 32);
  synthBuf.writeUInt16LE(1000, 22); // capacity = 1000
  synthBuf.writeUInt16LE(1000, 24); // validFrameCount = 1000

  const baseNs = 1000000000n;
  const frameStepNs = 400000000n; // 0.4 s
  const spanNs = 500000000n;      // 0.5 s

  // Populate all 1,000 frames × 2 channels from template blocks in SAMPLE_CLEAN
  const tplCh1 = rawClean.subarray(32, 32 + 2104);
  const tplCh2 = rawClean.subarray(32 + 1000 * 2104, 32 + 1000 * 2104 + 2104);

  for (let i = 0; i < 1000; i++) {
    const off1 = 32 + i * 2104;
    const off2 = 32 + (1000 + i) * 2104;
    tplCh1.copy(synthBuf, off1);
    tplCh2.copy(synthBuf, off2);

    const ts1 = baseNs + BigInt(i) * frameStepNs;
    const ts2 = ts1 - 67000n;
    synthBuf.writeBigUInt64LE(ts1, off1 + 8);
    synthBuf.writeBigUInt64LE(ts2, off2 + 8);
    synthBuf.writeBigUInt64LE(spanNs, off1 + 112);
    synthBuf.writeBigUInt64LE(spanNs, off2 + 112);
  }

  const tParse0 = performance.now();
  const rec1000 = parseREC(synthBuf, 'SYNTH_1000_FRAMES.rec');
  const parseMs = performance.now() - tParse0;

  const tSession0 = performance.now();
  const sess1000 = createRecordingSession(rec1000);
  const sessionMs = performance.now() - tSession0;

  assert.equal(rec1000.validFrameCount, 1000);
  assert.equal(sess1000.totalSamplesPerChannel, 1600000);
  assert.equal(sess1000.totalSamplesPerChannel * 2, 3200000);

  // Full overview trace uses min/max envelope downsampling for fast rendering
  const tOverview0 = performance.now();
  const overviewTrace = sess1000.buildUpperRenderTrace(1, sess1000.extent);
  const overviewMs = performance.now() - tOverview0;
  assert.equal(overviewTrace.isDownsampled, true);
  assert.ok(overviewTrace.renderedPoints < 160000);

  // Zoomed-in trace (e.g., 10 frames = 5.0 s = 16,000 points) automatically switches to 100% raw points!
  const tZoom0 = performance.now();
  const zoomTrace = sess1000.buildUpperRenderTrace(1, [10.0, 15.0]);
  const zoomMs = performance.now() - tZoom0;
  assert.equal(zoomTrace.isDownsampled, false);

  // Full visible stats across all 1.6M points per channel runs on 100% raw data
  const tStats0 = performance.now();
  const fullStats = sess1000.computeVisibleStats(0, sess1000.extent);
  const statsMs = performance.now() - tStats0;
  assert.equal(fullStats.n, 1600000);

  const memMb = (process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1);
  console.log(
    `    -> 3.2M benchmark: parse=${parseMs.toFixed(1)}ms, session+50k-blocks=${sessionMs.toFixed(1)}ms, ` +
    `overview-render=${overviewMs.toFixed(1)}ms, zoom-raw=${zoomMs.toFixed(1)}ms, 1.6M-stats=${statsMs.toFixed(1)}ms, heap=${memMb}MB`
  );
});

// ---------------------------------------------------------------------------
// 6. Position Estimation, Spatial Grouping & Offline PDF/Evidence Models
// ---------------------------------------------------------------------------
console.log('\n6. Position Estimation, Spatial Grouping & Offline PDF/Evidence Tests');

test('Stroke position math: 0-10V, 0-5V, 0-24V, non-zero Vmin, reversed stroke & out-of-range non-clamping', () => {
  // 0-10 V @ 4 V = 40%, 100 mm -> 40 mm
  const p10 = estimateStrokePosition(4.0, { vMinV: 0, vMaxV: 10, strokeMm: 100 });
  assert.ok(Math.abs(p10.pctStroke - 40) < 1e-6);
  assert.ok(Math.abs(p10.estMm - 40) < 1e-6);
  assert.equal(p10.outOfRange, null);

  // 0-5 V @ 2.5 V = 50%, 500 mm -> 250 mm
  const p5 = estimateStrokePosition(2.5, { vMinV: 0, vMaxV: 5, strokeMm: 500 });
  assert.ok(Math.abs(p5.pctStroke - 50) < 1e-6);
  assert.ok(Math.abs(p5.estMm - 250) < 1e-6);

  // 0-24 V @ 8 V = 33.333%
  const p24 = estimateStrokePosition(8.0, { vMinV: 0, vMaxV: 24, strokeMm: 100 });
  assert.ok(Math.abs(p24.pctStroke - 100 / 3) < 1e-5);

  // Non-zero start: 2-10 V @ 6 V = 50% (NOT 60%!)
  const pOffset = estimateStrokePosition(6.0, { vMinV: 2, vMaxV: 10, strokeMm: 200 });
  assert.ok(Math.abs(pOffset.pctStroke - 50) < 1e-6);
  assert.ok(Math.abs(pOffset.estMm - 100) < 1e-6);

  // Reversed stroke: 0-10 V @ 2 V -> 80%
  const pRev = estimateStrokePosition(2.0, { vMinV: 0, vMaxV: 10, strokeMm: 100, strokeReversed: true });
  assert.ok(Math.abs(pRev.pctStroke - 80) < 1e-6);
  assert.ok(Math.abs(pRev.estMm - 80) < 1e-6);

  // Out-of-range voltage MUST NEVER silently clamp to 0% or 100%
  const pOver = estimateStrokePosition(10.6, { vMinV: 0, vMaxV: 10, strokeMm: 100 });
  assert.ok(pOver.pctStroke > 105, `Expected unclamped >105%, got ${pOver.pctStroke}`);
  assert.equal(pOver.outOfRange, 'above');
  const pUnder = estimateStrokePosition(0.1, { vMinV: 0.5, vMaxV: 4.5, strokeMm: 100 });
  assert.ok(pUnder.pctStroke < -9, `Expected unclamped <-9%, got ${pUnder.pctStroke}`);
  assert.equal(pUnder.outOfRange, 'below');
});

test('Robust position estimator: ramp, turnaround, single/multi corruption, frame bounds & insufficient motion', () => {
  // Normal ramp: V(i) = 1.0 + 0.01*i -> at i=300, true V = 4.0 V
  const ramp = Float64Array.from({ length: 600 }, (_, i) => 1.0 + 0.01 * i);
  const estClean = estimateVoltageAtSampleRobust(ramp, 300, 40);
  assert.ok(Math.abs(estClean.voltageV - 4.0) < 0.02);
  assert.equal(estClean.reliability, POSITION_RELIABILITY.GOOD);

  // Single-sample huge corruption right at center i=300 (+9.8 V spike)
  const singleSpike = ramp.slice();
  singleSpike[300] = 9.8;
  const estSingle = estimateVoltageAtSampleRobust(singleSpike, 300, 40);
  assert.ok(Math.abs(estSingle.voltageV - 4.0) < 0.04, `Single spike should recover ~4.0V, got ${estSingle.voltageV}`);

  // Multi-sample corruption burst around center i=299, 300, 301 (+9.5 V) -> adaptive widen & lower confidence
  const multiSpike = ramp.slice();
  multiSpike[299] = 9.5;
  multiSpike[300] = 9.5;
  multiSpike[301] = 9.5;
  const estMulti = estimateVoltageAtSampleRobust(multiSpike, 300, 40);
  assert.ok(Math.abs(estMulti.voltageV - 4.0) < 0.08, `Multi-sample burst should recover ~4.0V via adaptive widen, got ${estMulti.voltageV}`);
  assert.equal(estMulti.reliability, POSITION_RELIABILITY.LOW_CONFIDENCE);

  // Smooth turnaround parabola V(i) = 8.0 - 0.004 * (i - 200)^2 with apex corruption at i=200
  const turn = Float64Array.from({ length: 400 }, (_, i) => 8.0 - 0.004 * (i - 200) ** 2);
  turn[200] = 0.2;
  const estTurn = estimateVoltageAtSampleRobust(turn, 200, 40);
  assert.ok(Math.abs(estTurn.voltageV - 8.0) < 0.08, `Turnaround apex should recover ~8.0V, got ${estTurn.voltageV}`);

  // Frame boundary guard: frame 0 ends at index 49 (V=5V), frame 1 starts at index 0 (V=9V); never blend across boundary!
  const f0 = Float64Array.from({ length: 50 }, () => 5.0);
  const estBoundary = estimateVoltageAtSampleRobust(f0, 49, 40);
  assert.ok(Math.abs(estBoundary.voltageV - 5.0) < 1e-6);

  // Insufficient stroke motion (stationary 5.0V with 10V spike) must return usable=false
  const stat = Float64Array.from({ length: 200 }, (_, i) => (i === 100 ? 10.0 : 5.0));
  const prov = inferProvisionalWiperRange({ frames: [{ ch: [{}, {}] }] }, [null, [stat]], 1);
  assert.equal(prov.usable, false);
  assert.equal(prov.reason, 'insufficient_stroke_motion');

  // Heavy all-window corruption returns UNDETERMINED rather than guessing
  const garbage = Float64Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 0.0 : 10.0));
  const estUndet = estimateVoltageAtSampleRobust(garbage, 50, 40);
  assert.equal(estUndet.reliability, POSITION_RELIABILITY.UNDETERMINED);
});

test('Spatial grouping clusters repeated passes around ~40% while keeping ~78% isolated; role/cal reactive', () => {
  // Create synthetic session with 4 frames: forward pass F1&F2 hitting anomaly at ~4.0V, reverse pass F3 hitting anomaly at ~4.1V, F4 distinct anomaly at ~7.8V
  const makeRecPos = () => {
    const frames = [];
    for (let fi = 0; fi < 4; fi++) {
      const r1 = new Uint8Array(1600);
      const r2 = new Uint8Array(1600);
      for (let k = 0; k < 1600; k++) {
        // Wiper voltage trajectory: F0: 0->5V, F1: 5->10V, F2: 10->5V, F3: 5->0V ... Wait make clean ramp visiting 4.0V on forward & reverse!
        let vw;
        if (fi === 0) vw = (k / 1600) * 9.0; // forward crosses 4.0V around k=711
        else if (fi === 1) vw = 9.0 - (k / 1600) * 9.0; // reverse crosses 4.1V around k=871
        else if (fi === 2) vw = 1.0 + (k / 1600) * 8.0; // forward crosses 4.0V around k=600
        else vw = 8.5 - (k / 1600) * 7.5; // reverse crosses 7.8V around k=149

        let vn = 5.0;
        if (fi === 0 && k === 711) vn += 0.56; // ~40%
        if (fi === 1 && k === 871) vn += 0.60; // ~41% (reverse pass)
        if (fi === 2 && k === 600) vn += 0.52; // ~40% (2nd forward pass)
        if (fi === 3 && k === 150) vn += 0.64; // ~78% (distant)

        r1[k] = Math.max(2, Math.min(253, Math.round(vn / 0.04 + 32)));
        r2[k] = Math.max(2, Math.min(253, Math.round(vw / 0.08 + 78)));
      }
      frames.push({
        frameIndex: fi,
        frameNumber: fi + 1,
        t: fi * 0.4,
        rawTimestampNs: BigInt(fi) * 400000000n,
        span: 0.5,
        rawSpanNs: 500000000n,
        ch2MinusCh1Us: -60,
        ch: [
          { channelIndex: 0, channelName: 'CH1', scale: 1, offset: 96, raw: r1, relativeTimeSec: fi * 0.4 },
          { channelIndex: 1, channelName: 'CH2', scale: 2, offset: 50, raw: r2, relativeTimeSec: fi * 0.4 }
        ]
      });
    }
    return { name: 'SPATIAL_SYNTH.rec', kind: 'REC', unit: 'V', fs: null, isDemo: false, fingerprint: 'spa01', capacity: 1000, validFrameCount: 4, staleSlotInfo: null, frames };
  };

  const s = createRecordingSession(makeRecPos(), {
    productConfig: { vMinV: 0, vMaxV: 10, fullScaleV: 10, strokeMm: 100, family: 'LIN', productModel: 'LIN-100', serialNumber: 'SN-42' }
  });
  const sGroups = s.candidateScan.spatialGroups;
  const cluster40 = sGroups.find(g => g.minPct <= 43 && g.maxPct >= 38);
  const cluster78 = sGroups.find(g => g.minPct >= 73);
  assert.ok(cluster40 && cluster40.occurrenceCount === 3, `Expected 3 grouped occurrences near ~40%, got ${cluster40?.occurrenceCount}`);
  assert.ok(cluster40.passCount >= 2, `Expected >=2 independent passes for forward+reverse recurrences, got ${cluster40.passCount}`);
  assert.ok(cluster78 && cluster78.occurrenceCount === 1, 'Distant ~78% anomaly must stay isolated');

  // Evidence model respects Noise vs Wiper mm separation & Report defaults to 'not_evaluated'
  const repFinding = s.candidateScan.findings.find(f => f.id === cluster40.representativeFindingId);
  const ev = buildEvidenceModel(s, { scope: 'selected', selectedFinding: repFinding, visibleRange: [0, s.extent], lang: 'tr' });
  assert.equal(ev.channels[0].equivMmText, 'mm konum hatasına çevrilmez');
  assert.ok(ev.highlightSection.strokePositionText.includes('strok'));

  const rptDefault = buildInspectionReportModel(s, [{ kind: 'spatial', spatialGroupId: cluster40.id }], { lang: 'en' });
  assert.equal(rptDefault.assessmentCode, 'not_evaluated');
  assert.equal(rptDefault.product.serialPart, 'SN-42');
  assert.ok(rptDefault.items[0].positionLabel.includes('mm'));

  // Re-evaluate live reactivity when calibration or product stroke changes from 100 -> 200 mm
  s.setProductConfig({ vMinV: 0, vMaxV: 10, strokeMm: 200, productModel: 'LIN-200', serialNumber: 'SN-42' });
  const rptUpdated = buildInspectionReportModel(s, [{ kind: 'spatial', spatialGroupId: s.candidateScan.spatialGroups.find(g => g.occurrenceCount === 3).id }], { lang: 'tr' });
  assert.equal(rptUpdated.product.strokePart, '200 mm');
  assert.ok(rptUpdated.items[0].positionLabel.includes('8'), `Expected ~80 mm at 200 mm stroke, got ${rptUpdated.items[0].positionLabel}`);

  // Verify pure-JS PDF 1.4 binary writer emits valid header, MediaBox & %%EOF with minimal 2-byte dummy JPEG segment
  const dummyJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const pdfBytes = encodeImagesToPdfBytes([{ jpegBytes: dummyJpeg, widthPx: 1860, heightPx: 2630 }], { title: 'Test' });
  const pdfAscii = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(pdfAscii.startsWith('%PDF-1.4'));
  assert.ok(pdfAscii.includes('/MediaBox [0 0 595.28 841.89]'));
  assert.ok(pdfAscii.includes('/DCTDecode'));
  assert.ok(pdfAscii.trimEnd().endsWith('%%EOF'));
});

// ---------------------------------------------------------------------------
// 7. Release Regressions (v0.9.0 Generic Release)
// ---------------------------------------------------------------------------
console.log('\n7. Release Regressions (v0.9.0)');

test('Canonical metric consistency across Main Screen, Evidence PNG Model & PDF Report on SAMPLE_NOISY CH1 (160/160/640 mV)', () => {
  const sFresh = createRecordingSession(recNoisy, {
    companionCsvRecording: csvFrame1,
    productConfig: { vMinV: 0, vMaxV: 10, strokeMm: 100, serialNumber: 'SN-2026-09' }
  });
  const mainCh1 = sFresh.computeVisibleStats(0, sFresh.extent, false);
  const baseCh1 = sFresh.candidateScan.channelBaselines[0];
  const evCh1 = buildEvidenceModel(sFresh, { scope: 'full', visibleRange: sFresh.extent, lang: 'tr' }).channels[0];
  const rpt = buildInspectionReportModel(sFresh, [], {
    lang: 'tr',
    brand: { companyName: 'Acme Labs', headerColor: '#1e3a8a', logoHeightPx: 28 }
  });
  const rptCh1 = rpt.channelStability[0];

  assert.equal(Math.round(mainCh1.medianBlockP90Mv), 160);
  assert.equal(Math.round(mainCh1.p95BlockP90Mv), 160);
  assert.equal(Math.round(mainCh1.maxBlockPpMv), 640);

  for (const obj of [
    { med: baseCh1.canonicalP90MedMv, p95: baseCh1.canonicalP90P95Mv, blkMax: baseCh1.canonicalPpMaxMv },
    { med: evCh1.blockP90MedianMv, p95: evCh1.blockP90P95Mv, blkMax: evCh1.blockPpMaxMv },
    { med: rptCh1.medianRippleMv, p95: rptCh1.p95RippleMv, blkMax: rptCh1.blockMaxPpMv }
  ]) {
    assert.ok(Math.abs(obj.med - mainCh1.medianBlockP90Mv) < 1e-6, `Median P5-P95 mismatch: ${obj.med}`);
    assert.ok(Math.abs(obj.p95 - mainCh1.p95BlockP90Mv) < 1e-6, `P95 P5-P95 mismatch: ${obj.p95}`);
    assert.ok(Math.abs(obj.blkMax - mainCh1.maxBlockPpMv) < 1e-6, `Raw block max P-P mismatch: ${obj.blkMax}`);
  }
  assert.equal(rptCh1.metricKind, 'raw');
  assert.ok(Math.round(evCh1.ppMv) >= 675, 'Full-range raw P-P stays explicitly separate (~680 mV)');
  assert.equal(rpt.product.modelSerialPart, 'SN-2026-09');
  assert.equal(rpt.brand.companyName, 'Acme Labs');
  assert.equal(rpt.brand.headerColor, '#1e3a8a');
  assert.ok(rpt.title.includes('Acme Labs') && rpt.title.includes('Waveform'));
});

test('Stationary Wiper frames (0, 2, 4 at fixed 4V) report undetermined passCount instead of false 3 passes', () => {
  const frames = [];
  for (let fi = 0; fi < 5; fi++) {
    const r1 = new Uint8Array(1600);
    const r2 = new Uint8Array(1600);
    for (let k = 0; k < 1600; k++) {
      let vn = 5.0;
      if ((fi === 0 || fi === 2 || fi === 4) && k === 600) vn += 0.56;
      const vw = 4.0; // Strictly stationary constant 4V across all frames!
      r1[k] = Math.max(2, Math.min(253, Math.round(vn / 0.04 + 32)));
      r2[k] = Math.max(2, Math.min(253, Math.round(vw / 0.08 + 78)));
    }
    frames.push({
      frameIndex: fi,
      frameNumber: fi + 1,
      t: fi * 0.4,
      rawTimestampNs: BigInt(fi) * 400000000n,
      span: 0.5,
      rawSpanNs: 500000000n,
      ch2MinusCh1Us: -60,
      ch: [
        { channelIndex: 0, channelName: 'CH1', scale: 1, offset: 96, raw: r1, relativeTimeSec: fi * 0.4 },
        { channelIndex: 1, channelName: 'CH2', scale: 2, offset: 50, raw: r2, relativeTimeSec: fi * 0.4 }
      ]
    });
  }
  const statRec = { name: 'STATIONARY_4V.rec', kind: 'REC', unit: 'V', fs: null, isDemo: false, fingerprint: 'st4v', capacity: 1000, validFrameCount: 5, staleSlotInfo: null, frames };
  const sStat = createRecordingSession(statRec, {
    productConfig: { vMinV: 0, vMaxV: 10, strokeMm: 100 }
  });
  // Stationary CH2 has low variation, so set role overrides explicitly as Noise/Wiper like real operator check
  sStat.setChannelRole(0, CHANNEL_ROLES.NOISE);
  sStat.setChannelRole(1, CHANNEL_ROLES.WIPER);

  const sg = sStat.candidateScan.spatialGroups[0];
  assert.ok(sg && sg.occurrenceCount === 3, `Expected 3 grouped events at stationary 4V, got ${sg?.occurrenceCount}`);
  assert.equal(sg.passCount, null, 'Stationary signal MUST NOT falsely claim 3 independent passes');
  assert.equal(sg.passCountStatus, 'undetermined');
  assert.ok(sg.passCountLabel.toLowerCase().includes('belirlenemedi'));

  const rptStat = buildInspectionReportModel(sStat, [{ kind: 'spatial', spatialGroupId: sg.id }], { lang: 'tr' });
  assert.equal(rptStat.items[0].passCount, null);
  assert.equal(rptStat.items[0].passCountStatus, 'undetermined');
});

test('Provisional range (no user Vmin/Vmax) explicitly marks provisional_inferred distinct from verified stroke %', () => {
  const sNoProd = createRecordingSession(recNoisy, { productConfig: { family: 'Genel', vMinV: null, vMaxV: null, strokeMm: null } });
  assert.equal(sNoProd.candidateScan.resolvedVoltageSpan.rangeSource, 'provisional_inferred');
  assert.equal(sNoProd.candidateScan.strokeCoverage.rangeSource, 'provisional_inferred');
  const sg = sNoProd.candidateScan.spatialGroups[0];
  assert.ok(sg && sg.positionLabel.includes('Geçici ~') && sg.positionLabel.includes('geçici gözlenen aralık'));
});

test('Session language switching (TR <-> EN) relocalizes roles, findings, groups, flags, evidence & report without altering metrics', () => {
  const sLang = createRecordingSession(recNoisy, {
    productConfig: { vMinV: 0, vMaxV: 10, strokeMm: 100 },
    lang: 'tr'
  });
  const trFindingCount = sLang.candidateScan.findings.length;
  const trFirstDev = sLang.candidateScan.findings[0].measuredDeviationMv;
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[0], 'tr'), 'Sabit / Gürültü Kanalı');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'tr'), 'Konum / Hareket Çıkışı');
  assert.equal(getChannelRoleLabelText('unknown', 'tr'), 'Genel Sinyal');
  assert.ok(sLang.roleSuggestion.reasons[0].toLowerCase().includes('gürültü') || sLang.roleSuggestion.reasons[0].toLowerCase().includes('konum'));

  sLang.setLanguage('en');
  assert.equal(sLang.language, 'en');
  assert.equal(sLang.candidateScan.findings.length, trFindingCount);
  assert.equal(sLang.candidateScan.findings[0].measuredDeviationMv, trFirstDev);
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[0], 'en'), 'DC / Noise Monitor');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'en'), 'Position / Motion Output');
  assert.equal(getChannelRoleLabelText('unknown', 'en'), 'Generic Signal');
  assert.ok(sLang.candidateScan.layerEval.layerC.label.includes('Layer C'));
  assert.ok(['High Priority', 'Medium Priority', 'Low Priority', 'Low Priority (LSB Resolution Floor)'].includes(sLang.candidateScan.findings[0].priorityLabel));

  const enLower = sLang.buildLowerVariationTraces(0, 'variation');
  assert.equal(enLower.yAxisTitle, 'Local variation (mV)');

  const enEv = buildEvidenceModel(sLang, { scope: 'full', lang: 'en' });
  assert.equal(enEv.channels[0].roleLabel, 'DC / Noise Monitor');
  assert.equal(enEv.channels[1].roleLabel, 'Position / Motion Output');

  const enRpt = buildInspectionReportModel(sLang, [{ kind: 'spatial', spatialGroupId: sLang.candidateScan.spatialGroups[0].id }], { lang: 'en' });
  assert.ok(enRpt.items[0].passCountLabel.includes('pass') || enRpt.items[0].passCountLabel.includes('undetermined'));

  sLang.setLanguage('tr');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'tr'), 'Konum / Hareket Çıkışı');
  assert.ok(sLang.candidateScan.layerEval.layerC.label.includes('Katman C'));
  assert.equal(sLang.candidateScan.findings[0].measuredDeviationMv, trFirstDev);
});

test('Named reference profile JSON export/import roundtrip & validation', () => {
  const sBase = createRecordingSession(recNoisy, {
    productConfig: { strokeMm: 100, vMinV: 0, vMaxV: 10 }
  });
  const ref = buildReferenceProfileFromSession(sBase, { name: 'LIN-100 Healthy', strokeMm: 100 });
  assert.equal(ref.name, 'LIN-100 Healthy');
  assert.equal(ref.strokeGroupId, 'g_0_300');
  const jsonText = exportReferenceProfileJson(ref);
  const parsed = parseImportedReferenceProfile(jsonText, 'Renamed Ref 100mm', 'en');
  assert.equal(parsed.name, 'Renamed Ref 100mm');
  assert.equal(parsed.strokeMm, 100);
  assert.ok(parsed.noiseStats && Math.abs(parsed.noiseStats.medianP90Mv - ref.noiseStats.medianP90Mv) < 1e-9);
  assert.throws(() => parseImportedReferenceProfile('{"foo":1}', '', 'en'), /channel baseline/);
  assert.throws(() => parseImportedReferenceProfile('{bad json', '', 'tr'), /Geçersiz referans JSON/);

  // 4 stroke groups, mandatory Stroke check, batch JSON & JSONL import/export, and Group Average
  assert.equal(getStrokeGroupId(30), 'g_0_300');
  assert.equal(getStrokeGroupId(300), 'g_0_300');
  assert.equal(getStrokeGroupId(325), 'g_301_500');
  assert.equal(getStrokeGroupId(500), 'g_301_500');
  assert.equal(getStrokeGroupId(550), 'g_501_1250');
  assert.equal(getStrokeGroupId(1250), 'g_501_1250');
  assert.equal(getStrokeGroupId(1500), 'g_1251_plus');

  const sNoStroke = createRecordingSession(recClean);
  assert.throws(() => buildReferenceProfileFromSession(sNoStroke, { requireStroke: true, lang: 'tr' }), /Strok/);

  const ref2 = buildReferenceProfileFromSession(sNoStroke, { name: 'LIN-250 Healthy', strokeMm: 250, requireStroke: true });
  const batchJson = exportReferenceLibraryJson([ref, ref2]);
  const batchParsed = parseImportedReferenceEntries(batchJson, { requireName: true, requireStroke: true, lang: 'en' });
  assert.equal(batchParsed.length, 2);
  assert.equal(batchParsed[0].strokeGroupId, 'g_0_300');
  assert.equal(batchParsed[1].strokeMm, 250);

  // Batch JSONL import + mandatory name/stroke errors
  const jsonl = `${JSON.stringify(ref)}\n${JSON.stringify(ref2)}`;
  assert.equal(parseImportedReferenceEntries(jsonl, { requireName: true, requireStroke: true }).length, 2);
  assert.throws(
    () => parseImportedReferenceEntries(JSON.stringify([{ strokeMm: 100, noiseStats: ref.noiseStats }]), { requireName: true, requireStroke: true, lang: 'en' }),
    /mandatory 'name'/
  );
  assert.throws(
    () => parseImportedReferenceEntries(JSON.stringify([{ name: 'No Stroke', noiseStats: ref.noiseStats }]), { requireName: true, requireStroke: true, lang: 'en' }),
    /mandatory positive 'strokeMm'/
  );

  const avgGroup = buildGroupAverageProfile('g_0_300', [ref, ref2], 'tr');
  assert.ok(avgGroup && avgGroup.isGroupAverage && avgGroup.sourceCount === 2);
  assert.equal(avgGroup.noiseStats.medianP90Mv, (ref.noiseStats.medianP90Mv + ref2.noiseStats.medianP90Mv) / 2);
});

test('Explicit toleranceMv threshold drives deterministic exceedance findings & suppresses below-threshold triggers', () => {
  const sHighTol = createRecordingSession(recNoisy, {
    productConfig: { toleranceMv: 500 }
  });
  const findings500 = sHighTol.candidateScan.findings.filter(f => !f.isSustainedSummary && f.category !== 'adc_saturation');
  assert.ok(findings500.length >= 2, 'Expected high peaks above 500 mV on SAMPLE_NOISY');
  for (const f of findings500) {
    assert.ok(f.measuredDeviationMv >= 500, `Expected >= 500 mV exceedance, got ${f.measuredDeviationMv}`);
    assert.equal(f.category, 'tolerance_exceedance');
    assert.equal(f.exceedsTolerance, true);
  }
  const sVeryHighTol = createRecordingSession(recNoisy, {
    productConfig: { toleranceMv: 900 }
  });
  const findings900 = sVeryHighTol.candidateScan.findings.filter(f => !f.isSustainedSummary && f.category !== 'adc_saturation');
  assert.equal(findings900.length, 0, 'Expected zero non-clipping findings when tolerance is set above max excursion');
});

test('Localized reference deviation detection tags diverging bursts distinctly from standard findings', () => {
  const sQuiet = createRecordingSession(recClean);
  const quietRef = buildReferenceProfileFromSession(sQuiet, { name: 'Clean Quiet Ref', strokeMm: 400, requireStroke: true });
  const sTest = createRecordingSession(recNoisy, { referenceProfile: quietRef });
  const refFindings = sTest.candidateScan.findings.filter(f => f.sourceKind === 'reference');
  assert.ok(refFindings.length >= 1, 'Expected localized reference_deviation zones when test noise exceeds healthy reference');
  assert.equal(refFindings[0].category, 'reference_deviation');

  // Self-comparison MUST produce zero reference deviations (both with matching fingerprint and without)
  const sSelfClean = createRecordingSession(recClean, { referenceProfile: quietRef });
  assert.equal(
    sSelfClean.candidateScan.findings.filter(f => f.sourceKind === 'reference').length,
    0,
    'Recording compared against itself must produce zero reference deviations'
  );
  assert.equal(sSelfClean.candidateScan.layerEval.layerB.status, 'within_reference');

  const clonedQuietRef = { ...quietRef, sourceFingerprint: 'different_clean_unit' };
  const sSameStatClean = createRecordingSession(recClean, { referenceProfile: clonedQuietRef });
  assert.equal(
    sSameStatClean.candidateScan.findings.filter(f => f.sourceKind === 'reference').length,
    0,
    'Statistically identical clean recording must not trigger false +1 LSB reference deviations'
  );

  const sNoisyRef = buildReferenceProfileFromSession(createRecordingSession(recNoisy), { name: 'Self Noisy Ref', strokeMm: 400, requireStroke: true });
  const sSelfNoisy = createRecordingSession(recNoisy, { referenceProfile: sNoisyRef });
  assert.equal(sSelfNoisy.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);
});

test('Independent CH1/CH2 auto thresholds derive from each channel data & SAMPLE_CLEAN isolates single F24 fault', () => {
  const sAuto = createRecordingSession(recClean);
  const b0 = sAuto.candidateScan.channelBaselines;
  assert.ok(b0[0].autoThresholdMv !== b0[1].autoThresholdMv, 'CH1 and CH2 must derive independent auto thresholds from their own data');
  assert.equal(sAuto.candidateScan.findings.length, 1, 'SAMPLE_CLEAN auto thresholds must keep only real F24 #981 fault');
  assert.equal(sAuto.candidateScan.findings[0].frameNumber, 24);
});

test('Per-channel toleranceMvCh1/Ch2 isolate evaluation and stay strictly monotonic across 1..900 mV', () => {
  const sMono = createRecordingSession(recNoisy);
  let prevTotal = Infinity;
  for (const tol of [1, 50, 120, 180, 200, 300, 500, 900]) {
    sMono.setProductConfig({ toleranceMvCh1: tol, toleranceMvCh2: tol });
    const count = sMono.candidateScan.findings.length;
    assert.ok(count <= prevTotal, `Finding count must be monotonically non-increasing (tol=${tol}: ${count} > prev ${prevTotal})`);
    prevTotal = count;
  }

  // CH1=500 mV + CH2=Auto (null) evaluates independently per channel
  sMono.setProductConfig({ toleranceMvCh1: 500, toleranceMvCh2: null });
  const ch1Hits = sMono.candidateScan.findings.filter(f => f.channelIndex === 0);
  const ch2Hits = sMono.candidateScan.findings.filter(f => f.channelIndex === 1);
  assert.ok(ch1Hits.length >= 2 && ch1Hits.every(f => f.category === 'tolerance_exceedance' && f.measuredDeviationMv >= 500));
  assert.equal(ch2Hits.length, 0, 'CH2 must stay on independent auto evaluation when only CH1 Tol is set');
});

test('Tab 3 getNotableFindingBlocks & isNotable align with active CH1/CH2 tolerance findings', () => {
  const s = createRecordingSession(recNoisy);
  s.setProductConfig({ toleranceMvCh1: 600, toleranceMvCh2: 600 });
  const blocks600 = s.getNotableFindingBlocks();
  assert.equal(blocks600.length, 1, 'Expected strictly 1 flagged block when CH1/CH2 Tol = 600 mV');
  assert.equal(blocks600[0].frameIndex, 19);
  assert.deepEqual(s.getNotableFrameIndices(), [19]);
  const f20Rows = s.getSampleNeighborhood(19, blocks600[0].startSampleIndex, 64);
  const f20Notables = f20Rows.filter(r => r.isNotable);
  assert.ok(f20Notables.length >= 1 && f20Notables.some(r => r.sampleNumber === 1541));

  // Quiet Frame 1 has zero notable samples under 600 mV Tol
  const f1Rows = s.getSampleNeighborhood(0, 0, 64);
  assert.equal(f1Rows.filter(r => r.isNotable).length, 0);

  // Increasing Tol to 700 mV clears all flagged blocks & notable flags cleanly
  s.setProductConfig({ toleranceMvCh1: 700, toleranceMvCh2: 700 });
  assert.equal(s.getNotableFindingBlocks().length, 0);
  assert.deepEqual(s.getNotableFrameIndices(), []);
  const f20After700 = s.getSampleNeighborhood(19, blocks600[0].startSampleIndex, 64);
  assert.equal(f20After700.filter(r => r.isNotable).length, 0);
});

// ContextRail: TASK-0013
// Invariant: Square Wave / Pulse Encoder profile auto-detects digital square waves without analog mislabeling,
// isolates all 6 digital fault classes with zero false edge spikes, suppresses mm conversion, and supports TR <-> EN.
test('Square Wave / Pulse Encoder profile: clean 5V A/B quadrature, 24V 6-fault isolation, monotonic Tol & TR<->EN', () => {
  const samplesDir = path.join(rootDir, 'samples');
  const cleanRec = parseREC(
    fs.readFileSync(path.join(samplesDir, '11_PulseEncoder_5V_Clean_AB_Quadrature.rec')),
    '11_PulseEncoder_5V_Clean_AB_Quadrature.rec'
  );
  const sCleanPulse = createRecordingSession(cleanRec, { productConfig: { strokeMm: 400, fullScaleV: 10 } });
  assert.deepEqual(sCleanPulse.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  assert.equal(sCleanPulse.candidateScan.findings.length, 0, 'Clean 5V square-wave A/B quadrature must emit 0 false findings');
  assert.ok(sCleanPulse.candidateScan.quadratureSummary?.isQuadrature, 'Expected verified 90° quadrature summary');
  assert.ok(Math.abs(sCleanPulse.candidateScan.quadratureSummary.medianPhaseDeg - 90) <= 5);

  // Lower plot for pulse channel must reflect plateau ripple (~0 mV), NOT 5,000 mV switching edges
  const lower0 = sCleanPulse.buildLowerVariationTraces(0, 'variation', sCleanPulse.extent, 'tr');
  const maxLowerMv = Math.max(...lower0.lineY.filter(v => Number.isFinite(v)));
  assert.ok(maxLowerMv < 250, `Clean pulse lower plateau trace must stay low (<250 mV), got ${maxLowerMv}`);

  // Equivalent mm conversion MUST remain suppressed for pulse role
  const eqPulse = computeEquivalentPosition(500, { strokeMm: 400, fullScaleV: 10 }, CHANNEL_ROLES.PULSE, 'tr');
  assert.equal(eqPulse.suppressedForRole, true);
  assert.equal(eqPulse.equivMm, null);

  // 24V faulted A/B encoder must isolate all 6 digital fault categories cleanly
  const faultRec = parseREC(
    fs.readFileSync(path.join(samplesDir, '12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec')),
    '12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec'
  );
  const sFaultPulse = createRecordingSession(faultRec);
  assert.deepEqual(sFaultPulse.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  const cats = new Set(sFaultPulse.candidateScan.findings.map(f => f.category));
  for (const expectedCat of [
    'pulse_missing',
    'pulse_glitch',
    'pulse_duty_drift',
    'pulse_plateau_noise',
    'pulse_stuck_level',
    'pulse_quadrature_phase'
  ]) {
    assert.ok(cats.has(expectedCat), `Expected pulse category '${expectedCat}', found: ${Array.from(cats).join(', ')}`);
  }
  assert.equal(sFaultPulse.candidateScan.findings.length, 6, 'Expected strictly 6 isolated digital findings with zero duplicates');

  // Monotonic CH1 Tol (mV) suppresses plateau overshoot when raised above 5,200 mV
  sFaultPulse.setProductConfig({ toleranceMvCh1: 6000 });
  assert.equal(
    sFaultPulse.candidateScan.findings.filter(f => f.category === 'pulse_plateau_noise').length,
    0,
    'Raising CH1 Tol above 5.2 V overshoot must suppress pulse_plateau_noise'
  );
  sFaultPulse.setProductConfig({ toleranceMvCh1: null });

  // TR <-> EN reactive re-localization updates pulse category labels, suspicion reasons, and report stability summary
  sFaultPulse.setLanguage('en');
  const enMissing = sFaultPulse.candidateScan.findings.find(f => f.category === 'pulse_missing');
  assert.ok(enMissing.categoryLabel.includes('Missing Pulse') && enMissing.suspicionReason.includes('Extended pulse period'));
  const rptEn = buildInspectionReportModel(sFaultPulse, [], { lang: 'en' });
  assert.equal(rptEn.channelStability[0].metricKind, 'pulse_plateau');
  assert.ok(rptEn.channelStability[0].equivText.includes('not mm'));
  sFaultPulse.setLanguage('tr');
  assert.ok(sFaultPulse.candidateScan.findings.find(f => f.category === 'pulse_missing').categoryLabel.includes('Kayıp Darbe'));
});

// ContextRail: TASK-0015
// Invariant: Adaptive header theme switches cleanly between dark and light ink + hairline alpha logo contour by WCAG luminance.
test('Adaptive header theme derives contrasting dark/light palettes and subtle logo contours across WCAG luminance range', () => {
  for (const darkHex of ['#0f172a', '#1e3a8a', '#0f4c5c', '#1f2937', '#7f1d1d', '#14532d', '#2563eb']) {
    const th = computeHeaderTheme(darkHex);
    assert.equal(th.isLight, false, `Expected dark theme for ${darkHex} (L=${th.luminance.toFixed(3)})`);
    assert.equal(th.mode, 'dark');
    assert.equal(th.text, '#f8fafc');
    assert.ok(th.logoOutlineFilter.includes('255, 255, 255'), `Dark header must use subtle light hairline logo contour for ${darkHex}`);
  }
  for (const lightHex of ['#e2e8f0', '#f1f5f9', '#ffffff', '#f59e0b', '#cbd5e1']) {
    const th = computeHeaderTheme(lightHex);
    assert.equal(th.isLight, true, `Expected light theme for ${lightHex} (L=${th.luminance.toFixed(3)})`);
    assert.equal(th.mode, 'light');
    assert.equal(th.text, '#0f172a');
    assert.ok(th.logoOutlineFilter.includes('15, 23, 42'), `Light header must use subtle dark hairline logo contour for ${lightHex}`);
    assert.equal(th.canvasTitle, '#0f172a');
    assert.ok(th.canvasBorder, `Light canvas banner must include subtle divider border for ${lightHex}`);
  }
});

// ContextRail: TASK-0016
// Invariant: Report Channel Stability computes provisional Wiper equiv mm when stroke is entered without manual Vmin/Vmax, and surfaces explicit Stroke-not-set hint otherwise.
test('Report Channel Stability computes provisional Wiper equiv mm with stroke & explicit Stroke-not-set when omitted', () => {
  const sNoStroke = createRecordingSession(recNoisy, { productConfig: {} });
  const rptNoStroke = buildInspectionReportModel(sNoStroke, [], { lang: 'tr' });
  assert.equal(rptNoStroke.channelStability[0].equivText, 'mm konumuna çevrilmez');
  assert.ok(
    rptNoStroke.channelStability[1].equivText.includes('FS') && rptNoStroke.channelStability[1].equivText.includes('strok girilmedi'),
    `Expected %FS + explicit strok girilmedi note when stroke omitted: ${rptNoStroke.channelStability[1].equivText}`
  );

  const sWithStroke = createRecordingSession(recNoisy, { productConfig: { strokeMm: 400 } });
  const rptWithStroke = buildInspectionReportModel(sWithStroke, [], { lang: 'en' });
  assert.equal(rptWithStroke.channelStability[0].equivText, 'Not converted to mm');
  assert.ok(
    rptWithStroke.channelStability[1].equivText.startsWith('~') && rptWithStroke.channelStability[1].equivText.includes('mm'),
    `Expected provisional ~mm conversion on Wiper when stroke is entered: ${rptWithStroke.channelStability[1].equivText}`
  );
});

// ContextRail: TASK-0018
// Invariant: Channel roles remain independent (no forced pulse coupling), quick signal-mode switch works on REC/CSV, and A/B cursor pulse counting counts hysteresis-validated intra-frame edges honestly.
test('Signal mode toggle, unrestricted mixed pulse/analog roles & A/B cursor pulse counting work cleanly across REC/CSV', () => {
  // 1. Analog REC (SAMPLE_NOISY): auto starts [noise, wiper], quick switch toggles [pulse, pulse] <-> [noise, wiper]
  const sAnalog = createRecordingSession(recNoisy);
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);
  const toPulse = sAnalog.setSignalMode('pulse');
  assert.deepEqual(toPulse, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  const backAnalog = sAnalog.setSignalMode('analog');
  assert.deepEqual(backAnalog, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);

  // Independent per-channel role selection: CH1=pulse MUST NOT force CH2 into pulse
  sAnalog.setChannelRole(0, CHANNEL_ROLES.PULSE);
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.WIPER]);
  // Calling setSignalMode('pulse') when one channel is already pulse preserves mixed roles
  sAnalog.setSignalMode('pulse');
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.WIPER]);
  // Leaving pulse via setSignalMode('analog') restores CH1 cleanly
  sAnalog.setSignalMode('analog');
  assert.deepEqual(sAnalog.effectiveRoles, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);

  // 2. Single-frame CSV (SAMPLE_FRAME1.csv): freely switchable to Encoder and back to Analog without error
  const parsedCsv = parseCSV(rawFrame1.toString('utf8'), 'SAMPLE_FRAME1.csv');
  const sCsv = createRecordingSession(parsedCsv);
  assert.notEqual(sCsv.effectiveRoles[0], CHANNEL_ROLES.PULSE);
  sCsv.setSignalMode('pulse');
  assert.deepEqual(sCsv.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  sCsv.setSignalMode('analog');
  assert.ok(!sCsv.effectiveRoles.includes(CHANNEL_ROLES.PULSE));

  // 3. Auto-detected Pulse REC: supports mixed roles AND exact A/B cursor pulse counting inside/across frames
  const pulsePath = path.join(rootDir, 'samples', '12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec');
  if (fs.existsSync(pulsePath)) {
    const sPulse = createRecordingSession(parseREC(fs.readFileSync(pulsePath), '12_PulseEncoder.rec'));
    assert.deepEqual(sPulse.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);

    // Single-frame A/B pulse count (Frame 1: [0, 0.5] s -> 8 pulses on CH1 and 8 on CH2, no frame gap)
    const spanF1 = sPulse.countPulsesInRange(0.0, 0.5);
    assert.deepEqual(spanF1.counts, [8, 8]);
    assert.equal(spanF1.crossesFrameGap, false);

    // Multi-frame A/B pulse count (Frames 1..2: [0, 1.0] s -> 16 pulses on CH1 and 16 on CH2, flags frame gap)
    const spanF12 = sPulse.countPulsesInRange(0.0, 1.0);
    assert.deepEqual(spanF12.counts, [16, 16]);
    assert.equal(spanF12.crossesFrameGap, true);

    // Evidence model cursor delta includes exact pulse counts in TR and EN
    const cA = sPulse.inspectPoint(0, 0, 0);
    const cB = sPulse.inspectPoint(0, 0, 1599);
    const evTr = buildEvidenceModel(sPulse, { cursorA: cA, cursorB: cB, lang: 'tr' });
    const evEn = buildEvidenceModel(sPulse, { cursorA: cA, cursorB: cB, lang: 'en' });
    assert.ok(evTr.cursorInfo.deltaLabel.includes('Darbe: CH1 8 / CH2 8'), `TR evidence cursor missing pulse count: ${evTr.cursorInfo.deltaLabel}`);
    assert.ok(evEn.cursorInfo.deltaLabel.includes('Pulses: CH1 8 / CH2 8'), `EN evidence cursor missing pulse count: ${evEn.cursorInfo.deltaLabel}`);

    // Mixed mode (CH1=pulse, CH2=noise) is permitted and counts CH1 pulses only
    sPulse.setChannelRoles(CHANNEL_ROLES.PULSE, CHANNEL_ROLES.NOISE);
    assert.deepEqual(sPulse.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.NOISE]);
    const spanMixed = sPulse.countPulsesInRange(0.0, 0.5);
    assert.deepEqual(spanMixed.counts, [8, null]);
    assert.deepEqual(spanMixed.activeChannels, [0]);

    // Restore auto -> [pulse, pulse]
    sPulse.setChannelRoles(null, null);
    assert.deepEqual(sPulse.effectiveRoles, [CHANNEL_ROLES.PULSE, CHANNEL_ROLES.PULSE]);
  }

  // 4. Lower plot metadata for pulse_plateau in TR and EN
  const trMeta = getLowerModeMeta('pulse_plateau', 'tr');
  const enMeta = getLowerModeMeta('pulse_plateau', 'en');
  assert.ok(trMeta.caption.includes('Mantık Platosu') && trMeta.yAxisTitle.includes('Plato'));
  assert.ok(enMeta.caption.includes('Logic Plateau') && enMeta.yAxisTitle.includes('Plateau'));
});

// ContextRail: TASK-0019
// Invariant: Square Wave / Pulse Encoder healthy reference profiles stay cleanly separated from Analog stroke brackets, require no stroke, uphold pure-math self-reference invariance, flag cross-category mismatch honestly, and roundtrip cleanly with legacy Analog references in batch JSON.
test('Pulse Encoder healthy reference profiles: stroke-free save, pure-math Layer B comparison, cross-kind mismatch guard & mixed JSON roundtrip', () => {
  const clean5Path = path.join(rootDir, 'samples', '11_PulseEncoder_5V_Clean_AB_Quadrature.rec');
  const fault24Path = path.join(rootDir, 'samples', '12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec');
  assert.ok(fs.existsSync(clean5Path) && fs.existsSync(fault24Path), 'Pulse sample recordings must exist');

  const s5 = createRecordingSession(parseREC(fs.readFileSync(clean5Path), '11_Pulse5V.rec'));
  const s24 = createRecordingSession(parseREC(fs.readFileSync(fault24Path), '12_Pulse24V.rec'));
  const sAnalog = createRecordingSession(recNoisy, { productConfig: { strokeMm: 400 } });

  // 1. Building Pulse references succeeds WITHOUT stroke even when requireStroke=true
  const ref5 = buildReferenceProfileFromSession(s5, {
    name: '5V-Encoder-Healthy',
    requireStroke: true,
    lang: 'tr'
  });
  assert.equal(ref5.profileKind, REFERENCE_KINDS.PULSE);
  assert.equal(getReferenceProfileKind(ref5), REFERENCE_KINDS.PULSE);
  assert.equal(ref5.strokeMm, null);
  assert.equal(ref5.strokeGroupId, PULSE_REF_GROUP_ID);
  assert.equal(formatPulseVoltageClass(ref5.pulseStats.amplitudeV), '5 V TTL');
  assert.ok(ref5.pulseStats.plateauMaxMv <= 160, `Clean 5V pulse plateau max should stay <= 2 LSB (160 mV), got ${ref5.pulseStats.plateauMaxMv}`);
  assert.ok(ref5.pulseStats.quadrature && ref5.pulseStats.quadrature.isQuadrature);

  const ref24 = buildReferenceProfileFromSession(s24, {
    name: '24V-Encoder-Baseline',
    requireStroke: true,
    lang: 'tr'
  });
  assert.equal(ref24.profileKind, REFERENCE_KINDS.PULSE);
  assert.equal(formatPulseVoltageClass(ref24.pulseStats.amplitudeV), '24 V HTL');
  assert.ok(ref24.pulseStats.plateauMaxMv >= 5000);

  // 2. Self-reference pure-math invariance (zero false purple findings, no fingerprint bypass)
  s5.setReferenceProfile(ref5);
  assert.equal(s5.candidateScan.layerEval.layerB.status, 'within_reference');
  assert.equal(s5.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);

  s24.setReferenceProfile(ref24);
  assert.equal(s24.candidateScan.layerEval.layerB.status, 'within_reference');
  assert.equal(s24.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);

  // 3. Faulted 24V pulse vs clean 24V healthy reference -> catches CH1 5.2V plateau overshoot as purple Layer B deviation
  const healthy24Ref = {
    ...ref24,
    id: 'ref_healthy_24v_clean',
    name: '24V-Healthy-Clean',
    pulseStats: { ...ref24.pulseStats, plateauP90MedMv: 0, plateauP90P95Mv: 0, plateauMaxMv: 0 }
  };
  s24.setReferenceProfile(healthy24Ref);
  assert.equal(s24.candidateScan.layerEval.layerB.status, 'elevated_vs_reference');
  const purple24 = s24.candidateScan.findings.filter(f => f.sourceKind === 'reference');
  assert.ok(purple24.length >= 1, `Expected >=1 purple Layer B plateau overshoot finding vs healthy 24V ref, got ${purple24.length}`);
  assert.equal(purple24[0].channelIndex, 0);

  // Also test reactive TR <-> EN localization of Layer B pulse comparison
  s24.setLanguage('en');
  assert.ok(s24.candidateScan.layerEval.layerB.label.includes('Diverges from reference'));
  assert.ok(s24.candidateScan.layerEval.layerB.detail.includes('Plateau overshoot'));
  s24.setLanguage('tr');
  assert.ok(s24.candidateScan.layerEval.layerB.detail.includes('Plato taşması'));

  // 4. Cross-category mismatch guard (Analog vs Pulse & Pulse vs Analog MUST report kind_mismatch, never within_reference)
  const refAnalog = buildReferenceProfileFromSession(sAnalog, { name: 'LIN-400', strokeMm: 400, requireStroke: true });
  s5.setReferenceProfile(refAnalog);
  assert.equal(s5.candidateScan.layerEval.layerB.status, 'kind_mismatch');
  assert.equal(s5.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);

  sAnalog.setReferenceProfile(ref5);
  assert.equal(sAnalog.candidateScan.layerEval.layerB.status, 'kind_mismatch');
  assert.equal(sAnalog.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);

  // 5. Pulse group average & mixed Analog+Pulse batch JSON export/import + legacy analog compatibility
  const pulseAvg = buildGroupAverageProfile(PULSE_REF_GROUP_ID, [ref5, ref24], 'tr');
  assert.ok(pulseAvg && pulseAvg.isGroupAverage && pulseAvg.profileKind === REFERENCE_KINDS.PULSE && pulseAvg.pulseStats);

  const batchJson = exportReferenceLibraryJson([refAnalog, ref5, ref24]);
  const reimported = parseImportedReferenceEntries(batchJson, { requireName: true, requireStroke: true, lang: 'en' });
  assert.equal(reimported.length, 3);
  assert.equal(getReferenceProfileKind(reimported[0]), REFERENCE_KINDS.ANALOG);
  assert.equal(reimported[0].strokeMm, 400);
  assert.equal(getReferenceProfileKind(reimported[1]), REFERENCE_KINDS.PULSE);
  assert.equal(reimported[1].strokeMm, null);
  assert.equal(reimported[1].strokeGroupId, PULSE_REF_GROUP_ID);

  // Legacy analog profile JSON without profileKind still normalizes cleanly to 'analog'
  const legacyRaw = { ...refAnalog };
  delete legacyRaw.profileKind;
  const normLegacy = normalizeStoredReferenceProfile(legacyRaw);
  assert.ok(normLegacy && normLegacy.profileKind === REFERENCE_KINDS.ANALOG && normLegacy.strokeMm === 400);
});

// ContextRail: TASK-0020
// Invariant: Finding photo crop math locks strictly to predefined layout-safe presets, clamps pan/zoom inside rotated bounds, and report builder sanitizes photo attachments.
test('Finding photo preset crop geometry, rotation clamping, byte formatting & report photo sanitization', () => {
  assert.equal(PHOTO_CROP_PRESETS.length, 3);
  for (const preset of PHOTO_CROP_PRESETS) {
    // Wide 4000x3000 & tall portrait 1080x1920 across all 4 rotations and extreme out-of-range pan/zoom
    for (const [nw, nh] of [[4000, 3000], [1080, 1920], [1200, 1200]]) {
      for (const rot of [0, 90, 180, 270]) {
        for (const [zoom, panX, panY] of [[1, 0, 0], [2.5, -1, 1], [0.2, 5, -5], [9, -2, 2]]) {
          const r = computeCropSourceRect(nw, nh, preset.id, { zoom, panX, panY, rotationDeg: rot });
          assert.ok(Math.abs(r.sw / r.sh - preset.ratio) < 1e-6, `Ratio mismatch for ${preset.id}: ${r.sw / r.sh}`);
          assert.ok(r.sx >= -1e-6 && r.sy >= -1e-6, `Negative crop origin: ${JSON.stringify(r)}`);
          assert.ok(r.sx + r.sw <= r.effW + 1e-5 && r.sy + r.sh <= r.effH + 1e-5, `Crop exceeded bounds: ${JSON.stringify(r)}`);
          assert.ok(r.zoom >= 1 && r.zoom <= 5);
          if (rot === 90 || rot === 270) {
            assert.equal(r.effW, nh);
            assert.equal(r.effH, nw);
          } else {
            assert.equal(r.effW, nw);
            assert.equal(r.effH, nh);
          }
        }
      }
    }
  }

  // Validation rejects non-raster/script data URLs and preserves valid JPEG data URLs + captions
  assert.equal(normalizeFindingPhoto({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }), null);
  assert.equal(normalizeFindingPhoto({ dataUrl: 'javascript:alert(1)' }), null);
  const fakeJpeg = 'data:image/jpeg;base64,' + Buffer.alloc(4096, 0xaa).toString('base64');
  assert.equal(estimateDataUrlByteLength(fakeJpeg), 4096);
  assert.equal(formatPhotoByteSize(4096), '4 KB');
  const norm = normalizeFindingPhoto({
    dataUrl: fakeJpeg,
    presetId: '16:9',
    caption: '  Worn track photo  '
  });
  assert.ok(norm && norm.presetId === '16:9' && norm.width === 1120 && norm.height === 630 && norm.byteLength === 4096 && norm.compressionMode === 'balanced');
  assert.equal(norm.caption, 'Worn track photo');

  // Report model preserves sanitized photo and strips temporary object-URL handles
  const sRpt = createRecordingSession(recNoisy, { productConfig: { strokeMm: 400 } });
  const rpt = buildInspectionReportModel(
    sRpt,
    [
      {
        kind: 'manual',
        startX: 1.0,
        endX: 2.0,
        note: 'Inspect contact',
        photo: norm,
        _origPhotoObjUrl: 'blob:internal-temp',
        _origPhotoMeta: { zoom: 2 }
      }
    ],
    { lang: 'tr' }
  );
  assert.equal(rpt.items.length, 1);
  assert.ok(rpt.items[0].photo && rpt.items[0].photo.dataUrl === fakeJpeg && rpt.items[0].photo.presetId === '16:9');
  assert.equal(rpt.items[0]._origPhotoObjUrl, undefined);
  assert.equal(rpt.items[0]._origPhotoMeta, undefined);
});

console.log(`\nALL ${passed} TEST SUITES PASSED SUCCESSFULLY.`);
