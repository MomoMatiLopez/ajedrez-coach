import { Chess } from './vendor/chess.js';
import { Engine } from './engine.js';
import { addCard, dueCards, grade, isLearned, whenText, worth } from './practice.js';
import { analyzeGame, buildReview, gameFromPgn, isBad } from './review.js';
import { CLASSES, LEVELS, hint, parseUci, pickMove, review, sanEs, threat, uci, winPct } from './coach.js';

const $ = id => document.getElementById(id);
const PIECE = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const ANALYSIS = { multipv: 1, depth: 15, movetime: 900 };

// Los niveles cambiaron en la versión 2: pasa los guardados al equivalente más cercano.
const LEVELS_V = 2;
const fixLevel = d => (d.level !== undefined && d.v !== LEVELS_V ? { ...d, level: [0, 3, 5, 6, 7, 7, 7][d.level] ?? 1, v: LEVELS_V } : d);
const settings = { level: 1, color: 'w', pause: 'mistake', threats: true, eval: false, ...fixLevel(load('settings')), v: LEVELS_V };
const engine = new Engine();
let ch = new Chess();
let me = 'w';
let reviews = {};        // número de jugada (ply) -> clase
let before = null;       // promesa con el análisis del turno del usuario
let gen = 0;             // cambia cuando una espera queda obsoleta
let phase = 'idle';      // player | review | paused | bot | over
let gameId = Date.now(), tries = [];   // tries: errores que reintentaste
let rv = null;           // revisión abierta: {game, data, ply}
let pr = null;           // práctica abierta: {queue, i, ch, card, state, clean, step, right, before}
let playing = null;      // recorrido automático de la revisión: {target, timer}
let selected = null, marks = [], arrows = [], hintStep = 0;

function load(key) { try { return JSON.parse(localStorage.getItem('coach.' + key)) ?? {}; } catch { return {}; } }
function store(key, v) { try { localStorage.setItem('coach.' + key, JSON.stringify(v)); } catch { /* sin espacio o modo privado */ } }
const saveGame = () => store('game', { moves: ch.history({ verbose: true }).map(uci), me, level: settings.level, v: LEVELS_V, reviews, id: gameId, tries });

// ---------- Partida ----------
function newGame() {
  if (!ch.isGameOver() && ch.history().length >= 10) archive('Sin terminar');
  reset();
  gameId = Date.now(); tries = [];
  ch = new Chess();
  me = settings.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
  reviews = {};
  setEval(0);
  say('info', 'Hola', 'Juega con calma. Te aviso si algo se complica.');
  saveGame();
  nextTurn();
}

function reset() {
  stopPlay();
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

async function playerMove(u, dragged) {
  const fen = ch.fen(), mine = gen;
  const pending = before;
  const moved = ch.move(parseUci(u));
  selected = null; marks = []; arrows = []; hintStep = 0;
  phase = 'review';
  render();
  slide([moved], { dragged });
  const a = await pending;
  if (mine !== gen || !a) return;
  // Una repetición termina la partida, pero la posición igual se puede analizar.
  const ended = new Chess(ch.fen()).isGameOver();
  const b = ended ? null : await engine.search(ch.fen(), ANALYSIS);
  if (mine !== gen || (!b && !ended)) return;

  const r = review({ fen, u, before: a, after: b });
  reviews[ch.history().length] = r.cls;
  if (worth(r.cls, a.lines[0].cp)) saveCards(addCard(loadCards(), { fen, san: r.san, cls: r.cls }, { again: true }));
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
  const moved = ch.move(parseUci(pickMove(a, lv.temp)));
  arrows = [];
  nextTurn();
  slide([moved]);
}

function undoPlies(n) {
  reset();
  const undone = [];
  while (n-- > 0 && ch.history().length) {
    const len = ch.history().length, cls = reviews[len];
    delete reviews[len];
    const m = ch.undo();
    undone.push(m);
    if (isBad(cls)) tries.push({ fen: ch.fen(), san: sanEs(m.san), cls });
  }
  choices();
  nextTurn({ quiet: true });
  slide(undone, { back: true });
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
  archive(ch.isCheckmate() ? (won ? 'Ganaste' : 'Perdiste') : 'Tablas');
  choices([['Revisar partida', () => openReview(loadGames().find(g => g.id === gameId)), 'main'], ['Jugar otra', openNew]]);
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

// ---------- Historial y revisión ----------
const loadGames = () => load('games').list ?? [];
function saveRecord(rec) {
  const list = [rec, ...loadGames().filter(g => g.id !== rec.id)].sort((a, b) => b.id - a.id).slice(0, 30);
  store('games', { list });
}
function archive(result) {
  const moves = ch.history({ verbose: true }).map(uci), old = loadGames().find(g => g.id === gameId);
  const same = old && old.moves.join() === moves.join();
  saveRecord({ id: gameId, moves, me, tries, result, title: `${result} contra ${LEVELS[settings.level].name}`, evals: same ? old.evals : undefined });
}

async function openReview(game) {
  if (!game) return;
  reset();
  choices();
  const mine = gen;
  rv = { game, data: null, ply: 0 };
  render();
  const done = await analyzeGame(engine, game, (i, n) => {
    if (mine === gen) say('info', 'Revisando la partida', `Posición ${Math.min(i + 1, n)} de ${n}…`);
  });
  if (game.id) saveRecord(game);
  if (!done || mine !== gen) return;
  rv.data = buildReview(game);
  if (!isImported(game)) cardsFromReview();
  goTo(0);
}

// Errores de la partida revisada que todavía no están en la práctica.
const isImported = g => g.title === 'Partida importada';
const reviewErrors = () => rv.data.plies.filter(p => p.mine && worth(p.cls, p.cpBefore));
function cardsFromReview() {
  saveCards(reviewErrors().reduce((cards, p) => addCard(cards, p), loadCards()));
}

// ---------- Práctica ----------
const loadCards = () => load('cards').list ?? [];
const saveCards = list => store('cards', { list });

function openPractice() {
  const queue = dueCards(loadCards()).slice(0, 10);
  if (!queue.length) return;
  reset();
  rv = null;
  pr = { queue, i: -1, right: 0 };
  nextCard();
}

function nextCard() {
  reset();
  pr.i++;
  const card = pr.card = pr.queue[pr.i];
  if (!card) return endPractice();
  Object.assign(pr, { ch: new Chess(card.fen), state: 'ask', clean: true, step: 0 });
  pr.before = engine.search(card.fen, ANALYSIS);
  askCard();
  render();
}

function askCard() {
  const { card } = pr;
  say('info', pr.ch.turn() === 'w' ? 'Juegan blancas' : 'Juegan negras',
    `En tu partida jugaste ${card.san} (${CLASSES[card.cls].label.toLowerCase()}). Encuentra algo mejor.`, '', '?');
}

async function practiceMove(u, dragged) {
  const mine = gen, fen = pr.ch.fen(), moved = pr.ch.move(parseUci(u));
  selected = null; marks = []; arrows = [];
  pr.state = 'check';
  render();
  slide([moved], { dragged });
  const a = await pr.before;
  if (mine !== gen || !a) return;
  const ended = pr.ch.isGameOver();
  const b = ended ? null : await engine.search(pr.ch.fen(), ANALYSIS);
  if (mine !== gen || (!b && !ended)) return;
  const r = review({ fen, u, before: a, after: b }), c = CLASSES[r.cls];
  if (!isBad(r.cls)) {
    const other = a.best === u ? '' : ` También servía ${r.bestSan}.`;
    return finishCard(`¡Bien! ${r.san}`, r.text + other, '✓');
  }
  // Una imprecisión no cuenta como fallo, pero todavía hay algo mejor.
  if (r.cls !== 'inaccuracy') pr.clean = false;
  pr.state = 'wrong';
  arrows = r.arrows;
  say(c.tone, `${r.san}: ${c.label.toLowerCase()}`, r.cls === 'inaccuracy' ? 'Cerca, pero hay algo mejor.' : r.theme === 'missed' ? 'Aquí tienes una oportunidad mejor.' : r.text, '', c.icon);
  choices([['Intentar otra vez', () => {
    const back = pr.ch.undo();
    arrows = [];
    pr.state = 'ask';
    askCard();
    render();
    slide([back], { back: true });
  }, 'main']]);
  render();
}

function finishCard(title, text, icon) {
  const cards = grade(loadCards(), pr.card.key, pr.clean);
  saveCards(cards);
  if (pr.clean) pr.right++;
  pr.state = 'done';
  const card = cards.find(c => c.key === pr.card.key);
  say(pr.clean ? 'great' : 'info', title, text, card ? whenText(card) : '', icon);
  render();
}

async function practiceHint(solve) {
  if (pr?.state !== 'ask') return;
  const mine = gen, a = await pr.before;
  if (!a || mine !== gen || pr.state !== 'ask') return;
  pr.clean = false;
  pr.step = solve ? 2 : Math.min(2, pr.step + 1);
  const h = hint(pr.ch.fen(), a, pr.step);
  if (pr.step === 1) {
    marks = h.squares;
    say('info', 'Pista', h.text, 'Con ayuda, esta posición vuelve mañana.', '?');
    return render();
  }
  const moved = pr.ch.move(parseUci(a.best));
  selected = null; marks = []; arrows = h.arrows;
  finishCard(`Solución: ${sanEs(moved.san)}`, h.text, '→');
  slide([moved]);
}

function endPractice() {
  const n = pr.queue.length, left = dueCards(loadCards()).length;
  pr.state = 'end';
  pr.ch = new Chess(pr.queue[n - 1].fen);
  say('great', 'Práctica terminada', `Resolviste ${pr.right} de ${n} sin ayuda.`,
    left ? `Te quedan ${left} para hoy.` : 'No te queda nada pendiente por hoy.', '★');
  choices([...(left ? [['Seguir practicando', openPractice, 'main']] : []), ['Volver', exitReview, left ? '' : 'main']]);
  render();
}

function renderPractice() {
  $('rival').textContent = 'Práctica';
  $('status').textContent = pr.state === 'end' ? '' : pr.state === 'check' ? 'Revisando…' : `${pr.i + 1} de ${pr.queue.length}`;
  $('btn-phint').disabled = $('btn-psolve').disabled = pr.state !== 'ask';
  $('btn-pnext').disabled = pr.state !== 'done';
  $('nav-practice').hidden = pr.state === 'end';
  $('evalbar').hidden = true;
}

function exitReview() {
  reset();
  rv = pr = null;
  say('info', 'Seguimos', 'Volviste a tu partida.');
  nextTurn({ quiet: true });
}

// Recorre las jugadas hasta `target`. En tramos largos acelera para no cansar.
function playTo(target) {
  stopPlay();
  if (calm.matches) return goTo(target);
  const pace = Math.max(260, Math.min(480, 3600 / (target - rv.ply)));
  playing = { target, timer: 0 };
  const step = () => {
    if (rv.ply + 1 >= target) { playing = null; return show(target); }
    show(rv.ply + 1);
    playing.timer = setTimeout(step, pace);
  };
  step();
}
function stopPlay() {
  clearTimeout(playing?.timer);
  playing = null;
}
function goTo(ply) { stopPlay(); show(ply); }

const nextKey = () => rv.data.key.find(k => k > rv.ply);
function keyButton() {
  const end = rv.data.plies.length;
  if (playing) goTo(playing.target);            // segundo toque: salta directo
  else if (rv.ply === end) goTo(0);
  else playTo(nextKey() ?? end);
}

function show(ply) {
  const d = rv?.data;
  if (!d) return;
  const from = rv.ply;
  rv.ply = Math.max(0, Math.min(d.plies.length, ply));
  const p = d.plies[rv.ply - 1];
  arrows = playing ? [] : p?.arrows ?? [];
  if (!p) say('info', 'Resumen', d.tip, 'Avanza jugada a jugada o salta a los momentos clave.');
  else {
    const c = CLASSES[p.cls];
    say(p.mine || isBad(p.cls) ? c.tone : 'info', `${p.no}${p.color === 'w' ? '.' : '…'} ${p.san}: ${c.label.toLowerCase()}`, playing ? '' : p.text, playing ? '' : p.more, c.icon);
  }
  render();
  if (rv.ply === from + 1) slide([d.moves[from]]);
  else if (rv.ply === from - 1) slide([d.moves[from - 1]], { back: true });
  if (!rv.ply) scrollTo(0, 0);
}

function renderReview() {
  const d = rv.data;
  $('graph').hidden = !d;
  $('summary').hidden = !d || rv.ply > 0;
  $('btn-prev').disabled = !d || rv.ply === 0;
  $('btn-next').disabled = !d || rv.ply === d.plies.length;
  $('btn-key').disabled = !d;
  if (!d) return;
  $('btn-key').textContent = playing ? 'Saltar' : nextKey() ? 'Momento clave' : rv.ply < d.plies.length ? 'Ir al final' : 'Ver resumen';

  // Gráfico: arriba es ventaja tuya.
  const n = d.plies.length, pts = [winPct(rv.game.evals[0].lines[0].cp * (d.fens[0].split(' ')[1] === rv.game.me ? 1 : -1)), ...d.plies.map(p => winPct(p.cp))];
  const xy = pts.map((v, i) => `${(i / n * 100).toFixed(2)},${(100 - v).toFixed(1)}`);
  const ticks = d.plies.filter(p => p.mine && ['mistake', 'blunder', 'great'].includes(p.cls)).map(p =>
    `<line x1="${p.ply / n * 100}" x2="${p.ply / n * 100}" y1="0" y2="100" stroke="var(--${CLASSES[p.cls].tone})" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
  const x = rv.ply / n * 100;
  $('graph').innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Tu ventaja durante la partida">
    <polygon points="0,100 ${xy.join(' ')} 100,100" fill="#8f97a5"/><line x1="0" x2="100" y1="50" y2="50" stroke="#0006" vector-effect="non-scaling-stroke"/>
    ${ticks.join('')}<line x1="${x}" x2="${x}" y1="0" y2="100" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;

  if (rv.ply) return;
  const sum = (s, ...k) => k.reduce((t, c) => t + s.counts[c], 0);
  const row = (label, ...k) => `<tr><th scope="row">${label}</th><td>${sum(d.you, ...k)}</td><td>${sum(d.rival, ...k)}</td></tr>`;
  const acc = s => (s.acc === null ? '–' : s.acc + '%');
  const moments = (title, list) => (list.length ? `<div><h3>${title}</h3>${list.map(p =>
    `<button class="moment" data-ply="${p.ply}">${p.no}${p.color === 'w' ? '.' : '…'} ${p.san}: ${CLASSES[p.cls].label.toLowerCase()}</button>`).join('')}</div>` : '');
  $('summary').innerHTML = `<table><thead><tr><th></th><th scope="col">Tú</th><th scope="col">Rival</th></tr></thead><tbody>
    <tr class="acc"><th scope="row">Precisión</th><td>${acc(d.you)}</td><td>${acc(d.rival)}</td></tr>
    ${row('Grandes jugadas', 'great')}${row('Muy buenas', 'best', 'excellent')}${row('Buenas', 'good', 'forced')}
    ${row('Imprecisiones', 'inaccuracy')}${row('Errores', 'mistake')}${row('Errores graves', 'blunder')}</tbody></table>
    ${moments('Lo que hiciste bien', d.good)}${moments('Lo que más te costó', d.bad)}`;
  const known = new Set(loadCards().map(c => c.fen)), fresh = isImported(rv.game) ? reviewErrors().filter(p => !known.has(p.fen)) : [];
  if (fresh.length) {
    const b = document.createElement('button');
    b.textContent = `Agregar ${fresh.length} ${fresh.length === 1 ? 'error' : 'errores'} a mi práctica`;
    b.onclick = () => { cardsFromReview(); b.textContent = 'Agregado a tu práctica'; b.disabled = true; };
    $('summary').append(b);
  }
}

function openGames() {
  const list = loadGames();
  $('games').replaceChildren(...list.map(g => {
    const b = document.createElement('button'), s = document.createElement('small');
    b.type = 'button';
    s.textContent = `${new Date(g.id).toLocaleDateString('es', { day: 'numeric', month: 'short' })}, ${Math.ceil(g.moves.length / 2)} jugadas`;
    b.append(g.title, s);
    b.onclick = () => { $('dlg-games').close(); openReview(g); };
    return b;
  }));
  if (!list.length) $('games').textContent = 'Aquí aparecerán tus partidas cuando termines una.';
  const cards = loadCards(), due = dueCards(cards).length, learned = cards.filter(isLearned).length;
  $('btn-practice2').disabled = !due;
  $('btn-practice2').textContent = due ? `Practicar mis errores (${due})` : 'Practicar mis errores';
  $('practice-info').textContent = !cards.length ? 'Tus errores se guardan aquí solos mientras juegas.'
    : `${due ? '' : 'Nada pendiente por hoy. '}En repaso: ${cards.length - learned}. Aprendidos: ${learned}.`;
  $('pgn-error').textContent = '';
  $('dlg-games').showModal();
}

function reviewPgn() {
  try {
    const color = document.querySelector('[name=pgn-color]:checked').value;
    const game = { ...gameFromPgn($('pgn').value.trim(), color), id: Date.now(), title: 'Partida importada' };
    $('pgn').value = '';
    $('dlg-games').close();
    openReview(game);
  } catch {
    $('pgn-error').textContent = 'No pude leer esa partida. Copia el PGN completo y vuelve a intentar.';
  }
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

// Color desde el que se ve el tablero y posición en la que se puede mover.
const viewColor = () => (pr ? pr.card?.fen.split(' ')[1] ?? pr.ch.turn() : rv?.game.me ?? me);
const live = () => (pr ? pr.ch : ch);
const canMove = () => (pr ? pr.state === 'ask' : !rv && phase === 'player');

const squareAt = i => {
  const w = viewColor() === 'w';
  const f = w ? i % 8 : 7 - (i % 8), r = w ? 8 - (i >> 3) : 1 + (i >> 3);
  return 'abcdefgh'[f] + r;
};
const cells = Array.from({ length: 64 }, () => document.createElement('div'));
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('viewBox', '0 0 8 8');
$('board').append(...cells, svg);

function render() {
  for (const id of ['btn-games', 'btn-settings', 'nav-play']) $(id).hidden = !!(rv || pr);
  $('btn-exit').hidden = !(rv || pr);
  $('nav-practice').hidden = !pr;
  $('practice-bar').hidden = true;
  $('nav-review').hidden = !rv;
  if (!rv) { $('graph').hidden = true; $('summary').hidden = true; }
  const d = rv?.data;
  const pos = pr ? pr.ch : rv ? new Chess(d?.fens[rv.ply] ?? rv.game.start) : ch;
  const hist = pr ? pr.ch.history({ verbose: true }) : rv ? d?.moves ?? [] : ch.history({ verbose: true });
  const last = rv ? hist[rv.ply - 1] : hist.at(-1);
  const targets = selected ? live().moves({ square: selected, verbose: true }).map(m => m.to) : [];
  cells.forEach((cell, i) => {
    const sq = squareAt(i), p = pos.get(sq), dark = (sq.charCodeAt(0) + +sq[1]) % 2 === 0;
    const cls = ['sq', dark ? 'd' : 'l'];
    if (last && (sq === last.from || sq === last.to)) cls.push('last');
    if (marks.includes(sq)) cls.push('mark');
    if (p?.type === 'k' && p.color === pos.turn() && pos.isCheck()) cls.push('check');
    if (sq === selected) cls.push('sel');
    if (targets.includes(sq)) cls.push('dot', p ? 'full' : 'empty');
    cell.className = cls.join(' ');
    if (cell.dataset.sq !== sq) {
      cell.dataset.sq = sq;
      cell.replaceChildren();
      if (i % 8 === 0) cell.append(coord('r', sq[1]));
      if (i >= 56) cell.append(coord('f', sq[0]));
    }
    // Conserva la imagen si la pieza es la misma, para no cortar su animación.
    const key = p ? p.color + p.type : '', old = cell.querySelector('img:not(.ghost)');
    if (old?.dataset.key === key) { old.classList.remove('drag'); old.style.transform = ''; return; }
    old?.remove();
    if (p) {
      const img = new Image();
      img.dataset.key = key;
      img.src = `pieces/${p.color}${p.type.toUpperCase()}.svg`;
      img.alt = `${PIECE[p.type]} ${p.color === 'w' ? 'blanco' : 'negro'} en ${sq}`;
      img.draggable = false;
      cell.append(img);
    }
  });
  svg.innerHTML = arrows.map(arrowSvg).join('');

  const rows = [];
  hist.forEach((m, i) => {
    if (pr) return;
    const c = CLASSES[d ? d.plies[i].cls : reviews[i + 1]];
    const flag = c && (isBad(d ? d.plies[i].cls : reviews[i + 1]) || c.icon === '!') ? `<sup class="${c.tone}">${c.icon}</sup>` : '';
    const body = sanEs(m.san) + flag, no = d ? d.plies[i].no : i / 2 + 1;
    rows.push((m.color === 'w' ? `<span>${no}.</span>` : i ? '' : `<span>${no}…</span>`)
      + (d ? `<button data-ply="${i + 1}" class="${i + 1 === rv.ply ? 'on' : ''}">${body}</button>` : `<b>${body}</b>`));
  });
  $('moves').innerHTML = rows.join('');
  if (pr) return renderPractice();
  if (rv) {
    const on = $('moves').querySelector('.on');
    $('moves').scrollLeft = on ? on.offsetLeft - $('moves').offsetLeft - $('moves').clientWidth / 2 : 0;
    $('rival').textContent = 'Revisión';
    $('status').textContent = rv.game.title;
    $('evalbar').hidden = true;
    return renderReview();
  }
  $('moves').scrollLeft = 1e6;

  $('rival').textContent = `${LEVELS[settings.level].name} ${LEVELS[settings.level].elo}`;
  $('status').textContent = { player: 'Te toca', review: 'Revisando…', bot: 'Pensando…', paused: '', over: 'Fin', idle: 'Cargando…' }[phase];
  $('btn-hint').disabled = phase !== 'player';
  $('btn-undo').disabled = !['player', 'paused', 'over'].includes(phase) || hist.length < (ch.turn() !== me ? 1 : 2);
  $('evalbar').hidden = !settings.eval;
  $('btn-games').disabled = !['player', 'over'].includes(phase);
  // Ofrece practicar solo entre partidas, para no distraer mientras juegas.
  const due = (phase === 'player' && hist.length < 2) || phase === 'over' ? dueCards(loadCards()).length : 0;
  $('practice-bar').hidden = !due;
  $('btn-practice').textContent = `Practicar mis errores (${due})`;
}

// Desliza las piezas de las jugadas dadas; se llama después de render().
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SLIDE = { duration: 220, easing: 'cubic-bezier(.3,.1,.2,1)' };
let running = [];
function slide(moves, { back = false, dragged = false } = {}) {
  for (const { anim, done } of running) { anim.cancel(); done(); }      // si vas rápido, no se acumulan
  running = [];
  if (calm.matches) return;
  const cellOf = sq => cells.find(c => c.dataset.sq === sq);
  const glide = (from, to) => {
    const a = cellOf(from), b = cellOf(to), img = b.querySelector('img:not(.ghost)');
    if (!img) return;
    img.classList.add('moving');
    const anim = img.animate([{ transform: `translate(${a.offsetLeft - b.offsetLeft}px,${a.offsetTop - b.offsetTop}px)` }, { transform: 'none' }], SLIDE);
    const done = () => img.classList.remove('moving');
    anim.onfinish = done;
    running.push({ anim, done });
  };
  for (const m of moves) {
    if (!dragged) back ? glide(m.to, m.from) : glide(m.from, m.to);
    if (/^O-O/.test(m.san)) {
      const r = m.from[1], [f, t] = m.to[0] === 'g' ? ['h' + r, 'f' + r] : ['a' + r, 'd' + r];
      back ? glide(t, f) : glide(f, t);
    }
    if (!m.captured) continue;
    const cell = cellOf(m.flags.includes('e') ? m.to[0] + m.from[1] : m.to);
    if (back) cell.querySelector('img:not(.ghost):not(.moving)')?.animate([{ opacity: 0 }, { opacity: 1 }], SLIDE);
    else if (!dragged) {
      const ghost = new Image();
      ghost.src = `pieces/${m.color === 'w' ? 'b' : 'w'}${m.captured.toUpperCase()}.svg`;
      ghost.className = 'ghost'; ghost.alt = '';
      cell.append(ghost);
      const anim = ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], SLIDE);
      const done = () => ghost.remove();
      anim.onfinish = done;
      running.push({ anim, done });
    }
  }
}

function coord(cls, text) {
  const s = document.createElement('small');
  s.className = cls; s.textContent = text;
  return s;
}

function arrowSvg({ from, to, color }) {
  const xy = sq => {
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    return viewColor() === 'w' ? [f + 0.5, 7.5 - r] : [7.5 - f, r + 0.5];
  };
  const [x1, y1] = xy(from), [x2, y2] = xy(to), d = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / d, uy = (y2 - y1) / d, bx = x2 - ux * 0.38, by = y2 - uy * 0.38;
  const fill = color === 'red' ? '#d9443f' : '#3f9142';
  return `<g opacity=".82"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke="${fill}" stroke-width=".16" stroke-linecap="round"/>
    <polygon fill="${fill}" points="${x2},${y2} ${bx - uy * 0.22},${by + ux * 0.22} ${bx + uy * 0.22},${by - ux * 0.22}"/></g>`;
}

// ---------- Entrada: tocar o arrastrar ----------
async function tryMove(from, to, dragged) {
  const found = live().moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!found.length) return false;
  let u = uci(found[0]);
  if (found.length > 1) {
    const mine = gen, p = await askPromotion();
    if (!p || mine !== gen || !canMove()) { selected = null; render(); return true; }
    u = from + to + p;
  }
  (pr ? practiceMove : playerMove)(u, dragged);
  return true;
}

function askPromotion() {
  $('promo').innerHTML = ['q', 'r', 'b', 'n'].map(p =>
    `<button value="${p}" aria-label="${PIECE[p]}"><img src="pieces/${viewColor()}${p.toUpperCase()}.svg" alt=""></button>`).join('');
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
  if (!canMove() || !e.isPrimary) return;
  const sq = sqFrom(e), p = live().get(sq);
  if (p?.color === live().turn()) {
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
  if (!to || !canMove() || !(await tryMove(d.sq, to, true))) render();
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
$('new-level').innerHTML = LEVELS.map((l, i) => `<option value="${i}">${i + 1}. ${l.name} (Elo ${l.elo.replace('<', '&lt;')})</option>`).join('');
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
$('btn-games').onclick = openGames;
$('btn-pgn').onclick = reviewPgn;
$('btn-exit').onclick = exitReview;
$('btn-practice').onclick = openPractice;
$('btn-practice2').onclick = () => { $('dlg-games').close(); openPractice(); };
$('btn-phint').onclick = () => practiceHint(false);
$('btn-psolve').onclick = () => practiceHint(true);
$('btn-pnext').onclick = nextCard;
$('btn-prev').onclick = () => goTo(rv.ply - 1);
$('btn-next').onclick = () => goTo(rv.ply + 1);
$('btn-key').onclick = keyButton;
for (const id of ['moves', 'summary']) $(id).addEventListener('click', e => {
  const b = e.target.closest('[data-ply]');
  if (b && rv) goTo(+b.dataset.ply);
});
$('graph').addEventListener('click', e => {
  const b = $('graph').getBoundingClientRect();
  if (rv?.data) goTo(Math.round((e.clientX - b.left) / b.width * rv.data.plies.length));
});
addEventListener('keydown', e => {
  if (!rv?.data || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft') goTo(rv.ply - 1);
  if (e.key === 'ArrowRight') goTo(rv.ply + 1);
});

// ---------- Arranque ----------
render();
say('info', 'Un momento', 'Cargando el motor…');
engine.ready.then(() => {
  const g = fixLevel(load('game'));
  if (!g.moves?.length) { newGame(); return openNew(); }
  try {
    for (const u of g.moves) ch.move(parseUci(u));
    me = g.me; reviews = g.reviews ?? {}; settings.level = g.level; gameId = g.id ?? gameId; tries = g.tries ?? [];
  } catch { return newGame(); }
  say('info', 'Seguimos', 'Retomamos la partida donde la dejaste.');
  nextTurn();
}).catch(e => say('awful', 'No pude cargar el motor', 'Cierra la app y vuelve a abrirla con conexión a internet.', e.message, '!'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
