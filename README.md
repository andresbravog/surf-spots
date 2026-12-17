# Surf spots and beaches of the world

`data/` has one file per square of 2 degrees, named after its south-west corner
(`42_-4.json`). Each row is:

`[name, short name in capitals, latitude, longitude, latitude of the sea, longitude of the sea, 1 if it is a surf spot, port]`

- The point of the sea is about 14 km from the spot, toward the open sea: it is
  where the forecast of the waves is taken.
- The port is the one whose tides the watch face knows, or empty.

Made by `node build.mjs`, which also needs the list of ports of the watch face
project (it is not in this repository). `node near.mjs 43.26 -2.93` shows the list of a place.

## Licence

`data/` is made from OpenStreetMap, © OpenStreetMap contributors, and is available
under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
The coast used to filter it is from Natural Earth (public domain).
