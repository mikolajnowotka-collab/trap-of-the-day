/* Trap of the Day — client logic (vanilla JS).
   Preview build: single daily puzzle + sample leaderboard. */
(() => {
  "use strict";

  // ---- today's trap --------------------------------------------------------
  // Position after 8.axb4?? — Black to move. Solution: Nd3# (knight e5 -> d3).
  const FEN = "r1b1k2r/ppppqppp/2n5/4n3/1PP2B2/5N2/1P1NPPPP/R2QKB1R b KQkq - 0 8";
  const SOLUTION = { from: "e5", to: "d3", san: "Nd3#" };
  const KING_SQ = "e1";
  const PENALTY = 10;
  const ISSUE = 1;
  const FILES = "abcdefgh";

  // ---- sample leaderboards (preview) ---------------------------------------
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

  // ---- state ----------------------------------------------------------------
  let board = {};
  let selected = null;
  let solved = false;
  let wrong = 0;
  let penalty = 0;
  let startAt = 0;
  let timerId = null;
  let finalTime = null;
  let streak = 0;
  let userEntry = null;
  let activeTab = "today";
  let toastTimer = null;

  // ---- elements -------------------------------------------------------------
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

  // ---- helpers ----------------------------------------------------------------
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

  function isBlack(piece) {
    return !!piece && piece === piece.toLowerCase();
  }

  function pieceFile(piece) {
    const color = piece === piece.toUpperCase() ? "w" : "b";
    return `pieces/${color}${piece.toUpperCase()}.svg`;
  }

  const PIECE_NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

  function pieceAlt(piece) {
    const color = piece === piece.toUpperCase() ? "white" : "black";
    return `${color} ${PIECE_NAMES[piece.toLowerCase()]}`;
  }

  function fmt(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const ss = Math.floor(s % 60);
    const tenth = Math.floor((s * 10) % 10);
    return `${m}:${String(ss).padStart(2, "0")}.${tenth}`;
  }

  function elapsed() {
    return startAt ? (performance.now() - startAt) / 1000 : 0;
  }

  function tick() {
    if (!solved) timerEl.textContent = fmt(elapsed() + penalty);
  }

  function startClock() {
    startAt = performance.now();
    timerEl.classList.add("running");
    timerId = setInterval(tick, 50);
  }

  function showToast(text, kind) {
    toastEl.textContent = text;
    toastEl.className = `toast show ${kind || ""}`.trim();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.className = `toast ${kind || ""}`.trim();
    }, 1700);
  }

  function chime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      [[523.25, 0], [659.25, 0.11]].forEach(([freq, dt]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + dt);
        gain.gain.exponentialRampToValueAtTime(0.11, now + dt + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.5);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + dt);
        osc.stop(now + dt + 0.55);
      });
      setTimeout(() => ctx.close(), 1300);
    } catch (err) {
      /* audio is optional */
    }
  }

  // ---- board rendering --------------------------------------------------------
  function renderBoard() {
    let html = "";
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const sq = FILES[c] + (8 - r);
        const light = (r + c) % 2 === 0;
        const piece = board[sq];
        const cls = ["sq", light ? "light" : "dark"];
        if (!solved && isBlack(piece)) cls.push("pickable");
        if (selected === sq) cls.push("selected");
        if (solved && (sq === SOLUTION.from || sq === SOLUTION.to)) cls.push("last");
        if (solved && sq === KING_SQ) cls.push("check");
        if (solved && sq === SOLUTION.to) cls.push("pop");
        let inner = "";
        if (piece) {
          inner += `<img class="piece" src="${pieceFile(piece)}" alt="${pieceAlt(piece)}" draggable="false">`;
        }
        if (r === 7) inner += `<span class="coord file">${FILES[c]}</span>`;
        if (c === 0) inner += `<span class="coord rank">${8 - r}</span>`;
        html += `<div class="${cls.join(" ")}" data-square="${sq}" role="gridcell">${inner}</div>`;
      }
    }
    boardEl.innerHTML = html;
    boardEl.classList.toggle("aiming", !!selected && !solved);
  }

  // ---- game flow ----------------------------------------------------------------
  function initPuzzle() {
    clearInterval(timerId);
    timerId = null;
    board = parseFen(FEN);
    selected = null;
    solved = false;
    wrong = 0;
    penalty = 0;
    startAt = 0;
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
    renderBoard();
    renderLeaderboard();

    setTimeout(() => {
      if (!solved && !startAt) startClock();
    }, 450);
  }

  function onSquare(sq) {
    if (solved) return;
    const piece = board[sq];

    if (!selected) {
      if (isBlack(piece)) {
        selected = sq;
        renderBoard();
        statusEl.textContent = "Now tap its destination square";
        statusEl.className = "status";
      }
      return;
    }

    if (sq === selected) {
      selected = null;
      renderBoard();
      statusEl.textContent = "Black to move · find the trap";
      return;
    }

    if (isBlack(piece)) {
      selected = sq;
      renderBoard();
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
    renderBoard();
    tick();

    boardEl.classList.remove("shake");
    void boardEl.offsetWidth;
    boardEl.classList.add("shake");

    statusEl.textContent = `Not the trap — +${PENALTY}s penalty. Try again.`;
    statusEl.className = "status warn";
    showToast(`+${PENALTY}s — not the trap`, "warn");
    resText.textContent = `Not it. +${PENALTY}s added — ${wrong} wrong move${wrong > 1 ? "s" : ""} so far.`;
  }

  function success() {
    solved = true;
    clearInterval(timerId);
    finalTime = Math.round((elapsed() + penalty) * 10) / 10;

    board[SOLUTION.to] = board[SOLUTION.from];
    delete board[SOLUTION.from];
    selected = null;
    renderBoard();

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

    showToast(`CHECKMATE! ${SOLUTION.san}`, "win");
    chime();

    userEntry = { name: "You", t: finalTime, streak, you: true };
    renderLeaderboard();
  }

  // ---- leaderboard ------------------------------------------------------------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  function renderLeaderboard() {
    const base = BOARDS[activeTab].map((p) => ({ ...p }));
    let rows = base;
    if (activeTab === "today" && userEntry) {
      rows = [...base, userEntry].sort((a, b) => a.t - b.t);
    }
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

  // ---- events -----------------------------------------------------------------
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

  initPuzzle();
})();
