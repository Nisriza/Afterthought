import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { loadFilm } from '../film';
import { enterView } from '../view';
import { RideSound } from '../audio/rideSound';
import { DestinationId } from '../types/afterthought';
import { DestinationArt } from './DestinationArt';
import { PrivacyCareModal } from './PrivacyCareModal';
import { RIDE_CUTS, RIDE_LENGTH } from './rideTiming';

interface OpeningProps {
  /** The screen is fully white: whatever comes next can be put in place behind it. */
  onWhite: () => void;
}

const PLACES: DestinationId[] = ['morning-beach', 'sunset-beach', 'forest-trail', 'flower-garden', 'starry-hill', 'rainy-night'];
const GENTLE_STEP = 3.2;
/** How long to wait for the film on a slow connection before the pictures take over. */
const PATIENCE = 25;
const WHITE_IN = 1.5;

/** Start, then one rush through every place, then white. */
export function Opening({ onWhite }: OpeningProps) {
  const [phase, setPhase] = useState<'start' | 'ride' | 'gentle'>('start');
  const [white, setWhite] = useState(false);
  const [muted, setMuted] = useState(false);
  const [step, setStep] = useState(0);
  const [moving, setMoving] = useState(false);
  const [showCare, setShowCare] = useState(false);
  const [calm] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [src, setSrc] = useState<string>();
  const video = useRef<HTMLVideoElement | null>(null);
  const sound = useRef(new RideSound());
  const finished = useRef(false);
  const mutedNow = useRef(false);
  mutedNow.current = muted;

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setWhite(true);
    sound.current.stop();
    window.setTimeout(onWhite, WHITE_IN * 1000 + 250);
  }, [onWhite]);

  const begin = (gentle: boolean) => {
    enterView();
    sound.current.wake();
    if (gentle) {
      setPhase('gentle');
      return;
    }
    setPhase('ride');
    const v = video.current;
    // If the film cannot play here, drift through the pictures instead
    if (!v) setPhase('gentle');
    else if (src) void v.play().catch(() => undefined); // otherwise it starts by itself once it is here
  };

  /** The phone asks for less motion, but the ride is still there for whoever wants it. */
  const playRide = () => {
    sound.current.stop(0.4);
    sound.current = new RideSound();
    sound.current.wake();
    setMoving(false);
    setStep(0);
    setPhase('ride');
  };

  const noFilm = useCallback(() => setPhase((p) => (p === 'ride' ? 'gentle' : p)), []);
  useEffect(() => {
    if (phase === 'gentle' || src) return;
    let here = true;
    loadFilm().then((u) => { if (here) setSrc(u); }, () => { if (here) noFilm(); });
    return () => { here = false; };
  }, [phase, src, noFilm]);

  // A connection too slow for the film should not leave anyone waiting in the dark
  useEffect(() => {
    if (phase !== 'ride' || moving) return;
    const id = window.setTimeout(() => setPhase('gentle'), PATIENCE * 1000);
    return () => window.clearTimeout(id);
  }, [phase, moving]);

  useEffect(() => {
    if (phase !== 'gentle') return;
    sound.current.setMuted(mutedNow.current);
    sound.current.start(PLACES.map((_, i) => i * GENTLE_STEP), PLACES.length * GENTLE_STEP);
    const id = window.setInterval(() => setStep((s) => s + 1), GENTLE_STEP * 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  useEffect(() => {
    if (phase === 'gentle' && step >= PLACES.length) finish();
  }, [phase, step, finish]);
  useEffect(() => {
    const s = sound.current;
    return () => s.stop(0.3);
  }, []);

  const soft = 'min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e2b87d]';

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#070a10] text-[#f8f3ea]">
      {phase !== 'gentle' && (
        <video
          ref={video}
          src={src}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${phase === 'ride' && moving ? 'opacity-100' : 'opacity-0'}`}
          onPlaying={() => {
            if (moving) return;
            setMoving(true);
            sound.current.setMuted(muted);
            sound.current.start(RIDE_CUTS, RIDE_LENGTH, video.current?.currentTime ?? 0);
          }}
          onTimeUpdate={(e) => { if (phase === 'ride' && e.currentTarget.currentTime > RIDE_LENGTH - WHITE_IN) finish(); }}
          onEnded={finish}
          onError={() => { if (src) noFilm(); }}
          onCanPlay={(e) => { if (phase === 'ride' && !moving) void e.currentTarget.play().catch(() => undefined); }}
        />
      )}

      {phase === 'gentle' && PLACES.map((id, i) => (
        <div key={id} className={`absolute inset-0 transition-opacity duration-[1400ms] ${i === Math.min(step, PLACES.length - 1) ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true">
          <div className={`w-full h-full ${calm ? 'picture-breathe' : i % 2 ? 'picture-glide-back' : 'picture-glide'}`}>
            <DestinationArt id={id} />
          </div>
        </div>
      ))}

      {phase === 'ride' && !moving && (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden" role="status">
          <div className={`absolute inset-0 opacity-60 ${calm ? 'picture-breathe' : 'picture-glide'}`} aria-hidden="true"><DestinationArt id={PLACES[0]} /></div>
          <p className="relative font-display italic text-2xl text-[#ecd9bc]/85">Just a moment…</p>
        </div>
      )}

      {phase === 'start' && (
        <div className="absolute inset-0 flex flex-col justify-between px-safe pt-safe pb-safe">
          <header className="flex justify-end">
            <button type="button" onClick={() => setShowCare(true)} className={`${soft} text-[#e8dfd2]/85`}>
              <ShieldCheck className="w-4 h-4" />
              Privacy &amp; Care
            </button>
          </header>
          <main className="mx-auto w-full max-w-xl text-center flex flex-col items-center gap-9 short:gap-5 px-4">
            <div className="space-y-2.5">
              <h1 className="font-display font-normal text-5xl sm:text-6xl md:text-7xl tracking-tight leading-none">Afterthought</h1>
              <p className="font-display italic text-xl md:text-2xl text-[#ecd9bc]">A little place to leave what feels heavy.</p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => begin(calm)}
                className="min-h-[60px] px-14 rounded-full bg-[#e2b87d] text-[#17130e] font-display text-2xl hover:bg-[#ecc792] active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b87d]"
              >
                Start
              </button>
            </div>
          </main>
          <footer className="text-center pb-2 px-4">
            <p className="font-display italic text-sm sm:text-base text-[#f0e6d6]/78 max-w-md mx-auto">
              &ldquo;No one is oversharing. No one is overreacting. Everyone&rsquo;s feelings are valid.&rdquo;
            </p>
          </footer>
        </div>
      )}

      {phase !== 'start' && !white && (
        <div className="absolute inset-x-0 bottom-0 flex justify-end gap-2 px-safe pb-safe">
          {phase === 'gentle' && calm && (
            <button type="button" onClick={playRide} className={`${soft} bg-[#0d1420]/70 px-5`}>Play the ride</button>
          )}
          <button
            type="button"
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            onClick={() => { sound.current.setMuted(!muted); setMuted(!muted); }}
            className={`${soft} bg-[#0d1420]/70`}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button type="button" onClick={finish} className={`${soft} bg-[#0d1420]/70 px-5`}>Skip</button>
        </div>
      )}

      <div
        className={`absolute inset-0 bg-[#fdfaf4] pointer-events-none transition-opacity ease-in ${white ? 'opacity-100' : 'opacity-0'}`}
        style={{ transitionDuration: `${WHITE_IN}s` }}
      />
      {showCare && <PrivacyCareModal onClose={() => setShowCare(false)} />}
    </div>
  );
}
