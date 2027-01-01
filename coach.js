// El "cerebro" del coach: clasifica jugadas y arma explicaciones a partir
// del análisis del motor y de reglas tácticas simples. No toca la pantalla.
import { Chess } from './vendor/chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const LETTER = { N: 'C', B: 'A', R: 'T', Q: 'D', K: 'R' };
const fem = p => p === 'r' || p === 'q';
const un = p => (fem(p) ? 'una ' : 'un ') + NAME[p];
const el = p => (fem(p) ? 'la ' : 'el ') + NAME[p];
const other = c => (c === 'w' ? 'b' : 'w');
const cap = s => s[0].toUpperCase() + s.slice(1);

export const sanEs = san => san.replace(/[NBRQK]/g, l => LETTER[l]);
export const uci = m => m.from + m.to + (m.promotion ?? '');
export const parseUci = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

function play(fen, u) {
  const ch = new Chess(fen);
  const move = ch.move(parseUci(u));
  return { ch, move, fen: ch.fen() };
}

// Probabilidad de ganar (0-100), con la fórmula que publica Lichess.
export function winPct(cp) {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

// Cómo está la partida, en palabras. `cp` desde tu punto de vista.
export function standing(cp) {
  if (Math.abs(cp) > 9000) return `Mate en ${10000 - Math.abs(cp)} ${cp > 0 ? 'a tu favor' : 'en tu contra'}`;
  const w = winPct(cp);
  return w >= 90 ? 'Ganando' : w >= 70 ? 'Ventaja clara' : w >= 57 ? 'Algo mejor' : w > 43 ? 'Igualado'
    : w > 30 ? 'Algo peor' : w > 10 ? 'Desventaja clara' : 'Perdiendo';
}

export const CLASSES = {
  forced: { label: 'Única jugada', icon: '□', tone: 'ok' },
  great: { label: 'Gran jugada', icon: '!', tone: 'great' },
  best: { label: 'La mejor', icon: '★', tone: 'great' },
  excellent: { label: 'Excelente', icon: '✓', tone: 'great' },
  good: { label: 'Buena', icon: '✓', tone: 'ok' },
  inaccuracy: { label: 'Imprecisión', icon: '?!', tone: 'warn' },
  mistake: { label: 'Error', icon: '?', tone: 'bad' },
  blunder: { label: 'Error grave', icon: '??', tone: 'awful' },
};

// cpBefore y cpAfter: ambos desde el punto de vista de quien jugó.
export function classify({ cpBefore, cpAfter, isBest, legalCount }) {
  if (legalCount === 1) return 'forced';
  if (isBest) return 'best';
  const loss = winPct(cpBefore) - winPct(cpAfter);
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'good';
  if (loss < 10) return 'inaccuracy';
  if (loss < 20) return 'mistake';
  return 'blunder';
}

// Ganancia de material de quien mueve si empieza los cambios en `sq`.
export function see(ch, sq) {
  // Solo genera las jugadas de las piezas que atacan la casilla: generarlas todas es muy lento.
  const caps = ch.attackers(sq, ch.turn()).flatMap(from => ch.moves({ square: from, verbose: true })).filter(m => m.to === sq && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  const m = caps[0];
  ch.move(m);
  const gain = VALUE[m.captured] + (m.promotion ? VALUE[m.promotion] - 1 : 0) - see(ch, sq);
  ch.undo();
  return Math.max(0, gain);
}

function withTurn(fen, color) {
  const f = fen.split(' ');
  if (f[1] === color) return new Chess(fen);
  f[1] = color; f[3] = '-';
  return new Chess(f.join(' '));
}

const pieces = (ch, color) =>
  ch.board().flat().filter(p => p && (!color || p.color === color));

// Piezas de `color` que el rival podría capturar ganando material.
export function hanging(fen, color) {
  const mine = withTurn(fen, color);
  if (mine.isCheck()) return [];
  const ch = withTurn(fen, other(color));
  return pieces(ch, color)
    .filter(p => p.type !== 'k')
    .map(p => ({ ...p, gain: see(ch, p.square) }))
    .filter(p => p.gain >= 1)
    .sort((a, b) => b.gain - a.gain);
}

function balance(ch, color) {
  let t = 0;
  for (const p of pieces(ch)) if (p.type !== 'k') t += p.color === color ? VALUE[p.type] : -VALUE[p.type];
  return t;
}

// Cambio de material para quien mueve siguiendo la línea del motor hasta que se calme.
export function pvGain(fen, pv, maxPlies = 6) {
  const ch = new Chess(fen);
  const me = ch.turn();
  const start = balance(ch, me);
  const sans = [];
  let lastCapture = 0;
  for (let i = 0; i < pv.length && i < maxPlies + 4; i++) {
    let next;
    try { next = ch.move(parseUci(pv[i])); } catch { break; }
    if (i >= maxPlies && !next.captured) { ch.undo(); break; }
    sans.push(next.san);
    if (next.captured) lastCapture = i;
  }
  return { gain: balance(ch, me) - start, sans: sans.slice(0, lastCapture + 1) };
}

// ¿La pieza que acaba de mover a `sq` ataca dos o más objetivos valiosos?
export function forkTargets(chAfter, sq) {
  const p = chAfter.get(sq);
  const foe = other(p.color);
  if (see(new Chess(chAfter.fen()), sq) > 0) return [];
  const targets = pieces(chAfter, foe).filter(t => {
    if (!chAfter.attackers(t.square, p.color).includes(sq)) return false;
    if (t.type === 'k' || VALUE[t.type] > VALUE[p.type]) return true;
    return t.type !== 'p' && !chAfter.isAttacked(t.square, foe);
  });
  return targets.length >= 2 ? targets.sort((a, b) => VALUE[b.type] - VALUE[a.type]) : [];
}

// Clavada o enfilada: dos piezas rivales alineadas detrás de la pieza que llegó a `sq`.
export function lineTactic(chAfter, sq) {
  const p = chAfter.get(sq);
  const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]], orth = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const dirs = { b: diag, r: orth, q: [...diag, ...orth] }[p.type];
  if (!dirs || see(new Chess(chAfter.fen()), sq) > 0) return null;
  for (const [df, dr] of dirs) {
    const found = [];
    let f = sq.charCodeAt(0) - 97, r = +sq[1];
    while (found.length < 2) {
      f += df; r += dr;
      if (f < 0 || f > 7 || r < 1 || r > 8) break;
      const s = String.fromCharCode(97 + f) + r, t = chAfter.get(s);
      if (t) { if (t.color === p.color) break; found.push({ ...t, square: s }); }
    }
    if (found.length < 2) continue;
    const [front, back] = found;
    if (front.type !== 'p' && VALUE[back.type] > VALUE[front.type] && VALUE[back.type] > VALUE[p.type])
      return { kind: 'clavada', front, back };
    if (VALUE[front.type] > VALUE[back.type] && VALUE[front.type] > VALUE[p.type] && back.type !== 'p')
      return { kind: 'enfilada', front, back };
  }
  return null;
}

const movesN = n => (n === 1 ? 'en una jugada' : `en ${n} jugadas`);
const listEs = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a.at(-1));
const line = sans => sans.map(sanEs).join(', ');

// Idea general de una jugada tranquila. null si no hay nada claro que decir.
function idea(fen, move) {
  const ch = new Chess(fen);
  ch.move(uci(move).length > 4 ? { ...parseUci(uci(move)) } : { from: move.from, to: move.to });
  const home = move.color === 'w' ? '1' : '8';
  const early = +fen.split(' ')[5] <= 12;
  if (/^O-O/.test(move.san)) return 'pone al rey a salvo y activa la torre';
  if (move.promotion) return `corona ${un(move.promotion)}`;
  if (early && 'nb'.includes(move.piece) && move.from[1] === home && move.to[1] !== home)
    return `desarrolla ${el(move.piece)}`;
  if (early && move.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(move.to)) return 'ocupa el centro';
  if (early && move.piece === 'p' && 'cdef'.includes(move.to[0]) && 'cdef'.includes(move.from[0])) return 'ayuda a controlar el centro';
  if (move.piece === 'r') {
    const own = pieces(ch, move.color).some(p => p.type === 'p' && p.square[0] === move.to[0]);
    if (!own) return 'pone la torre en una columna sin peones propios';
  }
  return null;
}

// Qué logra tácticamente una jugada. null si nada concreto.
function tactic(fen, u, pv) {
  const { ch, move } = play(fen, u);
  if (ch.isCheckmate()) return 'da jaque mate';
  const gain = pv ? pvGain(fen, pv).gain : null;
  if (move.captured) {
    const before = new Chess(fen);
    const net = VALUE[move.captured] - see(ch, move.to);
    if (net >= 1 && (gain === null || gain >= 1))
      return net >= VALUE[move.captured] && !before.isAttacked(move.to, other(move.color))
        ? `captura ${un(move.captured)} sin defensa en ${move.to}`
        : `gana material capturando ${el(move.captured)} de ${move.to}`;
  }
  if (gain === null || gain >= 1) {
    const fork = forkTargets(ch, move.to);
    if (fork.length) return `hace un ataque doble con ${el(move.piece)} sobre ${listEs(fork.map(t => el(t.type)))}`;
    const lt = lineTactic(ch, move.to);
    if (lt) return `hace una ${lt.kind}: ${el(lt.front.type)} de ${lt.front.square} queda en línea con ${el(lt.back.type)}`;
  }
  return null;
}

function reasonBad({ fen, u, before, after }) {
  const { ch, move, fen: fenAfter } = play(fen, u);
  const me = move.color;
  const bestLine = before.lines[0], reply = after.lines[0];
  const best = play(fen, before.best).move;
  const bestTxt = sanEs(best.san);
  const replyUci = reply?.pv[0];
  const red = replyUci ? [{ ...parseUci(replyUci), color: 'red' }] : [];

  if (ch.isStalemate()) return { theme: 'draw', text: 'Ahogaste al rey rival: la partida termina en tablas.', arrows: [] };
  if (ch.isDraw()) return { theme: 'draw', text: 'Con esta jugada la partida termina en tablas, y estabas mejor.', arrows: [] };

  if (reply?.mate > 0 && !(bestLine.mate < 0)) {
    const r = play(fenAfter, replyUci).move;
    return { theme: 'mate', text: `Le permites dar mate ${movesN(reply.mate)}, empezando con ${sanEs(r.san)}.`, arrows: red };
  }
  if (bestLine.mate > 0) return { theme: 'missed', text: `Tenías mate ${movesN(bestLine.mate)} y se escapó.`, arrows: [], missed: true };

  const missed = tactic(fen, before.best, bestLine.pv);
  // Si la posición sigue sin ser mala, lo importante es lo que dejaste pasar.
  if (missed && -reply.cp > -60)
    return { theme: 'missed', text: 'Se te pasó una oportunidad mejor.', detail: `${bestTxt} ${missed}.`, arrows: [], missed: true };

  if (replyUci) {
    const { ch: chR, move: r } = play(fenAfter, replyUci);
    const rTxt = sanEs(r.san);
    const pv = pvGain(fenAfter, reply.pv);
    // Si recapturan pero igual saliste ganando, el problema es otro.
    const loses = see(new Chess(fenAfter), r.to) - (r.to === move.to && move.captured ? VALUE[move.captured] : 0);
    if (r.captured && loses >= 1) {
      const lost = el(r.captured);
      if (r.to === move.to) {
        if (move.captured)
          return { theme: 'hang', text: `Ese cambio no te conviene: capturas ${un(move.captured)}, pero ${rTxt} se lleva ${lost}.`, arrows: red };
        return { theme: 'hang', text: `${cap(lost)} no está a salvo en ${move.to}: el rival puede jugar ${rTxt}.`, arrows: red };
      }
      const guarded = new Chess(fen).attackers(r.to, me).includes(move.from);
      const already = hanging(fen, me).some(h => h.square === r.to);
      if (already) return { theme: 'ignored', text: `${cap(lost)} de ${r.to} estaba bajo ataque y sigue en peligro: ahora viene ${rTxt}.`, arrows: red };
      if (guarded) return { theme: 'hang', text: `${cap(el(move.piece))} defendía ${r.to}. Al moverl${fem(move.piece) ? 'a' : 'o'}, ${rTxt} gana ${lost}.`, arrows: red };
      return { theme: 'hang', text: `Dejas ${lost} de ${r.to} en peligro: el rival puede jugar ${rTxt}.`, arrows: red };
    }
    if (pv.gain >= 1) {
      const fork = forkTargets(chR, r.to);
      if (fork.length)
        return { theme: 'tactic', text: `Permites un ataque doble: ${rTxt} amenaza a la vez ${listEs(fork.map(t => `tu ${NAME[t.type]}`))}.`, arrows: red };
      const lt = lineTactic(chR, r.to);
      if (lt)
        return { theme: 'tactic', text: `Permites una ${lt.kind}: con ${rTxt}, tu ${NAME[lt.front.type]} queda en línea con tu ${NAME[lt.back.type]}.`, arrows: red };
      if (pv.gain >= 2)
        return { theme: 'tactic', text: `Pierdes material en pocas jugadas: ${line(pv.sans)}.`, arrows: red };
    }
  }
  if (missed) return { theme: 'missed', text: 'Se te pasó una oportunidad mejor.', detail: `${bestTxt} ${missed}.`, arrows: [], missed: true };

  const moveNo = +fen.split(' ')[5];
  const castling = fen.split(' ')[2];
  const canCastle = me === 'w' ? /[KQ]/.test(castling) : /[kq]/.test(castling);
  if (move.piece === 'k' && canCastle && !/^O-O/.test(move.san))
    return { theme: 'opening', text: 'Al mover el rey pierdes el derecho a enrocar.', arrows: red };
  if (moveNo <= 8 && move.piece === 'q')
    return { theme: 'opening', text: 'Sacar la dama tan pronto le da al rival la oportunidad de atacarla mientras desarrolla.', arrows: red };
  if (moveNo <= 10 && move.piece === 'p' && 'agh'.includes(move.to[0]))
    return { theme: 'opening', text: 'En la apertura conviene más desarrollar piezas que mover los peones de los costados.', arrows: red };
  return { theme: 'other', text: 'La posición empeora un poco, sin perder nada de inmediato.', arrows: red };
}

// Comentario completo sobre una jugada del usuario.
// before: análisis antes de jugar; after: análisis después (null si la partida terminó).
export function review({ fen, u, before, after }) {
  const { ch, move, fen: fenAfter } = play(fen, u);
  const over = ch.isGameOver();
  const cpBefore = before.lines[0].cp;
  const cpAfter = ch.isCheckmate() ? 10000 : over ? 0 : -after.lines[0].cp;
  const legalCount = new Chess(fen).moves().length;
  const isBest = before.best === u || ch.isCheckmate();
  const cls = classify({ cpBefore, cpAfter, isBest, legalCount });
  const best = play(fen, before.best).move;
  const out = { cls, cpAfter, best: before.best, bestSan: sanEs(best.san), san: sanEs(move.san), arrows: [] };

  if (ch.isCheckmate()) return { ...out, text: '¡Jaque mate! Muy bien jugado.' };
  if (['inaccuracy', 'mistake', 'blunder'].includes(cls)) {
    const r = reasonBad({ fen, u, before, after: after ?? { lines: [] } });
    if (r.theme === 'other' && cls !== 'inaccuracy') r.text = 'Con la mejor respuesta del rival, tu posición empeora bastante.';
    const why = tactic(fen, before.best, before.lines[0].pv) ?? idea(fen, best);
    return { ...out, ...r, bestWhy: why ? `${out.bestSan} ${why}.` : `Era mejor ${out.bestSan}.` };
  }
  if (cls === 'forced') return { ...out, text: 'Era la única jugada legal.' };

  const mate = after?.lines[0]?.mate;
  if (mate < 0) return { ...out, text: `Vas directo al mate: lo tienes ${movesN(-mate)}.` };
  const t = tactic(fen, u, isBest ? before.lines[0].pv : null);
  // Sin la línea del motor no afirmamos ventajas tácticas, salvo capturas limpias.
  if (t && (isBest || move.captured)) return { ...out, text: `Esta jugada ${t}.` };
  const saved = hanging(fen, move.color), still = hanging(fenAfter, move.color);
  const rescued = saved.find(h => h.gain >= 2 && !still.some(s => s.square === h.square || (h.square === move.from && s.square === move.to)));
  if (rescued) return { ...out, text: `Bien visto: ${el(rescued.type)} de ${rescued.square} estaba en peligro y lo resolviste.` };
  const i = idea(fen, move);
  if (i) return { ...out, text: `Esta jugada ${i}.` };
  if (ch.isCheck()) return { ...out, text: 'Jaque. Obligas al rival a responder.' };
  return { ...out, text: isBest ? 'Es la misma jugada que elige el motor.' : 'Jugada sólida, mantienes tu posición.' };
}

// Aviso sobre lo que amenaza el rival. analysis: análisis del turno del usuario.
export function threat(fen, analysis) {
  const ch = new Chess(fen);
  const me = ch.turn();
  const top = analysis?.lines[0];
  if (top?.mate > 0) return { text: `Hay un mate ${movesN(top.mate)} para ti. ¡Búscalo!`, squares: [] };
  if (ch.isCheck()) return { text: 'Estás en jaque.', squares: [] };
  const mine = hanging(fen, me).filter(h => h.gain >= 2);
  if (mine.length) {
    const h = mine[0];
    return { text: `Ojo con tu ${NAME[h.type]} de ${h.square}: el rival amenaza con ganar material ahí.`, squares: [h.square] };
  }
  const theirs = hanging(fen, other(me)).filter(h => h.gain >= 2);
  if (theirs.length && top && pvGain(fen, top.pv).gain >= 2)
    return { text: 'El rival dejó algo sin proteger. ¿Lo ves?', squares: [] };
  return null;
}

// Pista en dos pasos: 1) qué pieza, 2) la jugada.
export function hint(fen, analysis, step) {
  const { move } = play(fen, analysis.best);
  if (step === 1)
    return { text: `Piensa en tu ${NAME[move.piece]} de ${move.from}.`, squares: [move.from], arrows: [] };
  const why = tactic(fen, analysis.best, analysis.lines[0].pv) ?? idea(fen, move);
  return {
    text: why ? `${sanEs(move.san)} ${why}.` : `La mejor jugada es ${sanEs(move.san)}.`,
    squares: [], arrows: [{ from: move.from, to: move.to, color: 'green' }],
  };
}

// --- Rival ---
// Cuanto más bajo el nivel, menos profundidad y más azar al elegir entre las jugadas.
// elo: estimación con calibrar.js. Si cambias temp, depth o multipv, hay que volver a medir.
export const LEVELS = [
  { name: 'Principiante', elo: '~600', temp: 222, depth: 6, multipv: 24 },
  { name: 'Novato', elo: '~800', temp: 172, depth: 6, multipv: 24 },
  { name: 'Aprendiz', elo: '~1000', temp: 137, depth: 6, multipv: 24 },
  { name: 'Aficionado', elo: '~1200', temp: 110, depth: 6, multipv: 24 },
  { name: 'Intermedio', elo: '~1400', temp: 79, depth: 6, multipv: 24 },
  { name: 'Avanzado', elo: '~1700', temp: 52, depth: 6, multipv: 24 },
  { name: 'Experto', elo: '~2000', temp: 42, depth: 7, multipv: 12 },
  { name: 'Máximo', elo: '3000+', temp: 0, depth: 16, multipv: 1 },
];

export function pickMove(analysis, temp, rnd = Math.random) {
  if (!temp) return analysis.best;
  let pick = null, top = -Infinity;
  for (const l of analysis.lines) {
    const noisy = Math.max(-1500, Math.min(1500, l.cp)) - temp * Math.log(-Math.log(rnd() || 1e-9));
    if (noisy > top) { top = noisy; pick = l.pv[0]; }
  }
  return pick ?? analysis.best;
}
