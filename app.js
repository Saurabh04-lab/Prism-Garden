(function () {
  'use strict';

  const G = window.LevelGen;
  const {
    LEVEL_COUNT, CHAPTERS, MASK_INFO, PRIMARY_BIT, shapeCells, shapeDims,
    sameShape, pieceCells, generateLevel,
  } = G;

  const $ = (id) => document.getElementById(id);
  const TAU = Math.PI * 2;
  const SAVE_KEY = 'prism-garden-save-v1';
  const SOUND_KEY = 'prism-garden-sound-v1';
  const UI_FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

  const dom = {
    app: $('app'), canvas: $('stage'), hud: $('hud'), actionBar: $('action-bar'),
    hudChapter: $('hud-chapter'), hudPane: $('hud-pane'), hudMoves: $('hud-move-count'),
    btnMap: $('btn-map'), btnSound: $('btn-sound'), toast: $('toast'),
    btnUndo: $('btn-undo'), btnTurn: $('btn-turn'), btnReset: $('btn-reset'),
    btnContinue: $('btn-continue'), btnOpenMap: $('btn-open-map'),
    menuProgressText: $('menu-progress-text'), menuProgressStars: $('menu-progress-stars'),
    menuProgressBarWrap: $('menu-progress-bar-wrap'), menuProgressBar: $('menu-progress-bar'),
    btnMapClose: $('btn-map-close'), mapSummary: $('map-summary'), chapters: $('chapters'),
    screenWin: $('screen-win'), winEyebrow: $('win-eyebrow'), winStars: $('win-stars'),
    winTitle: $('win-title'), winNote: $('win-note'), btnNext: $('btn-next'),
    btnReplay: $('btn-replay'), btnWinMap: $('btn-win-map'),
    pauseNote: $('pause-note'), btnResume: $('btn-resume'), btnRestart: $('btn-restart'),
    btnPauseMap: $('btn-pause-map'),
  };

  const canvas = dom.canvas;
  const ctx = canvas.getContext('2d');

  let W = window.innerWidth;
  let H = window.innerHeight;
  let DPR = 1;
  let t = 0;
  let lastFrame = 0;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function wrap01(v) { return ((v % 1) + 1) % 1; }
  function randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  const rgbCache = {};
  function rgba(hex, a) {
    if (!rgbCache[hex]) rgbCache[hex] = hexToRgb(hex);
    const c = rgbCache[hex];
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  function easeOutCubic(k) { return 1 - Math.pow(1 - k, 3); }

  /* ---------- Save data ---------- */

  let progress = { maxUnlocked: 1, solved: {} };

  function loadProgress() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      const maxU = Number(data.maxUnlocked);
      progress.maxUnlocked = clamp(Number.isFinite(maxU) ? Math.floor(maxU) : 1, 1, LEVEL_COUNT + 1);
      const solved = {};
      if (data.solved && typeof data.solved === 'object') {
        for (const key of Object.keys(data.solved)) {
          const lv = Number(key);
          const info = data.solved[key];
          if (!Number.isInteger(lv) || lv < 1 || lv > LEVEL_COUNT || !info) continue;
          solved[lv] = {
            moves: Math.max(1, Math.floor(Number(info.moves) || 1)),
            stars: clamp(Math.floor(Number(info.stars) || 1), 1, 3),
          };
        }
      }
      progress.solved = solved;
    } catch (err) {
      progress = { maxUnlocked: 1, solved: {} };
    }
  }

  function saveProgress() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(progress)); } catch (err) { /* storage can be full or blocked */ }
  }

  function progressStats() {
    const keys = Object.keys(progress.solved);
    let stars = 0;
    for (const k of keys) stars += progress.solved[k].stars;
    return { solvedCount: keys.length, totalStars: stars };
  }

  let soundOn = true;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== 'off'; } catch (err) { soundOn = true; }

  /* ---------- Sound: small glassy tones made with Web Audio ---------- */

  const Sound = (function () {
    let ac = null;
    let master = null;
    let enabled = true;

    function ensure() {
      if (!enabled) return null;
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try {
          ac = new AC();
          master = ac.createGain();
          master.gain.value = 0.5;
          master.connect(ac.destination);
        } catch (err) {
          ac = null;
          master = null;
          return null;
        }
      }
      if (ac.state === 'suspended') { try { ac.resume(); } catch (err) { /* ignore */ } }
      return ac;
    }

    function tone(freq, dur, type, vol, delay, slideTo) {
      const a = ensure();
      if (!a) return;
      const start = a.currentTime + (delay || 0);
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, start);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }

    function clink(vol) {
      tone(1568, 0.16, 'sine', vol);
      tone(2093, 0.1, 'sine', vol * 0.45, 0.006);
    }

    const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

    return {
      ensure,
      setEnabled(v) {
        enabled = !!v;
        if (!ac || !master) return;
        try {
          if (enabled) master.gain.setTargetAtTime(0.5, ac.currentTime, 0.02);
          else master.gain.setTargetAtTime(0.0001, ac.currentTime, 0.025);
        } catch (err) { /* ignore */ }
      },
      drop() { tone(196, 0.14, 'sine', 0.16); clink(0.05); },
      turn() { tone(392, 0.07, 'triangle', 0.05, 0, 520); clink(0.022); },
      undo() { tone(493.88, 0.1, 'sine', 0.07, 0, 349.23); },
      error() { tone(155, 0.18, 'triangle', 0.14, 0, 110); },
      match(count, masks) {
        let seed = 0;
        for (let i = 0; i < masks.length; i++) seed = (seed + masks[i] * (i + 1)) % 5;
        const k = clamp(seed + Math.min(4, count), 0, SCALE.length - 1);
        tone(SCALE[k], 0.45, 'sine', 0.115);
        tone(SCALE[k] * 2, 0.3, 'sine', 0.032, 0.02);
        if (count >= 3) tone(SCALE[Math.min(SCALE.length - 1, k + 2)], 0.5, 'sine', 0.075, 0.08);
      },
      solve(stars, finale) {
        const seq = finale
          ? [392, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093]
          : [523.25, 659.25, 783.99, 1046.5, 1318.51];
        seq.forEach((f, i) => {
          tone(f, 0.8, 'sine', 0.11, i * 0.085);
          tone(f * 0.5, 0.95, 'triangle', 0.038, i * 0.085);
        });
        if (stars === 3) tone(2093, 0.9, 'sine', 0.045, 0.55);
        if (finale) {
          for (let i = 0; i < 5; i++) tone(SCALE[i + 3] * 2, 0.85, 'sine', 0.038, 0.85 + i * 0.07);
        }
      },
    };
  })();

  if (!soundOn) Sound.setEnabled(false);

  function updateSoundButton() {
    dom.btnSound.dataset.muted = soundOn ? 'false' : 'true';
    dom.btnSound.setAttribute('aria-label', soundOn ? 'Mute sound' : 'Unmute sound');
    dom.btnSound.title = soundOn ? 'Sound (M)' : 'Sound is off (M)';
  }

  function toggleSound() {
    soundOn = !soundOn;
    Sound.setEnabled(soundOn);
    if (soundOn) Sound.ensure();
    try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch (err) { /* ignore */ }
    updateSoundButton();
  }

  /* ---------- Game state ---------- */

  let state = 'menu'; // menu | map | playing | paused | won
  let levelNo = 1;
  let level = null;
  let n = 4;
  let target = [];
  let pieces = [];
  let cellMasks = [];
  let moves = 0;
  let history = [];
  let initialState = null;
  let activeId = null;
  let zCounter = 0;
  let drag = null;
  let layout = null;
  let invalidFlash = null;
  let sparks = [];
  let winDelay = 0;
  let winShown = false;
  let winInfo = null;
  let toastTimer = null;

  const HINTS = {
    1: 'Drag the rose glass into the frame. Tap it to turn it.',
    2: 'Every loose piece has a home in the frame.',
    3: 'Red and green light make gold. Let the two pieces overlap.',
  };

  const WIN_TITLES = ['A pane in bloom.', 'Light finds a way.', 'The glass sings.', 'A bright new pane.', 'Splendid light.'];
  const LOCK_LABEL = 'locked';

  /* ---------- DOM helpers ---------- */

  function showToast(text, ms) {
    window.clearTimeout(toastTimer);
    dom.toast.textContent = text;
    dom.toast.classList.remove('is-visible');
    // Force a reflow so the toast can slide in again.
    void dom.toast.offsetWidth;
    dom.toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => dom.toast.classList.remove('is-visible'), ms || 3600);
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    dom.toast.classList.remove('is-visible');
  }

  function blurActive() {
    const el = document.activeElement;
    if (el && el !== document.body && typeof el.blur === 'function') el.blur();
  }

  function chapterOf(levelNumber) {
    return CHAPTERS[clamp(Math.floor((levelNumber - 1) / 10), 0, CHAPTERS.length - 1)];
  }

  function nextPlayablePane() {
    if (progress.maxUnlocked > LEVEL_COUNT) {
      for (let lv = 1; lv <= LEVEL_COUNT; lv++) {
        if (!progress.solved[lv]) return lv;
      }
      return 1;
    }
    return clamp(progress.maxUnlocked, 1, LEVEL_COUNT);
  }

  function updateMenu() {
    const stats = progressStats();
    const allDone = stats.solvedCount >= LEVEL_COUNT;
    const next = nextPlayablePane();
    dom.btnContinue.innerHTML = (allDone ? 'Replay the garden' : 'Continue · Pane ' + next) + ' <span aria-hidden="true">→</span>';
    dom.menuProgressText.textContent = stats.solvedCount + ' of ' + LEVEL_COUNT + ' panes lit';
    dom.menuProgressStars.textContent = stats.totalStars + ' ★';
    dom.menuProgressStars.setAttribute('aria-label', stats.totalStars + ' stars earned');
    dom.menuProgressBar.style.width = (stats.solvedCount / LEVEL_COUNT * 100) + '%';
    dom.menuProgressBarWrap.setAttribute('aria-valuenow', String(stats.solvedCount));
  }

  /* ---------- Canvas sizing and layout ---------- */

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(W * DPR));
    canvas.height = Math.max(1, Math.round(H * DPR));
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (level && layout) {
      computeLayout();
      packTray();
    }
  }

  function computeLayout() {
    const hudRect = dom.hud.getBoundingClientRect();
    const barRect = dom.actionBar.getBoundingClientRect();
    const top = Math.max(58, hudRect.bottom + 8);
    const bottom = Math.max(62, H - barRect.top + 8);
    const availW = W;
    const availH = Math.max(180, H - top - bottom);
    const landscape = (W >= 700 && W > H * 1.08) || (availW / availH > 1.55 && W > 560);

    if (landscape) {
      const sideW = clamp(availW * 0.27, 220, 340);
      const gap = clamp(availW * 0.025, 16, 40);
      const framePad = 12;
      const maxByH = Math.floor((availH - framePad * 2) / n);
      const maxByW = Math.floor((availW - sideW - gap - framePad * 2 - 24) / n);
      const cell = clamp(Math.min(maxByH, maxByW), 18, 96);
      const boardSize = cell * n;
      const groupW = boardSize + gap + sideW;
      const startX = Math.max(14, (W - groupW) / 2);
      const boardX = startX;
      const boardY = top + Math.max(0, (availH - boardSize) / 2);
      const trayX = startX + boardSize + gap;
      layout = {
        landscape: true, top, bottom, cell, boardX, boardY, boardSize,
        tray: { x: trayX, y: top + 4, w: sideW, h: Math.max(90, availH - 8) },
      };
    } else {
      const trayH = clamp(availH * 0.34, 150, 270);
      const boardAreaH = availH - trayH - 12;
      const maxByW = Math.floor((availW - 32) / n);
      const maxByH = Math.floor(boardAreaH / n);
      const cell = clamp(Math.min(maxByW, maxByH), 18, 92);
      const boardSize = cell * n;
      const boardX = (W - boardSize) / 2;
      const boardY = top + Math.max(0, (boardAreaH - boardSize) / 2);
      const trayY = boardY + boardSize + 12;
      layout = {
        landscape: false, top, bottom, cell, boardX, boardY, boardSize,
        tray: { x: 14, y: trayY, w: W - 28, h: Math.max(86, H - bottom - trayY - 4) },
      };
    }
  }

  function pieceMaxDims(shape) {
    let w = 1;
    let h = 1;
    for (let r = 0; r < 4; r++) {
      const d = shapeDims(shape, r);
      if (d.w > w) w = d.w;
      if (d.h > h) h = d.h;
    }
    return { w, h };
  }

  function packTray() {
    const tray = layout.tray;
    const padX = 14;
    const labelH = 28;
    const padTop = 6;
    const padBottom = 10;
    const innerW = Math.max(40, tray.w - padX * 2);
    const innerH = Math.max(40, tray.h - labelH - padTop - padBottom);
    const maxCell = Math.max(12, Math.floor(clamp(layout.cell * 0.55, 16, 36)));
    let chosen = null;

    for (let c = maxCell; c >= 9; c--) {
      const gap = clamp(Math.round(c * 0.45), 7, 14);
      const rows = [];
      let cur = [];
      let curW = 0;
      for (const p of pieces) {
        const md = pieceMaxDims(p.shape);
        const sw = md.w * c;
        const sh = md.h * c;
        const add = cur.length ? gap : 0;
        if (cur.length && curW + add + sw > innerW) {
          rows.push({ items: cur, w: curW });
          cur = [];
          curW = 0;
        }
        cur.push({ p, sw, sh });
        curW += (cur.length > 1 ? gap : 0) + sw;
      }
      if (cur.length) rows.push({ items: cur, w: curW });

      let totalH = 0;
      rows.forEach((row, ri) => {
        row.h = Math.max.apply(null, row.items.map((it) => it.sh));
        totalH += row.h + (ri ? gap : 0);
      });

      if (totalH <= innerH || c === 9) {
        const slots = {};
        let y = tray.y + labelH + padTop + Math.max(0, (innerH - totalH) / 2);
        for (const row of rows) {
          let x = tray.x + (tray.w - row.w) / 2;
          for (const it of row.items) {
            slots[it.p.id] = { x, y, w: it.sw, h: it.sh };
            x += it.sw + gap;
          }
          y += row.h + gap;
        }
        chosen = { cell: c, slots };
        break;
      }
    }

    if (!chosen) {
      // Very small viewport: keep every piece reachable at the minimum size.
      const slots = {};
      let x = tray.x + 12;
      let y = tray.y + 30;
      for (const p of pieces) {
        const md = pieceMaxDims(p.shape);
        slots[p.id] = { x, y, w: md.w * 9, h: md.h * 9 };
        x += md.w * 9 + 6;
      }
      chosen = { cell: 9, slots };
    }

    layout.trayCell = chosen.cell;
    layout.traySlots = chosen.slots;
  }

  function trayPieceOrigin(p) {
    const slot = layout.traySlots[p.id];
    const c = layout.trayCell;
    const d = shapeDims(p.shape, p.rot);
    return { x: slot.x + (slot.w - d.w * c) / 2, y: slot.y + (slot.h - d.h * c) / 2, cell: c };
  }

  /* ---------- Board logic ---------- */

  function computeMasks(excludeId) {
    const masks = new Array(n * n).fill(0);
    for (const p of pieces) {
      if (p.inTray) continue;
      if (excludeId !== undefined && excludeId !== null && p.id === excludeId) continue;
      const bit = PRIMARY_BIT[p.color];
      const cells = shapeCells(p.shape, p.rot);
      for (const c of cells) {
        const tx = p.x + c[0];
        const ty = p.y + c[1];
        if (tx >= 0 && ty >= 0 && tx < n && ty < n) masks[ty * n + tx] |= bit;
      }
    }
    return masks;
  }

  function refreshMasks() {
    cellMasks = computeMasks(null);
  }

  function canPlaceCells(absCells, color, excludeId) {
    const bit = PRIMARY_BIT[color];
    const masks = computeMasks(excludeId);
    for (const c of absCells) {
      if (c[0] < 0 || c[1] < 0 || c[0] >= n || c[1] >= n) return false;
      if (masks[c[1] * n + c[0]] & bit) return false;
    }
    return true;
  }

  function isSolved() {
    for (let i = 0; i < target.length; i++) {
      if (cellMasks[i] !== target[i]) return false;
    }
    return true;
  }

  function canTurn(p) {
    for (let k = 1; k <= 3; k++) {
      if (!sameShape(p.shape, p.rot, (p.rot + k) % 4)) return true;
    }
    return false;
  }

  function starsForMoves(m, par) {
    if (m <= par + 2) return 3;
    if (m <= par + 8) return 2;
    return 1;
  }

  function snapshot() {
    return {
      moves,
      activeId,
      pieces: pieces.map((p) => ({ id: p.id, x: p.x, y: p.y, rot: p.rot, inTray: p.inTray, z: p.z })),
    };
  }

  function applySnapshot(s) {
    moves = s.moves;
    activeId = s.activeId;
    const map = {};
    for (const sp of s.pieces) map[sp.id] = sp;
    for (const p of pieces) {
      const sp = map[p.id];
      if (!sp) continue;
      p.x = sp.x;
      p.y = sp.y;
      p.rot = sp.rot;
      p.inTray = sp.inTray;
      p.z = sp.z;
    }
  }

  function pushHistory() {
    history.push(snapshot());
    if (history.length > 300) history.shift();
  }

  function updateHud() {
    dom.hudMoves.textContent = String(moves);
    const activePlaying = state === 'playing' && winDelay <= 0;
    const active = activeId !== null ? pieces.find((p) => p.id === activeId) : null;
    dom.btnUndo.disabled = !(activePlaying && history.length > 0);
    dom.btnReset.disabled = !(activePlaying && moves > 0);
    dom.btnTurn.disabled = !(activePlaying && active && canTurn(active));
  }

  function recordSolve(lv, m, stars) {
    const prev = progress.solved[lv];
    if (!prev) progress.solved[lv] = { moves: m, stars };
    else {
      if (m < prev.moves) prev.moves = m;
      if (stars > prev.stars) prev.stars = stars;
    }
    progress.maxUnlocked = Math.max(progress.maxUnlocked, Math.min(LEVEL_COUNT + 1, lv + 1));
    saveProgress();
    updateMenu();
  }

  /* ---------- Level flow ---------- */

  function startLevel(num) {
    const lv = clamp(Math.round(Number(num) || 1), 1, LEVEL_COUNT);
    hideToast();
    levelNo = lv;
    level = generateLevel(lv);
    n = level.n;
    target = level.target;
    pieces = level.pieces;
    moves = 0;
    history = [];
    activeId = null;
    zCounter = 0;
    drag = null;
    invalidFlash = null;
    sparks = [];
    winDelay = 0;
    winShown = false;
    winInfo = null;
    refreshMasks();
    initialState = snapshot();

    state = 'playing';
    dom.app.dataset.screen = 'playing';
    dom.screenWin.classList.remove('is-finale');

    const ch = chapterOf(lv);
    dom.hudChapter.textContent = ch.name;
    dom.hudChapter.title = 'Chapter ' + (Math.floor((lv - 1) / 10) + 1) + ' · ' + ch.name;
    dom.hudPane.textContent = 'Pane ' + lv;

    computeLayout();
    packTray();
    updateHud();
    blurActive();
    draw(t);

    if (HINTS[lv]) {
      window.setTimeout(() => { if (state === 'playing' && levelNo === lv && winDelay <= 0) showToast(HINTS[lv], 4600); }, 260);
    }
  }

  function finishLevel() {
    state = 'won';
    winDelay = 0.95;
    winShown = false;
    activeId = null;
    drag = null;
    invalidFlash = null;
    const stars = starsForMoves(moves, level.par);
    const prev = progress.solved[levelNo];
    const newBest = !prev || moves < prev.moves;
    recordSolve(levelNo, moves, stars);
    winInfo = { level: levelNo, moves, stars, par: level.par, newBest };
    updateHud();
    Sound.solve(stars, levelNo === LEVEL_COUNT);
    spawnSolveSparks();
    draw(t);
    const wonLevel = levelNo;
    window.setTimeout(() => {
      if (state === 'won' && !winShown && winInfo && winInfo.level === wonLevel) presentWinModal();
    }, 950);
  }

  function styleWinButtons(final) {
    dom.btnWinMap.classList.toggle('btn--primary', final);
    dom.btnWinMap.classList.toggle('btn--ghost', !final);
    dom.btnWinMap.textContent = final ? 'Back to the map' : 'Level map';
    dom.btnReplay.textContent = final ? 'Replay the finale' : 'Replay';
  }

  function presentWinModal() {
    if (!winInfo || winShown) return;
    winShown = true;
    winDelay = 0;
    const info = winInfo;
    const lv = info.level;
    const ch = chapterOf(lv);
    const boss = lv % 10 === 0 && lv < LEVEL_COUNT;
    const final = lv === LEVEL_COUNT;

    dom.winEyebrow.textContent = final ? 'The hundredth pane' : boss ? 'Chapter ' + (Math.floor((lv - 1) / 10) + 1) + ' complete' : 'Pane ' + lv + ' complete';
    dom.winTitle.textContent = final ? 'The garden is whole.' : boss ? 'A chapter in bloom.' : WIN_TITLES[(lv * 3) % WIN_TITLES.length];
    dom.winNote.textContent = final
      ? 'You lit all 100 panes. Every color is singing.'
      : info.moves + ' moves · par ' + info.par + ' · ' + info.stars + ' star' + (info.stars === 1 ? '' : 's');

    let starHtml = '';
    for (let i = 0; i < 3; i++) {
      starHtml += '<span class="star' + (i < info.stars ? ' is-on' : '') + '" style="animation-delay:' + (0.14 + i * 0.14) + 's">★</span>';
    }
    dom.winStars.innerHTML = starHtml;

    dom.screenWin.classList.toggle('is-finale', final);
    dom.btnNext.hidden = final;
    styleWinButtons(final);
    dom.btnNext.innerHTML = 'Next pane <span aria-hidden="true">→</span>';

    dom.app.dataset.screen = 'won';
    window.setTimeout(() => {
      const focusEl = final ? dom.btnWinMap : dom.btnNext;
      try { focusEl.focus({ preventScroll: true }); } catch (err) { focusEl.focus(); }
    }, 50);
  }

  function nextLevel() {
    if (!winInfo) return;
    if (winInfo.level >= LEVEL_COUNT) { openMap(); return; }
    startLevel(winInfo.level + 1);
  }

  function pauseGame() {
    if (state !== 'playing' || winDelay > 0) return;
    state = 'paused';
    drag = null;
    invalidFlash = null;
    dom.pauseNote.textContent = 'Pane ' + levelNo + ' · ' + moves + ' move' + (moves === 1 ? '' : 's') + ' so far.';
    dom.app.dataset.screen = 'paused';
    updateHud();
    window.setTimeout(() => { try { dom.btnResume.focus({ preventScroll: true }); } catch (err) { dom.btnResume.focus(); } }, 30);
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    dom.app.dataset.screen = 'playing';
    updateHud();
    blurActive();
  }

  function goMenu() {
    hideToast();
    state = 'menu';
    drag = null;
    winDelay = 0;
    dom.app.dataset.screen = 'menu';
    updateMenu();
  }

  function openMap() {
    hideToast();
    drag = null;
    activeId = null;
    winDelay = 0;
    winShown = false;
    state = 'map';
    buildMap();
    dom.app.dataset.screen = 'map';
    window.setTimeout(() => {
      const current = dom.chapters.querySelector('.level-tile.is-current') || dom.chapters.querySelector('.level-tile:not(:disabled)');
      if (current && typeof current.scrollIntoView === 'function') {
        try { current.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (err) { /* ignore */ }
      }
      try { dom.btnMapClose.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }, 40);
  }

  function buildMap() {
    const stats = progressStats();
    dom.mapSummary.textContent = stats.solvedCount + ' of ' + LEVEL_COUNT + ' panes lit · ' + stats.totalStars + ' of ' + (LEVEL_COUNT * 3) + ' stars';
    const frag = document.createDocumentFragment();
    const currentLevel = progress.maxUnlocked > LEVEL_COUNT ? -1 : Math.min(progress.maxUnlocked, LEVEL_COUNT);

    CHAPTERS.forEach((ch, ci) => {
      const start = ci * 10 + 1;
      const end = start + 9;
      let solvedHere = 0;
      for (let lv = start; lv <= end; lv++) if (progress.solved[lv]) solvedHere++;

      const sec = document.createElement('section');
      sec.className = 'chapter';
      sec.style.setProperty('--ch', ch.accent);

      const head = document.createElement('div');
      head.className = 'chapter-head';
      const titles = document.createElement('div');
      titles.className = 'chapter-titles';
      const no = document.createElement('span');
      no.className = 'chapter-no';
      no.textContent = 'Chapter ' + (ci + 1);
      const h3 = document.createElement('h3');
      h3.textContent = ch.name;
      titles.append(no, h3);
      const count = document.createElement('span');
      count.className = 'chapter-count';
      count.textContent = solvedHere + '/10';
      head.append(titles, count);

      const grid = document.createElement('div');
      grid.className = 'level-grid';

      for (let lv = start; lv <= end; lv++) {
        const info = progress.solved[lv];
        const unlocked = lv <= progress.maxUnlocked;
        const isCurrent = unlocked && !info && lv === currentLevel;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'level-tile' + (info ? ' is-solved' : '') + (isCurrent ? ' is-current' : '') + (!unlocked ? ' is-locked' : '');
        btn.style.setProperty('--ch', ch.accent);
        btn.dataset.level = String(lv);
        btn.disabled = !unlocked;

        const num = document.createElement('span');
        num.className = 'level-num';
        num.textContent = String(lv).padStart(2, '0');
        btn.appendChild(num);

        if (!unlocked) {
          const st = document.createElement('span');
          st.className = 'level-state';
          st.textContent = LOCK_LABEL;
          btn.appendChild(st);
          btn.setAttribute('aria-label', 'Pane ' + lv + ', locked');
        } else if (info) {
          const stars = document.createElement('span');
          stars.className = 'level-stars';
          stars.setAttribute('aria-hidden', 'true');
          for (let s = 1; s <= 3; s++) {
            const star = document.createElement('i');
            if (s <= info.stars) star.className = 'on';
            star.textContent = '★';
            stars.appendChild(star);
          }
          btn.appendChild(stars);
          btn.setAttribute('aria-label', 'Pane ' + lv + ', solved with ' + info.stars + ' star' + (info.stars === 1 ? '' : 's') + '. Best ' + info.moves + ' moves.');
        } else {
          const st = document.createElement('span');
          st.className = 'level-state';
          st.textContent = isCurrent ? 'play' : 'open';
          btn.appendChild(st);
          btn.setAttribute('aria-label', 'Pane ' + lv + (isCurrent ? ', play now' : ', open'));
        }

        grid.appendChild(btn);
      }

      sec.append(head, grid);
      frag.appendChild(sec);
    });

    dom.chapters.replaceChildren(frag);
  }

  /* ---------- Actions: drop, turn, undo, reset ---------- */

  function flashInvalid(cells) {
    const set = new Set();
    for (const c of cells) {
      if (c[0] >= 0 && c[1] >= 0 && c[0] < n && c[1] < n) set.add(c[1] * n + c[0]);
    }
    invalidFlash = { cells: set, until: performance.now() + 380 };
  }

  function afterAction(prevMasks, kind) {
    refreshMasks();
    if (kind === 'drop') Sound.drop();
    else if (kind === 'turn' || kind === 'tray') Sound.turn();
    else if (kind === 'undo') Sound.undo();

    const newMatches = [];
    for (let i = 0; i < target.length; i++) {
      if (target[i] !== 0 && cellMasks[i] === target[i] && prevMasks[i] !== target[i]) newMatches.push(i);
    }
    const solved = isSolved();
    if (newMatches.length && !solved) {
      Sound.match(newMatches.length, cellMasks);
      spawnMatches(newMatches);
    }
    updateHud();
    if (solved) {
      finishLevel();
      return;
    }
    draw(t);
  }

  function commitDrop(p, dest) {
    if (dest.inTray) {
      if (p.inTray) return;
      const prev = computeMasks(p.id);
      pushHistory();
      p.inTray = true;
      p.z = 0;
      moves++;
      afterAction(prev, 'tray');
      return;
    }
    if (!p.inTray && p.x === dest.x && p.y === dest.y) return;
    const prev = computeMasks(p.id);
    pushHistory();
    p.inTray = false;
    p.x = dest.x;
    p.y = dest.y;
    p.z = ++zCounter;
    moves++;
    afterAction(prev, 'drop');
  }

  function rotatePiece(p) {
    if (state !== 'playing' || winDelay > 0 || !p) return;
    const newRot = (p.rot + 1) % 4;
    if (sameShape(p.shape, newRot, p.rot)) return;
    activeId = p.id;

    let prev;
    if (p.inTray) {
      prev = computeMasks(null);
      pushHistory();
      p.rot = newRot;
      moves++;
      afterAction(prev, 'turn');
      return;
    }

    const cells = pieceCells(p, newRot, p.x, p.y);
    if (!canPlaceCells(cells, p.color, p.id)) {
      Sound.error();
      flashInvalid(cells);
      updateHud();
      return;
    }
    prev = computeMasks(p.id);
    pushHistory();
    p.rot = newRot;
    moves++;
    afterAction(prev, 'turn');
  }

  function rotateActive() {
    if (state !== 'playing' || winDelay > 0 || activeId === null) return;
    const p = pieces.find((x) => x.id === activeId);
    if (p) rotatePiece(p);
  }

  function undo() {
    if (state !== 'playing' || winDelay > 0 || history.length === 0) return;
    const s = history.pop();
    applySnapshot(s);
    invalidFlash = null;
    refreshMasks();
    afterAction(cellMasks, 'undo');
  }

  function resetLevel() {
    if (state !== 'playing' || winDelay > 0) return;
    if (moves === 0 && history.length === 0) return;
    pushHistory();
    applySnapshot(initialState);
    activeId = null;
    invalidFlash = null;
    refreshMasks();
    afterAction(cellMasks, 'undo');
  }

  /* ---------- Pointer control ---------- */

  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function pieceAtBoardCell(col, row) {
    let best = null;
    for (const p of pieces) {
      if (p.inTray) continue;
      const cells = shapeCells(p.shape, p.rot);
      for (const c of cells) {
        if (p.x + c[0] === col && p.y + c[1] === row) {
          if (!best || p.z > best.z) best = p;
          break;
        }
      }
    }
    return best;
  }

  function pieceAtTray(x, y) {
    const c = layout.trayCell;
    for (const p of pieces) {
      if (!p.inTray) continue;
      const o = trayPieceOrigin(p);
      const d = shapeDims(p.shape, p.rot);
      const pad = 5;
      if (x >= o.x - pad && x <= o.x + d.w * c + pad && y >= o.y - pad && y <= o.y + d.h * c + pad) return p;
    }
    return null;
  }

  function pieceAtPoint(x, y) {
    const tr = layout.tray;
    if (x >= tr.x - 4 && x <= tr.x + tr.w + 4 && y >= tr.y - 4 && y <= tr.y + tr.h + 4) {
      const tp = pieceAtTray(x, y);
      if (tp) return tp;
    }
    const lx = x - layout.boardX;
    const ly = y - layout.boardY;
    if (lx >= 0 && ly >= 0 && lx < layout.boardSize && ly < layout.boardSize) {
      const col = Math.floor(lx / layout.cell);
      const row = Math.floor(ly / layout.cell);
      return pieceAtBoardCell(col, row);
    }
    return null;
  }

  function computeDropCandidate(d) {
    const c = layout.cell;
    const originX = d.curX - d.grabCellX * c;
    const originY = d.curY - d.grabCellY * c;
    const col = Math.round((originX - layout.boardX) / c);
    const row = Math.round((originY - layout.boardY) / c);
    const rel = shapeCells(d.piece.shape, d.piece.rot);
    const cells = rel.map((rc) => [rc[0] + col, rc[1] + row]);
    const inBounds = cells.every((rc) => rc[0] >= 0 && rc[1] >= 0 && rc[0] < n && rc[1] < n);
    let valid = false;
    if (inBounds) valid = canPlaceCells(cells, d.piece.color, d.piece.id);
    const tr = layout.tray;
    const trayDrop = d.curX >= tr.x - 10 && d.curX <= tr.x + tr.w + 10 && d.curY >= tr.y - 10 && d.curY <= tr.y + tr.h + 10;
    return { col, row, cells, inBounds, valid, trayDrop };
  }

  function onPointerDown(e) {
    if (state !== 'playing' || winDelay > 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    Sound.ensure();
    const pos = getPointerPos(e);
    const p = pieceAtPoint(pos.x, pos.y);
    if (!p) {
      activeId = null;
      updateHud();
      return;
    }
    e.preventDefault();
    activeId = p.id;
    updateHud();

    let sourceCell;
    let grabCellX;
    let grabCellY;
    if (p.inTray) {
      const o = trayPieceOrigin(p);
      sourceCell = layout.trayCell;
      grabCellX = (pos.x - o.x) / sourceCell;
      grabCellY = (pos.y - o.y) / sourceCell;
    } else {
      sourceCell = layout.cell;
      grabCellX = (pos.x - (layout.boardX + p.x * layout.cell)) / layout.cell;
      grabCellY = (pos.y - (layout.boardY + p.y * layout.cell)) / layout.cell;
    }

    drag = {
      piece: p, pointerId: e.pointerId, startX: pos.x, startY: pos.y, curX: pos.x, curY: pos.y,
      moved: false, fromTray: p.inTray, grabCellX, grabCellY,
    };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or older browsers */ }
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const pos = getPointerPos(e);
    drag.curX = pos.x;
    drag.curY = pos.y;
    if (!drag.moved && Math.hypot(pos.x - drag.startX, pos.y - drag.startY) > 7) drag.moved = true;
    if (drag.moved) e.preventDefault();
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    const pos = getPointerPos(e);
    d.curX = pos.x;
    d.curY = pos.y;
    if (!d.moved && Math.hypot(pos.x - d.startX, pos.y - d.startY) > 7) d.moved = true;
    drag = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    if (state !== 'playing' || winDelay > 0) return;

    if (!d.moved) {
      rotatePiece(d.piece);
      return;
    }

    const cand = computeDropCandidate(d);
    if (cand.inBounds && cand.valid) {
      commitDrop(d.piece, { inTray: false, x: cand.col, y: cand.row });
      return;
    }
    if (cand.trayDrop) {
      if (!d.piece.inTray) commitDrop(d.piece, { inTray: true });
      else updateHud();
      return;
    }
    // Invalid drop: the piece stays where it was. If it was in the tray, nudge it back visually through sound.
    Sound.error();
    if (cand.inBounds) flashInvalid(cand.cells);
    updateHud();
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag = null;
    updateHud();
  }

  function onContextMenu(e) {
    if (state !== 'playing' || winDelay > 0) return;
    e.preventDefault();
    const pos = getPointerPos(e);
    const p = pieceAtPoint(pos.x, pos.y);
    if (!p) return;
    activeId = p.id;
    updateHud();
    rotatePiece(p);
  }

  /* ---------- Sparkles ---------- */

  function addSpark(x, y, vx, vy, life, size, color, opts) {
    const o = opts || {};
    sparks.push({
      x, y, vx, vy, life, maxLife: life, size, color,
      glint: !!o.glint, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * o.spin,
      gravity: o.gravity || 0,
    });
  }

  function trimSparks() {
    if (sparks.length > 380) sparks.splice(0, sparks.length - 380);
  }

  function spawnMatches(indices) {
    const cell = layout.cell;
    const per = indices.length > 5 ? 2 : 4;
    for (const idx of indices) {
      const info = MASK_INFO[cellMasks[idx] || 7];
      const cx = layout.boardX + ((idx % n) + 0.5) * cell;
      const cy = layout.boardY + (Math.floor(idx / n) + 0.5) * cell;
      for (let i = 0; i < per; i++) {
        const a = Math.random() * TAU;
        const sp = 45 + Math.random() * 115;
        addSpark(
          cx + (Math.random() - 0.5) * cell * 0.5, cy + (Math.random() - 0.5) * cell * 0.5,
          Math.cos(a) * sp, Math.sin(a) * sp - 14,
          0.45 + Math.random() * 0.45, 1.8 + Math.random() * 2.6,
          Math.random() < 0.5 ? info.base : info.light,
          { glint: Math.random() < 0.4, gravity: 62, spin: 6 }
        );
      }
    }
    trimSparks();
  }

  function spawnSolveSparks() {
    const cell = layout.cell;
    const lit = [];
    for (let i = 0; i < target.length; i++) if (target[i] !== 0) lit.push(i);
    for (const idx of lit) {
      const info = MASK_INFO[target[idx]];
      const cx = layout.boardX + ((idx % n) + 0.5) * cell;
      const cy = layout.boardY + (Math.floor(idx / n) + 0.5) * cell;
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * TAU;
        const sp = 55 + Math.random() * 170;
        addSpark(
          cx + (Math.random() - 0.5) * cell * 0.5, cy + (Math.random() - 0.5) * cell * 0.5,
          Math.cos(a) * sp, Math.sin(a) * sp - 50,
          0.7 + Math.random() * 0.7, 2 + Math.random() * 3.4,
          Math.random() < 0.5 ? info.base : info.light,
          { glint: Math.random() < 0.45, gravity: 95, spin: 7 }
        );
      }
    }
    // A little extra celebration from the middle of the frame.
    const midX = layout.boardX + layout.boardSize / 2;
    const midY = layout.boardY + layout.boardSize / 2;
    const palette = ['#ffd98e', '#ff9bac', '#8cf0c8', '#b9a4ff', '#fff3d6', '#6fe4e0', '#ff8fbf'];
    for (let i = 0; i < 28; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      const sp = 140 + Math.random() * 290;
      addSpark(
        midX + (Math.random() - 0.5) * layout.boardSize * 0.35, midY + (Math.random() - 0.5) * layout.boardSize * 0.25,
        Math.cos(a) * sp, Math.sin(a) * sp,
        1 + Math.random() * 0.8, 2.4 + Math.random() * 3.2,
        palette[randInt(0, palette.length - 1)],
        { glint: Math.random() < 0.55, gravity: 160, spin: 9 }
      );
    }
    trimSparks();
  }

  function updateSparks(dt) {
    if (!sparks.length) return;
    const damping = Math.exp(-1.35 * dt);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.vx *= damping;
      s.vy = s.vy * damping + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vr * dt;
    }
  }

  /* ---------- Drawing helpers ---------- */

  function roundRectPath(x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function fillRoundRect(x, y, w, h, r, fill) {
    roundRectPath(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function strokeRoundRect(x, y, w, h, r, stroke, lw) {
    roundRectPath(x, y, w, h, r);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw || 1;
    ctx.stroke();
  }

  function drawGlint(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = i * Math.PI / 4;
      const rr = i % 2 === 0 ? size : size * 0.3;
      const px = Math.cos(ang) * rr;
      const py = Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* ---------- Background and rose window ---------- */

  const DUST = [];
  for (let i = 0; i < 46; i++) {
    DUST.push({
      x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8,
      sp: 0.006 + Math.random() * 0.016, ph: Math.random() * TAU,
      a: 0.16 + Math.random() * 0.34, hue: i % 4,
    });
  }
  const DUST_COLORS = ['255,223,160', '190,176,255', '140,235,210', '255,180,196'];

  function drawBackground(time) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#060716');
    g.addColorStop(0.52, '#0b0a23');
    g.addColorStop(1, '#130e2b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const R = Math.max(W, H);
    const glows = [
      { x: W * 0.2 + Math.sin(time * 0.07) * W * 0.05, y: H * 0.22 + Math.cos(time * 0.09) * H * 0.04, r: R * 0.46, c: '255,150,80', a: 0.075 },
      { x: W * 0.82 + Math.cos(time * 0.06) * W * 0.045, y: H * 0.3 + Math.sin(time * 0.08) * H * 0.05, r: R * 0.48, c: '118,96,255', a: 0.085 },
      { x: W * 0.52 + Math.sin(time * 0.05 + 1.5) * W * 0.1, y: H * 0.9, r: R * 0.5, c: '48,196,154', a: 0.055 },
    ];
    for (const gl of glows) {
      const rg = ctx.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
      rg.addColorStop(0, 'rgba(' + gl.c + ',' + gl.a + ')');
      rg.addColorStop(0.55, 'rgba(' + gl.c + ',' + (gl.a * 0.4) + ')');
      rg.addColorStop(1, 'rgba(' + gl.c + ',0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }

    const dim = state === 'menu' || state === 'map' ? 1 : 0.62;
    for (const d of DUST) {
      const x = wrap01(d.x + time * d.sp * 0.22) * W;
      const y = wrap01(d.y - time * d.sp * 0.16 + Math.sin(time * 0.25 + d.ph) * 0.008) * H;
      const a = d.a * dim * (0.55 + 0.45 * Math.sin(time * 0.85 + d.ph));
      if (a <= 0.01) continue;
      ctx.fillStyle = 'rgba(' + DUST_COLORS[d.hue] + ',' + a + ')';
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, TAU);
      ctx.fill();
    }
  }

  function drawRose(time, outerAlpha) {
    let cx; let cy; let R;
    if (W > 820 && W > H * 1.05) {
      cx = W * 0.735; cy = H * 0.5; R = Math.min(W * 0.225, H * 0.345);
    } else {
      cx = W * 0.5; cy = Math.max(H * 0.26, 200); R = Math.min(W * 0.36, H * 0.19, 165);
    }
    const seqOuter = [1, 4, 3, 2, 6, 5, 7, 3, 4, 1, 5, 2, 6, 3, 7, 4, 2, 5];
    const seqMid = [3, 1, 5, 2, 6, 4, 7, 2, 3, 6, 1, 4];
    const seqInner = [1, 2, 3, 4, 2, 5, 3, 1];

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = outerAlpha;

    // Halo and dark backing disc.
    let rg = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.75);
    rg.addColorStop(0, 'rgba(255,205,140,0.24)');
    rg.addColorStop(0.45, 'rgba(150,120,255,0.1)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.75, 0, TAU); ctx.fill();

    ctx.fillStyle = 'rgba(8,8,26,0.84)';
    ctx.beginPath(); ctx.arc(0, 0, R * 1.03, 0, TAU); ctx.fill();

    function sectorRing(seq, rIn, rOut, segs, rotation, ringIndex) {
      const step = TAU / segs;
      const gap = step * 0.055;
      for (let i = 0; i < segs; i++) {
        const pulse = 0.86 + 0.14 * Math.sin(time * 0.7 + i * 1.3 + ringIndex * 2.1);
        const a0 = rotation + i * step + gap / 2;
        const a1 = rotation + (i + 1) * step - gap / 2;
        const mask = seq[i % seq.length];
        const info = MASK_INFO[mask];
        const alpha = 0.72 * pulse;
        ctx.beginPath();
        ctx.arc(0, 0, rOut, a0, a1);
        ctx.arc(0, 0, rIn, a1, a0, true);
        ctx.closePath();
        const sg = ctx.createRadialGradient(0, 0, rIn, 0, 0, rOut);
        sg.addColorStop(0, rgba(info.light, alpha * 0.92));
        sg.addColorStop(0.38, rgba(info.base, alpha));
        sg.addColorStop(1, rgba(info.base, alpha * 0.68));
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(6,6,20,0.94)';
        ctx.lineWidth = Math.max(1.8, R * 0.024);
        ctx.stroke();
        // Thin inner highlight across each pane.
        ctx.beginPath();
        ctx.arc(0, 0, (rIn + rOut) / 2, a0 + 0.035, a1 - 0.035);
        ctx.strokeStyle = rgba(info.light, alpha * 0.26);
        ctx.lineWidth = Math.max(1, R * 0.011);
        ctx.stroke();
      }
    }

    sectorRing(seqOuter, R * 0.74, R * 0.965, 18, time * 0.022, 0);
    sectorRing(seqMid, R * 0.46, R * 0.715, 12, -time * 0.032, 1);
    sectorRing(seqInner, R * 0.215, R * 0.44, 8, time * 0.05, 2);

    // Lead rings.
    ctx.strokeStyle = 'rgba(255,225,170,0.3)';
    ctx.lineWidth = Math.max(1.4, R * 0.012);
    for (const rr of [R * 0.42, R * 0.725, R * 0.985, R * 1.045]) {
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(6,6,20,0.9)';
    ctx.lineWidth = Math.max(2, R * 0.03);
    for (const rr of [R * 0.205, R * 0.45, R * 0.73]) {
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
    }

    // Inner flower.
    ctx.save();
    ctx.rotate(-time * 0.05);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * TAU / 8);
      const pg = ctx.createLinearGradient(0, 0, 0, -R * 0.2);
      pg.addColorStop(0, 'rgba(255,241,189,0.92)');
      pg.addColorStop(1, 'rgba(255,150,110,0.78)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.118, R * 0.043, R * 0.093, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(8,8,24,0.88)';
      ctx.lineWidth = Math.max(1.4, R * 0.02);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.055, 0, TAU);
    ctx.fillStyle = '#fff3d4';
    ctx.shadowColor = 'rgba(255,220,150,0.9)';
    ctx.shadowBlur = R * 0.2;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Twinkling motes around the rose.
    for (let i = 0; i < 14; i++) {
      const ang = i * 2.399 + i * 0.37;
      const rad = R * (1.1 + 0.17 * ((i * 7) % 5) / 5);
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad * 0.92;
      const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.1 + i * 1.9));
      drawGlint(x, y, R * (0.018 + (i % 3) * 0.007), 'rgba(255,236,192,' + tw + ')');
    }

    ctx.restore();
  }

  /* ---------- Drawing the puzzle ---------- */

  function drawBoard(time, effMasks) {
    const cell = layout.cell;
    const bx = layout.boardX;
    const by = layout.boardY;
    const bs = layout.boardSize;
    const gap = Math.max(2, cell * 0.055);
    const inset = gap / 2;
    const ts = cell - gap;
    const rad = Math.max(3, ts * 0.14);
    const framePad = 12;
    const frameRad = Math.min(26, cell * 0.32);

    // Soft spotlight behind the window.
    const halo = ctx.createRadialGradient(bx + bs / 2, by + bs / 2, bs * 0.18, bx + bs / 2, by + bs / 2, bs * 0.88);
    halo.addColorStop(0, 'rgba(255,190,120,0.075)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(bx - bs * 0.4, by - bs * 0.4, bs * 1.8, bs * 1.8);

    // Heavy lead frame.
    ctx.save();
    ctx.shadowColor = 'rgba(255,170,90,0.2)';
    ctx.shadowBlur = 42;
    fillRoundRect(bx - framePad, by - framePad, bs + framePad * 2, bs + framePad * 2, frameRad, 'rgba(9,8,27,0.9)');
    ctx.restore();
    strokeRoundRect(bx - framePad, by - framePad, bs + framePad * 2, bs + framePad * 2, frameRad, 'rgba(255,224,170,0.28)', 1.5);
    strokeRoundRect(bx - 5, by - 5, bs + 10, bs + 10, Math.max(8, frameRad - 5), 'rgba(255,255,255,0.055)', 1);
    // Corner rivets.
    for (const [rx, ry] of [[bx - framePad + 9, by - framePad + 9], [bx + bs + framePad - 9, by - framePad + 9], [bx - framePad + 9, by + bs + framePad - 9], [bx + bs + framePad - 9, by + bs + framePad - 9]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, TAU);
      ctx.fillStyle = 'rgba(255,225,170,0.38)';
      ctx.fill();
    }

    const now = performance.now();
    const flashOn = invalidFlash && now < invalidFlash.until;

    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const idx = row * n + col;
        const x = bx + col * cell + inset;
        const y = by + row * cell + inset;
        const m = effMasks[idx];
        const tg = target[idx];

        if (m === 0) {
          if (tg !== 0) {
            const info = MASK_INFO[tg];
            const gg = ctx.createLinearGradient(x, y, x + ts, y + ts);
            gg.addColorStop(0, rgba(info.base, 0.27));
            gg.addColorStop(1, rgba(info.base, 0.105));
            fillRoundRect(x, y, ts, ts, rad, gg);
            strokeRoundRect(x, y, ts, ts, rad, rgba(info.light, 0.34), 1);
            ctx.beginPath();
            ctx.arc(x + ts / 2, y + ts / 2, Math.max(1.4, ts * 0.045), 0, TAU);
            ctx.fillStyle = rgba(info.light, 0.7);
            ctx.fill();
          } else {
            fillRoundRect(x, y, ts, ts, rad, 'rgba(255,255,255,0.032)');
            strokeRoundRect(x, y, ts, ts, rad, 'rgba(255,255,255,0.045)', 1);
          }
          if (flashOn && invalidFlash.cells.has(idx)) {
            strokeRoundRect(x + 1, y + 1, ts - 2, ts - 2, rad, 'rgba(255,95,120,0.95)', 2.5);
          }
          continue;
        }

        const info = MASK_INFO[m];
        const matched = m === tg;

        // Lit glass tile.
        ctx.save();
        ctx.shadowColor = rgba(info.base, matched ? 0.55 : 0.32);
        ctx.shadowBlur = cell * (matched ? 0.24 : 0.15);
        const g = ctx.createLinearGradient(x, y, x + ts, y + ts);
        g.addColorStop(0, rgba(info.light, matched ? 0.97 : 0.86));
        g.addColorStop(0.42, rgba(info.base, 0.96));
        g.addColorStop(1, rgba(info.base, 0.8));
        fillRoundRect(x, y, ts, ts, rad, g);
        ctx.restore();

        // Gloss and rim.
        const gloss = ctx.createLinearGradient(x, y, x + ts * 0.55, y + ts * 0.8);
        gloss.addColorStop(0, 'rgba(255,255,255,0.34)');
        gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
        fillRoundRect(x, y, ts, ts, rad, gloss);
        strokeRoundRect(x + 0.75, y + 0.75, ts - 1.5, ts - 1.5, Math.max(2, rad - 0.5), matched ? 'rgba(255,255,255,0.74)' : 'rgba(255,255,255,0.22)', matched ? 1.5 : 1);

        if (matched) {
          const tw = 0.34 + 0.32 * Math.sin(time * 2.2 + idx * 1.7);
          drawGlint(x + ts * 0.77, y + ts * 0.24, ts * 0.115, 'rgba(255,255,255,' + tw + ')');
        } else if (tg !== 0) {
          // A pip shows the color this cell still needs.
          const tinfo = MASK_INFO[tg];
          const px = x + ts - ts * 0.185;
          const py = y + ts * 0.185;
          const pr = Math.max(2.6, ts * 0.098);
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.65)';
          ctx.shadowBlur = 4;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, TAU);
          ctx.fillStyle = rgba(tinfo.base, 0.98);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = Math.max(1, ts * 0.024);
          ctx.strokeStyle = 'rgba(8,8,22,0.88)';
          ctx.stroke();
          ctx.restore();
          strokeRoundRect(x + 2, y + 2, ts - 4, ts - 4, Math.max(2, rad - 1), rgba(tinfo.light, 0.5), 1);
        } else {
          // This cell should stay dark.
          strokeRoundRect(x + 2, y + 2, ts - 4, ts - 4, Math.max(2, rad - 1), 'rgba(255,120,140,0.55)', 1);
        }

        if (flashOn && invalidFlash.cells.has(idx)) {
          strokeRoundRect(x + 1, y + 1, ts - 2, ts - 2, rad, 'rgba(255,95,120,0.95)', 2.5);
        }
      }
    }

    // Outline the active piece so the Turn button has an obvious target.
    if (activeId !== null && !(drag && drag.moved)) {
      const p = pieces.find((x) => x.id === activeId);
      if (p && !p.inTray) {
        for (const c of shapeCells(p.shape, p.rot)) {
          const tx = p.x + c[0];
          const ty = p.y + c[1];
          if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
          strokeRoundRect(bx + tx * cell + inset - 1, by + ty * cell + inset - 1, ts + 2, ts + 2, rad + 1, 'rgba(255,244,220,0.68)', 1.6);
        }
      }
    }
  }

  function drawPieceGlass(shape, rot, color, originX, originY, cell, lifted) {
    const info = MASK_INFO[PRIMARY_BIT[color]];
    const gap = Math.max(1.5, cell * 0.085);
    const ts = cell - gap;
    const inset = gap / 2;
    const rad = Math.max(2, ts * 0.18);
    const cells = shapeCells(shape, rot);
    ctx.save();
    if (lifted) {
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 9;
    }
    for (const c of cells) {
      const x = originX + c[0] * cell + inset;
      const y = originY + c[1] * cell + inset;
      ctx.save();
      if (!lifted) {
        ctx.shadowColor = rgba(info.base, 0.34);
        ctx.shadowBlur = cell * 0.28;
      }
      const g = ctx.createLinearGradient(x, y, x + ts, y + ts);
      g.addColorStop(0, rgba(info.light, 0.98));
      g.addColorStop(0.42, rgba(info.base, 0.96));
      g.addColorStop(1, rgba(info.base, 0.8));
      fillRoundRect(x, y, ts, ts, rad, g);
      ctx.restore();

      const gloss = ctx.createLinearGradient(x, y, x + ts * 0.55, y + ts * 0.85);
      gloss.addColorStop(0, 'rgba(255,255,255,0.36)');
      gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
      fillRoundRect(x, y, ts, ts, rad, gloss);
      strokeRoundRect(x + 0.75, y + 0.75, ts - 1.5, ts - 1.5, Math.max(1.5, rad - 0.5), 'rgba(255,255,255,0.46)', 1.1);
    }
    ctx.restore();
  }

  function drawTray(time) {
    const tr = layout.tray;
    const c = layout.trayCell;
    const dragging = drag && drag.moved ? drag.piece : null;

    // Panel.
    fillRoundRect(tr.x, tr.y, tr.w, tr.h, 22, 'rgba(255,255,255,0.027)');
    ctx.save();
    ctx.setLineDash([5, 6]);
    strokeRoundRect(tr.x + 0.75, tr.y + 0.75, tr.w - 1.5, tr.h - 1.5, 21, 'rgba(255,255,255,0.09)', 1.2);
    ctx.restore();

    const left = pieces.filter((p) => p.inTray).length;
    ctx.save();
    ctx.font = '700 10px ' + UI_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(234,222,250,0.58)';
    const label = left > 0 ? 'LOOSE GLASS · ' + left + ' LEFT' : 'LOOSE GLASS';
    const labelX = tr.x + 16;
    const labelY = tr.y + 18;
    ctx.fillText(label, labelX, labelY);
    if (left === 0) {
      ctx.font = '600 12px ' + UI_FONT;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(234,222,250,0.36)';
      ctx.fillText('All pieces rest in the frame.', tr.x + tr.w / 2, tr.y + tr.h / 2 + 8);
    }
    ctx.restore();

    // Returning a placed piece to the tray is allowed.
    if (drag && drag.moved && drag.fromTray === false) {
      const cand = computeDropCandidate(drag);
      if (cand.trayDrop) {
        strokeRoundRect(tr.x + 1.5, tr.y + 1.5, tr.w - 3, tr.h - 3, 20, 'rgba(255,220,150,0.75)', 2);
      }
    }

    for (const p of pieces) {
      if (!p.inTray) continue;
      if (dragging && dragging.id === p.id) continue;
      const slot = layout.traySlots[p.id];
      if (activeId === p.id) {
        fillRoundRect(slot.x - 5, slot.y - 5, slot.w + 10, slot.h + 10, 13, 'rgba(255,240,210,0.075)');
        strokeRoundRect(slot.x - 5, slot.y - 5, slot.w + 10, slot.h + 10, 13, 'rgba(255,240,210,0.34)', 1.2);
      }
      const o = trayPieceOrigin(p);
      drawPieceGlass(p.shape, p.rot, p.color, o.x, o.y, o.cell, false);
    }
  }

  function drawDrag(time) {
    if (!drag || !drag.moved) return;
    const p = drag.piece;
    const cell = layout.cell;
    const cand = computeDropCandidate(drag);
    const gap = Math.max(2, cell * 0.055);
    const inset = gap / 2;
    const ts = cell - gap;
    const rad = Math.max(3, ts * 0.14);
    const eff = computeMasks(p.id);
    const bit = PRIMARY_BIT[p.color];

    if (cand.inBounds) {
      for (const rc of cand.cells) {
        const tx = rc[0];
        const ty = rc[1];
        const idx = ty * n + tx;
        const x = layout.boardX + tx * cell + inset;
        const y = layout.boardY + ty * cell + inset;
        if (cand.valid) {
          const newMask = eff[idx] | bit;
          const info = MASK_INFO[newMask];
          fillRoundRect(x, y, ts, ts, rad, rgba(info.base, 0.3));
          ctx.save();
          ctx.setLineDash([Math.max(4, cell * 0.11), Math.max(3, cell * 0.075)]);
          ctx.shadowColor = rgba(info.base, 0.5);
          ctx.shadowBlur = cell * 0.18;
          strokeRoundRect(x + 1.5, y + 1.5, ts - 3, ts - 3, Math.max(2, rad - 1), 'rgba(255,255,255,0.86)', 2);
          ctx.restore();
        } else {
          fillRoundRect(x, y, ts, ts, rad, 'rgba(255,95,120,0.16)');
          strokeRoundRect(x + 1, y + 1, ts - 2, ts - 2, Math.max(2, rad - 1), 'rgba(255,110,135,0.95)', 2);
        }
      }
    }

    const ox = drag.curX - drag.grabCellX * cell;
    const oy = drag.curY - drag.grabCellY * cell;
    // If the ghost is invalid, tint the dragged glass a little coral so the answer is clear at a glance.
    if (!(cand.inBounds && cand.valid) && !cand.trayDrop) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      drawPieceGlass(p.shape, p.rot, p.color, ox, oy, cell, true);
      ctx.restore();
      ctx.save();
      for (const rc of shapeCells(p.shape, p.rot)) {
        const x = ox + rc[0] * cell + inset;
        const y = oy + rc[1] * cell + inset;
        strokeRoundRect(x + 1, y + 1, ts - 2, ts - 2, Math.max(2, rad - 1), 'rgba(255,110,135,0.9)', 2);
      }
      ctx.restore();
    } else {
      drawPieceGlass(p.shape, p.rot, p.color, ox, oy, cell, true);
    }
  }

  function drawSparks() {
    if (!sparks.length) return;
    for (const s of sparks) {
      const a = clamp(s.life / (s.maxLife * 0.5), 0, 1);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      if (s.glint) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        drawGlint(0, 0, s.size * 2.0, s.color);
        ctx.restore();
      } else {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (0.6 + 0.4 * a), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function draw(time) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawBackground(time);

    if (state === 'menu' || state === 'map') {
      drawRose(time, state === 'menu' ? 1 : 0.55);
      return;
    }
    if (!level || !layout) return;

    const eff = drag && drag.moved ? computeMasks(drag.piece.id) : cellMasks;
    drawBoard(time, eff);
    drawTray(time);
    drawDrag(time);
    drawSparks();
  }

  /* ---------- Main loop ---------- */

  function loop(now) {
    window.requestAnimationFrame(loop);
    if (!lastFrame) lastFrame = now;
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 0.05);
    t += dt;

    if (state === 'playing' || state === 'won') updateSparks(dt);

    if (state === 'won' && !winShown) {
      winDelay -= dt;
      if (winDelay <= 0) presentWinModal();
    }

    draw(t);
  }

  /* ---------- Events ---------- */

  dom.canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  dom.canvas.addEventListener('contextmenu', onContextMenu);

  window.addEventListener('resize', () => {
    if (drag) drag = null;
    resize();
    if (state === 'playing' || state === 'paused' || state === 'won') updateHud();
  });

  window.addEventListener('blur', () => {
    if (drag) drag = null;
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state === 'playing') {
        if (winDelay > 0) return;
        e.preventDefault();
        pauseGame();
      } else if (state === 'paused') {
        e.preventDefault();
        resumeGame();
      } else if (state === 'map') {
        e.preventDefault();
        goMenu();
      }
      return;
    }

    const key = e.key.toLowerCase();
    if (key === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      toggleSound();
      return;
    }

    if (state === 'playing') {
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (winDelay > 0) return;
      if (key === 'r') {
        e.preventDefault();
        rotateActive();
      } else if (key === 'u' || key === 'z') {
        e.preventDefault();
        undo();
      }
    }
  });

  // Clicking or tapping anywhere is a good moment to wake the audio engine.
  document.addEventListener('pointerdown', () => {
    if (soundOn) Sound.ensure();
  }, { capture: true, passive: true });

  dom.btnMap.addEventListener('click', () => { blurActive(); openMap(); });
  dom.btnSound.addEventListener('click', () => { blurActive(); toggleSound(); });
  dom.btnUndo.addEventListener('click', () => { undo(); });
  dom.btnTurn.addEventListener('click', () => { rotateActive(); });
  dom.btnReset.addEventListener('click', () => { resetLevel(); });

  dom.btnContinue.addEventListener('click', () => {
    Sound.ensure();
    startLevel(nextPlayablePane());
  });
  dom.btnOpenMap.addEventListener('click', () => { openMap(); });
  dom.btnMapClose.addEventListener('click', () => { goMenu(); });

  dom.chapters.addEventListener('click', (e) => {
    const tile = e.target.closest ? e.target.closest('.level-tile') : null;
    if (!tile || tile.disabled) return;
    const lv = Number(tile.dataset.level);
    if (Number.isInteger(lv)) startLevel(lv);
  });

  dom.btnNext.addEventListener('click', () => { nextLevel(); });
  dom.btnReplay.addEventListener('click', () => { if (winInfo) startLevel(winInfo.level); });
  dom.btnWinMap.addEventListener('click', () => { openMap(); });

  dom.btnResume.addEventListener('click', () => { resumeGame(); });
  dom.btnRestart.addEventListener('click', () => { startLevel(levelNo); });
  dom.btnPauseMap.addEventListener('click', () => { openMap(); });

  /* ---------- Start ---------- */

  loadProgress();
  updateSoundButton();
  updateMenu();
  resize();
  state = 'menu';
  dom.app.dataset.screen = 'menu';
  window.requestAnimationFrame(loop);
})();
