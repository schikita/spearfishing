import json
from collections import Counter

path = r"e:\Работа\spearfishing\spearfishing\backend\data\wintering-pits-34-2.geojson"
geo = json.load(open(path, encoding="utf-8"))
features = geo["features"]
kinds = Counter()
regions = Counter()
bad = []
for feature in features:
    geom = feature["geometry"]
    props = feature["properties"]
    regions[props.get("region")] += 1
    if geom["type"] == "Polygon":
        kinds["polygon"] += 1
        ring = geom["coordinates"][0]
        if len(ring) < 4 or ring[0] != ring[-1]:
            bad.append(("polygon", props.get("name")))
        for lng, lat in ring:
            if not (51.0 <= lat <= 56.3 and 23.0 <= lng <= 33.0):
                bad.append(("bounds", props.get("name"), lat, lng))
    elif geom["type"] == "Point":
        lng, lat = geom["coordinates"]
        if props.get("radiusM"):
            kinds["radius"] += 1
        else:
            kinds["point"] += 1
        if not (51.0 <= lat <= 56.3 and 23.0 <= lng <= 33.0):
            bad.append(("bounds", props.get("name"), lat, lng))
    else:
        bad.append(("type", geom["type"]))
    if props.get("banFrom") != "10-01" or props.get("banTo") != "04-15":
        bad.append(("ban", props.get("name")))
print("count", len(features))
print("kinds", dict(kinds))
print("regions", dict(regions))
print("bad", len(bad))
for item in bad[:10]:
    print(item)
