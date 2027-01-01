"""Lectura parcial de la base de puzzles de Lichess."""
import io

URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst'

class Limited(io.RawIOBase):
    """Corta la descarga al llegar al límite."""
    def __init__(self, src, limit): self.src, self.left = src, limit
    def readable(self): return True
    def readinto(self, b):
        data = self.src.read(min(len(b), self.left)) if self.left > 0 else b''
        b[:len(data)] = data; self.left -= len(data)
        return len(data)
