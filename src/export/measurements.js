/**
 * Measurements CSV Exporter (FR-15)
 * Exports raw codes (when present), derived physical voltages, frame/sample/channel indices,
 * nominal time, original REC timestamp, device settings, effective calibration, and provenance status.
 * Never fabricates raw codes for CSV sources.
 */

export const MEASUREMENTS_CSV_HEADER =
  'frame,sample,nominal_time_s,rec_frame_time_s,channel,raw_code,file_v_per_div,file_offset_code,effective_mV_per_code,effective_zero_code,voltage_V,conversion';

/**
 * Generate full or range-filtered measurements CSV rows from a RecordingSession.
 * @param {Object} session RecordingSession
 * @param {Object} [options]
 * @param {[number, number]} [options.nominalRange] Optional [startSec, endSec] filter
 * @returns {string} CSV content with CRLF line endings
 */
export function exportMeasurementsCSV(session, options = {}) {
  const { recording, windows, values, frameConversionParams } = session;
  const range = options.nominalRange || null;
  const frameRange = options.frameRange || null; // 1-based [minFrame, maxFrame]
  const rows = [MEASUREMENTS_CSV_HEADER];

  for (let i = 0; i < recording.frames.length; i++) {
    const f = recording.frames[i];
    const w = windows[i];
    if (frameRange && (i + 1 < frameRange[0] || i + 1 > frameRange[1])) continue;
    if (range && (w.end <= range[0] || w.start >= range[1])) continue;

    for (let c = 0; c < 2; c++) {
      const ch = f.ch[c];
      const params = frameConversionParams[c][i];
      const a = values[c][i];
      const n = a.length;

      for (let j = 0; j < n; j++) {
        const nomT = w.start + (f.span * j) / n;
        if (range && (nomT < range[0] || nomT > range[1])) continue;

        const recTimeStr = recording.kind === 'REC' ? String(f.t) : '';
        const rawCodeStr = ch.raw ? String(ch.raw[j]) : '';
        const scaleStr = ch.scale !== null && ch.scale !== undefined ? String(ch.scale) : '';
        const offsetStr = ch.offset !== null && ch.offset !== undefined ? String(ch.offset) : '';
        const stepStr = params.step !== null && params.step !== undefined ? String(params.step) : '';
        const zeroStr = params.zero !== null && params.zero !== undefined ? String(params.zero) : '';
        const voltStr = a[j].toFixed(9);

        rows.push(
          [
            i + 1,
            j + 1,
            nomT.toFixed(9),
            recTimeStr,
            c + 1,
            rawCodeStr,
            scaleStr,
            offsetStr,
            stepStr,
            zeroStr,
            voltStr,
            params.status
          ].join(',')
        );
      }
    }
  }

  return rows.join('\r\n');
}
