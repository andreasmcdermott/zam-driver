import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COLLISION, GATE, GOAL, ICE, LEVELS, MENU_CAMERA, MODELS, RENDER, SHARE, SIM, START, DAILY } from './config.js';
import { generateDaily, todayKey } from './daily.js';
import { Obstacles } from './obstacles.js';
import { setObstacles } from './rink.js';
import { buildPoster, captureHero as captureShareHero, toBlob } from './share.js';
import { Menu } from './menu.js';
import { loadSettings, saveSettings } from './settings.js';
import { BoardMarks } from './boardMarks.js';
import { Gate } from './gate.js';
import { IceSurface } from './ice.js';
import { Zamboni, buildFallbackZamboni } from './zamboni.js';
import { buildFallbackArena, createLighting, prepareArena } from './arena.js';
import { CameraRig } from './camera.js';
import { BoardCrash } from './crash.js';
import { Input } from './input.js';
import { Hud, formatTime, renderStars } from './hud.js';
import { GameAudio } from './audio.js';
import { loadBest, loadLevel, rateRun, saveBestIfBetter, saveLevel } from './score.js';

const container = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = RENDER.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(RENDER.background);
const arenaFog = new THREE.Fog(RENDER.background, RENDER.fogNear, RENDER.fogFar);
const menuFog = new THREE.Fog(0x09233c, 8, 47);
scene.fog = arenaFog;

const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envTarget.texture;
scene.environmentIntensity = 0.6;

const lighting = createLighting(scene);

const ice = new IceSurface({ maxAnisotropy: renderer.capabilities.getMaxAnisotropy() });
scene.add(ice.mesh);

const gate = new Gate();
const boardMarks = new BoardMarks(scene);
const obstacles = new Obstacles(scene);
const zamboni = new Zamboni();
zamboni.setModel(buildFallbackZamboni());
scene.add(zamboni.root);

const rig = new CameraRig(zamboni);
const crash = new BoardCrash(scene, zamboni);
const input = new Input(renderer.domElement);
const hud = new Hud(ice);
const audio = new GameAudio();

const menuCamera = new THREE.PerspectiveCamera(MENU_CAMERA.fov, window.innerWidth / window.innerHeight, 0.1, 400);
const settings = loadSettings();

const ui = {
  loading: document.getElementById('loading'),
  loadingBar: document.getElementById('loading-bar'),
  pauseCoverage: document.getElementById('pause-coverage'),
  pauseTime: document.getElementById('pause-time'),
  pauseWater: document.getElementById('pause-water'),
  levelGoal: document.getElementById('level-goal'),
  levelEfficiency: document.getElementById('level-efficiency'),
  levelMap: document.getElementById('level-map'),
  volumeValue: document.getElementById('volume-value'),
  sensitivityValue: document.getElementById('sensitivity-value'),
  resultsLevel: document.getElementById('results-level'),
  pauseLevel: document.getElementById('pause-level'),
  fullscreen: document.getElementById('setting-fullscreen'),
  sound: document.getElementById('setting-sound'),
  volume: document.getElementById('setting-volume'),
  sensitivity: document.getElementById('setting-sensitivity'),
  lookHint: document.getElementById('hud-look-hint'),
  titleBest: document.getElementById('title-best'),
  levels: document.getElementById('level-select'),
  resultsTitle: document.getElementById('results-title'),
  resultsRestart: document.getElementById('results-restart'),
  resultsLevels: document.getElementById('results-levels'),
  resultsReroll: document.getElementById('results-reroll'),
  pauseReroll: document.getElementById('pause-reroll'),
  results: document.getElementById('results'),
  resultsStars: document.getElementById('results-stars'),
  resultsGrade: document.getElementById('results-grade'),
  resultsTime: document.getElementById('results-time'),
  resultsEfficiency: document.getElementById('results-efficiency'),
  resultsDistance: document.getElementById('results-distance'),
  resultsBest: document.getElementById('results-best'),
};

const game = {
  phase: 'title',
  loaded: false,
  paused: false,
  lowWaterWarned: false,
  crashed: false,
  lastDentToast: -Infinity,
  level: loadLevel(),
  time: 0,
  simTime: 0,
  conditionerDown: false,
  resurfacing: false,
  impact: 0,
  result: null,
  trail: [],
  variation: 0,
  layoutKey: '',
  models: { zamboni: 'loading', arena: 'loading' },
};

const describeBest = (best) =>
  best ? `Best: ${'★'.repeat(best.stars)} · ${formatTime(best.time)} · ${Math.round(best.efficiency * 100)}% efficient` : '';
const percent = (fraction) => `${+(fraction * 100).toFixed(1)}%`;

const waterLeft = () => Math.max(0, 1 - ice.paintedCount / (ice.iceCells * game.level.tankRinkAreas));
const isPlaying = () => ['ready', 'running', 'exit'].includes(game.phase);

function selectLevel(level) {
  game.level = level;
  game.standardLevel = level;
  for (const button of ui.levels.children) {
    button.setAttribute('aria-pressed', button.dataset.level === level.id);
  }
  const efficiency = Math.ceil((level.coverage / level.tankRinkAreas) * 100);
  ui.levelGoal.textContent = `${percent(level.coverage)} coverage`;
  ui.levelEfficiency.textContent = `${efficiency}% min. efficiency`;
  ui.levelMap.textContent = level.minimap ? 'Minimap on' : 'No minimap';
  const best = loadBest(level);
  ui.titleBest.parentElement.classList.toggle('empty', !best);
  ui.titleBest.textContent = describeBest(best);
}

for (const [index, level] of LEVELS.entries()) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'level';
  button.dataset.level = level.id;
  const bars = document.createElement('span');
  bars.className = 'bars';
  for (let i = 0; i <= index; i++) bars.append(document.createElement('i'));
  button.append(bars, level.name);
  button.addEventListener('click', (e) => {
    selectLevel(level);
    saveLevel(level);
    if (e.detail) button.blur();
  });
  ui.levels.append(button);
}
selectLevel(game.level);

function applySettings() {
  audio.setMuted(!settings.sound);
  audio.setVolume(settings.volume);
  rig.sensitivity = settings.sensitivity;
  ui.sound.checked = settings.sound;
  ui.volume.value = Math.round(settings.volume * 100);
  ui.volume.disabled = !settings.sound;
  ui.sensitivity.value = Math.round(settings.sensitivity * 100);
  for (const slider of [ui.volume, ui.sensitivity]) {
    const ratio = (slider.valueAsNumber - slider.min) / (slider.max - slider.min);
    slider.style.setProperty('--fill', `${ratio * 100}%`);
  }
  ui.volumeValue.value = `${ui.volume.value}%`;
  ui.sensitivityValue.value = `${ui.sensitivity.value}%`;
  ui.fullscreen.checked = !!document.fullscreenElement;
  ui.fullscreen.disabled = !document.fullscreenEnabled;
}

function changeSetting(key, value) {
  settings[key] = value;
  saveSettings(settings);
  applySettings();
}

ui.sound.addEventListener('change', () => changeSetting('sound', ui.sound.checked));
ui.volume.addEventListener('input', () => changeSetting('volume', ui.volume.value / 100));
ui.sensitivity.addEventListener('input', () => changeSetting('sensitivity', ui.sensitivity.value / 100));
ui.fullscreen.addEventListener('change', () => {
  const request = ui.fullscreen.checked ? document.documentElement.requestFullscreen() : document.exitFullscreen();
  request.catch(() => applySettings());
});
document.addEventListener('fullscreenchange', applySettings);
applySettings();

function releasePointer() {
  if (document.pointerLockElement) document.exitPointerLock();
}

function enterPlay() {
  game.paused = false;
  menu.close();
  audio.setPaused(false);
  audio.start();
  document.activeElement?.blur();
  input.requestLock();
}

function applyLayout() {
  const level = game.level;
  const key = level.seed ?? '';
  if (game.layoutKey === key) return;
  game.layoutKey = key;
  const list = level.obstacles ?? [];
  setObstacles(list);
  obstacles.set(list);
  ice.setLayout(level.goalBand);
  hud.lastMapClean = -1;
}

function startDaily(variation = 0) {
  if (!game.loaded) return;
  const date = todayKey();
  game.variation = variation;
  game.level = generateDaily(variation ? `${date}#${variation}` : date);
  if (!variation) game.level.bestKey = DAILY.bestKeyPrefix + date;
  startGame();
}

const reroll = () => startDaily(game.variation + 1);

function dailyUnlocked() {
  try {
    if (new URLSearchParams(location.search).has('daily')) localStorage.setItem(DAILY.unlockKey, '1');
    return localStorage.getItem(DAILY.unlockKey) === '1';
  } catch {
    return false;
  }
}
document.getElementById('daily-start').hidden = !dailyUnlocked();

function startGame() {
  if (!game.loaded) return;
  restart();
  game.phase = 'ready';
  hud.setStarted();
  hud.toast(game.level.id === 'daily' ? `${game.variation ? `Variation ${game.variation}` : 'Daily Sheet'}: ${game.level.name}` : 'Drive out onto the ice');
  enterPlay();
}

function pause() {
  if (!isPlaying() || game.paused) return;
  game.paused = true;
  ui.pauseLevel.textContent = game.level.name;
  ui.pauseReroll.hidden = game.level.id !== 'daily';
  ui.pauseCoverage.textContent = percent(ice.coverage);
  ui.pauseTime.textContent = formatTime(game.time);
  ui.pauseWater.textContent = `${Math.ceil(waterLeft() * 100)}%`;
  audio.setPaused(true);
  menu.show('pause');
  releasePointer();
}

function showMainMenu() {
  game.level = game.standardLevel;
  restart();
  game.phase = 'title';
  game.paused = false;
  audio.setPaused(false);
  selectLevel(game.level);
  menu.show('main');
  releasePointer();
}

const menu = new Menu(document.getElementById('menu'), {
  start: startGame,
  daily: () => startDaily(),
  reroll,
  resume: enterPlay,
  restart: startGame,
  quit: showMainMenu,
});
menu.show('main');

document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

ui.resultsRestart.addEventListener('click', () => startGame());
ui.resultsLevels.addEventListener('click', () => showMainMenu());
ui.resultsReroll.addEventListener('click', reroll);

const share = {
  root: document.getElementById('share'),
  poster: document.getElementById('share-poster'),
  status: document.getElementById('share-status'),
  native: document.getElementById('share-native'),
  blob: null,
  text: '',
  url: '',
  get open() {
    return !this.root.classList.contains('hidden');
  },
  close() {
    this.root.classList.add('hidden');
  },
  file() {
    return new File([this.blob], 'fresh-sheet.png', { type: 'image/png' });
  },
  async say(action, done) {
    try {
      await action();
      this.status.textContent = done;
    } catch (error) {
      if (error.name !== 'AbortError') this.status.textContent = 'That did not work in this browser';
    }
  },
};

function captureHero() {
  const render = (camera) => {
    ice.renderMirror(renderer, scene, camera, false);
    renderer.render(scene, camera);
  };
  return captureShareHero(renderer, render, { x: zamboni.x, z: zamboni.z, heading: zamboni.heading });
}

async function openShare() {
  const result = game.result;
  if (!result) return;
  const hero = game.hero || captureHero();
  share.url = location.origin + location.pathname;
  share.text = `Laid a fresh sheet in ${formatTime(result.time)} on ${game.level.name}: ${'★'.repeat(result.stars)} ${result.grade}.`;
  const poster = await buildPoster({
    hero,
    ice,
    trail: game.trail,
    level: game.level,
    result,
    coverage: ice.coverage,
    site: location.host,
  });
  share.blob = await toBlob(poster);
  share.poster.replaceChildren(poster);
  share.status.textContent = '';
  share.native.hidden = !navigator.canShare?.({ files: [share.file()] });
  share.root.classList.remove('hidden');
}

document.getElementById('results-share').addEventListener('click', openShare);
document.getElementById('share-close').addEventListener('click', () => share.close());
share.root.addEventListener('click', (event) => {
  if (event.target === share.root) share.close();
});
document.getElementById('share-x').addEventListener('click', () => {
  const query = new URLSearchParams({ text: share.text, url: share.url });
  window.open(`https://x.com/intent/post?${query}`, '_blank', 'noopener');
});
share.native.addEventListener('click', () =>
  share.say(() => navigator.share({ files: [share.file()], text: share.text, url: share.url }), ''),
);
document.getElementById('share-link').addEventListener('click', () =>
  share.say(() => navigator.clipboard.writeText(share.url), 'Link copied'),
);
document.getElementById('share-copy').addEventListener('click', () =>
  share.say(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': share.blob })]), 'Image copied'),
);
document.getElementById('share-download').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(share.blob);
  link.download = 'fresh-sheet.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
input.onGesture(() => audio.start());

function restart() {
  applyLayout();
  crash.clear();
  ice.reset();
  zamboni.reset(START.x, START.z, START.headingFacingPositiveX);
  zamboni.gateOpen = true;
  gate.open = true;
  game.time = 0;
  game.conditionerDown = false;
  game.patchNoticeShown = false;
  game.patchLeft = false;
  game.lowWaterWarned = false;
  game.crashed = false;
  game.lastDentToast = -Infinity;
  boardMarks.clear();
  game.result = null;
  game.trail = [];
  game.hero = null;
  game.heroPending = false;
  game.resurfacing = false;
  ui.results.classList.add('hidden');
  share.close();
  ice.update(game.simTime, true);
}

function showResults() {
  ui.results.classList.toggle('board-crash', crash.active);
  ui.resultsLevel.textContent = game.level.name;
  ui.resultsReroll.hidden = game.level.id !== 'daily';
  ui.results.classList.toggle('failed', game.crashed);
  ui.resultsStars.hidden = game.crashed;
  ui.results.scrollTop = 0;
  ui.results.classList.remove('hidden');
  releasePointer();
}

function finish() {
  game.phase = 'finished';
  const result = rateRun({ time: game.time, efficiency: ice.efficiency, distance: zamboni.distance });
  ui.resultsTitle.textContent = ice.coverage >= 1 ? 'Perfect sheet!' : 'Fresh sheet!';
  const { best, isNew } = saveBestIfBetter(game.level, result);
  game.result = result;
  renderStars(ui.resultsStars, result.stars);
  ui.resultsGrade.textContent = `${result.grade} · ${percent(ice.coverage)} covered`;
  ui.resultsTime.textContent = formatTime(result.time);
  ui.resultsEfficiency.textContent = `${Math.round(result.efficiency * 100)}%`;
  ui.resultsDistance.textContent = `${result.distance.toFixed(0)} m`;
  ui.resultsBest.textContent = isNew ? 'New personal best!' : describeBest(best);
  showResults();
}

function checkWater() {
  const water = waterLeft();
  if (water <= 0 && game.phase === 'running') {
    failRun('Out of water', 'The tank ran dry before the sheet was done. Overlap less.');
  } else if (water < GOAL.lowWaterWarning && !game.lowWaterWarned && game.phase === 'running') {
    game.lowWaterWarned = true;
    hud.toast('Water is running low');
  }
}

function checkFinish() {
  if (game.phase === 'finished' || game.phase === 'title') return;
  if (game.phase === 'exit') {
    if (zamboni.x < GATE.finishWhenPastX) finish();
    return;
  }
  game.patchLeft = false;
  if (ice.coverage < game.level.coverage) return;
  if (ice.hasUnwashedPatch(game.level.largestPatchAllowed)) game.patchLeft = true;
  if (!game.patchLeft) {
    game.phase = 'exit';
    game.heroPending = true;
    gate.open = true;
    zamboni.gateOpen = true;
    hud.toast('Goal reached — the gate is open, drive out to finish');
  } else if (!game.patchNoticeShown) {
    game.patchNoticeShown = true;
    hud.toast(game.level.minimap ? 'Almost there — the ring on the minimap marks a missed patch' : 'Almost there — a patch is still unwashed');
  }
}

input.onAction((action) => {
  if (action === 'pause') {
    if (share.open) return share.close();
    if (menu.back()) return;
    if (game.paused) enterPlay();
    else pause();
    return;
  }
  if (menu.open || game.phase === 'title') return;
  switch (action) {
    case 'conditioner':
      game.conditionerDown = !game.conditionerDown;
      hud.toast(game.conditionerDown ? 'Conditioner lowered' : 'Conditioner raised');
      break;
    case 'brush':
      zamboni.brushOut = !zamboni.brushOut;
      hud.toast(zamboni.brushOut ? 'Board brush out' : 'Board brush in');
      break;
    case 'recenter':
      rig.recenter();
      break;
    case 'hud':
      hud.toggleVisible();
      break;
    case 'mute':
      changeSetting('sound', !settings.sound);
      hud.toast(settings.sound ? 'Sound on' : 'Sound off');
      break;
    case 'restart':
      startGame();
      break;
    case 'reroll':
      if (game.level.id === 'daily') reroll();
      break;
  }
});

function handleWallContact() {
  const hit = zamboni.wallHit;
  if (!hit || game.phase === 'finished' || game.phase === 'title') return;
  if (hit.speed >= COLLISION.crashSpeed) {
    if (hit.boards) crash.start(hit, game.simTime);
    failRun('Crashed into the boards');
  } else if (hit.speed >= COLLISION.dentSpeed) {
    if (hit.boards) boardMarks.addDent(hit.x, hit.z, hit.nx, hit.nz, 0.4 + 0.25 * hit.speed);
    if (game.simTime - game.lastDentToast > COLLISION.dentToastSeconds) {
      game.lastDentToast = game.simTime;
      hud.toast('Easy — that left a dent in the boards');
    }
  } else if (hit.boards && Math.abs(zamboni.speed) > COLLISION.scrapeMinSpeed) {
    boardMarks.addScrape(hit.x, hit.z, hit.nx, hit.nz);
  }
}

function failRun(title, note = '') {
  game.phase = 'finished';
  game.crashed = true;
  game.result = null;
  ui.resultsTitle.textContent = title;
  renderStars(ui.resultsStars, 0);
  ui.resultsGrade.textContent = note;
  ui.resultsTime.textContent = formatTime(game.time);
  ui.resultsEfficiency.textContent = `${Math.round(ice.efficiency * 100)}%`;
  ui.resultsDistance.textContent = `${zamboni.distance.toFixed(0)} m`;
  ui.resultsBest.textContent = `Coverage reached: ${percent(ice.coverage)}`;
  showResults();
}

const IDLE_KEYS = { forward: false, back: false, left: false, right: false, brake: true };

function simStep(dt) {
  if (crash.active) {
    game.simTime += dt;
    return;
  }
  let keys = input.keys;
  if (!isPlaying()) keys = IDLE_KEYS;

  const c0 = zamboni.conditionerWorld();
  zamboni.step(dt, keys);
  game.impact = Math.max(game.impact, zamboni.lastImpact);
  handleWallContact();

  if (gate.open && game.phase !== 'exit' && zamboni.x > GATE.closeWhenPastX) {
    gate.open = false;
    zamboni.gateOpen = false;
    if (game.phase === 'ready') game.phase = 'running';
    if (!game.conditionerDown) hud.toast('Gate closed — press E to lower the conditioner');
  }

  game.resurfacing = game.conditionerDown && isPlaying() && waterLeft() > 0 && zamboni.speed > ICE.minPaintSpeed;
  if (game.resurfacing) {
    const c1 = zamboni.conditionerWorld();
    const f = zamboni.forward();
    const half = ICE.stripeWidth / 2;
    ice.paintSweep(c0.x, c0.z, c1.x, c1.z, f.x, f.z, half, zamboni.brushCleanReach, game.simTime);
  }

  game.simTime += dt;
  if (game.phase === 'running' || game.phase === 'exit') {
    game.time += dt;
    const trail = game.trail;
    const n = trail.length;
    if (!n || Math.hypot(zamboni.x - trail[n - 2], zamboni.z - trail[n - 1]) >= SHARE.trailSpacing) trail.push(zamboni.x, zamboni.z);
  }
  checkFinish();
  checkWater();
}

function goalLabel() {
  if (game.phase === 'exit') return 'Reached — exit by the gate';
  if (game.patchLeft && game.phase === 'running') return 'Missed patch left';
  if (game.level.goalKind === 'edges') return `${percent(game.level.coverage)} of the ice along walls`;
  return `${percent(game.level.coverage)} · ${game.level.id === 'daily' ? game.level.theme : game.level.name}`;
}

function snapshot() {
  return {
    phase: game.phase,
    loaded: game.loaded,
    running: game.phase === 'running',
    finished: game.phase === 'finished',
    coverage: ice.coverage,
    level: game.level.id,
    levelName: game.level.name,
    seed: game.level.seed ?? null,
    obstacles: game.level.obstacles?.length ?? 0,
    paused: game.paused,
    menu: menu.view,
    water: waterLeft(),
    waterLow: waterLeft() < GOAL.lowWaterWarning,
    minimap: game.level.minimap,
    crashed: game.crashed,
    patchLeft: game.patchLeft && game.phase === 'running',
    goalLabel: goalLabel(),
    efficiency: ice.efficiency,
    time: game.time,
    distance: zamboni.distance,
    speed: zamboni.speed,
    conditionerDown: game.conditionerDown,
    brushOut: zamboni.brushOut,
    gateOpen: gate.open,
    standing: input.standing,
    models: { ...game.models },
    result: game.result,
    zamboni: { x: zamboni.x, z: zamboni.z, heading: zamboni.heading, speed: zamboni.speed, steer: zamboni.steer },
  };
}

// Stage the vehicle for the title only. The simulation starts in the tunnel.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const portraitMenu = window.matchMedia('(max-aspect-ratio: 1/1)');

function stageMenu() {
  const { x, distance, height, lookHeight, angle, orbitRate } = MENU_CAMERA;
  const motion = reducedMotion.matches ? 0 : Math.sin(performance.now() * 0.001 * orbitRate);
  const yaw = angle + motion * 0.13;
  zamboni.root.position.set(x, 0, 0);
  menuCamera.position.set(x + distance * Math.cos(yaw), height, -distance * Math.sin(yaw));
  menuCamera.lookAt(x, lookHeight, 0);
}

function renderFrame(frameDt, alpha, force = false) {
  zamboni.conditionerDown = game.conditionerDown;
  zamboni.readings.water = waterLeft();
  zamboni.readings.snow = ice.coverage;
  zamboni.updateVisuals(alpha, frameDt, game.simTime);
  gate.update(frameDt);
  rig.update(frameDt, input.consumeMouse(), input.standing);
  ui.lookHint.textContent = input.lockBlocked
    ? 'Mouse capture is blocked in this window — drag to look around'
    : 'Click to capture the mouse and look around';
  ui.lookHint.classList.toggle('hidden', input.locked || !isPlaying() || game.paused);
  const title = game.phase === 'title';
  if (title) stageMenu();
  if (crash.active) crash.update(game.simTime, reducedMotion.matches);
  scene.fog = title ? menuFog : arenaFog;
  lighting.followTarget(zamboni.root.position);
  ice.update(game.simTime, force);
  hud.update(snapshot(), zamboni, game.simTime, force);
  audio.update(zamboni.speed, game.resurfacing);
  if (game.impact > 0) {
    audio.thump(game.impact);
    game.impact = 0;
  }
  scene.updateMatrixWorld();
  if (game.heroPending) {
    game.heroPending = false;
    game.hero = captureHero();
  }
  const camera = title ? menuCamera : crash.active ? crash.camera : rig.camera;
  ice.renderMirror(renderer, scene, camera, title);
  renderer.render(scene, camera);
}

let accumulator = 0;
let last = performance.now() / 1000;

function frame() {
  const now = performance.now() / 1000;
  const frameDt = Math.min(now - last, SIM.maxFrameDt);
  last = now;
  accumulator = game.paused ? 0 : accumulator + frameDt;
  while (accumulator >= SIM.fixedDt) {
    simStep(SIM.fixedDt);
    accumulator -= SIM.fixedDt;
  }
  renderFrame(frameDt, accumulator / SIM.fixedDt);
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  rig.setAspect(window.innerWidth / window.innerHeight);
  // Frame the machine alongside the controls, or above them on tall screens.
  const { innerWidth: w, innerHeight: h } = window;
  const portrait = portraitMenu.matches;
  crash.resize(w, h, portrait);
  const aspect = w / h;
  const compact = !portrait && w <= 760;
  const framing = portrait ? Math.min(aspect * 0.82, 0.52) : Math.min(aspect * (compact ? 0.385 : 0.51), 1.05);
  const offset = compact ? 0.27 : 0.22;
  menuCamera.zoom = framing / 0.91;
  menuCamera.setViewOffset(w, h, portrait ? 0 : -offset * w, (portrait ? 0.29 : 0.005) * h, w, h);
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  ice.resizeMirror(size.x, size.y);
}
window.addEventListener('resize', onResize);
onResize();

function rebuildEnvironment() {
  const hidden = [ice.mesh, zamboni.root];
  hidden.forEach((o) => (o.visible = false));
  const next = pmrem.fromScene(scene, 0.02, 0.1, 220, { position: new THREE.Vector3(0, 4, 0) });
  hidden.forEach((o) => (o.visible = true));
  envTarget.dispose();
  envTarget = next;
  scene.environment = envTarget.texture;
}

async function loadModels() {
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL;
  const progress = [0, 0];
  const track = (index) => (event) => {
    if (!event.total) return;
    progress[index] = event.loaded / event.total;
    const fraction = (progress[0] + progress[1]) / 2;
    ui.loadingBar.style.width = `${Math.round(fraction * 100)}%`;
  };
  const [zRes, aRes] = await Promise.allSettled([
    loader.loadAsync(base + MODELS.zamboni, track(0)),
    loader.loadAsync(base + MODELS.arena, track(1)),
  ]);

  if (zRes.status === 'fulfilled') {
    zamboni.setModel(zRes.value.scene);
    rig.reattach();
    zamboni.applyPose(1);
    game.models.zamboni = 'glb';
  } else {
    game.models.zamboni = 'fallback';
  }

  if (aRes.status === 'fulfilled') {
    const arena = prepareArena(aRes.value.scene);
    gate.attach(arena);
    scene.add(arena);
    game.models.arena = 'glb';
  } else {
    scene.add(buildFallbackArena());
    game.models.arena = 'fallback';
  }
  rebuildEnvironment();
  renderer.compile(scene, menuCamera);
}

function revealGame() {
  game.loaded = true;
  ui.loadingBar.style.width = '100%';
  menu.root.inert = false;
  ui.loading.classList.add('done');
  setTimeout(() => ui.loading.remove(), 700);
}

window.__game = {
  get state() {
    return snapshot();
  },
  teleport(x, z, heading = zamboni.heading) {
    zamboni.teleport(x, z, heading);
    return snapshot();
  },
  setKeys(keys) {
    input.setVirtual(keys);
    return snapshot();
  },
  fillCoverage(fraction) {
    ice.fillCoverage(fraction, game.simTime);
    if (game.phase === 'title') startGame();
    checkFinish();
    ice.update(game.simTime, true);
    return snapshot();
  },
  step(dt = SIM.fixedDt, n = 1) {
    for (let i = 0; i < n; i++) simStep(dt);
    accumulator = 0;
    last = performance.now() / 1000;
    renderFrame(dt, 1, true);
    return snapshot();
  },
  restart: startGame,
  start: startGame,
  daily: startDaily,
  pause,
  resume: enterPlay,
  menu,
  scene,
  renderer,
  zamboni,
  ice,
  rig,
};

zamboni.reset(START.x, START.z, START.headingFacingPositiveX);
zamboni.gateOpen = true;
ice.update(0, true);
onResize();
renderer.setAnimationLoop(frame);
loadModels()
  .catch((err) => console.warn('Model loading failed', err))
  .finally(() => requestAnimationFrame(revealGame));
