# Repository Guidelines

## Project Structure & Module Organization

This directory contains a standalone static 3D Tron game.

- `index.html`: page markup, HUD, overlay, and split-screen view labels.
- `styles.css`: all presentation styles for the game UI.
- `game.js`: Three.js scene setup, controls, game loop, bot logic, collisions, and logging hooks.
- `server.js`: local development server that serves static files and writes movement logs.
- `movementlogs.txt`: generated developer log output; do not treat runtime contents as source.
- `assets/js/three.module.js`: vendored Three.js module.
- `assets/sounds/`: local sound effects used by the game.
- `Mechanics specs/`: reference design documents; do not edit unless explicitly requested.

## Build, Test, and Development Commands

- `node server.js`
  Serves the game at `http://localhost:8000/` and enables automatic writes to `movementlogs.txt`.
- `PORT=8001 node server.js`
  Runs the same dev server on another port if `8000` is busy.
- `node --check game.js server.js`
  Syntax-checks edited JavaScript.
- `git diff --check`
  Checks for whitespace errors before committing.

Avoid `python3 -m http.server` for gameplay debugging because it cannot handle `POST /__movement-log`, so movement logs will not be written.

## Coding Style & Naming Conventions

Use plain HTML, CSS, and vanilla JavaScript. Keep 2-space indentation, prefer `const` unless reassignment is required, and use `camelCase` for JavaScript names. Keep file and asset names lowercase or kebab-case where practical. Do not add a build system or package dependencies unless the task requires it.

## Testing Guidelines

There is no automated test suite. For code changes, run:

```bash
node --check game.js server.js
git diff --check
```

For gameplay changes, run `node server.js`, play from `http://localhost:8000/`, verify controls, split-screen cameras, collisions, restart flow, and confirm `movementlogs.txt` records real key and movement events.

## Commit & Pull Request Guidelines

Use short imperative commit messages, matching recent history, such as `Make controls rider-relative` or `Write movement logs to file`. Pull requests should include a concise summary, manual test notes, and screenshots or screen recordings for visual/gameplay changes. Do not commit generated runtime logs unless explicitly requested.

## Agent-Specific Instructions

Keep changes scoped to this game folder. Preserve the static site model. At the end of each task, commit and push relevant source files only.
