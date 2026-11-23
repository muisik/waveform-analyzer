"""
Automated Browser Smoke & Mouse Interaction UI Suite (Sections 3, 4, 5, 7, 8)
Verifies:
  1. Three-tab UI (`tabReview`, `tabFindings`, `tabInfo`) + separate `#settingsModal` (no `#advancedDrawer`).
  2. Role terminology in legend & compact summary strip (`Noise Kanalı`, `Cetvel Çıkışı`; Noise NEVER converted to mm).
  3. Merged grouped findings table in Tab 2, priority filter + access to low-priority findings, click -> jumps to Tab 1.
  4. Tab 3 diagnostics (`Kayıt Bilgileri`), sample inspector, and exports.
  5. Settings modal groups, saving/persistence, and factory reset (preserving viewport).
  6. Mathematical inverse Wheel zoom (`1/1.2` <-> `1.2`), `Shift+Wheel` (X-only), `Ctrl+Wheel` (Y-only),
     Middle-mouse drag Pan (without autoscroll), Left-box zoom, Double-click Auto-scale, and clicking translucent bands.
  7. Viewport & selection preservation across tabs, modal popup, and fullscreen.
  8. Fixture-free `--no-fixtures` HTML build empty state & upload.
"""

import base64
import json
import pathlib
import struct
import subprocess
import tempfile
import time
import zlib
from selenium import webdriver
from selenium.webdriver.common.actions import interaction
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.common.actions.pointer_input import PointerInput
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.edge.options import Options
from selenium.webdriver.support.ui import Select

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "dist" / "Waveform_Analyzer.html"
PROD_HTML_PATH = ROOT / "dist" / "prod" / "Waveform_Analyzer.html"
FIXTURES_DIR = ROOT / "fixtures"


def wait_plot_ready(driver):
    for _ in range(45):
        ready = driver.execute_script(
            "const p = document.getElementById('plot'); return Boolean(p && p.data && p.data.length >= 4 && p._fullLayout && p._fullLayout.xaxis);"
        )
        if ready:
            return
        time.sleep(0.2)
    err_txt = driver.execute_script("return document.getElementById('err')?.textContent;")
    raise AssertionError(f"Plotly plot did not initialize within timeout. err={err_txt}")


def run_browser_smoke_tests():
    opts = Options()
    opts.add_argument("--headless=new")
    opts.add_argument("--window-size=1680,1050")
    opts.add_argument("--disable-gpu")

    driver = webdriver.Edge(options=opts)
    try:
        driver.get(HTML_PATH.as_uri())
        wait_plot_ready(driver)

        # 1. Three-tab structure + default Tab 1 + Settings modal closed by default + role terminology
        assert driver.find_element(By.ID, "tabReview").is_displayed(), "Tab 1 İnceleme must be visible on boot"
        assert not driver.find_element(By.ID, "tabFindings").is_displayed(), "Tab 2 Bulgular must be hidden initially"
        assert not driver.find_element(By.ID, "tabInfo").is_displayed(), "Tab 3 Kayıt Bilgileri must be hidden initially"
        assert not driver.find_element(By.ID, "settingsModalBackdrop").is_displayed(), "Settings modal must be closed initially"
        # Simplified UI + plot overlay check:
        # 1) Legacy axis & Settings Grup 3/4 removed; stroke/tol/scanMode/marks live cleanly in Row-2 subbar; tabs aligned; HD + Full-HD fit
        y_ui_check = driver.execute_script("""
            const p = document.getElementById('plot');
            const st = document.getElementById('prodStrokeMm');
            const tol1 = document.getElementById('prodTolCh1Mv');
            const tol2 = document.getElementById('prodTolCh2Mv');
            const tabNav = document.querySelector('.main-tabs');
            const topRight = document.querySelector('.topbar-right');
            const subbarGroup = document.getElementById('reviewSubbarGroup');
            const hTabs = ['tabBtnReview', 'tabBtnFindings', 'tabBtnInfo'].map(id => document.getElementById(id).getBoundingClientRect().height);
            const hBtns = ['reset', 'autoY', 'cursorABtn', 'mark', 'exportMenuBtn'].map(id => document.getElementById(id).getBoundingClientRect().height);
            const stBox = st ? st.getBoundingClientRect() : null;
            const tol2Box = tol2 ? tol2.getBoundingClientRect() : null;
            const curABox = document.getElementById('cursorABtn')?.getBoundingClientRect();
            return {
                hasAutoY: Boolean(document.getElementById('autoY')),
                hasCh1Y: Boolean(document.getElementById('ch1Y')),
                hasCh2Y: Boolean(document.getElementById('ch2Y')),
                hasAxisToggle: Boolean(document.getElementById('axisModeToggleBtn')),
                hasUpperAxisSelect: Boolean(document.getElementById('upperAxisMode')),
                hasViewCenter: Boolean(document.getElementById('viewCenter')),
                hasProdPresetQuick: Boolean(document.getElementById('prodPresetQuick')),
                hasBlockSizeSel: Boolean(document.getElementById('blockSizeSelect')),
                hasSpikeInput: Boolean(document.getElementById('scanSpikeMv')),
                hasCalGroup: Boolean(document.getElementById('calGroup')),
                hasProdReversed: Boolean(document.getElementById('prodStrokeReversed')),
                hasMarksMenuBtn: Boolean(document.getElementById('marksMenuBtn')),
                hasOldEventsTable: Boolean(document.getElementById('events')),
                hasLowerModeFlip: Boolean(document.getElementById('lowerModeToggleBtn')),
                hasClueToggle: Boolean(document.getElementById('toggleCluePinsBtn')),
                hasRefToggle: Boolean(document.getElementById('toggleRefPinsBtn')),
                hasMarkToggle: Boolean(document.getElementById('toggleMarkPinsBtn')),
                hasBoundsToggle: Boolean(document.getElementById('toggleBoundsBtn')),
                clueToggleCls: document.getElementById('toggleCluePinsBtn')?.className || '',
                refToggleCls: document.getElementById('toggleRefPinsBtn')?.className || '',
                markToggleCls: document.getElementById('toggleMarkPinsBtn')?.className || '',
                hasQuickPng: Boolean(document.getElementById('quickPngBtn')),
                strokeInSubbar: Boolean(st && subbarGroup && subbarGroup.contains(st)),
                tolInSubbar: Boolean(tol1 && tol2 && subbarGroup && subbarGroup.contains(tol1) && subbarGroup.contains(tol2)),
                strokeLeftOfCursorA: Boolean(stBox && tol2Box && curABox && tol2Box.right < curABox.left && stBox.left < tol2Box.left),
                strokeType: st ? st.type : null,
                tolType: tol1 && tol2 ? `${tol1.type}/${tol2.type}` : null,
                confirmStrokeVisible: !document.getElementById('confirmStrokeBtn')?.hidden,
                confirmTol1Visible: !document.getElementById('confirmTolCh1Btn')?.hidden,
                confirmTol2Visible: !document.getElementById('confirmTolCh2Btn')?.hidden,
                confirmStrokeState: document.getElementById('confirmStrokeBtn')?.dataset?.state,
                tabHeightsAligned: Math.max(...hTabs) - Math.min(...hTabs) <= 1.5,
                leftBtnHeightsAligned: Math.max(...hBtns) - Math.min(...hBtns) <= 1.5,
                tabNavInTopbarCenter: Boolean(tabNav && tabNav.closest('.scope-topbar') && document.querySelector('.topbar-left').getBoundingClientRect().right <= tabNav.getBoundingClientRect().left + 2 && tabNav.getBoundingClientRect().right <= topRight.getBoundingClientRect().left + 2),
                helpIconOnly: document.getElementById('openHelpBtn')?.textContent.trim() === '?',
                langMenuPresent: Boolean(document.getElementById('langMenuBtn') && document.getElementById('activeLangFlag')?.querySelector('svg')),
                fullscreenIconOnly: Boolean(document.getElementById('fullscreen')?.querySelector('svg') && document.getElementById('fullscreen')?.textContent.trim() === ''),
                settingsInTopRight: Boolean(topRight && topRight.querySelector('#file') && topRight.querySelector('#openSettingsBtn') && topRight.querySelector('#openHelpBtn') && topRight.querySelector('#langMenuBtn') && topRight.querySelector('#fullscreen')),
                noVerticalOverflow: document.documentElement.scrollHeight <= document.documentElement.clientHeight + 2,
                modebarBtnCount: document.querySelectorAll('#plot .modebar-btn').length,
                hasY3: Boolean(p.layout && p.layout.yaxis3),
                yRange: p.layout && p.layout.yaxis ? p.layout.yaxis.range.slice() : null
            };
        """)
        assert y_ui_check["hasAutoY"] and not y_ui_check["hasCh1Y"] and not y_ui_check["hasCh2Y"] and not y_ui_check["hasAxisToggle"] and not y_ui_check["hasUpperAxisSelect"] and not y_ui_check["hasViewCenter"], f"Legacy axis controls must be removed: {y_ui_check}"
        assert not y_ui_check["hasProdPresetQuick"] and not y_ui_check["hasQuickPng"] and not y_ui_check["hasBlockSizeSel"] and not y_ui_check["hasSpikeInput"] and not y_ui_check["hasCalGroup"] and not y_ui_check["hasProdReversed"], f"Removed controls must stay absent: {y_ui_check}"
        assert not y_ui_check["hasMarksMenuBtn"] and not y_ui_check["hasOldEventsTable"], f"Legacy Marks popover and duplicate #events table must be removed: {y_ui_check}"
        assert y_ui_check["strokeInSubbar"] and y_ui_check["tolInSubbar"] and y_ui_check["strokeLeftOfCursorA"], f"Stroke & CH1/CH2 Tol must sit in subbar immediately left of Cursor A: {y_ui_check}"
        assert y_ui_check["tabHeightsAligned"] and y_ui_check["leftBtnHeightsAligned"], f"Tabs and left toolbar buttons must align in equal height: {y_ui_check}"
        assert y_ui_check["hasLowerModeFlip"] and y_ui_check["hasClueToggle"] and y_ui_check["hasRefToggle"] and y_ui_check["hasMarkToggle"] and y_ui_check["hasBoundsToggle"], f"Missing quick subbar/legend controls: {y_ui_check}"
        assert "plot-legend-toggle" in y_ui_check["clueToggleCls"] and "plot-legend-toggle" in y_ui_check["refToggleCls"] and "plot-legend-toggle" in y_ui_check["markToggleCls"], f"All legend toggles must use flat legend-style class: {y_ui_check}"
        assert y_ui_check["strokeType"] == "text" and y_ui_check["tolType"] == "text/text", f"Stroke & CH1/CH2 Tol must be spinner-free decimal text inputs: {y_ui_check}"
        assert y_ui_check["confirmStrokeVisible"] and y_ui_check["confirmTol1Visible"] and y_ui_check["confirmTol2Visible"] and y_ui_check["confirmStrokeState"] == "empty", f"Inline status icon must ALWAYS stay visible in empty state: {y_ui_check}"
        assert y_ui_check["tabNavInTopbarCenter"] and y_ui_check["helpIconOnly"] and y_ui_check["langMenuPresent"] and y_ui_check["fullscreenIconOnly"] and y_ui_check["settingsInTopRight"], f"Header center tabs and right icon buttons check failed: {y_ui_check}"
        assert y_ui_check["noVerticalOverflow"], f"Review tab must fit viewport without vertical scrollbar: {y_ui_check}"
        assert y_ui_check["modebarBtnCount"] == 0, f"Floating Plotly modebar must be hidden: {y_ui_check}"
        assert not y_ui_check["hasY3"] and y_ui_check["yRange"] and y_ui_check["yRange"][0] <= 0.0 and y_ui_check["yRange"][1] >= 10.0, f"Single shared Y axis must span full CH1/CH2 range: {y_ui_check}"

        # Also verify HD (1280x720) viewport proportions cleanly without overflow, then restore 1680x1050
        driver.set_window_size(1280, 720)
        time.sleep(0.25)
        hd_fit = driver.execute_script("return { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth };")
        assert hd_fit["scrollH"] <= hd_fit["clientH"] + 2 and hd_fit["scrollW"] <= hd_fit["clientW"] + 2, f"HD 1280x720 must fit without scrollbars: {hd_fit}"
        driver.set_window_size(1680, 1050)
        time.sleep(0.25)

        # Verify Review subbar controls hide cleanly on Findings tab while main tabs stay visible
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.15)
        tab_vis = driver.execute_script("""
            return {
                subbarGroupHidden: document.getElementById('reviewSubbarGroup').style.display === 'none',
                tabsStillVisible: document.getElementById('tabBtnFindings').getBoundingClientRect().height > 0
            };
        """)
        assert tab_vis["subbarGroupHidden"] and tab_vis["tabsStillVisible"], f"Review controls must hide while tabs stay visible: {tab_vis}"
        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.2)

        # Verify single lower mode flip toggle (Dalgalanma <-> Sıçrama) & legend-row toggles work cleanly
        assert driver.find_element(By.ID, "lowerModeCurVal").text.strip() == "Dalgalanma"
        driver.find_element(By.ID, "lowerModeToggleBtn").click()
        time.sleep(0.2)
        y2_out_title = driver.execute_script("const ya2 = document.getElementById('plot').layout.yaxis2; return (typeof ya2.title === 'string' ? ya2.title : ya2.title?.text) || '';")
        assert "Sıçrama" in y2_out_title and driver.find_element(By.ID, "lowerModeCurVal").text.strip() == "Sıçrama", f"Lower mode flip to Outlier failed: {y2_out_title}"
        driver.find_element(By.ID, "lowerModeToggleBtn").click()
        time.sleep(0.2)
        assert driver.find_element(By.ID, "lowerModeCurVal").text.strip() == "Dalgalanma"

        for tid in ("toggleBoundsBtn", "toggleRefPinsBtn", "toggleMarkPinsBtn"):
            driver.find_element(By.ID, tid).click()
            time.sleep(0.12)
            assert driver.find_element(By.ID, tid).get_attribute("aria-pressed") == "false"
            driver.find_element(By.ID, tid).click()
            time.sleep(0.12)
            assert driver.find_element(By.ID, tid).get_attribute("aria-pressed") == "true"
        bad_hover_tags = driver.execute_script("""
            const p = document.getElementById('plot');
            const bad = [];
            for (const tr of p.data || []) {
                const htList = Array.isArray(tr.hovertemplate) ? tr.hovertemplate : [tr.hovertemplate || ''];
                for (const ht of htList) {
                    if (/<(strong|em|div|span)\\b/i.test(String(ht))) bad.push(String(ht).slice(0, 80));
                }
            }
            return bad;
        """)
        assert len(bad_hover_tags) == 0, f"Plotly hovertemplate contains unsupported HTML tags: {bad_hover_tags}"
        strip_txt = driver.find_element(By.ID, "compactChannelStrip").text
        assert "Sabit / Gürültü Kanalı" in strip_txt and "Konum / Hareket Çıkışı" in strip_txt, f"Unexpected role labels: {strip_txt}"
        legend_txt = driver.execute_script("return Array.from(document.querySelectorAll('#plot .legendtext')).map(x=>x.textContent).join('|');")
        assert "Sabit / Gürültü" in legend_txt and "Konum / Hareket" in legend_txt, f"Legend missing explicit roles: {legend_txt}"
        print("  [PASS] Three-tab UI, role legend & compact channel strip verified")

        # 2. Switch fixtures & upload working file (verify stale hoverReadout resets cleanly on file load)
        Select(driver.find_element(By.ID, "demo")).select_by_value("SAMPLE_CLEAN")
        time.sleep(0.7)
        assert "CH1 · Sabit / Gürültü Kanalı" in driver.find_element(By.ID, "compactChannelStrip").text
        driver.execute_script("const hr=document.getElementById('hoverReadout'); hr.textContent='STALE_HOVER'; hr.dataset.hasData='1';")

        driver.find_element(By.ID, "file").send_keys(str(FIXTURES_DIR / "SAMPLE_NOISY.rec"))
        time.sleep(0.6)
        assert "Çalışma Dosyası" in driver.find_element(By.ID, "sourceBadge").text
        assert "STALE_HOVER" not in driver.find_element(By.ID, "hoverReadout").text, "New file load must reset stale hoverReadout"
        assert "Zemin 160 (P95: 160) mV · En büyük darbe 640 mV" in driver.find_element(By.ID, "compactChannelStrip").text

        # 3. Strok (mm) & CH1/CH2 Tol (mV) always-visible ↵ / Set / ✓↔✕ workflow + Oto:[Manuel/Hassas/Dengeli/Yüksek Eşik]
        default_badge_cnt = int(driver.find_element(By.ID, "clueCountBadge").text)
        stroke_in = driver.find_element(By.ID, "prodStrokeMm")
        stroke_in.clear()
        stroke_in.send_keys("100")
        time.sleep(0.1)
        st_dirty = driver.execute_script("const b=document.getElementById('confirmStrokeBtn'); return { hidden: b.hidden, state: b.dataset.state, main: b.querySelector('.set-main').textContent };")
        assert not st_dirty["hidden"] and st_dirty["state"] == "dirty" and st_dirty["main"] == "Set", f"Expected dirty Set button: {st_dirty}"
        driver.find_element(By.ID, "confirmStrokeBtn").click()
        time.sleep(0.25)
        st_comm = driver.execute_script("const b=document.getElementById('confirmStrokeBtn'); return { hidden: b.hidden, state: b.dataset.state, main: b.querySelector('.set-main').textContent, hov: b.querySelector('.set-hover').textContent };")
        assert not st_comm["hidden"] and st_comm["state"] == "committed" and st_comm["main"] == "✓" and st_comm["hov"] == "✕", f"Expected ✓ with hover ✕ clear cue when Stroke set: {st_comm}"

        tol1_in = driver.find_element(By.ID, "prodTolCh1Mv")
        tol1_in.clear()
        tol1_in.send_keys("500")
        time.sleep(0.1)
        assert driver.execute_script("return document.getElementById('confirmTolCh1Btn').dataset.state;") == "dirty"
        driver.find_element(By.ID, "confirmTolCh1Btn").click()
        time.sleep(0.25)
        assert driver.execute_script("""
            const b = document.getElementById('confirmTolCh1Btn');
            const s = document.getElementById('scanModeSelect');
            const box = document.getElementById('scanModeBox');
            const hint = document.getElementById('scanManualHint');
            const hasManualOpt = Array.from(s.options).some(o => o.value === 'manual');
            return b.dataset.state === 'committed' && !hasManualOpt && s.selectedIndex === -1 && box.classList.contains('is-manual') && getComputedStyle(hint).display !== 'none' && !s.disabled;
        """), "Setting Tol must show faded Manuel outside dropdown options while keeping Auto dropdown selectable"
        tol500_cnt = int(driver.find_element(By.ID, "clueCountBadge").text)
        assert tol500_cnt < default_badge_cnt, f"CH1 Tol=500 mV must dynamically narrow findings below adaptive count ({tol500_cnt} vs {default_badge_cnt})"

        # Selecting ANY Auto mode (even same prior 'balanced' or 'sensitive') must fire change & clear Tol inputs
        Select(driver.find_element(By.ID, "scanModeSelect")).select_by_value("balanced")
        time.sleep(0.2)
        assert tol1_in.get_attribute("value") == "" and driver.execute_script("return document.getElementById('confirmTolCh1Btn').dataset.state === 'empty' && !document.getElementById('scanModeBox').classList.contains('is-manual') && document.getElementById('scanModeSelect').value === 'balanced';"), "Choosing even the previously active Auto option from is-manual must clear entered Tol values"

        Select(driver.find_element(By.ID, "scanModeSelect")).select_by_value("sensitive")
        time.sleep(0.2)

        tol2_in = driver.find_element(By.ID, "prodTolCh2Mv")
        tol2_in.clear()
        tol2_in.send_keys("500")
        driver.find_element(By.ID, "confirmTolCh2Btn").click()
        time.sleep(0.2)
        assert driver.execute_script("return document.getElementById('confirmTolCh2Btn').dataset.state==='committed' && document.getElementById('scanModeSelect').selectedIndex===-1 && document.getElementById('scanModeBox').classList.contains('is-manual');")

        pills = driver.find_elements(By.CSS_SELECTOR, "#compactChannelStrip .ch-pill")
        assert len(pills) == 2
        assert "mm eşdeğer" not in pills[0].text, f"Noise channel must NEVER be converted to mm: {pills[0].text}"
        assert "mm eşdeğer" in pills[1].text, f"Wiper channel must show auto observed mm once Stroke is set: {pills[1].text}"

        # Verify CH1 Noise cursor shows synchronized Strok mm/%, then click committed ✓ (✕) buttons directly to clear!
        driver.find_element(By.ID, "cursorABtn").click()
        driver.execute_script("""
            const p = document.getElementById('plot');
            const r = p.getBoundingClientRect();
            const fl = p._fullLayout;
            p.dispatchEvent(new MouseEvent('click', { button: 0, clientX: r.left + fl.xaxis._offset + fl.xaxis._length * 0.2, clientY: r.top + fl.yaxis._offset + fl.yaxis._length * 0.4, bubbles: true, cancelable: true }));
        """)
        time.sleep(0.15)
        ch1_cur_txt = driver.find_element(By.ID, "cursorReadout").text
        assert "mm (" in ch1_cur_txt, f"Synchronized Strok mm/(%) must show on cursor readout: {ch1_cur_txt}"

        # Click active ✓ (hover ✕) buttons directly to clear Strok & CH2 Tol & reset back to Auto balanced cleanly
        driver.find_element(By.ID, "confirmStrokeBtn").click()
        time.sleep(0.2)
        assert stroke_in.get_attribute("value") == "" and driver.execute_script("return document.getElementById('confirmStrokeBtn').dataset.state === 'empty';")

        driver.find_element(By.ID, "confirmTolCh2Btn").click()
        time.sleep(0.2)
        assert tol2_in.get_attribute("value") == "" and driver.execute_script("return document.getElementById('scanModeSelect').value === 'sensitive';")
        Select(driver.find_element(By.ID, "scanModeSelect")).select_by_value("balanced")
        time.sleep(0.2)

        # Single-cursor Cursor A -> % synchronized position -> Unified Point Mark in #findingsTable -> Clear All
        driver.find_element(By.ID, "cursorABtn").click()
        driver.execute_script("""
            const p = document.getElementById('plot');
            const r = p.getBoundingClientRect();
            const fl = p._fullLayout;
            p.dispatchEvent(new MouseEvent('click', { button: 0, clientX: r.left + fl.xaxis._offset + fl.xaxis._length * 0.2, clientY: r.top + fl.yaxis._offset + fl.yaxis._length * 0.4, bubbles: true, cancelable: true }));
        """)
        time.sleep(0.15)
        ch1_pct_txt = driver.find_element(By.ID, "cursorReadout").text
        assert "%" in ch1_pct_txt, f"When Strok is unset, synchronized Strok % must show on cursor readout: {ch1_pct_txt}"
        driver.find_element(By.ID, "mark").click()
        time.sleep(0.1)
        assert "Nokta (A)" in driver.find_element(By.ID, "markTargetBadge").text, "Single Cursor A must default mark mode to Point (A)"
        driver.find_element(By.ID, "markSaveBtn").click()
        time.sleep(0.2)
        assert "(1)" in driver.find_element(By.ID, "openReportModalBtn").get_attribute("textContent"), "Unified mark must sync Report queue"

        # Verify Findings tab unified table includes Yellow Manual Marks & manual-only Verdict dropdown on card
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.2)
        Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("manual")
        time.sleep(0.15)
        manual_rows = driver.find_elements(By.CSS_SELECTOR, "#findingsTable tbody tr.finding-row")
        assert len(manual_rows) == 1, f"Manual mark must appear inside unified Findings table: {len(manual_rows)}"
        assert "Manuel Nokta" in manual_rows[0].text
        # Inspect manual mark -> verdict dropdown must be visible
        manual_rows[0].find_element(By.CSS_SELECTOR, "button.primary").click()
        time.sleep(0.45)
        assert driver.execute_script("const c=document.getElementById('selectedCandidateCard'); const s=document.getElementById('candCardVerdictSelect'); return c.classList.contains('open') && s.style.display !== 'none';"), "Manual mark card MUST show verdict dropdown"

        # Clear manual marks from Findings tab cleanly
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.15)
        driver.find_element(By.ID, "clearAllMarksBtn").click()
        time.sleep(0.2)
        assert "(0)" in driver.find_element(By.ID, "openReportModalBtn").get_attribute("textContent")
        Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("all")
        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.15)
        driver.find_element(By.ID, "cursorClearBtn").click()
        time.sleep(0.1)
        print("  [PASS] Fixture loading, Set/✓ states, CH1/CH2 Tol, unified Findings table & synchronized Strok cursors verified")

        # 4. Exact Mathematical Inverse Mouse Wheel Zoom, Shift+Wheel (X-only), Ctrl+Wheel (Y-only), Middle-Drag Pan, Double-Click
        # First narrow to an interior view [2.0, 12.0] and [2.0, 8.0] so clamping doesn't clip edges during inverse test
        driver.execute_script("""
            const p = document.getElementById('plot');
            // Zoom to known interior view via nextClue or direct wheel setup
        """)
        # Use several zoom-ins first so we are cleanly interior:
        center_xy = driver.execute_script("""
            const p = document.getElementById('plot');
            const r = p.getBoundingClientRect();
            const fl = p._fullLayout;
            return {
                x: r.left + fl.xaxis._offset + fl.xaxis._length * 0.45,
                y: r.top + fl.yaxis._offset + fl.yaxis._length * 0.50,
                yLow: r.top + fl.yaxis2._offset + fl.yaxis2._length * 0.50
            };
        """)
        for _ in range(3):
            driver.execute_script("""
                const p = document.getElementById('plot');
                p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
            """, center_xy["x"], center_xy["y"])
            time.sleep(0.1)

        pre_zoom = driver.execute_script("const l = document.getElementById('plot').layout; return { x: l.xaxis.range.slice(), y: l.yaxis.range.slice() };")
        # Wheel IN (1/1.2) once, then Wheel OUT (1.2) once at EXACT same pointer -> must be exact inverse!
        driver.execute_script("""
            const p = document.getElementById('plot');
            p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
        """, center_xy["x"], center_xy["y"])
        time.sleep(0.15)
        mid_zoom = driver.execute_script("const l = document.getElementById('plot').layout; return { x: l.xaxis.range.slice(), y: l.yaxis.range.slice() };")
        expected_x_span = (pre_zoom["x"][1] - pre_zoom["x"][0]) / 1.2
        assert abs((mid_zoom["x"][1] - mid_zoom["x"][0]) - expected_x_span) < 1e-6

        driver.execute_script("""
            const p = document.getElementById('plot');
            p.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
        """, center_xy["x"], center_xy["y"])
        time.sleep(0.15)
        post_zoom = driver.execute_script("const l = document.getElementById('plot').layout; return { x: l.xaxis.range.slice(), y: l.yaxis.range.slice() };")
        assert abs(post_zoom["x"][0] - pre_zoom["x"][0]) < 1e-9 and abs(post_zoom["x"][1] - pre_zoom["x"][1]) < 1e-9
        assert abs(post_zoom["y"][0] - pre_zoom["y"][0]) < 1e-9 and abs(post_zoom["y"][1] - pre_zoom["y"][1]) < 1e-9

        # Shift+Wheel -> X changes ONLY, Y unchanged
        driver.execute_script("""
            const p = document.getElementById('plot');
            p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, shiftKey: true, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
        """, center_xy["x"], center_xy["y"])
        time.sleep(0.15)
        shift_zoom = driver.execute_script("const l = document.getElementById('plot').layout; return { x: l.xaxis.range.slice(), y: l.yaxis.range.slice() };")
        assert (shift_zoom["x"][1] - shift_zoom["x"][0]) < (post_zoom["x"][1] - post_zoom["x"][0])
        assert abs(shift_zoom["y"][0] - post_zoom["y"][0]) < 1e-9

        # Ctrl+Wheel on upper plot -> Y changes ONLY, X & lower Y unchanged!
        y2_before = driver.execute_script("return document.getElementById('plot').layout.yaxis2.range.slice();")
        driver.execute_script("""
            const p = document.getElementById('plot');
            p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
        """, center_xy["x"], center_xy["y"])
        time.sleep(0.15)
        ctrl_zoom = driver.execute_script("const l = document.getElementById('plot').layout; return { x: l.xaxis.range.slice(), y: l.yaxis.range.slice(), y2: l.yaxis2.range.slice() };")
        assert abs(ctrl_zoom["x"][0] - shift_zoom["x"][0]) < 1e-9, "Ctrl+Wheel must NOT change X"
        assert (ctrl_zoom["y"][1] - ctrl_zoom["y"][0]) < (shift_zoom["y"][1] - shift_zoom["y"][0]), "Ctrl+Wheel must zoom Y"
        assert abs(ctrl_zoom["y2"][0] - y2_before[0]) < 1e-6, "Upper Y zoom must leave lower Y independent"

        # Real W3C PointerInput Middle-mouse drag Pan on .nsewdrag (must pan ONLY without triggering Plotly box-zoom)
        drag_pt = driver.execute_script("""
            const d = document.querySelector('#plot .nsewdrag') || document.getElementById('plot');
            const r = d.getBoundingClientRect();
            return { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) };
        """)
        x_before_pan = ctrl_zoom["x"][0]
        span_before_pan = ctrl_zoom["x"][1] - ctrl_zoom["x"][0]
        mouse_mid = PointerInput(interaction.POINTER_MOUSE, "mouse")
        act_mid_down = ActionBuilder(driver, mouse=mouse_mid)
        act_mid_down.pointer_action.move_to_location(drag_pt["x"], drag_pt["y"])
        act_mid_down.pointer_action.pointer_down(button=1)
        act_mid_down.pointer_action.move_by(120, 0)
        act_mid_down.perform()
        time.sleep(0.08)
        zoombox_during_mid = driver.execute_script("return document.querySelectorAll('#plot .zoomlayer path').length;")
        assert zoombox_during_mid == 0, f"Middle-mouse drag must NOT draw Plotly box-zoom selection (zoomlayer paths={zoombox_during_mid})"
        act_mid_up = ActionBuilder(driver, mouse=mouse_mid)
        act_mid_up.pointer_action.pointer_up(button=1)
        act_mid_up.perform()
        time.sleep(0.15)
        x_after_pan_range = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert x_after_pan_range[0] < x_before_pan, f"Middle drag right must pan left: before={x_before_pan}, after={x_after_pan_range}"
        assert abs((x_after_pan_range[1] - x_after_pan_range[0]) - span_before_pan) < 0.05, f"Middle drag must preserve zoom span (pan only): before={span_before_pan}, after={x_after_pan_range}"

        # Real W3C PointerInput Left-mouse drag on .nsewdrag MUST still perform box zoom selection
        mouse_left = PointerInput(interaction.POINTER_MOUSE, "mouse")
        act_left = ActionBuilder(driver, mouse=mouse_left)
        act_left.pointer_action.move_to_location(drag_pt["x"] - 60, drag_pt["y"] - 30)
        act_left.pointer_action.pointer_down(button=0)
        act_left.pointer_action.move_by(120, 60)
        act_left.pointer_action.pause(0.05)
        act_left.pointer_action.pointer_up(button=0)
        act_left.perform()
        time.sleep(0.25)
        x_after_left_box = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert (x_after_left_box[1] - x_after_left_box[0]) < span_before_pan * 0.7, f"Left drag must perform box zoom: {x_after_left_box}"

        # Rapid consecutive V/div switches ending in 2 V/div on fixed 10-div auto-centered display (span = 20V)
        vdiv_sel = Select(driver.find_element(By.ID, "viewDiv"))
        for v_opt in ["1", "0.5", "0.2", "0.1", "0.08", "0.04", "0.02", "0.01", "0.005", "1", "0.5", "2"]:
            vdiv_sel.select_by_value(v_opt)
            time.sleep(0.02)
        time.sleep(0.25)
        rapid_vdiv = driver.execute_script("const ya = document.getElementById('plot').layout.yaxis; return { r: ya.range.slice(), dtick: ya.dtick, err: document.getElementById('err').textContent };")
        assert abs((rapid_vdiv["r"][1] - rapid_vdiv["r"][0]) - 20.0) < 0.1 and float(rapid_vdiv["dtick"]) == 2.0, f"Rapid V/div -> 2 V/div (10 div) mismatch: {rapid_vdiv}"
        assert rapid_vdiv["err"] == ""

        # Easy click-anywhere A/B Cursor check (clicking empty background places Cursor A & B)
        driver.find_element(By.ID, "cursorABtn").click()
        mouse_cur = PointerInput(interaction.POINTER_MOUSE, "mouse")
        act_ca = ActionBuilder(driver, mouse=mouse_cur)
        act_ca.pointer_action.move_to_location(drag_pt["x"] - 100, drag_pt["y"] - 80)
        act_ca.pointer_action.click()
        act_ca.perform()
        time.sleep(0.15)
        driver.find_element(By.ID, "cursorBBtn").click()
        act_cb = ActionBuilder(driver, mouse=mouse_cur)
        act_cb.pointer_action.move_to_location(drag_pt["x"] + 80, drag_pt["y"] - 80)
        act_cb.pointer_action.click()
        act_cb.perform()
        time.sleep(0.15)
        cur_txt = driver.find_element(By.ID, "cursorReadout").text
        assert "ΔV:" in cur_txt and "Δt:" in cur_txt, f"Easy click-anywhere A/B cursors must compute ΔV & Δt: {cur_txt}"
        driver.find_element(By.ID, "cursorClearBtn").click()
        time.sleep(0.1)

        # Double-click auto-scale resets back to full extent [0, 12.0] for SAMPLE_NOISY (24 frames)
        driver.execute_script("""
            const p = document.getElementById('plot');
            p.dispatchEvent(new MouseEvent('dblclick', { clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true }));
        """, center_xy["x"], center_xy["y"])
        time.sleep(0.35)
        x_after_dbl = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert abs(x_after_dbl[0]) < 1e-6 and abs(x_after_dbl[1] - 12.0) < 1e-6, f"Double-click must auto-scale full extent: {x_after_dbl}"
        print("  [PASS] Exact inverse Wheel (1/1.2 <-> 1.2), Shift+Wheel, Ctrl+Wheel, Middle-Drag Pan & Dblclick verified")

        # 5. Stepped Priority Navigation & Translucent Band Click + Viewport Preservation Across Tabs/Modal/Fullscreen
        driver.find_element(By.ID, "nextClue").click()
        time.sleep(0.4)
        card = driver.find_element(By.ID, "selectedCandidateCard")
        assert "open" in card.get_attribute("class")
        assert driver.execute_script("return document.getElementById('candCardVerdictSelect').style.display === 'none';"), "Automatic finding card must HIDE manual verdict dropdown"
        x_zoomed = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert (x_zoomed[1] - x_zoomed[0]) < 1.0, f"nextClue should zoom onto region, got span {x_zoomed}"

        # Switch to Tab 2 (Bulgular) -> inspect grouped table & low-priority filter -> return to Tab 1 -> viewport preserved!
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.25)
        assert driver.find_element(By.ID, "tabFindings").is_displayed()
        prio_rows = len(driver.find_elements(By.CSS_SELECTOR, "#findingsTable tbody tr.finding-row"))
        Select(driver.find_element(By.ID, "candFilterTier")).select_by_value("all")
        time.sleep(0.15)
        all_rows = len(driver.find_elements(By.CSS_SELECTOR, "#findingsTable tbody tr.finding-row"))
        assert all_rows >= prio_rows and prio_rows >= 1, f"All findings ({all_rows}) must >= prioritized ({prio_rows})"
        Select(driver.find_element(By.ID, "candFilterTier")).select_by_value("priority")

        # Switch to Tab 3 (Kayıt Bilgileri) -> verify 5 summary cards, removed clutter panels/convBadge, local navigation stays in Tab 3, and row click jumps to Tab 1
        driver.find_element(By.ID, "tabBtnInfo").click()
        time.sleep(0.2)
        assert driver.find_element(By.ID, "tabInfo").is_displayed()
        assert driver.execute_script("return !document.getElementById('convBadge') && !document.getElementById('flags') && !document.getElementById('csvCheckFile') && !document.getElementById('rawExport');"), "Removed convBadge & left/right Tab 3 panels must be absent"
        assert "SAMPLE_NOISY.rec" in driver.find_element(By.ID, "meta").text
        assert len(driver.find_elements(By.CSS_SELECTOR, "#meta .metric")) == 5, "Tab 3 must preserve the 5 summary cards"
        assert len(driver.find_elements(By.CSS_SELECTOR, "#sampleInspectorTable tbody tr")) >= 1

        # Verify Block & Sapmali buttons are removed, bottom-right pagination works, and Kare buttons stay in Tab 3!
        assert driver.execute_script("return !document.getElementById('prevBlock') && !document.getElementById('nextBlock') && !document.getElementById('prevNotableBlockBtn') && !document.getElementById('nextNotableBlockBtn');"), "Removed Block & Sapmali buttons must be absent"
        driver.find_element(By.CSS_SELECTOR, "#samplePagination button[data-page='1']").click()
        time.sleep(0.1)
        assert "Sayfa 1" in driver.find_element(By.ID, "samplePageInfo").text
        driver.find_element(By.CSS_SELECTOR, "#samplePagination button[data-page='2']").click()
        time.sleep(0.1)
        assert driver.find_element(By.ID, "tabInfo").is_displayed(), "Pagination in Tab 3 must NOT jump to graph tab"
        assert "Sayfa 2" in driver.find_element(By.ID, "samplePageInfo").text
        driver.find_element(By.ID, "nextFrame").click()
        time.sleep(0.1)
        assert driver.find_element(By.ID, "tabInfo").is_displayed(), "nextFrame in Tab 3 must NOT jump to graph tab"
        driver.find_element(By.ID, "onlyNotableSamples").click()
        time.sleep(0.15)
        assert driver.find_element(By.ID, "tabInfo").is_displayed()
        driver.find_element(By.ID, "nextFrame").click()
        time.sleep(0.15)
        assert "sapmalı" in driver.find_element(By.ID, "sampleInspectorTitle").text
        driver.find_element(By.ID, "onlyNotableSamples").click()
        time.sleep(0.1)
        driver.find_element(By.CSS_SELECTOR, "#sampleInspectorTable tbody tr.sample-row button").click()
        time.sleep(0.1)
        assert driver.find_element(By.ID, "tabInfo").is_displayed(), "Setting A/B cursor in Tab 3 must stay on Tab 3"

        # Return to Tab 1 -> verify X zoom preserved identically
        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.3)
        x_after_tabs = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert abs(x_after_tabs[0] - x_zoomed[0]) < 1e-6 and abs(x_after_tabs[1] - x_zoomed[1]) < 1e-6, "Tab switches must preserve X zoom"

        # Now click an actual sample row inside Tab 3 -> MUST navigate cleanly to Tab 1 centered at that sample!
        driver.find_element(By.ID, "tabBtnInfo").click()
        time.sleep(0.15)
        driver.find_element(By.CSS_SELECTOR, "#sampleInspectorTable tbody tr.sample-row td").click()
        time.sleep(0.4)
        assert driver.find_element(By.ID, "tabReview").is_displayed(), "Clicking a sample row in Tab 3 must jump to Review waveform plot"
        driver.find_element(By.ID, "cursorClearBtn").click()
        time.sleep(0.1)

        # Reset full view & verify clicking on a highlighted translucent band zooms into that region!
        driver.find_element(By.ID, "reset").click()
        time.sleep(0.3)
        driver.execute_script("""
            const p = document.getElementById('plot');
            const rect = p.getBoundingClientRect();
            const fl = p._fullLayout;
            // Find an active translucent shape rect on the plot and click its upper area X coordinate
            const rectShape = (fl.shapes || []).find(sh => sh.type === 'rect' && sh.fillcolor && sh.fillcolor.includes('220,38,38'));
            if (!rectShape) throw new Error('Expected highlighted high-priority red band on plot');
            const cxData = (rectShape.x0 + rectShape.x1) * 0.5;
            const pxX = rect.left + fl.xaxis._offset + fl.xaxis.l2p(cxData);
            const pxY = rect.top + fl.yaxis._offset + fl.yaxis._length * 0.25;
            p.dispatchEvent(new MouseEvent('click', { button: 0, clientX: pxX, clientY: pxY, bubbles: true, cancelable: true }));
        """)
        time.sleep(0.35)
        x_after_band_click = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert (x_after_band_click[1] - x_after_band_click[0]) < 1.0, f"Clicking highlighted band must zoom in, got {x_after_band_click}"

        # Click finding row 'İncele' inside Tab 2 -> switches back to Tab 1 cleanly and zooms!
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.2)
        driver.find_element(By.CSS_SELECTOR, "#findingsTable tbody tr.finding-row button.primary").click()
        time.sleep(0.4)
        assert driver.find_element(By.ID, "tabReview").is_displayed(), "Clicking İncele in Tab 2 must switch to Tab 1"

        # Change Auto sensitivity directly from Row-2 subbar -> preserves zoom; Open Settings -> create, rename, export, delete ref profile & factory reset
        x_before_modal = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        Select(driver.find_element(By.ID, "scanModeSelect")).select_by_value("sensitive")
        time.sleep(0.25)
        x_after_sens = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert abs(x_after_sens[0] - x_before_modal[0]) < 1e-6, "Subbar scanMode switch must preserve X zoom"

        driver.find_element(By.ID, "openSettingsBtn").click()
        time.sleep(0.15)
        assert driver.find_element(By.ID, "settingsModalBackdrop").is_displayed()

        # Verify mandatory Stroke check blocks saving when Stroke is empty
        driver.execute_script("document.getElementById('refProfileStrokeInput').value = '';")
        driver.find_element(By.ID, "createRefProfileBtn").click()
        time.sleep(0.15)
        assert driver.execute_script("return document.getElementById('refProfileFeedback').classList.contains('is-error');"), "Saving reference without Stroke MUST fail"

        # Save 100 mm & 250 mm healthy profiles into 0–300 mm accordion -> check Group Average, inline Rename, Export & Delete
        driver.find_element(By.ID, "refProfileNameInput").send_keys("Test 100mm Ref")
        driver.find_element(By.ID, "refProfileStrokeInput").send_keys("100")
        time.sleep(0.1)
        assert "0 – 300 mm" in driver.find_element(By.ID, "refStrokeGroupPreview").text
        driver.find_element(By.ID, "createRefProfileBtn").click()
        time.sleep(0.25)
        acc_text = driver.find_element(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_0_300']").text
        assert "Test 100mm Ref" in acc_text and "100 mm" in acc_text, f"Saved ref missing in 0-300 accordion: {acc_text}"

        # Add a second profile (250 mm) -> Group Average row MUST appear!
        driver.find_element(By.ID, "refProfileNameInput").send_keys("Test 250mm Ref")
        stroke_ref = driver.find_element(By.ID, "refProfileStrokeInput")
        stroke_ref.clear()
        stroke_ref.send_keys("250")
        driver.find_element(By.ID, "createRefProfileBtn").click()
        time.sleep(0.25)
        assert len(driver.find_elements(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_0_300'] .ref-group-avg-row")) == 1, "Expected Group Average row when >=2 profiles exist in bracket"

        # Test inline per-row Rename -> Export enabled -> Delete cleanup
        driver.find_element(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_0_300'] .ref-row-rename-btn").click()
        time.sleep(0.1)
        rename_inp = driver.find_element(By.CSS_SELECTOR, ".ref-inline-rename input")
        rename_inp.clear()
        rename_inp.send_keys("Renamed 250mm Ref")
        rename_inp.send_keys(Keys.ENTER)
        time.sleep(0.2)
        assert "Renamed 250mm Ref" in driver.find_element(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_0_300']").text
        assert driver.find_element(By.ID, "exportAllRefProfilesBtn").is_enabled()

        # Test automatic batch JSON import (requires name + strokeMm -> routes to 301-500 & 1251+ accordions)
        batch_payload = {
            "wfReferenceLibrary": 1,
            "profiles": [
                {"name": "Batch 400mm", "strokeMm": 400, "noiseStats": {"medianP90Mv": 120, "p95P90Mv": 180, "stepMv": 40}},
                {"name": "Batch 1500mm", "strokeMm": 1500, "noiseStats": {"medianP90Mv": 135, "p95P90Mv": 210, "stepMv": 40}}
            ]
        }
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump(batch_payload, tf)
            batch_path = tf.name
        try:
            driver.find_element(By.ID, "importRefFileInput").send_keys(batch_path)
            time.sleep(0.25)
            assert "Batch 400mm" in driver.find_element(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_301_500']").text
            assert "Batch 1500mm" in driver.find_element(By.CSS_SELECTOR, "details.ref-accordion[data-group-id='g_1251_plus']").text
        finally:
            pathlib.Path(batch_path).unlink(missing_ok=True)

        # Test Group 1 (now FIRST in Settings!): Brand & Report Theme (Company name preserves Waveform Analyzer, custom offline color picker, frameless logo upload)
        first_legend = driver.find_element(By.CSS_SELECTOR, "#settingsModal .settings-group legend").text
        assert first_legend.startswith("1.") and "Marka" in first_legend, f"Brand & Report Theme must be Group 1 in Settings, got: {first_legend}"
        brand_name_inp = driver.find_element(By.ID, "brandCompanyNameInput")
        brand_name_inp.clear()
        brand_name_inp.send_keys("TestLab Instrumentation")
        time.sleep(0.1)
        assert driver.find_element(By.ID, "brandCompanyText").text == "TestLab Instrumentation", "Company name must appear in topbar when entered"
        assert driver.find_element(By.ID, "brandTitleText").text == "Waveform Analyzer", "Program name 'Waveform Analyzer' must NEVER disappear when company name is set"
        # Open offline HSV/HEX custom color picker popover and apply custom HEX
        driver.find_element(By.ID, "brandHeaderColorBtn").click()
        time.sleep(0.1)
        assert driver.execute_script("return document.getElementById('brandColorPopover').classList.contains('open');"), "Custom color picker popover must open"
        hex_inp = driver.find_element(By.ID, "brandHeaderColorInput")
        hex_inp.send_keys(Keys.CONTROL, "a")
        hex_inp.send_keys("#336699")
        time.sleep(0.1)
        assert driver.execute_script("return getComputedStyle(document.documentElement).getPropertyValue('--header-bg').trim().toLowerCase();") == "#336699"
        driver.find_element(By.ID, "brandColorDoneBtn").click()
        time.sleep(0.1)
        driver.find_element(By.CSS_SELECTOR, "#brandColorSwatches .color-swatch[data-color='#1e3a8a']").click()
        time.sleep(0.1)
        hdr_bg = driver.execute_script("return getComputedStyle(document.documentElement).getPropertyValue('--header-bg').trim();")
        assert hdr_bg.lower() == "#1e3a8a", f"Header color swatch did not update --header-bg: {hdr_bg}"
        # Upload minimal SVG logo -> verify frameless default (no has-light-bg) & height control
        svg_logo = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="36"><rect width="120" height="36" rx="4" fill="#ef4444"/><text x="12" y="24" fill="#ffffff" font-size="18" font-family="Arial">LAB</text></svg>'
        with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False, encoding="utf-8") as lf:
            lf.write(svg_logo)
            logo_path = lf.name
        try:
            driver.find_element(By.ID, "brandLogoFileInput").send_keys(logo_path)
            time.sleep(0.25)
            logo_state = driver.execute_script("""
                const wrap = document.getElementById('brandLogoWrap');
                const img = document.getElementById('brandLogo');
                return { visible: wrap.style.display !== 'none', hasLightBg: wrap.classList.contains('has-light-bg'), hasDataUri: img.src.startsWith('data:image/') };
            """)
            assert logo_state["visible"] and not logo_state["hasLightBg"] and logo_state["hasDataUri"], f"Frameless logo upload failed: {logo_state}"
            driver.find_element(By.ID, "brandLogoLightBg").click()
            time.sleep(0.1)
            assert driver.execute_script("return document.getElementById('brandLogoWrap').classList.contains('has-light-bg');")
            driver.find_element(By.ID, "brandLogoClearBtn").click()
            time.sleep(0.1)
            assert driver.execute_script("return document.getElementById('brandLogoWrap').style.display === 'none';")
        finally:
            pathlib.Path(logo_path).unlink(missing_ok=True)

        # Delete all test rows cleanly
        while driver.find_elements(By.CSS_SELECTOR, "#refAccordionsContainer .ref-row-delete-btn"):
            driver.find_elements(By.CSS_SELECTOR, "#refAccordionsContainer .ref-row-delete-btn")[0].click()
            time.sleep(0.1)
        driver.find_element(By.ID, "settingsFactoryResetBtn").click()
        time.sleep(0.3)
        assert driver.find_element(By.ID, "scanModeSelect").get_attribute("value") == "balanced"
        assert driver.find_element(By.ID, "brandTitleText").text == "Waveform Analyzer"
        driver.find_element(By.ID, "settingsCancelBtn").click()
        time.sleep(0.15)
        x_after_modal = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert abs(x_after_modal[0] - x_before_modal[0]) < 1e-6, "Modal Settings & Reset must preserve X zoom"

        # Integrated User Manual (Kılavuz / Help) modal verification + viewport preservation
        x_before_help = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        y1_before_help = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
        y2_before_help = driver.execute_script("return document.getElementById('plot').layout.yaxis2.range.slice();")
        assert driver.execute_script("return !document.getElementById('helpModalBackdrop').classList.contains('open');")
        driver.find_element(By.ID, "openHelpBtn").click()
        time.sleep(0.2)
        assert driver.execute_script("return document.getElementById('helpModalBackdrop').classList.contains('open');")

        nav_ids = driver.execute_script(
            "return Array.from(document.querySelectorAll('#helpSidebar .help-nav-btn')).map(b => b.dataset.helpSec);"
        )
        assert "quickstart" in nav_ids and "scope_unit_utd2152se" in nav_ids and "scope_hantek_dso4072c" in nav_ids, f"Missing expected manual sections: {nav_ids}"
        driver.execute_script("document.querySelector('#helpSidebar [data-help-sec=\"scope_hantek_dso4072c\"]').click();")
        time.sleep(0.15)
        hantek_text_tr = driver.execute_script("return document.getElementById('helpContent').textContent;")
        assert "bekleniyor" in hantek_text_tr.lower() and "örnek" in hantek_text_tr.lower(), "Hantek section must mark format as pending sample verification"
        assert driver.execute_script("return !document.getElementById('helpLangTrBtn') && !document.getElementById('helpLangEnBtn');"), "Secondary help modal language buttons must be removed"

        # Scrollability inside right pane and close via ESC, then reopen & close via Close button
        driver.execute_script("document.querySelector('#helpSidebar [data-help-sec=\"scope_unit_utd2152se\"]').click();")
        time.sleep(0.1)
        scroll_metrics = driver.execute_script(
            "const c = document.getElementById('helpContent'); c.scrollTop = 120; return { scrollHeight: c.scrollHeight, clientHeight: c.clientHeight, scrollTop: c.scrollTop };"
        )
        assert scroll_metrics["scrollHeight"] > scroll_metrics["clientHeight"] and scroll_metrics["scrollTop"] > 0, f"Expected scrollable pane, got: {scroll_metrics}"
        driver.switch_to.active_element.send_keys(Keys.ESCAPE)
        time.sleep(0.15)
        assert driver.execute_script("return !document.getElementById('helpModalBackdrop').classList.contains('open');")

        driver.find_element(By.ID, "openHelpBtn").click()
        time.sleep(0.15)
        assert driver.execute_script("return document.getElementById('helpModalBackdrop').classList.contains('open');")
        driver.find_element(By.ID, "closeHelpBottomBtn").click()
        time.sleep(0.15)
        assert driver.execute_script("return !document.getElementById('helpModalBackdrop').classList.contains('open');")

        x_after_help = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        y1_after_help = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
        y2_after_help = driver.execute_script("return document.getElementById('plot').layout.yaxis2.range.slice();")
        assert abs(x_after_help[0] - x_before_help[0]) < 1e-9 and abs(x_after_help[1] - x_before_help[1]) < 1e-9
        assert abs(y1_after_help[0] - y1_before_help[0]) < 1e-9 and abs(y1_after_help[1] - y1_before_help[1]) < 1e-9
        assert abs(y2_after_help[0] - y2_before_help[0]) < 1e-9 and abs(y2_after_help[1] - y2_before_help[1]) < 1e-9

        # Evidence Export Menu, PNG & 1-Page PDF Export + Zoom Preservation
        driver.find_element(By.ID, "exportMenuBtn").click()
        time.sleep(0.1)
        assert driver.execute_script("return document.getElementById('exportMenuPopover').classList.contains('open');")
        driver.switch_to.active_element.send_keys(Keys.ESCAPE)
        time.sleep(0.1)
        assert driver.execute_script("return !document.getElementById('exportMenuPopover').classList.contains('open');")

        x_pre_exp = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        y_pre_exp = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
        png_check = driver.execute_async_script("""
            const done = arguments[arguments.length - 1];
            (async () => {
                const b = await window.__WF_TEST_HOOKS__.generateEvidencePng('visible');
                const buf = new Uint8Array(await b.arrayBuffer());
                done({ type: b.type, size: buf.length, sig: Array.from(buf.slice(0, 4)) });
            })();
        """)
        assert png_check["type"] == "image/png" and png_check["sig"] == [0x89, 0x50, 0x4E, 0x47] and png_check["size"] > 25000, f"Invalid PNG export: {png_check}"

        pdf_ev_check = driver.execute_async_script("""
            const done = arguments[arguments.length - 1];
            (async () => {
                const b = await window.__WF_TEST_HOOKS__.generateEvidencePdf();
                const buf = new Uint8Array(await b.arrayBuffer());
                let head = '', tail = '';
                for (let i = 0; i < 16; i++) head += String.fromCharCode(buf[i]);
                for (let i = Math.max(0, buf.length - 32); i < buf.length; i++) tail += String.fromCharCode(buf[i]);
                done({ type: b.type, size: buf.length, head, tail });
            })();
        """)
        assert pdf_ev_check["type"] == "application/pdf" and pdf_ev_check["head"].startswith("%PDF-1.4") and "%%EOF" in pdf_ev_check["tail"], f"Invalid Evidence PDF: {pdf_ev_check}"
        x_post_exp = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        y_post_exp = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
        assert abs(x_post_exp[0] - x_pre_exp[0]) < 1e-9 and abs(y_post_exp[0] - y_pre_exp[0]) < 1e-9, "Export must preserve zoom"

        # Verify exact full-recording Main Screen == Evidence PNG Model == PDF Report Model on SAMPLE_NOISY CH1 (160 / 160 / 640 mV)
        parity = driver.execute_script("""
            const strip = document.getElementById('compactChannelStrip').textContent;
            const evFull = window.__WF_TEST_HOOKS__.getEvidenceModel('full').channels[0];
            const evVis = window.__WF_TEST_HOOKS__.getEvidenceModel('visible').channels[0];
            const rpt = window.__WF_TEST_HOOKS__.getReportModel('tr', 'not_evaluated').channelStability[0];
            return {
                visMatchesStrip: strip.includes(`Zemin ${Math.round(evVis.blockP90MedianMv)} (P95: ${Math.round(evVis.blockP90P95Mv)}) mV`),
                evMed: Math.round(evFull.blockP90MedianMv), evP95: Math.round(evFull.blockP90P95Mv), evMax: Math.round(evFull.blockPpMaxMv),
                rptMed: Math.round(rpt.medianRippleMv), rptP95: Math.round(rpt.p95RippleMv), rptMax: Math.round(rpt.blockMaxPpMv)
            };
        """)
        assert parity["visMatchesStrip"], f"Zoomed visible strip must match visible Evidence Model: {parity}"
        assert parity["evMed"] == 160 and parity["evP95"] == 160 and parity["evMax"] == 640, f"Evidence metrics mismatch: {parity}"
        assert parity["rptMed"] == 160 and parity["rptP95"] == 160 and parity["rptMax"] == 640, f"Report metrics mismatch: {parity}"

        # Stroke Map (verify clear Provisional Observed-Span warning when Vmin/Vmax omitted, then Verified Output Span + mm ticks after 100 mm preset)
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.25)
        map_no_stroke = driver.execute_script("""
            return {
                title: document.getElementById('strokeMapTitle').textContent,
                isProvisionalCls: document.getElementById('strokeMapTrack').classList.contains('provisional-mode'),
                cov: document.querySelectorAll('#strokeMapTrack .stroke-map-cov').length,
                bands: document.querySelectorAll('#strokeMapTrack .stroke-map-band').length,
                ticksText: document.getElementById('strokeMapTicks').textContent,
                groupsCount: document.querySelectorAll('#spatialGroupsBar button').length
            };
        """)
        assert map_no_stroke["cov"] >= 1 and map_no_stroke["bands"] >= 1
        assert map_no_stroke["isProvisionalCls"] and "Geçici" in map_no_stroke["title"] and "~%0 (gözlenen alt)" in map_no_stroke["ticksText"], f"Provisional range MUST be explicitly labeled: {map_no_stroke}"
        assert "mm" not in map_no_stroke["ticksText"], f"Must NOT invent mm ticks without stroke length: {map_no_stroke}"

        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.2)
        stroke_in = driver.find_element(By.ID, "prodStrokeMm")
        stroke_in.clear()
        stroke_in.send_keys("100")
        driver.find_element(By.ID, "confirmStrokeBtn").click()
        tol_in = driver.find_element(By.ID, "prodTolCh1Mv")
        tol_in.clear()
        tol_in.send_keys("120")
        tol_in.send_keys(Keys.ENTER)
        time.sleep(0.35)
        assert driver.execute_script("return document.getElementById('confirmTolCh1Btn').dataset.state === 'committed';"), "Enter key must commit CH1 Tolerance and switch button to committed state"
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.25)
        map_info = driver.execute_script("""
            return {
                title: document.getElementById('strokeMapTitle').textContent,
                isProvisionalCls: document.getElementById('strokeMapTrack').classList.contains('provisional-mode'),
                cov: document.querySelectorAll('#strokeMapTrack .stroke-map-cov').length,
                bands: document.querySelectorAll('#strokeMapTrack .stroke-map-band').length,
                ticksText: document.getElementById('strokeMapTicks').textContent,
                groupsCount: document.querySelectorAll('#spatialGroupsBar button').length,
                layerSummary: document.getElementById('layerSummaryBadges').textContent
            };
        """)
        assert map_info["cov"] >= 1 and map_info["bands"] >= 1 and map_info["isProvisionalCls"] and "mm" in map_info["ticksText"], f"Expected provisional stroke map with mm ticks when Vmin/Vmax omitted: {map_info}"
        assert "120 mV" in map_info["layerSummary"], f"Committed Tolerance (120 mV) must reflect in Layer C summary: {map_info}"

        # Open Report Builder with empty queue -> MUST auto-fill findings, merge Model / Seri, and align footer buttons on 1 line!
        driver.find_element(By.ID, "openReportModalBtn").click()
        time.sleep(0.2)
        assert driver.execute_script("return document.getElementById('reportModalBackdrop').classList.contains('open');")
        assert driver.find_element(By.ID, "reportSerialInput").get_attribute("value") == "SAMPLE_NOISY", "Report serial must default to filename base"
        summary_bar = driver.find_element(By.ID, "reportProductSummaryBar").text
        assert "Model / Seri: SAMPLE_NOISY" in summary_bar and "Model: SAMPLE_NOISY · Seri: SAMPLE_NOISY" not in summary_bar, f"Summary bar must unify Model / Seri: {summary_bar}"
        auto_filled_cnt = int(driver.find_element(By.ID, "reportQueueCountText").text)
        assert auto_filled_cnt >= 2, f"Opening empty Report Builder must auto-fill findings: got {auto_filled_cnt}"
        footer_align = driver.execute_script("""
            const b1 = document.getElementById('reportGeneratePdfBtn').getBoundingClientRect();
            const b2 = document.getElementById('reportCloseBtn').getBoundingClientRect();
            return { diffTop: Math.abs(b1.top - b2.top), sideBySide: b1.right < b2.left + 2 };
        """)
        assert footer_align["diffTop"] <= 2.5 and footer_align["sideBySide"], f"Report modal footer buttons must stay side-by-side on 1 line: {footer_align}"
        assert driver.find_element(By.ID, "reportAssessmentSelect").get_attribute("value") == "not_evaluated", "Report assessment MUST default to not_evaluated"
        Select(driver.find_element(By.ID, "reportAssessmentSelect")).select_by_value("further_inspection")
        assert driver.execute_script("return !document.getElementById('reportLangTrBtn') && !document.getElementById('reportLangEnBtn');"), "Secondary report modal language buttons must be removed"
        assert "Teknik İnceleme Raporu" in driver.find_element(By.ID, "reportModalTitle").text

        # Per-finding offline Photo Preset Cropper (3 buttons, no compression dropdown) + stacked full-width PDF embedding (TASK-0020)
        def _write_test_png(path_obj, w=1200, h=900):
            def _chunk(tag, data):
                return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
            rows = bytearray()
            for y in range(h):
                rows.append(0)
                is_bot = y >= h // 2
                left_px = bytes((37, 99, 235) if not is_bot else (217, 119, 6))
                right_px = bytes((16, 185, 129) if not is_bot else (220, 38, 38))
                rows.extend(left_px * (w // 2))
                rows.extend(right_px * (w - w // 2))
            ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
            png = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + _chunk(b"IEND", b"")
            path_obj.write_bytes(png)

        with tempfile.TemporaryDirectory() as photo_tmp:
            sample_photo_path = pathlib.Path(photo_tmp) / "contact_macro.png"
            _write_test_png(sample_photo_path, 1200, 900)
            driver.find_element(By.CSS_SELECTOR, "#reportItemsList .report-photo-add-btn").click()
            driver.find_element(By.ID, "reportPhotoFileInput").send_keys(str(sample_photo_path))
            time.sleep(0.35)
            assert driver.execute_script("return document.getElementById('photoCropModalBackdrop').classList.contains('open');"), "Crop modal must open after picking photo"
            assert driver.execute_script("return !document.getElementById('photoCropQualitySelect');"), "Compression dropdown must NOT exist in simplified crop modal"
            preset_btns_ok = driver.execute_script("""
                const btns = Array.from(document.querySelectorAll('#photoCropPresetGroup .photo-crop-preset-btn'));
                if (btns.length !== 3) return false;
                const rects = btns.map(b => b.getBoundingClientRect());
                return Math.abs(rects[0].top - rects[1].top) <= 2 && Math.abs(rects[1].top - rects[2].top) <= 2 && rects[0].right < rects[1].left && rects[1].right < rects[2].left;
            """)
            assert preset_btns_ok, "3 aspect-ratio preset buttons must sit cleanly side-by-side"
            assert "1040×780" in driver.find_element(By.ID, "photoCropSizeBadge").text, "Default 4:3 preset must target 1040x780 px"
            driver.find_element(By.CSS_SELECTOR, "#photoCropPresetGroup button[data-preset='16:9']").click()
            time.sleep(0.15)
            assert "1120×630" in driver.find_element(By.ID, "photoCropSizeBadge").text, "16:9 preset must target 1120x630 px"
            driver.find_element(By.CSS_SELECTOR, "#photoCropPresetGroup button[data-preset='1:1']").click()
            time.sleep(0.15)
            assert "840×840" in driver.find_element(By.ID, "photoCropSizeBadge").text, "1:1 preset must target 840x840 px"
            driver.find_element(By.CSS_SELECTOR, "#photoCropPresetGroup button[data-preset='4:3']").click()
            driver.find_element(By.ID, "photoCropZoomInBtn").click()
            driver.find_element(By.ID, "photoCropRotateBtn").click()
            driver.find_element(By.ID, "photoCropCaptionInput").send_keys("Kontak aşınma yüzeyi — 120 mm")
            time.sleep(0.15)
            driver.find_element(By.ID, "photoCropApplyBtn").click()
            time.sleep(0.25)
            assert driver.execute_script("return !document.getElementById('photoCropModalBackdrop').classList.contains('open');"), "Crop modal must close on Apply"
            attached_meta = driver.execute_script("""
                const row = document.querySelector('#reportItemsList .report-item-row');
                const img = row.querySelector('.report-item-photo-thumb');
                return {
                    hasThumb: Boolean(img && img.src.startsWith('data:image/jpeg;base64,')),
                    metaText: row.querySelector('.report-item-photo-meta')?.textContent || '',
                    hasEditBtn: Boolean(row.querySelector('.report-photo-edit-btn'))
                };
            """)
            assert attached_meta["hasThumb"] and attached_meta["hasEditBtn"], f"Attached compressed JPEG thumbnail missing: {attached_meta}"
            assert "4:3" in attached_meta["metaText"] and "1040×780" in attached_meta["metaText"] and "Kontak aşınma yüzeyi" in attached_meta["metaText"], f"Attached photo metadata mismatch: {attached_meta}"

        # Verify selectable vector HTML print report + Chromium Page.printToPDF selectable PDF generation (with full-width stacked attached photo!)
        prep_info = driver.execute_async_script("""
            const done = arguments[arguments.length - 1];
            (async () => {
                const res = await window.__WF_TEST_HOOKS__.preparePrintableReport('tr', 'further_inspection');
                done(res);
            })();
        """)
        assert prep_info["suggestedName"] == "SAMPLE_NOISY_Teknik_Rapor_TR.pdf" and prep_info["itemCount"] >= 2 and prep_info["textLength"] > 300, f"Printable vector report prep failed: {prep_info}"
        pr_checks = driver.execute_script("""
            const root = document.getElementById('printReportRoot');
            const headings = Array.from(root.querySelectorAll('.pr-sec-title')).map(h => h.textContent);
            const dynCss = document.getElementById('prDynamicPageStyle')?.textContent || '';
            const endRule = root.querySelector('.pr-end-rule')?.textContent || '';
            const stabText = root.querySelector('.pr-stability-table')?.textContent || '';
            const photoImg = root.querySelector('.pr-finding-photo-img');
            const photoCap = root.querySelector('.pr-finding-photo-caption')?.textContent || '';
            return {
                headings, dynCss, endRule, stabText,
                hasStackedBand: Boolean(root.querySelector('.pr-finding-card.has-photo .pr-finding-photo-band')),
                photoW: photoImg ? photoImg.naturalWidth : 0,
                photoH: photoImg ? photoImg.naturalHeight : 0,
                photoCap
            };
        """)
        assert pr_checks["hasStackedBand"] and pr_checks["photoW"] == 1040 and pr_checks["photoH"] == 780, f"Cropped 4:3 photo must render stacked below full-width waveform in printable PDF: {pr_checks}"
        assert "Kontak aşınma yüzeyi" in pr_checks["photoCap"], f"Missing attached photo caption in printable PDF: {pr_checks}"
        assert not any(h[0].isdigit() for h in pr_checks["headings"]), f"PDF section headings must not have 1/2/3 prefixes: {pr_checks['headings']}"
        assert "Sonuç ve Değerlendirme" in pr_checks["headings"], f"Missing Conclusion & Evaluation heading: {pr_checks['headings']}"
        assert "Rapor Sonu" in pr_checks["endRule"], f"Missing End of Report divider: {pr_checks['endRule']}"
        assert "counter(page)" in pr_checks["dynCss"] and "counter(pages)" in pr_checks["dynCss"], f"Missing dynamic @page X / Y counter CSS: {pr_checks['dynCss']}"
        assert "mm" in pr_checks["stabText"], f"Wiper Equiv. Position must compute mm when stroke is entered: {pr_checks['stabText']}"
        cdp_pdf = driver.execute_cdp_cmd("Page.printToPDF", {
            "printBackground": True,
            "preferCSSPageSize": True,
            "paperWidth": 8.27,
            "paperHeight": 11.69,
            "marginTop": 0.35,
            "marginBottom": 0.52,
            "marginLeft": 0.35,
            "marginRight": 0.35
        })
        vec_pdf_bytes = base64.b64decode(cdp_pdf["data"])
        assert vec_pdf_bytes.startswith(b"%PDF-") and len(vec_pdf_bytes) > 15000, f"Invalid CDP vector PDF size={len(vec_pdf_bytes)}"
        # Verify Chromium embedded vector text (Font / ToUnicode streams -> selectable text, NOT rasterized JPEG-only pages)
        assert b"/Font" in vec_pdf_bytes and b"/ToUnicode" in vec_pdf_bytes, "Generated vector PDF must embed selectable vector fonts (not rasterized images)"

        rpt_pdf = driver.execute_async_script("""
            const done = arguments[arguments.length - 1];
            (async () => {
                const b = await window.__WF_TEST_HOOKS__.generateInspectionReportPdf('en', 'further_inspection');
                const buf = new Uint8Array(await b.arrayBuffer());
                let txt = '';
                for (let i = 0; i < buf.length; i++) if (buf[i] >= 32 && buf[i] <= 126) txt += String.fromCharCode(buf[i]);
                done({ size: buf.length, startsPdf: txt.startsWith('%PDF-1.4'), hasPages: txt.includes('/Count '), endsEof: txt.endsWith('%%EOF') });
            })();
        """)
        assert rpt_pdf["startsPdf"] and rpt_pdf["hasPages"] and rpt_pdf["endsEof"], f"Expected valid EN inspection report PDF blob: {rpt_pdf}"
        driver.execute_script("document.getElementById('printReportRoot').replaceChildren();")
        driver.find_element(By.ID, "reportCloseBtn").click()
        time.sleep(0.1)
        assert driver.execute_script("return !document.getElementById('reportModalBackdrop').classList.contains('open');")
        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.2)

        # Fullscreen toggle preserving zoom
        x_before_fs = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        driver.find_element(By.ID, "fullscreen").click()
        time.sleep(0.3)
        in_fs = driver.execute_script(
            "const ss = document.getElementById('scopeShell'); return document.fullscreenElement === ss || ss.classList.contains('scope-expanded');"
        )
        assert in_fs
        driver.find_element(By.ID, "fullscreen").click()
        time.sleep(0.3)
        x_after_fs = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
        assert abs(x_after_fs[0] - x_before_fs[0]) < 1e-6

        # Global Topbar Globe+Flag Language dropdown EN / TR bidirectional switch check across all tabs, Help manual & Evidence model
        driver.find_element(By.ID, "langMenuBtn").click()
        time.sleep(0.1)
        driver.find_element(By.ID, "appLangEnBtn").click()
        time.sleep(0.3)
        en_checks = driver.execute_script("""
            const p = document.getElementById('plot');
            const ev = window.__WF_TEST_HOOKS__.getEvidenceModel('full');
            return {
                lang: document.documentElement.lang,
                tab1: document.getElementById('tabBtnReview').textContent,
                resetBtn: document.getElementById('reset').textContent,
                strip: document.getElementById('compactChannelStrip').textContent,
                y2Title: (typeof p.layout.yaxis2.title === 'string' ? p.layout.yaxis2.title : p.layout.yaxis2.title?.text) || p._fullLayout?.yaxis2?.title?.text || '',
                evRole0: ev.channels[0].roleLabel,
                evRole1: ev.channels[1].roleLabel,
                lowerBtnText: document.getElementById('lowerModeToggleBtn').textContent,
                signalBtnText: document.getElementById('signalModeToggleBtn').textContent
            };
        """)
        assert en_checks["lang"] == "en" and "Review" in en_checks["tab1"] and "Full Span" in en_checks["resetBtn"], f"Topbar EN switch failed: {en_checks}"
        assert "DC / Noise Monitor" in en_checks["strip"] and "Position / Motion Output" in en_checks["strip"] and "Baseline" in en_checks["strip"], f"Summary strip EN role failed: {en_checks}"
        assert "Local variation" in en_checks["y2Title"], f"Lower plot axis EN failed: {en_checks}"
        assert en_checks["evRole0"] == "DC / Noise Monitor" and en_checks["evRole1"] == "Position / Motion Output"
        assert "Lower Plot:" in en_checks["lowerBtnText"] and "Mode:" in en_checks["signalBtnText"] and "Analog" in en_checks["signalBtnText"], f"EN signal/lower button labels failed: {en_checks}"

        driver.find_element(By.ID, "openHelpBtn").click()
        time.sleep(0.15)
        assert "User Manual" in driver.find_element(By.ID, "helpModalTitle").text, "Help manual must auto-sync to EN"
        driver.find_element(By.ID, "closeHelpTopBtn").click()
        time.sleep(0.1)

        driver.find_element(By.ID, "exportMenuBtn").click()
        time.sleep(0.1)
        driver.find_element(By.ID, "openReportFromMenuBtn").click()
        time.sleep(0.15)
        assert "Report Builder" in driver.find_element(By.ID, "reportModalTitle").text, "Report modal must auto-sync to EN"
        driver.find_element(By.ID, "reportCloseBtn").click()
        time.sleep(0.1)

        driver.find_element(By.ID, "langMenuBtn").click()
        time.sleep(0.1)
        driver.find_element(By.ID, "appLangTrBtn").click()
        time.sleep(0.3)
        assert driver.execute_script("return document.documentElement.lang;") == "tr"
        assert "İnceleme" in driver.find_element(By.ID, "tabBtnReview").text

        # Adaptive Dark/Light Header Theme + Subtle Alpha Logo Contour verification (TASK-0015)
        driver.find_element(By.ID, "openSettingsBtn").click()
        time.sleep(0.15)
        assert "Koyu Tema" in driver.find_element(By.ID, "brandThemeModeBadge").text
        # Select Pure White light header swatch -> verify dark text, Açık Tema badge, dark logo outline, and light PDF header
        driver.find_element(By.CSS_SELECTOR, "#brandColorSwatches .color-swatch[data-color='#ffffff']").click()
        time.sleep(0.15)
        light_theme = driver.execute_script("""
            const rs = getComputedStyle(document.documentElement);
            return {
                mode: document.documentElement.dataset.headerTheme,
                badge: document.getElementById('brandThemeModeBadge').textContent,
                headerText: rs.getPropertyValue('--header-text').trim(),
                logoOutline: rs.getPropertyValue('--header-logo-outline').trim()
            };
        """)
        assert light_theme["mode"] == "light" and "Açık Tema" in light_theme["badge"], f"Light header theme failed: {light_theme}"
        assert light_theme["headerText"] == "#0f172a" and "15, 23, 42" in light_theme["logoOutline"], f"Light theme contrast/outline failed: {light_theme}"

        # Switch back to Navy dark swatch -> verify light text, Koyu Tema badge, and light logo outline
        driver.find_element(By.CSS_SELECTOR, "#brandColorSwatches .color-swatch[data-color='#1e3a8a']").click()
        time.sleep(0.15)
        dark_theme = driver.execute_script("""
            const rs = getComputedStyle(document.documentElement);
            return {
                mode: document.documentElement.dataset.headerTheme,
                badge: document.getElementById('brandThemeModeBadge').textContent,
                headerText: rs.getPropertyValue('--header-text').trim(),
                logoOutline: rs.getPropertyValue('--header-logo-outline').trim()
            };
        """)
        assert dark_theme["mode"] == "dark" and "Koyu Tema" in dark_theme["badge"], f"Dark header theme failed: {dark_theme}"
        assert dark_theme["headerText"] == "#f8fafc" and "255, 255, 255" in dark_theme["logoOutline"], f"Dark theme contrast/outline failed: {dark_theme}"

        # Verify Square Wave / Pulse Encoder option exists in role selectors AND CH1/CH2 remain independent (TASK-0018)
        role_opts = driver.execute_script("return Array.from(document.getElementById('roleCh1').options).map(o => o.value);")
        assert "pulse" in role_opts, f"Expected 'pulse' role option in #roleCh1: {role_opts}"
        Select(driver.find_element(By.ID, "roleCh1")).select_by_value("pulse")
        assert driver.find_element(By.ID, "roleCh2").get_attribute("value") == "auto", "Selecting pulse on CH1 must NOT forcibly override CH2"
        Select(driver.find_element(By.ID, "roleCh2")).select_by_value("noise")
        assert driver.find_element(By.ID, "roleCh1").get_attribute("value") == "pulse", "Selecting noise on CH2 must keep CH1 independent"
        Select(driver.find_element(By.ID, "roleCh1")).select_by_value("auto")
        Select(driver.find_element(By.ID, "roleCh2")).select_by_value("auto")
        driver.find_element(By.ID, "brandResetColorBtn").click()
        driver.find_element(By.ID, "settingsCancelBtn").click()
        time.sleep(0.15)

        # Verify Analog mode subbar placement: #signalModeToggleBtn immediately left of #lowerModeToggleBtn ('Alt Grafik:', NOT 'Tanım:') (TASK-0017)
        analog_subbar = driver.execute_script("""
            const sig = document.getElementById('signalModeToggleBtn');
            const low = document.getElementById('lowerModeToggleBtn');
            const sr = sig.getBoundingClientRect();
            const lr = low.getBoundingClientRect();
            return {
                sigText: sig.textContent.trim(),
                lowText: low.textContent.trim(),
                sigPulse: sig.classList.contains('is-pulse-active'),
                lowDisabled: low.disabled,
                lowLocked: low.classList.contains('is-locked'),
                leftOfLower: sr.right <= lr.left + 12 && Math.abs(sr.top - lr.top) <= 4
            };
        """)
        assert "Mod:" in analog_subbar["sigText"] and "Analog" in analog_subbar["sigText"] and not analog_subbar["sigPulse"], f"Analog signal mode button check failed: {analog_subbar}"
        assert "Alt Grafik:" in analog_subbar["lowText"] and "Tanım:" not in analog_subbar["lowText"], f"Lower plot label must be 'Alt Grafik:' (never 'Tanım:'): {analog_subbar}"
        assert not analog_subbar["lowDisabled"] and not analog_subbar["lowLocked"] and analog_subbar["leftOfLower"], f"Analog subbar layout/state failed: {analog_subbar}"

        # Load synthetic 24V Pulse Encoder sample and verify auto-mode switch, locked single lower plot, horizontal X wheel/strip drag, AND unlocked Y controls (TASK-0013 + TASK-0017)
        pulse_sample = ROOT / "samples" / "12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec"
        if pulse_sample.exists():
            driver.find_element(By.ID, "file").send_keys(str(pulse_sample))
            time.sleep(0.65)
            pulse_ui = driver.execute_script("""
                const p = document.getElementById('plot');
                const sig = document.getElementById('signalModeToggleBtn');
                const low = document.getElementById('lowerModeToggleBtn');
                const strip = document.getElementById('compactChannelStrip').textContent;
                const badge = document.getElementById('clueCountBadge').textContent;
                const hint = document.getElementById('mouseHint').textContent;
                const annTexts = (p.layout.annotations || []).map(a => a.text || '').join(' | ');
                return {
                    strip, badge, hint, annTexts,
                    sigCur: document.getElementById('signalModeCurVal').textContent,
                    sigPulse: sig.classList.contains('is-pulse-active'),
                    lowCur: document.getElementById('lowerModeCurVal').textContent,
                    lowDisabled: low.disabled,
                    lowLocked: low.classList.contains('is-locked'),
                    yFixed: Boolean(p.layout.yaxis.fixedrange)
                };
            """)
            assert "Kare Dalga / Enkoder" in pulse_ui["strip"] and "darbe" in pulse_ui["strip"] and "Duty" in pulse_ui["strip"], f"Pulse compact strip failed: {pulse_ui}"
            assert "6" in pulse_ui["badge"], f"Expected 6 findings badge for 24V Pulse sample: {pulse_ui}"
            assert pulse_ui["sigCur"] == "Enkoder" and pulse_ui["sigPulse"], f"Pulse file must auto-switch Mod to Enkoder: {pulse_ui}"
            assert pulse_ui["lowDisabled"] and pulse_ui["lowLocked"] and "Plato" in pulse_ui["lowCur"], f"Encoder mode must lock Alt Grafik to single Plato (mV): {pulse_ui}"
            assert "Mantık Platosu" in pulse_ui["annTexts"], f"Encoder lower subplot caption must show Logic Plateau Ripple: {pulse_ui}"
            assert "Yatay (X) Zum" in pulse_ui["hint"] and "Sol: Yatay Şerit" in pulse_ui["hint"], f"Encoder mouse hint must explain X-zoom & strip drag: {pulse_ui}"

            # 1) Plain Wheel in Encoder mode -> zooms X ONLY (Y stays fixed)
            p_center = driver.execute_script("""
                const p = document.getElementById('plot');
                const fl = p._fullLayout;
                const rect = p.getBoundingClientRect();
                return {
                    x: rect.left + fl.xaxis._offset + fl.xaxis._length * 0.5,
                    y: rect.top + fl.yaxis._offset + fl.yaxis._length * 0.5
                };
            """)
            xr0 = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
            yr0 = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            driver.execute_script("""
                document.getElementById('plot').dispatchEvent(new WheelEvent('wheel', {
                    deltaY: -120, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true
                }));
            """, p_center["x"], p_center["y"])
            time.sleep(0.25)
            xr1 = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
            yr1 = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert (xr1[1] - xr1[0]) < (xr0[1] - xr0[0]) * 0.9, f"Encoder plain Wheel must zoom X in: {xr0} -> {xr1}"
            assert abs(yr1[0] - yr0[0]) < 1e-6 and abs(yr1[1] - yr0[1]) < 1e-6, f"Encoder plain Wheel must NOT change Y range: {yr0} -> {yr1}"

            # 2) Left-drag in Encoder mode -> full-height horizontal time-strip zooms X ONLY (Y stays untouched!)
            p_drag = driver.execute_script("""
                const el = document.querySelector('#plot .nsewdrag.drag');
                const r = el.getBoundingClientRect();
                return { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) };
            """)
            mouse_enc = PointerInput(interaction.POINTER_MOUSE, "mouse")
            act_strip = ActionBuilder(driver, mouse=mouse_enc)
            act_strip.pointer_action.move_to_location(p_drag["x"] - 80, p_drag["y"] - 40)
            act_strip.pointer_action.pointer_down(button=0)
            act_strip.pointer_action.move_by(160, 80)
            act_strip.pointer_action.pause(0.05)
            act_strip.pointer_action.pointer_up(button=0)
            act_strip.perform()
            time.sleep(0.3)
            xr2 = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
            yr2 = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert (xr2[1] - xr2[0]) < (xr1[1] - xr1[0]) * 0.75, f"Encoder left-drag strip must zoom X in: {xr1} -> {xr2}"
            assert abs(yr2[0] - yr1[0]) < 1e-6 and abs(yr2[1] - yr1[1]) < 1e-6, f"Encoder left-drag horizontal strip must NOT alter Y range: {yr1} -> {yr2}"

            # 3) Graphs are NOT locked: Ctrl+Wheel, V/div (5 V/div & 10 V/div), Auto Y, and Middle-drag Pan MUST still modify Y freely!
            driver.execute_script("""
                document.getElementById('plot').dispatchEvent(new WheelEvent('wheel', {
                    deltaY: -120, ctrlKey: true, clientX: arguments[0], clientY: arguments[1], bubbles: true, cancelable: true
                }));
            """, p_center["x"], p_center["y"])
            time.sleep(0.25)
            yr3 = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert (yr3[1] - yr3[0]) < (yr2[1] - yr2[0]) * 0.9, f"Ctrl+Wheel in Encoder mode must still zoom Y freely: {yr2} -> {yr3}"

            Select(driver.find_element(By.ID, "viewDiv")).select_by_value("5")
            time.sleep(0.25)
            yr_5v = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert abs((yr_5v[1] - yr_5v[0]) - 50.0) < 0.2, f"5 V/div (10 div = 50 V) must work freely in Encoder mode: {yr_5v}"

            driver.find_element(By.ID, "autoY").click()
            time.sleep(0.25)
            yr_auto = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert (yr_auto[1] - yr_auto[0]) < 40.0, f"Auto Y must still re-fit 24V rails freely in Encoder mode: {yr_auto}"

            # Middle-drag Pan in Encoder mode must still pan BOTH X and Y freely
            xr_pre_mp = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
            yr_pre_mp = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            mouse_emp = PointerInput(interaction.POINTER_MOUSE, "mouse")
            act_emp = ActionBuilder(driver, mouse=mouse_emp)
            act_emp.pointer_action.move_to_location(p_drag["x"], p_drag["y"])
            act_emp.pointer_action.pointer_down(button=1)
            act_emp.pointer_action.move_by(70, -45)
            act_emp.pointer_action.pause(0.05)
            act_emp.pointer_action.pointer_up(button=1)
            act_emp.perform()
            time.sleep(0.2)
            xr_post_mp = driver.execute_script("return document.getElementById('plot').layout.xaxis.range.slice();")
            yr_post_mp = driver.execute_script("return document.getElementById('plot').layout.yaxis.range.slice();")
            assert abs(xr_post_mp[0] - xr_pre_mp[0]) > 1e-4 and abs(yr_post_mp[0] - yr_pre_mp[0]) > 0.2, f"Middle-drag Pan must move X & Y freely in Encoder mode: X {xr_pre_mp}->{xr_post_mp}, Y {yr_pre_mp}->{yr_post_mp}"

            # 4) A/B cursor pulse counting in Encoder mode (TASK-0018)
            driver.find_element(By.ID, "reset").click()
            time.sleep(0.25)
            driver.find_element(By.ID, "cursorABtn").click()
            mouse_pcur = PointerInput(interaction.POINTER_MOUSE, "mouse")
            act_pa = ActionBuilder(driver, mouse=mouse_pcur)
            act_pa.pointer_action.move_to_location(p_drag["x"] - 180, p_drag["y"] - 40)
            act_pa.pointer_action.click()
            act_pa.perform()
            time.sleep(0.15)
            driver.find_element(By.ID, "cursorBBtn").click()
            act_pb = ActionBuilder(driver, mouse=mouse_pcur)
            act_pb.pointer_action.move_to_location(p_drag["x"] + 180, p_drag["y"] - 40)
            act_pb.pointer_action.click()
            act_pb.perform()
            time.sleep(0.2)
            pulse_cur_txt = driver.find_element(By.ID, "cursorReadout").text
            assert "Darbe: CH1" in pulse_cur_txt and "/ CH2" in pulse_cur_txt, f"Encoder A/B cursors must display observed pulse counts: {pulse_cur_txt}"
            driver.find_element(By.ID, "cursorClearBtn").click()
            time.sleep(0.1)

            # 5) Tab 3 long-filename overflow protection (12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec must stay cleanly inside Card 1!)
            driver.find_element(By.ID, "tabBtnInfo").click()
            time.sleep(0.2)
            card_overflow = driver.execute_script("""
                const card = document.querySelector('#meta .metric');
                const st = card.querySelector('strong');
                const cr = card.getBoundingClientRect();
                const sr = st.getBoundingClientRect();
                return {
                    cardScrollW: card.scrollWidth,
                    cardClientW: card.clientWidth,
                    strongRight: sr.right,
                    cardRight: cr.right,
                    titleAttr: st.getAttribute('title') || ''
                };
            """)
            assert card_overflow["cardScrollW"] <= card_overflow["cardClientW"] + 2 and card_overflow["strongRight"] <= card_overflow["cardRight"] + 2, f"Tab 3 long filename overflowed metric card: {card_overflow}"
            assert "12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec" in card_overflow["titleAttr"], f"Tab 3 metric card should expose full filename tooltip: {card_overflow}"
            driver.find_element(By.ID, "tabBtnReview").click()
            time.sleep(0.2)

            # 6) Manual toggle Mod: Enkoder -> Analog unlocks Alt Grafik & restores Analog mode; toggling back restores Enkoder cleanly
            driver.find_element(By.ID, "signalModeToggleBtn").click()
            time.sleep(0.35)
            toggled_analog = driver.execute_script("""
                return {
                    sigCur: document.getElementById('signalModeCurVal').textContent,
                    sigPulse: document.getElementById('signalModeToggleBtn').classList.contains('is-pulse-active'),
                    lowDisabled: document.getElementById('lowerModeToggleBtn').disabled,
                    lowCur: document.getElementById('lowerModeCurVal').textContent
                };
            """)
            assert toggled_analog["sigCur"] == "Analog" and not toggled_analog["sigPulse"] and not toggled_analog["lowDisabled"], f"Manual switch to Analog failed: {toggled_analog}"
            driver.find_element(By.ID, "signalModeToggleBtn").click()
            time.sleep(0.35)
            assert driver.find_element(By.ID, "signalModeCurVal").text == "Enkoder" and driver.find_element(By.ID, "lowerModeToggleBtn").get_attribute("disabled") is not None

            # 7) Option B Separate Reference Categories (Analog Stroke Groups | Square Wave / Encoder) (TASK-0019)
            driver.find_element(By.ID, "openSettingsBtn").click()
            time.sleep(0.2)
            ref_pulse_tab = driver.execute_script("""
                return {
                    pulseActive: document.getElementById('refKindPulseBtn').classList.contains('active'),
                    analogActive: document.getElementById('refKindAnalogBtn').classList.contains('active'),
                    strokeHidden: document.getElementById('refProfileStrokeWrap').style.display === 'none',
                    previewText: document.getElementById('refStrokeGroupPreview').textContent
                };
            """)
            assert ref_pulse_tab["pulseActive"] and not ref_pulse_tab["analogActive"], f"Settings must auto-open Encoder reference tab for pulse recording: {ref_pulse_tab}"
            assert ref_pulse_tab["strokeHidden"] and "Strok gerekmez" in ref_pulse_tab["previewText"], f"Encoder reference tab must hide mandatory stroke input: {ref_pulse_tab}"

            # Save active 24V Encoder recording WITHOUT stroke -> succeeds cleanly into Encoder category
            driver.find_element(By.ID, "refProfileNameInput").clear()
            driver.find_element(By.ID, "refProfileNameInput").send_keys("24V-Enkoder-Ref")
            driver.find_element(By.ID, "createRefProfileBtn").click()
            time.sleep(0.25)
            pulse_ref_saved = driver.execute_script("""
                return {
                    fb: document.getElementById('refProfileFeedback').textContent,
                    fbOk: document.getElementById('refProfileFeedback').classList.contains('is-ok'),
                    pCount: document.getElementById('refKindPulseCount').textContent,
                    aCount: document.getElementById('refKindAnalogCount').textContent,
                    activeBar: document.getElementById('refActiveBar').textContent,
                    panelText: document.getElementById('refAccordionsContainer').textContent
                };
            """)
            assert pulse_ref_saved["fbOk"] and pulse_ref_saved["pCount"] == "1" and "24 V HTL" in pulse_ref_saved["activeBar"], f"Saving Encoder reference failed: {pulse_ref_saved}"
            assert "24V-Enkoder-Ref" in pulse_ref_saved["panelText"] and "Plato P95" in pulse_ref_saved["panelText"], f"Encoder ref row missing summary: {pulse_ref_saved}"

            # Import 5V clean pulse recording directly via #importRefFileInput -> stroke field MUST stay hidden in confirmation card, Group Average appears at 2 records!
            pulse_5v = ROOT / "samples" / "11_PulseEncoder_5V_Clean_AB_Quadrature.rec"
            if pulse_5v.exists():
                driver.find_element(By.ID, "importRefFileInput").send_keys(str(pulse_5v))
                time.sleep(0.35)
                pending_pulse = driver.execute_script("""
                    return {
                        visible: document.getElementById('refPendingImportCard').style.display !== 'none',
                        strokeHidden: document.getElementById('refPendingStrokeWrap').style.display === 'none',
                        preview: document.getElementById('refPendingGroupPreview').textContent
                    };
                """)
                assert pending_pulse["visible"] and pending_pulse["strokeHidden"] and "5 V TTL" in pending_pulse["preview"], f"Encoder pending import card check failed: {pending_pulse}"
                driver.find_element(By.ID, "refPendingNameInput").clear()
                driver.find_element(By.ID, "refPendingNameInput").send_keys("5V-Enkoder-Saglam")
                driver.find_element(By.ID, "confirmPendingRefImportBtn").click()
                time.sleep(0.3)
                after_two = driver.execute_script("""
                    return {
                        pCount: document.getElementById('refKindPulseCount').textContent,
                        panelText: document.getElementById('refAccordionsContainer').textContent
                    };
                """)
                assert after_two["pCount"] == "2" and "Grup Ortalaması" in after_two["panelText"] and "5V-Enkoder-Saglam" in after_two["panelText"], f"Expected 2 pulse refs + Group Average: {after_two}"

            # Switch to Analog tab -> 4 stroke accordions appear and stroke input is visible again, completely isolated from Pulse count
            driver.find_element(By.ID, "refKindAnalogBtn").click()
            time.sleep(0.15)
            analog_ref_tab = driver.execute_script("""
                return {
                    analogActive: document.getElementById('refKindAnalogBtn').classList.contains('active'),
                    strokeVisible: document.getElementById('refProfileStrokeWrap').style.display !== 'none',
                    accordions: document.querySelectorAll('#refAccordionsContainer details.ref-accordion').length
                };
            """)
            assert analog_ref_tab["analogActive"] and analog_ref_tab["strokeVisible"] and analog_ref_tab["accordions"] == 4, f"Analog reference tab check failed: {analog_ref_tab}"
            driver.find_element(By.ID, "settingsCancelBtn").click()
            time.sleep(0.2)

            # Verify purple Layer B Reference Deviation appeared in Tab 2 when 24V faulted recording compares against active 5V-Enkoder-Saglam!
            if pulse_5v.exists():
                driver.find_element(By.ID, "tabBtnFindings").click()
                time.sleep(0.25)
                Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("reference")
                time.sleep(0.15)
                pulse_ref_rows = driver.find_elements(By.CSS_SELECTOR, "#findingsTable tbody tr.finding-row")
                assert len(pulse_ref_rows) >= 1, f"Expected >=1 purple Layer B deviation row for 24V overshoot vs 5V clean ref, got {len(pulse_ref_rows)}"
                Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("all")
                driver.find_element(By.ID, "tabBtnReview").click()
                time.sleep(0.15)

        print("  [PASS] Grouped findings, Tab 2/3, Settings, Adaptive Header Theme, Pulse Encoder Mode/Strip/Unlocked-Y, Global TR<->EN sync, W3C Middle-Pan vs Left-Box, Rapid V/div->2, Fullscreen preserved")

    finally:
        driver.quit()


def run_prod_html_smoke_test():
    assert PROD_HTML_PATH.exists(), f"Missing prod HTML: {PROD_HTML_PATH}"
    prod_text = PROD_HTML_PATH.read_text("utf-8")
    assert "window.__WF_EMBEDDED_FIXTURES__ = {};" in prod_text, "Prod HTML must not embed demo fixtures"
    for forbidden in [
        "SAMPLE_CLEAN.rec", "SAMPLE_NOISY.rec", "SAMPLE_FRAME1.csv",
        "01_100mm_Clean_Reference.rec", "11_PulseEncoder_5V_Clean_AB_Quadrature.rec", "12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec"
    ]:
        assert forbidden not in prod_text, f"Prod HTML leaked forbidden string: {forbidden}"

    opts = Options()
    opts.add_argument("--headless=new")
    opts.add_argument("--window-size=1680,1050")
    opts.add_argument("--disable-gpu")

    driver = webdriver.Edge(options=opts)
    try:
        driver.get(PROD_HTML_PATH.as_uri())
        for _ in range(30):
            ready = driver.execute_script("const p = document.getElementById('plot'); return Boolean(p && p.layout);")
            if ready:
                break
            time.sleep(0.2)
        else:
            raise AssertionError("Prod HTML did not initialize within timeout.")

        assert "Dosya Bekleniyor" in driver.find_element(By.ID, "sourceBadge").text
        # Opening Report Builder with NO loaded recording and clicking Generate PDF MUST surface an explicit alert (never silent no-op)
        driver.find_element(By.ID, "exportMenuBtn").click()
        time.sleep(0.1)
        driver.find_element(By.ID, "openReportFromMenuBtn").click()
        time.sleep(0.15)
        driver.find_element(By.ID, "reportGeneratePdfBtn").click()
        time.sleep(0.15)
        empty_rpt_alert = driver.find_element(By.ID, "reportModalAlert")
        assert empty_rpt_alert.is_displayed() and "kaydı yüklenmedi" in empty_rpt_alert.text, f"Expected explicit empty-recording alert in Report Builder: {empty_rpt_alert.text}"
        driver.find_element(By.ID, "reportCloseBtn").click()
        time.sleep(0.1)
        # Clicking 'Aktif Kaydi Kaydet' with no active recording must surface clear error feedback (never silent no-op)
        driver.find_element(By.ID, "openSettingsBtn").click()
        time.sleep(0.15)
        assert "Aktif kayıt yüklü değil" in driver.find_element(By.ID, "refActiveSessionBar").text
        driver.find_element(By.ID, "refProfileNameInput").send_keys("BosDurumTest")
        driver.find_element(By.ID, "refProfileStrokeInput").send_keys("400")
        driver.find_element(By.ID, "createRefProfileBtn").click()
        time.sleep(0.15)
        fb_empty = driver.find_element(By.ID, "refProfileFeedback")
        assert "is-error" in fb_empty.get_attribute("class") and "Aktif" in fb_empty.text, f"Expected explicit error on empty save: {fb_empty.text}"

        # Importing single .rec via #importRefFileInput must open inline Name + Stroke confirmation card
        driver.find_element(By.ID, "refProfileStrokeInput").clear()
        driver.find_element(By.ID, "importRefFileInput").send_keys(str(FIXTURES_DIR / "SAMPLE_CLEAN.rec"))
        time.sleep(0.35)
        assert driver.find_element(By.ID, "refPendingImportCard").is_displayed(), "Expected inline prompt card for single .rec import"
        pending_name = driver.find_element(By.ID, "refPendingNameInput")
        assert pending_name.get_attribute("value") == "SAMPLE_CLEAN"
        pending_name.clear()
        pending_name.send_keys("TekilRecReferans")
        driver.find_element(By.ID, "refPendingStrokeInput").send_keys("400")
        driver.find_element(By.ID, "confirmPendingRefImportBtn").click()
        time.sleep(0.25)
        fb_rec = driver.find_element(By.ID, "refProfileFeedback")
        assert "is-ok" in fb_rec.get_attribute("class") and "TekilRecReferans" in fb_rec.text, f"Single rec confirm failed: {fb_rec.text}"
        assert "TekilRecReferans" in driver.find_element(By.ID, "refAccordionsContainer").text
        driver.find_element(By.ID, "settingsCancelBtn").click()
        time.sleep(0.15)

        # Upload SAMPLE_NOISY.rec in prod build -> verify Aktif Kaydi Kaydet + Tab 3 tolerance filter
        driver.find_element(By.ID, "file").send_keys(str(FIXTURES_DIR / "SAMPLE_NOISY.rec"))
        time.sleep(0.6)
        assert "Çalışma Dosyası" in driver.find_element(By.ID, "sourceBadge").text
        assert "CH1 · Sabit / Gürültü Kanalı" in driver.find_element(By.ID, "compactChannelStrip").text

        driver.find_element(By.ID, "openSettingsBtn").click()
        time.sleep(0.15)
        assert "SAMPLE_NOISY.rec" in driver.find_element(By.ID, "refActiveSessionBar").text
        # Stroke input must be plain numeric text box with zero spinner/datalist arrows and empty when topbar Strok is empty
        stroke_check = driver.execute_script("""
          const inp = document.getElementById('refProfileStrokeInput');
          return {
            type: inp.getAttribute('type'),
            hasList: inp.hasAttribute('list'),
            val: inp.value
          };
        """)
        assert stroke_check["type"] == "text" and not stroke_check["hasList"] and stroke_check["val"] == "", f"Stroke input check failed: {stroke_check}"
        driver.find_element(By.ID, "refProfileNameInput").clear()
        driver.find_element(By.ID, "refProfileNameInput").send_keys("LIN-100-Saglam")
        driver.find_element(By.ID, "refProfileStrokeInput").send_keys("400,5.2abc")
        assert driver.find_element(By.ID, "refProfileStrokeInput").get_attribute("value") == "4005", "Stroke input must reject commas/dots/letters and keep max 4 digits"
        driver.find_element(By.ID, "refProfileStrokeInput").clear()
        driver.find_element(By.ID, "refProfileStrokeInput").send_keys("400,abc")
        assert driver.find_element(By.ID, "refProfileStrokeInput").get_attribute("value") == "400", "Stroke input must accept integer digits only"
        driver.find_element(By.ID, "createRefProfileBtn").click()
        time.sleep(0.25)
        fb_save = driver.find_element(By.ID, "refProfileFeedback")
        assert "is-ok" in fb_save.get_attribute("class") and "LIN-100-Saglam" in fb_save.text, f"Save failed in prod: {fb_save.text}"
        acc_text = driver.find_element(By.ID, "refAccordionsContainer").text
        assert "LIN-100-Saglam" in acc_text and "2 kayıt" in acc_text, f"Expected 2 records in 301-500 mm group: {acc_text}"
        driver.find_element(By.ID, "settingsCancelBtn").click()
        time.sleep(0.15)

        # Self-reference check: SAMPLE_NOISY compared to its own saved reference must have 0 purple reference findings
        driver.find_element(By.ID, "tabBtnFindings").click()
        time.sleep(0.2)
        Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("reference")
        time.sleep(0.15)
        ref_rows_self = driver.find_elements(By.CSS_SELECTOR, "#candTable tbody tr[data-id]")
        assert len(ref_rows_self) == 0, f"Self-reference must produce 0 reference findings, got {len(ref_rows_self)}"
        Select(driver.find_element(By.ID, "candFilterSource")).select_by_value("all")
        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.2)

        # Tab 3 tolerance filtering + auto-skip clean frames + pagination: 600 mV -> checking onlyNotable jumps straight to Kare 20 (#1541); 700 mV -> 0 flagged frames
        driver.find_element(By.ID, "prodTolCh1Mv").send_keys("600\n")
        time.sleep(0.2)
        driver.find_element(By.ID, "prodTolCh2Mv").send_keys("600\n")
        time.sleep(0.35)
        driver.find_element(By.ID, "tabBtnInfo").click()
        time.sleep(0.25)
        driver.find_element(By.ID, "onlyNotableSamples").click()
        time.sleep(0.2)
        si_title = driver.find_element(By.ID, "sampleInspectorTitle").text
        assert "Kare 20" in si_title, f"Checking onlyNotable must auto-jump clean frames straight to Kare 20 under Tol 600 mV, got: {si_title}"
        si_rows = driver.find_elements(By.CSS_SELECTOR, "#sampleInspectorTable tbody tr.sample-row")
        assert len(si_rows) >= 1 and any("#1541" in r.text for r in si_rows), "Expected #1541 inside filtered notable rows"

        driver.find_element(By.ID, "tabBtnReview").click()
        time.sleep(0.2)
        driver.find_element(By.ID, "prodTolCh1Mv").clear()
        driver.find_element(By.ID, "prodTolCh1Mv").send_keys("700\n")
        time.sleep(0.2)
        driver.find_element(By.ID, "prodTolCh2Mv").clear()
        driver.find_element(By.ID, "prodTolCh2Mv").send_keys("700\n")
        time.sleep(0.35)
        driver.find_element(By.ID, "tabBtnInfo").click()
        time.sleep(0.2)
        assert not driver.find_element(By.ID, "nextFrame").is_enabled(), "Kare ▶ must disable in notable-only mode when 700 mV Tol has 0 findings"
        assert "örnek bulunmadı" in driver.find_element(By.ID, "sampleInspectorTable").text

        driver.find_element(By.ID, "openHelpBtn").click()
        time.sleep(0.15)
        assert driver.execute_script("return document.getElementById('helpModalBackdrop').classList.contains('open');")
        driver.find_element(By.ID, "closeHelpTopBtn").click()
        time.sleep(0.1)
        assert driver.execute_script("return !document.getElementById('helpModalBackdrop').classList.contains('open');")
        print("  [PASS] Fixture-free production HTML (--no-fixtures) purity, empty save error, single .rec prompt, active save, Tab 3 Tol filter & Help verified")
    finally:
        driver.quit()


if __name__ == "__main__":
    print("=== Waveform Analyzer — Browser & UI Smoke Tests ===")
    run_browser_smoke_tests()
    run_prod_html_smoke_test()
    print("\nALL BROWSER UI & INTERACTION SMOKE TESTS PASSED SUCCESSFULLY.")
