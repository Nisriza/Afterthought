import type { WaterState } from '../scene/AfterthoughtScene';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Feather,
  MapPin,
  ShieldCheck,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AccessibilitySettings, DestinationConfig, DestinationId, Posture } from '../types/afterthought';
import { WalkInput } from '../scene/AfterthoughtScene';
import { PushPad } from './PushPad';

/** What to do with the note in your hand, in each place. */
const RITE_TEXT: Record<DestinationId, { carry: string; here: string; gone: string }> = {
  'morning-beach': { carry: 'Carry it down to the water.', here: 'The water is right here.', gone: 'The sea is taking it…' },
  'sunset-beach': { carry: 'Carry it down to the water.', here: 'The water is right here.', gone: 'The sea is taking it…' },
  'forest-trail': { carry: 'Follow the trail down to the river.', here: 'The river is right here.', gone: 'The river is taking it…' },
  'flower-garden': { carry: 'Your words are folding into a flower…', here: 'Your words are a flower now. Rub it gently between your hands.', gone: 'Petal by petal, it is leaving…' },
  'rainy-night': { carry: 'Carry it to the water running along the left side of the street.', here: 'The rain is running past you.', gone: 'The rain is taking it…' },
  'starry-hill': { carry: 'Carry it to the top of the hill.', here: 'The wind is up here.', gone: 'The wind is taking it…' },
};

interface SceneHUDProps {
  destination: DestinationConfig;
  atRestingSpot: boolean;
  posture: Posture;
  settings: AccessibilitySettings;
  caption: string;
  isReleasing: boolean;
  isCarrying: boolean;
  nearWater: boolean;
  water: WaterState;
  onDive: () => void;
  onRise: () => void;
  onLetGo: () => void;
  onPutAway: () => void;
  onChangePosture: (p: Posture) => void;
  onGoToRest: () => void;
  onOpenWriter: () => void;
  onToggleMute: () => void;
  onWalkInput: (input: WalkInput) => void;
  onChangeDestination: () => void;
  onOpenAccessibility: () => void;
  onOpenPrivacy: () => void;
}

export function SceneHUD({
  destination,
  atRestingSpot,
  posture,
  settings,
  caption,
  isReleasing,
  isCarrying,
  nearWater,
  water,
  onDive,
  onRise,
  onLetGo,
  onPutAway,
  onChangePosture,
  onGoToRest,
  onOpenWriter,
  onToggleMute,
  onWalkInput,
  onChangeDestination,
  onOpenAccessibility,
  onOpenPrivacy,
}: SceneHUDProps) {
  const [dockCollapsed, setDockCollapsed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isDayLightSurface = destination.id === 'morning-beach';
  const surfaceClass = isDayLightSurface
    ? 'bg-[#f4f1ea]/88 text-[#1d2b35] border-[#1d2b35]/14'
    : 'bg-[#0e1522]/84 text-[#f3ede2] border-white/14';
  const subtleTextClass = isDayLightSurface ? 'text-[#1d2b35]/68' : 'text-[#e2dace]/68';
  const activeTabClass = isDayLightSurface
    ? 'bg-[#2c6e87] text-white'
    : 'bg-[#e2b87d] text-[#17130e]';
  const idleTabClass = isDayLightSurface
    ? 'text-[#1d2b35]/80 hover:bg-[#1d2b35]/8'
    : 'text-[#e9e2d6]/82 hover:bg-white/10';


  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-4 md:px-6 edge-safe pt-safe pb-safe">
      {/* Compact mobile-friendly top bar */}
      <header className="flex items-center justify-between gap-3">
        <div className={`pointer-events-auto inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl border ${surfaceClass}`}>
          <button
            type="button"
            onClick={onChangeDestination}
            aria-label="Back to places"
            className="min-h-[36px] inline-flex items-center gap-1.5 text-sm hover:opacity-100 opacity-85 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Places</span>
          </button>
          <span aria-hidden="true" className={subtleTextClass}>·</span>
          <span className="font-display text-lg whitespace-nowrap truncate max-w-[140px] sm:max-w-xs">
            {destination.shortName}
          </span>
        </div>

        <div className={`pointer-events-auto inline-flex items-center gap-0.5 p-1 rounded-xl border ${surfaceClass}`}>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={settings.muted ? 'Unmute sound' : 'Mute sound'}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${idleTabClass}`}
          >
            {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenPrivacy}
            aria-label="Privacy and Care"
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${idleTabClass}`}
          >
            <ShieldCheck className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenAccessibility}
            aria-label="Comfort settings"
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${idleTabClass}`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Open unobstructed center */}
      <div className="flex-1 flex flex-col items-center justify-end pb-3 gap-2">
        {isCarrying && (
          <div role="status" className={`pointer-events-auto flex flex-col items-center gap-2.5 px-5 py-3.5 short:fixed short:top-16 short:flex-row short:py-1.5 rounded-2xl border motion-safe-fade ${surfaceClass}`}>
            <p className="font-display italic text-lg text-center">
              {nearWater ? RITE_TEXT[destination.id].here : RITE_TEXT[destination.id].carry}
            </p>
            <div className="flex items-center gap-2">
              {nearWater && (
                <button
                  type="button"
                  onClick={onLetGo}
                  className={`min-h-[44px] px-4 rounded-xl text-sm font-medium cursor-pointer whitespace-nowrap ${activeTabClass}`}
                >
                  {destination.releaseStyle === 'flower' ? 'Rub and let it go' : 'Let it fade away'}
                </button>
              )}
              <button type="button" onClick={onPutAway} className={`min-h-[44px] px-3 rounded-xl text-sm cursor-pointer whitespace-nowrap ${idleTabClass}`}>
                Not now
              </button>
            </div>
          </div>
        )}
        {isReleasing && (
          <p className={`px-4 py-2 rounded-xl border text-sm font-display italic motion-safe-fade ${surfaceClass}`}>
            {RITE_TEXT[destination.id].gone}
          </p>
        )}

        {water === 'under' && !isReleasing && !isCarrying && (
          <p role="status" className={`px-4 py-2 rounded-xl border text-sm font-display italic motion-safe-fade ${surfaceClass}`}>
            You can breathe here. Rise whenever you like.
          </p>
        )}
        {settings.soundCaptions && !isReleasing && !isCarrying && (
          <p aria-live="polite" className={`px-3 py-1 rounded-lg border text-xs ${surfaceClass}`}>
            {settings.muted
              ? 'Muted'
              : posture === 'lie' && atRestingSpot
                ? `${caption} · ${destination.lieCaption}`
                : caption}
          </p>
        )}
      </div>

      {/* Collapsible thumb-friendly bottom dock */}
      {!isReleasing && (
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            aria-label={dockCollapsed ? 'Show controls' : 'Hide controls'}
            className={`pointer-events-auto min-h-[32px] inline-flex items-center gap-1 px-3 rounded-t-lg border text-xs short:fixed short:top-3 short:rounded-lg transition-colors cursor-pointer ${surfaceClass}`}
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Show' : 'Hide'}</span>
          </button>

          {!dockCollapsed && (
            <div className="w-full flex items-end justify-between gap-2 max-w-[760px]">
              <div
                className={`pointer-events-auto inline-flex items-center gap-0.5 p-1 rounded-2xl border ${surfaceClass}`}
                role="group"
                aria-label="Posture"
              >
                {((water === 'swim' || water === 'under' ? ['stand', 'lie'] : ['stand', 'sit', 'lie']) as Posture[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={posture === p}
                    onClick={() => onChangePosture(p)}
                    className={`min-h-[44px] px-2.5 sm:px-3.5 text-xs font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                      posture === p ? activeTabClass : idleTabClass
                    }`}
                  >
                    {p === 'stand' ? (water === 'swim' || water === 'under' ? 'Swim' : 'Stand') : p === 'sit' ? 'Sit' : water === 'dry' ? 'Lie' : 'Float'}
                  </button>
                ))}
                {(water === 'swim' || water === 'under') && (
                  <button
                    type="button"
                    onClick={water === 'under' ? onRise : onDive}
                    className={`min-h-[44px] px-2.5 sm:px-3.5 text-xs font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap ${water === 'under' ? activeTabClass : idleTabClass}`}
                  >
                    {water === 'under' ? 'Rise' : 'Dive'}
                  </button>
                )}
              </div>

              {settings.showWalkControls && <PushPad onWalkInput={onWalkInput} light={isDayLightSurface} />}

              <div className={`pointer-events-auto inline-flex items-center gap-0.5 p-1 rounded-2xl border ${surfaceClass}`}>
                {!atRestingSpot && (
                  <button
                    type="button"
                    onClick={onGoToRest}
                    aria-label="Go to the resting place"
                    className={`min-h-[44px] inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${idleTabClass}`}
                  >
                    <MapPin className="w-4 h-4" />
                    <span className="hidden sm:inline">Rest</span>
                  </button>
                )}
                {!isCarrying && <button
                  type="button"
                  onClick={onOpenWriter}
                  aria-label="Write"
                  className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 sm:px-4 rounded-xl text-xs font-medium transition-colors cursor-pointer ${activeTabClass}`}
                >
                  <Feather className="w-4 h-4" />
                  <span className="hidden sm:inline">Write</span>
                </button>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
