// Mide la fuerza de los niveles: juega partidas entre ellos y contra Stockfish con UCI_Elo fijado.
// Uso, en la consola del navegador con la app abierta:
//   const { calibrate } = await import('./calibrar.js'); await calibrate(LEVELS, { seconds: 120 })
import { Chess } from './vendor/chess.js';
import { Engine } from './engine.js';
import { parseUci, pickMove } from './coach.js';

// Jugadores: números = índice de nivel; 'A1320' = Stockfish con ese UCI_Elo.
export async function playGames(levels, pairs, { seconds = 60, slots = 8 } = {}) {
  const games = [], end = performance.now() + seconds * 1000;
  let next = 0;
  await Promise.all(Array.from({ length: slots }, async () => {
    const lv = new Engine(), sf = new Engine();
    let elo = 0;
    await Promise.all([lv.ready, sf.ready]);
    while (performance.now() < end - 8000) {
      const k = next++, pair = pairs[k % pairs.length];
      const side = Math.floor(k / pairs.length) % 2 ? [pair[1], pair[0]] : pair;
      const ch = new Chess();
      let n = 0, cp = 0;
      while (!ch.isGameOver() && n < 220 && performance.now() < end) {
        const who = side[n % 2];
        let u;
        if (typeof who === 'number') {
          const L = levels[who], a = await lv.search(ch.fen(), { multipv: L.multipv, depth: L.depth, movetime: 1200 });
          u = pickMove(a, L.temp);
          cp = a.lines[0].cp * (n % 2 ? -1 : 1);
        } else {
          const e = +who.slice(1);
          if (e !== elo) { sf.send('setoption name UCI_LimitStrength value true'); sf.send(`setoption name UCI_Elo value ${e}`); elo = e; }
          u = (await sf.search(ch.fen(), { depth: e <= 1900 ? 10 : 20, movetime: 60 })).best;
        }
        ch.move(parseUci(u));
        n++;
      }
      if (!ch.isGameOver() && n < 220) break;
      const w = ch.isCheckmate() ? (ch.turn() === 'b' ? 1 : 0) : ch.isGameOver() ? 0.5 : cp > 500 ? 1 : cp < -500 ? 0 : 0.5;
      games.push([side[0], side[1], w]);
    }
    lv.worker.terminate(); sf.worker.terminate();
  }));
  return games;
}

// Elo de máxima verosimilitud, con los 'A…' fijos.
export function fitElo(games, count) {
  const R = Array.from({ length: count }, () => 1300);
  const val = x => (typeof x === 'number' ? R[x] : +x.slice(1));
  for (let it = 0; it < 4000; it++) {
    const g = Array(count).fill(0);
    for (const [w, b, r] of games) {
      const d = r - 1 / (1 + 10 ** ((val(b) - val(w)) / 400));
      if (typeof w === 'number') g[w] += d;
      if (typeof b === 'number') g[b] -= d;
    }
    for (let i = 0; i < count; i++) R[i] += Math.max(-20, Math.min(20, g[i] * 10));
  }
  return R.map(Math.round);
}

export function summary(games, count) {
  const t = {};
  for (const [w, b, r] of games) {
    const s = typeof w === 'number' && (typeof b !== 'number' || w < b);
    const x = t[s ? `${w} v ${b}` : `${b} v ${w}`] ??= [0, 0];
    x[0] += s ? r : 1 - r; x[1]++;
  }
  const boots = Array.from({ length: 30 }, () => fitElo(games.map(() => games[Math.floor(Math.random() * games.length)]), count));
  const range = Array.from({ length: count }, (_, i) => { const v = boots.map(b => b[i]).sort((a, b) => a - b); return `${v[2]}..${v[27]}`; });
  return { n: games.length, elo: fitElo(games, count), range, scores: Object.entries(t).map(([k, v]) => `${k}: ${v.join('/')}`) };
}

export async function calibrate(levels, opts) {
  const pairs = levels.slice(1).map((_, i) => [i, i + 1]);
  levels.forEach((_, i) => { for (const a of ['A1320', 'A1600', 'A1900']) pairs.push([i, a]); });
  return summary(await playGames(levels, pairs, opts), levels.length);
}
