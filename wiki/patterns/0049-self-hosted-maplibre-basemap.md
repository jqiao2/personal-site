# A MapLibre map on our own GeoJSON, with no tiles or key

**Type:** strategy
**Applies when:** a map of one city needs its own look, has to render in a cloud
container (no MapTiler key there), or needs neighborhood boundaries.

`/projects/nyc-posters` draws land, parks and streets from one GeoJSON file
(about 350 KB gzipped) that `scripts/nyc-posters/build.py` cuts from the bbbike
New York extract. What it took:

- **Leave `glyphs` out of the style.** MapLibre 6 then draws labels from the
  visitor's own fonts, so `text-font: ['Georgia']` works with no font server.
- **Don't fill water as one polygon with the islands as holes.** MapLibre's
  triangulation breaks once the tiler simplifies it, and a blue wedge appears
  across the Bronx at some zooms only. Fill a plain box with water and draw land
  over it.
- **Coastline to land:** split the box by the coastline ways and let each face
  vote; OSM coastline always has land on its left.
- **Neighborhoods:** Pediacities has no Koreatown, NoMad, Tudor City, Hudson
  Yards, Lenox Hill and a dozen more. Those are drawn from street corners looked
  up in OSM and cut out of their parent, so every point has one owner. Shave the
  slivers and simplify with `shapely.coverage_simplify`, which keeps shared
  borders shared.
- **Hover after a scripted scroll:** the browser fires mouse events when the page
  slides under a still mouse. Ignore them until the pointer has really moved.
- **`fullPage` screenshots blank the canvas.** Shoot the viewport.
- **`fitBounds` is loose on a turned map.** It frames the north-up box, so at 29°
  Brooklyn filled two thirds of the map. Measure the shapes along the turned axes
  and `jumpTo` instead.
- **A poster folder grows past the page's layout.** On a phone the poster used to
  float over Queens because Queens was empty. Once every borough has posters,
  nothing on the map is free to cover: put the poster under the map.
- **Check Pediacities under another name first.** Of 18 posters it seemed to lack,
  7 were there as "Ditmars Steinway", "East Morrisania" and so on (`RENAME` in
  build.py). Only the other 11 needed drawing.
