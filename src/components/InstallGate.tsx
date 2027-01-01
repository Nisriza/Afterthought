import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { canPrompt, detectPlatform, onOffer, Platform, promptInstall } from '../install';
import { loadFilm } from '../film';
import { leaveView } from '../view';
import { PrivacyCareModal } from './PrivacyCareModal';

const STEPS: Record<Platform, { intro: string; steps: string[] }> = {
  ios: {
    intro: 'On iPhone and iPad it takes three taps:',
    steps: ['Tap the Share button (it may be inside the “…” menu).', 'Choose “Add to Home Screen”, then “Add”.', 'Open Afterthought from your home screen.'],
  },
  android: {
    intro: 'If no install button appears here:',
    steps: ['Open the browser menu (⋮).', 'Choose “Install app” or “Add to Home screen”.', 'Open Afterthought from your home screen.'],
  },
  chromium: {
    intro: 'If no install button appears here:',
    steps: ['Look for the install icon in the address bar, or open the browser menu.', 'Choose “Install Afterthought”.', 'Open it like any other app.'],
  },
  'mac-safari': {
    intro: 'In Safari on a Mac:',
    steps: ['Open the File menu.', 'Choose “Add to Dock”.', 'Open Afterthought from your Dock.'],
  },
  'in-app-android': {
    intro: 'This page is open inside another app, which cannot install it.',
    steps: ['Open it in Chrome with the button below.', 'Then tap Install.'],
  },
  'in-app-ios': {
    intro: 'This page is open inside another app, which cannot install it.',
    steps: ['Copy the link below.', 'Open Safari and paste it there.', 'Then tap Share and “Add to Home Screen”.'],
  },
  unsupported: {
    intro: 'This browser cannot install apps.',
    steps: ['Copy the link below.', 'Open it in Chrome or Edge, then choose Install.'],
  },
};

const primary = 'min-h-[48px] w-full inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-[#e2b87d] text-[#17130e] text-sm font-medium hover:bg-[#ecc792] transition-colors cursor-pointer';

export function InstallGate() {
  const [platform] = useState(() => detectPlatform());
  const [ready, setReady] = useState(canPrompt);
  const [installed, setInstalled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCare, setShowCare] = useState(false);

  useEffect(leaveView, []);
  useEffect(() => {
    const done = () => {
      setInstalled(true);
      void loadFilm().catch(() => undefined); // ready for the first visit
    };
    window.addEventListener('appinstalled', done);
    const off = onOffer(() => setReady(canPrompt()));
    setReady(canPrompt());
    return () => {
      window.removeEventListener('appinstalled', done);
      off();
    };
  }, []);

  const link = window.location.origin + '/';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const help = STEPS[platform];
  const needsLink = platform === 'in-app-ios' || platform === 'unsupported';

  return (
    <main className="install-view h-full calm-scroll overflow-y-auto text-[#f3ede2] px-safe pt-safe pb-safe">
      <div className="min-h-full max-w-sm mx-auto flex flex-col items-center justify-center text-center gap-6 py-6">
        <img src="/icons/icon-192.png" alt="" width={96} height={96} className="rounded-3xl" />
        <div className="space-y-1">
          <h1 className="font-display text-5xl">Afterthought</h1>
          <p className="font-display italic text-xl text-[#ecd9bc]/90">A little place to leave what feels heavy.</p>
        </div>

        {installed ? (
          <p role="status" className="text-base leading-relaxed">
            It is installed. You can close this page and open Afterthought from your home screen or app list.
          </p>
        ) : (
          <>
            {ready && (
              <button type="button" onClick={() => void promptInstall()} className={primary}>
                <Download className="w-4 h-4" />
                Install Afterthought
              </button>
            )}
            {!ready && (
              <div className="w-full text-left rounded-2xl border border-white/14 bg-[#111824] p-5 space-y-3">
                <p className="text-sm text-[#e4ddd1]">{help.intro}</p>
                <ol className="list-decimal pl-5 space-y-2 text-sm text-[#e4ddd1]">
                  {help.steps.map((s) => <li key={s}>{s}</li>)}
                </ol>
                {platform === 'in-app-android' && (
                  <a href={`intent://${window.location.host}/#Intent;scheme=https;package=com.android.chrome;end`} className={primary}>
                    Open in Chrome
                  </a>
                )}
                {needsLink && (
                  <>
                    <p className="text-sm break-all select-text text-[#ecd9bc]">{link}</p>
                    <button type="button" onClick={() => void copy()} className={primary}>
                      {copied ? 'Copied' : 'Copy link'}
                    </button>
                  </>
                )}
              </div>
            )}
            <p className="text-xs text-[#dfd7c9]/80">
              Free. No account. Nothing you write is saved or sent. Already installed? Open it from your home screen.
            </p>
          </>
        )}

        <button
          type="button"
          onClick={() => setShowCare(true)}
          className="min-h-[44px] px-4 text-sm underline underline-offset-4 text-[#ecd9bc] cursor-pointer"
        >
          Need to talk to someone now?
        </button>
      </div>
      {showCare && <PrivacyCareModal onClose={() => setShowCare(false)} />}
    </main>
  );
}
