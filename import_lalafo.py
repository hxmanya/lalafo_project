"""Обновить публичный каталог: python import_lalafo.py listings.csv map.html [--covers covers.txt].

Файл обложек содержит пары «id URL» по одной на строке. Без него сохраняются
имеющиеся ссылки. Исходные контакты, описания и сведения об авторах не публикуются.
"""
import argparse
import csv
import json
from pathlib import Path
import re

OUTPUT = Path(__file__).parent / "backend" / "src" / "main" / "resources" / "lalafo.json"
BANDS = {"below": 0, "suspicious": 0, "fair": 1, "above": 2}
CITY = [42.8746212, 74.5697617]


def read_map(path):
    # Читаем только JSON. Скрипты из входного HTML не выполняются.
    html = path.read_text(encoding="utf-8-sig")
    marker = re.search(r"(?m)^\s*const\s+DATA\s*=\s*", html)
    if not marker:
        raise ValueError("Массив DATA не найден")
    rows, _ = json.JSONDecoder().raw_decode(html, marker.end())
    index = {int(row["id"]): row for row in rows}
    if len(index) != len(rows):
        raise ValueError("Повторяющиеся ID на карте")
    return index


def convert(row, geo, covers, gone):
    key = int(row["id"])
    url = row["url"]
    if not re.fullmatch(r"/bishkek/ads/[a-z0-9-]+-id-" + str(key), url):
        raise ValueError(f"Неверная ссылка для {key}")
    place = geo.get(key, {})
    coords = [float(place.get("lat", row["lat"])), float(place.get("lng", row["lng"]))]
    if not (42.71 < coords[0] < 43.03 and 74.34 < coords[1] < 74.88):
        raise ValueError(f"Точка вне карты Бишкека для {key}")
    district = re.search(r"Район Бишкека=([^|]+)", row["params"])
    guests = [int(x) for x in re.findall(r"(\d+) мест", row["params"])]
    price = int(row["price"] or 0) or None
    if price and row["cur"] not in ("KGS", "USD"):
        raise ValueError(f"Неизвестная валюта для {key}")
    item = dict(id=key, title=row["title"].strip(),
                district=place.get("d") or (district[1].strip() if district else "Бишкек"),
                guests=max(guests, default=0), price=price, coords=coords,
                area="district" if place.get("s") == "district" else "city" if coords == CITY else "point",
                band=None)
    rooms = re.match(r"(\d+)\s*комнат", item["title"], re.I)
    item["rooms"] = int(rooms[1]) if rooms else None
    features = {"душевая кабина", "постельное белье", "кондиционер", "банные принадлежности",
                "круглосуточное заселение", "стиральная машина", "интернет", "парковка",
                "холодильник", "телевизор", "wi-fi", "ванна", "балкон", "микроволновка"}
    item["amenities"] = [v.strip() for v in row["title"].split(",")
                         if v.strip().lower().replace("ё", "е") in features]
    if row["cur"] == "USD":
        item["usd"] = True
    elif place and price and price == place["p"]:
        item.update(band=BANDS[place["l"]], fair=int(place["f"]))
    if key in gone:
        item["archived"] = True
    elif photo := covers.get(key):
        if not re.fullmatch(r"https://img\d+\.lalafo\.com/i/posters/[\w./-]+", photo):
            raise ValueError(f"Неизвестная ссылка на фото для {key}")
        item["photo"] = photo
    return item


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("map", type=Path)
    parser.add_argument("--covers", type=Path)
    parser.add_argument("--gone", type=Path, help="Файл ID с ответом 410, один ID на строку")
    args = parser.parse_args()
    geo = read_map(args.map)
    covers = {}
    gone = set()
    if OUTPUT.exists():
        previous = json.loads(OUTPUT.read_text(encoding="utf-8"))
        covers = {item["id"]: item.get("photo") for item in previous}
        gone = {item["id"] for item in previous if item.get("archived")}
    if args.gone:
        gone = {int(key) for key in args.gone.read_text(encoding="utf-8-sig").split()}
    if args.covers:
        for line in args.covers.read_text(encoding="utf-8-sig").splitlines():
            if line.strip():
                key, url = line.split()
                covers[int(key)] = url
    with args.csv.open(encoding="utf-8-sig", newline="") as source:
        items = [convert(row, geo, covers, gone) for row in csv.DictReader(source)]
    if not items or len({item["id"] for item in items}) != len(items):
        raise ValueError("Пустой каталог или повторяющиеся ID")
    lines = [json.dumps(item, ensure_ascii=False, separators=(",", ":")) for item in items]
    OUTPUT.write_text("[\n" + ",\n".join(lines) + "\n]\n", encoding="utf-8")
    print(len(items), "listings,", sum("photo" in i for i in items), "covers,",
          sum(i["band"] is not None for i in items), "valuations")


if __name__ == "__main__":
    main()
