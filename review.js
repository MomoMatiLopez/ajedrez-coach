// Revisión de una partida completa: analiza cada posición y resume errores y aciertos.
// Una partida es { start, moves: [uci], me: 'w'|'b', tries: [{fen, san, cls}], evals }.
import { Chess } from './vendor/chess.js';
import { accuracy, phaseOf } from './stats.js';
import { CLASSES, parseUci, review, sanEs, uci, winPct } from './coach.js';

const BAD = ['inaccuracy', 'mistake', 'blunder'];
export const isBad = cls => BAD.includes(cls);

const THEMES = {
  hang: ['dejar piezas sin proteger', 'Antes de soltar la pieza, mira qué puede capturar el rival en su próxima jugada.'],
  ignored: ['no responder a una amenaza', 'Después de cada jugada del rival, pregúntate qué está atacando.'],
  mate: ['descuidar a tu rey', 'Revisa los jaques que tiene el rival antes de mover.'],
  tactic: ['permitir tácticas del rival', 'Busca jaques y ataques dobles del rival antes de decidir.'],
  missed: ['dejar pasar oportunidades', 'En cada turno mira primero tus jaques y capturas.'],
  opening: ['la apertura', 'Desarrolla caballos y alfiles, y enroca pronto.'],
  draw: ['dejar escapar el final', 'Con mucha ventaja, comprueba que al rival le quede alguna jugada legal.'],
};

export function gameFromPgn(pgn, me) {
  const ch = new Chess();
  ch.loadPgn(pgn);
  const h = ch.history({ verbose: true });
  if (!h.length) throw new Error('La partida no tiene jugadas.');
  return { start: h[0].before, moves: h.map(uci), me };
}

export function positions(game) {
  const ch = game.start ? new Chess(game.start) : new Chess();
  const fens = [ch.fen()], moves = [];
  for (const u of game.moves) { moves.push(ch.move(parseUci(u))); fens.push(ch.fen()); }
  return { fens, moves };
}

// Completa game.evals. Devuelve false si se canceló; lo ya analizado queda guardado.
export async function analyzeGame(engine, game, onProgress = () => {}, limits = { depth: 14, movetime: 500 }) {
  const { fens } = positions(game);
  game.evals ??= [];
  for (let i = 0; i < fens.length; i++) {
    onProgress(i, fens.length);
    if (game.evals[i] !== undefined) continue;
    if (new Chess(fens[i]).isGameOver()) { game.evals[i] = null; continue; }
    const a = await engine.search(fens[i], { ...limits, multipv: 2 });
    if (!a) return false;
    game.evals[i] = { best: a.best, lines: a.lines.map(l => ({ cp: l.cp, mate: l.mate, pv: l.pv.slice(0, 10) })) };
  }
  onProgress(fens.length, fens.length);
  return true;
}

export function buildReview(game) {
  const { fens, moves } = positions(game);
  const plies = moves.map((m, i) => {
    const before = game.evals[i], after = game.evals[i + 1];
    const r = review({ fen: fens[i], u: game.moves[i], before, after });
    const mine = m.color === game.me;
    const loss = Math.max(0, winPct(before.lines[0].cp) - winPct(r.cpAfter));
    const p = { fen: fens[i], cpBefore: before.lines[0].cp, ply: i + 1, no: +fens[i].split(' ')[5], mine, color: m.color, san: r.san, cls: r.cls, loss, best: r.best,
      bestSan: r.bestSan, theme: r.theme, text: r.text, more: '', arrows: [], cp: mine ? r.cpAfter : -r.cpAfter };

    // Gran jugada: la única buena, y no una recaptura evidente.
    const [l1, l2] = before.lines, prev = moves[i - 1];
    const recapture = prev?.captured && m.captured && prev.to === m.to;
    if (r.cls === 'best' && l2 && !recapture && winPct(l1.cp) - winPct(l2.cp) >= 10) {
      p.cls = 'great';
      if (mine && !m.san.endsWith('#')) p.more = 'Era la única jugada buena: las demás empeoraban bastante.';
    }
    if (isBad(p.cls)) {
      const b = parseUci(r.best);
      p.arrows = [...(mine ? r.arrows : []), { from: b.from, to: b.to, color: 'green' }];
      p.more = mine ? r.detail ?? r.bestWhy : '';
    }
    if (!mine) p.text = isBad(p.cls) ? `El rival se equivoca: era mejor ${r.bestSan}.` : m.san.endsWith('#') ? 'El rival da jaque mate.' : 'Jugada del rival.';
    return p;
  });

  plies.forEach((p, i) => {
    if (!p.mine) return;
    const prev = plies[i - 1];
    if (prev && ['mistake', 'blunder'].includes(prev.cls) && !isBad(p.cls)) {
      p.punish = true;
      p.more ||= 'Aprovechaste el error del rival.';
    }
    const tried = (game.tries ?? []).filter(t => t.fen === fens[i] && t.san !== p.san);
    if (tried.length) {
      p.tried = tried;
      const list = [...new Set(tried.map(t => `${t.san} (${CLASSES[t.cls].label.toLowerCase()})`))].join(', ');
      p.more = `${p.more} Primero probaste ${list}.`.trim();
    }
  });

  const side = list => {
    const counts = Object.fromEntries(Object.keys(CLASSES).map(k => [k, list.filter(p => p.cls === k).length]));
    const real = list.filter(p => p.cls !== 'forced');
    return { counts, acc: real.length ? Math.round(real.reduce((t, p) => t + accuracy(p.loss), 0) / real.length) : null };
  };
  const mine = plies.filter(p => p.mine);
  // Si no hubo momentos brillantes, destaca jugadas correctas con una idea concreta.
  const solid = p => (!['best', 'excellent'].includes(p.cls) ? 0
    : /^Bien visto|ataque doble|gana material|sin defensa|clavada|enfilada|corona/.test(p.text) ? 0.7
    : /rey a salvo/.test(p.text) ? 0.6 : /desarrolla|columna/.test(p.text) ? 0.5 : 0);
  const score = p => solid(p) + (p.san.endsWith('#') ? 4 : 0) + (p.cls === 'great' ? 2 : 0) + (p.punish ? 1 : 0) + (p.tried && !isBad(p.cls) ? 1 : 0);
  const good = mine.filter(p => score(p) > 0).sort((a, b) => score(b) - score(a) || a.ply - b.ply).slice(0, 3).sort((a, b) => a.ply - b.ply);
  const bad = mine.filter(p => isBad(p.cls)).sort((a, b) => b.loss - a.loss).slice(0, 3).sort((a, b) => a.ply - b.ply);

  const tally = {};
  for (const p of mine) if (['mistake', 'blunder'].includes(p.cls) && THEMES[p.theme]) tally[p.theme] = (tally[p.theme] ?? 0) + 1;
  const [top, n] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0] ?? [];
  const errors = mine.filter(p => ['mistake', 'blunder'].includes(p.cls)).length;
  const tip = !top ? (errors ? `Tuviste ${errors} ${errors === 1 ? 'error' : 'errores'} sin una causa común. Míralos uno por uno.`
    : 'No tuviste errores importantes. ¡Muy buena partida!') : `Lo que más te costó: ${THEMES[top][0]} (${n} ${n === 1 ? 'vez' : 'veces'}). ${THEMES[top][1]}`;
  const key = mine.filter(p => ['mistake', 'blunder', 'great'].includes(p.cls) || p.punish || good.includes(p) || bad.includes(p)).map(p => p.ply);
  const items = [
    ...mine.map(p => ({ p: phaseOf(p.fen), l: p.loss, c: p.cls, t: p.theme })),
    ...(game.tries ?? []).map(t => ({ p: phaseOf(t.fen), l: 0, c: t.cls, t: t.theme, x: true })),
  ];
  return { fens, moves, plies, items, you: side(mine), rival: side(plies.filter(p => !p.mine)), good, bad, tip, key };
}
