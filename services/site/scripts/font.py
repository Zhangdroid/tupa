"""Writes small Tupa Rounded files with only the characters this site uses.

    pip install fonttools brotli
    python3 scripts/font.py

Run it again after changing any text. packages/shared/design/fonts has the license and the full files.
"""

import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent.parent
FONTS = HERE.parent.parent / "packages" / "shared" / "design" / "fonts"
texts = [*HERE.glob("src/**/*.ts*"), *HERE.glob("src/**/*.md")]
# The names of the apps and what they say about themselves.
texts += (HERE.parent.parent / "apps").glob("*/package.json")
text = {ord(c) for path in texts for c in path.read_text()}
text |= set(range(0x20, 0x7F)) | {0xA5}

done = set()
for name in ("latin", "common", "more"):
    font = TTFont(FONTS / f"tupa-rounded-{name}.woff2")
    keep = {c for c in text if c in font.getBestCmap() and (name == "latin" or c > 0x24F)}
    if name == "more":
        # Rare characters, such as the first of the word for a browser. The style sheet names them.
        keep -= done
        css = HERE / "src" / "fonts.css"
        codes = ", ".join(f"U+{c:X}" for c in sorted(keep)) or "U+10FFFF"
        new, count = re.subn(r"(/\* rare \*/\s*unicode-range: )[^;]*", rf"\g<1>{codes}", css.read_text())
        assert count == 1, "fonts.css has no list of rare characters"
        css.write_text(new)
    done |= keep
    subsetter = subset.Subsetter(subset.Options(layout_features=["kern", "mark", "ccmp"]))
    subsetter.populate(unicodes=keep)
    subsetter.subset(font)
    font.flavor = "woff2"
    out = HERE / "src" / "fonts" / f"{name}.woff2"
    out.parent.mkdir(exist_ok=True)
    font.save(out)
    print(name, len(keep), out.stat().st_size)
