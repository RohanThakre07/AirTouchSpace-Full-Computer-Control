// ---------------------------------------------------------------------------
// BridgePanel
//
// Right-hand side panel: bridge launcher / status, brain query, log tail.
// Mirrors the LocalBridgePanel + GemmaBrainConsole + log widgets from the
// React UI, but built natively in Flutter.
// ---------------------------------------------------------------------------

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../bridge/python_bridge.dart';
import '../bridge/websocket_bridge.dart';

class BridgePanel extends StatefulWidget {
  final PythonBridge pyBridge;
  final WebSocketBridge wsBridge;
  final void Function(String assetPath) onLoadAsset;
  const BridgePanel({
    super.key,
    required this.pyBridge,
    required this.wsBridge,
    required this.onLoadAsset,
  });

  @override
  State<BridgePanel> createState() => _BridgePanelState();
}

class _BridgePanelState extends State<BridgePanel> {
  final TextEditingController _brainCtrl = TextEditingController();
  final ScrollController _logScroll = ScrollController();
  List<String> _logs = const [];
  String? _lastBrainAnswer;
  BridgeProcessStatus _procStatus = BridgeProcessStatus.unknown;
  WsBridgeStatus _wsStatus = WsBridgeStatus.disconnected;
  String? _permissionLine;
  PythonResolution? _pyInfo;
  bool _checkingPy = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _logs = List.of(widget.pyBridge.logTail);
    _procStatus = widget.pyBridge.status;
    _wsStatus = widget.wsBridge.status;

    widget.pyBridge.logStream.listen((entries) {
      if (!mounted) return;
      setState(() => _logs = entries);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_logScroll.hasClients) {
          _logScroll.animateTo(_logScroll.position.maxScrollExtent,
              duration: const Duration(milliseconds: 80), curve: Curves.easeOut);
        }
      });
    });

    widget.pyBridge.statusStream.listen((s) {
      if (!mounted) return;
      setState(() => _procStatus = s);
    });

    widget.wsBridge.statusStream.listen((s) {
      if (!mounted) return;
      setState(() => _wsStatus = s);
    });

    widget.wsBridge.messages.listen((msg) {
      if (!mounted) return;
      if (msg.type == 'permission_status') {
        setState(() => _permissionLine =
            '${msg.raw['status']} — ${msg.raw['os']} (${msg.raw['detail']})');
      } else if (msg.type == 'gemma_response') {
        setState(() => _lastBrainAnswer = msg.raw['text']?.toString());
      }
    });

    _checkPython();
  }

  Future<void> _checkPython() async {
    setState(() => _checkingPy = true);
    final info = await PythonBridge.resolvePython();
    if (!mounted) return;
    setState(() {
      _pyInfo = info;
      _checkingPy = false;
    });
  }

  Future<void> _launch() async {
    setState(() => _busy = true);
    final ok = await widget.pyBridge.start();
    if (ok) {
      // Connect the WebSocket to whichever port the bridge actually bound
      // to (it may have picked 8001–8009 if 8000 was busy). We can't know
      // the port until start() resolves, so the WebSocketBridge has to
      // accept it at connect time.
      final port = widget.pyBridge.port ?? 8000;
      widget.wsBridge.setPort(port);
      // Bridge takes a moment to bind; give it a beat before we connect.
      await Future<void>.delayed(const Duration(milliseconds: 1400));
      await widget.wsBridge.connect();
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _stop() async {
    setState(() => _busy = true);
    await widget.wsBridge.disconnect();
    await widget.pyBridge.stop();
    if (mounted) {
      setState(() {
        _procStatus = widget.pyBridge.status;
        _busy = false;
      });
    }
  }

  Future<void> _askBrain() async {
    final q = _brainCtrl.text.trim();
    if (q.isEmpty) return;
    if (widget.wsBridge.status != WsBridgeStatus.connected) {
      setState(() => _lastBrainAnswer =
          'Bridge not connected. Launch the bridge first, then try again.');
      return;
    }
    setState(() => _lastBrainAnswer = '…thinking…');
    widget.wsBridge.queryBrain(q);
  }

  @override
  void dispose() {
    _brainCtrl.dispose();
    _logScroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      width: 360,
      decoration: BoxDecoration(
        color: const Color(0xFF0B1220),
        border: Border(
          left: BorderSide(color: Colors.cyanAccent.withValues(alpha: 0.25)),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _header(theme),
          const Divider(height: 1, color: Color(0xFF1E293B)),
          _bridgeControls(theme),
          const Divider(height: 1, color: Color(0xFF1E293B)),
          Expanded(child: _logPanel(theme)),
          const Divider(height: 1, color: Color(0xFF1E293B)),
          _brainPanel(theme),
        ],
      ),
    );
  }

  Widget _header(ThemeData theme) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
      child: Row(
        children: [
          const Icon(Icons.bolt, color: Colors.cyanAccent, size: 22),
          const SizedBox(width: 8),
          Text('AirTouch Desktop',
              style: theme.textTheme.titleMedium
                  ?.copyWith(color: Colors.cyanAccent, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }

  Widget _bridgeControls(ThemeData theme) {
    final pyOk = _pyInfo?.available == true;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Diagnostic shortcut: load the camera-check page in the WebView
          // so the user can see exactly what getUserMedia reports without
          // leaving the app.
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () =>
                      widget.onLoadAsset('assets/web/camera-check.html'),
                  icon: const Icon(Icons.videocam, size: 14),
                  label: const Text('Camera diagnostic'),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                onPressed: () => widget.onLoadAsset('assets/web/index.html'),
                icon: const Icon(Icons.home, size: 14),
                label: const Text('AirTouch'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          _statusRow('Python', _checkingPy
              ? 'checking…'
              : (pyOk
                  ? '${_pyInfo!.command} ${_pyInfo!.version ?? ''}'
                  : 'not found on PATH')),
          const SizedBox(height: 6),
          _statusRow('Bridge process', _procStatus.name),
          const SizedBox(height: 6),
          _statusRow('WebSocket', _wsStatus.name,
              good: _wsStatus == WsBridgeStatus.connected),
          if (_permissionLine != null) ...[
            const SizedBox(height: 6),
            _statusRow('OS perms', _permissionLine!),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: (_busy || _procStatus == BridgeProcessStatus.running)
                      ? null
                      : _launch,
                  icon: const Icon(Icons.play_arrow),
                  label: const Text('Launch Bridge'),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(
                onPressed:
                    (_busy || _procStatus != BridgeProcessStatus.running)
                        ? null
                        : _stop,
                icon: const Icon(Icons.stop),
                label: const Text('Stop'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            pyOk
                ? 'Tip: run the terminal as Administrator to also control high-integrity windows (Task Manager, etc.).'
                : 'Install Python 3.9+ from python.org, then click Re-check.',
            style: theme.textTheme.bodySmall
                ?.copyWith(color: Colors.white60, fontSize: 11),
          ),
          const SizedBox(height: 6),
          TextButton.icon(
            onPressed: _checkingPy ? null : _checkPython,
            icon: const Icon(Icons.refresh, size: 14),
            label: const Text('Re-check Python'),
          ),
        ],
      ),
    );
  }

  Widget _statusRow(String label, String value, {bool good = false}) {
    final color = good
        ? Colors.greenAccent
        : (value.toLowerCase().contains('error') ||
                value.toLowerCase().contains('not found') ||
                value.toLowerCase().contains('disconnected'))
            ? Colors.amberAccent
            : Colors.white70;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 100,
          child: Text(label,
              style: const TextStyle(color: Colors.white54, fontSize: 12)),
        ),
        Expanded(
          child: Text(value,
              style: TextStyle(color: color, fontSize: 12, fontFamily: 'monospace')),
        ),
      ],
    );
  }

  Widget _logPanel(ThemeData theme) {
    return Container(
      color: const Color(0xFF050A14),
      padding: const EdgeInsets.all(8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(
              children: [
                const Icon(Icons.terminal, size: 14, color: Colors.cyanAccent),
                const SizedBox(width: 6),
                Text('bridge log',
                    style: theme.textTheme.bodySmall?.copyWith(
                        color: Colors.cyanAccent, fontFamily: 'monospace')),
              ],
            ),
          ),
          Expanded(
            child: Scrollbar(
              controller: _logScroll,
              child: ListView.builder(
                controller: _logScroll,
                itemCount: _logs.length,
                itemBuilder: (ctx, i) {
                  final line = _logs[i];
                  return SelectableText(
                    line,
                    style: const TextStyle(
                      color: Color(0xFF67E8F9),
                      fontSize: 11,
                      fontFamily: 'monospace',
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _brainPanel(ThemeData theme) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            const Icon(Icons.psychology_outlined,
                size: 16, color: Colors.cyanAccent),
            const SizedBox(width: 6),
            Text('Gemma brain (local)',
                style: theme.textTheme.bodyMedium
                    ?.copyWith(color: Colors.cyanAccent)),
          ]),
          const SizedBox(height: 8),
          TextField(
            controller: _brainCtrl,
            minLines: 1,
            maxLines: 3,
            style: const TextStyle(fontSize: 12, color: Colors.white),
            decoration: InputDecoration(
              hintText: 'Ask the local offline brain…',
              hintStyle: const TextStyle(color: Colors.white38, fontSize: 12),
              isDense: true,
              contentPadding:
                  const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(6),
                borderSide:
                    const BorderSide(color: Color(0xFF1E293B), width: 1),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(6),
                borderSide:
                    const BorderSide(color: Color(0xFF1E293B), width: 1),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(6),
                borderSide:
                    const BorderSide(color: Colors.cyanAccent, width: 1),
              ),
            ),
            onSubmitted: (_) => _askBrain(),
          ),
          const SizedBox(height: 8),
          Row(children: [
            FilledButton.tonalIcon(
              onPressed: _askBrain,
              icon: const Icon(Icons.send, size: 14),
              label: const Text('Ask'),
            ),
            const SizedBox(width: 8),
            TextButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: _lastBrainAnswer ?? ''));
              },
              icon: const Icon(Icons.copy, size: 14),
              label: const Text('Copy last'),
            ),
          ]),
          if (_lastBrainAnswer != null) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(6),
                border: Border.all(
                    color: Colors.cyanAccent.withValues(alpha: 0.18)),
              ),
              child: SelectableText(
                _lastBrainAnswer!,
                style: const TextStyle(color: Colors.white70, fontSize: 12),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
