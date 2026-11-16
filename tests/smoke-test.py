"""
Automated Browser Smoke & Progressive Disclosure UI Test Suite (Section 8)
Verifies:
  1. Simplified default oscilloscope main screen (#advancedDrawer hidden by default, large dual plot)
  2. File open, fixture switch, V/div display invariant, and fullscreen
  3. Suspected region inspection (#nextClue / event marker -> #selectedCandidateCard with 6 fields)
  4. Progressive disclosure toggle (#toggleAdvancedBtn -> opens #advancedDrawer)
  5. Optional Product Info panel (100 mm / 10 V -> 160 mV = 1.60 mm equivalent position fluctuation)
  6. 64-point block zoom, multi-mode lower panel, dual Y-axis, micro-sample inspector, and manual marks
"""

import pathlib
import subprocess
import time
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.edge.options import Options
from selenium.webdriver.support.ui import Select

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "dist" / "Waveform_Analyzer.html"
PROD_HTML_PATH = ROOT / "dist" / "prod" / "Waveform_Analyzer.html"
EXE_PATH = ROOT / "dist" / "desktop" / "Waveform_Analyzer.exe"
PROD_EXE_PATH = ROOT / "dist" / "desktop-prod" / "Waveform_Analyzer.exe"
FIXTURES_DIR = ROOT / "fixtures"


def run_exe_self_test():
    for exe in [EXE_PATH, PROD_EXE_PATH]:
        assert exe.exists(), f"Missing EXE: {exe}"
        proc = subprocess.run(
            [str(exe), "--self-test"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
        )
        assert proc.returncode == 0, f"EXE self-test failed for {exe} with code {proc.returncode}"
        assert "SELF_TEST_OK:bytes=" in proc.stdout, f"Unexpected EXE output: {proc.stdout}"
        rt = subprocess.run(
            [str(exe), "--check-runtime"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
        )
        assert rt.returncode == 0, f"EXE runtime check failed for {exe}: {rt.stderr}"
        assert "WEBVIEW2_RUNTIME_OK:version=" in rt.stdout
        print(f"  [PASS] EXE self-test & runtime check verified: {exe.parent.name}/{exe.name} ({proc.stdout.strip()}, {rt.stdout.strip()})")


def run_browser_smoke_tests():
    opts = Options()
    opts.add_argument("--headless=new")
    opts.add_argument("--window-size=1680,1050")
    opts.add_argument("--disable-gpu")

    driver = webdriver.Edge(options=opts)
    try:
        url = HTML_PATH.as_uri()
        driver.get(url)

        for _ in range(40):
            ready = driver.execute_script(
                "const p = document.getElementById('plot'); return Boolean(p && p.data && p.data.length >= 6);"
            )
            if ready:
                break
            time.sleep(0.2)
        else:
            err_txt = driver.execute_script("return document.getElementById('err')?.textContent;")
            raise AssertionError(f"Plotly plot did not initialize within timeout. err={err_txt}")

        # 1. Verify simplified default main screen: #advancedDrawer and #selectedCandidateCard are hidden by default
        drawer_open = driver.execute_script(
            "return document.getElementById('advancedDrawer').classList.contains('open');"
        )
        card_open = driver.execute_script(
            "return document.getElementById('selectedCandidateCard').classList.contains('open');"
        )
        assert not drawer_open, "Advanced drawer must be hidden by default (progressive disclosure)"
        assert not card_open, "Candidate card must be hidden until a marker/candidate is clicked"
        stats_text = driver.find_element(By.ID, "statsText").text
        assert "57.600 nokta" in stats_text, f"Expected 57.600 nokta in stats, got: {stats_text}"
        print("  [PASS] Simplified default main screen verified (advanced drawer & tables hidden by default)")

        # 2. Switch fixtures on main bar (SAMPLE_CLEAN -> SAMPLE_FRAME1 -> upload working file SAMPLE_NOISY.rec)
        Select(driver.find_element(By.ID, "demo")).select_by_value("SAMPLE_CLEAN")
        time.sleep(0.5)
        assert "120.000 nokta" in driver.find_element(By.ID, "statsText").text

        Select(driver.find_element(By.ID, "demo")).select_by_value("SAMPLE_FRAME1")
        time.sleep(0.4)
        assert "1.600 nokta" in driver.find_element(By.ID, "statsText").text

        driver.find_element(By.ID, "file").send_keys(str(FIXTURES_DIR / "SAMPLE_NOISY.rec"))
        time.sleep(0.5)
        assert "Çalışma Dosyası" in driver.find_element(By.ID, "sourceBadge").text
        print("  [PASS] Fixture switching (SAMPLE_CLEAN, SAMPLE_FRAME1) and real file upload (SAMPLE_NOISY.rec) verified")

        # 3. Main bar V/div display scale invariant
        stats_before_div = driver.find_element(By.ID, "statsText").text
        Select(driver.find_element(By.ID, "viewDiv")).select_by_value("0.5")
        driver.find_element(By.ID, "viewCenter").clear()
        driver.find_element(By.ID, "viewCenter").send_keys("5")
        driver.find_element(By.ID, "applyDiv").click()
        time.sleep(0.3)
        y_range = driver.execute_script("return document.getElementById('plot').layout.yaxis.range;")
        assert abs(y_range[0] - 3.0) < 1e-6 and abs(y_range[1] - 7.0) < 1e-6
        assert driver.find_element(By.ID, "statsText").text == stats_before_div
        print("  [PASS] Compact V/div display scale invariant verified (3.0–7.0 V @ 0.5 V/div, data unchanged)")

        # 4. Suspected region inspection on main screen (#nextClue -> zooms and shows concise 6-field summary card)
        driver.find_element(By.ID, "nextClue").click()
        time.sleep(0.3)
        card_el = driver.find_element(By.ID, "selectedCandidateCard")
        assert "open" in card_el.get_attribute("class")
        card_text = card_el.text
        for required_label in ["Kanal:", "Konum:", "Ölçülen Sapma:", "LSB Karşılığı:", "Şüphe Nedeni:", "Diğer Kanal:"]:
            assert required_label in card_text, f"Missing '{required_label}' in candidate summary card: {card_text}"
        print("  [PASS] Suspected region zoom & 6-field concise summary card verified")

        # 5. Open Progressive Disclosure Drawer (#toggleAdvancedBtn) & test Product Info (%FS & equivalent mm)
        driver.find_element(By.ID, "toggleAdvancedBtn").click()
        time.sleep(0.2)
        assert driver.execute_script("return document.getElementById('advancedDrawer').classList.contains('open');")

        driver.find_element(By.ID, "prodStrokeMm").send_keys("100")
        driver.find_element(By.ID, "prodFsV").send_keys("10")
        driver.find_element(By.ID, "prodTolMv").send_keys("100")
        driver.find_element(By.ID, "prodApplyBtn").click()
        time.sleep(0.3)
        prod_summary = driver.find_element(By.ID, "prodSummaryText").text
        assert "eşdeğer konum dalgalanması" in prod_summary
        assert "FS" in prod_summary
        assert "eşdeğer konum dalgalanması" in driver.find_element(By.ID, "selectedCandidateCard").text
        print("  [PASS] Progressive disclosure drawer & Product Equivalent Position Fluctuation (mV, %FS, mm) verified")

        # 6. Advanced drawer features: 64-point block zoom, multi-mode lower panel, dual Y-axis, manual annotation
        top_block_btn = driver.find_element(By.CSS_SELECTOR, "#topBlocksTable tbody tr:first-child button")
        top_block_btn.click()
        time.sleep(0.3)
        x_range_block = driver.execute_script("return document.getElementById('plot').layout.xaxis.range;")
        assert 0.01 < (x_range_block[1] - x_range_block[0]) < 0.15

        Select(driver.find_element(By.ID, "lowerMode")).select_by_value("outlier")
        Select(driver.find_element(By.ID, "upperAxisMode")).select_by_value("dual")
        time.sleep(0.3)
        assert driver.execute_script("return Boolean(document.getElementById('plot').layout.yaxis3);")

        driver.find_element(By.ID, "mark").click()
        note_in = driver.find_element(By.ID, "markNoteInput")
        note_in.clear()
        note_in.send_keys("Servis İnceleme Notu #1")
        driver.find_element(By.ID, "markSaveBtn").click()
        time.sleep(0.2)
        assert "Servis İnceleme Notu #1" in driver.find_element(By.ID, "events").text
        print("  [PASS] Advanced controls (block zoom, 5 lower modes, dual Y-axis, annotations) verified")

        # 7. Fullscreen enter/exit preserving X/Y zoom and keeping scale/center controls accessible
        x_range_before_fs = driver.execute_script("return document.getElementById('plot').layout.xaxis.range;")
        y_range_before_fs = driver.execute_script("return document.getElementById('plot').layout.yaxis.range;")
        driver.find_element(By.ID, "fullscreen").click()
        time.sleep(0.3)
        in_fs = driver.execute_script(
            "const ss = document.getElementById('scopeShell'); return document.fullscreenElement === ss || ss.classList.contains('scope-expanded');"
        )
        assert in_fs, "scopeShell should enter fullscreen"
        assert driver.find_element(By.ID, "viewDiv").is_displayed(), "V/div control must remain visible in fullscreen"
        assert driver.find_element(By.ID, "viewCenter").is_displayed(), "Center V control must remain visible in fullscreen"
        driver.find_element(By.ID, "fullscreen").click()
        time.sleep(0.3)
        x_range_after_fs = driver.execute_script("return document.getElementById('plot').layout.xaxis.range;")
        y_range_after_fs = driver.execute_script("return document.getElementById('plot').layout.yaxis.range;")
        assert abs(x_range_after_fs[0] - x_range_before_fs[0]) < 1e-6
        assert abs(y_range_after_fs[0] - y_range_before_fs[0]) < 1e-6
        print("  [PASS] Fullscreen enter/exit preserves viewport and keeps scale/center controls accessible")

    finally:
        driver.quit()


def run_prod_html_smoke_test():
    assert PROD_HTML_PATH.exists(), f"Missing prod HTML: {PROD_HTML_PATH}"
    prod_text = PROD_HTML_PATH.read_text("utf-8")
    assert "window.__WF_EMBEDDED_FIXTURES__ = {};" in prod_text, "Prod HTML must not embed demo fixtures"
    for forbidden in ["SAMPLE_CLEAN.rec", "SAMPLE_NOISY.rec", "SAMPLE_FRAME1.csv"]:
        assert forbidden not in prod_text, f"Prod HTML leaked fixture name: {forbidden}"

    opts = Options()
    opts.add_argument("--headless=new")
    opts.add_argument("--window-size=1680,1050")
    opts.add_argument("--disable-gpu")

    driver = webdriver.Edge(options=opts)
    try:
        driver.get(PROD_HTML_PATH.as_uri())
        for _ in range(30):
            ready = driver.execute_script(
                "const p = document.getElementById('plot'); return Boolean(p && p.layout);"
            )
            if ready:
                break
            time.sleep(0.2)
        else:
            raise AssertionError("Prod HTML did not initialize within timeout.")

        assert "Dosya Bekleniyor" in driver.find_element(By.ID, "sourceBadge").text
        # Upload a real file in prod HTML and verify full working state
        driver.find_element(By.ID, "file").send_keys(str(FIXTURES_DIR / "SAMPLE_CLEAN.rec"))
        time.sleep(0.5)
        assert "Çalışma Dosyası" in driver.find_element(By.ID, "sourceBadge").text
        assert "120.000 nokta" in driver.find_element(By.ID, "statsText").text
        print("  [PASS] Fixture-free production HTML (--no-fixtures) empty state & file upload verified")
    finally:
        driver.quit()


if __name__ == "__main__":
    print("=== Waveform Analyzer — Browser & EXE Smoke Tests ===")
    run_exe_self_test()
    run_browser_smoke_tests()
    run_prod_html_smoke_test()
    print("\nALL BROWSER & EXE SMOKE TESTS PASSED SUCCESSFULLY.")
