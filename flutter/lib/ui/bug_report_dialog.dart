// ---------------------------------------------------------------------------
// BugReportDialog
//
// A dialog that shows collected logs and allows copying/saving bug reports.
// ---------------------------------------------------------------------------

import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../utils/debug_logger.dart';

class BugReportDialog extends StatefulWidget {
  final Map<String, dynamic>? extraInfo;
  const BugReportDialog({super.key, this.extraInfo});

  @override
  State<BugReportDialog> createState() => _BugReportDialogState();
}

class _BugReportDialogState extends State<BugReportDialog> {
  final ScrollController _scrollController = ScrollController();
  bool _saving = false;
  String? _savedPath;
  String? _errorMessage;
  late List<LogEntry> _logs;

  @override
  void initState() {
    super.initState();
    _logs = DebugLogger().logs;
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _copyToClipboard() async {
    try {
      await DebugLogger().copyBugReportToClipboard(extraInfo: widget.extraInfo);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Bug report copied to clipboard'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Failed to copy: $e'),
            backgroundColor: Colors.red,
          ),
        );
      }
    }
  }

  Future<void> _saveToFile() async {
    setState(() => _saving = true);
    try {
      final path = await DebugLogger().saveBugReport(extraInfo: widget.extraInfo);
      if (mounted) {
        setState(() {
          _saving = false;
          _savedPath = path;
          _errorMessage = null;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(path != null ? 'Saved to $path' : 'Failed to save'),
            backgroundColor: path != null ? Colors.green : Colors.red,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _errorMessage = e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AlertDialog(
      backgroundColor: const Color(0xFF0B1220),
      title: Row(
        children: [
          const Icon(Icons.bug_report, color: Colors.redAccent),
          const SizedBox(width: 8),
          Text('Bug Report', style: theme.textTheme.titleLarge?.copyWith(color: Colors.white)),
          const Spacer(),
          IconButton(
            icon: const Icon(Icons.close, color: Colors.white70),
            onPressed: () => Navigator.pop(context),
          ),
        ],
      ),
      content: SizedBox(
        width: 700,
        height: 500,
        child: Column(
          children: [
            // Toolbar
            Row(
              children: [
                FilledButton.icon(
                  onPressed: _copyToClipboard,
                  icon: const Icon(Icons.copy, size: 16),
                  label: const Text('Copy JSON'),
                ),
                const SizedBox(width: 8),
                FilledButton.tonalIcon(
                  onPressed: _saving ? null : _saveToFile,
                  icon: _saving
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.save, size: 16),
                  label: Text(_saving ? 'Saving...' : 'Save to File'),
                ),
                const Spacer(),
                if (_savedPath != null)
                  Text('Saved: $_savedPath', style: const TextStyle(color: Colors.greenAccent, fontSize: 11))
                else if (_errorMessage != null)
                  Text('Error: $_errorMessage', style: const TextStyle(color: Colors.redAccent, fontSize: 11)),
              ],
            ),
            const SizedBox(height: 12),
            // Log list
            Expanded(
              child: Container(
                decoration: BoxDecoration(
                  color: const Color(0xFF050A14),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFF1E293B)),
                ),
                child: _logs.isEmpty
                    ? const Center(child: Text('No logs captured yet', style: TextStyle(color: Colors.white54)))
                    : ListView.builder(
                        controller: _scrollController,
                        itemCount: _logs.length,
                        itemBuilder: (ctx, i) {
                          final entry = _logs[i];
                          return Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              border: Border(
                                bottom: BorderSide(color: Colors.white.withValues(alpha: 0.03)),
                              ),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(entry.levelIcon, size: 14, color: entry.levelColor),
                                const SizedBox(width: 8),
                                Text(
                                  '${entry.timestamp.toIso8601String().substring(11, 23)} ',
                                  style: const TextStyle(color: Colors.white38, fontSize: 10, fontFamily: 'monospace'),
                                ),
                                if (entry.tag != null) ...[
                                  Text('[${entry.tag}] ', style: TextStyle(color: Colors.cyanAccent.withValues(alpha: 0.7), fontSize: 11, fontWeight: FontWeight.bold)),
                                ],
                                Expanded(
                                  child: SelectableText(
                                    entry.message,
                                    style: TextStyle(color: entry.levelColor, fontSize: 11, fontFamily: 'monospace'),
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ),
            const SizedBox(height: 12),
            // Extra info
            if (widget.extraInfo != null && widget.extraInfo!.isNotEmpty) ...[
              const Text('Extra Info:', style: TextStyle(color: Colors.cyanAccent, fontWeight: FontWeight.bold)),
              const SizedBox(height: 4),
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFF050A14),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xFF1E293B)),
                ),
                child: SelectableText(
                  const JsonEncoder.withIndent('  ').convert(widget.extraInfo),
                  style: const TextStyle(color: Colors.white70, fontSize: 10, fontFamily: 'monospace'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}