"""Writes TupaRounded.ttf, the font that native apps bundle, next to this file.

    pip install fonttools
    python3 design/fonts/native.py path/to/WenYuanRoundedSCVF.ttf

It holds Latin and the 6,763 characters of GB2312. The system font draws anything else. The license
asks for another name on a modified font, so the family is called Tupa Rounded.
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

from charsets import gb2312, latin, symbols

FAMILY = "Tupa Rounded"

font = TTFont(sys.argv[1])
subsetter = subset.Subsetter(subset.Options(layout_features=["*"], name_IDs=["*"]))
subsetter.populate(unicodes=latin | symbols | gb2312(0xB0, 0xF7))
subsetter.subset(font)
# Interface text is never italic.
instancer.instantiateVariableFont(font, {"ital": 0, "wght": (300, 400, 800)}, inplace=True)

names = font["name"]
names.names = [name for name in names.names if name.nameID not in (16, 17, 21, 22, 25)]
for record in list(names.names):
    if record.nameID in (1, 4):
        record.string = FAMILY
    elif record.nameID == 3:
        record.string = "1.110;TUPA;TupaRounded"
    elif record.nameID == 6:
        record.string = "TupaRounded"
font.save(Path(__file__).parent / "TupaRounded.ttf")
