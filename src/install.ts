/** Everything about living on the home screen instead of in a browser tab. */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type Platform = 'in-app-android' | 'in-app-ios' | 'ios' | 'android' | 'mac-safari' | 'chromium' | 'unsupported';

const standaloneQuery = window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)');

/** Ask before going fullscreen: inside fullscreen the browser no longer says how the page was opened. */
export function isInstalled(): boolean {
  return standaloneQuery.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function onInstalledChange(fn: () => void): () => void {
  standaloneQuery.addEventListener('change', fn);
  return () => standaloneQuery.removeEventListener('change', fn);
}

export function detectPlatform(ua = navigator.userAgent, touch = navigator.maxTouchPoints): Platform {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
  const android = /Android/.test(ua);
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Line\/|MicroMessenger|Snapchat|Twitter|; wv\)/i.test(ua);
  if (inApp && android) return 'in-app-android';
  if (inApp && ios) return 'in-app-ios';
  if (ios) return 'ios';
  if (android) return 'android';
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'mac-safari';
  if (/Chrome|Chromium|Edg/.test(ua)) return 'chromium';
  return 'unsupported';
}

// The browser may offer installation before React is on screen, so listen from the start.
let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e as InstallPromptEvent;
  listeners.forEach((l) => l());
});

export const canPrompt = (): boolean => offer !== null;

export function onOffer(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export async function promptInstall(): Promise<boolean> {
  const e = offer;
  if (!e) return false;
  offer = null; // a prompt can only be used once
  await e.prompt();
  const ok = (await e.userChoice).outcome === 'accepted';
  listeners.forEach((l) => l());
  return ok;
}
