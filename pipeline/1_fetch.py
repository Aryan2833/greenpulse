"""Download every open dataset GreenPulse uses. No keys or accounts needed.

    python pipeline/1_fetch.py            all layers
    python pipeline/1_fetch.py s2 air     only some
"""
import csv
import gzip
import io
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from common import BBOX, CACHE, GDAL_ENV, load, read, save

# Clear Sentinel-2 days: after the monsoon, early winter, and peak summer.
S2 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/Q/BF"
S2_SCENES = {
    "nov": ["2026/11/S2A_43QBF_20261104_0_L2A", "2026/11/S2C_43QBF_20261112_0_L2A"],
    "dec": ["2026/12/S2B_43QBF_20261207_0_L2A", "2026/12/S2A_43QBF_20261214_0_L2A"],
    "may": ["2026/5/S2C_43QBF_20260516_0_L2A", "2026/5/S2C_43QBF_20260526_0_L2A"],
}
# Clear days soon after three monsoons, to catch ponds and lakes that dry out later in the year
S2_WET = ["2024/10/S2B_43QBF_20241008_0_L2A", "2024/10/S2A_43QBF_20241023_0_L2A", "2025/10/S2B_43QBF_20251013_1_L2A",
          "2026/9/S2A_43QBF_20260925_0_L2A", "2026/10/S2A_43QBF_20261015_0_L2A"]
# Clear May mornings from Landsat 8. The open archive with no login stops in 2021.
LANDSAT = "https://storage.googleapis.com/gcp-public-data-landsat/LC08/01"
LANDSAT_SCENES = [
    "LC08_L1TP_148044_20190512_20190521_01_T1", "LC08_L1TP_148044_20190528_20190605_01_T1",
    "LC08_L1TP_148044_20200514_20200527_01_T1", "LC08_L1TP_149044_20190503_20190508_01_T1",
    "LC08_L1TP_149044_20200505_20200509_01_T1", "LC08_L1TP_149044_20200521_20200527_01_T1",
    "LC08_L1TP_149044_20210508_20210517_01_T1",
]
WORLDCOVER = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N21E072_Map.tif"
S5P = "https://meeo-s5p.s3.eu-central-1.amazonaws.com/"


def get(url):
    return urllib.request.urlopen(url, timeout=60).read()


def s2():
    """Vegetation index for three seasons, and a true colour picture for the map."""
    def ndvi(scene):
        red, nir = read(f"{S2}/{scene}/B04.tif"), read(f"{S2}/{scene}/B08.tif")
        return (nir - red) / np.maximum(nir + red, 1)

    jobs = [(season, s) for season, scenes in S2_SCENES.items() for s in scenes]
    with ThreadPoolExecutor(6) as pool:
        done = list(pool.map(lambda j: ndvi(j[1]), jobs))
        rgb = list(pool.map(lambda b: read(f"{S2}/{S2_SCENES['dec'][1]}/TCI.tif", b), (1, 2, 3)))
    for season in S2_SCENES:
        save(f"ndvi_{season}", np.nanmean([d for d, j in zip(done, jobs) if j[0] == season], axis=0))
    save("rgb", np.nan_to_num(np.stack(rgb, -1)).astype("uint8"))


S2_LAST_YEAR = ["2025/10/S2B_43QBF_20251013_1_L2A", "2025/10/S2B_43QBF_20251023_0_L2A",
                "2025/11/S2A_43QBF_20251109_0_L2A", "2025/12/S2B_43QBF_20251202_0_L2A"]
S2_THIS_YEAR = ["2026/10/S2A_43QBF_20261015_0_L2A", "2026/10/S2B_43QBF_20261028_0_L2A",
                "2026/11/S2C_43QBF_20261112_0_L2A", "2026/12/S2B_43QBF_20261207_0_L2A"]
S2_OLD_PHOTO = "2025/12/S2B_43QBF_20251212_0_L2A"


def change():
    """Greenest each spot got after the monsoon, last year and this year, and last December's photo."""
    def ndvi(scene):
        red, nir = read(f"{S2}/{scene}/B04.tif"), read(f"{S2}/{scene}/B08.tif")
        return (nir - red) / np.maximum(nir + red, 1)

    with ThreadPoolExecutor(8) as pool:
        got = list(pool.map(ndvi, S2_LAST_YEAR + S2_THIS_YEAR))
        rgb = list(pool.map(lambda b: read(f"{S2}/{S2_OLD_PHOTO}/TCI.tif", b), (1, 2, 3)))
    save("green_2025", np.maximum.reduce(got[:4]))
    save("green_2026", np.maximum.reduce(got[4:]))
    save("rgb_2025", np.nan_to_num(np.stack(rgb, -1)).astype("uint8"))


def wet():
    """Highest water index seen after the monsoon. Above zero means standing water."""
    def ndwi(scene):
        green, nir = read(f"{S2}/{scene}/B03.tif"), read(f"{S2}/{scene}/B08.tif")
        return (green - nir) / np.maximum(green + nir, 1)

    with ThreadPoolExecutor(5) as pool:
        save("ndwi_max", np.nanmax(list(pool.map(ndwi, S2_WET)), axis=0))


def heat():
    """How much hotter or cooler each spot is than the city's middle value on clear May mornings."""
    def one(scene):
        base = f"{LANDSAT}/{scene[10:13]}/{scene[13:16]}/{scene}/{scene}"
        mtl = get(f"{base}_MTL.txt").decode()
        v = {k: float(re.search(rf"{k} = (\S+)", mtl)[1]) for k in (
            "RADIANCE_MULT_BAND_10", "RADIANCE_ADD_BAND_10", "K1_CONSTANT_BAND_10", "K2_CONSTANT_BAND_10")}
        rad = read(f"{base}_B10.TIF") * v["RADIANCE_MULT_BAND_10"] + v["RADIANCE_ADD_BAND_10"]
        kelvin = v["K2_CONSTANT_BAND_10"] / np.log(v["K1_CONSTANT_BAND_10"] / rad + 1)
        # Surface emissivity from how green the spot is (Sobrino's NDVI threshold method, simplified)
        green = np.clip((load("ndvi_may") - 0.2) / 0.3, 0, 1) ** 2
        emissivity = 0.965 + 0.022 * green
        surface = kelvin / (1 + 10.895e-6 * kelvin / 0.014388 * np.log(emissivity))
        print("  ", scene, "covers", round(float(np.isfinite(surface).mean()), 3),
              "middle", round(float(np.nanmedian(surface)) - 273.15, 1), "C", flush=True)
        return surface - np.nanmedian(surface)

    with ThreadPoolExecutor(4) as pool:
        layers = [a for a in pool.map(one, LANDSAT_SCENES)]
    save("heat", np.nanmedian(layers, axis=0))


def land():
    save("worldcover", np.nan_to_num(read(WORLDCOVER, resampling=Resampling.nearest)).astype("uint8"))


def air():
    """Average nitrogen dioxide over the last full winter (Nov to Feb) from Sentinel-5P, about 5 km detail."""
    def keys(day):
        q = urllib.parse.urlencode({"list-type": 2, "prefix": f"COGT/OFFL/L2__NO2___/{day:%Y/%m/%d}/"})
        ns = "{http://s3.amazonaws.com/doc/2006-03-01/}"
        names = [k.text for k in ET.fromstring(get(S5P + "?" + q)).iter(ns + "Key")]
        # The satellite passes over Gujarat around 08:00 UTC
        return [n for n in names if n.endswith("PRODUCT_nitrogendioxide_tropospheric_column_4326.tif")
                and "T06" <= re.search(r"NO2____\d{8}(T\d\d)", n)[1] <= "T08"]

    def one(key):
        pad = 0.15
        box = (BBOX[0] - pad, BBOX[1] - pad, BBOX[2] + pad, BBOX[3] + pad)
        try:
            with rasterio.Env(**GDAL_ENV), rasterio.open(S5P + key) as src:
                if not (src.bounds.left < box[0] and src.bounds.right > box[2]):
                    return None
                win = from_bounds(*box, src.transform)
                a = src.read(1, window=win, out_shape=(60, 60)).astype("float64")
                a[(a == (src.nodata or 0)) | (np.abs(a) > 1)] = np.nan
            with rasterio.Env(**GDAL_ENV), rasterio.open(
                    S5P + key.replace("nitrogendioxide_tropospheric_column", "qa_value")) as src:
                qa = src.read(1, window=from_bounds(*box, src.transform), out_shape=(60, 60)).astype("float64")
            if np.nanmax(qa) > 1.5:
                qa = qa / 100
            a[qa < 0.75] = np.nan
            return a if np.isfinite(a).mean() > 0.95 else None
        except rasterio.errors.RasterioError:
            return None

    days = [date(2025, 11, 1) + timedelta(d) for d in range(120)]
    with ThreadPoolExecutor(24) as pool:
        found = [k for ks in pool.map(keys, days) for k in ks]
        grids = [g for g in pool.map(one, found) if g is not None]
    print("   clear passes used:", len(grids), "of", len(found))
    np.save(CACHE / "no2_coarse.npy", np.nanmean(grids, axis=0) * 1e6)


# Government monitors inside the city that OpenAQ archives
STATIONS = {5631: "Maninagar", 6942: "Vatva GIDC"}


def stations():
    """Average PM2.5 over the last 12 months at each ground monitor."""
    end = date.today()
    days = [end - timedelta(d) for d in range(1, 366)]

    def one(job):
        sid, d = job
        url = f"https://openaq-data-archive.s3.amazonaws.com/records/csv.gz/locationid={sid}/year={d:%Y}/month={d:%m}/location-{sid}-{d:%Y%m%d}.csv.gz"
        try:
            rows = csv.DictReader(io.StringIO(gzip.decompress(get(url)).decode()))
        except urllib.error.HTTPError:
            return None  # the monitor sent nothing that day
        rows = [r for r in rows if r["parameter"] == "pm25" and 0 < float(r["value"]) < 900]
        v = [(float(r["value"]), float(r["lat"]), float(r["lon"])) for r in rows]
        # Each reading covers the time before its stamp, which is already Indian time
        hours.extend((sid, d.month, int(r["datetime"][11:13]), float(r["value"])) for r in rows)
        return (d.isoformat(), *np.mean(v, axis=0)) if len(v) >= 18 else None  # at least 18 readings

    hours = []
    out = []
    for sid, name in STATIONS.items():
        with ThreadPoolExecutor(32) as pool:
            got = [r for r in pool.map(one, [(sid, d) for d in days]) if r]
        if got:
            pm = [g[1] for g in got]
            h = np.array([x[1:] for x in hours if x[0] == sid])
            avg = lambda m: round(float(h[m, 2].mean()), 1) if m.sum() >= 40 else None
            out.append(dict(name=name, lat=round(float(got[0][2]), 5), lon=round(float(got[0][3]), 5), pm25=round(float(np.mean(pm)), 1),
                            month=[avg(h[:, 0] == m) for m in range(1, 13)],
                            hour=[avg((h[:, 1] == k) & np.isin(h[:, 0], [11, 12, 1, 2])) for k in range(24)],
                            days=len(got), over60=int(sum(p > 60 for p in pm)), first=got[-1][0], last=got[0][0]))
            print("  ", out[-1])
    (CACHE / "stations.json").write_text(json.dumps(out))


LAYERS = dict(s2=s2, wet=wet, change=change, heat=heat, land=land, air=air, stations=stations)

if __name__ == "__main__":
    for name in sys.argv[1:] or LAYERS:
        print("Fetching", name, flush=True)
        LAYERS[name]()
