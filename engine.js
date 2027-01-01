// Envoltorio de Stockfish (corre en un Worker). Las búsquedas van en cola, de a una.
const WORKER = 'vendor/stockfish-19-lite-single.js';

export class Engine {
  constructor() {
    this.queue = [];
    this.current = null;
    this.multipv = 1;
    this.worker = new Worker(WORKER);
    this.ready = new Promise((ok, fail) => {
      this.onReady = ok;
      this.worker.onerror = e => fail(new Error(e.message || 'No se pudo cargar el motor'));
    });
    this.worker.onmessage = e => this.onLine(String(e.data));
    this.send('uci');
    this.send('setoption name Hash value 16');
    this.send('isready');
  }

  send(cmd) { this.worker.postMessage(cmd); }

  // Devuelve {best, lines:[{cp, mate, pv, depth}]} desde el punto de vista de quien mueve,
  // o null si la búsqueda fue cancelada.
  search(fen, { multipv = 1, depth = 14, movetime = 800 } = {}) {
    return new Promise(resolve => {
      this.queue.push({ fen, multipv, depth, movetime, resolve, lines: [], cancelled: false });
      this.next();
    });
  }

  cancel() {
    for (const job of this.queue) job.resolve(null);
    this.queue = [];
    if (this.current && !this.current.cancelled) {
      this.current.cancelled = true;
      this.send('stop');
    }
  }

  async next() {
    await this.ready;
    if (this.current || !this.queue.length) return;
    const job = this.current = this.queue.shift();
    if (job.multipv !== this.multipv) {
      this.multipv = job.multipv;
      this.send(`setoption name MultiPV value ${job.multipv}`);
    }
    this.send(`position fen ${job.fen}`);
    this.send(`go depth ${job.depth} movetime ${job.movetime}`);
  }

  onLine(line) {
    if (line === 'readyok') return this.onReady();
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ') && line.includes(' pv ')) {
      if (/ (upper|lower)bound /.test(line)) return;
      const score = line.match(/ score (cp|mate) (-?\d+)/);
      if (!score) return;
      const n = +(line.match(/ multipv (\d+)/)?.[1] ?? 1);
      const value = +score[2];
      job.lines[n - 1] = {
        cp: score[1] === 'cp' ? value : (value > 0 ? 10000 - value : -10000 - value),
        mate: score[1] === 'mate' ? value : null,
        depth: +line.match(/ depth (\d+)/)[1],
        pv: line.split(' pv ')[1].trim().split(/\s+/),
      };
    } else if (line.startsWith('bestmove')) {
      this.current = null;
      job.resolve(job.cancelled ? null : { best: line.split(' ')[1], lines: job.lines.filter(Boolean) });
      this.next();
    }
  }
}
