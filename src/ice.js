import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { ICE, MASK, RINK } from './config.js';
import { canvasRoundedRect, playAreaDistance, roundedRectShape } from './rink.js';

const HX = RINK.halfLength;
const HZ = RINK.halfWidth;
const NEVER = -1e9;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class IceSurface {
  constructor({ maxAnisotropy = 1 } = {}) {
    this.cols = MASK.cols;
    this.rows = MASK.rows;
    this.cell = MASK.cellSize;
    const n = this.cols * this.rows;

    this.inside = new Uint8Array(n);
    this.nearBoards = new Uint8Array(n);
    this.clean = new Uint8Array(n);
    this.wetTime = new Float32Array(n).fill(NEVER);
    this.goal = new Uint8Array(n);
    this.setLayout();

    this.cleanCount = 0;
    this.paintedCount = 0;
    this.dirty = true;
    this.drying = false;
    this.lastUpload = -Infinity;

    this.maskData = new Uint8Array(n * 2);
    this.maskTexture = new THREE.DataTexture(this.maskData, this.cols, this.rows, THREE.RGFormat, THREE.UnsignedByteType);
    this.maskTexture.magFilter = THREE.LinearFilter;
    this.maskTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.maskTexture.generateMipmaps = true;
    this.maskTexture.colorSpace = THREE.NoColorSpace;
    this.maskTexture.needsUpdate = true;

    const { cleanCanvas, usedCanvas } = buildIceCanvases();
    this.cleanTexture = makeCanvasTexture(cleanCanvas, maxAnisotropy);
    this.usedTexture = makeCanvasTexture(usedCanvas, maxAnisotropy);

    this.mesh = this.#buildMesh();
  }

  // goalBand limits the cells that count toward coverage to those within that distance of a wall.
  setLayout(goalBand = Infinity) {
    this.totalCells = 0;
    this.iceCells = 0;
    for (let j = 0; j < this.rows; j++) {
      const z = -HZ + (j + 0.5) * this.cell;
      for (let i = 0; i < this.cols; i++) {
        const k = j * this.cols + i;
        const d = playAreaDistance(-HX + (i + 0.5) * this.cell, z);
        this.inside[k] = d <= 0 ? 1 : 0;
        this.nearBoards[k] = d <= 0 && d > -ICE.brushBoardBand ? 1 : 0;
        this.goal[k] = d <= 0 && d > -goalBand ? 1 : 0;
        this.iceCells += this.inside[k];
        this.totalCells += this.goal[k];
      }
    }
    this.patchCheckedAt = -1;
    this.reset();
  }

  get coverage() {
    return this.totalCells ? this.cleanCount / this.totalCells : 0;
  }

  get efficiency() {
    return this.paintedCount ? this.cleanCount / this.paintedCount : 1;
  }

  hasUnwashedPatch(sizeMetres) {
    if (this.patchCheckedAt === this.cleanCount) return this.patchFound;
    const size = Math.max(1, Math.round(sizeMetres / this.cell));
    const cols = this.cols;
    const run = (this.patchRun ??= new Uint16Array(cols * this.rows));
    let found = false;
    for (let j = 0; j < this.rows && !found; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        if (!this.goal[k] || this.clean[k]) {
          run[k] = 0;
          continue;
        }
        const side = i && j ? Math.min(run[k - 1], run[k - cols], run[k - cols - 1]) + 1 : 1;
        run[k] = side;
        if (side >= size) {
          found = true;
          this.patchAt = { u: (i + 1 - size / 2) / cols, v: (j + 1 - size / 2) / this.rows };
          break;
        }
      }
    }
    this.patchCheckedAt = this.cleanCount;
    this.patchFound = found;
    return found;
  }

  reset() {
    this.clean.fill(0);
    this.wetTime.fill(NEVER);
    this.cleanCount = 0;
    this.paintedCount = 0;
    this.dirty = true;
  }

  fillCoverage(fraction, now) {
    this.reset();
    const target = Math.round(Math.min(Math.max(fraction, 0), 1) * this.totalCells);
    let filled = 0;
    let painted = 0;
    for (let i = 0; i < this.cols && filled < target; i++) {
      for (let j = 0; j < this.rows && filled < target; j++) {
        const k = j * this.cols + i;
        if (!this.inside[k]) continue;
        this.clean[k] = 1;
        this.wetTime[k] = now;
        filled += this.goal[k];
        painted++;
      }
    }
    this.cleanCount = filled;
    this.paintedCount = painted;
    this.dirty = true;
  }

  paintSweep(x0, z0, x1, z1, fx, fz, half, brushReach, now) {
    const leftReach = half + brushReach;
    const rightReach = half;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const along = dx * fx + dz * fz;
    if (along <= 1e-6) return 0;
    const rx = -fz;
    const rz = fx;

    const xs = [x0 + rx * rightReach, x0 - rx * leftReach, x1 + rx * rightReach, x1 - rx * leftReach];
    const zs = [z0 + rz * rightReach, z0 - rz * leftReach, z1 + rz * rightReach, z1 - rz * leftReach];
    const i0 = Math.max(0, Math.floor((Math.min(...xs) + HX) / this.cell));
    const i1 = Math.min(this.cols - 1, Math.floor((Math.max(...xs) + HX) / this.cell));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) + HZ) / this.cell));
    const j1 = Math.min(this.rows - 1, Math.floor((Math.max(...zs) + HZ) / this.cell));
    if (i0 > i1 || j0 > j1) return 0;

    let fresh = 0;
    let hits = 0;
    for (let j = j0; j <= j1; j++) {
      const pz = -HZ + (j + 0.5) * this.cell - z0;
      for (let i = i0; i <= i1; i++) {
        const k = j * this.cols + i;
        if (!this.inside[k]) continue;
        const px = -HX + (i + 0.5) * this.cell - x0;
        const a = px * fx + pz * fz;
        if (a < 0 || a >= along) continue;
        const t = a / along;
        const lat = (px - dx * t) * rx + (pz - dz * t) * rz;
        if (lat < -leftReach || lat > rightReach) continue;
        if (lat < -half && !this.nearBoards[k]) continue;
        hits++;
        if (!this.clean[k]) {
          this.clean[k] = 1;
          fresh += this.goal[k];
        }
        this.wetTime[k] = now;
      }
    }
    if (hits) {
      this.cleanCount += fresh;
      this.paintedCount += hits;
      this.dirty = true;
    }
    return fresh;
  }

  update(now, force = false) {
    if (!this.dirty && !this.drying) return;
    if (!force && now - this.lastUpload < 1 / ICE.uploadHz) return;
    this.lastUpload = now;
    this.dirty = false;

    const invDry = 1 / ICE.dryingSeconds;
    const data = this.maskData;
    let drying = false;
    for (let k = 0, n = this.clean.length; k < n; k++) {
      const c = this.clean[k];
      data[k * 2] = c ? 255 : 0;
      let wet = 0;
      if (c) {
        wet = 1 - (now - this.wetTime[k]) * invDry;
        if (wet > 0) drying = true;
        else wet = 0;
      }
      data[k * 2 + 1] = (wet * 255) | 0;
    }
    this.drying = drying;
    this.maskTexture.needsUpdate = true;
  }

  renderMirror(renderer, scene, camera, preview = false) {
    this.mirrorUniforms.preview.value = preview ? 0.44 : 0;
    this.mirror.onBeforeRender(renderer, scene, camera);
    this.mirrorUniforms.matrix.value
      .copy(this.mirror.material.uniforms.textureMatrix.value)
      .multiply(this.mirrorInverse);
  }

  resizeMirror(width, height) {
    const s = ICE.mirrorTextureScale;
    this.mirror.getRenderTarget().setSize(Math.round(width * s), Math.round(height * s));
  }

  #buildMesh() {
    this.mirror = new Reflector(new THREE.PlaneGeometry(1, 1), { clipBias: 0.003 });
    this.mirror.rotation.x = -Math.PI / 2;
    this.mirror.updateMatrixWorld();
    this.mirrorInverse = this.mirror.matrixWorld.clone().invert();
    this.mirrorUniforms = {
      map: { value: this.mirror.getRenderTarget().texture },
      matrix: { value: new THREE.Matrix4() },
      preview: { value: 0 },
    };

    const geometry = new THREE.ShapeGeometry(roundedRectShape(HX, HZ, RINK.cornerRadius), 32);
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + HX) / (2 * HX), (pos.getY(i) + HZ) / (2 * HZ));
    }
    uv.needsUpdate = true;
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
      map: this.cleanTexture,
      roughness: ICE.roughnessUsed,
      metalness: 0,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.iceUsedMap = { value: this.usedTexture };
      shader.uniforms.iceMaskMap = { value: this.maskTexture };
      shader.uniforms.iceRough = { value: new THREE.Vector3(ICE.roughnessUsed, ICE.roughnessFresh, ICE.roughnessWet) };
      shader.uniforms.iceDarken = { value: new THREE.Vector2(ICE.freshDarken, ICE.wetDarken) };
      shader.uniforms.iceMirrorAmount = { value: new THREE.Vector3(ICE.mirrorFresh, ICE.mirrorWet, ICE.mirrorFacingFraction) };
      shader.uniforms.iceMirror = this.mirrorUniforms.map;
      shader.uniforms.previewReflection = this.mirrorUniforms.preview;
      shader.uniforms.iceMirrorMatrix = this.mirrorUniforms.matrix;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 iceMirrorMatrix;\nvarying vec4 vIceMirror;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvIceMirror = iceMirrorMatrix * modelMatrix * vec4( transformed, 1.0 );',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D iceUsedMap;
uniform sampler2D iceMaskMap;
uniform vec3 iceRough;
uniform vec2 iceDarken;
uniform vec3 iceMirrorAmount;
uniform float previewReflection;
uniform sampler2D iceMirror;
varying vec4 vIceMirror;`,
        )
        .replace(
          '#include <map_fragment>',
          `vec2 iceMaskUv = vec2( vMapUv.x, 1.0 - vMapUv.y );
vec2 iceMask = texture2D( iceMaskMap, iceMaskUv ).rg;
vec4 iceClean = texture2D( map, vMapUv );
iceClean.rgb *= 1.0 - mix( iceDarken.x, iceDarken.y, iceMask.g );
vec4 iceUsed = texture2D( iceUsedMap, vMapUv );
diffuseColor *= mix( iceUsed, iceClean, iceMask.r );`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix( iceRough.x, mix( iceRough.y, iceRough.z, iceMask.g ), iceMask.r );',
        )
        .replace(
          '#include <opaque_fragment>',
          `float iceFacing = saturate( dot( normalize( normal ), normalize( vViewPosition ) ) );
float iceFresnel = iceMirrorAmount.z + ( 1.0 - iceMirrorAmount.z ) * pow( 1.0 - iceFacing, 3.0 );
float iceReflectivity = mix( iceMirrorAmount.x, iceMirrorAmount.y, iceMask.g );
float iceMirrorMix = mix( 0.115, iceReflectivity, iceMask.r ) * iceFresnel + previewReflection;
outgoingLight = mix( outgoingLight, texture2DProj( iceMirror, vIceMirror ).rgb, iceMirrorMix );
#include <opaque_fragment>`,
        );
    };

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Ice';
    mesh.receiveShadow = true;
    return mesh;
  }
}

function makeCanvasTexture(canvas, maxAnisotropy) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function buildIceCanvases() {
  const S = ICE.texturePixelsPerMetre;
  const w = Math.round(2 * HX * S);
  const h = Math.round(2 * HZ * S);
  const rand = mulberry32(ICE.seed);
  const px = (x) => (x + HX) * S;
  const pz = (z) => (z + HZ) * S;

  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = w;
  cleanCanvas.height = h;
  const ctx = cleanCanvas.getContext('2d');

  ctx.fillStyle = ICE.cleanBaseColor;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (2 + rand() * 6) * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tint = rand() < 0.5 ? '200,220,235' : '255,255,255';
    g.addColorStop(0, `rgba(${tint},0.12)`);
    g.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  ctx.save();
  canvasRoundedRect(ctx, 0, 0, w, h, RINK.cornerRadius * S);
  ctx.clip();
  drawMarkings(ctx, S, px, pz, h);
  // Soft ambient shadow where the ice meets the boards.
  for (let i = 1; i <= 8; i++) {
    canvasRoundedRect(ctx, 0, 0, w, h, RINK.cornerRadius * S);
    ctx.lineWidth = i * 0.18 * S;
    ctx.strokeStyle = 'rgba(21, 57, 91, 0.047)';
    ctx.stroke();
  }
  ctx.restore();

  const usedCanvas = document.createElement('canvas');
  usedCanvas.width = w;
  usedCanvas.height = h;
  const uctx = usedCanvas.getContext('2d');
  uctx.drawImage(cleanCanvas, 0, 0);
  drawUsedLayer(uctx, w, h, S, rand);

  return { cleanCanvas, usedCanvas };
}

// Paint the club crest into both ice textures so skate wear and water affect it equally.
function drawCenterCrest(ctx, S, x, y) {
  const navy = '#123665';
  const teal = '#119bad';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(S, S);
  const disc = (radius, color) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  disc(4.08, navy);
  disc(3.96, ICE.cleanBaseColor);
  disc(3.85, navy);
  disc(2.94, teal);
  disc(2.82, ICE.cleanBaseColor);

  ctx.fillStyle = '#f7fbff';
  ctx.font = 'bold 0.6px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [name, side] of [['NORTHSTAR', 1], ['ICE ARENA', -1]]) {
    [...name].forEach((letter, i) => {
      ctx.save();
      ctx.rotate(side * (i - (name.length - 1) / 2) * 0.22);
      ctx.fillText(letter, 0, -side * 3.38);
      ctx.restore();
    });
  }
  for (let i = 0; i < 8; i++) {
    const reach = i % 2 ? 1.84 : 2.71;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0.4 * s, -0.94);
      ctx.lineTo(0, -reach);
      ctx.fillStyle = s < 0 ? navy : teal;
      ctx.fill();
    }
    if (i === 2 || i === 6) {
      ctx.fillStyle = '#ffb836';
      ctx.fillRect(-0.18, -3.57, 0.36, 0.36);
    }
    ctx.rotate(Math.PI / 4);
  }
  disc(0.27, ICE.cleanBaseColor);
  ctx.restore();
}

function drawMarkings(ctx, S, px, pz, h) {
  const RED = '#c8202f';
  const BLUE = '#1f4fb4';
  const thin = 0.05 * S;

  const vLine = (x, width, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(px(x) - (width * S) / 2, 0, width * S, h);
  };
  const circle = (x, z, r, color, lineWidth) => {
    ctx.beginPath();
    ctx.arc(px(x), pz(z), r * S, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  };
  const dot = (x, z, r, color) => {
    ctx.beginPath();
    ctx.arc(px(x), pz(z), r * S, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };

  for (const side of [-1, 1]) {
    const gx = side * RINK.goalLineX;
    ctx.beginPath();
    ctx.moveTo(px(gx), pz(0) - RINK.creaseRadius * S);
    ctx.arc(px(gx), pz(0), RINK.creaseRadius * S, -Math.PI / 2, Math.PI / 2, side > 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(110,170,230,0.55)';
    ctx.fill();
    ctx.strokeStyle = RED;
    ctx.lineWidth = thin;
    ctx.stroke();
  }

  vLine(-RINK.blueLineX, 0.305, BLUE);
  vLine(RINK.blueLineX, 0.305, BLUE);
  vLine(0, 0.305, RED);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let z = -HZ; z < HZ; z += 0.6) ctx.fillRect(px(0) - 0.03 * S, pz(z), 0.06 * S, 0.3 * S);
  vLine(-RINK.goalLineX, 0.05, RED);
  vLine(RINK.goalLineX, 0.05, RED);

  // Officials' crease at the scorer's table.
  ctx.beginPath();
  ctx.arc(px(0), pz(-HZ), 3 * S, 0, Math.PI);
  ctx.strokeStyle = RED;
  ctx.lineWidth = thin;
  ctx.stroke();
  drawCenterCrest(ctx, S, px(0), pz(0));
  circle(0, 0, RINK.faceoffRadius, BLUE, thin);
  dot(0, 0, 0.15, BLUE);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      ctx.strokeStyle = RED;
      ctx.lineWidth = thin;
      ctx.beginPath();
      ctx.moveTo(px(sx * RINK.goalLineX), pz(sz * 3.35));
      ctx.lineTo(px(sx * HX), pz(sz * 4.27));
      ctx.stroke();

      const cx = sx * RINK.endFaceoffX;
      const cz = sz * RINK.faceoffZ;
      circle(cx, cz, RINK.faceoffRadius, RED, thin);
      dot(cx, cz, 0.305, RED);
      // Four L-shaped guides for the players facing off.
      for (const dx of [-1, 1]) {
        for (const dz of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(px(cx + dx * 1.67), pz(cz + dz * 0.23));
          ctx.lineTo(px(cx + dx * 0.61), pz(cz + dz * 0.23));
          ctx.lineTo(px(cx + dx * 0.61), pz(cz + dz * 1.12));
          ctx.stroke();
        }
      }
      ctx.fillStyle = RED;
      for (const hx of [-0.85, 0.85]) {
        for (const hz of [-1, 1]) {
          const z0 = cz + hz * Math.sqrt(RINK.faceoffRadius ** 2 - hx * hx);
          ctx.fillRect(px(cx + hx) - thin / 2, Math.min(pz(z0), pz(z0 + hz * 0.6)), thin, 0.6 * S);
        }
      }
      dot(sx * RINK.neutralDotX, cz, 0.305, RED);
    }
  }
}

function drawUsedLayer(ctx, w, h, S, rand) {
  ctx.fillStyle = 'rgba(220,232,242,0.28)';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 520; i++) {
    const edgeBias = rand() < 0.35;
    let x = rand() * w;
    let y = rand() * h;
    if (edgeBias) y = rand() < 0.5 ? rand() * 2.5 * S : h - rand() * 2.5 * S;
    const r = (0.3 + rand() * 2.4) * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.08 + rand() * 0.25;
    g.addColorStop(0, `rgba(250,252,255,${a})`);
    g.addColorStop(0.6, `rgba(245,248,252,${a * 0.5})`);
    g.addColorStop(1, 'rgba(245,248,252,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < 4200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const angle = (rand() - 0.5) * Math.PI * (rand() < 0.7 ? 0.6 : 2);
    const len = (0.4 + rand() * 3.5) * S;
    const bend = (rand() - 0.5) * len * 0.5;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    const mx = (x + ex) / 2 - Math.sin(angle) * bend;
    const my = (y + ey) / 2 + Math.cos(angle) * bend;
    const dark = rand() < 0.3;
    const a = 0.12 + rand() * 0.3;
    ctx.strokeStyle = dark ? `rgba(150,162,175,${a * 0.6})` : `rgba(255,255,255,${a})`;
    ctx.lineWidth = 0.5 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }

  for (let i = 0; i < 90; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = `rgba(40,45,55,${0.15 + rand() * 0.25})`;
    ctx.beginPath();
    ctx.ellipse(x, y, (0.03 + rand() * 0.08) * S, (0.03 + rand() * 0.05) * S, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}
