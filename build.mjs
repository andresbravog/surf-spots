// Makes the list of surf spots and beaches of the world, in one file per square
// of 2 degrees, so that the phone downloads only the ones around a city.
//   node build.mjs            downloads the sources once (.cache) and writes data/
// Beaches: OpenStreetMap contributors (ODbL), through qlever.dev
// Coast: Natural Earth (public domain)
// Ports: ../../scripts/ports.json, whose tides are already in the face
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const QLEVER = 'https://qlever.dev/api/osm-planet';
const EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const CELL = 2; // degrees, the same as in ../app/app-side/index.js
const MAX_COAST_KM = 3; // farther inland it is a lake or a river
const SEA_KM = 14; // where the forecast of the waves is taken
const SAME_KM = 1.5; // the same name this close is the same place
const PORT_KM = 40; // farther the tide of the port is not the one of the spot
const FACE_LENGTH = 13; // letters that fit in the face

const PREFIXES = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>`;
const NAMES = 'OPTIONAL { ?s <https://www.openstreetmap.org/wiki/Key:name:en> ?en }';
const PLACE = '?s osmkey:name ?name . ?s geo:hasGeometry/geo:asWKT ?wkt';
const OTHER_KINDS = ['shop', 'amenity', 'club', 'tourism', 'building', 'office', 'craft']
  .map((key) => `MINUS { ?s osmkey:${key} ?${key} }`)
  .join(' ');
const QUERIES = {
  beaches: `SELECT ?name ?en ?wkt WHERE { ?s osmkey:natural "beach" . ${PLACE} . ${NAMES} }`,
  surf: `SELECT ?name ?en ?wkt WHERE { ?s osmkey:sport ?sport . FILTER(REGEX(?sport, "(^|;) ?surfing")) ${PLACE} . ${NAMES} ${OTHER_KINDS} }`,
};

mkdirSync('.cache', { recursive: true });
async function getCached(file, download) {
  const path = `.cache/${file}`;
  if (!existsSync(path)) {
    const response = await download();
    const text = await response.text();
    if (!response.ok) throw new Error(`${file}: ${response.status} ${text.slice(0, 300)}`);
    writeFileSync(path, text);
  }
  return readFileSync(path, 'utf8');
}
const query = (name) =>
  getCached(`${name}.tsv`, () =>
    fetch(QLEVER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sparql-query', Accept: 'text/tab-separated-values' },
      body: `${PREFIXES} ${QUERIES[name]}`,
    }),
  );
const getEarth = async (name) =>
  JSON.parse(await getCached(`${name}.json`, () => fetch(`${EARTH}${name}.geojson`)));

// ---- Geometry. Distances are flat, enough for a few km
const KM = 111.32;
const cos = (degrees) => Math.cos((degrees * Math.PI) / 180);
const getKm = (a, b) => Math.hypot((b.lon - a.lon) * KM * cos(a.lat), (b.lat - a.lat) * KM);

const GRID = 0.25;
const coast = new Map(); // square -> segments
const bands = new Map(); // row of squares -> segments, to know if a point is land
const push = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));
const toCell = (value) => Math.floor(value / GRID);

function addRing(points) {
  for (let i = 1; i < points.length; i++) {
    const segment = [...points[i - 1], ...points[i]];
    const [x1, y1, x2, y2] = segment;
    for (let y = toCell(Math.min(y1, y2)); y <= toCell(Math.max(y1, y2)); y++) {
      push(bands, y, segment);
      for (let x = toCell(Math.min(x1, x2)); x <= toCell(Math.max(x1, x2)); x++) push(coast, `${x},${y}`, segment);
    }
  }
}
function getCoastKm({ lat, lon }, reach = 1) {
  const scale = cos(lat);
  let best = Infinity;
  const wide = Math.ceil(reach / Math.max(scale, 0.1));
  for (let y = toCell(lat) - reach; y <= toCell(lat) + reach; y++) {
    for (let x = toCell(lon) - wide; x <= toCell(lon) + wide; x++) {
      for (const [x1, y1, x2, y2] of coast.get(`${x},${y}`) || []) {
        const ax = (x1 - lon) * scale, ay = y1 - lat, dx = (x2 - x1) * scale, dy = y2 - y1;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
  }
  return best * KM;
}
function isLand({ lat, lon }) {
  let inside = false;
  for (const [x1, y1, x2, y2] of bands.get(toCell(lat)) || []) {
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}
/** The point in the sea at SEA_KM from the spot that is farthest from the coast */
function getSea({ lat, lon }) {
  let best;
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI) / 12;
    const point = {
      lat: lat + (SEA_KM * Math.cos(angle)) / KM,
      lon: lon + (SEA_KM * Math.sin(angle)) / KM / cos(lat),
    };
    if (isLand(point)) continue;
    const km = getCoastKm(point);
    if (!best || km > best.km) best = { ...point, km };
  }
  return best || { lat, lon };
}

// ---- Names
const isLatin = (text) => /[a-z]/i.test(text) && !/[Ͱ-᷿぀-￿]/.test(text.normalize('NFC'));
const SPECIAL = { ß: 'SS', ø: 'O', Ø: 'O', æ: 'AE', Æ: 'AE', œ: 'OE', Œ: 'OE', đ: 'D', Đ: 'D', ł: 'L', Ł: 'L', ı: 'I', ð: 'D', Ð: 'D', þ: 'TH', Þ: 'TH' };
// Greek and Cyrillic letter by letter. Other scripts are shown only in the app
const FROM = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯІЇЄҐ';
const TO = 'A V G D E Z I TH I K L M N X O P R S T Y F CH PS O A B V G D E ZH Z I Y K L M N O P R S T U F H TS CH SH SCH _ Y _ E YU YA I YI YE G'.split(' ');
const toLatin = (text) =>
  [...text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()]
    .map((c) => (FROM.includes(c) ? TO[FROM.indexOf(c)].replace('_', '') : c)).join('');
const toPlain = (text) =>
  (isLatin(text) ? text : toLatin(text)).replace(/[^\x00-\x7f]/g, (c) => SPECIAL[c] || c)
    .normalize('NFD').replace(/[̀-ͯ'’‘ʻ`´.]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const GENERIC = new RegExp(
  `^(${['PLAYA', 'PLAYAS', 'PLATJA', 'PRAIA', 'PLAGE', 'SPIAGGIA', 'PANTAI', 'PLAZA', 'PLAJA', 'PLAZHA', 'PLAJI', 'PARALIA', 'STRAND', 'BEACH', 'CALA', 'HONDARTZA'].join('|')})\\b ?((DE|DA|DO|DOS|DAS|DEL|DI|DELLA|DES|DU|D|L)\\b ?)?((LA|LAS|LOS|EL|LE|LES|L|AS|OS|SA|SES|ES)\\b ?)?`,
);
/** Short name for the face: capitals, and cut between words when possible */
function toFaceName(name) {
  const plain = toPlain(name);
  const bare = plain.replace(GENERIC, '').replace(/ (BEACH|HONDARTZA|STRAND|BEACH PARK|PLAJI|SURF SPOT|SURFSPOT)$/, '') || plain;
  if (bare.length <= FACE_LENGTH) return bare;
  const words = bare.slice(0, FACE_LENGTH + 1).split(' ').slice(0, -1).join(' ');
  return words.length >= 4 ? words : bare.slice(0, FACE_LENGTH).trim();
}
const NOT_A_SPOT = /school|escuela|eskola|escola|[ée]cole|shop|store|rental|camp\b|hostel|hotel|lodge|academy|academia|club|center\b|centre\b|centro|parking|aparcamiento|museum|brand|rip curl|quiksilver|billabong|pool|indoor|wave ?garden|banzai|drifter|shack|basque|lessons|clases|cours |kurs/i;

// ---- Sources
function parse(tsv) {
  return tsv.trim().split('\n').slice(1).map((row) => {
    const [name, en, wkt] = row.split('\t').map((value) =>
      value.replace(/^"|"(@[\w-]+|\^\^\S+)?$/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [, x, y] of wkt.matchAll(/(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/gi)) {
      x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y);
    }
    return { name, en, lat: (y1 + y2) / 2, lon: (x1 + x2) / 2 };
  }).filter(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon));
}

const [beaches, surf, line, islands] = [
  parse(await query('beaches')), parse(await query('surf')),
  await getEarth('ne_10m_coastline'), await getEarth('ne_10m_minor_islands_coastline'),
];
for (const { geometry } of [...line.features, ...islands.features]) {
  (geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates).forEach(addRing);
}

const { PORTS } = await import('../../utils/ports.js');
const ports = JSON.parse(readFileSync('../../scripts/ports.json', 'utf8')).map(({ name, lat, lon }) => {
  const town = name.replace(/ \(.*/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return { town, lat, lon, isKnown: PORTS.some(({ places }) => places.includes(`|${town}|`)) };
});
console.log('ports without tides in the face:', ports.filter(({ isKnown }) => !isKnown).map(({ town }) => town).join(', '));
function getPort(place) {
  const near = ports.filter(({ isKnown }) => isKnown).map((port) => ({ ...port, km: getKm(place, port) }))
    .sort((a, b) => a.km - b.km)[0];
  return near && near.km <= PORT_KM ? near.town : '';
}

const all = [...surf.map((place) => ({ ...place, isSurf: true })), ...beaches];
const counts = { read: all.length, inland: 0, noFaceName: 0, notSpot: 0, same: 0 };
const cells = new Map();
for (const place of all) {
  const native = place.name.split(/\s*[/;]\s*/)[0];
  const shown = isLatin(native) ? native : isLatin(place.en || '') ? place.en : native;
  if (place.isSurf && NOT_A_SPOT.test(shown)) { counts.notSpot++; continue; }
  if (!(getCoastKm(place) <= MAX_COAST_KM)) { counts.inland++; continue; }
  const key = `${Math.floor(place.lat / CELL) * CELL}_${Math.floor(place.lon / CELL) * CELL}`;
  if (!cells.has(key)) cells.set(key, []);
  const face = toFaceName(shown);
  const cell = cells.get(key);
  const name = shown.slice(0, 40);
  if (cell.some((other) => (other.name === name || (face && other.face === face)) && getKm(other, place) < SAME_KM)) { counts.same++; continue; }
  if (!face) counts.noFaceName++;
  cell.push({ ...place, name, face });
}

rmSync('data', { recursive: true, force: true });
mkdirSync('data');
const round = (value, digits) => Number(value.toFixed(digits));
let total = 0, largest = 0;
for (const [key, places] of cells) {
  // [name, name for the face, latitude, longitude, of the sea, 1 if it is a surf
  // spot, port of the tides in the face if there is one]
  const rows = places.map((place) => {
    const sea = getSea(place);
    return [place.name, place.face, round(place.lat, 3), round(place.lon, 3), round(sea.lat, 2), round(sea.lon, 2), place.isSurf ? 1 : 0, getPort(place)];
  });
  const text = JSON.stringify(rows);
  total += rows.length; largest = Math.max(largest, text.length);
  writeFileSync(`data/${key}.json`, text);
}
console.log({ ...counts, places: total, files: cells.size, largestKB: Math.round(largest / 1024) });
