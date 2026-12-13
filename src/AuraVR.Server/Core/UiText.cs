using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AuraVR.Server.Core;

internal static class UiText
{
    private static volatile Dictionary<string, string> _messages = new();
    public static string Language { get; private set; } = "es";
    public static IReadOnlyDictionary<string, string> Languages { get; } =
        Read("languages") ?? new() { ["es"] = "Español" };

    private static Dictionary<string, string>? Read(string name)
    {
        try
        {
            var path = Path.Combine(AppContext.BaseDirectory, "wwwroot", "i18n", name + ".json");
            return JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(path));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    internal static string Resolve(string locale)
    {
        string[] parts = locale.Replace('_', '-').ToLowerInvariant().Split('-');
        return parts[0] switch
        {
            "zh" when parts.Contains("hans") => "zh-Hans",
            "zh" when parts.Any(x => x is "hant" or "tw" or "hk" or "mo") => "zh-Hant",
            "zh" => "zh-Hans",
            "pt" => "pt-BR",
            _ => Languages.ContainsKey(parts[0]) ? parts[0] : "en"
        };
    }

    public static void Select(string? saved)
    {
        string code = saved != null && Languages.ContainsKey(saved)
            ? saved : Resolve(CultureInfo.CurrentUICulture.Name);
        var messages = Read(code);
        Language = messages == null ? "es" : code;
        _messages = messages ?? new();
    }

    public static bool Has(string source) => _messages.ContainsKey(Regex.Replace(source.Trim(), @"\s+", " "));

    public static string T(string source)
    {
        var messages = _messages;
        if (messages.TryGetValue(source, out string? direct)) return direct;
        string trimmed = source.Trim();
        if (!messages.TryGetValue(Regex.Replace(trimmed, @"\s+", " "), out string? value)) return source;
        int start = source.IndexOf(trimmed, StringComparison.Ordinal);
        return source[..start] + value + source[(start + trimmed.Length)..];
    }
}
