# Ajedrez con coach

App web instalable (PWA) para jugar contra Stockfish con un coach que comenta tus jugadas.
No tiene servidor: son archivos estáticos y funciona sin conexión después de la primera carga.

- `coach.js`: clasificación, explicaciones, pistas y niveles del rival (`LEVELS`).
- `review.js`: revisión de la partida completa (precisión, momentos clave, consejo). Desde un error se puede seguir jugando con la mejor jugada (en `app.js`).
- `practice.js`: repasos espaciados de tus errores.
- `training.js`, `stats.js`: puzzles según tus errores y estadísticas.
- `repertoire.js`, `openings.js`: líneas comentadas del entrenador y reconocimiento de aperturas.
- `data/openings.txt`: nombres en español, desde lichess-org/chess-openings (CC0), con `tools/openings.py`.
- `plan.js`: arma la sesión diaria de unos 15 minutos.
- `endings.js`: finales básicos, verificados con las tablas exactas de Lichess.
- `import.js`: trae partidas públicas de chess.com y Lichess, directo desde el navegador.
- `data/counter.txt`: posiciones del modo contraataque. Se eligen con `tools/counter.py` y se filtran con Stockfish en `tools/counter.html`.
- `data/puzzles.txt`: selección de la base de Lichess (CC0), generada con `tools/puzzles.py`.
- `calibrar.js`: mide el Elo de los niveles; la app no lo usa.
- `app.js`: pantalla y flujo de la partida. `engine.js`: comunicación con Stockfish.
- `tests.html`: pruebas del coach; se abre en el navegador.

Probar en la PC: `python -m http.server 8765 --bind 127.0.0.1` y abrir http://localhost:8765

Para instalarla en el celular hay que publicarla en un sitio con HTTPS.
Al publicar cambios, subir el número de `CACHE` en `sw.js`.

Licencia GPLv3 (por Stockfish, ver `LICENSE`). Stockfish.js: https://github.com/nmrugg/stockfish.js
chess.js: BSD-2. Piezas "cburnett" de Colin M.L. Burnett, tomadas de Lichess.
