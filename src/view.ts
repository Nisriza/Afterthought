/** Filling the screen, and turning a phone on its side so a place has room to open up. */

type Turnable = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };
type Root = HTMLElement & { webkitRequestFullscreen?: () => void };

const ua = navigator.userAgent;
/** A phone or tablet held in the hand. */
export const handheld = navigator.maxTouchPoints > 0 && (/Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
/** Android lets a fullscreen page turn the screen. Elsewhere the app turns its own picture. */
const canTurn = handheld && !!document.fullscreenEnabled && typeof (screen.orientation as Turnable | undefined)?.lock === 'function';

const turn = (): void => {
  if (canTurn) void (screen.orientation as Turnable).lock!('landscape').catch(() => undefined);
};

let wanted = false; // after Start, until the install page
let upright = 0; // someone is typing: the keyboard stands upright, so the paper does too
let turned = false;

function settle(): void {
  const w = window.innerWidth, h = window.innerHeight;
  const next = handheld && wanted && !upright && h > w;
  const root = document.documentElement;
  root.style.setProperty('--view-w', `${h}px`);
  root.style.setProperty('--view-h', `${w}px`);
  if (next === turned) return;
  turned = next;
  root.classList.toggle('turned', turned);
  window.dispatchEvent(new Event('resize'));
}
if (handheld) window.addEventListener('resize', settle);

/** Where a finger is, or how far it moved, as seen inside the app. */
export const inView = (x: number, y: number): [number, number] => (turned ? [y, -x] : [x, y]);

/** Keep the app upright while something is being typed. Returns the way back. */
export function holdUpright(): () => void {
  upright++;
  settle();
  return () => {
    upright--;
    // Let the keyboard slide away first, so the height is the real one
    window.setTimeout(settle, 250);
  };
}

/** Must be called from a tap. */
export function enterView(): void {
  wanted = true;
  // Give the phone a moment to turn by itself before doing it here
  window.setTimeout(settle, canTurn ? 900 : 0);
  const el = document.documentElement as Root;
  try {
    // An installed app may turn even where fullscreen is refused
    if (document.fullscreenElement) turn();
    else if (el.requestFullscreen) void el.requestFullscreen({ navigationUI: 'hide' }).then(turn, turn);
    else el.webkitRequestFullscreen?.();
  } catch {
    // iPhone does not allow it; the page still fills its tab
  }
}

/** Android's back gesture leaves fullscreen; the next choice of place brings it back. */
export function keepView(): void {
  if (handheld && !document.fullscreenElement) enterView();
  else settle();
}

/** The install page needs the browser's own menu in reach. */
export function leaveView(): void {
  wanted = false;
  settle();
  try {
    screen.orientation?.unlock?.();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  } catch {
    // nothing was locked
  }
}
