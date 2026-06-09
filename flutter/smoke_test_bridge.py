"""
Smoke test: starts airtouch_bridge.py as a subprocess, connects to
ws://127.0.0.1:8000, sends a few action messages, prints the responses,
then kills the bridge. Verifies the WebSocket protocol end-to-end.

Run: python smoke_test_bridge.py
"""
import asyncio
import json
import os
import signal
import subprocess
import sys
import time

import websockets


BRIDGE = os.path.join(os.path.dirname(__file__), "python_runtime", "airtouch_bridge.py")
WS_URL = "ws://127.0.0.1:8000"


async def main() -> int:
    print(f"[smoke] launching bridge: {BRIDGE}")
    proc = subprocess.Popen(
        [sys.executable, BRIDGE, "--bridge"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    # Give it a moment to bind.
    time.sleep(1.5)

    try:
        async with websockets.connect(WS_URL, open_timeout=3) as ws:
            # 1. The bridge sends a permission_status on connect.
            print("[smoke] awaiting first frame…")
            first = json.loads(await asyncio.wait_for(ws.recv(), timeout=3))
            print(f"[smoke] <- {first}")
            assert first.get("type") == "permission_status", first

            # 2. Send check_permissions explicitly (matches the React useBridge).
            await ws.send(json.dumps({"action": "check_permissions"}))
            perm = json.loads(await asyncio.wait_for(ws.recv(), timeout=3))
            print(f"[smoke] <- {perm}")
            assert perm.get("type") == "permission_status", perm

            # 3. Send a move action — pyautogui may or may not be installed;
            #    the bridge handles ImportError gracefully, so this just
            #    verifies the dispatch path doesn't crash.
            await ws.send(json.dumps({"action": "move", "x": 0.5, "y": 0.5}))
            await ws.send(json.dumps({"action": "click", "button": "left"}))
            await ws.send(json.dumps({"action": "keypress", "key": "escape"}))

            # 4. Ask the local offline brain something and confirm we get a reply.
            await ws.send(json.dumps({"action": "query_brain", "prompt": "smooth pointer"}))
            brain = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            print(f"[smoke] <- brain: {brain.get('text','')[:120]}…")
            assert brain.get("type") == "brain_response", brain

        print("[smoke] OK — all frames exchanged cleanly")
        return 0
    finally:
        if proc.poll() is None:
            try:
                proc.send_signal(signal.SIGTERM)
            except Exception:
                pass
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
