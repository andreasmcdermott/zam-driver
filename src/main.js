import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COLLISION, GATE, ICE, LEVELS, MODELS, RENDER, SIM, START, VEHICLE } from './config.js';
import { BoardMarks } from './boardMarks.js';
import { Gate } from './gate.js';
import { IceSurface } from './ice.js';
import { Zamboni, buildFallbackZamboni } from './zamboni.js';
import { buildFallbackArena, createLighting, prepareArena } from './arena.js';
import { CameraRig } from './camera.js';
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
scene.fog = new THREE.Fog(RENDER.background, RENDER.fogNear, RENDER.fogFar);

const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envTarget.texture;
scene.environmentIntensity = 0.6;

const lighting = createLighting(scene);

const ice = new IceSurface({ maxAnisotropy: renderer.capabilities.getMaxAnisotropy() });
scene.add(ice.mesh);

const gate = new Gate();
const boardMarks = new BoardMarks(scene);
const zamboni = new Zamboni();
zamboni.setModel(buildFallbackZamboni());
scene.add(zamboni.root);

const rig = new CameraRig(zamboni);
const input = new Input(renderer.domElement);
const hud = new Hud(ice);
const audio = new GameAudio();

const ui = {
  title: document.getElementById('title'),
  lookHint: document.getElementById('hud-look-hint'),
  titleBest: document.getElementById('title-best'),
  levels: document.getElementById('level-select'),
  resultsTitle: document.getElementById('results-title'),
  resultsContinue: document.getElementById('results-continue'),
  resultsRestart: document.getElementById('results-restart'),
  resultsLevels: document.getElementById('results-levels'),
  startButton: document.getElementById('start-button'),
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
  crashed: false,
  lastDentToast: -Infinity,
  level: loadLevel(),
  time: 0,
  simTime: 0,
  conditionerDown: false,
  resurfacing: false,
  impact: 0,
  result: null,
  models: { zamboni: 'loading', arena: 'loading' },
};

const describeBest = (best) =>
  best ? `Best: ${'★'.repeat(best.stars)} · ${formatTime(best.time)} · ${Math.round(best.efficiency * 100)}% efficient` : '';
const percent = (fraction) => `${+(fraction * 100).toFixed(1)}%`;

function renderLevels() {
  ui.levels.replaceChildren(
    ...LEVELS.map((level) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = level === game.level ? 'level selected' : 'level';
      button.textContent = `${level.name} · ${percent(level.coverage)}`;
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        game.level = level;
        saveLevel(level);
        renderLevels();
      });
      return button;
    }),
  );
  ui.titleBest.textContent = describeBest(loadBest(game.level));
}
renderLevels();

function dismissTitle() {
  if (game.phase !== 'title') return;
  game.phase = 'ready';
  ui.title.classList.add('hidden');
  hud.setStarted();
  hud.toast('Drive out onto the ice');
  audio.start();
}

ui.startButton.addEventListener('click', () => {
  dismissTitle();
  input.requestLock();
});
ui.resultsContinue.addEventListener('click', () => keepGoing());
ui.resultsRestart.addEventListener('click', () => restart());
ui.resultsLevels.addEventListener('click', () => showLevels());
input.onGesture(() => audio.start());

function restart() {
  ice.reset();
  zamboni.reset(START.x, START.z, START.headingFacingPositiveX);
  zamboni.gateOpen = true;
  gate.open = true;
  game.time = 0;
  game.conditionerDown = false;
  game.patchNoticeShown = false;
  game.perfect = false;
  game.crashed = false;
  game.lastDentToast = -Infinity;
  boardMarks.clear();
  game.result = null;
  game.resurfacing = false;
  if (game.phase !== 'title') game.phase = 'ready';
  ui.results.classList.add('hidden');
  ice.update(game.simTime, true);
}

function showLevels() {
  restart();
  game.phase = 'title';
  renderLevels();
  ui.title.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

function keepGoing() {
  if (game.phase !== 'finished' || game.perfect || game.crashed) return;
  game.phase = 'extra';
  ui.results.classList.add('hidden');
  hud.toast('Keep going — 100% is out there');
  input.requestLock();
}

function finish() {
  const perfect = game.phase === 'extra';
  game.phase = 'finished';
  game.perfect = perfect;
  const result = rateRun({ time: game.time, efficiency: ice.efficiency, distance: zamboni.distance });
  ui.resultsTitle.textContent = perfect ? 'Perfect sheet — 100%' : `Fresh sheet! ${game.level.name}`;
  ui.resultsContinue.hidden = perfect;
  const { best, isNew } = perfect
    ? { best: loadBest(game.level), isNew: false }
    : saveBestIfBetter(game.level, result);
  game.result = result;
  renderStars(ui.resultsStars, result.stars);
  ui.resultsGrade.textContent = result.grade;
  ui.resultsTime.textContent = formatTime(result.time);
  ui.resultsEfficiency.textContent = `${Math.round(result.efficiency * 100)}%`;
  ui.resultsDistance.textContent = `${result.distance.toFixed(0)} m`;
  ui.resultsBest.textContent = isNew ? 'New personal best!' : describeBest(best);
  ui.results.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

function checkFinish() {
  if (game.phase === 'finished' || game.phase === 'title') return;
  if (game.phase === 'extra') {
    if (ice.coverage >= 1) finish();
    return;
  }
  if (game.phase === 'exit') {
    if (zamboni.x < GATE.finishWhenPastX) finish();
    return;
  }
  if (ice.coverage < game.level.coverage) return;
  if (!ice.hasUnwashedPatch(game.level.largestPatchAllowed)) {
    game.phase = 'exit';
    gate.open = true;
    zamboni.gateOpen = true;
    hud.toast('Goal reached — the gate is open, drive out to finish');
  } else if (!game.patchNoticeShown) {
    game.patchNoticeShown = true;
    hud.toast('Almost there — a patch is still unwashed');
  }
}

input.onAction((action) => {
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
      hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
      break;
    case 'restart':
      restart();
      break;
    case 'continue':
      keepGoing();
      break;
    case 'levels':
      showLevels();
      break;
  }
});

function handleWallContact() {
  const hit = zamboni.wallHit;
  if (!hit || game.phase === 'finished' || game.phase === 'title') return;
  if (hit.speed >= COLLISION.crashSpeed) {
    if (hit.boards) boardMarks.addDent(hit.x, hit.z, hit.nx, hit.nz, 1.3);
    crash();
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

function crash() {
  game.phase = 'finished';
  game.crashed = true;
  game.result = null;
  ui.resultsTitle.textContent = 'Crashed into the boards';
  ui.resultsContinue.hidden = true;
  renderStars(ui.resultsStars, 0);
  ui.resultsGrade.textContent = 'Too hard, too straight. Run over.';
  ui.resultsTime.textContent = formatTime(game.time);
  ui.resultsEfficiency.textContent = `${Math.round(ice.efficiency * 100)}%`;
  ui.resultsDistance.textContent = `${zamboni.distance.toFixed(0)} m`;
  ui.resultsBest.textContent = `Coverage reached: ${percent(ice.coverage)}`;
  ui.results.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

const IDLE_KEYS = { forward: false, back: false, left: false, right: false, brake: true };

function simStep(dt) {
  let keys = input.keys;
  const throttle = keys.forward || keys.back;
  if (throttle && game.phase === 'title') dismissTitle();
  if (game.phase === 'finished') keys = IDLE_KEYS;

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

  game.resurfacing = game.conditionerDown && game.phase !== 'finished' && zamboni.speed > ICE.minPaintSpeed;
  if (game.resurfacing) {
    const c1 = zamboni.conditionerWorld();
    const f = zamboni.forward();
    const half = ICE.stripeWidth / 2;
    ice.paintSweep(c0.x, c0.z, c1.x, c1.z, f.x, f.z, half, zamboni.brushCleanReach, game.simTime);
  }

  game.simTime += dt;
  if (game.phase === 'running' || game.phase === 'exit' || game.phase === 'extra') game.time += dt;
  checkFinish();
}

function snapshot() {
  return {
    phase: game.phase,
    running: game.phase === 'running',
    finished: game.phase === 'finished',
    coverage: ice.coverage,
    level: game.level.id,
    crashed: game.crashed,
    goalLabel: game.phase === 'exit' ? 'Reached — exit by the gate' : `${percent(game.level.coverage)} · ${game.level.name}`,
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

function renderFrame(frameDt, alpha, force = false) {
  zamboni.conditionerDown = game.conditionerDown;
  zamboni.readings.water = 1 - ice.paintedCount / (ice.totalCells * VEHICLE.waterTankRinkAreas);
  zamboni.readings.snow = ice.coverage;
  zamboni.updateVisuals(alpha, frameDt, game.simTime);
  gate.update(frameDt);
  rig.update(frameDt, input.consumeMouse(), input.standing);
  ui.lookHint.textContent = input.lockBlocked
    ? 'Mouse capture is blocked in this window — drag to look around'
    : 'Click to capture the mouse and look around';
  ui.lookHint.classList.toggle('hidden', input.locked || game.phase === 'title' || game.phase === 'finished');
  lighting.followTarget(zamboni.root.position);
  ice.update(game.simTime, force);
  hud.update(snapshot(), zamboni, game.simTime, force);
  audio.update(zamboni.speed, game.resurfacing);
  if (game.impact > 0) {
    audio.thump(game.impact);
    game.impact = 0;
  }
  scene.updateMatrixWorld();
  ice.renderMirror(renderer, scene, rig.camera);
  renderer.render(scene, rig.camera);
}

let accumulator = 0;
let last = performance.now() / 1000;

function frame() {
  const now = performance.now() / 1000;
  const frameDt = Math.min(now - last, SIM.maxFrameDt);
  last = now;
  accumulator += frameDt;
  while (accumulator >= SIM.fixedDt) {
    simStep(SIM.fixedDt);
    accumulator -= SIM.fixedDt;
  }
  renderFrame(frameDt, accumulator / SIM.fixedDt);
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  rig.setAspect(window.innerWidth / window.innerHeight);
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
  const [zRes, aRes] = await Promise.allSettled([
    loader.loadAsync(base + MODELS.zamboni),
    loader.loadAsync(base + MODELS.arena),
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
    if (game.phase === 'title') dismissTitle();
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
  restart,
  start: dismissTitle,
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
loadModels().catch((err) => console.warn('Model loading failed', err));
