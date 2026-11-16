using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Waveform Analyzer")]
[assembly: AssemblyDescription("Offline Oscilloscope Waveform & Fault Candidate Analyzer")]
[assembly: AssemblyCompany("")]
[assembly: AssemblyProduct("Waveform Analyzer")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace WaveformAnalyzer
{
    internal static class Program
    {
        private static byte[] LoadEmbeddedHtmlBytes()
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

        private static string BuildInitialFileScript(string filePath)
        {
            if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return string.Empty;

            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            if (ext != ".rec" && ext != ".csv")
                return string.Empty;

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

            string b64 = Convert.ToBase64String(gzBytes);
            string safeName = Path.GetFileName(filePath).Replace("\\", "\\\\").Replace("\"", "\\\"");
            string kind = ext == ".rec" ? "REC" : "CSV";

            return "<script>window.__WF_INITIAL_FILE__={name:\"" + safeName + "\",kind:\"" + kind + "\",gzipBase64:\"" + b64 + "\"};</script>";
        }

        private static string FindAppBrowser()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe")
            };

            foreach (string path in candidates)
            {
                if (File.Exists(path))
                    return path;
            }
            return null;
        }

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                byte[] htmlBytes = LoadEmbeddedHtmlBytes();

                // CLI self-test / extraction mode for automated verification
                if (args.Length > 0 && args[0] == "--self-test")
                {
                    Console.WriteLine("SELF_TEST_OK:bytes=" + htmlBytes.Length);
                    return 0;
                }

                string initialFilePath = null;
                if (args.Length > 0 && File.Exists(args[0]))
                {
                    initialFilePath = Path.GetFullPath(args[0]);
                }

                if (!string.IsNullOrEmpty(initialFilePath))
                {
                    string injectScript = BuildInitialFileScript(initialFilePath);
                    if (!string.IsNullOrEmpty(injectScript))
                    {
                        string htmlText = Encoding.UTF8.GetString(htmlBytes);
                        htmlText = htmlText.Replace("</head>", injectScript + "</head>");
                        htmlBytes = Encoding.UTF8.GetBytes(htmlText);
                    }
                }

                // Start loopback HTTP server on 127.0.0.1:0 (zero admin rights required)
                TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
                listener.Start();
                int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                string url = "http://127.0.0.1:" + port + "/";

                bool running = true;
                Thread serverThread = new Thread(() =>
                {
                    while (running)
                    {
                        try
                        {
                            TcpClient client = listener.AcceptTcpClient();
                            ThreadPool.QueueUserWorkItem(_ => HandleClient(client, htmlBytes));
                        }
                        catch
                        {
                            if (!running) break;
                        }
                    }
                });
                serverThread.IsBackground = true;
                serverThread.Start();

                string browserExe = FindAppBrowser();
                if (browserExe != null)
                {
                    string tempProfileDir = Path.Combine(Path.GetTempPath(), "WF_Analyzer_App_" + port);
                    Directory.CreateDirectory(tempProfileDir);

                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = browserExe,
                        Arguments = "--app=\"" + url + "\" --user-data-dir=\"" + tempProfileDir + "\" --window-size=1680,960 --no-first-run --no-default-browser-check",
                        UseShellExecute = false
                    };

                    using (Process proc = Process.Start(psi))
                    {
                        if (proc != null)
                        {
                            proc.WaitForExit();
                        }
                    }

                    running = false;
                    listener.Stop();

                    try
                    {
                        Directory.Delete(tempProfileDir, true);
                    }
                    catch { }
                }
                else
                {
                    // Fallback: write temporary HTML file and launch default browser
                    string tempHtml = Path.Combine(Path.GetTempPath(), "Waveform_Analyzer.html");
                    File.WriteAllBytes(tempHtml, htmlBytes);
                    Process.Start(new ProcessStartInfo(tempHtml) { UseShellExecute = true });
                    Thread.Sleep(3000);
                    running = false;
                    listener.Stop();
                }

                return 0;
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

        private static void HandleClient(TcpClient client, byte[] htmlBytes)
        {
            using (client)
            using (NetworkStream stream = client.GetStream())
            using (StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 1024, true))
            {
                try
                {
                    string requestLine = reader.ReadLine();
                    if (string.IsNullOrEmpty(requestLine)) return;

                    // Drain request headers
                    string line;
                    while (!string.IsNullOrEmpty(line = reader.ReadLine())) { }

                    string header =
                        "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: text/html; charset=utf-8\r\n" +
                        "Content-Length: " + htmlBytes.Length + "\r\n" +
                        "Cache-Control: no-store\r\n" +
                        "Connection: close\r\n\r\n";

                    byte[] headerBytes = Encoding.ASCII.GetBytes(header);
                    stream.Write(headerBytes, 0, headerBytes.Length);
                    stream.Write(htmlBytes, 0, htmlBytes.Length);
                    stream.Flush();
                }
                catch { }
            }
        }
    }
}
