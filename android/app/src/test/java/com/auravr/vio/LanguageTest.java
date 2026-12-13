package com.auravr.vio;

import java.util.Locale;
import org.junit.Test;
import static org.junit.Assert.*;

public class LanguageTest {
    @Test public void regionalLanguagesAndScripts() {
        assertEquals("pt-BR", I18n.resolve(Locale.forLanguageTag("pt-PT")));
        assertEquals("zh-Hans", I18n.resolve(Locale.forLanguageTag("zh-CN")));
        assertEquals("zh-Hant", I18n.resolve(Locale.forLanguageTag("zh-HK")));
        assertEquals("zh-Hant", I18n.resolve(Locale.forLanguageTag("zh-Hant-CN")));
        assertEquals("zh-Hans", I18n.resolve(Locale.forLanguageTag("zh-Hans-TW")));
        assertEquals("es", I18n.resolve(Locale.forLanguageTag("es-CO")));
        assertEquals("en", I18n.resolve(Locale.forLanguageTag("fi-FI")));
    }

    @Test public void unknownMessagesPassThrough() {
        assertEquals("\nOpenVINS 123 ", I18n.t("\nOpenVINS 123 "));
    }
}
