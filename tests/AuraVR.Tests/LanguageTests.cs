using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class LanguageTests
{
    [Theory]
    [InlineData("es-CO", "es")]
    [InlineData("en-US", "en")]
    [InlineData("fr-FR", "fr")]
    [InlineData("pt-PT", "pt-BR")]
    [InlineData("zh-CN", "zh-Hans")]
    [InlineData("zh-Hans-TW", "zh-Hans")]
    [InlineData("zh-Hant-CN", "zh-Hant")]
    [InlineData("zh-HK", "zh-Hant")]
    [InlineData("zh_TW", "zh-Hant")]
    [InlineData("fi-FI", "en")]
    public void SystemLanguageResolvesToBundledCatalog(string system, string code)
    {
        Assert.Equal(12, UiText.Languages.Count);
        Assert.Equal(code, UiText.Resolve(system));
        Assert.True(UiText.Languages.ContainsKey(code));
    }
}
