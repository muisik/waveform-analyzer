/**
 * Physical Voltage Conversion Layer (Layer 2)
 * Strictly separated from Layer 1 (Raw Recording) and Layer 3 (View Display Scale).
 *
 * Formula derived from UNI-T sample cross-check:
 *   step_V    = V_per_div / 25
 *   step_mV   = V_per_div * 40
 *   zero_code = 128 - offset_code
 *   voltage_V = (raw_code - zero_code) * step_V
 */

export const CONVERSION_STATUS = Object.freeze({
  FILE_METADATA_INFERRED: 'file_metadata_inferred',
  CSV_CROSS_CHECKED: 'csv_cross_checked',
  MANUAL_UNVERIFIED: 'manual_unverified',
  CSV_VOLTAGE: 'csv_voltage'
});

export const CONVERSION_STATUS_LABELS = Object.freeze({
  file_metadata_inferred: 'Dosya başlığına dayalı dönüşüm (çıkarımsal)',
  csv_cross_checked: 'CSV ile çapraz doğrulandı (≤ 1e-9 V)',
  manual_unverified: 'Kullanıcı manuel dönüşümü — doğrulanmadı',
  csv_voltage: 'CSV fiziksel gerilim verisi'
});

/**
 * Unique key for a (channel, V/div scale, offset) recording configuration group.
 * @param {number} channelIndex
 * @param {number} scale
 * @param {number} offset
 * @returns {string}
 */
export function calGroupKey(channelIndex, scale, offset) {
  return `${channelIndex}:${scale}:${offset}`;
}

/**
 * Compute default metadata-inferred conversion parameters for a REC channel frame.
 * @param {number} scale V/div
 * @param {number} offset offset_code
 * @returns {{ stepMv: number, stepV: number, zeroCode: number }}
 */
export function defaultCalParams(scale, offset) {
  const stepMv = scale * 40;
  const stepV = scale / 25;
  const zeroCode = 128 - offset;
  return { stepMv, stepV, zeroCode };
}

/**
 * Retrieve effective calibration parameters for a REC channel frame.
 * @param {Object} chFrame
 * @param {number} channelIndex
 * @param {Map<string, {step: number, zero: number}>} [calibrationOverrides]
 * @param {Set<string>} [crossCheckedFrameChannelKeys] Set of `${frameIndex}:${channelIndex}` verified against CSV
 * @param {number} [frameIndex=0]
 * @returns {{ step: number, stepV: number, zero: number, status: string, isOverridden: boolean }}
 */
export function getEffectiveCalParams(
  chFrame,
  channelIndex,
  calibrationOverrides = null,
  crossCheckedFrameChannelKeys = null,
  frameIndex = 0
) {
  if (!chFrame.raw && chFrame.v) {
    const declaredResMv =
      chFrame.headerMeta && Number.isFinite(chFrame.headerMeta.resolutionMv) && chFrame.headerMeta.resolutionMv > 0
        ? chFrame.headerMeta.resolutionMv
        : null;
    return {
      step: null,
      stepV: null,
      zero: null,
      knownResolutionMv: declaredResMv,
      status: CONVERSION_STATUS.CSV_VOLTAGE,
      isOverridden: false
    };
  }

  const key = calGroupKey(channelIndex, chFrame.scale, chFrame.offset);
  const override = calibrationOverrides && calibrationOverrides.get(key);

  if (override && Number.isFinite(override.step) && override.step > 0 && Number.isFinite(override.zero)) {
    return {
      step: override.step,
      stepV: override.step / 1000,
      zero: override.zero,
      status: CONVERSION_STATUS.MANUAL_UNVERIFIED,
      isOverridden: true
    };
  }

  const def = defaultCalParams(chFrame.scale, chFrame.offset);
  const fcKey = `${frameIndex}:${channelIndex}`;
  const isCrossChecked = Boolean(crossCheckedFrameChannelKeys && crossCheckedFrameChannelKeys.has(fcKey));

  return {
    step: def.stepMv,
    stepV: def.stepV,
    zero: def.zeroCode,
    status: isCrossChecked
      ? CONVERSION_STATUS.CSV_CROSS_CHECKED
      : CONVERSION_STATUS.FILE_METADATA_INFERRED,
    isOverridden: false
  };
}

/**
 * Convert a single channel-frame's raw uint8 codes into physical voltages (Float64Array).
 * For CSV frames, returns a copy/reference of the original physical voltages without modification.
 * @param {Object} chFrame
 * @param {number} channelIndex
 * @param {Map<string, {step: number, zero: number}>} [calibrationOverrides]
 * @param {Set<string>} [crossCheckedFrameChannelKeys]
 * @param {number} [frameIndex=0]
 * @returns {{ voltages: Float64Array, params: Object }}
 */
export function convertChannelFrame(
  chFrame,
  channelIndex,
  calibrationOverrides = null,
  crossCheckedFrameChannelKeys = null,
  frameIndex = 0
) {
  const params = getEffectiveCalParams(
    chFrame,
    channelIndex,
    calibrationOverrides,
    crossCheckedFrameChannelKeys,
    frameIndex
  );

  if (!chFrame.raw && chFrame.v) {
    return {
      voltages: chFrame.v instanceof Float64Array ? chFrame.v : Float64Array.from(chFrame.v),
      params
    };
  }

  const raw = chFrame.raw;
  const n = raw.length;
  const voltages = new Float64Array(n);
  const zero = params.zero;
  const stepMv = params.step;

  // Use (raw - zero) * stepMv / 1000 (or exact scale / 25 when default) to avoid float drift
  if (!params.isOverridden) {
    const scale = chFrame.scale;
    for (let i = 0; i < n; i++) {
      voltages[i] = ((raw[i] - zero) * scale) / 25;
    }
  } else {
    for (let i = 0; i < n; i++) {
      voltages[i] = ((raw[i] - zero) * stepMv) / 1000;
    }
  }

  return { voltages, params };
}

/**
 * Extract all distinct (channel, scale, offset) groups across a REC recording.
 * @param {Object} recording
 * @returns {Map<string, { key: string, channelIndex: number, scale: number, offset: number, frameNumbers: number[], sampleChannelFrame: Object }>}
 */
export function extractCalibrationGroups(recording) {
  const groups = new Map();
  if (!recording || recording.kind !== 'REC') return groups;

  for (let i = 0; i < recording.frames.length; i++) {
    const f = recording.frames[i];
    for (let c = 0; c < 2; c++) {
      const ch = f.ch[c];
      const key = calGroupKey(c, ch.scale, ch.offset);
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          channelIndex: c,
          scale: ch.scale,
          offset: ch.offset,
          frameNumbers: [],
          sampleChannelFrame: ch
        });
      }
      groups.get(key).frameNumbers.push(i + 1);
    }
  }
  return groups;
}

/**
 * Cross-check a REC recording against a CSV recording to verify if any frame in the REC
 * matches the CSV physical voltages within tolerance (default 1e-9 V).
 * @param {Object} recRecording
 * @param {Object} csvRecording
 * @param {number} [toleranceV=1e-9]
 * @returns {{
 *   verified: boolean,
 *   matchedFrameIndex: number | null,
 *   matchedFrameNumber: number | null,
 *   bestFrameIndex: number,
 *   bestFrameNumber: number,
 *   maxAbsDiffV: number,
 *   matchedPointCount: number,
 *   totalPointCount: number,
 *   crossCheckedKeys: Set<string>
 * }}
 */
export function crossCheckWithCSV(recRecording, csvRecording, toleranceV = 1e-9) {
  const crossCheckedKeys = new Set();
  if (
    !recRecording ||
    recRecording.kind !== 'REC' ||
    !csvRecording ||
    csvRecording.kind !== 'CSV' ||
    !csvRecording.frames.length
  ) {
    return {
      verified: false,
      matchedFrameIndex: null,
      matchedFrameNumber: null,
      bestFrameIndex: -1,
      bestFrameNumber: null,
      maxAbsDiffV: Infinity,
      matchedPointCount: 0,
      totalPointCount: 0,
      crossCheckedKeys
    };
  }

  const csvFrame = csvRecording.frames[0];
  const n0 = csvFrame.ch[0].v.length;
  const n1 = csvFrame.ch[1].v.length;
  const totalPoints = n0 + n1;

  let bestFrameIndex = 0;
  let bestMaxDiff = Infinity;
  let bestMatchedCount = 0;

  for (let i = 0; i < recRecording.frames.length; i++) {
    const recFrame = recRecording.frames[i];
    if (recFrame.ch[0].raw.length !== n0 || recFrame.ch[1].raw.length !== n1) continue;

    const c0 = convertChannelFrame(recFrame.ch[0], 0, null, null, i).voltages;
    const c1 = convertChannelFrame(recFrame.ch[1], 1, null, null, i).voltages;

    let maxDiff = 0;
    let matchedCount = 0;

    for (let j = 0; j < n0; j++) {
      const d0 = Math.abs(c0[j] - csvFrame.ch[0].v[j]);
      if (d0 <= toleranceV) matchedCount++;
      if (d0 > maxDiff) maxDiff = d0;

      const d1 = Math.abs(c1[j] - csvFrame.ch[1].v[j]);
      if (d1 <= toleranceV) matchedCount++;
      if (d1 > maxDiff) maxDiff = d1;
    }

    if (maxDiff < bestMaxDiff) {
      bestMaxDiff = maxDiff;
      bestFrameIndex = i;
      bestMatchedCount = matchedCount;
    }
  }

  const verified = bestMatchedCount === totalPoints && bestMaxDiff <= toleranceV;
  if (verified) {
    crossCheckedKeys.add(`${bestFrameIndex}:0`);
    crossCheckedKeys.add(`${bestFrameIndex}:1`);
  }

  return {
    verified,
    matchedFrameIndex: verified ? bestFrameIndex : null,
    matchedFrameNumber: verified ? bestFrameIndex + 1 : null,
    bestFrameIndex,
    bestFrameNumber: bestFrameIndex + 1,
    maxAbsDiffV: bestMaxDiff,
    matchedPointCount: bestMatchedCount,
    totalPointCount: totalPoints,
    crossCheckedKeys
  };
}
