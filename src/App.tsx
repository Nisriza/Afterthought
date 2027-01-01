import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilitySettings,
  AppStage,
  AtmosphereMode,
  DEFAULT_ACCESSIBILITY,
  DestinationId,
  getDestination,
  Posture,
} from './types/afterthought';
import { AfterthoughtSceneController, WalkInput, WaterState } from './scene/AfterthoughtScene';
import { handheld, keepView } from './view';
import { WelcomeOverlay } from './components/WelcomeOverlay';
import { DestinationPicker } from './components/DestinationPicker';
import { SceneHUD } from './components/SceneHUD';
import { PaperWriter } from './components/PaperWriter';
import { ClosingOverlay } from './components/ClosingOverlay';
import { AccessibilityPanel } from './components/AccessibilityPanel';
import { PrivacyCareModal } from './components/PrivacyCareModal';
import { DestinationArt } from './components/DestinationArt';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<AfterthoughtSceneController | null>(null);

  const [stage, setStage] = useState<AppStage>('welcome');
  const [atmosphere, setAtmosphere] = useState<AtmosphereMode>('day');
  const [destinationId, setDestinationId] = useState<DestinationId>('flower-garden');
  const [posture, setPosture] = useState<Posture>('stand');
  const [atRestingSpot, setAtRestingSpot] = useState(false);
  const [settings, setSettings] = useState<AccessibilitySettings>(DEFAULT_ACCESSIBILITY);
  const [caption, setCaption] = useState<string>('Soft breeze · Bees · Birdsong');
  const [nearWater, setNearWater] = useState(false);
  const [water, setWater] = useState<WaterState>('dry');
  const [contextLost, setContextLost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showAccessibility, setShowAccessibility] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  /** The first Day / Night choice appears out of the white that ends the opening ride. */
  const [fromWhite, setFromWhite] = useState(true);

  const destination = getDestination(destinationId);

  // Mount Three.js WebGL scene once outside React HUD overlays
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const controller = new AfterthoughtSceneController(el, 'flower-garden', DEFAULT_ACCESSIBILITY, {
      onArrivalChange: (arrived) => setAtRestingSpot(arrived),
      onPostureChange: (p) => setPosture(p),
      onLoading: (busy, failed) => {
        setLoading(busy);
        setLoadFailed(failed);
      },
      onReleaseComplete: () => setStage('closing'),
      onNearWater: (near) => setNearWater(near),
      onWaterChange: (w) => setWater(w),
      onCaptionChange: (c) => setCaption(c),
      onContextLost: (lost) => setContextLost(lost),
    });
    controllerRef.current = controller;
    if (import.meta.env.DEV) (window as unknown as { __afterthought?: unknown }).__afterthought = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Propagate accessibility updates without tearing down WebGL context
  useEffect(() => {
    controllerRef.current?.updateSettings(settings);
  }, [settings]);

  const handleSelectAtmosphere = useCallback((mode: AtmosphereMode) => {
    keepView();
    controllerRef.current?.unlockAudio();
    setAtmosphere(mode);
    setFromWhite(false);
    const previewId: DestinationId = mode === 'day' ? 'flower-garden' : 'starry-hill';
    setDestinationId(previewId);
    controllerRef.current?.preview(previewId);
    setStage('destinations');
  }, []);

  const handlePickDestination = useCallback((id: DestinationId) => {
    keepView();
    const ctrl = controllerRef.current;
    ctrl?.unlockAudio();
    setDestinationId(id);
    setPosture('stand');
    setAtRestingSpot(false);
    setCaption(getDestination(id).spatialCaptionBase);
    ctrl?.loadWorld(id);
    ctrl?.setAmbientMode(false);
    setStage('scene');
  }, []);

  const handleChangePosture = useCallback((p: Posture) => {
    setPosture(p);
    controllerRef.current?.setPosture(p);
  }, []);

  const handleGoToRest = useCallback(() => {
    controllerRef.current?.goToRestingSpot();
  }, []);

  const handleWalkInput = useCallback((input: WalkInput) => {
    controllerRef.current?.unlockAudio();
    controllerRef.current?.setWalkInput(input);
  }, []);

  const handleOpenWriter = useCallback(() => {
    setStage('writing');
  }, []);

  const handleReleaseNote = useCallback(() => {
    const ctrl = controllerRef.current;
    ctrl?.unlockAudio();
    setStage('carrying');
    ctrl?.startCarry();
  }, []);

  const handleLetGo = useCallback(() => {
    setStage('releasing');
    controllerRef.current?.letGo();
  }, []);

  const handlePutAway = useCallback(() => {
    controllerRef.current?.clearRelease();
    setStage('scene');
  }, []);

  const handleCloseWriter = useCallback(() => {
    setStage('scene');
  }, []);

  const handleToggleMute = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setSettings((prev) => ({ ...prev, muted: !prev.muted }));
  }, []);

  const handleReturnToWelcome = useCallback(() => {
    controllerRef.current?.clearRelease();
    controllerRef.current?.setAmbientMode(true);
    setAtRestingSpot(false);
    setPosture('stand');
    setStage('welcome');
  }, []);

  const handleVisitAnother = useCallback(() => {
    controllerRef.current?.clearRelease();
    controllerRef.current?.setAmbientMode(true);
    setAtRestingSpot(false);
    setPosture('stand');
    setStage('destinations');
  }, []);

  const textScaleClass =
    settings.textScale === 'large'
      ? 'text-scale-large'
      : settings.textScale === 'xlarge'
        ? 'text-scale-xlarge'
        : '';

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-[#0a0f17] ${textScaleClass} ${
        settings.reducedMotion ? 'reduced-motion' : ''
      }`}
    >
      {/* Dedicated WebGL container kept isolated from React HUD overlays */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        style={{ filter: `brightness(${settings.brightness})` }}
        aria-label={`Interactive 3D view of ${destination.name}`}
      />

      {/* Graceful fallback backdrop if WebGL context is ever lost */}
      {contextLost && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0d1420] p-6">
          <div className="max-w-md w-full rounded-2xl overflow-hidden border border-white/14 bg-[#121a28] text-center">
            <div className="aspect-[16/9]">
              <DestinationArt id={destination.id} />
            </div>
            <div className="p-6 space-y-2">
              <h2 className="font-display text-2xl text-[#f7f2e8]">{destination.name}</h2>
              <p className="text-sm text-[#ddd6ca]/78">
                The 3D view paused briefly, but your quiet space and paper writing are still here.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* A picture of the same place until the living one is ready */}
      {(stage === 'welcome' || stage === 'destinations') && (
        <div className={`absolute inset-0 z-[6] overflow-hidden pointer-events-none transition-opacity duration-[1600ms] ${handheld || loading || loadFailed ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true">
          <img key={atmosphere} src={`/assets/real/backdrop-${atmosphere}.webp`} alt="" className="backdrop-drift w-full h-full object-cover" />
        </div>
      )}

      {/* The place itself, as a picture, while it is being prepared */}
      <div
        className={`absolute inset-0 z-[5] bg-[#070a10] overflow-hidden transition-opacity duration-[1400ms] pointer-events-none flex items-center justify-center ${
          loading || loadFailed ? 'opacity-100' : 'opacity-0'
        }`}
        role="status"
      >
        {stage !== 'welcome' && stage !== 'destinations' && loading && (
          <>
            <div className="picture-glide absolute inset-0" aria-hidden="true">
              <DestinationArt id={destinationId} />
            </div>
            <p className="relative px-5 py-2.5 rounded-2xl bg-[#0d1420]/70 font-display italic text-2xl text-[#fbf1df]">Walking there…</p>
          </>
        )}
        {loadFailed && stage === 'scene' && (
          <div className="pointer-events-auto text-center space-y-4 p-6">
            <p className="text-[#ecd9bc]">This place could not be opened.</p>
            <button
              type="button"
              onClick={() => handlePickDestination(destinationId)}
              className="min-h-[44px] px-5 rounded-xl bg-[#e2b87d] text-[#17130e] text-sm font-medium cursor-pointer"
            >
              Try again
            </button>
          </div>
        )}
      </div>

      {/* Stage Overlays */}
      {stage === 'welcome' && (
        <WelcomeOverlay
          onSelectAtmosphere={handleSelectAtmosphere}
          onOpenAccessibility={() => setShowAccessibility(true)}
          onOpenPrivacy={() => setShowPrivacy(true)}
        />
      )}

      {stage === 'destinations' && (
        <DestinationPicker
          atmosphere={atmosphere}
          onChangeAtmosphere={handleSelectAtmosphere}
          onPickDestination={handlePickDestination}
          onBack={handleReturnToWelcome}
          onOpenAccessibility={() => setShowAccessibility(true)}
          onOpenPrivacy={() => setShowPrivacy(true)}
        />
      )}

      {(stage === 'scene' || stage === 'carrying' || stage === 'releasing') && (
        <SceneHUD
          destination={destination}
          atRestingSpot={atRestingSpot}
          posture={posture}
          settings={settings}
          caption={caption}
          isReleasing={stage === 'releasing'}
          isCarrying={stage === 'carrying'}
          nearWater={nearWater}
          water={water}
          onDive={() => controllerRef.current?.dive()}
          onRise={() => controllerRef.current?.rise()}
          onLetGo={handleLetGo}
          onPutAway={handlePutAway}
          onChangePosture={handleChangePosture}
          onGoToRest={handleGoToRest}
          onOpenWriter={handleOpenWriter}
          onToggleMute={handleToggleMute}
          onWalkInput={handleWalkInput}
          onChangeDestination={handleVisitAnother}
          onOpenAccessibility={() => setShowAccessibility(true)}
          onOpenPrivacy={() => setShowPrivacy(true)}
        />
      )}

      {stage === 'writing' && (
        <PaperWriter
          destination={destination}
          onRelease={handleReleaseNote}
          onClose={handleCloseWriter}
        />
      )}

      {stage === 'closing' && (
        <ClosingOverlay
          onStay={() => setStage('scene')}
          onWriteAgain={() => setStage('writing')}
          onVisitAnother={handleVisitAnother}
          onLeave={handleReturnToWelcome}
        />
      )}

      {/* The ride ends in white, and the white opens onto the garden */}
      {fromWhite && <div className="white-veil absolute inset-0 z-[25] bg-[#fdfaf4] pointer-events-none" aria-hidden="true" />}

      {showAccessibility && (
        <AccessibilityPanel
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowAccessibility(false)}
        />
      )}

      {showPrivacy && <PrivacyCareModal onClose={() => setShowPrivacy(false)} />}
    </div>
  );
}
