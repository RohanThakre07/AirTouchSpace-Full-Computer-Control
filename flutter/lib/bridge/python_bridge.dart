// ---------------------------------------------------------------------------
// PythonBridge
//
// Spawns `airtouch_bridge.py` as a child process and tails its stdout/stderr
// into an in-memory log. The bridge is the OS-level half of AirTouch — it
// uses pyautogui to drive the real desktop cursor, keyboard, and scroll.
//
// The child process listens on ws://127.0.0.1:8000. The Dart side talks to
// it over WebSocket (see websocket_bridge.dart) and never directly over HTTP
// to /api/bridge/* (those endpoints only existed in the Node dev server).
// ---------------------------------------------------------------------------

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../utils/debug_logger.dart';

enum BridgeProcessStatus { unknown, stopped, starting, running, error }

class PythonResolution {
  final bool available;
  final String? command;
  final String? version;
  final String? detail;
  const PythonResolution({required this.available, this.command, this.version, this.detail});
}

class PythonBridge {
  Process? _proc;
  final List<String> _logTail = <String>[];
  static const int _maxTail = 200;

  BridgeProcessStatus _status = BridgeProcessStatus.unknown;
  BridgeProcessStatus get status => _status;

  Stream<BridgeProcessStatus> get statusStream => _statusController.stream;
  final StreamController<BridgeProcessStatus> _statusController =
      StreamController.broadcast();

  int? get pid => _proc?.pid;

  /// The port the bridge was last started on. Updated when [start] picks
  /// a free port (so the WebSocket side can connect to the same one).
  int? get port => _activePort;
  int? _activePort;

  List<String> get logTail => List.unmodifiable(_logTail);

  Stream<List<String>> get logStream => _logController.stream;
  final StreamController<List<String>> _logController = StreamController.broadcast();

  // -- Python interpreter discovery ---------------------------------------

  /// On Windows, try `python`, `python3`, then `py`. On POSIX, `python3` then
  /// `python`. The user can override with the AIRTOUCH_PYTHON env var, which
  /// the bridge script's launcher also honors.
  static List<String> _candidateCommands() {
    if (Platform.environment['AIRTOUCH_PYTHON'] != null &&
        Platform.environment['AIRTOUCH_PYTHON']!.isNotEmpty) {
      return [Platform.environment['AIRTOUCH_PYTHON']!];
    }
    if (Platform.isWindows) {
      return ['python', 'python3', 'py'];
    }
    return ['python3', 'python'];
  }

  static Future<PythonResolution> resolvePython() async {
    for (final cmd in _candidateCommands()) {
      try {
        final result = await Process.run(cmd, ['--version'], runInShell: false);
        if (result.exitCode == 0) {
          final out = (result.stdout.toString() + result.stderr.toString()).trim();
          final version = out.split(RegExp(r'\r?\n')).last;
          return PythonResolution(available: true, command: cmd, version: version);
        }
      } catch (_) {
        // try next candidate
      }
    }
    return const PythonResolution(
      available: false,
      detail:
          'No Python interpreter (python / python3 / py) found on PATH. '
          'Install Python 3.9+ from python.org and restart the app.',
    );
  }

  // -- Script path resolution --------------------------------------------

  /// The Python bridge is shipped in two places:
  ///   1. As a packaged asset (`python_runtime/airtouch_bridge.py`).
  ///   2. As a per-user copy in the OS temp dir (so it has a stable path
  ///      for re-launches and avoids re-extracting on every start).
  /// We prefer the per-user copy if it exists; otherwise we extract the
  /// asset on first launch.
  Future<String> _ensureBridgeScript() async {
    final tmp = await getTemporaryDirectory();
    final dir = Directory(p.join(tmp.path, 'airtouch-bridge'));
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    final target = File(p.join(dir.path, 'airtouch_bridge.py'));

    // Always extract from the bundled asset on every start. The script is
    // a few KB and this guarantees the user is always running the version
    // that shipped with the app — never a stale copy from a previous
    // build. A stale temp copy is the #1 source of "the new behavior
    // didn't take effect" reports during development.
    final bundled = await rootBundle.loadString('python_runtime/airtouch_bridge.py');
    await target.writeAsString(bundled, flush: true);
    return target.path;
  }

  // -- Lifecycle --------------------------------------------------------

  Future<bool> start() async {
    if (_status == BridgeProcessStatus.starting ||
        _status == BridgeProcessStatus.running) {
      return _status == BridgeProcessStatus.running;
    }

    _setStatus(BridgeProcessStatus.starting);
    _appendLog('[host] start requested at ${DateTime.now().toIso8601String()}');

    final py = await resolvePython();
    if (!py.available || py.command == null) {
      _setStatus(BridgeProcessStatus.error);
      _appendLog('[host] ${py.detail ?? "python not found"}');
      return false;
    }
    _appendLog('[host] using ${py.command} ${py.version ?? ""}');

    String scriptPath;
    try {
      scriptPath = await _ensureBridgeScript();
      _appendLog('[host] bridge script: $scriptPath');
    } catch (e) {
      _setStatus(BridgeProcessStatus.error);
      _appendLog('[host] could not prepare bridge script: $e');
      return false;
    }

    // Find a free port by actually binding and holding it until Python starts.
    // This prevents the race condition where _canBind succeeds but Python fails.
    int port = 8000;
    ServerSocket? heldSocket;
    for (int p = 8000; p <= 8019; p++) {
      try {
        heldSocket = await ServerSocket.bind(InternetAddress.loopbackIPv4, p);
        port = p;
        _appendLog('[host] reserved port $port');
        break;
      } catch (_) {
        _appendLog('[host] port $p busy, trying next');
      }
    }
    _activePort = port;
    _appendLog('[host] targeting ws port $port');

    try {
      // Release the held socket so Python can bind to it
      await heldSocket?.close();
      heldSocket = null;

      // Use normal mode (not detached) so we can properly capture stdout/stderr
      final proc = await Process.start(
        py.command!,
        [scriptPath, '--bridge', '--port', '$port'],
        mode: ProcessStartMode.normal,
        runInShell: false,
      );
      _proc = proc;

      // Single listener on stdout (a Stream may only have one subscriber).
      // We capture lines here AND use onDone as a proxy for process death.
      proc.stdout.listen(
        (chunk) {
          final s = utf8.decode(chunk, allowMalformed: true);
          for (final line in s.split(RegExp(r'\r?\n'))) {
            if (line.isNotEmpty) _appendLog(line);
          }
        },
        onDone: () {
          if (_status == BridgeProcessStatus.running) {
            _appendLog('[host] bridge stdout closed unexpectedly');
            _setStatus(BridgeProcessStatus.stopped);
          }
        },
        onError: (error) {
          _appendLog('[host] stdout error: $error');
        },
        cancelOnError: true,
      );
      proc.stderr.listen((chunk) {
        final s = utf8.decode(chunk, allowMalformed: true);
        for (final line in s.split(RegExp(r'\r?\n'))) {
          if (line.isNotEmpty) _appendLog(line);
        }
      }, onError: (error) {
        _appendLog('[host] stderr error: $error');
      }, cancelOnError: true);

      _appendLog('[host] spawned pid=${proc.pid}');

      proc.exitCode.then((code) {
        if (_proc == proc) {
          _proc = null;
        }
        if (_status == BridgeProcessStatus.starting ||
            _status == BridgeProcessStatus.running) {
          _appendLog('[host] bridge exited with code $code');
          _setStatus(code == 0
              ? BridgeProcessStatus.stopped
              : BridgeProcessStatus.error);
        }
      });

      // Give the bridge ~1.5s to bind before reporting running. If it
      // crashes during that window, stderr will already have the traceback
      // in the log and the next status read will reflect stopped.
      Timer(const Duration(milliseconds: 1500), () {
        if (_status == BridgeProcessStatus.starting) {
          _setStatus(BridgeProcessStatus.running);
        }
      });

      return true;
    } catch (e) {
      _setStatus(BridgeProcessStatus.error);
      _appendLog('[host] spawn failed: $e');
      return false;
    }
  }

  /// Quick TCP probe to see if a port is free. We bind and immediately
  /// close — if it succeeds, the port is bindable right now.
  static Future<bool> _canBind(int port) async {
    try {
      final socket = await ServerSocket.bind(InternetAddress.loopbackIPv4, port);
      await socket.close();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> stop() async {
    final proc = _proc;
    if (proc == null) {
      _setStatus(BridgeProcessStatus.stopped);
      return;
    }
    _appendLog('[host] stopping pid=${proc.pid}');
    try {
      // On Windows, pyautogui doesn't trap signals; the child only exits on
      // hard kill. Try a graceful close first, then force-kill.
      proc.kill(ProcessSignal.sigterm);
    } catch (_) {}
    await Future<void>.delayed(const Duration(milliseconds: 250));
    try {
      proc.kill(ProcessSignal.sigkill);
    } catch (_) {}
    _proc = null;
    _setStatus(BridgeProcessStatus.stopped);
    _appendLog('[host] stopped');
  }

  Future<void> dispose() async {
    await stop();
    await _logController.close();
    await _statusController.close();
  }

  // -- Internals --------------------------------------------------------

  void _setStatus(BridgeProcessStatus s) {
    if (_status == s) return;
    _status = s;
    if (!_statusController.isClosed) {
      _statusController.add(s);
    }
  }

  void _appendLog(String line) {
    _logTail.add(line);
    if (_logTail.length > _maxTail) {
      _logTail.removeRange(0, _logTail.length - _maxTail);
    }
    _logController.add(List.unmodifiable(_logTail));
    // Also log to debug logger
    final level = line.toLowerCase().contains('error') || line.toLowerCase().contains('failed')
        ? LogLevel.error
        : line.toLowerCase().contains('warn')
            ? LogLevel.warning
            : LogLevel.info;
    DebugLogger().log(line, level: level, tag: 'PYTHON_BRIDGE');
  }
}
