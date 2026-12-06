(() => {
  'use strict';

  // --- Constants ---
  const COLS = 6;
  const VISIBLE_ROWS = 12;
  const HIDDEN_ROWS = 1;
  const TOTAL_ROWS = VISIBLE_ROWS + HIDDEN_ROWS; // 13 (row 0 hidden, row 1..12 visible)
  const DEATH_COL = 2;
  const DEATH_ROW = 1;
  const BEST_SCORE_KEY = 'neon_puyo_best_score_v1';

  const PUYO_COLORS = ['R', 'B', 'G', 'Y'];
  const PALETTE = {
    R: { main: '#fb7185', dark: '#be123c', light: '#fecdd3' },
    B: { main: '#38bdf8', dark: '#0369a1', light: '#bae6fd' },
    G: { main: '#4ade80', dark: '#15803d', light: '#bbf7d0' },
    Y: { main: '#facc15', dark: '#a16207', light: '#fef08a' },
    O: { main: '#94a3b8', dark: '#475569', light: '#e2e8f0' }, // Ojama
  };

  const ROT_OFFSETS = [
    [0, -1], // 0: Up
    [1, 0],  // 1: Right
    [0, 1],  // 2: Down
    [-1, 0], // 3: Left
  ];

  const CHAIN_POWER = [0, 0, 8, 16, 32, 64, 96, 128, 160, 192, 224, 256, 288];
  const COLOR_BONUS = [0, 0, 3, 6, 12, 24];

  const CHAIN_VOICES = [
    '',
    'ダイキストーム',
    'カズハストーム',
    'カズキストーム',
    'ユウコストーム',
    'ノブコストーム',
    'マサキストーム',
    'ネコノオバアチャンストーム',
    'ネコノオジイチャンストーム',
    'プロストーム',
  ];

  function getChainVoiceName(chain) {
    if (chain <= 0) return '';
    return CHAIN_VOICES[Math.min(chain, 9)];
  }

  let jaVoice = null;
  function loadJaVoice() {
    if (!('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;
    jaVoice =
      voices.find((v) => v.lang === 'ja-JP' && /Google|Kyoko|O-Ren|Nanami|Haruka/i.test(v.name)) ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ja')) ||
      null;
  }
  if ('speechSynthesis' in window) {
    loadJaVoice();
    window.speechSynthesis.onvoiceschanged = loadJaVoice;
  }

  function speakChainVoice(chain) {
    if (!soundEnabled || !('speechSynthesis' in window)) return;
    const text = getChainVoiceName(chain);
    if (!text) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ja-JP';
      if (jaVoice) utter.voice = jaVoice;
      utter.rate = Math.min(1.45, 1.2 + chain * 0.03);
      utter.pitch = Math.min(1.5, 1.05 + (chain - 1) * 0.06);
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  // --- Seeded PRNG (Mulberry32) for identical piece order in VS ---
  let rngState = Date.now() >>> 0;
  function seedRng(seed) {
    rngState = (seed >>> 0) || 1;
  }
  function nextRand() {
    rngState |= 0;
    rngState = (rngState + 0x6D2B79F5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // --- DOM Elements ---
  const boardWrapper = document.getElementById('board-wrapper');
  const boardCanvas = document.getElementById('board-canvas');
  const ctx = boardCanvas.getContext('2d');
  const nextCanvas = document.getElementById('next-canvas');
  const nextCtx = nextCanvas.getContext('2d');

  const ojamaTray = document.getElementById('ojama-tray');
  const scoreEl = document.getElementById('score');
  const maxChainEl = document.getElementById('max-chain');
  const bestBox = document.getElementById('best-box');
  const bestScoreEl = document.getElementById('best-score');
  const rivalsPanel = document.getElementById('rivals-panel');
  const floatingTextEl = document.getElementById('floating-text');
  const countdownTextEl = document.getElementById('countdown-text');

  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySubtitle = document.getElementById('overlay-subtitle');
  const overlayScoreBox = document.getElementById('overlay-score-box');
  const finalRow1Label = document.getElementById('final-row1-label');
  const finalRow2Label = document.getElementById('final-row2-label');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');

  const btnStart = document.getElementById('btn-start');
  const btnVsOpen = document.getElementById('btn-vs-open');
  const btnVsTop = document.getElementById('btn-vs-top');
  const btnRematch = document.getElementById('btn-rematch');
  const btnRestart = document.getElementById('btn-restart');
  const btnLeaveVs = document.getElementById('btn-leave-vs');
  const btnBgm = document.getElementById('btn-bgm');
  const btnSound = document.getElementById('btn-sound');
  const btnPause = document.getElementById('btn-pause');

  // VS Lobby Modal Elements
  const vsModal = document.getElementById('vs-modal');
  const btnVsClose = document.getElementById('btn-vs-close');
  const vsViewMenu = document.getElementById('vs-view-menu');
  const vsViewWait = document.getElementById('vs-view-wait');
  const inputPlayerName = document.getElementById('input-player-name');
  const btnCreateRoom = document.getElementById('btn-create-room');
  const inputRoomCode = document.getElementById('input-room-code');
  const btnJoinRoom = document.getElementById('btn-join-room');
  const displayRoomCode = document.getElementById('display-room-code');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const btnShareLink = document.getElementById('btn-share-link');
  const rosterCountEl = document.getElementById('roster-count');
  const rosterListEl = document.getElementById('roster-list');
  const btnHostStart = document.getElementById('btn-host-start');
  const guestWaitHint = document.getElementById('guest-wait-hint');
  const btnCancelRoom = document.getElementById('btn-cancel-room');
  const vsStatusEl = document.getElementById('vs-status');

  // --- Audio & Retro BGM ---
  let audioCtx = null;
  let soundEnabled = true;
  let bgmEnabled = true;

  function ensureAudio(ignoreSfxMute = false) {
    if (!ignoreSfxMute && !soundEnabled) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  const bgm = window.PuyoBGM ? new window.PuyoBGM(() => ensureAudio(true)) : null;

  function playTone(freq, duration, type = 'sine', volume = 0.09, endFreq = null) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const sfx = {
    move: () => playTone(340, 0.032, 'sine', 0.06, 300),
    rotate: () => playTone(480, 0.05, 'triangle', 0.09, 720),
    drop: () => playTone(200, 0.06, 'triangle', 0.1, 110),
    chain: (n) => {
      const scale = [523, 587, 659, 698, 784, 880, 987, 1046, 1174, 1318];
      const base = scale[Math.min(scale.length - 1, Math.max(0, n - 1))];
      playTone(base, 0.14, 'square', 0.09, base * 1.12);
      setTimeout(() => playTone(base * 1.25, 0.16, 'triangle', 0.1), 55);
    },
    offset: () => {
      playTone(660, 0.06, 'triangle', 0.1, 990);
      setTimeout(() => playTone(990, 0.09, 'sine', 0.1, 1320), 45);
    },
    attack: () => {
      playTone(540, 0.08, 'square', 0.09, 860);
      setTimeout(() => playTone(860, 0.12, 'square', 0.09, 1180), 65);
    },
    ojamaDrop: () => {
      playTone(130, 0.16, 'sawtooth', 0.11, 55);
      setTimeout(() => playTone(95, 0.14, 'triangle', 0.12, 48), 70);
    },
    allClear: () => {
      [523, 659, 784, 1046, 1318].forEach((f, i) => {
        setTimeout(() => playTone(f, 0.14, 'square', 0.09), i * 60);
      });
    },
    beep: (high = false) => playTone(high ? 880 : 440, high ? 0.24 : 0.11, 'square', 0.1),
    win: () => {
      [523, 659, 784, 1046, 784, 1046].forEach((f, i) => {
        setTimeout(() => playTone(f, i === 5 ? 0.32 : 0.12, 'square', 0.11), i * 85);
      });
    },
    lose: () => {
      [392, 349, 311, 261, 196].forEach((f, i) => {
        setTimeout(() => playTone(f, 0.18, 'sawtooth', 0.1), i * 110);
      });
    },
  };

  function vibrate(ms) {
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch (_) {}
    }
  }

  // --- Game State ---
  let mode = 'solo'; // 'solo' | 'vs'
  let state = 'idle'; // 'idle' | 'countdown' | 'playing' | 'paused' | 'spectating' | 'gameover'
  let phase = 'control'; // 'control' | 'gravity' | 'popping'

  let board = [];
  let nextQueue = [];
  let active = null; // { x, y, rot, c1, c2 }
  let poppingCells = [];
  let phaseTimer = 0;

  let score = 0;
  let bestScore = Number(localStorage.getItem(BEST_SCORE_KEY) || 0);
  let maxChain = 0;
  let currentChain = 0;
  let pendingOjama = 0;
  let ojamaRemainder = 0;
  let totalPairsDropped = 0;

  let lastRotateFailTime = 0;
  let lastRotateDir = 0;
  let dropAccumulator = 0;
  let lockTimer = 0;
  let lastTime = 0;
  let lastSyncTime = 0;
  let particles = [];
  let floatTimeout = null;
  let countdownTimers = [];
  let currentInviteUrl = '';

  // Rival DOM & canvases map: playerId -> { card, canvas, ctx, winsEl, koBadge, grid }
  const rivalViews = new Map();

  let cellSize = 36;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // --- 4-Player Multiplayer Client ---
  const mp = new window.PuyoMultiplayer({
    onStatus: (msg) => setVsStatus(msg, false),
    onError: (msg) => {
      setVsStatus(msg, true);
      showVsMenuView();
    },
    onRoomReady: ({ roomCode, inviteUrl, isHost, players }) => {
      currentInviteUrl = inviteUrl;
      displayRoomCode.textContent = roomCode;
      vsViewMenu.classList.add('hidden');
      vsViewWait.classList.remove('hidden');
      if (navigator.share) btnShareLink.classList.remove('hidden');
      btnHostStart.classList.toggle('hidden', !isHost);
      guestWaitHint.classList.toggle('hidden', isHost);
      setVsStatus(isHost ? '友だちが参加するのを待っています...' : 'ルームに参加しました！', false);
      renderRoster(players);
    },
    onRoster: (players) => {
      renderRoster(players);
      if (mode === 'vs') {
        syncRivalCards(players);
      }
    },
    onMessage: (data) => handleMultiplayerMessage(data),
    onDisconnect: (reason) => {
      if (mode === 'vs' || !vsModal.classList.contains('hidden')) {
        clearCountdownTimers();
        bgm?.stop();
        closeVsModal();
        state = 'gameover';
        showOverlay('DISCONNECTED', reason || '接続が切れました', false, 'vs-disconnected');
      }
    },
  });

  function renderRoster(players) {
    rosterCountEl.textContent = `${players.length} / 4`;
    rosterListEl.innerHTML = '';
    players.forEach((p) => {
      const li = document.createElement('li');
      li.className = 'roster-item';
      const left = document.createElement('span');
      left.textContent = p.name + (p.id === mp.myId ? ' (あなた)' : '');
      const right = document.createElement('span');
      right.className = 'roster-tag';
      right.textContent = p.isHost ? 'HOST' : `★${p.wins}`;
      li.appendChild(left);
      li.appendChild(right);
      rosterListEl.appendChild(li);
    });

    if (mp.isHost) {
      btnHostStart.disabled = players.length < 2;
      btnHostStart.textContent =
        players.length >= 2
          ? `${players.length}人で対戦スタート！`
          : '2人以上で対戦スタート！';
    }
  }

  function syncRivalCards(players) {
    const rivals = players.filter((p) => p.id !== mp.myId);
    const keepIds = new Set(rivals.map((r) => r.id));

    for (const [id, view] of rivalViews.entries()) {
      if (!keepIds.has(id)) {
        view.card.remove();
        rivalViews.delete(id);
      }
    }

    rivals.forEach((r) => {
      let view = rivalViews.get(r.id);
      if (!view) {
        const card = document.createElement('div');
        card.className = 'rival-card';

        const header = document.createElement('div');
        header.className = 'rival-header';
        const nameEl = document.createElement('span');
        nameEl.className = 'rival-name';
        nameEl.textContent = r.name;
        const winsEl = document.createElement('span');
        winsEl.className = 'rival-wins';
        winsEl.textContent = `★${r.wins}`;
        header.appendChild(nameEl);
        header.appendChild(winsEl);

        const canvas = document.createElement('canvas');
        canvas.className = 'rival-canvas';
        canvas.width = 48 * dpr;
        canvas.height = 96 * dpr;
        const rCtx = canvas.getContext('2d');
        rCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const koBadge = document.createElement('div');
        koBadge.className = 'rival-ko-badge hidden';
        koBadge.textContent = 'KO';

        card.appendChild(header);
        card.appendChild(canvas);
        card.appendChild(koBadge);
        rivalsPanel.appendChild(card);

        view = {
          card,
          canvas,
          ctx: rCtx,
          nameEl,
          winsEl,
          koBadge,
          grid: '.'.repeat(COLS * VISIBLE_ROWS),
        };
        rivalViews.set(r.id, view);
      }
      view.nameEl.textContent = r.name;
      view.winsEl.textContent = `★${r.wins}`;
      view.card.classList.toggle('ko', !r.alive);
      view.koBadge.classList.toggle('hidden', r.alive);
    });
  }

  function handleMultiplayerMessage(data) {
    switch (data.type) {
      case 'start':
        closeVsModal();
        enterVsMode(data.players || mp.players);
        startVsCountdown(data.seed || Date.now());
        break;

      case 'state': {
        const view = rivalViews.get(data.from);
        if (view && typeof data.grid === 'string' && data.grid.length === COLS * VISIBLE_ROWS) {
          view.grid = data.grid;
          drawRivalBoard(view);
        }
        break;
      }

      case 'attack': {
        const count = Number(data.count) || 0;
        if (count > 0 && state === 'playing') {
          pendingOjama += count;
          updateOjamaTray();
          vibrate(18);
        }
        break;
      }

      case 'player_ko':
        if (data.players) syncRivalCards(data.players);
        break;

      case 'match_end': {
        clearCountdownTimers();
        bgm?.stop();
        if (data.players) syncRivalCards(data.players);
        const iWon = data.winnerId === mp.myId;
        state = 'gameover';
        if (iWon) {
          sfx.win();
          vibrate([30, 40, 30, 40, 70]);
        }
        showVsResult(iWon, data.winnerName);
        break;
      }
    }
  }

  // --- Board & Piece Helpers ---
  function createEmptyBoard() {
    return Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
  }

  function randomPair() {
    const c1 = PUYO_COLORS[Math.floor(nextRand() * PUYO_COLORS.length)];
    const c2 = PUYO_COLORS[Math.floor(nextRand() * PUYO_COLORS.length)];
    return { c1, c2 };
  }

  function ensureNextQueue() {
    while (nextQueue.length < 3) {
      nextQueue.push(randomPair());
    }
  }

  function getSubPos(pair) {
    const [dx, dy] = ROT_OFFSETS[pair.rot];
    return { x: pair.x + dx, y: pair.y + dy };
  }

  function isOccupied(x, y) {
    if (x < 0 || x >= COLS || y >= TOTAL_ROWS) return true;
    if (y < 0) return false;
    return board[y][x] !== null;
  }

  function canPlacePair(x, y, rot) {
    const [dx, dy] = ROT_OFFSETS[rot];
    return !isOccupied(x, y) && !isOccupied(x + dx, y + dy);
  }

  function spawnPair() {
    ensureNextQueue();
    const pair = nextQueue.shift();
    ensureNextQueue();

    if (board[DEATH_ROW][DEATH_COL] !== null) {
      triggerBatankyu();
      return;
    }

    active = {
      x: DEATH_COL,
      y: DEATH_ROW,
      rot: 0,
      c1: pair.c1,
      c2: pair.c2,
    };
    phase = 'control';
    dropAccumulator = 0;
    lockTimer = 0;
    totalPairsDropped++;
    updateBgmUrgency();
    drawNextCanvas();
  }

  function getDropInterval() {
    return Math.max(180, 680 - Math.min(420, totalPairsDropped * 8));
  }

  function isPairGrounded() {
    if (!active) return false;
    const sub = getSubPos(active);
    return isOccupied(active.x, active.y + 1) || isOccupied(sub.x, sub.y + 1);
  }

  // --- Player Controls ---
  function moveHorizontal(dx) {
    if (state !== 'playing' || phase !== 'control' || !active) return false;
    if (canPlacePair(active.x + dx, active.y, active.rot)) {
      active.x += dx;
      sfx.move();
      return true;
    }
    return false;
  }

  function softDrop() {
    if (state !== 'playing' || phase !== 'control' || !active) return false;
    if (canPlacePair(active.x, active.y + 1, active.rot)) {
      active.y += 1;
      score += 1;
      dropAccumulator = 0;
      updateHUD();
      return true;
    } else {
      lockActivePair();
      return false;
    }
  }

  function quickDrop() {
    if (state !== 'playing' || phase !== 'control' || !active) return;
    let moved = 0;
    while (canPlacePair(active.x, active.y + 1, active.rot)) {
      active.y += 1;
      moved++;
    }
    score += moved * 2;
    updateHUD();
    sfx.drop();
    vibrate(12);
    lockActivePair();
  }

  function rotatePair(dir) {
    if (state !== 'playing' || phase !== 'control' || !active) return false;
    const newRot = (active.rot + (dir > 0 ? 1 : 3)) % 4;
    const [dx, dy] = ROT_OFFSETS[newRot];

    // Standard kicks: in-place, push opposite horizontal, push up
    const kicks = [
      [0, 0],
      [-dx, 0],
      [0, -1],
      [-dx, -1],
    ];

    for (const [kx, ky] of kicks) {
      if (canPlacePair(active.x + kx, active.y + ky, newRot)) {
        active.x += kx;
        active.y += ky;
        active.rot = newRot;
        sfx.rotate();
        return true;
      }
    }

    // Quick Turn (180° flip when trapped between walls/stacks)
    const now = performance.now();
    if (now - lastRotateFailTime < 400 && lastRotateDir === dir) {
      const flipRot = (active.rot + 2) % 4;
      const flipKicks = [[0, 0], [0, -1], [0, 1]];
      for (const [kx, ky] of flipKicks) {
        if (canPlacePair(active.x + kx, active.y + ky, flipRot)) {
          active.x += kx;
          active.y += ky;
          active.rot = flipRot;
          lastRotateFailTime = 0;
          sfx.rotate();
          return true;
        }
      }
    }
    lastRotateFailTime = now;
    lastRotateDir = dir;
    return false;
  }

  function lockActivePair() {
    if (!active) return;
    const sub = getSubPos(active);
    if (active.y >= 0 && active.y < TOTAL_ROWS) {
      board[active.y][active.x] = active.c1;
    }
    if (sub.y >= 0 && sub.y < TOTAL_ROWS) {
      board[sub.y][sub.x] = active.c2;
    }
    active = null;
    currentChain = 0;
    phase = 'gravity';
    phaseTimer = 45;
    sfx.drop();
    sendBoardSnapshot(true);
  }

  // --- Gravity, Chigiri & Chain Engine ---
  function stepGravityOnce() {
    let moved = false;
    for (let r = TOTAL_ROWS - 2; r >= 0; r--) {
      for (let c = 0; c < COLS; c++) {
        if (board[r][c] !== null && board[r + 1][c] === null) {
          board[r + 1][c] = board[r][c];
          board[r][c] = null;
          moved = true;
        }
      }
    }
    return moved;
  }

  function findPopGroups() {
    const visited = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(false));
    const groups = [];

    for (let r = HIDDEN_ROWS; r < TOTAL_ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const color = board[r][c];
        if (!color || color === 'O' || visited[r][c]) continue;

        const stack = [[r, c]];
        const cells = [];
        visited[r][c] = true;

        while (stack.length > 0) {
          const [cr, cc] = stack.pop();
          cells.push([cr, cc]);
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (const [dr, dc] of dirs) {
            const nr = cr + dr;
            const nc = cc + dc;
            if (nr >= HIDDEN_ROWS && nr < TOTAL_ROWS && nc >= 0 && nc < COLS && !visited[nr][nc] && board[nr][nc] === color) {
              visited[nr][nc] = true;
              stack.push([nr, nc]);
            }
          }
        }

        if (cells.length >= 4) {
          groups.push({ color, cells });
        }
      }
    }
    return groups;
  }

  function resolveAfterGravity() {
    const groups = findPopGroups();
    if (groups.length > 0) {
      currentChain++;
      if (currentChain > maxChain) maxChain = currentChain;

      const toPop = new Map();
      const colorsSet = new Set();
      let groupBonus = 0;
      let totalCleared = 0;

      groups.forEach((g) => {
        colorsSet.add(g.color);
        totalCleared += g.cells.length;
        groupBonus += g.cells.length >= 11 ? 10 : Math.max(0, g.cells.length - 3);
        g.cells.forEach(([r, c]) => toPop.set(`${r},${c}`, [r, c]));
      });

      // Official Puyo rule: ONLY Ojama directly adjacent (up/down/left/right) to a popping colored puyo pops.
      // Snapshot colored cells first so Ojama never chains into other Ojama!
      const coloredCells = Array.from(toPop.values());
      for (const [r, c] of coloredCells) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= HIDDEN_ROWS && nr < TOTAL_ROWS && nc >= 0 && nc < COLS && board[nr][nc] === 'O') {
            const key = `${nr},${nc}`;
            if (!toPop.has(key)) {
              toPop.set(key, [nr, nc]);
            }
          }
        }
      }

      poppingCells = Array.from(toPop.values());
      spawnPopParticles(poppingCells);

      // Authentic Puyo scoring & Ojama calculation
      const cp = CHAIN_POWER[Math.min(CHAIN_POWER.length - 1, currentChain)];
      const cb = COLOR_BONUS[Math.min(COLOR_BONUS.length - 1, colorsSet.size)];
      const mult = Math.max(1, cp + cb + groupBonus);
      const gained = totalCleared * 10 * mult;
      score += gained;

      // Custom Chain Voice & Floating Text
      const voiceName = getChainVoiceName(currentChain);
      let label = `${currentChain}連鎖\n${voiceName}!`;

      if (mode === 'vs') {
        const totalPoints = gained + ojamaRemainder;
        const ojamaGen = Math.floor(totalPoints / 70);
        ojamaRemainder = totalPoints % 70;

        if (ojamaGen > 0) {
          const offset = Math.min(pendingOjama, ojamaGen);
          pendingOjama -= offset;
          updateOjamaTray();

          const sendCount = ojamaGen - offset;
          if (sendCount > 0) {
            mp.sendAttack(sendCount);
            sfx.attack();
            label = `${currentChain}連鎖 +${sendCount}\n${voiceName}!`;
          } else if (offset > 0) {
            sfx.offset();
            label = `${currentChain}連鎖 相殺!\n${voiceName}!`;
          }
        }
      }

      sfx.chain(currentChain);
      speakChainVoice(currentChain);
      vibrate(currentChain >= 3 ? [20, 25, 30] : 16);
      showFloatingText(label);
      updateHUD();

      phase = 'popping';
      phaseTimer = 270;
      return;
    }

    // No more chains! Check All Clear
    if (currentChain > 0 && isBoardEmpty()) {
      score += 2100;
      sfx.allClear();
      showFloatingText('全消し!! ALL CLEAR!');
      if (mode === 'vs') {
        const bonus = 30;
        const offset = Math.min(pendingOjama, bonus);
        pendingOjama -= offset;
        updateOjamaTray();
        if (bonus - offset > 0) mp.sendAttack(bonus - offset);
      }
      updateHUD();
    }

    // Drop incoming Ojama if player did NOT chain this turn
    if (mode === 'vs' && currentChain === 0 && pendingOjama > 0) {
      dropIncomingOjama();
      phase = 'gravity';
      phaseTimer = 50;
      return;
    }

    sendBoardSnapshot(true);

    if (board[DEATH_ROW][DEATH_COL] !== null) {
      triggerBatankyu();
    } else {
      spawnPair();
    }
  }

  function finishPopping() {
    for (const [r, c] of poppingCells) {
      board[r][c] = null;
    }
    poppingCells = [];
    sendBoardSnapshot(true);
    phase = 'gravity';
    phaseTimer = 60;
  }

  function isBoardEmpty() {
    for (let r = HIDDEN_ROWS; r < TOTAL_ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (board[r][c] !== null) return false;
      }
    }
    return true;
  }

  function dropIncomingOjama() {
    const dropCount = Math.min(30, pendingOjama);
    pendingOjama -= dropCount;
    updateOjamaTray();

    const fullRows = Math.floor(dropCount / COLS);
    const rem = dropCount % COLS;

    // Fill from top available empty spots in each column
    for (let i = 0; i < fullRows; i++) {
      for (let c = 0; c < COLS; c++) {
        placeOjamaInCol(c);
      }
    }

    if (rem > 0) {
      const cols = [0, 1, 2, 3, 4, 5];
      for (let i = cols.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cols[i], cols[j]] = [cols[j], cols[i]];
      }
      for (let i = 0; i < rem; i++) {
        placeOjamaInCol(cols[i]);
      }
    }

    sfx.ojamaDrop();
    vibrate(30);
    boardCanvas.classList.remove('shake');
    void boardCanvas.offsetWidth;
    boardCanvas.classList.add('shake');
    setTimeout(() => boardCanvas.classList.remove('shake'), 100);
  }

  function placeOjamaInCol(col) {
    for (let r = 0; r < TOTAL_ROWS; r++) {
      if (board[r][col] === null) {
        board[r][col] = 'O';
        return;
      }
    }
  }

  // --- Ojama Tray UI ---
  function updateOjamaTray() {
    ojamaTray.innerHTML = '';
    if (pendingOjama <= 0) {
      ojamaTray.classList.remove('danger');
      const span = document.createElement('span');
      span.className = 'ojama-placeholder';
      span.textContent = mode === 'vs' ? 'おじゃまなし' : 'SOLO MODE';
      ojamaTray.appendChild(span);
      return;
    }

    ojamaTray.classList.add('danger');
    let rem = pendingOjama;
    const icons = [];
    while (rem >= 30 && icons.length < 6) { icons.push('👑'); rem -= 30; }
    while (rem >= 18 && icons.length < 6) { icons.push('⭐'); rem -= 18; }
    while (rem >= 6 && icons.length < 6) { icons.push('🌑'); rem -= 6; }
    while (rem >= 1 && icons.length < 6) { icons.push('⚪'); rem -= 1; }

    ojamaTray.textContent = icons.join('');
    const badge = document.createElement('span');
    badge.className = 'ojama-badge';
    badge.textContent = `×${pendingOjama}`;
    ojamaTray.appendChild(badge);
  }

  // --- Network Board Snapshot ---
  function encodeBoardSnapshot() {
    let out = '';
    for (let r = HIDDEN_ROWS; r < TOTAL_ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        out += board[r][c] || '.';
      }
    }
    return out;
  }

  function sendBoardSnapshot(force = false) {
    if (mode !== 'vs' || !mp.inRoom) return;
    const now = performance.now();
    if (!force && now - lastSyncTime < 260) return;
    lastSyncTime = now;
    mp.sendState(encodeBoardSnapshot(), currentChain);
  }

  // --- Lifecycle ---
  function resetPlayState(seed = null) {
    seedRng(seed !== null ? seed : Date.now() ^ Math.floor(Math.random() * 999999));
    board = createEmptyBoard();
    nextQueue = [];
    ensureNextQueue();
    active = null;
    poppingCells = [];
    phase = 'control';
    score = 0;
    maxChain = 0;
    currentChain = 0;
    pendingOjama = 0;
    ojamaRemainder = 0;
    totalPairsDropped = 0;
    particles = [];
    updateHUD();
    updateOjamaTray();
    drawNextCanvas();
  }

  function startSoloGame() {
    ensureAudio();
    mode = 'solo';
    bestBox.classList.remove('hidden');
    rivalsPanel.classList.add('hidden');
    btnVsTop.classList.remove('active');
    btnPause.textContent = '⏸';
    resizeBoard();

    resetPlayState();
    state = 'playing';
    hideOverlay();
    spawnPair();
    bgm?.setUrgent(false, 0);
    bgm?.start();
    lastTime = performance.now();
  }

  function enterVsMode(players) {
    mode = 'vs';
    bestBox.classList.add('hidden');
    rivalsPanel.classList.remove('hidden');
    btnVsTop.classList.add('active');
    btnPause.textContent = '🚪';
    syncRivalCards(players);
    resizeBoard();
  }

  function leaveVsMode() {
    clearCountdownTimers();
    bgm?.stop();
    mp.disconnect(true);
    mode = 'solo';
    state = 'idle';
    rivalViews.clear();
    rivalsPanel.innerHTML = '';
    bestBox.classList.remove('hidden');
    rivalsPanel.classList.add('hidden');
    btnVsTop.classList.remove('active');
    btnPause.textContent = '⏸';
    resizeBoard();
    resetPlayState();

    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }

    showOverlay('NEON PUYO', '同じ色を4つつなげて大連鎖！最大4人で通信対戦！', false, 'idle');
  }

  function clearCountdownTimers() {
    countdownTimers.forEach((id) => clearTimeout(id));
    countdownTimers = [];
    countdownTextEl.classList.add('hidden');
  }

  function startVsCountdown(seed) {
    ensureAudio();
    clearCountdownTimers();
    resetPlayState(seed);
    hideOverlay();
    state = 'countdown';

    // Clear rival boards visually for new round
    for (const view of rivalViews.values()) {
      view.grid = '.'.repeat(COLS * VISIBLE_ROWS);
      view.card.classList.remove('ko');
      view.koBadge.classList.add('hidden');
      drawRivalBoard(view);
    }

    const steps = ['3', '2', '1', 'GO!'];
    steps.forEach((txt, i) => {
      const id = setTimeout(() => {
        countdownTextEl.textContent = txt;
        countdownTextEl.classList.remove('hidden');
        sfx.beep(i === 3);
        if (i === 3) {
          state = 'playing';
          spawnPair();
          bgm?.setUrgent(false, 4);
          bgm?.start();
          sendBoardSnapshot(true);
          lastTime = performance.now();
          const hideId = setTimeout(() => countdownTextEl.classList.add('hidden'), 500);
          countdownTimers.push(hideId);
        }
      }, i * 850);
      countdownTimers.push(id);
    });
  }

  function triggerBatankyu() {
    bgm?.stop();
    sfx.lose();
    vibrate([45, 40, 90]);
    updateHUD();

    if (mode === 'vs') {
      state = 'spectating';
      mp.sendKO();
      showOverlay('ばたんきゅー', '決着がつくまで観戦中...', false, 'spectating');
    } else {
      state = 'gameover';
      finalRow1Label.textContent = 'SCORE';
      finalRow2Label.textContent = 'MAX CHAIN';
      finalScoreEl.textContent = score.toLocaleString();
      finalBestEl.textContent = `${maxChain}連鎖`;
      showOverlay('ばたんきゅー', 'もう一度大連鎖を狙おう！', true, 'gameover');
    }
  }

  function showVsResult(iWon, winnerName) {
    finalRow1Label.textContent = '優勝';
    finalRow2Label.textContent = 'あなたの最大連鎖';
    finalScoreEl.textContent = winnerName || '---';
    finalBestEl.textContent = `${maxChain}連鎖`;

    const subtitle = mp.isHost
      ? (iWon ? '見事1位！もう一戦スタートできます' : `${winnerName} の勝利！リベンジしよう`)
      : (iWon ? '見事1位！ホストの次戦開始を待っています' : `${winnerName} の勝利！ホストの開始待ち...`);

    showOverlay(iWon ? '1位 WIN!!' : 'FINISH!', subtitle, true, 'vs-result');
  }

  function showOverlay(title, subtitle, showScores, kind) {
    overlayTitle.textContent = title;
    overlaySubtitle.textContent = subtitle;
    overlayScoreBox.classList.toggle('hidden', !showScores);

    btnStart.classList.add('hidden');
    btnVsOpen.classList.add('hidden');
    btnRematch.classList.add('hidden');
    btnRestart.classList.add('hidden');
    btnLeaveVs.classList.add('hidden');

    if (kind === 'idle') {
      btnStart.textContent = 'SOLO START';
      btnStart.classList.remove('hidden');
      btnVsOpen.classList.remove('hidden');
    } else if (kind === 'paused') {
      btnStart.textContent = 'RESUME';
      btnStart.classList.remove('hidden');
      btnRestart.classList.remove('hidden');
    } else if (kind === 'gameover') {
      btnStart.textContent = 'PLAY AGAIN';
      btnStart.classList.remove('hidden');
      btnVsOpen.classList.remove('hidden');
    } else if (kind === 'vs-result') {
      if (mp.isHost) btnRematch.classList.remove('hidden');
      btnLeaveVs.classList.remove('hidden');
    } else if (kind === 'spectating' || kind === 'vs-disconnected') {
      btnLeaveVs.classList.remove('hidden');
    }

    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function togglePause() {
    if (mode === 'vs') {
      if (confirm('通信対戦を退出してソロモードに戻りますか？')) {
        leaveVsMode();
      }
      return;
    }

    if (state === 'playing') {
      state = 'paused';
      bgm?.stop();
      showOverlay('PAUSED', 'タップして再開', false, 'paused');
    } else if (state === 'paused') {
      state = 'playing';
      hideOverlay();
      bgm?.start();
      lastTime = performance.now();
    }
  }

  function updateBgmUrgency() {
    if (!bgm) return;
    let danger = false;
    for (let r = HIDDEN_ROWS; r < HIDDEN_ROWS + 4; r++) {
      if (board[r] && board[r].some((c) => c !== null)) {
        danger = true;
        break;
      }
    }
    bgm.setUrgent(danger, Math.floor(totalPairsDropped / 8));
  }

  function updateHUD() {
    scoreEl.textContent = score.toLocaleString();
    maxChainEl.textContent = `${maxChain}連鎖`;
    if (mode === 'solo' && score > bestScore) {
      bestScore = score;
      localStorage.setItem(BEST_SCORE_KEY, String(bestScore));
    }
    bestScoreEl.textContent = bestScore.toLocaleString();
  }

  function showFloatingText(text) {
    floatingTextEl.textContent = text;
    floatingTextEl.classList.remove('show');
    void floatingTextEl.offsetWidth;
    floatingTextEl.classList.add('show');
    clearTimeout(floatTimeout);
    floatTimeout = setTimeout(() => floatingTextEl.classList.remove('show'), 900);
  }

  function spawnPopParticles(cells) {
    for (const [r, c] of cells) {
      const vr = r - HIDDEN_ROWS;
      if (vr < 0) continue;
      const color = (PALETTE[board[r][c]] || PALETTE.O).main;
      for (let i = 0; i < 4; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.5 + Math.random() * 3.5;
        particles.push({
          x: (c + 0.5) * cellSize,
          y: (vr + 0.5) * cellSize,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          size: 3 + Math.random() * 4,
          color,
          life: 1,
        });
      }
    }
  }

  // --- Rendering ---
  function resizeBoard() {
    const rect = boardWrapper.getBoundingClientRect();
    const maxW = Math.floor(rect.width);
    const maxH = Math.floor(rect.height);
    if (maxW <= 0 || maxH <= 0) return;

    cellSize = Math.max(18, Math.floor(Math.min(maxW / COLS, maxH / VISIBLE_ROWS)));
    const cssW = cellSize * COLS;
    const cssH = cellSize * VISIBLE_ROWS;

    dpr = Math.min(window.devicePixelRatio || 1, 2);
    boardCanvas.style.width = `${cssW}px`;
    boardCanvas.style.height = `${cssH}px`;
    boardCanvas.width = Math.round(cssW * dpr);
    boardCanvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    nextCanvas.width = Math.round(84 * dpr);
    nextCanvas.height = Math.round(102 * dpr);
    nextCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawNextCanvas();
  }

  function drawPuyo(context, cx, cy, radius, type, alpha = 1, links = null) {
    const pal = PALETTE[type] || PALETTE.O;
    context.save();
    context.globalAlpha = alpha;

    // Soft jelly bridges to adjacent same-color puyos
    if (links && type !== 'O') {
      context.fillStyle = pal.main;
      const bw = radius * 1.15;
      if (links.right) context.fillRect(cx, cy - bw / 2, radius * 1.1, bw);
      if (links.left) context.fillRect(cx - radius * 1.1, cy - bw / 2, radius * 1.1, bw);
      if (links.down) context.fillRect(cx - bw / 2, cy, bw, radius * 1.1);
      if (links.up) context.fillRect(cx - bw / 2, cy - radius * 1.1, bw, radius * 1.1);
    }

    // Main glossy sphere
    const grad = context.createRadialGradient(
      cx - radius * 0.3,
      cy - radius * 0.35,
      radius * 0.12,
      cx,
      cy,
      radius
    );
    grad.addColorStop(0, pal.light);
    grad.addColorStop(0.35, pal.main);
    grad.addColorStop(1, pal.dark);

    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.fillStyle = grad;
    context.fill();

    // Cute eyes
    if (radius >= 8) {
      const eyeOffsetX = radius * 0.3;
      const eyeY = cy - radius * 0.06;
      const eyeR = Math.max(1.8, radius * 0.22);

      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(cx - eyeOffsetX, eyeY, eyeR, 0, Math.PI * 2);
      context.arc(cx + eyeOffsetX, eyeY, eyeR, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = type === 'O' ? '#475569' : '#0f172a';
      const pupilR = eyeR * 0.52;
      context.beginPath();
      context.arc(cx - eyeOffsetX, eyeY + (type === 'O' ? 0 : pupilR * 0.2), pupilR, 0, Math.PI * 2);
      context.arc(cx + eyeOffsetX, eyeY + (type === 'O' ? 0 : pupilR * 0.2), pupilR, 0, Math.PI * 2);
      context.fill();
    }

    context.restore();
  }

  function drawNextCanvas() {
    nextCtx.clearRect(0, 0, 84, 102);
    if (nextQueue.length === 0) return;

    // NEXT 1 (larger, left)
    const p1 = nextQueue[0];
    if (p1) {
      drawPuyo(nextCtx, 26, 28, 16, p1.c2);
      drawPuyo(nextCtx, 26, 64, 16, p1.c1);
    }

    // NEXT 2 (smaller, right)
    const p2 = nextQueue[1];
    if (p2) {
      drawPuyo(nextCtx, 63, 44, 12, p2.c2);
      drawPuyo(nextCtx, 63, 72, 12, p2.c1);
    }
  }

  function drawRivalBoard(view) {
    const rCtx = view.ctx;
    rCtx.clearRect(0, 0, 48, 96);
    const s = 8;
    for (let r = 0; r < VISIBLE_ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const ch = view.grid[r * COLS + c];
        if (!ch || ch === '.') continue;
        const pal = PALETTE[ch] || PALETTE.O;
        rCtx.fillStyle = pal.main;
        rCtx.beginPath();
        rCtx.arc(c * s + s / 2, r * s + s / 2, s * 0.44, 0, Math.PI * 2);
        rCtx.fill();
      }
    }
  }

  function renderBoard() {
    const w = COLS * cellSize;
    const h = VISIBLE_ROWS * cellSize;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(165, 180, 252, 0.08)';
    ctx.lineWidth = 1;
    for (let c = 1; c < COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cellSize + 0.5, 0);
      ctx.lineTo(c * cellSize + 0.5, h);
      ctx.stroke();
    }
    for (let r = 1; r < VISIBLE_ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * cellSize + 0.5);
      ctx.lineTo(w, r * cellSize + 0.5);
      ctx.stroke();
    }

    // Classic Red X Death Marker at (DEATH_COL, 0 visible)
    const dx = (DEATH_COL + 0.5) * cellSize;
    const dy = 0.5 * cellSize;
    const xr = cellSize * 0.28;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(dx - xr, dy - xr);
    ctx.lineTo(dx + xr, dy + xr);
    ctx.moveTo(dx + xr, dy - xr);
    ctx.lineTo(dx - xr, dy + xr);
    ctx.stroke();
    ctx.restore();

    // Popping set for flash animation
    const popSet = new Set(poppingCells.map(([r, c]) => `${r},${c}`));
    const flashAlpha = phase === 'popping' ? (Math.floor(phaseTimer / 45) % 2 === 0 ? 0.3 : 1) : 1;
    const radius = cellSize * 0.44;

    // Board puyos
    for (let r = HIDDEN_ROWS; r < TOTAL_ROWS; r++) {
      const vr = r - HIDDEN_ROWS;
      for (let c = 0; c < COLS; c++) {
        const type = board[r][c];
        if (!type) continue;
        const isPopping = popSet.has(`${r},${c}`);
        const links = type !== 'O' ? {
          left: c > 0 && board[r][c - 1] === type,
          right: c < COLS - 1 && board[r][c + 1] === type,
          up: r > HIDDEN_ROWS && board[r - 1][c] === type,
          down: r < TOTAL_ROWS - 1 && board[r + 1][c] === type,
        } : null;

        drawPuyo(
          ctx,
          (c + 0.5) * cellSize,
          (vr + 0.5) * cellSize,
          radius,
          type,
          isPopping ? flashAlpha : 1,
          links
        );
      }
    }

    // Ghost & Active pair
    if (active && phase === 'control') {
      const sub = getSubPos(active);

      // Compute landing Y for both puyos (handles Chigiri!)
      const dropY = (col, startY) => {
        let y = Math.max(0, startY);
        while (y + 1 < TOTAL_ROWS && board[y + 1][col] === null) y++;
        return y;
      };

      let g1y, g2y;
      if (active.x === sub.x) {
        if (active.y > sub.y) {
          g1y = dropY(active.x, active.y);
          g2y = g1y - 1;
        } else {
          g2y = dropY(sub.x, sub.y);
          g1y = g2y - 1;
        }
      } else {
        g1y = dropY(active.x, active.y);
        g2y = dropY(sub.x, sub.y);
      }

      // Ghost circles
      if (g1y >= HIDDEN_ROWS) {
        drawPuyo(ctx, (active.x + 0.5) * cellSize, (g1y - HIDDEN_ROWS + 0.5) * cellSize, radius * 0.78, active.c1, 0.25);
      }
      if (g2y >= HIDDEN_ROWS) {
        drawPuyo(ctx, (sub.x + 0.5) * cellSize, (g2y - HIDDEN_ROWS + 0.5) * cellSize, radius * 0.78, active.c2, 0.25);
      }

      // Active pair
      if (active.y >= HIDDEN_ROWS) {
        drawPuyo(ctx, (active.x + 0.5) * cellSize, (active.y - HIDDEN_ROWS + 0.5) * cellSize, radius, active.c1);
        // Subtle pivot ring indicator
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc((active.x + 0.5) * cellSize, (active.y - HIDDEN_ROWS + 0.5) * cellSize, radius + 1.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (sub.y >= HIDDEN_ROWS) {
        drawPuyo(ctx, (sub.x + 0.5) * cellSize, (sub.y - HIDDEN_ROWS + 0.5) * cellSize, radius, active.c2);
      }
    }

    // Particles
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --- Main Loop ---
  function loop(now) {
    const dt = Math.min(50, now - lastTime || 16);
    lastTime = now;

    if (state === 'playing') {
      if (phase === 'control' && active) {
        const interval = getDropInterval();
        dropAccumulator += dt;
        if (dropAccumulator >= interval) {
          dropAccumulator -= interval;
          if (canPlacePair(active.x, active.y + 1, active.rot)) {
            active.y += 1;
            lockTimer = 0;
          }
        }

        if (isPairGrounded()) {
          lockTimer += dt;
          if (lockTimer >= 420) {
            lockActivePair();
          }
        } else {
          lockTimer = 0;
        }
        sendBoardSnapshot(false);
      } else if (phase === 'gravity') {
        phaseTimer -= dt;
        if (phaseTimer <= 0) {
          if (stepGravityOnce()) {
            phaseTimer = 38;
          } else {
            resolveAfterGravity();
          }
        }
      } else if (phase === 'popping') {
        phaseTimer -= dt;
        if (phaseTimer <= 0) {
          finishPopping();
        }
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16;
      p.life -= dt / 420;
      if (p.life <= 0) particles.splice(i, 1);
    }

    renderBoard();
    requestAnimationFrame(loop);
  }

  // --- Touch & Pointer Controls ---
  const repeatTimers = new Map();

  function triggerAction(action) {
    ensureAudio();
    switch (action) {
      case 'left': moveHorizontal(-1); break;
      case 'right': moveHorizontal(1); break;
      case 'down': softDrop(); break;
      case 'quickDrop': quickDrop(); break;
      case 'rotateCW': rotatePair(1); break;
      case 'rotateCCW': rotatePair(-1); break;
    }
  }

  function startButtonRepeat(btn, action) {
    stopButtonRepeat(btn);
    btn.classList.add('pressed');
    triggerAction(action);

    if (action === 'left' || action === 'right' || action === 'down') {
      const das = action === 'down' ? 65 : 150;
      const arr = action === 'down' ? 45 : 65;
      const timeoutId = setTimeout(() => {
        const intervalId = setInterval(() => {
          if (state === 'playing' && phase === 'control') triggerAction(action);
        }, arr);
        repeatTimers.set(btn, { intervalId });
      }, das);
      repeatTimers.set(btn, { timeoutId });
    }
  }

  function stopButtonRepeat(btn) {
    btn.classList.remove('pressed');
    const entry = repeatTimers.get(btn);
    if (!entry) return;
    if (entry.timeoutId) clearTimeout(entry.timeoutId);
    if (entry.intervalId) clearInterval(entry.intervalId);
    repeatTimers.delete(btn);
  }

  document.querySelectorAll('.ctrl-btn').forEach((btn) => {
    const action = btn.dataset.action;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      startButtonRepeat(btn, action);
    });
    const endHandler = (e) => {
      e.preventDefault();
      stopButtonRepeat(btn);
    };
    btn.addEventListener('pointerup', endHandler);
    btn.addEventListener('pointercancel', endHandler);
    btn.addEventListener('lostpointercapture', endHandler);
  });

  // Direct Touch Gestures on Board
  let touchStartX = 0, touchStartY = 0, touchLastX = 0, touchLastY = 0, touchStartTime = 0;
  let gestureMoved = false;
  let activePointerId = null;

  boardCanvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing' || phase !== 'control') return;
    e.preventDefault();
    ensureAudio();
    activePointerId = e.pointerId;
    boardCanvas.setPointerCapture?.(e.pointerId);
    touchStartX = touchLastX = e.clientX;
    touchStartY = touchLastY = e.clientY;
    touchStartTime = performance.now();
    gestureMoved = false;
  });

  boardCanvas.addEventListener('pointermove', (e) => {
    if (state !== 'playing' || phase !== 'control' || e.pointerId !== activePointerId) return;
    e.preventDefault();
    const stepX = Math.max(26, cellSize * 0.9);
    const stepY = Math.max(24, cellSize * 0.85);
    const dx = e.clientX - touchLastX;
    const dy = e.clientY - touchLastY;

    if (Math.abs(dx) >= stepX) {
      const steps = Math.trunc(dx / stepX);
      for (let i = 0; i < Math.abs(steps); i++) moveHorizontal(steps > 0 ? 1 : -1);
      touchLastX += steps * stepX;
      gestureMoved = true;
    }

    if (dy >= stepY) {
      const steps = Math.trunc(dy / stepY);
      for (let i = 0; i < steps; i++) softDrop();
      touchLastY += steps * stepY;
      gestureMoved = true;
    }
  });

  boardCanvas.addEventListener('pointerup', (e) => {
    if (e.pointerId !== activePointerId) return;
    e.preventDefault();
    activePointerId = null;
    if (state !== 'playing' || phase !== 'control') return;

    const totalDx = e.clientX - touchStartX;
    const totalDy = e.clientY - touchStartY;
    const elapsed = performance.now() - touchStartTime;

    if (totalDy > 65 && totalDy > Math.abs(totalDx) * 1.6 && elapsed < 240) {
      quickDrop();
      return;
    }
    if (!gestureMoved && Math.hypot(totalDx, totalDy) < 14 && elapsed < 260) {
      rotatePair(1);
    }
  });

  boardCanvas.addEventListener('pointercancel', () => { activePointerId = null; });

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    if (!vsModal.classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (state === 'playing' || state === 'paused') togglePause();
      return;
    }
    if (state !== 'playing') {
      if ((e.key === 'Enter' || e.key === ' ') && mode === 'solo') {
        e.preventDefault();
        if (state === 'paused') togglePause();
        else startSoloGame();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowLeft': case 'a': case 'A': e.preventDefault(); moveHorizontal(-1); break;
      case 'ArrowRight': case 'd': case 'D': e.preventDefault(); moveHorizontal(1); break;
      case 'ArrowDown': case 's': case 'S': e.preventDefault(); softDrop(); break;
      case 'ArrowUp': case 'x': case 'X': e.preventDefault(); rotatePair(1); break;
      case 'z': case 'Z': e.preventDefault(); rotatePair(-1); break;
      case ' ': e.preventDefault(); quickDrop(); break;
    }
  });

  // --- Lobby Modal & UI Events ---
  function setVsStatus(msg, isError) {
    vsStatusEl.textContent = msg || '';
    vsStatusEl.classList.toggle('error', Boolean(isError));
  }

  function showVsMenuView() {
    vsViewMenu.classList.remove('hidden');
    vsViewWait.classList.add('hidden');
  }

  function openVsModal() {
    if (mode === 'vs' && mp.inRoom) {
      if (confirm('現在の対戦を終了してロビーを開きますか？')) {
        leaveVsMode();
      } else {
        return;
      }
    }
    if (state === 'playing') togglePause();
    showVsMenuView();
    setVsStatus('', false);
    vsModal.classList.remove('hidden');
  }

  function closeVsModal() {
    vsModal.classList.add('hidden');
  }

  btnStart.addEventListener('click', () => {
    if (state === 'paused') togglePause();
    else startSoloGame();
  });

  btnRestart.addEventListener('click', startSoloGame);
  btnPause.addEventListener('click', () => {
    if (mode === 'vs' || state === 'playing' || state === 'paused') togglePause();
  });

  btnBgm.addEventListener('click', () => {
    bgmEnabled = !bgmEnabled;
    btnBgm.style.opacity = bgmEnabled ? '1' : '0.45';
    bgm?.setEnabled(bgmEnabled);
    if (bgmEnabled && state === 'playing') {
      ensureAudio(true);
      bgm?.start();
    }
  });

  btnSound.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    btnSound.textContent = soundEnabled ? '🔊' : '🔇';
    if (soundEnabled) ensureAudio();
  });

  btnVsOpen.addEventListener('click', openVsModal);
  btnVsTop.addEventListener('click', openVsModal);

  btnVsClose.addEventListener('click', () => {
    if (!mp.matchActive) mp.disconnect(true);
    closeVsModal();
  });

  btnCreateRoom.addEventListener('click', () => {
    ensureAudio();
    mp.createRoom(inputPlayerName.value || 'P1');
  });

  btnJoinRoom.addEventListener('click', () => {
    ensureAudio();
    mp.joinRoom(inputRoomCode.value, inputPlayerName.value);
  });

  inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      ensureAudio();
      mp.joinRoom(inputRoomCode.value, inputPlayerName.value);
    }
  });

  btnHostStart.addEventListener('click', () => {
    ensureAudio();
    mp.startMatch();
  });

  btnRematch.addEventListener('click', () => {
    ensureAudio();
    if (mp.isHost) mp.startMatch();
  });

  btnCancelRoom.addEventListener('click', () => {
    mp.disconnect(true);
    showVsMenuView();
    setVsStatus('', false);
  });

  btnLeaveVs.addEventListener('click', leaveVsMode);

  btnCopyLink.addEventListener('click', async () => {
    if (!currentInviteUrl) return;
    try {
      await navigator.clipboard.writeText(currentInviteUrl);
      setVsStatus('招待URLをコピーしました！', false);
    } catch (_) {
      setVsStatus('コピーに失敗しました。コードを手動で伝えてください。', true);
    }
  });

  btnShareLink.addEventListener('click', async () => {
    if (!navigator.share || !currentInviteUrl) return;
    try {
      await navigator.share({
        title: 'NEON PUYO 最大4人通信対戦',
        text: `NEON PUYOで対戦しよう！ルームコード: ${mp.roomCode}`,
        url: currentInviteUrl,
      });
    } catch (_) {}
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'solo' && state === 'playing') togglePause();
  });

  window.addEventListener('resize', resizeBoard);

  // --- Init ---
  resetPlayState();
  resizeBoard();
  requestAnimationFrame(loop);

  // Auto-open & join if opened via ?room=XXXX
  const initialRoom = new URLSearchParams(window.location.search).get('room');
  if (initialRoom) {
    inputRoomCode.value = initialRoom.toUpperCase();
    openVsModal();
    setTimeout(() => mp.joinRoom(initialRoom, ''), 350);
  }

  // PWA Service Worker
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
