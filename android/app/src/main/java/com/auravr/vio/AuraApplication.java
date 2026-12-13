package com.auravr.vio;

public final class AuraApplication extends android.app.Application {
    @Override public void onCreate() {
        super.onCreate();
        I18n.init(this);
    }
}
