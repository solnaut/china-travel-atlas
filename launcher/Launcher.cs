using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("山河寻味")]
[assembly: AssemblyProduct("山河寻味")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Launcher
{
    private const string Title = "山河寻味";
    private const string Health = "shanhe-xunwei-ok";
    private const int FirstPort = 18620;
    private const int LastPort = 18635;
    private const string StartupMutex = @"Local\ShanheXunwei.PortSelection";
    private const string Policy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'";
    private static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" },
        { ".css", "text/css; charset=utf-8" }, { ".json", "application/json; charset=utf-8" }, { ".svg", "image/svg+xml" },
        { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".webp", "image/webp" },
        { ".gif", "image/gif" }, { ".ico", "image/x-icon" }, { ".woff", "font/woff" }, { ".woff2", "font/woff2" },
        { ".ttf", "font/ttf" }, { ".txt", "text/plain; charset=utf-8" }, { ".md", "text/markdown; charset=utf-8" },
    };

    [STAThread]
    private static int Main(string[] args)
    {
        bool noBrowser = Array.IndexOf(args, "--no-browser") >= 0;
        int forcedPort = 0;
        try {
            foreach (string argument in args) {
                if (argument == "--no-browser") continue;
                if (argument.StartsWith("--port=", StringComparison.Ordinal) &&
                    Int32.TryParse(argument.Substring(7), NumberStyles.None, CultureInfo.InvariantCulture, out forcedPort) &&
                    forcedPort > 0 && forcedPort <= 65535) continue;
                throw new ArgumentException("启动参数无效。请直接双击打开山河寻味。");
            }

            string home = AppDomain.CurrentDomain.BaseDirectory;
            string root = null;
            foreach (string folder in new[] { Path.Combine(home, "app"), home, Path.Combine(home, "dist") }) {
                if (File.Exists(Path.Combine(folder, "index.html"))) { root = folder; break; }
            }
            if (root == null) throw new IOException("找不到离线页面。请解压整个文件夹，并在文件夹内双击启动程序。");
            root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("离线页面目录是链接。请解压整个文件夹后再启动山河寻味。");

            TcpListener listener;
            int port;
            if (forcedPort != 0) {
                port = forcedPort;
                listener = Bind(port);
                if (listener == null) throw PortBusy(port, false);
                StartServing(listener, root);
            } else {
                using (Mutex startup = new Mutex(false, StartupMutex)) {
                    try {
                        try {
                            if (!startup.WaitOne(TimeSpan.FromSeconds(10))) throw new IOException("另一个山河寻味正在启动，请稍后重试。");
                        } catch (AbandonedMutexException) { }
                        listener = SelectPort(root, out port);
                    } finally {
                        try { startup.ReleaseMutex(); } catch (ApplicationException) { }
                    }
                }
            }

            string url = Address(port);
            if (listener == null) {
                if (!noBrowser) OpenBrowser(url);
                return 0;
            }
            try {
                Application.EnableVisualStyles();
                RunTray(url, noBrowser);
            } finally {
                listener.Stop();
            }
            return 0;
        } catch (Exception error) {
            if (noBrowser) Console.Error.WriteLine(error.Message);
            else MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }

    private static string Address(int port)
    {
        return "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/";
    }

    private static IOException PortBusy(int port, bool saved)
    {
        string message = "本机端口 " + port + " 正被其他程序使用。";
        if (saved) message += " 请关闭占用该端口的程序后重试。山河寻味已保留原访问地址，以便继续读取浏览器中的个人数据。";
        return new IOException(message);
    }

    private static TcpListener SelectPort(string root, out int port)
    {
        string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (String.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string state = Path.Combine(local, "ShanheXunwei", "port.txt");
        if (File.Exists(state)) {
            if (!Int32.TryParse(File.ReadAllText(state).Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out port) ||
                port < FirstPort || port > LastPort) throw new IOException("访问端口记录无法读取，请保留原访问地址并检查端口记录：" + state);
            if (IsRunning(port)) return null;
            TcpListener saved = Bind(port);
            if (saved == null) throw PortBusy(port, true);
            StartServing(saved, root);
            return saved;
        }

        for (port = FirstPort; port <= LastPort; port++) {
            if (!IsRunning(port)) continue;
            RememberPort(state, port);
            return null;
        }
        for (port = FirstPort; port <= LastPort; port++) {
            TcpListener listener = Bind(port);
            if (listener == null) continue;
            try {
                RememberPort(state, port);
                StartServing(listener, root);
                return listener;
            } catch {
                listener.Stop();
                throw;
            }
        }
        throw new IOException("本机端口 18620–18635 均被占用。请关闭占用端口的程序后重试。");
    }

    private static void RememberPort(string state, int port)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(state));
        string pending = state + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try {
            File.WriteAllText(pending, port.ToString(CultureInfo.InvariantCulture), Encoding.ASCII);
            File.Move(pending, state);
        } finally {
            File.Delete(pending);
        }
    }

    private static bool IsRunning(int port)
    {
        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(Address(port) + "__shanhe_health");
        request.Proxy = null;
        request.AllowAutoRedirect = false;
        request.KeepAlive = false;
        request.Timeout = request.ReadWriteTimeout = 250;
        try {
            using (var deadline = new System.Threading.Timer(delegate { request.Abort(); }, null, 250, Timeout.Infinite))
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var input = response.GetResponseStream()) {
                if (response.StatusCode != HttpStatusCode.OK || input == null) return false;
                byte[] body = new byte[Health.Length + 1];
                int count = 0;
                while (count < body.Length) {
                    int read = input.Read(body, count, body.Length - count);
                    if (read == 0) break;
                    count += read;
                }
                return Encoding.ASCII.GetString(body, 0, count) == Health;
            }
        } catch (WebException error) {
            if (error.Response != null) error.Response.Dispose();
            return false;
        } catch (IOException) { return false; }
    }

    private static TcpListener Bind(int port)
    {
        var listener = new TcpListener(IPAddress.Loopback, port);
        try {
            listener.ExclusiveAddressUse = true;
            listener.Start();
            return listener;
        } catch (SocketException) {
            listener.Stop();
            return null;
        }
    }

    private static void StartServing(TcpListener listener, string root)
    {
        var accept = new Thread(delegate() {
            try {
                while (true) {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { Serve(client, root); });
                }
            } catch (SocketException) { }
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
        });
        accept.IsBackground = true;
        accept.Start();
    }

    private static void RunTray(string url, bool noBrowser)
    {
        using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
        using (var menu = new ContextMenuStrip())
        using (var tray = new NotifyIcon())
        using (var loop = new ApplicationContext()) {
            var open = new ToolStripMenuItem("打开 山河寻味", null, delegate { OpenBrowser(url); });
            using (var bold = new Font(open.Font, FontStyle.Bold)) {
                open.Font = bold;
                menu.Items.Add(open);
                menu.Items.Add("复制访问地址", null, delegate {
                    try { Clipboard.SetText(url); }
                    catch (System.Runtime.InteropServices.ExternalException) {
                        MessageBox.Show("剪贴板正被其他程序使用，请稍后重试。", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                });
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add("退出程序", null, delegate { tray.Visible = false; loop.ExitThread(); });
                tray.Icon = icon ?? SystemIcons.Application;
                tray.Text = Title + " - 运行中 (" + url.TrimEnd('/') + ")";
                tray.ContextMenuStrip = menu;
                tray.DoubleClick += delegate { OpenBrowser(url); };
                tray.Visible = true;
                if (!noBrowser) {
                    OpenBrowser(url);
                    tray.ShowBalloonTip(3000, Title, "右键点击屏幕右下角的托盘图标，可随时打开或退出。", ToolTipIcon.Info);
                }
                Application.Run(loop);
                tray.Visible = false;
            }
        }
    }

    private static void OpenBrowser(string url)
    {
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) {
            MessageBox.Show("无法自动打开默认浏览器。请在浏览器地址栏输入 " + url, Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    private static string[] ReadRequest(NetworkStream input)
    {
        byte[] buffer = new byte[16 * 1024];
        int length = 0;
        var deadline = Stopwatch.StartNew();
        while (length < buffer.Length) {
            int remaining = 3000 - (int)deadline.ElapsedMilliseconds;
            if (remaining <= 0) return null;
            input.ReadTimeout = remaining;
            int count = input.Read(buffer, length, buffer.Length - length);
            if (count == 0) return null;
            int start = Math.Max(0, length - 3);
            length += count;
            for (int i = start; i + 3 < length; i++) {
                if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10) {
                    string header = Encoding.UTF8.GetString(buffer, 0, i);
                    int lineEnd = header.IndexOf("\r\n", StringComparison.Ordinal);
                    return (lineEnd < 0 ? header : header.Substring(0, lineEnd)).Split(' ');
                }
            }
        }
        return null;
    }

    private static void Serve(TcpClient client, string root)
    {
        using (client) {
            try {
                client.SendTimeout = 5000;
                NetworkStream stream = client.GetStream();
                string[] request = ReadRequest(stream);
                if (request == null) return;
                bool head = request[0] == "HEAD";
                if (request.Length != 3 || (request[2] != "HTTP/1.1" && request[2] != "HTTP/1.0")) {
                    SendText(stream, "400 Bad Request", "Bad Request", head);
                } else if (request[0] != "GET" && !head) {
                    SendText(stream, "405 Method Not Allowed", "Method Not Allowed", false);
                } else {
                    ServePath(stream, root, request[1], head);
                }
            } catch (IOException) { }
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
        }
    }

    private static void ServePath(NetworkStream stream, string root, string target, bool head)
    {
        string path = Uri.UnescapeDataString(target.Split('?')[0]).Replace('\\', '/');
        if (path == "/__shanhe_health") { SendText(stream, "200 OK", Health, head); return; }
        string file;
        try {
            if (!path.StartsWith("/", StringComparison.Ordinal) || path.StartsWith("//", StringComparison.Ordinal))
                throw new UnauthorizedAccessException();
            string relative = path.Substring(1);
            file = Path.GetFullPath(Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar)));
            if (relative.Length > 0 && !file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new UnauthorizedAccessException();
            string current = root;
            foreach (string segment in relative.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries)) {
                if (segment.EndsWith(".", StringComparison.Ordinal) || segment.EndsWith(" ", StringComparison.Ordinal) ||
                    segment.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                    System.Text.RegularExpressions.Regex.IsMatch(segment, @"^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(\.|$)",
                        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant))
                    throw new UnauthorizedAccessException();
                current = Path.Combine(current, segment);
                CheckReparsePoint(current);
            }
            if (relative.Length == 0 || !Path.HasExtension(file.TrimEnd(Path.DirectorySeparatorChar)))
                file = Path.Combine(root, "index.html");
            CheckReparsePoint(file);
        } catch (ArgumentException) { SendText(stream, "403 Forbidden", "Forbidden", head); return; }
        catch (NotSupportedException) { SendText(stream, "403 Forbidden", "Forbidden", head); return; }
        catch (PathTooLongException) { SendText(stream, "403 Forbidden", "Forbidden", head); return; }
        catch (UnauthorizedAccessException) { SendText(stream, "403 Forbidden", "Forbidden", head); return; }

        if (!File.Exists(file)) { SendText(stream, "404 Not Found", "Not Found", head); return; }
        string type;
        if (!Mime.TryGetValue(Path.GetExtension(file), out type)) type = "application/octet-stream";
        string cache = type.StartsWith("text/html", StringComparison.Ordinal) ? "no-cache" :
            path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase) || path.StartsWith("/media/", StringComparison.OrdinalIgnoreCase) ?
            "public, max-age=3600" : "no-cache";
        using (var data = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            SendHeader(stream, "200 OK", type, data.Length, cache);
            if (!head) data.CopyTo(stream);
        }
    }

    private static void CheckReparsePoint(string file)
    {
        try {
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) throw new UnauthorizedAccessException();
        } catch (FileNotFoundException) { }
        catch (DirectoryNotFoundException) { }
    }

    private static void SendText(Stream stream, string status, string body, bool head)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(body);
        SendHeader(stream, status, "text/plain; charset=utf-8", bytes.Length, "no-cache");
        if (!head) stream.Write(bytes, 0, bytes.Length);
    }

    private static void SendHeader(Stream stream, string status, string type, long length, string cache)
    {
        byte[] header = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type +
            "\r\nContent-Length: " + length.ToString(CultureInfo.InvariantCulture) + "\r\nConnection: close\r\nCache-Control: " + cache +
            "\r\nContent-Security-Policy: " + Policy + "\r\nX-Content-Type-Options: nosniff\r\n" +
            (status.StartsWith("405", StringComparison.Ordinal) ? "Allow: GET, HEAD\r\n" : "") + "\r\n");
        stream.Write(header, 0, header.Length);
    }
}
