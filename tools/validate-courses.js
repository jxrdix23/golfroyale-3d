// Valida los mapas: una salida y un hoyo por mapa, y que ningún tile
// jugable toque el vacío (la bola no puede escapar). Tamaño de rejilla libre.
const { SETS } = require('../public/courses.js');

const PLAYABLE = new Set([
  '.', 'S', 'H', 's', 'w', 'i', 'B', '>', '<', '^', 'v',
  '1', '2', 'R', 'L', 'T', 'D', 'r', 'l', 't', 'd', 'O', 'J',
]);
let errors = 0;

for (const [setId, set] of Object.entries(SETS)) {
  console.log(`\n=== ${set.name} (${setId}) — ${set.holes.length} hoyos ===`);
  set.holes.forEach((c, idx) => {
    const rows = c.grid.length;
    const cols = Math.max(...c.grid.map((r) => r.length), 1);
    const g = c.grid.map((row) => row.padEnd(cols, ' '));
    let holeErr = 0;
    let starts = 0, holes = 0, floors = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const t = g[y][x];
        if (t === 'S') starts++;
        if (t === 'H') holes++;
        if (PLAYABLE.has(t)) {
          floors++;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const ny = y + dy, nx = x + dx;
              const n = (ny < 0 || ny >= rows || nx < 0 || nx >= cols) ? ' ' : g[ny][nx];
              if (n === ' ') {
                console.log(`  Hoyo ${idx + 1} (${c.name}): fuga en (${x},${y}) '${t}' toca vacío en (${nx},${ny})`);
                holeErr++;
              }
            }
          }
        }
      }
    }
    if (starts !== 1) { console.log(`  Hoyo ${idx + 1} (${c.name}): ${starts} salidas 'S'`); holeErr++; }
    if (holes !== 1) { console.log(`  Hoyo ${idx + 1} (${c.name}): ${holes} hoyos 'H'`); holeErr++; }
    if (!holeErr) console.log(`  Hoyo ${idx + 1} (${c.name}): OK (${cols}x${rows}, ${floors} tiles, par ${c.par})`);
    errors += holeErr;
  });
}

console.log(errors ? `\n${errors} ERRORES` : '\nTodos los hoyos válidos ✔');
process.exit(errors ? 1 : 0);
