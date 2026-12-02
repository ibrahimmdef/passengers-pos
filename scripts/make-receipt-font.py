# ─────────────────────────────────────────────────────────────
# Draws the receipt printer's font: public/img/receipt-font.bin
#
#   Cheap Chinese printers (our Xprinter) have no Turkish code page, so ş ğ ı İ ə
#   cannot be printed with the printer's own letters. Instead we send the printer
#   our whole font (ESC &, every character from " " to "~") at the start of each
#   ticket. The Azerbaijani letters take the places of signs receipts never use
#   (see AZ_SLOTS in src/logic/printing.ts — keep the two lists the same).
#
#   Each character: 12 x 24 dots, 12 columns x 3 bytes (top to bottom), drawn from
#   DejaVu Sans Mono. Only needed again to change the font:
#     python3 scripts/make-receipt-font.py
# ─────────────────────────────────────────────────────────────
from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/TTF/DejaVuSansMono.ttf'
SIZE, TOP, THRESHOLD = 19, 0, 90
AZ_SLOTS = {'{': 'ə', '}': 'Ə', '[': 'ş', ']': 'Ş', '\\': 'ç', '^': 'Ç', '_': 'ğ', '`': 'Ğ',
            '|': 'ı', '~': 'İ', '<': 'ö', '>': 'Ö', ';': 'ü', '$': 'Ü'}

font = ImageFont.truetype(FONT, SIZE)
out = bytearray()
for code in range(0x20, 0x7f):
    ch = AZ_SLOTS.get(chr(code), chr(code))
    im = Image.new('L', (12, 24), 0)
    ImageDraw.Draw(im).text(((12 - font.getlength(ch)) / 2, TOP), ch, font=font, fill=255)
    for col in range(12):
        for part in range(3):
            byte = 0
            for k in range(8):
                if im.getpixel((col, part * 8 + k)) > THRESHOLD:
                    byte |= 1 << (7 - k)
            out.append(byte)
open('public/img/receipt-font.bin', 'wb').write(out)
print(f'{len(out)} bytes written')
