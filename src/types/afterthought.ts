export type AtmosphereMode = 'day' | 'night';

export type DestinationId =
  | 'starry-hill'
  | 'morning-beach'
  | 'sunset-beach'
  | 'rainy-night'
  | 'forest-trail'
  | 'flower-garden';

export type Posture = 'stand' | 'sit' | 'lie';

export type AppStage =
  | 'welcome'
  | 'destinations'
  | 'scene'
  | 'writing'
  | 'carrying'
  | 'releasing'
  | 'closing';

export type ReleaseStyle = 'bottle' | 'wind' | 'flower';

export type TextScale = 'standard' | 'large' | 'xlarge';

export interface AccessibilitySettings {
  muted: boolean;
  volume: number; // 0..1
  sensoryIntensity: number; // 0.3..1 (softens sharp environmental details)
  soundCaptions: boolean;
  reducedMotion: boolean;
  reducedVisualEffects: boolean;
  rainBlinkingEnabled: boolean; // strictly OFF by default per sensory safety requirement
  brightness: number; // 0.7..1.2
  textScale: TextScale;
  showWalkControls: boolean;
}

export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = {
  muted: false,
  volume: 0.72,
  sensoryIntensity: 0.8,
  soundCaptions: false,
  reducedMotion: false,
  reducedVisualEffects: false,
  rainBlinkingEnabled: false,
  brightness: 1.0,
  textScale: 'standard',
  showWalkControls: true,
};

export interface DestinationConfig {
  id: DestinationId;
  name: string;
  shortName: string;
  atmosphere: AtmosphereMode;
  tagline: string;
  soundSummary: string;
  restingLabel: string;
  releaseStyle: ReleaseStyle;
  releaseDescription: string;
  palette: {
    skyTop: string;
    skyBottom: string;
    accent: string;
    scrim: string;
    surface: string;
    text: string;
    mutedText: string;
    border: string;
  };
  restingPrompt: string;
  spatialCaptionBase: string;
  lieCaption: string;
}

export const DESTINATIONS: DestinationConfig[] = [
  {
    id: 'starry-hill',
    name: 'Starry Night Hill',
    shortName: 'Starry Hill',
    atmosphere: 'night',
    tagline: 'Stars above quiet city lights.',
    soundSummary: 'Night breeze · Crickets · City hum',
    restingLabel: 'Hilltop grass',
    releaseStyle: 'wind',
    releaseDescription: 'Folds and rides the night wind.',
    palette: {
      skyTop: '#081020',
      skyBottom: '#1d2d4a',
      accent: '#e2b87d',
      scrim: 'rgba(8, 12, 22, 0.78)',
      surface: 'rgba(13, 19, 32, 0.86)',
      text: '#f2ece1',
      mutedText: 'rgba(226, 220, 208, 0.72)',
      border: 'rgba(226, 184, 125, 0.22)',
    },
    restingPrompt: 'Quiet above the city.',
    spatialCaptionBase: 'Night breeze · Crickets · Distant city',
    lieCaption: 'Looking up at the stars.',
  },
  {
    id: 'morning-beach',
    name: 'Morning Beach',
    shortName: 'Morning Beach',
    atmosphere: 'day',
    tagline: 'Clear sea and soft early light.',
    soundSummary: 'Gentle waves · Seabirds · Breeze',
    restingLabel: 'Quiet sand',
    releaseStyle: 'bottle',
    releaseDescription: 'Drifts out in a glass bottle.',
    palette: {
      skyTop: '#5ca4c9',
      skyBottom: '#dcebf2',
      accent: '#2c6e87',
      scrim: 'rgba(244, 241, 234, 0.86)',
      surface: 'rgba(248, 245, 239, 0.90)',
      text: '#1e2c36',
      mutedText: 'rgba(30, 44, 54, 0.72)',
      border: 'rgba(44, 110, 135, 0.20)',
    },
    restingPrompt: 'Calm by the morning tide.',
    spatialCaptionBase: 'Morning waves · Seabirds · Breeze',
    lieCaption: 'Beneath the morning sky.',
  },
  {
    id: 'sunset-beach',
    name: 'Sunset Beach',
    shortName: 'Sunset Beach',
    atmosphere: 'day',
    tagline: 'Golden water and a drifting boat.',
    soundSummary: 'Slow waves · Coastal wind',
    restingLabel: 'Facing the horizon',
    releaseStyle: 'bottle',
    releaseDescription: 'Drifts out in a glass bottle.',
    palette: {
      skyTop: '#3e3d63',
      skyBottom: '#df8c5d',
      accent: '#f0b878',
      scrim: 'rgba(34, 24, 30, 0.78)',
      surface: 'rgba(38, 27, 32, 0.86)',
      text: '#f6ede2',
      mutedText: 'rgba(240, 224, 206, 0.74)',
      border: 'rgba(240, 184, 120, 0.24)',
    },
    restingPrompt: 'Slow down with the dusk.',
    spatialCaptionBase: 'Evening surf · Warm wind',
    lieCaption: 'Watching the sunset clouds.',
  },
  {
    id: 'rainy-night',
    name: 'Rainy Night',
    shortName: 'Rainy Night',
    atmosphere: 'night',
    tagline: 'Warm light on wet stone and rain.',
    soundSummary: 'Rainfall · Roof patter · Puddles',
    restingLabel: 'Lantern Shelter',
    releaseStyle: 'wind',
    releaseDescription: 'Folds and drifts into the rain.',
    palette: {
      skyTop: '#0d151f',
      skyBottom: '#233240',
      accent: '#e3b273',
      scrim: 'rgba(11, 16, 23, 0.80)',
      surface: 'rgba(15, 22, 31, 0.88)',
      text: '#f1ece4',
      mutedText: 'rgba(218, 224, 228, 0.72)',
      border: 'rgba(227, 178, 115, 0.22)',
    },
    restingPrompt: 'Dry and quiet under the roof.',
    spatialCaptionBase: 'Rainfall · Roof patter · Puddles',
    lieCaption: 'Listening to the rain above.',
  },
  {
    id: 'forest-trail',
    name: 'Forest Trail',
    shortName: 'Forest Trail',
    atmosphere: 'day',
    tagline: 'Filtered sunlight through the leaves.',
    soundSummary: 'Birdsong · Leaves · Footsteps',
    restingLabel: 'Meadow Clearing',
    releaseStyle: 'wind',
    releaseDescription: 'Folds and floats through the trees.',
    palette: {
      skyTop: '#6c9376',
      skyBottom: '#d7e2cc',
      accent: '#c9a15a',
      scrim: 'rgba(20, 29, 22, 0.78)',
      surface: 'rgba(22, 32, 24, 0.86)',
      text: '#f1efe8',
      mutedText: 'rgba(220, 226, 214, 0.74)',
      border: 'rgba(201, 161, 90, 0.25)',
    },
    restingPrompt: 'Stillness in the clearing.',
    spatialCaptionBase: 'Birdsong · Rustling leaves',
    lieCaption: 'Looking up through the leaves.',
  },
  {
    id: 'flower-garden',
    name: 'Flower Garden',
    shortName: 'Flower Garden',
    atmosphere: 'day',
    tagline: 'Petals lifting wherever you walk.',
    soundSummary: 'Soft breeze · Bees · Birdsong',
    restingLabel: 'Blossom tree',
    releaseStyle: 'flower',
    releaseDescription: 'Becomes a flower, then petals in the air.',
    palette: {
      skyTop: '#6fa6d8',
      skyBottom: '#f3d9e2',
      accent: '#e79bb9',
      scrim: 'rgba(38, 24, 34, 0.78)',
      surface: 'rgba(40, 27, 37, 0.86)',
      text: '#f9f0f2',
      mutedText: 'rgba(238, 222, 228, 0.76)',
      border: 'rgba(231, 155, 185, 0.28)',
    },
    restingPrompt: 'Rest among the flowers.',
    spatialCaptionBase: 'Soft breeze · Bees · Birdsong',
    lieCaption: 'Petals drifting across the sky.',
  },
];

export const CLOSING_MESSAGE =
  "Thank you for making it through another day. Whatever brought you here, your feelings were never too much. You don't have to figure everything out tonight. Rest a little. Breathe a little. Until we meet again.";

export function getDestination(id: DestinationId): DestinationConfig {
  return DESTINATIONS.find((d) => d.id === id) ?? DESTINATIONS[0];
}
