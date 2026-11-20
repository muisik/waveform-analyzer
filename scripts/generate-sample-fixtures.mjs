/**
 * Reproducible Open-Source Synthetic Oscilloscope Fixture Generator
 *
 * Generates realistic UNI-T 4,208,032-byte .REC and .CSV demo/test fixtures with
 * reproducible synthetic waveforms:
 *   - fixtures/SAMPLE_CLEAN.rec  (36 valid frames, CH1 scale switch F30->F31, 1 localized transient on F24)
 *   - fixtures/SAMPLE_NOISY.rec  (24 valid frames + 12 stale slots beyond validFrameCount, multi-level bursts up to 640 mV on F20)
 *   - fixtures/SAMPLE_FRAME1.csv (1,600-point CSV matching SAMPLE_NOISY.rec Frame 1 within 1e-9 V)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_REC_BYTE_LENGTH,
  EXPECTED_REC_CAPACITY,
  EXPECTED_BLOCK_BYTE_LENGTH,
  EXPECTED_HEADER_BYTE_LENGTH,
  EXPECTED_BLOCK_HEADER_BYTE_LENGTH,
  EXPECTED_SAMPLES_PER_FRAME
} from '../src/io/rec-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, '..', 'fixtures');
fs.mkdirSync(fixturesDir, { recursive: true });

// Deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampCode(v) {
  return Math.max(2, Math.min(253, Math.round(v)));
}

function buildRecBuffer({ validFrameCount, frameGenerator, staleSourceBuf = null, staleSlotCount = 0 }) {
  const buf = Buffer.alloc(EXPECTED_REC_BYTE_LENGTH, 0);
  // Minimal deterministic header
  buf.write('WREC', 0, 'ascii');
  buf.writeUInt16LE(EXPECTED_REC_CAPACITY, 22);
  buf.writeUInt16LE(validFrameCount, 24);

  const baseNs = 1000000000000n;
  const frameStepNs = 397000000n; // ~397 ms empirical delta
  const ch2SkewNs = -67000n;      // ~-67 us channel counter offset
  const spanNs = 500000000n;      // 0.5 s nominal screen window

  for (let fi = 0; fi < validFrameCount; fi++) {
    const chData = frameGenerator(fi);
    for (let c = 0; c < 2; c++) {
      const cfg = chData[c];
      const blockOffset = EXPECTED_HEADER_BYTE_LENGTH + (c * EXPECTED_REC_CAPACITY + fi) * EXPECTED_BLOCK_BYTE_LENGTH;
      buf.writeUInt32LE(1, blockOffset); // blockMarker
      const tsNs = baseNs + BigInt(fi) * frameStepNs + (c === 1 ? ch2SkewNs : 0n);
      buf.writeBigUInt64LE(tsNs, blockOffset + 8);
      buf.writeUInt32LE(EXPECTED_SAMPLES_PER_FRAME, blockOffset + 108);
      buf.writeBigUInt64LE(spanNs, blockOffset + 112);
      buf.writeUInt16LE(Math.round(cfg.scaleVPerDiv * 1000), blockOffset + 386);
      buf.writeInt16LE(cfg.offsetCode, blockOffset + 398);

      const zeroCode = 128 - cfg.offsetCode;
      const stepV = cfg.scaleVPerDiv / 25;
      const rawStart = blockOffset + EXPECTED_BLOCK_HEADER_BYTE_LENGTH;
      for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
        const code = clampCode(cfg.voltages[k] / stepV + zeroCode);
        buf[rawStart + k] = code;
      }
    }
  }

  // Optionally populate stale slots beyond validFrameCount (to verify parser strictly ignores them)
  if (staleSourceBuf && staleSlotCount > 0) {
    for (let fi = validFrameCount; fi < Math.min(EXPECTED_REC_CAPACITY, validFrameCount + staleSlotCount); fi++) {
      for (let c = 0; c < 2; c++) {
        const blockOffset = EXPECTED_HEADER_BYTE_LENGTH + (c * EXPECTED_REC_CAPACITY + fi) * EXPECTED_BLOCK_BYTE_LENGTH;
        staleSourceBuf.copy(buf, blockOffset, blockOffset, blockOffset + EXPECTED_BLOCK_BYTE_LENGTH);
      }
    }
  }

  return buf;
}

function sweepVoltage(globalT, periodSec) {
  // Smooth periodic triangle with parabolic turnarounds between 0.10 V and 9.90 V
  const phase = (globalT % periodSec) / periodSec;
  const s = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  return 0.12 + 9.76 * s;
}

// 1. SAMPLE_CLEAN.rec (36 frames: CH1 1 V/div F1..F30, 2 V/div F31..F36; 1 clean spike on F24 #980)
const rngClean = makeRng(20261119);
const cleanBuf = buildRecBuffer({
  validFrameCount: 36,
  frameGenerator: fi => {
    const ch1Scale = fi < 30 ? 1.0 : 2.0;
    const ch1Offset = fi < 30 ? 80 : 48;
    const ch2Scale = 2.0;
    const ch2Offset = 80;
    const v1 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
    const v2 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);

    for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
      const t = fi * 0.5 + (k / EXPECTED_SAMPLES_PER_FRAME) * 0.5;
      // Quiet alternating +/- 1 LSB jitter around 4.56 V (rawP90 ~120 mV on 1V/div, ~160 mV on 2V/div)
      const jitter1 = (k % 2 === 0 ? 1 : -1) * (ch1Scale === 1 ? 0.055 : 0.08) + (rngClean() - 0.5) * 0.025;
      let val1 = (fi < 30 ? 4.56 : 5.20) + jitter1;
      if (fi === 23 && k >= 979 && k <= 981) {
        val1 += k === 980 ? 0.44 : -0.06; // Single narrow transient fault on F24 (keeps block P5-P95 clean!)
      }
      v1[k] = val1;

      const jitter2 = (k % 2 === 0 ? 0.04 : -0.04) + (rngClean() - 0.5) * 0.03;
      v2[k] = sweepVoltage(t, 6.0) + jitter2;
    }
    return [
      { scaleVPerDiv: ch1Scale, offsetCode: ch1Offset, voltages: v1 },
      { scaleVPerDiv: ch2Scale, offsetCode: ch2Offset, voltages: v2 }
    ];
  }
});

// 2. SAMPLE_NOISY.rec (24 valid frames + 12 stale slots; realistic bursts up to 640 mV on F20 #1540)
const rngNoisy = makeRng(20261120);
const burstSpecs = [
  { fi: 7, center: 640, halfW: 10, ampPos: 0.24, ampNeg: -0.24 },  // ~480 mV P-P
  { fi: 11, center: 1020, halfW: 12, ampPos: 0.26, ampNeg: -0.26 }, // ~520 mV P-P
  { fi: 15, center: 520, halfW: 14, ampPos: 0.28, ampNeg: -0.28 },  // ~560 mV P-P
  { fi: 19, center: 1540, halfW: 14, ampPos: 0.24, ampNeg: -0.40 }  // ~640 mV P-P peak
];
const noisyBuf = buildRecBuffer({
  validFrameCount: 24,
  staleSourceBuf: cleanBuf,
  staleSlotCount: 12,
  frameGenerator: fi => {
    const ch1Scale = 1.0;
    const ch1Offset = 80;
    const ch2Scale = 2.0;
    const ch2Offset = 80;
    const v1 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
    const v2 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);

    for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
      const t = fi * 0.5 + (k / EXPECTED_SAMPLES_PER_FRAME) * 0.5;
      const jitter1 = (k % 2 === 0 ? 0.055 : -0.055) + (rngNoisy() - 0.5) * 0.03;
      let val1 = 5.56 + jitter1;

      for (const b of burstSpecs) {
        if (fi === b.fi && Math.abs(k - b.center) <= b.halfW) {
          const dist = Math.abs(k - b.center);
          if (dist <= 2) {
            val1 = 5.56 + (k === b.center ? b.ampNeg : b.ampPos);
          } else {
            val1 = 5.56 + (k % 2 === 0 ? b.ampPos * 0.72 : b.ampNeg * 0.72);
          }
        }
      }
      // Also include wider moderate ripple burst on F14 so Layer B rawP90 clearly exceeds SAMPLE_CLEAN ceiling
      if (fi === 13 && k >= 300 && k < 560) {
        val1 = 5.56 + (k % 2 === 0 ? 0.22 : -0.20);
      }
      v1[k] = val1;

      const jitter2 = (k % 2 === 0 ? 0.04 : -0.04) + (rngNoisy() - 0.5) * 0.03;
      v2[k] = sweepVoltage(t, 4.0) + jitter2;
    }
    return [
      { scaleVPerDiv: ch1Scale, offsetCode: ch1Offset, voltages: v1 },
      { scaleVPerDiv: ch2Scale, offsetCode: ch2Offset, voltages: v2 }
    ];
  }
});

// 3. SAMPLE_FRAME1.csv matching SAMPLE_NOISY.rec Frame 1 exactly within 1e-9 V
const csvLines = [
  'Time Base:50ms',
  'Sampling Rate:40kSa/s',
  'Amplitude:1.00V,2.00V',
  'Data Uint:mv',
  `Data points:${EXPECTED_SAMPLES_PER_FRAME}`
];
const f0Off0 = EXPECTED_HEADER_BYTE_LENGTH + EXPECTED_BLOCK_HEADER_BYTE_LENGTH;
const f0Off1 = EXPECTED_HEADER_BYTE_LENGTH + EXPECTED_REC_CAPACITY * EXPECTED_BLOCK_BYTE_LENGTH + EXPECTED_BLOCK_HEADER_BYTE_LENGTH;
const zero0 = 128 - noisyBuf.readInt16LE(EXPECTED_HEADER_BYTE_LENGTH + 398);
const step0Mv = (noisyBuf.readUInt16LE(EXPECTED_HEADER_BYTE_LENGTH + 386) / 1000) * 40;
const zero1 = 128 - noisyBuf.readInt16LE(EXPECTED_HEADER_BYTE_LENGTH + EXPECTED_REC_CAPACITY * EXPECTED_BLOCK_BYTE_LENGTH + 398);
const step1Mv = (noisyBuf.readUInt16LE(EXPECTED_HEADER_BYTE_LENGTH + EXPECTED_REC_CAPACITY * EXPECTED_BLOCK_BYTE_LENGTH + 386) / 1000) * 40;

for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
  const mv0 = (noisyBuf[f0Off0 + k] - zero0) * step0Mv;
  const mv1 = (noisyBuf[f0Off1 + k] - zero1) * step1Mv;
  csvLines.push(`${mv0.toFixed(2)},${mv1.toFixed(2)}`);
}
const csvText = csvLines.join('\n') + '\n';

const outClean = path.join(fixturesDir, 'SAMPLE_CLEAN.rec');
const outNoisy = path.join(fixturesDir, 'SAMPLE_NOISY.rec');
const outCsv = path.join(fixturesDir, 'SAMPLE_FRAME1.csv');

fs.writeFileSync(outClean, cleanBuf);
fs.writeFileSync(outNoisy, noisyBuf);
fs.writeFileSync(outCsv, csvText, 'utf8');

for (const [label, fp] of [
  ['SAMPLE_CLEAN.rec', outClean],
  ['SAMPLE_NOISY.rec', outNoisy],
  ['SAMPLE_FRAME1.csv', outCsv]
]) {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
  console.log(`${label}: ${fs.statSync(fp).size} bytes | sha256=${sha}`);
}
