import { useEffect, useState } from 'react';
import { Send, Trash2, X } from 'lucide-react';
import { holdUpright } from '../view';
import { DestinationConfig } from '../types/afterthought';

interface PaperWriterProps {
  destination: DestinationConfig;
  onRelease: () => void;
  onClose: () => void;
}

export function PaperWriter({ destination, onRelease, onClose }: PaperWriterProps) {
  const [ephemeralText, setEphemeralText] = useState('');

  useEffect(holdUpright, []);
  useEffect(() => {
    return () => {
      setEphemeralText('');
    };
  }, []);

  const handleRelease = () => {
    setEphemeralText('');
    onRelease();
  };

  const handleDiscard = () => {
    setEphemeralText('');
    onClose();
  };

  const isBottle = destination.releaseStyle === 'bottle';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-6 short:p-2 edge-safe bg-[#070b12]/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paper-writer-title"
    >
      <div className="paper-sheet paper-layout relative w-full max-w-lg rounded-2xl p-6 sm:p-8 text-[#2e261f] motion-safe-fade flex flex-col gap-4 max-h-[90cqh]">
        <div className="paper-head flex items-start justify-between gap-3">
          <h2 id="paper-writer-title" className="font-display text-2xl sm:text-3xl font-normal text-[#2b231c]">
            Something on your mind? Leave it here.
          </h2>
          <button
            type="button"
            onClick={handleDiscard}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#5c4e3e] hover:bg-[#3f3326]/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <label htmlFor="afterthought-paper-input" className="sr-only">
          Write your thoughts here. Text is never saved.
        </label>
        <textarea
          id="afterthought-paper-input"
          autoFocus
          value={ephemeralText}
          onChange={(e) => setEphemeralText(e.target.value)}
          placeholder="Write freely, or leave it blank…"
          rows={6}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="paper-textarea w-full text-xl sm:text-2xl min-h-[200px] max-h-[42cqh]"
        />

        <div className="paper-actions pt-3 border-t border-[#8a765c]/22 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleDiscard}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[#6c5b49] hover:text-[#2b231c] hover:bg-[#3f3326]/8 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Discard</span>
          </button>

          <button
            type="button"
            onClick={handleRelease}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 text-sm font-medium bg-[#3c2f24] text-[#f7f1e7] hover:bg-[#2a2018] active:scale-[0.98] rounded-xl transition-all cursor-pointer whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>{isBottle ? 'Put in a bottle' : destination.releaseStyle === 'flower' ? 'Turn it into a flower' : 'Hold it'}</span>
          </button>
        </div>

        <p className="paper-note text-[11px] text-center text-[#6e5f4e]/85">
          Temporary memory only. Erased when released or closed.
        </p>
      </div>
    </div>
  );
}
