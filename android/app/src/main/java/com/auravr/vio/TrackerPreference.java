// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

/** Preserve an existing calibration unless the user explicitly chose ARCore. */
final class TrackerPreference {
    private TrackerPreference() {}
    static boolean chooseAr(boolean supported, boolean calibrated, String preference) {
        return supported && ("arcore".equals(preference) || (preference.isEmpty() && !calibrated));
    }
}
