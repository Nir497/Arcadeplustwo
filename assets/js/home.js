const GAMES = [
  { id: "snake", label: "Snake", color: "green" },
  { id: "pong", label: "Pong", color: "cyan" },
  { id: "breaker", label: "Breaker", color: "pink" },
  { id: "space-invaders", label: "Invaders", color: "yellow" },
  { id: "pacman", label: "Pacman", color: "orange" },
  { id: "tetris", label: "Tetris", color: "blue" },
  { id: "tron", label: "Tron", color: "red" },
  { id: "tron-2", label: "Tron 2.0", color: "cyan" },
  { id: "tron-3", label: "Tron 3.o", color: "yellow" },
  { id: "tron-3d", label: "Tron 3D", color: "green" },
  { id: "tron-3d-3", label: "Tron 3D 3.o", color: "pink" },
];

const highScoresView = document.getElementById("highScoresView");
const highScoresButton = document.getElementById("highScoresButton");
const backButton = document.getElementById("backButton");
const scoresBackdrop = document.getElementById("scoresBackdrop");
const tabs = document.getElementById("scoreTabs");
const scoreList = document.getElementById("scoreList");
const scoreStatus = document.getElementById("scoreStatus");
const statusHighScoresButton = document.getElementById("statusHighScoresButton");
const wheel = document.getElementById("gameWheel");
const wheelItems = [...document.querySelectorAll(".wheel-item")];
const progress = document.getElementById("wheelProgress");
const prevButton = document.getElementById("prevGame");
const nextButton = document.getElementById("nextGame");
const scoreLinks = [...document.querySelectorAll(".score-link")];

const LAUNCHER_GAMES = [
  { id: "snake", title: "Snake" },
  { id: "pong", title: "Pong" },
  { id: "breaker", title: "Block Breaker" },
  { id: "space-invaders", title: "Space Invaders" },
  { id: "pacman", title: "Pacman" },
  { id: "tetris", title: "Tetris" },
  { id: "tron", title: "Tron" },
];

let activeGame = GAMES[0].id;
let activeWheelIndex = 0;
let wheelLocked = false;

function openScores() {
  highScoresView.hidden = false;
  document.body.classList.add("modal-open");
  renderTabs();
  loadScores(activeGame);
  backButton.focus();
}

function closeScores() {
  highScoresView.hidden = true;
  document.body.classList.remove("modal-open");
  highScoresButton.focus();
}

function renderTabs() {
  tabs.innerHTML = GAMES.map((game) => {
    const active = game.id === activeGame ? " is-active" : "";
    return `<button class="score-tab score-tab-${game.color}${active}" type="button" data-game="${game.id}">${game.label}</button>`;
  }).join("");
}

function renderScores(scores) {
  if (!scores.length) {
    scoreList.innerHTML = '<li class="empty-score">No scores yet. Play a game to claim #1.</li>';
    return;
  }

  scoreList.innerHTML = scores.map((entry, index) => `
    <li class="score-row">
      <span class="score-rank">#${index + 1}</span>
      <span class="score-name">${escapeHtml(entry.playerName)}</span>
      <span class="score-value">${Number(entry.score).toLocaleString()}</span>
    </li>
  `).join("");
}

function loadScores(gameId) {
  const scores = window.ArcadeHighScores.getScores(gameId, 10);
  renderScores(scores);
  scoreStatus.textContent = "Scores are stored in this browser with localStorage.";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

renderTabs();

highScoresButton.addEventListener("click", openScores);
statusHighScoresButton.addEventListener("click", openScores);
backButton.addEventListener("click", closeScores);
scoresBackdrop.addEventListener("click", closeScores);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !highScoresView.hidden) {
    closeScores();
  }
});

tabs.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-game]");
  if (!button) {
    return;
  }

  activeGame = button.dataset.game;
  renderTabs();
  loadScores(activeGame);
});

function wrapWheelIndex(index) {
  return (index + wheelItems.length) % wheelItems.length;
}

function getWheelPosition(index) {
  const rawOffset = index - activeWheelIndex;
  const half = Math.floor(wheelItems.length / 2);

  if (rawOffset > half) {
    return rawOffset - wheelItems.length;
  }

  if (rawOffset < -half) {
    return rawOffset + wheelItems.length;
  }

  return rawOffset;
}

function setActiveWheelGame(index) {
  if (!wheelItems.length) {
    return;
  }

  activeWheelIndex = wrapWheelIndex(index);
  activeGame = LAUNCHER_GAMES[activeWheelIndex].id;

  wheelItems.forEach((item, itemIndex) => {
    const position = getWheelPosition(itemIndex);
    item.dataset.position = String(position);
    item.style.setProperty("--offset", position);
    item.setAttribute("aria-pressed", String(position === 0));
    item.setAttribute(
      "aria-label",
      `${LAUNCHER_GAMES[itemIndex].title} ${position === 0 ? "selected" : ""}`.trim(),
    );
    item.tabIndex = Math.abs(position) <= 1 ? 0 : -1;
  });

  [...progress.children].forEach((dot, dotIndex) => {
    dot.classList.toggle("is-active", dotIndex === activeWheelIndex);
    dot.setAttribute("aria-pressed", String(dotIndex === activeWheelIndex));
  });
}

function getActiveLaunch() {
  return wheelItems[activeWheelIndex].querySelector(".launch-link:not([aria-disabled='true'])");
}

LAUNCHER_GAMES.forEach((game, index) => {
  const dot = document.createElement("button");
  dot.className = "wheel-dot";
  dot.type = "button";
  dot.setAttribute("aria-label", `Select ${game.title}`);
  dot.addEventListener("click", () => setActiveWheelGame(index));
  progress.append(dot);
});

wheelItems.forEach((item, index) => {
  item.addEventListener("click", (event) => {
    if (event.target.closest("a, button")) {
      return;
    }

    setActiveWheelGame(index);
  });
});

scoreLinks.forEach((button) => {
  button.addEventListener("click", (event) => {
    const item = event.target.closest(".wheel-item");
    const itemIndex = wheelItems.indexOf(item);

    if (itemIndex >= 0) {
      setActiveWheelGame(itemIndex);
    }

    openScores();
  });
});

prevButton.addEventListener("click", () => setActiveWheelGame(activeWheelIndex - 1));
nextButton.addEventListener("click", () => setActiveWheelGame(activeWheelIndex + 1));

wheel.addEventListener("wheel", (event) => {
  event.preventDefault();

  if (wheelLocked) {
    return;
  }

  wheelLocked = true;
  setActiveWheelGame(activeWheelIndex + (event.deltaY > 0 || event.deltaX > 0 ? 1 : -1));
  window.setTimeout(() => {
    wheelLocked = false;
  }, 220);
});

wheel.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    event.preventDefault();
    setActiveWheelGame(activeWheelIndex + 1);
  }

  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    event.preventDefault();
    setActiveWheelGame(activeWheelIndex - 1);
  }

  if (event.key === "Enter") {
    if (event.target.closest("a, button")) {
      return;
    }

    const focusedItem = event.target.closest(".wheel-item");

    if (focusedItem) {
      const focusedIndex = wheelItems.indexOf(focusedItem);

      if (focusedIndex !== activeWheelIndex) {
        event.preventDefault();
        setActiveWheelGame(focusedIndex);
        return;
      }
    }

    const activeLaunch = getActiveLaunch();

    if (activeLaunch) {
      event.preventDefault();
      activeLaunch.click();
    }
  }
});

setActiveWheelGame(0);
