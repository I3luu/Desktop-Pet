/* global CONFIG, SPRITE */
// Pip's brain and drawing code. Runs in a transparent window covering the screen.

const api = window.petApi || {
  // Fallback so index.html can be opened in a normal browser for quick tests.
  loadState: async () => null,
  getScreen: async () => null,
  saveState: () => {},
  setClickThrough: () => {},
  onCommand: () => {},
  onLedges: () => {},
};

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const MS_TO_EMPTY = CONFIG.HOURS_TO_EMPTY * 3600 * 1000;
const APPLE_COLORS = { r: '#e5484d', g: '#3f8f4f', w: '#ffd1d1' };
const STAGES = CONFIG.LIFE_STAGES;
const ADULT = STAGES.length - 1;
const KID = ADULT - 1;

// Size depends on life stage; see applyForm().
let S = STAGES[0].scale;
let PET_W = SPRITE.WIDTH * S;
let PET_H = SPRITE.HEIGHT * S;

// Off-screen canvas Pip is drawn into at 1 pixel per sprite pixel, with room
// around the 16 x 13 body for wings, tails and head pieces.
const XOFF = 5;   // spare columns on each side
const ROW0 = 3;   // spare rows on top
const spriteCanvas = document.createElement('canvas');
spriteCanvas.width = SPRITE.WIDTH + XOFF * 2;
spriteCanvas.height = SPRITE.HEIGHT + ROW0 + 1;

// Where the taskbar is, in window coordinates. Filled in by setupScreen().
const screenInfo = { taskbarTop: 0, taskbarHeight: 0 };

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener('resize', () => { resize(); setupScreen(); });
resize();

// Work out where the top of the taskbar is inside this window. Measured from
// the window's real position, so Pip sits flush on the taskbar whether or not
// the window managed to cover it.
async function setupScreen() {
  const info = await api.getScreen();
  if (info) {
    const workBottom = info.workArea.y + info.workArea.height;
    const screenBottom = info.bounds.y + info.bounds.height;
    screenInfo.taskbarHeight = Math.max(0, screenBottom - workBottom);
    screenInfo.taskbarTop = clamp(workBottom - info.window.y, 0, canvas.height);
  } else {
    // Plain browser: pretend there's a 48px taskbar.
    screenInfo.taskbarHeight = 48;
    screenInfo.taskbarTop = canvas.height - 48;
  }
}

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- State -----------------------------------------------------------------
// Each pet is one of these. The code below works on "the current pet" (the
// `pet` variable); withPet() switches which pet that is.
function makePet(name) {
  return {
  name,
  surface: null,        // the window top it's standing on, if any
  greetCooldown: rand(5, 20),
  x: rand(100, Math.max(100, canvas.width - 200)), // left edge
  y: 0,                 // height above the ground (or water)
  vx: 0, vy: 0,         // used while hopping, falling, flying, being thrown
  dir: 1,               // 1 = facing right, -1 = facing left
  fullness: 100,
  mode: 'egg',
  modeTimer: 2,
  animTime: 0,
  blinkTimer: 3,
  blinking: 0,
  startled: 0,
  squash: 0,            // >0 squashed flat, <0 stretched tall
  refuseTimer: 0,
  zTimer: 0,
  hovered: false,
  wobble: 0,            // egg wobble timer
  flyTarget: null,      // where a flyer is heading
  landing: false,
  bornAt: Date.now(),
  stage: 0,             // index into CONFIG.LIFE_STAGES
  line: null,           // 'land' | 'sky' | 'sea', chosen when Pip becomes a kid
  form: 'baby',         // key in CONFIG.FORMS
  careWell: 0,          // hours spent well fed since hatching
  careTotal: 0,         // hours since hatching
  tosses: 0,            // times thrown as a baby (leads to the sky line)
  snacks: 0,            // times fed while not hungry as a baby (leads to the sea line)
  };
}

const mouse = { x: -999, y: -999, down: false, downX: 0, downY: 0, grabDX: 0, grabDY: 0, vx: 0, vy: 0, t: 0 };
let pet = makePet(CONFIG.PET_NAMES[0]);
let particles = [];

// All pets on screen. Each record keeps the pet plus its own particles and size.
const pets = [];
let selected = null;   // the pet the tray menu and test buttons act on
let grabbed = null;    // the pet being dragged

function withPet(rec, fn) {
  const prev = { pet, particles, S, PET_W, PET_H };
  pet = rec.pet; particles = rec.particles; S = rec.S; PET_W = rec.W; PET_H = rec.H;
  try {
    return fn();
  } finally {
    rec.S = S; rec.W = PET_W; rec.H = PET_H;
    ({ pet, particles, S, PET_W, PET_H } = prev);
  }
}

function selectedRec() {
  return pets.includes(selected) ? selected : pets[0];
}

function addPet(saved) {
  if (pets.length >= CONFIG.MAX_PETS) return null;
  const used = new Set(pets.map((r) => r.pet.name));
  const name = (saved && saved.name) || CONFIG.PET_NAMES.find((n) => !used.has(n)) || `Pet ${pets.length + 1}`;
  const rec = { pet: makePet(name), particles: [], S, W: PET_W, H: PET_H };
  pets.push(rec);
  withPet(rec, () => (saved ? loadPet(saved) : newLife()));
  selected = rec;
  return rec;
}

function removePet(rec) {
  if (pets.length <= 1 || !rec) return;
  pets.splice(pets.indexOf(rec), 1);
  if (selected === rec) selected = pets[0];
  if (grabbed === rec) grabbed = null;
  save();
}

// Window tops pets can stand on, sent a few times a second by the app.
let ledges = [];
api.onLedges((list) => { ledges = Array.isArray(list) ? list : []; });

const isHungry = () => pet.fullness < CONFIG.HUNGRY_BELOW;
const isEgg = () => pet.stage === 0;
const form = () => CONFIG.FORMS[pet.form] || CONFIG.FORMS.baby;
const plan = () => (isEgg() ? 'egg' : form().plan);
const ageHours = () => (Date.now() - pet.bornAt) / 3600000;
const careScore = () => (pet.careTotal > 0 ? pet.careWell / pet.careTotal : 1);
const canFlyFreely = () => plan() === 'flyer' && pet.stage === ADULT;
// Hand-drawn art for this form (from art.js), if it has its own body shape.
const artFor = () => (!isEgg() && typeof ART !== 'undefined' && ART[pet.form]) || null;

// The ground line for this body plan. Swimmers sit half under the
// "water" line at the top of the taskbar.
function groundY() {
  if (plan() === 'swimmer') {
    const art = artFor();
    if (art) return screenInfo.taskbarTop + (art.frames.idle.length - art.waterline) * S;
    return screenInfo.taskbarTop + Math.round(PET_H * 0.3);
  }
  return screenInfo.taskbarTop - 2;
}
const petBottom = () => groundY() - pet.y;
const petCenterX = () => pet.x + PET_W / 2;

// ---- Behaviour -------------------------------------------------------------
function setMode(mode) {
  // An egg can only sit there, wobble, be carried, or hatch.
  if (isEgg() && !['egg', 'held', 'fall', 'grow'].includes(mode)) mode = 'egg';
  if ((mode === 'fly' || mode === 'roost') && !canFlyFreely()) mode = mode === 'roost' ? 'sit' : 'idle';
  // Roosting starts with a flight up to the top of the screen (see updateFlying).
  const goRoost = mode === 'roost';
  if (goRoost) mode = 'fly';
  pet.mode = mode;
  pet.animTime = 0;
  if (['hop', 'fly', 'held', 'fall'].includes(mode)) pet.surface = null;
  switch (mode) {
    case 'egg': pet.modeTimer = rand(2, 5); break;
    case 'idle': pet.modeTimer = rand(...CONFIG.IDLE_TIME); break;
    case 'walk':
      pet.modeTimer = rand(...CONFIG.WALK_TIME) * (plan() === 'swimmer' ? 1.5 : 1);
      pet.dir = Math.random() < 0.5 ? -1 : 1;
      break;
    case 'sit': pet.modeTimer = rand(...CONFIG.SIT_TIME); break;
    case 'sleep': pet.modeTimer = rand(...CONFIG.SLEEP_TIME); pet.zTimer = 0.5; break;
    case 'look': pet.modeTimer = CONFIG.LOOK_TIME; break;
    case 'yawn': pet.modeTimer = CONFIG.YAWN_TIME; break;
    case 'eat': pet.modeTimer = CONFIG.EAT_TIME; break;
    case 'dizzy': pet.modeTimer = 2; break;
    case 'fly':
      pet.modeTimer = rand(...CONFIG.FLY_TIME);
      pet.flyTarget = null;
      pet.landing = false;
      pet.goRoost = goRoost;
      pet.landWin = undefined;
      if (pet.y < 1) { pet.vy = 0; pet.squash = -0.3; puff(3); }
      break;
    case 'hop':
      if (plan() === 'swimmer') {
        // A leap out of the water.
        pet.vy = CONFIG.HOP_SPEED * rand(0.9, 1.15);
        pet.vx = pet.dir * rand(90, 150);
        splash(6);
      } else {
        pet.vy = CONFIG.HOP_SPEED * rand(0.7, 1) * (plan() === 'flyer' ? 1.2 : 1);
        pet.vx = Math.random() < 0.5 ? 0 : pet.dir * rand(40, 90);
        puff(4);
      }
      pet.squash = -0.35;
      break;
    case 'grow': pet.modeTimer = 2.4; break;
    case 'held': pet.modeTimer = Infinity; break;
    case 'fall': pet.modeTimer = Infinity; break;
  }
}

function moodWeights() {
  const h = isHungry();
  if (canFlyFreely()) return h ? CONFIG.HUNGRY_FLY_MOOD_WEIGHTS : CONFIG.FLY_MOOD_WEIGHTS;
  if (plan() === 'swimmer') return h ? CONFIG.HUNGRY_SWIM_MOOD_WEIGHTS : CONFIG.SWIM_MOOD_WEIGHTS;
  return h ? CONFIG.HUNGRY_MOOD_WEIGHTS : CONFIG.MOOD_WEIGHTS;
}

function pickNextMode() {
  if (plan() === 'walker' && !isHungry() && Math.random() < CONFIG.CLIMB_CHANCE && tryClimb()) return;
  const weights = moodWeights();
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [mode, w] of Object.entries(weights)) {
    if ((r -= w) < 0) return setMode(mode);
  }
  setMode('idle');
}

function onModeFinished() {
  if (pet.mode === 'egg') {
    // Wobble now and then, more often as hatching gets close.
    if (Math.random() < 0.4 + hatchProgress() * 0.5) pet.wobble = 0.7;
    return setMode('egg');
  }
  if (pet.mode === 'fly') { if (!pet.goRoost) pet.landing = true; pet.modeTimer = Infinity; return; } // land, see updateFlying
  if (pet.mode === 'roost') { pet.startled = 0.3; return setMode('fly'); } // wake up and fly off
  if (pet.mode === 'sit' && Math.random() < CONFIG.NAP_CHANCE) return setMode('sleep');
  if (pet.mode === 'sleep') return setMode('yawn');
  if (pet.mode === 'grow') {
    if (canFlyFreely()) return setMode('fly');
    setMode('hop'); pet.vx = 0; return;
  }
  if (pet.mode === 'eat' || pet.mode === 'dizzy') return setMode('idle');
  if (pet.hovered) return setMode('idle'); // hang around while you're pointing at it
  pickNextMode();
}

// ---- Walking on windows ------------------------------------------------------
// Jump up onto a nearby window top.
function tryClimb() {
  const bottom = petBottom();
  const cx = petCenterX();
  const options = ledges.filter((l) => {
    const dh = bottom - l.y;
    const nx = clamp(cx, l.x1 + 20, l.x2 - 20);
    return dh > 30 && dh < CONFIG.CLIMB_HEIGHT && l.x2 - l.x1 > 60 && Math.abs(nx - cx) < 260
      && (!pet.surface || l.win !== pet.surface.win);
  });
  if (!options.length) return false;
  const L = options[Math.floor(Math.random() * options.length)];
  const targetX = clamp(cx, L.x1 + 20, L.x2 - 20);
  const g = CONFIG.GRAVITY;
  const extra = 40; // jump a little higher than the ledge
  const vy = Math.sqrt(2 * g * (bottom - L.y + extra));
  const T = vy / g + Math.sqrt((2 * extra) / g);
  setMode('hop');
  pet.vy = vy;
  pet.vx = (targetX - cx) / T;
  if (Math.abs(pet.vx) > 1) pet.dir = Math.sign(pet.vx);
  return true;
}

// Keep a pet standing on its window: follow the window when it moves, and
// fall when the window closes, minimises or gets covered under the pet.
function updateSurface() {
  if (!pet.surface) return;
  if (plan() === 'swimmer') { pet.surface = null; return; }
  const mine = ledges.filter((l) => l.win === pet.surface.win);
  if (!mine.length) return dropOff();
  pet.x += mine[0].wx - pet.surface.wx; // ride along with the window
  pet.surface.wx = mine[0].wx;
  pet.y = Math.max(0, groundY() - mine[0].y);
  const cx = petCenterX();
  const seg = mine.find((l) => cx >= l.x1 && cx <= l.x2);
  if (!seg) return dropOff();
  pet.surface.seg = seg;
}

function dropOff() {
  pet.surface = null;
  pet.fallFrom = pet.y;
  pet.vx = pet.mode === 'walk' ? pet.dir * 40 : 0;
  pet.vy = 0;
  if (canFlyFreely()) setMode('fly');
  else setMode('fall');
}

function standOn(L) {
  pet.y = Math.max(0, groundY() - L.y);
  pet.surface = { win: L.win, wx: L.wx, seg: L };
}

// ---- Life cycle and evolution ------------------------------------------------
function hatchProgress() {
  return clamp(ageHours() / STAGES[1].at, 0, 1);
}

function applyForm() {
  const cx = pet.x + PET_W / 2;
  S = (!isEgg() && form().scale) || STAGES[pet.stage].scale;
  const [w, h] = frameDims();
  PET_W = w * S;
  PET_H = h * S;
  pet.x = clamp(cx - PET_W / 2, 0, Math.max(0, canvas.width - PET_W)); // stay centred
}

// Hand-drawn forms change size between frames (a gliding Zephyr is wider than a
// perched one). Keep the centre in place when that happens.
function frameDims() {
  if (!artFor()) return [SPRITE.WIDTH, SPRITE.HEIGHT];
  const rows = artFrame().rows;
  return [rows[0].length, rows.length];
}

function syncDims() {
  const [w, h] = frameDims();
  if (w * S !== PET_W) pet.x += (PET_W - w * S) / 2;
  PET_W = w * S;
  PET_H = h * S;
}

// Which frame of a hand-drawn form to show right now.
function artFrame() {
  const F = artFor().frames;
  const now = performance.now() / 1000;
  const pick = (key) => ({ key, rows: F[key] || F.idle });
  const blink = pet.blinking > 0 && F.sleep;
  if (plan() === 'swimmer') {
    if (pet.mode === 'sleep') return pick('sleep');
    if (pet.mode === 'held') return pick('idle');
    const rate = pet.mode === 'walk' ? (isHungry() ? 2 : 4) : 1.2; // paddle faster when swimming
    if (Math.floor(now * rate) % 2) return pick('swimB');
    return pick(blink ? 'sleep' : 'idle');
  }
  if (pet.mode === 'roost') return pick('hang');
  if (pet.mode === 'sleep') return pick('sleep');
  const inAir = pet.mode === 'fly' || pet.mode === 'held' || pet.mode === 'hop' || pet.mode === 'fall' || pet.y > 0.5;
  if (inAir && F.flapUp) {
    if (pet.mode === 'fly' && pet.gliding && F.glide) return pick('glide');
    const rate = pet.mode === 'fly' ? (isHungry() ? 5 : 8) : 12;
    return pick(Math.floor(now * rate) % 2 ? 'flapDown' : 'flapUp');
  }
  return pick(blink ? 'sleep' : 'idle');
}

function stageForAge(hours) {
  let st = 0;
  STAGES.forEach((g, i) => { if (hours >= g.at) st = i; });
  return st;
}

// How the baby was played with decides the line.
function chooseLine() {
  const sky = pet.tosses / CONFIG.KID_SKY_TOSSES;
  const sea = pet.snacks / CONFIG.KID_SEA_SNACKS;
  if (sky >= 1 && sky >= sea) return 'sky';
  if (sea >= 1) return 'sea';
  return 'land';
}

// Care decides which adult the line grows into.
function chooseAdult() {
  const care = careScore();
  const adults = CONFIG.LINES[pet.line || 'land'].adults;
  return (adults.find(([, min]) => care >= min) || adults[adults.length - 1])[0];
}

function formForStage() {
  if (pet.stage <= 1) return 'baby';
  if (!pet.line) pet.line = chooseLine();
  if (pet.stage === KID) return CONFIG.LINES[pet.line].kid;
  return chooseAdult();
}

function growUp(forcedForm) {
  const wasEgg = isEgg();
  pet.stage += 1;
  pet.form = forcedForm || formForStage();
  if (wasEgg) pet.fullness = 70;
  applyForm();
  if (!pet.surface || plan() === 'swimmer') { pet.y = 0; pet.surface = null; }
  pet.vx = 0; pet.vy = 0;
  setMode('grow');
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    particles.push({ kind: 'sparkle', x: petCenterX() + Math.cos(a) * 20, y: petBottom() - PET_H / 2 + Math.sin(a) * 20,
      vx: Math.cos(a) * rand(60, 110), vy: Math.sin(a) * rand(60, 110), life: rand(0.8, 1.3) });
  }
  if (wasEgg) {
    for (let i = 0; i < 8; i++) {
      particles.push({ kind: 'shell', x: petCenterX() + rand(-15, 15), y: petBottom() - PET_H / 2,
        vx: rand(-140, 140), vy: rand(-260, -120), gravity: true, life: rand(0.8, 1.2) });
    }
  }
  save();
}

// Testing: jump straight to any form.
function becomeForm(id) {
  if (!CONFIG.FORMS[id]) return;
  const line = Object.entries(CONFIG.LINES).find(([, l]) => l.kid === id || l.adults.some(([a]) => a === id));
  const stage = id === 'baby' ? 1 : line && line[1].kid === id ? KID : ADULT;
  pet.bornAt = Date.now() - STAGES[stage].at * 3600000;
  pet.stage = stage - 1;
  pet.line = line ? line[0] : null;
  pet.fullness = Math.max(pet.fullness, 70);
  growUp(id);
}

// ---- Testing: evolve / devolve / pick a line ---------------------------------
let showButtons = CONFIG.SHOW_TEST_BUTTONS;

function evolveNow() {
  if (pet.stage >= ADULT) { pet.refuseTimer = 0.8; return; }
  pet.bornAt = Date.now() - STAGES[pet.stage + 1].at * 3600000;
  growUp();
}

function devolve() {
  if (pet.stage === 0) { pet.wobble = 0.7; return; }
  pet.stage -= 1;
  pet.bornAt = Date.now() - STAGES[pet.stage].at * 3600000;
  pet.form = pet.stage <= 1 ? 'baby' : CONFIG.LINES[pet.line || 'land'].kid;
  if (isEgg()) pet.fullness = 100;
  applyForm();
  if (!pet.surface || plan() === 'swimmer') { pet.y = 0; pet.surface = null; }
  pet.vx = 0; pet.vy = 0;
  setMode(isEgg() ? 'egg' : 'grow');
  save();
}

// Cycle the line: auto (decided by tosses and snacks) -> land -> sky -> sea.
// A kid or adult changes form right away.
function cycleLine() {
  const order = [null, 'land', 'sky', 'sea'];
  pet.line = order[(order.indexOf(pet.line) + 1) % order.length];
  if (pet.stage >= KID) {
    if (!pet.line) pet.line = 'land';
    const id = pet.stage === KID ? CONFIG.LINES[pet.line].kid : chooseAdult();
    pet.stage -= 1;
    growUp(id);
  }
  save();
}

function testButtons() {
  if (!showButtons) return [];
  const items = [
    ['Evolve', evolveNow],
    ['Devolve', devolve],
    [`Line: ${pet.line || 'auto'}`, cycleLine],
    [`+ Egg (${pets.length}/${CONFIG.MAX_PETS})`, () => addPet()],
  ];
  const w = 96, h = 26, gap = 6;
  const x = canvas.width - w - 12;
  const y0 = Math.round(canvas.height * 0.45);
  return items.map(([label, fn], i) => ({ label, fn, x, y: y0 + i * (h + gap), w, h }));
}

function buttonAt(mx, my) {
  return testButtons().find((b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) || null;
}

function drawButtons() {
  for (const b of testButtons()) {
    const hot = buttonAt(mouse.x, mouse.y) === null ? false : buttonAt(mouse.x, mouse.y).label === b.label;
    ctx.fillStyle = hot ? 'rgba(43,58,66,0.95)' : 'rgba(43,58,66,0.75)';
    roundRect(b.x, b.y, b.w, b.h, 7);
    ctx.fill();
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + 17);
  }
}

function updateLife(dt) {
  if (!isEgg()) {
    pet.careTotal += dt / 3600;
    if (!isHungry()) pet.careWell += dt / 3600;
  }
  if (['grow', 'held', 'fall', 'hop', 'fly', 'roost'].includes(pet.mode)) return;
  if (pet.stage < ADULT && ageHours() >= STAGES[pet.stage + 1].at) growUp();
}

function newLife() {
  Object.assign(pet, { bornAt: Date.now(), stage: 0, line: null, form: 'baby', careWell: 0, careTotal: 0,
    tosses: 0, snacks: 0, fullness: 100, y: 0, vx: 0, vy: 0, surface: null });
  applyForm();
  setMode('egg');
  save();
}

function feed() {
  if (isEgg()) { pet.wobble = 0.7; return; } // eggs don't eat, but they like the attention
  if (['eat', 'held', 'fall', 'hop', 'grow'].includes(pet.mode)) return;
  if (pet.fullness > CONFIG.FULL_ABOVE) {
    pet.refuseTimer = 0.8;
    return;
  }
  if (pet.stage === 1 && !isHungry()) pet.snacks += 1;
  pet.fullness = clamp(pet.fullness + CONFIG.FOOD_AMOUNT, 0, 100);
  // Flyers eat while hovering in the air.
  if (pet.mode === 'fly') { pet.landing = false; }
  setMode('eat');
  for (let i = 0; i < 4; i++) {
    particles.push({ kind: 'heart', x: petCenterX() + rand(-20, 20), y: petBottom() - PET_H - 10,
      vx: 0, vy: rand(-40, -25), life: rand(1, 1.6) });
  }
  save();
}

function wakeUp() {
  pet.startled = 0.7;
  setMode('hop');
  pet.vx = 0;
  pet.vy = CONFIG.HOP_SPEED * 0.6;
}

// Little dust clouds at the feet.
function puff(n) {
  for (let i = 0; i < n; i++) {
    particles.push({ kind: 'dust', x: petCenterX() + rand(-PET_W / 2, PET_W / 2), y: (pet.surface ? petBottom() : screenInfo.taskbarTop) - 6,
      vx: rand(-50, 50), vy: rand(-30, -10), life: rand(0.3, 0.5) });
  }
}

// Water drops for swimmers.
function splash(n) {
  for (let i = 0; i < n; i++) {
    particles.push({ kind: 'drop', x: petCenterX() + rand(-PET_W / 2, PET_W / 2), y: screenInfo.taskbarTop,
      vx: rand(-90, 90), vy: rand(-260, -120), gravity: true, life: rand(0.5, 0.9) });
  }
}

// ---- Saving ----------------------------------------------------------------
function serialize(p) {
  return {
    name: p.name, fullness: p.fullness, bornAt: p.bornAt, stage: p.stage, line: p.line, form: p.form,
    careWell: p.careWell, careTotal: p.careTotal, tosses: p.tosses, snacks: p.snacks,
    savedAt: Date.now(),
  };
}

// Saves every pet (the current one included).
function save() {
  if (!pets.length) return;
  api.saveState({ version: 2, pets: pets.map((r) => serialize(r.pet)) });
}

async function load() {
  const s = await api.loadState();
  // Older saves held a single pet; newer ones hold a list.
  const list = s && Array.isArray(s.pets) ? s.pets : s && s.bornAt ? [s] : [];
  if (!list.length) addPet();
  else list.slice(0, CONFIG.MAX_PETS).forEach((saved) => addPet(saved));
  selected = pets[0];
  save();
}

// Restore one pet from its save (runs as the current pet).
function loadPet(s) {
  if (!s || !s.bornAt) return newLife();
  Object.assign(pet, {
    bornAt: s.bornAt, stage: s.stage || 0, line: s.line || null, form: s.form || null,
    careWell: s.careWell || 0, careTotal: s.careTotal || 0, tosses: s.tosses || 0, snacks: s.snacks || 0,
    fullness: s.fullness,
  });
  // Saves from before evolution lines: kids and adults were land forms.
  if (!pet.line && pet.stage >= KID) pet.line = 'land';
  if (!CONFIG.FORMS[pet.form]) pet.form = null;

  const elapsed = Math.max(0, Date.now() - (s.savedAt || Date.now()));
  if (!isEgg()) {
    // While the app was closed: keep getting hungry, and count care only
    // for the time before the pet got hungry.
    const wellFedMs = Math.max(0, ((s.fullness - CONFIG.HUNGRY_BELOW) / 100) * MS_TO_EMPTY);
    pet.careTotal += elapsed / 3600000;
    pet.careWell += Math.min(elapsed, wellFedMs) / 3600000;
    pet.fullness = clamp(s.fullness - (elapsed / MS_TO_EMPTY) * 100, 0, 100);
  }
  // Catch up on stages missed while closed (no animation).
  const target = stageForAge(ageHours());
  if (target > pet.stage) { pet.stage = target; pet.form = null; }
  if (!pet.form) pet.form = formForStage();
  applyForm();
  setMode(isEgg() ? 'egg' : 'idle');
}

api.onCommand((cmd) => {
  if (cmd === 'add-egg') { addPet(); return; }
  if (cmd === 'remove-pet') { removePet(selectedRec()); return; }
  if (cmd === 'toggle-buttons') { showButtons = !showButtons; updateClickThrough(); return; }
  withPet(selectedRec(), () => runCommand(cmd));
});

function runCommand(cmd) {
  if (cmd === 'feed') feed();
  if (cmd === 'make-hungry' && !isEgg()) { pet.fullness = 10; save(); }
  if (cmd === 'grow' && pet.stage < ADULT) {
    // Pretend time passed so the next stage starts now.
    pet.bornAt = Date.now() - STAGES[pet.stage + 1].at * 3600000;
    growUp();
  }
  if (cmd === 'new-egg') newLife();
  if (cmd === 'devolve') devolve();
  if (cmd.startsWith('form:')) becomeForm(cmd.slice(5));
}

// ---- Mouse: click-through everywhere except Pip -----------------------------
function overPet(mx, my) {
  const b = petBottom();
  return mx >= pet.x && mx <= pet.x + PET_W && my >= b - PET_H - 4 && my <= b;
}

function updateClickThrough() {
  const onButton = !!buttonAt(mouse.x, mouse.y);
  const anyHovered = pets.some((r) => r.pet.hovered);
  api.setClickThrough(!(anyHovered || mouse.down || onButton));
  const held = grabbed && grabbed.pet.mode === 'held';
  document.body.style.cursor = held ? 'grabbing' : anyHovered ? 'grab' : 'default';
}

// The front-most pet under the mouse (pets drawn later are in front).
function petAt(mx, my) {
  for (let i = pets.length - 1; i >= 0; i--) {
    if (withPet(pets[i], () => overPet(mx, my))) return pets[i];
  }
  return null;
}

window.addEventListener('mousemove', (e) => {
  const now = performance.now();
  const dt = Math.max(1, now - mouse.t) / 1000;
  // Smoothed mouse speed, used for throwing.
  mouse.vx = mouse.vx * 0.6 + ((e.clientX - mouse.x) / dt) * 0.4;
  mouse.vy = mouse.vy * 0.6 + ((e.clientY - mouse.y) / dt) * 0.4;
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = now;

  if (mouse.down && grabbed && grabbed.pet.mode !== 'held' && Math.hypot(mouse.x - mouse.downX, mouse.y - mouse.downY) > 6) {
    withPet(grabbed, () => {
      mouse.grabDX = mouse.downX - pet.x;
      mouse.grabDY = mouse.downY - petBottom();
      setMode('held');
      pet.startled = 0.5;
    });
  }

  const top = grabbed && grabbed.pet.mode === 'held' ? grabbed : petAt(mouse.x, mouse.y);
  for (const rec of pets) {
    const over = rec === top;
    if (over === rec.pet.hovered) continue;
    rec.pet.hovered = over;
    if (over) {
      selected = rec;
      withPet(rec, () => {
        if (pet.mode === 'sleep') wakeUp();
        if (pet.mode === 'roost') { pet.startled = 0.6; setMode('fly'); }
      });
    }
  }
  updateClickThrough();
});

window.addEventListener('mousedown', (e) => {
  const button = buttonAt(e.clientX, e.clientY);
  if (button) { withPet(selectedRec(), button.fn); return; }
  const rec = petAt(e.clientX, e.clientY);
  if (!rec) return;
  grabbed = rec;
  selected = rec;
  mouse.down = true;
  mouse.downX = e.clientX; mouse.downY = e.clientY;
  mouse.vx = 0; mouse.vy = 0;
  updateClickThrough();
});

window.addEventListener('mouseup', () => {
  if (!mouse.down) return;
  mouse.down = false;
  const rec = grabbed;
  grabbed = null;
  if (rec) {
    withPet(rec, () => {
      if (pet.mode === 'held') {
        // Let go: the pet falls, keeping some of your throw.
        pet.vx = clamp(mouse.vx, -900, 900) * 0.6;
        pet.vy = clamp(-mouse.vy, -900, 900) * 0.6;
        pet.fallFrom = pet.y;
        // A real throw (fast, or dropped from high up) counts as a toss.
        if (pet.stage === 1 && (Math.hypot(mouse.vx, mouse.vy) > 500 || pet.y > 150)) pet.tosses += 1;
        const vx = pet.vx, vy = pet.vy;
        if (canFlyFreely()) { setMode('fly'); pet.startled = 0.4; }
        else { setMode('fall'); pet.vx = vx; pet.vy = vy; }
      } else {
        feed();
      }
    });
  }
  const top = petAt(mouse.x, mouse.y);
  for (const r of pets) r.pet.hovered = r === top;
  updateClickThrough();
});

// ---- Update ----------------------------------------------------------------
function updateFlying(dt) {
  const maxX = canvas.width - PET_W;
  let maxY = Math.max(60, groundY() - PET_H - 10);
  // Flap for a while, then glide for a while (always flap when climbing).
  pet.flapTimer = (pet.flapTimer || 0) - dt;
  if (pet.vy > 40) pet.gliding = false;
  else if (pet.flapTimer <= 0) {
    pet.gliding = !pet.gliding;
    pet.flapTimer = rand(...(pet.gliding ? CONFIG.GLIDE_TIME : CONFIG.FLAP_TIME));
  }
  if (pet.goRoost) {
    // Head for the top of the screen and hang there upside down.
    const art = artFor();
    const hangH = (art && art.frames.hang ? art.frames.hang.length : SPRITE.HEIGHT) * S;
    const roostY = groundY() - hangH;
    maxY = roostY;
    pet.flyTarget = { x: pet.flyTarget && pet.flyTarget.y === roostY ? pet.flyTarget.x : pet.x, y: roostY };
    if (Math.abs(pet.y - roostY) < 4) {
      pet.y = roostY; pet.vx = 0; pet.vy = 0;
      pet.goRoost = false;
      pet.mode = 'roost';
      pet.animTime = 0;
      pet.modeTimer = rand(...CONFIG.SLEEP_TIME);
      pet.zTimer = 0.5;
      return;
    }
  }
  if (pet.landing) {
    // Land on the ground, or now and then on top of a window.
    if (pet.landWin === undefined) {
      const wide = ledges.filter((l) => l.x2 - l.x1 > PET_W + 20);
      const L = wide.length && Math.random() < 0.5 ? wide[Math.floor(Math.random() * wide.length)] : null;
      pet.landWin = L ? L.win : null;
      pet.landOffset = L ? rand(10, L.x2 - L.x1 - PET_W - 10) : 0;
    }
    const L = pet.landWin && ledges.find((l) => l.win === pet.landWin && l.x2 - l.x1 > PET_W + 20);
    if (L) {
      const ty = groundY() - L.y;
      maxY = Math.max(maxY, ty);
      pet.flyTarget = { x: clamp(L.x1 + pet.landOffset, L.x1, L.x2 - PET_W), y: ty };
      if (Math.abs(pet.y - ty) < 4 && Math.abs(pet.x - pet.flyTarget.x) < 8) {
        pet.landing = false; pet.landWin = undefined;
        pet.vx = 0; pet.vy = 0;
        standOn(L);
        pet.squash = 0.3;
        puff(4);
        setMode('idle');
        return;
      }
    } else {
      pet.landWin = null;
      if (!pet.flyTarget || pet.flyTarget.y !== 0) pet.flyTarget = { x: clamp(pet.x + pet.dir * 120, 0, maxX), y: 0 };
    }
  } else if (!pet.flyTarget) {
    // Pick somewhere new: mostly the lower half of the screen, sometimes high up.
    const high = Math.random() < 0.3;
    pet.flyTarget = { x: rand(0, maxX), y: rand(40, high ? maxY : maxY * 0.5) };
  }
  const speed = CONFIG.FLY_SPEED * (isHungry() ? 0.5 : 1);
  let dx = pet.flyTarget.x - pet.x;
  let dy = pet.flyTarget.y - pet.y;
  if (pet.hovered && !pet.landing && !pet.goRoost) { dx = 0; dy = 0; } // hover in place while you point at it
  const dist = Math.hypot(dx, dy);
  const k = dist > 1 ? Math.min(1, dist / 60) : 0; // slow down near the target
  // Steer smoothly toward the target.
  pet.vx += ((dist ? dx / dist : 0) * speed * k - pet.vx) * Math.min(1, dt * 2.5);
  pet.vy += ((dist ? dy / dist : 0) * speed * k - pet.vy) * Math.min(1, dt * 2.5);
  pet.x = clamp(pet.x + pet.vx * dt, 0, maxX);
  pet.y = clamp(pet.y + pet.vy * dt, 0, maxY);
  if (Math.abs(pet.vx) > 15) pet.dir = Math.sign(pet.vx);
  if (!pet.landing && !pet.goRoost && dist < 10 && !pet.hovered) pet.flyTarget = null;
  // Gliding: a gentle sway.
  if (pet.gliding) pet.y = clamp(pet.y + Math.sin(performance.now() / 500) * 0.3, 0, maxY);
  if (pet.landing && pet.y <= 1) {
    pet.landing = false;
    pet.landWin = undefined;
    pet.y = 0; pet.vx = 0; pet.vy = 0;
    pet.squash = 0.3;
    puff(4);
    setMode('idle');
  }
}

// Touch down (on the ground, or on a window top if standOn() was just called).
function land(vy) {
  const impact = Math.min(1, Math.abs(vy) / 1200);
  const drop = (pet.fallFrom || 0) - pet.y;
  pet.vx = 0; pet.vy = 0;
  pet.squash = 0.25 + impact * 0.4;
  if (plan() === 'swimmer') splash(5 + Math.round(impact * 8));
  else puff(3 + Math.round(impact * 6));
  const bigDrop = pet.mode === 'fall' && drop > CONFIG.DIZZY_DROP;
  // Only walkers get dizzy: wings slow the fall, water softens it.
  if (bigDrop && plan() === 'walker') setMode('dizzy');
  else setMode('idle');
  pet.fallFrom = 0;
}

function update(dt) {
  syncDims();
  if (!isEgg()) pet.fullness = clamp(pet.fullness - (dt * 1000 / MS_TO_EMPTY) * 100, 0, 100);
  updateLife(dt);
  pet.wobble = Math.max(0, pet.wobble - dt);
  pet.animTime += dt;
  pet.modeTimer -= dt;
  pet.refuseTimer = Math.max(0, pet.refuseTimer - dt);
  pet.startled = Math.max(0, pet.startled - dt);
  pet.squash += (0 - pet.squash) * Math.min(1, dt * 8);
  pet.greetCooldown -= dt;
  updateSurface();

  pet.blinkTimer -= dt;
  if (pet.blinkTimer <= 0) { pet.blinking = 0.15; pet.blinkTimer = rand(2, 6); }
  pet.blinking = Math.max(0, pet.blinking - dt);

  const maxX = canvas.width - PET_W;
  const mouseNear = Math.abs(mouse.x - petCenterX()) < 300 && Math.abs(mouse.y - petBottom()) < 300;

  switch (pet.mode) {
    case 'walk': {
      if (pet.hovered) { setMode('idle'); break; }
      let speed = isHungry() ? CONFIG.HUNGRY_WALK_SPEED : CONFIG.WALK_SPEED;
      if (plan() === 'swimmer') speed = isHungry() ? CONFIG.HUNGRY_SWIM_SPEED : CONFIG.SWIM_SPEED;
      pet.x += pet.dir * speed * dt;
      if (pet.x <= 0) { pet.x = 0; pet.dir = 1; }
      if (pet.x >= maxX) { pet.x = maxX; pet.dir = -1; }
      // At the edge of a window: usually turn around, sometimes walk off.
      if (pet.surface && pet.surface.seg) {
        const seg = pet.surface.seg;
        const cx = petCenterX();
        const atEdge = (pet.dir < 0 && cx < seg.x1 + 8) || (pet.dir > 0 && cx > seg.x2 - 8);
        if (atEdge) {
          if (pet.edgeChoice === undefined) pet.edgeChoice = Math.random() < CONFIG.WALK_OFF_CHANCE;
          if (!pet.edgeChoice) pet.dir *= -1;
        } else {
          pet.edgeChoice = undefined;
        }
      }
      if (plan() === 'swimmer' && Math.random() < dt * 1.5) {
        particles.push({ kind: 'bubble', x: pet.x + (pet.dir > 0 ? 4 : PET_W - 4), y: screenInfo.taskbarTop + rand(6, 16),
          vx: 0, vy: -rand(8, 18), life: rand(0.6, 1.2) });
      }
      break;
    }
    case 'idle':
      // Turn to face the cursor when it's close.
      if (mouseNear && Math.abs(mouse.x - petCenterX()) > 10) pet.dir = Math.sign(mouse.x - petCenterX());
      break;
    case 'look': {
      // Glance one way, then the other, then back.
      const step = Math.floor(pet.animTime / (CONFIG.LOOK_TIME / 4));
      if (pet.lookStep !== step) { pet.lookStep = step; if (step > 0) pet.dir *= -1; }
      break;
    }
    case 'roost':
    case 'sleep':
      pet.zTimer -= dt;
      if (pet.zTimer <= 0) {
        pet.zTimer = 1.1;
        // Hanging upside down, the head is at the bottom of the sprite.
        const zy = pet.mode === 'roost' ? petBottom() - 6 : petBottom() - PET_H + 6;
        particles.push({ kind: 'z', x: petCenterX() + pet.dir * 18, y: zy,
          vx: pet.dir * 12, vy: -22, life: 2.2, big: Math.random() < 0.5 });
      }
      break;
    case 'fly':
      updateFlying(dt);
      break;
    case 'held': {
      const targetX = clamp(mouse.x - mouse.grabDX, 0, maxX);
      if (Math.abs(targetX - pet.x) > 1) pet.dir = Math.sign(targetX - pet.x);
      pet.x = targetX;
      pet.y = clamp(groundY() - (mouse.y - mouse.grabDY), 0, groundY() - PET_H);
      break;
    }
  }

  // Anything left floating (an interrupted hop, eating mid-air) comes back down;
  // adult flyers keep flying instead.
  if (pet.y > 0 && !pet.surface && !['hop', 'fall', 'held', 'fly', 'grow', 'roost'].includes(pet.mode)) {
    if (canFlyFreely()) {
      if (pet.mode !== 'eat') { setMode('fly'); pet.landing = Math.random() < 0.5; }
    } else {
      pet.fallFrom = 0;
      setMode('fall');
    }
  }

  // Airborne physics for hops, leaps and falls.
  if (pet.mode === 'hop' || pet.mode === 'fall') {
    let g = CONFIG.GRAVITY;
    // Winged kids flap to glide down slowly.
    if (plan() === 'flyer' && pet.vy < 0) g *= 0.25;
    pet.vy -= g * dt;
    if (plan() === 'flyer' && pet.vy < -160) pet.vy = -160;
    const prevY = pet.y;
    pet.y += pet.vy * dt;
    pet.x += pet.vx * dt;
    // Coming down onto a window top?
    if (pet.vy < 0 && plan() !== 'swimmer') {
      const prevBottom = groundY() - prevY;
      const newBottom = groundY() - pet.y;
      const cx = petCenterX();
      const L = ledges.find((l) => prevBottom <= l.y + 1 && newBottom >= l.y && cx >= l.x1 && cx <= l.x2);
      if (L) {
        const vy = pet.vy;
        standOn(L);
        land(vy);
      }
    }
    if (pet.mode === 'fall') pet.fallFrom = Math.max(pet.fallFrom || 0, pet.y);
    if (pet.x <= 0) { pet.x = 0; pet.vx = Math.abs(pet.vx) * 0.5; }
    if (pet.x >= maxX) { pet.x = maxX; pet.vx = -Math.abs(pet.vx) * 0.5; }
    const ceiling = groundY() - PET_H;
    if (pet.y > ceiling) { pet.y = ceiling; pet.vy = -Math.abs(pet.vy) * 0.3; }
    if (pet.y <= 0 && (pet.mode === 'hop' || pet.mode === 'fall')) {
      pet.y = 0;
      land(pet.vy);
    }
  }

  if (pet.modeTimer <= 0) onModeFinished();

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (p.gravity) p.vy += CONFIG.GRAVITY * 0.5 * dt;
    p.x += (p.vx || 0) * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

// ---- Drawing ---------------------------------------------------------------
function palette() {
  const pal = { ...CONFIG.COLORS, ...(form().colors || {}) };
  return isHungry() ? { ...pal, ...CONFIG.HUNGRY_COLORS } : pal;
}

function drawRows(rows, colors, ox, oy, flip = false, scale = S) {
  const w = rows[0].length;
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const c = colors[ch];
      if (!c) return;
      const fx = flip ? w - 1 - x : x;
      ctx.fillStyle = c;
      ctx.fillRect(ox + fx * scale, oy + y * scale, scale, scale);
    });
  });
}

// Shadow sits on whatever the pet is standing on.
function shadowY() {
  return pet.surface ? petBottom() : screenInfo.taskbarTop - 2;
}

function headSprite() {
  if (isEgg() || artFor()) return [];
  return SPRITE.HEAD[form().head] || [];
}

function pickFace(hungry) {
  const F = SPRITE.FACE;
  const t = pet.animTime;
  const grumpy = form().grumpy && !hungry;
  let eyes = hungry ? F.eyesDroopy : F.eyesOpen;
  let mouth = hungry ? F.mouthSad : F.mouthSmile;
  let cheeks = !hungry;
  if (grumpy) { eyes = F.eyesGrumpy; mouth = F.mouthFlat; cheeks = false; }

  switch (pet.mode) {
    case 'sit': if (!hungry && !grumpy) eyes = F.eyesBlink; break;
    case 'sleep': eyes = F.eyesClosed; mouth = F.mouthTiny; break;
    case 'yawn':
      eyes = F.eyesClosed;
      mouth = t > 0.2 && t < CONFIG.YAWN_TIME - 0.3 ? F.mouthYawn : F.mouthTiny;
      break;
    case 'eat':
      eyes = F.eyesHappy; cheeks = true;
      mouth = Math.floor(t * 10) % 2 === 0 ? F.mouthOpen : F.mouthSmile;
      break;
    case 'held': eyes = F.eyesWide; mouth = F.mouthOpen; break;
    case 'fall': eyes = F.eyesWide; mouth = F.mouthOpen; break;
    case 'dizzy': eyes = F.eyesDizzy; mouth = F.mouthWobbly; cheeks = false; break;
    case 'hop': if (!hungry && !grumpy) { eyes = F.eyesHappy; mouth = F.mouthOpen; } break;
    case 'grow': eyes = F.eyesHappy; mouth = F.mouthOpen; cheeks = true; break;
  }
  if (pet.startled > 0 && pet.mode !== 'dizzy') eyes = F.eyesWide;
  if (pet.blinking > 0 && (eyes === F.eyesOpen || eyes === F.eyesDroopy)) eyes = F.eyesBlink;
  return { eyes, mouth, cheeks };
}

function drawBlobPet() {
  const pal = palette();
  const colors = { O: pal.outline, B: pal.body, L: pal.light, F: pal.feet, G: pal.leaf,
    P: pal.petal, Y: pal.pollen, S: pal.shell, W: pal.wing, D: pal.spot, T: pal.fin };
  const eggColors = { ...colors, W: pal.shellLight };
  const flip = pet.dir < 0;
  const t = pet.animTime;
  const hungry = isHungry();
  const f = form();
  const p = plan();
  const bottom = Math.round(petBottom());
  const cx = Math.round(petCenterX());
  const airborne = pet.y > 0.5 || pet.mode === 'held' || pet.mode === 'fly';

  // Body bob (in sprite pixels), squash/stretch and tilt per mode.
  let bob = 0;
  let squash = pet.squash;
  let tilt = 0;
  switch (pet.mode) {
    case 'idle': bob = Math.round(Math.sin(t * 3) * 0.6); break;
    case 'walk':
      if (p === 'swimmer') tilt = Math.sin(t * 6) * 0.08;
      else bob = Math.floor(t * (hungry ? 4 : 8)) % 2 === 0 ? 0 : -1;
      break;
    case 'eat': bob = Math.floor(t * 10) % 2 === 0 ? 0 : 1; break;
    case 'sit': bob = 1; break;
    case 'sleep': bob = 1; squash += Math.sin(t * 2) * 0.06; break;
    case 'yawn': squash += -Math.sin(Math.min(1, t / CONFIG.YAWN_TIME) * Math.PI) * 0.18; break;
    case 'held': tilt = Math.sin(t * 9) * 0.12; break;
    case 'dizzy': tilt = Math.sin(t * 5) * 0.08; break;
    case 'grow': squash = Math.sin(t * 14) * 0.15 * (1 - t / 2.4); break;
    case 'fly': tilt = clamp(pet.vx / 900, -0.2, 0.2); break;
    case 'hop': if (p === 'swimmer') tilt = clamp(pet.vy / 1500, -0.5, 0.5) * -pet.dir; break;
  }
  if (p === 'swimmer' && !airborne) bob += Math.round(Math.sin(performance.now() / 500)); // bob on the water
  if (isEgg()) { bob = 0; if (pet.wobble > 0) tilt += Math.sin(t * 28) * 0.18 * (pet.wobble / 0.7); }
  if (hungry && !airborne && pet.mode !== 'sit' && pet.mode !== 'sleep') bob += 1;
  const shake = pet.refuseTimer > 0 ? Math.round(Math.sin(pet.refuseTimer * 40) * 2) : 0;

  // Shadow on the ground, smaller the higher Pip is (not for swimmers).
  if (p !== 'swimmer') {
    const shadowW = Math.max(2, 10 - (pet.surface ? 0 : pet.y / 40));
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(cx - (shadowW * S) / 2, shadowY() - S, shadowW * S, S);
  }

  // Draw Pip at 1 pixel per sprite pixel into the off-screen canvas, then
  // stretch it onto the screen (keeps pixels crisp when squashed or tilted).
  const off = spriteCanvas;
  const octx = off.getContext('2d');
  octx.clearRect(0, 0, off.width, off.height);
  const W = off.width;
  const put = (x, y, c) => { octx.fillStyle = c; octx.fillRect(flip ? W - 1 - (x + XOFF) : x + XOFF, y, 1, 1); };
  const orows = (rows, x0, y0, cmap = colors, mirror = false) => rows.forEach((row, ry) => [...row].forEach((ch, rx) => {
    const c = cmap[ch];
    if (!c) return;
    put(mirror ? x0 + row.length - 1 - rx : x0 + rx, y0 + ry, c);
  }));
  const odots = (dots, color, dx = 0, dy = 0) => {
    for (const [x0, y0] of dots) put(x0 + dx, ROW0 + bob + y0 + dy, color);
  };

  if (isEgg()) {
    orows(SPRITE.EGG, 0, ROW0, eggColors);
    // Cracks show up as hatching gets close.
    const prog = hatchProgress();
    const crackSteps = [0.45, 0.7, 0.9].filter((v) => prog >= v).length;
    for (let i = 0; i < crackSteps; i++) odots(SPRITE.EGG_CRACKS[i], pal.outline);
  } else {
    // Wings (behind the body), flapping when in the air.
    if (f.wings) {
      const flapping = airborne || pet.mode === 'hop';
      const rate = pet.mode === 'fly' ? (hungry ? 5 : 9) : 14;
      const frame = flapping ? (Math.floor(t * rate) % 2 === 0 ? 'up' : 'down')
        : (Math.floor(performance.now() / 1800) % 4 === 0 ? 'up' : 'down');
      const wing = SPRITE.WINGS[f.wings][frame];
      const ww = wing.rows[0].length;
      orows(wing.rows, wing.x, ROW0 + bob + wing.y);
      // Mirror onto the right side of the body.
      orows(wing.rows, SPRITE.WIDTH - wing.x - ww, ROW0 + bob + wing.y, colors, true);
    }
    // Tail (behind the body), flicking while swimming.
    if (f.tail) {
      const tail = SPRITE.TAILS[f.tail];
      const flick = (pet.mode === 'walk' || airborne) && Math.floor(t * 8) % 2 === 0 ? -1 : 0;
      orows(tail.rows, tail.x, ROW0 + bob + tail.y + flick);
    }
    // Feet: none for swimmers; hidden when sitting or sleeping; dangling in the air.
    if (p !== 'swimmer' && pet.mode !== 'sit' && pet.mode !== 'sleep') {
      let feet = SPRITE.FEET.stand;
      if (pet.mode === 'walk') feet = Math.floor(t * (hungry ? 4 : 8)) % 2 === 0 ? SPRITE.FEET.walkA : SPRITE.FEET.walkB;
      if (airborne) feet = Math.floor(t * 6) % 2 === 0 ? SPRITE.FEET.walkB : SPRITE.FEET.stand;
      orows([feet], 0, ROW0 + 12);
    }
    orows(SPRITE.BODY, 0, ROW0 + bob);
    const head = headSprite();
    if (head.length) orows(head, 0, ROW0 + bob - head.length);

    // Face. Open eyes follow the cursor by one pixel.
    const face = pickFace(hungry);
    let edx = 0, edy = 0;
    if (face.eyes === SPRITE.FACE.eyesOpen && Math.abs(mouse.x - cx) < 500 && Math.abs(mouse.y - bottom) < 500) {
      const relX = (mouse.x - cx) * pet.dir;
      edx = relX > 30 ? 1 : relX < -30 ? -1 : 0;
      edy = mouse.y < bottom - PET_H - 20 ? -1 : 0;
    }
    odots(face.eyes, pal.eye, edx, edy);
    odots(face.mouth, pal.mouth);
    if (face.cheeks) odots(SPRITE.FACE.cheeks, pal.cheek);
  }

  ctx.save();
  ctx.translate(cx + shake, bottom);
  ctx.rotate(tilt);
  ctx.scale(1 + squash * 0.3, 1 - squash * 0.3);
  const ox = -PET_W / 2;
  const oy = -PET_H + bob * S;
  const drawSprite = () => ctx.drawImage(off, ox - XOFF * S, -PET_H - ROW0 * S, off.width * S, off.height * S);
  drawSprite();
  // Growing up: flash white.
  if (pet.mode === 'grow' && Math.floor(t * 8) % 2 === 0) {
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, off.width, off.height);
    octx.globalCompositeOperation = 'source-over';
    drawSprite();
  }
  // Eating: apple in front of the mouth, shrinking.
  if (pet.mode === 'eat') {
    const k = Math.max(0, pet.modeTimer / CONFIG.EAT_TIME);
    const size = Math.max(1, Math.round(3 * k));
    const ax = flip ? ox - 6 * size : ox + PET_W - 2 * size;
    drawRows(SPRITE.APPLE, APPLE_COLORS, ax, oy + 6 * S, false, size);
  }
  ctx.restore();

  drawOverlays({ p, cx, bottom, bob, t, hungry, airborne, water: pal.water });
}

// Things drawn on top of any pet: water for swimmers, dizzy stars, the hunger
// bubble and the hover info.
function drawOverlays({ p, cx, bottom, bob, t, hungry, airborne, water }) {
  // Swimmers: water over the lower half, with a wavy surface along the taskbar.
  if (p === 'swimmer' && pet.y < PET_H * 0.6) drawWater(pet.x - 30, PET_W + 60, water);

  const headY = bottom - PET_H + bob * S;

  // Dizzy: stars circling the head.
  if (pet.mode === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const a = t * 5 + (i * Math.PI * 2) / 3;
      drawRows(SPRITE.STAR, { y: '#ffd23f' }, cx + Math.cos(a) * 28 - 7, headY - 6 + Math.sin(a) * 6, false, 3);
    }
  }

  // Hungry: thought bubble with an apple, gently floating.
  if (hungry && !airborne && !['eat', 'sleep', 'dizzy'].includes(pet.mode)) {
    const bx = Math.round(pet.x) + PET_W - 4;
    const by = headY - 44 - headSprite().length * S + Math.round(Math.sin(performance.now() / 400) * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = CONFIG.COLORS.outline;
    ctx.lineWidth = 2;
    roundRect(bx, by, 36, 34, 8);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(bx + 2, by + 38, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    drawRows(SPRITE.APPLE, APPLE_COLORS, bx + 6, by + 4, false, 4);
  }

  // Hover: name, form, fullness (green/red) and growth (gold) bars.
  if (pet.hovered && pet.mode !== 'held') drawHoverInfo(cx, headY - 30 - headSprite().length * S, hungry);
}

function drawPet() {
  if (artFor()) drawArtPet();
  else drawBlobPet();
}

const artCanvas = document.createElement('canvas');

function drawArtPet() {
  const art = artFor();
  const rows = artFrame().rows;
  const w = rows[0].length;
  const h = rows.length;
  const hungry = isHungry();
  const p = plan();
  const t = pet.animTime;
  const flip = pet.dir < 0;
  const bottom = Math.round(petBottom());
  const cx = Math.round(petCenterX());
  const airborne = pet.y > 0.5 || ['held', 'fly', 'roost'].includes(pet.mode);

  let bob = 0;
  let tilt = 0;
  let squash = pet.squash;
  switch (pet.mode) {
    case 'idle': if (p !== 'swimmer') bob = Math.round(Math.sin(t * 3) * 0.6); break;
    case 'walk':
      if (p === 'swimmer') tilt = Math.sin(t * 5) * 0.05;
      else bob = Math.floor(t * 8) % 2 === 0 ? 0 : -1;
      break;
    case 'eat': bob = Math.floor(t * 10) % 2; break;
    case 'held': tilt = Math.sin(t * 9) * 0.12; break;
    case 'grow': squash = Math.sin(t * 14) * 0.15 * (1 - t / 2.4); break;
    case 'fly': tilt = clamp(pet.vx / 900, -0.2, 0.2) + (pet.gliding ? Math.sin(performance.now() / 600) * 0.06 : 0); break;
    case 'hop': if (p === 'swimmer') tilt = clamp(pet.vy / 1500, -0.5, 0.5) * -pet.dir; break;
    case 'sleep': squash += Math.sin(t * 2) * 0.04; break;
    case 'roost': break;
    case 'yawn': squash += -Math.sin(Math.min(1, t / CONFIG.YAWN_TIME) * Math.PI) * 0.12; break;
    case 'dizzy': tilt = Math.sin(t * 5) * 0.08; break;
  }
  if (p === 'swimmer' && !airborne) bob += Math.round(Math.sin(performance.now() / 500)); // bob on the water
  const shake = pet.refuseTimer > 0 ? Math.round(Math.sin(pet.refuseTimer * 40) * 2) : 0;

  if (p !== 'swimmer' && pet.mode !== 'roost') {
    const shadowW = Math.max(2, w * 0.6 - (pet.surface ? 0 : pet.y / 40));
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(cx - (shadowW * S) / 2, shadowY() - S, shadowW * S, S);
  }

  const off = artCanvas;
  if (off.width !== w || off.height !== h) { off.width = w; off.height = h; }
  const octx = off.getContext('2d');
  octx.clearRect(0, 0, w, h);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const c = art.palette[ch];
    if (!c) return;
    octx.fillStyle = c;
    octx.fillRect(flip ? w - 1 - x : x, y, 1, 1);
  }));

  ctx.save();
  ctx.translate(cx + shake, bottom + bob * S);
  ctx.rotate(tilt);
  ctx.scale(1 + squash * 0.3, 1 - squash * 0.3);
  ctx.imageSmoothingEnabled = false;
  // Hungry: washed-out colours.
  if (hungry) ctx.filter = 'saturate(0.35) brightness(0.95)';
  const drawSprite = () => ctx.drawImage(off, -(w * S) / 2, -h * S, w * S, h * S);
  drawSprite();
  ctx.filter = 'none';
  if (pet.mode === 'grow' && Math.floor(t * 8) % 2 === 0) {
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, w, h);
    octx.globalCompositeOperation = 'source-over';
    drawSprite();
  }
  if (pet.mode === 'eat') {
    const k = Math.max(0, pet.modeTimer / CONFIG.EAT_TIME);
    const size = Math.max(1, Math.round(3 * k));
    const front = (w * S) / 2 - 2 * size;
    const ax = flip ? -front - 6 * size : front;
    const ay = p === 'swimmer' ? -h * S + 2 * S : -h * S * 0.55;
    drawRows(SPRITE.APPLE, APPLE_COLORS, ax, ay, false, size);
  }
  ctx.restore();

  drawOverlays({ p, cx, bottom, bob, t, hungry, airborne, water: CONFIG.COLORS.water });
}

// A patch of water that follows the swimmer. Its top edge is the top of the
// taskbar; it fades out at both ends so it doesn't look like a box.
function drawWater(x, w, color) {
  const top = screenInfo.taskbarTop;
  const bottom = Math.max(top + 6, groundY() + 2);
  const now = performance.now() / 1000;
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.2, color);
  grad.addColorStop(0.8, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x, bottom);
  for (let i = 0; i <= w; i += 4) ctx.lineTo(x + i, top + Math.sin(now * 3 + (x + i) / 14) * 2);
  ctx.lineTo(x + w, bottom);
  ctx.closePath();
  ctx.fill();
  // Foam line along the surface.
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 14; i <= w - 14; i += 4) {
    const yy = top + Math.sin(now * 3 + (x + i) / 14) * 2;
    if (i === 14) ctx.moveTo(x + i, yy); else ctx.lineTo(x + i, yy);
  }
  ctx.stroke();
}

function drawHoverInfo(cx, by, hungry) {
  const bw = 70, bh = 8;
  const bx = cx - bw / 2;
  const st = STAGES[pet.stage];
  const label = isEgg() ? `${pet.name} · Egg` : `${pet.name} · ${form().name}`;
  const outlineText = (text, x, y, font) => {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = CONFIG.COLORS.outline;
    ctx.fillText(text, x, y);
  };
  outlineText(label, cx, by - 4, 'bold 12px "Segoe UI", sans-serif');

  // Gold bar: progress to the next stage (hatching, for an egg).
  const next = STAGES[pet.stage + 1];
  const prog = next ? clamp((ageHours() - st.at) / (next.at - st.at), 0, 1) : 1;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(bx, by + bh + 2, bw, 5);
  ctx.fillStyle = '#f2b83a';
  ctx.fillRect(bx + 1, by + bh + 3, (bw - 2) * prog, 3);
  if (isEgg()) return;

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = hungry ? '#e5484d' : '#4fa37b';
  ctx.fillRect(bx + 1, by + 1, (bw - 2) * (pet.fullness / 100), bh - 2);
  ctx.strokeStyle = CONFIG.COLORS.outline;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

  // Hints about what's shaping Pip's future.
  const small = '11px "Segoe UI", sans-serif';
  if (pet.stage === 1) {
    outlineText(`tosses ${pet.tosses}/${CONFIG.KID_SKY_TOSSES} · snacks ${pet.snacks}/${CONFIG.KID_SEA_SNACKS}`, cx, by + bh + 20, small);
  } else if (pet.stage === KID) {
    outlineText(`care ${Math.round(careScore() * 100)}%`, cx, by + bh + 20, small);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    if (p.kind === 'heart') drawRows(SPRITE.HEART, { h: '#f2557a' }, p.x, p.y, false, 3);
    if (p.kind === 'sparkle') drawRows(SPRITE.STAR, { y: '#fff3a8' }, p.x, p.y, false, 2);
    if (p.kind === 'shell') {
      ctx.fillStyle = CONFIG.COLORS.shell; ctx.fillRect(p.x, p.y, 6, 5);
      ctx.strokeStyle = CONFIG.COLORS.outline; ctx.lineWidth = 1; ctx.strokeRect(p.x + 0.5, p.y + 0.5, 5, 4);
    }
    if (p.kind === 'dust') { ctx.fillStyle = '#d8d2c4'; ctx.fillRect(p.x, p.y, 4, 4); }
    if (p.kind === 'drop') { ctx.fillStyle = '#bfe6ff'; ctx.fillRect(p.x, p.y, 3, 4); }
    if (p.kind === 'bubble') {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.kind === 'z') {
      ctx.font = `bold ${p.big ? 18 : 13}px "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      const wx = p.x + Math.sin(p.life * 3) * 4;
      ctx.strokeText('z', wx, p.y);
      ctx.fillStyle = CONFIG.COLORS.outline;
      ctx.fillText('z', wx, p.y);
    }
  }
  ctx.globalAlpha = 1;
}

// ---- Pets meeting each other ----------------------------------------------
// When two pets are standing close together, they turn to each other and
// bounce with a little heart.
function socialize() {
  const info = pets.map((rec) => withPet(rec, () => ({
    rec,
    cx: petCenterX(),
    bottom: petBottom(),
    free: !isEgg() && ['idle', 'walk', 'look'].includes(pet.mode) && !pet.hovered && pet.greetCooldown <= 0
      && (pet.y <= 0.5 || pet.surface),
  })));
  for (let i = 0; i < info.length; i++) {
    for (let j = i + 1; j < info.length; j++) {
      const a = info[i], b = info[j];
      if (!a.free || !b.free) continue;
      if (Math.abs(a.cx - b.cx) > 150 || Math.abs(a.bottom - b.bottom) > 30) continue;
      withPet(a.rec, () => greet(b.cx));
      withPet(b.rec, () => greet(a.cx));
      a.free = b.free = false;
    }
  }
}

function greet(otherX) {
  pet.greetCooldown = rand(25, 60);
  pet.dir = otherX > petCenterX() ? 1 : -1;
  particles.push({ kind: 'heart', x: petCenterX() - 7, y: petBottom() - PET_H - 12, vx: 0, vy: -30, life: 1.4 });
  if (plan() === 'swimmer') { setMode('idle'); return; }
  setMode('hop');
  pet.vx = 0;
  pet.vy = CONFIG.HOP_SPEED * 0.5;
}

// ---- Main loop -------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const rec of pets) withPet(rec, () => update(dt));
  socialize();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const rec of pets) withPet(rec, () => { drawPet(); drawParticles(); });
  withPet(selectedRec(), drawButtons);
  requestAnimationFrame(frame);
}

setupScreen().then(load).then(() => {
  setInterval(save, 15000);
  requestAnimationFrame(frame);
});

// For testing from DevTools, e.g. sel().fullness = 5, or run(() => becomeForm('zephyr'))
window.pets = pets;
window.sel = () => selectedRec().pet;
window.run = (fn, i) => withPet(i === undefined ? selectedRec() : pets[i], fn);
window.addPet = addPet;
window.setLedges = (l) => { ledges = l; };
