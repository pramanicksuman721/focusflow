# ProGuard rules for FocusFlow.
# Release builds keep shrinking off, so these rules are only here for
# future use if minify is turned on.

# Keep the JavaScript bridge methods reachable from WebView.
-keepclassmembers class com.suman.focusflow.TimerBridge {
    @android.webkit.JavascriptInterface <methods>;
}
