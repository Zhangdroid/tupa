"""The characters that both the web and the native fonts cover."""


def gb2312(first, last):
    """Characters in a range of GB2312 rows. Rows B0-D7 hold the common ones."""
    found = set()
    for row in range(first, last + 1):
        for cell in range(0xA1, 0xFF):
            try:
                found.add(ord(bytes([row, cell]).decode("gb2312")))
            except UnicodeDecodeError:
                pass
    return found


def span(*pairs):
    return {code for first, last in pairs for code in range(first, last + 1)}


latin = span(
    (0x20, 0x24F), (0x300, 0x52F), (0x1E00, 0x1FFF), (0x2010, 0x203F), (0x20A0, 0x20C0),
    (0x2122, 0x2122), (0x2190, 0x2193), (0x2212, 0x2212),
)  # fmt: skip
symbols = span((0x2000, 0x2BFF), (0x3000, 0x30FF), (0xFF00, 0xFFEF))
