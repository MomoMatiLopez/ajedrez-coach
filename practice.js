// Práctica de tus errores con repasos espaciados. Solo lógica, sin pantalla.
// Una tarjeta es { key, fen, san, cls, box, due, seen, ok }.
// box: cuántas veces seguidas la resolviste sin ayuda; al pasar la última, queda aprendida.

export const INTERVALS = [1, 3, 7, 16, 35];   // días hasta el próximo repaso
const MAX = 300;

const keyOf = fen => fen.split(' ').slice(0, 4).join(' ');
export function dayStart(now, plus = 0) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + plus);
  return d.getTime();
}

// ¿Vale la pena practicarla? Descarta lo que ya estaba perdido sin remedio.
export const worth = (cls, cpBefore) => ['mistake', 'blunder'].includes(cls) && cpBefore > -600;

// again: volviste a equivocarte en esa posición en una partida, así que empieza de nuevo.
export function addCard(cards, { fen, san, cls, puzzle }, { now = Date.now(), again = false } = {}) {
  const key = keyOf(fen), old = cards.find(c => c.key === key);
  if (old && !again) return cards;
  const card = { key, fen, san, cls, box: 0, due: now, seen: old?.seen ?? 0, ok: old?.ok ?? 0, ...(puzzle && { puzzle }) };
  const rest = cards.filter(c => c !== old);
  // Al llenarse, sale primero una ya aprendida; si no hay, la más antigua.
  if (rest.length >= MAX) rest.splice(Math.max(0, rest.findIndex(isLearned)), 1);
  return [...rest, card];
}

export const isLearned = c => c.box >= INTERVALS.length;
export const dueCards = (cards, now = Date.now()) =>
  cards.filter(c => !isLearned(c) && c.due <= now).sort((a, b) => a.due - b.due);

// clean: la resolviste al primer intento y sin ayuda.
export function grade(cards, key, clean, now = Date.now()) {
  return cards.map(c => {
    if (c.key !== key) return c;
    const box = clean ? c.box + 1 : 0;
    const days = INTERVALS[Math.max(0, box - 1)];
    return { ...c, box, due: dayStart(now, days), seen: c.seen + 1, ok: c.ok + (clean ? 1 : 0) };
  });
}

export function whenText(card, now = Date.now()) {
  if (isLearned(card)) return 'Ya la aprendiste: no volverá a aparecer.';
  const days = Math.round((dayStart(card.due) - dayStart(now)) / 864e5);
  return days <= 1 ? 'Vuelve mañana.' : `Vuelve en ${days} días.`;
}
