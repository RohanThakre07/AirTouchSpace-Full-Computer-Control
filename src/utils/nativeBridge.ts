export function getFlutterBridge(): any {
  try {
    const f = (window as any).flutter_inappwebview;
    if (f && typeof f.callHandler === 'function') return f;
  } catch {}
  return null;
}

export function isInFlutterWebView(): boolean {
  return getFlutterBridge() !== null;
}

export function nativeMouseMove(nx: number, ny: number): boolean {
  const f = getFlutterBridge();
  if (!f) return false;
  try {
    f.callHandler('nativeMouseMove', nx, ny);
    return true;
  } catch { return false; }
}

export function nativeMouseClick(button: string = 'left'): boolean {
  const f = getFlutterBridge();
  if (!f) return false;
  try {
    f.callHandler('nativeMouseClick', button);
    return true;
  } catch { return false; }
}

export function nativeMouseDoubleClick(): boolean {
  const f = getFlutterBridge();
  if (!f) return false;
  try {
    f.callHandler('nativeMouseDoubleClick');
    return true;
  } catch { return false; }
}

export function nativeMouseScroll(dy: number, dx: number = 0): boolean {
  const f = getFlutterBridge();
  if (!f) return false;
  try {
    f.callHandler('nativeMouseScroll', dy, dx);
    return true;
  } catch { return false; }
}
