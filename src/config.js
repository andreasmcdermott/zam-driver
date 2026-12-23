export const RINK = {
  halfLength: 30.5,
  halfWidth: 13,
  cornerRadius: 8.5,
  boardHeight: 1.07,
  goalLineX: 26.5,
  blueLineX: 7.62,
  faceoffRadius: 4.57,
  endFaceoffX: 20.5,
  faceoffZ: 6.7,
  neutralDotX: 6.1,
  creaseRadius: 1.83,
};

export const MASK = {
  cellSize: 0.1,
  cols: 610,
  rows: 260,
};

export const ICE = {
  texturePixelsPerMetre: 32,
  stripeWidth: 2.0,
  brushBoardBand: 0.5,
  minPaintSpeed: 0.1,
  dryingSeconds: 75,
  uploadHz: 15,
  roughnessUsed: 0.68,
  roughnessFresh: 0.09,
  roughnessWet: 0.025,
  mirrorFresh: 0.4,
  mirrorWet: 0.8,
  mirrorFacingFraction: 0.2,
  mirrorTextureScale: 0.5,
  freshDarken: 0.1,
  wetDarken: 0.25,
  cleanBaseColor: '#d9e8f2',
  seed: 1337,
};

export const GOAL = {
  parTimeSeconds: 210,
  starThresholds: [0.45, 0.6, 0.72, 0.84],
  levelKey: 'zamboni.level',
  lowWaterWarning: 0.15,
};

export const LEVELS = [
  { id: 'rec', name: 'Rec league', coverage: 0.98, largestPatchAllowed: 1, tankRinkAreas: 2, minimap: true, bestKey: 'zamboni.best.v1.rec' },
  { id: 'pro', name: 'Pro', coverage: 0.99, largestPatchAllowed: 0.7, tankRinkAreas: 1.5, minimap: false, bestKey: 'zamboni.best.v1' },
  { id: 'playoff', name: 'Playoff ice', coverage: 0.995, largestPatchAllowed: 0.5, tankRinkAreas: 1.25, minimap: false, bestKey: 'zamboni.best.v1.playoff' },
];

export const SIM = {
  fixedDt: 1 / 120,
  maxFrameDt: 0.1,
};

export const HEADING = {
  rotationYEqualsHeading: true,
  forwardIsNegativeZAtHeadingZero: true,
  positiveIsTurnLeft: true,
};

export const COLLISION = {
  dentSpeed: 1.4,
  crashSpeed: 2.8,
  scrapeMinSpeed: 0.4,
  dentToastSeconds: 3,
};

export const BOARD_MARKS = {
  maxScrapes: 4000,
  maxDents: 48,
  scrapeSpacing: 0.18,
  surfaceOffset: 0.012,
  dentHeight: 0.6,
  streaks: [
    { height: 0.78, thickness: 0.05, jitter: 0.03, color: '#2b4f9e' },
    { height: 0.52, thickness: 0.07, jitter: 0.04, color: '#20242b' },
    { height: 0.3, thickness: 0.035, jitter: 0.03, color: '#2b2f36' },
  ],
};

export const GATE = {
  corridorHalfWidth: 1.45,
  corridorBackX: -40.4,
  corridorFrontX: -27,
  closeWhenPastX: -27.8,
  finishWhenPastX: -33,
  swingRate: 1.3,
  openAngle: Math.PI / 2,
  doors: [
    { node: 'GateDoor_N', swingSign: -1 },
    { node: 'GateDoor_S', swingSign: 1 },
  ],
};

export const START = {
  x: -36,
  z: 0,
  headingFacingPositiveX: -Math.PI / 2,
};

export const VEHICLE = {
  maxForwardSpeed: 5,
  maxReverseSpeed: 2,
  acceleration: 1.3,
  reverseAcceleration: 1.0,
  handbrakeDeceleration: 1.8,
  handbrakeGripAccel: 1.1,
  handbrakeYawBoost: 1.5,
  gripAccel: 3.8,
  reverseInputBrakeDeceleration: 3.0,
  coastDeceleration: 0.45,
  maxSteerAngle: 0.6,
  steerSpeedReduction: 0.35,
  steerRate: 1.6,
  steerReturnRate: 2.2,
  defaultWheelbase: 2.4,
  lateralGrip: 5.5,
  collisionRadius: 1.0,
  collisionOffsets: [-1.3, 0, 1.3],
  wallSpeedBleed: 0.8,
  wallRestitution: 0.05,
  defaultWheelRadius: 0.4,
  wheelSpinSign: 1,
  steeringWheelAxis: 'y',
  steeringWheelRatio: 4,
  steeringWheelSign: 1,
  defaultCameraMount: [-0.3, 2.05, -0.55],
  defaultConditioner: [0, 0, 1.9],
  brushReach: 0.5,
  brushDiscRadius: 0.3,
  brushSpringRate: 2.5,
  leverThrow: 0.38,
  leverRate: 4,
  gaugeSweep: (256 * Math.PI) / 180,
  gaugeSmoothing: 5,
  defaultBrush: [-0.75, 0.05],
  brushExtendRate: 1.5,
  brushSpinRate: 14,
  pitchPerAccel: 0.012,
  rollPerLateralAccel: 0.01,
  maxTilt: 0.05,
  tiltSmoothing: 4,
  vibrationAmplitude: 0.0015,
};

export const CAMERA = {
  fov: 75,
  near: 0.05,
  far: 400,
  mouseSensitivity: 0.0022,
  maxYaw: (165 * Math.PI) / 180,
  maxPitch: (45 * Math.PI) / 180,
  recenterRate: 6,
  standHeight: 0.5,
  standLeanSide: 0.6,
  standLeanForward: 0.3,
  standMaxLookDown: (72 * Math.PI) / 180,
  standRate: 6,
};

export const RENDER = {
  maxPixelRatio: 2,
  exposure: 0.9,
  background: '#1a2230',
  fogNear: 45,
  fogFar: 160,
  shadowMapSize: 1024,
  shadowExtent: 7,
};

export const MODELS = {
  zamboni: 'models/zamboni.glb',
  arena: 'models/arena.glb',
};

export const MENU_CAMERA = {
  x: -11.7,
  distance: 7.4,
  height: 2.17,
  lookHeight: 1,
  angle: 0.64,
  orbitRate: 0.14,
  fov: 36,
};

export const HUD = {
  minimapScale: 4,
  minimapHz: 6,
};

export const SHARE = {
  fov: 45,
  back: 8,
  side: 3.5,
  height: 3.6,
  lookAhead: 2,
  lookHeight: 1,
  wallMargin: 1.5,
  trailSpacing: 0.5,
};

export const OBSTACLE = {
  height: 0.75,
  kickHeight: 0.2,
  railHeight: 0.05,
  filletRadius: 1.2,
  boardSink: 0.1,
  meshCell: 0.1,
};

export const DAILY = {
  buildRangeX: [-17, 27],
  entryX: -26,
  slotGap: 7,
  minGap: 5.5,
  wallRadius: 0.3,
  wallSink: 0.15,
  driveClearance: 1.5,
  cleanReach: 2.5,
  checkCell: 0.5,
  maxUncleanable: 0.01,
  maxAttempts: 40,
  edgeBand: 1.6,
  largestPatchAllowed: 1.5,
  bestKeyPrefix: 'zamboni.daily.v1.',
  unlockKey: 'zamboni.daily.unlock',
};
