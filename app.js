/* Checkmate Quest — Trap of the Day + Learn (Budapest Gambit).
   Vanilla JS, no build step. Daily puzzle + course trainer share one board renderer. */
(() => {
  "use strict";

  const FILES = "abcdefgh";

  // =====================================================================
  //  Sound — synthesised like the reels (src/folderai/audio.py)
  //  wood click when a piece lands, two-tone chime on mate.
  // =====================================================================
  const Sound = (() => {
    let ctx = null;
    let enabled = true;
    try { enabled = localStorage.getItem("totd-sound") !== "off"; } catch (e) { /* ignore */ }

    function ac() {
      if (!enabled) return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    }

    function toneBuffer(c, seconds, fn) {
      const sr = c.sampleRate;
      const n = Math.max(1, Math.floor(sr * seconds));
      const buf = c.createBuffer(1, n, sr);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i += 1) d[i] = fn(i / sr);
      return buf;
    }

    function play(buf, vol, delay = 0) {
      const c = ac();
      if (!c) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      g.gain.value = vol;
      src.connect(g).connect(c.destination);
      src.start(c.currentTime + delay);
    }

    // Same recipe as the reels: 0.65·sin(f) + 0.25·sin(1.72f) + 0.22·noise, exp decay.
    function wood(freq, vol, delay = 0) {
      const c = ac();
      if (!c) return;
      const buf = toneBuffer(c, 0.19, (t) => (
        0.65 * Math.sin(2 * Math.PI * freq * t)
        + 0.25 * Math.sin(2 * Math.PI * freq * 1.72 * t)
        + 0.22 * (Math.random() * 2 - 1)
      ) * Math.exp(-t * 48));
      play(buf, vol, delay);
    }

    // Reveal/mate chime: (sin f + 0.30·sin 2f) · exp(-6t) · soft attack.
    function chime(freq, vol, delay = 0) {
      const c = ac();
      if (!c) return;
      const buf = toneBuffer(c, 0.7, (t) => (
        Math.sin(2 * Math.PI * freq * t) + 0.30 * Math.sin(2 * Math.PI * freq * 2 * t)
      ) * Math.exp(-t * 6) * Math.min(1, t * 120));
      play(buf, vol, delay);
    }

    return {
      get enabled() { return enabled; },
      setEnabled(v) {
        enabled = !!v;
        try { localStorage.setItem("totd-sound", enabled ? "on" : "off"); } catch (e) { /* ignore */ }
        if (enabled) ac();
      },
      click() { wood(760, 0.14); },
      place(piece, color) { wood(color === "w" ? 730 : 510, 0.30); },
      wrong() { wood(220, 0.30); },
      win() {
        wood(500, 0.32);
        chime(493.88, 0.22, 0.10);
        chime(659.25, 0.18, 0.32);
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
    const { selected = null, last = null, checkSq = null, popSq = null, pickable = null } = opts;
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
  const lookBtn = document.getElementById("lookBtn");
  const lookPop = document.getElementById("lookPop");
  const soundBtn = document.getElementById("soundBtn");
  const soundIco = document.getElementById("soundIco");
  const soundLbl = document.getElementById("soundLbl");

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
  let streak = 0;
  let userEntry = null;
  let activeTab = "today";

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
  const streakVal = document.getElementById("streakVal");
  const lbList = document.getElementById("lbList");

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
      pickable: !solved ? (sq, p) => isBlack(p) : null,
    });
    boardEl.classList.toggle("aiming", !!selected && !solved);
  }

  function initPuzzle() {
    clearInterval(timerId);
    timerId = null;
    board = parseFen(FEN);
    selected = null;
    solved = false;
    wrong = 0;
    penalty = 0;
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

    resultCard.classList.remove("solved");
    resKicker.textContent = "TODAY'S TRAP";
    resTitle.textContent = "Mate in 1";
    resText.textContent = "Tap a black piece, then tap its square. One ranked try — every wrong move adds 10 seconds.";
    shareBtn.hidden = true;
    shareBtn.textContent = "Copy result";
    resetBtn.hidden = true;

    toastEl.className = "toast";
    renderDailyBoard();
    renderLeaderboard();

    setTimeout(() => {
      if (!solved && !hasStarted) startClock();
    }, 450);
  }

  function onSquare(sq) {
    if (solved) return;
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

    statusEl.textContent = `Not the trap — +${PENALTY}s penalty. Try again.`;
    statusEl.className = "status warn";
    toastOn(toastEl, `+${PENALTY}s — not the trap`, "warn");
    resText.textContent = `Not it. +${PENALTY}s added — ${wrong} wrong move${wrong > 1 ? "s" : ""} so far.`;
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

    streak += 1;
    streakVal.textContent = String(streak);

    resultCard.classList.add("solved");
    resKicker.textContent = "SOLVED — CHECKMATE!";
    resTitle.textContent = SOLUTION.san;
    resText.textContent = `⚡ ${finalTime.toFixed(1)}s · ${wrong} wrong · 🔥 ${streak}-day streak`;
    shareBtn.hidden = false;
    shareBtn.textContent = "Copy result";
    resetBtn.hidden = false;

    toastOn(toastEl, `CHECKMATE! ${SOLUTION.san}`, "win", 2000);
    Sound.win();

    userEntry = { name: "You", t: finalTime, streak, you: true };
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
    const text = `Trap of the Day #${ISSUE} — The Kieninger Trap\n⚡ ${finalTime.toFixed(1)}s · ${wrong} wrong · 🔥 ${streak}-day streak\n${location.href}`;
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

  // =====================================================================
  //  Views: Daily Trap / Learn
  // =====================================================================
  const viewDaily = document.getElementById("viewDaily");
  const viewLearn = document.getElementById("viewLearn");
  const goLearn = document.getElementById("goLearn");
  let lastView = "daily";

  function setView(name) {
    if (name !== "daily" && name !== "learn") name = "daily";
    if (name !== "daily") pauseClock();
    if (name === "daily" && lastView !== "daily") resumeClock();
    lastView = name;
    viewDaily.hidden = name !== "daily";
    viewLearn.hidden = name !== "learn";
    document.querySelectorAll(".navtab").forEach((b) => {
      const on = b.dataset.view === name;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }

  document.querySelectorAll(".navtab").forEach((b) => {
    b.addEventListener("click", () => setView(b.dataset.view));
  });
  goLearn.addEventListener("click", () => setView("learn"));

  // =====================================================================
  //  LEARN — Budapest Gambit (12 lines, own material)
  // =====================================================================
  const COURSE = window.TOTD_COURSE;
  const LEARN_KEY = "totd-learned";

  const learnBoardEl = document.getElementById("learnBoard");
  const learnToastEl = document.getElementById("learnToast");
  const learnPlyEl = document.getElementById("learnPly");
  const learnStatusEl = document.getElementById("learnStatus");
  const learnHintEl = document.getElementById("learnHint");
  const learnTagEl = document.getElementById("learnTag");
  const learnNameEl = document.getElementById("learnName");
  const learnNoteEl = document.getElementById("learnNote");
  const learnPrevEl = document.getElementById("learnPrev");
  const learnNextEl = document.getElementById("learnNext");
  const learnTrainEl = document.getElementById("learnTrain");
  const learnStudyEl = document.getElementById("learnStudy");
  const movesBadgeEl = document.getElementById("movesBadge");
  const moveListEl = document.getElementById("moveList");
  const courseProgressEl = document.getElementById("courseProgress");
  const lineGridEl = document.getElementById("lineGrid");

  const learn = {
    lineIdx: 0,
    mode: "study",
    step: 0,
    selected: null,
    autoPending: false,
    popSq: null,
    timer: null,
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

  function renderLearnBoard() {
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

  function renderMoveList() {
    const line = currentLine();
    const rows = [];
    for (let i = 0; i < line.moves.length; i += 2) {
      const mk = (idx) => {
        const mv = line.moves[idx];
        if (!mv) return `<span class="mv empty"></span>`;
        const cls = ["mv"];
        if (learn.step > idx) cls.push("done");
        if (idx === learn.step - 1) cls.push("cur");
        return `<button class="${cls.join(" ")}" type="button" data-i="${idx}" ${learn.mode === "train" ? "disabled" : ""}>${escapeHtml(mv.san)}</button>`;
      };
      rows.push(`<div class="mv-row"><span class="mv-no">${i / 2 + 1}.</span>${mk(i)}${mk(i + 1)}</div>`);
    }
    moveListEl.innerHTML = rows.join("");
  }

  function updateLearnUI() {
    const line = currentLine();
    const n = line.moves.length;
    learnTagEl.textContent = line.tag;
    learnTagEl.style.color = line.tag === "TRAP" ? "var(--gold)" : "";
    learnNameEl.textContent = line.name;
    learnNoteEl.textContent = line.note;
    learnPlyEl.textContent = `${learn.step} / ${n}`;
    movesBadgeEl.textContent = `${n} plies${line.mate ? " · mate" : ""}`;

    const study = learn.mode === "study";
    learnPrevEl.hidden = !study;
    learnNextEl.hidden = !study;
    learnTrainEl.hidden = !study && learn.step < n;
    learnTrainEl.textContent = study ? "Train as Black" : "Train again";
    learnStudyEl.hidden = study;
    learnPrevEl.disabled = learn.step <= 0;
    learnNextEl.disabled = learn.step >= n;

    const exp = nextExpected(line);
    if (study) {
      if (learn.step >= n) {
        learnStatusEl.textContent = line.mate ? "Checkmate — that's the trap ✓" : "End of line";
        learnStatusEl.className = line.mate ? "status win" : "status";
      } else {
        learnStatusEl.textContent = "Study mode — step through the line";
        learnStatusEl.className = "status";
      }
      learnHintEl.textContent = "Use ◀ Prev / Next ▶ or tap a move";
    } else if (!exp) {
      learnStatusEl.textContent = "Line complete ✓";
      learnStatusEl.className = "status win";
      learnHintEl.textContent = "Train again or pick another line";
    } else if (exp.color === "w") {
      learnStatusEl.textContent = "Watch White's move…";
      learnStatusEl.className = "status";
      learnHintEl.textContent = "Black's reply comes next";
    } else {
      learnStatusEl.textContent = "Your move — play Black's move";
      learnStatusEl.className = "status";
      learnHintEl.textContent = "Tap a black piece, then its square";
    }
  }

  function renderLineGrid() {
    const cur = learn.lineIdx;
    lineGridEl.innerHTML = COURSE.lines.map((ln, i) => {
      const done = !!learn.learned[ln.id];
      const cls = ["line-card"];
      if (i === cur) cls.push("active");
      const right = done
        ? `<span class="lc-done">✓ Learned</span>`
        : `<span class="lc-done todo">${ln.mate ? "Mate" : "New"}</span>`;
      return `<button class="${cls.join(" ")}" type="button" data-i="${i}">
        <span class="lc-top"><span class="lc-tag ${ln.tag === "TRAP" ? "trap" : ""}">${escapeHtml(ln.tag)}</span>${right}</span>
        <span class="lc-name">${escapeHtml(ln.name)}</span>
      </button>`;
    }).join("");
    lineGridEl.querySelectorAll(".line-card").forEach((b) => {
      b.addEventListener("click", () => selectLine(Number(b.dataset.i)));
    });
  }

  function updateProgress() {
    const done = COURSE.lines.filter((ln) => learn.learned[ln.id]).length;
    courseProgressEl.textContent = `${done} / ${COURSE.lines.length} learned`;
  }

  function selectLine(i) {
    clearTimeout(learn.timer);
    learn.timer = null;
    learn.lineIdx = i;
    learn.mode = "study";
    learn.step = 0;
    learn.selected = null;
    learn.popSq = null;
    learn.autoPending = false;
    renderLineGrid();
    renderLearnBoard();
    renderMoveList();
    updateLearnUI();
    window.scrollTo(0, 0);
  }

  function applyLearnMove(mv) {
    learn.step += 1;
    learn.popSq = mv.to;
    learn.selected = null;
    Sound.place(mv.piece, mv.color);
    renderLearnBoard();
    renderMoveList();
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
    renderLineGrid();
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
      renderMoveList();
    }
  }

  function startTrain() {
    clearTimeout(learn.timer);
    learn.timer = null;
    learn.mode = "train";
    learn.step = 0;
    learn.selected = null;
    learn.popSq = null;
    learn.autoPending = false;
    updateLearnUI();
    renderLearnBoard();
    renderMoveList();
    advanceTrain();
  }

  function backToStudy() {
    clearTimeout(learn.timer);
    learn.timer = null;
    learn.autoPending = false;
    learn.mode = "study";
    learn.selected = null;
    learn.step = Math.min(learn.step, currentLine().moves.length);
    updateLearnUI();
    renderLearnBoard();
    renderMoveList();
  }

  learnPrevEl.addEventListener("click", () => {
    if (learn.mode !== "study" || learn.step <= 0) return;
    learn.step -= 1;
    learn.popSq = null;
    Sound.click();
    renderLearnBoard();
    renderMoveList();
    updateLearnUI();
  });

  learnNextEl.addEventListener("click", () => {
    const line = currentLine();
    if (learn.mode !== "study" || learn.step >= line.moves.length) return;
    const mv = line.moves[learn.step];
    learn.step += 1;
    learn.popSq = mv.to;
    Sound.place(mv.piece, mv.color);
    renderLearnBoard();
    renderMoveList();
    updateLearnUI();
  });

  learnTrainEl.addEventListener("click", startTrain);
  learnStudyEl.addEventListener("click", backToStudy);

  moveListEl.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".mv");
    if (!btn || learn.mode !== "study" || btn.classList.contains("empty")) return;
    const i = Number(btn.dataset.i);
    learn.step = i + 1;
    learn.selected = null;
    learn.popSq = null;
    Sound.click();
    renderLearnBoard();
    renderMoveList();
    updateLearnUI();
  });

  learnBoardEl.addEventListener("click", (ev) => {
    const el = ev.target.closest(".sq");
    if (!el || learn.mode !== "train") return;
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
      renderLearnBoard();
      shakeBoard(learnBoardEl);
      Sound.wrong();
      toastOn(learnToastEl, "Not the move — try again", "warn", 1400);
      learnStatusEl.textContent = "Not Black's move here — try again";
      learnStatusEl.className = "status warn";
    }
  });

  // =====================================================================
  //  Boot
  // =====================================================================
  const goLearnTitle = document.getElementById("goLearnTitle");
  if (goLearnTitle && COURSE) {
    goLearnTitle.textContent = `Learn the Budapest Gambit — ${COURSE.lines.length} lines in the Learn tab →`;
  }
  renderLineGrid();
  renderLearnBoard();
  renderMoveList();
  updateLearnUI();
  updateProgress();

  initPuzzle();
})();
