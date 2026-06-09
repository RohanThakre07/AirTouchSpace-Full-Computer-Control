// ---------------------------------------------------------------------------
// AirTouch Desktop — main entry point
//
// Hosts the React/Mediapipe hand-tracking UI inside a WebView and pairs it
// with a Python bridge child process that drives the real OS cursor via
// pyautogui. Both are coordinated natively in Dart — no Node, no browser.
// ---------------------------------------------------------------------------

import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';

import 'bridge/python_bridge.dart';
import 'bridge/websocket_bridge.dart';
import 'ui/bridge_panel.dart';
import 'ui/tracking_webview.dart';
import 'ui/bug_report_dialog.dart';
import 'utils/debug_logger.dart';

void main() {
  // Capture all Flutter framework errors
  FlutterError.onError = (FlutterErrorDetails details) {
    DebugLogger().logError(
      details.exceptionAsString(),
      error: details.exception,
      stackTrace: details.stack,
      tag: 'FLUTTER_FRAMEWORK',
    );
  };

  // Capture async errors
  PlatformDispatcher.instance.onError = (error, stack) {
    DebugLogger().logError(
      error.toString(),
      error: error,
      stackTrace: stack,
      tag: 'ASYNC_ERROR',
    );
    return true;
  };

  runApp(const AirTouchApp());
}

class AirTouchApp extends StatefulWidget {
  const AirTouchApp({super.key});

  @override
  State<AirTouchApp> createState() => _AirTouchAppState();
}

class _AirTouchAppState extends State<AirTouchApp> {
  final PythonBridge _py = PythonBridge();
  final WebSocketBridge _ws = WebSocketBridge();
  final GlobalKey<TrackingWebViewState> _webKey =
      GlobalKey<TrackingWebViewState>();
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    // Auto-launch the Python bridge after a short delay so the UI has
    // time to render before the (potentially slow) bridge process starts.
    // The bridge is required for the local Gemma brain and as a fallback
    // for cursor control when the native FFI handlers already handle the
    // primary path. By auto-launching, the user never has to think about
    // "Enable Control" → the bridge is already running when they toggle it.
    Future.delayed(const Duration(seconds: 2), _autoLaunchBridge);
  }

  Future<void> _autoLaunchBridge() async {
    final ok = await _py.start();
    if (ok) {
      final port = _py.port ?? 8000;
      _ws.setPort(port);
      await Future<void>.delayed(const Duration(milliseconds: 1400));
      await _ws.connect();
    }
  }

  @override
  void dispose() {
    _py.dispose();
    _ws.dispose();
    DebugLogger().dispose();
    super.dispose();
  }

  void _showBugReport() {
    // Use the navigator key to show dialog from the root navigator
    _navigatorKey.currentState?.push(
      DialogRoute<void>(
        context: _navigatorKey.currentContext!,
        builder: (ctx) => BugReportDialog(extraInfo: {
          'bridge_status': _py.status.name,
          'ws_status': _ws.status.name,
          'bridge_port': _py.port,
          'bridge_pid': _py.pid,
        }),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'AirTouch Desktop',
      debugShowCheckedModeBanner: false,
      navigatorKey: _navigatorKey,
      theme: ThemeData(
        brightness: Brightness.dark,
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: Colors.cyanAccent,
          brightness: Brightness.dark,
        ),
        scaffoldBackgroundColor: const Color(0xFF0A0A0A),
      ),
      home: Scaffold(
        body: SafeArea(
          child: Column(
            children: [
              // Top bar with bug report button
              Container(
                height: 40,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                decoration: BoxDecoration(
                  color: const Color(0xFF0B1220),
                  border: Border(
                    bottom: BorderSide(color: Colors.cyanAccent.withValues(alpha: 0.2)),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.bolt, color: Colors.cyanAccent, size: 20),
                        const SizedBox(width: 8),
                        Text('AirTouch Desktop',
                            style: Theme.of(context).textTheme.titleMedium
                                ?.copyWith(color: Colors.cyanAccent, fontWeight: FontWeight.w600)),
                      ],
                    ),
                    Row(
                      children: [
                        // Bug report button - always visible in top right
                        Tooltip(
                          message: 'View error logs & create bug report',
                          child: IconButton(
                            icon: const Icon(Icons.bug_report, color: Colors.redAccent, size: 22),
                            onPressed: _showBugReport,
                            style: IconButton.styleFrom(
                              backgroundColor: Colors.redAccent.withValues(alpha: 0.1),
                              foregroundColor: Colors.redAccent,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        // WebView reload button for debugging
                        Tooltip(
                          message: 'Reload WebView',
                          child: IconButton(
                            icon: const Icon(Icons.refresh, color: Colors.cyanAccent, size: 20),
                            onPressed: () => _webKey.currentState?.retry(),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              // Main content
              Expanded(
                child: Row(
                  children: [
                    Expanded(
                      child: Stack(
                        children: [
                          TrackingWebView(key: _webKey),
                        ],
                      ),
                    ),
                    BridgePanel(
                      pyBridge: _py,
                      wsBridge: _ws,
                      onLoadAsset: (path) => _webKey.currentState?.loadAsset(path),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
