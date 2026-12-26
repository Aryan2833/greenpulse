"""Shared grid and helpers. Every layer is put on one 10 m grid (UTM zone 43N) around the city."""
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "cache"
OUT = ROOT / "data"
CACHE.mkdir(exist_ok=True)
OUT.mkdir(exist_ok=True)

WARDS = json.loads((ROOT / "pipeline" / "wards.geojson").read_text())
BBOX = (72.440, 22.905, 72.710, 23.149)  # west, south, east, north, a little wider than the wards
CRS = "EPSG:32643"
RES = 10

_w, _s, _e, _n = transform_bounds("EPSG:4326", CRS, *BBOX)
X0, Y1 = np.floor(_w / RES) * RES, np.ceil(_n / RES) * RES
WIDTH, HEIGHT = int((_e - X0) // RES) + 1, int((Y1 - _s) // RES) + 1
TRANSFORM = from_origin(X0, Y1, RES, RES)

GDAL_ENV = dict(
    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
    AWS_NO_SIGN_REQUEST="YES",
    GDAL_HTTP_MAX_RETRY="4",
    GDAL_HTTP_RETRY_DELAY="1",
)


def read(url, band=1, resampling=Resampling.bilinear):
    """Read one band of a remote raster straight onto the city grid. No data becomes NaN."""
    with rasterio.Env(**GDAL_ENV), rasterio.open(url) as src:
        nodata = src.nodata if src.nodata is not None else 0
        with WarpedVRT(src, crs=CRS, transform=TRANSFORM, width=WIDTH, height=HEIGHT,
                       resampling=resampling, src_nodata=nodata, nodata=nodata) as vrt:
            a = vrt.read(band).astype("float32")
    a[a == nodata] = np.nan
    return a


def save(name, a):
    np.save(CACHE / f"{name}.npy", a)


def load(name):
    return np.load(CACHE / f"{name}.npy")
