"""Genera data/openings.txt con nombres de aperturas en español, desde lichess-org/chess-openings (CC0).

Uso: python tools/openings.py CARPETA_CON_LOS_TSV   (necesita el paquete `chess`)
Salida, por línea: posición (piezas y turno)|eco|nombre
"""
import csv, io, re, sys
from pathlib import Path
import chess.pgn

WHOLE = {
    "Ruy Lopez": "Apertura Española", "Italian Game": "Apertura Italiana", "English Opening": "Apertura Inglesa",
    "Queen's Gambit Declined": "Gambito de Dama Rehusado", "Queen's Gambit Accepted": "Gambito de Dama Aceptado", "Queen's Gambit": "Gambito de Dama",
    "King's Gambit Accepted": "Gambito de Rey Aceptado", "King's Gambit Declined": "Gambito de Rey Rehusado", "King's Gambit": "Gambito de Rey",
    "Queen's Pawn Game": "Apertura de Peón de Dama", "King's Pawn Game": "Apertura de Peón de Rey", "King's Pawn Opening": "Apertura de Peón de Rey",
    "King's Knight Opening": "Apertura de Caballo de Rey", "King's Indian Defense": "Defensa India de Rey", "Queen's Indian Defense": "Defensa India de Dama",
    "King's Indian Attack": "Ataque Indio de Rey", "Nimzo-Indian Defense": "Defensa Nimzoindia", "Bogo-Indian Defense": "Defensa Bogoindia",
    "Old Indian Defense": "Defensa India Antigua", "Indian Defense": "Defensa India", "Petrov's Defense": "Defensa Petrov", "Bishop's Opening": "Apertura de Alfil",
    "Four Knights Game": "Apertura de los Cuatro Caballos", "Three Knights Opening": "Apertura de los Tres Caballos", "Scotch Game": "Apertura Escocesa",
    "Vienna Game": "Apertura Vienesa", "Center Game": "Apertura del Centro", "London System": "Sistema Londres", "Colle System": "Sistema Colle",
    "Two Knights Defense": "Defensa de los Dos Caballos", "Giuoco Piano": "Giuoco Piano", "Giuoco Pianissimo": "Giuoco Pianissimo",
    "Exchange Variation": "Variante del Cambio", "Advance Variation": "Variante del Avance", "Classical Variation": "Variante Clásica",
    "Main Line": "Línea principal", "Open": "Abierta", "Closed": "Cerrada", "Normal Variation": "Variante Normal", "Modern Variation": "Variante Moderna",
}
ADJ = {"Sicilian": "Siciliana", "French": "Francesa", "Dutch": "Holandesa", "Slav": "Eslava", "Semi-Slav": "Semieslava", "Scandinavian": "Escandinava",
    "Modern": "Moderna", "Hungarian": "Húngara", "Polish": "Polaca", "Catalan": "Catalana", "Alekhine": "Alekhine", "Lion": "del León", "Rat": "de la Rata",
    "English": "Inglesa", "Mexican": "Mexicana", "Czech": "Checa", "Portuguese": "Portuguesa", "Classical": "Clásica", "Advance": "del Avance", "Exchange": "del Cambio",
    "Dragon": "del Dragón", "Accelerated Dragon": "del Dragón Acelerado", "Closed": "Cerrada", "Open": "Abierta", "Three Knights": "de los Tres Caballos",
    "Four Knights": "de los Cuatro Caballos", "Two Knights": "de los Dos Caballos", "Vienna": "de Viena", "Berlin": "Berlinesa", "Russian": "Rusa", "Scotch": "Escocesa",
    "Old": "Antigua", "Spanish": "Española", "Symmetrical": "Simétrica", "Positional": "Posicional", "Traditional": "Tradicional", "Normal": "Normal", "Italian": "Italiana",
    "Austrian": "Austríaca", "Hungarian": "Húngara", "Yugoslav": "Yugoslava", "Central": "Central", "Orthodox": "Ortodoxa", "Semi-Classical": "Semiclásica", "Modern Main": "principal Moderna",
    "King's Indian": "India de Rey", "Queen's Knight": "de Caballo de Dama", "King's Knight": "de Caballo de Rey", "Modern Exchange": "del Cambio Moderna", "Modern Bishop's": "de Alfil Moderna"}
MASC = {"Latvian": "Letón", "Danish": "Danés", "Scotch": "Escocés", "Vienna": "Vienés", "Elephant": "del Elefante", "Fried Liver": "Fegatello", "English": "Inglés", "Indian": "Indio", "Two Knights": "de los Dos Caballos", "Four Pawns": "de los Cuatro Peones", "Three Pawns": "de los Tres Peones",
    "Yugoslav": "Yugoslavo", "Austrian": "Austríaco", "King's Indian": "Indio de Rey", "Classical": "Clásico", "Modern": "Moderno", "Old": "Antiguo", "Symmetrical": "Simétrico", "Polish": "Polaco", "Scandinavian": "Escandinavo", "Central": "Central", "Hungarian": "Húngaro"}
KIND = [("Countergambit", "Contragambito", MASC), ("Gambit", "Gambito", MASC), ("Defense", "Defensa", ADJ), ("Variation", "Variante", ADJ), ("Opening", "Apertura", ADJ),
    ("Attack", "Ataque", MASC), ("System", "Sistema", MASC), ("Line", "Línea", ADJ), ("Formation", "Formación", ADJ), ("Counterattack", "Contraataque", MASC), ("Trap", "Trampa", ADJ), ("Game", "Apertura", ADJ)]
PIECE = {"N": "C", "B": "A", "R": "T", "Q": "D", "K": "R"}

def part(t):
    t = t.strip()
    if t in WHOLE: return WHOLE[t]
    if t.startswith("with "): return "con " + re.sub(r"\b[NBRQK](?=[a-h1-8x])", lambda m: PIECE[m[0]], t[5:])
    for end, es in ((" Accepted", " Aceptado"), (" Declined", " Rehusado"), (" Deferred", " Diferido")):
        if t.endswith(end):
            base = part(t[:-len(end)])
            return base + (es[:-1] + "a" if base.split()[0] in ("Defensa", "Variante", "Apertura") else es)
    for en, es, adj in KIND:
        if t.endswith(" " + en):
            base = t[:-len(en) - 1]
            return f"{es} {adj.get(base, base)}"
    return t

def spanish(name):
    family, _, rest = name.partition(": ")
    join = lambda s: ", ".join(part(p) for p in s.split(", "))
    return join(family) + (": " + join(rest) if rest else "")

rows = {}
for f in sorted(Path(sys.argv[1]).glob("[a-e].tsv")):
    for r in csv.DictReader(f.open(encoding="utf-8"), delimiter="\t"):
        board = chess.pgn.read_game(io.StringIO(r["pgn"])).end().board()
        rows[" ".join(board.epd().split()[:2])] = (r["eco"], spanish(r["name"]))
out = Path(__file__).resolve().parent.parent / "data" / "openings.txt"
out.write_text("".join(f"{k}|{e}|{n}\n" for k, (e, n) in sorted(rows.items())), encoding="utf-8", newline="\n")
print(len(rows), out.stat().st_size // 1024, "KB")
