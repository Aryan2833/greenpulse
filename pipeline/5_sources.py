"""Likely pollution sources an NGO can check on foot: newly cleared ground, industrial areas and the dump.

Newly cleared ground is land that turned green after last year's monsoon but stayed bare after this year's.
Rain greens any open soil here, so ground that stays bare has been dug up, built on or used as a dump.
"""
import json
from importlib import import_module

import numpy as np
import pyarrow.parquet as pq
import shapely
from rasterio.features import shapes
from scipy import ndimage as ni
from shapely.geometry import shape

from common import CACHE, OUT, TRANSFORM, load

ex = import_module("4_export")
score, to_ll, rings = ex.score, ex.to_ll, ex.rings
people = load("people_500")
MIN_HA = 0.3

# ---------- schools and hospitals
SCHOOL = {"school", "preschool", "elementary_school", "high_school", "middle_school", "public_school", "private_school",
          "religious_school", "day_care_preschool", "child_care_and_day_care", "college_university"}
HOSPITAL = {"hospital", "childrens_hospital", "public_health_clinic"}
t = pq.read_table(CACHE / "places.parquet").to_pydict()
xy = score.utm(np.array(shapely.from_wkb(t["wkb"]), dtype=object))
care, seen = [], {}
city = shapely.buffer(shapely.union_all(score.ward_shapes), 500)
shapely.prepare(city)
for name, kind, conf, p in sorted(zip(t["name"], t["kind"], t["confidence"], xy), key=lambda r: -(r[2] or 0)):
    k = 1 if kind in SCHOOL else 2 if kind in HOSPITAL else 0
    if not k or not name or (conf or 0) < 0.7 or not city.contains(p):
        continue
    word = "".join(c for c in name.lower() if c.isalnum())[:8]
    if any(np.hypot(p.x - a, p.y - b) < 150 for a, b in seen.get((k, word), [])):
        continue  # the same place listed twice
    seen.setdefault((k, word), []).append((p.x, p.y))
    lon, lat = to_ll.transform(p.x, p.y)
    care.append([round(lat, 5), round(lon, 5), k, name[:60]])

# ---------- newly cleared ground
new = (load("green_2025") > 0.35) & (load("green_2026") < 0.2) & (score.ward > 0)
new &= ~(score.water | score.pond | score.river_bed | score.airport | score.roads)
new = ni.binary_closing(ni.binary_opening(new, np.ones((3, 3))), np.ones((3, 3)))
lab, n = ni.label(new)
size = np.bincount(lab.ravel())
found = [("dust", shapely.union_all([shape(g) for g, v in shapes(lab[b].astype("int32"), mask=lab[b] == i,
          transform=TRANSFORM * TRANSFORM.translation(b[1].start, b[0].start))]))
         for i, b in enumerate(ni.find_objects(lab), 1) if size[i] >= MIN_HA * 100]

# Keep only ground that also looks it: clearly lighter than last December, and lighter than most of the city.
# This drops shaded gardens and wet plots, and ground that was already bare a year ago.
def look(rgb):
    red = (np.clip(rgb[..., 0] / 200, 0, 1) ** 0.85).astype("float32")
    return red / np.median(red)


was, now = look(load("rgb_2025")), look(load("rgb"))


def lighter(g):
    m = score.burn([g], touched=False) > 0
    return now[m].mean() >= 1.1 and now[m].mean() / was[m].mean() >= 1.05


before = len(found)
found = [f for f in found if lighter(f[1])]
print("cleared ground kept", len(found), "of", before)

# ---------- industrial areas and the dump, from the open map
wards = shapely.union_all(score.ward_shapes)
blocks = shapely.buffer(shapely.union_all(shapely.buffer(score.lu_where("industrial", "works"), 40)), -40)
found += [("industry", p) for p in shapely.get_parts(shapely.intersection(blocks, wards)) if p.area >= 5e4]
found += [("dump", p) for p in shapely.get_parts(shapely.union_all(score.lu_where("landfill")))]

sources = []
for kind, g in found:
    pt = shapely.point_on_surface(g)
    x, y = to_ll.transform(pt.x, pt.y)
    col, row = (int(v) for v in ~TRANSFORM * (pt.x, pt.y))
    near = ex.place_names[int(np.hypot(*(ex.place_xy - [pt.x, pt.y]).T).argmin())]
    ward = int(score.ward[row, col]) or int(shapely.distance(score.ward_shapes, pt).argmin()) + 1
    sources.append(dict(id=f"{int(round(y * 1e4)) % 100000:05d}{int(round(x * 1e4)) % 100000:05d}", kind=kind, near=near,
                        lat=round(y, 5), lon=round(x, 5), ha=round(g.area / 1e4, 1), ward=ward,
                        ppl=int(round(float(people[row, col]), -2)), g=rings(g)))
assert len({s["id"] for s in sources}) == len(sources)
(OUT / "sources.js").write_text("const SRC = " + json.dumps(dict(sources=sources, care=care), separators=(",", ":"), ensure_ascii=False) + ";\n")
import collections
print(collections.Counter(s["kind"] for s in sources), "schools", sum(c[2] == 1 for c in care), "hospitals", sum(c[2] == 2 for c in care))
