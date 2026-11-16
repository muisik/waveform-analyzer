using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Waveform Analyzer")]
[assembly: AssemblyDescription("Offline Oscilloscope Waveform & Instability Analyzer (WebView2 Desktop)")]
[assembly: AssemblyCompany("")]
[assembly: AssemblyProduct("Waveform Analyzer")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace WaveformAnalyzer
{
    internal static class Program
    {
        internal const string VirtualOrigin = "https://app.waveform.local";
        internal const string VirtualIndexUrl = "https://app.waveform.local/index.html";

        internal static byte[] LoadEmbeddedHtmlBytes()
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream s = asm.GetManifestResourceStream("app.html.gz"))
            {
                if (s == null)
                    throw new InvalidOperationException("Gömülü uygulama kaynağı (app.html.gz) bulunamadı.");
                using (GZipStream gz = new GZipStream(s, CompressionMode.Decompress))
                using (MemoryStream ms = new MemoryStream())
                {
                    gz.CopyTo(ms);
                    return ms.ToArray();
                }
            }
        }

        internal static string CheckWebView2RuntimeVersion()
        {
            try
            {
                string version = CoreWebView2Environment.GetAvailableBrowserVersionString();
                return string.IsNullOrWhiteSpace(version) ? null : version;
            }
            catch (WebView2RuntimeNotFoundException)
            {
                return null;
            }
            catch (DllNotFoundException)
            {
                throw;
            }
            catch
            {
                return null;
            }
        }

        internal static bool IsSupportedWaveformFile(string filePath)
        {
            if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return false;
            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            return ext == ".rec" || ext == ".csv";
        }

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            try
            {
                string initialFilePath = null;
                string verifyUiOutPath = null;
                bool enableDevTools = false;
                bool simulateMissingRuntime = false;

                for (int i = 0; i < args.Length; i++)
                {
                    string arg = args[i];
                    if (arg == "--self-test")
                    {
                        byte[] probeHtml = LoadEmbeddedHtmlBytes();
                        Console.WriteLine("SELF_TEST_OK:bytes=" + probeHtml.Length);
                        return 0;
                    }
                    else if (arg == "--check-runtime")
                    {
                        string ver = CheckWebView2RuntimeVersion();
                        if (string.IsNullOrEmpty(ver))
                        {
                            Console.Error.WriteLine("WEBVIEW2_RUNTIME_MISSING");
                            return 2;
                        }
                        Console.WriteLine("WEBVIEW2_RUNTIME_OK:version=" + ver);
                        return 0;
                    }
                    else if (arg == "--simulate-missing-runtime")
                    {
                        simulateMissingRuntime = true;
                    }
                    else if (arg == "--devtools")
                    {
                        enableDevTools = true;
                    }
                    else if (arg.StartsWith("--verify-ui-out=", StringComparison.Ordinal))
                    {
                        verifyUiOutPath = arg.Substring("--verify-ui-out=".Length);
                    }
                    else if (!arg.StartsWith("--", StringComparison.Ordinal) && File.Exists(arg))
                    {
                        initialFilePath = Path.GetFullPath(arg);
                    }
                }

                byte[] htmlBytes = LoadEmbeddedHtmlBytes();

                string runtimeVersion = simulateMissingRuntime ? null : CheckWebView2RuntimeVersion();
                if (string.IsNullOrEmpty(runtimeVersion))
                {
                    if (!string.IsNullOrEmpty(verifyUiOutPath))
                    {
                        File.WriteAllText(verifyUiOutPath, "{\"ok\":false,\"error\":\"WEBVIEW2_RUNTIME_MISSING\"}", Encoding.UTF8);
                        return 2;
                    }

                    using (RuntimeMissingDialog dlg = new RuntimeMissingDialog(htmlBytes))
                    {
                        DialogResult res = dlg.ShowDialog();
                        if (res == DialogResult.Retry)
                        {
                            runtimeVersion = CheckWebView2RuntimeVersion();
                        }
                        if (string.IsNullOrEmpty(runtimeVersion))
                        {
                            return 2;
                        }
                    }
                }

                if (!string.IsNullOrEmpty(initialFilePath) && !IsSupportedWaveformFile(initialFilePath))
                {
                    MessageBox.Show(
                        "Desteklenmeyen dosya türü: " + Path.GetFileName(initialFilePath) + "\nYalnızca .REC ve .CSV dosyaları açılabilir.",
                        "Waveform Analyzer",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    initialFilePath = null;
                }

                using (MainForm form = new MainForm(htmlBytes, initialFilePath, enableDevTools, verifyUiOutPath))
                {
                    Application.Run(form);
                }
                return 0;
            }
            catch (DllNotFoundException dllEx)
            {
                MessageBox.Show(
                    "Gerekli yerel WebView2 kütüphanesi (WebView2Loader.dll) bulunamadı.\n" +
                    "Lütfen Waveform_Analyzer.exe ile birlikte gelen DLL dosyalarının aynı klasörde olduğundan emin olun.\n\n" +
                    "Detay: " + dllEx.Message,
                    "Waveform Analyzer — Eksik Bağımlılık",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 3;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Uygulama başlatılırken bir hata oluştu:\n\n" + ex.Message,
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }
    }

    internal sealed class RuntimeMissingDialog : Form
    {
        private readonly byte[] _htmlBytes;

        public RuntimeMissingDialog(byte[] htmlBytes)
        {
            _htmlBytes = htmlBytes;
            Text = "Waveform Analyzer — WebView2 Runtime Gerekli";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            ClientSize = new Size(560, 270);

            Label titleLbl = new Label();
            titleLbl.Text = "Microsoft Edge WebView2 Runtime Bulunamadı";
            titleLbl.Font = new Font("Segoe UI", 11.5f, FontStyle.Bold);
            titleLbl.Location = new Point(20, 18);
            titleLbl.AutoSize = true;

            Label descLbl = new Label();
            descLbl.Text =
                "Bu masaüstü uygulaması grafikleri yerel olarak çalıştırmak için Microsoft Edge WebView2 " +
                "Runtime bileşenini kullanır (harici HTTP sunucusu veya tam tarayıcı paketi içermez).\n\n" +
                "Çevrimdışı kurulum için:\n" +
                "1. Yanınızda bulunan MicrosoftEdgeWebView2RuntimeInstallerX64.exe dosyasını seçip kurabilirsiniz.\n" +
                "2. Veya acil inceleme için bağımsız çevrimdışı HTML sürümünü doğrudan açabilirsiniz.";
            descLbl.Font = new Font("Segoe UI", 9.5f);
            descLbl.Location = new Point(20, 52);
            descLbl.Size = new Size(520, 128);

            Button installBtn = new Button();
            installBtn.Text = "Çevrimdışı Kurulum (.exe) Seç ve Kur...";
            installBtn.Location = new Point(20, 200);
            installBtn.Size = new Size(235, 34);
            installBtn.Click += OnInstallClick;

            Button htmlFallbackBtn = new Button();
            htmlFallbackBtn.Text = "Çevrimdışı HTML Olarak Aç";
            htmlFallbackBtn.Location = new Point(265, 200);
            htmlFallbackBtn.Size = new Size(180, 34);
            htmlFallbackBtn.Click += OnOpenHtmlClick;

            Button closeBtn = new Button();
            closeBtn.Text = "Kapat";
            closeBtn.Location = new Point(455, 200);
            closeBtn.Size = new Size(85, 34);
            closeBtn.Click += delegate { DialogResult = DialogResult.Cancel; Close(); };

            Controls.Add(titleLbl);
            Controls.Add(descLbl);
            Controls.Add(installBtn);
            Controls.Add(htmlFallbackBtn);
            Controls.Add(closeBtn);
        }

        private void OnInstallClick(object sender, EventArgs e)
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string bundledInstaller = Path.Combine(baseDir, "MicrosoftEdgeWebView2RuntimeInstallerX64.exe");
            string chosenInstaller = null;

            if (File.Exists(bundledInstaller))
            {
                chosenInstaller = bundledInstaller;
            }
            else
            {
                using (OpenFileDialog ofd = new OpenFileDialog())
                {
                    ofd.Title = "Çevrimdışı WebView2 Kurulum Dosyasını Seçin";
                    ofd.Filter = "Kurulum Dosyası (*.exe)|*.exe";
                    if (ofd.ShowDialog(this) == DialogResult.OK)
                    {
                        chosenInstaller = ofd.FileName;
                    }
                }
            }

            if (string.IsNullOrEmpty(chosenInstaller))
                return;

            try
            {
                using (Process p = Process.Start(new ProcessStartInfo(chosenInstaller) { UseShellExecute = true }))
                {
                    if (p != null)
                        p.WaitForExit();
                }

                string ver = Program.CheckWebView2RuntimeVersion();
                if (!string.IsNullOrEmpty(ver))
                {
                    MessageBox.Show(
                        "WebView2 Runtime kuruldu (sürüm " + ver + "). Uygulama açılıyor.",
                        "Waveform Analyzer",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information
                    );
                    DialogResult = DialogResult.Retry;
                    Close();
                }
                else
                {
                    MessageBox.Show(
                        "Kurulum tamamlandı ancak WebView2 Runtime henüz algılanamadı. Uygulamayı yeniden başlatmayı deneyin.",
                        "Waveform Analyzer",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Kurulum başlatılamadı: " + ex.Message,
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private void OnOpenHtmlClick(object sender, EventArgs e)
        {
            try
            {
                string appDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "WaveformAnalyzer"
                );
                Directory.CreateDirectory(appDir);
                string htmlPath = Path.Combine(appDir, "Waveform_Analyzer_offline.html");
                File.WriteAllBytes(htmlPath, _htmlBytes);
                Process.Start(new ProcessStartInfo(htmlPath) { UseShellExecute = true });
                DialogResult = DialogResult.Cancel;
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Çevrimdışı HTML açılamadı: " + ex.Message,
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly byte[] _htmlBytes;
        private readonly string _initialFilePath;
        private readonly bool _enableDevTools;
        private readonly string _verifyUiOutPath;
        private readonly JavaScriptSerializer _json;

        private WebView2 _webView;
        private bool _appReady;
        private bool _initialFileDispatched;
        private bool _isFullscreen;
        private FormWindowState _savedWindowState;
        private FormBorderStyle _savedBorderStyle;
        private Rectangle _savedBounds;

        public MainForm(byte[] htmlBytes, string initialFilePath, bool enableDevTools, string verifyUiOutPath)
        {
            _htmlBytes = htmlBytes;
            _initialFilePath = initialFilePath;
            _enableDevTools = enableDevTools;
            _verifyUiOutPath = verifyUiOutPath;
            _json = new JavaScriptSerializer();
            _json.MaxJsonLength = int.MaxValue;

            Text = "Waveform Analyzer";
            Rectangle area = Screen.PrimaryScreen != null ? Screen.PrimaryScreen.WorkingArea : new Rectangle(0, 0, 1440, 900);
            int w = Math.Min(1640, Math.Max(1024, area.Width - 40));
            int h = Math.Min(980, Math.Max(680, area.Height - 40));
            Size = new Size(w, h);
            StartPosition = FormStartPosition.CenterScreen;
            AllowDrop = true;

            _webView = new WebView2();
            _webView.Dock = DockStyle.Fill;
            _webView.AllowExternalDrop = true;
            Controls.Add(_webView);

            DragEnter += OnFormDragEnter;
            DragDrop += OnFormDragDrop;
            Load += OnFormLoad;
            FormClosed += OnFormClosed;
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                string userDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "WaveformAnalyzer",
                    "WebView2Data"
                );
                Directory.CreateDirectory(userDataDir);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataDir, null);
                await _webView.EnsureCoreWebView2Async(env);

                CoreWebView2 core = _webView.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = true;
                core.Settings.AreDefaultContextMenusEnabled = true;
                core.Settings.AreDevToolsEnabled = _enableDevTools;
                core.Settings.IsBuiltInErrorPageEnabled = true;

                // Serve embedded HTML entirely from memory via WebResourceRequested (no HTTP server, no 2MB NavigateToString cap)
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += delegate(object s, CoreWebView2WebResourceRequestedEventArgs args)
                {
                    string uri = args.Request.Uri ?? string.Empty;
                    if (uri.StartsWith(Program.VirtualOrigin + "/", StringComparison.OrdinalIgnoreCase))
                    {
                        // Do not wrap MemoryStream in 'using': WebView2 reads asynchronously via COM IStream
                        MemoryStream ms = new MemoryStream(_htmlBytes, false);
                        args.Response = env.CreateWebResourceResponse(
                            ms,
                            200,
                            "OK",
                            "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store"
                        );
                    }
                    else if (!uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) &&
                             !uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
                    {
                        // Strict offline guard: block any external network resource
                        args.Response = env.CreateWebResourceResponse(null, 403, "Offline Blocked", "");
                    }
                };

                core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs args)
                {
                    string uri = args.Uri ?? string.Empty;
                    if (uri.StartsWith(Program.VirtualOrigin + "/", StringComparison.OrdinalIgnoreCase))
                        return;

                    args.Cancel = true;

                    // If user dropped a file onto WebView2 causing a file:// navigation attempt, open it safely via WebMessage
                    if (uri.StartsWith("file:///", StringComparison.OrdinalIgnoreCase))
                    {
                        try
                        {
                            Uri parsedUri = new Uri(uri);
                            string localPath = parsedUri.LocalPath;
                            if (Program.IsSupportedWaveformFile(localPath))
                            {
                                SendFileToWebView(localPath);
                            }
                        }
                        catch { }
                    }
                };

                core.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs args)
                {
                    args.Handled = true;
                };

                core.ContainsFullScreenElementChanged += delegate
                {
                    SetWindowFullscreen(core.ContainsFullScreenElement);
                };

                core.DownloadStarting += OnDownloadStarting;
                core.WebMessageReceived += OnWebMessageReceived;

                core.Navigate(Program.VirtualIndexUrl);
            }
            catch (Exception ex)
            {
                if (!string.IsNullOrEmpty(_verifyUiOutPath))
                {
                    File.WriteAllText(_verifyUiOutPath, _json.Serialize(new Dictionary<string, object> {
                        { "ok", false },
                        { "error", ex.ToString() }
                    }), Encoding.UTF8);
                    Close();
                    return;
                }
                MessageBox.Show(
                    "WebView2 penceresi başlatılamadı:\n\n" + ex.Message,
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
            }
        }

        private void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs args)
        {
            CoreWebView2Deferral deferral = args.GetDeferral();
            string suggestedName = Path.GetFileName(args.ResultFilePath);
            BeginInvoke(new Action(delegate
            {
                try
                {
                    using (SaveFileDialog sfd = new SaveFileDialog())
                    {
                        sfd.Title = "CSV Dosyasını Kaydet";
                        sfd.Filter = "CSV Dosyası (*.csv)|*.csv|Tüm Dosyalar (*.*)|*.*";
                        sfd.FileName = string.IsNullOrEmpty(suggestedName) ? "waveform_export.csv" : suggestedName;
                        if (sfd.ShowDialog(this) == DialogResult.OK)
                        {
                            args.ResultFilePath = sfd.FileName;
                            args.Handled = true;
                        }
                        else
                        {
                            args.Cancel = true;
                        }
                    }
                }
                finally
                {
                    deferral.Complete();
                }
            }));
        }

        private async void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                string rawJson = args.WebMessageAsJson;
                Dictionary<string, object> msg = _json.Deserialize<Dictionary<string, object>>(rawJson);
                if (msg == null || !msg.ContainsKey("type"))
                    return;

                string msgType = Convert.ToString(msg["type"]);
                if (msgType == "app-ready")
                {
                    _appReady = true;
                    if (!string.IsNullOrEmpty(_initialFilePath) && !_initialFileDispatched)
                    {
                        _initialFileDispatched = true;
                        SendFileToWebView(_initialFilePath);
                    }
                    else if (!string.IsNullOrEmpty(_verifyUiOutPath))
                    {
                        await RunAutomatedUiVerificationAsync();
                    }
                }
                else if (msgType == "file-opened")
                {
                    if (!string.IsNullOrEmpty(_verifyUiOutPath))
                    {
                        await RunAutomatedUiVerificationAsync();
                    }
                }
                else if (msgType == "verify-ui-result")
                {
                    object payloadObj = msg.ContainsKey("payload") ? msg["payload"] : msg;
                    File.WriteAllText(_verifyUiOutPath, _json.Serialize(payloadObj), Encoding.UTF8);
                    Close();
                }
            }
            catch { }
        }

        private void SendFileToWebView(string filePath)
        {
            if (_webView == null || _webView.CoreWebView2 == null || !_appReady)
                return;

            if (!Program.IsSupportedWaveformFile(filePath))
            {
                MessageBox.Show(
                    "Desteklenmeyen dosya: " + Path.GetFileName(filePath) + "\nYalnızca .REC ve .CSV dosyaları açılabilir.",
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return;
            }

            byte[] rawBytes = File.ReadAllBytes(filePath);
            byte[] gzBytes;
            using (MemoryStream ms = new MemoryStream())
            {
                using (GZipStream gz = new GZipStream(ms, CompressionMode.Compress, true))
                {
                    gz.Write(rawBytes, 0, rawBytes.Length);
                }
                gzBytes = ms.ToArray();
            }

            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["type"] = "open-file";
            payload["name"] = Path.GetFileName(filePath);
            payload["kind"] = ext == ".rec" ? "REC" : "CSV";
            payload["gzipBase64"] = Convert.ToBase64String(gzBytes);

            // PostWebMessageAsJson delivers structured JSON directly to JS listener without touching HTML/script text
            _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(payload));
        }

        private async Task RunAutomatedUiVerificationAsync()
        {
            try
            {
                await Task.Delay(350);
                string script = @"
                    (async function() {
                        try {
                            const wait = ms => new Promise(r => setTimeout(r, ms));
                            const p = document.getElementById('plot');
                            const statsInitial = document.getElementById('statsText') ? document.getElementById('statsText').textContent : '';
                            const srcBadge = document.getElementById('sourceBadge') ? document.getElementById('sourceBadge').textContent : '';
                            const drawerHiddenInitially = !document.getElementById('advancedDrawer').classList.contains('open');

                            // Interaction 1: Compact V/div display scale
                            document.getElementById('viewDiv').value = '0.5';
                            document.getElementById('viewCenter').value = '5';
                            document.getElementById('applyDiv').click();
                            await wait(250);
                            const yRangeAfterDiv = p && p.layout && p.layout.yaxis ? p.layout.yaxis.range : null;

                            // Interaction 2: Step to candidate & verify summary card
                            document.getElementById('nextClue').click();
                            await wait(250);
                            const cardOpen = document.getElementById('selectedCandidateCard').classList.contains('open');
                            const cardText = document.getElementById('selectedCandidateCard').textContent || '';
                            const xRangeAfterClue = p && p.layout && p.layout.xaxis ? p.layout.xaxis.range : null;

                            // Interaction 3: Open advanced drawer & compute equivalent mm
                            document.getElementById('toggleAdvancedBtn').click();
                            await wait(150);
                            const drawerOpened = document.getElementById('advancedDrawer').classList.contains('open');

                            window.chrome.webview.postMessage({
                                type: 'verify-ui-result',
                                payload: {
                                    ok: Boolean(p && p.data && p.data.length >= 6),
                                    url: window.location.href,
                                    plotlyType: typeof window.Plotly,
                                    traceCount: p && p.data ? p.data.length : 0,
                                    srcBadge: srcBadge,
                                    statsInitial: statsInitial,
                                    drawerHiddenInitially: drawerHiddenInitially,
                                    drawerOpened: drawerOpened,
                                    yRangeAfterDiv: yRangeAfterDiv,
                                    cardOpen: cardOpen,
                                    cardHasReason: cardText.includes('Şüphe Nedeni:'),
                                    xRangeAfterClue: xRangeAfterClue,
                                    errText: document.getElementById('err') ? document.getElementById('err').textContent : ''
                                }
                            });
                        } catch (e) {
                            window.chrome.webview.postMessage({
                                type: 'verify-ui-result',
                                payload: { ok: false, error: String(e) }
                            });
                        }
                    })();
                ";
                await _webView.CoreWebView2.ExecuteScriptAsync(script);
            }
            catch (Exception ex)
            {
                File.WriteAllText(_verifyUiOutPath, _json.Serialize(new Dictionary<string, object> {
                    { "ok", false },
                    { "error", ex.ToString() }
                }), Encoding.UTF8);
                Close();
            }
        }

        private void SetWindowFullscreen(bool enable)
        {
            if (enable == _isFullscreen)
                return;

            _isFullscreen = enable;
            if (enable)
            {
                _savedWindowState = WindowState;
                _savedBorderStyle = FormBorderStyle;
                _savedBounds = Bounds;

                if (WindowState == FormWindowState.Maximized)
                    WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
            }
            else
            {
                FormBorderStyle = _savedBorderStyle;
                WindowState = _savedWindowState;
                if (_savedWindowState == FormWindowState.Normal)
                    Bounds = _savedBounds;
            }
        }

        private void OnFormDragEnter(object sender, DragEventArgs e)
        {
            if (e.Data != null && e.Data.GetDataPresent(DataFormats.FileDrop))
                e.Effect = DragDropEffects.Copy;
        }

        private void OnFormDragDrop(object sender, DragEventArgs e)
        {
            if (e.Data == null || !e.Data.GetDataPresent(DataFormats.FileDrop))
                return;
            string[] files = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (files != null && files.Length > 0)
                SendFileToWebView(files[0]);
        }

        private void OnFormClosed(object sender, FormClosedEventArgs e)
        {
            try
            {
                if (_webView != null)
                {
                    _webView.Dispose();
                    _webView = null;
                }
            }
            catch { }
            Application.Exit();
        }
    }
}
