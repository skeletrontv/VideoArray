# Where the places come from

These files hold extracts of open data, packed by `tools/places/pack.py`:

- **Heights:** [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen / Tilezen, on AWS Open Data). In
  Canada they come from Natural Resources Canada's elevation data (Open Government Licence, Canada), near the border also
  from the U.S. Geological Survey.
- **Water, streets, metro, buildings and names:** [Overture Maps Foundation](https://overturemaps.org), release
  2026-12-16.0, © OpenStreetMap contributors and Overture's other sources.

The Overture part is under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/): when
you publish pictures made with it, credit "© OpenStreetMap contributors, Overture Maps Foundation"; when you pass on
these files, keep this notice and the licence.

`cities.js` (the names and positions of towns, packed by `tools/places/cities.py`) and what the app downloads for a place
typed in come from the same sources, under the same licence and with the same credit.
