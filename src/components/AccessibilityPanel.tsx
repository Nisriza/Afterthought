import { X } from 'lucide-react';
import { AccessibilitySettings, TextScale } from '../types/afterthought';

interface AccessibilityPanelProps {
  settings: AccessibilitySettings;
  onChange: (next: AccessibilitySettings) => void;
  onClose: () => void;
}

export function AccessibilityPanel({ settings, onChange, onClose }: AccessibilityPanelProps) {
  const update = <K extends keyof AccessibilitySettings>(key: K, value: AccessibilitySettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070b12]/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="comfort-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/14 bg-[#111824] text-[#f3ede2] p-6 sm:p-7 space-y-6 max-h-[90cqh] calm-scroll motion-safe-fade">
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/10">
          <div>
            <h2 id="comfort-title" className="font-display text-2xl sm:text-3xl font-normal">
              Comfort &amp; Accessibility
            </h2>
            <p className="text-xs text-[#dfd7c9]/70 mt-1">
              Adjust sound, movement, and visual warmth to suit how you feel right now.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comfort settings"
            className="p-2 rounded-lg text-[#e0d8cb]/80 hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sound */}
        <section className="space-y-4">
          <h3 className="text-sm font-medium text-[#e7ca9f]">Sound</h3>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <span>Mute environmental audio</span>
            <input
              type="checkbox"
              checked={settings.muted}
              onChange={(e) => update('muted', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#e0d8cb]/82">
              <label htmlFor="volume-slider">Volume</label>
              <span className="tabular-nums">{Math.round(settings.volume * 100)}%</span>
            </div>
            <input
              id="volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.volume}
              onChange={(e) => update('volume', parseFloat(e.target.value))}
              className="calm-slider w-full text-[#4a5568]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#e0d8cb]/82">
              <label htmlFor="sensory-slider">Sensory softness (audio detail)</label>
              <span className="tabular-nums">{Math.round(settings.sensoryIntensity * 100)}%</span>
            </div>
            <input
              id="sensory-slider"
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={settings.sensoryIntensity}
              onChange={(e) => update('sensoryIntensity', parseFloat(e.target.value))}
              className="calm-slider w-full text-[#4a5568]"
            />
          </div>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <span>Show visual sound captions</span>
            <input
              type="checkbox"
              checked={settings.soundCaptions}
              onChange={(e) => update('soundCaptions', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer"
            />
          </label>
        </section>

        {/* Movement */}
        <section className="space-y-4 pt-4 border-t border-white/10">
          <h3 className="text-sm font-medium text-[#e7ca9f]">Movement</h3>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <div>
              <div>Reduced motion</div>
              <div className="text-xs text-[#d6cec0]/66">Calms camera glides, head bob, and drifting motion</div>
            </div>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => update('reducedMotion', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <span>Show the walking pad</span>
            <input
              type="checkbox"
              checked={settings.showWalkControls}
              onChange={(e) => update('showWalkControls', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* Visual Effects & Text */}
        <section className="space-y-4 pt-4 border-t border-white/10">
          <h3 className="text-sm font-medium text-[#e7ca9f]">Visuals &amp; Text</h3>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#e0d8cb]/82">
              <label htmlFor="brightness-slider">Scene brightness</label>
              <span className="tabular-nums">{Math.round(settings.brightness * 100)}%</span>
            </div>
            <input
              id="brightness-slider"
              type="range"
              min={0.7}
              max={1.2}
              step={0.02}
              value={settings.brightness}
              onChange={(e) => update('brightness', parseFloat(e.target.value))}
              className="calm-slider w-full text-[#4a5568]"
            />
          </div>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <div>
              <div>Reduced visual effects</div>
              <div className="text-xs text-[#d6cec0]/66">Clears raindrops from your eyes, calms twinkling and motes</div>
            </div>
            <input
              type="checkbox"
              checked={settings.reducedVisualEffects}
              onChange={(e) => update('reducedVisualEffects', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 text-sm cursor-pointer">
            <div>
              <div>Blink when rain reaches your eyes</div>
              <div className="text-xs text-[#d6cec0]/66">Optional and off by default for visual comfort</div>
            </div>
            <input
              type="checkbox"
              checked={settings.rainBlinkingEnabled}
              onChange={(e) => update('rainBlinkingEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#e2b87d] cursor-pointer shrink-0"
            />
          </label>

          <div className="space-y-2">
            <span className="text-sm block">Text size</span>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/6 border border-white/10">
              {([
                ['standard', 'Standard'],
                ['large', 'Large'],
                ['xlarge', 'Extra large'],
              ] as Array<[TextScale, string]>).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => update('textScale', val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    settings.textScale === val
                      ? 'bg-[#e2b87d] text-[#17130e]'
                      : 'text-[#e6dfd4]/80 hover:bg-white/8'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[#e2b87d] text-[#18130e] text-sm font-medium hover:bg-[#ecc792] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
