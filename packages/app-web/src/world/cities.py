"""Writes cities.txt, the list of places that work without a map service.

Names, positions and time zones come from GeoNames (https://www.geonames.org), licensed under
CC BY 4.0. The packages below carry a copy of it and a converter to simplified Chinese.
travel-places.tsv adds what people travel to and GeoNames does not count as a larger city: islands,
regions, parks and small towns. Its columns are those of cities.txt, with the name of the time zone.

    pip install geonamescache==3.0.2 opencc-python-reimplemented==0.1.7
    python3 cities.py
"""

import collections
import json
import math
import pathlib
import re
import unicodedata

from geonamescache import GeonamesCache
from opencc import OpenCC

simplified = OpenCC("t2s").convert
chinese = re.compile(r"[\u4e00-\u9fff·]{2,}")
source = GeonamesCache(min_city_population=5000)
countries = source.get_countries()


# GeoNames does not say which of several names is the usual one.
preferred = set("深圳 香港 新加坡 台北 高雄 曼谷 清迈 首尔 釜山 大阪 札幌 福冈 名古屋 悉尼 墨尔本 奥克兰 纽约 旧金山 洛杉矶 西雅图 波士顿 芝加哥 拉斯维加斯 温哥华 多伦多 伦敦 巴黎 罗马 佛罗伦萨 威尼斯 米兰 巴塞罗那 马德里 里斯本 阿姆斯特丹 柏林 慕尼黑 维也纳 布拉格 布达佩斯 雅典 伊斯坦布尔 迪拜 开罗 苏黎世 日内瓦 雷克雅未克 皇后镇 暹粒".split())


# Common in Chinese and missing there.
missing = {("San Diego", "US"): "圣地亚哥"}


def chinese_names(names):
    """Simplified forms, the most common first. 京都市 counts for 京都 when both exist."""
    forms = collections.Counter(simplified(n) for n in names if chinese.fullmatch(n))
    for form in list(forms):
        if form.endswith("市") and form[:-1] in forms:
            forms[form[:-1]] += forms.pop(form)
    return "/".join(sorted(forms, key=lambda n: (n not in preferred, -forms[n], len(n), n))[:3])


cities = sorted(source.get_cities().values(), key=lambda c: (-c["population"], c["geonameid"]))
large = [c for c in cities if c["population"] >= 500_000]


def is_suburb(city):
    if city["population"] >= 100_000:
        return False
    for other in large:
        north = (city["latitude"] - other["latitude"]) * 111
        if abs(north) < 10:
            east = (city["longitude"] - other["longitude"]) * 111
            if math.hypot(north, east * math.cos(math.radians(city["latitude"]))) < 10:
                return True
    return False


rows, zones, seen = [], [], set()
for city in cities:
    name, code, state = city["name"], city["countrycode"], city["admin1code"]
    # The ending only says that it is a city.
    if code == "JP":
        name = name.removesuffix("-shi")
    if code == "KR":
        name = name.removesuffix("-si")
    local = chinese_names(city["alternatenames"])
    if extra := missing.get((name, code)):
        local = "/".join(filter(None, [extra, local]))
    # A small town is worth its bytes when people write about it in other languages.
    if city["population"] < 40_000 and not local:
        continue
    key = (name, code, state)
    if key in seen or "\t" in name or is_suburb(city):
        continue
    seen.add(key)
    if city["timezone"] not in zones:
        zones.append(city["timezone"])
    # Only these countries are known by their states.
    region = state if code in ("US", "CA", "AU") and state.isalpha() else ""
    position = f"{city['latitude']:.2f}\t{city['longitude']:.2f}"
    rows.append(f"{name}\t{code}\t{region}\t{position}\t{zones.index(city['timezone'])}\t{local}")

def plain(name):
    marks = unicodedata.normalize("NFD", name)
    return "".join(c for c in marks if not unicodedata.combining(c)).lower()


# They stand among the large cities. The largest city of their country stays in front of them,
# because it stands in for the whole country.
known = {}
for line in pathlib.Path(__file__).with_name("travel-places.tsv").read_text().splitlines():
    name, code, region, latitude, longitude, zone, local = line.split("\t")
    if zone not in zones:
        zones.append(zone)
    position = f"{float(latitude):.2f}\t{float(longitude):.2f}"
    known[plain(name), code] = f"{name}\t{code}\t{region}\t{position}\t{zones.index(zone)}\t{local}"
large_rows = sum(1 for c in cities if c["population"] >= 300_000)
merged, waiting, met = [], dict(known), set()
for at, row in enumerate(rows):
    name, code, *_ = row.split("\t")
    if (plain(name), code) not in known:
        merged.append(row)
        met.add(code)
    if at >= large_rows:
        for key in [key for key in waiting if key[1] in met]:
            merged.append(waiting.pop(key))
rows = [*merged, *waiting.values()]

head = {
    "zones": zones,
    "currencies": {c: v["currencycode"] for c, v in countries.items() if v["currencycode"]},
}
text = "\n".join([json.dumps(head, separators=(",", ":")), *rows]) + "\n"
pathlib.Path(__file__).with_name("cities.txt").write_text(text)
print(len(rows), "places,", len(text.encode()), "bytes")
