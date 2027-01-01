// Repertorio del entrenador de aperturas.
// Cada línea son jugadas en notación inglesa; entre llaves va la explicación de la jugada anterior.
// Regla: en una misma posición, tu respuesta es siempre la misma en todas las líneas.
import { Chess } from './vendor/chess.js';

export const OPENINGS = [
  {
    id: 'italiana', name: 'Apertura Italiana', side: 'w',
    idea: 'Desarrollas rápido, apuntas al punto débil f7 y preparas c3 y d4 para dominar el centro.',
    rival: 'Quiere desarrollarse igual de rápido y liberarse con d5 o atacando tu alfil.',
    lines: [
      { id: 'pianissimo', name: 'Giuoco Pianissimo', moves: `e4 {Ocupas el centro y abres paso al alfil y a la dama.} e5 {El rival pelea por el centro en igualdad.}
        Nf3 {Desarrollas y atacas el peón de e5.} Nc6 {Defiende e5 desarrollando.} Bc4 {El alfil mira a f7, la casilla que solo defiende el rey.} Bc5 {El rival copia tu idea y mira a f2.}
        c3 {Preparas d4 y le das una retirada al alfil.} Nf6 {Ataca tu peón de e4.} d3 {Defiendes e4 con calma. El avance d4 queda para más adelante.} d6
        O-O {Pones el rey a salvo antes de abrir la posición.} O-O Re1 {La torre refuerza e4 y apoya un futuro d4.} a6 {Le prepara una casilla de retirada a su alfil.}
        Bb3 {Te adelantas a b5 o Ca5 y conservas el alfil bueno.} Ba7 h3 {Evitas Ag4, que clavaría tu caballo.}` },
      { id: 'dos-caballos', name: 'Defensa de los Dos Caballos', moves: `e4 e5 Nf3 Nc6 Bc4 Nf6 {Contraataca tu peón de e4 en vez de defender.} d3 {Defiendes e4 sin entrar en complicaciones.} Be7
        O-O {Primero el rey.} O-O Re1 {Sobreproteges e4 y liberas f1 para maniobrar.} d6 c3 {Abres la casilla c2 para el alfil y preparas d4.} Na5 {Quiere cambiar tu mejor alfil.}
        Bb5 {Esquivas el cambio y molestas un poco.} a6 Ba4 {Mantienes el alfil.} b5 Bc2 {El alfil queda seguro y sostiene e4. El caballo de a5 quedó lejos del centro.}` },
      { id: 'd5', name: 'El rival rompe con d5', moves: `e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d5 {Abre el centro enseguida.} exd5 {Aceptas: su peón de e5 quedará más débil.} Nxd5
        Qb3 {Doble amenaza: el caballo de d5 y el peón de f7. Romper con d5 tan pronto tiene un precio.} Nf6 {Salva el caballo.} Bxf7+ {Ganas un peón y su rey ya no podrá enrocar.} Kf8` },
      { id: 'legal', name: 'Trampa de Légal', moves: `e4 e5 Nf3 Nc6 Bc4 d6 {Defensa pasiva: encierra su alfil de f8.} Nc3 {Desarrollas otra pieza y miras a d5.} Bg4 {Clava tu caballo contra la dama.}
        h3 {Preguntas al alfil: ¿cambias o te retiras?} Bh5 {Mantiene la clavada, pero es un error.}
        Nxe5 {¡Contraataque! Ignoras la clavada porque el ataque al rey vale más que la dama.} Bxd1 {Cae en la trampa.} Bxf7+ {El rey tiene una sola casilla.} Ke7 Nd5# {Mate con tres piezas menores.}` },
      { id: 'legal-2', name: 'Légal: el rival no cae', moves: `e4 e5 Nf3 Nc6 Bc4 d6 Nc3 Bg4 h3 Bh5 Nxe5 Nxe5 {La mejor defensa: captura el caballo.} Qxh5 {Recuperas la pieza.} Nxc4 {Parece que ganó el alfil...}
        Qb5+ {Jaque doble propósito: atacas al rey y al caballo de c4.} c6 Qxc4 {Recuperas todo y te queda un peón de más.}` },
      { id: 'nd4', name: 'La trampa de Cd4', moves: `e4 e5 Nf3 Nc6 Bc4 Nd4 {Te invita a capturar en e5. Si lo haces, Dg5 ataca el caballo y g2 a la vez.}
        Nxd4 {Cambias y evitas la trampa.} exd4 O-O {El rival movió dos veces el caballo y tú ya enrocaste: llevas ventaja de desarrollo.} d6 c3 {Atacas el peón adelantado y abres el centro.}` },
    ],
  },
  {
    id: 'gambito-dama', name: 'Gambito de Dama', side: 'w',
    idea: 'Ofreces el peón de c4 para desviar el peón de d5 y quedarte con el centro.',
    rival: 'Sostiene d5 con e6 o c6, o captura en c4 y luego ataca tu centro con c5.',
    lines: [
      { id: 'cambio', name: 'Rehusado: variante del Cambio', moves: `d4 {Ocupas el centro con un peón ya defendido por la dama.} d5 c4 {Presionas d5 desde el costado.} e6 {Sostiene d5, pero encierra su alfil de c8.}
        Nc3 {Sumas presión sobre d5.} Nf6 cxd5 {Aclaras el centro. Tendrás un plan simple en el flanco de dama.} exd5 Bg5 {Clavas el caballo que defiende d5.} Be7
        e3 {Sostienes d4 y abres paso al alfil.} O-O Bd3 {El alfil apunta a h7.} Nbd7 Qc2 {Dama y alfil miran juntos a h7.} c6 Nf3 {Completas el desarrollo.} Re8 O-O {Rey a salvo. Tu plan es b4 y b5, para debilitar sus peones.}` },
      { id: 'aceptado', name: 'Gambito Aceptado', moves: `d4 d5 c4 dxc4 {Toma el peón, pero te deja el centro.} e3 {Abres el alfil para recuperar el peón.} Nf6 Bxc4 {Recuperas el peón desarrollando.} e6
        Nf3 {Controlas e5 y preparas el enroque.} c5 {Ataca tu centro: su recurso principal.} O-O {Enrocas antes de resolver la tensión.} a6 {Prepara b5 contra tu alfil.}
        Bb3 {Te retiras antes de que te ataquen.}` },
      { id: 'b5', name: 'Aceptado: quiere quedarse el peón', moves: `d4 d5 c4 dxc4 e3 b5 {Intenta conservar el peón. Es un error.} a4 {Atacas la base de su cadena enseguida.} c6 axb5 {Abres la diagonal hacia a8.} cxb5
        Qf3 {¡Ataque a la torre de a8! No hay buena defensa y ganas material.}` },
      { id: 'eslava', name: 'Defensa Eslava', moves: `d4 d5 c4 c6 {Sostiene d5 sin encerrar su alfil de c8.} Nf3 {Desarrollas sin definir el centro.} Nf6 Nc3 {Presionas d5.} dxc4 {Ahora amenaza conservar el peón con b5.}
        a4 {Impides b5: recuperarás el peón.} Bf5 e3 {Abres el alfil para capturar en c4.} e6 Bxc4 {Peón recuperado, con buen desarrollo.} Bb4 O-O {Rey a salvo. Sigue De2 y e4.}` },
      { id: 'albin', name: 'Contragambito Albin', moves: `d4 d5 c4 e5 {Contraataca entregando un peón.} dxe5 {Lo aceptas.} d4 {Su peón avanzado molesta. Cuidado: e3 aquí cae en una trampa.}
        Nf3 {Atacas d4 desarrollando.} Nc6 g3 {El alfil irá a g2 y presionará toda la diagonal.} Be6 Nbd2 {Defiendes c4 y preparas atacar d4.}` },
    ],
  },
  {
    id: 'caro-kann', name: 'Defensa Caro-Kann', side: 'b',
    idea: 'Preparas d5 con c6. Consigues una posición sólida y tu alfil de c8 sale antes de cerrar con e6.',
    rival: 'Tiene algo más de espacio y buscará atacar antes de que termines tu desarrollo.',
    lines: [
      { id: 'clasica', name: 'Variante Clásica', moves: `e4 c6 {Preparas d5 con apoyo de otro peón.} d4 d5 {Atacas e4 de inmediato.} Nc3 {Defiende e4.} dxe4 {Cambias el peón para liberar tu juego.} Nxe4
        Bf5 {Tu alfil sale activo y ataca el caballo. Esta es la gracia de la Caro-Kann.} Ng3 {Se retira atacando tu alfil.} Bg6 {Conservas el alfil en la diagonal.} h4 {Amenaza h5 para atraparlo.}
        h6 {Le abres una salida en h7.} Nf3 Nd7 {Controlas e5 para que su caballo no llegue.} h5 Bh7 {El alfil queda seguro.} Bd3 Bxd3 {Cambias: su alfil era el mejor atacante.} Qxd3 e6 {Estructura firme y sin debilidades.}` },
      { id: 'avance', name: 'Variante del Avance', moves: `e4 c6 d4 d5 e5 {Gana espacio y cierra el centro.} Bf5 {Sacas el alfil antes de jugar e6.} Nf3 e6 {Ahora sí: el alfil ya está afuera.} Be2
        c5 {Atacas la base de su cadena de peones. Es tu contraataque típico.} O-O Nc6 {Sumas presión sobre d4.} c3 cxd4 {Abres la columna c para tus torres.} cxd4 Nge7 {Desarrollas por e7, porque su peón de e5 te quita la casilla f6.}` },
      { id: 'cambio', name: 'Variante del Cambio', moves: `e4 c6 d4 d5 exd5 cxd5 {Recuperas con el peón c y te queda la mayoría en el centro.} Bd3 {Impide Af5.} Nc6 {Desarrollas y atacas d4.} c3 Nf6 {Controlas e4.} Bf4
        Bg4 {Tu alfil sale activo, aunque f5 esté controlada.} Qb3 {Ataca b7 y d5.} Qd7 {Defiendes b7 desarrollando.} Nd2 e6 {Desarrollo cómodo. Tu plan es avanzar b5 y b4.}` },
      { id: 'panov', name: 'Ataque Panov', moves: `e4 c6 d4 d5 exd5 cxd5 c4 {Busca una posición abierta y activa.} Nf6 {Defiendes d5 desarrollando.} Nc3 e6 {Sostienes d5 con firmeza.} Nf3
        Be7 {Preparas el enroque.} cxd5 Nxd5 {Recuperas con el caballo: bloquea el peón aislado de d4, su debilidad.} Bd3 Nc6 {Presionas d4.} O-O O-O {Tu plan es cambiar piezas y atacar d4.}` },
      { id: 'dos-caballos', name: 'Ataque de los Dos Caballos', moves: `e4 c6 Nf3 d5 {Mismo plan que siempre.} Nc3 Bg4 {Clavas el caballo de f3.} h3 Bxf3 {Cambias: aquí retirarte te complica.} Qxf3
        e6 {Cierras el centro: sus dos alfiles no tienen líneas.} d3 Nf6 {Desarrollas presionando e4.}` },
    ],
  },
  {
    id: 'rehusado', name: 'Defensa contra d4: Gambito Rehusado', side: 'b',
    idea: 'Sostienes d5 con e6, enrocas rápido y te liberas después con c5 o cambiando piezas.',
    rival: 'Presiona d5 y clava tu caballo de f6 con Ag5.',
    lines: [
      { id: 'tartakower', name: 'Variante Tartakower', moves: `d4 d5 {Peleas por el centro.} c4 e6 {Sostienes d5 y abres el alfil de f8.} Nc3 Nf6 {Tercer defensor de d5.} Bg5 {Clava tu caballo.}
        Be7 {Rompes la clavada y preparas el enroque.} e3 O-O {El rey queda a salvo.} Nf3 h6 {Preguntas al alfil.} Bh4 b6 {Tu alfil de c8 saldrá por b7: resuelves el problema de esta defensa.}
        cxd5 Nxd5 {Cambias piezas para aliviar tu posición.} Bxe7 Qxe7 {Recuperas activando la dama.} Nxd5 exd5 {Abres la diagonal del alfil. Tu plan es c5.}` },
      { id: 'cambio', name: 'Variante del Cambio', moves: `d4 d5 c4 e6 Nc3 Nf6 cxd5 {Aclara el centro.} exd5 {Recuperas y, de paso, liberas tu alfil de c8.} Bg5 Be7 {Rompes la clavada.} e3 O-O {Rey a salvo.} Bd3
        Nbd7 {Apoyas el caballo de f6.} Qc2 c6 {Refuerzas d5.} Nge2 Re8 {La torre toma la columna abierta y liberas f8 para el caballo.}` },
      { id: 'londres', name: 'Contra el Sistema Londres', moves: `d4 d5 Bf4 {Sistema Londres: muy común a nivel aficionado.} Nf6 {Desarrollas con calma.} e3 c5 {Atacas el centro enseguida: es la forma de incomodarlo.} c3
        Nc6 {Sumas presión sobre d4.} Nd2 e6 {Sostienes d5 y c5.} Ngf3 Bd6 {Ofreces cambiar su mejor alfil.} Bg3 O-O {Enrocas.} Bd3 b6 {El alfil irá a b7 o a a6.}` },
      { id: 'catalana', name: 'Apertura Catalana', moves: `d4 d5 c4 e6 Nf3 Nf6 {Desarrollas y sumas otra defensa a d5.} g3 {El alfil irá a g2 a presionar d5 y b7.} Be7 {Preparas el enroque.} Bg2 O-O {Rey a salvo.} O-O dxc4 {Tomas el peón ahora que su alfil dejó f1.} Qc2
        a6 {Preparas b5 para ganar espacio.} Qxc4 b5 {Ganas espacio atacando la dama.} Qc2 Bb7 {Enfrentas su alfil en la gran diagonal.}` },
      { id: 'colle', name: 'Contra el Sistema Colle', moves: `d4 d5 Nf3 Nf6 {Desarrollas.} e3 e6 {Sólido y flexible.} Bd3 c5 {Atacas el centro antes de que juegue e4.} c3 Nc6 {Más presión sobre d4.} Nbd2
        Bd6 {El alfil controla e5.} O-O O-O {Listo para responder a e4.}` },
    ],
  },
];

export const posKey = fen => fen.split(' ').slice(0, 2).join(' ');

// Convierte el texto en jugadas: [{ san, uci, note, fen (antes), mine }]
function parse(opening, line) {
  const ch = new Chess(), out = [];
  for (const [, note, san] of line.moves.matchAll(/\{([^}]*)\}|([^\s{}]+)/g)) {
    if (note) { out.at(-1).note = note.replace(/\s+/g, ' '); continue; }
    const fen = ch.fen(), m = ch.move(san);
    out.push({ san: m.san, uci: m.from + m.to + (m.promotion ?? ''), note: '', fen, mine: m.color === opening.side });
  }
  return out;
}

// book: posición -> tu jugada del repertorio. Las notas se comparten entre líneas.
export function buildRepertoire() {
  const notes = new Map(), book = { w: new Map(), b: new Map() }, lines = [];
  for (const o of OPENINGS) for (const l of o.lines) {
    const moves = parse(o, l);
    lines.push({ key: `${o.id}/${l.id}`, opening: o, name: l.name, moves });
    for (const m of moves) {
      const k = o.id + posKey(m.fen) + m.uci;
      if (m.note) notes.set(k, m.note);
      if (m.mine) {
        const bk = posKey(m.fen), old = book[o.side].get(bk);
        if (old && old.uci !== m.uci && old.opening.id === o.id) throw new Error(`Respuesta doble en ${o.id}/${l.id}: ${m.san} y ${old.san}`);
        // Dos aperturas tuyas pueden empezar distinto (e4 y d4): vale cualquiera.
        if (!old) book[o.side].set(bk, { ...m, opening: o, alt: [] }); else if (old.uci !== m.uci) old.alt.push(m.uci);
      }
    }
  }
  for (const l of lines) for (const m of l.moves) m.note ||= notes.get(l.opening.id + posKey(m.fen) + m.uci) ?? '';
  return { lines, book };
}
