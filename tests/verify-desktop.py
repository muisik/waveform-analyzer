"""
Real Windows Desktop WebView2 & Single-File Verification Suite (tests/verify-desktop.py)

Verifies:
  1. Standalone single-file EXE works in an ISOLATED empty temp folder (ZERO adjacent DLLs or HTML!).
  2. Real WinForms + WebView2 EXE window opens, serves ~5 MB embedded HTML via WebResourceRequested
     (without HTTP server or NavigateToString), renders Plotly, executes V/div, exact inverse Wheel zoom,
     3-tab navigation, and Modal Settings.
  3. End-user security hardening: AreDevToolsEnabled=False, AreDefaultContextMenusEnabled=False,
     AreBrowserAcceleratorKeysEnabled=False by default.
  4. Production build without fixtures (`dist/desktop-prod/Waveform_Analyzer.exe`) opens cleanly
     in empty state and opens real files via CLI (`PostWebMessageAsJson`).
  5. Zero HTML/JS injection when opening files with special/unsafe characters in filenames.
  6. Real interactive GUI window check: ZERO TCP listening ports opened by EXE or WebView2 child processes.
  7. Clean shutdown via WM_CLOSE: EXE and all associated WebView2 child processes terminate cleanly.
"""

import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import time
import win32con
import win32gui
import win32process

ROOT = pathlib.Path(__file__).resolve().parent.parent
DESKTOP_EXE = ROOT / "dist" / "desktop" / "Waveform_Analyzer.exe"
DESKTOP_PROD_EXE = ROOT / "dist" / "desktop-prod" / "Waveform_Analyzer.exe"
FIXTURES_DIR = ROOT / "fixtures"


def run_ps(cmd):
    p = subprocess.run(
        ["powershell", "-NoProfile", "-Command", cmd],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=15,
    )
    return p.stdout.strip()


def get_webview2_pids_for_app(parent_pid=None):
    if parent_pid is not None:
        cmd = (
            "$all = Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\"; "
            f"$direct = $all | Where-Object {{ $_.ParentProcessId -eq {int(parent_pid)} }}; "
            "$roots = @($direct | Select-Object -ExpandProperty ProcessId); "
            "$kids = $all | Where-Object { $roots -contains $_.ParentProcessId } | Select-Object -ExpandProperty ProcessId; "
            "@($roots + $kids) | Select-Object -Unique"
        )
        out = run_ps(cmd)
    else:
        out = run_ps(
            "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | "
            "Where-Object { $_.CommandLine -like '*WaveformAnalyzer*WebView2Data*' } | "
            "Select-Object -ExpandProperty ProcessId"
        )
    if not out:
        return []
    return [int(line.strip()) for line in out.splitlines() if line.strip().isdigit()]


def get_listening_tcp_ports_for_pids(pids):
    if not pids:
        return []
    pid_list = ",".join(str(p) for p in pids)
    out = run_ps(
        f"Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | "
        f"Where-Object {{ @({pid_list}) -contains $_.OwningProcess }} | "
        f"Select-Object OwningProcess, LocalAddress, LocalPort | ConvertTo-Json -Compress"
    )
    if not out:
        return []
    parsed = json.loads(out)
    return parsed if isinstance(parsed, list) else [parsed]


def find_windows_for_pid(pid):
    hwnds = []

    def enum_cb(hwnd, _):
        if win32gui.IsWindowVisible(hwnd):
            _, wpid = win32process.GetWindowThreadProcessId(hwnd)
            if wpid == pid and "Waveform Analyzer" in win32gui.GetWindowText(hwnd):
                hwnds.append(hwnd)
        return True

    win32gui.EnumWindows(enum_cb, None)
    return hwnds


def test_real_exe_verify_ui(exe_path, file_arg=None):
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tf:
        out_path = tf.name
    try:
        os.unlink(out_path)
    except OSError:
        pass

    args = [str(exe_path)]
    if file_arg:
        args.append(str(file_arg))
    args.append(f"--verify-ui-out={out_path}")

    proc = subprocess.run(args, timeout=35)
    assert proc.returncode == 0, f"Desktop verification exited with code {proc.returncode}"
    assert os.path.exists(out_path), f"Verification JSON output missing: {out_path}"

    with open(out_path, "r", encoding="utf-8-sig") as f:
        data = json.load(f)
    os.unlink(out_path)
    return data


def main():
    print("=== Waveform Analyzer — Real Windows WebView2 & Single-File Verification ===")

    # Ensure no adjacent DLLs remain in dist/desktop or dist/desktop-prod
    for folder in [DESKTOP_EXE.parent, DESKTOP_PROD_EXE.parent]:
        for dll in ["Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"]:
            assert not (folder / dll).exists(), f"Unexpected loose DLL beside single-file EXE: {folder / dll}"

    time.sleep(0.5)

    # 1. Copy ONLY the standalone EXE to an isolated empty temp directory (no DLLs, no HTML) and run full UI & hardening test!
    iso_dir = tempfile.mkdtemp(prefix="wf_singlefile_iso_")
    try:
        iso_exe = pathlib.Path(iso_dir) / "Waveform_Analyzer.exe"
        shutil.copyfile(DESKTOP_EXE, iso_exe)

        st = subprocess.run([str(iso_exe), "--self-test"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=10)
        assert st.returncode == 0 and "SELF_TEST_OK:bytes=" in st.stdout
        rt = subprocess.run([str(iso_exe), "--check-runtime"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=10)
        assert rt.returncode == 0 and "WEBVIEW2_RUNTIME_OK:version=" in rt.stdout

        res_full = test_real_exe_verify_ui(iso_exe, FIXTURES_DIR / "SAMPLE_CLEAN.rec")
        assert res_full["ok"] is True, f"Single-file UI check failed: {res_full}"
        assert res_full["url"] == "https://app.waveform.local/index.html"
        assert res_full["plotlyType"] == "object"
        assert res_full["srcBadge"] == "Çalışma Dosyası"
        assert "Sabit / Gürültü Kanalı" in res_full["stripInitial"] and "Konum / Hareket Çıkışı" in res_full["stripInitial"]
        assert res_full["tabReviewActive"] is True
        assert res_full["findingsTabActive"] is True and res_full["findingRows"] >= 1
        # 0. Ensure dist/ root has no legacy TcpListener EXE or PDB artifacts
        dist_root_exes = [p.name for p in (ROOT / "dist").iterdir() if p.is_file() and p.suffix.lower() in (".exe", ".pdb")]
        assert len(dist_root_exes) == 0, f"Stale EXE/PDB left in dist/ root: {dist_root_exes}"

        assert res_full["modalClosedInitially"] is True and res_full["modalOpened"] is True
        assert res_full["strokeMapBandsCount"] >= 1, "Horizontal stroke map bands missing in WebView2"
        assert res_full["provisionalTitleOk"] is True, "Provisional observed-span title guard missing in WebView2"
        assert res_full["metricParityOk"] is True, "Main Screen / Evidence / Report CH1 metric parity failed in WebView2"
        assert res_full["evidencePngOk"] is True, "Offline high-DPI PNG generation failed in WebView2"
        assert res_full["reportPdfOk"] is True, "Offline PDF report generation failed in WebView2"
        assert res_full.get("vectorPrintPdfOk") is True, f"WebView2 CoreWebView2.PrintToPdfAsync selectable vector PDF check failed: {res_full}"
        assert res_full["exportPreservedZoomOk"] is True, "PNG/PDF export altered zoom viewport in WebView2"
        assert res_full["helpOpened"] is True, "Integrated Help modal did not open in WebView2"
        assert res_full["helpEnOk"] is True, "Help modal TR/EN language switch failed in WebView2"
        assert res_full["helpHasHantekPending"] is True, "Hantek DSO4072C pending verification state missing in WebView2 Help modal"
        assert res_full["globalLangSyncOk"] is True, "Global TR->EN switch did not sync UI/Evidence/Help in WebView2"
        assert res_full["globalLangRestoredOk"] is True, "Global EN->TR restore failed in WebView2"
        assert res_full["middlePanOnlyOk"] is True, "Middle-mouse drag must pan ONLY without Plotly zoombox in WebView2"
        assert res_full["rapidVdivFinalOk"] is True, f"Rapid V/div switches -> 2 V/div failed in WebView2: {res_full.get('rapidVdivRange')}"
        assert res_full["wheelInverseOk"] is True, "Exact inverse wheel zoom failed inside real WebView2"
        assert res_full["yRangeAfterDiv"] is not None and abs((res_full["yRangeAfterDiv"][1] - res_full["yRangeAfterDiv"][0]) - 5.0) < 0.05, f"Expected 10-div * 0.5V = 5V span, got {res_full['yRangeAfterDiv']}"
        assert res_full["cardOpen"] is True and res_full["cardHasDeviation"] is True
        assert res_full["devToolsEnabled"] is False, "DevTools must be disabled by default for end users"
        assert res_full["defaultContextMenusEnabled"] is False, "Default context menus must be disabled by default"
        assert res_full["browserAcceleratorKeysEnabled"] is False, "Browser accelerator keys (view-source) must be disabled by default"
        assert res_full["errText"] == ""
        print(f"  [PASS] Isolated single-file EXE (no DLLs beside EXE) verified: WebView2 UI, PrintToPdfAsync ({res_full.get('vectorPrintPdfBytes')} B), Wheel, 3 tabs, Help TR/EN, DevTools=False")
    finally:
        shutil.rmtree(iso_dir, ignore_errors=True)

    # 2. Verify production single-file build WITHOUT fixtures (--no-fixtures) empty state & CLI load
    res_prod_empty = test_real_exe_verify_ui(DESKTOP_PROD_EXE, None)
    assert res_prod_empty["url"] == "https://app.waveform.local/index.html"
    assert res_prod_empty["srcBadge"] == "Dosya Bekleniyor"
    assert res_prod_empty["traceCount"] == 0
    assert res_prod_empty["errText"] == ""

    res_prod_file = test_real_exe_verify_ui(DESKTOP_PROD_EXE, FIXTURES_DIR / "SAMPLE_NOISY.rec")
    assert res_prod_file["ok"] is True
    assert res_prod_file["srcBadge"] == "Çalışma Dosyası"
    assert res_prod_file["findingRows"] >= 5
    print("  [PASS] Fixture-free production single-file EXE empty state & CLI file opening verified")

    # 3. Verify injection-safe filename handling
    tmp_dir = tempfile.mkdtemp(prefix="wf_xss_test_")
    try:
        evil_name = "test_evil_';alert(1);`${1+1}`.csv"
        evil_path = pathlib.Path(tmp_dir) / evil_name
        shutil.copyfile(FIXTURES_DIR / "SAMPLE_FRAME1.csv", evil_path)
        res_evil = test_real_exe_verify_ui(DESKTOP_EXE, evil_path)
        assert res_evil["ok"] is True, f"Special-character filename failed: {res_evil}"
        assert "1.600" in res_evil["stripInitial"] or "5.48–5.64" in res_evil["stripInitial"]
        assert res_evil["errText"] == ""
        print("  [PASS] Unsafe/special-character filename injection defense verified")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    # 4. Real interactive GUI window check: ZERO TCP listening ports & clean WM_CLOSE shutdown
    proc = subprocess.Popen([str(DESKTOP_EXE), str(FIXTURES_DIR / "SAMPLE_NOISY.rec")])
    try:
        hwnds = []
        wv_pids = []
        for _ in range(30):
            hwnds = find_windows_for_pid(proc.pid)
            wv_pids = get_webview2_pids_for_app(proc.pid)
            if hwnds and wv_pids:
                break
            time.sleep(0.25)

        assert hwnds, "Main WinForms window did not appear"
        assert wv_pids, "WebView2 child processes did not spawn"
        assert "Waveform Analyzer" in win32gui.GetWindowText(hwnds[0])

        time.sleep(1.5)
        all_pids = [proc.pid] + get_webview2_pids_for_app(proc.pid)
        listening = get_listening_tcp_ports_for_pids(all_pids)
        assert len(listening) == 0, f"App opened unexpected TCP listening ports: {listening}"
        print(f"  [PASS] Real interactive GUI window verified ({len(all_pids)} processes checked, 0 TCP listening ports)")

        win32gui.PostMessage(hwnds[0], win32con.WM_CLOSE, 0, 0)
        rc = proc.wait(timeout=10)
        assert rc == 0, f"Window close exited with code {rc}"

        for _ in range(25):
            if not get_webview2_pids_for_app(proc.pid):
                break
            time.sleep(0.2)
        remaining = get_webview2_pids_for_app(proc.pid)
        assert len(remaining) == 0, f"WebView2 child processes remained after exit: {remaining}"
        print("  [PASS] Clean WM_CLOSE shutdown verified (0 lingering EXE/WebView2 child processes)")
    finally:
        if proc.poll() is None:
            proc.kill()

    print("\nALL REAL DESKTOP WEBVIEW2 & SINGLE-FILE VERIFICATIONS PASSED SUCCESSFULLY.")


if __name__ == "__main__":
    main()
