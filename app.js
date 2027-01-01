import { Chess } from './vendor/chess.js';
import { Engine } from './engine.js';
import { deviation, family, nameOf, parseNames } from './openings.js';
import { OPENINGS, buildRepertoire } from './repertoire.js';
import { ANSWER, CATS, REMEDY, newState, parseCounter, parsePuzzles, threatText, pickPuzzle, score, weights } from './training.js';
import { CAUSES, PHASES, phaseOf, progress, summarize } from './stats.js';
import { isDone, minutes, todayPlan, week } from './plan.js';
import { ENDINGS, LIMITS, reply, spots, verdict } from './endings.js';
import { ImportError, SITES, fetchGames, mergeGames, trimGames } from './import.js';
import { addCard, dayStart, dueCards, grade, isLearned, whenText, worth } from './practice.js';
import { analyzeGame, buildReview, gameFromPgn, isBad, positions } from './review.js';
import { CLASSES, LEVELS, hint, parseUci, pickMove, review, sanEs, standing, threat, uci, winPct } from './coach.js';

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
let info = {};           // número de jugada -> {p, l, c, t} para las estadísticas
let gameId = Date.now(), tries = [];   // tries: errores que reintentaste
let rv = null;           // revisión abierta: {game, data, ply, branch}
let pr = null;           // entrenamiento abierto. kind: 'cards' (tus errores), 'puzzle', 'line' (aperturas) o 'end' (finales)
let planAt = -1;         // paso del plan diario en curso, o -1
let playing = null;      // recorrido automático de la revisión: {target, timer}
let selected = null, marks = [], arrows = [], hintStep = 0;

function load(key) { try { return JSON.parse(localStorage.getItem('coach.' + key)) ?? {}; } catch { return {}; } }
function store(key, v) { try { localStorage.setItem('coach.' + key, JSON.stringify(v)); } catch { /* sin espacio o modo privado */ } }
const saveGame = () => store('game', { moves: ch.history({ verbose: true }).map(uci), me, level: settings.level, v: LEVELS_V, reviews, info, id: gameId, tries });

// ---------- Partida ----------
function newGame() {
  if (!ch.isGameOver() && ch.history().length >= 10) archive('Sin terminar');
  reset();
  gameId = Date.now(); tries = []; info = {};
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
  info[ch.history().length] = { p: phaseOf(fen), l: Math.round(Math.max(0, winPct(a.lines[0].cp) - winPct(r.cpAfter)) * 10) / 10, c: r.cls, t: r.theme };
  if (worth(r.cls, a.lines[0].cp)) saveCards(addCard(loadCards(), { fen, san: r.san, cls: r.cls }, { again: true }));
  setEval(r.cpAfter);
  const c = CLASSES[r.cls];
  say(c.tone, `${r.san}: ${c.label.toLowerCase()}`, r.text, r.detail ?? '', c.icon);
  if (ch.isGameOver()) return nextTurn();

  const stop = settings.pause !== 'never' && (r.cls === 'blunder' || (r.cls === 'mistake' && settings.pause === 'mistake'));
  if (!stop) {
    if (r.cls === 'inaccuracy' && !r.detail) $('coach-more').textContent = r.bestWhy;
    const dev = offBook(fen, u);
    if (dev) $('coach-more').textContent = dev;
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
    const theme = info[len]?.t;
    delete reviews[len]; delete info[len];
    const m = ch.undo();
    undone.push(m);
    if (isBad(cls)) tries.push({ fen: ch.fen(), san: sanEs(m.san), cls, theme });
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
  store('games', { list: trimGames([rec, ...loadGames().filter(g => g.id !== rec.id)]) });
}
function archive(result) {
  const moves = ch.history({ verbose: true }).map(uci), old = loadGames().find(g => g.id === gameId);
  const same = old && old.moves.join() === moves.join();
  const stats = summarize([...Object.values(info), ...tries.map(t => ({ p: phaseOf(t.fen), l: 0, c: t.cls, t: t.theme, x: true }))]);
  saveRecord({ id: gameId, moves, me, tries, result, stats, opening: openingOf(ch.history({ verbose: true })), title: `${result} contra ${LEVELS[settings.level].name}`, evals: same ? old.evals : undefined });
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
  game.opening ??= openingOf(rv.data.moves);
  const off = rv.data.plies.find(p => p.mine && offBook(p.fen, game.moves[p.ply - 1]));
  if (off) off.more = `${off.more} ${offBook(off.fen, game.moves[off.ply - 1])}`.trim();
  if (!isImported(game)) { cardsFromReview(); countGame(); }
  goTo(0);
}

// ---------- Seguir desde la mejor jugada ----------
// Dentro de la revisión: hace la jugada sugerida y se sigue jugando desde ahí contra el
// motor a plena fuerza. No cambia la partida guardada, las estadísticas ni la práctica.
// branch: { ch, base, state: 'ask' | 'check' | 'bot' | 'over', cp, cls, before }
function openBranch(p) {
  reset();
  const back = rv.data.moves[p.ply - 1], sign = p.mine ? 1 : -1;
  // base: jugadas que no se deshacen (la sugerida y, si era tuya, la respuesta).
  const b = rv.branch = { ch: new Chess(p.fen), base: p.mine ? 2 : 1, state: 'bot', cp: sign * p.cpBefore, cls: {}, before: null };
  const now = standing(b.cp), then = standing(p.cp);
  say('info', p.mine ? `¿Y si jugabas ${p.bestSan}?` : `¿Y si el rival jugaba ${p.bestSan}?`,
    now === then ? `${now}, igual que en la partida, pero con una posición mejor ${p.mine ? 'para ti' : 'para el rival'}.`
      : `${now}. En la partida quedó: ${then.toLowerCase()}.`, 'Sigue desde aquí. El rival responde con sus mejores jugadas.', '→');
  render();
  slide([back], { back: true });
  later(calm.matches ? 0 : 420, () => {
    const moved = b.ch.move(parseUci(p.best));
    branchTurn();
    slide([moved]);
  });
}

// `reply`: análisis de la posición actual, si ya se hizo al revisar tu jugada.
async function branchTurn(reply) {
  const b = rv.branch, mine = gen, fen = b.ch.fen();
  if (b.ch.isGameOver()) return branchOver();
  if (b.ch.turn() === rv.game.me) {
    b.state = 'ask';
    b.before = engine.search(fen, ANALYSIS);
    render();
    const a = await b.before;
    if (a && mine === gen && b.state === 'ask' && b.ch.fen() === fen) { b.cp = a.lines[0].cp; render(); }
    return;
  }
  b.state = 'bot';
  render();
  const [a] = await Promise.all([reply ?? engine.search(fen, ANALYSIS), new Promise(ok => setTimeout(ok, 500))]);
  if (!a || mine !== gen) return;
  b.cp = -a.lines[0].cp;
  const moved = b.ch.move(parseUci(a.best));
  branchTurn();
  slide([moved]);
}

async function branchMove(u, dragged) {
  const b = rv.branch, mine = gen, fen = b.ch.fen(), moved = b.ch.move(parseUci(u));
  selected = null; marks = []; arrows = []; hintStep = 0;
  b.state = 'check';
  render();
  slide([moved], { dragged });
  const before = await b.before;
  if (!before || mine !== gen) return;
  const after = new Chess(b.ch.fen()).isGameOver() ? null : await engine.search(b.ch.fen(), ANALYSIS);
  if (mine !== gen) return;
  const r = review({ fen, u, before, after }), c = CLASSES[r.cls];
  b.cls[b.ch.history().length] = r.cls;
  b.cp = r.cpAfter;
  say(c.tone, `${r.san}: ${c.label.toLowerCase()}`, r.text, isBad(r.cls) ? r.detail ?? r.bestWhy : '', c.icon);
  branchTurn(after);
}

function branchOver() {
  const b = rv.branch, mate = b.ch.isCheckmate(), won = mate && b.ch.turn() !== rv.game.me;
  b.state = 'over';
  say(won ? 'great' : 'info', won ? '¡Jaque mate!' : mate ? 'El rival da jaque mate' : 'Tablas',
    won ? 'Hasta aquí te llevaba esta idea.' : 'Puedes deshacer y probar otra jugada.', '', won ? '★' : '♟');
  choices([['Volver a la partida', closeBranch, 'main']]);
  render();
}

// Cuántas jugadas hay que retroceder para que vuelva a ser tu turno; 0 si no se puede.
function branchBack() {
  const b = rv.branch, n = b.ch.turn() === rv.game.me ? 2 : 1;
  return ['ask', 'over'].includes(b.state) && b.ch.history().length - n >= b.base ? n : 0;
}
function branchUndo() {
  const b = rv.branch, undone = [];
  for (let n = branchBack(); n > 0; n--) { delete b.cls[b.ch.history().length]; undone.push(b.ch.undo()); }
  if (!undone.length) return;
  reset();
  say('info', 'Jugada deshecha', 'Prueba otra idea.');
  branchTurn();
  slide(undone, { back: true });
}

async function branchHint(play) {
  const b = rv.branch, mine = gen, fen = b.ch.fen();
  if (b.state !== 'ask') return;
  const step = play ? 0 : hintStep = Math.min(2, hintStep + 1);
  const a = await b.before;
  if (!a || mine !== gen || b.state !== 'ask' || b.ch.fen() !== fen) return;
  if (play) return branchMove(a.best);
  if (step !== hintStep) return;
  const h = hint(fen, a, step);
  marks = h.squares; arrows = h.arrows;
  say('info', 'Pista', h.text, step === 1 ? 'Toca Pista otra vez para ver la jugada.' : '', '?');
  render();
}

function closeBranch() {
  reset();
  rv.branch = null;
  show(rv.ply);
}

function renderBranch() {
  const b = rv.branch;
  $('rival').textContent = 'Otra continuación';
  $('status').textContent = { bot: 'Responde el rival…', check: 'Revisando…', over: 'Fin' }[b.state] ?? standing(b.cp);
  $('btn-bundo').disabled = !branchBack();
  $('btn-bhint').disabled = $('btn-bbest').disabled = b.state !== 'ask';
  $('moves').scrollLeft = 1e6;
  $('evalbar').hidden = true;
}

// Errores de la partida revisada que todavía no están en la práctica.
const isImported = g => g.title === 'Partida importada';
const reviewErrors = () => rv.data.plies.filter(p => p.mine && worth(p.cls, p.cpBefore));
function cardsFromReview() {
  saveCards(reviewErrors().reduce((cards, p) => addCard(cards, p), loadCards()));
}

// ---------- Partidas de otros sitios ----------
// Se analizan de a una en segundo plano, con un motor aparte, mientras usas la app.
const LIGHT = { depth: 12, movetime: 300 }, PER_GAME = 4;
let batch = null;        // { done, total }
const pending = () => loadGames().filter(g => g.src && !g.stats);

async function importGames() {
  const site = $('imp-site').value, user = $('imp-user').value.trim(), max = +$('imp-max').value, msg = t => { $('imp-msg').textContent = t; };
  $('btn-import').disabled = true;
  msg(`Buscando en ${SITES[site]}…`);
  try {
    const found = await fetchGames(site, user, max), fresh = mergeGames(loadGames(), found);
    store('account', { site, user, max });
    store('games', { list: trimGames([...loadGames(), ...fresh]) });
    msg(!found.length ? 'No encontré partidas recientes que sirvan.' : !fresh.length ? 'Ya tenías todas esas partidas.'
      : `${fresh.length} ${fresh.length === 1 ? 'partida nueva' : 'partidas nuevas'}. Puedes cerrar esta ventana: las analizo mientras usas la app.`);
    listGames();
    runBatch();
  } catch (e) {
    msg(e instanceof ImportError ? e.message : 'Algo salió mal al leer las partidas. Prueba de nuevo.');
  }
  $('btn-import').disabled = false;
}

async function runBatch() {
  if (batch || !pending().length) return;
  batch = { done: 0, total: pending().length };
  const worker = new Engine();
  showBatch();
  try {
    await worker.ready;
    for (let g; (g = pending()[0]);) {
      batch.total = batch.done + pending().length;
      showBatch();
      await analyzeGame(worker, g, undefined, LIGHT);
      // Si la borró el límite o ya la revisaste a mano, no la pisa.
      if (pending().some(x => x.id === g.id)) learnFrom(g);
      batch.done++;
    }
  } catch (e) { console.warn('Análisis detenido', e); }
  worker.worker.terminate();
  batch = null;
  showBatch();
  if ($('dlg-games').open) listGames();
  render();
}

// Estadísticas, apertura y los peores errores de una partida importada.
function learnFrom(g) {
  const d = buildReview(g);
  g.stats = summarize(d.items);
  g.opening = openingOf(d.moves);
  saveRecord(g);
  const worst = d.plies.filter(p => p.mine && worth(p.cls, p.cpBefore)).sort((a, b) => b.loss - a.loss).slice(0, PER_GAME);
  saveCards(worst.reduce((cards, p) => addCard(cards, p), loadCards()));
}

function showBatch() {
  $('batch').textContent = batch ? `Analizando partida ${Math.min(batch.done + 1, batch.total)} de ${batch.total}…` : '';
}

// ---------- Práctica ----------
// Suma la partida revisada a tus estadísticas, si no estaba.
function countGame() {
  if (rv.game.stats?.n || !rv.game.id) return;
  rv.game.stats = summarize(rv.data.items);
  saveRecord(rv.game);
}

const loadCards = () => load('cards').list ?? [];
const saveCards = list => store('cards', { list });

function openPractice(limit = 10) {
  const queue = dueCards(loadCards()).slice(0, limit);
  if (!queue.length) return;
  reset();
  rv = null;
  pr = { kind: 'cards', queue, i: -1, right: 0 };
  nextCard();
}

function nextCard() {
  reset();
  pr.i++;
  const card = pr.card = pr.queue[pr.i];
  if (!card) return endPractice();
  Object.assign(pr, { ch: new Chess(card.fen), view: card.fen.split(' ')[1], state: 'ask', clean: true, step: 0 });
  pr.before = engine.search(card.fen, ANALYSIS);
  askCard();
  render();
}

function askCard() {
  const { card } = pr;
  say('info', pr.ch.turn() === 'w' ? 'Juegan blancas' : 'Juegan negras',
    card.puzzle ? `Este puzzle se te resistió${card.san ? ` (probaste ${card.san})` : ''}. Encuentra la mejor jugada.`
      : `En tu partida jugaste ${card.san} (${CLASSES[card.cls].label.toLowerCase()}). Encuentra algo mejor.`, '', '?');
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
  planTick();
  const card = cards.find(c => c.key === pr.card.key);
  say(pr.clean ? 'great' : 'info', title, text, card ? whenText(card) : '', icon);
  render();
}

async function practiceHint(solve) {
  if (pr?.state !== 'ask') return;
  if (pr.kind === 'puzzle') return puzzleHint(solve);
  if (pr.kind === 'line') return lineHint(solve);
  if (pr.kind === 'end') return endHint(solve);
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
  choices([...(left ? [['Seguir practicando', () => openPractice(), 'main']] : []), ['Volver', exitReview, left ? '' : 'main']]);
  render();
}

// ---------- Puzzles ----------
const pools = {};
async function loadPuzzles(name) {
  if (pools[name]) return;
  const r = await fetch(`data/${name}.txt`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  pools[name] = (name === 'counter' ? parseCounter : parsePuzzles)(await r.text());
}
const loadTactics = () => ({ ...newState(), ...load('tactics') });
const later = (ms, fn) => { const mine = gen; setTimeout(() => { if (mine === gen) fn(); }, ms); };

async function openPuzzles(only = null) {
  reset();
  rv = null;
  pr = { kind: 'puzzle', only, ch: new Chess(), view: 'w', state: 'check' };
  pr.pool = only === 'counter' ? 'counter' : 'puzzles';
  say('info', only === 'counter' ? 'Contraataque' : 'Puzzles', 'Cargando…');
  render();
  const mine = gen;
  try { await loadPuzzles(pr.pool); } catch {
    if (mine === gen) say('awful', 'No pude cargar los puzzles', 'Conéctate a internet y vuelve a intentar.', '', '!');
    return;
  }
  if (mine === gen) nextPuzzle();
}

function nextPuzzle() {
  reset();
  const st = loadTactics(), p = pickPuzzle(pools[pr.pool], st, weights(progress(myGames()).themes, st), pr.only);
  if (!p && planAt >= 0) { planTick(true); return planNext(); }
  if (!p) { pr.state = 'check'; say('great', '¡Los hiciste todos!', 'No quedan puzzles nuevos de este tema.', '', '★'); return render(); }
  const ch = new Chess(p.fen);
  Object.assign(pr, { p, ch, view: ch.turn() === 'w' ? 'b' : 'w', i: 0, state: 'check', clean: true, scored: false, seenThreat: false, step: 0, wrong: null, start: null });
  askPuzzle();
  render();
  // La primera jugada es del rival.
  later(500, () => { puzzleStep(); pr.start = pr.ch.fen(); pr.state = 'ask'; askPuzzle(); render(); });
}

function puzzleStep() {
  const m = pr.ch.move(parseUci(pr.p.moves[pr.i++]));
  selected = null; marks = []; arrows = [];
  render();
  slide([m]);
}

function askPuzzle() {
  if (pr.p.kind && pr.i <= 1) {
    return say('info', pr.view === 'w' ? 'Juegan blancas' : 'Juegan negras', 'El rival te amenaza. ¿Contraatacas o te defiendes?',
      pr.seenThreat ? `Amenaza ${threatText(pr.start, pr.p.threat)}.` : 'Pista te muestra la amenaza sin descontar puntos.', '⚔');
  }
  say('info', pr.view === 'w' ? 'Juegan blancas' : 'Juegan negras', pr.i > 1 ? 'Bien. ¿Y ahora?' : 'Encuentra la mejor jugada.',
    pr.only && !pr.p.kind ? `Tema: ${CATS[pr.only][0].toLowerCase()}.` : '', '?');
}

// Cuenta el resultado una sola vez, al primer fallo o ayuda, o al resolverlo.
function scorePuzzle(ok) {
  if (pr.scored) return;
  pr.scored = true;
  const st = loadTactics(), next = score(st, pr.p, ok);
  pr.delta = next.rating - st.rating;
  store('tactics', next);
}

async function puzzleMove(u, dragged) {
  const mine = gen, fen = pr.ch.fen(), moved = pr.ch.move(parseUci(u));
  selected = null; marks = []; arrows = [];
  pr.state = 'check';
  render();
  slide([moved], { dragged });
  if (u === pr.p.moves[pr.i] || pr.ch.isCheckmate()) {
    pr.i++;
    if (pr.i >= pr.p.moves.length || pr.ch.isCheckmate()) return finishPuzzle();
    return later(450, () => { puzzleStep(); pr.state = 'ask'; askPuzzle(); render(); });
  }
  pr.clean = false;
  pr.wrong ??= pr.start === fen ? sanEs(moved.san) : null;
  scorePuzzle(false);
  say('bad', `${sanEs(moved.san)}: no es esa`, 'Mirando por qué…', '', '✗');
  const a = await engine.search(fen, ANALYSIS);
  const ended = pr.ch.isGameOver(), b = a && !ended ? await engine.search(pr.ch.fen(), ANALYSIS) : null;
  if (mine !== gen || !a || (!b && !ended)) return;
  const r = review({ fen, u, before: a, after: b });
  const plain = !isBad(r.cls) || ['missed', 'other'].includes(r.theme);
  arrows = plain ? [] : r.arrows;
  pr.state = 'wrong';
  say('bad', `${r.san}: no es esa`, plain ? 'No pierde de inmediato, pero hay algo más fuerte.' : r.text, '', '✗');
  choices([['Intentar otra vez', () => {
    const back = pr.ch.undo();
    arrows = [];
    pr.state = 'ask';
    askPuzzle();
    render();
    slide([back], { back: true });
  }, 'main']]);
  render();
}

function puzzleHint(solve) {
  if (pr.p.kind && !solve && pr.i === 1 && !pr.seenThreat) {
    pr.seenThreat = true;
    arrows = [{ ...parseUci(pr.p.threat), color: 'red' }];
    askPuzzle();
    return render();
  }
  pr.clean = false;
  scorePuzzle(false);
  pr.step++;
  if (!solve && pr.step === 1) {
    marks = [pr.p.moves[pr.i].slice(0, 2)];
    arrows = [];
    const piece = PIECE[pr.ch.get(marks[0]).type];
    say('info', 'Pista', `Mueve ${piece === 'dama' || piece === 'torre' ? 'la' : 'el'} ${piece} de ${marks[0]}.`, 'Toca Pista otra vez para ver la solución.', '?');
    return render();
  }
  pr.state = 'check';
  const step = () => { puzzleStep(); if (pr.i < pr.p.moves.length) later(650, step); else finishPuzzle(); };
  step();
}

function finishPuzzle() {
  scorePuzzle(pr.clean);
  planTick();
  // Los que no salieron a la primera vuelven en la práctica.
  if (!pr.clean) saveCards(addCard(loadCards(), { fen: pr.start, san: pr.wrong, cls: 'blunder', puzzle: true }));
  const [name, idea] = CATS[pr.p.cat], st = loadTactics();
  const counter = pr.p.kind && `Amenazaba ${threatText(pr.start, pr.p.threat)}. ${ANSWER[pr.p.kind]}`;
  const title = !pr.p.kind ? '¡Resuelto!' : pr.p.kind === 'defend' ? '¡Buena defensa!' : '¡Buen contraataque!';
  pr.state = 'done';
  say(pr.clean ? 'great' : 'info', pr.clean ? title : 'Así era', counter || `${name}. ${idea}`,
    `Tu nivel de puzzles: ${st.rating} (${pr.delta >= 0 ? '+' : '−'}${Math.abs(pr.delta)}).${pr.clean ? '' : ' Volverá en la práctica.'}`, pr.clean ? '★' : '→');
  render();
}

// ---------- Aperturas ----------
const { lines: LINES, book: BOOK } = buildRepertoire();
let names = null;
fetch('data/openings.txt').then(r => (r.ok ? r.text() : '')).then(t => { if (t) { names = parseNames(t); render(); } }).catch(() => { /* sin nombres */ });
const openingOf = moves => (names ? nameOf(names, moves.map(m => m.after)) : null) ?? undefined;
const loadLines = () => load('lines').list ?? [];
const lineCard = key => loadLines().find(c => c.key === key);
const studied = () => new Set(loadLines().map(c => c.key.split('/')[0]));
function offBook(fen, u) {
  const m = deviation(BOOK, studied(), fen, u);
  return m ? `En tu repertorio (${m.opening.name}) aquí va ${sanEs(m.san)}. ${m.note}` : '';
}
const linesOf = id => LINES.filter(l => l.opening.id === id);

function openOpenings() {
  const now = Date.now();
  $('openings').innerHTML = OPENINGS.map(o => {
    const all = linesOf(o.id), known = all.filter(l => lineCard(l.key)).length;
    return `<details data-id="${o.id}"><summary><span>${o.name}</span><small>${known} de ${all.length}</small></summary>
      <p><b>Con ${o.side === 'w' ? 'blancas' : 'negras'}.</b> ${o.idea}</p><p><b>El rival:</b> ${o.rival}</p>
      ${all.map(l => {
        const c = lineCard(l.key);
        const st = !c ? 'Nueva' : isLearned(c) ? 'Aprendida' : c.due <= now ? 'Toca repasar' : whenText(c);
        return `<button type="button" class="line" data-line="${l.key}">${l.name}<small>${st}</small></button>`;
      }).join('')}</details>`;
  }).join('');
  $('dlg-openings').showModal();
}

// Una línea nueva se aprende con flechas y después se repite de memoria.
function openLine(key, recall = !!lineCard(key)) {
  reset();
  rv = null;
  const line = LINES.find(l => l.key === key);
  pr = { kind: 'line', line, recall, ch: new Chess(), view: line.opening.side, i: 0, state: 'check', clean: true, step: 0, note: '' };
  say('info', line.name, recall ? 'De memoria: juega tus jugadas.' : 'Sigue las flechas y lee la idea de cada jugada.');
  render();
  later(line.opening.side === 'w' ? 300 : 900, lineTurn);
}

function lineTurn() {
  const m = pr.line.moves[pr.i];
  if (!m) return finishLine();
  if (!m.mine) {
    const moved = pr.ch.move(parseUci(m.uci));
    pr.i++;
    pr.note = m.note ? `${sanEs(m.san)}: ${m.note}` : `El rival juega ${sanEs(m.san)}.`;
    arrows = []; marks = [];
    render();
    slide([moved]);
    if (!pr.line.moves[pr.i]) { say('info', pr.line.name, pr.note); return later(1400, finishLine); }
    return lineTurn();
  }
  pr.state = 'ask'; pr.step = 0;
  const no = +m.fen.split(' ')[5];
  if (pr.recall) say('info', `Jugada ${no}: te toca`, pr.note || '¿Cómo empieza esta línea?', '', '?');
  else {
    arrows = [{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), color: 'green' }];
    say('great', `${no}. ${sanEs(m.san)}`, m.note, pr.note, '♟');
  }
  render();
}

function lineMove(u, dragged) {
  const m = pr.line.moves[pr.i], moved = pr.ch.move(parseUci(u));
  selected = null; marks = []; arrows = [];
  pr.state = 'check';
  render();
  slide([moved], { dragged });
  if (u === m.uci) {
    pr.i++;
    if (pr.recall) say('great', `¡Bien! ${sanEs(m.san)}`, m.note, '', '✓');
    return later(pr.recall ? 900 : 500, lineTurn);
  }
  pr.clean = false;
  say('warn', `${sanEs(moved.san)} no es la de esta línea`, pr.recall ? 'Piensa en la idea de la apertura.' : 'Sigue la flecha.', pr.recall ? pr.line.opening.idea : '', '!');
  later(900, () => {
    const back = pr.ch.undo();
    pr.state = 'ask';
    if (!pr.recall || pr.step) arrows = [{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), color: 'green' }];
    pr.step++;
    render();
    slide([back], { back: true });
  });
}

function lineHint(solve) {
  const m = pr.line.moves[pr.i];
  pr.clean = false;
  if (solve || pr.step) {
    arrows = [{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), color: 'green' }];
    say('info', `Va ${sanEs(m.san)}`, m.note, 'Juégala para seguir.', '→');
  } else {
    marks = [m.uci.slice(0, 2)];
    say('info', 'Pista', `Se mueve la pieza de ${marks[0]}.`, pr.line.opening.idea, '?');
  }
  pr.step++;
  render();
}

function finishLine() {
  const { line, recall, clean } = pr;
  pr.state = 'end';
  arrows = []; marks = [];
  if (!recall) {
    say('great', 'Ahora sin flechas', 'Repite la línea de memoria para fijarla.', '', '★');
    choices([['Repetir de memoria', () => openLine(line.key, true), 'main'], ['Más tarde', () => { exitReview(); openOpenings(); }]]);
    return render();
  }
  const list = loadLines(), key = line.key;
  const cards = grade(list.some(c => c.key === key) ? list : [...list, { key, box: 0, due: 0, seen: 0, ok: 0 }], key, clean);
  store('lines', { list: cards });
  const next = linesOf(line.opening.id).find(l => l.key !== key && (!lineCard(l.key) || (!isLearned(lineCard(l.key)) && lineCard(l.key).due <= Date.now())));
  say(clean ? 'great' : 'info', clean ? '¡Línea completa!' : 'Línea terminada', clean ? 'La jugaste entera sin ayuda.' : 'Necesitaste algo de ayuda: la repasamos pronto.',
    whenText(cards.find(c => c.key === key)), clean ? '★' : '→');
  planTick();
  if (planAt >= 0) { planChoices(() => openLine(key, true)); return render(); }
  choices([
    ...(line.moves.at(-1).san.includes('#') ? [] : [['Jugar desde aquí', () => playLine(line), 'main']]),
    ...(next ? [['Otra línea', () => openLine(next.key)]] : []),
    ['Volver', () => { exitReview(); openOpenings(); }],
  ]);
  render();
}

// Partida contra el rival elegido, empezando donde termina la línea.
function playLine(line) {
  if (!ch.isGameOver() && ch.history().length >= 10) archive('Sin terminar');
  reset();
  pr = null;
  gameId = Date.now(); tries = []; info = {}; reviews = {};
  ch = new Chess();
  for (const m of line.moves) ch.move(parseUci(m.uci));
  me = line.opening.side;
  setEval(0);
  say('info', line.name, `Sigue tú contra ${LEVELS[settings.level].name}.`, line.opening.idea);
  nextTurn();
}

// ---------- Finales ----------
const loadEnds = () => load('endings').list ?? [];

function openEndings() {
  const cards = loadEnds(), now = Date.now();
  $('endings').innerHTML = ENDINGS.map(e => {
    const all = spots.filter(s => s.ending === e), card = s => cards.find(c => c.key === s.key);
    return `<details><summary><span>${e.name}</span><small>${all.filter(s => card(s)?.box).length} de ${all.length}</small></summary>
      <p><b>${e.goal === 'win' ? 'Objetivo: ganar.' : 'Objetivo: salvar las tablas.'}</b> ${e.idea}</p><p><b>Consejo:</b> ${e.tip}</p>
      ${all.map(s => {
        const c = card(s);
        return `<button type="button" class="line" data-spot="${s.key}">Posición ${s.n}<small>${!c ? 'Nueva' : isLearned(c) ? 'Aprendida' : c.due <= now ? 'Toca repasar' : whenText(c)}</small></button>`;
      }).join('')}</details>`;
  }).join('');
  $('dlg-endings').showModal();
}

function openSpot(key) {
  reset();
  rv = null;
  const spot = spots.find(s => s.key === key), c = new Chess(spot.fen);
  pr = { kind: 'end', spot, ch: c, view: c.turn(), state: 'ask', clean: true, moves: 0, step: 0 };
  choices();
  say('info', spot.ending.goal === 'win' ? 'Gana esta posición' : 'Salva las tablas', spot.ending.idea, 'Juegas contra el motor. Te aviso si se escapa el resultado.', '♔');
  render();
}

async function endMove(u, dragged) {
  const mine = gen, e = pr.spot.ending, moved = pr.ch.move(parseUci(u)), san = sanEs(moved.san);
  selected = null; marks = []; arrows = [];
  pr.state = 'check'; pr.moves++; pr.step = 0;
  render();
  slide([moved], { dragged });
  const a = pr.ch.isGameOver() ? null : await engine.search(pr.ch.fen(), LIMITS);
  if (mine !== gen || (!a && !pr.ch.isGameOver())) return;
  const v = verdict(e, pr.ch, a, pr.moves);
  if (v === 'done') return finishSpot();
  if (v !== 'ok') return endSlip(v, san, 1);
  later(250, () => {
    const back = pr.ch.move(parseUci(reply(e, pr.ch, a)));
    render();
    slide([back]);
    if (pr.ch.isGameOver()) return e.goal === 'draw' && !pr.ch.isCheckmate() ? finishSpot() : endSlip('draw', san, 2);
    pr.state = 'ask';
    say('great', `${san}: bien`, a.lines[0].mate < 0 ? `Mate en ${-a.lines[0].mate} si sigues con precisión.`
      : e.goal === 'win' ? 'Sigues ganando.' : 'Las tablas siguen a salvo.', `Responde ${sanEs(back.san)}.`, '✓');
    render();
  });
}

// Se escapó el resultado: explica y deja volver atrás. plies: cuántas jugadas hay que deshacer.
function endSlip(why, san, plies) {
  const e = pr.spot.ending;
  pr.clean = false;
  pr.state = 'wrong';
  const text = { stalemate: 'El rey rival no está en jaque y no puede mover: ahogado, tablas.', draw: 'La partida termina en tablas.',
    slip: 'Con la mejor defensa, el rival ya empata.', lost: 'Ahora el rival gana.' }[why];
  say('bad', `${san}: se escapa`, text, e.tip, '✗');
  choices([['Intentar otra vez', () => {
    const undone = Array.from({ length: plies }, () => pr.ch.undo());
    pr.moves--;
    pr.state = 'ask';
    say('info', 'Otra vez', e.idea, '', '♔');
    choices();
    render();
    slide(undone, { back: true });
  }, 'main']]);
  render();
}

async function endHint(solve) {
  const mine = gen, e = pr.spot.ending, len = pr.ch.history().length;
  // El primer toque recuerda el método; no cuenta como ayuda.
  if (!solve && !pr.step++) return say('info', 'Recuerda el método', e.idea, `${e.tip} Toca Pista otra vez para ver la jugada.`, '?');
  pr.clean = false;
  const a = await engine.search(pr.ch.fen(), LIMITS);
  if (mine !== gen || !a || pr.ch.history().length !== len || pr.state !== 'ask') return;
  const m = pr.ch.move(parseUci(a.best));
  pr.ch.undo();
  arrows = [{ from: m.from, to: m.to, color: 'green' }];
  say('info', `Va ${sanEs(m.san)}`, e.tip, 'Juégala para seguir.', '→');
  render();
}

function finishSpot() {
  const { spot, clean, moves } = pr, e = spot.ending, list = loadEnds();
  pr.state = 'end';
  arrows = []; marks = [];
  const cards = grade(list.some(c => c.key === spot.key) ? list : [...list, { key: spot.key, box: 0, due: 0, seen: 0, ok: 0 }], spot.key, clean);
  store('endings', { list: cards });
  const done = e.goal === 'draw' ? 'Salvaste las tablas.' : e.end === 'queen' && !pr.ch.isCheckmate() ? 'Coronaste, y con eso la partida está ganada.'
    : `Diste mate en ${moves} ${moves === 1 ? 'jugada' : 'jugadas'}.${spot.par && moves > spot.par ? ` Con juego perfecto son ${spot.par}.` : ''}`;
  say(clean ? 'great' : 'info', clean ? '¡Final dominado!' : 'Lo lograste', `${done}${clean ? '' : ' Necesitaste ayuda: lo repasamos pronto.'}`,
    whenText(cards.find(c => c.key === spot.key)), clean ? '★' : '→');
  planTick();
  if (planAt >= 0) { planChoices(() => openSpot(spot.key)); return render(); }
  const next = spots[spots.indexOf(spot) + 1];
  choices([...(next ? [[next.ending === e ? 'Siguiente posición' : 'Siguiente final', () => openSpot(next.key), 'main']] : []),
    ['Repetir', () => openSpot(spot.key)], ['Volver', () => { exitReview(); openEndings(); }]]);
  render();
}

// ---------- Plan diario ----------
function getPlan() {
  const g = progress(myGames());
  return todayPlan(load('plan'), { cards: loadCards(), lineCards: loadLines(), endCards: loadEnds(),
    lines: LINES.map(l => ({ key: l.key, group: l.opening.id })), spots: spots.map(s => s.key), phases: g.phases, games: g.games });
}

function stepText(s) {
  const line = s.kind === 'line' && LINES.find(l => l.key === s.key), spot = s.kind === 'end' && spots.find(x => x.key === s.key);
  return {
    cards: () => ['Tus errores', 'Los que toca repasar hoy'],
    puzzles: () => ['Puzzles', 'Más de lo que te cuesta'],
    counter: () => ['Contraataque', '¿Atacar o defender?'],
    line: () => [line.opening.name, `${line.name}. ${s.fresh ? 'Línea nueva' : 'Repaso'}`],
    end: () => [spot.ending.name, `Posición ${spot.n}. ${s.fresh ? 'Nueva' : 'Repaso'}`],
  }[s.kind]();
}

function openPlan() {
  const plan = getPlan(), { steps } = plan, over = steps.every(isDone), begun = steps.some(s => s.done);
  const total = steps.reduce((t, s) => t + s.done, 0), ok = steps.reduce((t, s) => t + s.ok, 0);
  $('plan-title').textContent = over ? '¡Plan de hoy completo!' : 'Entrenar hoy';
  $('plan-info').textContent = over ? `Hiciste ${total} ejercicios, ${ok} de ellos sin ayuda. Mañana te espera uno nuevo.`
    : begun ? `Sigues donde quedaste. Te quedan unos ${minutes(steps)} minutos.` : `Unos ${minutes(steps)} minutos. Puedes cortar cuando quieras y seguir más tarde.`;
  $('plan-steps').innerHTML = steps.map((s, i) => {
    const [name, note] = stepText(s);
    return `<li class="${isDone(s) ? 'done' : ''}"><i>${isDone(s) ? '✓' : i + 1}</i><span>${name}<small>${note}</small></span><small>${s.n > 1 ? `${s.done} de ${s.n}` : isDone(s) ? 'Listo' : ''}</small></li>`;
  }).join('');
  $('week').innerHTML = week(load('days').list ?? []).map(d =>
    `<span class="${d.trained ? 'on' : ''}${d.today ? ' today' : ''}" aria-label="${d.trained ? 'Entrenaste' : 'Sin entrenar'}">${d.label}</span>`).join('');
  $('btn-plan-go').textContent = over ? 'Más puzzles' : begun ? 'Seguir' : 'Empezar';
  $('dlg-plan').showModal();
}

// Abre el siguiente paso pendiente, o el resumen si ya no queda ninguno.
function planNext() {
  const plan = getPlan();
  planAt = plan.steps.findIndex(s => !isDone(s));
  if (planAt < 0) { exitReview(); return openPlan(); }
  store('plan', plan);
  const s = plan.steps[planAt], left = s.n - s.done;
  if (s.kind === 'cards') {
    // Puede que ya los hayas repasado por tu cuenta.
    if (!dueCards(loadCards()).length) { s.done = s.n; store('plan', plan); return planNext(); }
    return openPractice(left);
  }
  if (s.kind === 'line') return openLine(s.key);
  if (s.kind === 'end') return openSpot(s.key);
  openPuzzles(s.kind === 'counter' ? 'counter' : null);
}

// Anota un ejercicio terminado del paso en curso. skip: no quedan más de ese tipo.
function planTick(skip = false) {
  if (planAt < 0) return;
  const plan = load('plan'), s = plan.steps[planAt];
  if (!isDone(s)) {
    s.done = skip ? s.n : s.done + 1;
    if (!skip && pr.clean) s.ok++;
  }
  store('plan', plan);
  const days = load('days').list ?? [], today = dayStart(Date.now());
  if (!days.includes(today)) store('days', { list: [...days, today].slice(-60) });
}

const planChoices = again => choices([['Seguir con el plan', planNext, 'main'], ['Repetir', again], ['Salir', exitReview]]);

function planLabel() {
  if (planAt < 0) return;
  const { steps } = load('plan'), s = steps[planAt];
  $('rival').textContent = `Plan, paso ${planAt + 1} de ${steps.length}`;
  const count = s.n > 1 ? `: ${Math.min(s.n, s.done + (pr.state === 'done' ? 0 : 1))} de ${s.n}` : '';
  $('status').textContent = stepText(s)[0] + count;
}

// ---------- Entrenar y progreso ----------
// Las partidas importadas cuentan solo si las sumaste a tu práctica.
const myGames = () => loadGames().filter(g => g.stats);

function openTrain() {
  const cards = loadCards(), due = dueCards(cards).length, learned = cards.filter(isLearned).length;
  $('btn-practice2').disabled = !due;
  $('btn-practice2').textContent = due ? `Practicar mis errores (${due})` : 'Practicar mis errores';
  $('practice-info').textContent = !cards.length ? 'Tus errores se guardan aquí solos mientras juegas.'
    : `${due ? '' : 'Nada pendiente por hoy. '}En repaso: ${cards.length - learned}. Aprendidos: ${learned}.`;
  const st = loadTactics(), top = progress(myGames()).themes.find(([t]) => REMEDY[t]);
  $('puzzle-info').textContent = (st.n ? `Tu nivel: ${st.rating}. Resueltos: ${st.ok} de ${st.n}. ` : '')
    + (top ? `Más sobre: ${CAUSES[top[0]].toLowerCase()}.` : 'Se adaptan a tus errores a medida que juegas.');
  $('puzzle-cat').value = '';
  const dueLines = dueCards(loadLines()).length;
  $('btn-openings').textContent = dueLines ? `Aperturas (${dueLines} por repasar)` : 'Aperturas';
  $('openings-info').textContent = `Líneas empezadas: ${loadLines().length} de ${LINES.length}.`;
  const plan = getPlan(), left = plan.steps.filter(s => !isDone(s));
  $('today-info').textContent = !left.length ? 'Completaste el plan de hoy.' : plan.steps.some(s => s.done) ? `Te quedan unos ${minutes(plan.steps)} minutos.` : `Una sesión armada para ti, de unos ${minutes(plan.steps)} minutos.`;
  const dueEnds = dueCards(loadEnds()).length;
  $('btn-endings').textContent = dueEnds ? `Finales (${dueEnds} por repasar)` : 'Finales';
  $('endings-info').textContent = `Posiciones empezadas: ${loadEnds().length} de ${spots.length}.`;
  const [n, good] = st.cats.counter ?? [0, 0];
  $('counter-info').textContent = n ? `Resueltas: ${good} de ${n}.` : 'El rival te amenaza: ¿contraatacas o te defiendes?';
  $('dlg-train').showModal();
}

const DAY = { day: 'numeric', month: 'short' };
function openProgress() {
  const g = progress(myGames().map(x => ({ ...x, opening: x.opening ?? openingOf(positions(x).moves) }))), st = loadTactics(), cards = loadCards(), learned = cards.filter(isLearned).length;
  const num = n => n.toLocaleString('es', { maximumFractionDigits: 1 });
  const tile = (label, value, note) => `<div><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
  const bar = (label, value, pct, extra = '') => `<div class="bar"><span>${label}</span><span>${value}</span><i style="width:${pct}%"></i>${extra}</div>`;
  const parts = [];
  if (g.games) {
    parts.push(`<div class="tiles">
      ${tile('Precisión', g.acc + '%', g.accBefore === null ? `últimas ${Math.min(5, g.games)} partidas` : `antes ${g.accBefore}%`)}
      ${tile('Errores por partida', num(g.errors), g.errorsBefore === null ? 'incluye los que reintentaste' : `antes ${num(g.errorsBefore)}`)}</div>`);
    if (g.games > 1) parts.push(`<div><h3>Precisión por partida</h3>${lineChart(g.series)}</div>`);
    parts.push(`<div><h3>Precisión por fase</h3><div class="bars">${Object.entries(PHASES).filter(([k]) => g.phases[k] !== undefined)
      .map(([k, name]) => bar(name, g.phases[k] + '%', g.phases[k])).join('')}</div></div>`);
    if (g.openings.length) parts.push(`<div><h3>Precisión en tus aperturas</h3><div class="bars">${g.openings.slice(0, 5).map(o =>
      bar(o.name, `${o.acc}% en ${o.games} ${o.games === 1 ? 'partida' : 'partidas'}`, o.acc)).join('')}</div></div>`);
    if (g.themes.length) parts.push(`<div><h3>Qué te cuesta más</h3><div class="bars">${g.themes.slice(0, 5).map(([t, n]) =>
      bar(CAUSES[t], n, n / g.themes[0][1] * 100, REMEDY[t] ? `<button type="button" data-cat="${REMEDY[t][0]}">Entrenar: ${CATS[REMEDY[t][0]][0].toLowerCase()}</button>` : '')).join('')}</div></div>`);
  } else parts.push('<p>Termina una partida de al menos 5 jugadas y aquí verás tu precisión y qué errores repites.</p>');
  const cats = Object.entries(st.cats).filter(([c, [n]]) => CATS[c] && n >= 3).sort((a, b) => a[1][1] / a[1][0] - b[1][1] / b[1][0]);
  parts.push(`<div><h3>Entrenamiento</h3><div class="tiles">
    ${tile('Nivel de puzzles', st.n ? st.rating : '–', st.n ? `${st.ok} de ${st.n} a la primera` : 'todavía sin puzzles')}
    ${tile('Errores aprendidos', learned, `${cards.length - learned} en repaso`)}</div></div>`);
  if (cats.length) parts.push(`<div><h3>Aciertos por tema</h3><div class="bars">${cats.map(([c, [n, ok]]) =>
    bar(CATS[c][0], `${ok} de ${n}`, ok / n * 100)).join('')}</div></div>`);
  $('progress').innerHTML = parts.join('');
  $('dlg-progress').showModal();
  bindLine(g.series);
}

// Una sola serie: línea con etiqueta al final; al tocar muestra cada partida.
function lineChart(s) {
  const lo = Math.max(0, Math.floor((Math.min(...s.map(p => p.acc)) - 5) / 10) * 10), W = 300, H = 120;
  const x = i => 26 + i / (s.length - 1) * (W - 62), y = v => 8 + (100 - v) / (100 - lo) * (H - 18);
  const grid = [lo, (lo + 100) / 2, 100].map(v => `<line x1="26" x2="${W - 36}" y1="${y(v)}" y2="${y(v)}" stroke="#454b57"/><text x="20" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  const last = s.at(-1);
  return `<div id="line"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Precisión de tus últimas ${s.length} partidas" font-size="11" fill="#a9b0bb">
    ${grid.join('')}<polyline points="${s.map((p, i) => `${x(i)},${y(p.acc)}`).join(' ')}" fill="none" stroke="#7fb069" stroke-width="2" stroke-linejoin="round"/>
    <circle class="dot" cx="${x(s.length - 1)}" cy="${y(last.acc)}" r="4.5" fill="#7fb069" stroke="#2e323a" stroke-width="2"/>
    <text x="${W - 28}" y="${y(last.acc) + 4}" fill="#eceef1" font-weight="600">${last.acc}%</text></svg><output></output></div>
    <details><summary>Ver como tabla</summary><table><tr><th>Partida</th><th>Precisión</th><th>Errores</th></tr>${s.slice().reverse().map(p =>
      `<tr><td>${new Date(p.id).toLocaleDateString('es', DAY)}</td><td>${p.acc}%</td><td>${p.errors}</td></tr>`).join('')}</table></details>`;
}
function bindLine(s) {
  const box = $('line');
  if (!box) return;
  const out = box.querySelector('output'), dot = box.querySelector('.dot'), pts = box.querySelector('polyline').points;
  const pick = e => {
    const b = box.querySelector('svg').getBoundingClientRect(), vx = (e.clientX - b.left) / b.width * 300;
    const i = Math.max(0, Math.min(s.length - 1, Math.round((vx - 26) / 238 * (s.length - 1)))), p = s[i];
    dot.setAttribute('cx', pts[i].x); dot.setAttribute('cy', pts[i].y);
    out.textContent = `${new Date(p.id).toLocaleDateString('es', DAY)}: ${p.acc}%, ${p.errors} ${p.errors === 1 ? 'error' : 'errores'}. ${p.title}`;
  };
  out.textContent = 'Toca el gráfico para ver cada partida.';
  box.addEventListener('pointermove', pick);
  box.addEventListener('pointerdown', pick);
}

function renderPractice() {
  if (pr.kind === 'line') {
    $('rival').textContent = pr.recall ? 'De memoria' : 'Aprender';
    $('status').textContent = pr.line.name;
    $('btn-phint').disabled = pr.state !== 'ask' || !pr.recall;
    $('btn-psolve').disabled = pr.state !== 'ask' || !pr.recall;
    $('btn-pnext').hidden = true;
    $('nav-practice').hidden = !pr.recall || pr.state === 'end';
    $('evalbar').hidden = true;
    return;
  }
  $('btn-pnext').hidden = false;
  if (pr.kind === 'end') {
    $('rival').textContent = pr.spot.ending.goal === 'win' ? 'Final: gana' : 'Final: salva las tablas';
    $('status').textContent = pr.spot.ending.name;
    $('btn-phint').disabled = $('btn-psolve').disabled = pr.state !== 'ask';
    $('btn-pnext').hidden = true;
    $('nav-practice').hidden = pr.state === 'end';
    $('evalbar').hidden = true;
    return;
  }
  if (pr.kind === 'puzzle') {
    $('rival').textContent = pr.only === 'counter' ? 'Contraataque' : 'Puzzles';
    $('status').textContent = pr.only === 'counter' ? '¿Atacar o defender?' : pr.only ? CATS[pr.only][0] : 'A tu medida';
    $('btn-phint').disabled = $('btn-psolve').disabled = pr.state !== 'ask';
    $('btn-pnext').disabled = pr.state !== 'done';
    $('evalbar').hidden = true;
    return;
  }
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
  planAt = -1;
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
    if (!playing && isBad(p.cls)) choices([[`Seguir con ${p.bestSan}`, () => openBranch(p)]]);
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
    b.onclick = () => { cardsFromReview(); countGame(); b.textContent = 'Agregado a tu práctica'; b.disabled = true; };
    $('summary').append(b);
  }
}

function listGames() {
  const list = loadGames();
  $('games').replaceChildren(...list.map(g => {
    const b = document.createElement('button'), s = document.createElement('small');
    b.type = 'button';
    s.textContent = `${new Date(g.id).toLocaleDateString('es', { day: 'numeric', month: 'short' })}, ${Math.ceil(g.moves.length / 2)} jugadas${g.src ? `, ${SITES[g.src.startsWith('cc') ? 'chesscom' : 'lichess']}` : ''}${g.stats?.acc != null ? `, precisión ${g.stats.acc}%` : g.src ? ', por analizar' : ''}`;
    b.append(g.title, s);
    b.onclick = () => { $('dlg-games').close(); openReview(g); };
    return b;
  }));
  if (!list.length) $('games').textContent = 'Aquí aparecerán tus partidas cuando termines una.';
}

function openGames() {
  listGames();
  showBatch();
  const a = load('account');
  if (a.user) { $('imp-site').value = a.site; $('imp-user').value = a.user; $('imp-max').value = a.max; }
  $('imp-msg').textContent = '';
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
const viewColor = () => (pr ? pr.view : rv?.game.me ?? me);
const live = () => (pr ? pr.ch : rv?.branch ? rv.branch.ch : ch);
const canMove = () => (pr ? pr.state === 'ask' : rv ? rv.branch?.state === 'ask' : phase === 'player');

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
  for (const id of ['btn-train', 'btn-games', 'btn-settings', 'nav-play']) $(id).hidden = !!(rv || pr);
  const br = rv?.branch;
  $('btn-exit').hidden = !(rv || pr);
  $('btn-exit').textContent = br ? 'Volver' : 'Salir';
  $('nav-branch').hidden = !br;
  $('nav-practice').hidden = !pr;
  $('practice-bar').hidden = true;
  $('nav-review').hidden = !rv || !!br;
  if (!rv || br) { $('graph').hidden = true; $('summary').hidden = true; }
  const d = br ? null : rv?.data;
  const pos = pr ? pr.ch : br ? br.ch : rv ? new Chess(d?.fens[rv.ply] ?? rv.game.start) : ch;
  const hist = pr ? pr.ch.history({ verbose: true }) : br ? br.ch.history({ verbose: true }) : rv ? d?.moves ?? [] : ch.history({ verbose: true });
  const last = rv && !br ? hist[rv.ply - 1] : hist.at(-1);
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
    const cls = d ? d.plies[i].cls : (br ? br.cls : reviews)[i + 1], c = CLASSES[cls];
    const flag = c && (isBad(cls) || c.icon === '!') ? `<sup class="${c.tone}">${c.icon}</sup>` : '';
    const body = sanEs(m.san) + flag, no = d ? d.plies[i].no : br ? m.before.split(' ')[5] : i / 2 + 1;
    rows.push((m.color === 'w' ? `<span>${no}.</span>` : i ? '' : `<span>${no}…</span>`)
      + (d ? `<button data-ply="${i + 1}" class="${i + 1 === rv.ply ? 'on' : ''}">${body}</button>` : `<b>${body}</b>`));
  });
  $('moves').innerHTML = rows.join('');
  const shown = br ? [...rv.data.moves.slice(0, rv.ply - 1), ...hist] : rv ? hist.slice(0, rv.ply || undefined) : hist;
  $('opening').textContent = pr ? '' : openingOf(shown) ?? '';
  if (pr) { renderPractice(); return planLabel(); }
  if (br) return renderBranch();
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
  $('btn-games').disabled = $('btn-train').disabled = !['player', 'over'].includes(phase);
  // Ofrece practicar solo entre partidas, para no distraer mientras juegas.
  const free = (phase === 'player' && hist.length < 2) || phase === 'over', due = free ? dueCards(loadCards()).length : 0;
  $('practice-bar').hidden = !free;
  $('btn-practice').textContent = free && !getPlan().steps.every(isDone) ? 'Entrenar hoy' : due ? `Practicar mis errores (${due})` : 'Resolver puzzles';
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
  (pr ? { puzzle: puzzleMove, line: lineMove, end: endMove, cards: practiceMove }[pr.kind] : rv ? branchMove : playerMove)(u, dragged);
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
$('btn-import').onclick = importGames;
$('imp-user').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); importGames(); } });
$('btn-exit').onclick = () => (rv?.branch ? closeBranch : exitReview)();
$('btn-bundo').onclick = branchUndo;
$('btn-bhint').onclick = () => branchHint(false);
$('btn-bbest').onclick = () => branchHint(true);
$('btn-practice').onclick = () => (!getPlan().steps.every(isDone) ? openPlan() : dueCards(loadCards()).length ? openPractice() : openPuzzles());
$('btn-practice2').onclick = () => { $('dlg-train').close(); openPractice(); };
$('btn-train').onclick = openTrain;
$('btn-puzzles').onclick = () => { $('dlg-train').close(); openPuzzles(); };
$('puzzle-cat').innerHTML = '<option value="">Elegir…</option>' + Object.entries(CATS).filter(([k]) => k !== 'counter').map(([k, [name]]) => `<option value="${k}">${name}</option>`).join('');
$('puzzle-cat').onchange = e => { if (e.target.value) { $('dlg-train').close(); openPuzzles(e.target.value); } };
$('btn-counter').onclick = () => { $('dlg-train').close(); openPuzzles('counter'); };
$('btn-today').onclick = () => { $('dlg-train').close(); openPlan(); };
$('btn-plan-go').onclick = () => {
  $('dlg-plan').close();
  if (getPlan().steps.every(isDone)) openPuzzles(); else planNext();
};
$('btn-endings').onclick = () => { $('dlg-train').close(); openEndings(); };
$('endings').addEventListener('click', e => {
  const key = e.target.closest('[data-spot]')?.dataset.spot;
  if (key) { $('dlg-endings').close(); openSpot(key); }
});
$('btn-openings').onclick = () => { $('dlg-train').close(); openOpenings(); };
$('openings').addEventListener('click', e => {
  const key = e.target.closest('[data-line]')?.dataset.line;
  if (key) { $('dlg-openings').close(); openLine(key); }
});
$('btn-progress').onclick = () => { $('dlg-train').close(); openProgress(); };
$('progress').addEventListener('click', e => {
  const cat = e.target.closest('[data-cat]')?.dataset.cat;
  if (cat) { $('dlg-progress').close(); openPuzzles(cat); }
});
$('btn-phint').onclick = () => practiceHint(false);
$('btn-psolve').onclick = () => practiceHint(true);
$('btn-pnext').onclick = () => (planAt >= 0 && isDone(load('plan').steps[planAt]) ? planNext : pr.kind === 'puzzle' ? nextPuzzle : nextCard)();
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
  if (!rv?.data || rv.branch || document.querySelector('dialog[open]')) return;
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
    me = g.me; reviews = g.reviews ?? {}; settings.level = g.level; gameId = g.id ?? gameId; tries = g.tries ?? []; info = g.info ?? {};
  } catch { return newGame(); }
  say('info', 'Seguimos', 'Retomamos la partida donde la dejaste.');
  nextTurn();
  runBatch();
}).catch(e => say('awful', 'No pude cargar el motor', 'Cierra la app y vuelve a abrirla con conexión a internet.', e.message, '!'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
