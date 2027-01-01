// Nombres de aperturas (lichess-org/chess-openings, CC0) y avisos sobre tu repertorio.
import { posKey } from './repertoire.js';

export const parseNames = text => new Map(text.trim().split(/\r?\n/).map(l => { const [k, , n] = l.split('|'); return [k, n]; }));
export const family = name => name.split(':')[0];

// Nombre de la última posición conocida. fens: posiciones en orden.
export function nameOf(names, fens) {
  let name = null;
  for (const f of fens.slice(0, 40)) name = names.get(posKey(f)) ?? name;
  return name;
}

// Si en esa posición tu repertorio tenía otra jugada, la devuelve. studied: ids de aperturas que ya entrenaste.
export function deviation(book, studied, fen, uci) {
  const f = fen.split(' '), m = book[f[1]].get(posKey(fen));
  if (!m || +f[5] === 1 || !studied.has(m.opening.id) || m.uci === uci || m.alt.includes(uci)) return null;
  return m;
}
