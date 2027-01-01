import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {isInstalled, onInstalledChange} from './install';
import {InstallGate} from './components/InstallGate';
import {Opening} from './components/Opening';
import './index.css';

const loadApp = () => import('./App.tsx');
const App = lazy(loadApp);

/** A link opens the install page. The ride and the places are inside the installed app. */
const GATED = import.meta.env.PROD;
const openedInside = !GATED || isInstalled();

function Root() {
  const [inside, setInside] = useState(openedInside);
  const [arrived, setArrived] = useState(false);
  const arrive = useCallback(() => setArrived(true), []);
  // Once inside, stay inside: a display change must never interrupt someone's visit.
  useEffect(() => onInstalledChange(() => { if (isInstalled()) setInside(true); }), []);
  // Fetch the space itself while the ride plays
  useEffect(() => { if (inside) void loadApp().catch(() => undefined); }, [inside]);

  if (!inside) return <div className="relative w-full h-full"><InstallGate /></div>;
  if (!arrived) return <div className="relative w-full h-full"><Opening onWhite={arrive} /></div>;
  return (
    <div className="relative w-full h-full bg-[#fdfaf4]">
      <Suspense fallback={null}><App /></Suspense>
    </div>
  );
}

if (GATED && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

createRoot(document.getElementById('root')!).render(<Root />);
