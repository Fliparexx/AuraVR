using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Windows.Media.Imaging;
using QRCoder;

namespace AuraVR.Server.Core;

public class NetworkEndpointOption
{
    public string Ip { get; set; } = "";
    public string Label { get; set; } = "";
    public bool IsUsb { get; set; }
    public override string ToString() => Label;
}

public static class NetworkHelper
{
    public static List<NetworkEndpointOption> GetLocalNetworkOptions()
    {
        var result = new List<NetworkEndpointOption>();
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;

                var desc = (ni.Description + " " + ni.Name).ToLowerInvariant();
                bool isUsb = desc.Contains("rndis") || desc.Contains("usb") || desc.Contains("android") || desc.Contains("apple mobile");

                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("169.254.")) continue;

                    string kind = isUsb ? "USB Tethering" :
                                  ni.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ? "Wi-Fi" : "LAN";
                    result.Add(new NetworkEndpointOption
                    {
                        Ip = ip,
                        IsUsb = isUsb,
                        Label = $"{ip} — {kind} ({ni.Name})"
                    });
                }
            }
        }
        catch { }

        // Sort USB Tethering first, then 192.168.*, then others
        result = result
            .OrderByDescending(x => x.IsUsb)
            .ThenByDescending(x => x.Ip.StartsWith("192.168."))
            .ToList();

        if (result.Count == 0)
        {
            result.Add(new NetworkEndpointOption { Ip = "127.0.0.1", Label = "127.0.0.1 — Localhost (ADB)" });
        }

        return result;
    }

    public static X509Certificate2 GetOrCreateTlsCertificate(IEnumerable<string> ips)
        => GetOrCreateTlsCertificate(ips, Path.GetDirectoryName(GetCertCerPath())!);

    internal static X509Certificate2 GetOrCreateTlsCertificate(IEnumerable<string> ips, string dir)
    {
        Directory.CreateDirectory(dir);
        var pfxPath = Path.Combine(dir, "auravr_tls.pfx");
        var cerPath = Path.Combine(dir, "auravr_tls.cer");
        var hosts = ips.Append("127.0.0.1").Append("localhost").Distinct().ToArray();
        if (File.Exists(pfxPath))
        {
            try
            {
                var cached = X509CertificateLoader.LoadPkcs12FromFile(pfxPath, "auravr");
                if (cached.HasPrivateKey && cached.NotBefore <= DateTime.Now && cached.NotAfter > DateTime.Now.AddDays(7) &&
                    hosts.All(host => cached.MatchesHostname(host, allowWildcards: false, allowCommonName: false)))
                {
                    // Repair a stale public copy without rotating a valid QR fingerprint.
                    if (!File.Exists(cerPath) || !cached.RawDataMemory.Span.SequenceEqual(File.ReadAllBytes(cerPath)))
                        File.WriteAllBytes(cerPath, cached.RawData);
                    return cached;
                }
                cached.Dispose();
            }
            catch (CryptographicException) { }
        }

        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest("CN=AuraVR Server", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, false));
        req.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, false));

        var san = new SubjectAlternativeNameBuilder();
        foreach (var host in hosts)
        {
            if (IPAddress.TryParse(host, out var addr)) san.AddIpAddress(addr);
            else san.AddDnsName(host);
        }
        req.CertificateExtensions.Add(san.Build());

        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(5));
        var pfxBytes = cert.Export(X509ContentType.Pfx, "auravr");
        File.WriteAllBytes(pfxPath, pfxBytes);
        File.WriteAllBytes(cerPath, cert.Export(X509ContentType.Cert));

        return X509CertificateLoader.LoadPkcs12(pfxBytes, "auravr");
    }

    public static string GetCertCerPath() => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "AuraVR", "auravr_tls.cer");

    public static BitmapImage GenerateQrCode(string url)
    {
        using var qrGen = new QRCodeGenerator();
        using var qrData = qrGen.CreateQrCode(url, QRCodeGenerator.ECCLevel.M);
        var pngQr = new PngByteQRCode(qrData);
        var bytes = pngQr.GetGraphic(8);

        var bmp = new BitmapImage();
        using var ms = new MemoryStream(bytes);
        bmp.BeginInit();
        bmp.CacheOption = BitmapCacheOption.OnLoad;
        bmp.StreamSource = ms;
        bmp.EndInit();
        bmp.Freeze();
        return bmp;
    }

    public static (bool ok, string message) TryAdbReverse(int httpsPort, int httpPort)
    {
        var adbCandidates = new[]
        {
            "adb",
            Path.Combine(AppContext.BaseDirectory, "adb.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Android", "Sdk", "platform-tools", "adb.exe")
        };

        string? adbExe = null;
        foreach (var c in adbCandidates)
        {
            if (c == "adb")
            {
                try
                {
                    var p = Process.Start(new ProcessStartInfo("adb", "version") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true });
                    p?.WaitForExit(1500);
                    if (p?.ExitCode == 0) { adbExe = "adb"; break; }
                }
                catch { }
            }
            else if (File.Exists(c))
            {
                adbExe = c;
                break;
            }
        }

        if (adbExe == null)
            return (false, UiText.T("ADB no detectado. Usa 'Anclaje USB (USB Tethering)' en tu móvil o instala Platform-Tools."));

        try
        {
            (int exit, string output) RunAdb(int port)
            {
                var psi = new ProcessStartInfo(adbExe, $"reverse tcp:{port} tcp:{port}")
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                using var p = Process.Start(psi)!;
                var output = p.StandardOutput.ReadToEndAsync();
                var error = p.StandardError.ReadToEndAsync();
                if (!p.WaitForExit(5000))
                {
                    p.Kill();
                    return (-1, UiText.T("ADB tardó demasiado en responder."));
                }
                return (p.ExitCode, (output.GetAwaiter().GetResult() + error.GetAwaiter().GetResult()).Trim());
            }

            var http = RunAdb(httpPort);
            if (http.exit != 0) return (false, $"ADB: {http.output}. {UiText.T("Autoriza la depuración USB en el móvil.")}");
            RunAdb(httpsPort);

            return (true, $"{UiText.T("Túnel USB activo. Abre el enlace en el navegador del teléfono.")} http://localhost:{httpPort}");
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }
}
