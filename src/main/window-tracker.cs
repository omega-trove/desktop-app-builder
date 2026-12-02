using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Prints "<process name>\t<window title>" whenever the foreground window or
// its title changes. The process name is the app (revision H5); the title is
// kept for the activity row. A title change inside the same window (a browser
// tab, another document) is reported too.
class ActiveWindowTracker {
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    static string ProcessNameOf(IntPtr hwnd) {
        try {
            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            return pid == 0 ? "" : Process.GetProcessById((int) pid).ProcessName;
        } catch {
            return "";
        }
    }

    static void Main() {
        // Set console output to UTF-8 to handle Arabic and other Unicode characters
        Console.OutputEncoding = Encoding.UTF8;

        string last = null;
        while (true) {
            IntPtr hwnd = GetForegroundWindow();
            StringBuilder sb = new StringBuilder(512);
            string title = GetWindowText(hwnd, sb, 512) > 0 ? sb.ToString().Trim() : "Unknown Window";
            string line = ProcessNameOf(hwnd).Replace("\t", " ") + "\t" + title.Replace("\t", " ");
            if (line != last) {
                last = line;
                Console.WriteLine(line);
            }
            Thread.Sleep(1000); // Check every 1 second
        }
    }
}
