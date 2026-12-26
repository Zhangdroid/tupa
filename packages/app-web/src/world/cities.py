"""Writes cities.txt, the list of places that work without a map service.

Names, positions and time zones come from GeoNames (https://www.geonames.org), licensed under
CC BY 4.0. The packages below carry a copy of it and a converter to simplified Chinese.
travel-places.tsv adds what people travel to and GeoNames does not count as a larger city: islands,
regions, parks and small towns. Its columns are those of cities.txt, with the name of the time zone.
travel-names.tsv says what well-known places are called in German, French, Spanish, Japanese, Korean
and traditional Chinese, where GeoNames does not tell or has several names. A line without names is a
small town that keeps those of GeoNames.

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

to_simplified = OpenCC("t2s").convert
to_taiwanese = OpenCC("s2tw").convert
to_traditional = OpenCC("s2t").convert
# 横浜 and 広島 are written in the Japanese way. In China they are 横滨 and 广岛.
japanese = "横浜広沢児豊姫覇縄関戸桜徳鉄静竜滝応歳黒県渋区塩渓円蔵観辺瀬温来国会条万栄恵亀与楽郷焼稲霊黄軽湾麦帯寿"
traditional = "橫濱廣澤兒豐姬霸繩關戶櫻德鐵靜龍瀧應歲黑縣澀區鹽溪圓藏觀邊瀨溫來國會條萬榮惠龜與樂鄉燒稻靈黃輕灣麥帶壽"
from_japanese = str.maketrans(japanese, traditional)
to_japanese = str.maketrans(traditional, japanese)
kana = re.compile(r"[\u30a0-\u30ff＝]{2,}")
hangul = re.compile(r"[\uac00-\ud7a3][\uac00-\ud7a3 ]*")
chinese = re.compile(r"[\u4e00-\u9fff·]{2,}")
source = GeonamesCache(min_city_population=5000)
countries = source.get_countries()


# GeoNames does not say which of several names is the usual one.
preferred = set("""
    深圳 香港 新加坡 台北 高雄 曼谷 清迈 首尔 釜山 大阪 札幌 福冈 名古屋 悉尼 墨尔本 奥克兰 纽约 旧金山 洛杉矶 西雅图 波士顿 芝加哥 拉斯维加斯 温哥华 多伦多 伦敦 巴黎 罗马 佛罗伦萨
    威尼斯 米兰 巴塞罗那 马德里 里斯本 阿姆斯特丹 柏林 慕尼黑 维也纳 布拉格 布达佩斯 雅典 伊斯坦布尔 迪拜 开罗 苏黎世 日内瓦 雷克雅未克 皇后镇 暹粒 约翰内斯堡 雅加达 阿比让
    达累斯萨拉姆 内罗毕 利雅得 德班 布里斯班 罗安达 摩加迪沙 休斯顿 卢萨卡 哈瓦那 比勒陀利亚 拉巴特 阿德莱德 光州 塔那那利佛 巴士拉 卡尔加里 雅温得 蒙得维的亚 努瓦克肖特 科隆 布鲁塞尔 奥斯汀
    马那瓜 罗萨里奥 坎昆 特古西加尔巴 乌兰巴托 万象 瓦伦西亚 弗里敦 布琼布拉 多多马 扎波罗热 萨拉热窝 纳什维尔 塞维利亚 俄克拉荷马城 科托努 孟菲斯 杜塞尔多夫 利兹 图卢兹 迈阿密 基督城
    明尼阿波利斯 加沙 乌得勒支 堪培拉 布拉德福德 克利夫兰 新奥尔良 阿纳海姆 中野 科尔多瓦 诺丁汉 斯托克顿 亚琛 尔湾 霍巴特 本拿比 蒙彼利埃 欧文 埃因霍温 格拉纳达 里士满 塔科马 的里雅斯特
    小石城 列治文山 汤斯维尔 阿伯丁 普罗维登斯 勒阿弗尔 萨尔布吕肯 巴塞尔 好莱坞 海沃德 萨尔茨堡 邓迪 萨凡纳 普罗旺斯地区艾克斯 托伦斯 博尔顿 利摩日 因斯布鲁克 伯尔尼 鲁昂 圣菲 托莱多 莱切
    戛纳 巴姆贝格 爱丽斯泉
""".split())


# Common in Chinese and missing there.
missing = {
    ("San Diego", "US"): "圣地亚哥",
    ("Alexandria", "EG"): "亚历山大",
    ("Incheon", "KR"): "仁川",
    ("Daegu", "KR"): "大邱",
    ("Daejeon", "KR"): "大田",
    ("Jeju City", "KR"): "济州",
    ("Colombo", "LK"): "科伦坡",
    ("Djibouti", "DJ"): "吉布提",
    ("Bruges", "BE"): "布鲁日",
    ("Luxembourg", "LU"): "卢森堡",
    ("Siem Reap", "KH"): "暹粒",
    ("Chamonix", "FR"): "夏慕尼",
    ("San Sebastián", "ES"): "圣塞巴斯蒂安",
}


def simplified(name):
    return to_simplified(name.translate(from_japanese))


def chinese_names(names):
    """Simplified forms, the most common first. 京都市 counts for 京都 when both exist."""
    forms = collections.Counter(simplified(n) for n in names if chinese.fullmatch(n))
    for form in list(forms):
        if form.endswith("市") and form[:-1] in forms:
            forms[form[:-1]] += forms.pop(form)
    return "/".join(sorted(forms, key=lambda n: (n not in preferred, -forms[n], len(n), n))[:3])


def names_elsewhere(names, code, local):
    """In Japanese and Korean. Their letters tell them from all other languages."""
    first = local.split("/")[0]
    in_japanese = next((n for n in names if kana.fullmatch(n)), "")
    if code in ("JP", "CN", "TW", "HK", "MO") and first:
        in_japanese = to_traditional(first).translate(to_japanese)
        if len(in_japanese) > 2:
            in_japanese = in_japanese.removesuffix("市")
    in_korean = next((n for n in names if hangul.fullmatch(n)), "")
    if len(in_korean) > 2:
        in_korean = re.sub(r" ?(특별|광역|직할)?시$", "", in_korean)
    return in_japanese, in_korean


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


# What the English name is, where GeoNames has the local one.
english = {"Köln": "Cologne", "Sevilla": "Seville", "Brugge": "Bruges", "Luzern": "Lucerne",
           "Donostia / San Sebastián": "San Sebastián", "Chamonix-Mont-Blanc": "Chamonix"}

LANGUAGES = ("de", "fr", "es", "ja", "ko", "zh-Hant")
translated, used = {}, set()
for line in pathlib.Path(__file__).with_name("travel-names.tsv").read_text().splitlines():
    name, code, *names = line.split("\t")
    translated[name, code] = dict(zip(LANGUAGES, names))


def with_names(row, names=(), wanted=True):
    """Adds the names in other languages, in the order of LANGUAGES. Empty where there is none."""
    name, code, *_, local = row.split("\t")
    # For every small town they would make the file half as large again.
    if not wanted and (name, code) not in translated:
        return row
    found = dict(zip(("ja", "ko"), names_elsewhere(names, code, local)))
    if local:
        # 薩丁尼亞 and 撒丁 are not the same characters, so a name written for Taiwan comes first.
        own = (n for n in local.split("/") if chinese.fullmatch(n))
        written = (n for n in own if n == n.translate(from_japanese) and to_simplified(n) != n)
        found["zh-Hant"] = next(written, to_taiwanese(local.split("/")[0]))
    used.add((name, code))
    found |= {k: v for k, v in translated.get((name, code), {}).items() if v}
    return f"{row}\t{'/'.join(found.get(one, '') for one in LANGUAGES)}".rstrip("/\t")


rows, zones, seen = [], [], set()
for city in cities:
    name, code, state = city["name"], city["countrycode"], city["admin1code"]
    # The ending only says that it is a city.
    if code == "JP":
        name = name.removesuffix("-shi")
    if code == "KR":
        name = name.removesuffix("-si")
    name = english.get(name, name)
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
    row = f"{name}\t{code}\t{region}\t{position}\t{zones.index(city['timezone'])}\t{local}"
    rows.append(with_names(row, city["alternatenames"], city["population"] >= 200_000))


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
    row = f"{name}\t{code}\t{region}\t{position}\t{zones.index(zone)}\t{local}"
    known[plain(name), code] = with_names(row, local.split("/"))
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
if lost := translated.keys() - used:
    raise SystemExit(f"travel-names.tsv has places that are not in the list: {lost}")
print(len(rows), "places,", len(text.encode()), "bytes")
