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
  getStrokeGroupId,
  buildReferenceProfileFromSession,
  buildGroupAverageProfile,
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
import { buildEvidenceModel, buildInspectionReportModel } from '../src/export/evidence-export.js';
import { exportMeasurementsCSV } from '../src/export/measurements.js';
import { getChannelRoleLabelText } from '../src/i18n/translations.js';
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

const rawSampleClean = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_CLEAN.rec'));
const rawSampleNoisy = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_NOISY.rec'));
const rawSampleFrame1 = fs.readFileSync(path.join(fixturesDir, 'SAMPLE_FRAME1.csv'));

test('SHA-256 hashes of original fixtures match handoff specification', () => {
  assert.equal(sha256(rawSampleClean), '428a130d49967346262540f0f393538988ab72d1acff12e9458e8201a6b8c80a');
  assert.equal(sha256(rawSampleNoisy), 'bd53ba7eda854431327c4ed41b6c20919c8529d2ffa5aac47147f46d02210916');
  assert.equal(sha256(rawSampleFrame1), '6a0f8bfc6ce2a190082a9f678ec2fd3cae64f39ef2ab115dc5743332a46ea76e');
});

const rec0 = parseREC(rawSampleClean, 'SAMPLE_CLEAN.rec');
const rec1 = parseREC(rawSampleNoisy, 'SAMPLE_NOISY.rec');
const csv5 = parseCSV(rawSampleFrame1.toString('utf8'), 'SAMPLE_FRAME1.csv');

const session0 = createRecordingSession(rec0);
const session1 = createRecordingSession(rec1, { companionCsvRecording: csv5 });
const session5 = createRecordingSession(csv5);

test('SAMPLE_CLEAN regression metrics (75 frames, 120,000 samples/ch, timestamps, voltage ranges, 61->62 scale change)', () => {
  assert.equal(rec0.validFrameCount, 75);
  assert.equal(session0.totalSamplesPerChannel, 120000);
  assert.equal(session0.extent[1], 37.5);
  assert.equal(rec0.staleSlotInfo.staleNonEmptySlotsCh1, 0);
  assert.equal(rec0.staleSlotInfo.staleNonEmptySlotsCh2, 0);

  const ts = session0.timestampSummary;
  assert.ok(Math.abs(ts.totalTimestampSpanSec - 30.002400766) < 1e-9);
  assert.ok(Math.abs(ts.medianDeltaSec - 0.396609358) < 1e-9);
  assert.ok(Math.abs(ts.maxDeltaSec - 1.262288282) < 1e-9);

  const sCh1 = session0.computeVisibleStats(0);
  const sCh2 = session0.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 4.32) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 5.44) < 1e-9);
  assert.ok(Math.abs(sCh2.min - -0.08) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 10.24) < 1e-9);

  // Frame 61 (idx 60) -> Frame 62 (idx 61) transition
  assert.equal(rec0.frames[60].ch[0].scale, 2);
  assert.equal(rec0.frames[61].ch[0].scale, 1);
  assert.ok(Math.abs(median(session0.values[0][60]) - 4.64) < 1e-9);
  assert.ok(Math.abs(median(session0.values[0][61]) - 5.30) < 1e-9);
  assert.equal(session0.flags.length, 1);
  assert.equal(session0.flags[0].fromFrameNumber, 61);
  assert.equal(session0.flags[0].toFrameNumber, 62);
});

test('SAMPLE_NOISY regression metrics (36 valid frames, 39 stale slots ignored, 57,600 samples/ch, voltage ranges)', () => {
  assert.equal(rec1.validFrameCount, 36);
  assert.equal(rec1.frames.length, 36);
  assert.equal(session1.totalSamplesPerChannel, 57600);
  assert.equal(session1.extent[1], 18.0);

  // Stale slots 37..75 (39 slots per channel) detected in diagnostic metadata but excluded from frames
  assert.equal(rec1.staleSlotInfo.staleNonEmptySlotsCh1, 39);
  assert.equal(rec1.staleSlotInfo.staleNonEmptySlotsCh2, 39);

  const ts = session1.timestampSummary;
  assert.ok(Math.abs(ts.totalTimestampSpanSec - 13.780865760) < 1e-9);
  assert.ok(Math.abs(ts.medianDeltaSec - 0.396663928) < 1e-9);
  assert.ok(Math.abs(ts.maxDeltaSec - 0.399362156) < 1e-9);

  const sCh1 = session1.computeVisibleStats(0);
  const sCh2 = session1.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 5.08) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 6.04) < 1e-9);
  assert.ok(Math.abs(sCh2.min - 0.0) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 10.08) < 1e-9);
});

test('SAMPLE_FRAME1 CSV regression & 3,200-value cross-check against SAMPLE_NOISY Frame 1 within 1e-9 V', () => {
  assert.equal(csv5.validFrameCount, 1);
  assert.equal(session5.totalSamplesPerChannel, 1600);
  assert.equal(session5.extent[1], 0.5);

  const sCh1 = session5.computeVisibleStats(0);
  const sCh2 = session5.computeVisibleStats(1);
  assert.ok(Math.abs(sCh1.min - 5.52) < 1e-9);
  assert.ok(Math.abs(sCh1.max - 5.64) < 1e-9);
  assert.ok(Math.abs(sCh1.mean - 5.583) < 1e-3);
  assert.ok(Math.abs(sCh2.min - 0.08) < 1e-9);
  assert.ok(Math.abs(sCh2.max - 0.24) < 1e-9);
  assert.ok(Math.abs(sCh2.mean - 0.122) < 1e-3);

  const report = session1.crossCheckReport;
  assert.equal(report.verified, true);
  assert.equal(report.matchedFrameNumber, 1);
  assert.equal(report.matchedPointCount, 3200);
  assert.equal(report.totalPointCount, 3200);
  assert.ok(report.maxAbsDiffV <= 1e-9);

  // Frame 1 provenance status upgraded to csv_cross_checked, Frame 2 remains file_metadata_inferred
  assert.equal(session1.frameConversionParams[0][0].status, CONVERSION_STATUS.CSV_CROSS_CHECKED);
  assert.equal(session1.frameConversionParams[1][0].status, CONVERSION_STATUS.CSV_CROSS_CHECKED);
  assert.equal(session1.frameConversionParams[0][1].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);

  // Pair ordering observation on SAMPLE_NOISY Frame 1 (740/800 on CH1, 799/800 on CH2)
  assert.equal(session1.pairOrderingSummary[0].firstGeSecondCount, 740);
  assert.equal(session1.pairOrderingSummary[1].firstGeSecondCount, 799);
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
  const badZero = Buffer.from(rawSampleNoisy);
  badZero.writeUInt16LE(0, 24);
  assert.throws(() => parseREC(badZero), /REC başlık değerleri beklenen yapıda değil/);

  const badExcess = Buffer.from(rawSampleNoisy);
  badExcess.writeUInt16LE(1001, 24);
  assert.throws(() => parseREC(badExcess), /REC başlık değerleri beklenen yapıda değil/);

  const badCap = Buffer.from(rawSampleNoisy);
  badCap.writeUInt16LE(500, 22);
  assert.throws(() => parseREC(badCap), /REC başlık değerleri beklenen yapıda değil/);
});

test('Rejects REC with unrecognized scale, scale=0, or excessive offset', () => {
  const badScaleZero = Buffer.from(rawSampleNoisy);
  badScaleZero.writeUInt16LE(0, 32 + 386);
  assert.throws(() => parseREC(badScaleZero), /Tanınmayan kanal kalibrasyonu/);

  const badScaleWeird = Buffer.from(rawSampleNoisy);
  badScaleWeird.writeUInt16LE(333, 32 + 386);
  assert.throws(() => parseREC(badScaleWeird), /Tanınmayan kanal kalibrasyonu/);

  const badOffset = Buffer.from(rawSampleNoisy);
  badOffset.writeInt16LE(900, 32 + 398);
  assert.throws(() => parseREC(badOffset), /Tanınmayan kanal kalibrasyonu/);
});

test('Rejects REC with corrupt block marker, point count, or span', () => {
  const badMarker = Buffer.from(rawSampleNoisy);
  badMarker.writeUInt32LE(99, 32);
  assert.throws(() => parseREC(badMarker), /Geçersiz veya desteklenmeyen kare yapısı/);

  const badPoints = Buffer.from(rawSampleNoisy);
  badPoints.writeUInt32LE(800, 32 + 108);
  assert.throws(() => parseREC(badPoints), /Geçersiz veya desteklenmeyen kare yapısı/);

  const badSpan = Buffer.from(rawSampleNoisy);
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
  const s = createRecordingSession(rec0);
  // SAMPLE_CLEAN has two CH1 groups: 0:2:96 (frames 1..61) and 0:1:96 (frames 62..75)
  const key2V = calGroupKey(0, 2, 96);
  const key1V = calGroupKey(0, 1, 96);

  const origFrame1Val0 = s.values[0][0][0];
  const origFrame62Val0 = s.values[0][61][0];
  const origCh2Val0 = s.values[1][0][0];

  // Override only 0:2:96
  s.setCalibrationOverride(key2V, 100, 20);
  assert.notEqual(s.values[0][0][0], origFrame1Val0);
  assert.equal(s.frameConversionParams[0][0].status, CONVERSION_STATUS.MANUAL_UNVERIFIED);

  // Other group (0:1:96) and CH2 remain completely untouched
  assert.equal(s.values[0][61][0], origFrame62Val0);
  assert.equal(s.frameConversionParams[0][61].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);
  assert.equal(s.values[1][0][0], origCh2Val0);

  // Reset restores exact bit-identical voltages
  s.resetCalibrationOverride(key2V);
  assert.equal(s.values[0][0][0], origFrame1Val0);
  assert.equal(s.frameConversionParams[0][0].status, CONVERSION_STATUS.FILE_METADATA_INFERRED);
});

test('Measurements CSV export preserves all raw codes, voltages, and provenance without fabricating CSV raw codes', () => {
  // Single frame range export on SAMPLE_NOISY Frame 1
  const csvOut = exportMeasurementsCSV(session1, { nominalRange: [0, 0.5] });
  const lines = csvOut.split('\r\n');
  assert.equal(lines.length, 1 + 3200); // header + 1600 * 2 channels
  const firstRow = lines[1].split(',');
  assert.equal(firstRow[0], '1'); // frame 1
  assert.equal(firstRow[1], '1'); // sample 1
  assert.equal(firstRow[4], '1'); // CH1
  assert.equal(firstRow[5], String(rec1.frames[0].ch[0].raw[0])); // exact raw code round-trip
  assert.equal(firstRow[11], 'csv_cross_checked');

  // CSV source export has empty raw_code (never fabricated)
  const csvFromCsv = exportMeasurementsCSV(session5);
  const csvLines = csvFromCsv.split('\r\n');
  assert.equal(csvLines.length, 1 + 3200);
  const rowFromCsv = csvLines[1].split(',');
  assert.equal(rowFromCsv[5], ''); // raw_code is empty
  assert.equal(rowFromCsv[11], 'csv_voltage');

  // Annotations export includes provenance fingerprint and axis type
  const annCsv = exportAnnotationsCSV(session1, [
    { a: 15.5, b: 16.0, startFrame: 32, startSample: 1, endFrame: 32, endSample: 1600, verdict: 'İnceleme Adayı', note: 'CH1 760mV dalgalanma' }
  ]);
  assert.ok(annCsv.includes('SAMPLE_NOISY.rec'));
  assert.ok(annCsv.includes('CH1 760mV dalgalanma'));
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

test('Short/single-frame data returns safe UNKNOWN channel role; multi-frame fixture suggests noise/wiper', () => {
  assert.deepEqual(session5.roleSuggestion.roles, [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN]);
  assert.deepEqual(session1.roleSuggestion.roles, [CHANNEL_ROLES.NOISE, CHANNEL_ROLES.WIPER]);
});

test('Adaptive multi-scale scanner detects all Section 11 fixture targets, fixes 0.9x ratio bugs, and clusters bursts', () => {
  assert.ok(session0.candidateScan.findings.length >= 1, 'SAMPLE_CLEAN should have findings');
  assert.ok(session1.candidateScan.findings.length >= 10, 'SAMPLE_NOISY should have prioritized grouped findings');

  // Verify SAMPLE_CLEAN CH1 Frame 46 #987 (~480 mV spike) is detected with highest priority
  const f46Clue = session0.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 46 && c.startSampleNumber <= 987 && c.endSampleNumber >= 987
  );
  assert.ok(f46Clue, 'SAMPLE_CLEAN CH1 Frame 46 #987 spike clue should be detected');
  assert.equal(f46Clue.priorityTier, 'high');
  assert.ok(f46Clue.measuredDeviationMv >= 390, `Expected >=390 mV on F46 #987, got ${f46Clue.measuredDeviationMv}`);
  assert.ok(f46Clue.otherChannelBehavior.includes('CH2'), 'Other channel behavior must be included');
  assert.ok(f46Clue.suspicionReason.length > 0, 'Suspicion reason must be included');
  assert.ok(Number.isFinite(f46Clue.lsbEquivalent) && f46Clue.lsbEquivalent > 0);

  // Verify SAMPLE_NOISY CH1 F32 #1541, F21 #465, F8 #1459-1464 grouped cleanly
  const f32Clue = session1.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 32 && c.startSampleNumber <= 1541 && c.endSampleNumber >= 1541
  );
  assert.ok(f32Clue && f32Clue.measuredDeviationMv >= 580, 'SAMPLE_NOISY CH1 F32 #1541 (600+ mV) must be high priority');

  const f21Clue = session1.candidateScan.findings.find(
    c => c.channelIndex === 0 && c.frameNumber === 21 && c.startSampleNumber <= 465 && c.endSampleNumber >= 465
  );
  assert.ok(f21Clue && f21Clue.measuredDeviationMv >= 520, 'SAMPLE_NOISY CH1 F21 #465 (code 183) must be high priority');

  const f8Matches = session1.candidateScan.findings.filter(
    c => c.channelIndex === 0 && c.frameNumber === 8 && c.endSampleNumber >= 1458 && c.startSampleNumber <= 1465
  );
  assert.equal(f8Matches.length, 1, 'SAMPLE_NOISY CH1 F8 #1459-1464 repeated deviations should merge into 1 grouped finding');
  assert.ok(f8Matches[0].measuredDeviationMv >= 400);

  // Section 9: Zero <= 1.0x false local_thickness_increase bugs & SAMPLE_NOISY CH2 1-2 LSB not promoted to high fault
  for (const s of [session0, session1]) {
    const badRatio = s.candidateScan.findings.filter(
      f => f.category === 'local_thickness_increase' && f.baselineRatio <= 1.0
    );
    assert.equal(badRatio.length, 0, 'Relative thickening ratio must strictly exceed 1.0x');
  }
  const ch2High = session1.candidateScan.findings.filter(f => f.channelIndex === 1 && f.priorityTier === 'high');
  assert.equal(ch2High.length, 0, 'SAMPLE_NOISY CH2 natural 1-2 LSB ripple must not raise high-priority alerts');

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
    const tr = session1.buildLowerVariationTraces(1, mode, [0, 2.0]);
    assert.equal(tr.mode, mode);
    assert.ok(tr.sx.length > 0 && tr.lineY.length > 0);
  }
  const s = createRecordingSession(rec1);
  s.setBlockSize(16);
  assert.equal(s.blockMetrics[0].length, 36 * (1600 / 16));
  assert.equal(s.getSampleNeighborhood(31, 1536, 16).length, 16);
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
  rawSampleClean.copy(synthBuf, 0, 0, 32);
  synthBuf.writeUInt16LE(1000, 22); // capacity = 1000
  synthBuf.writeUInt16LE(1000, 24); // validFrameCount = 1000

  const baseNs = 1000000000n;
  const frameStepNs = 400000000n; // 0.4 s
  const spanNs = 500000000n;      // 0.5 s

  // Populate all 1,000 frames × 2 channels from template blocks in SAMPLE_CLEAN
  const tplCh1 = rawSampleClean.subarray(32, 32 + 2104);
  const tplCh2 = rawSampleClean.subarray(32 + 1000 * 2104, 32 + 1000 * 2104 + 2104);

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
// 7. Final Maintenance Regressions (v2.1.0 Field Release Fixes)
// ---------------------------------------------------------------------------
console.log('\n7. Final Maintenance Regressions (v2.1.0)');

test('Canonical metric consistency across Main Screen, Evidence PNG Model & PDF Report on SAMPLE_NOISY CH1 (120/200/600 mV)', () => {
  const s1Fresh = createRecordingSession(rec1, {
    companionCsvRecording: csv5,
    productConfig: { vMinV: 0, vMaxV: 10, strokeMm: 100 }
  });
  const mainCh1 = s1Fresh.computeVisibleStats(0, s1Fresh.extent, false);
  const baseCh1 = s1Fresh.candidateScan.channelBaselines[0];
  const evCh1 = buildEvidenceModel(s1Fresh, { scope: 'full', visibleRange: s1Fresh.extent, lang: 'tr' }).channels[0];
  const rptCh1 = buildInspectionReportModel(s1Fresh, [], { lang: 'tr' }).channelStability[0];

  assert.equal(Math.round(mainCh1.medianBlockP90Mv), 120);
  assert.equal(Math.round(mainCh1.p95BlockP90Mv), 200);
  assert.equal(Math.round(mainCh1.maxBlockPpMv), 600);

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
  assert.ok(Math.round(evCh1.ppMv) >= 950, 'Full-range raw P-P stays explicitly separate (~960 mV)');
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
  const sNoProd = createRecordingSession(rec1, { productConfig: { family: 'Genel', vMinV: null, vMaxV: null, strokeMm: null } });
  assert.equal(sNoProd.candidateScan.resolvedVoltageSpan.rangeSource, 'provisional_inferred');
  assert.equal(sNoProd.candidateScan.strokeCoverage.rangeSource, 'provisional_inferred');
  const sg = sNoProd.candidateScan.spatialGroups[0];
  assert.ok(sg && sg.positionLabel.includes('Geçici ~') && sg.positionLabel.includes('geçici gözlenen aralık'));
});

test('Session language switching (TR <-> EN) relocalizes roles, findings, groups, flags, evidence & report without altering metrics', () => {
  const sLang = createRecordingSession(rec1, {
    productConfig: { vMinV: 0, vMaxV: 10, strokeMm: 100 },
    lang: 'tr'
  });
  const trFindingCount = sLang.candidateScan.findings.length;
  const trFirstDev = sLang.candidateScan.findings[0].measuredDeviationMv;
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[0], 'tr'), 'Noise Kanalı');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'tr'), 'Cetvel Çıkışı');
  assert.ok(sLang.roleSuggestion.reasons[0].toLowerCase().includes('noise') || sLang.roleSuggestion.reasons[0].toLowerCase().includes('cetvel'));

  sLang.setLanguage('en');
  assert.equal(sLang.language, 'en');
  assert.equal(sLang.candidateScan.findings.length, trFindingCount);
  assert.equal(sLang.candidateScan.findings[0].measuredDeviationMv, trFirstDev);
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[0], 'en'), 'Noise Monitor');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'en'), 'Position Output');
  assert.ok(sLang.candidateScan.layerEval.layerC.label.includes('Layer C'));
  assert.ok(['High Priority', 'Medium Priority', 'Low Priority', 'Low Priority (LSB Resolution Floor)'].includes(sLang.candidateScan.findings[0].priorityLabel));

  const enLower = sLang.buildLowerVariationTraces(0, 'variation');
  assert.equal(enLower.yAxisTitle, 'Local variation (mV)');

  const enEv = buildEvidenceModel(sLang, { scope: 'full', lang: 'en' });
  assert.equal(enEv.channels[0].roleLabel, 'Noise Monitor');
  assert.equal(enEv.channels[1].roleLabel, 'Position Output');

  const enRpt = buildInspectionReportModel(sLang, [{ kind: 'spatial', spatialGroupId: sLang.candidateScan.spatialGroups[0].id }], { lang: 'en' });
  assert.ok(enRpt.items[0].passCountLabel.includes('pass') || enRpt.items[0].passCountLabel.includes('undetermined'));

  sLang.setLanguage('tr');
  assert.equal(getChannelRoleLabelText(sLang.effectiveRoles[1], 'tr'), 'Cetvel Çıkışı');
  assert.ok(sLang.candidateScan.layerEval.layerC.label.includes('Katman C'));
  assert.equal(sLang.candidateScan.findings[0].measuredDeviationMv, trFirstDev);
});

test('Named reference profile JSON export/import roundtrip & validation', () => {
  const sBase = createRecordingSession(rec1, {
    productConfig: { presetId: 'std_100_10v', strokeMm: 100, vMinV: 0, vMaxV: 10 }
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

  const sNoStroke = createRecordingSession(rec0);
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
  const sHighTol = createRecordingSession(rec1, {
    productConfig: { toleranceMv: 500 }
  });
  const findings500 = sHighTol.candidateScan.findings.filter(f => !f.isSustainedSummary && f.category !== 'adc_saturation');
  assert.ok(findings500.length >= 1, 'Expected high peaks above 500 mV on SAMPLE_NOISY');
  for (const f of findings500) {
    assert.ok(f.measuredDeviationMv >= 500, `Expected >= 500 mV exceedance, got ${f.measuredDeviationMv}`);
    assert.equal(f.category, 'tolerance_exceedance');
    assert.equal(f.exceedsTolerance, true);
  }
  const sVeryHighTol = createRecordingSession(rec1, {
    productConfig: { toleranceMv: 900 }
  });
  const findings900 = sVeryHighTol.candidateScan.findings.filter(f => !f.isSustainedSummary && f.category !== 'adc_saturation');
  assert.equal(findings900.length, 0, 'Expected zero non-clipping findings when tolerance is set above max excursion');
});

test('Localized reference deviation detection tags diverging bursts distinctly from standard findings', () => {
  const sQuiet = createRecordingSession(rec0);
  const quietRef = buildReferenceProfileFromSession(sQuiet, { name: 'Clean Quiet Ref', strokeMm: 400, requireStroke: true });
  const sTest = createRecordingSession(rec1, { referenceProfile: quietRef });
  const refFindings = sTest.candidateScan.findings.filter(f => f.sourceKind === 'reference');
  assert.ok(refFindings.length >= 1, 'Expected localized reference_deviation zones when test noise exceeds healthy reference');
  assert.equal(refFindings[0].category, 'reference_deviation');

  // Self-comparison MUST produce zero reference deviations (both with matching fingerprint and without)
  const sSelf0 = createRecordingSession(rec0, { referenceProfile: quietRef });
  assert.equal(
    sSelf0.candidateScan.findings.filter(f => f.sourceKind === 'reference').length,
    0,
    'Recording compared against itself must produce zero reference deviations'
  );
  assert.equal(sSelf0.candidateScan.layerEval.layerB.status, 'within_reference');

  const clonedQuietRef = { ...quietRef, sourceFingerprint: 'different_clean_unit' };
  const sSameStat0 = createRecordingSession(rec0, { referenceProfile: clonedQuietRef });
  assert.equal(
    sSameStat0.candidateScan.findings.filter(f => f.sourceKind === 'reference').length,
    0,
    'Statistically identical clean recording must not trigger false +1 LSB reference deviations'
  );

  const s1Ref = buildReferenceProfileFromSession(createRecordingSession(rec1), { name: 'Self Rec1 Ref', strokeMm: 400, requireStroke: true });
  const sSelf1 = createRecordingSession(rec1, { referenceProfile: s1Ref });
  assert.equal(sSelf1.candidateScan.findings.filter(f => f.sourceKind === 'reference').length, 0);
});

test('Independent CH1/CH2 auto thresholds derive from each channel data & SAMPLE_CLEAN omits fake 160mV noise', () => {
  const s0Auto = createRecordingSession(rec0);
  const b0 = s0Auto.candidateScan.channelBaselines;
  assert.ok(b0[0].autoThresholdMv !== b0[1].autoThresholdMv, 'CH1 and CH2 must derive independent auto thresholds from their own data');
  assert.equal(s0Auto.candidateScan.findings.length, 1, 'SAMPLE_CLEAN auto thresholds must keep only real F46 #987 fault (no fake 160mV baseline hits)');
  assert.equal(s0Auto.candidateScan.findings[0].frameNumber, 46);
});

test('Per-channel toleranceMvCh1/Ch2 isolate evaluation and stay strictly monotonic across 1..900 mV', () => {
  const sMono = createRecordingSession(rec1);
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
  assert.ok(ch1Hits.length >= 1 && ch1Hits.every(f => f.category === 'tolerance_exceedance' && f.measuredDeviationMv >= 500));
  assert.equal(ch2Hits.length, 0, 'CH2 must stay on independent auto evaluation when only CH1 Tol is set');
});

test('Tab 3 getNotableFindingBlocks & isNotable align with active CH1/CH2 tolerance findings', () => {
  const s = createRecordingSession(rec1);
  s.setProductConfig({ toleranceMvCh1: 600, toleranceMvCh2: 600 });
  const blocks600 = s.getNotableFindingBlocks();
  assert.equal(blocks600.length, 1, 'Expected strictly 1 flagged block when CH1/CH2 Tol = 600 mV');
  assert.equal(blocks600[0].frameIndex, 31);
  assert.deepEqual(s.getNotableFrameIndices(), [31]);
  const f32Rows = s.getSampleNeighborhood(31, blocks600[0].startSampleIndex, 64);
  const f32Notables = f32Rows.filter(r => r.isNotable);
  assert.ok(f32Notables.length >= 1 && f32Notables.some(r => r.sampleNumber === 1543));

  // Quiet Frame 1 has zero notable samples under 600 mV Tol
  const f1Rows = s.getSampleNeighborhood(0, 0, 64);
  assert.equal(f1Rows.filter(r => r.isNotable).length, 0);

  // Increasing Tol to 700 mV clears all flagged blocks & notable flags cleanly
  s.setProductConfig({ toleranceMvCh1: 700, toleranceMvCh2: 700 });
  assert.equal(s.getNotableFindingBlocks().length, 0);
  assert.deepEqual(s.getNotableFrameIndices(), []);
  const f32After700 = s.getSampleNeighborhood(31, blocks600[0].startSampleIndex, 64);
  assert.equal(f32After700.filter(r => r.isNotable).length, 0);
});

console.log(`\nALL ${passed} TEST SUITES PASSED SUCCESSFULLY.`);
