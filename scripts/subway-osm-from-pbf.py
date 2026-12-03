# Offline stand-in for the Overpass query in generate-subway-geo.mjs, for when
# the public Overpass servers are down: reads an OSM extract (.osm.pbf, e.g.
# https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf) and writes the
# same `out geom` JSON the query returns. Needs `pip install osmium`.
#
#   python scripts/subway-osm-from-pbf.py NewYork.osm.pbf tmp/subway-osm.json
#   SUBWAY_OSM=tmp/subway-osm.json node scripts/generate-subway-geo.mjs
import json
import sys

import osmium

NETWORKS = {"NYC Subway", "Staten Island Railway"}

src, out = sys.argv[1], sys.argv[2]


class Routes(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.rels = []

    def relation(self, r):
        t = dict(r.tags)
        if t.get("type") == "route" and t.get("route") == "subway" and t.get("network") in NETWORKS:
            members = [{"type": m.type, "ref": m.ref, "role": m.role} for m in r.members]
            self.rels.append({"type": "relation", "id": r.id, "tags": t, "members": members})


class Ways(osmium.SimpleHandler):
    def __init__(self, want):
        super().__init__()
        self.want, self.geom = want, {}

    def way(self, w):
        if w.id in self.want:
            self.geom[w.id] = [{"lat": round(n.location.lat, 7), "lon": round(n.location.lon, 7)} for n in w.nodes if n.location.valid()]


routes = Routes()
routes.apply_file(src)
want = {m["ref"] for r in routes.rels for m in r["members"] if m["type"] == "w"}
ways = Ways(want)
ways.apply_file(src, locations=True)

for r in routes.rels:
    for m in r["members"]:
        if m["type"] == "w":
            m["type"] = "way"
            m["geometry"] = ways.geom.get(m["ref"], [])
        else:
            m["type"] = {"n": "node", "r": "relation"}[m["type"]]

with open(out, "w") as f:
    json.dump({"elements": routes.rels}, f)

print(f"{len(routes.rels)} routes, {len(ways.geom)} ways -> {out}")
