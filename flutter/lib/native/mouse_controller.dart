// ignore_for_file: non_constant_identifier_names

import 'dart:ffi';
import 'package:ffi/ffi.dart';
import 'package:flutter/foundation.dart';

final DynamicLibrary _user32 = DynamicLibrary.open('user32.dll');

final int _SM_CXSCREEN = 0;
final int _SM_CYSCREEN = 1;

final int _MOUSEEVENTF_LEFTDOWN = 0x0002;
final int _MOUSEEVENTF_LEFTUP = 0x0004;
final int _MOUSEEVENTF_RIGHTDOWN = 0x0008;
final int _MOUSEEVENTF_RIGHTUP = 0x0010;
final int _MOUSEEVENTF_MIDDLEDOWN = 0x0020;
final int _MOUSEEVENTF_MIDDLEUP = 0x0040;
final int _MOUSEEVENTF_WHEEL = 0x0800;
final int _MOUSEEVENTF_HWHEEL = 0x1000;
final int _WHEEL_DELTA = 120;
final int _SCROLL_THRESHOLD = _WHEEL_DELTA ~/ 2;
final int _MIN_MOVE_PX = 5; // skip sub-5px movements to eliminate jitter

// -- FFI bindings ---------------------------------------------------------

typedef _SetCursorPosNative = Int32 Function(Int32 x, Int32 y);
typedef _SetCursorPosDart = int Function(int x, int y);
final _setCursorPos =
    _user32.lookupFunction<_SetCursorPosNative, _SetCursorPosDart>('SetCursorPos');

typedef _GetSystemMetricsNative = Int32 Function(Int32 nIndex);
typedef _GetSystemMetricsDart = int Function(int nIndex);
final _getSystemMetrics = _user32
    .lookupFunction<_GetSystemMetricsNative, _GetSystemMetricsDart>(
        'GetSystemMetrics');

final class _POINT extends Struct {
  @Int32()
  external int x;
  @Int32()
  external int y;
}

typedef _GetCursorPosNative = Int32 Function(Pointer<_POINT> lpPoint);
typedef _GetCursorPosDart = int Function(Pointer<_POINT> lpPoint);
final _getCursorPos = _user32
    .lookupFunction<_GetCursorPosNative, _GetCursorPosDart>('GetCursorPos');

typedef _MouseEventNative = Void Function(
  Uint32 dwFlags,
  Uint32 dx,
  Uint32 dy,
  Uint32 dwData,
  Uint64 dwExtraInfo,
);
typedef _MouseEventDart = void Function(
  int dwFlags,
  int dx,
  int dy,
  int dwData,
  int dwExtraInfo,
);
final _mouseEvent =
    _user32.lookupFunction<_MouseEventNative, _MouseEventDart>('mouse_event');

// -- Public controller ---------------------------------------------------

class MouseController {
  static int? _screenW;
  static int? _screenH;

  // Last known OS cursor position (where WE last set it via SetCursorPos).
  static int _knownX = -1;
  static int _knownY = -1;

  // Scroll delta accumulation.
  static int _scrollAccumDY = 0;
  static int _scrollAccumDX = 0;

  // Yield state: when physical mouse/trackpad activity is detected we stop
  // injecting movement and let the user's input dominate completely.
  static const int _yieldMs = 500;
  static int _yieldUntilMs = 0;

  // Reusable POINT struct for GetCursorPos calls.
  static final Pointer<_POINT> _ptPtr = calloc<_POINT>();

  static int get screenWidth {
    _screenW ??= _getSystemMetrics(_SM_CXSCREEN);
    return _screenW!;
  }

  static int get screenHeight {
    _screenH ??= _getSystemMetrics(_SM_CYSCREEN);
    return _screenH!;
  }

  static void _readCursorPos() {
    _getCursorPos(_ptPtr);
  }

  /// Returns true if physical input is detected — cursor has moved away
  /// from where our last SetCursorPos left it by more than 4 pixels.
  static bool _isPhysicalInputActive() {
    if (_knownX < 0) return false;
    _readCursorPos();
    final dx = (_ptPtr.ref.x - _knownX).abs();
    final dy = (_ptPtr.ref.y - _knownY).abs();
    return dx > 4 || dy > 4;
  }

  /// Moves the cursor using ABSOLUTE SetCursorPos. This eliminates the
  /// ±1px jitter and accumulated drift inherent in relative mouse_event.
  /// Automatically yields to physical mouse/trackpad.
  static void moveNormalized(double nx, double ny) {
    final now = DateTime.now().millisecondsSinceEpoch;
    final ax = (nx * screenWidth).round().clamp(0, screenWidth - 1);
    final ay = (ny * screenHeight).round().clamp(0, screenHeight - 1);

    // --- Yield check ---
    if (now < _yieldUntilMs) {
      if (_isPhysicalInputActive()) {
        _yieldUntilMs = now + _yieldMs;
        _readCursorPos();
        _knownX = _ptPtr.ref.x;
        _knownY = _ptPtr.ref.y;
        return;
      }
      // Yield expired — do a SetCursorPos to re-sync.
      _yieldUntilMs = 0;
      _setCursorPos(ax, ay);
      _knownX = ax;
      _knownY = ay;
      debugPrint('[Mouse] yield end → ($ax, $ay)');
      return;
    }

    // --- Physical input check ---
    if (_knownX >= 0 && _isPhysicalInputActive()) {
      _yieldUntilMs = now + _yieldMs;
      debugPrint('[Mouse] physical input, yielding ${_yieldMs}ms');
      _readCursorPos();
      _knownX = _ptPtr.ref.x;
      _knownY = _ptPtr.ref.y;
      return;
    }

    // --- Absolute movement (no physical input) ---

    // First call — absolute init.
    if (_knownX < 0) {
      _setCursorPos(ax, ay);
      _knownX = ax;
      _knownY = ay;
      debugPrint('[Mouse] init → ($ax, $ay)');
      return;
    }

    // Skip sub-_MIN_MOVE_PX movements to eliminate micro-jitter.
    final dist = ((ax - _knownX).abs() + (ay - _knownY).abs());
    if (dist < _MIN_MOVE_PX) return;

    _setCursorPos(ax, ay);
    _knownX = ax;
    _knownY = ay;
  }

  static void click([String button = 'left']) {
    int downFlag, upFlag;
    switch (button) {
      case 'right':
        downFlag = _MOUSEEVENTF_RIGHTDOWN;
        upFlag = _MOUSEEVENTF_RIGHTUP;
        break;
      case 'middle':
        downFlag = _MOUSEEVENTF_MIDDLEDOWN;
        upFlag = _MOUSEEVENTF_MIDDLEUP;
        break;
      default:
        downFlag = _MOUSEEVENTF_LEFTDOWN;
        upFlag = _MOUSEEVENTF_LEFTUP;
    }
    _mouseEvent(downFlag, 0, 0, 0, 0);
    _mouseEvent(upFlag, 0, 0, 0, 0);
  }

  static void scroll(double dy, [double dx = 0]) {
    _scrollAccumDY += dy.round();
    _scrollAccumDX += dx.round();
    if (_scrollAccumDY.abs() >= _SCROLL_THRESHOLD) {
      int delta = _scrollAccumDY > 0 ? _SCROLL_THRESHOLD : -_SCROLL_THRESHOLD;
      _mouseEvent(_MOUSEEVENTF_WHEEL, 0, 0, delta, 0);
      _scrollAccumDY -= delta;
    }
    if (_scrollAccumDX.abs() >= _SCROLL_THRESHOLD) {
      int delta = _scrollAccumDX > 0 ? _SCROLL_THRESHOLD : -_SCROLL_THRESHOLD;
      _mouseEvent(_MOUSEEVENTF_HWHEEL, 0, 0, delta, 0);
      _scrollAccumDX -= delta;
    }
  }

  static void doubleClick() {
    click('left');
    click('left');
  }

  static void moveAbsolute(int x, int y) {
    final cx = x.clamp(0, screenWidth - 1);
    final cy = y.clamp(0, screenHeight - 1);
    _setCursorPos(cx, cy);
    _knownX = cx;
    _knownY = cy;
  }

  static void reset() {
    _knownX = -1;
    _knownY = -1;
    _yieldUntilMs = 0;
    _scrollAccumDY = 0;
    _scrollAccumDX = 0;
  }
}
