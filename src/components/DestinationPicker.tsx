import { useState } from 'react';
import { ArrowLeft, Moon, ShieldCheck, SlidersHorizontal, Sun } from 'lucide-react';
import { AtmosphereMode, DestinationConfig, DestinationId, DESTINATIONS } from '../types/afterthought';
import { DestinationArt } from './DestinationArt';

interface DestinationPickerProps {
  atmosphere: AtmosphereMode;
  onChangeAtmosphere: (mode: AtmosphereMode) => void;
  onPickDestination: (id: DestinationId) => void;
  onBack: () => void;
  onOpenAccessibility: () => void;
  onOpenPrivacy: () => void;
}

export function DestinationPicker({
  atmosphere,
  onChangeAtmosphere,
  onPickDestination,
  onBack,
  onOpenAccessibility,
  onOpenPrivacy,
}: DestinationPickerProps) {
  const [showAll, setShowAll] = useState(false);

  const visibleDestinations: DestinationConfig[] = showAll
    ? DESTINATIONS
    : DESTINATIONS.filter((d) => d.atmosphere === atmosphere);

  return (
    <div className="absolute inset-0 z-20 flex flex-col picker-scrim px-5 md:px-10 edge-safe pt-safe pb-safe calm-scroll">
      <header className="flex items-center justify-between gap-4 pb-4 short:pb-1 border-b border-white/10">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-[#e8dfd2]/82 hover:text-[#fbf6ee] transition-colors cursor-pointer whitespace-nowrap rounded-xl px-1.5 focus-visible:outline-2 focus-visible:outline-[#e2b87d]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-1 text-sm text-[#e8dfd2]/80">
          <button
            type="button"
            onClick={onOpenPrivacy}
            aria-label="Privacy and Care"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 hover:text-[#fbf6ee] transition-colors cursor-pointer rounded-xl px-2"
          >
            <ShieldCheck className="w-4 h-4" />
            <span className="hidden sm:inline">Privacy</span>
          </button>
          <button
            type="button"
            onClick={onOpenAccessibility}
            aria-label="Comfort settings"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 hover:text-[#fbf6ee] transition-colors cursor-pointer rounded-xl px-2"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Comfort</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 flex flex-col justify-center py-6 gap-6 short:py-2 short:gap-2.5 motion-safe-fade">
        <div className="flex flex-col sm:flex-row short:flex-row sm:items-center justify-between gap-4">
          <h2 className="font-display text-3xl sm:text-4xl short:text-2xl font-normal text-[#fffaf1] over-view">
            Choose a place
          </h2>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0d1420]/70 border border-white/16 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => {
                setShowAll(false);
                onChangeAtmosphere('day');
              }}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                !showAll && atmosphere === 'day'
                  ? 'bg-[#e6c493] text-[#1a1612]'
                  : 'text-[#e5ddd2]/78 hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Day</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAll(false);
                onChangeAtmosphere('night');
              }}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                !showAll && atmosphere === 'night'
                  ? 'bg-[#e6c493] text-[#1a1612]'
                  : 'text-[#e5ddd2]/78 hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Night</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className={`min-h-[38px] px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                showAll
                  ? 'bg-[#e6c493] text-[#1a1612]'
                  : 'text-[#e5ddd2]/78 hover:text-white'
              }`}
            >
              All
            </button>
          </div>
        </div>

        <div
          className={`place-grid grid gap-4 ${
            visibleDestinations.length === 2 || visibleDestinations.length === 4
              ? 'grid-cols-1 md:grid-cols-2 max-w-3xl'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {visibleDestinations.map((dest) => (
            <button
              key={dest.id}
              type="button"
              onClick={() => onPickDestination(dest.id)}
              className="group text-left rounded-2xl overflow-hidden border border-white/20 bg-[#121926]/88 hover:border-[#e2b87d]/58 active:scale-[0.99] transition-all cursor-pointer flex flex-col focus-visible:outline-2 focus-visible:outline-[#e2b87d]"
            >
              <div className="aspect-[16/8.2] w-full overflow-hidden border-b border-white/8">
                <DestinationArt id={dest.id} />
              </div>
              <div className="p-4 sm:p-5 flex flex-col gap-1.5 short:px-3 short:py-2 short:gap-0.5">
                <h3 className="font-display text-2xl short:text-xl text-[#f7f2e8] group-hover:text-[#ffe7c2] transition-colors">
                  {dest.name}
                </h3>
                <p className="text-xs text-[#d6cebf]/70">
                  {dest.soundSummary}
                </p>
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
