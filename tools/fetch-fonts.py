#!/usr/bin/env python3
"""Fetch the bundled caption and title fonts from google/fonts at a pinned
commit into apps/editor-mcp/fonts. Static files are copied as they are.
Variable fonts (Montserrat, Oswald) become one static file per weight:
libass only sees a variable font's default face. The instances get their own
family names, as Inter's do ("Montserrat ExtraBold"; Bold stays "Montserrat").
Needs fontTools (pip install fonttools). Run: python3 tools/fetch-fonts.py
"""
import hashlib, io, subprocess, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

COMMIT = '3be84ecb1cb6f259e6766badc72d86fcb28f5232'
RAW = f'https://raw.githubusercontent.com/google/fonts/{COMMIT}/'
OUT = Path(__file__).resolve().parent.parent / 'apps/editor-mcp/fonts'
NAMES = {600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black'}

# (google/fonts dir, licence file, licence saved as, static files or (variable file, family, weights))
FONTS = [
    ('ofl/montserrat', 'OFL.txt', 'OFL-Montserrat.txt', ('Montserrat[wght].ttf', 'Montserrat', [600, 700, 800, 900])),
    ('ofl/poppins', 'OFL.txt', 'OFL-Poppins.txt', ['Poppins-SemiBold.ttf', 'Poppins-Bold.ttf', 'Poppins-ExtraBold.ttf', 'Poppins-Black.ttf']),
    ('ofl/oswald', 'OFL.txt', 'OFL-Oswald.txt', ('Oswald[wght].ttf', 'Oswald', [600, 700])),
    ('ofl/bebasneue', 'OFL.txt', 'OFL-BebasNeue.txt', ['BebasNeue-Regular.ttf']),
    ('ofl/anton', 'OFL.txt', 'OFL-Anton.txt', ['Anton-Regular.ttf']),
    ('ofl/bangers', 'OFL.txt', 'OFL-Bangers.txt', ['Bangers-Regular.ttf']),
    ('ofl/abrilfatface', 'OFL.txt', 'OFL-AbrilFatface.txt', ['AbrilFatface-Regular.ttf']),
    ('ofl/kalam', 'OFL.txt', 'OFL-Kalam.txt', ['Kalam-Regular.ttf', 'Kalam-Bold.ttf']),
    ('apache/permanentmarker', 'LICENSE.txt', 'LICENSE-PermanentMarker.txt', ['PermanentMarker-Regular.ttf']),
]


def get(path: str) -> bytes:
    url = RAW + path.replace('[', '%5B').replace(']', '%5D')
    return subprocess.run(['curl', '-fsSL', url], check=True, capture_output=True).stdout


def instance(data: bytes, family: str, weight: int) -> TTFont:
    f = instancer.instantiateVariableFont(TTFont(io.BytesIO(data)), {'wght': weight})
    style = NAMES[weight]
    bold = weight == 700
    fam = family if bold else f'{family} {style}'
    sub = 'Bold' if bold else 'Regular'
    ps = f'{family}-{style}'.replace(' ', '')
    name = f['name']
    for nid in (16, 17, 21, 22, 25):
        name.removeNames(nameID=nid)
    for nid, value in ((1, fam), (2, sub), (3, f'{COMMIT[:7]};{ps}'), (4, f'{family} {style}'), (6, ps), (16, family), (17, style)):
        name.setName(value, nid, 3, 1, 0x409)
        name.setName(value, nid, 1, 0, 0)
    for rec in list(name.names):  # drop names of the old instances and axes
        if rec.nameID > 255:
            name.removeNames(nameID=rec.nameID)
    f['OS/2'].usWeightClass = weight
    f['OS/2'].fsSelection = (f['OS/2'].fsSelection & ~0b1100001) | (0b100000 if bold else 0b1000000)
    f['head'].macStyle = 1 if bold else 0
    for t in ('STAT', 'fvar', 'avar', 'gvar', 'HVAR', 'MVAR'):
        if t in f:
            del f[t]
    return f


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for d, lic, lic_as, files in FONTS:
        (OUT / lic_as).write_bytes(get(f'{d}/{lic}'))
        if isinstance(files, tuple):
            vf, family, weights = files
            data = get(f'{d}/{vf}')
            for w in weights:
                out = OUT / f'{family}-{NAMES[w]}.ttf'
                instance(data, family, w).save(out)
                print(out.name, hashlib.sha256(out.read_bytes()).hexdigest()[:12])
        else:
            for fn in files:
                (OUT / fn).write_bytes(get(f'{d}/{fn}'))
                print(fn)


if __name__ == '__main__':
    sys.exit(main())
