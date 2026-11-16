/**
 * Nominal Recording Time Axis & Timestamp Provenance
 *
 * Keeps nominal screen window sequence strictly separated from REC relative timestamps:
 *   nominal_x = sum(previous frame span) + frame_span * sample_index / sample_count
 * Never trims frames, never interpolates across frame boundaries, and never derives ADC interval
 * from 40 kSa/s header rate.
 */

/**
 * Build nominal time windows for all valid frames in a recording.
 * @param {Object} recording
 * @returns {{
 *   windows: Array<{ frameIndex: number, frameNumber: number, start: number, end: number, span: number, sampleCount: number, recTimeSec: number | null }>,
 *   extent: [number, number],
 *   totalNominalSpanSec: number,
 *   totalSamplesPerChannel: number,
 *   timestampSummary: Object | null
 * }}
 */
export function buildNominalAxis(recording) {
  const windows = [];
  let t = 0;
  let totalSamples = 0;

  for (let i = 0; i < recording.frames.length; i++) {
    const f = recording.frames[i];
    const sampleCount = f.ch[0].raw ? f.ch[0].raw.length : f.ch[0].v.length;
    const span = f.span;
    windows.push({
      frameIndex: i,
      frameNumber: i + 1,
      start: t,
      end: t + span,
      span,
      sampleCount,
      recTimeSec: recording.kind === 'REC' ? f.t : null
    });
    t += span;
    totalSamples += sampleCount;
  }

  let timestampSummary = null;
  if (recording.kind === 'REC' && recording.frames.length > 0) {
    const frames = recording.frames;
    const firstTsSec = frames[0].t;
    const lastTsSec = frames[frames.length - 1].t;
    const totalTimestampSpanSec = Number(frames[frames.length - 1].rawTimestampNs - frames[0].rawTimestampNs) / 1e9;

    const consecutiveDeltas = [];
    const ch2OffsetsUs = [];

    for (let i = 0; i < frames.length; i++) {
      if (Number.isFinite(frames[i].ch2MinusCh1Us)) {
        ch2OffsetsUs.push(frames[i].ch2MinusCh1Us);
      }
      if (i > 0) {
        const dt = Number(frames[i].rawTimestampNs - frames[i - 1].rawTimestampNs) / 1e9;
        consecutiveDeltas.push(dt);
      }
    }

    let medianDeltaSec = null;
    let minDeltaSec = null;
    let maxDeltaSec = null;
    let maxDeltaTransition = null;

    if (consecutiveDeltas.length > 0) {
      const sorted = consecutiveDeltas.slice().sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      medianDeltaSec =
        sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      minDeltaSec = sorted[0];
      maxDeltaSec = sorted[sorted.length - 1];
      const maxIdx = consecutiveDeltas.indexOf(maxDeltaSec);
      maxDeltaTransition = `${maxIdx + 1} → ${maxIdx + 2}`;
    }

    let medianCh2MinusCh1Us = null;
    if (ch2OffsetsUs.length > 0) {
      const sortedOff = ch2OffsetsUs.slice().sort((a, b) => a - b);
      const mid = Math.floor(sortedOff.length / 2);
      medianCh2MinusCh1Us =
        sortedOff.length % 2 === 1 ? sortedOff[mid] : (sortedOff[mid - 1] + sortedOff[mid]) / 2;
    }

    timestampSummary = {
      firstTsSec,
      lastTsSec,
      totalTimestampSpanSec,
      medianDeltaSec,
      minDeltaSec,
      maxDeltaSec,
      maxDeltaTransition,
      medianCh2MinusCh1Us
    };
  }

  return {
    windows,
    extent: [0, t],
    totalNominalSpanSec: t,
    totalSamplesPerChannel: totalSamples,
    timestampSummary
  };
}

/**
 * Compute nominal X position for a specific (window, sampleIndex).
 * @param {Object} windowObj
 * @param {number} sampleIndex 0-based
 * @returns {number}
 */
export function sampleNominalX(windowObj, sampleIndex) {
  return windowObj.start + (windowObj.span * sampleIndex) / windowObj.sampleCount;
}

/**
 * Locate the exact (frameIndex, sampleIndex) corresponding to a nominal X coordinate in O(log N) time.
 * @param {Array} windows
 * @param {number} nominalX
 * @returns {{ frameIndex: number, frameNumber: number, sampleIndex: number, sampleNumber: number, nominalX: number } | null}
 */
export function locateByNominalX(windows, nominalX) {
  if (!windows || !windows.length || !Number.isFinite(nominalX)) return null;

  const clampedX = Math.max(windows[0].start, Math.min(windows[windows.length - 1].end, nominalX));

  let lo = 0;
  let hi = windows.length - 1;
  let foundIdx = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const w = windows[mid];
    if (clampedX < w.start) {
      hi = mid - 1;
    } else if (clampedX >= w.end && mid < windows.length - 1) {
      lo = mid + 1;
    } else {
      foundIdx = mid;
      break;
    }
  }

  const w = windows[foundIdx];
  const ratio = w.span > 0 ? (clampedX - w.start) / w.span : 0;
  const sampleIndex = Math.max(0, Math.min(w.sampleCount - 1, Math.round(ratio * w.sampleCount)));

  return {
    frameIndex: foundIdx,
    frameNumber: foundIdx + 1,
    sampleIndex,
    sampleNumber: sampleIndex + 1,
    nominalX: sampleNominalX(w, sampleIndex)
  };
}
