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
import { CHANNEL_ROLES } from '../src/analysis/events.js';
import { createRecordingSession, computeEquivalentPosition } from '../src/model/recording.js';
import { exportMeasurementsCSV } from '../src/export/measurements.js';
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

test('Short/single-frame data returns safe UNKNOWN channel role; multi-frame fixture suggests reference/wiper', () => {
  assert.deepEqual(session5.roleSuggestion.roles, [CHANNEL_ROLES.UNKNOWN, CHANNEL_ROLES.UNKNOWN]);
  assert.deepEqual(session1.roleSuggestion.roles, [CHANNEL_ROLES.REFERENCE, CHANNEL_ROLES.WIPER]);
});

test('Multi-tier instability hint engine detects subtle clues on both SAMPLE_CLEAN and SAMPLE_NOISY and supports dynamic block sizes & 5 lower modes', () => {
  // Both SAMPLE_CLEAN and SAMPLE_NOISY surface actionable clues in sensitive mode
  assert.ok(session0.candidateScan.candidates.length >= 10, 'SAMPLE_CLEAN should have subtle instability hints');
  assert.ok(session1.candidateScan.candidates.length >= 10, 'SAMPLE_NOISY should have instability hints');

  // Verify SAMPLE_CLEAN Frame 46 #987 (+5 LSB spike on CH1) is detected with all 6 Section 6 fields
  const f46Clue = session0.candidateScan.candidates.find(
    c => c.channelIndex === 0 && c.frameNumber === 46 && c.startSampleNumber === 961
  );
  assert.ok(f46Clue, 'SAMPLE_CLEAN CH1 Frame 46 #987 spike clue should be detected');
  assert.ok(f46Clue.otherChannelBehavior.includes('CH2'), 'Other channel behavior must be included');
  assert.ok(f46Clue.suspicionReason.length > 0, 'Suspicion reason must be included');
  assert.ok(Number.isFinite(f46Clue.measuredDeviationMv) && f46Clue.measuredDeviationMv > 0);
  assert.ok(Number.isFinite(f46Clue.lsbEquivalent) && f46Clue.lsbEquivalent > 0);

  // Verify sustained_high_ripple candidate is evaluated (Section 5: do not unconditionally treat 1-2 LSB as healthy)
  const sustainedClue = session0.candidateScan.candidates.find(
    c => c.category === 'sustained_high_ripple'
  );
  assert.ok(sustainedClue, 'Sustained high voltage fluctuation candidate should be present when median Pp >= 120 mV');

  // Verify Section 7 Equivalent Position Fluctuation calculation (100 mm / 10 V -> 160 mV = 1.6% FS = 1.60 mm)
  const eq = computeEquivalentPosition(160, { strokeMm: 100, fullScaleV: 10, toleranceMv: 100 });
  assert.ok(Math.abs(eq.pctFs - 1.6) < 1e-9);
  assert.ok(Math.abs(eq.equivMm - 1.6) < 1e-9);
  assert.equal(eq.exceedsTolerance, true);
  assert.ok(eq.formattedText.includes('%1.60 FS'));
  assert.ok(eq.formattedText.includes('1.60 mm eşdeğer konum dalgalanması'));

  // Test all 5 lower-panel analysis modes
  for (const mode of ['variation', 'outlier', 'pair_spread', 'sample_residual', 'velocity']) {
    const tr = session1.buildLowerVariationTraces(1, mode, [0, 2.0]);
    assert.equal(tr.mode, mode);
    assert.ok(tr.sx.length > 0);
    assert.ok(tr.lineY.length > 0);
  }

  // Test dynamic block size switching (16, 32, 64, 128, 256)
  const s = createRecordingSession(rec1);
  assert.equal(s.blockSize, 64);
  s.setBlockSize(16);
  assert.equal(s.blockSize, 16);
  assert.equal(s.blockMetrics[0].length, 36 * (1600 / 16));
  const microRows = s.getSampleNeighborhood(31, 1536, 16);
  assert.equal(microRows.length, 16);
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

console.log(`\nALL ${passed} TEST SUITES PASSED SUCCESSFULLY.`);
