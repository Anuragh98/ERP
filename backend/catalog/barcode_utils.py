"""
EAN-13 barcode auto-generation and printable SVG/PNG label utilities.
"""
from __future__ import annotations

import io
import random
from typing import Optional

import barcode
from barcode.writer import ImageWriter, SVGWriter
from PIL import Image, ImageDraw, ImageFont


def calculate_ean13_check_digit(twelve_digits: str) -> str:
    """Compute the GS1 EAN-13 modulo-10 check digit for a 12-digit numeric string."""
    if len(twelve_digits) != 12 or not twelve_digits.isdigit():
        raise ValueError("EAN-13 base must be exactly 12 numeric digits.")
    total = 0
    for idx, ch in enumerate(twelve_digits):
        digit = int(ch)
        total += digit * (3 if idx % 2 == 1 else 1)
    check = (10 - (total % 10)) % 10
    return str(check)


def is_valid_ean13(code: str) -> bool:
    """Validate whether a 13-digit string has a valid EAN-13 check digit."""
    if not code or len(code) != 13 or not code.isdigit():
        return False
    return calculate_ean13_check_digit(code[:12]) == code[12]


def generate_ean13_barcode(
    sequence_num: Optional[int] = None,
    prefix: str = "890",
) -> str:
    """
    Generate a valid 13-digit EAN-13 barcode.
    Default prefix '890' corresponds to GS1 India.
    """
    if not prefix.isdigit() or len(prefix) > 6:
        raise ValueError("Prefix must be 1 to 6 numeric digits.")
    body_len = 12 - len(prefix)
    if sequence_num is not None:
        body = str(sequence_num).zfill(body_len)[-body_len:]
    else:
        max_val = 10**body_len - 1
        body = str(random.randint(1, max_val)).zfill(body_len)
    twelve = f"{prefix}{body}"
    return f"{twelve}{calculate_ean13_check_digit(twelve)}"


def _get_barcode_instance(code: str, writer):
    if is_valid_ean13(code):
        return barcode.get("ean13", code, writer=writer)
    return barcode.get("code128", code, writer=writer)


def render_barcode_svg(code: str) -> bytes:
    """Render an SVG barcode image for the given code."""
    buffer = io.BytesIO()
    bc = _get_barcode_instance(code, SVGWriter())
    bc.write(buffer, options={"module_width": 0.3, "module_height": 12.0, "font_size": 8, "quiet_zone": 2.5})
    return buffer.getvalue()


def render_barcode_png(
    code: str,
    title: str = "",
    sku: str = "",
    mrp: Optional[str] = None,
    selling_price: Optional[str] = None,
) -> bytes:
    """
    Render a printable PNG barcode sticker label (approx 50mm x 25mm @ 203 DPI = 400x200 px)
    with optional product title, SKU, MRP, and selling price.
    """
    bc_buffer = io.BytesIO()
    bc = _get_barcode_instance(code, ImageWriter())
    bc.write(
        bc_buffer,
        options={
            "module_width": 0.28,
            "module_height": 8.0,
            "font_size": 8,
            "text_distance": 3.0,
            "quiet_zone": 2.5,
            "dpi": 203,
        },
    )
    bc_buffer.seek(0)
    bc_img = Image.open(bc_buffer).convert("RGB")

    if not any([title, sku, mrp, selling_price]):
        out = io.BytesIO()
        bc_img.save(out, format="PNG")
        return out.getvalue()

    label_w, label_h = 400, 200
    canvas = Image.new("RGB", (label_w, label_h), "white")
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default()

    if title:
        draw.text((12, 8), title[:38], fill="black", font=font)
    meta_parts = []
    if sku:
        meta_parts.append(f"SKU: {sku}")
    if mrp:
        meta_parts.append(f"MRP: Rs.{mrp}")
    if selling_price:
        meta_parts.append(f"SP: Rs.{selling_price}")
    if meta_parts:
        draw.text((12, 26), " | ".join(meta_parts)[:52], fill="black", font=font)

    bc_resized = bc_img.resize((label_w - 24, 142), Image.Resampling.LANCZOS)
    canvas.paste(bc_resized, (12, 48))

    out = io.BytesIO()
    canvas.save(out, format="PNG")
    return out.getvalue()
