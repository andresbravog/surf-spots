// Shows the list around a point: node near.mjs 43.26 -2.93 [km]
import { existsSync, readFileSync } from 'node:fs';
const [lat, lon, max = 50] = process.argv.slice(2).map(Number);
const rows = [];
for (let a = Math.floor((lat - 1) / 2) * 2; a <= lat + 1; a += 2) for (let b = Math.floor((lon - 2) / 2) * 2; b <= lon + 2; b += 2) {
  const f = `data/${a}_${b}.json`; if (existsSync(f)) rows.push(...JSON.parse(readFileSync(f)));
}
const km = (r) => Math.hypot((r[2] - lat) * 111.32, (r[3] - lon) * 111.32 * Math.cos(lat * Math.PI / 180));
const l = rows.map((r) => [km(r), r]).filter(([k]) => k < max).sort((x, y) => x[0] - y[0]);
console.log(l.length, l.slice(0, 45).map(([k, r]) => `${r[6] ? '*' : ''}${r[0]}[${r[1]}] ${k.toFixed(0)}`).join('; '));
console.log('sea of', l.slice(0, 5).map(([, r]) => `${r[0]} ${r[2]},${r[3]} -> ${r[4]},${r[5]}`).join(' | '));
