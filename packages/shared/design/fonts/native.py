"""Writes TupaRounded.ttf and TupaRoundedLatin.ttf, which native apps bundle, next to this file.

    pip install fonttools
    python3 packages/shared/design/fonts/native.py path/to/WenYuanRoundedSCVF.ttf

It holds Latin and the 6,763 characters of GB2312. The system font draws anything else. Traditional
Chinese and Japanese would mix both in one word, so they take the file with Latin alone. The license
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



def rename(font, family):
    names = font["name"]
    names.names = [name for name in names.names if name.nameID not in (16, 17, 21, 22, 25)]
    file = family.replace(" ", "")
    for record in names.names:
        if record.nameID in (1, 4):
            record.string = family
        elif record.nameID == 3:
            record.string = f"1.110;TUPA;{file}"
        elif record.nameID == 6:
            record.string = file
    font.save(Path(__file__).parent / f"{file}.ttf")


rename(font, FAMILY)
subsetter = subset.Subsetter(subset.Options(layout_features=["*"], name_IDs=["*"]))
subsetter.populate(unicodes=latin)
subsetter.subset(font)
# iOS finds a weight by its PostScript name. With the same names in both files it takes the wrong one.
for record in font["name"].names:
    text = record.toUnicode()
    if text.startswith("WenYuanRoundedSCVF-"):
        record.string = text.replace("WenYuanRoundedSCVF", "TupaRoundedLatin")
rename(font, FAMILY + " Latin")
