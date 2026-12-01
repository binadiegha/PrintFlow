using System.ComponentModel;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;

namespace PrintFlow.Server;

/// <summary>
/// Sends raw ZPL to a Windows printer queue (RAW datatype, so the driver doesn't
/// re-render it) or straight to a network printer via tcp://host:port.
/// </summary>
public static class RawPrinter
{
    public static async Task SendAsync(string printer, string zpl, CancellationToken ct = default)
    {
        var bytes = Encoding.UTF8.GetBytes(zpl);
        if (printer.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase))
        {
            var uri = new Uri(printer);
            using var client = new TcpClient();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            await client.ConnectAsync(uri.Host, uri.Port > 0 ? uri.Port : 9100, timeout.Token);
            await using var stream = client.GetStream();
            await stream.WriteAsync(bytes, timeout.Token);
            await stream.FlushAsync(timeout.Token);
            return;
        }

        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("Printer queues are only supported on Windows; use tcp://host:9100.");
        await Task.Run(() => SendToQueue(printer, bytes), ct);
    }

    public static List<PrinterInfo> List()
    {
        if (!OperatingSystem.IsWindows()) return [];
        var def = DefaultPrinter();
        const int flags = Native.PRINTER_ENUM_LOCAL | Native.PRINTER_ENUM_CONNECTIONS;
        Native.EnumPrinters(flags, null, 4, IntPtr.Zero, 0, out var needed, out _);
        if (needed == 0) return [];
        var buffer = Marshal.AllocHGlobal(needed);
        try
        {
            if (!Native.EnumPrinters(flags, null, 4, buffer, needed, out _, out var count))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            var size = Marshal.SizeOf<Native.PRINTER_INFO_4>();
            var result = new List<PrinterInfo>();
            for (var i = 0; i < count; i++)
            {
                var info = Marshal.PtrToStructure<Native.PRINTER_INFO_4>(buffer + i * size);
                if (info.pPrinterName is { } name) result.Add(new PrinterInfo(name, name == def));
            }
            return result.OrderByDescending(p => p.IsDefault).ThenBy(p => p.Name).ToList();
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    private static string? DefaultPrinter()
    {
        var size = 0;
        Native.GetDefaultPrinter(null, ref size);
        if (size == 0) return null;
        var sb = new StringBuilder(size);
        return Native.GetDefaultPrinter(sb, ref size) ? sb.ToString() : null;
    }

    private static void SendToQueue(string printer, byte[] bytes)
    {
        if (!Native.OpenPrinter(printer, out var handle, IntPtr.Zero))
            throw new InvalidOperationException($"Can't open printer \"{printer}\": {new Win32Exception(Marshal.GetLastWin32Error()).Message}");
        try
        {
            var doc = new Native.DOC_INFO_1 { pDocName = "PrintFlow labels", pDataType = "RAW" };
            if (!Native.StartDocPrinter(handle, 1, doc)) throw new Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                if (!Native.StartPagePrinter(handle)) throw new Win32Exception(Marshal.GetLastWin32Error());
                var ptr = Marshal.AllocCoTaskMem(bytes.Length);
                try
                {
                    Marshal.Copy(bytes, 0, ptr, bytes.Length);
                    if (!Native.WritePrinter(handle, ptr, bytes.Length, out var written) || written != bytes.Length)
                        throw new Win32Exception(Marshal.GetLastWin32Error());
                }
                finally { Marshal.FreeCoTaskMem(ptr); }
                Native.EndPagePrinter(handle);
            }
            finally { Native.EndDocPrinter(handle); }
        }
        finally { Native.ClosePrinter(handle); }
    }

    private static class Native
    {
        public const int PRINTER_ENUM_LOCAL = 0x2;
        public const int PRINTER_ENUM_CONNECTIONS = 0x4;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PRINTER_INFO_4
        {
            public string? pPrinterName;
            public string? pServerName;
            public uint Attributes;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public class DOC_INFO_1
        {
            public string? pDocName;
            public string? pOutputFile;
            public string? pDataType;
        }

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool EnumPrinters(int flags, string? name, int level, IntPtr pPrinterEnum, int cbBuf, out int pcbNeeded, out int pcReturned);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool GetDefaultPrinter(StringBuilder? pszBuffer, ref int size);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool ClosePrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In] DOC_INFO_1 di);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool EndDocPrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool StartPagePrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool EndPagePrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
    }
}
