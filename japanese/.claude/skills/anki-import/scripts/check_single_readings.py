"""Find single-character zh cards whose audio is read with the wrong one of several readings.

A lone 假 is always spoken jiǎ, even on the card "假/仮 jià". Each multi-reading character is
compared with up to four homophones, preferably with only one reading: identical speech gives nearly
identical mp3 bytes. Wrong ones get a homophone in zh_hanzi.json ("假/仮 jià": "价"), which
import_to_anki.py then speaks.

usage: check_single_readings.py --deck "tiếng Trung"            (existing notes)
       check_single_readings.py --txt chinese.txt --date 2/1/2027   (BEFORE importing that day)
       add --apply to write zh_hanzi.json and, with --deck, replace the audio of the notes
Needs pypinyin. Neutral-tone particles are skipped.
"""
import argparse
import base64
import json
import re
import sys
import time
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from pypinyin import Style, pinyin

import audio_utils as A

sys.stdout.reconfigure(encoding="utf-8")
HANZI = re.compile(r"[\u3400-\u9fff]")


def anki(action, **params):
    body = json.dumps({"action": action, "version": 6, "params": params}).encode()
    res = json.loads(urllib.request.urlopen(
        urllib.request.Request("http://127.0.0.1:8765", body), timeout=60).read())
    if res["error"]:
        raise RuntimeError(res["error"])
    return res["result"]


def readings(ch):
    return pinyin(ch, style=Style.TONE, heteronym=True)[0]


def homophones():
    """reading -> common characters (GB2312 level 1): those with only that reading first,
    then those whose usual reading it is."""
    out, usual = {}, {}
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try:
                ch = bytes([hi, lo]).decode("gb2312")
            except UnicodeDecodeError:
                continue
            r = readings(ch)
            if len(r) == 1:
                out.setdefault(r[0], []).append(ch)
            else:
                usual.setdefault(pinyin(ch, style=Style.TONE)[0][0], []).append(ch)
    for r, chars in usual.items():
        out.setdefault(r, []).extend(chars)
    return out


def speak(ch):
    for _ in range(8):
        try:
            return A.synth_bytes(ch, A.VOICES["zh"])
        except Exception:
            time.sleep(3)
    raise RuntimeError(f"TTS failed: {ch}")


def same(a, b):
    n = min(len(a), len(b))
    return sum(x == y for x, y in zip(a, b)) / n > 0.25  # same ~0.43, different ~0.07


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--deck")
    ap.add_argument("--txt")
    ap.add_argument("--date")
    ap.add_argument("--chars", help="only these characters")
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    cards = []  # (front, back, note id, audio field)
    if a.deck:
        for n in anki("notesInfo", notes=anki("findNotes", query=f'deck:"{a.deck}"')):
            f = {k: v["value"] for k, v in n["fields"].items()}
            cards.append((f["Front"], f["Back"], n["noteId"], f["Audio"]))
    else:
        on = False
        for line in open(a.txt, encoding="utf-8"):
            line = line.strip()
            if re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}", line):
                on = [int(x) for x in line.split("/")] == [int(x) for x in a.date.split("/")]
            elif on and ":" in line:
                front, back = (x.strip() for x in line.split(":", 1))
                cards.append((front, back, None, None))
    homo, todo = homophones(), []
    for front, back, nid, audio in cards:
        term, reading = A.split_term_reading(front, "zh")[:2]
        chars = HANZI.findall(re.split(r"[/／|]", term)[0])
        reading = unicodedata.normalize("NFC", re.split(r"[/\s(]", (reading or "").strip())[0]).lower()
        if len(chars) != 1 or not reading or (a.chars and chars[0] not in a.chars) or len(readings(chars[0])) < 2:
            continue
        if reading == unicodedata.normalize("NFC", A._strip_pinyin_tones(reading)):
            continue  # neutral tone
        refs = [c for c in homo.get(reading, []) if c != chars[0]][:4]
        todo.append((front, back, nid, audio, A.tts_text_for(front, "zh", back), refs))
    texts = {t[4] for t in todo if not t[3]} | {c for t in todo for c in t[5]}
    with ThreadPoolExecutor(8) as ex:
        voice = dict(zip(texts, ex.map(speak, texts)))
    wrong = {}
    for front, back, nid, audio, text, refs in todo:
        if not refs:
            print("KHÔNG KIỂM ĐƯỢC (không có chữ đồng âm):", front)
            continue
        clip = voice[text] if not audio else base64.b64decode(
            anki("retrieveMediaFile", filename=audio[7:-1]))
        if any(same(clip, voice[c]) for c in refs):
            continue
        # A reference may be misread too, so trust only one that another reference agrees with.
        sure = next((c for c in refs for d in refs if c != d and same(voice[c], voice[d])), None)
        print("SAI" if sure else "NGHI NGỜ", front, "| đang đọc:", text, "| đồng âm:", refs, "|", back[:30])
        if sure:
            wrong[front] = (sure, nid, text)
    print(f"{len(todo)} từ đơn nhiều âm, {len(wrong)} sai")
    if not (a.apply and wrong):
        return
    m = json.load(open(A._ZH_HANZI_MAP_PATH, encoding="utf-8"))
    for front, (ref, nid, _) in wrong.items():
        m[front] = ref
        if nid:
            name = A.audio_filename(ref, "zh")
            anki("storeMediaFile", filename=name, data=base64.b64encode(voice[ref]).decode())
            anki("updateNoteFields", note={"id": nid, "fields": {"Audio": f"[sound:{name}]"}})
    with open(A._ZH_HANZI_MAP_PATH, "w", encoding="utf-8", newline="\n") as f:
        json.dump(dict(sorted(m.items())), f, ensure_ascii=False, indent=1)
    print("đã ghi zh_hanzi.json" + (" và audio Anki" if a.deck else ""))


if __name__ == "__main__":
    main()
