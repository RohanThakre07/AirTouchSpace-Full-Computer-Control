import { useRef, useCallback } from 'react';
import { Position } from '../../types';

export function useVelocityTracking() {
  const prevPositionRef = useRef<Position | null>(null);
  const lastTimeRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const directionRef = useRef<Position>({ x: 0, y: 0 });

  const updateVelocity = useCallback((currentPos: Position, currentTime: number) => {
    let velocity = 0;
    let direction = { x: 0, y: 0 };
    let shakeStabilizerActive = false;

    if (prevPositionRef.current && lastTimeRef.current > 0) {
      const dt = (currentTime - lastTimeRef.current) / 1000;
      if (dt > 0.001) {
        const dx = (currentPos.x - prevPositionRef.current.x) * window.innerWidth;
        const dy = (currentPos.y - prevPositionRef.current.y) * window.innerHeight;
        const dist = Math.hypot(dx, dy);
        const currentVelocity = dist / dt; // pixels per second

        // Filter out extreme transient camera tracker frame hops
        if (currentVelocity < 5000) {
          velocityRef.current = velocityRef.current * 0.75 + currentVelocity * 0.25;
        }

        if (dist > 0.01) {
          direction = { x: dx / dist, y: dy / dist };
          directionRef.current = direction;
        }

        // Activates highly-damped heavy defense model if shaking is detected
        if (velocityRef.current > 420) {
          shakeStabilizerActive = true;
        }
      }
    }

    prevPositionRef.current = { ...currentPos };
    lastTimeRef.current = currentTime;

    return {
      velocity: velocityRef.current,
      direction: directionRef.current,
      shakeStabilizerActive
    };
  }, []);

  const resetVelocity = useCallback(() => {
    prevPositionRef.current = null;
    lastTimeRef.current = 0;
    velocityRef.current = 0;
  }, []);

  return { updateVelocity, resetVelocity, velocityRef, directionRef };
}
