// GolfRoyale 3D - cliente Three.js: escena, física, entrada y red
import * as THREE from 'three';

const { SETS, TILE } = window.GOLF_COURSES;
// el tamaño de la rejilla es variable por hoyo (course.cols x course.rows)

// La física funciona en "píxeles" (idéntica al juego 2D, ya probada);
// el mundo 3D usa 1 tile = 1 unidad: worldX = px/TILE, worldZ = py/TILE.
const BALL_R = 8;
const CUP_R = 14;
const BUMPER_R = 13;
const RESTITUTION = 0.8;
const MAX_DRAG = 180;
const MAX_SPEED = 950;
const SINK_SPEED = 270;
const MAX_STROKES = 10;
// física vertical (alturas en px: 40 px = 1 tile = 1 unidad de mundo)
const G_GRAV = 1400;      // gravedad px/s²
const WALL_H = 28;        // altura de los muros
const PLAT_H = 16;        // altura de plataforma '1' (y de las rampas)
const JUMP_VZ = 520;      // impulso del trampolín
const U = (px) => px / TILE; // px -> unidades de mundo

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const sceneDiv = $('scene');
const lobby = $('lobby'), waitRoom = $('waitRoom'), game = $('game'), finalScreen = $('finalScreen');
const holeInfo = $('holeInfo'), strokeInfo = $('strokeInfo'), timerInfo = $('timerInfo'), roomInfo = $('roomInfo');
const holeBanner = $('holeBanner'), scoreList = $('scoreList');
const chatLog = $('chatLog'), chatForm = $('chatForm'), chatInput = $('chatInput');

// ---------- ESTADO ----------
let socket = null, myId = null, myColor = '#fff', myName = '', roomCode = 'LOBBY';
let hostId = null;
let settings = { course: 'clasico', timeLimit: 60, collisions: true };
let phase = 'wait';
let holeIdx = 0;
let holeDeadline = null;
let myScores = [];
let mySunk = false;
let course = null;
const players = new Map();

const ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, moving: false, sinking: 0, jumpCd: 0 };
let lastShotPos = { x: 0, y: 0 };
let aiming = false;
const aimPoint = new THREE.Vector3();
let bannerTimer = null, lastPosSent = 0;

const holesNow = () => SETS[settings.course].holes;

// ---------- THREE: ESCENA BASE ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
sceneDiv.appendChild(renderer.domElement);

// ---------- TEXTURAS PROCEDURALES ----------
function makeTex(size, draw) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  draw(cv.getContext('2d'), size);
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}
function speckle(c, s, base, specks) {
  c.fillStyle = base; c.fillRect(0, 0, s, s);
  for (const [color, n, r] of specks) {
    c.fillStyle = color;
    for (let i = 0; i < n; i++) {
      c.beginPath();
      c.arc(Math.random() * s, Math.random() * s, r * (0.5 + Math.random()), 0, 7);
      c.fill();
    }
  }
}
const TEX = {
  grassA: makeTex(64, (c, s) => speckle(c, s, '#48a458', [['rgba(28,90,40,.5)', 70, 1.6], ['rgba(150,220,130,.35)', 45, 1.2]])),
  grassB: makeTex(64, (c, s) => speckle(c, s, '#3e9a4e', [['rgba(24,80,36,.5)', 70, 1.6], ['rgba(140,210,120,.3)', 45, 1.2]])),
  plat: makeTex(64, (c, s) => speckle(c, s, '#58b868', [['rgba(30,100,45,.5)', 60, 1.6], ['rgba(170,235,150,.35)', 40, 1.2]])),
  sand: makeTex(64, (c, s) => speckle(c, s, '#e3c47e', [['rgba(160,118,58,.45)', 90, 1.3], ['rgba(255,240,200,.5)', 50, 1]])),
  earth: makeTex(64, (c, s) => speckle(c, s, '#1d4a28', [['rgba(10,30,16,.6)', 80, 2], ['rgba(40,90,52,.4)', 50, 1.5]])),
  wood: makeTex(64, (c, s) => {
    c.fillStyle = '#82603e'; c.fillRect(0, 0, s, s);
    for (let i = 0; i < 7; i++) {
      c.strokeStyle = `rgba(60,40,20,${0.25 + Math.random() * 0.3})`;
      c.lineWidth = 1 + Math.random() * 2;
      c.beginPath();
      const y = (i + 0.5) * s / 7;
      c.moveTo(0, y);
      c.bezierCurveTo(s * 0.3, y + 4, s * 0.6, y - 4, s, y + 2);
      c.stroke();
    }
    c.fillStyle = 'rgba(50,32,16,.5)';
    c.beginPath(); c.ellipse(s * 0.3, s * 0.45, 4, 7, 0.3, 0, 7); c.fill();
  }),
  ice: makeTex(64, (c, s) => {
    c.fillStyle = '#c4e8f6'; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      const x = Math.random() * s, y = Math.random() * s;
      c.moveTo(x, y); c.lineTo(x + 14 - Math.random() * 28, y + 14 - Math.random() * 28);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,.18)';
    c.fillRect(0, 0, s, s / 3);
  }),
  water: makeTex(64, (c, s) => {
    c.fillStyle = '#1f86c8'; c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgba(180,230,255,.4)'; c.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      const y = (i + 0.5) * s / 4;
      c.moveTo(0, y);
      c.quadraticCurveTo(s / 4, y - 5, s / 2, y);
      c.quadraticCurveTo(3 * s / 4, y + 5, s, y);
      c.stroke();
    }
  }),
};
TEX.water.wrapS = TEX.water.wrapT = THREE.RepeatWrapping;

const scene = new THREE.Scene();
scene.background = makeTex(256, (c, s) => {
  const g = c.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0, '#5fb2e6');
  g.addColorStop(0.55, '#9fd4f2');
  g.addColorStop(1, '#d8f0fb');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
});
scene.fog = new THREE.Fog(0x9fd4f2, 30, 75);

const camera = new THREE.PerspectiveCamera(55, 16 / 10, 0.1, 200);
let camYaw = 0, camPitch = 0.85, camDist = 10;
const camTarget = new THREE.Vector3();

const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x2c5e36, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d0, 1.7);
sun.position.set(12, 18, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.far = 60;
scene.add(sun);

// suelo lejano bajo el campo
const earthTex = TEX.earth.clone();
earthTex.wrapS = earthTex.wrapT = THREE.RepeatWrapping;
earthTex.repeat.set(40, 40);
const earth = new THREE.Mesh(
  new THREE.CircleGeometry(80, 48),
  new THREE.MeshLambertMaterial({ map: earthTex })
);
earth.rotation.x = -Math.PI / 2;
earth.position.y = -0.35;
earth.receiveShadow = true;
scene.add(earth);

// grupo del mundo, centrado en el origen (se recoloca por hoyo)
const world = new THREE.Group();
scene.add(world);
const ox = () => course.cols / 2;
const oz = () => course.rows / 2;

let courseGroup = null;        // muros, suelo, agua... del hoyo actual
const dynamicGroup = new THREE.Group(); // bolas, nombres, partículas
world.add(dynamicGroup);

// ---------- MATERIALES / GEOMETRÍAS COMPARTIDOS ----------
const M = {
  grassA: new THREE.MeshLambertMaterial({ map: TEX.grassA }),
  grassB: new THREE.MeshLambertMaterial({ map: TEX.grassB }),
  wallTop: new THREE.MeshLambertMaterial({ color: 0x9b7449 }),
  wall: new THREE.MeshLambertMaterial({ map: TEX.wood }),
  sand: new THREE.MeshLambertMaterial({ map: TEX.sand }),
  iceA: new THREE.MeshPhongMaterial({ map: TEX.ice, shininess: 90, specular: 0x99ccff }),
  iceB: new THREE.MeshPhongMaterial({ map: TEX.ice, color: 0xddeef8, shininess: 90, specular: 0x99ccff }),
  water: new THREE.MeshPhongMaterial({ map: TEX.water, transparent: true, opacity: 0.85, shininess: 120 }),
  basin: new THREE.MeshLambertMaterial({ color: 0x0d3450 }),
  cup: new THREE.MeshBasicMaterial({ color: 0x06140a }),
  pole: new THREE.MeshLambertMaterial({ color: 0xe8e8e8 }),
  flag: new THREE.MeshLambertMaterial({ color: 0xff5252, side: THREE.DoubleSide }),
  bumper: new THREE.MeshPhongMaterial({ color: 0xf5a000, emissive: 0x000000, shininess: 60 }),
  arrow: new THREE.MeshLambertMaterial({ color: 0xeaffea, transparent: true, opacity: 0.8 }),
  plat: new THREE.MeshLambertMaterial({ map: TEX.plat }),
  ramp: new THREE.MeshLambertMaterial({ map: TEX.plat, side: THREE.DoubleSide }),
  pit: new THREE.MeshBasicMaterial({ color: 0x05090b }),
  pad: new THREE.MeshPhongMaterial({ color: 0xff8f2a, emissive: 0x431f00, shininess: 80 }),
};

// cuña de rampa: sube de y=0 (oeste) a y=PLAT_H (este), con base
function makeWedge() {
  const h = U(PLAT_H), b = -0.12;
  const v = [
    // cara superior inclinada
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, h, 0.5,
    -0.5, 0, -0.5, 0.5, h, 0.5, 0.5, h, -0.5,
    // cara este (alta)
    0.5, h, -0.5, 0.5, h, 0.5, 0.5, b, 0.5,
    0.5, h, -0.5, 0.5, b, 0.5, 0.5, b, -0.5,
    // cara oeste (baja)
    -0.5, 0, -0.5, -0.5, b, -0.5, -0.5, b, 0.5,
    -0.5, 0, -0.5, -0.5, b, 0.5, -0.5, 0, 0.5,
    // cara norte (z=-0.5)
    -0.5, 0, -0.5, 0.5, h, -0.5, 0.5, b, -0.5,
    -0.5, 0, -0.5, 0.5, b, -0.5, -0.5, b, -0.5,
    // cara sur (z=0.5)
    -0.5, 0, 0.5, -0.5, b, 0.5, 0.5, b, 0.5,
    -0.5, 0, 0.5, 0.5, b, 0.5, 0.5, h, 0.5,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
const wedgeE = makeWedge();                      // sube hacia el este ('R')
const wedgeW = makeWedge(); wedgeW.rotateY(Math.PI);          // 'L'
const wedgeS = makeWedge(); wedgeS.rotateY(-Math.PI / 2);     // 'D' (sube hacia el sur)
const wedgeN = makeWedge(); wedgeN.rotateY(Math.PI / 2);      // 'T' (sube hacia el norte)

const G = {
  floor: new THREE.BoxGeometry(1, 0.12, 1),
  sand: new THREE.BoxGeometry(1, 0.07, 1),
  wall: new THREE.BoxGeometry(1, U(WALL_H) + 0.06, 1),
  wallTop: new THREE.BoxGeometry(1, 0.06, 1),
  water: new THREE.BoxGeometry(1, 0.06, 1),
  basin: new THREE.BoxGeometry(1, 0.05, 1),
  plat1: new THREE.BoxGeometry(1, U(PLAT_H) + 0.12, 1),
  plat2: new THREE.BoxGeometry(1, U(PLAT_H) * 2 + 0.12, 1),
  pit: new THREE.BoxGeometry(1, 1, 1),
  pad: new THREE.CylinderGeometry(0.33, 0.36, 0.09, 20),
  ball: new THREE.SphereGeometry(U(BALL_R), 24, 18),
  cup: new THREE.CircleGeometry(U(CUP_R), 28),
  bumper: new THREE.CylinderGeometry(U(BUMPER_R), U(BUMPER_R) * 1.15, 0.32, 24),
  pole: new THREE.CylinderGeometry(0.025, 0.025, 1.25, 8),
  cone: new THREE.ConeGeometry(0.16, 0.42, 4),
  particle: new THREE.SphereGeometry(0.05, 6, 5),
};

// textura a rayas para que se vea rodar la bola
function ballMaterial(color) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const c = cv.getContext('2d');
  c.fillStyle = color; c.fillRect(0, 0, 128, 64);
  c.fillStyle = 'rgba(255,255,255,.85)';
  c.fillRect(0, 26, 128, 12);
  c.beginPath(); c.arc(32, 10, 7, 0, 7); c.arc(96, 54, 7, 0, 7); c.fill();
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshPhongMaterial({ map: tx, shininess: 70 });
}

function textSprite(text, opts = {}) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const c = cv.getContext('2d');
  c.font = `bold ${opts.size || 30}px Segoe UI, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (!opts.noBg) {
    const w = Math.min(248, c.measureText(text).width + 26);
    c.fillStyle = 'rgba(0,0,0,.55)';
    c.beginPath(); c.roundRect(128 - w / 2, 8, w, 48, 12); c.fill();
  }
  c.fillStyle = opts.color || '#fff';
  c.fillText(text, 128, 34);
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthTest: false }));
  sp.scale.set(1.9, 0.475, 1);
  return sp;
}

// mi bola
let myBallMesh = null, myEmoteSprite = null, myEmoteT = 0;
function ensureMyBall() {
  if (myBallMesh) return;
  myBallMesh = new THREE.Mesh(G.ball, ballMaterial(myColor));
  myBallMesh.castShadow = true;
  dynamicGroup.add(myBallMesh);
}

// flecha de apuntado
const aimArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0xffffff, 0.32, 0.2);
aimArrow.visible = false;
world.add(aimArrow);
const aimRing = new THREE.Mesh(
  new THREE.RingGeometry(0.26, 0.34, 32),
  new THREE.MeshBasicMaterial({ color: 0x69f0ae, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
);
aimRing.rotation.x = -Math.PI / 2;
aimRing.visible = false;
world.add(aimRing);

// partículas (pool)
const PARTICLE_MATS = new Map();
function particleMat(color) {
  if (!PARTICLE_MATS.has(color)) PARTICLE_MATS.set(color, new THREE.MeshBasicMaterial({ color }));
  return PARTICLE_MATS.get(color);
}
const particlePool = [];
for (let i = 0; i < 70; i++) {
  const m = new THREE.Mesh(G.particle, particleMat('#ffffff'));
  m.visible = false;
  dynamicGroup.add(m);
  particlePool.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
}
function spawnParticles(px, py, color, n, speed, pz = 0) {
  const mat = particleMat(color);
  let spawned = 0;
  for (const p of particlePool) {
    if (spawned >= n) break;
    if (p.life > 0) continue;
    spawned++;
    p.life = 0.55 + Math.random() * 0.3;
    const a = Math.random() * Math.PI * 2;
    const s = U(speed) * (0.4 + Math.random() * 0.6);
    p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s; p.vy = 1.4 + Math.random() * 2.2;
    p.mesh.material = mat;
    p.mesh.position.set(U(px), U(pz) + 0.25, U(py));
    p.mesh.visible = true;
  }
}
function updateParticles(dt) {
  for (const p of particlePool) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.mesh.visible = false; continue; }
    p.vy -= 7 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y = Math.max(0.03, p.mesh.position.y + p.vy * dt);
    p.mesh.position.z += p.vz * dt;
  }
}

// ---------- PARSEO + CONSTRUCCIÓN DEL HOYO ----------
let waterMeshes = [], flagMesh = null, bumperMeshes = [], padMeshes = [];

function parseCourse(idx) {
  const c = holesNow()[idx];
  const rows = c.grid.length;
  const cols = Math.max(...c.grid.map((r) => r.length), 1);
  const grid = c.grid.map((r) => r.padEnd(cols, ' '));
  const bumpers = [], waterTiles = [], slopes = [];
  let start = null, cup = null;

  // mapa de alturas: plataformas, y 'S'/'H' heredan la altura
  // de las plataformas vecinas (para salidas/hoyos elevados)
  const baseH = (t) => t === '1' ? PLAT_H : t === '2' ? PLAT_H * 2 : 0;
  const heights = [];
  for (let y = 0; y < rows; y++) {
    heights.push([]);
    for (let x = 0; x < cols; x++) heights[y].push(baseH(grid[y][x]));
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const t = grid[y][x];
      if (t !== 'S' && t !== 'H') continue;
      let h = 0;
      if (y > 0) h = Math.max(h, baseH(grid[y - 1][x]));
      if (y < rows - 1) h = Math.max(h, baseH(grid[y + 1][x]));
      if (x > 0) h = Math.max(h, baseH(grid[y][x - 1]));
      if (x < cols - 1) h = Math.max(h, baseH(grid[y][x + 1]));
      heights[y][x] = h;
    }
  }

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const t = grid[y][x];
      const cx = x * TILE + TILE / 2, cy = y * TILE + TILE / 2;
      if (t === 'S') start = { x: cx, y: cy };
      if (t === 'H') cup = { x: cx, y: cy };
      if (t === 'B') bumpers.push({ x: cx, y: cy, flash: 0 });
      if (t === 'w') waterTiles.push({ x, y });
      if ('><^v'.includes(t)) slopes.push({ x, y, t });
    }
  }
  return { ...c, grid, heights, cols, rows, start, cup, bumpers, waterTiles, slopes };
}

function buildCourse(cr) {
  if (courseGroup) world.remove(courseGroup);
  courseGroup = new THREE.Group();
  waterMeshes = []; bumperMeshes = []; padMeshes = [];
  world.position.set(-cr.cols / 2, 0, -cr.rows / 2);
  const ext = Math.max(cr.cols, cr.rows) / 2 + 4;
  sun.shadow.camera.left = -ext; sun.shadow.camera.right = ext;
  sun.shadow.camera.top = ext; sun.shadow.camera.bottom = -ext;
  sun.shadow.camera.updateProjectionMatrix();

  for (let y = 0; y < cr.rows; y++) {
    for (let x = 0; x < cr.cols; x++) {
      const t = cr.grid[y][x];
      if (t === ' ') continue;
      const px = x + 0.5, pz = y + 0.5;
      const even = (x + y) % 2 === 0;

      if (t === '#') {
        const wall = new THREE.Mesh(G.wall, M.wall);
        wall.position.set(px, (U(WALL_H) + 0.06) / 2 - 0.12, pz);
        wall.castShadow = true; wall.receiveShadow = true;
        courseGroup.add(wall);
        const top = new THREE.Mesh(G.wallTop, M.wallTop);
        top.position.set(px, U(WALL_H) - 0.03, pz);
        courseGroup.add(top);
        continue;
      }
      if (t === '1' || t === '2') {
        const g = t === '1' ? G.plat1 : G.plat2;
        const h = t === '1' ? U(PLAT_H) : U(PLAT_H) * 2;
        const pm = new THREE.Mesh(g, M.plat);
        pm.position.set(px, (h + 0.12) / 2 - 0.12, pz);
        pm.castShadow = true; pm.receiveShadow = true;
        courseGroup.add(pm);
        continue;
      }
      if ('RLTD'.includes(t) || 'rltd'.includes(t)) {
        const k = t.toUpperCase();
        const geo = k === 'R' ? wedgeE : k === 'L' ? wedgeW : k === 'T' ? wedgeN : wedgeS;
        const rm = new THREE.Mesh(geo, M.ramp);
        const elevated = t !== k; // minúscula: rampa del nivel 1 al 2
        rm.position.set(px, elevated ? U(PLAT_H) : 0, pz);
        rm.castShadow = true; rm.receiveShadow = true;
        courseGroup.add(rm);
        if (elevated) {
          const base = new THREE.Mesh(G.plat1, M.plat);
          base.position.set(px, (U(PLAT_H) + 0.12) / 2 - 0.12, pz);
          base.receiveShadow = true;
          courseGroup.add(base);
        }
        continue;
      }
      if (t === 'O') {
        const pit = new THREE.Mesh(G.pit, M.pit);
        pit.position.set(px, -0.62, pz);
        courseGroup.add(pit);
        continue;
      }
      if (t === 'w') {
        const basin = new THREE.Mesh(G.basin, M.basin);
        basin.position.set(px, -0.14, pz);
        courseGroup.add(basin);
        const wm = new THREE.Mesh(G.water, M.water.clone());
        wm.position.set(px, -0.07, pz);
        wm.userData.phase = x * 0.9 + y * 1.3;
        courseGroup.add(wm);
        waterMeshes.push(wm);
        continue;
      }
      if (t === 's') {
        const sm = new THREE.Mesh(G.sand, M.sand);
        sm.position.set(px, -0.045, pz);
        sm.receiveShadow = true;
        courseGroup.add(sm);
        continue;
      }
      // suelo (césped o hielo), o plataforma si el tile está elevado (S/H)
      const hTile = cr.heights[y][x];
      if (hTile > 0) {
        const pm = new THREE.Mesh(hTile >= PLAT_H * 2 ? G.plat2 : G.plat1, M.plat);
        pm.position.set(px, (U(hTile) + 0.12) / 2 - 0.12, pz);
        pm.castShadow = true; pm.receiveShadow = true;
        courseGroup.add(pm);
      } else {
        const ice = t === 'i';
        const fm = new THREE.Mesh(G.floor, ice ? (even ? M.iceA : M.iceB) : (even ? M.grassA : M.grassB));
        fm.position.set(px, -0.06, pz);
        fm.receiveShadow = true;
        courseGroup.add(fm);
      }

      if (t === 'J') {
        const pad = new THREE.Mesh(G.pad, M.pad.clone());
        pad.position.set(px, 0.045, pz);
        pad.castShadow = true;
        courseGroup.add(pad);
        padMeshes.push(pad);
      }

      if ('><^v'.includes(t)) {
        const cone = new THREE.Mesh(G.cone, M.arrow);
        cone.position.set(px, 0.045, pz);
        cone.rotation.x = -Math.PI / 2; // tumbado, apunta a -z ('^')
        if (t === 'v') cone.rotation.x = Math.PI / 2;
        else if (t === '>') { cone.rotation.x = 0; cone.rotation.z = -Math.PI / 2; }
        else if (t === '<') { cone.rotation.x = 0; cone.rotation.z = Math.PI / 2; }
        cone.scale.set(1, 1, 0.28);
        courseGroup.add(cone);
      }
    }
  }

  // copa + bandera (a la altura de su plataforma si está elevada)
  const cupH = U(cr.heights[Math.floor(cr.cup.y / TILE)][Math.floor(cr.cup.x / TILE)]);
  const cupM = new THREE.Mesh(G.cup, M.cup);
  cupM.rotation.x = -Math.PI / 2;
  cupM.position.set(U(cr.cup.x), cupH + 0.005, U(cr.cup.y));
  courseGroup.add(cupM);
  const pole = new THREE.Mesh(G.pole, M.pole);
  pole.position.set(U(cr.cup.x), cupH + 0.62, U(cr.cup.y));
  pole.castShadow = true;
  courseGroup.add(pole);
  flagMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.3), M.flag);
  flagMesh.position.set(U(cr.cup.x) + 0.28, cupH + 1.05, U(cr.cup.y));
  courseGroup.add(flagMesh);

  // bumpers
  for (const b of cr.bumpers) {
    const bm = new THREE.Mesh(G.bumper, M.bumper.clone());
    bm.position.set(U(b.x), 0.16, U(b.y));
    bm.castShadow = true;
    courseGroup.add(bm);
    bumperMeshes.push({ mesh: bm, b });
  }

  world.add(courseGroup);
  buildMinimap(cr);
}

function tileAt(px, py) {
  const x = Math.floor(px / TILE), y = Math.floor(py / TILE);
  if (x < 0 || x >= course.cols || y < 0 || y >= course.rows) return '#';
  return course.grid[y][x];
}

// ---------- MINIMAPA ----------
const minimap = $('minimap');
const mmCtx = minimap.getContext('2d');
let mmBase = null;
const MM_S = 5; // px por tile
const MM_COLORS = {
  '#': '#6b4f33', 's': '#e0c178', 'w': '#2b86c8', 'i': '#bfe6f5',
  'O': '#04070a', 'J': '#ff8f2a', 'B': '#f5a000',
  '1': '#5cc06d', '2': '#8be09a',
  'R': '#54b465', 'L': '#54b465', 'T': '#54b465', 'D': '#54b465',
  'r': '#73cf84', 'l': '#73cf84', 't': '#73cf84', 'd': '#73cf84',
};
function buildMinimap(cr) {
  minimap.width = cr.cols * MM_S;
  minimap.height = cr.rows * MM_S;
  mmBase = document.createElement('canvas');
  mmBase.width = minimap.width; mmBase.height = minimap.height;
  const c = mmBase.getContext('2d');
  for (let y = 0; y < cr.rows; y++) {
    for (let x = 0; x < cr.cols; x++) {
      const t = cr.grid[y][x];
      if (t === ' ') continue;
      c.fillStyle = MM_COLORS[t] || '#3f9d4f';
      c.fillRect(x * MM_S, y * MM_S, MM_S, MM_S);
    }
  }
  // hoyo (banderita)
  c.fillStyle = '#ff5252';
  c.beginPath();
  c.arc(U(cr.cup.x) * MM_S, U(cr.cup.y) * MM_S, MM_S * 0.7, 0, 7);
  c.fill();
}
function drawMinimap() {
  if (!mmBase || !course) return;
  mmCtx.clearRect(0, 0, minimap.width, minimap.height);
  mmCtx.drawImage(mmBase, 0, 0);
  for (const p of players.values()) {
    if (p.sunk) continue;
    mmCtx.fillStyle = p.color;
    mmCtx.beginPath();
    mmCtx.arc(U(p.x) * MM_S, U(p.y) * MM_S, MM_S * 0.55, 0, 7);
    mmCtx.fill();
  }
  if (!mySunk) {
    mmCtx.fillStyle = myColor;
    mmCtx.strokeStyle = '#ffffff';
    mmCtx.lineWidth = 1.5;
    mmCtx.beginPath();
    mmCtx.arc(U(ball.x) * MM_S, U(ball.y) * MM_S, MM_S * 0.65, 0, 7);
    mmCtx.fill(); mmCtx.stroke();
  }
}

// ---------- SONIDO ----------
let audio = null;
function initAudio() {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* sin audio */ } }
  if (audio && audio.state === 'suspended') audio.resume();
}
function tone(freq, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (!audio) return;
  const t0 = audio.currentTime + delay;
  const osc = audio.createOscillator(), g = audio.createGain();
  osc.type = type; osc.frequency.value = freq;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(audio.destination);
  osc.start(t0); osc.stop(t0 + dur);
}
const sfx = {
  hit: (p) => tone(160 + p * 120, 0.12, 'triangle', 0.18),
  wall: () => tone(220, 0.06, 'square', 0.07),
  knock: () => tone(440, 0.07, 'triangle', 0.14),
  bumper: () => { tone(330, 0.09, 'square', 0.12); tone(495, 0.09, 'square', 0.08, 0.04); },
  sink: () => { tone(523, 0.14, 'sine', 0.16); tone(659, 0.14, 'sine', 0.16, 0.1); tone(784, 0.22, 'sine', 0.16, 0.2); },
  boing: () => { tone(170, 0.1, 'sine', 0.2); tone(340, 0.14, 'sine', 0.16, 0.05); tone(560, 0.2, 'sine', 0.1, 0.11); },
  splash: () => { tone(300, 0.25, 'sawtooth', 0.06); tone(150, 0.3, 'sine', 0.12, 0.03); },
  tick: () => tone(990, 0.05, 'square', 0.06),
  emote: () => tone(880, 0.08, 'sine', 0.08),
};

// ---------- FÍSICA (horizontal en px, ahora con altura y gravedad) ----------
function frictionPerSec(t) {
  if (t === 's') return 0.0005;
  if (t === 'i') return 0.85;
  return 0.32;
}

// altura del suelo bajo un punto (en px)
function groundHAt(px, py) {
  const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
  if (tx < 0 || tx >= course.cols || ty < 0 || ty >= course.rows) return 1e9;
  const t = course.grid[ty][tx];
  const fx = ((px / TILE) % 1 + 1) % 1;
  const fy = ((py / TILE) % 1 + 1) % 1;
  switch (t) {
    case 'R': return fx * PLAT_H;
    case 'L': return (1 - fx) * PLAT_H;
    case 'T': return (1 - fy) * PLAT_H;
    case 'D': return fy * PLAT_H;
    case 'r': return PLAT_H + fx * PLAT_H;        // rampas nivel 1 -> 2
    case 'l': return PLAT_H + (1 - fx) * PLAT_H;
    case 't': return PLAT_H + (1 - fy) * PLAT_H;
    case 'd': return PLAT_H + fy * PLAT_H;
    case 'w': return -3;
    case 'O': return -999;       // pozo: sin suelo
    case '#': return WALL_H;     // se puede aterrizar encima de un muro
    case ' ': return 1e9;
    default: return course.heights[ty][tx]; // suelo, plataformas, S y H elevados
  }
}

// altura máxima de un tile como obstáculo lateral
function tileTopH(t, tx, ty) {
  if (t === '#') return WALL_H;
  if (t === ' ') return 1e9;     // el vacío siempre bloquea
  if ('RLTD'.includes(t) || t === 'O' || t === 'w') return 0;
  if ('rltd'.includes(t)) return PLAT_H; // su base de nivel 1 bloquea desde abajo
  return course.heights[ty][tx]; // plataformas y S/H elevados bloquean de lado
}

function step(dt) {
  if (ball.sinking > 0) { ball.sinking -= dt; return; }
  if (mySunk) return;
  if (ball.jumpCd > 0) ball.jumpCd -= dt;
  if (!ball.moving) { collidePlayerBalls(); return; }

  const speed0 = Math.hypot(ball.vx, ball.vy) + Math.abs(ball.vz);
  const sub = Math.max(1, Math.ceil((speed0 * dt) / 4));
  const sdt = dt / sub;

  for (let i = 0; i < sub; i++) {
    let gh = groundHAt(ball.x, ball.y);
    const grounded = ball.z <= gh + 0.5 && ball.vz <= 0.01 && gh > -500;
    const t = tileAt(ball.x, ball.y);

    if (grounded) {
      ball.z = gh; ball.vz = 0;
      // pendientes clásicas (fuerza) y rampas reales (gravedad en la cuesta)
      const SLOPE_A = 460;
      const RAMP_A = G_GRAV * (PLAT_H / TILE); // = 560
      if (t === '>') ball.vx += SLOPE_A * sdt;
      else if (t === '<') ball.vx -= SLOPE_A * sdt;
      else if (t === '^') ball.vy -= SLOPE_A * sdt;
      else if (t === 'v') ball.vy += SLOPE_A * sdt;
      else if (t === 'R' || t === 'r') ball.vx -= RAMP_A * sdt;
      else if (t === 'L' || t === 'l') ball.vx += RAMP_A * sdt;
      else if (t === 'T' || t === 't') ball.vy += RAMP_A * sdt;
      else if (t === 'D' || t === 'd') ball.vy -= RAMP_A * sdt;

      const f = Math.pow(frictionPerSec(t), sdt);
      ball.vx *= f; ball.vy *= f;

      // trampolín: ¡a volar!
      if (t === 'J' && ball.jumpCd <= 0 && Math.hypot(ball.vx, ball.vy) > 40) {
        ball.vz = JUMP_VZ;
        ball.jumpCd = 0.6;
        sfx.boing();
        spawnParticles(ball.x, ball.y, '#ffab40', 12, 170);
      }
    } else {
      ball.vz -= G_GRAV * sdt; // en el aire: gravedad, sin fricción
    }

    ball.x += ball.vx * sdt;
    ball.y += ball.vy * sdt;
    ball.z += ball.vz * sdt;

    collideWalls();
    collideBumpers();
    collidePlayerBalls();

    // contacto con el suelo / aterrizaje
    gh = groundHAt(ball.x, ball.y);
    if (gh > -500) {
      if (ball.z <= gh) {
        if (ball.vz < -150) {
          ball.z = gh;
          ball.vz = -ball.vz * 0.35; // rebote al aterrizar
          sfx.wall();
        } else {
          ball.z = gh; ball.vz = 0;
        }
      } else if (grounded && ball.z - gh <= 4) {
        ball.z = gh; // sigue el terreno cuesta abajo
      }
    }

    // caída a un pozo
    if (ball.z < -70) { fell(); return; }
    // agua (solo si la bola está abajo, puede sobrevolarse)
    if (tileAt(ball.x, ball.y) === 'w' && ball.z <= -2) { splash(); return; }

    // copa (solo a ras del suelo de la copa)
    const cup = course.cup;
    if (Math.abs(ball.z - course.cupGh) < 5) {
      const d = Math.hypot(ball.x - cup.x, ball.y - cup.y);
      const sp = Math.hypot(ball.vx, ball.vy);
      if (d < CUP_R + 2 && sp < SINK_SPEED * 2.2) {
        ball.vx += (cup.x - ball.x) * 14 * sdt;
        ball.vy += (cup.y - ball.y) * 14 * sdt;
      }
      if (d < CUP_R - 3 && sp < SINK_SPEED) { sink(); return; }
    }
  }

  const ghStop = groundHAt(ball.x, ball.y);
  if (Math.hypot(ball.vx, ball.vy) < 7 && Math.abs(ball.vz) < 5 && ball.z <= ghStop + 0.5) {
    ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.moving = false;
    sendPos(true);
  }
}

function collideWalls() {
  const tx0 = Math.floor((ball.x - BALL_R) / TILE), tx1 = Math.floor((ball.x + BALL_R) / TILE);
  const ty0 = Math.floor((ball.y - BALL_R) / TILE), ty1 = Math.floor((ball.y + BALL_R) / TILE);
  let bounced = false;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const oob = (tx < 0 || tx >= course.cols || ty < 0 || ty >= course.rows);
      // bloquea solo si el obstáculo sobresale por encima de la bola
      const top = oob ? 1e9 : tileTopH(course.grid[ty][tx], tx, ty);
      if (top <= ball.z + 4) continue;
      const rx = tx * TILE, ry = ty * TILE;
      const cx = Math.max(rx, Math.min(ball.x, rx + TILE));
      const cy = Math.max(ry, Math.min(ball.y, ry + TILE));
      let dx = ball.x - cx, dy = ball.y - cy;
      let d = Math.hypot(dx, dy);
      if (d >= BALL_R) continue;
      if (d === 0) { dx = ball.x - (rx + TILE / 2); dy = ball.y - (ry + TILE / 2); d = Math.hypot(dx, dy) || 1; }
      const nx = dx / d, ny = dy / d;
      ball.x += nx * (BALL_R - d);
      ball.y += ny * (BALL_R - d);
      const dot = ball.vx * nx + ball.vy * ny;
      if (dot < 0) {
        ball.vx -= (1 + RESTITUTION) * dot * nx;
        ball.vy -= (1 + RESTITUTION) * dot * ny;
        bounced = true;
      }
    }
  }
  if (bounced && Math.hypot(ball.vx, ball.vy) > 60) sfx.wall();
}

function collideBumpers() {
  if (ball.z > 14) return; // por encima del bumper
  for (const ent of bumperMeshes) {
    const b = ent.b;
    const dx = ball.x - b.x, dy = ball.y - b.y;
    const d = Math.hypot(dx, dy);
    const minD = BALL_R + BUMPER_R;
    if (d >= minD || d === 0) continue;
    const nx = dx / d, ny = dy / d;
    ball.x = b.x + nx * minD;
    ball.y = b.y + ny * minD;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) { ball.vx -= 2 * dot * nx; ball.vy -= 2 * dot * ny; }
    const sp = Math.max(Math.hypot(ball.vx, ball.vy) * 1.05, 330);
    const a = Math.atan2(ball.vy, ball.vx);
    ball.vx = Math.cos(a) * sp; ball.vy = Math.sin(a) * sp;
    ent.flashT = 0.25;
    sfx.bumper();
    spawnParticles(b.x + nx * BUMPER_R, b.y + ny * BUMPER_R, '#ffd740', 8, 160);
  }
}

function collidePlayerBalls() {
  if (!settings.collisions || phase !== 'play') return;
  for (const p of players.values()) {
    if (p.sunk) continue;
    if (Math.abs(ball.z - (p.z || 0)) > 12) continue; // a distinta altura no chocan
    const dx = ball.x - p.x, dy = ball.y - p.y;
    const d = Math.hypot(dx, dy);
    const minD = BALL_R * 2;
    if (d >= minD || d === 0) continue;
    const nx = dx / d, ny = dy / d;
    ball.x = p.x + nx * minD;
    ball.y = p.y + ny * minD;
    const vnMe = ball.vx * nx + ball.vy * ny;
    const vnOt = (p.vx || 0) * nx + (p.vy || 0) * ny;
    if (vnMe - vnOt < 0) {
      const j = vnOt - vnMe;
      ball.vx += j * nx * 0.92;
      ball.vy += j * ny * 0.92;
      if (Math.hypot(ball.vx, ball.vy) > 25 && !ball.moving) ball.moving = true;
      sfx.knock();
      spawnParticles((ball.x + p.x) / 2, (ball.y + p.y) / 2, '#ffffff', 6, 120);
    }
  }
}

function hazardReset(title, particleColor) {
  spawnParticles(ball.x, ball.y, particleColor, 18, 200);
  showBanner(title, '+1 golpe de penalización');
  if (socket) socket.emit('penalty', {});
  myScores[holeIdx] = Math.min(99, myScores[holeIdx] + 1);
  ball.x = lastShotPos.x; ball.y = lastShotPos.y;
  ball.z = groundHAt(ball.x, ball.y);
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.moving = false;
  updateHud(); renderScoreboard(); sendPos(true);
  checkStrokeLimit();
}

function splash() {
  sfx.splash();
  hazardReset('💦 ¡Al agua!', '#4fc3f7');
}

function fell() {
  sfx.splash();
  hazardReset('🕳️ ¡Te caíste al vacío!', '#444444');
}

function sink() {
  ball.moving = false; ball.vx = 0; ball.vy = 0;
  ball.sinking = 0.45;
  mySunk = true;
  sfx.sink();
  spawnParticles(course.cup.x, course.cup.y, myColor, 22, 220);
  if (socket) socket.emit('sunk');

  const s = myScores[holeIdx], par = course.par;
  const diff = s - par;
  let msg;
  if (s === 1) msg = '⛳ ¡¡HOYO EN UNO!!';
  else if (diff <= -2) msg = '🦅 ¡Eagle!';
  else if (diff === -1) msg = '🐦 ¡Birdie!';
  else if (diff === 0) msg = '✅ Par';
  else if (diff === 1) msg = 'Bogey';
  else if (diff === 2) msg = 'Doble bogey';
  else msg = `+${diff} golpes`;
  showBanner(msg, 'Esperando a los demás…', 0);
  renderScoreboard();
}

function checkStrokeLimit() {
  if (mySunk || myScores[holeIdx] < MAX_STROKES) return;
  setTimeout(() => {
    if (mySunk || phase !== 'play') return;
    ball.moving = false; ball.vx = 0; ball.vy = 0;
    mySunk = true;
    showBanner('😅 Límite de golpes', 'Esperando a los demás…', 0);
    if (socket) socket.emit('sunk');
    renderScoreboard();
  }, 2200);
}

// ---------- FLUJO DE HOYOS ----------
function loadHole(idx, remainingMs) {
  holeIdx = idx;
  course = parseCourse(idx);
  buildCourse(course);
  ensureMyBall();
  ball.x = course.start.x; ball.y = course.start.y;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.moving = false; ball.sinking = 0;
  ball.z = groundHAt(ball.x, ball.y);
  course.cupGh = groundHAt(course.cup.x, course.cup.y);
  mySunk = false;
  lastShotPos = { x: ball.x, y: ball.y };
  holeDeadline = remainingMs ? performance.now() + remainingMs : null;
  phase = 'play';
  for (const p of players.values()) {
    p.sunk = false;
    p.x = p.tx = course.start.x; p.y = p.ty = course.start.y;
    p.z = p.tz = ball.z;
  }
  // cámara detrás de la bola mirando hacia el hoyo
  const dx = ball.x - course.cup.x, dy = ball.y - course.cup.y;
  camYaw = Math.atan2(U(dx), U(dy));
  camTarget.set(U(ball.x) - ox(), U(ball.z), U(ball.y) - oz());
  updateHud(); renderScoreboard();
  showBanner(`Hoyo ${idx + 1} · ${course.name}`, `Par ${course.par}`);
  sendPos(true);
}

function shoot(dx, dy, power) {
  initAudio();
  lastShotPos = { x: ball.x, y: ball.y };
  ball.vx = dx * power * MAX_SPEED;
  ball.vy = dy * power * MAX_SPEED;
  ball.moving = true;
  myScores[holeIdx] = Math.min(99, myScores[holeIdx] + 1);
  sfx.hit(power);
  spawnParticles(ball.x, ball.y, '#ffffff', 5, 60);
  if (socket) socket.emit('stroke', {});
  updateHud(); renderScoreboard();
  checkStrokeLimit();
}

// ---------- ENTRADA (raycast al plano del suelo) ----------
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
let orbiting = false, lastPointer = { x: 0, y: 0 };

function pickGround(e, out) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  ndc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  groundPlane.constant = -U(ball.z); // apunta en el plano a la altura de la bola
  return raycaster.ray.intersectPlane(groundPlane, out) !== null;
}

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

renderer.domElement.addEventListener('pointerdown', (e) => {
  initAudio();
  if (e.button === 2) {
    orbiting = true;
    lastPointer = { x: e.clientX, y: e.clientY };
    e.preventDefault();
    return;
  }
  if (ball.moving || ball.sinking > 0 || mySunk || phase !== 'play') return;
  if (pickGround(e, aimPoint)) {
    aiming = true;
    renderer.domElement.setPointerCapture(e.pointerId);
  }
  e.preventDefault();
});

renderer.domElement.addEventListener('pointermove', (e) => {
  if (orbiting) {
    camYaw -= (e.clientX - lastPointer.x) * 0.0055;
    camPitch = Math.max(0.35, Math.min(1.35, camPitch + (e.clientY - lastPointer.y) * 0.004));
    lastPointer = { x: e.clientX, y: e.clientY };
    return;
  }
  if (aiming) pickGround(e, aimPoint);
  e.preventDefault();
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button === 2) { orbiting = false; return; }
  if (!aiming) return;
  aiming = false;
  if (ball.moving || mySunk || phase !== 'play') return;
  if (!pickGround(e, aimPoint)) return;
  // tirachinas: del punto arrastrado hacia la bola
  const bw = new THREE.Vector3(U(ball.x) - ox(), 0, U(ball.y) - oz());
  const dxw = bw.x - aimPoint.x, dzw = bw.z - aimPoint.z;
  const distPx = Math.hypot(dxw, dzw) * TILE;
  if (distPx < 12) return;
  const power = Math.min(distPx, MAX_DRAG) / MAX_DRAG;
  shoot(dxw * TILE / distPx, dzw * TILE / distPx, power);
  e.preventDefault();
});

renderer.domElement.addEventListener('wheel', (e) => {
  camDist = Math.max(4, Math.min(20, camDist + e.deltaY * 0.01));
  e.preventDefault();
}, { passive: false });

// ---------- RED (mismo protocolo que el 2D) ----------
function applySnapshot(res) {
  hostId = res.host;
  settings = res.settings;
  for (const p of players.values()) removePlayerMeshes(p);
  players.clear();
  for (const p of res.players) {
    if (p.id !== myId) addRemotePlayer(p);
  }
  if (res.you) myScores = res.you.scores.slice();
  else myScores = new Array(holesNow().length).fill(0);
}

function addRemotePlayer(p) {
  const entry = { ...p, tx: p.x, ty: p.y, vx: 0, vy: 0, emote: null, emoteT: 0 };
  entry.mesh = new THREE.Mesh(G.ball, ballMaterial(p.color));
  entry.mesh.castShadow = true;
  entry.label = textSprite(p.name);
  entry.label.position.y = 0.75;
  entry.mesh.add(entry.label);
  dynamicGroup.add(entry.mesh);
  players.set(p.id, entry);
  return entry;
}

function removePlayerMeshes(p) {
  if (p.mesh) dynamicGroup.remove(p.mesh);
}

function connect(name, room) {
  socket = io();
  let started = false;
  socket.on('connect', () => {
    socket.emit('join', { name, room, scores: myScores }, (res) => {
      if (res && res.error) { $('lobbyError').textContent = res.error; return; }
      myId = res.id; myColor = res.color; roomCode = res.room;
      applySnapshot(res);
      lobby.classList.add('hidden');
      roomInfo.textContent = `🔗 Sala: ${roomCode}`;
      if (res.state === 'playing') {
        started = true;
        enterGame();
        loadHole(res.holeIdx, res.remainingMs);
      } else if (!started) {
        started = true;
        showWaitRoom();
      } else {
        addChat(null, 'Reconectado ✔', myColor);
        renderScoreboard();
      }
    });
  });

  socket.on('playerJoined', (p) => {
    addRemotePlayer(p);
    addChat(null, `${p.name} se ha unido 👋`, p.color);
    renderWaitRoom(); renderScoreboard();
  });
  socket.on('playerLeft', ({ id }) => {
    const p = players.get(id);
    if (p) { addChat(null, `${p.name} se ha ido`, p.color); removePlayerMeshes(p); }
    players.delete(id);
    renderWaitRoom(); renderScoreboard(); updateFinalButtons();
  });
  socket.on('hostChange', ({ host }) => {
    hostId = host;
    if (host === myId) addChat(null, '👑 Ahora eres el anfitrión', myColor);
    renderWaitRoom(); updateFinalButtons();
  });
  socket.on('settings', (s) => {
    settings = s;
    myScores = new Array(holesNow().length).fill(0);
    renderWaitRoom();
  });

  socket.on('holeStart', (d) => {
    finalScreen.classList.add('hidden');
    waitRoom.classList.add('hidden');
    enterGame();
    loadHole(d.hole, d.remainingMs);
  });

  socket.on('holeEnd', (d) => {
    phase = 'intermission';
    holeDeadline = null;
    for (const res of d.results) {
      if (res.id === myId) {
        if (!mySunk) {
          myScores[d.hole] = res.strokes;
          showBanner('⏱ ¡Tiempo!', `+${res.strokes} golpes este hoyo`);
          mySunk = true;
        }
      } else {
        const p = players.get(res.id);
        if (p) p.scores[d.hole] = res.strokes;
      }
    }
    updateHud(); renderScoreboard();
  });

  socket.on('gameOver', (d) => {
    phase = 'over';
    holeDeadline = null;
    showFinal(d.ranking);
  });

  socket.on('backToLobby', (snap) => {
    finalScreen.classList.add('hidden');
    game.classList.add('hidden');
    hostId = snap.host;
    settings = snap.settings;
    myScores = new Array(holesNow().length).fill(0);
    for (const p of players.values()) p.scores = new Array(holesNow().length).fill(0);
    phase = 'wait';
    showWaitRoom();
  });

  socket.on('pos', (d) => {
    const p = players.get(d.id);
    if (!p) return;
    const now = performance.now();
    const dtn = Math.max(0.02, Math.min(0.3, (now - (p.lastPosT || now - 50)) / 1000));
    p.vx = (d.x - p.tx) / dtn;
    p.vy = (d.y - p.ty) / dtn;
    const v = Math.hypot(p.vx, p.vy);
    if (v > 1200) { p.vx *= 1200 / v; p.vy *= 1200 / v; }
    p.tx = d.x; p.ty = d.y; p.tz = d.z || 0; p.moving = d.moving; p.lastPosT = now;
  });
  socket.on('stroke', (d) => {
    if (d.id === myId) return;
    const p = players.get(d.id);
    if (!p) return;
    p.scores[d.hole] = d.strokes;
    renderScoreboard();
  });
  socket.on('sunkP', (d) => {
    const p = players.get(d.id);
    if (d.id === myId || !p) { renderScoreboard(); return; }
    p.scores[d.hole] = d.strokes;
    p.sunk = true;
    if (course) spawnParticles(course.cup.x, course.cup.y, p.color, 14, 180);
    addChat(null, `${p.name} embocó el hoyo ${d.hole + 1} en ${d.strokes}`, p.color);
    renderScoreboard();
  });
  socket.on('chat', (m) => addChat(m.name, m.text, m.color));
  socket.on('emote', (d) => {
    sfx.emote();
    if (d.id === myId) {
      // mi propio emote, sobre mi bola
      ensureMyBall();
      if (myEmoteSprite) myBallMesh.remove(myEmoteSprite);
      myEmoteSprite = textSprite(d.emote, { size: 44, noBg: true });
      myEmoteSprite.position.y = 1.15;
      myBallMesh.add(myEmoteSprite);
      myEmoteT = 1.6;
      addChat(myName, d.emote, myColor);
      return;
    }
    const p = players.get(d.id);
    if (!p) return;
    if (p.emoteSprite) p.mesh.remove(p.emoteSprite);
    p.emoteSprite = textSprite(d.emote, { size: 44, noBg: true });
    p.emoteSprite.position.y = 1.15;
    p.mesh.add(p.emoteSprite);
    p.emoteT = 1.6;
    addChat(p.name, d.emote, p.color);
  });
}

function sendPos(force) {
  if (!socket || !myId) return;
  const now = performance.now();
  if (!force && now - lastPosSent < 50) return;
  lastPosSent = now;
  socket.emit('pos', { x: Math.round(ball.x), y: Math.round(ball.y), z: Math.round(ball.z), m: ball.moving ? 1 : 0 });
}

// ---------- SALA DE ESPERA ----------
function showWaitRoom() {
  waitRoom.classList.remove('hidden');
  $('wrCode').textContent = roomCode;
  renderWaitRoom();
}

function renderWaitRoom() {
  if (waitRoom.classList.contains('hidden')) return;
  const iAmHost = hostId === myId;
  const list = [{ id: myId, name: myName, color: myColor }, ...players.values()];
  $('wrPlayers').innerHTML = list.map((p) => `
    <span class="wr-player">
      <span class="dot" style="background:${p.color}"></span>
      ${esc(p.name)}${p.id === myId ? ' (tú)' : ''}
      ${p.id === hostId ? '<span class="crown">👑</span>' : ''}
    </span>`).join('');

  const sel = $('setCourse');
  sel.innerHTML = Object.entries(SETS).map(([id, s]) =>
    `<option value="${id}">${s.emoji} ${s.name} — ${s.holes.length} hoyos</option>`).join('');
  sel.value = settings.course;
  $('setTime').value = String(settings.timeLimit);
  $('setColl').checked = settings.collisions;

  document.querySelector('.settings').classList.toggle('locked', !iAmHost);
  $('startBtn').style.display = iAmHost ? '' : 'none';
  const hostName = iAmHost ? null : (players.get(hostId) || {}).name;
  $('wrHint').textContent = iAmHost
    ? 'Eres el anfitrión: elige mapa y tiempo, y dale a empezar cuando estéis todos.'
    : `Esperando a que ${hostName || 'el anfitrión'} 👑 empiece la partida…`;
}

function emitSettings() {
  if (hostId !== myId || !socket) return;
  socket.emit('settings', {
    course: $('setCourse').value,
    timeLimit: parseInt($('setTime').value, 10),
    collisions: $('setColl').checked,
  });
}
$('setCourse').addEventListener('change', emitSettings);
$('setTime').addEventListener('change', emitSettings);
$('setColl').addEventListener('change', emitSettings);
$('startBtn').addEventListener('click', () => { if (socket) socket.emit('startGame'); });
$('wrCopy').addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}?room=${roomCode}`;
  navigator.clipboard.writeText(url).then(() => {
    $('wrCopy').textContent = '✅ ¡Enlace copiado!';
    setTimeout(() => { $('wrCopy').textContent = '🔗 Copiar enlace de invitación'; }, 1500);
  });
});

// ---------- UI ----------
function enterGame() {
  game.classList.remove('hidden');
  waitRoom.classList.add('hidden');
  resize();
}

function updateHud() {
  if (!course) return;
  holeInfo.textContent = `Hoyo ${holeIdx + 1}/${holesNow().length} · Par ${course.par} · ${course.name}`;
  const total = myScores.reduce((a, b) => a + b, 0);
  const parPlayed = holesNow().slice(0, holeIdx).reduce((a, h) => a + h.par, 0);
  const prev = myScores.slice(0, holeIdx).reduce((a, b) => a + b, 0);
  const diff = prev - parPlayed;
  const vsPar = holeIdx > 0 ? ` (${diff > 0 ? '+' : ''}${diff} vs par)` : '';
  strokeInfo.textContent = `Golpes: ${myScores[holeIdx] || 0} | Total: ${total}${vsPar}`;
}

let lastTickSec = -1;
function updateTimer() {
  if (phase !== 'play' || !holeDeadline) {
    timerInfo.textContent = phase === 'play' ? '⏱ ∞' : '⏱ —';
    timerInfo.classList.remove('urgent');
    return;
  }
  const rem = Math.max(0, holeDeadline - performance.now());
  const sec = Math.ceil(rem / 1000);
  timerInfo.textContent = `⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  timerInfo.classList.toggle('urgent', sec <= 10);
  if (sec <= 5 && sec !== lastTickSec && sec > 0 && !mySunk) sfx.tick();
  lastTickSec = sec;
}

function showBanner(title, sub, ms = 1900) {
  holeBanner.innerHTML = `${title}<small>${sub || ''}</small>`;
  holeBanner.classList.remove('hidden');
  clearTimeout(bannerTimer);
  if (ms) bannerTimer = setTimeout(() => holeBanner.classList.add('hidden'), ms);
}

function allPlayersList() {
  const list = [{ id: myId, name: myName + ' (tú)', color: myColor, scores: myScores, sunk: mySunk, me: true }];
  for (const p of players.values()) list.push(p);
  return list;
}

function renderScoreboard() {
  const list = allPlayersList().map((p) => ({
    ...p,
    total: (p.scores || []).reduce((a, b) => a + b, 0),
    now: (p.scores || [])[holeIdx] || 0,
  }));
  list.sort((a, b) => (a.total - b.total));
  scoreList.innerHTML = list.map((p) => `
    <div class="score-row${p.me ? ' me' : ''}">
      <span class="dot" style="background:${p.color}"></span>
      <span class="sname">${esc(p.name)}</span>
      <span class="shole">${p.sunk ? '✅' : p.now + ' golpes'}</span>
      <span class="stotal">${p.total}</span>
    </div>`).join('');
}

function showFinal(ranking) {
  finalScreen.classList.remove('hidden');
  const medal = ['🥇', '🥈', '🥉'];
  $('finalRanking').innerHTML = ranking.map((p, i) => `
    <div class="final-row">
      <span class="pos">${medal[i] || (i + 1) + 'º'}</span>
      <span class="dot" style="background:${p.color}"></span>
      <span class="fname">${esc(p.name)}${p.id === myId ? ' (tú)' : ''}</span>
      <span class="ftotal">${p.total} golpes</span>
    </div>`).join('');
  updateFinalButtons();
}

function updateFinalButtons() {
  if (finalScreen.classList.contains('hidden')) return;
  const iAmHost = hostId === myId;
  $('againBtn').style.display = iAmHost ? '' : 'none';
  $('finalHint').textContent = iAmHost ? '' : 'El anfitrión 👑 puede volver a la sala para otra partida.';
}
$('againBtn').addEventListener('click', () => { if (socket) socket.emit('playAgain'); });

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function addChat(name, text, color) {
  const div = document.createElement('div');
  if (name) div.innerHTML = `<b style="color:${color}">${esc(name)}:</b> ${esc(text)}`;
  else { div.className = 'sys'; div.innerHTML = `<span style="color:${color}">●</span> ${esc(text)}`; }
  chatLog.appendChild(div);
  while (chatLog.children.length > 80) chatLog.removeChild(chatLog.firstChild);
  chatLog.scrollTop = chatLog.scrollHeight;
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = chatInput.value.trim();
  if (txt && socket) socket.emit('chat', txt);
  chatInput.value = '';
});

document.querySelectorAll('.emote').forEach((b) => {
  b.addEventListener('click', () => { if (socket) socket.emit('emote', b.textContent); });
});

roomInfo.addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}?room=${roomCode}`;
  navigator.clipboard.writeText(url).then(() => {
    roomInfo.textContent = '✅ ¡Enlace copiado!';
    setTimeout(() => { roomInfo.textContent = `🔗 Sala: ${roomCode}`; }, 1500);
  });
});

// ---------- TAMAÑO ----------
function resize() {
  const w = sceneDiv.clientWidth || 800, h = sceneDiv.clientHeight || 500;
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(sceneDiv);
window.addEventListener('resize', resize);

// ---------- BUCLE PRINCIPAL ----------
const rollAxis = new THREE.Vector3();
let lastT = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, (now - lastT) / 1000);
  lastT = now;
  if (!course || game.classList.contains('hidden')) return;
  const time = now / 1000;

  step(dt);
  if (ball.moving) sendPos(false);
  updateTimer();
  updateParticles(dt);
  drawMinimap();

  // agua y bandera animadas
  TEX.water.offset.x = time * 0.06;
  TEX.water.offset.y = Math.sin(time * 0.7) * 0.05;
  for (const wm of waterMeshes) {
    wm.position.y = -0.07 + Math.sin(time * 2 + wm.userData.phase) * 0.012;
    wm.material.opacity = 0.75 + Math.sin(time * 2.4 + wm.userData.phase) * 0.1;
  }
  if (flagMesh) flagMesh.rotation.y = Math.sin(time * 3) * 0.35;
  for (const ent of bumperMeshes) {
    if (ent.flashT > 0) {
      ent.flashT -= dt;
      ent.mesh.material.emissive.setHex(ent.flashT > 0 ? 0x7a5500 : 0x000000);
    }
  }
  for (const pad of padMeshes) {
    pad.scale.y = 1 + Math.sin(time * 5) * 0.25;
    pad.material.emissive.setHSL(0.07, 0.9, 0.12 + (Math.sin(time * 5) * 0.5 + 0.5) * 0.12);
  }

  // mi bola
  if (myBallMesh) {
    if (ball.sinking > 0) {
      const k = Math.max(0, ball.sinking / 0.45);
      myBallMesh.position.set(U(course.cup.x), U(course.cupGh) + U(BALL_R) * k - (1 - k) * 0.2, U(course.cup.y));
      myBallMesh.scale.setScalar(Math.max(0.01, k));
      myBallMesh.visible = true;
    } else if (mySunk) {
      myBallMesh.visible = false;
    } else {
      myBallMesh.visible = true;
      myBallMesh.scale.setScalar(1);
      myBallMesh.position.set(U(ball.x), U(ball.z + BALL_R), U(ball.y));
      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp > 1 && ball.vz === 0) {
        rollAxis.set(ball.vy, 0, -ball.vx).normalize();
        myBallMesh.rotateOnWorldAxis(rollAxis, -(U(sp) * dt) / U(BALL_R));
      }
      // estela cuando va por el aire
      if (Math.abs(ball.vz) > 60) spawnParticles(ball.x, ball.y, '#ffffff', 1, 25, ball.z);
    }
    if (myEmoteT > 0) {
      myEmoteT -= dt;
      if (myEmoteT <= 0 && myEmoteSprite) { myBallMesh.remove(myEmoteSprite); myEmoteSprite = null; }
    }
  }

  // bolas remotas
  for (const p of players.values()) {
    p.x += (p.tx - p.x) * Math.min(1, dt * 14);
    p.y += (p.ty - p.y) * Math.min(1, dt * 14);
    p.z = (p.z || 0) + ((p.tz || 0) - (p.z || 0)) * Math.min(1, dt * 14);
    if (p.emoteT > 0) {
      p.emoteT -= dt;
      if (p.emoteT <= 0 && p.emoteSprite) { p.mesh.remove(p.emoteSprite); p.emoteSprite = null; }
    }
    p.mesh.visible = !p.sunk;
    p.mesh.position.set(U(p.x), U(p.z + BALL_R), U(p.y));
  }

  // flecha de apuntado
  if (aiming && !ball.moving && !mySunk && phase === 'play') {
    const bx = U(ball.x) - ox(), bz = U(ball.y) - oz();
    const dx = bx - aimPoint.x, dz = bz - aimPoint.z;
    const distPx = Math.hypot(dx, dz) * TILE;
    if (distPx > 12) {
      const power = Math.min(distPx, MAX_DRAG) / MAX_DRAG;
      const len = 0.8 + power * 2.6;
      aimArrow.position.set(U(ball.x), U(ball.z) + 0.12, U(ball.y));
      aimArrow.setDirection(new THREE.Vector3(dx, 0, dz).normalize());
      aimArrow.setLength(len, 0.34, 0.2);
      const col = power > 0.8 ? 0xff5252 : power > 0.45 ? 0xffd740 : 0x69f0ae;
      aimArrow.setColor(col);
      aimArrow.visible = true;
      aimRing.position.set(U(ball.x), U(ball.z) + 0.02, U(ball.y));
      aimRing.scale.setScalar(1 + power * 1.6);
      aimRing.material.color.setHex(col);
      aimRing.visible = true;
    } else {
      aimArrow.visible = false;
      aimRing.visible = false;
    }
  } else {
    aimArrow.visible = false;
    aimRing.visible = false;
  }

  // cámara sigue la bola (también en altura)
  const fx = mySunk && course ? U(course.cup.x) : U(ball.x);
  const fz = mySunk && course ? U(course.cup.y) : U(ball.y);
  const fy = mySunk && course ? U(course.cupGh) : U(ball.z);
  camTarget.lerp(new THREE.Vector3(fx - ox(), fy, fz - oz()), Math.min(1, dt * 5));
  camera.position.set(
    camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
    camTarget.y + Math.sin(camPitch) * camDist,
    camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
  );
  camera.lookAt(camTarget.x, camTarget.y + 0.3, camTarget.z);

  renderer.render(scene, camera);
}

// ---------- ARRANQUE ----------
$('playBtn').addEventListener('click', () => {
  initAudio();
  myName = $('nameInput').value.trim() || 'Jugador' + Math.floor(Math.random() * 99);
  const room = $('roomInput').value.trim();
  $('lobbyError').textContent = '';
  connect(myName, room);
});
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('playBtn').click(); });
$('roomInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('playBtn').click(); });

const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('roomInput').value = urlRoom.toUpperCase();
$('nameInput').focus();

resize();
requestAnimationFrame(frame);
