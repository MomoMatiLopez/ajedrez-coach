// Trae partidas públicas de chess.com y Lichess. El pedido sale directo de tu navegador al sitio, sin intermediarios.
// Cada partida queda como { id: fecha, src, moves: [uci], me, result, title }.
import { Chess } from './vendor/chess.js';
import { uci } from './coach.js';
import { gameFromPgn } from './review.js';

export const SITES = { chesscom: 'chess.com', lichess: 'Lichess' };
const MIN_PLIES = 10, same = (a, b) => a?.toLowerCase() === b.toLowerCase();
const clean = name => String(name ?? 'rival').replace(/[^\w-]/g, '').slice(0, 30) || 'rival';

export class ImportError extends Error {}

async function get(url, headers) {
  let r;
  try { r = await fetch(url, { headers, credentials: 'omit', signal: AbortSignal.timeout(30000) }); } catch { throw new ImportError('No pude conectarme. Revisa tu conexión y vuelve a intentar.'); }
  if (r.status === 404) throw new ImportError('No encontré ese usuario.');
  if (r.status === 429) throw new ImportError('El sitio pide esperar un poco. Prueba de nuevo en un minuto.');
  if (!r.ok) throw new ImportError(`El sitio no respondió bien (código ${r.status}). Prueba más tarde.`);
  return r;
}

const record = (src, at, game, result, rival, rating) =>
  ({ id: at, src, moves: game.moves, me: game.me, result, title: `${result} contra ${clean(rival)}${+rating ? ` (${+rating})` : ''}` });

export function fromChesscom(g, user) {
  if (g.rules !== 'chess' || !g.pgn || /\[SetUp "1"\]/.test(g.pgn)) return null;
  const me = same(g.white?.username, user) ? 'w' : same(g.black?.username, user) ? 'b' : null;
  if (!me) return null;
  const mine = me === 'w' ? g.white : g.black, other = me === 'w' ? g.black : g.white;
  const result = mine.result === 'win' ? 'Ganaste' : other.result === 'win' ? 'Perdiste' : 'Tablas';
  try {
    const game = gameFromPgn(g.pgn, me);
    return game.moves.length < MIN_PLIES ? null : record('cc:' + (g.uuid ?? g.url), g.end_time * 1000, game, result, other.username, other.rating);
  } catch { return null; }
}

export function fromLichess(g, user) {
  if (g.variant !== 'standard' || g.initialFen || !g.moves) return null;
  const { white, black } = g.players, me = same(white.user?.name, user) ? 'w' : same(black.user?.name, user) ? 'b' : null;
  if (!me) return null;
  const other = me === 'w' ? black : white, result = !g.winner ? 'Tablas' : (g.winner === 'white') === (me === 'w') ? 'Ganaste' : 'Perdiste';
  try {
    const ch = new Chess(), moves = g.moves.split(' ').map(s => uci(ch.move(s)));
    return moves.length < MIN_PLIES ? null : record('li:' + g.id, g.lastMoveAt ?? g.createdAt, { moves, me }, result, other.user?.name ?? (other.aiLevel ? 'Stockfish' : 'rival'), other.rating);
  } catch { return null; }
}

export async function fetchGames(site, user, max) {
  const name = user.trim().replace(/^@/, '');
  if (!/^[\w-]{2,30}$/.test(name)) throw new ImportError('Escribe solo tu nombre de usuario, sin espacios ni enlaces.');
  const out = [];
  if (site === 'lichess') {
    const q = `max=${max * 2}&perfType=blitz,rapid,classical,correspondence&finished=true`;
    const text = await (await get(`https://lichess.org/api/games/user/${name}?${q}`, { Accept: 'application/x-ndjson' })).text();
    for (const l of text.split('\n')) if (l.trim()) { const g = fromLichess(JSON.parse(l), name); if (g) out.push(g); }
  } else {
    const base = `https://api.chess.com/pub/player/${name.toLowerCase()}/games/archives`;
    const { archives = [] } = await (await get(base)).json();
    // Un archivo por mes, del más nuevo al más viejo; de a uno, como pide el sitio.
    for (const url of archives.reverse().slice(0, 6)) {
      if (!url.startsWith('https://api.chess.com/')) continue;
      const { games = [] } = await (await get(url)).json();
      const ok = games.filter(g => g.time_class !== 'bullet').sort((a, b) => b.end_time - a.end_time);
      for (const g of ok) { const r = fromChesscom(g, name); if (r) out.push(r); if (out.length >= max) break; }
      if (out.length >= max) break;
    }
  }
  return out.sort((a, b) => b.id - a.id).slice(0, max);
}

// Suma las nuevas sin repetir y sin que dos compartan id.
export function mergeGames(list, found) {
  const srcs = new Set(list.map(g => g.src).filter(Boolean)), ids = new Set(list.map(g => g.id)), fresh = [];
  for (const g of found) {
    if (srcs.has(g.src)) continue;
    while (ids.has(g.id)) g.id++;
    ids.add(g.id); srcs.add(g.src); fresh.push(g);
  }
  return fresh;
}

// Límite de lo guardado: los análisis ocupan mucho, así que solo los conservan las más recientes.
export function trimGames(list) {
  let own = 0, far = 0;
  return [...list].sort((a, b) => b.id - a.id).filter(g => (g.src ? ++far <= 60 : ++own <= 30))
    .map((g, i) => (i >= 25 && g.evals ? { ...g, evals: undefined } : g));
}
