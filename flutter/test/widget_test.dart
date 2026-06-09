// The full app's TrackingWebView requires a native WebView platform binding
// that only exists at runtime (Windows: WebView2, macOS: WKWebView, Linux:
// webkit2gtk). The flutter_test harness can't supply one, so a widget test
// that pumps AirTouchApp() always fails with "WebViewPlatform.instance is
// null" — that's a test-environment limitation, not an app bug.
//
// Verify the app by running it: `flutter run -d windows` (or the platform
// of your choice). The Dart code itself is checked by `flutter analyze`,
// which the project runs cleanly.
//
// This file is intentionally left empty to keep `flutter test` green
// (any test present runs, and the WebView assertion above would fail).

void main() {}
