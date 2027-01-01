// Finales básicos. Solo datos y lógica, sin pantalla.
// goal: 'win' (ganar) o 'draw' (salvar tablas). end: 'mate', 'queen' (alcanza con coronar sin perder la dama) o 'hold'.
// par: jugadas hasta el mate con juego perfecto.
// push: el rival corre con el peón siempre que puede.
// Siempre empieza a jugar el usuario. Todas las posiciones están verificadas con las tablas exactas de Lichess.

export const ENDINGS = [
  {
    id: 'escalera', name: 'Mate con dos torres', goal: 'win', end: 'mate', par: [6, 5],
    idea: 'Una torre corta una fila y la otra da jaque en la siguiente. Se turnan y empujan al rey hasta el borde.',
    tip: 'Si el rey se acerca a una torre, llévala al otro extremo de la misma fila.',
    spots: ['8/8/8/4k3/8/8/R7/1R4K1 w - -', '8/8/3k4/8/8/8/6K1/R6R w - -'],
  },
  {
    id: 'dama', name: 'Mate con dama', goal: 'win', end: 'mate', par: [2, 7, 9],
    idea: 'Encierra al rey con la dama a distancia de salto de caballo. Cuando llegue al borde, deja la dama quieta y trae tu rey.',
    tip: 'Antes de cada jugada, comprueba que al rey rival le quede alguna casilla: si no está en jaque y no puede mover, son tablas.',
    spots: ['7k/8/5K2/8/8/8/8/1Q6 w - -', '8/8/8/4k3/8/8/8/3QK3 w - -', '8/8/3k4/8/8/8/8/K6Q w - -'],
  },
  {
    id: 'torre', name: 'Mate con torre', goal: 'win', end: 'mate', par: [2, 10, 14],
    idea: 'La torre corta filas y tu rey se enfrenta al otro. Cuando los reyes quedan cara a cara, das jaque y retrocede.',
    tip: 'Si no tienes una jugada útil, mueve la torre una casilla a lo largo de la misma fila: pierdes un turno y el rival tiene que ceder.',
    spots: ['5k2/8/4K3/8/8/8/8/7R w - -', '8/8/3k4/8/3K4/8/8/7R w - -', '8/8/8/3k4/8/8/8/R3K3 w - -'],
  },
  {
    id: 'peon', name: 'Coronar con rey y peón', goal: 'win', end: 'queen',
    idea: 'El rey va delante del peón. Busca la oposición: reyes cara a cara, con una casilla en medio y el turno del rival.',
    tip: 'No apures el peón. Primero gana casillas con el rey y guarda las jugadas de peón para perder un turno.',
    spots: ['4k3/8/4K3/4P3/8/8/8/8 w - -', '8/8/4k3/8/4K3/8/4P3/8 w - -', '8/3k4/8/8/3K4/8/3P4/8 w - -'],
  },
  {
    id: 'peon-tablas', name: 'Defender contra rey y peón', goal: 'draw', end: 'hold',
    idea: 'Ponte delante del peón y retrocede en línea recta. Así puedes tomar la oposición cuando el rey rival avance.',
    tip: 'Con el peón en la sexta fila, retrocede derecho hacia atrás, nunca en diagonal.',
    spots: ['8/4k3/4P3/4K3/8/8/8/8 b - -', '4k3/8/8/4K3/4P3/8/8/8 b - -', '2k5/8/1K6/P7/8/8/8/8 b - -'],
  },
  {
    id: 'cuadrado', name: 'La regla del cuadrado', goal: 'draw', end: 'hold', push: true,
    idea: 'Imagina un cuadrado desde el peón hasta la fila de coronación. Si tu rey entra en él, alcanza al peón.',
    tip: 'Avanza en diagonal hacia la casilla de coronación: es el camino más corto.',
    spots: ['8/8/8/P3k3/8/8/8/7K b - -', '8/8/8/8/1P3k2/8/8/7K b - -'],
  },
  {
    id: 'lucena', name: 'Posición de Lucena', goal: 'win', end: 'queen',
    idea: 'Tu rey está delante del peón, pero encerrado. Aleja al rey rival con un jaque y lleva la torre a la cuarta fila para tapar los jaques: es «el puente».',
    tip: 'Con la torre en la cuarta fila, saca el rey. Cuando te den jaques, acércate a la torre y tapa con ella.',
    spots: ['1K1k4/1P6/8/8/8/8/r7/2R5 w - -', '4K3/4P1k1/8/8/8/8/3r4/5R2 w - -'],
  },
  {
    id: 'philidor', name: 'Defensa de Philidor', goal: 'draw', end: 'hold',
    idea: 'Con tu rey delante del peón, la torre vigila la sexta fila para que el rey rival no avance.',
    tip: 'Cuando el peón llegue a la sexta fila, lleva tu torre al otro extremo del tablero y da jaques por detrás.',
    spots: ['3k4/7R/8/3PK3/8/8/8/r7 b - -', '4k3/R7/8/3KP3/8/8/8/7r b - -'],
  },
  {
    id: 'dama-peon', name: 'Dama contra peón en séptima', goal: 'win', end: 'mate', par: [24, 21],
    idea: 'Acerca la dama con jaques hasta que el rey tenga que ponerse delante de su peón. Ese turno libre es para acercar tu rey.',
    tip: 'Repite el ciclo: jaques, rey rival delante del peón, paso de tu rey.',
    spots: ['K7/8/8/8/Q7/8/3pk3/8 w - -', '7K/8/8/Q7/8/8/1pk5/8 w - -'],
  },
];

export const spots = ENDINGS.flatMap(e => e.spots.map((fen, i) => ({ key: `${e.id}/${i}`, ending: e, n: i + 1, par: e.par?.[i], fen: fen + ' 0 1' })));

// Búsqueda usada para juzgar y responder. Comparada con las tablas exactas en 1.068 posiciones, sin diferencias:
// lo ganado pasa de ±400 y lo empatado no llega a ±75.
export const LIMITS = { multipv: 4, depth: 18, movetime: 500 };
const WON = 250, HOLD = 12;   // HOLD: jugadas tuyas que hay que resistir para dar las tablas por salvadas

// Estado después de jugar tú. analysis: análisis desde el rival (null si la partida terminó). plies: jugadas tuyas hechas.
// Devuelve 'done' (objetivo cumplido), 'ok' (sigue bien) o el motivo del fallo: 'stalemate', 'draw', 'slip', 'lost'.
export function verdict(ending, ch, analysis, plies) {
  const last = ch.history({ verbose: true }).at(-1);
  if (ch.isCheckmate()) return 'done';
  if (ch.isGameOver()) return ending.goal === 'draw' ? 'done' : ch.isStalemate() ? 'stalemate' : 'draw';
  const mine = -analysis.lines[0].cp;
  if (ending.goal === 'win') return mine < WON ? 'slip' : ending.end === 'queen' && last.promotion ? 'done' : 'ok';
  return mine <= -WON ? 'lost' : plies >= HOLD ? 'done' : 'ok';
}

// Respuesta del rival: la mejor, pero si busca ganar evita repetir posiciones para ponerte a prueba.
export function reply(ending, ch, analysis) {
  if (ending.goal === 'win') return analysis.best;
  const run = ending.push && ch.moves({ verbose: true }).find(m => m.piece === 'p' && (!m.promotion || m.promotion === 'q'));
  if (run) return run.from + run.to + (run.promotion ?? '');
  const key = f => f.split(' ').slice(0, 4).join(' ');
  const seen = new Set(ch.history({ verbose: true }).map(m => key(m.before)));
  const top = analysis.lines[0].cp;
  for (const l of analysis.lines) {
    if (top - l.cp > 60) continue;
    const u = l.pv[0], m = ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    ch.undo();
    if (!seen.has(key(m.after))) return u;
  }
  return analysis.best;
}
