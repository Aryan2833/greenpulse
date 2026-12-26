"""Find open ground that could take trees, and measure how much each place needs them."""
import numpy as np
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer
from rasterio.features import rasterize
from scipy import ndimage as ni
from shapely.geometry import shape

from common import BBOX, CACHE, CRS, HEIGHT, OUT, TRANSFORM, WARDS, WIDTH, load, save

to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
to_ll = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
WARD_PEOPLE = 5577940 / 48  # 2011 census. The 48 wards were drawn to hold about equal numbers.
MIN_PIXELS = 20             # 0.2 ha


def utm(geoms):
    return shapely.transform(geoms, lambda p: np.column_stack(to_utm.transform(p[:, 0], p[:, 1])))


def table(name):
    t = pq.read_table(CACHE / f"{name}.parquet").to_pydict()
    g = np.array(shapely.from_wkb(t.pop("wkb")), dtype=object)
    keep = shapely.area(shapely.envelope(g)) < 1  # drops an ocean-sized shape whose box crosses the date line
    return {k: np.array(v, dtype=object)[keep] for k, v in t.items()}, utm(g[keep])


def burn(geoms, touched=True, values=None):
    items = [(g, 1 if values is None else v) for g, v in zip(geoms, values if values is not None else geoms) if not g.is_empty]
    if not items:
        return np.zeros((HEIGHT, WIDTH), "int32")
    return rasterize(items, (HEIGHT, WIDTH), transform=TRANSFORM, all_touched=touched, dtype="int32")


def around(a, metres):
    """Average of the surroundings within a radius."""
    r = int(metres / 10)
    # Three box passes are a close, fast stand-in for a round window
    size = max(3, int(round(2 * r / np.sqrt(3))) | 1)
    out = a.astype("float32")
    for _ in range(3):
        out = ni.uniform_filter(out, size, mode="nearest")
    return out


# ---------- base layers
nov, dec, may, cover = (load(n) for n in ("ndvi_nov", "ndvi_dec", "ndvi_may", "worldcover"))
heat, ndwi = load("heat"), load("ndwi_max")

ward_shapes = utm(np.array([shapely.make_valid(shape(f["geometry"])) for f in WARDS["features"]], dtype=object))
ward_names = [f["properties"]["Name"] for f in WARDS["features"]]
ward = burn(ward_shapes, False, range(1, 49))

lu, lu_g = table("land_use")
wa, wa_g = table("water")
ro, ro_g = table("roads")
inf, inf_g = table("infrastructure")
_, bu_g = table("buildings")
is_area = shapely.get_dimensions(lu_g) == 2


def lu_where(*names):
    return lu_g[is_area & (np.isin(lu["class"], names) | np.isin(lu["subtype"], names))]


buildings = burn(bu_g) > 0
built_share = rasterize(((g, 1) for g in bu_g), (HEIGHT, WIDTH), transform=TRANSFORM, dtype="uint8")

# ---------- ground that is off limits
ROAD_HALF_WIDTH = {"motorway": 25, "trunk": 20, "primary": 14, "secondary": 10, "tertiary": 7}
half = np.array([12 if s == "rail" else ROAD_HALF_WIDTH.get(c, 4) for s, c in zip(ro["subtype"], ro["class"])])
roads = burn(shapely.buffer(ro_g, half)) > 0
water_lines = shapely.get_dimensions(wa_g) == 1
river = np.isin(wa["class"], ["river"])
water = burn(np.concatenate([shapely.buffer(wa_g[~water_lines], 10), shapely.buffer(wa_g[water_lines], 12)])) > 0
water |= cover == 80
# Ponds that fill in the monsoon and look like bare ground by December
pond = ni.binary_opening((ndwi > 0) & ~buildings, np.ones((3, 3)))
pond = ni.binary_dilation(pond, iterations=2)
river_bed = burn(shapely.buffer(wa_g[river], 60)) > 0
strips = np.isin(inf["class"], ["runway", "taxiway"])
airport = burn([shapely.convex_hull(shapely.union_all(inf_g[strips])).buffer(200)]) > 0
print("airport strips", strips.sum(), "ha", airport.sum() / 100)
no_go = burn(np.concatenate([shapely.buffer(lu_where(
    "military", "railway", "cemetery", "pitch", "track", "stadium", "farmland", "farmyard",
    "plant_nursery", "zoo", "theme_park", "works", "construction", "golf_course"), 5),
    shapely.buffer(inf_g[np.isin(inf["class"], ["substation", "parking", "storage_tank"])], 5)])) > 0
no_go |= burn(shapely.buffer(lu_where("landfill"), 350)) > 0  # the map outlines only part of the Pirana dump
power = burn(shapely.buffer(inf_g[inf["class"] == "power_line"], 15)) > 0
industrial = burn(lu_where("industrial", "works"), False) > 0

# ---------- open ground that could take trees
trees = (may > 0.35) | ((cover == 10) & (may > 0.25))
soil = (nov > 0.14)                                   # rain turns soil green; concrete stays grey
bare_now = (dec < 0.38) & (may < 0.24) & (nov < 0.55)  # not already planted, not a watered crop
open_cover = np.isin(cover, [20, 30, 60])
crop_cover = cover == 40
blocked = buildings | roads | water | pond | river_bed | airport | no_go | power | trees | (ward == 0)
plantable = (open_cover | crop_cover) & soil & bare_now & ~blocked
plantable = ni.binary_opening(plantable, np.ones((3, 3)))

# ---------- need, on every 10 m square
homes = built_share.astype("float32") * ~industrial
residents = np.zeros((HEIGHT, WIDTH), "float32")      # people per 10 m square
for i in range(1, 49):
    m = ward == i
    residents[m] = homes[m] / homes[m].sum() * WARD_PEOPLE
people_500 = around(residents, 500) * np.pi * 50 ** 2  # people within about 500 m
canopy_300 = around(trees, 300) * 100                  # % tree cover within about 300 m
heat_100 = around(heat, 100)
coarse = np.load(CACHE / "no2_coarse.npy")
pad = 0.15
cols, rows = np.meshgrid(np.arange(WIDTH) + .5, np.arange(HEIGHT) + .5)
lon, lat = to_ll.transform(TRANSFORM.c + cols * 10, TRANSFORM.f - rows * 10)
gx = (lon - (BBOX[0] - pad)) / (BBOX[2] - BBOX[0] + 2 * pad) * 60 - .5
gy = ((BBOX[3] + pad) - lat) / (BBOX[3] - BBOX[1] + 2 * pad) * 60 - .5
no2 = ni.map_coordinates(ni.gaussian_filter(coarse, 2), [gy, gx], order=1, mode="nearest").astype("float32")

for n, a in dict(plantable=plantable, trees=trees, people_500=people_500, canopy_300=canopy_300,
                 heat_100=heat_100, no2=no2, ward=ward, crop=crop_cover, residents=residents,
                 river=river_bed | water, industrial=industrial,
                 lon=lon.astype("float32"), lat=lat.astype("float32")).items():
    save(n, a)

if __name__ == "__main__":
    inside = ward > 0
    print("city ha", inside.sum() / 100, "tree %", round(trees[inside].mean() * 100, 1),
          "built %", round(buildings[inside].mean() * 100, 1))
    for label, m in (("open", open_cover), ("crop-like", crop_cover)):
        print("plantable ha", label, (plantable & m).sum() / 100)
    lab, n = ni.label(plantable)
    size = np.bincount(lab.ravel())[1:]
    print("patches", n, "kept", (size >= MIN_PIXELS).sum(), "ha", size[size >= MIN_PIXELS].sum() / 100,
          "largest", np.sort(size)[-12:] / 100)
    for nm, a in dict(people=people_500, canopy=canopy_300, heat=heat_100, no2=no2).items():
        print(nm, np.percentile(a[inside], [2, 25, 50, 75, 98]).round(1))
