import { Feather, Map, RotateCcw } from 'lucide-react';
import { CLOSING_MESSAGE } from '../types/afterthought';

interface ClosingOverlayProps {
  onStay: () => void;
  onWriteAgain: () => void;
  onVisitAnother: () => void;
  onLeave: () => void;
}

export function ClosingOverlay({
  onStay,
  onWriteAgain,
  onVisitAnother,
  onLeave,
}: ClosingOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-5 bg-[#070c14]/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="closing-message-title"
    >
      <div className="w-full max-w-lg short:max-w-3xl max-h-[94cqh] calm-scroll rounded-2xl border border-[#e6c79a]/24 bg-[#101723]/94 p-7 sm:p-10 short:p-5 text-center space-y-6 short:space-y-3 text-[#f5efe6] motion-safe-fade">
        <h2 id="closing-message-title" className="sr-only">
          Closing message
        </h2>

        <p className="font-display text-2xl sm:text-[1.7rem] short:text-xl short:leading-snug leading-relaxed text-[#f8f2e8] [text-wrap:balance]">
          {CLOSING_MESSAGE}
        </p>

        <p className="text-xs text-[#d6ccbc]/64">Note erased.</p>

        <div className="grid grid-cols-2 short:grid-cols-4 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onStay}
            className="min-h-[46px] px-4 rounded-xl bg-[#e2b87d] text-[#18130e] text-sm font-medium hover:bg-[#ecc792] active:scale-[0.98] transition-all cursor-pointer"
          >
            Stay
          </button>
          <button
            type="button"
            onClick={onWriteAgain}
            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-white/16 text-sm text-[#f2ece1] hover:bg-white/8 transition-colors cursor-pointer"
          >
            <Feather className="w-4 h-4" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={onVisitAnother}
            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-white/12 text-sm text-[#e6dfd3]/86 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <Map className="w-4 h-4" />
            <span>Places</span>
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-white/12 text-sm text-[#e6dfd3]/86 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}
