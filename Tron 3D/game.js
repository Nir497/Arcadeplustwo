import * as THREE from "./assets/js/three.module.js";

const ARENA_SIZE = 45;
const HALF = Math.floor(ARENA_SIZE / 2);
const CELL_SIZE = 1.2;
const TICK_MS = 95;
const RIDER_FOV = 96;
const CHASE_DISTANCE = 9.2;
const CHASE_HEIGHT = 5.2;
const CHASE_LOOK_AHEAD = 15.5;
const CHASE_LOOK_HEIGHT = 0.72;
const PLANNING_MARKER_COUNT = 6;
const WALL_HEIGHT = 2.4;
const DIRECTIONS = {
  right: new THREE.Vector3(1, 0, 0),
  left: new THREE.Vector3(-1, 0, 0),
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
const minimapCanvas = document.querySelector("#minimapCanvas");
const minimapContext = minimapCanvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const panel = document.querySelector("#panel");
const startButton = document.querySelector("#startButton");
const p1ScoreEl = document.querySelector("#p1Score");
const p2ScoreEl = document.querySelector("#p2Score");
const p2NameLabel = document.querySelector("#p2NameLabel");
const p1ViewportLabel = document.querySelector("#p1ViewportLabel");
const p2ViewportLabel = document.querySelector("#p2ViewportLabel");
const roundStateEl = document.querySelector("#roundState");
const matchModeEl = document.querySelector("#matchMode");
const app = document.querySelector("#app");
const devLogVerbose = new URLSearchParams(window.location.search).has("devLog");
const devLogEndpoint = "/__movement-log";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x02080c, 0.022);

const overviewCamera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 180);
const riderCameras = [
  new THREE.PerspectiveCamera(RIDER_FOV, window.innerWidth / 2 / window.innerHeight, 0.06, 150),
  new THREE.PerspectiveCamera(RIDER_FOV, window.innerWidth / 2 / window.innerHeight, 0.06, 150)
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
const minimapPixelRatio = Math.min(window.devicePixelRatio || 1, 2);

const arenaGroup = new THREE.Group();
const trailGroup = new THREE.Group();
const cycleGroup = new THREE.Group();
const planningGroup = new THREE.Group();
scene.add(arenaGroup, trailGroup, cycleGroup, planningGroup);

const ambientLight = new THREE.AmbientLight(0x6bb8ff, 0.35);
const cyanLight = new THREE.PointLight(0x00ffff, 1.8, 48);
cyanLight.position.set(-10, 9, 10);
const orangeLight = new THREE.PointLight(0xff9900, 1.5, 48);
orangeLight.position.set(10, 7, -8);
scene.add(ambientLight, cyanLight, orangeLight);

const sounds = {
  countdown: new Audio("assets/sound/countdown-beep.wav"),
  start: new Audio("assets/sound/round-start.wav"),
  turn: new Audio("assets/sound/turn-blip.wav"),
  crash: new Audio("assets/sound/crash.wav"),
  win: new Audio("assets/sound/round-win.wav"),
  draw: new Audio("assets/sound/round-draw.wav"),
  menu: new Audio("assets/sound/menu-select.wav"),
  engine: new Audio("assets/sound/engine-loop.wav")
};
sounds.engine.loop = true;
sounds.engine.volume = 0.26;

let players;
let occupied;
let trailCells;
let running = false;
let gamePhase = "idle";
let lastTick = 0;
let accumulator = 0;
let scores = { p1: 0, p2: 0 };
let opponentMode = "bot";
let botDifficulty = "hard";
let logSequence = 0;
let movementTick = 0;
let devLogFileHandle = null;
let devLogFlushTimer = 0;
let devLogServerWarned = false;
const devLogLines = [];
const planningMarkers = [];

function setPhase(phase) {
  gamePhase = phase;
  app.classList.toggle("playing", phase === "playing");
  app.classList.toggle("ended", phase === "ended");
}

function opponentLabel() {
  return opponentMode === "bot" ? "BOT" : "P2";
}

function updateModeUi() {
  const isBotMode = opponentMode === "bot";
  app.classList.toggle("single-view", isBotMode);
  p2NameLabel.textContent = isBotMode ? "BOT" : "P2";
  p1ViewportLabel.textContent = isBotMode ? "RIDER POV" : "P1 RIDER POV";
  p2ViewportLabel.textContent = isBotMode ? "" : "P2 RIDER POV";
}

function directionName(direction) {
  if (direction.equals(DIRECTIONS.right)) {
    return "right";
  }
  if (direction.equals(DIRECTIONS.left)) {
    return "left";
  }
  if (direction.equals(DIRECTIONS.forward)) {
    return "forward";
  }
  if (direction.equals(DIRECTIONS.back)) {
    return "back";
  }
  return `unknown(${direction.x},${direction.y},${direction.z})`;
}

function formatGrid(position) {
  return `(${position.x},${position.z})`;
}

function appendLog(message, type = "system") {
  logSequence += 1;
  const time = new Date().toISOString();
  const line = `${String(logSequence).padStart(4, "0")} ${time} [${type}] ${message}`;
  devLogLines.push(line);
  if (devLogVerbose) {
    console.debug(`[tron-dev-log] ${line}`);
  }
  writeDevLogLineToServer(line);
  scheduleDevLogFileFlush();
}

function clearEventLog() {
  devLogLines.length = 0;
  logSequence = 0;
  clearServerDevLog();
  appendLog("log cleared", "system");
}

function writeDevLogLineToServer(line) {
  fetch(devLogEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain"
    },
    body: `${line}\n`,
    keepalive: true
  }).then((response) => {
    if (!response.ok && !devLogServerWarned) {
      devLogServerWarned = true;
      console.warn("movementlogs.txt is not being written. Serve this folder with node server.js for automatic file logging.");
    }
  }).catch(() => {
    if (!devLogServerWarned) {
      devLogServerWarned = true;
      console.warn("movementlogs.txt is not being written. Serve this folder with node server.js for automatic file logging.");
    }
  });
}

function clearServerDevLog() {
  fetch(`${devLogEndpoint}/clear`, {
    method: "POST",
    keepalive: true
  }).catch(() => {});
}

function devLogText() {
  return `${devLogLines.join("\n")}\n`;
}

function downloadDevLog() {
  const url = URL.createObjectURL(new Blob([devLogText()], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `tron-dev-log-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

async function writeDevLogFile() {
  if (!devLogFileHandle) {
    return;
  }
  const writable = await devLogFileHandle.createWritable();
  await writable.write(devLogText());
  await writable.close();
}

function scheduleDevLogFileFlush() {
  if (!devLogFileHandle || devLogFlushTimer) {
    return;
  }
  devLogFlushTimer = window.setTimeout(() => {
    devLogFlushTimer = 0;
    writeDevLogFile().catch((error) => {
      console.error("Failed to write Tron dev log file", error);
    });
  }, 120);
}

async function chooseDevLogFile() {
  if (!window.showSaveFilePicker) {
    downloadDevLog();
    return "downloaded";
  }
  devLogFileHandle = await window.showSaveFilePicker({
    suggestedName: `tron-dev-log-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`,
    types: [
      {
        description: "Text log",
        accept: {
          "text/plain": [".txt"]
        }
      }
    ]
  });
  await writeDevLogFile();
  return "file-selected";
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
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(sideLength, sideLength),
    new THREE.MeshStandardMaterial({
      color: 0x02070a,
      emissive: 0x001722,
      emissiveIntensity: 0.8,
      roughness: 0.62,
      metalness: 0.15
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  arenaGroup.add(floor);

  const grid = new THREE.GridHelper(sideLength, ARENA_SIZE, 0x00d8ff, 0x12323c);
  grid.position.y = 0.015;
  grid.material.transparent = true;
  grid.material.opacity = 0.62;
  arenaGroup.add(grid);

  const warningGrid = new THREE.GridHelper(sideLength, Math.max(4, Math.floor(ARENA_SIZE / 3)), 0xff1744, 0x2b0008);
  warningGrid.position.y = 0.02;
  warningGrid.material.transparent = true;
  warningGrid.material.opacity = 0.36;
  arenaGroup.add(warningGrid);

  const railMaterial = new THREE.MeshStandardMaterial({
    color: 0xff1f36,
    emissive: 0xff1028,
    emissiveIntensity: 1.8,
    roughness: 0.32,
    metalness: 0.25
  });
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: 0x220006,
    emissive: 0xff1028,
    emissiveIntensity: 0.34,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide
  });

  const railGeometryX = new THREE.BoxGeometry(sideLength + CELL_SIZE, 0.26, 0.26);
  const railGeometryZ = new THREE.BoxGeometry(0.26, 0.26, sideLength + CELL_SIZE);
  const wallGeometryX = new THREE.BoxGeometry(sideLength + CELL_SIZE, WALL_HEIGHT, 0.12);
  const wallGeometryZ = new THREE.BoxGeometry(0.12, WALL_HEIGHT, sideLength + CELL_SIZE);
  [
    { geometry: railGeometryX, position: [0, 0.16, -halfWorld - CELL_SIZE * 0.5] },
    { geometry: railGeometryX, position: [0, 0.16, halfWorld + CELL_SIZE * 0.5] },
    { geometry: railGeometryZ, position: [-halfWorld - CELL_SIZE * 0.5, 0.16, 0] },
    { geometry: railGeometryZ, position: [halfWorld + CELL_SIZE * 0.5, 0.16, 0] }
  ].forEach(({ geometry, position }) => {
    const rail = new THREE.Mesh(geometry, railMaterial);
    rail.position.set(...position);
    arenaGroup.add(rail);
  });
  [
    { geometry: wallGeometryX, position: [0, WALL_HEIGHT / 2, -halfWorld - CELL_SIZE * 0.5] },
    { geometry: wallGeometryX, position: [0, WALL_HEIGHT / 2, halfWorld + CELL_SIZE * 0.5] },
    { geometry: wallGeometryZ, position: [-halfWorld - CELL_SIZE * 0.5, WALL_HEIGHT / 2, 0] },
    { geometry: wallGeometryZ, position: [halfWorld + CELL_SIZE * 0.5, WALL_HEIGHT / 2, 0] }
  ].forEach(({ geometry, position }) => {
    const wall = new THREE.Mesh(geometry, wallMaterial);
    wall.position.set(...position);
    arenaGroup.add(wall);
  });

  const starMaterial = new THREE.PointsMaterial({ color: 0x8fdfff, size: 0.035, transparent: true, opacity: 0.45 });
  const starGeometry = new THREE.BufferGeometry();
  const starPositions = [];
  for (let i = 0; i < 420; i += 1) {
    starPositions.push((Math.random() - 0.5) * 120, Math.random() * 60 + 16, (Math.random() - 0.5) * 120);
  }
  starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  scene.add(new THREE.Points(starGeometry, starMaterial));
}

function createPlanningMarkers() {
  players.forEach((player) => {
    const playerMarkers = [];
    const color = new THREE.Color(player.colorSet.head);
    for (let i = 0; i < PLANNING_MARKER_COUNT; i += 1) {
      const marker = new THREE.Mesh(
        new THREE.PlaneGeometry(CELL_SIZE * 0.82, CELL_SIZE * 0.82),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.26 - i * 0.028,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.y = 0.036 + i * 0.002;
      marker.visible = false;
      planningGroup.add(marker);
      playerMarkers.push(marker);
    }
    planningMarkers.push(playerMarkers);
  });
}

function updatePlanningMarkers() {
  if (!players || planningMarkers.length !== players.length) {
    return;
  }
  players.forEach((player, playerIndex) => {
    const markers = planningMarkers[playerIndex];
    if (!markers) {
      return;
    }
    for (let i = 0; i < markers.length; i += 1) {
      const marker = markers[i];
      const cell = {
        x: player.position.x + player.direction.x * (i + 1),
        y: 0,
        z: player.position.z + player.direction.z * (i + 1)
      };
      const key = positionKey(cell);
      const blocked = occupied.has(key);
      marker.visible = gamePhase === "playing" && player.alive && inBounds(cell);
      marker.position.copy(gridToWorld(cell));
      marker.position.y = 0.036 + i * 0.002;
      marker.material.color.set(blocked ? 0xff2448 : player.colorSet.head);
      marker.material.opacity = blocked ? 0.46 : 0.28 - i * 0.028;
    }
  });
}

function resizeMinimap() {
  const bounds = minimapCanvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width * minimapPixelRatio));
  const height = Math.max(1, Math.round(bounds.height * minimapPixelRatio));
  if (minimapCanvas.width !== width || minimapCanvas.height !== height) {
    minimapCanvas.width = width;
    minimapCanvas.height = height;
  }
}

function minimapPoint(position, originX, originY, cellSize) {
  return {
    x: originX + (position.x + HALF + 0.5) * cellSize,
    y: originY + (position.z + HALF + 0.5) * cellSize
  };
}

function drawMinimap() {
  if (!minimapContext || !players || !trailCells) {
    return;
  }
  resizeMinimap();
  const width = minimapCanvas.width;
  const height = minimapCanvas.height;
  const padding = Math.round(10 * minimapPixelRatio);
  const size = Math.min(width, height) - padding * 2;
  const cellSize = size / ARENA_SIZE;
  const originX = (width - size) / 2;
  const originY = (height - size) / 2;

  minimapContext.clearRect(0, 0, width, height);
  minimapContext.fillStyle = "rgba(0, 6, 8, 0.92)";
  minimapContext.fillRect(0, 0, width, height);
  minimapContext.strokeStyle = "rgba(0, 255, 255, 0.18)";
  minimapContext.lineWidth = Math.max(1, minimapPixelRatio);
  minimapContext.strokeRect(originX, originY, size, size);

  minimapContext.beginPath();
  for (let i = 0; i <= ARENA_SIZE; i += 5) {
    const line = originX + i * cellSize;
    const row = originY + i * cellSize;
    minimapContext.moveTo(line, originY);
    minimapContext.lineTo(line, originY + size);
    minimapContext.moveTo(originX, row);
    minimapContext.lineTo(originX + size, row);
  }
  minimapContext.strokeStyle = "rgba(255, 255, 255, 0.07)";
  minimapContext.lineWidth = Math.max(1, minimapPixelRatio * 0.6);
  minimapContext.stroke();

  trailCells.forEach((playerId, key) => {
    const [x, z] = key.split(",").map(Number);
    const color = playerId === "p1" ? COLORS.p1.glow : COLORS.p2.glow;
    minimapContext.fillStyle = color;
    minimapContext.globalAlpha = 0.72;
    minimapContext.fillRect(
      originX + (x + HALF) * cellSize,
      originY + (z + HALF) * cellSize,
      Math.max(1, cellSize),
      Math.max(1, cellSize)
    );
  });
  minimapContext.globalAlpha = 1;

  players.forEach((player) => {
    const point = minimapPoint(player.position, originX, originY, cellSize);
    const color = player.id === "p1" ? COLORS.p1.glow : COLORS.p2.glow;
    const radius = Math.max(4 * minimapPixelRatio, cellSize * 1.8);
    minimapContext.fillStyle = color;
    minimapContext.strokeStyle = "#ffffff";
    minimapContext.lineWidth = Math.max(1, minimapPixelRatio);
    minimapContext.beginPath();
    minimapContext.arc(point.x, point.y, radius, 0, Math.PI * 2);
    minimapContext.fill();
    minimapContext.stroke();

    minimapContext.beginPath();
    minimapContext.moveTo(point.x, point.y);
    minimapContext.lineTo(
      point.x + player.direction.x * radius * 2,
      point.y + player.direction.z * radius * 2
    );
    minimapContext.strokeStyle = color;
    minimapContext.lineWidth = Math.max(2, minimapPixelRatio * 2);
    minimapContext.stroke();
  });
}

function gridToWorld(position) {
  return new THREE.Vector3(position.x * CELL_SIZE, position.y * CELL_SIZE, position.z * CELL_SIZE);
}

function positionKey(position) {
  return `${position.x},${position.z}`;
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
  return Math.abs(position.x) <= HALF && Math.abs(position.z) <= HALF;
}

function isOpposite(a, b) {
  return a.x + b.x === 0 && a.y + b.y === 0 && a.z + b.z === 0;
}

function turnLeft(direction) {
  return new THREE.Vector3(direction.z, 0, -direction.x);
}

function turnRight(direction) {
  return new THREE.Vector3(-direction.z, 0, direction.x);
}

function directionForControl(player, control) {
  if (control === "straight") {
    return player.direction.clone();
  }
  if (control === "left") {
    return turnLeft(player.direction);
  }
  if (control === "right") {
    return turnRight(player.direction);
  }
  if (control === "reverse") {
    return player.direction.clone().multiplyScalar(-1);
  }
  return null;
}

function makeCycle(id, colorSet, start, direction) {
  const material = new THREE.MeshStandardMaterial({
    color: colorSet.head,
    emissive: colorSet.head,
    emissiveIntensity: 1.4,
    roughness: 0.28,
    metalness: 0.25
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.54, 1.75), material);
  body.position.y = 0.36;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.8, 4), material);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.36, -1.05);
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
    renderPosition: gridToWorld(start),
    renderDirection: direction.clone(),
    mesh: group,
    alive: true
  };
}

function resetRound() {
  trailGroup.clear();
  cycleGroup.clear();
  occupied = new Set();
  trailCells = new Map();
  movementTick = 0;
  players = [
    makeCycle("p1", COLORS.p1, { x: -14, y: 0, z: 0 }, DIRECTIONS.right),
    makeCycle("p2", COLORS.p2, { x: 14, y: 0, z: 0 }, DIRECTIONS.left)
  ];
  players.forEach((player) => {
    const key = positionKey(player.position);
    occupied.add(key);
    trailCells.set(key, player.id);
  });
  updateCycleMeshes();
  appendLog(`round reset: P1 ${formatGrid(players[0].position)} -> ${directionName(players[0].direction)}, P2 ${formatGrid(players[1].position)} -> ${directionName(players[1].direction)}`, "system");
}

function createTrailSegment(player, from, to) {
  const start = gridToWorld(from);
  const end = gridToWorld(to);
  const midpoint = start.clone().add(end).multiplyScalar(0.5);
  const length = start.distanceTo(end) + 0.16;
  const geometry = new THREE.BoxGeometry(0.28, WALL_HEIGHT, length);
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
  segment.position.y = WALL_HEIGHT / 2;
  segment.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), end.clone().sub(start).normalize());
  trailGroup.add(segment);
}

function updateCycleMeshes() {
  players.forEach((player) => {
    const target = gridToWorld(player.position);
    player.renderPosition.copy(target);
    player.renderDirection.copy(player.direction);
    player.mesh.position.copy(player.renderPosition);
    player.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), player.renderDirection.clone().normalize());
    player.mesh.visible = player.alive;
  });
}

function updateCycleVisuals() {
  players.forEach((player) => {
    const target = gridToWorld(player.position);
    player.renderPosition.lerp(target, 0.34);
    player.renderDirection.lerp(player.direction, 0.42).normalize();
    player.mesh.position.copy(player.renderPosition);
    player.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), player.renderDirection.clone().normalize());
    player.mesh.visible = player.alive;
  });
}

function setDirection(player, direction) {
  if (!running) {
    return {
      accepted: false,
      reason: `game phase is ${gamePhase}`
    };
  }
  if (!player.alive) {
    return {
      accepted: false,
      reason: `${player.id.toUpperCase()} is not alive`
    };
  }
  if (isOpposite(player.direction, direction)) {
    return {
      accepted: false,
      reason: `U-turn rejected from ${directionName(player.direction)} to ${directionName(direction)}`
    };
  }
  if (!player.pendingDirection.equals(direction)) {
    playSound("turn");
  }
  player.pendingDirection.copy(direction);
  return {
    accepted: true,
    reason: `pending direction set to ${directionName(direction)}`
  };
}

function controlFromKey(event) {
  const key = event.key.toLowerCase();
  const p1Map = {
    d: "right",
    a: "left",
    w: "straight",
    s: "reverse"
  };
  const p2Map = {
    arrowright: "right",
    arrowleft: "left",
    arrowup: "straight",
    arrowdown: "reverse"
  };
  if (p1Map[key]) {
    return { playerIndex: 0, control: p1Map[key] };
  }
  if (p2Map[key]) {
    return { playerIndex: 1, control: p2Map[key] };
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
  const distanceToPlayer = Math.abs(start.x - player.position.x) + Math.abs(start.z - player.position.z);
  return score - distanceToPlayer * 0.16;
}

function stepSimulation() {
  if (opponentMode === "bot") {
    const botDirection = chooseBotDirection(players[1]);
    if (!players[1].pendingDirection.equals(botDirection)) {
      appendLog(`tick ${movementTick + 1}: P2 bot chose ${directionName(botDirection)} from ${formatGrid(players[1].position)}`, "key");
    }
    players[1].pendingDirection.copy(botDirection);
  }

  movementTick += 1;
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
      const key = positionKey(to);
      occupied.add(key);
      trailCells.set(key, player.id);
      createTrailSegment(player, from, to);
      appendLog(`tick ${movementTick}: ${player.id.toUpperCase()} moved ${directionName(player.direction)} ${formatGrid(from)} -> ${formatGrid(to)}`, "move");
    } else {
      appendLog(`tick ${movementTick}: ${player.id.toUpperCase()} tried ${directionName(player.direction)} ${formatGrid(from)} -> ${formatGrid(to)} and crashed`, "crash");
    }
  });

  players.forEach((player) => {
    if (crashed.has(player.id)) {
      player.alive = false;
    }
    player.mesh.visible = player.alive;
  });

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
    title = opponentMode === "bot" ? "BOT WINS" : "PLAYER 2 WINS";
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
    <p class="lead">The final wall layout stays live on the board. Restart to clear the arena.</p>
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
  updateModeUi();
  playSound("menu");
  appendLog("setup opened from start/restart", "system");
  showPanel(`
    <p class="eyebrow">LINK SETUP</p>
    <h1><span>CHOOSE</span> MODE</h1>
    <p class="lead">Choose a human opponent or a bot. The bot reads the ground grid and turns before impact.</p>
    <div class="button-row">
      <button id="humanButton" class="choice-button" type="button">Human</button>
      <button id="botButton" class="choice-button orange-choice" type="button">Bot</button>
    </div>
    <p class="hint">No high scores are recorded in this build</p>
  `);
  document.querySelector("#humanButton").addEventListener("click", () => {
    opponentMode = "human";
    updateModeUi();
    showControls();
  });
  document.querySelector("#botButton").addEventListener("click", () => {
    opponentMode = "bot";
    updateModeUi();
    showDifficulty();
  });
}

function showDifficulty() {
  playSound("menu");
  showPanel(`
    <p class="eyebrow">BOT PROGRAM</p>
    <h1><span>BOT</span> SETUP</h1>
    <p class="lead">Easy picks any clear lane. Hard estimates open floor space and leaves itself a small error chance.</p>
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
    ? "Up continues forward. Left and Right turn relative to the rider. Down is blocked."
    : "Bot steers on the same ground automatically at each tick.";
  const p2Visual = opponentMode === "human"
    ? `
      <div class="control-image orange-keys" role="img" aria-label="Player 2 arrow key controls">
        <span></span>
        <kbd>UP</kbd>
        <span></span>
        <kbd>LEFT</kbd>
        <kbd>DOWN</kbd>
        <kbd>RIGHT</kbd>
      </div>
    `
    : `
      <div class="control-image bot-image" role="img" aria-label="Bot grid scanner">
        <span class="scanner-line"></span>
        <span class="scanner-node"></span>
      </div>
    `;
  showPanel(`
    <p class="eyebrow">CONTROL MAP</p>
    <h1><span>GROUND</span> GRID</h1>
    <div class="control-grid">
      <div class="control-card">
        <strong>Player 1</strong>
        <div class="control-image cyan-keys" role="img" aria-label="Player 1 WASD controls">
          <span></span>
          <kbd>W</kbd>
          <span></span>
          <kbd>A</kbd>
          <kbd>S</kbd>
          <kbd>D</kbd>
        </div>
        <span>W continues forward. A and D turn relative to the rider. S is blocked.</span>
      </div>
      <div class="control-card">
        <strong>${opponentLabel()}</strong>
        ${p2Visual}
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
  updateModeUi();
  matchModeEl.textContent = opponentMode === "bot" ? `BOT ${botDifficulty.toUpperCase()}` : "HUMAN DUEL";
  appendLog(`mode selected: ${opponentMode === "bot" ? "bot" : "P2 human"}${opponentMode === "bot" ? ` ${botDifficulty}` : ""}`, "system");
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
  appendLog("countdown started", "system");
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
  appendLog("round live: movement logging active", "system");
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
  const forward = player.renderDirection.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const position = player.renderPosition.clone();
  const desiredEye = position.clone()
    .add(forward.clone().multiplyScalar(-CHASE_DISTANCE))
    .add(up.clone().multiplyScalar(CHASE_HEIGHT));
  const desiredLookAt = position.clone()
    .add(forward.clone().multiplyScalar(CHASE_LOOK_AHEAD))
    .add(up.clone().multiplyScalar(CHASE_LOOK_HEIGHT));

  if (cameraTarget.position.lengthSq() === 0) {
    cameraTarget.position.copy(desiredEye);
    cameraTarget.lookAt.copy(desiredLookAt);
  } else {
    cameraTarget.position.lerp(desiredEye, 0.18);
    cameraTarget.lookAt.lerp(desiredLookAt, 0.2);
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
    updateRiderCamera(players[0], riderCameras[0]);
    if (opponentMode === "bot") {
      renderViewport(riderCameras[0], 0, 0, width, height);
    } else {
      const leftWidth = Math.floor(width / 2);
      const rightWidth = width - leftWidth;
      updateRiderCamera(players[1], riderCameras[1]);
      renderViewport(riderCameras[0], 0, 0, leftWidth, height);
      renderViewport(riderCameras[1], leftWidth, 0, rightWidth, height);
    }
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

  updateCycleVisuals();
  updatePlanningMarkers();
  drawMinimap();
  renderScene();
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizeMinimap();
}

window.addEventListener("resize", onResize);
window.addEventListener("keydown", (event) => {
  const rawKey = event.key === " " ? "Space" : event.key;
  appendLog(`key pressed: key="${rawKey}" code="${event.code}" repeat=${event.repeat} phase=${gamePhase}`, "key");

  if (event.code === "Space") {
    if (gamePhase === "idle" || gamePhase === "ended") {
      event.preventDefault();
      appendLog(`key action: Space accepted for ${gamePhase === "idle" ? "start" : "restart"}`, "key");
      startSetup();
    } else {
      appendLog(`key action: Space ignored during ${gamePhase}`, "reject");
    }
    return;
  }

  if (event.code === "KeyL" && event.shiftKey && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    downloadDevLog();
    appendLog("dev log downloaded with keyboard shortcut", "system");
    return;
  }

  const mapped = controlFromKey(event);
  if (!mapped) {
    appendLog(`key action: "${rawKey}" has no movement mapping`, "reject");
    return;
  }
  if (opponentMode === "bot" && mapped.playerIndex === 1) {
    event.preventDefault();
    appendLog(`key action: ${rawKey} maps to P2 ${mapped.control} but P2 is bot-controlled`, "reject");
    return;
  }
  event.preventDefault();
  const player = players[mapped.playerIndex];
  const direction = directionForControl(player, mapped.control);
  const result = setDirection(player, direction);
  appendLog(`key action: ${player.id.toUpperCase()} ${mapped.control} -> ${directionName(direction)} ${result.accepted ? "accepted" : "rejected"} (${result.reason})`, result.accepted ? "key" : "reject");
});

startButton.addEventListener("click", startSetup);
createArena();
resetRound();
createPlanningMarkers();
updateModeUi();
updateScores();
updateOverviewCamera();
window.TronDevLog = {
  clear: clearEventLog,
  download: downloadDevLog,
  lines: devLogLines,
  save: chooseDevLogFile,
  text: devLogText
};
appendLog("logger ready: real keydown events and simulation moves will be recorded", "system");
requestAnimationFrame(animate);
