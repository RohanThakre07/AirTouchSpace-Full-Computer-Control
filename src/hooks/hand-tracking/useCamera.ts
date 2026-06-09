import { useCallback, useRef } from 'react';
import { HandState } from '../../types';

export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);

  const initCamera = useCallback(async (
    setStatus: (status: HandState) => void,
    setErrorMessage: (msg: string) => void
  ) => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Your browser does not permit webcam access inside this iframe sandbox. Please click the "Open in new tab" button at the top-right of your screen to grant direct camera permission.');
      }

      // Constraint strategy:
      //   1. Try a sensible hint (facingMode: "user", 640x480, 30 fps).
      //      This is the camera's preferred path on most laptops.
      //   2. If the camera rejects the hint with OverconstrainedError (common
      //      on Windows laptops with a single fixed-orientation webcam, e.g.
      //      HP TrueVision), fall back to { video: true } — the most
      //      permissive form, which the browser will satisfy with whatever
      //      the device actually supports.
      //   3. Do NOT retry on NotAllowedError, SecurityError, or NotFoundError
      //      — those are user/system issues that retrying won't fix.
      const primaryConstraints: MediaStreamConstraints = {
        video: {
          facingMode: "user",
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
          frameRate: { ideal: 30 }
        }
      };
      const fallbackConstraints: MediaStreamConstraints = { video: true };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
      } catch (errPrimary: any) {
        const name = errPrimary?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') {
          throw errPrimary;
        }
        // OverconstrainedError or any other device-level rejection: try the
        // most-permissive form. Surface the original error if the fallback
        // also fails so the user gets the most informative message.
        try {
          stream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
        } catch {
          throw errPrimary;
        }
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        // Some browsers need an explicit play() to start frames flowing.
        const playResult = videoRef.current.play();
        if (playResult && typeof playResult.catch === 'function') {
          playResult.catch(() => { /* autoplay may be blocked; not fatal */ });
        }
        // Wait until the video has metadata (i.e. knows its dimensions).
        // onloadedmetadata doesn't always fire for MediaStreams on Safari,
        // so we also resolve on canplay and a hard 4 s timeout.
        await new Promise<void>((resolve) => {
          if (!videoRef.current) { resolve(); return; }
          let settled = false;
          const done = () => { if (!settled) { settled = true; resolve(); } };
          const v = videoRef.current;
          v.addEventListener('loadedmetadata', done, { once: true });
          v.addEventListener('canplay', done, { once: true });
          setTimeout(done, 4000);
        });
      }
      return true;
    } catch (err) {
      console.error('Camera error:', err);
      setStatus('ERROR');
      let msg = 'Could not access webcam. Please check permissions or select "Open in new tab".';
      const e = err as any;
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
        msg = 'Camera permission was denied. Click the camera icon in the address bar, allow access, then click Start Camera again.';
      } else if (e?.name === 'NotFoundError') {
        msg = 'No webcam was found on this system. Plug one in, or check Settings → Privacy → Camera.';
      } else if (e?.name === 'OverconstrainedError') {
        msg = 'The webcam does not support the requested resolution. Click Start Camera again to retry with relaxed constraints.';
      } else if (e?.name === 'NotReadableError') {
        msg = 'The webcam is in use by another application. Close other apps that may be using the camera and try again.';
      } else if (e instanceof Error && e.message) {
        msg = e.message;
      }
      setErrorMessage(msg);
      return false;
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
  }, []);

  return { videoRef, initCamera, stopCamera };
}
