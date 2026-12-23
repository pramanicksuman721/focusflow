package com.suman.focusflow;

/** Tracks whether MainActivity is on screen. */
final class AppVisibility {

    private static volatile boolean foreground = false;

    private AppVisibility() {
    }

    static void setForeground(boolean value) {
        foreground = value;
    }

    static boolean isForeground() {
        return foreground;
    }
}
