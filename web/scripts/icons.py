# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11", "resvg-py>=0.2"]
# ///
"""Draws the Kolla mark and exports every icon. Run: uv run web/scripts/icons.py

The mark is a K made of three plain shapes: a bar, a coin and a quarter circle. Only the app's own colours.
"""

import io
import re
from pathlib import Path

import resvg_py
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "web/public"
TOKENS = (ROOT / "web/src/styles/tokens.css").read_text()

K = "M132 116h84v280h-84zM240 256a140 140 0 0 1 140 140H240z"


def color(name: str) -> str:
    return re.search(rf"--{name}:\s*(#[0-9a-f]{{6}})", TOKENS)[1]


def svg(*, tile: int = 512, radius: int = 0, mark: float = 1) -> str:
    """A tile of `tile` px centred on a 512 canvas, with the mark scaled around the centre."""
    edge = (512 - tile) / 2
    shift = 256 * (1 - mark)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
        f'<rect x="{edge:g}" y="{edge:g}" width="{tile}" height="{tile}" rx="{radius}" fill="{color("burgundy")}"/>'
        f'<g transform="translate({shift:g} {shift:g}) scale({mark:g})">'
        f'<path fill="{color("beige")}" d="{K}"/>'
        f'<circle cx="310" cy="178" r="62" fill="{color("sage")}"/>'
        "</g></svg>\n"
    )


def png(source: str, size: int) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=source, width=size, height=size)
    return Image.open(io.BytesIO(bytes(data)))


def main() -> None:
    icons = PUBLIC / "icons"
    icons.mkdir(parents=True, exist_ok=True)

    rounded = svg(radius=112)
    favicon = svg(radius=96, mark=1.2)  # larger mark, so it holds at 16 px
    square = svg()  # the platform cuts its own corners

    (icons / "icon.svg").write_text(rounded)
    (PUBLIC / "favicon.svg").write_text(favicon)
    for size in (192, 512):
        png(rounded, size).save(icons / f"icon-{size}.png", optimize=True)
    png(svg(mark=0.95), 512).convert("RGB").save(icons / "maskable-512.png", optimize=True)
    png(square, 180).convert("RGB").save(PUBLIC / "apple-touch-icon.png", optimize=True)

    sizes = [png(favicon, size) for size in (48, 32, 16)]
    sizes[0].save(PUBLIC / "favicon.ico", sizes=[i.size for i in sizes], append_images=sizes[1:])

    # macOS draws app icons as an 824 px tile on a 1024 px canvas.
    desktop = ROOT / "desktop/app-icon.png"
    desktop.parent.mkdir(exist_ok=True)
    png(svg(tile=412, radius=92, mark=0.8), 1024).save(desktop, optimize=True)


if __name__ == "__main__":
    main()
