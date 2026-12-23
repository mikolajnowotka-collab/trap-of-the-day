/* Checkmate Quest — in-browser Stockfish.
   Engine: Stockfish 19 Lite, single-threaded WASM (engine/stockfish-19-lite-single.js,
   GPL-3.0 — see engine/COPYING-stockfish-GPL3.txt). Runs in a Web Worker and
   speaks UCI; no cross-origin isolation headers needed, works on GitHub Pages.

   window.FolderEngine.analyze(fen, { depth, onInfo }) -> Promise<{ best, eval }>
     - one search at a time; a new request stops the current one and cancels it
       ({ cancelled: true }) so stale callers can be ignored.
     - onInfo(evaluation) fires for every deeper Stockfish PV.
   Evaluation object (always from White's point of view):
     { cp, mate, share, label, depth, best, turn }
       share: 0 = Black winning / mating, 1 = White winning / mating
       label: "+0.4", "-1.2", "+M3", "-M1", "1-0", "0-1"
*/
(() => {
  "use strict";

  const SRC = "engine/stockfish-19-lite-single.js";
  const DEFAULT_DEPTH = 12;

  let worker = null;
  let state = "loading"; // loading | ready | error
  let initPromise = null;
  let current = null; // search in flight
  let queued = null; // latest waiting request

  const EMPTY_EVAL = { cp: null, mate: null, share: 0.5, label: "…", depth: 0, best: null, turn: "w" };

  function parseScore(turn, cpRaw, mateRaw, depth, best) {
    const sign = turn === "w" ? 1 : -1;
    if (mateRaw != null) {
      if (mateRaw === 0) {
        // side to move is already checkmated
        const whiteMated = sign > 0;
        return {
          cp: null,
          mate: 0,
          share: whiteMated ? 0 : 1,
          label: whiteMated ? "0-1" : "1-0",
          depth,
          best,
          turn,
        };
      }
      const m = mateRaw * sign; // White perspective: + White mates, - Black mates
      return {
        cp: null,
        mate: m,
        share: m > 0 ? 1 : 0,
        label: (m > 0 ? "+M" : "-M") + Math.abs(m),
        depth,
        best,
        turn,
      };
    }
    const cpWhite = (cpRaw || 0) * sign;
    const share = 1 / (1 + Math.exp(-cpWhite / 300));
    const pawns = cpWhite / 100;
    return {
      cp: cpWhite,
      mate: null,
      share,
      label: (pawns > 0 ? "+" : "") + pawns.toFixed(1),
      depth,
      best,
      turn,
    };
  }

  function init() {
    if (initPromise) return initPromise;
    initPromise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        state = ok ? "ready" : "error";
        resolve(ok);
      };
      if (typeof Worker === "undefined") { done(false); return; }
      try {
        worker = new Worker(SRC);
      } catch (e) {
        done(false);
        return;
      }
      worker.onerror = () => done(false);
      worker.onmessage = (ev) => {
        const line = String(ev.data == null ? "" : ev.data);
        if (line === "uciok") {
          worker.postMessage("setoption name Hash value 16");
          worker.postMessage("isready");
          return;
        }
        if (line === "readyok") {
          done(true);
          return;
        }
        if (line.startsWith("info ")) {
          handleInfo(line);
          return;
        }
        if (line.startsWith("bestmove")) handleBest(line);
      };
      worker.postMessage("uci");
    });
    return initPromise;
  }

  function analyze(fen, opts) {
    const options = opts || {};
    const req = {
      fen: String(fen || ""),
      depth: options.depth || DEFAULT_DEPTH,
      onInfo: typeof options.onInfo === "function" ? options.onInfo : null,
      resolve: null,
      cancelled: false,
      last: null,
      stopping: false,
    };
    return new Promise((resolve) => {
      req.resolve = resolve;
      init().then((ok) => {
        if (!ok || state !== "ready") {
          resolve({ best: null, eval: null, error: true });
          return;
        }
        enqueue(req);
      });
    });
  }

  function enqueue(req) {
    if (current) {
      if (queued) {
        queued.cancelled = true;
        queued.resolve({ cancelled: true, best: null, eval: queued.last });
      }
      queued = req;
      if (!current.stopping) {
        current.stopping = true;
        worker.postMessage("stop");
      }
      return;
    }
    start(req);
  }

  function start(req) {
    current = req;
    worker.postMessage("position fen " + req.fen);
    worker.postMessage("go depth " + req.depth);
  }

  function handleInfo(line) {
    if (!current) return;
    if (line.includes(" lowerbound") || line.includes(" upperbound")) return;
    const sm = line.match(/ score (cp|mate) (-?\d+)/);
    if (!sm) return;
    const dm = line.match(/depth (\d+)/);
    const pv = line.match(/ pv (\S+)/);
    const depth = dm ? parseInt(dm[1], 10) : 0;
    const turn = (current.fen.split(/\s+/)[1] || "w") === "b" ? "b" : "w";
    const ev = parseScore(
      turn,
      sm[1] === "cp" ? parseInt(sm[2], 10) : null,
      sm[1] === "mate" ? parseInt(sm[2], 10) : null,
      depth,
      pv ? pv[1] : (current.last ? current.last.best : null)
    );
    current.last = ev;
    if (current.onInfo) {
      try { current.onInfo(ev); } catch (e) { /* ignore listener errors */ }
    }
  }

  function handleBest(line) {
    const req = current;
    if (!req) return;
    current = null;
    const bm = line.match(/bestmove (\S+)/);
    const best = bm && bm[1] !== "(none)" ? bm[1] : null;
    if (req.cancelled) {
      req.resolve({ cancelled: true, best: null, eval: req.last });
    } else {
      req.resolve({ best, eval: req.last || EMPTY_EVAL });
    }
    if (queued) {
      const q = queued;
      queued = null;
      if (q.cancelled) q.resolve({ cancelled: true, best: null, eval: q.last });
      else start(q);
    }
  }

  window.FolderEngine = {
    analyze,
    init,
    get state() { return state; },
    EMPTY_EVAL,
    _parseScore: parseScore,
  };
})();
