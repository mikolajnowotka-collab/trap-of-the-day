/* Checkmate Quest — Trap of the Day + Learn (Budapest Gambit).
   Vanilla JS, no build step. Daily puzzle + course trainer share one board renderer. */
(() => {
  "use strict";

  const FILES = "abcdefgh";

  // =====================================================================
  //  Sound — the actual clips from the reels (rendered by tools/build_sounds.py
  //  with the same synth recipes as src/folderai/audio.py):
  //  wood knocks (White 730 Hz / Black 510 Hz), arrow chime, mate reveal.
  // =====================================================================
  const Sound = (() => {
    const FILES = {
      white: "sounds/wood_white.mp3",
      black: "sounds/wood_black.mp3",
      soft: "sounds/wood_soft.mp3",
      wrong: "sounds/wood_wrong.mp3",
      chime: "sounds/chime.mp3",
      capture: "sounds/capture.mp3",
      check: "sounds/check.mp3",
      mate: "sounds/mate.mp3",
    };
    const VOLS = { white: 0.6, black: 0.6, soft: 0.8, wrong: 0.85, chime: 0.85, capture: 0.75, check: 0.9, mate: 0.95 };
    let enabled = true;
    try { enabled = localStorage.getItem("totd-sound") !== "off"; } catch (e) { /* ignore */ }

    function play(name) {
      if (!enabled) return;
      try {
        const a = new Audio(FILES[name]);
        a.volume = VOLS[name] == null ? 1 : VOLS[name];
        a.play().catch(() => {});
      } catch (e) { /* ignore */ }
    }

    return {
      get enabled() { return enabled; },
      setEnabled(v) {
        enabled = !!v;
        try { localStorage.setItem("totd-sound", enabled ? "on" : "off"); } catch (e) { /* ignore */ }
      },
      click() { play("soft"); },
      place(piece, color) { play(color === "w" ? "white" : "black"); },
      wrong() { play("wrong"); },
      win() { play("mate"); },
      chime() { play("chime"); },
      capture() { play("capture"); },
      check() { play("check"); },
      /** Pick the matching reel clip for a move that was just played. */
      move(mv, game) {
        if (mv && (mv.captured || (mv.flags && String(mv.flags).includes("c")))) play("capture");
        else if (game && game.in_check()) play("check");
        else play(mv && mv.color === "w" ? "white" : "black");
      },
    };
  })();

  // =====================================================================
  //  Shared board helpers
  // =====================================================================
  function parseFen(fen) {
    const out = {};
    const rows = fen.split(" ")[0].split("/");
    rows.forEach((row, r) => {
      let c = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) {
          c += parseInt(ch, 10);
        } else {
          out[FILES[c] + (8 - r)] = ch;
          c += 1;
        }
      }
    });
    return out;
  }

  function isBlack(piece) { return !!piece && piece === piece.toLowerCase(); }

  function pieceFile(piece) {
    const color = piece === piece.toUpperCase() ? "white" : "black";
    return `pieces/${color}_${piece.toLowerCase()}.png`;
  }

  const PIECE_NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

  function pieceAlt(piece) {
    const color = piece === piece.toUpperCase() ? "white" : "black";
    return `${color} ${PIECE_NAMES[piece.toLowerCase()]}`;
  }

  function boardHtml(map, opts = {}) {
    const { selected = null, last = null, checkSq = null, popSq = null, pickable = null, hintSq = null } = opts;
    let html = "";
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const sq = FILES[c] + (8 - r);
        const light = (r + c) % 2 === 0;
        const piece = map[sq];
        const cls = ["sq", light ? "light" : "dark"];
        if (!selected && pickable && pickable(sq, piece)) cls.push("pickable");
        if (selected === sq) cls.push("selected");
        if (last && (sq === last.from || sq === last.to)) cls.push("last");
        if (checkSq === sq) cls.push("check");
        if (popSq === sq) cls.push("pop");
        if (hintSq === sq) cls.push("hint");
        let inner = "";
        if (piece) inner += `<img class="piece" src="${pieceFile(piece)}" alt="${pieceAlt(piece)}" draggable="false">`;
        if (r === 7) inner += `<span class="coord file">${FILES[c]}</span>`;
        if (c === 0) inner += `<span class="coord rank">${8 - r}</span>`;
        html += `<div class="${cls.join(" ")}" data-square="${sq}" role="gridcell">${inner}</div>`;
      }
    }
    return html;
  }

  function applyMoveToMap(map, mv) {
    const piece = map[mv.from];
    delete map[mv.from];
    map[mv.to] = piece;
    // castling: king moves two files → move the rook too
    if (piece && piece.toLowerCase() === "k" && Math.abs(FILES.indexOf(mv.to[0]) - FILES.indexOf(mv.from[0])) === 2) {
      const rank = mv.from[1];
      if (FILES.indexOf(mv.to[0]) > FILES.indexOf(mv.from[0])) {
        map["f" + rank] = map["h" + rank];
        delete map["h" + rank];
      } else {
        map["d" + rank] = map["a" + rank];
        delete map["a" + rank];
      }
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  const toastTimers = new WeakMap();
  function toastOn(el, text, kind = "", ms = 1700) {
    el.textContent = text;
    el.className = `toast show ${kind}`.trim();
    clearTimeout(toastTimers.get(el));
    toastTimers.set(el, setTimeout(() => {
      el.className = `toast ${kind}`.trim();
    }, ms));
  }

  function shakeBoard(el) {
    el.classList.remove("shake");
    void el.offsetWidth;
    el.classList.add("shake");
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  // =====================================================================
  //  Theme + sound + look popover
  // =====================================================================
  const THEMES = ["quest", "midnight", "ember"];
  const SITE_THEMES = [
    "warm-slate-sage", "nordic-frost", "library-parchment", "espresso-sand", "eucalyptus-study",
    "deep-moss", "warm-stone-ink", "midnight-indigo", "matcha-charcoal", "oatmeal-minimal",
    "charcoal-amber", "fjord-slate", "plum-dusk", "sandstone-teal", "graphite-olive",
  ];
  const SITE_DEFAULT = "espresso-sand";
  const SITE_BAR_COLOR = {
    "warm-slate-sage": "#13171A",
    "nordic-frost": "#141820",
    "library-parchment": "#F3EFE6",
    "espresso-sand": "#171412",
    "eucalyptus-study": "#EEF2EE",
    "deep-moss": "#111A16",
    "warm-stone-ink": "#EAE6DF",
    "midnight-indigo": "#0F1422",
    "matcha-charcoal": "#161916",
    "oatmeal-minimal": "#F5F2EC",
    "charcoal-amber": "#151517",
    "fjord-slate": "#E9EEF2",
    "plum-dusk": "#18141D",
    "sandstone-teal": "#EFECE6",
    "graphite-olive": "#161815",
  };
  const SITE_BOARD = {
    "warm-slate-sage": ["#EDE7D6", "#8CA58C"],
    "nordic-frost": ["#DCE3EC", "#6F86A3"],
    "library-parchment": ["#EFE8D8", "#8B6A4F"],
    "espresso-sand": ["#E8DCC4", "#7B523E"],
    "eucalyptus-study": ["#E7E5D6", "#8A9163"],
    "deep-moss": ["#E9E5D3", "#5E7F6B"],
    "warm-stone-ink": ["#EFEAE0", "#A79A8B"],
    "midnight-indigo": ["#D9E1F0", "#4E5E86"],
    "matcha-charcoal": ["#F0EAD9", "#7F9459"],
    "oatmeal-minimal": ["#F4EFE4", "#BFA982"],
    "charcoal-amber": ["#E4D6BD", "#6E5A44"],
    "fjord-slate": ["#E4ECF1", "#6C8598"],
    "plum-dusk": ["#E3DCE8", "#7A6489"],
    "sandstone-teal": ["#EFE4D2", "#C67C5C"],
    "graphite-olive": ["#E4E2D2", "#858A6B"],
  };
  const lookBtn = document.getElementById("lookBtn");
  const lookPop = document.getElementById("lookPop");
  const soundBtn = document.getElementById("soundBtn");
  const soundIco = document.getElementById("soundIco");
  const soundLbl = document.getElementById("soundLbl");

  function setSiteTheme(name) {
    if (!SITE_THEMES.includes(name)) name = SITE_DEFAULT;
    document.body.dataset.site = name;
    document.querySelectorAll(".site-sw").forEach((b) => {
      const on = b.dataset.site === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    const autoSw = document.getElementById("autoBoardSw");
    if (autoSw && SITE_BOARD[name]) {
      const dots = autoSw.querySelectorAll("i");
      if (dots.length === 2) {
        dots[0].style.background = SITE_BOARD[name][0];
        dots[1].style.background = SITE_BOARD[name][1];
      }
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", SITE_BAR_COLOR[name] || SITE_BAR_COLOR[SITE_DEFAULT]);
    try { localStorage.setItem("totd-site", name); } catch (e) { /* ignore */ }
  }

  document.querySelectorAll(".site-sw").forEach((b) => {
    b.addEventListener("click", () => setSiteTheme(b.dataset.site));
  });

  function setTheme(name) {
    if (!THEMES.includes(name)) name = "quest";
    document.body.dataset.theme = name;
    document.querySelectorAll(".swatch").forEach((b) => {
      const on = b.dataset.theme === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    try { localStorage.setItem("totd-theme", name); } catch (e) { /* ignore */ }
  }

  function setLookOpen(open) {
    lookPop.hidden = !open;
    lookBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function setSoundUI() {
    soundIco.textContent = Sound.enabled ? "🔊" : "🔇";
    soundLbl.textContent = Sound.enabled ? "Sound on" : "Sound off";
    soundBtn.setAttribute("aria-pressed", Sound.enabled ? "true" : "false");
  }

  document.querySelectorAll(".swatch").forEach((b) => {
    b.addEventListener("click", () => setTheme(b.dataset.theme));
  });
  lookBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    setLookOpen(lookPop.hidden);
  });
  document.addEventListener("click", (ev) => {
    if (!lookPop.hidden && !lookPop.contains(ev.target) && ev.target !== lookBtn) setLookOpen(false);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") setLookOpen(false);
  });
  soundBtn.addEventListener("click", () => {
    Sound.setEnabled(!Sound.enabled);
    setSoundUI();
    if (Sound.enabled) Sound.click();
  });

  setTheme((() => { try { return localStorage.getItem("totd-theme") || "quest"; } catch (e) { return "quest"; } })());
  setSiteTheme((() => { try { return localStorage.getItem("totd-site") || SITE_DEFAULT; } catch (e) { return SITE_DEFAULT; } })());
  setSoundUI();

  // =====================================================================
  //  DAILY TRAP
  // =====================================================================
  // Position after 8.axb4?? — Black to move. Solution: Nd3# (knight e5 -> d3).
  const FEN = "r1b1k2r/ppppqppp/2n5/4n3/1PP2B2/5N2/1P1NPPPP/R2QKB1R b KQkq - 0 8";
  const SOLUTION = { from: "e5", to: "d3", san: "Nd3#" };
  const KING_SQ = "e1";
  const PENALTY = 10;
  const ISSUE = 1;

  // Scoring: start at 100, wrong move −15, hint −20, floor 10. Streak counts days.
  const STATS_KEY = "totd-daily-stats-v1";
  const STARTING_POINTS = 100;
  const MISTAKE_PENALTY = 15;
  const HINT_PENALTY = 20;
  const MIN_POINTS = 10;

  function dateKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function yesterdayKey() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return dateKey(d);
  }

  function loadDailyStats(today) {
    const base = {
      currentStreak: 0,
      maxStreak: 0,
      totalPoints: 0,
      lastCompletedDate: null,
      todayDate: today,
      todayMistakes: 0,
      todayHintsUsed: 0,
      todaySolved: false,
      todayScore: null,
    };
    const saved = loadJson(STATS_KEY, null);
    if (!saved || typeof saved !== "object") return base;
    const st = { ...base, ...saved };
    if (st.todayDate !== today) {
      st.todayDate = today;
      st.todayMistakes = 0;
      st.todayHintsUsed = 0;
      st.todaySolved = false;
      st.todayScore = null;
    }
    const yest = yesterdayKey();
    if (st.lastCompletedDate !== today && st.lastCompletedDate !== yest) st.currentStreak = 0;
    return st;
  }

  const dailyStats = loadDailyStats(dateKey());

  function saveDailyStats() {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(dailyStats)); } catch (e) { /* ignore */ }
  }

  function potentialScore() {
    return Math.max(
      MIN_POINTS,
      STARTING_POINTS - dailyStats.todayMistakes * MISTAKE_PENALTY - dailyStats.todayHintsUsed * HINT_PENALTY
    );
  }

  // Stockfish eval bars (Daily + Learn)
  const EvalBar = {
    daily: {
      root: document.getElementById("dailyEval"),
      fill: document.getElementById("dailyEvalFill"),
      tag: document.getElementById("dailyEvalTag"),
    },
    learn: {
      root: document.getElementById("learnEval"),
      fill: document.getElementById("learnEvalFill"),
      tag: document.getElementById("learnEvalTag"),
    },
  };

  function setEval(bar, ev, pending) {
    if (!bar || !bar.root) return;
    bar.root.classList.toggle("pending", !!pending);
    if (pending || !ev) {
      bar.fill.style.height = "50%";
      bar.tag.textContent = pending ? "…" : "—";
      bar.root.classList.remove("mate-black");
      if (!pending) bar.root.setAttribute("aria-label", "Stockfish evaluation unavailable");
      return;
    }
    const share = Math.max(0, Math.min(1, ev.share));
    bar.fill.style.height = `${(1 - share) * 100}%`;
    bar.tag.textContent = ev.label;
    const blackWins = (ev.mate != null && ev.mate < 0)
      || (ev.mate === 0 && ev.turn === "w");
    bar.root.classList.toggle("mate-black", blackWins);
    bar.root.setAttribute(
      "aria-label",
      `Stockfish evaluation: ${ev.label}${ev.depth ? ` at depth ${ev.depth}` : ""}`
    );
  }

  const ENGINE = window.FolderEngine || null;
  function engineAnalyze(fen, opts) {
    if (!ENGINE) return Promise.resolve({ best: null, eval: null, error: true });
    return ENGINE.analyze(fen, opts);
  }

  const BOARDS = {
    today: [
      { name: "knightrider_88", t: 2.8, streak: 12 },
      { name: "PawnStorm", t: 3.4, streak: 7 },
      { name: "ZUGZWANG", t: 4.1, streak: 23 },
      { name: "en_passant", t: 4.9, streak: 4 },
      { name: "Rook_ella", t: 5.6, streak: 9 },
      { name: "ForkYou", t: 6.8, streak: 1 },
      { name: "bishop_basher", t: 8.2, streak: 15 },
      { name: "d4_dynamo", t: 10.5, streak: 3 },
      { name: "blunderbus", t: 13.1, streak: 6 },
      { name: "gambit_girl", t: 17.4, streak: 2 },
      { name: "tal_ish", t: 24.0, streak: 5 },
    ],
    week: [
      { name: "ZUGZWANG", t: 2.4, streak: 23 },
      { name: "knightrider_88", t: 2.8, streak: 12 },
      { name: "bishop_basher", t: 3.0, streak: 15 },
      { name: "PawnStorm", t: 3.4, streak: 7 },
      { name: "Rook_ella", t: 4.0, streak: 9 },
      { name: "ForkYou", t: 4.6, streak: 1 },
      { name: "en_passant", t: 5.2, streak: 4 },
      { name: "d4_dynamo", t: 6.9, streak: 3 },
      { name: "blunderbus", t: 8.7, streak: 6 },
      { name: "gambit_girl", t: 11.3, streak: 2 },
    ],
    all: [
      { name: "SpeedyGonzales", t: 1.6, streak: 41 },
      { name: "ZUGZWANG", t: 1.9, streak: 23 },
      { name: "knightrider_88", t: 2.2, streak: 12 },
      { name: "bishop_basher", t: 2.5, streak: 15 },
      { name: "Rook_ella", t: 2.7, streak: 9 },
      { name: "PawnStorm", t: 3.1, streak: 7 },
      { name: "en_passant", t: 3.6, streak: 4 },
      { name: "blunderbus", t: 4.4, streak: 6 },
      { name: "d4_dynamo", t: 5.8, streak: 3 },
      { name: "tal_ish", t: 9.2, streak: 5 },
    ],
  };

  let board = {};
  let selected = null;
  let solved = false;
  let wrong = 0;
  let penalty = 0;
  let startAt = 0;
  let accum = 0;
  let clockRunning = false;
  let hasStarted = false;
  let timerId = null;
  let finalTime = null;
  let userEntry = null;
  let activeTab = "today";
  let hinted = false;
  let dailyEvalToken = 0;

  const boardEl = document.getElementById("board");
  const timerEl = document.getElementById("timer");
  const statusEl = document.getElementById("status");
  const toastEl = document.getElementById("toast");
  const resultCard = document.getElementById("resultCard");
  const resKicker = document.getElementById("resKicker");
  const resTitle = document.getElementById("resTitle");
  const resText = document.getElementById("resText");
  const shareBtn = document.getElementById("shareBtn");
  const resetBtn = document.getElementById("resetBtn");
  const hintBtn = document.getElementById("hintBtn");
  const dailyPlayBtn = document.getElementById("dailyPlayBtn");
  const startGate = document.getElementById("startGate");
  const startBtn = document.getElementById("startBtn");
  const streakVal = document.getElementById("streakVal");
  const lbList = document.getElementById("lbList");
  const statStreak = document.getElementById("statStreak");
  const statTotal = document.getElementById("statTotal");
  const statMistakes = document.getElementById("statMistakes");
  const statAvail = document.getElementById("statAvail");

  function fmt(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const ss = Math.floor(s % 60);
    const tenth = Math.floor((s * 10) % 10);
    return `${m}:${String(ss).padStart(2, "0")}.${tenth}`;
  }

  function elapsed() {
    return accum + (clockRunning ? (performance.now() - startAt) / 1000 : 0);
  }

  function tick() {
    if (!solved) timerEl.textContent = fmt(elapsed() + penalty);
  }

  function startClock() {
    startAt = performance.now();
    clockRunning = true;
    hasStarted = true;
    timerEl.classList.add("running");
    timerId = setInterval(tick, 50);
  }

  function pauseClock() {
    if (clockRunning) {
      accum += (performance.now() - startAt) / 1000;
      clockRunning = false;
    }
    clearInterval(timerId);
    timerId = null;
  }

  function resumeClock() {
    if (hasStarted && !solved && !clockRunning) {
      startAt = performance.now();
      clockRunning = true;
      timerId = setInterval(tick, 50);
    }
  }

  function renderDailyBoard() {
    boardEl.innerHTML = boardHtml(board, {
      selected,
      last: solved ? { from: SOLUTION.from, to: SOLUTION.to } : null,
      checkSq: solved ? KING_SQ : null,
      popSq: solved ? SOLUTION.to : null,
      hintSq: !solved && hinted ? SOLUTION.from : null,
      pickable: !solved && hasStarted ? (sq, p) => isBlack(p) : null,
    });
    boardEl.classList.toggle("aiming", !!selected && !solved);
  }

  function updateStatsUI() {
    const days = dailyStats.currentStreak;
    statStreak.innerHTML = `${days}<em>day${days === 1 ? "" : "s"}</em>`;
    statTotal.textContent = String(dailyStats.totalPoints);
    statMistakes.textContent = String(dailyStats.todayMistakes);
    const pts = dailyStats.todaySolved ? dailyStats.todayScore : potentialScore();
    statAvail.innerHTML = `${pts}<em>pts</em>`;
    streakVal.textContent = String(days);
  }

  function refreshDailyEval() {
    const token = ++dailyEvalToken;
    setEval(EvalBar.daily, null, true);
    engineAnalyze(FEN, {
      depth: 12,
      onInfo: (ev) => { if (token === dailyEvalToken) setEval(EvalBar.daily, ev, false); },
    }).then((res) => {
      if (token !== dailyEvalToken) return;
      if (res && res.cancelled) return;
      if (res && res.eval) setEval(EvalBar.daily, res.eval, false);
      else setEval(EvalBar.daily, null, false);
    });
  }

  function initPuzzle() {
    clearInterval(timerId);
    timerId = null;
    board = parseFen(FEN);
    selected = null;
    solved = false;
    wrong = 0;
    penalty = 0;
    hinted = false;
    startAt = 0;
    accum = 0;
    clockRunning = false;
    hasStarted = false;
    finalTime = null;
    userEntry = null;

    timerEl.textContent = "0:00.0";
    timerEl.classList.remove("running", "done");
    statusEl.textContent = "Black to move · find the trap";
    statusEl.className = "status";
    document.getElementById("penaltyNote").textContent = "+10s & −15 pts per wrong move · Hint −20 pts";

    resultCard.classList.remove("solved");
    resKicker.textContent = "TODAY'S TRAP";
    resTitle.textContent = "Mate in 1";
    resText.textContent = dailyStats.todaySolved
      ? `You already banked ${dailyStats.todayScore} pts today. Replay for practice — your points and streak are safe.`
      : "Tap a black piece, then tap its square. Wrong move: +10s and −15 pts. Hint: −20 pts.";
    shareBtn.hidden = true;
    shareBtn.textContent = "Copy result";
    dailyPlayBtn.hidden = true;
    resetBtn.hidden = true;
    hintBtn.hidden = false;
    hintBtn.disabled = false;
    hintBtn.innerHTML = '💡 Hint <span class="btn-cost">−' + HINT_PENALTY + ' pts</span>';
    startGate.hidden = false;

    toastEl.className = "toast";
    renderDailyBoard();
    updateStatsUI();
    renderLeaderboard();
    refreshDailyEval();
  }

  function startChallenge() {
    if (hasStarted || solved) return;
    startGate.hidden = true;
    Sound.click();
    startClock();
    renderDailyBoard();
    statusEl.textContent = "Black to move · find the trap";
    statusEl.className = "status";
  }

  function onSquare(sq) {
    if (solved || !hasStarted) return;
    const piece = board[sq];

    if (!selected) {
      if (isBlack(piece)) {
        selected = sq;
        Sound.click();
        renderDailyBoard();
        statusEl.textContent = "Now tap its destination square";
        statusEl.className = "status";
      }
      return;
    }

    if (sq === selected) {
      selected = null;
      renderDailyBoard();
      statusEl.textContent = "Black to move · find the trap";
      return;
    }

    if (isBlack(piece)) {
      selected = sq;
      Sound.click();
      renderDailyBoard();
      return;
    }

    if (selected === SOLUTION.from && sq === SOLUTION.to) {
      success();
    } else {
      wrongMove();
    }
  }

  function wrongMove() {
    wrong += 1;
    penalty += PENALTY;
    selected = null;
    renderDailyBoard();
    tick();
    shakeBoard(boardEl);

    let ptsNote = "";
    if (!dailyStats.todaySolved) {
      dailyStats.todayMistakes += 1;
      saveDailyStats();
      updateStatsUI();
      ptsNote = ` · −${MISTAKE_PENALTY} pts`;
    }
    statusEl.textContent = `Not the trap — +${PENALTY}s penalty. Try again.`;
    statusEl.className = "status warn";
    toastOn(toastEl, `+${PENALTY}s${ptsNote} — not the trap`, "warn");
    resText.textContent = `Not it. +${PENALTY}s${ptsNote} added — ${wrong} wrong move${wrong > 1 ? "s" : ""} so far.`;
    Sound.wrong();
  }

  function success() {
    const e = elapsed();
    solved = true;
    clearInterval(timerId);
    timerId = null;
    clockRunning = false;
    finalTime = Math.round((e + penalty) * 10) / 10;

    board[SOLUTION.to] = board[SOLUTION.from];
    delete board[SOLUTION.from];
    selected = null;
    renderDailyBoard();

    timerEl.textContent = fmt(finalTime);
    timerEl.classList.add("done");
    statusEl.textContent = `Checkmate — ${SOLUTION.san} · ${finalTime.toFixed(1)}s`;
    statusEl.className = "status win";

    // Bank the daily score once; replays today don't double-count.
    const firstSolve = !dailyStats.todaySolved;
    let earned;
    if (firstSolve) {
      earned = potentialScore();
      const yest = yesterdayKey();
      dailyStats.currentStreak = dailyStats.lastCompletedDate === yest ? dailyStats.currentStreak + 1 : 1;
      dailyStats.maxStreak = Math.max(dailyStats.maxStreak, dailyStats.currentStreak);
      dailyStats.totalPoints += earned;
      dailyStats.lastCompletedDate = dateKey();
      dailyStats.todaySolved = true;
      dailyStats.todayScore = earned;
      saveDailyStats();
    } else {
      earned = dailyStats.todayScore;
    }
    updateStatsUI();

    resultCard.classList.add("solved");
    resKicker.textContent = firstSolve ? "SOLVED — CHECKMATE!" : "SOLVED — PRACTICE REPLAY";
    resTitle.textContent = SOLUTION.san;
    resText.textContent = firstSolve
      ? `⚡ ${finalTime.toFixed(1)}s · ${wrong} wrong · 🏆 ${earned} pts · 🔥 ${dailyStats.currentStreak}-day streak`
      : `Replay done in ${finalTime.toFixed(1)}s — today's ${earned} pts are already banked.`;
    shareBtn.hidden = false;
    shareBtn.textContent = "Copy result";
    dailyPlayBtn.hidden = false;
    resetBtn.hidden = false;
    hintBtn.hidden = true;

    setEval(EvalBar.daily, { cp: null, mate: -1, share: 0, label: "-M1", depth: 1, best: null, turn: "w" }, false);

    toastOn(toastEl, `CHECKMATE! ${SOLUTION.san}`, "win", 2000);
    Sound.win();

    userEntry = { name: "You", t: finalTime, streak: dailyStats.currentStreak, you: true };
    renderLeaderboard();
  }

  function renderLeaderboard() {
    const base = BOARDS[activeTab].map((p) => ({ ...p }));
    let rows = base;
    if (activeTab === "today" && userEntry) rows = [...base, userEntry].sort((a, b) => a.t - b.t);
    lbList.innerHTML = rows.map((p, i) => {
      const rank = i + 1;
      const cls = ["lb-row"];
      if (i % 2 === 1) cls.push("alt");
      if (rank <= 3) cls.push("top");
      if (p.you) cls.push("you");
      const initial = (p.name.replace(/[^a-zA-Z]/g, "").slice(0, 1) || "?").toUpperCase();
      return `<li class="${cls.join(" ")}">
        <span class="lb-rank">${rank}</span>
        <span class="lb-avatar">${p.you ? "★" : initial}</span>
        <span class="lb-name">${p.you ? "You" : escapeHtml(p.name)}</span>
        <span class="lb-time">${p.t.toFixed(1)}s</span>
        <span class="lb-streak">🔥 ${p.streak}</span>
      </li>`;
    }).join("");
  }

  boardEl.addEventListener("click", (ev) => {
    const el = ev.target.closest(".sq");
    if (el) onSquare(el.dataset.square);
  });

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      renderLeaderboard();
    });
  });

  shareBtn.addEventListener("click", async () => {
    if (finalTime == null) return;
    const pts = dailyStats.todayScore == null ? "" : ` · 🏆 ${dailyStats.todayScore} pts`;
    const text = `Trap of the Day #${ISSUE} — The Kieninger Trap · ${SOLUTION.san}\n⚡ ${finalTime.toFixed(1)}s${pts} · 🔥 ${dailyStats.currentStreak}-day streak\n${location.href}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (err) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove();
    }
    shareBtn.textContent = ok ? "Copied!" : "Copy failed";
    setTimeout(() => { shareBtn.textContent = "Copy result"; }, 1600);
  });

  resetBtn.addEventListener("click", initPuzzle);

  hintBtn.addEventListener("click", () => {
    if (solved || hinted) return;
    hinted = true;
    if (!dailyStats.todaySolved) {
      dailyStats.todayHintsUsed += 1;
      saveDailyStats();
      updateStatsUI();
    }
    hintBtn.disabled = true;
    hintBtn.innerHTML = `💡 Hint used <span class="btn-cost">−${HINT_PENALTY} pts</span>`;
    renderDailyBoard();
    Sound.click();
    statusEl.textContent = "Hint: move the knight on e5 → gold square";
    statusEl.className = "status";
    toastOn(toastEl, `Hint used −${HINT_PENALTY} pts`, "warn", 1400);
  });

  dailyPlayBtn.addEventListener("click", () => startFreePlayFromDaily());

  startBtn.addEventListener("click", startChallenge);

  // =====================================================================
  //  Views: Daily Trap / Learn / Knowledge Center
  // =====================================================================
  const viewDaily = document.getElementById("viewDaily");
  const viewLearn = document.getElementById("viewLearn");
  const viewKnowledge = document.getElementById("viewKnowledge");
  const viewReel = document.getElementById("viewReel");
  const goLearn = document.getElementById("goLearn");
  const brandHome = document.getElementById("brandHome");
  const knowledgeGrid = document.getElementById("knowledgeGrid");
  const knowledgeLearnLink = document.getElementById("knowledgeLearnLink");
  let lastView = "daily";
  let activeView = "daily";

  function setView(name) {
    if (name !== "daily" && name !== "learn" && name !== "knowledge" && name !== "reel") name = "daily";
    if (name !== "daily") pauseClock();
    if (name === "daily" && lastView !== "daily") resumeClock();
    if (name !== "reel") {
      stopReelPlay();
      document.body.classList.remove("reel-focus");
    }
    lastView = name;
    activeView = name;
    viewDaily.hidden = name !== "daily";
    viewLearn.hidden = name !== "learn";
    viewKnowledge.hidden = name !== "knowledge";
    viewReel.hidden = name !== "reel";
    document.querySelectorAll(".navtab").forEach((b) => {
      const on = b.dataset.view === name;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    if (name === "daily") {
      if (learn.mode === "play") pausePlayForView();
      if (!solved) refreshDailyEval();
    } else if (name === "learn") {
      if (learn.mode === "play") resumePlayForView();
      else {
        learnEvalFen = null;
        evalLearnPosition();
      }
    } else if (learn.mode === "play") {
      pausePlayForView();
    }
    window.scrollTo(0, 0);
    if (name === "reel") onReelShown();
    else if (document.body.classList.contains("reel-focus")) document.body.classList.remove("reel-focus");
  }

  document.querySelectorAll(".navtab").forEach((b) => {
    b.addEventListener("click", () => setView(b.dataset.view));
  });
  goLearn.addEventListener("click", () => setView("learn"));
  brandHome.addEventListener("click", () => setView("daily"));
  brandHome.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      setView("daily");
    }
  });
  knowledgeLearnLink.addEventListener("click", () => openLearnLine("opening"));

  // =====================================================================
  //  LEARN — Budapest Gambit: Opening line + Trap line (coach mode)
  // =====================================================================
  const COURSE = window.TOTD_COURSE;
  const LEARN_KEY = "totd-learned";

  const learnBoardEl = document.getElementById("learnBoard");
  const learnToastEl = document.getElementById("learnToast");
  const learnPlyEl = document.getElementById("learnPly");
  const learnStatusEl = document.getElementById("learnStatus");
  const learnHintEl = document.getElementById("learnHint");
  const coachTextEl = document.getElementById("coachText");
  const tryAgainBtn = document.getElementById("tryAgainBtn");
  const learnPrevEl = document.getElementById("learnPrev");
  const learnNextEl = document.getElementById("learnNext");
  const learnTrainEl = document.getElementById("learnTrain");
  const learnPlayEl = document.getElementById("learnPlay");
  const learnStudyEl = document.getElementById("learnStudy");
  const courseProgressEl = document.getElementById("courseProgress");
  const lineSelectEl = document.getElementById("lineSelect");
  const lineCountEl = document.getElementById("lineCount");
  const PLAY_DEPTH = 12;

  const learn = {
    lineIdx: 0,
    mode: "study",
    step: 0,
    selected: null,
    autoPending: false,
    popSq: null,
    timer: null,
    wrong: false,
    play: null,
    learned: loadJson(LEARN_KEY, {}),
  };

  function currentLine() { return COURSE.lines[learn.lineIdx]; }

  function positionAt(line, step) {
    const map = parseFen(COURSE.startFen);
    for (let i = 0; i < step; i += 1) applyMoveToMap(map, line.moves[i]);
    return map;
  }

  function nextExpected(line) {
    return learn.step < line.moves.length ? line.moves[learn.step] : null;
  }

  // ---------------------------------------------------------------------
  //  Stockfish: eval bar for study/train, plus "Continue vs Stockfish"
  // ---------------------------------------------------------------------
  let learnEvalToken = 0;
  let learnEvalFen = null;

  function learnFen() {
    if (learn.mode === "play" && learn.play) return learn.play.game.fen();
    const line = currentLine();
    if (learn.step <= 0) return COURSE.startFen;
    return line.moves[learn.step - 1].fen || COURSE.startFen;
  }

  function applyLearnEval(ev, token) {
    if (token !== learnEvalToken) return;
    if (ev) setEval(EvalBar.learn, ev, false);
  }

  function evalLearnPosition() {
    if (activeView !== "learn") return;
    if (learn.mode === "play") return; // free play drives its own engine calls
    const fen = learnFen();
    if (fen === learnEvalFen) return;
    learnEvalFen = fen;
    const token = ++learnEvalToken;
    setEval(EvalBar.learn, null, true);
    engineAnalyze(fen, {
      depth: PLAY_DEPTH,
      onInfo: (ev) => applyLearnEval(ev, token),
    }).then((res) => {
      if (token !== learnEvalToken || !res || res.cancelled) return;
      if (res.eval) applyLearnEval(res.eval, token);
      else setEval(EvalBar.learn, null, false);
    });
  }

  function analyzePlayEval() {
    const ps = learn.play;
    if (!ps || learn.mode !== "play" || activeView !== "learn") return;
    const token = ++learnEvalToken;
    setEval(EvalBar.learn, null, true);
    engineAnalyze(ps.game.fen(), {
      depth: PLAY_DEPTH,
      onInfo: (ev) => applyLearnEval(ev, token),
    }).then((res) => {
      if (token !== learnEvalToken || !res || res.cancelled) return;
      if (res.eval) applyLearnEval(res.eval, token);
      else setEval(EvalBar.learn, null, false);
    });
  }

  function findKing(game) {
    const map = parseFen(game.fen());
    const king = game.turn() === "w" ? "K" : "k";
    for (const sq in map) if (map[sq] === king) return sq;
    return null;
  }

  function finishPlay() {
    const ps = learn.play;
    if (!ps) return;
    const g = ps.game;
    ps.over = true;
    ps.thinking = false;
    ps.token += 1;
    if (g.in_checkmate()) {
      // chess.js: turn() is the side to move — if it's White, Black delivered mate.
      if (g.turn() === "w") {
        ps.endMsg = "Checkmate — you beat Stockfish! 🏆";
        Sound.win();
        toastOn(learnToastEl, "Checkmate — you beat Stockfish!", "win", 2400);
      } else {
        ps.endMsg = "Checkmate — Stockfish wins this one.";
        Sound.wrong();
        toastOn(learnToastEl, "Checkmate — Stockfish wins", "warn", 2000);
      }
    } else if (g.in_draw() || g.in_stalemate() || g.in_threefold_repetition() || g.insufficient_material()) {
      ps.endMsg = "Draw — the game is over.";
      toastOn(learnToastEl, "Draw", "", 1600);
    } else {
      ps.endMsg = "Game over.";
    }
    renderLearnBoard();
    updateLearnUI();
    analyzePlayEval();
  }

  function playEngineTurn() {
    const ps = learn.play;
    if (!ps || learn.mode !== "play" || activeView !== "learn") return;
    const g = ps.game;
    if (g.game_over()) { finishPlay(); return; }
    if (g.turn() !== "w") {
      ps.thinking = false;
      renderLearnBoard();
      updateLearnUI();
      analyzePlayEval();
      return;
    }
    ps.thinking = true;
    updateLearnUI();
    renderLearnBoard();
    const token = ++learnEvalToken;
    const playToken = ++ps.token;
    setEval(EvalBar.learn, null, true);
    engineAnalyze(g.fen(), {
      depth: PLAY_DEPTH,
      onInfo: (ev) => { if (token === learnEvalToken) applyLearnEval(ev, token); },
    }).then((res) => {
      if (learn.mode !== "play" || learn.play !== ps || token !== learnEvalToken || playToken !== ps.token) return;
      ps.thinking = false;
      if (!res || res.cancelled) { updateLearnUI(); return; }
      if (res.error) {
        ps.over = true;
        ps.endMsg = "Stockfish couldn't load — free play needs WebAssembly. Everything else still works.";
        updateLearnUI();
        return;
      }
      if (!res.best) { updateLearnUI(); return; }
      let mv = null;
      try {
        mv = g.move({ from: res.best.slice(0, 2), to: res.best.slice(2, 4), promotion: res.best[4] || "q" });
      } catch (e) { mv = null; }
      if (!mv) { updateLearnUI(); return; }
      ps.last = { from: mv.from, to: mv.to };
      ps.note = `Stockfish played ${mv.san}. Your move.`;
      Sound.move(mv, g);
      if (g.game_over()) { finishPlay(); return; }
      renderLearnBoard();
      updateLearnUI();
      analyzePlayEval();
    });
  }

  function onPlaySquare(sq) {
    const ps = learn.play;
    if (!ps || learn.mode !== "play" || ps.over || ps.thinking) return;
    const g = ps.game;
    if (g.turn() !== "b") return;
    const map = parseFen(g.fen());
    const piece = map[sq];
    if (!learn.selected) {
      if (isBlack(piece)) {
        learn.selected = sq;
        Sound.click();
        renderLearnBoard();
      }
      return;
    }
    if (sq === learn.selected) {
      learn.selected = null;
      renderLearnBoard();
      return;
    }
    if (isBlack(piece)) {
      learn.selected = sq;
      Sound.click();
      renderLearnBoard();
      return;
    }
    let mv = null;
    try {
      mv = g.move({ from: learn.selected, to: sq, promotion: "q" });
    } catch (e) { mv = null; }
    learn.selected = null;
    if (!mv) {
      renderLearnBoard();
      shakeBoard(learnBoardEl);
      Sound.wrong();
      toastOn(learnToastEl, "Not a legal move", "warn", 1200);
      return;
    }
    ps.last = { from: mv.from, to: mv.to };
    ps.note = "";
    Sound.move(mv, g);
    if (g.game_over()) { finishPlay(); return; }
    renderLearnBoard();
    updateLearnUI();
    playEngineTurn();
  }

  function startFreePlay() {
    const line = currentLine();
    if (line.mate || learn.step < line.moves.length) return;
    clearTimeout(learn.timer);
    learn.timer = null;
    let g;
    try {
      g = new Chess(COURSE.startFen);
      line.moves.forEach((mv) => g.move(mv.san));
    } catch (e) {
      toastOn(learnToastEl, "Could not set up free play", "warn", 1600);
      return;
    }
    const lastMv = line.moves[line.moves.length - 1];
    learn.mode = "play";
    learn.selected = null;
    learn.wrong = false;
    learn.autoPending = false;
    learnEvalFen = null;
    learn.play = {
      game: g,
      token: 0,
      thinking: false,
      over: false,
      last: lastMv ? { from: lastMv.from, to: lastMv.to } : null,
      note: "",
      endMsg: "",
    };
    playEngineTurn();
  }

  function stopFreePlay() {
    const ps = learn.play;
    if (ps) ps.token += 1;
    learn.play = null;
    learn.mode = "study";
    learn.step = currentLine().moves.length;
    learn.selected = null;
    learn.popSq = null;
    learn.wrong = false;
    learnEvalFen = null;
    renderLearnBoard();
    updateLearnUI();
  }

  function pausePlayForView() {
    const ps = learn.play;
    if (!ps) return;
    ps.token += 1;
    if (ps.thinking) {
      ps.thinking = false;
      ps.note = "";
    }
  }

  function resumePlayForView() {
    const ps = learn.play;
    if (!ps || ps.over) { updateLearnUI(); return; }
    if (ps.game.turn() === "w") {
      playEngineTurn();
    } else {
      renderLearnBoard();
      updateLearnUI();
      analyzePlayEval();
    }
  }

  function startFreePlayFromDaily() {
    const idx = Math.max(0, COURSE.lines.findIndex((ln) => ln.id === "opening"));
    selectLine(idx);
    const line = currentLine();
    if (line.mate) return;
    learn.step = line.moves.length;
    learn.popSq = line.moves.length ? line.moves[line.moves.length - 1].to : null;
    setView("learn");
    startFreePlay();
  }

  function renderLearnBoard() {
    if (learn.mode === "play" && learn.play) {
      const ps = learn.play;
      const g = ps.game;
      const map = parseFen(g.fen());
      const myTurn = g.turn() === "b" && !ps.over && !ps.thinking;
      learnBoardEl.innerHTML = boardHtml(map, {
        selected: learn.selected,
        last: ps.last,
        checkSq: g.in_check() ? findKing(g) : null,
        pickable: myTurn ? (sq, p) => isBlack(p) : null,
      });
      learnBoardEl.classList.toggle("aiming", !!learn.selected);
      return;
    }
    const line = currentLine();
    const map = positionAt(line, learn.step);
    const last = learn.step > 0 ? { from: line.moves[learn.step - 1].from, to: line.moves[learn.step - 1].to } : null;
    const exp = nextExpected(line);
    const userTurn = learn.mode === "train" && exp && exp.color === "b" && !learn.autoPending;
    learnBoardEl.innerHTML = boardHtml(map, {
      selected: learn.selected,
      last,
      popSq: learn.popSq,
      pickable: userTurn ? (sq, p) => isBlack(p) : null,
    });
    learnBoardEl.classList.toggle("aiming", !!learn.selected);
  }

  const PIECE_WORD = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

  function describeMove(mv) {
    if (mv.san === "O-O") return "castles kingside";
    if (mv.san === "O-O-O") return "castles queenside";
    const base = PIECE_WORD[mv.piece] || "piece";
    if (mv.san.includes("x")) return `${base} takes ${mv.to}`;
    return `${base} to ${mv.to}`;
  }

  function coachComment() {
    const line = currentLine();
    const n = line.moves.length;
    if (learn.mode === "play" && learn.play) {
      const ps = learn.play;
      if (ps.over) return ps.endMsg || "Game over.";
      if (ps.thinking) return "Stockfish is thinking…";
      if (ps.note) return ps.note;
      return "Free play — you're Black vs Stockfish. Your move!";
    }
    if (learn.wrong && learn.step < n) {
      return `Not quite — this course recommends playing ${describeMove(line.moves[learn.step])}.`;
    }
    if (learn.step >= n) return line.finish;
    return line.comments[learn.step] || (line.moves[learn.step].color === "w" ? "White moves." : "Play Black's move.");
  }

  function updateLearnUI() {
    const line = currentLine();
    const n = line.moves.length;
    const playing = learn.mode === "play" && !!learn.play;
    const study = learn.mode === "study";
    const ps = learn.play;
    const g = playing ? ps.game : null;

    coachTextEl.textContent = coachComment();
    tryAgainBtn.hidden = playing || !learn.wrong;
    if (playing) {
      const plies = g.history().length;
      learnPlyEl.textContent = `${plies} plies`;
    } else {
      learnPlyEl.textContent = `${learn.step} / ${n}`;
    }
    lineCountEl.textContent = `#${learn.lineIdx + 1} / ${COURSE.lines.length}`;
    lineSelectEl.value = String(learn.lineIdx);

    learnPrevEl.hidden = !study;
    learnNextEl.hidden = !study;
    learnPlayEl.hidden = playing || !(learn.step >= n && !line.mate);
    learnTrainEl.hidden = playing || (!study && learn.step < n);
    learnTrainEl.textContent = study ? "Train as Black" : "Train again";
    learnStudyEl.hidden = study;
    learnStudyEl.textContent = playing ? "Stop free play" : "Back to study";
    learnPrevEl.disabled = learn.step <= 0;
    learnNextEl.disabled = learn.step >= n;

    const exp = nextExpected(line);
    if (playing) {
      if (ps.over) {
        const playerWon = g.in_checkmate() && g.turn() === "w";
        learnStatusEl.textContent = playerWon ? "Checkmate — you beat Stockfish! 🏆"
          : g.in_checkmate() ? "Checkmate — Stockfish wins" : "Game over";
        learnStatusEl.className = playerWon ? "status win" : "status warn";
        learnHintEl.textContent = "Stop free play to go back to the line";
      } else if (ps.thinking) {
        learnStatusEl.textContent = "Free play vs Stockfish — engine thinking…";
        learnStatusEl.className = "status";
        learnHintEl.textContent = "You are Black · Stockfish replies as White";
      } else {
        learnStatusEl.textContent = "Free play vs Stockfish — your move";
        learnStatusEl.className = "status";
        learnHintEl.textContent = "Tap a black piece, then its square";
      }
    } else if (study) {
      if (learn.step >= n) {
        learnStatusEl.textContent = line.mate ? "Checkmate — that's the trap ✓" : "End of the line";
        learnStatusEl.className = line.mate ? "status win" : "status";
        learnHintEl.textContent = line.mate ? "Train again or switch to the opening line" : "Train again, play it out vs Stockfish, or switch lines";
      } else {
        learnStatusEl.textContent = "Study mode — step through the line";
        learnStatusEl.className = "status";
        learnHintEl.textContent = "Use ◀ Prev / Next ▶ to step through";
      }
    } else if (!exp) {
      learnStatusEl.textContent = "Line complete ✓";
      learnStatusEl.className = "status win";
      learnHintEl.textContent = line.mate ? "Train again or switch to the opening line" : "Train again, continue vs Stockfish, or switch lines";
    } else if (exp.color === "w") {
      learnStatusEl.textContent = "Watch White's move…";
      learnStatusEl.className = "status";
      learnHintEl.textContent = "Black's reply comes next";
    } else if (learn.wrong) {
      learnStatusEl.textContent = "Not the move — try again";
      learnStatusEl.className = "status warn";
      learnHintEl.textContent = "Tap a black piece, then its square";
    } else {
      learnStatusEl.textContent = "Your move — play Black's move";
      learnStatusEl.className = "status";
      learnHintEl.textContent = "Tap a black piece, then its square";
    }

    if (!playing) evalLearnPosition();
  }

  function updateProgress() {
    const done = COURSE.lines.filter((ln) => learn.learned[ln.id]).length;
    courseProgressEl.textContent = `${done} / ${COURSE.lines.length} learned`;
  }

  function selectLine(i) {
    clearTimeout(learn.timer);
    learn.timer = null;
    if (learn.play) learn.play.token += 1;
    learn.play = null;
    learnEvalFen = null;
    learn.lineIdx = i;
    learn.mode = "study";
    learn.step = 0;
    learn.selected = null;
    learn.popSq = null;
    learn.autoPending = false;
    learn.wrong = false;
    renderLearnBoard();
    updateLearnUI();
  }

  function applyLearnMove(mv) {
    learn.step += 1;
    learn.popSq = mv.to;
    learn.selected = null;
    learn.wrong = false;
    Sound.place(mv.piece, mv.color);
    renderLearnBoard();
    updateLearnUI();
  }

  function finishTrain() {
    clearTimeout(learn.timer);
    learn.timer = null;
    Sound.win();
    toastOn(learnToastEl, "Line complete! ✓", "win", 2200);
    const id = currentLine().id;
    if (!learn.learned[id]) {
      learn.learned[id] = true;
      try { localStorage.setItem(LEARN_KEY, JSON.stringify(learn.learned)); } catch (e) { /* ignore */ }
    }
    updateLearnUI();
    updateProgress();
  }

  function advanceTrain() {
    const line = currentLine();
    clearTimeout(learn.timer);
    learn.timer = null;
    if (learn.mode !== "train") return;
    if (learn.step >= line.moves.length) { finishTrain(); return; }
    const exp = line.moves[learn.step];
    if (exp.color === "w") {
      learn.autoPending = true;
      updateLearnUI();
      renderLearnBoard();
      learn.timer = setTimeout(() => {
        learn.autoPending = false;
        applyLearnMove(line.moves[learn.step]);
        if (learn.step >= line.moves.length) { finishTrain(); return; }
        advanceTrain();
      }, 650);
    } else {
      learn.autoPending = false;
      updateLearnUI();
      renderLearnBoard();
    }
  }

  function startTrain() {
    clearTimeout(learn.timer);
    learn.timer = null;
    if (learn.play) learn.play.token += 1;
    learn.play = null;
    learn.mode = "train";
    learn.step = 0;
    learn.selected = null;
    learn.popSq = null;
    learn.autoPending = false;
    learn.wrong = false;
    updateLearnUI();
    renderLearnBoard();
    advanceTrain();
  }

  function backToStudy() {
    clearTimeout(learn.timer);
    learn.timer = null;
    if (learn.play) learn.play.token += 1;
    learn.play = null;
    learnEvalFen = null;
    learn.autoPending = false;
    learn.mode = "study";
    learn.selected = null;
    learn.wrong = false;
    learn.step = Math.min(learn.step, currentLine().moves.length);
    updateLearnUI();
    renderLearnBoard();
  }

  learnPrevEl.addEventListener("click", () => {
    if (learn.mode !== "study" || learn.step <= 0) return;
    learn.step -= 1;
    learn.popSq = null;
    learn.wrong = false;
    Sound.click();
    renderLearnBoard();
    updateLearnUI();
  });

  learnNextEl.addEventListener("click", () => {
    const line = currentLine();
    if (learn.mode !== "study" || learn.step >= line.moves.length) return;
    const mv = line.moves[learn.step];
    learn.step += 1;
    learn.popSq = mv.to;
    learn.wrong = false;
    Sound.place(mv.piece, mv.color);
    renderLearnBoard();
    updateLearnUI();
  });

  learnTrainEl.addEventListener("click", startTrain);
  learnPlayEl.addEventListener("click", startFreePlay);
  learnStudyEl.addEventListener("click", () => {
    if (learn.mode === "play") stopFreePlay();
    else backToStudy();
  });

  tryAgainBtn.addEventListener("click", () => {
    learn.wrong = false;
    learn.selected = null;
    renderLearnBoard();
    updateLearnUI();
  });

  learnBoardEl.addEventListener("click", (ev) => {
    const el = ev.target.closest(".sq");
    if (!el) return;
    if (learn.mode === "play") {
      onPlaySquare(el.dataset.square);
      return;
    }
    if (learn.mode !== "train") return;
    const line = currentLine();
    const exp = nextExpected(line);
    if (!exp || exp.color !== "b" || learn.autoPending) return;
    const sq = el.dataset.square;
    const map = positionAt(line, learn.step);
    const piece = map[sq];

    if (!learn.selected) {
      if (isBlack(piece)) {
        learn.selected = sq;
        Sound.click();
        renderLearnBoard();
      }
      return;
    }
    if (sq === learn.selected) {
      learn.selected = null;
      renderLearnBoard();
      return;
    }
    if (isBlack(piece)) {
      learn.selected = sq;
      Sound.click();
      renderLearnBoard();
      return;
    }
    if (learn.selected === exp.from && sq === exp.to) {
      applyLearnMove(exp);
      if (learn.step >= line.moves.length) { finishTrain(); return; }
      advanceTrain();
    } else {
      learn.selected = null;
      learn.wrong = true;
      renderLearnBoard();
      shakeBoard(learnBoardEl);
      Sound.wrong();
      updateLearnUI();
    }
  });

  // =====================================================================
  //  KNOWLEDGE CENTER — reference notes (data in knowledge.js)
  // =====================================================================
  function openLearnLine(id) {
    const idx = Math.max(0, COURSE.lines.findIndex((ln) => ln.id === id));
    selectLine(idx);
    setView("learn");
  }

  function renderKnowledge() {
    const data = window.TOTD_KNOWLEDGE;
    if (!knowledgeGrid || !data || !Array.isArray(data.entries)) return;
    knowledgeGrid.innerHTML = data.entries.map((entry) => {
      const moves = (entry.sampleLine || []).map((san, i) => {
        const num = i % 2 === 0 ? `<span class="knum">${i / 2 + 1}.</span>` : "";
        return `<span class="kline-move">${num}${escapeHtml(san)}</span>`;
      }).join("");
      const ideas = (entry.keyIdeas || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("");
      const sideLabel = entry.side === "black" ? "Black repertoire"
        : entry.side === "white" ? "White repertoire" : "Both sides";
      const preview = entry.fenPreview
        ? `<div class="board" role="img" aria-label="Preview position — ${escapeHtml(entry.name)}">${boardHtml(parseFen(entry.fenPreview))}</div>`
        : "";
      return `<article class="kcard">
        <div class="kcard-top">
          <span class="kcard-eco">${escapeHtml(entry.eco || "")}</span>
          <span class="kpill">${escapeHtml(entry.category || "Opening")}</span>
          <span class="kpill side">${escapeHtml(sideLabel)}</span>
        </div>
        <div class="kcard-main">
          <div class="kboard">${preview}</div>
          <div class="kbody">
            <h2>${escapeHtml(entry.name)}</h2>
            <p class="kcard-summary">${escapeHtml(entry.summary)}</p>
            <ul class="kideas">${ideas}</ul>
            <div class="kline"><span class="kline-label">SAMPLE LINE</span>${moves}</div>
            <div class="kcard-actions">
              <button class="btn gold" type="button" data-learn="${escapeHtml(entry.learnLine || "opening")}">Study the opening &amp; trap in Learn →</button>
            </div>
          </div>
        </div>
      </article>`;
    }).join("");
    knowledgeGrid.querySelectorAll("[data-learn]").forEach((b) => {
      b.addEventListener("click", () => openLearnLine(b.dataset.learn));
    });
  }

  // =====================================================================
  //  REEL MODE — 9:16 presentation studio for recording trap Reels
  // =====================================================================
  const REEL_BUNDLE = window.TOTD_REEL;
  const REELS = REEL_BUNDLE && Array.isArray(REEL_BUNDLE.reels)
    ? REEL_BUNDLE.reels
    : (REEL_BUNDLE && Array.isArray(REEL_BUNDLE.steps) ? [REEL_BUNDLE] : []);
  const REEL_DEFAULT_ID = (REEL_BUNDLE && REEL_BUNDLE.defaultTrap) || (REELS[0] && REELS[0].id) || "";
  const reelStageEl = document.getElementById("reelStage");
  const reelBoardEl = document.getElementById("reelBoard");
  const reelArrowsEl = document.getElementById("reelArrows");
  const reelBadgesEl = document.getElementById("reelBadges");
  const reelCaptionEl = document.getElementById("reelCaption");
  const reelProgressEl = document.getElementById("reelProgress");
  const reelStepBadge = document.getElementById("reelStepBadge");
  const reelEvalEl = document.getElementById("reelEval");
  const reelEvalFill = document.getElementById("reelEvalFill");
  const reelEvalTag = document.getElementById("reelEvalTag");
  const reelPlayBtn = document.getElementById("reelPlayBtn");
  const reelPrevBtn = document.getElementById("reelPrevBtn");
  const reelNextBtn = document.getElementById("reelNextBtn");
  const reelResetBtn = document.getElementById("reelResetBtn");
  const reelFocusBtn = document.getElementById("reelFocusBtn");
  const reelFullBtn = document.getElementById("reelFullBtn");
  const reelRecBtn = document.getElementById("reelRecBtn");
  const reelPickEl = document.getElementById("reelPick");
  const reelHookEl = document.getElementById("reelHook");
  const reelOverlineEl = document.getElementById("reelOverline");
  const reelTitleEl = document.getElementById("reelTitle");
  const reelSubtitleEl = document.getElementById("reelSubtitle");
  const reelBrandEl = document.getElementById("reelBrand");
  const reelControlsEl = document.getElementById("reelControls");
  const reelSpeedBtns = Array.from(document.querySelectorAll(".speed-btn"));
  let reelRecorder = null;
  let reelRecChunks = [];

  const REEL_SPEED_KEY = "totd-reel-speed";
  const REEL_TRAP_KEY = "totd-reel-trap";
  const reel = {
    trapIdx: 0,
    step: 0,
    playing: false,
    speed: 1.5,
    timer: null,
  };
  try {
    const savedSpeed = parseFloat(localStorage.getItem(REEL_SPEED_KEY));
    if (savedSpeed === 1 || savedSpeed === 1.5 || savedSpeed === 2 || savedSpeed === 3) reel.speed = savedSpeed;
    const savedTrap = localStorage.getItem(REEL_TRAP_KEY);
    const savedIdx = REELS.findIndex((r) => r.id === savedTrap);
    if (savedIdx >= 0) reel.trapIdx = savedIdx;
    else {
      const defIdx = REELS.findIndex((r) => r.id === REEL_DEFAULT_ID);
      reel.trapIdx = defIdx >= 0 ? defIdx : 0;
    }
  } catch (e) { /* ignore */ }

  function currentReel() { return REELS[reel.trapIdx] || REELS[0] || null; }

  function reelMoveCount() {
    const R = currentReel();
    return R ? R.steps.length - 1 : 0;
  }

  function applyReelMeta() {
    const R = currentReel();
    if (!R) return;
    reelHookEl.textContent = R.hook || "";
    reelOverlineEl.textContent = R.overline || "";
    reelTitleEl.textContent = R.title || "";
    reelSubtitleEl.textContent = R.subtitle || "";
    reelBrandEl.textContent = R.brand || "CHECKMATE QUEST";
    if (reelPickEl) reelPickEl.value = String(reel.trapIdx);
    if (reelProgressEl) {
      reelProgressEl.innerHTML = Array.from({ length: reelMoveCount() }, () => '<span class="reel-seg"></span>').join("");
    }
  }

  function reelSquarePoint(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = 8 - parseInt(sq[1], 10);
    return [f + 0.5, r + 0.5];
  }

  const PIECE_TYPE = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

  function reelArrowPoints(piece, from, to, map) {
    const [x1, y1] = reelSquarePoint(from);
    const [x2, y2] = reelSquarePoint(to);
    if (piece === "knight") {
      // L-shaped knight arrow; pick the elbow whose legs cross fewer occupied squares
      const corners = [[x2, y1], [x1, y2]];
      const occupied = (leg) => {
        let n = 0;
        const [ax, ay, bx, by] = leg;
        const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
        const ux = Math.sign(bx - ax), uy = Math.sign(by - ay);
        for (let s = 1; s < steps; s += 1) {
          const sq = FILES[ax + ux * s] + (8 - (ay + uy * s));
          if (map[sq]) n += 1;
        }
        return n;
      };
      const score = (c) => occupied([x1, y1, c[0], c[1]]) + occupied([c[0], c[1], x2, y2]);
      const c = score(corners[0]) <= score(corners[1]) ? corners[0] : corners[1];
      return [[x1, y1], c, [x2, y2]];
    }
    return [[x1, y1], [x2, y2]];
  }

  function renderReelArrows(arrows, map, movedPiece, movedFrom) {
    if (!arrows || !arrows.length) { reelArrowsEl.innerHTML = ""; return; }
    const HEAD_LEN = 0.30, HEAD_W = 0.17, START_TRIM = 0.17, TIP_BACK = 0.12;
    let out = "";
    arrows.forEach((a, idx) => {
      let piece = null;
      const p = map[a.from];
      if (p) piece = PIECE_TYPE[p.toLowerCase()] || null;
      else if (movedFrom === a.from && movedPiece) piece = PIECE_TYPE[movedPiece] || null;
      const pts = reelArrowPoints(piece, a.from, a.to, map);
      const p0 = pts[0], pn = pts[pts.length - 1], prev = pts[pts.length - 2];
      const unit = (ax, ay, bx, by) => {
        const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
        return [dx / l, dy / l];
      };
      const [u0x, u0y] = unit(p0[0], p0[1], pts[1][0], pts[1][1]);
      const [u1x, u1y] = unit(prev[0], prev[1], pn[0], pn[1]);
      const sx = p0[0] + u0x * START_TRIM, sy = p0[1] + u0y * START_TRIM;
      const tipX = pn[0] - u1x * TIP_BACK, tipY = pn[1] - u1y * TIP_BACK;
      const baseX = tipX - u1x * HEAD_LEN, baseY = tipY - u1y * HEAD_LEN;
      const px = -u1y, py = u1x;
      const h1x = baseX + px * HEAD_W, h1y = baseY + py * HEAD_W;
      const h2x = baseX - px * HEAD_W, h2y = baseY - py * HEAD_W;
      let d = `M ${sx.toFixed(3)} ${sy.toFixed(3)}`;
      let len = Math.hypot(baseX - sx, baseY - sy);
      if (pts.length === 3) {
        const c = pts[1];
        d += ` L ${c[0].toFixed(3)} ${c[1].toFixed(3)}`;
        len = Math.hypot(c[0] - sx, c[1] - sy) + Math.hypot(baseX - c[0], baseY - c[1]);
      }
      d += ` L ${baseX.toFixed(3)} ${baseY.toFixed(3)}`;
      out += `<g class="reel-arrow ${a.color}" style="--d:${idx * 90}ms">`
        + `<path class="reel-arrow-line" d="${d}" style="--len:${len.toFixed(3)};stroke-dasharray:${len.toFixed(3)}" />`
        + `<polygon class="reel-arrow-head" points="${tipX.toFixed(3)},${tipY.toFixed(3)} ${h1x.toFixed(3)},${h1y.toFixed(3)} ${h2x.toFixed(3)},${h2y.toFixed(3)}" />`
        + `</g>`;
    });
    reelArrowsEl.innerHTML = out;
  }

  function renderReelBadge(badge) {
    if (!badge) { reelBadgesEl.innerHTML = ""; return; }
    const f = FILES.indexOf(badge.square[0]);
    const r = 8 - parseInt(badge.square[1], 10);
    const left = (((f + 1) / 8) * 100).toFixed(2);
    const top = ((r / 8) * 100).toFixed(2);
    const cls = badge.text === "!!" ? "b-great" : badge.text === "??" ? "b-blunder" : (badge.text === "?" || badge.text === "?!") ? "b-ques" : "b-good";
    reelBadgesEl.innerHTML = `<span class="reel-badge ${cls}" style="left:${left}%;top:${top}%">${escapeHtml(badge.text)}</span>`;
  }

  function playReelSound(kind, step) {
    if (kind === "capture") Sound.capture();
    else if (kind === "check") Sound.check();
    else if (kind === "blunder") Sound.wrong();
    else if (kind === "mate") Sound.win();
    else if (kind === "move" && step) Sound.place(step.piece, step.color);
  }

  function renderReel() {
    const R = currentReel();
    if (!R) return;
    const d = R.steps[reel.step];
    const map = parseFen(d.fen);
    const last = reel.step > 0 && d.from ? { from: d.from, to: d.to } : null;
    reelBoardEl.innerHTML = boardHtml(map, {
      last,
      checkSq: d.check || null,
      popSq: reel.step > 0 ? d.to : null,
    });
    renderReelArrows(d.arrows, map, d.piece, d.from);
    renderReelBadge(d.badge);
    const capCls = "reel-caption" + (d.badge && d.badge.text === "??" ? " blunder" : d.badge && d.badge.text === "!!" ? " brilliant" : "");
    reelCaptionEl.className = "reel-caption";
    void reelCaptionEl.offsetWidth;
    reelCaptionEl.className = capCls + " pop";
    reelCaptionEl.innerHTML = `<span class="cap-text">${d.label ? `<span class="move">${escapeHtml(d.label)}</span>` : ""}${escapeHtml(d.note)}</span>`;
    const ev = d.eval || { share: 0.5, label: "…" };
    const share = Math.max(0, Math.min(1, ev.share == null ? 0.5 : ev.share));
    reelEvalFill.style.height = `${(1 - share) * 100}%`;
    reelEvalTag.textContent = ev.label || "…";
    const blackWins = (ev.mate != null && ev.mate < 0) || (ev.mate === 0 && ev.turn === "w");
    reelEvalEl.classList.toggle("mate-black", !!blackWins);
    reelEvalEl.setAttribute("aria-label", "Stockfish evaluation: " + (ev.label || "…"));
    updateReelControls();
  }

  function updateReelControls() {
    if (!REELS.length) return;
    const n = reelMoveCount();
    reelStepBadge.textContent = `${reel.step} / ${n}`;
    reelPrevBtn.disabled = reel.step <= 0;
    reelNextBtn.disabled = reel.step >= n;
    reelPlayBtn.textContent = reel.playing ? "⏸ Pause" : (reel.step >= n ? "▶ Replay" : "▶ Play Trap");
    reelPlayBtn.setAttribute("aria-pressed", reel.playing ? "true" : "false");
    reelSpeedBtns.forEach((b) => {
      const on = parseFloat(b.dataset.speed) === reel.speed;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    if (reelProgressEl) {
      reelProgressEl.querySelectorAll(".reel-seg").forEach((seg, i) => {
        seg.classList.toggle("done", i < reel.step);
        seg.classList.toggle("cur", i === reel.step - 1);
      });
    }
    const focused = document.body.classList.contains("reel-focus");
    reelFocusBtn.innerHTML = focused
      ? '👁 Show UI <span class="kbd">H</span>'
      : '👁 Hide UI <span class="kbd">H</span>';
    if (reelRecBtn) {
      const recording = !!(reelRecorder && reelRecorder.state === "recording");
      reelRecBtn.textContent = recording ? "⏹ Stop rec" : "⏺ Record";
      reelRecBtn.classList.toggle("rec-on", recording);
      reelRecBtn.setAttribute("aria-pressed", recording ? "true" : "false");
    }
  }

  async function toggleReelRecording() {
    if (reelRecorder && reelRecorder.state === "recording") {
      reelRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || typeof MediaRecorder === "undefined") {
      if (reelRecBtn) {
        reelRecBtn.disabled = true;
        reelRecBtn.title = "This browser cannot record the screen — use OBS or your recorder.";
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
      const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
        .find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : undefined);
      reelRecorder = rec;
      reelRecChunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) reelRecChunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => { try { tr.stop(); } catch (e) { /* ignore */ } });
        const blob = new Blob(reelRecChunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const R = currentReel();
        a.download = `checkmate-quest-${(R && R.id ? R.id : "reel").replace(/_/g, "-")}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        reelRecorder = null;
        reelRecChunks = [];
        updateReelControls();
      };
      const track = stream.getVideoTracks()[0];
      if (track) track.addEventListener("ended", () => { if (reelRecorder && reelRecorder.state === "recording") reelRecorder.stop(); });
      rec.start();
      updateReelControls();
    } catch (err) {
      // picker cancelled or permission denied
      updateReelControls();
    }
  }

  function stopReelPlay() {
    reel.playing = false;
    if (reel.timer) { clearTimeout(reel.timer); reel.timer = null; }
    if (REELS.length) updateReelControls();
  }

  function reelGo(step, opts) {
    const o = opts || {};
    const n = reelMoveCount();
    const target = Math.max(0, Math.min(n, step));
    const prev = reel.step;
    if (target === prev && !o.force) return false;
    reel.step = target;
    renderReel();
    if (o.sound && target > prev && target > 0) {
      const d = currentReel().steps[target];
      playReelSound(d.sound, d);
    }
    return true;
  }

  function reelNext() { return reelGo(reel.step + 1, { sound: true }); }

  function reelPrev() {
    stopReelPlay();
    return reelGo(reel.step - 1, { sound: false });
  }

  function reelTick() {
    if (!reel.playing) return;
    const n = reelMoveCount();
    if (reel.step >= n) { stopReelPlay(); return; }
    reelGo(reel.step + 1, { sound: true });
    if (reel.step >= n) { stopReelPlay(); return; }
    reel.timer = setTimeout(reelTick, reel.speed * 1000);
  }

  function startReelPlay() {
    if (!REELS.length || reel.playing) return;
    if (reel.step >= reelMoveCount()) reelGo(0, { force: true });
    reel.playing = true;
    updateReelControls();
    if (reel.timer) clearTimeout(reel.timer);
    reel.timer = setTimeout(reelTick, 420);
  }

  function toggleReelPlay() {
    if (reel.playing) stopReelPlay();
    else startReelPlay();
  }

  function layoutReel() {
    if (activeView !== "reel" || !reelStageEl) return;
    const FW = 1080, FH = 1920;
    const focus = document.body.classList.contains("reel-focus");
    let availW, availH;
    if (focus) {
      availW = window.innerWidth - 16;
      availH = window.innerHeight - 16;
    } else {
      const studio = reelStageEl.parentElement;
      const rect = studio.getBoundingClientRect();
      availH = window.innerHeight - Math.max(0, rect.top) - 14;
      if (window.innerWidth <= 980) {
        availW = studio.clientWidth - 8;
        availH = Math.max(260, Math.min(availH, window.innerHeight * 0.68));
      } else {
        const controlsW = reelControlsEl ? reelControlsEl.offsetWidth : 344;
        availW = studio.clientWidth - controlsW - 34;
      }
    }
    const scale = Math.max(0.12, Math.min(availW / FW, availH / FH));
    reelStageEl.style.setProperty("--reel-scale", scale.toFixed(4));
  }

  function setReelFocus(on) {
    document.body.classList.toggle("reel-focus", !!on);
    updateReelControls();
    requestAnimationFrame(layoutReel);
  }

  function toggleReelFocus() {
    setReelFocus(!document.body.classList.contains("reel-focus"));
  }

  function onReelShown() {
    if (!REELS.length) return;
    applyReelMeta();
    renderReel();
    requestAnimationFrame(() => { layoutReel(); requestAnimationFrame(layoutReel); });
  }

  function initReel() {
    if (!REELS.length) return;
    if (reelPickEl) {
      reelPickEl.innerHTML = REELS.map((R, i) =>
        `<option value="${i}">${escapeHtml(R.pickerLabel || R.title || R.id)}</option>`).join("");
      reelPickEl.value = String(reel.trapIdx);
      reelPickEl.addEventListener("change", () => {
        stopReelPlay();
        reel.trapIdx = Math.max(0, Math.min(REELS.length - 1, Number(reelPickEl.value) || 0));
        reel.step = 0;
        try { localStorage.setItem(REEL_TRAP_KEY, currentReel().id); } catch (e) { /* ignore */ }
        applyReelMeta();
        renderReel();
      });
    }
    applyReelMeta();
    reelPlayBtn.addEventListener("click", toggleReelPlay);
    reelPrevBtn.addEventListener("click", reelPrev);
    reelNextBtn.addEventListener("click", () => { stopReelPlay(); reelNext(); });
    reelResetBtn.addEventListener("click", () => { stopReelPlay(); reelGo(0, { force: true }); });
    reelFocusBtn.addEventListener("click", toggleReelFocus);
    reelFullBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        setReelFocus(true);
        if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    });
    if (reelRecBtn) reelRecBtn.addEventListener("click", toggleReelRecording);
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && activeView === "reel") setReelFocus(false);
      requestAnimationFrame(layoutReel);
    });
    reelSpeedBtns.forEach((b) => {
      b.addEventListener("click", () => {
        reel.speed = parseFloat(b.dataset.speed) || 1.5;
        try { localStorage.setItem(REEL_SPEED_KEY, String(reel.speed)); } catch (e) { /* ignore */ }
        updateReelControls();
      });
    });
    window.addEventListener("resize", () => { if (activeView === "reel") layoutReel(); });
    document.addEventListener("keydown", (ev) => {
      if (activeView !== "reel") return;
      const tgt = ev.target;
      if (tgt && /^(INPUT|SELECT|TEXTAREA)$/.test(tgt.tagName)) return;
      if (ev.key === "h" || ev.key === "H") { ev.preventDefault(); toggleReelFocus(); return; }
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") { ev.preventDefault(); stopReelPlay(); reelNext(); return; }
      if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") { ev.preventDefault(); reelPrev(); return; }
      if (ev.key === " " || ev.code === "Space") { ev.preventDefault(); toggleReelPlay(); return; }
      if (ev.key === "r" || ev.key === "R") { ev.preventDefault(); stopReelPlay(); reelGo(0, { force: true }); }
    });
    renderReel();
  }

  // =====================================================================
  //  Boot
  // =====================================================================
  initReel();
  renderKnowledge();
  if (COURSE) {
    lineSelectEl.innerHTML = COURSE.lines
      .map((ln, i) => `<option value="${i}">${escapeHtml(ln.name)}</option>`)
      .join("");
    lineSelectEl.addEventListener("change", () => selectLine(Number(lineSelectEl.value)));
  }
  const goLearnTitle = document.getElementById("goLearnTitle");
  if (goLearnTitle && COURSE) {
    goLearnTitle.textContent = "Learn the Budapest Gambit — opening line + trap line in the Learn tab →";
  }
  renderLearnBoard();
  updateLearnUI();
  updateProgress();

  initPuzzle();
})();
