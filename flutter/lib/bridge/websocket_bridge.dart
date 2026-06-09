// ---------------------------------------------------------------------------
// WebSocketBridge
//
// Thin client for the AirTouch Python bridge. The bridge speaks a simple
// JSON-over-WebSocket protocol on ws://127.0.0.1:8000.
//
// Outbound (app -> bridge) action shapes, from airtouch_bridge.py:
//   { action: "check_permissions" }
//   { action: "move",  x: <0..1>, y: <0..1> }
//   { action: "click", button: "left" | "right" }
//   { action: "keypress", key: <string> }
//   { action: "write", text: <string> }
//   { action: "scroll", dy: <float>, dx: <float> }
//   { action: "zoom", zoom: <float> }
//
// Inbound (bridge -> app) message types:
//   { type: "permission_status", status, detail, os }
//   { type: "gemma_response", text }
// ---------------------------------------------------------------------------

import 'dart:async';
import 'dart:convert';

import 'package:web_socket_channel/web_socket_channel.dart';
import 'package:web_socket_channel/status.dart' as ws_status;

import '../utils/debug_logger.dart';

enum WsBridgeStatus { disconnected, connecting, connected }

class WsBridgeMessage {
  final String type; // "permission_status" | "gemma_response" | other
  final Map<String, dynamic> raw;
  const WsBridgeMessage({required this.type, required this.raw});
}

class WebSocketBridge {
  WebSocketChannel? _ch;
  WsBridgeStatus _status = WsBridgeStatus.disconnected;
  WsBridgeStatus get status => _status;

  final StreamController<WsBridgeStatus> _statusCtrl =
      StreamController<WsBridgeStatus>.broadcast();
  Stream<WsBridgeStatus> get statusStream => _statusCtrl.stream;

  final StreamController<WsBridgeMessage> _msgCtrl =
      StreamController<WsBridgeMessage>.broadcast();
  Stream<WsBridgeMessage> get messages => _msgCtrl.stream;

  final String host;
  int port;
  WebSocketBridge({this.host = '127.0.0.1', this.port = 8000});

  /// Update the target port before calling [connect]. Used by the panel
  /// to point at whichever port the bridge actually bound to (it may pick
  /// 8001..8009 if 8000 is in TIME_WAIT from a prior session).
  void setPort(int newPort) {
    if (port == newPort) return;
    port = newPort;
  }

  Future<void> connect() async {
    if (_status == WsBridgeStatus.connected ||
        _status == WsBridgeStatus.connecting) {
      return;
    }
    _setStatus(WsBridgeStatus.connecting);
    DebugLogger().log('Connecting to WebSocket at ws://$host:$port', tag: 'WS_BRIDGE');
    try {
      final uri = Uri.parse('ws://$host:$port');
      final ch = WebSocketChannel.connect(uri);
      _ch = ch;

      // Wait for the TCP+upgrade handshake to actually complete before we
      // report connected. `ready` is the IOWebSocketChannel's future that
      // resolves on a successful upgrade (or throws on failure). Without
      // this we were flipping to connected synchronously, which let the
      // UI send "check_permissions" before the socket was usable.
      try {
        await ch.ready;
      } catch (e) {
        _ch = null;
        DebugLogger().logError('WebSocket handshake failed', error: e, tag: 'WS_BRIDGE');
        _setStatus(WsBridgeStatus.disconnected);
        return;
      }
      _setStatus(WsBridgeStatus.connected);
      DebugLogger().log('WebSocket connected', tag: 'WS_BRIDGE');

      // Send an immediate permission check, just like the React useBridge hook
      // does on open. The bridge answers with {type: "permission_status"}.
      sendAction('check_permissions');

      ch.stream.listen(
        (event) {
          if (event is String) {
            try {
              final m = json.decode(event) as Map<String, dynamic>;
              final type = (m['type'] as String?) ?? 'unknown';
              DebugLogger().log('WS message received: $type', tag: 'WS_BRIDGE');
              _msgCtrl.add(WsBridgeMessage(type: type, raw: m));
            } catch (e) {
              DebugLogger().logWarning('Malformed WS message: $event', tag: 'WS_BRIDGE');
            }
          }
        },
        onError: (error) {
          DebugLogger().logError('WebSocket error', error: error, tag: 'WS_BRIDGE');
          _setStatus(WsBridgeStatus.disconnected);
        },
        onDone: () {
          DebugLogger().log('WebSocket closed', tag: 'WS_BRIDGE');
          _setStatus(WsBridgeStatus.disconnected);
        },
        cancelOnError: true,
      );
    } catch (e) {
      DebugLogger().logError('WebSocket connect failed', error: e, tag: 'WS_BRIDGE');
      _setStatus(WsBridgeStatus.disconnected);
    }
  }

  void sendAction(String action, [Map<String, dynamic> data = const {}]) {
    final ch = _ch;
    if (ch == null) {
      DebugLogger().logWarning('sendAction called but no connection', tag: 'WS_BRIDGE');
      return;
    }
    DebugLogger().log('WS send: $action ${data.isNotEmpty ? data : ''}', tag: 'WS_BRIDGE');
    if (action == 'check_permissions') {
      // Bridge accepts both {action: ...} and bare {action: ...} for this one.
      ch.sink.add(json.encode({'action': 'check_permissions'}));
      return;
    }
    ch.sink.add(json.encode({'action': action, ...data}));
  }

  void move(double xNorm, double yNorm) =>
      sendAction('move', {'x': xNorm, 'y': yNorm});
  void click([String button = 'left']) => sendAction('click', {'button': button});
  void keypress(String key) => sendAction('keypress', {'key': key});
  void write(String text) => sendAction('write', {'text': text});
  void scroll({required double dy, double dx = 0}) =>
      sendAction('scroll', {'dy': dy, 'dx': dx});
  void zoom(double zoom) => sendAction('zoom', {'zoom': zoom});
  void queryBrain(String prompt) => sendAction('query_brain', {'prompt': prompt});

  Future<void> disconnect() async {
    final ch = _ch;
    _ch = null;
    _setStatus(WsBridgeStatus.disconnected);
    DebugLogger().log('WebSocket disconnect requested', tag: 'WS_BRIDGE');
    try {
      await ch?.sink.close(ws_status.normalClosure);
    } catch (e) {
      DebugLogger().logError('WebSocket close error', error: e, tag: 'WS_BRIDGE');
    }
  }

  Future<void> dispose() async {
    await disconnect();
    await _statusCtrl.close();
    await _msgCtrl.close();
  }

  void _setStatus(WsBridgeStatus s) {
    _status = s;
    if (!_statusCtrl.isClosed) _statusCtrl.add(s);
  }
}
