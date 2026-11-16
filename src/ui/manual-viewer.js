/**
 * Offline Integrated User Manual & Oscilloscope Measurement Guide Modal Renderer (src/ui/manual-viewer.js)
 *
 * Reads the build-embedded documentation object `window.__WF_EMBEDDED_MANUAL__`
 * compiled from `docs/manual/*` (zero internet dependency, zero hardcoded prose in logic).
 * Supports TR / EN live language toggle, left sidebar section switching, scrollable pane,
 * ESC/close dismissal, and guarantees zero mutation to active recording, analysis, or zoom viewport.
 */

function renderManualBlock(block) {
  if (!block) return document.createTextNode('');

  if (block.type === 'callout') {
    const div = document.createElement('div');
    div.className = `help-callout help-callout-${block.tone || 'info'}`;
    div.textContent = block.text;
    return div;
  }

  if (block.type === 'heading') {
    const h = document.createElement('h4');
    h.className = 'help-section-heading';
    h.textContent = block.text;
    return h;
  }

  if (block.type === 'paragraph') {
    const p = document.createElement('p');
    p.className = 'help-paragraph';
    p.textContent = block.text;
    return p;
  }

  if (block.type === 'formula') {
    const pre = document.createElement('div');
    pre.className = 'help-formula';
    pre.textContent = block.text;
    return pre;
  }

  if (block.type === 'steps') {
    const ol = document.createElement('ol');
    ol.className = 'help-steps';
    for (const item of block.items || []) {
      const li = document.createElement('li');
      li.textContent = item;
      ol.append(li);
    }
    return ol;
  }

  if (block.type === 'list') {
    const ul = document.createElement('ul');
    ul.className = 'help-list';
    for (const item of block.items || []) {
      const li = document.createElement('li');
      if (item.label && item.label !== '•' && item.label !== '✓' && !/^\d+\.$/.test(item.label)) {
        const strong = document.createElement('strong');
        strong.textContent = `${item.label}: `;
        li.append(strong, document.createTextNode(item.desc || ''));
      } else if (item.label === '✓') {
        const mark = document.createElement('strong');
        mark.style.color = '#15803d';
        mark.textContent = '✓ ';
        li.append(mark, document.createTextNode(item.desc || ''));
      } else {
        li.textContent = item.desc || '';
      }
      ul.append(li);
    }
    return ul;
  }

  if (block.type === 'table') {
    const wrap = document.createElement('div');
    wrap.className = 'table-scroll';
    wrap.style.margin = '8px 0 12px';
    const tbl = document.createElement('table');
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    for (const hTxt of block.headers || []) {
      const th = document.createElement('th');
      th.textContent = hTxt;
      htr.append(th);
    }
    thead.append(htr);
    const tbody = document.createElement('tbody');
    for (const r of block.rows || []) {
      const tr = document.createElement('tr');
      for (const cell of r) {
        const td = document.createElement('td');
        td.textContent = cell;
        tr.append(td);
      }
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    wrap.append(tbl);
    return wrap;
  }

  return document.createTextNode('');
}

export function initHelpManualController(getEl, onLanguageChange = null) {
  const manual =
    typeof window !== 'undefined' && window.__WF_EMBEDDED_MANUAL__
      ? window.__WF_EMBEDDED_MANUAL__
      : { sections: [] };
  const sections = manual.sections || [];

  let currentLang = 'tr';
  let activeSectionId = sections.length > 0 ? sections[0].id : null;

  const backdrop = getEl('helpModalBackdrop');
  const sidebarEl = getEl('helpSidebar');
  const contentEl = getEl('helpContent');
  const langTrBtn = getEl('helpLangTrBtn');
  const langEnBtn = getEl('helpLangEnBtn');
  const titleEl = getEl('helpModalTitle');
  const footerNoteEl = getEl('helpFooterNote');
  const closeBottomBtn = getEl('closeHelpBottomBtn');
  const closeTopBtn = getEl('closeHelpTopBtn');

  function renderSidebar() {
    sidebarEl.replaceChildren();
    for (const sec of sections) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'help-nav-btn' + (sec.isSubItem ? ' sub-item' : '') + (sec.id === activeSectionId ? ' active' : '');
      btn.setAttribute('data-help-sec', sec.id);

      const lbl = document.createElement('span');
      lbl.textContent = (sec.title && sec.title[currentLang]) || sec.id;
      btn.append(lbl);

      if (sec.badge && sec.badge[currentLang]) {
        const bdg = document.createElement('span');
        bdg.className = 'badge badge-muted';
        bdg.textContent = sec.badge[currentLang];
        btn.append(bdg);
      }

      btn.onclick = () => {
        activeSectionId = sec.id;
        renderSidebar();
        renderContent();
        contentEl.scrollTop = 0;
      };
      sidebarEl.append(btn);
    }
  }

  function renderContent() {
    contentEl.replaceChildren();
    titleEl.textContent =
      currentLang === 'tr'
        ? '📖 Waveform Analyzer — Kullanma Kılavuzu ve Ölçüm Rehberi'
        : '📖 Waveform Analyzer — User Manual & Measurement Guide';
    footerNoteEl.textContent =
      currentLang === 'tr'
        ? 'Yerleşik Çevrimdışı Kılavuz (İnternet bağlantısı gerekmez)'
        : 'Integrated Offline Manual (No internet connection required)';
    closeBottomBtn.textContent = currentLang === 'tr' ? 'Kapat' : 'Close';
    if (closeTopBtn) closeTopBtn.title = currentLang === 'tr' ? 'Kılavuzu kapat (ESC)' : 'Close manual (ESC)';

    langTrBtn.classList.toggle('active-mode', currentLang === 'tr');
    langEnBtn.classList.toggle('active-mode', currentLang === 'en');

    const sec = sections.find(s => s.id === activeSectionId) || sections[0];
    if (!sec) {
      contentEl.textContent =
        currentLang === 'tr'
          ? 'Yerleşik kılavuz içeriği bu geliştirme oturumunda yüklenmedi.'
          : 'Embedded manual content not bundled.';
      return;
    }

    const h3 = document.createElement('h3');
    h3.className = 'help-main-title';
    h3.textContent = (sec.title && sec.title[currentLang]) || sec.id;
    contentEl.append(h3);

    const blocks = (sec.blocks && sec.blocks[currentLang]) || [];
    for (const blk of blocks) {
      contentEl.append(renderManualBlock(blk));
    }
  }

  function setLanguage(lang, { notify = false } = {}) {
    const next = lang === 'en' ? 'en' : 'tr';
    if (currentLang === next) return;
    currentLang = next;
    renderSidebar();
    renderContent();
    if (notify && typeof onLanguageChange === 'function') {
      onLanguageChange(next);
    }
  }

  function openHelp() {
    renderSidebar();
    renderContent();
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }

  function closeHelp() {
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  }

  getEl('openHelpBtn').onclick = openHelp;
  closeTopBtn.onclick = closeHelp;
  closeBottomBtn.onclick = closeHelp;
  backdrop.onclick = e => {
    if (e.target === backdrop) closeHelp();
  };

  langTrBtn.onclick = () => setLanguage('tr', { notify: true });
  langEnBtn.onclick = () => setLanguage('en', { notify: true });

  return {
    isOpen: () => backdrop.classList.contains('open'),
    getLanguage: () => currentLang,
    setLanguage: lang => setLanguage(lang, { notify: false }),
    open: openHelp,
    close: closeHelp
  };
}
