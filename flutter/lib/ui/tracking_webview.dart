// ---------------------------------------------------------------------------
// TrackingWebView
//
// Hosts the built React UI from assets/web/index.html inside a WebView.
//
// We use `flutter_inappwebview` (not `webview_flutter`) because the latter
// has no Windows native binding — its `webview_flutter_windows` federation
// doesn't exist on pub.dev, so WebViewPlatform.instance was null on
// Windows. flutter_inappwebview ships `flutter_inappwebview_windows` 0.6.0
// which wraps WebView2 (Edge/Chromium).
//
// IMPORTANT (camera): WebView2 raises a PermissionRequested event for every
// getUserMedia call and DENIES it by default if no Dart-side
// `onPermissionRequest` handler is registered. The hand-tracking UI
// (MediaPipe + camera-check.html) calls `navigator.mediaDevices.getUserMedia`
// at boot, so the camera silently failed before we added the handler below.
//
// On Windows the asset bundle is copied to the user data dir (the plugin
// doesn't have a "loadFlutterAsset" helper, so we extract the assets
// directory to a real path on disk and load via file://). file:// is a
// "potentially trustworthy" origin in Chromium, so isSecureContext is true
// and getUserMedia is reachable from the bundled pages.
// ---------------------------------------------------------------------------

import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../native/mouse_controller.dart';
import '../utils/debug_logger.dart';

class TrackingWebView extends StatefulWidget {
  const TrackingWebView({super.key});

  @override
  State<TrackingWebView> createState() => TrackingWebViewState();
}

class TrackingWebViewState extends State<TrackingWebView> {
  InAppWebViewController? _controller;
  bool _ready = false;
  Object? _loadError;
  final List<String> _consoleLog = [];
  String? _webRootPath;
  String? _initialFile;
  WebViewEnvironment? _env;
  // Set to true once the initial index.html (or whichever page initialFile
  // pointed at) finishes loading. Used to gate loadAsset() so an external
  // caller (e.g. the diagnostic auto-load in main.dart) cannot ask WebView2
  // to navigate while the previous load is still in flight — on Windows the
  // second loadFile call can be silently dropped in that race window.
  bool _firstLoadDone = false;
  bool get firstLoadDone => _firstLoadDone;

  String _fileUrl(String path) => Uri.file(path).toString();

  @override
  void initState() {
    super.initState();
    _init();
  }

  /// Load a different bundled asset (e.g. the camera diagnostic page) into
  /// the WebView. Public so the side panel can call it from a button.
  ///
  /// Waits up to ~5s for the initial load to finish before issuing the
  /// navigation — WebView2 on Windows can silently drop a `loadFile` call
  /// that overlaps a pending navigation, which would leave the spinner
  /// stuck forever.
  Future<void> loadAsset(String assetPath) async {
    final c = _controller;
    final root = _webRootPath;
    if (c == null || root == null) return;
    // Wait briefly for the initial page to settle so the navigation isn't
    // dropped. We poll because the InAppWebViewController doesn't expose a
    // "load complete" Future.
    var waited = 0;
    while (!_firstLoadDone && waited < 5000) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
      waited += 100;
    }
    final rel = assetPath.startsWith('assets/web/')
        ? assetPath.substring('assets/web/'.length)
        : assetPath;
    final file = File(p.join(root, rel.replaceAll('/', Platform.pathSeparator)));
    if (!await file.exists()) {
      debugPrint('[TrackingWebView] asset not found on disk: ${file.path}');
      return;
    }
    if (mounted) setState(() => _ready = false);
    final url = _fileUrl(file.path);
    await c.loadUrl(urlRequest: URLRequest(url: WebUri(url)));
  }

  Future<void> _init() async {
    try {
      // ----- WebView2 environment with media-friendly Chromium switches.
      // These switches are what make camera reliably work from a file:// URL
      // inside WebView2:
      //   --autoplay-policy=no-user-gesture-required  → video.play() with the
      //       MediaStream srcObject works without a click.
      //   --use-fake-ui-for-media-stream             → suppresses the native
      //       Chromium permission prompt (we already grant via Dart). Without
      //       this WebView2 still asks the host even after our GRANT response,
      //       and the host has no UI to answer.
      //   --enable-features=AutoplayIgnoresWebAudio  → ditto for any audio.
      // We keep userDataFolder in a stable per-user location so the camera
      // permission grant survives across launches (otherwise WebView2
      // re-prompts every cold start).
      try {
        final docs = await getApplicationSupportDirectory();
        final udf = Directory(p.join(docs.path, 'webview2'));
        if (!await udf.exists()) await udf.create(recursive: true);
        _env = await WebViewEnvironment.create(
          settings: WebViewEnvironmentSettings(
            userDataFolder: udf.path,
            // NOTE: do NOT pass --use-fake-ui-for-media-stream — it makes
            // WebView2 return a synthetic rolling-pattern camera, which
            // hides real device failures. We keep the real prompt path,
            // but our onPermissionRequest handler GRANTs immediately so
            // the user never sees a WebView2 prompt UI (which would be
            // un-answerable inside an embedded webview anyway).
            additionalBrowserArguments:
                '--autoplay-policy=no-user-gesture-required '
                '--enable-features=AutoplayIgnoresWebAudio',
          ),
        );
        debugPrint('[TrackingWebView] WebView2 env ready at ${udf.path}');
      } catch (envErr) {
        // Falling back to the default environment is fine — camera may
        // re-prompt but it will still work via our onPermissionRequest.
        debugPrint(
            '[TrackingWebView] WebView2 env init failed, using default: $envErr');
        _env = null;
      }

      // Extract the bundled assets/web/ directory to a real on-disk path.
      // flutter_inappwebview on Windows has no "loadFlutterAsset" helper;
      // loading a file:// URL is the supported way.
      final webRoot = await _extractWebAssets();
      _webRootPath = webRoot;
      // Load the main React app by default. Set
      // --dart-define=AIRTOUCH_START_AT=diagnostic to load the camera check page first.
      const startAt = String.fromEnvironment('AIRTOUCH_START_AT',
          defaultValue: 'airtouch');
      final entryName =
          startAt == 'diagnostic' ? 'camera-check.html' : 'index.html';
      final entry = File(p.join(webRoot, entryName));
      if (!await entry.exists()) {
        // fall back to whatever exists
        final fallback = File(p.join(webRoot, 'index.html'));
        if (!await fallback.exists()) {
          throw StateError('No entry page extracted at ${entry.path}');
        }
        _initialFile = fallback.path;
      } else {
        _initialFile = entry.path;
      }
      debugPrint('[TrackingWebView] initialFile = $_initialFile');
      if (mounted) setState(() {}); // rebuild now that env + asset are ready
    } catch (e, st) {
      debugPrint('[TrackingWebView] asset extract failed: $e\n$st');
      if (mounted) setState(() => _loadError = e);
    }
  }

  /// Materialize `assets/web/*` from the Flutter asset bundle into the OS
  /// temp dir. We extract EVERY file under `assets/web/` so the relative
  /// `assets/index-*.js` reference in index.html can be resolved.
  ///
  /// Uses the public AssetManifest API (Flutter 3.7+). Older code parsed
  /// `AssetManifest.json` directly, which Flutter 3.16+ no longer ships
  /// (it was replaced by AssetManifest.bin). On the new format the regex
  /// parse silently returned zero matches and the React bundle's JS/CSS
  /// never made it to disk — the WebView loaded index.html but couldn't
  /// resolve `./assets/index-*.js`, so the camera UI never started.
  Future<String> _extractWebAssets() async {
    final tmp = await getTemporaryDirectory();
    final root = Directory(p.join(tmp.path, 'airtouch-web'));
    if (!await root.exists()) {
      await root.create(recursive: true);
    }

    final manifest = await AssetManifest.loadFromAssetBundle(rootBundle);
    final webKeys = manifest
        .listAssets()
        .where((k) => k.startsWith('assets/web/'))
        .toList();
    if (webKeys.isEmpty) {
      throw StateError(
          'No assets/web/* keys in AssetManifest — check pubspec.yaml.');
    }

    var written = 0;
    for (final key in webKeys) {
      final rel = key.substring('assets/web/'.length);
      if (rel.isEmpty) continue; // directory entry, no file
      final out = File(p.join(root.path, rel.replaceAll('/', Platform.pathSeparator)));
      await out.parent.create(recursive: true);
      try {
        final bytes = await rootBundle.load(key);
        await out.writeAsBytes(bytes.buffer.asUint8List(), flush: true);
        written++;
      } catch (e) {
        debugPrint('[TrackingWebView] could not extract $key: $e');
      }
    }
    debugPrint(
        '[TrackingWebView] extracted $written file(s) from assets/web/ to ${root.path}');
    return root.path;
  }

  /// Public retry hook for the "Initializing…" recovery button.
  Future<void> retry() async {
    setState(() {
      _loadError = null;
      _ready = false;
    });
    await _init();
  }

  /// Run on every [onLoadStop] for index.html to catch render failures.
  void _runComprehensiveProbe(InAppWebViewController c) {
    // Immediate probe — checks React render status, our error catcher,
    // and any boot messages.
    c.evaluateJavascript(source: r'''
      (function(){
        var root = document.getElementById('root');
        var hasChildren = root && root.children && root.children.length > 0;
        var errors = window.__renderErrors || [];
        var errBox = document.getElementById('__airtouch_errbox');
        var errBoxVisible = errBox && errBox.style.display !== 'none';
        console.log('[PROBE] root=' + !!root + ' hasChildren=' + hasChildren
          + ' errors=' + errors.length
          + ' errBoxVisible=' + errBoxVisible);
        if (errors.length > 0) {
          for (var i = 0; i < errors.length; i++) {
            var e = errors[i];
            console.log('[PROBE-ERR-' + i + '] ' + (e.msg||'') + ' | ' + (e.stack||'').slice(0,300));
          }
        }
        if (root && root.innerHTML) {
          console.log('[PROBE-HTML] ' + root.innerHTML.slice(0, 800));
        }
      })();
    ''');
    // Delayed re-check after 1.5s (React may hydrate asynchronously).
    Future.delayed(const Duration(milliseconds: 1500), () {
      if (mounted && _controller != null) {
        _controller!.evaluateJavascript(source: r'''
          (function(){
            var root = document.getElementById('root');
            var hasChildren = root && root.children && root.children.length > 0;
            var errors = window.__renderErrors || [];
            var body = document.body ? document.body.innerText.slice(0, 300) : '';
            console.log('[PROBE-DELAYED] root=' + !!root + ' hasChildren=' + hasChildren
              + ' errors=' + errors.length
              + ' body="' + body.replace(/"/g,'\\"') + '"');
            if (!hasChildren && errors.length > 0) {
              // Print full error details
              for (var i = 0; i < errors.length; i++) {
                var e = errors[i];
                console.log('[PROBE-ERR-FULL-' + i + '] msg=' + (e.msg||'')
                  + ' stack=' + (e.stack||'').slice(0,500));
              }
            }
          })();
        ''');
      }
    });
    // Final re-check after 5s (catches late-breaking errors).
    Future.delayed(const Duration(milliseconds: 5000), () {
      if (mounted && _controller != null) {
        _controller!.evaluateJavascript(source: r'''
          (function(){
            var root = document.getElementById('root');
            var hasChildren = root && root.children && root.children.length > 0;
            var errors = window.__renderErrors || [];
            console.log('[PROBE-FINAL] root=' + !!root + ' hasChildren=' + hasChildren
              + ' errors=' + errors.length);
            if (errors.length > 0) {
              for (var i = 0; i < errors.length; i++) {
                var e = errors[i];
                console.log('[PROBE-ERR-' + i + '] msg=' + (e.msg||'')
                  + ' time=' + (e.time ? new Date(e.time).toISOString().slice(11,19) : '?'));
              }
            }
          })();
        ''');
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loadError != null) {
      return _errorView(_loadError!);
    }
    if (_initialFile == null) {
      return const ColoredBox(
        color: Color(0xFF0A0A0A),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(color: Colors.cyanAccent),
              SizedBox(height: 12),
              Text('Extracting web assets…',
                  style: TextStyle(color: Colors.white70)),
            ],
          ),
        ),
      );
    }
    return Stack(
      children: [
        InAppWebView(
          // Use initialUrlRequest with a file:// URL — initialFile has
          // known issues firing onLoadStop and onConsoleMessage on
          // flutter_inappwebview_windows 0.6.0. The forward-slash form
          // is required (Windows backslashes break URL parsing).
          initialUrlRequest: URLRequest(
            url: WebUri(_fileUrl(_initialFile!)),
          ),
          webViewEnvironment: _env,
          initialSettings: InAppWebViewSettings(
            javaScriptEnabled: true,
            javaScriptCanOpenWindowsAutomatically: true,
            // Required for getUserMedia inside MediaPipe + the camera diag
            // page to start without a click ceremony.
            mediaPlaybackRequiresUserGesture: false,
            transparentBackground: false,
            // Edge/Chromium DevTools — open with Ctrl+Shift+I in the
            // WebView. Helps debug camera failures live in the shipped app.
            isInspectable: true,
            // WebView2 default context menu fights camera previews and is
            // mostly useless in an embedded app — disable it.
            disableContextMenu: true,
            // Prevent stray pinch/zoom states that hide the WebView chrome.
            supportZoom: false,
            // Allow file access from file URLs (needed for local assets)
            allowFileAccessFromFileURLs: true,
            allowUniversalAccessFromFileURLs: true,
            userAgent:
                'Mozilla/5.0 (AirTouchDesktop/${Platform.operatingSystem}) '
                'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          ),
          onWebViewCreated: (c) {
            _controller = c;
            // On Windows, `onLoadStop` for the initialFile sometimes does
            // not fire (flutter_inappwebview_windows 0.6.0 quirk). Flip
            // `_ready` here once the platform view is created so the
            // "Loading…" overlay doesn't permanently block the camera.
            if (mounted) {
              setState(() {
                _ready = true;
                _firstLoadDone = true;
              });
            }
            // Register a host-side handler so the camera-check page can
            // report its final getUserMedia outcome directly to the
            // Flutter process (more reliable than onConsoleMessage on
            // flutter_inappwebview_windows 0.6.0).
            c.addJavaScriptHandler(
              handlerName: 'cameraResult',
              callback: (args) {
                // ignore: avoid_print
                print('[CAMERA-RESULT] ${args.isNotEmpty ? args.first : ""}');
                return {'received': true};
              },
            );
            // Native mouse control handlers — called from the React WebView
            // via window.flutter_inappwebview.callHandler('nativeMouseMove', ...).
            // These bypass the Python bridge entirely, using direct Win32 FFI
            // (SetCursorPos / mouse_event), so they work immediately without
            // needing Python or pyautogui.
            c.addJavaScriptHandler(
              handlerName: 'nativeMouseMove',
              callback: (args) {
                if (args.length >= 2) {
                  final nx = (args[0] as num).toDouble();
                  final ny = (args[1] as num).toDouble();
                  MouseController.moveNormalized(nx, ny);
                }
                return {'received': true};
              },
            );
            c.addJavaScriptHandler(
              handlerName: 'nativeMouseClick',
              callback: (args) {
                final button = args.isNotEmpty ? args[0]?.toString() ?? 'left' : 'left';
                MouseController.click(button);
                return {'received': true};
              },
            );
            c.addJavaScriptHandler(
              handlerName: 'nativeMouseDoubleClick',
              callback: (args) {
                MouseController.doubleClick();
                return {'received': true};
              },
            );
            c.addJavaScriptHandler(
              handlerName: 'nativeMouseScroll',
              callback: (args) {
                final dy = args.isNotEmpty ? (args[0] as num).toDouble() : 0.0;
                final dx = args.length > 1 ? (args[1] as num).toDouble() : 0.0;
                MouseController.scroll(dy, dx);
                return {'received': true};
              },
            );
          },
          onLoadStart: (c, url) {
            // Don't reset _ready when the initial load starts — the
            // overlay would re-cover the WebView and we'd never see the
            // page on Windows.
          },
          onLoadStop: (c, url) {
            if (mounted) {
              setState(() {
                _ready = true;
                _firstLoadDone = true;
              });
            }
            // ignore: avoid_print
            print('[TrackingWebView] onLoadStop url=$url');
            // For index.html, probe whether the React root actually mounted
            // and surface any window-level errors so we can diagnose blank
            // pages without devtools.
            final urlStr = url?.toString() ?? '';
            if (urlStr.endsWith('index.html')) {
              _runComprehensiveProbe(c);
            }
          },
          onProgressChanged: (c, progress) {
            if (progress >= 100 && mounted && !_ready) {
              setState(() {
                _ready = true;
                _firstLoadDone = true;
              });
            }
          },
          onReceivedError: (c, req, err) {
            debugPrint('[InAppWebView error] ${err.description} $req');
            DebugLogger().logError(
              'WebView error: ${err.description}',
              error: err,
              tag: 'WEBVIEW_ERROR',
            );
            if (mounted) setState(() => _loadError = err.description);
          },
          onReceivedHttpError: (c, req, resp) {
            debugPrint('[InAppWebView http error] ${resp.statusCode} $req');
            DebugLogger().log(
              'HTTP error: ${resp.statusCode} ${req.url}',
              level: LogLevel.warning,
              tag: 'WEBVIEW_HTTP',
            );
          },
          // CRITICAL: WebView2 fires PermissionRequested for every
          // getUserMedia call and DENIES it unless the host responds. We
          // grant camera + microphone unconditionally because the user has
          // already opted in by launching AirTouch (the OS-level prompt
          // still appears the first time, via the camera capability the
          // app inherits from the user's Windows account).
          onPermissionRequest: (controller, request) async {
            final wants = request.resources;
            final isMedia = wants.any((r) =>
                r == PermissionResourceType.CAMERA ||
                r == PermissionResourceType.MICROPHONE ||
                r == PermissionResourceType.CAMERA_AND_MICROPHONE);
            // Use print() not debugPrint() so this survives release mode.
            // Camera failures are the #1 support issue — always log them.
            // ignore: avoid_print
            print(
                '[InAppWebView permission] origin=${request.origin} '
                'resources=$wants -> ${isMedia ? "GRANT" : "DENY"}');
            return PermissionResponse(
              resources: wants,
              action: isMedia
                  ? PermissionResponseAction.GRANT
                  : PermissionResponseAction.DENY,
            );
          },
          onConsoleMessage: (c, msg) {
            // ignore: avoid_print
            print('[WebView console] ${msg.message}');
            // Also log to our debug logger for bug reports
            DebugLogger().log(msg.message, level: LogLevel.info, tag: 'WEBVIEW_CONSOLE');
            if (mounted) {
              setState(() {
                _consoleLog.add(msg.message);
                if (_consoleLog.length > 50) {
                  _consoleLog.removeRange(0, _consoleLog.length - 50);
                }
              });
            }
          },
        ),
        if (!_ready)
          Positioned(
            // Tiny corner indicator instead of a full overlay — never block
            // the WebView so the user can see the camera page rendering
            // even while we wait for onLoadStop on Windows.
            right: 8,
            top: 8,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.55),
                borderRadius: BorderRadius.circular(12),
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    width: 10,
                    height: 10,
                    child: CircularProgressIndicator(
                        strokeWidth: 2, color: Colors.cyanAccent),
                  ),
                  SizedBox(width: 6),
                  Text('loading…',
                      style: TextStyle(color: Colors.white70, fontSize: 10)),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _errorView(Object err) {
    return Container(
      color: const Color(0xFF0A0A0A),
      padding: const EdgeInsets.all(24),
      alignment: Alignment.center,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.error_outline, color: Colors.amberAccent, size: 40),
          const SizedBox(height: 12),
          const Text('Failed to load AirTouch UI',
              style: TextStyle(color: Colors.white, fontSize: 16)),
          const SizedBox(height: 8),
          Text('$err',
              style: const TextStyle(color: Colors.white60, fontSize: 11),
              textAlign: TextAlign.center),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () => retry(),
            icon: const Icon(Icons.refresh, size: 14),
            label: const Text('Retry'),
          ),
        ],
      ),
    );
  }
}
