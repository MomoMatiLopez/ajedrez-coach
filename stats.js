// Estadísticas de tus partidas. Solo lógica, sin pantalla.
// Un item es una jugada tuya: { p: fase, l: pérdida, c: clase, t: causa, x: true si la deshiciste }.

export const PHASES = { ap: 'Apertura', med: 'Medio juego', fin: 'Final' };
export const CAUSES = {
  hang: 'Piezas sin proteger', ignored: 'Amenazas sin responder', mate: 'Rey descuidado', tactic: 'Tácticas del rival',
  missed: 'Oportunidades perdidas', opening: 'Apertura', draw: 'Finales escapados', other: 'Otros',
};
const isError = c => c === 'mistake' || c === 'blunder';

export function phaseOf(fen) {
  const f = fen.split(' ');
  if (f[0].replace(/[^nbrqNBRQ]/g, '').length <= 6) return 'fin';
  return +f[5] <= 10 ? 'ap' : 'med';
}

// Precisión por jugada (0-100), con la fórmula que publica Lichess.
export const accuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669));

// Los errores cuentan aunque los hayas deshecho; la precisión usa solo lo que quedó en la partida.
export function summarize(items) {
  const s = { n: 0, acc: null, errors: 0, phases: { ap: [0, 0], med: [0, 0], fin: [0, 0] }, themes: {} };
  let sum = 0;
  for (const it of items) {
    if (isError(it.c)) { s.errors++; const t = CAUSES[it.t] ? it.t : 'other'; s.themes[t] = (s.themes[t] ?? 0) + 1; }
    if (it.x || it.c === 'forced') continue;
    const a = accuracy(it.l);
    s.n++; sum += a;
    s.phases[it.p][0] += a; s.phases[it.p][1]++;
  }
  if (s.n) s.acc = Math.round(sum / s.n);
  return s;
}

export function progress(games, last = 20) {
  const used = games.filter(g => g.stats?.n >= 5).sort((a, b) => a.id - b.id).slice(-last);
  const mean = (list, f) => (list.length ? list.reduce((t, x) => t + f(x), 0) / list.length : null);
  const phases = {}, themes = {}, open = {};
  for (const { stats, opening } of used) {
    if (opening && stats.phases.ap?.[1]) { const o = open[opening.split(':')[0]] ??= [0, 0, 0]; o[0] += stats.phases.ap[0]; o[1] += stats.phases.ap[1]; o[2]++; }
    for (const [k, [a, n]] of Object.entries(stats.phases)) { const p = phases[k] ??= [0, 0]; p[0] += a; p[1] += n; }
    for (const [k, n] of Object.entries(stats.themes)) themes[k] = (themes[k] ?? 0) + n;
  }
  const recent = used.slice(-5), prior = used.slice(-10, -5);
  return {
    games: used.length,
    series: used.map(g => ({ id: g.id, acc: g.stats.acc, errors: g.stats.errors, title: g.title })),
    acc: used.length ? Math.round(mean(recent, g => g.stats.acc)) : null,
    accBefore: prior.length === 5 ? Math.round(mean(prior, g => g.stats.acc)) : null,
    errors: mean(recent, g => g.stats.errors), errorsBefore: prior.length === 5 ? mean(prior, g => g.stats.errors) : null,
    phases: Object.fromEntries(Object.entries(phases).filter(([, v]) => v[1]).map(([k, [a, n]]) => [k, Math.round(a / n)])),
    openings: Object.entries(open).map(([name, [a, n, games]]) => ({ name, acc: Math.round(a / n), games })).sort((a, b) => b.games - a.games),
    themes: Object.entries(themes).sort((a, b) => b[1] - a[1]),
  };
}
