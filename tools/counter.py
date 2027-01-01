"""Busca en la base de Lichess (CC0) posiciones donde el rival amenaza algo y hay que decidir: contraatacar o defender.

Uso (Python 3.14+, paquete `chess`): python tools/counter.py SALIDA [MB a leer] [attack|defend]
Salida, por línea: id|fen sin contadores|jugadas uci|rating|tipo|amenaza uci
Tipos: check, capture, threat (contraataques) y defend. Después se filtran con Stockfish (tools/counter.html).
Las defensas salen de `defend` y, para niveles bajos (menos de 1400), también de una versión sin exigir la marca de Lichess.
"""
import csv, io, random, sys, urllib.request
from collections import Counter, defaultdict
from compression import zstd
import chess
from puzzles_io import Limited, URL

VAL = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 100}

def see(b, sq):
    """Lo que gana quien mueve capturando en sq, con cambios hasta el final."""
    best = None
    for m in b.generate_pseudo_legal_captures(to_mask=chess.BB_SQUARES[sq]):
        if b.is_en_passant(m) or not b.is_legal(m): continue
        v = VAL[b.piece_type_at(m.from_square)]
        if best is None or v < best[0]: best = (v, m)
    if not best: return 0, None
    gain = VAL[b.piece_type_at(sq)]
    b.push(best[1]); rest, _ = see(b, sq); b.pop()
    return max(0, gain - rest), best[1]

def threats(b):
    """Amenazas de quien mueve: mates en 1 y capturas que ganan dos puntos o más."""
    out = []
    for m in list(b.legal_moves):
        b.push(m)
        if b.is_checkmate(): out.append((100, m))
        b.pop()
    for sq in chess.SquareSet(b.occupied_co[not b.turn]):
        if b.piece_type_at(sq) in (1, 6): continue
        g, m = see(b, sq)
        if g >= 2: out.append((g, m))
    return sorted(out, key=lambda t: -t[0])

def classify(fen, moves):
    b = chess.Board(fen); b.push_uci(moves[0])
    if b.is_check(): return None
    b.push(chess.Move.null()); ts = threats(b); b.pop()
    if not ts: return None
    gain, t = ts[0]
    me = b.turn; m = chess.Move.from_uci(moves[1])
    cap = VAL[b.piece_type_at(m.to_square)] if b.piece_at(m.to_square) else 0
    fixes = m.to_square == t.from_square or (gain < 100 and m.from_square == t.to_square)
    b.push(m); check = b.is_check()
    if b.is_checkmate(): return None
    # ¿La amenaza sigue en pie? Con jaque, se mira como si el rival pudiera ignorarlo.
    still = t in b.pseudo_legal_moves
    if still and not check: still = any(x[1] == t for x in threats(b))
    b.pop()
    if fixes and not check and not cap: return 'defend', t
    if not fixes and not still and not check and not cap: return 'defend', t
    if fixes or not still: return None
    return ('check' if check else 'capture' if cap else 'threat'), t

if __name__ == '__main__':
    args = sys.argv[1:]
    mb = int(args[1]) if len(args) > 1 else 60
    only = args[2] if len(args) > 2 else 'attack'
    cells, total = defaultdict(list), 0
    req = urllib.request.Request(URL, headers={'User-Agent': 'puzzle-sampler'})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = io.TextIOWrapper(zstd.open(io.BufferedReader(Limited(r, mb << 20), 1 << 20)), encoding='utf-8')
        try:
            for row in csv.DictReader(text):
                rating = int(row['Rating'])
                if not (400 <= rating < 2200 and int(row['RatingDeviation']) <= 90 and int(row['Popularity']) >= 90 and int(row['NbPlays']) >= 500): continue
                moves = row['Moves'].split()
                if not 4 <= len(moves) <= 8: continue
                total += 1
                # Las defensas son pocas: se toman todas las que Lichess marca como tales. De los ataques alcanza la mitad.
                tagged = {'defensiveMove', 'equality'} & set(row['Themes'].split())
                if not tagged if only == 'defend' else total % 2: continue
                c = classify(row['FEN'], moves)
                if c and (c[0] == 'defend') == (only == 'defend'): cells[c[0], rating // 200].append((row['PuzzleId'], row['FEN'], moves, rating, c[1].uci()))
        except EOFError: pass
    random.seed(7)
    lines = []
    for (kind, _), pool in sorted(cells.items()):
        random.shuffle(pool)
        lines += [f"{i}|{' '.join(f.split()[:4])}|{' '.join(m)}|{rt}|{kind}|{t}" for i, f, m, rt, t in pool[:160 if only == 'defend' else 70]]
    open(args[0], 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
    print(total, 'candidatos;', len(lines), 'elegidos')
    for k in ('check', 'capture', 'threat', 'defend'): print(k.ljust(8), [len(cells[k, b]) for b in range(2, 11)])
