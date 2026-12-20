#!/usr/bin/env python3
"""Pure-Python QR Code Generator (ISO/IEC 18004).

Zero external dependencies — uses only the Python 3 standard library.
Supports UTF-8 byte mode, Versions 1–15, Error Correction L/M/Q/H,
automatic mask selection across all 8 ISO penalty-scored masks,
and exports to PNG, SVG, ASCII, or JSON.

CLI usage:
    python3 qr_generator.py "https://example.com" -o qr.png
    python3 qr_generator.py "Hello World" --format svg --ec H --fg "#0f172a"
    python3 qr_generator.py "Hello World" --format ascii
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import struct
import sys
import zlib
from typing import List, Optional, Tuple

# Error correction level -> (2-bit format indicator, display label)
EC_FORMAT_BITS = {
    "L": 0b01,  # ~7% recovery
    "M": 0b00,  # ~15% recovery
    "Q": 0b11,  # ~25% recovery
    "H": 0b10,  # ~30% recovery
}

# Alignment pattern center coordinates for Versions 1–15
ALIGNMENT_POSITIONS: dict[int, List[int]] = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
    11: [6, 30, 54],
    12: [6, 32, 58],
    13: [6, 34, 62],
    14: [6, 26, 46, 66],
    15: [6, 26, 48, 70],
}

# (ec_cw_per_block, g1_blocks, g1_data_cw, g2_blocks, g2_data_cw)
EC_TABLE: dict[tuple[int, str], tuple[int, int, int, int, int]] = {
    (1, "L"): (7, 1, 19, 0, 0),
    (1, "M"): (10, 1, 16, 0, 0),
    (1, "Q"): (13, 1, 13, 0, 0),
    (1, "H"): (17, 1, 9, 0, 0),
    (2, "L"): (10, 1, 34, 0, 0),
    (2, "M"): (16, 1, 28, 0, 0),
    (2, "Q"): (22, 1, 22, 0, 0),
    (2, "H"): (28, 1, 16, 0, 0),
    (3, "L"): (15, 1, 55, 0, 0),
    (3, "M"): (26, 1, 44, 0, 0),
    (3, "Q"): (18, 2, 17, 0, 0),
    (3, "H"): (22, 2, 13, 0, 0),
    (4, "L"): (20, 1, 80, 0, 0),
    (4, "M"): (18, 2, 32, 0, 0),
    (4, "Q"): (26, 2, 24, 0, 0),
    (4, "H"): (16, 4, 9, 0, 0),
    (5, "L"): (26, 1, 108, 0, 0),
    (5, "M"): (24, 2, 43, 0, 0),
    (5, "Q"): (18, 2, 15, 2, 16),
    (5, "H"): (22, 2, 11, 2, 12),
    (6, "L"): (18, 2, 68, 0, 0),
    (6, "M"): (16, 4, 27, 0, 0),
    (6, "Q"): (24, 4, 19, 0, 0),
    (6, "H"): (28, 4, 15, 0, 0),
    (7, "L"): (20, 2, 78, 0, 0),
    (7, "M"): (18, 4, 31, 0, 0),
    (7, "Q"): (18, 2, 14, 4, 15),
    (7, "H"): (26, 4, 13, 1, 14),
    (8, "L"): (24, 2, 97, 0, 0),
    (8, "M"): (22, 2, 38, 2, 39),
    (8, "Q"): (22, 4, 18, 2, 19),
    (8, "H"): (26, 4, 14, 2, 15),
    (9, "L"): (30, 2, 116, 0, 0),
    (9, "M"): (22, 3, 36, 2, 37),
    (9, "Q"): (20, 4, 16, 4, 17),
    (9, "H"): (24, 4, 12, 4, 13),
    (10, "L"): (18, 2, 68, 2, 69),
    (10, "M"): (26, 4, 43, 1, 44),
    (10, "Q"): (24, 6, 19, 2, 20),
    (10, "H"): (28, 6, 15, 2, 16),
    (11, "L"): (20, 4, 81, 0, 0),
    (11, "M"): (30, 1, 50, 4, 51),
    (11, "Q"): (28, 4, 22, 4, 23),
    (11, "H"): (24, 3, 12, 8, 13),
    (12, "L"): (24, 2, 92, 2, 93),
    (12, "M"): (22, 6, 36, 2, 37),
    (12, "Q"): (26, 4, 20, 6, 21),
    (12, "H"): (28, 7, 14, 4, 15),
    (13, "L"): (26, 4, 107, 0, 0),
    (13, "M"): (22, 8, 37, 1, 38),
    (13, "Q"): (24, 8, 20, 4, 21),
    (13, "H"): (22, 12, 11, 4, 12),
    (14, "L"): (30, 3, 115, 1, 116),
    (14, "M"): (24, 4, 40, 5, 41),
    (14, "Q"): (20, 11, 16, 5, 17),
    (14, "H"): (24, 11, 12, 5, 13),
    (15, "L"): (22, 5, 87, 1, 88),
    (15, "M"): (24, 5, 41, 5, 42),
    (15, "Q"): (30, 5, 24, 7, 25),
    (15, "H"): (24, 11, 12, 7, 13),
}

# Precompute GF(256) log / antilog tables using primitive polynomial 0x11D
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator_poly(degree: int) -> List[int]:
    """Compute the Reed-Solomon generator polynomial of given degree."""
    poly = [1]
    for i in range(degree):
        next_poly = [0] * (len(poly) + 1)
        root = _GF_EXP[i]
        for j, coef in enumerate(poly):
            next_poly[j] ^= coef
            next_poly[j + 1] ^= _gf_mul(coef, root)
        poly = next_poly
    return poly


def _rs_encode(data: List[int], ec_count: int) -> List[int]:
    """Compute ec_count Reed-Solomon error correction bytes for data."""
    gen = _rs_generator_poly(ec_count)
    remainder = [0] * ec_count
    for byte in data:
        factor = byte ^ remainder[0]
        remainder = remainder[1:] + [0]
        if factor != 0:
            for i in range(ec_count):
                remainder[i] ^= _gf_mul(gen[i + 1], factor)
    return remainder


def _total_data_codewords(version: int, ec_level: str) -> int:
    _, g1_blocks, g1_data, g2_blocks, g2_data = EC_TABLE[(version, ec_level)]
    return g1_blocks * g1_data + g2_blocks * g2_data


def _select_version(byte_len: int, ec_level: str) -> int:
    """Choose the smallest QR version (1–15) that fits byte_len in byte mode."""
    for version in range(1, 16):
        count_bits = 8 if version <= 9 else 16
        capacity_bytes = (_total_data_codewords(version, ec_level) * 8 - 4 - count_bits) // 8
        if byte_len <= capacity_bytes:
            return version
    max_cap = (_total_data_codewords(15, ec_level) * 8 - 4 - 16) // 8
    raise ValueError(
        f"Input is too long ({byte_len} bytes). Maximum for level {ec_level} is {max_cap} bytes."
    )


def _encode_data_codewords(payload: bytes, version: int, ec_level: str) -> List[int]:
    """Encode payload bytes into padded byte-mode data codewords."""
    total_data_cw = _total_data_codewords(version, ec_level)
    total_bits = total_data_cw * 8
    count_bits = 8 if version <= 9 else 16

    bits: List[int] = []

    def append_bits(value: int, length: int) -> None:
        for i in range(length - 1, -1, -1):
            bits.append((value >> i) & 1)

    # Byte mode indicator (0100) + character count
    append_bits(0b0100, 4)
    append_bits(len(payload), count_bits)
    for b in payload:
        append_bits(b, 8)

    # Terminator (up to 4 zero bits)
    terminator_len = min(4, total_bits - len(bits))
    append_bits(0, terminator_len)

    # Pad to byte boundary
    while len(bits) % 8 != 0:
        bits.append(0)

    # Convert to bytes
    codewords: List[int] = []
    for i in range(0, len(bits), 8):
        byte = 0
        for j in range(8):
            byte = (byte << 1) | bits[i + j]
        codewords.append(byte)

    # Pad alternating 0xEC, 0x11
    pad_bytes = (0xEC, 0x11)
    pad_idx = 0
    while len(codewords) < total_data_cw:
        codewords.append(pad_bytes[pad_idx % 2])
        pad_idx += 1

    return codewords


def _interleave_codewords(data_cw: List[int], version: int, ec_level: str) -> List[int]:
    """Split data codewords into RS blocks, compute EC bytes, and interleave."""
    ec_len, g1_blocks, g1_data, g2_blocks, g2_data = EC_TABLE[(version, ec_level)]

    data_blocks: List[List[int]] = []
    ec_blocks: List[List[int]] = []
    offset = 0

    for _ in range(g1_blocks):
        block = data_cw[offset : offset + g1_data]
        offset += g1_data
        data_blocks.append(block)
        ec_blocks.append(_rs_encode(block, ec_len))

    for _ in range(g2_blocks):
        block = data_cw[offset : offset + g2_data]
        offset += g2_data
        data_blocks.append(block)
        ec_blocks.append(_rs_encode(block, ec_len))

    interleaved: List[int] = []
    max_data_len = max(len(b) for b in data_blocks)
    for i in range(max_data_len):
        for block in data_blocks:
            if i < len(block):
                interleaved.append(block[i])
    for i in range(ec_len):
        for block in ec_blocks:
            interleaved.append(block[i])

    return interleaved


def _format_info_bits(ec_level: str, mask_id: int) -> int:
    """Compute 15-bit BCH(15,5) format information XORed with 0x5412."""
    data = (EC_FORMAT_BITS[ec_level] << 3) | mask_id
    rem = data << 10
    for i in range(4, -1, -1):
        if (rem >> (i + 10)) & 1:
            rem ^= 0x537 << i
    return ((data << 10) | rem) ^ 0x5412


def _version_info_bits(version: int) -> int:
    """Compute 18-bit BCH(18,6) version information (Versions 7+)."""
    rem = version << 12
    for i in range(5, -1, -1):
        if (rem >> (i + 12)) & 1:
            rem ^= 0x1F25 << i
    return (version << 12) | rem


def _build_base_matrix(version: int) -> Tuple[List[List[int]], List[List[bool]]]:
    """Initialize QR matrix with finder, separator, timing, alignment, and dark module."""
    size = 17 + 4 * version
    matrix = [[0] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    def set_module(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            matrix[r][c] = val
            reserved[r][c] = True

    # Finder patterns + white separators
    def place_finder(top: int, left: int) -> None:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = top + dr, left + dc
                if 0 <= r < size and 0 <= c < size:
                    in_outer = 0 <= dr <= 6 and 0 <= dc <= 6
                    if in_outer:
                        is_dark = (
                            dr in (0, 6)
                            or dc in (0, 6)
                            or (2 <= dr <= 4 and 2 <= dc <= 4)
                        )
                        set_module(r, c, 1 if is_dark else 0)
                    else:
                        set_module(r, c, 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Alignment patterns
    centers = ALIGNMENT_POSITIONS[version]
    for cy in centers:
        for cx in centers:
            # Skip positions overlapping the 3 finder patterns
            if (cy < 9 and cx < 9) or (cy < 9 and cx >= size - 8) or (cy >= size - 8 and cx < 9):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    is_dark = max(abs(dr), abs(dc)) in (0, 2)
                    set_module(cy + dr, cx + dc, 1 if is_dark else 0)

    # Timing patterns
    for i in range(8, size - 8):
        val = 1 if i % 2 == 0 else 0
        if not reserved[6][i]:
            set_module(6, i, val)
        if not reserved[i][6]:
            set_module(i, 6, val)

    # Dark module
    set_module(4 * version + 9, 8, 1)

    # Reserve format info strips
    for i in range(9):
        if i != 6:
            reserved[8][i] = True
            reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
    for i in range(7):
        reserved[size - 1 - i][8] = True

    # Reserve & write version info for Versions >= 7
    if version >= 7:
        v_bits = _version_info_bits(version)
        for i in range(18):
            bit = (v_bits >> i) & 1
            a = i // 3
            b = size - 11 + (i % 3)
            set_module(a, b, bit)
            set_module(b, a, bit)

    return matrix, reserved


def _place_format_info(matrix: List[List[int]], ec_level: str, mask_id: int) -> None:
    size = len(matrix)
    fmt = _format_info_bits(ec_level, mask_id)

    # First copy around top-left finder
    for i in range(6):
        matrix[i][8] = (fmt >> i) & 1
    matrix[7][8] = (fmt >> 6) & 1
    matrix[8][8] = (fmt >> 7) & 1
    matrix[8][7] = (fmt >> 8) & 1
    for i in range(9, 15):
        matrix[8][14 - i] = (fmt >> i) & 1

    # Second copy split between top-right and bottom-left
    for i in range(8):
        matrix[8][size - 1 - i] = (fmt >> i) & 1
    for i in range(8, 15):
        matrix[size - 15 + i][8] = (fmt >> i) & 1


def _place_data_bits(
    matrix: List[List[int]], reserved: List[List[bool]], codewords: List[int]
) -> None:
    size = len(matrix)
    bits: List[int] = []
    for cw in codewords:
        for shift in range(7, -1, -1):
            bits.append((cw >> shift) & 1)

    bit_idx = 0
    upward = True
    col = size - 1
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for row in rows:
            for c in (col, col - 1):
                if not reserved[row][c]:
                    matrix[row][c] = bits[bit_idx] if bit_idx < len(bits) else 0
                    bit_idx += 1
        upward = not upward
        col -= 2


def _mask_condition(mask_id: int, r: int, c: int) -> bool:
    if mask_id == 0:
        return (r + c) % 2 == 0
    if mask_id == 1:
        return r % 2 == 0
    if mask_id == 2:
        return c % 3 == 0
    if mask_id == 3:
        return (r + c) % 3 == 0
    if mask_id == 4:
        return (r // 2 + c // 3) % 2 == 0
    if mask_id == 5:
        return ((r * c) % 2) + ((r * c) % 3) == 0
    if mask_id == 6:
        return (((r * c) % 2) + ((r * c) % 3)) % 2 == 0
    if mask_id == 7:
        return (((r + c) % 2) + ((r * c) % 3)) % 2 == 0
    raise ValueError(f"Invalid mask ID: {mask_id}")


def _apply_mask(
    base_matrix: List[List[int]], reserved: List[List[bool]], mask_id: int
) -> List[List[int]]:
    size = len(base_matrix)
    masked = [row[:] for row in base_matrix]
    for r in range(size):
        for c in range(size):
            if not reserved[r][c] and _mask_condition(mask_id, r, c):
                masked[r][c] ^= 1
    return masked


def _calculate_penalty(matrix: List[List[int]]) -> int:
    """Compute ISO/IEC 18004 mask penalty across all 4 rules."""
    size = len(matrix)
    penalty = 0

    # Rule 1: 5+ consecutive same-color modules in rows & columns
    def score_line(line: List[int]) -> int:
        line_penalty = 0
        run_color = line[0]
        run_len = 1
        for val in line[1:]:
            if val == run_color:
                run_len += 1
            else:
                if run_len >= 5:
                    line_penalty += 3 + (run_len - 5)
                run_color = val
                run_len = 1
        if run_len >= 5:
            line_penalty += 3 + (run_len - 5)
        return line_penalty

    for r in range(size):
        penalty += score_line(matrix[r])
    for c in range(size):
        penalty += score_line([matrix[r][c] for r in range(size)])

    # Rule 2: 2x2 blocks of the same color
    for r in range(size - 1):
        for c in range(size - 1):
            v = matrix[r][c]
            if (
                v == matrix[r][c + 1]
                and v == matrix[r + 1][c]
                and v == matrix[r + 1][c + 1]
            ):
                penalty += 3

    # Rule 3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
    p1 = (1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0)
    p2 = (0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1)
    for r in range(size):
        row = tuple(matrix[r])
        for c in range(size - 10):
            seg = row[c : c + 11]
            if seg == p1 or seg == p2:
                penalty += 40
    for c in range(size):
        col = tuple(matrix[r][c] for r in range(size))
        for r in range(size - 10):
            seg = col[r : r + 11]
            if seg == p1 or seg == p2:
                penalty += 40

    # Rule 4: Balance of dark vs light modules
    dark = sum(sum(row) for row in matrix)
    total = size * size
    percent = (dark * 100) / total
    prev_multiple = int(percent // 5) * 5
    next_multiple = prev_multiple + 5
    penalty += min(abs(prev_multiple - 50) // 5, abs(next_multiple - 50) // 5) * 10

    return penalty


def generate_matrix(text: str, ec_level: str = "M") -> dict:
    """Encode UTF-8 text into the optimal QR code matrix."""
    ec = ec_level.upper()
    if ec not in EC_FORMAT_BITS:
        raise ValueError(f"Unsupported error correction level: {ec_level}. Use L, M, Q, or H.")
    if not text:
        raise ValueError("Input text cannot be empty.")

    payload = text.encode("utf-8")
    version = _select_version(len(payload), ec)
    data_cw = _encode_data_codewords(payload, version, ec)
    all_cw = _interleave_codewords(data_cw, version, ec)

    base_matrix, reserved = _build_base_matrix(version)
    _place_data_bits(base_matrix, reserved, all_cw)

    best_mask = 0
    best_penalty: Optional[int] = None
    best_matrix: Optional[List[List[int]]] = None

    for mask_id in range(8):
        candidate = _apply_mask(base_matrix, reserved, mask_id)
        _place_format_info(candidate, ec, mask_id)
        score = _calculate_penalty(candidate)
        if best_penalty is None or score < best_penalty:
            best_penalty = score
            best_mask = mask_id
            best_matrix = candidate

    assert best_matrix is not None and best_penalty is not None
    return {
        "matrix": best_matrix,
        "version": version,
        "size": len(best_matrix),
        "mask": best_mask,
        "ec_level": ec,
        "byte_length": len(payload),
        "penalty": best_penalty,
    }


def _parse_hex_color(hex_color: str) -> Tuple[int, int, int]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) != 6:
        raise ValueError(f"Invalid hex color: {hex_color}")
    try:
        return int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16)
    except ValueError as exc:
        raise ValueError(f"Invalid hex color: {hex_color}") from exc


def render_svg(
    matrix: List[List[int]],
    fg: str = "#111827",
    bg: str = "#FFFFFF",
    border: int = 4,
    scale: int = 10,
    transparent: bool = False,
) -> str:
    """Render QR matrix as a crisp standalone SVG document."""
    fg_safe = html.escape(fg, quote=True)
    bg_safe = html.escape(bg, quote=True)
    size = len(matrix)
    dim = (size + border * 2) * scale

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{dim}" height="{dim}" '
        f'viewBox="0 0 {size + border * 2} {size + border * 2}" shape-rendering="crispEdges">'
    ]
    if not transparent:
        parts.append(f'<rect width="100%" height="100%" fill="{bg_safe}"/>')

    # Build a single compact path merging consecutive dark modules per row
    d_chunks: List[str] = []
    for r, row in enumerate(matrix):
        y = r + border
        c = 0
        while c < size:
            if row[c]:
                start = c
                while c < size and row[c]:
                    c += 1
                width = c - start
                d_chunks.append(f"M{start + border},{y}h{width}v1h-{width}z")
            else:
                c += 1

    if d_chunks:
        parts.append(f'<path d="{"".join(d_chunks)}" fill="{fg_safe}"/>')
    parts.append("</svg>")
    return "".join(parts)


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    length = struct.pack(">I", len(data))
    crc = struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)
    return length + chunk_type + data + crc


def render_png(
    matrix: List[List[int]],
    fg: str = "#111827",
    bg: str = "#FFFFFF",
    border: int = 4,
    scale: int = 10,
    transparent: bool = False,
) -> bytes:
    """Render QR matrix as a valid PNG image using only stdlib struct + zlib."""
    fr, fg_g, fb = _parse_hex_color(fg)
    br, bg_g, bb = _parse_hex_color(bg)

    size = len(matrix)
    total_modules = size + border * 2
    img_dim = total_modules * scale

    if transparent:
        color_type = 6  # RGBA
        fg_px = bytes((fr, fg_g, fb, 255))
        bg_px = bytes((0, 0, 0, 0))
    else:
        color_type = 2  # RGB
        fg_px = bytes((fr, fg_g, fb))
        bg_px = bytes((br, bg_g, bb))

    raw = bytearray()
    bg_row = b"\x00" + bg_px * img_dim
    for _ in range(border * scale):
        raw.extend(bg_row)

    side_pad = bg_px * (border * scale)
    for row in matrix:
        row_pixels = bytearray()
        row_pixels.append(0)  # Filter type: None
        row_pixels.extend(side_pad)
        for cell in row:
            row_pixels.extend((fg_px if cell else bg_px) * scale)
        row_pixels.extend(side_pad)
        for _ in range(scale):
            raw.extend(row_pixels)

    for _ in range(border * scale):
        raw.extend(bg_row)

    ihdr = struct.pack(">IIBBBBB", img_dim, img_dim, 8, color_type, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)

    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def render_ascii(matrix: List[List[int]], border: int = 2) -> str:
    """Render QR matrix using Unicode half-block characters for crisp terminal output."""
    size = len(matrix)
    padded = [[0] * (size + border * 2) for _ in range(border)]
    for row in matrix:
        padded.append([0] * border + row + [0] * border)
    for _ in range(border):
        padded.append([0] * (size + border * 2))

    lines: List[str] = []
    # Pair two rows vertically with upper/lower half blocks (dark=block, light=space)
    for r in range(0, len(padded), 2):
        top = padded[r]
        bottom = padded[r + 1] if r + 1 < len(padded) else [0] * len(top)
        chars: List[str] = []
        for t, b in zip(top, bottom):
            if t == 1 and b == 1:
                chars.append("█")
            elif t == 1 and b == 0:
                chars.append("▀")
            elif t == 0 and b == 1:
                chars.append("▄")
            else:
                chars.append(" ")
        lines.append("".join(chars))
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Pure-Python QR code generator.")
    parser.add_argument("data", nargs="?", help="Text or URL to encode.")
    parser.add_argument("--ec", default="M", choices=["L", "M", "Q", "H"], help="Error correction level.")
    parser.add_argument("--fg", default="#111827", help="Foreground hex color.")
    parser.add_argument("--bg", default="#FFFFFF", help="Background hex color.")
    parser.add_argument("--border", type=int, default=4, help="Quiet zone border width in modules.")
    parser.add_argument("--scale", type=int, default=10, help="Pixel size of each QR module.")
    parser.add_argument("--transparent", action="store_true", help="Use a transparent background.")
    parser.add_argument("--format", default="png", choices=["png", "svg", "ascii"], help="Output format.")
    parser.add_argument("-o", "--output", help="Output file path (optional).")
    parser.add_argument("--json-stdin", action="store_true", help="Read request JSON from stdin and emit JSON.")
    args = parser.parse_args()

    try:
        if args.json_stdin:
            req = json.loads(sys.stdin.read() or "{}")
            data = str(req.get("data", ""))
            ec = str(req.get("ec", "M")).upper()
            fg = str(req.get("fg", "#111827"))
            bg = str(req.get("bg", "#FFFFFF"))
            border = max(0, min(12, int(req.get("border", 4))))
            scale = max(2, min(24, int(req.get("scale", 10))))
            transparent = bool(req.get("transparent", False))

            # Validate colors early
            _parse_hex_color(fg)
            _parse_hex_color(bg)

            result = generate_matrix(data, ec_level=ec)
            svg = render_svg(result["matrix"], fg=fg, bg=bg, border=border, scale=scale, transparent=transparent)
            png_bytes = render_png(result["matrix"], fg=fg, bg=bg, border=border, scale=scale, transparent=transparent)
            ascii_art = render_ascii(result["matrix"], border=min(border, 4))

            output = {
                "version": result["version"],
                "size": result["size"],
                "mask": result["mask"],
                "ecLevel": result["ec_level"],
                "byteLength": result["byte_length"],
                "penalty": result["penalty"],
                "imageDimension": (result["size"] + border * 2) * scale,
                "svg": svg,
                "pngBase64": base64.b64encode(png_bytes).decode("ascii"),
                "ascii": ascii_art,
                "pythonVersion": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            }
            sys.stdout.write(json.dumps(output))
            return 0

        if not args.data:
            parser.error("Provide text/URL to encode or use --json-stdin.")

        result = generate_matrix(args.data, ec_level=args.ec)
        if args.format == "ascii":
            art = render_ascii(result["matrix"], border=min(args.border, 4))
            if args.output:
                with open(args.output, "w", encoding="utf-8") as fh:
                    fh.write(art + "\n")
            else:
                print(art)
        elif args.format == "svg":
            svg = render_svg(
                result["matrix"],
                fg=args.fg,
                bg=args.bg,
                border=args.border,
                scale=args.scale,
                transparent=args.transparent,
            )
            if args.output:
                with open(args.output, "w", encoding="utf-8") as fh:
                    fh.write(svg)
            else:
                print(svg)
        else:
            png_bytes = render_png(
                result["matrix"],
                fg=args.fg,
                bg=args.bg,
                border=args.border,
                scale=args.scale,
                transparent=args.transparent,
            )
            out_path = args.output or "qrcode.png"
            with open(out_path, "wb") as fh:
                fh.write(png_bytes)
            print(f"Saved {out_path} (Version {result['version']}, {result['size']}x{result['size']}, EC {result['ec_level']})")
        return 0
    except Exception as exc:
        if args.json_stdin:
            sys.stderr.write(json.dumps({"error": str(exc)}))
        else:
            sys.stderr.write(f"Error: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
