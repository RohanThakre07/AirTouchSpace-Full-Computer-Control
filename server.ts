import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { promises as fs } from "fs";
import os from "os";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// ---------------------------------------------------------------------------
// Offline Brain Simulation (Local AI fallback)
// ---------------------------------------------------------------------------
app.post("/api/brain", async (req, res) => {
  try {
    const { prompt, model = "local-2b" } = req.body;

    if (!prompt) {
      res.status(400).json({ error: "Prompt is required" });
      return;
    }

    const normalizedPrompt = prompt.toLowerCase().trim();
    let answer = "";

    if (normalizedPrompt.includes("smooth") || normalizedPrompt.includes("pointer") || normalizedPrompt.includes("calibrate")) {
      answer = "Local AI: For smoother pointers, ensure lighting is steady and the hands are well centered. Adjust the lowpass filter in the Precision Panel to a smaller factor (e.g. 0.25) to increase damping, or increase to 0.6 for higher reaction velocity.";
    } else if (normalizedPrompt.includes("setup") || normalizedPrompt.includes("python") || normalizedPrompt.includes("bridge")) {
      answer = "Local AI: Launching the local Python controller is simple. From this web app:\n1. Click 'Launch Bridge' in the Laptop Desktop OS Bridge panel (one-click start — the dev server spawns Python for you).\n2. If you prefer to start it manually, run: pip install pyautogui websockets, then python airtouch_bridge.py.\nThis opens a local WebSocket on port 8000 to bridge hands-free gesture coordinates to your real OS mouse.";
    } else if (normalizedPrompt.includes("control") || normalizedPrompt.includes("gesture")) {
      answer = "Local AI: Setup binds gestures with clicks!\n- PINCH (Thumb + Index together): Double click or Left click\n- DWELL: Hold the pointer on a button for 1 second to click\n- Exclude Zone: Avoid using hand gestures in front of your face to prevent noisy tracking.";
    } else {
      answer = `Local AI response: I've parsed your query offline ("${prompt}"). Our spatial hands-free system operates on local computer coordinates. Run the local python agent to command your full computer.`;
    }

    res.json({
      text: answer,
      modelUsed: "local-2b (Offline Fallback)"
    });
  } catch (error) {
    res.status(500).json({ error: "Fallback brain error" });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, version: "1.0.0", port: PORT });
});

// ---------------------------------------------------------------------------
// Integrated Python bridge launcher
//
// The dev server can spawn the Python bridge (airtouch_bridge.py) as a child
// process so the user does not have to open a terminal. We keep the last
// `BRIDGE_LOG_TAIL` lines of stdout/stderr so the web UI can show them.
// ---------------------------------------------------------------------------
type BridgeState = {
  status: "stopped" | "starting" | "running" | "error";
  pid?: number;
  startedAt?: number;
  logTail: string[];
  lastError?: string;
};

const BRIDGE_LOG_TAIL = 80;
const bridge: { state: BridgeState; proc?: ChildProcessWithoutNullStreams } = {
  state: { status: "stopped", logTail: [] }
};

function appendLog(line: string) {
  bridge.state.logTail.push(line);
  if (bridge.state.logTail.length > BRIDGE_LOG_TAIL) {
    bridge.state.logTail.splice(0, bridge.state.logTail.length - BRIDGE_LOG_TAIL);
  }
}

function candidatePythonCommands(): string[] {
  if (process.env.AIRTOUCH_PYTHON) return [process.env.AIRTOUCH_PYTHON];
  // Prefer python3 on POSIX, python on Windows, fall back to the other.
  if (os.platform() === "win32") {
    return ["python", "python3", "py"];
  }
  return ["python3", "python"];
}

async function resolvePython(): Promise<{ available: boolean; command?: string; version?: string; detail?: string }> {
  const candidates = candidatePythonCommands();
  for (const cmd of candidates) {
    try {
      const result = await new Promise<{ ok: boolean; out: string }>((resolve) => {
        const proc = spawn(cmd, ["--version"], { shell: false });
        let out = "";
        proc.stdout.on("data", (b) => (out += b.toString()));
        proc.stderr.on("data", (b) => (out += b.toString()));
        proc.on("error", () => resolve({ ok: false, out }));
        proc.on("close", (code) => resolve({ ok: code === 0, out }));
      });
      if (result.ok) {
        const version = result.out.trim().split(/\r?\n/).pop() || "";
        return { available: true, command: cmd, version };
      }
    } catch (e) {
      // try next
    }
  }
  return {
    available: false,
    detail: "No Python interpreter (python3 / python / py) was found on PATH. Install Python 3.9+ from python.org and restart the dev server."
  };
}

async function ensureBridgeScript(): Promise<string> {
  // The bridge script is written to a temp dir if it doesn't exist there yet.
  // We use a stable per-user path so subsequent starts are quick.
  const dir = path.join(os.tmpdir(), "airtouch-bridge");
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, "airtouch_bridge.py");
  try {
    await fs.access(target);
  } catch {
    // Embed the bridge script content so the launcher is self-contained.
    const { PYTHON_BRIDGE_CODE } = await import("./src/data/pythonBridge.ts");
    await fs.writeFile(target, PYTHON_BRIDGE_CODE, "utf-8");
  }
  return target;
}

app.get("/api/bridge/python", async (_req, res) => {
  const info = await resolvePython();
  res.json(info);
});

app.get("/api/bridge/status", (_req, res) => {
  // If the process exited unexpectedly, surface that.
  if (bridge.state.status === "running" && bridge.proc && bridge.proc.killed) {
    bridge.state.status = "stopped";
    delete bridge.proc;
  }
  res.json(bridge.state);
});

app.post("/api/bridge/start", async (_req, res) => {
  if (bridge.state.status === "running" || bridge.state.status === "starting") {
    res.json({ status: bridge.state.status, pid: bridge.state.pid });
    return;
  }

  bridge.state = { status: "starting", logTail: [] };
  appendLog(`[server] start requested at ${new Date().toISOString()}`);

  const py = await resolvePython();
  if (!py.available || !py.command) {
    bridge.state.status = "error";
    bridge.state.lastError = py.detail || "Python not found";
    appendLog(`[server] ${bridge.state.lastError}`);
    res.status(400).json({ error: bridge.state.lastError, status: bridge.state.status });
    return;
  }
  appendLog(`[server] using ${py.command} ${py.version || ""}`);

  let scriptPath: string;
  try {
    scriptPath = await ensureBridgeScript();
    appendLog(`[server] bridge script: ${scriptPath}`);
  } catch (err: any) {
    bridge.state.status = "error";
    bridge.state.lastError = `Could not prepare bridge script: ${err?.message || err}`;
    appendLog(`[server] ${bridge.state.lastError}`);
    res.status(500).json({ error: bridge.state.lastError, status: bridge.state.status });
    return;
  }

  try {
    const proc = spawn(py.command, [scriptPath], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    bridge.proc = proc;
    bridge.state.pid = proc.pid;
    bridge.state.startedAt = Date.now();

    proc.stdout.on("data", (b) => {
      const s = b.toString();
      s.split(/\r?\n/).filter(Boolean).forEach(appendLog);
    });
    proc.stderr.on("data", (b) => {
      const s = b.toString();
      s.split(/\r?\n/).filter(Boolean).forEach(appendLog);
    });
    proc.on("error", (err) => {
      appendLog(`[server] process error: ${err.message}`);
      bridge.state.status = "error";
      bridge.state.lastError = err.message;
    });
    proc.on("exit", (code, signal) => {
      appendLog(`[server] bridge exited (code=${code} signal=${signal})`);
      bridge.state.status = "stopped";
      delete bridge.proc;
      delete bridge.state.pid;
    });

    // Give the bridge a moment to bind to port 8000.
    setTimeout(() => {
      if (bridge.state.status === "starting") {
        bridge.state.status = "running";
      }
    }, 1200);

    res.json({ status: "starting", pid: proc.pid });
  } catch (err: any) {
    bridge.state.status = "error";
    bridge.state.lastError = err?.message || String(err);
    appendLog(`[server] spawn failed: ${bridge.state.lastError}`);
    res.status(500).json({ error: bridge.state.lastError, status: bridge.state.status });
  }
});

app.post("/api/bridge/stop", (_req, res) => {
  if (!bridge.proc) {
    bridge.state = { status: "stopped", logTail: bridge.state.logTail };
    res.json({ status: "stopped" });
    return;
  }
  try {
    bridge.proc.kill();
  } catch (e) {
    // ignore — exit handler will clean up
  }
  bridge.state = { status: "stopped", logTail: bridge.state.logTail };
  res.json({ status: "stopped" });
});

// ---------------------------------------------------------------------------
// Mount Vite (dev) or static (prod)
// ---------------------------------------------------------------------------
async function start() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Integrated Python bridge launcher is enabled. POST /api/bridge/start`);
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n[FATAL] Port ${PORT} is already in use.`);
      console.error(`  -> Stop the other process (e.g. 'netstat -ano | findstr :${PORT}') and try again.`);
      console.error(`  -> Or set a different port: PORT=3001 npm run dev\n`);
      process.exit(1);
    } else {
      console.error("Server error:", err);
      process.exit(1);
    }
  });
}

start();
