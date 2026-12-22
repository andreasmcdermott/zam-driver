import * as THREE from 'three';
import { RINK, SHARE } from './config.js';
import { canvasRoundedRect } from './rink.js';
import { formatTime } from './hud.js';

const W = 1080;
const H = 1350;
const HERO_H = 600;
const DISPLAY = '"Barlow Condensed", Impact, sans-serif';
const BODY = 'Inter, system-ui, sans-serif';

const camera = new THREE.PerspectiveCamera(SHARE.fov, 1, 0.1, 400);

// The drawing buffer is only readable in the task that rendered it, so the copy happens right after render().
export function captureHero(renderer, render, { x, z, heading }) {
  const source = renderer.domElement;
  const aspect = source.width / source.height;
  const heroAspect = W / HERO_H;
  const half = Math.tan(THREE.MathUtils.degToRad(SHARE.fov / 2)) * Math.max(1, heroAspect / aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half));
  camera.aspect = aspect;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const towardCentre = Math.sign(fz * -x + -fx * -z) || 1;
  const side = SHARE.side * towardCentre;
  const limitX = RINK.halfLength - SHARE.wallMargin;
  const limitZ = RINK.halfWidth - SHARE.wallMargin;
  camera.position.set(
    THREE.MathUtils.clamp(x - fx * SHARE.back + fz * side, -limitX, limitX),
    SHARE.height,
    THREE.MathUtils.clamp(z - fz * SHARE.back - fx * side, -limitZ, limitZ),
  );
  camera.lookAt(x + fx * SHARE.lookAhead, SHARE.lookHeight, z + fz * SHARE.lookAhead);
  camera.updateProjectionMatrix();
  render(camera);

  const hero = document.createElement('canvas');
  hero.width = W;
  hero.height = HERO_H;
  const sw = aspect > heroAspect ? source.height * heroAspect : source.width;
  const sh = aspect > heroAspect ? source.height : source.width / heroAspect;
  hero.getContext('2d').drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, W, HERO_H);
  return hero;
}

function drawRinkMap(ctx, ice, trail, x, y, w, h) {
  const cells = document.createElement('canvas');
  cells.width = ice.cols;
  cells.height = ice.rows;
  const cellCtx = cells.getContext('2d');
  const image = cellCtx.createImageData(ice.cols, ice.rows);
  for (let k = 0; k < ice.inside.length; k++) {
    if (!ice.inside[k]) continue;
    const [r, g, b] = ice.clean[k] ? [83, 225, 234] : [53, 81, 112];
    image.data.set([r, g, b, 255], k * 4);
  }
  cellCtx.putImageData(image, 0, 0);

  const s = w / (2 * RINK.halfLength);
  ctx.save();
  ctx.translate(x, y);
  ctx.drawImage(cells, 0, 0, w, h);
  canvasRoundedRect(ctx, 0, 0, w, h, RINK.cornerRadius * s);
  ctx.save();
  ctx.clip();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,134,142,.9)';
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(40,110,220,.75)';
  for (const lineX of [-RINK.blueLineX, RINK.blueLineX]) {
    ctx.beginPath();
    ctx.moveTo((lineX + RINK.halfLength) * s, 0);
    ctx.lineTo((lineX + RINK.halfLength) * s, h);
    ctx.stroke();
  }
  if (trail.length >= 4) {
    ctx.strokeStyle = 'rgba(6,19,38,.5)';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < trail.length; i += 2) {
      ctx.lineTo((trail[i] + RINK.halfLength) * s, (trail[i + 1] + RINK.halfWidth) * s);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  ctx.lineWidth = 3;
  canvasRoundedRect(ctx, 0, 0, w, h, RINK.cornerRadius * s);
  ctx.stroke();
  ctx.restore();
}

export async function buildPoster({ hero, ice, trail, level, result, coverage, site }) {
  await Promise.all([document.fonts.load(`italic 900 100px ${DISPLAY}`), document.fonts.load(`600 30px ${BODY}`)]);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#112e4c');
  bg.addColorStop(0.5, '#0a1b31');
  bg.addColorStop(1, '#07162b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.drawImage(hero, 0, 0);
  const top = ctx.createLinearGradient(0, 0, 0, 170);
  top.addColorStop(0, 'rgba(3,12,26,.8)');
  top.addColorStop(1, 'rgba(3,12,26,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, 170);
  const fade = ctx.createLinearGradient(0, HERO_H - 150, 0, HERO_H);
  fade.addColorStop(0, 'rgba(10,27,49,0)');
  fade.addColorStop(1, '#0c2039');
  ctx.fillStyle = fade;
  ctx.fillRect(0, HERO_H - 150, W, 151);

  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 900 64px ${DISPLAY}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('FRESH', 48, 92);
  ctx.fillStyle = '#56ecf2';
  ctx.fillText('SHEET', 48 + ctx.measureText('FRESH ').width, 92);

  ctx.textAlign = 'right';
  ctx.font = `700 26px ${BODY}`;
  ctx.fillStyle = '#fff';
  ctx.letterSpacing = '3px';
  ctx.fillText(level.name.toUpperCase(), W - 48, 86);
  ctx.letterSpacing = '0px';

  ctx.textAlign = 'center';
  ctx.font = `italic 900 210px ${DISPLAY}`;
  ctx.fillStyle = '#fff';
  ctx.fillText(formatTime(result.time), W / 2, 775);

  const stars = '★★★★★';
  const grade = `  ${result.grade}`;
  ctx.font = `600 34px ${BODY}`;
  const starsW = ctx.measureText(stars).width;
  const lineW = starsW + ctx.measureText(grade).width;
  ctx.textAlign = 'left';
  let x = (W - lineW) / 2;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < result.stars ? '#ffcb62' : '#37516a';
    ctx.fillText('★', x, 838);
    x += starsW / 5;
  }
  ctx.fillStyle = '#b1c7db';
  ctx.fillText(grade, x, 838);

  const mapW = 700;
  const mapH = (mapW * RINK.halfWidth) / RINK.halfLength;
  drawRinkMap(ctx, ice, trail, (W - mapW) / 2, 880, mapW, mapH);

  const stats = [
    ['COVERED', `${+(coverage * 100).toFixed(1)}%`],
    ['EFFICIENCY', `${Math.round(result.efficiency * 100)}%`],
    ['DISTANCE', `${result.distance.toFixed(0)} m`],
  ];
  ctx.textAlign = 'center';
  stats.forEach(([label, value], i) => {
    const cx = W / 2 + (i - 1) * 300;
    ctx.font = `600 20px ${BODY}`;
    ctx.letterSpacing = '2.5px';
    ctx.fillStyle = '#b1c7db';
    ctx.fillText(label, cx, 1228);
    ctx.letterSpacing = '0px';
    ctx.font = `italic 900 54px ${DISPLAY}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(value, cx, 1282);
  });

  ctx.font = `500 22px ${BODY}`;
  ctx.fillStyle = '#7d97b0';
  ctx.fillText(site, W / 2, 1326);
  return canvas;
}

export const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
