import { GOAL, LEVELS } from './config.js';

const GRADES = ['Slushy', 'Skateable', 'Smooth', 'Glassy', 'Mirror finish'];

export function rateRun({ time, efficiency, distance }) {
  const timeScore = time > 0 ? Math.min(1, GOAL.parTimeSeconds / time) : 1;
  const score = 0.5 * efficiency + 0.5 * timeScore;
  const stars = 1 + GOAL.starThresholds.filter((t) => score >= t).length;
  return { time, efficiency, distance, score, stars, grade: GRADES[stars - 1] };
}

export function loadLevel() {
  try {
    const id = localStorage.getItem(GOAL.levelKey);
    return LEVELS.find((l) => l.id === id) || LEVELS[0];
  } catch {
    return LEVELS[0];
  }
}

export function saveLevel(level) {
  try {
    localStorage.setItem(GOAL.levelKey, level.id);
  } catch {
    return;
  }
}

export function loadBest(level) {
  if (!level.bestKey) return null;
  try {
    const raw = localStorage.getItem(level.bestKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveBestIfBetter(level, result) {
  const best = loadBest(level);
  if (best && best.score >= result.score) return { best, isNew: false };
  if (!level.bestKey) return { best: null, isNew: false };
  try {
    localStorage.setItem(level.bestKey, JSON.stringify(result));
  } catch {
    return { best: result, isNew: true };
  }
  return { best: result, isNew: true };
}
