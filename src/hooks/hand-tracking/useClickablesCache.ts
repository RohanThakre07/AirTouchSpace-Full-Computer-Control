import { useRef, useCallback } from 'react';

export function useClickablesCache() {
  const cachedClickablesRef = useRef<Array<{ rect: DOMRect; centerX: number; centerY: number }>>([]);
  const lastCacheTimeRef = useRef<number>(0);

  const getCachedClickables = useCallback(() => {
    const now = Date.now();
    // Cache for 120ms to prevent layout thrashing while remaining extremely dynamic
    if (now - lastCacheTimeRef.current > 120 || cachedClickablesRef.current.length === 0) {
      const elements = document.querySelectorAll('button, input, a, select, [role="button"], .clickable');
      const list: Array<{ rect: DOMRect; centerX: number; centerY: number }> = [];
      elements.forEach(el => {
        const rect = el.getBoundingClientRect();
        // Skip hidden/collapsed/virtual-cursor nodes
        if (rect.width > 0 && rect.height > 0 && el.id !== 'virtual-cursor') {
          list.push({
            rect,
            centerX: rect.left + rect.width / 2,
            centerY: rect.top + rect.height / 2
          });
        }
      });
      cachedClickablesRef.current = list;
      lastCacheTimeRef.current = now;
    }
    return cachedClickablesRef.current;
  }, []);

  return { getCachedClickables };
}
