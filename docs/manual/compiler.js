/**
 * Canonical Manual Payload & Markdown Guide Compiler (docs/manual/compiler.js)
 *
 * Single source of truth generating BOTH:
 *   1. Embedded offline JSON payload (`window.__WF_EMBEDDED_MANUAL__`) bundled into HTML & EXE
 *   2. Synced Markdown test guides (`docs/OSCILLOSCOPE_TEST_GUIDE_TR.md` and `EN.md`)
 */

import { MANUAL_SECTIONS } from './sections.js';
import { OSCILLOSCOPE_PROFILES } from './oscilloscopes.js';

function profileToSection(profile, lang) {
  const blocks = [];
  const isVerified = profile.supportStatus.code === 'verified_samples';

  blocks.push({
    type: 'callout',
    tone: isVerified ? 'ok' : 'warn',
    text: `${profile.brand} ${profile.model} — ${profile.productFamily[lang]} | ${
      lang === 'tr' ? 'Destek Durumu:' : 'Support Status:'
    } ${profile.supportStatus[lang]}`
  });

  blocks.push({
    type: 'table',
    headers: lang === 'tr' ? ['Özellik', 'Bilgi'] : ['Field', 'Value'],
    rows: [
      [lang === 'tr' ? 'Marka / Model' : 'Brand / Model', `${profile.brand} ${profile.model}`],
      [lang === 'tr' ? 'İlgili Ürün Ailesi' : 'Product Family', profile.productFamily[lang]],
      [lang === 'tr' ? 'Destek Durumu' : 'Support Status', profile.supportStatus[lang]],
      [lang === 'tr' ? 'Desteklenen Formatlar' : 'Supported Formats', (Array.isArray(profile.supportedFormats) ? profile.supportedFormats : profile.supportedFormats[lang]).join(' · ')],
      [lang === 'tr' ? 'Üretici Kılavuzu Referansı' : 'Manufacturer Manual Reference', profile.reference]
    ]
  });

  blocks.push({ type: 'heading', text: profile.preferredMethodTitle[lang] });
  blocks.push({ type: 'steps', items: profile.preferredSteps[lang] });
  for (const n of profile.preferredNotes[lang]) {
    blocks.push({ type: 'callout', tone: isVerified ? 'info' : 'warn', text: n });
  }

  blocks.push({ type: 'heading', text: profile.auxiliaryMethodTitle[lang] });
  blocks.push({ type: 'steps', items: profile.auxiliarySteps[lang] });
  for (const n of profile.auxiliaryNotes[lang]) {
    blocks.push({ type: 'callout', tone: 'warn', text: n });
  }

  blocks.push({ type: 'heading', text: lang === 'tr' ? 'Gönderilecek Dosyalar ve Koruma' : 'Files to Send & Preservation' });
  blocks.push({
    type: 'list',
    items: profile.filesToSend[lang].map((txt, idx) => ({
      label: `${idx + 1}.`,
      desc: txt
    }))
  });
  blocks.push({ type: 'paragraph', text: profile.preservationRule[lang] });

  blocks.push({ type: 'heading', text: lang === 'tr' ? 'Doğrulanmış Özellikler' : 'Verified Capabilities' });
  blocks.push({
    type: 'list',
    items: profile.verifiedCapabilities[lang].map((txt, idx) => ({
      label: `✓`,
      desc: txt,
      _idx: idx
    }))
  });

  blocks.push({ type: 'heading', text: lang === 'tr' ? 'Bilinen Sınırlamalar' : 'Known Limitations' });
  blocks.push({
    type: 'list',
    items: profile.knownLimitations[lang].map(txt => ({
      label: '•',
      desc: txt
    }))
  });

  return blocks;
}

export function buildEmbeddedManualPayload() {
  const orderedSections = [];

  for (const sec of MANUAL_SECTIONS) {
    if (sec.id === 'interpreting') {
      // Insert Section 5 (Extensible Oscilloscope Device Profiles Overview + Individual Device Profiles) right before Interpreting
      orderedSections.push({
        id: 'oscilloscopes_overview',
        title: { tr: '5. Osiloskop Cihaz Profilleri', en: '5. Oscilloscope Device Profiles' },
        badge: { tr: `${OSCILLOSCOPE_PROFILES.length} Cihaz`, en: `${OSCILLOSCOPE_PROFILES.length} Devices` },
        blocks: {
          tr: [
            { type: 'callout', tone: 'info', text: 'Osiloskop yönergeleri genişletilebilir cihaz profilleri şeklinde tutulur. Yeni bir osiloskop modeli eklendiğinde kılavuzun geri kalanını yeniden yazmaya gerek kalmadan buraya profil olarak eklenir.' },
            {
              type: 'table',
              headers: ['Cihaz', 'İlgili Ürün', 'Destek Durumu', 'Desteklenen Formatlar', 'Referans'],
              rows: OSCILLOSCOPE_PROFILES.map(p => [
                `${p.brand} ${p.model}`,
                p.productFamily.tr,
                p.supportStatus.tr,
                (Array.isArray(p.supportedFormats) ? p.supportedFormats : p.supportedFormats.tr).join(', '),
                p.reference
              ])
            }
          ],
          en: [
            { type: 'callout', tone: 'info', text: 'Oscilloscope instructions are organized as extensible device profiles. Adding future models only requires adding a new profile entry without rewriting existing sections.' },
            {
              type: 'table',
              headers: ['Instrument', 'Product Family', 'Support Status', 'Supported Formats', 'Reference'],
              rows: OSCILLOSCOPE_PROFILES.map(p => [
                `${p.brand} ${p.model}`,
                p.productFamily.en,
                p.supportStatus.en,
                (Array.isArray(p.supportedFormats) ? p.supportedFormats : p.supportedFormats.en).join(', '),
                p.reference
              ])
            }
          ]
        }
      });

      for (let i = 0; i < OSCILLOSCOPE_PROFILES.length; i++) {
        const p = OSCILLOSCOPE_PROFILES[i];
        orderedSections.push({
          id: `scope_${p.id}`,
          isSubItem: true,
          title: {
            tr: `5.${i + 1} ${p.brand} ${p.model}`,
            en: `5.${i + 1} ${p.brand} ${p.model}`
          },
          badge: {
            tr: p.supportStatus.code === 'verified_samples' ? 'Test Edildi' : 'Bekleniyor',
            en: p.supportStatus.code === 'verified_samples' ? 'Tested' : 'Pending'
          },
          blocks: {
            tr: profileToSection(p, 'tr'),
            en: profileToSection(p, 'en')
          }
        });
      }
    }

    orderedSections.push({
      id: sec.id,
      title: sec.title,
      badge: sec.badge || null,
      blocks: sec.blocks
    });
  }

  return {
    version: '1.1.0',
    offline: true,
    sections: orderedSections
  };
}

function renderBlocksToMarkdown(blocks) {
  const lines = [];
  for (const b of blocks) {
    if (b.type === 'callout') {
      lines.push(`> ${b.text}`, '');
    } else if (b.type === 'heading') {
      lines.push(`### ${b.text}`, '');
    } else if (b.type === 'paragraph') {
      lines.push(b.text, '');
    } else if (b.type === 'formula') {
      lines.push('```text', b.text, '```', '');
    } else if (b.type === 'steps') {
      b.items.forEach((it, idx) => lines.push(`${idx + 1}. ${it}`));
      lines.push('');
    } else if (b.type === 'list') {
      for (const it of b.items) {
        if (it.label && it.label !== '•' && !/^\d+\.$/.test(it.label)) {
          lines.push(`- **${it.label}:** ${it.desc}`);
        } else {
          lines.push(`- ${it.desc}`);
        }
      }
      lines.push('');
    } else if (b.type === 'table') {
      lines.push(`| ${b.headers.join(' | ')} |`);
      lines.push(`| ${b.headers.map(() => '---').join(' | ')} |`);
      for (const r of b.rows) {
        lines.push(`| ${r.join(' | ')} |`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

/**
 * Compile synced standalone Markdown test guides directly from the canonical manual source.
 */
export function renderOscilloscopeGuideMarkdown(lang) {
  const isTr = lang === 'tr';
  const payload = buildEmbeddedManualPayload();

  const header = isTr
    ? `# Osiloskop Ölçüm ve Kayıt Kılavuzu (TR)

> **DURUM / NOT:** Bu doküman uygulamadaki yerleşik kılavuz (\`docs/manual/*\`) ile tek kaynaktan otomatik senkronize edilmektedir. Doğrulanmış üretim kalite limiti değil, başlangıç ölçüm ve kayıt prosedürüdür.

---
`
    : `# Oscilloscope Measurement & Recording Guide (EN)

> **STATUS / NOTE:** This document is generated directly from the unified in-app manual source (\`docs/manual/*\`). It defines an initial capture procedure rather than validated production quality acceptance limits.

---
`;

  const safety = isTr
    ? `## Ortak Topraklama Güvenliği\n\n- Osiloskoplarda kanalların referans toprakları şase üzerinden birbirine bağlıdır (izole giriş değildir). Prob toprak klipslerini test düzeneğine bağlarken aynı güvenli referans noktasını koruyun.\n\n`
    : `## Common Ground Safety Warning\n\n- Oscilloscope channels share a common chassis ground (non-isolated). Connect probe ground leads to the same safe reference node on the test fixture.\n\n`;

  const sectionsToInclude = payload.sections.filter(s =>
    ['test_rig', 'measurement_guidelines', 'oscilloscopes_overview', ...OSCILLOSCOPE_PROFILES.map(p => `scope_${p.id}`), 'limitations'].includes(s.id)
  );

  const body = sectionsToInclude
    .map(s => `## ${s.title[lang]}\n\n${renderBlocksToMarkdown(s.blocks[lang])}`)
    .join('\n---\n\n');

  return header + safety + body;
}
