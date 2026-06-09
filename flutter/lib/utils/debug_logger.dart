// ---------------------------------------------------------------------------
// DebugLogger
//
// Centralized error logging for the Flutter desktop app. Captures all
// Dart errors, WebView console messages, and bridge logs. Provides a
// bug report dialog with copy/export functionality.
// ---------------------------------------------------------------------------

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

class DebugLogger {
  static final DebugLogger _instance = DebugLogger._internal();
  factory DebugLogger() => _instance;
  DebugLogger._internal();

  final List<LogEntry> _logs = [];
  final StreamController<List<LogEntry>> _streamController =
      StreamController<List<LogEntry>>.broadcast();
  static const int _maxLogs = 2000;

  Stream<List<LogEntry>> get logStream => _streamController.stream;
  List<LogEntry> get logs => List.unmodifiable(_logs);

  void log(String message, {LogLevel level = LogLevel.info, String? tag}) {
    final entry = LogEntry(
      timestamp: DateTime.now(),
      level: level,
      message: message,
      tag: tag,
    );
    _addEntry(entry);
  }

  void logError(String message, {Object? error, StackTrace? stackTrace, String? tag}) {
    final entry = LogEntry(
      timestamp: DateTime.now(),
      level: LogLevel.error,
      message: message,
      error: error?.toString(),
      stackTrace: stackTrace?.toString(),
      tag: tag ?? 'ERROR',
    );
    _addEntry(entry);
  }

  void _addEntry(LogEntry entry) {
    _logs.add(entry);
    if (_logs.length > _maxLogs) {
      _logs.removeRange(0, _logs.length - _maxLogs);
    }
    _streamController.add(List.unmodifiable(_logs));
    // Also print to console for debugging
    debugPrint('[${entry.level.name.toUpperCase()}] ${entry.tag ?? ''}: ${entry.message}');
    if (entry.error != null) debugPrint('  Error: ${entry.error}');
    if (entry.stackTrace != null) debugPrint('  Stack: ${entry.stackTrace}');
  }

  void clear() {
    _logs.clear();
    _streamController.add(List.unmodifiable(_logs));
  }

  /// Generate a bug report as JSON string
  String generateBugReport({Map<String, dynamic>? extraInfo}) {
    final report = {
      'timestamp': DateTime.now().toIso8601String(),
      'platform': Platform.operatingSystem,
      'platformVersion': Platform.operatingSystemVersion,
      'flutterVersion': '3.44.0', // TODO: get from package info
      'logs': _logs.map((e) => e.toJson()).toList(),
      'extraInfo': extraInfo ?? {},
    };
    const encoder = JsonEncoder.withIndent('  ');
    return encoder.convert(report);
  }

  /// Save bug report to file and return the path
  Future<String?> saveBugReport({Map<String, dynamic>? extraInfo}) async {
    try {
      final dir = await getApplicationSupportDirectory();
      final reportDir = Directory('${dir.path}/airtouch_debug');
      if (!await reportDir.exists()) {
        await reportDir.create(recursive: true);
      }
      final file = File(
          '${reportDir.path}/bug_report_${DateTime.now().millisecondsSinceEpoch}.json');
      await file.writeAsString(generateBugReport(extraInfo: extraInfo));
      return file.path;
    } catch (e) {
      debugPrint('Failed to save bug report: $e');
      return null;
    }
  }

  /// Copy bug report to clipboard
  Future<void> copyBugReportToClipboard({Map<String, dynamic>? extraInfo}) async {
    final report = generateBugReport(extraInfo: extraInfo);
    await Clipboard.setData(ClipboardData(text: report));
  }

  @override
  void dispose() {
    _streamController.close();
  }
}

enum LogLevel { debug, info, warning, error }

class LogEntry {
  final DateTime timestamp;
  final LogLevel level;
  final String message;
  final String? error;
  final String? stackTrace;
  final String? tag;

  LogEntry({
    required this.timestamp,
    required this.level,
    required this.message,
    this.error,
    this.stackTrace,
    this.tag,
  });

  Map<String, dynamic> toJson() => {
        'timestamp': timestamp.toIso8601String(),
        'level': level.name,
        'message': message,
        'error': error,
        'stackTrace': stackTrace,
        'tag': tag,
      };

  Color get levelColor {
    switch (level) {
      case LogLevel.debug:
        return Colors.grey;
      case LogLevel.info:
        return Colors.cyanAccent;
      case LogLevel.warning:
        return Colors.amberAccent;
      case LogLevel.error:
        return Colors.redAccent;
    }
  }

  IconData get levelIcon {
    switch (level) {
      case LogLevel.debug:
        return Icons.bug_report;
      case LogLevel.info:
        return Icons.info_outline;
      case LogLevel.warning:
        return Icons.warning_amber;
      case LogLevel.error:
        return Icons.error_outline;
    }
  }
}

// Extension to easily log from anywhere
extension DebugLog on Object {
  void logDebug(String message, {String? tag}) =>
      DebugLogger().log(message, level: LogLevel.debug, tag: tag);
  void logInfo(String message, {String? tag}) =>
      DebugLogger().log(message, level: LogLevel.info, tag: tag);
  void logWarning(String message, {String? tag}) =>
      DebugLogger().log(message, level: LogLevel.warning, tag: tag);
  void logError(String message, {Object? error, StackTrace? stackTrace, String? tag}) =>
      DebugLogger().logError(message, error: error, stackTrace: stackTrace, tag: tag);
}