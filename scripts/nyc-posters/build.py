"""Builds the data behind /projects/nyc-posters from the neighborhood posters in
the (private) flight-poster repo. Run it again after adding a poster there.

Writes:
  public/nyc-posters/<slug>.webp      the posters, at 900x1200, signed (watermark.py)
  src/data/nyc-posters.json           a boundary per poster (GeoJSON)
  public/data/nyc-posters-base.json   land, parks and streets under them

    pip install osmium shapely pillow
    curl -Lo tmp/ny.osm.pbf https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf
    curl -Lo tmp/hoods.geojson https://raw.githubusercontent.com/HodgesWardElliott/custom-nyc-neighborhoods/master/custom-pedia-cities-nyc-Mar2018.geojson
    python scripts/nyc-posters/build.py <flight-poster>/poster-crawler/nps/nyc tmp/ny.osm.pbf tmp/hoods.geojson

Boundaries come from the Pediacities neighborhoods where one exists. It has no
Koreatown, Tudor City and so on, so those are drawn below from street corners,
looked up in OpenStreetMap, and cut out of whatever they sit inside: a point on
the map belongs to exactly one poster. A new poster that is in neither stops the
script; add it to RENAME or one of the drawn_ functions.
"""
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

import osmium
import shapely
from PIL import Image
from shapely import wkb
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import linemerge, polygonize, unary_union
from shapely.strtree import STRtree
from shapely.validation import make_valid

from watermark import save_signed

ROOT = Path(__file__).resolve().parents[2]
CITY = box(-74.32, 40.48, -73.68, 40.94)
# The extract stops at the city line. Past it the turned map would show land where
# there is open sea, so Raritan Bay and the Atlantic are filled in by eye.
SEA = Polygon([(-74.25, 40.49), (-74.16, 40.45), (-74.02, 40.42), (-73.98, 40.3), (-73.97, 40), (-73.2, 40),
               (-73.2, 40.63), (-73.67, 40.585), (-73.67, 40.49)])
KX, KY = 84.4, 111.1  # km per degree here
MAJOR = {'motorway', 'trunk', 'primary', 'secondary'}
STREETS = MAJOR | {'tertiary', 'residential', 'unclassified', 'living_street'}
# Pediacities' name: the poster's
RENAME = {
    'Arlington': 'Shooters Island',  # their Arlington is the islet offshore; ours is drawn
    "Bull's Head": 'Bulls Head',
    'Claremont Village': 'Claremont',
    'Columbia St': 'Columbia Street',
    'Ditmars Steinway': 'Steinway',
    'East Morrisania': 'Crotona Park East',
    'Emerson Hill': 'Willowbrook',  # the wrong side of the expressway; ours is drawn
    'Flushing Meadows Corona Park': 'Flushing Meadows',
    'Gramercy': 'Gramercy Park',
    'John F. Kennedy International Airport': 'JFK Airport',
    'LaGuardia Airport': 'LaGuardia',
    'Prospect-Lefferts Gardens': 'Prospect Lefferts Gardens',
    'West Brighton': 'West New Brighton',
}
# Pediacities files the bay under Brooklyn; its poster says Queens.
BOROUGH = {'Jamaica Bay': 'Queens'}
# Places with no poster of their own: the poster that speaks for them.
ABSORB = {
    'Mount Hope': 'Tremont',
    'North Riverdale': 'Riverdale',
}
# Pediacities runs the park on west through a belt of cemeteries.
FOREST_PARK = box(-73.871, 40.6945, -73.83, 40.72)
# Drawn ones that may only take from certain neighborhoods, whatever else they overlap.
ONLY_FROM = {
    'Annadale': ['Huguenot', 'Arden Heights', 'Woodrow'],
    'Arlington': ['Mariners Harbor'],
    'Edgewater Park': ['Throgs Neck'],
    'Elm Park': ['Mariners Harbor'],
    'Emerson Hill': ['Todt Hill'],
    'Grasmere': ['Concord'],
    'Greenwood Heights': ['Sunset Park'],
    'Harding Park': ['Clason Point'],
    'Heartland Village': ['New Springville'],
    'Huguenot': ["Prince's Bay", 'Woodrow'],
    'Hunters Point': ['Long Island City'],
    'Kingsbridge Heights': ['Kingsbridge'],
    'Livingston': ['Randall Manor'],
    'Meiers Corners': ['Castleton Corners', 'Westerleigh'],
    'Murray Hill, Queens': ['Flushing'],
    'Queensbridge': ['Long Island City'],
    'Randall Manor': ['West New Brighton'],
    'Richmond Valley': ['Pleasant Plains', "Prince's Bay", 'Tottenville'],
    'Sandy Ground': ['Charleston', 'Rossville', 'Woodrow'],
    'Sunnyside, Staten Island': ['Castleton Corners'],
    'Travis': ['Chelsea, Staten Island'],
    'Van Cortlandt Village': ['Kingsbridge'],
    'West New Brighton': ['Randall Manor'],
}
# Nothing drawn may take from these, poster or not.
WHOLE = ['Bronx Park', 'Central Park', 'Crotona Park', 'Roosevelt Island']
# Where each borough's street names are looked up: most have a Broadway.
MANHATTAN = (-74.03, 40.69, -73.9, 40.89)
BROOKLYN = (-74.05, 40.57, -73.85, 40.695)
BRONX = (-73.94, 40.79, -73.76, 40.92)
QUEENS = (-73.97, 40.54, -73.7, 40.8)
STATEN_ISLAND = (-74.26, 40.49, -74.05, 40.65)


def key(name):
    return re.sub(r'[^A-Z]', '', name.upper())


def slug(name):
    return re.sub(r'[^a-z]+', '-', name.lower().replace("'", '')).strip('-')


def km2(g):
    return g.area * KX * KY


def polys(g):
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon']


# --- OpenStreetMap -----------------------------------------------------------

def read_osm(pbf):
    coast, roads, parks, water = [], [], [], []
    fab = osmium.geom.WKBFactory()
    keys = osmium.filter.KeyFilter('natural', 'highway', 'leisure', 'landuse')

    for o in osmium.FileProcessor(pbf).with_locations().with_areas().with_filter(keys):
        t = o.tags
        if o.is_way():
            if t.get('natural') != 'coastline' and t.get('highway') not in STREETS:
                continue
            nodes = [(n.ref, n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(nodes) < 2:
                continue
            if t.get('natural') == 'coastline':
                coast.append([(x, y) for _, x, y in nodes])
            elif -74.32 < nodes[0][1] < -73.68 and 40.48 < nodes[0][2] < 40.94:
                roads.append((t.get('highway'), (t.get('name') or '').lower(), nodes, t.get('tunnel') == 'yes'))
        elif o.is_area():
            park = t.get('leisure') in ('park', 'nature_reserve') or t.get('landuse') == 'cemetery'
            if park or t.get('natural') == 'water':
                try:
                    g = make_valid(wkb.loads(fab.create_multipolygon(o), hex=True))
                except RuntimeError:  # an area whose ring doesn't close
                    continue
                (parks if park else water).append(g)
    return coast, roads, parks, water


def land_from(coast):
    """OSM coastline runs with land on its left, so each face votes on what it is."""
    lines = [LineString(c) for c in coast]
    faces = list(polygonize(unary_union([line.intersection(CITY) for line in lines] + [CITY.exterior])))
    tree, votes = STRtree(faces), [0] * len(faces)
    for c in coast:
        for (ax, ay), (bx, by) in zip(c, c[1:]):
            n = math.hypot(bx - ax, by - ay)
            if n < 1e-6:
                continue
            ex, ey = -(by - ay) / n * 2e-6, (bx - ax) / n * 2e-6
            mx, my = (ax + bx) / 2, (ay + by) / 2
            for side in (1, -1):
                for i in tree.query(Point(mx + ex * side, my + ey * side), predicate='within'):
                    votes[i] += side
    return unary_union([f for f, v in zip(faces, votes) if v > 0])


# --- Neighborhoods drawn from street corners ----------------------------------

class Grid:
    """Street corners by name. E60 and W60 are the numbered streets, A5 the avenue."""

    def __init__(self, roads, bounds):
        west, south, east, north = bounds
        self.nodes = defaultdict(dict)
        for _, name, nodes, _ in roads:
            for ref, x, y in nodes:
                if name and west < x < east and south < y < north:
                    self.nodes[name][ref] = (x, y)

    @staticmethod
    def full(s):
        m = re.fullmatch(r'([EWA])(\d+)', s)
        if not m:
            return s.lower()
        n = int(m[2])
        nth = f'{n}th' if 10 < n % 100 < 14 else f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"
        return f'{nth} avenue' if m[1] == 'A' else f"{'east' if m[1] == 'E' else 'west'} {nth} street"

    def at(self, a, b, east=0, north=0):
        """The corner of a and b, moved by km along the (29° tilted) street grid."""
        na, nb = self.nodes[self.full(a)], self.nodes[self.full(b)]
        shared = [na[r] for r in na.keys() & nb.keys()]
        if not shared:  # streets that stop just short of meeting
            d, p = min((math.dist(p, q), p) for p in na.values() for q in nb.values())
            assert d * KY < 0.06, f'{a} and {b} never meet'
            shared = [p]
        x, y = (sum(c) / len(shared) for c in zip(*shared))
        t = math.radians(29)
        return (x + (east * math.cos(t) + north * math.sin(t)) / KX,
                y + (north * math.cos(t) - east * math.sin(t)) / KY)


def drawn_manhattan(at):
    """In cutting order: an earlier one wins where two overlap. Corners pushed far
    east or west run into the river and are trimmed to the shore."""
    lex, cpw, bway = 'Lexington Avenue', 'Central Park West', 'Broadway'
    nick, edge, amst = 'Saint Nicholas Avenue', 'Edgecombe Avenue', 'Amsterdam Avenue'
    w125, gans, dyck = 'West 125th Street', 'Gansevoort Street', 'Dyckman Street'
    return {
        'Tudor City': [at('E40', 'A2'), at('E43', 'A2'), at('E43', 'A1'), at('E40', 'A1')],
        'Sutton Place': [at('E53', 'A2'), at('E59', 'A2'), at('E59', 'A2', .62), at('E53', 'A2', .62)],
        'Koreatown': [at('W31', 'A5'), at('W36', 'A5'), at('W36', 'A6'), at('W31', 'A6')],
        'Times Square': [at('W40', 'A6'), at('W54', 'A6'), at('W54', 'A8'), at('W40', 'A8')],
        'Union Square': [at('W14', 'A5'), at('W18', 'A5'), at('E18', 'Irving Place'), at('E14', 'Irving Place')],
        'Meatpacking District': [at(gans, 'Hudson Street'), at('W14', 'A9'), at('W16', 'A9'), at('W16', 'A9', -1.2),
                                 at(gans, 'Washington Street', -.9)],
        'NoMad': [at('W26', 'A6'), at('W31', 'A6'), at('W31', 'A5'), at('E31', lex), at('E26', lex)],
        'Garment District': [at('W34', 'A6'), at('W40', 'A6'), at('W40', 'A9'), at('W34', 'A9')],
        'Hudson Yards': [at('W30', 'A9'), at('W41', 'A9'), at('W41', 'A9', -1.6), at('W30', 'A9', -1.6)],
        'Turtle Bay': [at('E42', lex), at('E53', lex), at('E53', lex, 1.1), at('E42', lex, 1.1)],
        'Carnegie Hill': [at('E86', 'A5'), at('E96', 'A5'), at('E96', 'A3'), at('E86', 'A3')],
        'Yorkville': [at('E79', 'A3'), at('E96', 'A3'), at('E96', 'A3', 1.4), at('E79', 'A3', 1.4)],
        'Lenox Hill': [at('E60', 'A5', 0, -.09), at('E77', 'A5'), at('E77', 'A3', 1.1), at('E60', 'A3', 1, -.09)],
        'Lincoln Square': [at('W59', 'A9', .6), at('W72', cpw), at('W72', cpw, -1.7), at('W59', 'A10', -.9),
                           at('W59', 'A9')],
        'Manhattan Valley': [at('W96', cpw), at('W109', cpw), at('W109', cpw, 0, .08), at('W109', bway, 0, .08),
                             at('W109', bway), at('W100', bway), at('W96', bway)],
        'Sugar Hill': [at('W145', edge), at('W150', edge), at('W155', edge), at('W155', amst), at('W145', amst)],
        'Manhattanville': [at(w125, nick), at('W135', nick), at('W135', bway, -1.2), at(w125, bway, -1.2),
                           at(w125, bway)],
        'Hudson Heights': [at('W181', bway), at('W187', bway), at('W192', bway), at(dyck, bway),
                           at(dyck, bway, -.4, .35), at(dyck, bway, -1.6, .35), at('W181', bway, -1.6)],
    }


def drawn_brooklyn(at):
    conn, troy, ralph = 'Coney Island Avenue', 'Troy Avenue', 'Ralph Avenue'
    return {
        'Greenwood Heights': [at('36th Street', 'A3'), at('Prospect Avenue', 'A3'), at('Prospect Avenue', 'A5'),
                              at('Greenwood Avenue', 'Prospect Park Southwest'), at('36th Street', 'A5')],
        'Ditmas Park': [at('Dorchester Road', conn), at('Dorchester Road', 'Ocean Avenue'),
                        at('Newkirk Avenue', 'Ocean Avenue'), at('Newkirk Avenue', conn)],
        'Weeksville': [at('Atlantic Avenue', troy), at('Atlantic Avenue', ralph), at('Eastern Parkway', ralph),
                       at('Eastern Parkway', troy)],
    }


def drawn_bronx(at):
    park, wbridge, jerome, webster = 'Bronx Park East', 'Williamsbridge Road', 'Jerome Avenue', 'Webster Avenue'
    third, southern, bailey, vcp = 'Third Avenue', 'Southern Boulevard', 'Bailey Avenue', 'Van Cortlandt Park South'
    fort, sedgwick, goulden, w205 = 'Fort Independence Street', 'Sedgwick Avenue', 'Goulden Avenue', 'West 205th Street'
    sound, mosholu, obrien = 'Soundview Avenue', 'East Mosholu Parkway South', "O'Brien Avenue"
    return {
        'Bedford Park': [at(mosholu, jerome), at(mosholu, webster), at('East 194th Street', webster),
                         at('East 196th Street', jerome)],
        'Van Cortlandt Village': [at(bailey, 'West 231st Street'), at(bailey, 'West 238th Street'), at(vcp, bailey),
                                  at(vcp, 'Gouverneur Avenue'), at(mosholu, jerome, .1, .5), at(mosholu, jerome),
                                  at(w205, jerome), at(goulden, w205), at(fort, sedgwick)],
        'Kingsbridge Heights': [at(bailey, sedgwick), at('West Kingsbridge Road', bailey),
                                at(bailey, 'West 231st Street'), at(fort, sedgwick), at(goulden, w205),
                                at(w205, jerome), at('West Kingsbridge Road', jerome),
                                at('West Kingsbridge Road', jerome, 0, -.8)],
        'Pelham Parkway': [at(park, 'Waring Avenue'), at(wbridge, 'Waring Avenue'), at(wbridge, 'Lydig Avenue'),
                           at(park, 'Lydig Avenue')],
        'East Tremont': [at(third, 'East 182nd Street'), at(southern, 'East 182nd Street'),
                         at(southern, 'East 175th Street'), at('Crotona Park North', 'Crotona Park East'),
                         at(third, 'East 175th Street')],
        'Harding Park': [at(obrien, sound, -.6), at(obrien, sound), at(sound, 'Gildersleeve Avenue'),
                         at('White Plains Road', 'Sunset Boulevard'), at('White Plains Road', 'Sunset Boulevard', 0, -.6),
                         at(obrien, sound, -1, -.6)],
        # No streets meet at its edge: this follows the inlet, then the expressway, to the Sound.
        'Edgewater Park': [(-73.814, 40.824), (-73.811, 40.8215), (-73.8098, 40.82), (-73.8062, 40.8186),
                           (-73.8, 40.8186), (-73.8, 40.827), (-73.8115, 40.8262)],
    }


def drawn_queens(at):
    northern, roosevelt, seaver, vernon = 'Northern Boulevard', 'Roosevelt Avenue', 'Seaver Way', 'Vernon Boulevard'
    s21, plaza = '21st Street', 'Queens Plaza South'
    return {
        'Hunters Point': [at('44th Drive', vernon, -.6), at('44th Drive', s21), at('Jackson Avenue', s21),
                          at('Borden Avenue', s21), at('Borden Avenue', s21, 0, -.8), at('54th Avenue', '2nd Street', -.9, -.5)],
        'Queensbridge': [at('40th Avenue', vernon, -.4), at('40th Avenue', s21), at(plaza, s21), at(plaza, vernon, -.4)],
        'Murray Hill, Queens': [at(northern, '149th Street'), at(northern, '162nd Street'), at('45th Avenue', '162nd Street'),
                                at('45th Avenue', 'Parsons Boulevard')],
        'Willets Point': [at(roosevelt, seaver), at(northern, seaver), at(northern, 'Willets Point Boulevard'),
                          at(roosevelt, seaver, .25, .38)],
    }


def drawn_staten_island(at):
    """Few edges here follow one street, so bare coordinates fill in between corners,
    and ONLY_FROM trims the generous ones. One that Pediacities also has (Huguenot,
    Randall Manor, West New Brighton) is added to what it has there."""
    amboy, bard, hylan, terrace = 'Amboy Road', 'Bard Avenue', 'Hylan Boulevard', 'Richmond Terrace'
    arbutus, henderson, slosson, victory = 'Arbutus Avenue', 'Henderson Avenue', 'Slosson Avenue', 'Victory Boulevard'
    south, van_name, forest, rich_hill = 'South Avenue', 'Van Name Avenue', 'Forest Avenue', 'Richmond Hill Road'
    page, foresthill, richmond = 'Page Avenue', 'Forest Hill Road', 'Richmond Avenue'
    return {
        # The south shore
        'Annadale': [(-74.189, 40.539), at('Arden Avenue', 'Drumgoole Road West'), (-74.16, 40.547), (-74.145, 40.525),
                     (-74.175, 40.518), at(arbutus, hylan), at(arbutus, amboy)],
        'Huguenot': [(-74.199, 40.533), at('Huguenot Avenue', 'Drumgoole Road West'), (-74.189, 40.539),
                     at(arbutus, amboy), at(arbutus, hylan), (-74.175, 40.515), (-74.188, 40.515), (-74.197, 40.529)],
        'Sandy Ground': [(-74.225, 40.5345), (-74.225, 40.5455), (-74.212, 40.5455), (-74.2105, 40.5345)],
        'Richmond Valley': [(-74.25, 40.536), (-74.217, 40.536), (-74.2225, 40.5265), (-74.2235, 40.5215), (-74.2243, 40.5165),
                            at(page, amboy), at(page, 'Richmond Valley Road'), (-74.25, 40.5209)],
        # The north shore
        'Arlington': [(-74.19, 40.655), (-74.166, 40.655), at(south, terrace), at(south, forest), (-74.1666, 40.615),
                      (-74.19, 40.615)],
        'Elm Park': [(-74.1529, 40.65), at(van_name, terrace), at(van_name, forest), (-74.1547, 40.615),
                     (-74.135, 40.615), (-74.135, 40.65)],
        'Livingston': [(-74.1139, 40.65), at('Bement Avenue', terrace), (-74.1131, 40.6377), at(henderson, bard),
                       at(henderson, 'Lafayette Avenue'), (-74.092, 40.641), (-74.092, 40.65)],
        'Randall Manor': [at(henderson, bard), at(henderson, 'Lafayette Avenue'), (-74.093, 40.634), (-74.097, 40.6295),
                          at(forest, bard)],
        'West New Brighton': [(-74.1139, 40.65), at('Bement Avenue', terrace), (-74.1131, 40.6377),
                              at(henderson, bard), at('Castleton Avenue', bard), at(forest, bard), (-74.1058, 40.62),
                              (-74.135, 40.62), (-74.135, 40.65)],
        # The hills and the middle of the island
        'Meiers Corners': [(-74.15, 40.6165), (-74.1265, 40.6165), (-74.1265, 40.604), (-74.15, 40.604)],
        'Sunnyside, Staten Island': [(-74.1196, 40.63), at(slosson, 'Martling Avenue'), at(slosson, victory),
                                     (-74.116, 40.605), (-74.09, 40.605), (-74.09, 40.63)],
        'Emerson Hill': [(-74.106, 40.62), (-74.106, 40.6065), (-74.0985, 40.603), (-74.085, 40.603), (-74.085, 40.62)],
        'Grasmere': [(-74.0835, 40.612), (-74.0855, 40.603), (-74.089, 40.5995), (-74.096, 40.59), (-74.06, 40.59),
                     (-74.06, 40.612)],
        'Heartland Village': [(-74.17, 40.6), (-74.17, 40.5905), at(richmond, rich_hill), at(foresthill, rich_hill),
                              (-74.14, 40.58), (-74.14, 40.6)],
        'Travis': [(-74.215, 40.5965), (-74.17, 40.5965), (-74.17, 40.57), (-74.215, 40.57)],
    }


# --- Putting it together ------------------------------------------------------

def neighborhoods(posters, geojson, roads, land, water):
    known = {}
    for f in json.loads(Path(geojson).read_text())['features']:
        p, g = f['properties'], make_valid(shape(f['geometry'])).buffer(0)
        name = RENAME.get(p['neighborhood'], p['neighborhood'])
        k = (BOROUGH.get(name, p['borough']), name)
        known[k] = known[k].union(g) if k in known else g

    known['Queens', 'Forest Park'] = known['Queens', 'Forest Park'].intersection(FOREST_PARK)
    borough = {n: b for b, n in known}
    assert len(borough) == len(known), 'two boroughs share a neighborhood name'
    out = {n: known[b, n] for n, b in borough.items() if key(n) in posters}
    # Pediacities leaves off the island's north end.
    island = next(p for p in polys(land) if p.intersects(out['Roosevelt Island'].representative_point()))
    out['Roosevelt Island'] = known['Manhattan', 'Roosevelt Island'] = island

    taken = unary_union([known[borough[n], n] for n in WHOLE])
    cuts = {}
    for b, shapes in (('Manhattan', drawn_manhattan(Grid(roads, MANHATTAN).at)),
                      ('Brooklyn', drawn_brooklyn(Grid(roads, BROOKLYN).at)),
                      ('Bronx', drawn_bronx(Grid(roads, BRONX).at)),
                      ('Queens', drawn_queens(Grid(roads, QUEENS).at)),
                      ('Staten Island', drawn_staten_island(Grid(roads, STATEN_ISLAND).at))):
        for name, corners in shapes.items():
            assert key(name) in posters, f'no poster for {name}'
            borough[name] = b
            cuts[name] = Polygon(corners).buffer(0).difference(taken)
            if name in ONLY_FROM:
                cuts[name] = cuts[name].intersection(unary_union([known[b, n] for n in ONLY_FROM[name]]))
            taken = taken.union(cuts[name])
    out = {n: (g if n in WHOLE else g.difference(taken)) for n, g in out.items()}
    for name, cut in cuts.items():
        out[name] = out[name].union(cut) if name in out else cut
    for name, into in ABSORB.items():
        assert key(name) not in posters, f'{name} has a poster now; take it out of ABSORB'
        out[into] = out[into].union(known[borough[name], name].difference(unary_union(list(out.values()))))

    missing = posters - {key(n) for n in out}
    assert not missing, f'no boundary for {missing}; add it to RENAME or a drawn_ function'

    # Cutting leaves slivers along streets the two sources place differently.
    # Shave them off, then hand each to the neighbor it shares most edge with.
    out = {n: g.intersection(land).difference(water) for n, g in out.items()}
    r = 0.045 / KY
    bits = []
    for n, g in out.items():
        core = g.buffer(-r).buffer(r * 1.5, join_style='mitre').intersection(g)
        keep = [p for p in polys(core) if km2(p) > .02]
        bits += [p for p in polys(g.difference(unary_union(keep))) if km2(p) > 5e-5]
        out[n] = unary_union(keep)
    for p in bits:
        near = p.buffer(2e-6)
        shared = {n: near.intersection(g).area for n, g in out.items()}
        best = max(shared, key=shared.get)
        if shared[best]:
            out[best] = unary_union([out[best], near]).buffer(0)

    # The name goes on the neighborhood itself, not on what it absorbed.
    extra = unary_union([known[borough[n], n] for n in ABSORB])
    labels = {n: shapely.maximum_inscribed_circle(g.difference(extra), 1e-5).coords[0] for n, g in out.items()}
    return out, borough, labels


def rounded(g, digits=5):
    m = mapping(g)
    trim = lambda c: [round(v, digits) for v in c] if isinstance(c[0], float) else [trim(x) for x in c]
    return {'type': m['type'], 'coordinates': trim(m['coordinates'])}


def main(poster_dir, pbf, geojson):
    files = {key(p.stem): p for p in sorted(Path(poster_dir).glob('*.png'))}
    coast, roads, parks, water = read_osm(pbf)
    land = land_from(coast)
    water = unary_union([w for w in water if km2(w) > .03])
    hoods, borough, labels = neighborhoods(set(files), geojson, roads, land, water)

    names = sorted(hoods, key=str.lower)
    shapes = shapely.coverage_simplify([hoods[n] for n in names], 0.00008)
    features = []
    for name, g in zip(names, shapes):
        features.append({
            'type': 'Feature',
            'properties': {'slug': slug(name), 'name': name, 'borough': borough[name], 'label': [round(v, 5) for v in labels[name]], 'km2': round(km2(g), 2)},
            'geometry': rounded(shapely.MultiPolygon(polys(g))),
        })
    (ROOT / 'src/data/nyc-posters.json').write_text(
        json.dumps({'type': 'FeatureCollection', 'features': features}, separators=(',', ':')) + '\n')

    # The base map. Side streets only where there are posters to zoom in on.
    inside = unary_union(list(hoods.values())).buffer(0.0005)
    shapely.prepare(inside)
    lines = defaultdict(list)
    for kind, _, nodes, tunnel in roads:
        line = LineString([(x, y) for _, x, y in nodes])
        if tunnel:
            continue
        if kind in MAJOR:
            lines['major'].append(line)
        elif inside.intersects(line):
            lines['minor'].append(line)
    ground = land.difference(water).simplify(0.00012)
    ground = unary_union([p for p in polys(ground) if km2(p) > .003])
    base = {
        # Water is everything in the box that land then covers. Water as its own
        # shape, with every island a hole in it, is too much for MapLibre to fill.
        'water': CITY.union(SEA),
        'land': ground,
        'park': shapely.MultiPolygon(polys(
            unary_union([p for p in parks if km2(p) > .02]).intersection(land).difference(water).simplify(0.0001))),
        'major': linemerge(lines['major']).simplify(0.0001),
        'minor': linemerge(lines['minor']).simplify(0.00005),
    }
    (ROOT / 'public/data/nyc-posters-base.json').write_text(json.dumps({
        'type': 'FeatureCollection',
        'features': [{'type': 'Feature', 'properties': {'kind': k}, 'geometry': rounded(g, 5 if k == 'minor' else 4)}
                     for k, g in base.items()],
    }, separators=(',', ':')) + '\n')

    out = ROOT / 'public/nyc-posters'
    out.mkdir(exist_ok=True)
    for name in names:
        save_signed(Image.open(files[key(name)]), out / f'{slug(name)}.webp')
    print(f'{len(names)} neighborhoods')


if __name__ == '__main__':
    main(*sys.argv[1:4])
