#!/usr/bin/env python3
"""Fallback for scripts/fetch-osm.ts when the Overpass API is out of reach.

Reads the same OpenStreetMap features from the public Overture Maps release on
S3 (theme "base" keeps the original OSM tags) and writes data/osm/<id>.geojson
in exactly the format fetch-osm.ts produces.

    pip install pyarrow shapely
    python3 scripts/fetch-overture.py [release]

Overture leaves out golf=hole lines, so hole order comes from data/config.
"""
import datetime
import json
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import box, mapping

ROOT = pathlib.Path(__file__).resolve().parent.parent / "data"
BUCKET = "overturemaps-us-west-2/release"
PAD = 0.003
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
configs = [json.loads(p.read_text()) for p in sorted((ROOT / "config").glob("*.json"))]
boxes = {
    c["id"]: (c["bbox"][0] - PAD, c["bbox"][1] - PAD, c["bbox"][2] + PAD, c["bbox"][3] + PAD) for c in configs
}
TYPES = [
    ("base", "land_use"), ("base", "water"), ("base", "land"), ("base", "infrastructure"),
    ("transportation", "segment"), ("buildings", "building"),
]
KEEP = {
    "golf": None, "waterway": None,
    "leisure": {"golf_course"},
    "natural": {"water", "wood", "scrub", "tree", "tree_row", "wetland", "sand", "beach", "grassland", "heath"},
    "landuse": {"forest", "farmland", "meadow", "grass", "basin", "reservoir"},
    "amenity": {"parking"},
}


def overlaps(a, b):
    return a[0] <= b[2] and a[2] >= b[0] and a[1] <= b[3] and a[3] >= b[1]


def tags_of(row, typ):
    if typ == "building":
        t = {"building": "yes"}
        if row.get("height"):
            t["height"] = str(row["height"])
        return t
    if typ == "segment":
        if row.get("subtype") == "rail":
            return {"railway": "rail"}
        return {"highway": row["class"]} if row.get("subtype") == "road" and row.get("class") else None
    t = dict(row.get("source_tags") or [])
    name = (row.get("names") or {}).get("primary")
    if name:
        t["name"] = name
    ok = any(k in t and (v is None or t[k] in v) for k, v in KEEP.items())
    return t if ok else None


def scan(job):
    typ, path = job
    out = []
    f = pq.ParquetFile(s3.open_input_file(path))
    md = f.metadata
    col = {md.schema.column(i).path: i for i in range(md.num_columns)}
    want = [c for c in ("id", "geometry", "bbox", "subtype", "class", "names", "height", "sources", "source_tags")
            if c in f.schema_arrow.names]
    for g in range(md.num_row_groups):
        stat = {n: md.row_group(g).column(col["bbox." + n]).statistics for n in ("xmin", "ymin", "xmax", "ymax")}
        span = (stat["xmin"].min, stat["ymin"].min, stat["xmax"].max, stat["ymax"].max)
        hits = {n: b for n, b in boxes.items() if overlaps(span, b)}
        if not hits:
            continue
        table = f.read_row_group(g, columns=want)
        bb = table["bbox"].combine_chunks()
        x0, y0, x1, y1 = (pc.struct_field(bb, n) for n in ("xmin", "ymin", "xmax", "ymax"))
        for name, b in hits.items():
            mask = pc.and_(
                pc.and_(pc.less_equal(x0, b[2]), pc.greater_equal(x1, b[0])),
                pc.and_(pc.less_equal(y0, b[3]), pc.greater_equal(y1, b[1])),
            )
            for row in table.filter(mask).to_pylist():
                tags = tags_of(row, typ)
                if not tags:
                    continue
                geom = wkb.loads(row["geometry"])
                if not geom.is_valid:
                    geom = geom.buffer(0)
                geom = geom.intersection(box(*b))
                if geom.is_empty:
                    continue
                src = next((s["record_id"] for s in row["sources"] or [] if s["dataset"] == "OpenStreetMap"), None)
                parts = list(geom.geoms) if geom.geom_type in ("MultiLineString", "GeometryCollection") else [geom]
                for part in parts:
                    if part.geom_type in ("Point", "LineString", "Polygon", "MultiPolygon"):
                        out.append((name, src or row["id"], tags, part))
    return out


def coords(value):
    return round(value, 7) if isinstance(value, float) else [coords(v) for v in value]


releases = [f.base_name for f in s3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory]
release = sys.argv[1] if len(sys.argv) > 1 else max(releases)
jobs = [
    (typ, f.path)
    for theme, typ in TYPES
    for f in s3.get_file_info(fs.FileSelector(f"{BUCKET}/{release}/theme={theme}/type={typ}"))
    if f.path.endswith(".parquet")
]
found = {c["id"]: {} for c in configs}
with ThreadPoolExecutor(16) as pool:
    for rows in pool.map(scan, jobs):
        for name, src, tags, geom in rows:
            key = (src, geom.wkb)
            old = found[name].get(key)
            # Water hazards come twice, as land use and as water: merge their tags.
            merged = {**(old["properties"] if old else {}), **tags}
            g = mapping(geom)
            found[name][key] = {
                "type": "Feature", "id": src, "properties": merged,
                "geometry": {"type": g["type"], "coordinates": coords(g["coordinates"])},
            }
for name, feats in found.items():
    fc = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors, Overture Maps Foundation, ODbL 1.0",
        "source": f"Overture Maps {release}",
        "fetchedAt": datetime.date.today().isoformat(),
        "features": sorted(feats.values(), key=lambda f: (f["id"], json.dumps(f["geometry"]))),
    }
    (ROOT / "osm").mkdir(exist_ok=True)
    (ROOT / "osm" / f"{name}.geojson").write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")))
    print(f"{name}: {len(feats)} features")
