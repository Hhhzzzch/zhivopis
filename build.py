# -*- coding: utf-8 -*-
"""Build the painting deck from the course presentation.

Keeps only painting slides (2–612). Architecture and sculpture sections
that start at slide 613 are left out.
"""

import io
import json
import re
import sys
from pathlib import Path

from PIL import Image
from lxml import etree
from pptx import Presentation

PPTX = Path(r"C:\Users\user\Downloads\IRK_3_kyrs_bakalavri_ispavlen.pptx")
ROOT = Path(__file__).resolve().parent
IMG = ROOT / "img"
THUMB = IMG / "th"
PAINT_FROM = 2
PAINT_TO = 612  # slide 613 starts the architecture section

NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
}
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"

LAT = str.maketrans({
    "A": "А", "B": "В", "C": "С", "E": "Е", "H": "Н", "K": "К",
    "M": "М", "O": "О", "P": "Р", "T": "Т", "X": "Х",
    "a": "а", "c": "с", "e": "е", "o": "о", "p": "р", "x": "х",
})

SURNAME = r"[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)*"
# First initial keeps its dot; the rest may omit one ("М.В Фамилия", "Татлин В.Е").
# A trailing initial may omit its dot ("В.Е", "М.В"), but only as a single letter,
# so the next capitalized word of the title is not swallowed.
INITIALS = r"[А-ЯЁ]\.(?:\s*[А-ЯЁ](?:\.|(?![А-ЯЁа-яё]))){0,2}"
PERSON_A = rf"{INITIALS}\s*{SURNAME}"
PERSON_B = rf"{SURNAME}\s+{INITIALS}"
PERSON = rf"(?:{PERSON_A}|{PERSON_B})"
ARTIST_RE = re.compile(rf"^(?P<artist>{PERSON}(?:\s+и\s+{PERSON})?)(?P<rest>.*)$")
YEAR_RE = re.compile(
    r"(?<!\d)((?:1[7-9]|20)\d{2})(?:\s*[-,]\s*((?:1[7-9]|20)\d{2}))?"
)
DECADE_RE = re.compile(
    r"(?<!\d)((?:1[89]|20)\d{2})\s*-\s*[ех](?:\s*(?:годов|года|гг\.?|годы))?",
    re.I,
)
NOTE_PAREN = re.compile(
    r"^(?:эскиз|иллюстрац|в двух|вернее|из серии|серия\b|с синим|с черн|не оконч)",
    re.I,
)


def fix_initials(text):
    def repl(match):
        return match.group(1).translate(LAT) + "."

    return re.sub(r"(?<![A-Za-zА-Яа-яЁё])([A-Za-z])\.", repl, text)


def normalize(text):
    text = text.replace("\u00ad", "").replace("\xa0", " ")
    text = text.replace("—", "–").replace("–", "-")
    text = re.sub(r"\s+", " ", text).strip()
    text = fix_initials(text)
    text = text.replace("“", "«").replace("”", "»").replace("„", "«")
    text = re.sub(r'"([^"«»]+?)«', r"«\1»", text)
    text = re.sub(r"«([^«»]+?)\"", r"«\1»", text)
    text = re.sub(r'"([^"]+)"', r"«\1»", text)
    text = text.replace('"', "")
    text = text.replace("Портерт", "Портрет")
    return text.strip()


def canon_person(raw):
    raw = re.sub(r"\s+", " ", raw.strip()).strip(".")
    ahead = re.match(rf"^({INITIALS})\s*({SURNAME})$", raw)
    if ahead:
        initials = re.findall(r"[А-ЯЁ]", ahead.group(1))
        surname = ahead.group(2)
    else:
        behind = re.match(rf"^({SURNAME})\s+({INITIALS})$", raw)
        if not behind:
            raise ValueError(raw)
        initials = re.findall(r"[А-ЯЁ]", behind.group(2))
        surname = behind.group(1)
    return ". ".join(initials) + ". " + surname


def canon_artist(raw):
    parts = re.split(r"\s+и\s+", raw.strip())
    return " и ".join(canon_person(part) for part in parts)


def _drop_span(body, start, end):
    pre, post = body[:start], body[end:]
    extra = ""
    if pre.rfind("(") > pre.rfind(")"):
        paren = pre.rfind("(")
        close = post.find(")")
        if close != -1:
            inner_left = pre[paren + 1:].strip(" ,.-")
            inner_right = post[:close].strip(" ,.-")
            extra = " ".join(bit for bit in (inner_left, inner_right) if bit).strip(" ,.-")
            body = (pre[:paren] + " " + post[close + 1:]).strip()
        else:
            body = (pre + " " + post).strip()
    else:
        body = (pre + " " + post).strip()
    body = re.sub(r"\(\s*\)", "", body)
    body = re.sub(r"\s+", " ", body).strip(" .,-;")
    if re.fullmatch(r"[ех](?:\s+(?:годы|годов|гг\.?|г\.?))?", extra, re.I):
        extra = ""
    if re.fullmatch(r"(?:конец|начало|середина)", extra, re.I):
        extra = ""
    return body, extra


def pull_year(body):
    """Take the work's date off the caption. A decade inside the title stays."""
    decades = list(DECADE_RE.finditer(body))
    dated = []
    for match in YEAR_RE.finditer(body):
        if any(item.start() <= match.start() < item.end() for item in decades):
            continue
        dated.append(match)
    if dated:
        match = dated[-1]
        year = match.group(1)
        if match.group(2):
            year = f"{match.group(1)}–{match.group(2)}"
        start, end = match.span()
        tail = re.match(r"\s*(?:года|гг\.?|г\.)", body[end:])
        if tail:
            end += tail.end()
        body, extra = _drop_span(body, start, end)
        return year, body, extra
    if decades:
        match = decades[-1]
        # Only treat a decade as the work date when it is the dating, not the title.
        before = body[:match.start()]
        if "«" in before and "»" not in before.split("«")[-1]:
            return "", body, ""
        year = f"{match.group(1)}-е"
        body, extra = _drop_span(body, match.start(), match.end())
        return year, body, extra
    return "", body, ""


def peel(title):
    extras = []
    museum = re.search(
        r"[»\"')]\s+([А-ЯЁ][^.]{0,80}(?:музей|галерея|галереи)[^.]*)$",
        title,
    )
    if not museum:
        museum = re.search(
            r"\s+((?:[А-ЯЁ][а-яё]+\s+){1,6}(?:музей|галерея|галереи)[^.]*)$",
            title,
        )
    if museum and museum.start(1) > 0:
        extras.append(museum.group(1).strip())
        title = title[:museum.start(1)].strip(" .,-;")

    def repl(match):
        inner = match.group(1).strip()
        if NOTE_PAREN.match(inner):
            extras.append(inner)
            return ""
        return match.group(0)

    title = re.sub(r"\(([^)]*)\)", repl, title)
    title = title.strip(" .,-;")

    cycle = re.match(r"^(?:Из цикла|из цикла)\s+(«[^»]+»)\s*,\s*(«[^»]+»)$", title)
    if cycle:
        extras.append("из цикла " + cycle.group(1))
        title = cycle.group(2)

    series = re.match(r"^(«[^»]+»)\s+из серии\s+(«[^»]+»)$", title, re.I)
    if series:
        extras.append("из серии " + series.group(2))
        title = series.group(1)

    kind = re.match(r"^(триптих|диптих)\s+(«[^»]+»)$", title, re.I)
    if kind:
        extras.append(kind.group(1).lower())
        title = kind.group(2)

    split = re.match(
        r"^(.+?)\.\s+((?:Эскиз|Иллюстрация|Иллюстрации|Версальская серия|Оформление).+)$",
        title,
    )
    if split and not re.match(r"^(?:Эскиз|Иллюстрац|Оформление)", split.group(1)):
        extras.append(split.group(2).strip())
        title = split.group(1).strip()

    title = re.sub(r"\s+", " ", title).strip(" .,-;")
    title = re.sub(r"\s+г\.?$", "", title)
    title = title.replace(" - ", " — ").replace("- «", " — «")
    if title.count("«") != title.count("»"):
        title = title.replace("«", "").replace("»", "").strip()
    if title.startswith("«") and title.endswith("»") and title.count("«") == 1:
        title = title[1:-1].strip()
    kept = []
    for bit in extras:
        if re.fullmatch(r"«[^»]+»", bit.strip()):
            title = f"{title} ({bit.strip()})"
        else:
            kept.append(bit)
    return title, kept


def parse_note(note):
    text = normalize(note)
    match = ARTIST_RE.match(text)
    if not match:
        return None
    try:
        artist = canon_artist(match.group("artist"))
    except ValueError:
        return None
    body = match.group("rest").strip(" .,-;")
    year, body, year_extra = pull_year(body)
    title, extras = peel(body)
    if year_extra:
        extras.insert(0, year_extra)
    kept = []
    for bit in extras:
        bit = bit.strip(" .")
        if not bit:
            continue
        if re.fullmatch(r"«[^»]+»", bit):
            title = f"{title} ({bit})"
        else:
            kept.append(bit.replace(" - ", " — "))
    extra = ". ".join(kept)
    if not title:
        return {"artist": artist, "title": "", "year": year, "extra": extra, "raw": text}
    return {"artist": artist, "title": title, "year": year, "extra": extra, "raw": text}


def slide_pictures(slide):
    pics = []
    for pic in slide._element.findall(".//p:pic", NS):
        blip = pic.find(".//a:blip", NS)
        if blip is None:
            continue
        rid = blip.get(RID)
        xfrm = pic.find(".//a:xfrm", NS)
        off = xfrm.find("a:off", NS) if xfrm is not None else None
        left = int(off.get("x")) if off is not None else 0
        part = slide.part.rels[rid].target_part
        image = Image.open(io.BytesIO(part.blob))
        image.load()
        pics.append((left, image))
    pics.sort(key=lambda item: item[0])
    return [image for _, image in pics]


def to_rgb(image):
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        base = Image.new("RGB", rgba.size, (247, 243, 236))
        base.paste(rgba, mask=rgba.split()[-1])
        return base
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def compose(images):
    frames = [to_rgb(image) for image in images]
    if len(frames) == 1:
        return frames[0]
    height = 1000
    scaled = []
    for frame in frames:
        width = max(1, int(frame.width * height / frame.height))
        scaled.append(frame.resize((width, height), Image.Resampling.LANCZOS))
    gap = 16
    total = sum(frame.width for frame in scaled) + gap * (len(scaled) - 1)
    canvas = Image.new("RGB", (total, height), (247, 243, 236))
    x = 0
    for frame in scaled:
        canvas.paste(frame, (x, 0))
        x += frame.width + gap
    if canvas.width > 1800:
        new_h = int(canvas.height * 1800 / canvas.width)
        canvas = canvas.resize((1800, new_h), Image.Resampling.LANCZOS)
    return canvas


def save_images(image, stem):
    image = to_rgb(image)
    full = image
    long_side = max(full.size)
    if long_side > 1600:
        scale = 1600 / long_side
        full = full.resize(
            (max(1, int(full.width * scale)), max(1, int(full.height * scale))),
            Image.Resampling.LANCZOS,
        )
    full_path = IMG / f"{stem}.jpg"
    full.save(full_path, "JPEG", quality=86, optimize=True)
    thumb = full.copy()
    thumb.thumbnail((480, 480), Image.Resampling.LANCZOS)
    thumb.save(THUMB / f"{stem}.jpg", "JPEG", quality=76, optimize=True)


def main():
    parse_only = "--parse-only" in sys.argv
    presentation = Presentation(str(PPTX))
    works = []
    skipped = []
    artists = []
    for index, slide in enumerate(presentation.slides, 1):
        if index < PAINT_FROM or index > PAINT_TO:
            continue
        note = ""
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            note = slide.notes_slide.notes_text_frame.text.strip()
        parsed = parse_note(note) if note else None
        if not parsed or not parsed["title"]:
            skipped.append((index, note, parsed["artist"] if parsed else ""))
            continue
        stem = f"s{index:03d}"
        if not parse_only:
            pictures = slide_pictures(slide)
            if not pictures:
                skipped.append((index, note, parsed["artist"]))
                continue
            save_images(compose(pictures), stem)
        if parsed["artist"] not in artists:
            artists.append(parsed["artist"])
        works.append({
            "id": stem,
            "artist": parsed["artist"],
            "title": parsed["title"],
            "year": parsed["year"],
            "extra": parsed["extra"],
            "src": f"img/{stem}.jpg",
            "thumb": f"img/th/{stem}.jpg",
        })

    deck = {
        "course": "Русская живопись «серебряного века»",
        "artists": artists,
        "works": works,
    }
    if not parse_only:
        (ROOT / "js" / "data.js").write_text(
            "window.DECK = " + json.dumps(deck, ensure_ascii=False, separators=(",", ":")) + ";\n",
            encoding="utf-8",
        )
    review = ROOT / "_review.txt"
    lines = [f"works {len(works)} artists {len(artists)} skipped {len(skipped)}", ""]
    lines.append("SKIPPED")
    for item in skipped:
        lines.append(f"{item[0]} | {item[2]} | {item[1]}")
    lines.append("\nARTISTS")
    counts = {}
    for work in works:
        counts[work["artist"]] = counts.get(work["artist"], 0) + 1
    for artist in artists:
        lines.append(f"{counts[artist]:3}  {artist}")
    lines.append("\nSUSPICIOUS")
    for work in works:
        flags = []
        if YEAR_RE.search(work["title"]):
            flags.append("year-in-title")
        if len(work["title"]) < 2:
            flags.append("short")
        if len(work["title"]) > 90:
            flags.append("long")
        if not work["artist"]:
            flags.append("no-artist")
        if flags:
            lines.append(f"{work['id']} {','.join(flags)} | {work['artist']} | {work['title']} | {work['year']} | {work['extra']}")
    lines.append("\nWITH EXTRA")
    for work in works:
        if work["extra"]:
            lines.append(f"{work['id']} | {work['artist']} | {work['title']} | {work['year']} | {work['extra']}")
    review.write_text("\n".join(lines), encoding="utf-8")
    print(f"works {len(works)} artists {len(artists)} skipped {len(skipped)}")
    print("review", review)


if __name__ == "__main__":
    main()
