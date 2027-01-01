"""Parse wintering pits from the decree PDF table geometry.

The appendix is a four-column table. Text extraction that ignores
column positions splits descriptions and coordinates, so this parser
reads word positions from the user's PDF.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT.parent / "postanovlenie2023.34.pdf"
OUT = ROOT / "data" / "wintering-pits-34-2.geojson"

PAIR = re.compile(r"(\d{2}\.\d+)\s*[,.]?\s*(\d{2}\.\d+)")
RADIUS = re.compile(r"радиусе\s+(\d+(?:[.,]\d+)?)\s*км", re.I)
REGION = re.compile(r"^[А-ЯЁ]+ ОБЛАСТЬ$")
DISTRICT = re.compile(r"районы?$")
WATER = re.compile(r"^(Река|Озеро|Водохранилище)\b")
AREA = re.compile(r"^\d+(?:,\d+)?$")
SOURCE_TITLE = (
    "Постановление Минсельхозпрода и НАН Беларуси от 15.03.2023 № 34/2 "
    "«Об определении перечня зимовальных ям»"
)
SOURCE_URL = "https://pravo.by/document/?guid=12551&p0=W22339805"


def belarus(lat: float, lng: float) -> bool:
    return 51.0 <= lat <= 56.3 and 23.0 <= lng <= 33.0


def region_name(raw: str) -> str:
    return raw.replace(" ОБЛАСТЬ", "").capitalize()


def ring(points: list[tuple[float, float]]) -> list[list[float]]:
    uniq: list[tuple[float, float]] = []
    for point in points:
        if point not in uniq:
            uniq.append(point)
    lat0 = sum(p[0] for p in uniq) / len(uniq)
    lng0 = sum(p[1] for p in uniq) / len(uniq)
    ordered = sorted(uniq, key=lambda p: math.atan2(p[0] - lat0, p[1] - lng0))
    coords = [[lng, lat] for lat, lng in ordered]
    coords.append(coords[0])
    return coords


def line_text(words: list[tuple]) -> str:
    return re.sub(r"\s+", " ", " ".join(w[4] for w in words)).strip()


def extract_rows() -> list[tuple[str, str]]:
    """Return (left text, right text) rows in reading order."""
    doc = fitz.open(PDF)
    rows: list[tuple[str, str]] = []
    started = False
    for page in doc:
        words = sorted(page.get_text("words"), key=lambda w: (w[1], w[0]))
        clusters: list[list[tuple]] = []
        for word in words:
            if clusters and abs(word[1] - clusters[-1][0][1]) <= 3:
                clusters[-1].append(word)
            else:
                clusters.append([word])
        for cluster in clusters:
            left = line_text(sorted((w for w in cluster if w[0] < 355), key=lambda w: w[0]))
            right = line_text(sorted((w for w in cluster if w[0] >= 355), key=lambda w: w[0]))
            if left == "БРЕСТСКАЯ ОБЛАСТЬ" or right == "БРЕСТСКАЯ ОБЛАСТЬ":
                started = True
            if not started:
                continue
            if left.startswith("--") or right.startswith("--"):
                continue
            if left or right:
                rows.append((left, right))
    return rows


def coords_in(text: str) -> list[tuple[float, float]]:
    found = []
    for lat_s, lng_s in PAIR.findall(text):
        lat, lng = float(lat_s), float(lng_s)
        if belarus(lat, lng):
            found.append((lat, lng))
    return found


def main() -> None:
    rows = extract_rows()

    region = ""
    district = ""
    water = ""
    desc: list[str] = []
    pending: list[tuple[float, float]] = []
    area: str | None = None
    pending_lats: list[float] = []
    features: list[dict] = []
    problems: list[str] = []

    def flush() -> None:
        nonlocal desc, pending, area, pending_lats
        if pending_lats:
            problems.append(f"unpaired latitudes {pending_lats}")
            pending_lats = []
        if not pending:
            desc = []
            area = None
            return
        text = " ".join(desc).strip()
        radius_match = RADIUS.search(text)
        radius_m = round(float(radius_match.group(1).replace(",", ".")) * 1000) if radius_match else None
        unique: list[tuple[float, float]] = []
        for point in pending:
            if point not in unique:
                unique.append(point)
        if len(unique) >= 3 and radius_m is None:
            geometry = {"type": "Polygon", "coordinates": [ring(unique)]}
            accuracy = "exact"
            notes = "Границы заданы координатами створов из постановления № 34/2."
        elif radius_m:
            lat, lng = unique[0]
            geometry = {"type": "Point", "coordinates": [lng, lat]}
            accuracy = "exact"
            notes = f"Радиус {radius_m} м указан в постановлении № 34/2."
        else:
            lat = sum(p[0] for p in unique) / len(unique)
            lng = sum(p[1] for p in unique) / len(unique)
            geometry = {"type": "Point", "coordinates": [lng, lat]}
            accuracy = "approximate"
            notes = (
                "В постановлении указана точка и акватория целиком, "
                "контур берега в координатах не задан."
            )
        if not text:
            problems.append("pit without description")
        features.append(
            {
                "type": "Feature",
                "geometry": geometry,
                "properties": {
                    "name": text[:220] if text else "Зимовальная яма",
                    "region": region_name(region) if region else None,
                    "district": district or None,
                    "waterBodyName": water or None,
                    "areaHa": area,
                    "radiusM": radius_m,
                    "boundaryAccuracy": accuracy,
                    "banFrom": "10-01",
                    "banTo": "04-15",
                    "isYearRound": False,
                    "sourceTitle": SOURCE_TITLE,
                    "sourceDate": "2023-03-15",
                    "sourceUrl": SOURCE_URL,
                    "status": "active",
                    "notes": notes,
                    "description": text,
                },
            }
        )
        desc = []
        pending = []
        area = None

    def take_right(right: str) -> None:
        nonlocal area, pending_lats
        normalized = re.sub(r"(\d\.\d+),(\d)", r"\1 \2", right)
        for token in normalized.replace(";", " ").split():
            clean = token.strip(",.")
            if AREA.match(clean) and "," in clean:
                area = clean
                continue
            if not re.fullmatch(r"\d{2}\.\d+", clean):
                continue
            value = float(clean)
            if 51.0 <= value <= 56.3:
                pending_lats.append(value)
            elif 23.0 <= value <= 33.0 and pending_lats:
                pending.append((pending_lats.pop(0), value))
            else:
                problems.append(f"unclassified number {clean}")

    def right_starts_pit(right: str) -> bool:
        return bool(re.search(r"\d+,\d+\s*$", right or ""))

    index = 0
    while index < len(rows):
        left, right = rows[index]
        index += 1
        header = " ".join(part for part in (left, right) if part).strip()
        if REGION.match(header):
            flush()
            region = header
            district = ""
            water = ""
            continue
        if DISTRICT.search(header) and not coords_in(header) and len(header) < 70 and not WATER.match(left):
            flush()
            district = header
            water = ""
            continue
        if left and WATER.match(left) and not coords_in(left) and len(left) < 80:
            flush()
            water = left
            if right:
                take_right(right)
            continue
        if pending and right_starts_pit(right):
            flush()
        if left:
            desc.append(left)
        if right:
            if re.search(r"\d", right) and not re.search(r"[А-Яа-яЁё]", right):
                take_right(right)
            elif not left:
                desc.append(right)
            else:
                # Right cell continued a header such as "районы".
                if DISTRICT.search(right) and len(right) < 20:
                    district = f"{district} {right}".strip() if district else right
                else:
                    desc.append(right)

    flush()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    kinds: dict[str, int] = {}
    by_region: dict[str, int] = {}
    for feature in features:
        props = feature["properties"]
        key = feature["geometry"]["type"] + (":radius" if props["radiusM"] else "")
        kinds[key] = kinds.get(key, 0) + 1
        by_region[props["region"] or "?"] = by_region.get(props["region"] or "?", 0) + 1
    print("rows", len(rows))
    print("pits", len(features))
    print("kinds", kinds)
    print("by region", by_region)
    print("missing area", sum(1 for f in features if not f["properties"]["areaHa"]))
    print("missing water", sum(1 for f in features if not f["properties"]["waterBodyName"]))
    print("missing district", sum(1 for f in features if not f["properties"]["district"]))
    print("problems", len(problems))
    for item in problems[:25]:
        print(" ", item)


if __name__ == "__main__":
    main()
