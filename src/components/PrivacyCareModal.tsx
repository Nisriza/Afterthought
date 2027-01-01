import { X } from 'lucide-react';

interface PrivacyCareModalProps {
  onClose: () => void;
}

export function PrivacyCareModal({ onClose }: PrivacyCareModalProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070b12]/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-care-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/14 bg-[#111824] text-[#f3ede2] p-6 sm:p-8 space-y-6 max-h-[90cqh] calm-scroll motion-safe-fade">
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/10">
          <div>
            <h2 id="privacy-care-title" className="font-display text-3xl font-normal">
              Privacy &amp; Care
            </h2>
            <p className="text-xs text-[#dfd7c9]/70 mt-1">
              Honest details on how your space stays private, plus where to find human support.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Privacy and Care information"
            className="p-2 rounded-lg text-[#e0d8cb]/80 hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <section className="space-y-2.5 text-sm text-[#e4ddd1]/86 leading-relaxed">
          <h3 className="text-sm font-medium text-[#e7ca9f]">How your writing is handled</h3>
          <p>
            Afterthought has no login, account, password, or personal profile. When you choose to write on a sheet of paper, your text exists strictly in temporary memory on your device and is never uploaded, stored in browser storage, logged, or shared.
          </p>
          <p className="text-xs text-[#cfc6b7]/76">
            As soon as you release, discard, or close the note, the text is erased from memory. Please keep in mind that no app can guarantee privacy if a device or operating system itself is compromised.
          </p>
        </section>

        <section className="space-y-2.5 pt-4 border-t border-white/10 text-sm text-[#e4ddd1]/86 leading-relaxed">
          <h3 className="text-sm font-medium text-[#e7ca9f]">When you need real human support</h3>
          <p>
            Afterthought is designed for quiet reflection, relaxation, and symbolic expression. It does not diagnose, treat, or replace professional mental health care or emergency support.
          </p>
          <p>
            If things feel overwhelming or unsafe, please consider reaching out to someone you trust or a qualified local professional:
          </p>
          <ul className="space-y-1.5 text-xs text-[#dbd3c5]/82 pt-1">
            <li>US &amp; Canada: Call or text <strong className="text-[#f6efe3]">988</strong> (Suicide &amp; Crisis Lifeline, 24/7)</li>
            <li>United Kingdom: Call <strong className="text-[#f6efe3]">111</strong> or Samaritans at <strong className="text-[#f6efe3]">116 123</strong></li>
            <li>Australia: Call Lifeline at <strong className="text-[#f6efe3]">13 11 14</strong></li>
            <li>Malaysia: Befrienders KL at <strong className="text-[#f6efe3]">03-7627 2929</strong></li>
            <li>International: Visit <strong className="text-[#f6efe3]">findahelpline.com</strong> for free, confidential local support</li>
          </ul>
        </section>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[#e2b87d] text-[#18130e] text-sm font-medium hover:bg-[#ecc792] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
