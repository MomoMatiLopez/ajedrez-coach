"""Genera data/puzzles.txt con una selección de la base de Lichess (CC0).

Uso (Python 3.14+): python tools/puzzles.py [MB a leer]
Los puzzles vienen ordenados por un id al azar, así que el comienzo del archivo ya es una muestra.
Formato de salida, por línea: id|fen sin contadores|jugadas uci|rating|temas
"""
import csv, io, random, sys, urllib.request
from collections import defaultdict
from compression import zstd
from pathlib import Path

URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst'
MB = int(sys.argv[1]) if len(sys.argv) > 1 else 60
PER_CELL, STEP = 45, 200
CATS = {  # tema propio: etiquetas de Lichess
    'mate1': {'mateIn1'}, 'mate2': {'mateIn2'}, 'mate3': {'mateIn3'}, 'hanging': {'hangingPiece'}, 'fork': {'fork'},
    'pin': {'pin'}, 'skewer': {'skewer'}, 'discovered': {'discoveredAttack'}, 'defense': {'defensiveMove'},
    'trapped': {'trappedPiece'}, 'removal': {'deflection', 'capturingDefender'}, 'promotion': {'promotion', 'advancedPawn'},
}

class Limited(io.RawIOBase):
    """Corta la descarga al llegar al límite."""
    def __init__(self, src, limit): self.src, self.left = src, limit
    def readable(self): return True
    def readinto(self, b):
        data = self.src.read(min(len(b), self.left)) if self.left > 0 else b''
        b[:len(data)] = data; self.left -= len(data)
        return len(data)

cells, total = defaultdict(list), 0
req = urllib.request.Request(URL, headers={'User-Agent': 'puzzle-sampler'})
with urllib.request.urlopen(req, timeout=60) as r:
    text = io.TextIOWrapper(zstd.open(io.BufferedReader(Limited(r, MB << 20), 1 << 20)), encoding='utf-8')
    try:
        for row in csv.DictReader(text):
            total += 1
            rating = int(row['Rating'])
            if not (400 <= rating < 2200 and int(row['RatingDeviation']) <= 90 and int(row['Popularity']) >= 88 and int(row['NbPlays']) >= 300):
                continue
            moves = row['Moves'].split()
            if len(moves) > 8: continue
            tags = set(row['Themes'].split())
            cats = [c for c, t in CATS.items() if t & tags]
            for c in cats:
                cells[c, rating // STEP].append((int(row['Popularity']), row['PuzzleId'], row['FEN'], moves, rating, cats))
    except EOFError:
        pass  # el archivo se cortó a propósito

random.seed(7)
chosen = {}
for key in sorted(cells):
    pool = cells[key]
    random.shuffle(pool)
    pool.sort(key=lambda p: -p[0])
    for _, pid, fen, moves, rating, cats in pool[:PER_CELL]:
        chosen[pid] = f"{pid}|{' '.join(fen.split()[:4])}|{' '.join(moves)}|{rating}|{','.join(cats)}"
out = Path(__file__).resolve().parent.parent / 'data' / 'puzzles.txt'
out.parent.mkdir(exist_ok=True)
out.write_text('\n'.join(chosen[k] for k in sorted(chosen)) + '\n', encoding='utf-8', newline='\n')
print(f'{total} leídos, {len(chosen)} elegidos, {out.stat().st_size // 1024} KB')
for c in CATS: print(c.ljust(11), *[str(min(PER_CELL, len(cells[c, b]))).rjust(3) for b in range(400 // STEP, 2200 // STEP)])
