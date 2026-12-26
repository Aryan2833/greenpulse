"""Turn the scored grid into the small files the map reads: data/data.js and four pictures."""
import json
from datetime import date

import numpy as np
import shapely
from PIL import Image
from pyproj import Transformer
from rasterio.features import rasterize, shapes
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds
from scipy import ndimage as ni
from shapely.geometry import shape

from common import BBOX, CACHE, CRS, HEIGHT, OUT, TRANSFORM, WARDS, WIDTH, load
from importlib import import_module

score = import_module("3_score")
table, utm, around, MIN_PIXELS = score.table, score.utm, score.around, score.MIN_PIXELS
to_ll = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)

L = {n: load(n) for n in ("plantable", "trees", "people_500", "canopy_300", "heat_100", "no2", "ward",
                          "crop", "residents", "river", "industrial")}
inside = (L["ward"] > 0) & ~L["river"]


def rank(a, flip=False):
    """0 to 100: the share of the city this place beats on this measure."""
    steps = np.percentile(a[inside], np.arange(101))
    r = np.interp(a, steps, np.arange(101))
    return 100 - r if flip else r


F = {"heat": rank(L["heat_100"]), "shade": rank(L["canopy_300"], True),
     "people": rank(L["people_500"])}
AIR = rank(L["no2"])  # shown on the map, but not part of the tree score: trees hardly change this gas


def rings(geom, tol=6, digits=5):
    """Outer rings as [[lat, lon], ...], thinned."""
    g = shapely.simplify(geom, tol)
    out = []
    for p in getattr(g, "geoms", [g]):
        x, y = to_ll.transform(*np.array(p.exterior.coords).T)
        out.append([[round(float(b), digits), round(float(a), digits)] for a, b in zip(x, y)])
    return out


# ---------- place names
areas, area_g = table("areas")
fix = {"Sahijpur boga": "Saijpur Bogha", "DaniLimda": "Danilimda", "vejalpur": "Vejalpur", "Ramol -Jantanagar": "Ramol",
       "Jantanagar -Ramol": "Ramol", "Sahpur Chakla": "Shahpur", "Ambavadi / kubernagar": "Kubernagar",
       "Historic City of Ahmadabad": "Old city", "Mehmdabad - Khokhra": "Khokhra", "હાથીજણ": "Hathijan",
       "ઓગણજ": "Ognaj", "Narol gam": "Narol", "Rajpur Gomtipur": "Gomtipur", "Rambag": "Rambaug",
       "Karmachari Nagar": "Karmachari Nagar", "Bhagwat Nagar": "Bhagwat Nagar", "Shah E Alam Roza": "Shah Alam",
       "Nirnay Nagar": "Nirnaynagar", "ShrenikBhai Plaza": None, "Pride Heritage Villas": None, "Ankur": "Ankur",
       "Krishnakunj Society": None, "Quresh Nagar Society": None, "Dalal Colony": None, "Ahmedabad": None,
       "Bhavna colony": None, "Mother Teresa Square": None, "Rabari Colony": None, "D-cabin": "D Cabin", "Bhagvat": None}
places = {}
for n, g in zip(areas["name"], area_g):
    n = fix.get(n, n)
    if n and n.isascii() and n not in places:
        places[n] = shapely.centroid(g)
place_names = list(places)
place_xy = np.array([[p.x, p.y] for p in places.values()])

# ---------- mapped land each site may sit in
lu, lu_g = table("land_use")
KINDS = {"park": "park", "garden": "park", "recreation_ground": "park", "playground": "park",
         "school": "campus", "college": "campus", "university": "campus", "education": "campus", "hospital": "campus",
         "industrial": "industry", "commercial": "business", "retail": "business",
         "greenfield": "greenfield", "brownfield": "greenfield"}
CODE = {k: i + 1 for i, k in enumerate(dict.fromkeys(KINDS.values()))}
order = {k: i for i, k in enumerate(["industry", "business", "greenfield", "campus", "park"])}
marked = sorted([(order[KINDS[c]], CODE[KINDS[c]], i) for i, c in enumerate(lu["class"])
                 if c in KINDS and shapely.get_dimensions(lu_g[i]) == 2])
kind_grid = rasterize([(lu_g[i], code) for _, code, i in marked], (HEIGHT, WIDTH), transform=TRANSFORM, dtype="uint8")
name_grid = rasterize([(lu_g[i], i + 1) for _, _, i in marked], (HEIGHT, WIDTH), transform=TRANSFORM, dtype="int32")
farm_near = around(L["crop"], 300)
river_far = ni.distance_transform_edt(~L["river"]) * 10

# ---------- sites
lab, _ = ni.label(L["plantable"])
size = np.bincount(lab.ravel())
keep = size >= MIN_PIXELS
keep[0] = False
lab[~keep[lab]] = 0
ids = np.flatnonzero(keep)
mean = {k: ni.mean(v, lab, ids) for k, v in dict(
    F, dheat=L["heat_100"], canopy=L["canopy_300"], ppl=L["people_500"], no2=L["no2"],
    crop=L["crop"].astype(float), farm=farm_near).items()}
near_river = ni.minimum(river_far, lab, ids)
mode = lambda a: [int(np.bincount(a[s][lab[s] == i]).argmax()) for i, s in zip(ids, boxes)]
all_boxes = ni.find_objects(lab)
boxes = [all_boxes[i - 1] for i in ids]
wards_of, kinds_of, names_of = mode(L["ward"]), mode(kind_grid), mode(name_grid)
geoms = {}
for g, v in shapes(lab.astype("int32"), mask=lab > 0, connectivity=4, transform=TRANSFORM):
    geoms.setdefault(int(v), []).append(shape(g))

decode = {v: k for k, v in CODE.items()}
sites = []
for n, i in enumerate(ids):
    g = shapely.union_all(geoms[int(i)])
    pt = shapely.point_on_surface(g)
    x, y = to_ll.transform(pt.x, pt.y)
    d = np.hypot(*(place_xy - [pt.x, pt.y]).T)
    kind = decode.get(kinds_of[n], "open")
    if mean["crop"][n] > 0.5 and mean["farm"][n] > 0.4 and kind == "open":
        kind = "farm"
    title = lu["name"][names_of[n] - 1] if names_of[n] and kind in ("park", "campus") else None
    sites.append(dict(
        # The id comes from the location. A refresh can shift it a little, so the page also matches saved plots by distance
        id=f"{int(round(y * 1e4)) % 100000:05d}{int(round(x * 1e4)) % 100000:05d}",
        lat=round(y, 5), lon=round(x, 5), ha=round(size[i] / 100, 2), ward=wards_of[n], kind=kind,
        near=place_names[int(d.argmin())], name=title, river=bool(near_river[n] <= 150),
        f=[int(round(mean[k][n])) for k in ("people", "heat", "shade")],
        ppl=int(round(mean["ppl"][n], -2)), dt=round(float(mean["dheat"][n]), 1),
        can=int(round(mean["canopy"][n])), g=rings(g)))
assert len({s["id"] for s in sites}) == len(sites), "two sites share an id"

WARD_NAMES = {"Kubernagr": "Kubernagar", "Baherampura": "Behrampura", "Shahibag": "Shahibaug", "Dariyapur": "Dariapur",
              "Chandlodia": "Chandlodiya", "Ghatlodia": "Ghatlodiya", "S.P.Stadium": "S. P. Stadium", "New Wadaj": "Nava Vadaj",
              "Thakkarbapanagar": "Thakkar Bapanagar", "Saraspur-Rakhiyal": "Saraspur Rakhial",
              "Bhaipura Hatkeshwar": "Bhaipura Hatkeshwar"}

# ---------- wards, as felt by the average resident
wards = []
res = L["residents"]
open_site = np.zeros(size.size, bool)
open_site[[i for i, s in zip(ids, sites) if s["kind"] != "farm"]] = True
for n, f in enumerate(WARDS["features"], 1):
    m = L["ward"] == n
    w = res[m] / res[m].sum()
    name = f["properties"]["Name"].split(" ", 1)[1].title()
    felt = lambda a: float((a[m] * w).sum())
    wards.append(dict(n=n, no=int(f["properties"]["Name"].split()[0]), name=WARD_NAMES.get(name, name), km2=round(m.sum() / 1e4, 1),
                      f=[int(round(felt(F[k]))) for k in ("people", "heat", "shade")],
                      dt=round(felt(L["heat_100"]), 1), can=round(float(L["trees"][m].mean() * 100), 1),
                      open=round(float(open_site[lab[m]].sum() / 100), 1),
                      g=rings(shapely.make_valid(score.ward_shapes[n - 1]) if score.ward_shapes[n - 1].geom_type == "Polygon"
                              else shapely.union_all([p for p in shapely.get_parts(score.ward_shapes[n - 1]) if p.geom_type == "Polygon"]), 15)))

# ---------- main roads, so the map can be read without an outside map service
ro, ro_g = table("roads")
main = np.isin(ro["class"], ["trunk", "primary", "motorway"])
city = shapely.buffer(shapely.union_all(score.ward_shapes), 1500)
merged = shapely.line_merge(shapely.union_all(shapely.intersection(ro_g[main], city)))
lines = [np.array(l.coords) for l in shapely.get_parts(shapely.simplify(merged, 12)) if l.geom_type == "LineString" and l.length > 60]
roads = [[[round(float(b), 4), round(float(a), 4)] for a, b in zip(*to_ll.transform(*c.T))] for c in lines]

# ---------- pictures
box = transform_bounds("EPSG:4326", "EPSG:3857", *BBOX)
W3 = 2800
H3 = int(W3 * (box[3] - box[1]) / (box[2] - box[0]))


def warp(a, w, h, how=Resampling.bilinear):
    out = np.zeros((h, w), "float32")
    reproject(a.astype("float32"), out, src_transform=TRANSFORM, src_crs=CRS, dst_transform=from_bounds(*box, w, h),
              dst_crs="EPSG:3857", resampling=how)
    return out


for name, rgb in (("satellite", load("rgb")), ("satellite_2025", load("rgb_2025"))):
    photo = np.stack([warp(rgb[..., b], W3, H3, Resampling.cubic) for b in range(3)], -1)
    photo = 255 * np.clip(photo / 200, 0, 1) ** 0.85
    Image.fromarray(photo.astype("uint8")).save(OUT / f"{name}.webp", quality=74, method=4)

RAMPS = {  # dark low end so the need reads as the bright end over the photo
    "heat": ["#2b5c8a", "#8fb8c9", "#f3e3b3", "#ee8a3c", "#b3201f"],
    "shade": ["#0f5a34", "#5fa35a", "#d9d9a3", "#c98f4e", "#7a4321"],
    "people": ["#f4efe6", "#d9c2d6", "#b088bd", "#7d4a9e", "#46176b"],
    "air": ["#eef0e4", "#d8cda2", "#b89c5e", "#86663a", "#4b3423"],
}
in3 = warp((L["ward"] > 0) * 255., W3 // 4, H3 // 4) > 127
for k, ramp in RAMPS.items():
    grid = AIR if k == "air" else F[k]
    stops = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in ramp], float)
    v = warp(ni.uniform_filter(grid.astype("float32"), 5), W3 // 4, H3 // 4) / 100
    px = np.stack([np.interp(v, np.linspace(0, 1, 5), stops[:, c]) for c in range(3)] + [in3 * 255.], -1)
    Image.fromarray(px.astype("uint8")).save(OUT / f"{k}.webp", quality=80, method=6)

pct = lambda a, q: float(np.percentile(a[inside], q))
data = dict(
    built=date.today().isoformat(), bounds=[[BBOX[1], BBOX[0]], [BBOX[3], BBOX[2]]], sites=sites, wards=wards, roads=roads,
    places=[dict(n=n, lat=round(to_ll.transform(p.x, p.y)[1], 4), lon=round(to_ll.transform(p.x, p.y)[0], 4)) for n, p in places.items()],
    stations=json.loads((CACHE / "stations.json").read_text()),
    city=dict(trees=round(float(L["trees"][L["ward"] > 0].mean() * 100), 1), km2=round(float((L["ward"] > 0).sum() / 1e4)),
              can=round(pct(L["canopy_300"], 50))))
(OUT / "data.js").write_text("const GP = " + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")

if __name__ == "__main__":
    import collections
    print("sites", len(sites), collections.Counter(s["kind"] for s in sites), "roads", len(roads))
