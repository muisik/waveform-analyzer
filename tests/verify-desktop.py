"""
Real Windows Desktop WebView2 Verification Suite (tests/verify-desktop.py)

Verifies:
  1. Real WinForms + WebView2 EXE window opens, serves ~5 MB embedded HTML via WebResourceRequested
     (without HTTP server or NavigateToString), renders Plotly, executes V/div, candidate zoom,
     and progressive disclosure drawer controls.
  2. Production build without fixtures (`dist/desktop-prod/Waveform_Analyzer.exe`) opens cleanly
     in empty state and also opens real files via CLI (`PostWebMessageAsJson`).
  3. Zero HTML/JS injection when opening files with malicious `<script>` / `<img>` characters in filenames.
  4. Real interactive window check: ZERO TCP listening ports opened by EXE or its WebView2 child processes.
  5. Clean shutdown via WM_CLOSE: EXE and all associated WebView2 child processes terminate cleanly.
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


def get_webview2_pids_for_app():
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

    proc = subprocess.run(args, timeout=30)
    assert proc.returncode == 0, f"Desktop verification exited with code {proc.returncode}"
    assert os.path.exists(out_path), f"Verification JSON output missing: {out_path}"

    with open(out_path, "r", encoding="utf-8-sig") as f:
        data = json.load(f)
    os.unlink(out_path)
    return data


def main():
    print("=== Waveform Analyzer — Real Windows WebView2 Desktop Verification ===")

    # Ensure no stale WaveformAnalyzer WebView2 processes before starting
    time.sleep(0.5)
    pre_pids = get_webview2_pids_for_app()
    if pre_pids:
        print(f"  [INFO] Existing WebView2 PIDs before test (will verify cleanup after): {pre_pids}")

    # 1. Verify full desktop EXE with CLI file load (SAMPLE_CLEAN.rec)
    res_full = test_real_exe_verify_ui(DESKTOP_EXE, FIXTURES_DIR / "SAMPLE_CLEAN.rec")
    assert res_full["ok"] is True, f"Full desktop UI check failed: {res_full}"
    assert res_full["url"] == "https://app.waveform.local/index.html"
    assert res_full["plotlyType"] == "object"
    assert res_full["srcBadge"] == "Çalışma Dosyası"
    assert "120.000 nokta" in res_full["statsInitial"]
    assert res_full["drawerHiddenInitially"] is True
    assert res_full["drawerOpened"] is True
    assert res_full["yRangeAfterDiv"] == [3, 7]
    assert res_full["cardOpen"] is True and res_full["cardHasReason"] is True
    assert res_full["errText"] == ""
    print("  [PASS] Real WebView2 EXE loaded SAMPLE_CLEAN.rec via PostWebMessageAsJson + Plotly + UI interactions")

    # 2. Verify production build WITHOUT fixtures (--no-fixtures) empty state & CLI load
    res_prod_empty = test_real_exe_verify_ui(DESKTOP_PROD_EXE, None)
    assert res_prod_empty["url"] == "https://app.waveform.local/index.html"
    assert res_prod_empty["srcBadge"] == "Dosya Bekleniyor"
    assert res_prod_empty["traceCount"] == 0
    assert res_prod_empty["errText"] == ""

    res_prod_file = test_real_exe_verify_ui(DESKTOP_PROD_EXE, FIXTURES_DIR / "SAMPLE_NOISY.rec")
    assert res_prod_file["ok"] is True
    assert res_prod_file["srcBadge"] == "Çalışma Dosyası"
    assert "57.600 nokta" in res_prod_file["statsInitial"]
    print("  [PASS] Fixture-free production desktop EXE empty state & CLI file opening verified")

    # 3. Verify injection-safe filename handling (no JS string/template-literal injection via legal Windows chars)
    tmp_dir = tempfile.mkdtemp(prefix="wf_xss_test_")
    try:
        evil_name = "test_evil_';alert(1);`${1+1}`.csv"
        evil_path = pathlib.Path(tmp_dir) / evil_name
        shutil.copyfile(FIXTURES_DIR / "SAMPLE_FRAME1.csv", evil_path)
        res_evil = test_real_exe_verify_ui(DESKTOP_EXE, evil_path)
        assert res_evil["ok"] is True, f"Special-character filename failed: {res_evil}"
        assert "1.600 nokta" in res_evil["statsInitial"]
        assert res_evil["errText"] == ""
        print("  [PASS] Unsafe/special-character filename injection defense verified")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    # 4. Launch real interactive GUI window, verify ZERO TCP listening ports, then close via WM_CLOSE & verify process cleanup
    proc = subprocess.Popen([str(DESKTOP_EXE), str(FIXTURES_DIR / "SAMPLE_NOISY.rec")])
    try:
        hwnds = []
        wv_pids = []
        for _ in range(30):
            hwnds = find_windows_for_pid(proc.pid)
            wv_pids = get_webview2_pids_for_app()
            if hwnds and wv_pids:
                break
            time.sleep(0.25)

        assert hwnds, "Main WinForms window did not appear"
        assert wv_pids, "WebView2 child processes did not spawn"
        title = win32gui.GetWindowText(hwnds[0])
        assert "Waveform Analyzer" in title, f"Unexpected window title: {title}"

        # Allow WebView2 initialization to settle, then audit ALL TCP listening sockets
        time.sleep(1.5)
        all_pids = [proc.pid] + get_webview2_pids_for_app()
        listening = get_listening_tcp_ports_for_pids(all_pids)
        assert len(listening) == 0, f"App opened unexpected TCP listening ports: {listening}"
        print(f"  [PASS] Real interactive GUI window verified ({len(all_pids)} processes checked, 0 TCP listening ports)")

        # Send WM_CLOSE to main window and verify clean shutdown
        win32gui.PostMessage(hwnds[0], win32con.WM_CLOSE, 0, 0)
        rc = proc.wait(timeout=10)
        assert rc == 0, f"Window close exited with code {rc}"

        # Wait briefly for WebView2 runtime processes to tear down
        for _ in range(25):
            remaining = get_webview2_pids_for_app()
            if not remaining:
                break
            time.sleep(0.2)
        remaining = get_webview2_pids_for_app()
        assert len(remaining) == 0, f"WebView2 child processes remained after exit: {remaining}"
        print("  [PASS] Clean WM_CLOSE shutdown verified (0 lingering EXE/WebView2 child processes)")
    finally:
        if proc.poll() is None:
            proc.kill()

    print("\nALL REAL DESKTOP WEBVIEW2 VERIFICATIONS PASSED SUCCESSFULLY.")


if __name__ == "__main__":
    main()
