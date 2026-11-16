/**
 * Manual Inspection Annotations & Candidate Verdicts CSV Exporter (FR-14)
 * Preserves source file identity, fingerprint, frame/sample bounds, axis type, classification, and notes.
 */

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '""';
  return '"' + String(val).replaceAll('"', '""') + '"';
}

export const ANNOTATIONS_CSV_HEADER =
  'dosya,kaynak_kimligi,eksen_tipi,kanal,kare_baslangic,ornek_baslangic,kare_bitis,ornek_bitis,nominal_baslangic_s,nominal_bitis_s,degerlendirme,not';

/**
 * Export manual inspection marks to UTF-8 CSV text (with BOM for Excel compatibility).
 * @param {Object} session RecordingSession
 * @param {Array<Object>} marks
 * @returns {string}
 */
export function exportAnnotationsCSV(session, marks) {
  const rec = session.recording;
  const sourceId = `${rec.kind}:${rec.fingerprint}`;
  const lines = [ANNOTATIONS_CSV_HEADER];

  for (const m of marks) {
    const row = [
      rec.name,
      sourceId,
      m.axisType || 'nominal_time_s',
      m.channel || 'CH1+CH2',
      m.startFrame ?? '',
      m.startSample ?? '',
      m.endFrame ?? '',
      m.endSample ?? '',
      Number(m.a).toFixed(6),
      Number(m.b).toFixed(6),
      m.verdict || 'İnceleme Notu',
      m.note || ''
    ].map(escapeCsvCell);
    lines.push(row.join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}
