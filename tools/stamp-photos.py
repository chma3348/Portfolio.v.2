#!/usr/bin/env python3
"""Run on new photos after resizing them (see README, "Adding photos"):

    python3 tools/stamp-photos.py photos/thumb/NEW.jpg photos/full/NEW.jpg

Rewrites each photo's metadata losslessly: strip everything (camera serials,
previous owners' names), then write Chris's name and site. Pixels untouched:
jpegtran copies the compressed image data as-is; we only splice header
segments. Verified by decoding before/after and comparing every pixel."""
import sys, glob, os, subprocess, struct, tempfile
from PIL import Image

ARTIST = "Chris Manning"
COPY_ASCII = "Copyright Chris Manning, chrisinthewild.com"
SITE = "https://chrisinthewild.com"

ex = Image.Exif()
ex[0x013B] = ARTIST
ex[0x8298] = COPY_ASCII
exif = ex.tobytes()
if not exif.startswith(b"Exif\x00\x00"): exif = b"Exif\x00\x00" + exif

xmp = f'''<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/"
    xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
    xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/"
    xmpRights:Marked="True"
    xmpRights:WebStatement="{SITE}"
    photoshop:Credit="{ARTIST}">
   <dc:creator><rdf:Seq><rdf:li>{ARTIST}</rdf:li></rdf:Seq></dc:creator>
   <dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© {ARTIST} · chrisinthewild.com</rdf:li></rdf:Alt></dc:rights>
   <Iptc4xmpCore:CreatorContactInfo rdf:parseType="Resource">
    <Iptc4xmpCore:CiUrlWork>{SITE}</Iptc4xmpCore:CiUrlWork>
   </Iptc4xmpCore:CreatorContactInfo>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>'''.encode("utf-8")
xmp_seg = b"http://ns.adobe.com/xap/1.0/\x00" + xmp

def seg(marker, payload):
    assert len(payload) + 2 < 65536
    return b"\xff" + bytes([marker]) + struct.pack(">H", len(payload) + 2) + payload

def splice(jpg):
    assert jpg[:2] == b"\xff\xd8"
    i = 2
    # step past a JFIF APP0 if jpegtran kept one
    if jpg[i:i+2] == b"\xff\xe0":
        i += 2 + struct.unpack(">H", jpg[i+2:i+4])[0]
    return jpg[:i] + seg(0xE1, exif) + seg(0xE1, xmp_seg) + jpg[i:]

files = sys.argv[1:]
before = after = 0
for f in files:
    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as t: tmp = t.name
    subprocess.run(["jpegtran", "-copy", "none", "-optimize", "-progressive", "-outfile", tmp, f], check=True)
    new = splice(open(tmp, "rb").read()); os.remove(tmp)
    a = Image.open(f); a.load(); b = Image.open(__import__("io").BytesIO(new)); b.load()
    assert a.size == b.size and a.mode == b.mode and a.tobytes() == b.tobytes(), f"pixels differ: {f}"
    before += os.path.getsize(f); after += len(new)
    open(f, "wb").write(new)
print(f"{len(files)} files, pixels identical, {before//1024} KB -> {after//1024} KB")
