# AirTouch Desktop

A Flutter desktop application that wraps the [airtouch-space](../airtouch-space) hand-tracking UI in a native window and drives the real OS cursor/keyboard via a local Python bridge.

- **WebView pane** — the React + MediaPipe UI from `airtouch-space/dist/` is bundled as a Flutter asset and loaded into a platform-native WebView (WebView2 on Windows, WKWebView on macOS, webkit2gtk on Linux). The MediaPipe hand-tracker runs there.
- **Side panel** — native Flutter controls for launching/stopping the Python bridge, viewing its log, and chatting with the local offline AI brain.
- **Python bridge** — `airtouch_bridge.py` from `airtouch-space` is bundled and spawned as a child process. It listens on `ws://127.0.0.1:8000` and injects OS input via `pyautogui`.

The WebView is just a camera viewer + gesture translator; the actual OS-level mouse/keyboard control happens in the Python bridge. **Once the bridge is running, the system controls the full PC, not just the app window.**

---

## Prerequisites

| Requirement | Notes |
|---|---|
| Flutter 3.44+ with desktop enabled | `flutter doctor` to verify |
| **Windows: Developer Mode ON** | Settings → Privacy & security → For developers → Developer Mode. The `webview_flutter` and `process` plugins' CMake build uses symlinks. |
| **Windows: WebView2 runtime** | Pre-installed on Windows 11. On Windows 10, install the [Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). |
| **macOS: Xcode command-line tools** | `xcode-select --install` |
| **Linux: `webkit2gtk-4.1`, `libgtk-3-dev`, `liblzma-dev`, `libstdc++6`** | `sudo apt install ...` |
| **Python 3.9+** with `pyautogui` and `websockets` | The app discovers whichever of `python` / `python3` / `py` is on `PATH`. Override with `AIRTOUCH_PYTHON=/path/to/python`. |

---

## Build & run

```powershell
# from the airtouch_desktop directory
flutter pub get
flutter run -d windows
```

For a release `.exe` (with bundled Dart code, no debug runtime):

```powershell
flutter build windows --release
# Output: build\windows\x64\runner\Release\airtouch_desktop.exe
```

For other platforms, swap the device flag: `flutter run -d macos`, `flutter run -d linux`.

---

## What the side panel does

1. **Re-check Python** — discovers the interpreter on `PATH` and shows its version.
2. **Launch Bridge** — spawns `python airtouch_bridge.py --bridge` as a child process, waits ~1.4s for it to bind to `ws://127.0.0.1:8000`, then opens the WebSocket. The log streams into the panel.
3. **Stop** — kills the child process and closes the WebSocket.
4. **Bridge log** — last ~200 lines of stdout/stderr from the bridge, with full auto-scroll. Useful for diagnosing permission prompts, OS permission denials, etc.
5. **OS perms** — the bridge's first frame is a `permission_status` message. On Windows this is essentially always `GRANTED`; for high-integrity targets (Task Manager, registry editors, UAC-shielded installers) you need to launch the terminal as Administrator.
6. **Offline AI brain** — sends a `query_brain` over the WebSocket. The local offline ruleset in `airtouch_bridge.py` answers. No internet, no API key.

---

## Camera permission

On first launch, the OS will prompt for camera access (Windows 10/11 shows the WebView2 prompt in the top-right). The MediaPipe tracker needs the system webcam.

On macOS, the WebView inherits the app's Info.plist `NSCameraUsageDescription`. The `flutter create` template includes a generic string — edit `macos/Runner/Info.plist` to set:

```xml
<key>NSCameraUsageDescription</key>
<string>AirTouch uses the camera to track hand gestures.</string>
```

On Linux, the system camera access is granted to the WebView's engine.

---

## How the WebSocket protocol works

`ws://127.0.0.1:8000` carries a small JSON protocol. The Dart side (`lib/bridge/websocket_bridge.dart`) speaks the same one the React `useBridge` hook did.

**Outbound (app → bridge):**

| `action`        | Payload                              | Effect |
|-----------------|--------------------------------------|--------|
| `check_permissions` | –                                | Re-runs the OS permission diagnostic; bridge replies with `permission_status`. |
| `move`          | `{x: 0..1, y: 0..1}`                 | Glides the OS cursor to that screen position. |
| `click`         | `{button: "left" \| "right"}`        | Click. |
| `keypress`      | `{key: "enter" \| "escape" \| ...}`  | Presses a key. |
| `write`         | `{text: "hello"}`                    | Types into the focused app. |
| `scroll`        | `{dy: <float>, dx: <float>}`         | Scrolls. |
| `zoom`          | `{zoom: <1.008=in, 0.992=out>}`      | Ctrl+= / Ctrl+- hotkey. |
| `query_brain`   | `{prompt: "..."}`                    | Local offline AI answer. |

**Inbound (bridge → app):**

- `{type: "permission_status", status, detail, os}` — first frame after connect, plus every `check_permissions`.
- `{type: "brain_response", text}` — reply to `query_brain`.

---

## Smoke-testing the bridge without running the GUI

There's a small Python harness at `smoke_test_bridge.py` that starts the bridge, exercises every action, asserts the protocol, and tears down. Useful for CI or for debugging protocol changes:

```powershell
python smoke_test_bridge.py
```

The harness requires `websockets` (`pip install websockets`) but **not** numpy/PyQt5/mediapipe — those are only needed for the standalone eye-gaze desktop UI in the original airtouch-space project, not for the WebSocket bridge.

---

## Project layout

```
airtouch_desktop/
├── lib/
│   ├── main.dart                       # window + theme + composition
│   ├── bridge/
│   │   ├── python_bridge.dart          # spawns/manages bridge child process
│   │   └── websocket_bridge.dart       # ws://127.0.0.1:8000 client
│   └── ui/
│       ├── bridge_panel.dart           # side panel: launch, log, brain
│       └── tracking_webview.dart       # WebView hosting React UI
├── assets/
│   └── web/                            # built React UI (vite build output)
├── python_runtime/
│   └── airtouch_bridge.py              # bundled bridge (see ../airtouch-space)
├── windows/                            # Windows runner (CMake / Win32)
├── macos/                              # macOS runner
├── linux/                              # Linux runner (CMake)
├── smoke_test_bridge.py                # end-to-end protocol test
└── pubspec.yaml
```

The `assets/web/` and `python_runtime/` directories are bundled into the release binary automatically (see `pubspec.yaml`'s `assets:` section). Rebuild the React UI and copy it into `assets/web/` if you change the airtouch-space source.

---

## Rebuilding the React UI

If you change the airtouch-space source:

```powershell
cd ../airtouch-space
npm install
npm run build
# Copy the dist/ output into the Flutter assets
xcopy /E /I /Y dist\* ..\airtouch_desktop\assets\web\
# Make sure index.html uses relative /assets/... paths (not absolute)
# (the production build writes absolute paths; the Flutter WebView needs relative)
```

There's a one-liner normalization step inside the build that strips the leading `/` from `/assets/...` references — keep that in mind if you do a clean rebuild. A small edit to the freshly built `index.html` is enough.

---

## Known limitations

- **Wayland is hard-blocked** in the bridge (`airtouch_bridge.py:84`). On Linux use X11.
- **macOS Accessibility** must be granted to the terminal/Python in System Settings; without it, the bridge can't inject mouse events.
- **High-integrity Windows windows** (Task Manager, registry editors, UAC prompts) require the launcher terminal to be run as Administrator. The bridge reports this in its `permission_status.detail` string.
- The PyQt5 standalone eye-gaze mode in `airtouch_bridge.py` still requires `numpy`, `cv2`, `mediapipe`, and `PyQt5` — these are not bundled and not required for the Flutter WebSocket bridge path.

---

## License

Inherits from the parent `airtouch-space` project. The `airtouch_bridge.py` is bundled from there; consult its README for the upstream license.
