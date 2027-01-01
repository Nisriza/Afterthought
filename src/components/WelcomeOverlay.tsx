import { Moon, ShieldCheck, SlidersHorizontal, Sun } from 'lucide-react';
import { AtmosphereMode } from '../types/afterthought';

interface WelcomeOverlayProps {
  onSelectAtmosphere: (mode: AtmosphereMode) => void;
  onOpenAccessibility: () => void;
  onOpenPrivacy: () => void;
}

export function WelcomeOverlay({
  onSelectAtmosphere,
  onOpenAccessibility,
  onOpenPrivacy,
}: WelcomeOverlayProps) {
  const corner = `min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 text-sm transition-colors cursor-pointer rounded-xl px-2.5 focus-visible:outline-2 focus-visible:outline-[#e2b87d] ${
    'text-[#fbf6ee] hover:text-white bg-[#0d1420]/45'
  }`;
  return (
    <div className={`absolute inset-0 z-20 flex flex-col justify-between px-6 md:px-10 edge-safe pt-safe pb-safe welcome-scrim`}>
      {/* Quiet utility corner only — no duplicate brand title */}
      <header className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onOpenPrivacy}
          aria-label="Privacy and Care"
          className={corner}
        >
          <ShieldCheck className="w-4 h-4" />
          <span className="hidden sm:inline">Privacy</span>
        </button>
        <button
          type="button"
          onClick={onOpenAccessibility}
          aria-label="Comfort settings"
          className={corner}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span className="hidden sm:inline">Comfort</span>
        </button>
      </header>

      {/* Single calm focal anchor */}
      <main className="mx-auto w-full max-w-xl text-center flex flex-col items-center gap-8 short:gap-4 short:-mt-9 motion-safe-fade">
        <div className="space-y-2.5">
          <h1 className={`font-display font-normal text-5xl sm:text-6xl md:text-7xl short:text-5xl tracking-tight leading-none text-[#fffaf1] over-view`}>
            Afterthought
          </h1>
          <p className={`font-display italic text-xl md:text-2xl text-[#fff0d6] over-view`}>
            A little place to leave what feels heavy.
          </p>
        </div>

        {/* Clean Day / Night choice */}
        <div className="grid grid-cols-2 gap-3.5 sm:gap-4 w-full max-w-sm sm:max-w-md">
          <button
            type="button"
            onClick={() => onSelectAtmosphere('day')}
            className="group min-h-[112px] short:min-h-[76px] p-5 short:p-2 short:gap-1 rounded-2xl border border-[#f5e5cb]/40 bg-[#22303c]/80 hover:bg-[#22303c]/92 hover:border-[#efd0a2]/60 active:scale-[0.98] transition-all cursor-pointer flex flex-col items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-[#e2b87d]"
          >
            <Sun className="w-6 h-6 text-[#f5d5a1]" strokeWidth={1.6} />
            <span className="font-display text-2xl text-[#fbf6ee]">Day</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectAtmosphere('night')}
            className="group min-h-[112px] short:min-h-[76px] p-5 short:p-2 short:gap-1 rounded-2xl border border-[#c8d8f0]/36 bg-[#0d1420]/80 hover:bg-[#141f31]/92 hover:border-[#e2b87d]/58 active:scale-[0.98] transition-all cursor-pointer flex flex-col items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-[#e2b87d]"
          >
            <Moon className="w-6 h-6 text-[#c6daf7]" strokeWidth={1.6} />
            <span className="font-display text-2xl text-[#fbf6ee]">Night</span>
          </button>
        </div>
      </main>

      {/* Core message only */}
      <footer className="text-center pb-2">
        <p className={`font-display italic text-sm sm:text-base max-w-md mx-auto text-[#fff6e8] over-view`}>
          &ldquo;No one is oversharing. No one is overreacting. Everyone&rsquo;s feelings are valid.&rdquo;
        </p>
      </footer>
    </div>
  );
}
