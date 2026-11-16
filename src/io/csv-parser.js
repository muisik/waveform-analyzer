/**
 * UNI-T UTD2152S-E .CSV Waveform Export Parser
 * Supports UTF-8 BOM, scientific notation, V/mV unit conversion, and strict header/row validation.
 * Never recalibrates CSV voltages as raw ADC codes.
 */

import { computeByteFingerprint } from './rec-parser.js';

const TIME_UNIT_MULTIPLIERS = Object.freeze({
  ns: 1e-9,
  us: 1e-6,
  'µs': 1e-6,
  ms: 1e-3,
  s: 1
});

const RATE_MULTIPLIERS = Object.freeze({
  '': 1,
  k: 1e3,
  m: 1e6,
  g: 1e9
});

/**
 * Parse a UNI-T exported CSV text into a canonical Recording structure.
 * @param {string} text
 * @param {string} fileName
 * @param {Object} [options]
 * @param {boolean} [options.isDemo=false]
 * @returns {Object} Canonical CSV recording object
 */
export function parseCSV(text, fileName = 'unnamed.csv', options = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('CSV dosyası okunamadı: Boş veya geçersiz metin içeriği.');
  }

  const cleanText = text.replace(/^\uFEFF/, '');
  const hasBom = text.charCodeAt(0) === 0xFEFF;

  const rateMatch = cleanText.match(/Sampling\s*Rate\s*:\s*([\d.]+)\s*([kMG]?)(?:Sa\/s|S\/s)/i);
  const tbMatch = cleanText.match(/Time\s*Base\s*:\s*([\d.]+)\s*(ns|us|µs|ms|s)\b/i);
  const countMatch = cleanText.match(/Data\s*points\s*:\s*(\d+)/i);

  if (!rateMatch || !tbMatch || !countMatch) {
    throw new Error(
      'Beklenen UNI-T CSV başlığı bulunamadı (Time Base, Sampling Rate, Data points alanları zorunludur).'
    );
  }

  const rateValue = Number(rateMatch[1]);
  const ratePrefix = (rateMatch[2] || '').toLowerCase();
  const fs = rateValue * (RATE_MULTIPLIERS[ratePrefix] || 1);

  const tbValue = Number(tbMatch[1]);
  const tbUnit = tbMatch[2].toLowerCase();
  const timePerDivSec = tbValue * TIME_UNIT_MULTIPLIERS[tbUnit];

  const expectedPoints = Number(countMatch[1]);
  if (!Number.isFinite(fs) || fs <= 0 || !Number.isFinite(timePerDivSec) || timePerDivSec <= 0 || expectedPoints < 1) {
    throw new Error('CSV başlık sayısal değerleri geçersiz.');
  }

  const isMv = /Data\s*U(?:i)?nit\s*:\s*mv\b/i.test(cleanText) || /Data\s*Uint\s*:\s*mv\b/i.test(cleanText);
  const isV = /Data\s*U(?:i)?nit\s*:\s*v\b/i.test(cleanText) || /Data\s*Uint\s*:\s*v\b/i.test(cleanText);

  if (!isMv && !isV) {
    throw new Error('CSV gerilim birimi tanınmadı (Data Unit/Uint: mV veya V bekleniyor).');
  }

  // Extract optional Amplitude & Amplitude resolution metadata from header
  const headerSection = cleanText.slice(0, countMatch.index + countMatch[0].length);
  const ampMatch = headerSection.match(/Amplitude\s*:\s*([\d.]+)\s*(mV|V)[\s\r\n]+([\d.]+)\s*(mV|V)/i);
  const resMatch = headerSection.match(/Amplitude\s*resolution\s*:\s*([\d.]+)\s*(mV|V)[\s\r\n]+([\d.]+)\s*(mV|V)/i);

  const toMv = (numStr, unitStr) => {
    const val = Number(numStr);
    if (!Number.isFinite(val) || val <= 0) return null;
    return /^v$/i.test(unitStr) ? val * 1000 : val;
  };

  const channelHeaderMeta = [
    {
      amplitudeText: ampMatch ? `${ampMatch[1]} ${ampMatch[2]}` : null,
      resolutionText: resMatch ? `${resMatch[1]} ${resMatch[2]}` : null,
      resolutionMv: resMatch ? toMv(resMatch[1], resMatch[2]) : null
    },
    {
      amplitudeText: ampMatch ? `${ampMatch[3]} ${ampMatch[4]}` : null,
      resolutionText: resMatch ? `${resMatch[3]} ${resMatch[4]}` : null,
      resolutionMv: resMatch ? toMv(resMatch[3], resMatch[4]) : null
    }
  ];

  const unitScale = isMv ? 0.001 : 1.0;
  const bodyText = cleanText.slice(countMatch.index + countMatch[0].length);
  const lines = bodyText.split(/\r?\n/);

  const ch1Temp = [];
  const ch2Temp = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx].trim();
    if (!rawLine) continue;

    const parts = rawLine.split(/[,;\t]/).map(s => s.trim());
    if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
      throw new Error(`CSV veri satırı format hatası (satır ${lineIdx + 1}): İki kanal sütunu bekleniyor.`);
    }

    const v1 = Number(parts[0]);
    const v2 = Number(parts[1]);
    if (!Number.isFinite(v1) || !Number.isFinite(v2)) {
      throw new Error(`CSV veri satırında geçersiz sayısal değer (satır ${lineIdx + 1}): "${rawLine}"`);
    }

    ch1Temp.push(v1 * unitScale);
    ch2Temp.push(v2 * unitScale);
  }

  if (ch1Temp.length !== expectedPoints) {
    throw new Error(
      `CSV nokta sayısı başlıkla eşleşmiyor (başlık: ${expectedPoints}, okunan: ${ch1Temp.length}).`
    );
  }

  const ch1Voltages = Float64Array.from(ch1Temp);
  const ch2Voltages = Float64Array.from(ch2Temp);
  const spanSec = timePerDivSec * 10; // 10 horizontal divisions assumed for screen window

  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const fingerprint = encoder
    ? computeByteFingerprint(encoder.encode(cleanText))
    : String(cleanText.length);

  return {
    name: fileName,
    kind: 'CSV',
    unit: 'V',
    fs,
    timePerDivSec,
    sourceDataUnit: isMv ? 'mV' : 'V',
    hasBom,
    isDemo: Boolean(options.isDemo),
    byteLength: text.length,
    fingerprint,
    capacity: 1,
    validFrameCount: 1,
    staleSlotInfo: null,
    channelHeaderMeta,
    frames: [
      {
        frameIndex: 0,
        frameNumber: 1,
        t: 0,
        rawTimestampNs: null,
        span: spanSec,
        rawSpanNs: null,
        ch2MinusCh1Ns: null,
        ch2MinusCh1Us: null,
        ch: [
          {
            channelIndex: 0,
            channelName: 'CH1',
            blockOffset: null,
            pointCount: expectedPoints,
            scale: null,
            offset: null,
            raw: null,
            v: ch1Voltages,
            t: 0,
            headerMeta: channelHeaderMeta[0]
          },
          {
            channelIndex: 1,
            channelName: 'CH2',
            blockOffset: null,
            pointCount: expectedPoints,
            scale: null,
            offset: null,
            raw: null,
            v: ch2Voltages,
            t: 0,
            headerMeta: channelHeaderMeta[1]
          }
        ]
      }
    ]
  };
}
