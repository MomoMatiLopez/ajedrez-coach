// Plan diario: reparte una sesión de unos 15 minutos. Solo lógica, sin pantalla.
// Un paso es { kind: 'cards'|'puzzles'|'counter'|'line'|'end', n, done, ok, key? }.
import { dayStart, dueCards } from './practice.js';

const MINUTES = { cards: 0.8, puzzles: 0.8, counter: 1, line: 2, newLine: 4, end: 2.5 };
const step = (kind, n, extra) => ({ kind, n, done: 0, ok: 0, ...extra });

// Lo que toca repasar y, si no hay, lo siguiente nuevo.
function pick(due, fresh, count) {
  return [...due.map(c => ({ key: c.key })), ...fresh.map(key => ({ key, fresh: true }))].slice(0, count);
}

// lines: [{ key, group }] en orden; spots: [key] en orden; phases: precisión por fase; games: partidas con estadísticas.
export function buildPlan({ cards, lineCards, endCards, lines, spots, phases = {}, games = 0 }, now = Date.now()) {
  const weak = phase => games >= 3 && phases[phase] !== undefined
    && Object.entries(phases).every(([k, v]) => k === phase || phases[phase] <= v - 3);
  // Líneas nuevas: primero la apertura que menos empezaste, así llegas antes a cubrir blancas y negras.
  const known = new Set(lineCards.map(c => c.key)), started = {};
  for (const l of lines) started[l.group] = (started[l.group] ?? 0) + (known.has(l.key) ? 1 : 0);
  const freshLines = lines.filter(l => !known.has(l.key)).map((l, i) => [started[l.group], i, l.key]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  const ended = new Set(endCards.map(c => c.key));

  const line = pick(dueCards(lineCards, now), freshLines, weak('ap') ? 2 : 1);
  const end = pick(dueCards(endCards, now), spots.filter(k => !ended.has(k)), weak('fin') ? 2 : 1);
  const review = Math.min(5, dueCards(cards, now).length);
  // Los puzzles absorben el tiempo que sobra o falta.
  const puzzles = 6 + (5 - review) - 3 * (line.length + end.length - 2);
  return [
    ...(review ? [step('cards', review)] : []),
    step('puzzles', puzzles), step('counter', 2),
    ...line.map(x => step('line', 1, x)), ...end.map(x => step('end', 1, x)),
  ];
}

export const isDone = s => s.done >= s.n;
export const minutes = steps => Math.max(1, Math.round(steps.reduce((t, s) => t + (s.n - Math.min(s.n, s.done)) * MINUTES[s.kind === 'line' && s.fresh ? 'newLine' : s.kind], 0)));

// El plan de hoy: conserva el guardado si es de hoy y ya empezaste; si no, arma uno nuevo.
export function todayPlan(saved, data, now = Date.now()) {
  const day = dayStart(now);
  return saved?.day === day && saved.steps?.some(s => s.done) ? saved : { day, steps: buildPlan(data, now) };
}

// Semana de lunes a domingo: [{ label, trained, today }].
export function week(days, now = Date.now()) {
  const back = (new Date(now).getDay() + 6) % 7, set = new Set(days);
  return [...'LMMJVSD'].map((label, i) => ({ label, trained: set.has(dayStart(now, i - back)), today: i === back }));
}
