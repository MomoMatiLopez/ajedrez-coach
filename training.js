// Puzzles de Lichess (CC0) elegidos según tus errores y tu nivel. Solo lógica, sin pantalla.

export const CATS = {
  hanging: ['Piezas sin defensa', 'Antes de mover, busca piezas rivales que nadie protege.'],
  fork: ['Ataque doble', 'Una pieza ataca dos cosas a la vez y el rival solo puede salvar una.'],
  pin: ['Clavada', 'Una pieza no puede moverse sin exponer a otra más valiosa detrás.'],
  skewer: ['Enfilada', 'Atacas una pieza valiosa y, cuando se aparta, capturas la de atrás.'],
  discovered: ['Ataque a la descubierta', 'Al mover una pieza, abres el ataque de otra que estaba detrás.'],
  removal: ['Eliminar al defensor', 'Captura o desvía la pieza que sostiene la defensa del rival.'],
  trapped: ['Pieza atrapada', 'Una pieza sin casillas de escape se puede atacar y ganar.'],
  defense: ['Defensa', 'Encuentra la jugada precisa que frena la amenaza del rival.'],
  mate1: ['Mate en 1', 'Mira todos los jaques: alguno termina la partida.'],
  mate2: ['Mate en 2', 'Empieza por los jaques que dejan al rey con pocas salidas.'],
  mate3: ['Mate en 3', 'Calcula solo jugadas forzadas: jaques, capturas y amenazas de mate.'],
  promotion: ['Coronación', 'Un peón avanzado vale mucho: busca cómo abrirle paso.'],
};

// Qué puzzles ayudan con cada causa de error de tus partidas.
export const REMEDY = {
  hang: ['hanging', 'removal', 'trapped'],
  ignored: ['defense', 'hanging'],
  mate: ['defense', 'mate1', 'mate2'],
  tactic: ['fork', 'pin', 'skewer', 'discovered'],
  missed: ['hanging', 'fork', 'discovered', 'mate1', 'mate2'],
  draw: ['promotion', 'mate2'],
};

export const newState = () => ({ rating: 900, n: 0, ok: 0, seen: [], cats: {} });

export function parsePuzzles(text) {
  return text.trim().split(/\r?\n/).map(l => {
    const [id, fen, moves, rating, cats] = l.split('|');
    return { id, fen: fen + ' 0 1', moves: moves.split(' '), rating: +rating, cats: cats.split(',') };
  });
}

// themes: [[causa, veces]]. Todos los temas salen algo; los que más te cuestan, mucho más.
export function weights(themes, state) {
  const w = Object.fromEntries(Object.keys(CATS).map(c => [c, 1]));
  const useful = themes.filter(([t]) => REMEDY[t]), total = useful.reduce((s, [, n]) => s + n, 0);
  for (const [t, n] of useful) for (const c of REMEDY[t]) w[c] += 12 * n / total / REMEDY[t].length;
  for (const [c, [n, ok]] of Object.entries(state.cats)) if (n >= 4 && w[c]) w[c] += 2 * (1 - ok / n);
  return w;
}

export function pickPuzzle(puzzles, state, w, only = null, rnd = Math.random) {
  const seen = new Set(state.seen), target = state.rating - 40;
  for (let span = 120; span <= 2400; span *= 2) {
    const byCat = {};
    for (const p of puzzles) {
      if (Math.abs(p.rating - target) > span || seen.has(p.id)) continue;
      for (const c of p.cats) if (only ? c === only : w[c]) (byCat[c] ??= []).push(p);
    }
    const cats = Object.keys(byCat);
    if (!cats.length) continue;
    let r = rnd() * cats.reduce((s, c) => s + (w[c] ?? 1), 0), cat = cats.at(-1);
    for (const c of cats) { r -= w[c] ?? 1; if (r <= 0) { cat = c; break; } }
    return { ...byCat[cat][Math.floor(rnd() * byCat[cat].length)], cat };
  }
  return null;
}

// Nivel con la fórmula Elo; al principio se mueve más rápido.
export function score(state, puzzle, ok) {
  const k = state.n < 10 ? 60 : state.n < 30 ? 32 : 18;
  const expected = 1 / (1 + 10 ** ((puzzle.rating - state.rating) / 400));
  const cats = { ...state.cats };
  for (const c of puzzle.cats) { const [n, g] = cats[c] ?? [0, 0]; cats[c] = [n + 1, g + (ok ? 1 : 0)]; }
  return {
    rating: Math.max(400, Math.round(state.rating + k * ((ok ? 1 : 0) - expected))),
    n: state.n + 1, ok: state.ok + (ok ? 1 : 0), cats, seen: [...state.seen, puzzle.id].slice(-2000),
  };
}
