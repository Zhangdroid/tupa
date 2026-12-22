"""Writes one small Tupa Rounded file with only the characters this site uses.

    pip install fonttools brotli
    python3 scripts/font.py

Run it again after changing any text. design/fonts has the license and the full files.
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent.parent
FONTS = HERE.parent.parent / "design" / "fonts"
texts = [*HERE.glob("src/**/*.ts*"), *HERE.glob("src/**/*.md")]
text = {ord(c) for path in texts for c in path.read_text()}
text |= set(range(0x20, 0x7F)) | {0xA5}

for name in ("latin", "common"):
    font = TTFont(FONTS / f"tupa-rounded-{name}.woff2")
    keep = {c for c in text if c in font.getBestCmap() and (name == "latin" or c > 0x24F)}
    subsetter = subset.Subsetter(subset.Options(layout_features=["kern", "mark", "ccmp"]))
    subsetter.populate(unicodes=keep)
    subsetter.subset(font)
    font.flavor = "woff2"
    out = HERE / "src" / "fonts" / f"{name}.woff2"
    out.parent.mkdir(exist_ok=True)
    font.save(out)
    print(name, len(keep), out.stat().st_size)
