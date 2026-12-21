import { GOAL } from './config.js';

const GRADES = ['Slushy', 'Skateable', 'Smooth', 'Glassy', 'Mirror finish'];

export function rateRun({ time, efficiency, distance }) {
  const timeScore = time > 0 ? Math.min(1, GOAL.parTimeSeconds / time) : 1;
  const score = 0.5 * efficiency + 0.5 * timeScore;
  const stars = 1 + GOAL.starThresholds.filter((t) => score >= t).length;
  return { time, efficiency, distance, score, stars, grade: GRADES[stars - 1] };
}

export function loadBest() {
  try {
    const raw = localStorage.getItem(GOAL.bestKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveBestIfBetter(result) {
  const best = loadBest();
  if (best && best.score >= result.score) return { best, isNew: false };
  try {
    localStorage.setItem(GOAL.bestKey, JSON.stringify(result));
  } catch {
    return { best: result, isNew: true };
  }
  return { best: result, isNew: true };
}
