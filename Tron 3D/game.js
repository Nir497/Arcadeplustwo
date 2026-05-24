import * as THREE from "./assets/js/three.module.js";

const ARENA_SIZE = 25;
const HALF = Math.floor(ARENA_SIZE / 2);
const CELL_SIZE = 1.2;
const TICK_MS = 115;
const RIDER_FOV = 78;
const CHASE_DISTANCE = 5.2;
const CHASE_HEIGHT = 2.4;
const CHASE_LOOK_AHEAD = 7.4;
const DIRECTIONS = {
  right: new THREE.Vector3(1, 0, 0),
  left: new THREE.Vector3(-1, 0, 0),
  up: new THREE.Vector3(0, 1, 0),
  down: new THREE.Vector3(0, -1, 0),
  forward: new THREE.Vector3(0, 0, -1),
  back: new THREE.Vector3(0, 0, 1)
};

const COLORS = {
  p1: {
    head: 0x00ffff,
    trail: 0x006688,
    glow: "#00ffff"
  },
  p2: {
    head: 0xff9900,
    trail: 0x884400,
    glow: "#ff9900"
  }
};

const canvas = document.querySelector("#gameCanvas");
const overlay = document.querySelector("#overlay");
const panel = document.querySelector("#panel");
const startButton = document.querySelector("#startButton");
const p1ScoreEl = document.querySelector("#p1Score");
const p2ScoreEl = document.querySelector("#p2Score");
const roundStateEl = document.querySelector("#roundState");
const matchModeEl = document.querySelector("#matchMode");
const app = document.querySelector("#app");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x02080c, 0.028);

const overviewCamera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 140);
const riderCameras = [
  new THREE.PerspectiveCamera(RIDER_FOV, window.innerWidth / 2 / window.innerHeight, 0.06, 120),
  new THREE.PerspectiveCamera(RIDER_FOV, window.innerWidth / 2 / window.innerHeight, 0.06, 120)
];
const riderCameraTargets = [
  {
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3()
  },
  {
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3()
  }
];
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;

const arenaGroup = new THREE.Group();
const trailGroup = new THREE.Group();
const cycleGroup = new THREE.Group();
scene.add(arenaGroup, trailGroup, cycleGroup);

const ambientLight = new THREE.AmbientLight(0x6bb8ff, 0.35);
const cyanLight = new THREE.PointLight(0x00ffff, 1.8, 48);
cyanLight.position.set(-10, 10, 10);
const orangeLight = new THREE.PointLight(0xff9900, 1.5, 48);
orangeLight.position.set(10, -4, -8);
scene.add(ambientLight, cyanLight, orangeLight);

const sounds = {
  countdown: new Audio("assets/sounds/countdown-beep.wav"),
  start: new Audio("assets/sounds/round-start.wav"),
  turn: new Audio("assets/sounds/turn-blip.wav"),
  crash: new Audio("assets/sounds/crash.wav"),
  win: new Audio("assets/sounds/round-win.wav"),
  draw: new Audio("assets/sounds/round-draw.wav"),
  menu: new Audio("assets/sounds/menu-select.wav"),
  engine: new Audio("assets/sounds/engine-loop.wav")
};
sounds.engine.loop = true;
sounds.engine.volume = 0.26;

let players;
let occupied;
let running = false;
let gamePhase = "idle";
let lastTick = 0;
let accumulator = 0;
let scores = { p1: 0, p2: 0 };
let opponentMode = "bot";
let botDifficulty = "hard";

function setPhase(phase) {
  gamePhase = phase;
  app.classList.toggle("playing", phase === "playing");
  app.classList.toggle("ended", phase === "ended");
}

function playSound(name) {
  const sound = sounds[name];
  if (!sound) {
    return;
  }
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

function createArena() {
  const sideLength = ARENA_SIZE * CELL_SIZE;
  const halfWorld = HALF * CELL_SIZE;
  const gridMaterial = new THREE.LineBasicMaterial({
    color: 0x114a52,
    transparent: true,
    opacity: 0.42
  });
  const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x00ffcc, transparent: true, opacity: 0.9 });

  for (let axis = 0; axis < 3; axis += 1) {
    for (let side = -1; side <= 1; side += 2) {
      const helper = new THREE.GridHelper(sideLength, ARENA_SIZE, 0x0d363f, 0x07181f);
      helper.material.transparent = true;
      helper.material.opacity = 0.38;

      if (axis === 0) {
        helper.rotation.z = Math.PI / 2;
        helper.position.x = side * halfWorld;
      } else if (axis === 1) {
        helper.position.y = side * halfWorld;
      } else {
        helper.rotation.x = Math.PI / 2;
        helper.position.z = side * halfWorld;
      }
      arenaGroup.add(helper);
    }
  }

  const edgeGeometry = new THREE.BufferGeometry();
  const points = [];
  const corners = [
    [-halfWorld, -halfWorld, -halfWorld],
    [halfWorld, -halfWorld, -halfWorld],
    [halfWorld, halfWorld, -halfWorld],
    [-halfWorld, halfWorld, -halfWorld],
    [-halfWorld, -halfWorld, halfWorld],
    [halfWorld, -halfWorld, halfWorld],
    [halfWorld, halfWorld, halfWorld],
    [-halfWorld, halfWorld, halfWorld]
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  edgePairs.forEach(([a, b]) => points.push(corners[a], corners[b]));
  edgeGeometry.setFromPoints(points);
  arenaGroup.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));

  const starMaterial = new THREE.PointsMaterial({ color: 0x8fdfff, size: 0.035, transparent: true, opacity: 0.45 });
  const starGeometry = new THREE.BufferGeometry();
  const starPositions = [];
  for (let i = 0; i < 420; i += 1) {
    starPositions.push((Math.random() - 0.5) * 120, (Math.random() - 0.5) * 90, (Math.random() - 0.5) * 120);
  }
  starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  scene.add(new THREE.Points(starGeometry, starMaterial));

  const subtleLine = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sideLength, sideLength, sideLength)), gridMaterial);
  subtleLine.scale.setScalar(0.998);
  arenaGroup.add(subtleLine);
}

function gridToWorld(position) {
  return new THREE.Vector3(position.x * CELL_SIZE, position.y * CELL_SIZE, position.z * CELL_SIZE);
}

function positionKey(position) {
  return `${position.x},${position.y},${position.z}`;
}

function cloneGrid(position) {
  return { x: position.x, y: position.y, z: position.z };
}

function addGrid(position, direction) {
  return {
    x: position.x + direction.x,
    y: position.y + direction.y,
    z: position.z + direction.z
  };
}

function inBounds(position) {
  return Math.abs(position.x) <= HALF && Math.abs(position.y) <= HALF && Math.abs(position.z) <= HALF;
}

function isOpposite(a, b) {
  return a.x + b.x === 0 && a.y + b.y === 0 && a.z + b.z === 0;
}

function makeCycle(id, colorSet, start, direction) {
  const material = new THREE.MeshStandardMaterial({
    color: colorSet.head,
    emissive: colorSet.head,
    emissiveIntensity: 1.4,
    roughness: 0.28,
    metalness: 0.25
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.62, 1.75), material);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.8, 4), material);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = -1.05;
  const group = new THREE.Group();
  group.add(body, nose);
  group.position.copy(gridToWorld(start));
  cycleGroup.add(group);

  return {
    id,
    colorSet,
    position: cloneGrid(start),
    direction: direction.clone(),
    pendingDirection: direction.clone(),
    mesh: group,
    alive: true
  };
}

function resetRound() {
  trailGroup.clear();
  cycleGroup.clear();
  occupied = new Set();
  players = [
    makeCycle("p1", COLORS.p1, { x: -8, y: -4, z: 5 }, DIRECTIONS.right),
    makeCycle("p2", COLORS.p2, { x: 8, y: 4, z: -5 }, DIRECTIONS.left)
  ];
  players.forEach((player) => occupied.add(positionKey(player.position)));
  updateCycleMeshes();
}

function cameraUpFor(direction) {
  if (Math.abs(direction.y) === 1) {
    return new THREE.Vector3(0, 0, direction.y > 0 ? 1 : -1);
  }
  return new THREE.Vector3(0, 1, 0);
}

function createTrailSegment(player, from, to) {
  const start = gridToWorld(from);
  const end = gridToWorld(to);
  const midpoint = start.clone().add(end).multiplyScalar(0.5);
  const length = start.distanceTo(end) + 0.16;
  const geometry = new THREE.BoxGeometry(0.34, 0.34, length);
  const material = new THREE.MeshStandardMaterial({
    color: player.colorSet.trail,
    emissive: player.colorSet.head,
    emissiveIntensity: 0.72,
    transparent: true,
    opacity: 0.88,
    roughness: 0.4
  });
  const segment = new THREE.Mesh(geometry, material);
  segment.position.copy(midpoint);
  segment.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), end.clone().sub(start).normalize());
  trailGroup.add(segment);
}

function updateCycleMeshes() {
  players.forEach((player) => {
    const target = gridToWorld(player.position);
    player.mesh.position.copy(target);
    player.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), player.direction.clone().normalize());
    player.mesh.visible = player.alive;
  });
}

function setDirection(player, direction) {
  if (!running || !player.alive || isOpposite(player.direction, direction)) {
    return;
  }
  if (!player.pendingDirection.equals(direction)) {
    playSound("turn");
  }
  player.pendingDirection.copy(direction);
}

function directionFromKey(event) {
  const key = event.key.toLowerCase();
  const p1Map = {
    d: DIRECTIONS.right,
    a: DIRECTIONS.left,
    e: DIRECTIONS.up,
    q: DIRECTIONS.down,
    w: DIRECTIONS.forward,
    s: DIRECTIONS.back
  };
  const p2Map = {
    arrowright: DIRECTIONS.right,
    arrowleft: DIRECTIONS.left,
    p: DIRECTIONS.up,
    o: DIRECTIONS.down,
    arrowup: DIRECTIONS.forward,
    arrowdown: DIRECTIONS.back
  };
  if (p1Map[key]) {
    return { playerIndex: 0, direction: p1Map[key] };
  }
  if (p2Map[key]) {
    return { playerIndex: 1, direction: p2Map[key] };
  }
  return null;
}

function chooseBotDirection(bot) {
  const possible = Object.values(DIRECTIONS).filter((direction) => !isOpposite(bot.direction, direction));
  const safe = possible.filter((direction) => isSafe(addGrid(bot.position, direction)));
  if (!safe.length) {
    return bot.direction;
  }
  if (botDifficulty === "easy" || Math.random() < 0.08) {
    return safe[Math.floor(Math.random() * safe.length)];
  }
  let best = safe[0];
  let bestScore = -Infinity;
  safe.forEach((direction) => {
    const candidate = addGrid(bot.position, direction);
    const score = openSpaceScore(candidate, direction);
    if (score > bestScore) {
      best = direction;
      bestScore = score;
    }
  });
  return best;
}

function isSafe(position) {
  return inBounds(position) && !occupied.has(positionKey(position));
}

function openSpaceScore(start, direction) {
  const seen = new Set([positionKey(start)]);
  const queue = [{ position: start, depth: 0 }];
  let score = 0;
  while (queue.length && score < 180) {
    const current = queue.shift();
    score += 1 + current.depth * 0.03;
    Object.values(DIRECTIONS).forEach((nextDirection) => {
      if (isOpposite(direction, nextDirection) && current.depth === 0) {
        return;
      }
      const next = addGrid(current.position, nextDirection);
      const key = positionKey(next);
      if (seen.has(key) || !isSafe(next)) {
        return;
      }
      seen.add(key);
      queue.push({ position: next, depth: current.depth + 1 });
    });
  }
  const player = players[0];
  const distanceToPlayer = Math.abs(start.x - player.position.x) + Math.abs(start.y - player.position.y) + Math.abs(start.z - player.position.z);
  return score - distanceToPlayer * 0.16;
}

function stepSimulation() {
  if (opponentMode === "bot") {
    players[1].pendingDirection.copy(chooseBotDirection(players[1]));
  }

  const moves = players.map((player) => {
    player.direction.copy(player.pendingDirection);
    return {
      player,
      from: cloneGrid(player.position),
      to: addGrid(player.position, player.direction)
    };
  });

  const destinationCounts = new Map();
  moves.forEach(({ to }) => {
    const key = positionKey(to);
    destinationCounts.set(key, (destinationCounts.get(key) || 0) + 1);
  });

  const crashed = new Set();
  moves.forEach(({ player, to }) => {
    const key = positionKey(to);
    if (!inBounds(to) || occupied.has(key) || destinationCounts.get(key) > 1) {
      crashed.add(player.id);
    }
  });

  moves.forEach(({ player, from, to }) => {
    if (!crashed.has(player.id)) {
      player.position = to;
      occupied.add(positionKey(to));
      createTrailSegment(player, from, to);
    }
  });

  players.forEach((player) => {
    if (crashed.has(player.id)) {
      player.alive = false;
    }
  });
  updateCycleMeshes();

  if (crashed.size > 0) {
    endRound(crashed);
  }
}

function endRound(crashed) {
  running = false;
  setPhase("ended");
  sounds.engine.pause();
  playSound("crash");
  roundStateEl.textContent = "CRASH";

  let title = "DRAW";
  let className = "result-red";
  if (crashed.size === 1 && crashed.has("p1")) {
    scores.p2 += 1;
    title = "PLAYER 2 WINS";
    className = "result-orange";
    setTimeout(() => playSound("win"), 180);
  } else if (crashed.size === 1 && crashed.has("p2")) {
    scores.p1 += 1;
    title = "PLAYER 1 WINS";
    className = "result-cyan";
    setTimeout(() => playSound("win"), 180);
  } else {
    setTimeout(() => playSound("draw"), 180);
  }
  updateScores();
  showPanel(`
    <p class="eyebrow">ROUND COMPLETE</p>
    <h1 class="${className}">${title}</h1>
    <p class="lead">The final wall layout stays live in the cube. Restart to clear the arena.</p>
    <div class="button-row">
      <button id="restartButton" class="primary-button" type="button">Restart</button>
    </div>
    <p class="hint">Space also restarts the round</p>
  `);
  document.querySelector("#restartButton").addEventListener("click", startSetup);
}

function updateScores() {
  p1ScoreEl.textContent = scores.p1;
  p2ScoreEl.textContent = scores.p2;
}

function showPanel(html) {
  panel.innerHTML = html;
  overlay.classList.remove("hidden");
}

function hidePanel() {
  overlay.classList.add("hidden");
}

function startSetup() {
  setPhase("setup");
  playSound("menu");
  showPanel(`
    <p class="eyebrow">LINK SETUP</p>
    <h1><span>PLAYER</span> 2</h1>
    <p class="lead">Choose a second rider. Human uses keyboard controls; bot reads the 3D grid and turns before impact.</p>
    <div class="button-row">
      <button id="humanButton" class="choice-button" type="button">Human</button>
      <button id="botButton" class="choice-button orange-choice" type="button">Bot</button>
    </div>
    <p class="hint">No high scores are recorded in this build</p>
  `);
  document.querySelector("#humanButton").addEventListener("click", () => {
    opponentMode = "human";
    showControls();
  });
  document.querySelector("#botButton").addEventListener("click", () => {
    opponentMode = "bot";
    showDifficulty();
  });
}

function showDifficulty() {
  playSound("menu");
  showPanel(`
    <p class="eyebrow">BOT PROGRAM</p>
    <h1><span>AI</span> LEVEL</h1>
    <p class="lead">Easy picks any clear lane. Hard estimates open space in all six directions and leaves itself a small error chance.</p>
    <div class="button-row">
      <button id="easyButton" class="choice-button" type="button">Easy</button>
      <button id="hardButton" class="choice-button orange-choice" type="button">Hard</button>
    </div>
  `);
  document.querySelector("#easyButton").addEventListener("click", () => {
    botDifficulty = "easy";
    showControls();
  });
  document.querySelector("#hardButton").addEventListener("click", () => {
    botDifficulty = "hard";
    showControls();
  });
}

function showControls() {
  playSound("menu");
  const p2Text = opponentMode === "human"
    ? "Arrows steer horizontal/depth turns. O descends. P climbs."
    : "Bot steers all axes automatically at each tick.";
  showPanel(`
    <p class="eyebrow">CONTROL MAP</p>
    <h1><span>6 AXIS</span> TURN</h1>
    <div class="control-grid">
      <div class="control-card">
        <strong>Player 1</strong>
        <span>W forward, S back, A left, D right, Q down, E up.</span>
      </div>
      <div class="control-card">
        <strong>Player 2</strong>
        <span>${p2Text}</span>
      </div>
    </div>
    <p class="lead">Cycles cannot stop or reverse. Every occupied cell becomes a light wall.</p>
    <div class="button-row">
      <button id="briefingButton" class="primary-button" type="button">Next</button>
    </div>
  `);
  document.querySelector("#briefingButton").addEventListener("click", showBriefing);
}

function showBriefing() {
  playSound("menu");
  matchModeEl.textContent = opponentMode === "bot" ? `BOT ${botDifficulty.toUpperCase()}` : "HUMAN DUEL";
  showPanel(`
    <p class="eyebrow">ROUND BRIEFING</p>
    <h1><span>LAST</span> RIDER</h1>
    <p class="lead">Both cycles move on the same tick. Boundary hits, trail hits, and head-on collisions are resolved together.</p>
    <div class="button-row">
      <button id="countdownButton" class="primary-button" type="button">Enter Grid</button>
    </div>
  `);
  document.querySelector("#countdownButton").addEventListener("click", startCountdown);
}

function startCountdown() {
  setPhase("countdown");
  resetRound();
  const sequence = ["3", "2", "1", "GO"];
  let index = 0;
  roundStateEl.textContent = "COUNTDOWN";

  const showNext = () => {
    const value = sequence[index];
    showPanel(`
      <p class="eyebrow">SYSTEM READY</p>
      <h1>${value}</h1>
    `);
    playSound(value === "GO" ? "start" : "countdown");
    index += 1;
    if (index < sequence.length) {
      setTimeout(showNext, value === "GO" ? 460 : 720);
    } else {
      setTimeout(beginRound, 460);
    }
  };
  showNext();
}

function beginRound() {
  hidePanel();
  running = true;
  setPhase("playing");
  lastTick = performance.now();
  accumulator = 0;
  riderCameraTargets.forEach((target) => {
    target.position.set(0, 0, 0);
    target.lookAt.set(0, 0, 0);
  });
  roundStateEl.textContent = "LIVE";
  sounds.engine.currentTime = 0;
  sounds.engine.play().catch(() => {});
}

function updateOverviewCamera() {
  const p1 = players?.[0]?.mesh.position || new THREE.Vector3();
  const p2 = players?.[1]?.mesh.position || new THREE.Vector3();
  const center = p1.clone().add(p2).multiplyScalar(0.5);
  const offset = new THREE.Vector3(24, 22, 30);
  const targetPosition = center.clone().add(offset);
  overviewCamera.position.lerp(targetPosition, 0.075);
  overviewCamera.lookAt(center);
}

function updateRiderCamera(player, camera) {
  const index = player.id === "p1" ? 0 : 1;
  const cameraTarget = riderCameraTargets[index];
  const forward = player.direction.clone().normalize();
  const up = cameraUpFor(forward);
  const position = gridToWorld(player.position);
  const desiredEye = position.clone()
    .add(forward.clone().multiplyScalar(-CHASE_DISTANCE))
    .add(up.clone().multiplyScalar(CHASE_HEIGHT));
  const desiredLookAt = position.clone()
    .add(forward.clone().multiplyScalar(CHASE_LOOK_AHEAD))
    .add(up.clone().multiplyScalar(0.45));

  if (cameraTarget.position.lengthSq() === 0) {
    cameraTarget.position.copy(desiredEye);
    cameraTarget.lookAt.copy(desiredLookAt);
  } else {
    cameraTarget.position.lerp(desiredEye, 0.24);
    cameraTarget.lookAt.lerp(desiredLookAt, 0.28);
  }

  camera.position.copy(cameraTarget.position);
  camera.up.copy(up);
  camera.lookAt(cameraTarget.lookAt);
}

function renderViewport(camera, x, y, width, height) {
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setViewport(x, y, width, height);
  renderer.setScissor(x, y, width, height);
  renderer.render(scene, camera);
}

function renderScene() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setScissorTest(true);
  renderer.clear(true, true, true);

  if (gamePhase === "playing" || gamePhase === "ended") {
    const leftWidth = Math.floor(width / 2);
    const rightWidth = width - leftWidth;
    updateRiderCamera(players[0], riderCameras[0]);
    updateRiderCamera(players[1], riderCameras[1]);
    renderViewport(riderCameras[0], 0, 0, leftWidth, height);
    renderViewport(riderCameras[1], leftWidth, 0, rightWidth, height);
  } else {
    updateOverviewCamera();
    renderViewport(overviewCamera, 0, 0, width, height);
  }

  renderer.setScissorTest(false);
}

function animate(now) {
  requestAnimationFrame(animate);
  const delta = now - lastTick;
  lastTick = now;

  if (running) {
    accumulator += delta;
    while (accumulator >= TICK_MS) {
      stepSimulation();
      accumulator -= TICK_MS;
      if (!running) {
        break;
      }
    }
  }

  renderScene();
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener("resize", onResize);
window.addEventListener("keydown", (event) => {
  if (event.code === "Space") {
    if (gamePhase === "idle" || gamePhase === "ended") {
      event.preventDefault();
      startSetup();
    }
    return;
  }

  const mapped = directionFromKey(event);
  if (!mapped || opponentMode === "bot" && mapped.playerIndex === 1) {
    return;
  }
  event.preventDefault();
  setDirection(players[mapped.playerIndex], mapped.direction);
});

startButton.addEventListener("click", startSetup);
createArena();
resetRound();
updateScores();
updateOverviewCamera();
requestAnimationFrame(animate);
