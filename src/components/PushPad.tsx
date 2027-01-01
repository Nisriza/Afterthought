import { KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { Footprints } from 'lucide-react';
import { inView } from '../view';
import { WalkInput } from '../scene/AfterthoughtScene';

interface PushPadProps {
  onWalkInput: (input: WalkInput) => void;
  light: boolean;
}

const REACH = 58;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * One thumb, one gesture: push it forward and you walk where you are looking.
 * Leaning the thumb sideways turns your head. A single tap keeps you strolling
 * until the next tap, for anyone who cannot or does not want to hold.
 */
export function PushPad({ onWalkInput, light }: PushPadProps) {
  const start = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [strolling, setStrolling] = useState(false);
  const [used, setUsed] = useState(false);

  const send = useRef(onWalkInput);
  send.current = onWalkInput;
  useEffect(() => () => send.current({ forward: 0, turn: 0 }), []);

  const stroll = (on: boolean) => {
    setStrolling(on);
    setUsed(true);
    onWalkInput({ forward: on ? 0.8 : 0, turn: 0 });
  };

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const [dx, dy] = inView(e.clientX - s.x, e.clientY - s.y);
    if (!s.moved && Math.hypot(dx, dy) < 7) return;
    s.moved = true;
    setUsed(true);
    setStrolling(false);
    setKnob({ x: clamp(dx, -REACH * 0.6, REACH * 0.6), y: clamp(dy, -REACH, REACH * 0.45) });
    const side = Math.abs(dx) < 14 ? 0 : (dx - Math.sign(dx) * 14) / 60;
    onWalkInput({ forward: clamp(-dy / REACH, -0.5, 1), turn: clamp(side, -1, 1) * 0.8 });
  };
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    setKnob({ x: 0, y: 0 });
    if (s.moved) onWalkInput({ forward: 0, turn: 0 });
    else stroll(!strolling);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    stroll(!strolling);
  };

  const ink = light ? 'text-[#1d2b35]' : 'text-[#f3ede2]';
  return (
    <div className="pointer-events-auto relative flex flex-col items-center">
      {!used && (
        <span className={`absolute -top-16 short:-top-6 text-xs whitespace-nowrap ${light ? 'text-[#1d2b35]' : 'text-white'} drop-shadow`}>Push forward to walk</span>
      )}
      <button
        type="button"
        aria-label="Push forward to walk. Tap to keep walking or to stop."
        aria-pressed={strolling}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        className={`relative w-[84px] h-[84px] rounded-full border touch-none cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#e2b87d] ${ink} ${
          light ? 'bg-white/35 border-[#1d2b35]/25' : 'bg-black/25 border-white/25'
        } ${strolling ? 'ring-2 ring-[#e2b87d]' : ''}`}
      >
        <span
          className={`absolute left-1/2 top-1/2 w-[52px] h-[52px] -ml-[26px] -mt-[26px] rounded-full flex items-center justify-center ${
            light ? 'bg-white/85' : 'bg-white/20'
          }`}
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)`, transition: start.current ? 'none' : 'transform 200ms ease-out' }}
        >
          <Footprints className="w-5 h-5" />
        </span>
      </button>
    </div>
  );
}
