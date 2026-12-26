"""Pull buildings, land use, roads, water and place names for the city from Overture Maps (open data)."""
import sys

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.parquet as pq
import s3fs

from common import BBOX, CACHE

RELEASE = "2026-12-16.0"
W, S, E, N = BBOX
THEMES = {
    "buildings": "buildings/type=building",
    "land_use": "base/type=land_use",
    "water": "base/type=water",
    "roads": "transportation/type=segment",
    "infrastructure": "base/type=infrastructure",
    "places": "places/type=place",
    "areas": "divisions/type=division",
}

s3 = s3fs.S3FileSystem(anon=True, client_kwargs={"region_name": "us-west-2"})
box = ((pc.field("bbox", "xmin") < E) & (pc.field("bbox", "xmax") > W)
       & (pc.field("bbox", "ymin") < N) & (pc.field("bbox", "ymax") > S))

for name in sys.argv[1:] or THEMES:
    data = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={THEMES[name]}/", filesystem=s3, format="parquet")
    cols = {"id": pc.field("id"), "wkb": pc.field("geometry")}
    for c in ("subtype", "class"):
        if c in data.schema.names:
            cols[c] = pc.field(c)
    if "names" in data.schema.names:
        cols["name"] = pc.field("names", "primary")
    if name == "places":
        cols["kind"] = pc.field("taxonomy", "primary")
        cols["confidence"] = pc.field("confidence")
    table = data.to_table(columns=cols, filter=box)
    pq.write_table(table.replace_schema_metadata(None), CACHE / f"{name}.parquet")
    print(name, table.num_rows, flush=True)
