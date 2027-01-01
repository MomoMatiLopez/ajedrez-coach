import { Chess } from './vendor/chess.js';
import { Engine } from './engine.js';
import { CLASSES, LEVELS, hint, parseUci, pickMove, review, sanEs, threat, uci, winPct } from './coach.js';

const $ = id => document.getElementById(id);
const PIECE = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const ANALYSIS = { multipv: 1, depth: 15, movetime: 900 };

const settings = { level: 1, color: 'w', pause: 'mistake', threats: true, eval: false, ...load('settings') };
const engine = new Engine();
let ch = new Chess();
let me = 'w';
let reviews = {};        // número de jugada (ply) -> clase
let before = null;       // promesa con el análisis del turno del usuario
let gen = 0;             // cambia cuando una espera queda obsoleta
let phase = 'idle';      // player | review | paused | bot | over
let selected = null, marks = [], arrows = [], hintStep = 0;

function load(key) { try { return JSON.parse(localStorage.getItem('coach.' + key)) ?? {}; } catch { return {}; } }
function store(key, v) { try { localStorage.setItem('coach.' + key, JSON.stringify(v)); } catch { /* sin espacio o modo privado */ } }
const saveGame = () => store('game', { moves: ch.history({ verbose: true }).map(uci), me, level: settings.level, reviews });

// ---------- Partida ----------
function newGame() {
  reset();
  ch = new Chess();
  me = settings.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
  reviews = {};
  setEval(0);
  say('info', 'Hola', 'Juega con calma. Te aviso si algo se complica.');
  saveGame();
  nextTurn();
}

function reset() {
  gen++;
  engine.cancel();
  before = null; selected = null; marks = []; arrows = []; hintStep = 0;
}

function nextTurn({ quiet = false } = {}) {
  saveGame();
  if (ch.isGameOver()) return finish();
  if (ch.turn() !== me) return botMove();
  phase = 'player';
  render();
  const mine = gen, fen = ch.fen();
  before = engine.search(fen, ANALYSIS);
  before.then(a => {
    if (!a || mine !== gen || phase !== 'player') return;
    setEval(a.lines[0].cp);
    const t = settings.threats && !quiet && !hintStep && threat(fen, a);
    if (t) { $('coach-more').textContent = t.text; marks = t.squares; render(); }
  });
}

async function playerMove(u) {
  const fen = ch.fen(), mine = gen;
  const pending = before;
  ch.move(parseUci(u));
  selected = null; marks = []; arrows = []; hintStep = 0;
  phase = 'review';
  render();
  const a = await pending;
  if (mine !== gen || !a) return;
  const b = ch.isGameOver() ? null : await engine.search(ch.fen(), ANALYSIS);
  if (mine !== gen || (!b && !ch.isGameOver())) return;

  const r = review({ fen, u, before: a, after: b });
  reviews[ch.history().length] = r.cls;
  setEval(r.cpAfter);
  const c = CLASSES[r.cls];
  say(c.tone, `${r.san}: ${c.label.toLowerCase()}`, r.text, r.detail ?? '', c.icon);
  if (ch.isGameOver()) return nextTurn();

  const stop = settings.pause !== 'never' && (r.cls === 'blunder' || (r.cls === 'mistake' && settings.pause === 'mistake'));
  if (!stop) {
    if (r.cls === 'inaccuracy' && !r.detail) $('coach-more').textContent = r.bestWhy;
    return nextTurn();
  }
  phase = 'paused';
  // No revela la mejor jugada hasta que la pidas.
  $('coach-more').textContent = '';
  arrows = r.arrows;
  choices([
    ['Reintentar', () => { undoPlies(1); say('info', 'A ver de nuevo', 'Busca una jugada mejor. Si te trabas, pide una pista.'); }, 'main'],
    ['Ver la mejor', e => {
      const best = parseUci(r.best);
      arrows = [...r.arrows, { from: best.from, to: best.to, color: 'green' }];
      $('coach-more').textContent = r.bestWhy;
      e.target.remove();
      render();
    }],
    ['Seguir igual', () => { choices(); arrows = []; nextTurn(); }],
  ]);
  saveGame();
  render();
}

async function botMove() {
  phase = 'bot';
  render();
  const mine = gen, lv = LEVELS[settings.level];
  const [a] = await Promise.all([
    engine.search(ch.fen(), { multipv: lv.multipv, depth: lv.depth, movetime: 1200 }),
    new Promise(ok => setTimeout(ok, 500)),
  ]);
  if (mine !== gen || !a) return;
  ch.move(parseUci(pickMove(a, lv.temp)));
  arrows = [];
  nextTurn();
}

function undoPlies(n) {
  reset();
  while (n-- > 0 && ch.history().length) { delete reviews[ch.history().length]; ch.undo(); }
  choices();
  nextTurn({ quiet: true });
}

function undo() {
  const len = ch.history().length;
  const mineLast = ch.turn() !== me;
  if (len < (mineLast ? 1 : 2)) return;
  undoPlies(mineLast ? 1 : 2);
  say('info', 'Jugada deshecha', 'Prueba otra idea.');
}

function finish() {
  phase = 'over';
  const won = ch.isCheckmate() && ch.turn() !== me;
  const title = ch.isCheckmate() ? (won ? '¡Ganaste!' : 'Perdiste por jaque mate') : 'Tablas';
  const why = ch.isStalemate() ? 'Rey ahogado. ' : ch.isInsufficientMaterial() ? 'No queda material para dar mate. '
    : ch.isThreefoldRepetition() ? 'La posición se repitió tres veces. ' : ch.isDraw() ? 'Cincuenta jugadas sin capturas ni peones. ' : '';
  const all = Object.values(reviews), n = k => all.filter(c => c === k).length;
  const good = n('best') + n('excellent') + n('good') + n('forced');
  say(won ? 'great' : 'info', title, `${why}Jugaste ${good} de ${all.length} jugadas bien.`,
    `Imprecisiones: ${n('inaccuracy')}. Errores: ${n('mistake')}. Errores graves: ${n('blunder')}.`, won ? '★' : '♟');
  choices([['Jugar otra', openNew, 'main']]);
  saveGame();
  render();
}

async function showHint() {
  if (phase !== 'player') return;
  const mine = gen;
  hintStep = Math.min(2, hintStep + 1);
  const step = hintStep, fen = ch.fen();
  const a = await before;
  if (!a || mine !== gen || phase !== 'player' || step !== hintStep) return;
  const h = hint(fen, a, step);
  marks = h.squares; arrows = h.arrows;
  say('info', 'Pista', h.text, step === 1 ? 'Toca Pista otra vez para ver la jugada.' : '', '?');
  render();
}

// ---------- Pantalla ----------
function say(tone, title, text, more = '', icon = '♟') {
  $('coach').dataset.tone = tone;
  $('badge').textContent = icon;
  $('coach-title').textContent = title;
  $('coach-text').textContent = text;
  $('coach-more').textContent = more;
  choices();
}

function choices(list = []) {
  $('choices').replaceChildren(...list.map(([label, fn, cls]) => {
    const b = document.createElement('button');
    b.textContent = label; b.className = cls ?? ''; b.onclick = fn;
    return b;
  }));
}

function setEval(cp) { $('evalbar').firstElementChild.style.width = winPct(cp) + '%'; }

const squareAt = i => {
  const f = me === 'w' ? i % 8 : 7 - (i % 8), r = me === 'w' ? 8 - (i >> 3) : 1 + (i >> 3);
  return 'abcdefgh'[f] + r;
};
const cells = Array.from({ length: 64 }, () => document.createElement('div'));
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('viewBox', '0 0 8 8');
$('board').append(...cells, svg);

function render() {
  const hist = ch.history({ verbose: true }), last = hist.at(-1);
  const targets = selected ? ch.moves({ square: selected, verbose: true }).map(m => m.to) : [];
  cells.forEach((cell, i) => {
    const sq = squareAt(i), p = ch.get(sq), dark = (sq.charCodeAt(0) + +sq[1]) % 2 === 0;
    const cls = ['sq', dark ? 'd' : 'l'];
    if (last && (sq === last.from || sq === last.to)) cls.push('last');
    if (marks.includes(sq)) cls.push('mark');
    if (p?.type === 'k' && p.color === ch.turn() && ch.isCheck()) cls.push('check');
    if (sq === selected) cls.push('sel');
    if (targets.includes(sq)) cls.push('dot', p ? 'full' : 'empty');
    cell.className = cls.join(' ');
    cell.dataset.sq = sq;
    cell.replaceChildren();
    if (i % 8 === 0) cell.append(coord('r', sq[1]));
    if (i >= 56) cell.append(coord('f', sq[0]));
    if (p) {
      const img = new Image();
      img.src = `pieces/${p.color}${p.type.toUpperCase()}.svg`;
      img.alt = `${PIECE[p.type]} ${p.color === 'w' ? 'blanco' : 'negro'} en ${sq}`;
      img.draggable = false;
      cell.append(img);
    }
  });
  svg.innerHTML = arrows.map(arrowSvg).join('');

  const rows = [];
  hist.forEach((m, i) => {
    const c = CLASSES[reviews[i + 1]];
    const flag = c && ['warn', 'bad', 'awful'].includes(c.tone) ? `<sup class="${c.tone}">${c.icon}</sup>` : '';
    rows.push(`${i % 2 ? '' : `<span>${i / 2 + 1}.</span>`}<b>${sanEs(m.san)}${flag}</b>`);
  });
  $('moves').innerHTML = rows.join('');
  $('moves').scrollLeft = 1e6;

  $('rival').textContent = `Rival: ${LEVELS[settings.level].name}`;
  $('status').textContent = { player: 'Te toca', review: 'Revisando…', bot: 'Pensando…', paused: '', over: 'Fin', idle: 'Cargando…' }[phase];
  $('btn-hint').disabled = phase !== 'player';
  $('btn-undo').disabled = !['player', 'paused', 'over'].includes(phase) || hist.length < (ch.turn() !== me ? 1 : 2);
  $('evalbar').hidden = !settings.eval;
}

function coord(cls, text) {
  const s = document.createElement('small');
  s.className = cls; s.textContent = text;
  return s;
}

function arrowSvg({ from, to, color }) {
  const xy = sq => {
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    return me === 'w' ? [f + 0.5, 7.5 - r] : [7.5 - f, r + 0.5];
  };
  const [x1, y1] = xy(from), [x2, y2] = xy(to), d = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / d, uy = (y2 - y1) / d, bx = x2 - ux * 0.38, by = y2 - uy * 0.38;
  const fill = color === 'red' ? '#d9443f' : '#3f9142';
  return `<g opacity=".82"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke="${fill}" stroke-width=".16" stroke-linecap="round"/>
    <polygon fill="${fill}" points="${x2},${y2} ${bx - uy * 0.22},${by + ux * 0.22} ${bx + uy * 0.22},${by - ux * 0.22}"/></g>`;
}

// ---------- Entrada: tocar o arrastrar ----------
async function tryMove(from, to) {
  const found = ch.moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!found.length) return false;
  let u = uci(found[0]);
  if (found.length > 1) {
    const mine = gen, p = await askPromotion();
    if (!p || mine !== gen || phase !== 'player') { selected = null; render(); return true; }
    u = from + to + p;
  }
  playerMove(u);
  return true;
}

function askPromotion() {
  $('promo').innerHTML = ['q', 'r', 'b', 'n'].map(p =>
    `<button value="${p}" aria-label="${PIECE[p]}"><img src="pieces/${me}${p.toUpperCase()}.svg" alt=""></button>`).join('');
  const d = $('dlg-promo');
  d.returnValue = '';
  d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue), { once: true }));
}

let drag = null;
const sqFrom = e => {
  const b = $('board').getBoundingClientRect();
  const x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8);
  return x < 0 || y < 0 || x > 7 || y > 7 ? null : squareAt(y * 8 + x);
};
$('board').addEventListener('pointerdown', async e => {
  if (phase !== 'player' || !e.isPrimary) return;
  const sq = sqFrom(e), p = ch.get(sq);
  if (p?.color === me) {
    const was = selected === sq;
    selected = sq;
    render();
    const img = cells.find(c => c.dataset.sq === sq).querySelector('img');
    drag = { sq, was, img, x: e.clientX, y: e.clientY, moved: false };
    $('board').setPointerCapture(e.pointerId);
  } else if (selected && !(await tryMove(selected, sq))) { selected = null; render(); }
});
$('board').addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 6) drag.moved = true;
  if (drag.moved) { drag.img.classList.add('drag'); drag.img.style.transform = `translate(${dx}px,${dy}px) scale(1.25)`; }
});
const endDrag = async e => {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.moved) { if (d.was) { selected = null; render(); } return; }
  const to = e.type === 'pointerup' ? sqFrom(e) : null;
  if (!to || phase !== 'player' || !(await tryMove(d.sq, to))) render();
};
$('board').addEventListener('pointerup', endDrag);
$('board').addEventListener('pointercancel', endDrag);

// ---------- Botones y ajustes ----------
function openNew() {
  $('new-level').value = settings.level;
  document.querySelector(`[name=color][value=${settings.color}]`).checked = true;
  $('dlg-new').returnValue = '';
  $('dlg-new').showModal();
}
$('new-level').innerHTML = LEVELS.map((l, i) => `<option value="${i}">${i + 1}. ${l.name}</option>`).join('');
$('dlg-new').addEventListener('close', () => {
  if ($('dlg-new').returnValue !== 'ok') return;
  settings.level = +$('new-level').value;
  settings.color = document.querySelector('[name=color]:checked').value;
  store('settings', settings);
  newGame();
});
$('btn-settings').onclick = () => {
  $('set-pause').value = settings.pause;
  $('set-threats').checked = settings.threats;
  $('set-eval').checked = settings.eval;
  $('dlg-settings').showModal();
};
$('dlg-settings').addEventListener('close', () => {
  settings.pause = $('set-pause').value;
  settings.threats = $('set-threats').checked;
  settings.eval = $('set-eval').checked;
  store('settings', settings);
  render();
});
$('btn-new').onclick = openNew;
$('btn-undo').onclick = undo;
$('btn-hint').onclick = showHint;

// ---------- Arranque ----------
render();
say('info', 'Un momento', 'Cargando el motor…');
engine.ready.then(() => {
  const g = load('game');
  if (!g.moves?.length) { newGame(); return openNew(); }
  try {
    for (const u of g.moves) ch.move(parseUci(u));
    me = g.me; reviews = g.reviews ?? {}; settings.level = g.level;
  } catch { return newGame(); }
  say('info', 'Seguimos', 'Retomamos la partida donde la dejaste.');
  nextTurn();
}).catch(e => say('awful', 'No pude cargar el motor', 'Cierra la app y vuelve a abrirla con conexión a internet.', e.message, '!'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
