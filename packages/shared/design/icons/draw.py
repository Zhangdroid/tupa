"""Draws the Tupa icons and writes them for the web, SVG, Swift and Kotlin.

    pip install skia-pathops fonttools
    python3 packages/shared/design/icons/draw.py

Every icon sits on a 24 by 24 grid. A thing stands on the line y = 20.25, has a rounded top and
exactly one lit opening, like the door in the Tupa logo. A control is a plain line without light.
"""

import json
import re
from pathlib import Path

import pathops
from fontTools.svgLib.path import parse_path

OUT = Path(__file__).parent / "generated"
STROKE = 1.9
"""Width of the strokes outside a solid shape."""
CUT = 1.5
"""Width of the details inside it."""
GAP = 0.45
"""Dark shapes keep this distance from the light."""
SCALE = 8
"""The shapes are combined this much larger, because Skia rounds curves to about a quarter unit."""
EDGES = {"near": (-0.42, 0.72), "far": (0.3, -0.62)}
"""On glass, `outside` moves this far. What it leaves of the shape is the edge that catches the light
from the upper right, and the one in the shade."""
GLOW = 3.4
"""On glass, the light of an opening reaches this far over the walls around it."""
GLOSS = {
    "body": [(0, 0xE2F4EC, 0.34), (0.45, 0xE2F4EC, 0), (0.45, 0x08201A, 0), (1, 0x08201A, 0.44)],
    "near": [(0, 0xFFFFFF, 0.72), (1, 0xFFFFFF, 0.2)],
    "far": [(0, 0x04100D, 0.1), (1, 0x04100D, 0.44)],
    "glow": [(0.3, 0xFFAB52, 0.6), (1, 0xFF9A3C, 0)],
    "lamp": [(0, 0xFFF1DC, 0.9), (0.55, 0xFFC27D, 0.4), (1, 0xDE7718, 0.4)],
}
"""What glass lays over the flat colors, as place, color and opacity. The first three run from the
upper right (16, 2) to the lower left (8, 22). `glow` spreads around an opening, `lamp` inside it."""


def dot(x, y, r):
    return f"M{x - r} {y}a{r} {r} 0 1 0 {r * 2} 0a{r} {r} 0 1 0 {-r * 2} 0Z"


def door(x, y, w=4, h=5):
    r = w / 2
    return f"M{x - r} {y}v{r - h}a{r} {r} 0 0 1 {w} 0v{h - r}Z"


def box(x, y, w, h, r):
    return (
        f"M{x + r} {y}h{w - r * 2}a{r} {r} 0 0 1 {r} {r}v{h - r * 2}a{r} {r} 0 0 1 {-r} {r}"
        f"h{r * 2 - w}a{r} {r} 0 0 1 {-r} {-r}v{r * 2 - h}a{r} {r} 0 0 1 {r} {-r}Z"
    )


# body: solid shapes. stroke: lines outside them. cut: details taken out. lit: the opening.
# With behind, the light comes from behind the shape instead of through it.
THINGS = {
    # Places
    "computer": dict(
        body=box(3.5, 4.75, 17, 12, 2.75),
        stroke="M1.9 19.75h20.2",
        cut="M6.5 7.6h.01",
        lit=door(12, 16.75, 4.2, 5.6),
    ),
    "phone": dict(
        body=box(6.5, 2.75, 11, 18.5, 3.25),
        cut="M11 5.6h2",
        lit=door(12, 18.4, 4.2, 6),
    ),
    "nas": dict(
        body="M4.25 18.25V9a5 5 0 0 1 5-5h5.5a5 5 0 0 1 5 5v9.25a2 2 0 0 1-2 2H6.25a2 2 0 0 1-2-2Z",
        cut="M8.5 8.5v3.25M12 8.5v3.25M15.5 8.5v3.25",
        lit=door(12, 20.25),
    ),
    "server": dict(
        body="M4 18.25V7.75a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z",
        cut="M3 8.75h18M3 13.25h18M7.5 11h.01M10.5 11h.01",
        lit=door(12, 20.25, 3.6, 4.5),
    ),
    "cloud": dict(
        body="M7.1 20.25a4.85 4.85 0 0 1-.9-9.62 6.1 6.1 0 0 1 11.7-.85 5.3 5.3 0 0 1-.7 10.47Z",
        lit=door(12, 20.25, 4, 5.25),
    ),
    # Kinds of data
    "suitcase": dict(
        body=box(3.5, 8, 17, 12.25, 3.25),
        stroke="M8.25 8V7a3.25 3.25 0 0 1 3.25-3.25h1A3.25 3.25 0 0 1 15.75 7v1",
        cut="M7.5 10v12M16.5 10v12",
        lit="M10.25 8h3.5v3a1.75 1.75 0 0 1-3.5 0Z",
    ),
    "mail": dict(
        body=box(3, 5.75, 18, 14.5, 3.25),
        cut="M3.2 7l6.7 5.7M20.8 7l-6.7 5.7",
        lit=dot(12, 13.6, 2.4),
    ),
    "photo": dict(
        body=box(3.5, 4, 17, 16.25, 3.5),
        cut="M3 17.7l4.65-4.4a2.4 2.4 0 0 1 3.3 0l3.5 3.3 1.3-1.2a2.4 2.4 0 0 1 3.2 0l2.3 2.1",
        lit=dot(15.4, 9, 1.9),
    ),
    "receipt": dict(
        body="M5.25 20.25V6.75a3 3 0 0 1 3-3h7.5a3 3 0 0 1 3 3v13.5l-2.25-1.7-2.25 1.7L12 18.55l-2.25 1.7-2.25-1.7Z",
        cut="M8.75 7.75h6.5M8.75 11h3.5",
        lit="M14.5 12.9a1.4 1.4 0 0 1 0 2.8H9.75a1.4 1.4 0 0 1 0-2.8Z",
    ),
    # AI
    "spark": dict(
        body="M11 3.75c.9 5 3.25 7.35 8.25 8.25-5 .9-7.35 3.25-8.25 8.25C10.1 15.25 7.75 12.9 2.75 12c5-.9 7.35-3.25 8.25-8.25Z",
        lit=dot(18.75, 5.75, 1.9),
    ),
    "chat": dict(
        body="M12 4c4.8 0 8.75 3.2 8.75 7.35S16.8 18.7 12 18.7c-.85 0-1.7-.1-2.45-.3-1.25 1.05-2.7 1.65-4.3 1.85-.45.05-.65-.4-.35-.75.65-.75 1-1.6 1.1-2.45-1.7-1.35-2.75-3.4-2.75-5.7C3.25 7.2 7.2 4 12 4Z",
        cut="M7.9 11.35h.01M16.1 11.35h.01",
        lit=dot(12, 11.35, 1.6),
    ),
    # The assistant looks out of two windows, the only thing with more than one opening.
    "assistant": dict(
        body="M12 3.25C17.19 3.25 20.5 6.92 20.5 12.02V15.06C20.5 18.64 18.89 20.25 15.31 20.25H8.69C5.11 20.25 3.5 18.64 3.5 15.06V12.02C3.5 6.92 6.81 3.25 12 3.25Z",
        lit=door(8.8, 14.75, 3.5, 5.75) + door(15.2, 14.75, 3.5, 5.75),
    ),
    "chip": dict(
        body=box(5.25, 5.25, 13.5, 13.5, 3.75),
        stroke="M9.25 2.75v2.5M14.75 2.75v2.5M9.25 18.75v2.5M14.75 18.75v2.5M2.75 9.25h2.5M2.75 14.75h2.5M18.75 9.25h2.5M18.75 14.75h2.5",
        lit=door(12, 14.75, 4.2, 5.25),
    ),
    "night": dict(
        body="M20.25 14.75A8.5 8.5 0 1 1 9.75 3.9a6.9 6.9 0 0 0 10.5 10.85Z",
        lit=dot(17, 7, 1.9),
    ),
    # Setting up
    "letter": dict(
        body="M3.5 11.25 10.1 15.4a3.5 3.5 0 0 0 3.8 0l6.6-4.15v6a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3Z",
        stroke="M6.5 12.8V8a4.25 4.25 0 0 1 4.25-4.25h2.5A4.25 4.25 0 0 1 17.5 8v4.8",
        lit=door(12, 12.75, 3.6, 4.75),
    ),
    "talk": dict(
        body="M2.75 9A5 5 0 0 1 7.75 4h4.5a5 5 0 0 1 0 10H7.5l-3.3 2.4a.9.9 0 0 1-1.45-.7Z",
        stroke="M19.3 9.6a4.5 4.5 0 0 1 1.95 3.7v6.05a.85.85 0 0 1-1.35.7L16.9 17.9h-4.4",
        lit=dot(10, 9, 1.7),
    ),
    "mic": dict(
        body=box(8, 2.5, 8, 12.5, 4),
        stroke="M4.9 11.4a7.1 7.1 0 0 0 14.2 0M12 18.6v1",
        lit=door(12, 12.4, 3.4, 6),
    ),
    "arch": dict(
        body="M3.75 20.25V12a8.25 8.25 0 0 1 16.5 0v8.25H15.5V12a3.5 3.5 0 0 0-7 0v8.25Z",
        cut="M2.5 15.5h7M14.5 15.5h7M5.3 5.95l4.6 4.2M18.7 5.95l-4.6 4.2",
        lit="M9.9 3.9Q12 3.4 14.1 3.9L13.3 8.65Q12 8.35 10.7 8.65Z",
    ),
    "key": dict(
        body=dot(12, 8.75, 5.5),
        stroke="M12 14.25v6.25M12 17.25h2.75M12 20.5h3.5",
        lit=door(12, 11.1, 3.6, 4.8),
    ),
    # Plans on a trip
    "pin": dict(
        body="M12 20.75S4.75 15.5 4.75 10.25a7.25 7.25 0 0 1 14.5 0C19.25 15.5 12 20.75 12 20.75Z",
        lit=door(12, 13, 4.2, 5.4),
    ),
    "bowl": dict(
        body="M3.25 12h17.5a8.75 8.75 0 0 1-5.5 7.6v.65h-6.5v-.65A8.75 8.75 0 0 1 3.25 12Z",
        stroke="M6.75 8.5c-1-1.4 1-2.6 0-4M17.25 8.5c-1-1.4 1-2.6 0-4",
        lit="M8.75 11.8a3.25 3.25 0 0 1 6.5 0Z",
    ),
    "bed": dict(
        body="M3 18.25V14.5A2.5 2.5 0 0 1 5.5 12h13a2.5 2.5 0 0 1 2.5 2.5v3.75Z",
        stroke="M4.9 12V9.25a5 5 0 0 1 5-5h4.2a5 5 0 0 1 5 5V12M4.5 18.25v2M19.5 18.25v2",
        lit="M8.75 11.8v-.8a2.25 2.25 0 0 1 2.25-2.25h2A2.25 2.25 0 0 1 15.25 11v.8Z",
    ),
    "plane": dict(
        body="M20.3 3.7c1 1 .75 2.55-.2 3.5l-3.35 3.35 1.95 8.05-1.7 1.7-3.75-6.75-3.45 3.45.4 2.75-1.3 1.3-2.05-3.85L3 15.15l1.3-1.3 2.75.4 3.45-3.45L3.75 7.05l1.7-1.7 8.05 1.95 3.35-3.35c.95-.95 2.45-1.25 3.45-.25Z",
        lit=dot(17.6, 6.4, 1.35),
    ),
    "train": dict(
        body="M5 15.5V10a6.5 6.5 0 0 1 6.5-6.5h1A6.5 6.5 0 0 1 19 10v5.5a2.25 2.25 0 0 1-2.25 2.25h-9.5A2.25 2.25 0 0 1 5 15.5Z",
        stroke="M8 17.75 6.25 20.5M16 17.75l1.75 2.75",
        cut="M8.5 14.75h.01M15.5 14.75h.01",
        lit="M8.25 11.75V10a3.25 3.25 0 0 1 3.25-3.25h1A3.25 3.25 0 0 1 15.75 10v1.75Z",
    ),
    "car": dict(
        body="M3.5 17.75V14a2.75 2.75 0 0 1 1.6-2.5l1.2-3.7a3.75 3.75 0 0 1 3.55-2.55h4.3a3.75 3.75 0 0 1 3.55 2.55l1.2 3.7a2.75 2.75 0 0 1 1.6 2.5v3.75Z",
        stroke="M6 17.75v2.25M18 17.75v2.25",
        cut="M7.25 14.6h.01M16.75 14.6h.01",
        lit="M8 11.5l.8-2.5a1.75 1.75 0 0 1 1.65-1.2h3.1A1.75 1.75 0 0 1 15.2 9l.8 2.5Z",
    ),
    # Making plans
    "idea": dict(
        body="M12 3a6.9 6.9 0 0 0-4.35 12.26c.7.57 1.1 1.3 1.1 2.14v.35h6.5v-.35c0-.84.4-1.57 1.1-2.14A6.9 6.9 0 0 0 12 3Z",
        stroke="M10.2 20.3h3.6",
        lit=door(12, 13.6, 4.2, 5.6),
    ),
    "list": dict(
        body=box(4.25, 3.75, 15.5, 16.5, 3.5),
        cut="M12 8.25h4M12 12.25h4M12 16.25h4M8.1 12.25h.01M8.1 16.25h.01",
        lit=dot(8.2, 8.25, 1.55),
    ),
    "tasks": dict(
        body=box(3.75, 3.75, 16.5, 16.5, 4.25),
        lit="M6.95 12.35a1.15 1.15 0 0 1 1.63-1.63l2.27 2.27 4.75-5a1.15 1.15 0 0 1 1.67 1.58l-5.55 5.85a1.15 1.15 0 0 1-1.65.02Z",
    ),
    "table": dict(
        body=box(3, 4.25, 18, 16, 3.25),
        cut="M2 9h20M2 14.75h20M10.25 9v12",
        lit=box(12.4, 10.6, 6.2, 2.55, 1.27),
    ),
    "camera": dict(
        body=box(3, 7, 18, 13.25, 3.5) + "M7.5 8 8.5 5.6a2.6 2.6 0 0 1 2.4-1.6h2.2a2.6 2.6 0 0 1 2.4 1.6L16.5 8Z",
        cut="M17.9 10.3h.01",
        lit=dot(12, 13.4, 3),
    ),
    "ticket": dict(
        body="M3 9.25a2.75 2.75 0 0 1 2.75-2.75h12.5A2.75 2.75 0 0 1 21 9.25v1.9a2.25 2.25 0 0 0 0 4.45v1.9a2.75 2.75 0 0 1-2.75 2.75H5.75A2.75 2.75 0 0 1 3 17.5v-1.9a2.25 2.25 0 0 0 0-4.45Z",
        cut="M15.4 9.3v.01M15.4 12v.01M15.4 14.7v.01M15.4 17.4v.01",
        lit=door(9.6, 16.2, 3.8, 5.4),
    ),
    "person": dict(
        body=dot(12, 7.4, 3.9) + "M4.75 20.25v-1a7.25 7.25 0 0 1 14.5 0v1Z",
        lit=door(12, 20.25, 3.8, 4.8),
    ),
    "person-add": dict(
        body=dot(9.75, 7.5, 3.75) + "M3 20.25v-1a6.75 6.75 0 0 1 13.5 0v1Z",
        stroke="M19 7.25v5.5M16.25 10h5.5",
        lit=door(9.75, 20.25, 3.6, 4.6),
    ),
    "directions": dict(
        body="M5.75 4h9.3a2.5 2.5 0 0 1 1.85.82l3 3.3a1.3 1.3 0 0 1 0 1.76l-3 3.3a2.5 2.5 0 0 1-1.85.82h-9.3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
        stroke="M11 14v6M7.75 20.2h6.5",
        lit=dot(8.4, 9, 1.8),
    ),
    # Apps
    "calendar": dict(
        body=box(3.75, 5.5, 16.5, 14.75, 3.5),
        stroke="M8.25 3.25V5.5M15.75 3.25V5.5",
        cut="M3 10h18M8 13.5h.01M8 16.75h.01M12 13.5h.01M12 16.75h.01",
        lit=door(15.9, 17.4, 2.8, 4.4),
    ),
    "books": dict(
        body="M3.75 20.25V6.5a2 2 0 0 1 2-2H6.4a2 2 0 0 1 2 2v13.75ZM9.2 20.25V9.75a2 2 0 0 1 2-2h1.05a2 2 0 0 1 2 2v10.5ZM14.7 9.6a1.5 1.5 0 0 1 1.05-1.85l1.35-.35a1.5 1.5 0 0 1 1.85 1.05L21.7 19.1l-4.2 1.15Z",
        cut="M3 8.5h5.6M3 16.75h5.6",
        lit=door(11.72, 16.75, 2.3, 4.75),
    ),
    "music": dict(
        body=dot(6.9, 17.1, 3.15),
        stroke="M9.1 17.1V7.5a2 2 0 0 1 1.55-1.95l7.1-1.6A1.9 1.9 0 0 1 20.1 5.8v7",
        lit=dot(16.95, 15.9, 3.15),
    ),
    "plant": dict(
        body="M6.25 14.25h11.5l-1.05 4.4a2.1 2.1 0 0 1-2.05 1.6h-5.3a2.1 2.1 0 0 1-2.05-1.6ZM12 11.75C7.6 12 5 9.9 4.75 5.75 9.2 5.5 11.75 7.6 12 11.75Z",
        stroke="M12 14.25V11",
        lit="M12.4 9.5c.1-3.9 2.3-6 6.6-6 0 4.1-2.3 6.2-6.6 6Z",
    ),
    "clock": dict(
        body=dot(12, 11.75, 8.5),
        cut="M12 11.75V6.9M12 11.75l3.9 2.3",
        lit=dot(12, 11.75, 2.1),
    ),
    "coin": dict(
        body=dot(10, 12.5, 7.75),
        stroke="M16.9 5.35a7.75 7.75 0 0 1 0 14.3",
        lit=door(10, 15.1, 4.2, 5.4),
    ),
    "kettlebell": dict(
        body="M7.75 10.25h8.5a7.1 7.1 0 0 1 2.75 5.5c0 1.7-.6 3.25-1.6 4.5H6.6a7.1 7.1 0 0 1-1.6-4.5 7.1 7.1 0 0 1 2.75-5.5Z",
        stroke="M7.75 10.25 7.1 7.3A2.9 2.9 0 0 1 9.95 3.75h4.1A2.9 2.9 0 0 1 16.9 7.3l-.65 2.95",
        lit=dot(12, 15.4, 2.2),
    ),
    "cup": dict(
        body="M3.75 10h13v5a5.25 5.25 0 0 1-5.25 5.25H9A5.25 5.25 0 0 1 3.75 15Z",
        stroke="M16.75 11.5h1a2.75 2.75 0 0 1 0 5.5h-1.3M8 7c-.9-1.2.9-2.2 0-3.5M12.5 7c-.9-1.2.9-2.2 0-3.5",
        lit="M7.25 10h6a3 3 0 0 1-6 0Z",
    ),
    "cat": dict(
        body="M4.25 5c0-1 1.15-1.5 1.85-.8L9 7h6l2.9-2.8c.7-.7 1.85-.2 1.85.8v7.5a7.75 7.75 0 0 1-15.5 0Z",
        cut="M11.3 16h1.4",
        lit=dot(8.9, 12.25, 1.5) + dot(15.1, 12.25, 1.5),
    ),
    "notebook": dict(
        body=box(5.25, 3.75, 14.5, 16.5, 3),
        stroke="M3.4 8h2.6M3.4 12h2.6M3.4 16h2.6",
        cut="M10 8h5.75",
        lit="M14.6 11.2a1.4 1.4 0 0 1 0 2.8h-4a1.4 1.4 0 0 1 0-2.8Z",
    ),
    "pot": dict(
        body="M4.75 9.4a7.25 4.6 0 0 1 14.5 0ZM4.5 12.4h15V16a4.25 4.25 0 0 1-4.25 4.25h-6.5A4.25 4.25 0 0 1 4.5 16Z",
        stroke="M2.4 14h2M19.6 14h2M11 4h2",
        lit=box(5.2, 9.85, 13.6, 2.1, 0.6),
    ),
    "film": dict(
        body="M3.5 10.75h17v6.5a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3ZM3.75 9.4l-.5-1.75A2 2 0 0 1 4.65 5.2l11.9-3.2A2 2 0 0 1 19 3.4l.5 1.8Z",
        cut="M7.4 3.6l1.9 4.9M12.6 2.2l1.9 4.9",
        lit="M10.1 13.4a.7.7 0 0 1 1.05-.6l3.5 2.05a.7.7 0 0 1 0 1.2l-3.5 2.05a.7.7 0 0 1-1.05-.6Z",
    ),
    "shirt": dict(
        body="M8.5 4 3.9 6.4a1.6 1.6 0 0 0-.8 1.9l.9 3a1.3 1.3 0 0 0 1.6.9l1.4-.4v6.2a2.25 2.25 0 0 0 2.25 2.25h5.5A2.25 2.25 0 0 0 17 18v-6.2l1.4.4a1.3 1.3 0 0 0 1.6-.9l.9-3a1.6 1.6 0 0 0-.8-1.9L15.5 4a3.5 3.5 0 0 1-7 0Z",
        lit="M12.2 10.5h3v2a1.5 1.5 0 0 1-3 0Z",
    ),
    "medicine": dict(
        body=box(7, 3.5, 10, 3.6, 1.3) + box(5.25, 8.25, 13.5, 12, 3.25),
        lit="M10.9 11.1h2.2v2.05h2.05v2.2H13.1v2.05h-2.2v-2.05H8.85v-2.2h2.05Z",
    ),
    "shoe": dict(
        body="M3.2 8.4a1 1 0 0 1 1.7-.7c1.1 1 2.7 1.1 3.9.2l1.4-1a1 1 0 0 1 1.4.2l2.6 3.7c.7 1 1.7 1.6 2.9 1.8l1.6.3a2.6 2.6 0 0 1 2.2 2.6v1.4H3.2Z",
        cut="M12.9 8.2l-2.1 1.5M14.7 10.8l-2.1 1.5",
        lit=box(3.2, 17.55, 17.7, 2.7, 1.3),
    ),
    "bicycle": dict(
        stroke=dot(5.9, 16.1, 3.7)
        + dot(18.1, 16.1, 3.7)
        + "M5.9 16.1 9.1 9.6h6.6l-3.6 6.5-3.9-9.1M6.9 7h3M18.1 16.1 14.9 6.2h2.2",
        lit=dot(20, 7.6, 1.7),
    ),
    "piano": dict(
        body=box(3.25, 4.5, 17.5, 15.75, 3.25),
        cut="M2 9.5h20M8.9 10v12M15.1 10v12",
        lit="M9.9 10.5h4.2v9.75H9.9Z",
    ),
    "palette": dict(
        body="M12 3.5a8.4 8.4 0 0 0 0 16.8c1.5 0 2.1-1 1.8-2.2-.4-1.6.5-2.9 2.1-2.9h1.6c1.8 0 3-1.3 3-3.2 0-4.8-3.8-8.5-8.5-8.5Z",
        cut="M7.4 12.6h.01M9 8.4h.01",
        lit=dot(14.5, 8.5, 1.8),
    ),
    "hourglass": dict(
        body="M7 4h10v3c0 2.2-1.7 3.7-3.4 5 1.7 1.3 3.4 2.8 3.4 5v3H7v-3c0-2.2 1.7-3.7 3.4-5C8.7 10.7 7 9.2 7 7Z",
        stroke="M5.75 4.2h12.5M5.75 19.8h12.5",
        lit="M9 18a3 3 0 0 1 6 0Z",
    ),
    "lock": dict(
        body=box(4.5, 10, 15, 10.25, 3.25),
        stroke="M8 10V7.75a4 4 0 0 1 8 0V10",
        lit=door(12, 17.5, 3.2, 4.7),
    ),
    "parcel": dict(
        body=box(3.75, 4.25, 16.5, 16, 3.25),
        cut="M3 9.25h6.5M14.5 9.25h6.5",
        lit="M10.25 4.25h3.5v7.65l-1.75-1.2-1.75 1.2Z",
    ),
    "wine": dict(
        body="M7.2 3.5h9.6l.7 5.5a5.5 5.5 0 0 1-11 0Z",
        stroke="M12 14v5.9M8.5 19.9h7",
        lit="M8.7 8.25h6.6l.1.8a3.4 3.4 0 0 1-6.8 0Z",
    ),
    "cake": dict(
        body="M4 13.75a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6.5H4Z",
        stroke="M12 10.75V8.8",
        cut="M3 15.2c1.5 1.5 3 1.5 4.5 0s3-1.5 4.5 0 3 1.5 4.5 0 3-1.5 4.5 0",
        lit="M12 2.4c1.5 1.4 2 2.3 2 3.1a2 2 0 0 1-4 0c0-.8.5-1.7 2-3.1Z",
    ),
    "pram": dict(
        body="M3.5 12.25h15.5a6.25 6.25 0 0 1-6 4.75H9.5a6.25 6.25 0 0 1-6-4.75ZM10.5 10.9V3.75a7.15 7.15 0 0 0-7 7.15Z"
        + dot(7.75, 19.2, 1.5)
        + dot(14.75, 19.2, 1.5),
        stroke="M18.3 12.6l.9-3.4a1.8 1.8 0 0 1 1.7-1.3",
        lit=dot(14.1, 9.3, 2.3),
    ),
    "gift": dict(
        body=box(3.5, 7.75, 17, 3.4, 1.2)
        + "M4.75 12.4h14.5v4.85a3 3 0 0 1-3 3h-8.5a3 3 0 0 1-3-3Z",
        stroke="M12 7.6C9.5 7.6 7.4 6.7 7.4 5.2 7.4 3.2 11 3.1 12 7.6c1-4.5 4.6-4.4 4.6-2.4 0 1.5-2.1 2.4-4.6 2.4Z",
        lit="M10.4 12.4h3.2v7.85h-3.2Z",
    ),
    "weather": dict(
        body="M7.2 20.25a4.3 4.3 0 0 1-.7-8.55 5.4 5.4 0 0 1 10.3-.7 4.7 4.7 0 0 1-.6 9.25Z",
        lit=dot(16.3, 7.4, 4),
        behind=True,
    ),
}

CONTROLS = {
    "arrow-up": "M12 19V5M6.5 10.5 12 5l5.5 5.5",
    "check": "m5 12.5 4.5 4.5L19 7.5",
    "close": "m7 7 10 10M17 7 7 17",
    "down": "m7 10 5 5 5-5",
    "download": "M12 4v11m0 0 4-4m-4 4-4-4M5 13v3.5A3.5 3.5 0 0 0 8.5 20h7a3.5 3.5 0 0 0 3.5-3.5V13",
    "edit": "M5 19l.9-3.9L15.6 5.4a2.1 2.1 0 0 1 3 3L8.9 18.1 5 19Zm8.6-11.6 3 3",
    "handle": "".join(dot(x, y, 0.55) for x in (9, 15) for y in (6, 12, 18)),
    "left": "m14 7-5 5 5 5",
    "minus": "M5 12h14",
    "moon": "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z",
    "plus": "M12 5v14M5 12h14",
    "right": "m10 7 5 5-5 5",
    "search": "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4",
    "settings": dot(15, 7.75, 2.75)
    + dot(9, 16.25, 2.75)
    + "M3.75 7.75h8.5M17.75 7.75h2.5M3.75 16.25h2.5M11.75 16.25h8.5",
    "share": "M12 15V4m0 0L8 8m4-4 4 4M5 13v3.5A3.5 3.5 0 0 0 8.5 20h7a3.5 3.5 0 0 0 3.5-3.5V13",
    "star": "m12 4 2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8L7 19l1.1-5.5L4 9.7l5.6-.7L12 4Z",
    "sun": "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
    "trash": "M5 7.5h14M9.5 7.5V6.25A2.25 2.25 0 0 1 11.75 4h.5a2.25 2.25 0 0 1 2.25 2.25V7.5M7 7.5l.7 10a2.5 2.5 0 0 0 2.5 2.35h3.6a2.5 2.5 0 0 0 2.5-2.35l.7-10",
}


def number(value):
    return f"{value:.2f}".rstrip("0").rstrip(".").replace("-0.", "-.") if abs(value) > 0.004 else "0"


def path(d):
    shape = pathops.Path()
    parse_path(d, shape.getPen(glyphSet=None))
    return shape.transform(SCALE, 0, 0, SCALE, 0, 0)


def outline(d, width):
    shape = path(d)
    shape.stroke(width * SCALE, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    shape.convertConicsToQuads()
    return shape


def join(*shapes):
    result = pathops.Path()
    for shape in shapes:
        result = pathops.op(result, shape, pathops.PathOp.UNION)
    return result


def without(shape, *holes):
    return pathops.op(shape, join(*holes), pathops.PathOp.DIFFERENCE)


def data(shape):
    """Absolute M, L, Q, C and Z only, so every platform can read it with little code."""
    letters = {
        pathops.PathVerb.MOVE: "M",
        pathops.PathVerb.LINE: "L",
        pathops.PathVerb.QUAD: "Q",
        pathops.PathVerb.CUBIC: "C",
        pathops.PathVerb.CLOSE: "Z",
    }
    return "".join(
        letters[verb] + " ".join(number(v / SCALE) for point in points for v in point)
        for verb, points in shape
    )


def filled(shape):
    """Without its holes, so that on glass only the outside has edges and small details stay clean."""
    result = pathops.Path()
    for contour in shape.contours:
        hole = pathops.Path(contour)
        hole.simplify(fix_winding=True)
        result = join(result, hole)
    return result


def lamp(light):
    """The middle of an opening and half its size, for the light that spreads from it on glass."""
    left, top, right, bottom = (v / SCALE for v in light.bounds)
    half = max(right - left, bottom - top) / 2
    return [float(number(v)) for v in ((left + right) / 2, (top + bottom) / 2, half)]


def thing(body="", stroke="", cut="", lit="", behind=False):
    dark = join(path(body), outline(stroke, STROKE))
    light = path(lit)
    if behind:
        light = without(light, dark, outline(body, GAP * 2))
    else:
        dark = without(dark, light, outline(lit, GAP * 2))
    if cut:
        dark = without(dark, outline(cut, CUT))
    light = join(light)
    return {
        "solid": data(dark),
        "lit": data(light),
        "outside": data(filled(dark)),
        "lamp": lamp(light),
    }


def line(d):
    return {"line": data(path(d))}


icons = {name: thing(**parts) for name, parts in THINGS.items()}
icons |= {name: line(d) for name, d in CONTROLS.items()}
icons = dict(sorted(icons.items()))

BANNER = "Generated by packages/shared/design/icons/draw.py. Edit that file instead."
camel = lambda name: re.sub(r"-(\w)", lambda m: m[1].upper(), name)
pascal = lambda name: camel(name)[0].upper() + camel(name)[1:]

SWIFT = """// %s
import SwiftUI
import TupaTokens

/// A thing has a dark shape and a lit one. A control has only a line.
public enum TupaIcon: String, CaseIterable, Sendable {
%s

  var paths: (solid: String?, lit: String?, line: String?) {
    switch self {
%s
    }
  }

  /// For glass: the shape without its holes, and the middle and half the size of its opening.
  var gloss: (outside: String, lamp: (x: CGFloat, y: CGFloat, half: CGFloat))? {
    switch self {
%s
    default: nil
    }
  }
}

/// What glass lays over the flat colors.
private enum Gloss {
%s

  private static func stop(_ place: CGFloat, _ rgb: UInt32, _ opacity: Double) -> Gradient.Stop {
    let part = { (shift: UInt32) in Double((rgb >> shift) & 0xFF) / 255 }
    let color = Color(.sRGB, red: part(16), green: part(8), blue: part(0), opacity: opacity)
    return .init(color: color, location: place)
  }
}

extension EnvironmentValues {
  /// What is inside lies on glass, so its icons have thickness and catch the light.
  @Entry public var onGlass = false
}

/// Takes the size of its frame and the foreground style around it. On glass it has a glossy finish.
public struct TupaIconView: View {
  @Environment(\\.colorScheme) private var scheme
  @Environment(\\.onGlass) private var onGlass
  private let icon: TupaIcon
  private let lit: Bool
  private let light: TupaTokens.Pair

  /// Without `lit` the light in the thing is off, for something that is not in use. `light` is its
  /// color on something that shines itself.
  public init(
    _ icon: TupaIcon, lit: Bool = true, light: TupaTokens.Pair = TupaTokens.ColorValue.lit
  ) {
    self.icon = icon
    self.lit = lit
    self.light = light
  }

  public var body: some View {
    let paths = icon.paths
    GeometryReader { proxy in
      let unit = min(proxy.size.width, proxy.size.height) / 24
      ZStack {
        if let solid = paths.solid {
          IconShape(data: solid)
          if onGlass, let gloss = icon.gloss {
            let (x, y, half) = gloss.lamp
            IconShape(data: solid).fill(Self.fall(Gloss.body))
            IconShape(data: solid)
              .fill(Self.spread(Gloss.glow, x, y, (half + Gloss.reach) * unit)).opacity(lit ? 1 : 0)
            IconEdge(solid: solid, outside: gloss.outside, by: Gloss.farBy).fill(Self.fall(Gloss.far))
            IconEdge(solid: solid, outside: gloss.outside, by: Gloss.nearBy)
              .fill(Self.fall(Gloss.near))
          }
        }
        if let window = paths.lit {
          // Off, it is a paler part of the thing. The gap around it still shows its shape.
          IconShape(data: window).opacity(lit ? 0 : 0.72)
          IconShape(data: window).fill(Self.color(scheme == .dark ? light.dark : light.light))
            .opacity(lit ? 1 : 0)
          if onGlass, let (x, y, half) = icon.gloss?.lamp {
            IconShape(data: window)
              .fill(Self.spread(Gloss.lamp, x + half * 0.1, y - half * 0.2, half * 1.5 * unit))
              .opacity(lit ? 1 : 0)
          }
        }
        if let line = paths.line {
          IconShape(data: line)
            .stroke(style: StrokeStyle(lineWidth: 1.9 * unit, lineCap: .round, lineJoin: .round))
        }
      }
    }
    .aspectRatio(1, contentMode: .fit)
    .accessibilityHidden(true)
  }

  /// From the upper right, as in our pictures.
  private static func fall(_ gradient: Gradient) -> LinearGradient {
    LinearGradient(
      gradient: gradient, startPoint: UnitPoint(x: 16 / 24, y: 2 / 24),
      endPoint: UnitPoint(x: 8 / 24, y: 22 / 24))
  }
  private static func spread(
    _ gradient: Gradient, _ x: CGFloat, _ y: CGFloat, _ radius: CGFloat
  ) -> RadialGradient {
    RadialGradient(
      gradient: gradient, center: UnitPoint(x: x / 24, y: y / 24), startRadius: 0,
      endRadius: radius)
  }

  private static func color(_ argb: UInt32) -> Color {
    let part = { (shift: UInt32) in Double((argb >> shift) & 0xFF) / 255 }
    return Color(.sRGB, red: part(16), green: part(8), blue: part(0), opacity: part(24))
  }
}

/// The part of a shape that shows when its outside moves away.
private struct IconEdge: Shape {
  let solid: String
  let outside: String
  let by: CGSize

  func path(in rect: CGRect) -> Path {
    let unit = min(rect.width, rect.height) / 24
    let cover = IconShape(data: outside).path(in: rect)
      .offsetBy(dx: by.width * unit, dy: by.height * unit)
    return IconShape(data: solid).path(in: rect).subtracting(cover)
  }
}

/// Reads the absolute M, L, Q, C and Z commands that draw.py writes.
struct IconShape: Shape {
  let data: String

  func path(in rect: CGRect) -> Path {
    let unit = min(rect.width, rect.height) / 24
    let left = rect.midX - 12 * unit
    let top = rect.midY - 12 * unit
    var path = Path()
    var command: Character = "M"
    var token = ""
    var numbers: [CGFloat] = []

    func finishNumber() {
      if let value = Double(token) { numbers.append(CGFloat(value)) }
      token = ""
    }
    func point(_ index: Int) -> CGPoint {
      CGPoint(x: left + numbers[index * 2] * unit, y: top + numbers[index * 2 + 1] * unit)
    }
    func finishCommand() {
      finishNumber()
      switch (command, numbers.count) {
      case ("M", 2): path.move(to: point(0))
      case ("L", 2): path.addLine(to: point(0))
      case ("Q", 4): path.addQuadCurve(to: point(1), control: point(0))
      case ("C", 6): path.addCurve(to: point(2), control1: point(0), control2: point(1))
      case ("Z", _): path.closeSubpath()
      default: break
      }
      numbers = []
    }

    for character in data {
      if character == " " {
        finishNumber()
      } else if character.isLetter {
        finishCommand()
        command = character
      } else {
        token.append(character)
      }
    }
    finishCommand()
    return path
  }
}
"""

KOTLIN = """// %s
package one.tupa.design

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.PathParser

/**
 * A thing has a dark shape and a lit one. A control has only a line, drawn 1.9 wide. The grid is 24 by 24.
 * For glass, [outside] is the shape without its holes, and [lamp] is the middle of its opening and half its size.
 */
enum class TupaIcon(
  val solid: String? = null,
  val lit: String? = null,
  val line: String? = null,
  val outside: String? = null,
  val lamp: List<Float>? = null,
) {
%s;

  companion object {
    fun path(data: String): Path = PathParser().parsePathString(data).toPath()
  }
}

/** What glass lays over the flat colors. */
internal object Gloss {
%s
}
"""


def arguments(icon, separator):
    return ", ".join(
        f"{key}{separator}"
        + (f'"{value}"' if isinstance(value, str) else f"listOf({', '.join(f'{v}f' for v in value)})")
        for key, value in icon.items()
    )


def swift_case(name, icon):
    values = ", ".join(
        f'"{icon[key]}"' if key in icon else "nil" for key in ("solid", "lit", "line")
    )
    return f"    case .{camel(name)}: ({values})"


def swift_gloss(name, icon):
    return f"    case .{camel(name)}: (\"{icon['outside']}\", ({', '.join(map(str, icon['lamp']))}))"


def web_gloss():
    stops = {
        name: [[place, f"#{color:06x}", opacity] for place, color, opacity in parts]
        for name, parts in GLOSS.items()
    }
    return json.dumps({"reach": GLOW, "edges": EDGES} | stops, indent=2)


SWIFT_GLOSS = "\n".join(
    [f"  static let reach: CGFloat = {GLOW}"]
    + [f"  static let {name}By = CGSize(width: {x}, height: {y})" for name, (x, y) in EDGES.items()]
    + [
        f"  static let {name} = Gradient(stops: [\n"
        + "\n".join(f"    stop({place}, 0x{color:06X}, {opacity})," for place, color, opacity in parts)
        + "\n  ])"
        for name, parts in GLOSS.items()
    ]
)
KOTLIN_GLOSS = "\n".join(
    [f"  const val REACH = {GLOW}f"]
    + [f"  val {name}By = Offset({x}f, {y}f)" for name, (x, y) in EDGES.items()]
    + [
        f"  val {name} = arrayOf("
        + ", ".join(
            f"{place}f to Color(0x{round(opacity * 255):02X}{color:06X})" for place, color, opacity in parts
        )
        + ")"
        for name, parts in GLOSS.items()
    ]
)


def svg(icon):
    paths = ""
    if "line" in icon:
        paths = f'<path d="{icon["line"]}" fill="none" stroke="#16211e" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'
    else:
        paths = f'<path d="{icon["solid"]}" fill="#16211e"/><path d="{icon["lit"]}" fill="#ee9a45"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">{paths}</svg>\n'


(OUT / "svg").mkdir(parents=True, exist_ok=True)
for old in (OUT / "svg").glob("*.svg"):
    old.unlink()
for name, icon in icons.items():
    (OUT / "svg" / f"{name}.svg").write_text(svg(icon))
(OUT / "icons.ts").write_text(
    f"// {BANNER}\nexport const icons = {json.dumps(icons, indent=2)} as const;\n"
    f"\n/** What glass lays over the flat colors. */\nexport const gloss = {web_gloss()} as const;\n"
)
(OUT / "TupaIcons.swift").write_text(
    SWIFT
    % (
        BANNER,
        "\n".join(f"  case {camel(name)}" for name in icons),
        "\n".join(swift_case(name, icon) for name, icon in icons.items()),
        "\n".join(swift_gloss(name, icon) for name, icon in icons.items() if "lamp" in icon),
        SWIFT_GLOSS,
    )
)
(OUT / "TupaIcons.kt").write_text(
    KOTLIN
    % (BANNER, ",\n".join(f"  {pascal(name)}({arguments(icon, ' = ')})" for name, icon in icons.items()), KOTLIN_GLOSS)
)
print(f"{len(THINGS)} things and {len(CONTROLS)} controls")
