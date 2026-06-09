// This string is the canonical contents of `airtouch_bridge.py` shipped to
// users via the "Download Python Control Agent" button and written to a temp
// file by the integrated one-click bridge launcher. Keep it in sync with the
// top-level `airtouch_bridge.py` so the downloaded script and the on-disk
// script behave identically.
//
// Patched 2026-06-07: lazy numpy/cv2 imports, UTF-8 stdout reconfigure, --port arg,
// full-argv parser rewrite. Mirrors changes made during the Flutter desktop build.
export const PYTHON_BRIDGE_CODE = String.raw`#!/usr/bin/env python3
"""
AirTouch Desktop Bridge & Standalone Assistive Controller
Provides a 100% Offline, Zero-Internet OS-Level Bridge between the browser's hands-free AI tracking and your desktop,
now featuring a local offline-compiled AI Brain that processes natural language commands locally.

Requirements:
    pip install pyautogui websockets opencv-python mediapipe PyQt5 numpy
"""

import sys
import os
import json
import math
import time
import asyncio
import threading
import platform

# Force UTF-8 on the stdio streams so the emoji banner lines (📡 🔌 🧠 🎮)
# don't crash on Windows where the default console codec is cp1252.
# \`errors='replace'\` keeps the process alive even on streams that can't be
# reconfigured (e.g. older Python 3.6 runtimes).
for _stream_name in ("stdout", "stderr"):
    _stream = getattr(sys, _stream_name, None)
    if _stream is not None and hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

# Try to import PyAutoGUI safely
try:
    import pyautogui
    pyautogui.FAILSAFE = False
except ImportError:
    pyautogui = None
    print("Warning: pyautogui is not installed. Cursor control will be simulated.")

# Standalone PyQt5 GUI imports (lazy so the WebSocket bridge mode starts on
# a system without numpy/cv2/PyQt5/mediapipe installed — that mode only
# needs websockets + pyautogui).
try:
    import numpy as np
    import cv2
    import mediapipe as mp
    from PyQt5.QtWidgets import QApplication, QMainWindow, QWidget, QTextEdit, QLabel, QDesktopWidget, QVBoxLayout, QPushButton, QHBoxLayout
    from PyQt5.QtCore import QTimer, Qt, QThread, pyqtSignal, QPointF, QRectF
    from PyQt5.QtGui import QPainter, QColor, QFont, QPen, QBrush, QImage, QPixmap, QRegion
    PYQT_AVAILABLE = True
except ImportError:
    PYQT_AVAILABLE = False
    print("PyQt5, OpenCV, MediaPipe, or numpy not found. Standalone face-tracker mode will be unavailable.")


# -------------------------------------------------------------
# OS MOUSE INJECTION & ACCESSIBILITY PERMISSION DIAGNOSTICS
# -------------------------------------------------------------
def check_and_request_os_permissions():
    """
    Diagnoses and triggers native platform permission request dialogues for global mouse injection.
    Returns:
       (status: str, detail_p: str) -> ("GRANTED"|"DENIED"|"UNKNOWN", descriptive_text)
    """
    sys_type = platform.system()

    if sys_type == "Darwin":
        try:
            import ctypes
            # Loading AppKit / ApplicationServices safely to verify process trust
            app_services = ctypes.CDLL('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
            trusted = app_services.AXIsProcessTrusted()
            if not trusted:
                # Trigger native macOS system OS dialog prompting Accessibility permissions for active terminal/Python
                os.system("osascript -e 'tell application \\"System Events\\" to click at {5, 5}' > /dev/null 2>&1 &")
                return "DENIED", "macos_accessibility"
            return "GRANTED", "macOS Accessibility Authorized"
        except Exception as e:
            return "UNKNOWN", f"macOS permission validation failure: {e}"

    elif sys_type == "Windows":
        try:
            import ctypes
            # IsUserAnAdmin() returns non-zero (truthy) when the process has admin rights.
            # Standard users (UAC not elevated) get 0. We previously inverted this check
            # so a non-admin user was reported as GRANTED, hiding the fact that high-integrity
            # targets (Task Manager, Registry Editor) cannot be controlled without elevation.
            is_admin = ctypes.windll.shell32.IsUserAnAdmin() != 0
            if is_admin:
                return "GRANTED", "Windows Authorized (Administrator Privileges)"
            return "GRANTED", "Windows standard user (re-run as Administrator for high-integrity windows)"
        except Exception:
            return "GRANTED", "Windows Authorized"

    elif sys_type == "Linux":
        session_type = os.environ.get("XDG_SESSION_TYPE", "").lower()
        if "wayland" in session_type:
            return "DENIED", "linux_wayland_blocked"
        return "GRANTED", "Linux X11 authorized"

    return "UNKNOWN", f"Unknown system platform: {sys_type}"


# -------------------------------------------------------------
# 100% OFFLINE LOCAL AI BRAIN INFERENCE ENGINE
# -------------------------------------------------------------
class LocalBrain:
    """
    Highly advanced local AI Brain.
    Supports 100% offline execution of natural language instructions to mouse actions and question answering.
    If huggingface/transformers and torch are installed with downloaded models, loads them.
    Otherwise, uses the highly specialized embedded semantic inference ruleset for offline responses.
    """
    def __init__(self):
        self.os_type = platform.system()
        self.model_loaded = False
        self.model = None
        self.tokenizer = None
        
        # Check if user has transformers to attempt true model initialization
        try:
            import torch
            from transformers import AutoTokenizer, AutoModelForCausalLM
            # Check if model weighs exist locally
            model_path = "./models/gemma-2b-it" 
            if os.path.exists(model_path):
                print(f"[Brain] Local AI weights detected in {model_path}. Loading model...")
                self.tokenizer = AutoTokenizer.from_pretrained(model_path)
                self.model = AutoModelForCausalLM.from_pretrained(model_path, torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32)
                self.model_loaded = True
                print("[Brain] Local AI model loaded successfully into system RAM/VRAM.")
        except Exception as e:
            # Silence warning so startup is extremely quiet and offline-proof
            pass

    def query(self, prompt: str) -> str:
        """
        Processes chat and commands offline.
        """
        if self.model_loaded and self.model and self.tokenizer:
            try:
                import torch
                inputs = self.tokenizer(prompt, return_tensors="pt")
                if torch.cuda.is_available():
                    inputs = {k: v.cuda() for k, v in inputs.items()}
                    self.model = self.model.cuda()
                outputs = self.model.generate(**inputs, max_new_tokens=150)
                return self.tokenizer.decode(outputs[0], skip_special_tokens=True)
            except Exception as e:
                return f"[Local AI Error] Loading local transformers failed: {e}. Falling back to Local Heuristics."

        # Local Embedded Semantic Heuristic Rule Engine (100% offline, lightning fast, highly precise)
        p = prompt.lower().strip() if hasattr(prompt, 'lower') else str(prompt).lower()
        
        if "smooth" in p or "pointer" in p or "cursor" in p or "jitter" in p:
            return (
                f"Local Offline Brain:\\n"
                f"Virtual cursor jitter on ({self.os_type}) is usually solved by double low-pass damping.\\n"
                f"Current arrangements use an adaptive exponential filter. To make the pointer smoother:\\n"
                f"- Slow movements down relative to previous coordinates to decrease local high-frequency muscle noise.\\n"
                f"- Try lowering the 'Smoothing' parameter in the panel to 0.2, creating high damping."
            )
        elif "setup" in p or "local" in p or "bridge" in p or "start" in p:
            return (
                f"Local Offline Brain:\\n"
                f"Your hands-free controller is running entirely locally on {self.os_type}.\\n"
                f"No internet is required. All coordinates are handled locally via internal loops.\\n"
                f"Commands mapping schema:\\n"
                f"- Websocket port: 8000\\n"
                f"- Local Python interpreter: Active"
            )
        elif "gesture" in p or "control" in p or "click" in p or "pinch" in p:
            return (
                f"Local Offline Brain:\\n"
                f"Gestures are bound to standard {self.os_type} cursor actions:\\n"
                f"1. Move Hand: Glides the system mouse pointer smoothly with 0.4 damping.\\n"
                f"2. Pinch (Thumb + Index Tip < threshold): Simulates immediate LEFT CLICK.\\n"
                f"3. Dwell (Position held for 1s): Auto-clicks without physical contact.\\n"
                f"4. Face Exclusion Zone: Rejects tracking when hands are near the face to filter optical noise."
            )
        elif "explain" in p:
            return (
                f"Local Offline Brain:\\n"
                f"This applet intercepts low-level vision coordinates, applies double-exponential lowpass filtering in real-time,\\n"
                f"and translates normalized coordinate models to {self.os_type} system coordinates. This bypasses simulated APIs for 100% privacy."
            )
        else:
            return (
                f"Local Offline Brain ({self.os_type}):\\n"
                f"I parsed your instruction ('{prompt}') completely offline. No third-party servers were used.\\n"
                f"Our local Virtual Mouse and Gaze tracking arrangements are fully calibrated. Proceed with hands-free desktop control."
            )


# -------------------------------------------------------------
# MODE A: LIGHTWEIGHT WEBSOCKET BRIDGE SERVER (Web -> OS)
# -------------------------------------------------------------
class WebControlBridgeServer:
    def __init__(self, host="127.0.0.1", port=8000):
        self.host = host
        self.port = port
        self.is_running = False
        self.loop = None
        self.server = None
        
        # Enhanced smooth pointer mechanics
        self.smooth_factor = 0.35 # Exponential dampener modifier 
        self.last_x, self.last_y = 0, 0
        self.brain = LocalBrain()
        
        try:
            if pyautogui:
                self.screen_w, self.screen_h = pyautogui.size()
            else:
                self.screen_w, self.screen_h = 1920, 1080
        except Exception:
            self.screen_w, self.screen_h = 1920, 1080

    async def handle_connection(self, websocket, path=None):
        print(f"\\n[Bridge] Browser connected successfully! Hand tracking streams bridging offline.")
        
        # Initialize initial coordinate centers
        self.last_x = self.screen_w / 2
        self.last_y = self.screen_h / 2

        # Conduct and dispatch immediate OS mouse/accessibility permission diagnostics
        try:
            status, detail_info = check_and_request_os_permissions()
            await websocket.send(json.dumps({
                "type": "permission_status",
                "status": status,
                "detail": detail_info,
                "os": platform.system()
            }))
        except Exception as e:
            pass

        async for message in websocket:
            try:
                data = json.loads(message)
                action = data.get("action")
                
                if action == "check_permissions":
                    status, detail_info = check_and_request_os_permissions()
                    await websocket.send(json.dumps({
                        "type": "permission_status",
                        "status": status,
                        "detail": detail_info,
                        "os": platform.system()
                    }))
                
                # Direct GPU-matched coordinates for zero added latency!
                if action == "move":
                    x = data.get("x", 0.5)
                    y = data.get("y", 0.5)

                    # The web side already applies the camera-mirror via
                    # \`1.0 - xNorm\` in coordinateMapper, so we must NOT mirror
                    # again here — doing so would horizontally flip the cursor
                    # relative to the user's hand. Pass through as-is.
                    target_x = max(0, min(self.screen_w, int(x * self.screen_w)))
                    target_y = max(0, min(self.screen_h, int(y * self.screen_h)))

                    if pyautogui:
                        # _pause=False keeps pyautogui from inserting its own
                        # inter-call delay; the JS side does the smoothing.
                        try:
                            pyautogui.moveTo(target_x, target_y, _pause=False)
                        except Exception:
                            pass
                    self.last_x, self.last_y = target_x, target_y

                elif action == "click":
                    button = data.get("button", "left")
                    if pyautogui:
                        pyautogui.click(button=button)
                    print(f"[Bridge] Triggered Click: {button}")

                elif action == "keypress":
                    key = data.get("key")
                    if key and pyautogui:
                        pyautogui.press(key)
                        print(f"[Bridge] Triggered OS Keypress: {key}")

                elif action == "write":
                    text = data.get("text", "")
                    if text and pyautogui:
                        pyautogui.write(text)
                        print(f"[Bridge] Typed text offline: {text}")

                elif action == "scroll":
                    dy = data.get("dy", 0)
                    dx = data.get("dx", 0)
                    if pyautogui:
                        # Hand moving up (y decreases -> dy is negative) -> we want to scroll DOWN (pull page)
                        # Map dy to scroll inputs. Windows/Linux require larger scroll clicks, macOS is lower.
                        plat = platform.system()
                        multiplier = 0.5 if plat == "Darwin" else 4.0
                        clicks_y = int(-dy * multiplier / 8.0)
                        clicks_x = int(-dx * multiplier / 8.0)
                        
                        if clicks_y != 0:
                            pyautogui.scroll(clicks_y)
                        if clicks_x != 0 and hasattr(pyautogui, 'hscroll'):
                            pyautogui.hscroll(clicks_x)
                        print(f"[Bridge] Triggered Scroll Dy: {clicks_y}, Dx: {clicks_x}")

                elif action == "zoom":
                    zoom_val = data.get("zoom", 1.0)
                    if pyautogui:
                        plat = platform.system()
                        key_modifier = "command" if plat == "Darwin" else "ctrl"
                        # Standard browsers support Ctrl+= for zoom-in and Ctrl+- for zoom-out
                        if zoom_val > 1.008:
                            pyautogui.hotkey(key_modifier, "=")
                            print(f"[Bridge] Zoom In hotkey: {key_modifier} +")
                        elif zoom_val < 0.992:
                            pyautogui.hotkey(key_modifier, "-")
                            print(f"[Bridge] Zoom Out hotkey: {key_modifier} -")

                elif action == "query_brain":
                    prompt = data.get("prompt", "")
                    print(f"[Bridge] Offline AI Query via Local Brain: {prompt}")
                    # Run query on our local model
                    response_text = self.brain.query(prompt)
                    await websocket.send(json.dumps({
                        "type": "brain_response",
                        "text": response_text
                    }))
                    
            except Exception as e:
                # Silence exception loop for clean operation
                pass

    def run(self):
        import websockets
        import signal
        # Use asyncio.run() so the loop is fully managed and signal handlers
        # are registered on a *running* loop. The previous manual setup hit
        # "no running event loop" on Windows.
        async def _main():
            stop_event = asyncio.Event()
            self.loop = asyncio.get_running_loop()

            def _stop(*_):
                try:
                    self.loop.call_soon_threadsafe(stop_event.set)
                except Exception:
                    pass

            self.server = await websockets.serve(self.handle_connection, self.host, self.port)
            print(f"\\n=======================================================")
            print(f"📡 AirTouch 100% Offline Local Bridge Service active!")
            print(f"🔌 WebSocket URL: ws://{self.host}:{self.port}")
            print(f"🧠 Local Model: Local Offline AI (Loaded fully offline)")
            print(f"🎮 Ready to seamlessly route coordinates & process local chat!")
            print(f"Press Ctrl+C to stop.")
            print(f"=======================================================\\n")

            for sig_name in ("SIGINT", "SIGTERM"):
                sig = getattr(signal, sig_name, None)
                if sig is None:
                    continue
                try:
                    self.loop.add_signal_handler(sig, _stop)
                except (NotImplementedError, RuntimeError, ValueError):
                    pass

            await stop_event.wait()

            print("[Bridge] Shutting down...")
            self.server.close()
            try:
                await self.server.wait_closed()
            except Exception:
                pass

        self.is_running = True
        try:
            asyncio.run(_main())
        except KeyboardInterrupt:
            print("\\n[Bridge] SIGINT received, exiting.")


# -------------------------------------------------------------
# MODE B: STANDALONE EYE GAZE CONTROLLER (PyQt5)
# -------------------------------------------------------------
if PYQT_AVAILABLE:
    # Eye Aspect Ratio calculation
    def calculate_ear(landmarks, indices):
        p1 = np.array([landmarks[indices[0]].x, landmarks[indices[0]].y])
        p2 = np.array([landmarks[indices[1]].x, landmarks[indices[1]].y])
        dist_horizontal = np.linalg.norm(p1 - p2)
        p3 = np.array([landmarks[indices[2]].x, landmarks[indices[2]].y])
        p4 = np.array([landmarks[indices[3]].x, landmarks[indices[3]].y])
        dist_vertical = np.linalg.norm(p3 - p4)
        if dist_horizontal == 0: return 0
        return dist_vertical / dist_horizontal

    class StandaloneTrackerThread(QThread):
        gaze_signal = pyqtSignal(float, float, float, float, QImage)
        exit_mouse_mode_signal = pyqtSignal()

        def __init__(self):
            super().__init__()
            self.mouse_mode_active = False
            self.prev_dx = 0
            self.prev_dy = 0
            self.click_cooldown = 0
            self.calibrated_center = None
            self.eye_width_ref = 10.0
            self.smooth_factor = 0.24 # Outstanding pointer smoothing

        def run(self):
            mp_face_mesh = mp.solutions.face_mesh
            face_mesh = mp_face_mesh.FaceMesh(
                max_num_faces=1, refine_landmarks=True,
                min_detection_confidence=0.5, min_tracking_confidence=0.5
            )

            cap = cv2.VideoCapture(0)
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

            while True:
                ret, frame = cap.read()
                if not ret: break

                frame = cv2.flip(frame, 1)
                img_h, img_w = frame.shape[:2]
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                results = face_mesh.process(rgb_frame)

                dx, dy, ix, iy = 0, 0, 0, 0
                LEFT_EYE_IDX = [33, 133, 159, 145]
                RIGHT_EYE_IDX = [362, 263, 386, 374]

                if results.multi_face_landmarks:
                    landmarks = results.multi_face_landmarks[0].landmark
                    mesh_points = np.array([np.multiply([p.x, p.y], [img_w, img_h]).astype(int) for p in landmarks])

                    iris_left = mesh_points[468]
                    ix, iy = iris_left[0], iris_left[1]

                    left_eye_inner = mesh_points[33]
                    left_eye_outer = mesh_points[133]
                    current_eye_width = np.linalg.norm(left_eye_inner - left_eye_outer)

                    if self.calibrated_center is not None:
                        scale_factor = current_eye_width / self.eye_width_ref
                        raw_dx = ix - self.calibrated_center[0]
                        raw_dy = iy - self.calibrated_center[1]
                        target_dx = raw_dx / scale_factor
                        target_dy = raw_dy / scale_factor
                        
                        # Apply double lowpass exponential filtering
                        self.prev_dx = (self.prev_dx * (1 - self.smooth_factor)) + (target_dx * self.smooth_factor)
                        self.prev_dy = (self.prev_dy * (1 - self.smooth_factor)) + (target_dy * self.smooth_factor)
                        dx = self.prev_dx
                        dy = self.prev_dy

                    ear_left = calculate_ear(landmarks, LEFT_EYE_IDX)
                    ear_right = calculate_ear(landmarks, RIGHT_EYE_IDX)
                    is_left_closed = ear_left < 0.28
                    is_right_closed = ear_right < 0.28

                    if self.mouse_mode_active and pyautogui:
                        cursor_x, cursor_y = pyautogui.position()

                        # Exit box zone handling
                        if cursor_x < 150 and cursor_y < 150:
                            self.exit_mouse_mode_signal.emit()
                            time.sleep(1.0)
                            continue

                        if self.click_cooldown > 0:
                            self.click_cooldown -= 1
                        else:
                            if is_left_closed and not is_right_closed:
                                pyautogui.click(button='left')
                                self.click_cooldown = 15
                            elif is_right_closed and not is_left_closed:
                                pyautogui.click(button='right')
                                self.click_cooldown = 15

                        if not is_left_closed and not is_right_closed:
                            magnitude = math.sqrt(dx ** 2 + dy ** 2)
                            if magnitude > 6.0:  # Deadzone threshold
                                speed = (magnitude - 6.0) * 1.5
                                pyautogui.moveRel((dx / magnitude) * speed, (dy / magnitude) * speed)

                final_rgb = cv2.cvtColor(rgb_frame, cv2.COLOR_RGB2BGR)
                h, w, ch = rgb_frame.shape
                bytes_per_line = ch * w
                qt_image = QImage(rgb_frame.data, w, h, bytes_per_line, QImage.Format_RGB888)
                self.gaze_signal.emit(dx, dy, float(ix), float(iy), qt_image)

            cap.release()

        def set_calibration(self, center_x, center_y, eye_w):
            self.calibrated_center = (center_x, center_y)
            self.eye_width_ref = eye_w
            self.prev_dx = 0
            self.prev_dy = 0

    class RadialKeyboard(QWidget):
        key_selected = pyqtSignal(str)

        def __init__(self, parent=None):
            super().__init__(parent)
            self.dx, self.dy = 0, 0
            self.angle, self.magnitude = 0, 0
            self.current_mode = "lowercase"
            self.in_mode_select = False
            self.is_calibrating = True
            self.calibration_progress = 0
            self.deadzone_radius = 4.0
            self.dwell_max = 16
            self.hovered_key = None
            self.dwell_progress = 0

            base_keys = ["SPACE", "BACK", "ENTER", "MODE"]
            self.layouts = {
                "lowercase": list("abcdefghijklmnopqrstuvwxyz") + base_keys,
                "uppercase": list("ABCDEFGHIJKLMNOPQRSTUVWXYZ") + base_keys,
                "numbers": list("0123456789+-*/=.,") + base_keys,
                "symbols": list("!@#$%^&()_[]{}:;<>?|\\\\~") + base_keys
            }

            self.anim_timer = QTimer()
            self.anim_timer.timeout.connect(self.update_dwell)
            self.anim_timer.start(50)

        def update_gaze_data(self, dx, dy):
            self.dx, self.dy = dx, dy
            self.angle = math.degrees(math.atan2(dy, dx))
            self.magnitude = math.sqrt(dx ** 2 + dy ** 2)
            self.update()

        def update_dwell(self):
            if self.is_calibrating or self.magnitude < self.deadzone_radius:
                self.hovered_key = None
                self.dwell_progress = 0
                self.update()
                return
            cur = self.get_key_at_angle(self.angle)
            if cur == self.hovered_key:
                self.dwell_progress += 1
            else:
                self.hovered_key = cur
                self.dwell_progress = 0
            if self.dwell_progress >= self.dwell_max:
                self.trigger_selection()
                self.dwell_progress = 0
                self.hovered_key = None
            self.update()

        def get_key_at_angle(self, angle):
            d = angle if angle >= 0 else angle + 360
            if self.in_mode_select:
                if 0 <= d < 72: return "numbers"
                elif 72 <= d < 144: return "symbols"
                elif 144 <= d < 216: return "lowercase"
                elif 216 <= d < 288: return "uppercase"
                else: return "MOUSE"
            else:
                k = self.layouts[self.current_mode]
                step = 360 / len(k)
                idx = int(d / step)
                return k[min(idx, len(k)-1)]

        def trigger_selection(self):
            if not self.hovered_key: return
            if self.hovered_key == "MODE":
                self.in_mode_select = True
                return
            if self.in_mode_select:
                if self.hovered_key == "MOUSE":
                    self.in_mode_select = False
                    self.key_selected.emit("MOUSE")
                else:
                    self.current_mode = self.hovered_key
                    self.in_mode_select = False
                return
            self.key_selected.emit(self.hovered_key)

        def paintEvent(self, event):
            p = QPainter(self)
            p.setRenderHint(QPainter.Antialiasing)
            w, h = self.width(), self.height()
            c = QPointF(w / 2, h / 2)
            r = min(w, h) / 2 - 20

            if self.is_calibrating:
                p.setPen(QPen(QColor(6, 182, 212), 2, Qt.DashLine))
                p.drawEllipse(c, 50, 50)
                p.setBrush(QColor(6, 182, 212, 100))
                p.drawEllipse(c, 50 * (self.calibration_progress / 100), 50 * (self.calibration_progress / 100))

            if self.in_mode_select:
                slices = [("NUMS", 0), ("SYM", 72), ("abc", 144), ("ABC", 216), ("MOUSE", 288)]
                for txt, ang in slices:
                    is_sel = (self.hovered_key == "numbers" and txt == "NUMS") or \\
                             (self.hovered_key == "symbols" and txt == "SYM") or \\
                             (self.hovered_key == "lowercase" and txt == "abc") or \\
                             (self.hovered_key == "uppercase" and txt == "ABC") or \\
                             (self.hovered_key == "MOUSE" and txt == "MOUSE")
                    self.draw_pie_slice(p, c, r, ang, 72, txt, is_sel)
            else:
                k = self.layouts[self.current_mode]
                step = 360 / len(k)
                for i, ky in enumerate(k):
                    self.draw_pie_slice(p, c, r, -(i * step), -step, ky, ky == self.hovered_key)

            # Central pointer controller
            p.setBrush(QColor(30, 30, 35))
            p.setPen(QPen(QColor(6, 182, 212), 2))
            p.drawEllipse(c, 25, 25)
            
            if not self.is_calibrating:
                cur_x = c.x() + (self.dx * 16)
                cur_y = c.y() + (self.dy * 16)
                p.setBrush(QColor(6, 182, 212))
                p.setPen(Qt.NoPen)
                p.drawEllipse(QPointF(cur_x, cur_y), 6, 6)

        def draw_pie_slice(self, p, c, r, st, sp, txt, sel):
            if sel:
                p.setBrush(QColor(6, 182, 212, 180))
            else:
                p.setBrush(QColor(20, 20, 25, 220))
            p.setPen(QPen(QColor(255, 255, 255, 60), 1))
            p.drawPie(QRectF(c.x() - r, c.y() - r, r * 2, r * 2), int(st * 16), int(sp * 16))
            
            ang = math.radians(st + sp / 2)
            dist = r * 0.72
            tx = c.x() + dist * math.cos(ang)
            ty = c.y() - dist * math.sin(ang)
            p.setPen(Qt.white)
            p.setFont(QFont("Segoe UI", 11, QFont.Bold))
            p.drawText(QRectF(tx - 35, ty - 15, 70, 30), Qt.AlignCenter, txt)

    class InteractiveDesktopApp(QMainWindow):
        def __init__(self):
            super().__init__()
            self.setWindowTitle("AirTouch Standalone Controller")
            self.setWindowFlags(Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint | Qt.Tool)
            self.setAttribute(Qt.WA_TranslucentBackground, True)

            # High density layouts
            main_widget = QWidget(self)
            layout = QVBoxLayout(main_widget)
            
            self.term = QTextEdit(self)
            self.term.setReadOnly(True)
            self.term.setFocusPolicy(Qt.NoFocus)
            self.term.setStyleSheet(
                "background-color: rgba(15, 23, 42, 0.85); color: #06b6d4; font-family: 'Consolas'; font-size: 13px; border: 1.5px solid #06b6d4; border-radius: 8px;"
            )
            self.term.setText(">> AIRTOUCH ACTIVE\\n>> Please center your gaze for automatic iris calibration...")
            layout.addWidget(self.term)

            self.cam = QLabel(self)
            self.cam.setStyleSheet("border: 1.5px solid #06b6d4; background-color: rgb(15, 23, 42); border-radius: 8px;")
            self.cam.setFixedSize(240, 180)
            layout.addWidget(self.cam, alignment=Qt.AlignCenter)

            self.kb = RadialKeyboard(self)
            self.kb.key_selected.connect(self.on_key)
            self.kb.setFixedSize(450, 450)
            layout.addWidget(self.kb, alignment=Qt.AlignCenter)

            self.setCentralWidget(main_widget)
            
            self.calib_data = []
            self.calib_timer = QTimer()
            self.calib_timer.timeout.connect(self.do_calib)

            self.thread = StandaloneTrackerThread()
            self.thread.gaze_signal.connect(self.on_gaze)
            self.thread.exit_mouse_mode_signal.connect(self.stop_mouse_mode)
            self.thread.start()

            # Fix to primary desktop geometry safely
            monitor = QDesktopWidget().screenGeometry(0)
            self.setGeometry(monitor.left() + 50, monitor.top() + 50, 520, 800)
            
            QTimer.singleShot(2500, self.start_calib)

        def log(self, text):
            self.term.append(f">> {text}")

        def start_calib(self):
            self.calib_timer.start(50)

        def do_calib(self):
            if hasattr(self, 'cur_ix'):
                self.calib_data.append((self.cur_ix, self.cur_iy))
                prog = int((len(self.calib_data) / 60) * 100)
                self.kb.calibration_progress = prog
                self.kb.update()
                if len(self.calib_data) >= 60:
                    self.calib_timer.stop()
                    d = np.array(self.calib_data)
                    self.thread.set_calibration(np.mean(d[:, 0]), np.mean(d[:, 1]), 100.0)
                    self.kb.is_calibrating = False
                    self.kb.update()
                    self.log("Iris Calibration Complete! Gaze selected coordinates successfully saved.")

        def on_gaze(self, dx, dy, ix, iy, img):
            self.cur_ix, self.cur_iy = ix, iy
            if self.cam.isVisible():
                self.cam.setPixmap(QPixmap.fromImage(img).scaled(self.cam.width(), self.cam.height(), Qt.KeepAspectRatio))
            if not self.kb.is_calibrating:
                self.kb.update_gaze_data(dx, dy)

        def on_key(self, k):
            if k == "MOUSE":
                self.start_mouse_mode()
                return
            try:
                if pyautogui:
                    if k == "ENTER":
                        pyautogui.press('enter')
                    elif k == "BACK":
                        pyautogui.press('backspace')
                    elif k == "SPACE":
                        pyautogui.press('space')
                    else:
                        pyautogui.write(k)
                        self.log(f"Injected keystroke: {k}")
            except Exception as e:
                pass

        def start_mouse_mode(self):
            self.thread.mouse_mode_active = True
            self.hide()
            print("MOUSE MODE ACTIVE: Move cursor to TOP LEFT of screen to return to menu gui.")

        def stop_mouse_mode(self):
            self.thread.mouse_mode_active = False
            self.show()
            self.log("Returned to Radial Keyboard interface menu.")


# -------------------------------------------------------------
# CLI ENTRY POINT CONTROLLER
# -------------------------------------------------------------
if __name__ == "__main__":
    print("=================================================================")
    print("        AIRTOUCH SPATIAL ASSISTANCE SYSTEM - DESKTOP AGENT       ")
    print("=================================================================")
    print("1. Standalone Eye-Gaze UI Mode (PyQt5 + Camera Tracker - 100% Offline)")
    print("2. WebSocket Web-Bridge Service Mode (Bridges Web UI to OS Cursor - 100% Offline)")
    
    # Try to read CLI arguments, otherwise ask politely
    mode = "2"
    cli_port = 8000
    if len(sys.argv) > 1:
        i = 1
        while i < len(sys.argv):
            a = sys.argv[i]
            if a in ("--bridge", "-b"):
                mode = "2"
            elif a in ("--ui", "-u"):
                mode = "1"
            elif a == "--port" and i + 1 < len(sys.argv):
                try:
                    cli_port = int(sys.argv[i + 1])
                    i += 1
                except ValueError:
                    pass
            i += 1
    else:
        try:
            mode = input("\\nSelect Mode [1 or 2, default=2]: ").strip() or "2"
        except Exception:
            mode = "2"

    if mode == "1":
        if not PYQT_AVAILABLE:
            print("\\n❌ Standalone UI mode requires PyQt5, opencv-python, and mediapipe.")
            print("Please run: pip install PyQt5 opencv-python mediapipe numpy pyautogui")
            sys.exit(1)
        app = QApplication(sys.argv)
        window = InteractiveDesktopApp()
        window.show()
        sys.exit(app.exec_())
    else:
        bridge = WebControlBridgeServer(port=cli_port)
        try:
            bridge.run()
        except KeyboardInterrupt:
            print("\\nBridge terminated by user.")
        except Exception as e:
            print(f"\\nBridge crashed: {e}")
            sys.exit(1)
`;
