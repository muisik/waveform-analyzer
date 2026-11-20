/**
 * Reproducible Synthetic Demo Samples Generator (GitHub-only `samples/` folder)
 *
 * Generates 10 realistic UNI-T 4,208,032-byte `.REC` oscilloscope recordings spanning
 * all 4 stroke brackets (`0-300`, `301-500`, `501-1250`, `1251+ mm`) with healthy baselines
 * and distinct electrical fault scenarios. These files live only in `samples/` for interactive
 * trial and are NEVER embedded into standalone HTML or desktop EXE builds.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_REC_BYTE_LENGTH,
  EXPECTED_REC_CAPACITY,
  EXPECTED_BLOCK_BYTE_LENGTH,
  EXPECTED_HEADER_BYTE_LENGTH,
  EXPECTED_BLOCK_HEADER_BYTE_LENGTH,
  EXPECTED_SAMPLES_PER_FRAME,
  parseREC
} from '../src/io/rec-parser.js';
import { createRecordingSession } from '../src/model/recording.js';
import { buildReferenceProfileFromSession } from '../src/model/profiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const samplesDir = path.join(rootDir, 'samples');
fs.mkdirSync(samplesDir, { recursive: true });

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRecBuffer({ validFrameCount, frameGenerator, staleSourceBuf = null, staleSlotCount = 0, allowRailSaturation = false }) {
  const buf = Buffer.alloc(EXPECTED_REC_BYTE_LENGTH, 0);
  buf.write('WREC', 0, 'ascii');
  buf.writeUInt16LE(EXPECTED_REC_CAPACITY, 22);
  buf.writeUInt16LE(validFrameCount, 24);

  const baseNs = 1200000000000n;
  const frameStepNs = 397000000n;
  const ch2SkewNs = -65000n;
  const spanNs = 500000000n;

  const minCode = allowRailSaturation ? 0 : 2;
  const maxCode = allowRailSaturation ? 255 : 253;

  for (let fi = 0; fi < validFrameCount; fi++) {
    const chData = frameGenerator(fi);
    for (let c = 0; c < 2; c++) {
      const cfg = chData[c];
      const blockOffset = EXPECTED_HEADER_BYTE_LENGTH + (c * EXPECTED_REC_CAPACITY + fi) * EXPECTED_BLOCK_BYTE_LENGTH;
      buf.writeUInt32LE(1, blockOffset);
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
        const raw = Math.max(minCode, Math.min(maxCode, Math.round(cfg.voltages[k] / stepV + zeroCode)));
        buf[rawStart + k] = raw;
      }
    }
  }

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

function smoothSweep(t, periodSec, vMin = 0.12, vMax = 9.88) {
  const phase = (t % periodSec) / periodSec;
  const s = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  return vMin + (vMax - vMin) * s;
}

function generateBaselineFrame(rng, fi, {
  ch1Scale = 1.0,
  ch1Offset = 80,
  ch1DcV = 5.0,
  ch1JitterV = 0.052,
  ch2Scale = 2.0,
  ch2Offset = 80,
  periodSec = 4.0,
  vMin = 0.12,
  vMax = 9.88,
  mutate = null
} = {}) {
  const v1 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
  const v2 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);

  for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
    const t = fi * 0.5 + (k / EXPECTED_SAMPLES_PER_FRAME) * 0.5;
    const j1 = (k % 2 === 0 ? 1 : -1) * ch1JitterV + (rng() - 0.5) * 0.022;
    const j2 = (k % 2 === 0 ? 0.036 : -0.036) + (rng() - 0.5) * 0.024;
    let val1 = ch1DcV + j1;
    let val2 = smoothSweep(t, periodSec, vMin, vMax) + j2;
    if (mutate) {
      const out = mutate(fi, k, t, val1, val2, rng);
      if (out) {
        val1 = out[0];
        val2 = out[1];
      }
    }
    v1[k] = val1;
    v2[k] = val2;
  }

  return [
    { scaleVPerDiv: ch1Scale, offsetCode: ch1Offset, voltages: v1 },
    { scaleVPerDiv: ch2Scale, offsetCode: ch2Offset, voltages: v2 }
  ];
}

const specs = [
  // 1. 0-300 mm: Clean 100 mm Reference
  {
    file: '01_100mm_Clean_Reference.rec',
    strokeMm: 100,
    bracket: '0 – 300 mm',
    validFrameCount: 30,
    descEn: 'Healthy 100 mm baseline reference (0 findings; save as Layer B reference).',
    descTr: 'Sağlam 100 mm referans kaydı (0 bulgu; Katman B referansı olarak kaydedilebilir).',
    build: () => {
      const rng = makeRng(101);
      return buildRecBuffer({
        validFrameCount: 30,
        frameGenerator: fi => generateBaselineFrame(rng, fi, { ch1DcV: 4.96, periodSec: 3.5 })
      });
    }
  },

  // 2. 0-300 mm: Repeated contact noise around ~42% stroke across 4 forward/reverse passes
  {
    file: '02_100mm_Repeated_Contact_Noise.rec',
    strokeMm: 100,
    bracket: '0 – 300 mm',
    validFrameCount: 30,
    descEn: '100 mm capture with repeated CH1 noise bursts at ~42% stroke (~42 mm) across forward & reverse passes.',
    descTr: 'İleri/geri geçişlerde ~%42 strok (~42 mm) civarında tekrarlayan CH1 temas gürültüsü.',
    build: () => {
      const rng = makeRng(102);
      return buildRecBuffer({
        validFrameCount: 30,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 4.96,
          periodSec: 3.5,
          mutate: (_f, k, _t, v1, v2) => {
            if (v2 >= 4.05 && v2 <= 4.35 && _f >= 2 && _f <= 25) {
              const burst = (k % 2 === 0 ? 0.27 : -0.26);
              return [4.96 + burst, v2];
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 3. 0-300 mm: 250 mm single sharp 640 mV spike (great for Tol 500/600 mV & Tab 3 skip)
  {
    file: '03_250mm_Single_Sharp_Spike.rec',
    strokeMm: 250,
    bracket: '0 – 300 mm',
    validFrameCount: 28,
    descEn: '250 mm quiet capture with one isolated ~640 mV transient spike on Frame 18 (~75% stroke).',
    descTr: '250 mm sakin kayıtta Kare 18 üzerinde (~%75 strok) tekil ~640 mV ani sıçrama.',
    build: () => {
      const rng = makeRng(103);
      return buildRecBuffer({
        validFrameCount: 28,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 5.12,
          periodSec: 4.5,
          mutate: (f, k, _t, v1, v2) => {
            if (f === 17 && k >= 910 && k <= 924) {
              const d = Math.abs(k - 917);
              const delta = d <= 1 ? (k === 917 ? -0.36 : 0.28) : (k % 2 === 0 ? 0.18 : -0.18);
              return [5.12 + delta, v2];
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 4. 301-500 mm: Clean 400 mm Reference
  {
    file: '04_400mm_Clean_Reference.rec',
    strokeMm: 400,
    bracket: '301 – 500 mm',
    validFrameCount: 32,
    descEn: 'Healthy 400 mm baseline reference (0 findings; pair with samples 05 & 06).',
    descTr: 'Sağlam 400 mm referans kaydı (0 bulgu; 05 ve 06 numaralı örneklerle karşılaştırılabilir).',
    build: () => {
      const rng = makeRng(104);
      return buildRecBuffer({
        validFrameCount: 32,
        frameGenerator: fi => generateBaselineFrame(rng, fi, { ch1DcV: 5.20, periodSec: 5.0 })
      });
    }
  },

  // 5. 301-500 mm: Elevated ripple + bursts vs 400 mm Reference (Layer B showcase)
  {
    file: '05_400mm_Elevated_Noise_vs_Ref.rec',
    strokeMm: 400,
    bracket: '301 – 500 mm',
    validFrameCount: 30,
    descEn: '400 mm capture with widened baseline thickness & bursts (~25% & ~80%) triggering purple Layer B deviations vs Sample 04.',
    descTr: 'Örnek 04 referansına karşı mor Katman B sapmaları üreten genişlemiş gürültü ve ~%25 / ~%80 kümeleri.',
    build: () => {
      const rng = makeRng(105);
      return buildRecBuffer({
        validFrameCount: 30,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 5.20,
          ch1JitterV: 0.068,
          periodSec: 5.0,
          mutate: (f, k, _t, v1, v2) => {
            if ((f === 5 || f === 15) && k >= 420 && k <= 700) {
              return [5.20 + (k % 2 === 0 ? 0.24 : -0.22), v2];
            }
            if (f === 22 && k >= 1000 && k <= 1220) {
              return [5.20 + (k % 2 === 0 ? 0.30 : -0.28), v2];
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 6. 301-500 mm: Position / Motion (CH2) contact dropout step during sweep
  {
    file: '06_400mm_Wiper_Dropout_Step.rec',
    strokeMm: 400,
    bracket: '301 – 500 mm',
    validFrameCount: 28,
    descEn: '400 mm capture with quiet CH1 and a sharp ~1.2 V contact dropout step on CH2 Position Output (~55% stroke).',
    descTr: 'CH1 sakin iken CH2 Konum Çıkışında (~%55 strok) ~1,2 V ani kontak kopması / seviye basamağı.',
    build: () => {
      const rng = makeRng(106);
      return buildRecBuffer({
        validFrameCount: 28,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 5.04,
          periodSec: 5.0,
          mutate: (f, k, _t, v1, v2) => {
            if ((f === 11 || f === 21) && k >= 640 && k < 695) {
              return [v1, Math.max(0.08, v2 - 1.28)];
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 7. 501-1250 mm: Clean 750 mm Reference
  {
    file: '07_750mm_Clean_Reference.rec',
    strokeMm: 750,
    bracket: '501 – 1250 mm',
    validFrameCount: 32,
    descEn: 'Healthy 750 mm long-stroke reference (0 findings; 0-10 V full sweeps).',
    descTr: 'Sağlam 750 mm uzun strok referans kaydı (0 bulgu; tam 0-10 V süpürmeler).',
    build: () => {
      const rng = makeRng(107);
      return buildRecBuffer({
        validFrameCount: 32,
        frameGenerator: fi => generateBaselineFrame(rng, fi, { ch1DcV: 4.84, periodSec: 6.0 })
      });
    }
  },

  // 8. 501-1250 mm: Multi-zone wear + DC level shift + prolonged instability (ideal full PDF Report demo)
  {
    file: '08_750mm_MultiZone_Wear_And_Shift.rec',
    strokeMm: 750,
    bracket: '501 – 1250 mm',
    validFrameCount: 36,
    descEn: '750 mm multi-defect capture: ~20% & ~65% wear bursts, CH1 DC level shift, and prolonged instability (great for Auto-Fill PDF report).',
    descTr: '750 mm çoklu bulgu kaydı: ~%20 ve ~%65 aşınma kümeleri, CH1 DC seviye kayması ve uzamış kararsızlık (Otomatik PDF Rapor testi için ideal).',
    build: () => {
      const rng = makeRng(108);
      return buildRecBuffer({
        validFrameCount: 36,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 4.84,
          periodSec: 6.0,
          mutate: (f, k, _t, v1, v2) => {
            // Wear spot #1 around ~20% (2.0 V)
            if (v2 >= 1.90 && v2 <= 2.20 && (f === 4 || f === 16 || f === 28)) {
              return [4.84 + (k % 2 === 0 ? 0.28 : -0.26), v2];
            }
            // Wear spot #2 around ~65% (6.5 V)
            if (v2 >= 6.35 && v2 <= 6.65 && (f === 8 || f === 20)) {
              return [4.84 + (k % 2 === 0 ? 0.34 : -0.32), v2];
            }
            // DC noise level shift on Frame 14
            if (f === 13 && k >= 400 && k < 660) {
              return [v1 + 0.36, v2];
            }
            // Prolonged noise burst on Frame 25
            if (f === 24 && k >= 200 && k < 760) {
              return [4.84 + (k % 2 === 0 ? 0.24 : -0.24), v2];
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 9. 1251+ mm: Clean 1500 mm Reference with mid-recording 1 -> 2 V/div scale change boundary flag
  {
    file: '09_1500mm_Clean_ScaleSwitch.rec',
    strokeMm: 1500,
    bracket: '1251 mm ve Üstü',
    validFrameCount: 30,
    descEn: '1500 mm healthy capture with a deliberate CH1 1 -> 2 V/div scale change at Frame 20->21 (isolated boundary flag, zero false spikes).',
    descTr: '1500 mm sağlam kayıtta Kare 20->21 arası CH1 1 -> 2 V/div ölçek değişimi (sınır bayrağı ayrıştırılır, sahte darbe üretmez).',
    build: () => {
      const rng = makeRng(109);
      return buildRecBuffer({
        validFrameCount: 30,
        frameGenerator: fi => {
          const is2V = fi >= 20;
          return generateBaselineFrame(rng, fi, {
            ch1Scale: is2V ? 2.0 : 1.0,
            ch1Offset: is2V ? 48 : 80,
            ch1DcV: is2V ? 5.20 : 4.60,
            ch1JitterV: is2V ? 0.08 : 0.052,
            periodSec: 7.5
          });
        }
      });
    }
  },

  // 10. 1251+ mm: Severe bursts + ADC rail saturation + 10 stale trailing slots ignored
  {
    file: '10_1500mm_Severe_Burst_And_Saturation.rec',
    strokeMm: 1500,
    bracket: '1251 mm ve Üstü',
    validFrameCount: 32,
    descEn: '1500 mm severe fault capture with 720 mV bursts, ADC upper-rail clipping on Frame 26, and 10 stale trailing bank slots safely ignored.',
    descTr: '1500 mm ağır bozulma kaydı: 720 mV darbeler, Kare 26 ADC üst sınır kırpılması ve yoksayılan 10 bayat arka slot.',
    build: refBuf => {
      const rng = makeRng(110);
      return buildRecBuffer({
        validFrameCount: 32,
        staleSourceBuf: refBuf,
        staleSlotCount: 10,
        allowRailSaturation: true,
        frameGenerator: fi => generateBaselineFrame(rng, fi, {
          ch1DcV: 5.40,
          periodSec: 7.5,
          mutate: (f, k, _t, v1, v2) => {
            if ((f === 7 || f === 19) && Math.abs(k - 760) <= 18) {
              const d = Math.abs(k - 760);
              return [5.40 + (d <= 2 ? (k === 760 ? -0.40 : 0.36) : (k % 2 === 0 ? 0.26 : -0.26)), v2];
            }
            if (f === 25 && k >= 600 && k < 720) {
              return [12.0, v2]; // Saturates CH1 upper rail (code 255)
            }
            return [v1, v2];
          }
        })
      });
    }
  },

  // 11. Square Wave / Pulse Encoder: Clean 0-5V TTL A/B 90-deg Quadrature (0 findings)
  {
    file: '11_PulseEncoder_5V_Clean_AB_Quadrature.rec',
    strokeMm: null,
    bracket: 'Enkoder / Kare Dalga',
    validFrameCount: 24,
    descEn: 'Clean 0–5 V TTL quadrature A/B square-wave encoder (90° phase lead, 50% duty, 0 false edge spikes).',
    descTr: 'Temiz 0–5 V TTL kuadratür A/B kare dalga enkoder (90° faz farkı, %50 duty, 0 sahte kenar darbesi).',
    build: () => {
      const rng = makeRng(111);
      const period = 200;
      return buildRecBuffer({
        validFrameCount: 24,
        frameGenerator: () => {
          const v1 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
          const v2 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
          for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
            const pA = (k - 20 + period * 10) % period;
            const pB = (k - 70 + period * 10) % period; // +50 samples = +90 deg lag
            v1[k] = (pA < 100 ? 5.0 : 0.0) + (rng() - 0.5) * 0.03;
            v2[k] = (pB < 100 ? 5.0 : 0.0) + (rng() - 0.5) * 0.03;
          }
          return [
            { scaleVPerDiv: 2.0, offsetCode: 50, voltages: v1 },
            { scaleVPerDiv: 2.0, offsetCode: 50, voltages: v2 }
          ];
        }
      });
    }
  },

  // 12. Square Wave / Pulse Encoder: 0-24V HTL A/B Quadrature with all 6 digital fault types
  {
    file: '12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec',
    strokeMm: null,
    bracket: 'Enkoder / Kare Dalga',
    validFrameCount: 24,
    descEn: '0–24 V HTL A/B encoder with injected missing pulse (F4), glitch (F8), duty drift (F12), plateau overshoot (F15), A/B phase slip (F18), and stuck CH2 frame (F21).',
    descTr: '0–24 V HTL A/B enkoderde kayıp darbe (K4), parazit darbesi (K8), duty kayması (K12), plato taşması (K15), A/B faz kayması (K18) ve takılı CH2 karesi (K21).',
    build: () => {
      const rng = makeRng(112);
      const period = 200;
      return buildRecBuffer({
        validFrameCount: 24,
        frameGenerator: fi => {
          const v1 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
          const v2 = new Float64Array(EXPECTED_SAMPLES_PER_FRAME);
          for (let k = 0; k < EXPECTED_SAMPLES_PER_FRAME; k++) {
            const pA = (k - 20 + period * 10) % period;
            const pB = (k - 70 + period * 10) % period;
            let aHigh = pA < 100;
            let bHigh = pB < 100;

            // F4 (fi=3): Missing pulse on CH1 (k in 620..720 suppressed)
            if (fi === 3 && k >= 620 && k < 720) aHigh = false;
            // F8 (fi=7): Narrow glitch sliver on CH1 inside LOW plateau
            if (fi === 7 && k >= 545 && k < 551) aHigh = true;
            // F12 (fi=11): Duty-cycle drift on CH1 (78% high on cycle k=620..820)
            if (fi === 11 && k >= 620 && k < 776) aHigh = true;
            // F18 (fi=17): Quadrature phase slip on CH2 (shift B pulse at k=670..770 by +48 samples keeping ~50% duty)
            if (fi === 17 && k >= 660 && k < 835) bHigh = k >= 718 && k < 794;
            // F21 (fi=20): Stuck LOW frame on CH2
            if (fi === 20) bHigh = false;

            let val1 = (aHigh ? 24.0 : 0.0) + (rng() - 0.5) * 0.12;
            const val2 = (bHigh ? 24.0 : 0.0) + (rng() - 0.5) * 0.12;

            // F15 (fi=14): Plateau overshoot / ringing (+5.2 V above 24 V rail, interior to plateau)
            if (fi === 14 && k >= 445 && k < 475) {
              val1 = 24.0 + 5.2 * Math.sin(((k - 445) / 30) * Math.PI);
            }

            v1[k] = val1;
            v2[k] = val2;
          }
          return [
            { scaleVPerDiv: 10.0, offsetCode: 50, voltages: v1 },
            { scaleVPerDiv: 10.0, offsetCode: 50, voltages: v2 }
          ];
        }
      });
    }
  }
];

const builtBuffers = new Map();
const summaryRows = [];

for (const sp of specs) {
  const buf = sp.build(builtBuffers.get('09_1500mm_Clean_ScaleSwitch.rec'));
  builtBuffers.set(sp.file, buf);
  const outPath = path.join(samplesDir, sp.file);
  fs.writeFileSync(outPath, buf);

  // Verify immediately through canonical parser & analyzer
  const rec = parseREC(buf, sp.file);
  const sess = createRecordingSession(rec, {
    productConfig: sp.strokeMm ? { strokeMm: sp.strokeMm } : {}
  });
  const findings = sess.candidateScan.findings.filter(f => !f.isSustainedSummary);
  const sgs = sess.candidateScan.spatialGroups || [];
  const stale = rec.staleSlotInfo ? rec.staleSlotInfo.staleNonEmptySlotsCh1 : 0;

  // For Sample 05, also cross-verify Layer B reference deviations against Sample 04
  let refDevCount = null;
  if (sp.file === '05_400mm_Elevated_Noise_vs_Ref.rec') {
    const rec04 = parseREC(builtBuffers.get('04_400mm_Clean_Reference.rec'), '04_400mm_Clean_Reference.rec');
    const sess04 = createRecordingSession(rec04, { productConfig: { strokeMm: 400 } });
    const ref04 = buildReferenceProfileFromSession(sess04, { name: '400mm Ref', strokeMm: 400, requireStroke: true });
    const sess05WithRef = createRecordingSession(rec, { productConfig: { strokeMm: 400 }, referenceProfile: ref04 });
    refDevCount = sess05WithRef.candidateScan.findings.filter(f => f.sourceKind === 'reference').length;
  }

  const pulseCats = sess.effectiveRoles.includes('pulse')
    ? ` | pulseCats=[${Array.from(new Set(findings.map(f => f.category))).join(',')}]`
    : '';
  console.log(
    `${sp.file.padEnd(52)} | ${String(rec.validFrameCount).padStart(2)}f | roles=${sess.effectiveRoles.join('/')} | findings=${findings.length} | groups=${sgs.length} | flags=${sess.flags.length} | stale=${stale}` +
      (refDevCount !== null ? ` | vsRef04=${refDevCount}` : '') +
      pulseCats
  );
  summaryRows.push({
    ...sp,
    frames: rec.validFrameCount,
    findingsCount: findings.length,
    groupsCount: sgs.length,
    flagsCount: sess.flags.length,
    staleCount: stale
  });
}

// Generate samples/README.md catalog
const mdLines = [
  '# Synthetic Sample Recordings (`samples/`)',
  '',
  'Ready-to-open synthetic UNI-T `.REC` oscilloscope recordings spanning all 4 analog stroke brackets (`0–300 mm`, `301–500 mm`, `501–1250 mm`, `1251 mm+`) plus 2 Square Wave / Pulse Encoder A/B quadrature recordings.',
  '',
  '> **Note:** These files are stored in the GitHub repository strictly for interactive testing and demonstration. They are **never embedded** into standalone HTML or `--no-fixtures` production EXE builds.',
  '> All files are 100% synthetically generated via `node scripts/generate-demo-samples.mjs` (synthetic test waveforms, no external field captures).',
  '',
  '| # | File | Stroke / Type | Bracket | Frames | Findings | Scenario (EN / TR) |',
  '|---|---|---|---|---|---|---|'
];

summaryRows.forEach((r, idx) => {
  const strokeCell = r.strokeMm ? `${r.strokeMm} mm` : 'Pulse A/B';
  mdLines.push(
    `| ${idx + 1} | \`${r.file}\` | ${strokeCell} | ${r.bracket} | ${r.frames} | ${r.findingsCount} | ${r.descEn}<br>*${r.descTr}* |`
  );
});

mdLines.push(
  '',
  '## Suggested Quick Trial Workflow',
  '',
  '1. Open `04_400mm_Clean_Reference.rec`, enter `Strok: 400` on the subbar, open **Settings → 2. Healthy Reference Profiles**, and click **Save Active Recording**.',
  '2. Activate that saved reference, then open `05_400mm_Elevated_Noise_vs_Ref.rec` to see purple **Layer B reference deviations** alongside red findings.',
  '3. Open `08_750mm_MultiZone_Wear_And_Shift.rec`, set `Strok: 750`, click **Export → Build Report...** (`📑 Rapor Hazırla`) to test **Auto-Fill Findings** and **selectable vector A4 PDF** generation.',
  '4. Open `11_PulseEncoder_5V_Clean_AB_Quadrature.rec` (0 false spikes, 90° quadrature verified) and `12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec` to test the **Square Wave / Pulse Encoder** profile.'
);

fs.writeFileSync(path.join(samplesDir, 'README.md'), mdLines.join('\n') + '\n', 'utf8');
console.log(`\nGenerated ${summaryRows.length} synthetic .REC samples + samples/README.md successfully.`);
