using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Waveform Analyzer")]
[assembly: AssemblyDescription("Offline Oscilloscope Waveform & Adaptive Stability Analyzer (WebView2 Desktop)")]
[assembly: AssemblyCompany("")]
[assembly: AssemblyProduct("Waveform Analyzer")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace WaveformAnalyzer
{
    internal static class EmbeddedDependencyLoader
    {
        private static bool _installed;
        private static readonly object _sync = new object();

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr LoadLibrary(string lpFileName);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool SetDllDirectory(string lpPathName);

        internal static void Install()
        {
            lock (_sync)
            {
                if (_installed) return;
                _installed = true;
                AppDomain.CurrentDomain.AssemblyResolve += OnResolveManagedAssembly;
            }
        }

        private static byte[] DecompressResourceBytes(string resourceName)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream s = asm.GetManifestResourceStream(resourceName))
            {
                if (s == null) return null;
                using (GZipStream gz = new GZipStream(s, CompressionMode.Decompress))
                using (MemoryStream ms = new MemoryStream())
                {
                    gz.CopyTo(ms);
                    return ms.ToArray();
                }
            }
        }

        private static Assembly OnResolveManagedAssembly(object sender, ResolveEventArgs args)
        {
            string simpleName = new AssemblyName(args.Name).Name;
            if (string.Equals(simpleName, "Microsoft.Web.WebView2.Core", StringComparison.OrdinalIgnoreCase))
            {
                byte[] raw = DecompressResourceBytes("webview2.core.dll.gz");
                if (raw != null) return Assembly.Load(raw);
            }
            else if (string.Equals(simpleName, "Microsoft.Web.WebView2.WinForms", StringComparison.OrdinalIgnoreCase))
            {
                byte[] raw = DecompressResourceBytes("webview2.winforms.dll.gz");
                if (raw != null) return Assembly.Load(raw);
            }
            return null;
        }

        private static string ComputeSha256Hex(byte[] data)
        {
            using (SHA256Managed sha = new SHA256Managed())
            {
                byte[] digest = sha.ComputeHash(data);
                StringBuilder sb = new StringBuilder(digest.Length * 2);
                for (int i = 0; i < digest.Length; i++)
                    sb.Append(digest[i].ToString("x2"));
                return sb.ToString();
            }
        }

        internal static string EnsureNativeWebView2Loader()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string adjacentDll = Path.Combine(baseDir, "WebView2Loader.dll");
            if (File.Exists(adjacentDll))
            {
                LoadLibrary(adjacentDll);
                return adjacentDll;
            }

            byte[] nativeBytes = DecompressResourceBytes("webview2loader.dll.gz");
            if (nativeBytes == null)
                return null;

            string expectedHash = ComputeSha256Hex(nativeBytes);
            string cacheDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "WaveformAnalyzer",
                "native",
                "1.0.3856.49-x64-" + expectedHash.Substring(0, 12)
            );
            Directory.CreateDirectory(cacheDir);
            string targetDll = Path.Combine(cacheDir, "WebView2Loader.dll");

            bool needsWrite = true;
            if (File.Exists(targetDll))
            {
                try
                {
                    byte[] existing = File.ReadAllBytes(targetDll);
                    if (string.Equals(ComputeSha256Hex(existing), expectedHash, StringComparison.OrdinalIgnoreCase))
                        needsWrite = false;
                }
                catch
                {
                    needsWrite = true;
                }
            }

            if (needsWrite)
            {
                string tmpPath = Path.Combine(cacheDir, "WebView2Loader.dll." + Process.GetCurrentProcess().Id + ".tmp");
                File.WriteAllBytes(tmpPath, nativeBytes);
                if (File.Exists(targetDll))
                {
                    try { File.Delete(targetDll); } catch { }
                }
                if (!File.Exists(targetDll))
                    File.Move(tmpPath, targetDll);
                else
                {
                    try { File.Delete(tmpPath); } catch { }
                }
            }

            SetDllDirectory(cacheDir);
            LoadLibrary(targetDll);
            return targetDll;
        }
    }

    internal static class Program
    {
        internal const string VirtualOrigin = "https://app.waveform.local";
        internal const string VirtualIndexUrl = "https://app.waveform.local/index.html";

        internal static string GetAppDataDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "WaveformAnalyzer"
            );
        }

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

        internal static bool IsSupportedWaveformFile(string filePath)
        {
            if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return false;
            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            return ext == ".rec" || ext == ".csv";
        }

        internal static string GetCrashLogPath()
        {
            return Path.Combine(GetAppDataDir(), "crash.log");
        }

        internal static void AppendCrashLog(string context, string details)
        {
            try
            {
                string logPath = GetCrashLogPath();
                string dir = Path.GetDirectoryName(logPath);
                if (!string.IsNullOrEmpty(dir))
                    Directory.CreateDirectory(dir);
                string entry = "[" + DateTime.UtcNow.ToString("o") + "] [" + context + "] " + (details ?? string.Empty) + Environment.NewLine;
                File.AppendAllText(logPath, entry, Encoding.UTF8);
            }
            catch
            {
                // Ignore logging errors cleanly
            }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, System.Threading.ThreadExceptionEventArgs ev)
            {
                AppendCrashLog("Application.ThreadException", ev.Exception != null ? ev.Exception.ToString() : "unknown");
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs ev)
            {
                AppendCrashLog("AppDomain.UnhandledException", Convert.ToString(ev.ExceptionObject));
            };

            try
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (args[i] == "--self-test")
                    {
                        byte[] probeHtml = LoadEmbeddedHtmlBytes();
                        Console.WriteLine("SELF_TEST_OK:bytes=" + probeHtml.Length);
                        return 0;
                    }
                }

                // Install in-memory managed assembly loader and SHA-256 verified native loader BEFORE JIT compiles WebView2 types
                EmbeddedDependencyLoader.Install();
                EmbeddedDependencyLoader.EnsureNativeWebView2Loader();

                return RunDesktopHost(args);
            }
            catch (DllNotFoundException dllEx)
            {
                AppendCrashLog("Main.DllNotFoundException", dllEx.ToString());
                MessageBox.Show(
                    "Gerekli yerel WebView2 bileşeni (WebView2Loader.dll) yüklenemedi.\n" +
                    "Detay: " + dllEx.Message,
                    "Waveform Analyzer — Eksik Bağımlılık",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 3;
            }
            catch (Exception ex)
            {
                AppendCrashLog("Main.Exception", ex.ToString());
                MessageBox.Show(
                    "Uygulama başlatılırken bir hata oluştu:\n\n" + ex.Message,
                    "Waveform Analyzer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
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

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int RunDesktopHost(string[] args)
        {
            string initialFilePath = null;
            string verifyUiOutPath = null;
            bool enableDevTools = false;
            bool simulateMissingRuntime = false;

            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (arg == "--check-runtime")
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
                string appDir = Program.GetAppDataDir();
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
        private string _ephemeralUserDataDir;
        private string _lang = "tr";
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
                string baseDataDir = Program.GetAppDataDir();
                string primaryDir = !string.IsNullOrEmpty(_verifyUiOutPath)
                    ? Path.Combine(baseDataDir, "WebView2Data_Verify_" + Process.GetCurrentProcess().Id)
                    : Path.Combine(baseDataDir, "WebView2Data");
                if (!string.IsNullOrEmpty(_verifyUiOutPath))
                {
                    _ephemeralUserDataDir = primaryDir;
                }

                Directory.CreateDirectory(primaryDir);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, primaryDir, null);
                bool needFallback = false;
                try
                {
                    await _webView.EnsureCoreWebView2Async(env);
                }
                catch (COMException comEx)
                {
                    // 0x800700AA = The requested resource is in use (e.g., another instance locked WebView2Data)
                    if (comEx.HResult != unchecked((int)0x800700AA))
                        throw;
                    needFallback = true;
                }
                if (needFallback)
                {
                    string fallbackDir = Path.Combine(baseDataDir, "WebView2Data_Inst_" + Process.GetCurrentProcess().Id + "_" + Environment.TickCount);
                    _ephemeralUserDataDir = fallbackDir;
                    Directory.CreateDirectory(fallbackDir);
                    env = await CoreWebView2Environment.CreateAsync(null, fallbackDir, null);
                    await _webView.EnsureCoreWebView2Async(env);
                }

                CoreWebView2 core = _webView.CoreWebView2;
                // Lock down end-user interface by default: disable DevTools, browser view-source/inspect accelerators, and context menu
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = _enableDevTools;
                core.Settings.AreDefaultContextMenusEnabled = _enableDevTools;
                core.Settings.AreBrowserAcceleratorKeysEnabled = _enableDevTools;
                core.Settings.IsBuiltInErrorPageEnabled = true;

                // ContextRail: TASK-0001
                // Invariant: Desktop host serves embedded HTML purely from RAM via WebResourceRequested with zero local HTTP/TCP server.
                // Serve embedded HTML purely from RAM via WebResourceRequested (no HTTP server, no 2MB NavigateToString cap)
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += delegate(object s, CoreWebView2WebResourceRequestedEventArgs args)
                {
                    string uri = args.Request.Uri ?? string.Empty;
                    if (uri.StartsWith(Program.VirtualOrigin + "/", StringComparison.OrdinalIgnoreCase))
                    {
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
                        args.Response = env.CreateWebResourceResponse(null, 403, "Offline Blocked", "");
                    }
                };

                core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs args)
                {
                    string uri = args.Uri ?? string.Empty;
                    if (uri.StartsWith(Program.VirtualOrigin + "/", StringComparison.OrdinalIgnoreCase))
                        return;

                    args.Cancel = true;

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
                core.ProcessFailed += OnCoreProcessFailed;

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

        private void OnCoreProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs args)
        {
            string kind = Convert.ToString(args.ProcessFailedKind);
            Program.AppendCrashLog("CoreWebView2.ProcessFailed", "Kind=" + kind);
            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                bool isEn = _lang == "en";
                BeginInvoke(new Action(delegate
                {
                    MessageBox.Show(
                        this,
                        isEn
                            ? "The WebView2 browser process exited unexpectedly (" + kind + ").\nDetails have been recorded in crash.log."
                            : "WebView2 tarayıcı süreci beklenmedik şekilde sonlandı (" + kind + ").\nDetaylar crash.log dosyasına kaydedildi.",
                        "Waveform Analyzer",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                }));
            }
            else if (_webView != null && _webView.CoreWebView2 != null)
            {
                BeginInvoke(new Action(delegate
                {
                    try { _webView.CoreWebView2.Reload(); } catch { }
                }));
            }
        }

        private void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs args)
        {
            CoreWebView2Deferral deferral = args.GetDeferral();
            string suggestedName = Path.GetFileName(args.ResultFilePath);
            string ext = string.IsNullOrEmpty(suggestedName) ? ".csv" : Path.GetExtension(suggestedName).ToLowerInvariant();
            bool isEn = _lang == "en";
            BeginInvoke(new Action(delegate
            {
                try
                {
                    using (SaveFileDialog sfd = new SaveFileDialog())
                    {
                        if (ext == ".png")
                        {
                            sfd.Title = isEn ? "Save PNG Evidence Image" : "PNG Görselini Kaydet";
                            sfd.Filter = isEn
                                ? "PNG Image (*.png)|*.png|All Files (*.*)|*.*"
                                : "PNG Görseli (*.png)|*.png|Tüm Dosyalar (*.*)|*.*";
                            sfd.FileName = suggestedName;
                        }
                        else if (ext == ".pdf")
                        {
                            sfd.Title = isEn ? "Save Technical PDF Report" : "PDF Teknik Raporu Kaydet";
                            sfd.Filter = isEn
                                ? "PDF Document (*.pdf)|*.pdf|All Files (*.*)|*.*"
                                : "PDF Belgesi (*.pdf)|*.pdf|Tüm Dosyalar (*.*)|*.*";
                            sfd.FileName = suggestedName;
                        }
                        else
                        {
                            sfd.Title = isEn ? "Save CSV File" : "CSV Dosyasını Kaydet";
                            sfd.Filter = isEn
                                ? "CSV File (*.csv)|*.csv|All Files (*.*)|*.*"
                                : "CSV Dosyası (*.csv)|*.csv|Tüm Dosyalar (*.*)|*.*";
                            sfd.FileName = string.IsNullOrEmpty(suggestedName) ? "waveform_export.csv" : suggestedName;
                        }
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

        private string GetReferenceStorePath()
        {
            if (!string.IsNullOrEmpty(_verifyUiOutPath) && !string.IsNullOrEmpty(_ephemeralUserDataDir))
                return Path.Combine(_ephemeralUserDataDir, "references.json");
            return Path.Combine(Program.GetAppDataDir(), "references.json");
        }

        private string GetBrandStorePath()
        {
            if (!string.IsNullOrEmpty(_verifyUiOutPath) && !string.IsNullOrEmpty(_ephemeralUserDataDir))
                return Path.Combine(_ephemeralUserDataDir, "brand.json");
            return Path.Combine(Program.GetAppDataDir(), "brand.json");
        }

        private void HandleRefStoreLoad()
        {
            if (_webView == null || _webView.CoreWebView2 == null)
                return;
            string storePath = GetReferenceStorePath();
            string selectedId = string.Empty;
            object profilesObj = new object[0];
            try
            {
                if (File.Exists(storePath))
                {
                    string raw = File.ReadAllText(storePath, Encoding.UTF8);
                    Dictionary<string, object> parsed = _json.Deserialize<Dictionary<string, object>>(raw);
                    if (parsed != null)
                    {
                        if (parsed.ContainsKey("selectedRefProfileId"))
                            selectedId = Convert.ToString(parsed["selectedRefProfileId"]) ?? string.Empty;
                        if (parsed.ContainsKey("profiles") && parsed["profiles"] != null)
                            profilesObj = parsed["profiles"];
                    }
                }
            }
            catch (Exception ex)
            {
                Program.AppendCrashLog("HandleRefStoreLoad", ex.ToString());
            }
            Dictionary<string, object> resp = new Dictionary<string, object>();
            resp["type"] = "ref-store-loaded";
            resp["path"] = storePath;
            resp["selectedRefProfileId"] = selectedId;
            resp["profiles"] = profilesObj;
            _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(resp));
        }

        // ContextRail: TASK-0008
        // Invariant: Healthy reference library persists atomically to %LOCALAPPDATA%\WaveformAnalyzer\references.json without DB dependencies.
        private void HandleRefStoreSave(Dictionary<string, object> msg)
        {
            string storePath = GetReferenceStorePath();
            string dir = Path.GetDirectoryName(storePath);
            if (!string.IsNullOrEmpty(dir))
                Directory.CreateDirectory(dir);
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["schemaVersion"] = 2;
            payload["updatedAt"] = DateTime.UtcNow.ToString("o");
            payload["selectedRefProfileId"] = msg.ContainsKey("selectedRefProfileId") ? (Convert.ToString(msg["selectedRefProfileId"]) ?? string.Empty) : string.Empty;
            payload["profiles"] = msg.ContainsKey("profiles") && msg["profiles"] != null ? msg["profiles"] : new object[0];

            string tmpPath = storePath + "." + Process.GetCurrentProcess().Id + ".tmp";
            File.WriteAllText(tmpPath, _json.Serialize(payload), Encoding.UTF8);
            if (File.Exists(storePath))
                File.Delete(storePath);
            File.Move(tmpPath, storePath);
        }

        private void HandleBrandStoreLoad()
        {
            if (_webView == null || _webView.CoreWebView2 == null)
                return;
            string storePath = GetBrandStorePath();
            object brandObj = null;
            try
            {
                if (File.Exists(storePath))
                {
                    string raw = File.ReadAllText(storePath, Encoding.UTF8);
                    Dictionary<string, object> parsed = _json.Deserialize<Dictionary<string, object>>(raw);
                    if (parsed != null && parsed.ContainsKey("brand"))
                        brandObj = parsed["brand"];
                }
            }
            catch (Exception ex)
            {
                Program.AppendCrashLog("HandleBrandStoreLoad", ex.ToString());
            }
            Dictionary<string, object> resp = new Dictionary<string, object>();
            resp["type"] = "brand-store-loaded";
            resp["brand"] = brandObj;
            _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(resp));
        }

        private void HandleBrandStoreSave(Dictionary<string, object> msg)
        {
            string storePath = GetBrandStorePath();
            string dir = Path.GetDirectoryName(storePath);
            if (!string.IsNullOrEmpty(dir))
                Directory.CreateDirectory(dir);
            Dictionary<string, object> payload = new Dictionary<string, object>();
            payload["schemaVersion"] = 1;
            payload["updatedAt"] = DateTime.UtcNow.ToString("o");
            payload["brand"] = msg.ContainsKey("brand") ? msg["brand"] : null;

            string tmpPath = storePath + "." + Process.GetCurrentProcess().Id + ".tmp";
            File.WriteAllText(tmpPath, _json.Serialize(payload), Encoding.UTF8);
            if (File.Exists(storePath))
                File.Delete(storePath);
            File.Move(tmpPath, storePath);
        }

        private void HandlePickColor(Dictionary<string, object> msg)
        {
            if (_webView == null || _webView.CoreWebView2 == null)
                return;
            string currentHex = msg != null && msg.ContainsKey("currentColor")
                ? Convert.ToString(msg["currentColor"])
                : "#0f172a";
            Color initial = Color.FromArgb(15, 23, 42);
            try
            {
                if (!string.IsNullOrWhiteSpace(currentHex))
                    initial = ColorTranslator.FromHtml(currentHex);
            }
            catch { }

            using (ColorDialog cd = new ColorDialog())
            {
                cd.AllowFullOpen = true;
                cd.FullOpen = true;
                cd.AnyColor = true;
                cd.Color = initial;
                if (cd.ShowDialog(this) == DialogResult.OK)
                {
                    string picked = string.Format("#{0:x2}{1:x2}{2:x2}", cd.Color.R, cd.Color.G, cd.Color.B);
                    Dictionary<string, object> resp = new Dictionary<string, object>();
                    resp["type"] = "color-picked";
                    resp["color"] = picked;
                    _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(resp));
                }
            }
        }

        // ContextRail: TASK-0011
        // Invariant: Desktop host exports selectable vector A4 PDFs directly via CoreWebView2.PrintToPdfAsync without print dialogs or external PDF printers.
        private async Task<bool> PrintCurrentPageToPdfFileAsync(string targetPath)
        {
            if (_webView == null || _webView.CoreWebView2 == null)
                return false;
            CoreWebView2PrintSettings ps = _webView.CoreWebView2.Environment.CreatePrintSettings();
            ps.Orientation = CoreWebView2PrintOrientation.Portrait;
            ps.PageWidth = 8.27;
            ps.PageHeight = 11.69;
            ps.MarginTop = 0.35;
            ps.MarginBottom = 0.52;
            ps.MarginLeft = 0.35;
            ps.MarginRight = 0.35;
            ps.ShouldPrintBackgrounds = true;
            ps.ShouldPrintHeaderAndFooter = false;
            return await _webView.CoreWebView2.PrintToPdfAsync(targetPath, ps);
        }

        private async Task HandlePrintReportPdfAsync(Dictionary<string, object> msg)
        {
            if (_webView == null || _webView.CoreWebView2 == null)
                return;

            string suggestedName = msg.ContainsKey("suggestedName")
                ? Convert.ToString(msg["suggestedName"])
                : (_lang == "en" ? "Waveform_Technical_Report_EN.pdf" : "Waveform_Teknik_Rapor_TR.pdf");
            if (string.IsNullOrWhiteSpace(suggestedName))
                suggestedName = "Waveform_Teknik_Rapor_TR.pdf";

            string chosenPath = null;
            bool isEn = _lang == "en";
            using (SaveFileDialog sfd = new SaveFileDialog())
            {
                sfd.Title = isEn ? "Save Technical PDF Report" : "PDF Teknik Raporu Kaydet";
                sfd.Filter = isEn
                    ? "PDF Document (*.pdf)|*.pdf|All Files (*.*)|*.*"
                    : "PDF Belgesi (*.pdf)|*.pdf|Tüm Dosyalar (*.*)|*.*";
                sfd.FileName = suggestedName;
                if (sfd.ShowDialog(this) == DialogResult.OK)
                {
                    chosenPath = sfd.FileName;
                }
            }

            Dictionary<string, object> resp = new Dictionary<string, object>();
            resp["type"] = "report-pdf-done";
            if (string.IsNullOrEmpty(chosenPath))
            {
                resp["ok"] = false;
                resp["error"] = "cancelled";
                _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(resp));
                return;
            }

            try
            {
                bool ok = await PrintCurrentPageToPdfFileAsync(chosenPath);
                resp["ok"] = ok;
                resp["path"] = chosenPath;
                if (!ok) resp["error"] = "PrintToPdfAsync returned false";
            }
            catch (Exception ex)
            {
                Program.AppendCrashLog("HandlePrintReportPdfAsync", ex.ToString());
                resp["ok"] = false;
                resp["error"] = ex.Message;
            }
            _webView.CoreWebView2.PostWebMessageAsJson(_json.Serialize(resp));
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
                    HandleRefStoreLoad();
                    HandleBrandStoreLoad();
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
                else if (msgType == "ref-store-load")
                {
                    HandleRefStoreLoad();
                }
                else if (msgType == "ref-store-save")
                {
                    HandleRefStoreSave(msg);
                }
                else if (msgType == "brand-store-load")
                {
                    HandleBrandStoreLoad();
                }
                else if (msgType == "brand-store-save")
                {
                    HandleBrandStoreSave(msg);
                }
                else if (msgType == "pick-color")
                {
                    HandlePickColor(msg);
                }
                else if (msgType == "print-report-pdf")
                {
                    await HandlePrintReportPdfAsync(msg);
                }
                else if (msgType == "lang-changed")
                {
                    string nextLang = msg.ContainsKey("lang") ? Convert.ToString(msg["lang"]) : "tr";
                    _lang = string.Equals(nextLang, "en", StringComparison.OrdinalIgnoreCase) ? "en" : "tr";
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
                    if (payloadObj is Dictionary<string, object>)
                    {
                        Dictionary<string, object> dict = (Dictionary<string, object>)payloadObj;
                        CoreWebView2Settings s = _webView != null && _webView.CoreWebView2 != null ? _webView.CoreWebView2.Settings : null;
                        if (s != null)
                        {
                            dict["devToolsEnabled"] = s.AreDevToolsEnabled;
                            dict["defaultContextMenusEnabled"] = s.AreDefaultContextMenusEnabled;
                            dict["browserAcceleratorKeysEnabled"] = s.AreBrowserAcceleratorKeysEnabled;
                        }
                        if (!string.IsNullOrEmpty(_ephemeralUserDataDir) && dict.ContainsKey("printablePrepared") && Convert.ToBoolean(dict["printablePrepared"]))
                        {
                            try
                            {
                                string testPdf = Path.Combine(_ephemeralUserDataDir, "verify_vector_report.pdf");
                                bool printed = await PrintCurrentPageToPdfFileAsync(testPdf);
                                bool validPdf = false;
                                long pdfLen = 0;
                                if (printed && File.Exists(testPdf))
                                {
                                    byte[] head = File.ReadAllBytes(testPdf);
                                    pdfLen = head.Length;
                                    validPdf = pdfLen > 12000 && Encoding.ASCII.GetString(head, 0, Math.Min(8, head.Length)).StartsWith("%PDF-");
                                }
                                dict["vectorPrintPdfOk"] = validPdf;
                                dict["vectorPrintPdfBytes"] = pdfLen;
                            }
                            catch (Exception pdfEx)
                            {
                                dict["vectorPrintPdfOk"] = false;
                                dict["vectorPrintPdfError"] = pdfEx.Message;
                            }
                        }
                    }
                    File.WriteAllText(_verifyUiOutPath, _json.Serialize(payloadObj), Encoding.UTF8);
                    Close();
                }
            }
            catch (Exception ex)
            {
                Program.AppendCrashLog("OnWebMessageReceived", ex.ToString());
            }
        }

        private void SendFileToWebView(string filePath)
        {
            if (_webView == null || _webView.CoreWebView2 == null || !_appReady)
                return;

            if (!Program.IsSupportedWaveformFile(filePath))
            {
                bool isEn = _lang == "en";
                MessageBox.Show(
                    isEn
                        ? "Unsupported file: " + Path.GetFileName(filePath) + "\nOnly .REC and .CSV files can be opened."
                        : "Desteklenmeyen dosya: " + Path.GetFileName(filePath) + "\nYalnızca .REC ve .CSV dosyaları açılabilir.",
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
                            const stripInitial = document.getElementById('compactChannelStrip') ? document.getElementById('compactChannelStrip').textContent : '';
                            const srcBadge = document.getElementById('sourceBadge') ? document.getElementById('sourceBadge').textContent : '';
                            const tabReviewActive = document.getElementById('tabReview').classList.contains('active');
                            const modalClosedInitially = !document.getElementById('settingsModalBackdrop').classList.contains('open');

                            // Interaction 1: Compact V/div display scale (10 div auto-centered) & wheel inverse zoom
                            const vdInit = document.getElementById('viewDiv');
                            vdInit.value = '0.5';
                            vdInit.dispatchEvent(new Event('change', { bubbles: true }));
                            await wait(200);
                            const yRangeAfterDiv = p && p.layout && p.layout.yaxis ? p.layout.yaxis.range.slice() : null;

                            // Wheel inverse check in real WebView2
                            let wheelInverseOk = false;
                            if (p && p.data && p.data.length > 0 && p._fullLayout && p._fullLayout.xaxis) {
                                const fl = p._fullLayout;
                                const r = p.getBoundingClientRect();
                                const cx = r.left + fl.xaxis._offset + fl.xaxis._length * 0.5;
                                const cy = r.top + fl.yaxis._offset + fl.yaxis._length * 0.5;
                                p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
                                await wait(120);
                                const preX = p.layout.xaxis.range.slice();
                                p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
                                await wait(120);
                                p.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
                                await wait(120);
                                const postX = p.layout.xaxis.range.slice();
                                wheelInverseOk = Math.abs(postX[0] - preX[0]) < 1e-8 && Math.abs(postX[1] - preX[1]) < 1e-8;
                            }

                            // Interaction 2: Step to finding & open concise card + switch tabs + Settings modal
                            if (p && p.data && p.data.length > 0) {
                                document.getElementById('nextClue').click();
                                await wait(250);
                            }
                            const cardOpen = document.getElementById('selectedCandidateCard').classList.contains('open');
                            const cardText = document.getElementById('selectedCandidateCard').textContent || '';

                            document.getElementById('tabBtnFindings').click();
                            await wait(120);
                            const findingsTabActive = document.getElementById('tabFindings').classList.contains('active');
                            const findingRows = document.querySelectorAll('#findingsTable tbody tr.finding-row').length;
                            const strokeMapBandsCount = document.querySelectorAll('#strokeMapTrack .stroke-map-band').length;
                            const provisionalTitleOk = document.getElementById('strokeMapTitle').textContent.includes('Geçici Gözlenen Aralık');

                            document.getElementById('tabBtnReview').click();
                            await wait(150);

                            let metricParityOk = false;
                            let evidencePngOk = false;
                            let reportPdfOk = false;
                            let printablePrepared = false;
                            let exportPreservedZoomOk = false;
                            if (p && p.data && p.data.length > 0 && p.layout && p.layout.xaxis) {
                                const evM = window.__WF_TEST_HOOKS__.getEvidenceModel('full').channels[0];
                                const rptM = window.__WF_TEST_HOOKS__.getReportModel('tr', 'not_evaluated').channelStability[0];
                                metricParityOk =
                                    Math.round(evM.blockP90MedianMv) === Math.round(rptM.medianRippleMv) &&
                                    Math.round(evM.blockP90P95Mv) === Math.round(rptM.p95RippleMv) &&
                                    Math.round(evM.blockPpMaxMv) === Math.round(rptM.blockMaxPpMv);

                                const preExpX = p.layout.xaxis.range.slice();
                                const pngBlob = await window.__WF_TEST_HOOKS__.generateEvidencePng('visible');
                                const pngHead = pngBlob ? new Uint8Array(await pngBlob.arrayBuffer()).slice(0, 4) : [];
                                evidencePngOk = pngHead.length === 4 && pngHead[0] === 0x89 && pngHead[1] === 0x50 && pngHead[2] === 0x4e && pngHead[3] === 0x47;
                                window.__WF_TEST_HOOKS__.autoFillReport(true);
                                const rptBlob = await window.__WF_TEST_HOOKS__.generateInspectionReportPdf('tr', 'not_evaluated');
                                const rptBytes = rptBlob ? new Uint8Array(await rptBlob.arrayBuffer()) : new Uint8Array(0);
                                const rptHead = String.fromCharCode.apply(null, Array.from(rptBytes.slice(0, 8)));
                                reportPdfOk = rptBytes.length > 10000 && rptHead.startsWith('%PDF-1.4');
                                const prep = await window.__WF_TEST_HOOKS__.preparePrintableReport('tr', 'not_evaluated');
                                printablePrepared = Boolean(prep && prep.textLength > 200);
                                const postExpX = p.layout.xaxis.range.slice();
                                exportPreservedZoomOk = Math.abs(postExpX[0] - preExpX[0]) < 1e-9 && Math.abs(postExpX[1] - preExpX[1]) < 1e-9;
                            }

                            document.getElementById('openSettingsBtn').click();
                            await wait(120);
                            const modalOpened = document.getElementById('settingsModalBackdrop').classList.contains('open');
                            document.getElementById('settingsCancelBtn').click();
                            await wait(100);

                            document.getElementById('openHelpBtn').click();
                            await wait(120);
                            const helpOpened = document.getElementById('helpModalBackdrop').classList.contains('open');
                            const hantekBtn = document.querySelector('#helpSidebar [data-help-sec=\'scope_hantek_dso4072c\']');
                            if (hantekBtn) hantekBtn.click();
                            await wait(100);
                            const hantekTr = document.getElementById('helpContent').textContent.toLowerCase();
                            const helpHasHantekPending = Boolean(hantekBtn) && hantekTr.includes('bekleniyor') && hantekTr.includes('örnek');
                            document.getElementById('closeHelpBottomBtn').click();
                            await wait(100);

                            // Switch back to TR then verify global topbar TR <-> EN bidirectional sync
                            const hasSessionData = Boolean(p && p.data && p.data.length > 0);
                            document.getElementById('appLangTrBtn').click();
                            await wait(240);
                            document.getElementById('appLangEnBtn').click();
                            await wait(260);
                            const globalEnTabOk = document.getElementById('tabBtnReview').textContent.includes('Review');
                            const globalEnEvM = hasSessionData ? window.__WF_TEST_HOOKS__.getEvidenceModel('full').channels[0] : null;
                            const globalEnEvOk = !hasSessionData || Boolean(globalEnEvM && globalEnEvM.roleLabel === 'DC / Noise Monitor');
                            document.getElementById('openHelpBtn').click();
                            await wait(160);
                            const globalEnHelpSyncedOk = document.getElementById('helpModalTitle').textContent.includes('User Manual');
                            const helpEnOk = globalEnHelpSyncedOk;
                            document.getElementById('closeHelpBottomBtn').click();
                            await wait(100);
                            document.getElementById('appLangTrBtn').click();
                            await wait(240);
                            const globalLangRestoredOk = document.getElementById('tabBtnReview').textContent.includes('İnceleme');

                            // Interaction 3: Middle-mouse pan ONLY on .nsewdrag (must NOT draw Plotly zoombox)
                            let middlePanOnlyOk = false;
                            if (p && p.data && p.data.length > 0 && p._fullLayout && p._fullLayout.xaxis) {
                                document.getElementById('reset').click();
                                await wait(120);
                                const fl = p._fullLayout;
                                const dragLayer = p.querySelector('.nsewdrag') || p;
                                const r = dragLayer.getBoundingClientRect();
                                const x0 = r.left + r.width * 0.6;
                                const y0 = r.top + r.height * 0.5;
                                p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: x0, clientY: y0, bubbles: true, cancelable: true }));
                                await wait(80);
                                p.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: x0, clientY: y0, bubbles: true, cancelable: true }));
                                await wait(80);
                                const beforePanX = p.layout.xaxis.range.slice();
                                const spanBefore = beforePanX[1] - beforePanX[0];
                                dragLayer.dispatchEvent(new MouseEvent('mousedown', { button: 1, buttons: 4, clientX: x0, clientY: y0, bubbles: true, cancelable: true }));
                                window.dispatchEvent(new MouseEvent('mousemove', { button: 1, buttons: 4, clientX: x0 - 90, clientY: y0, bubbles: true, cancelable: true }));
                                await wait(60);
                                const zoomBoxDuringMiddle = document.querySelectorAll('#plot .zoomlayer path').length;
                                window.dispatchEvent(new MouseEvent('mouseup', { button: 1, buttons: 0, clientX: x0 - 90, clientY: y0, bubbles: true, cancelable: true }));
                                await wait(120);
                                const afterPanX = p.layout.xaxis.range.slice();
                                const spanAfter = afterPanX[1] - afterPanX[0];
                                middlePanOnlyOk = zoomBoxDuringMiddle === 0 && afterPanX[0] > beforePanX[0] + 0.05 && Math.abs(spanAfter - spanBefore) < 0.05;
                            }

                            // Interaction 4: Rapid consecutive V/div switches ending at 2 V/div (10 div auto-centered -> span 20V)
                            let rapidVdivFinalOk = false;
                            let rapidVdivRange = null;
                            if (p && p.data && p.data.length > 0) {
                                const seq = ['1', '0.5', '0.2', '0.1', '0.08', '0.04', '0.02', '0.01', '0.005', '1', '0.5', '2'];
                                const vd = document.getElementById('viewDiv');
                                for (const v of seq) {
                                    vd.value = v;
                                    vd.dispatchEvent(new Event('change', { bubbles: true }));
                                    await wait(12);
                                }
                                await wait(260);
                                rapidVdivRange = p.layout && p.layout.yaxis ? p.layout.yaxis.range.slice() : null;
                                rapidVdivFinalOk = Array.isArray(rapidVdivRange) &&
                                    Math.abs((rapidVdivRange[1] - rapidVdivRange[0]) - 20.0) < 0.1 &&
                                    Number(p.layout.yaxis.dtick) === 2;
                            }

                            window.chrome.webview.postMessage({
                                type: 'verify-ui-result',
                                payload: {
                                    ok: Boolean(p && p.data && p.data.length >= 4),
                                    url: window.location.href,
                                    plotlyType: typeof window.Plotly,
                                    traceCount: p && p.data ? p.data.length : 0,
                                    srcBadge: srcBadge,
                                    stripInitial: stripInitial,
                                    tabReviewActive: tabReviewActive,
                                    findingsTabActive: findingsTabActive,
                                    findingRows: findingRows,
                                    strokeMapBandsCount: strokeMapBandsCount,
                                    provisionalTitleOk: provisionalTitleOk,
                                    metricParityOk: metricParityOk,
                                    evidencePngOk: evidencePngOk,
                                    reportPdfOk: reportPdfOk,
                                    printablePrepared: printablePrepared,
                                    exportPreservedZoomOk: exportPreservedZoomOk,
                                    modalClosedInitially: modalClosedInitially,
                                    modalOpened: modalOpened,
                                    helpOpened: helpOpened,
                                    helpEnOk: helpEnOk,
                                    helpHasHantekPending: helpHasHantekPending,
                                    globalLangSyncOk: globalEnTabOk && globalEnEvOk && globalEnHelpSyncedOk,
                                    globalLangRestoredOk: globalLangRestoredOk,
                                    middlePanOnlyOk: middlePanOnlyOk,
                                    rapidVdivFinalOk: rapidVdivFinalOk,
                                    rapidVdivRange: rapidVdivRange,
                                    wheelInverseOk: wheelInverseOk,
                                    yRangeAfterDiv: yRangeAfterDiv,
                                    cardOpen: cardOpen,
                                    cardHasDeviation: cardText.includes('Ölçülen Sapma:'),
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
            if (!string.IsNullOrEmpty(_ephemeralUserDataDir) && Directory.Exists(_ephemeralUserDataDir))
            {
                try { Directory.Delete(_ephemeralUserDataDir, true); } catch { }
            }
            Application.Exit();
        }
    }
}
