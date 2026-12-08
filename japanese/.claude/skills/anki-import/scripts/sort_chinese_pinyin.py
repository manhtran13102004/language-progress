#!/usr/bin/env python3
"""Regenerate chinese_theo_pinyin.txt: every vocab line of chinese.txt sorted by pinyin.

Order is dictionary-style, syllable by syllable: first syllable (toneless, ü sorts as v),
then its tone 1→4 with the neutral tone last, then the next syllable. Syllable boundaries
come from audio_utils._pinyin_spaced (pinyinsplit), the same splitter the TTS path uses.

- Entries are "front: meaning". Front is pinyin, "汉字 pinyin", "汉字/繁體 pinyin",
  "汉字 | pinyin", or a bare radical whose pinyin sits in parentheses in the meaning
  ("马: radical horse (mǎ)").
- Grammar patterns / notes ("V + O + 的 de", "zuì + adj", "u đọc thành ü khi nào") go into
  a separate section at the end, sorted alphabetically.
- Lines with no colon (headers, unfinished Vietnamese-only lines) are skipped.
- Duplicates across dates are kept, so they end up next to each other.

Usage (from anywhere):
    python sort_chinese_pinyin.py --file "D:/NGOẠI NGỮ/chinese/chinese.txt"
Output defaults to chinese_theo_pinyin.txt next to the input file.
"""
import argparse
import datetime
import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from audio_utils import _pinyin_spaced  # noqa: E402

HAN = re.compile(r"[\u2e80-\u2fff\u3400-\u9fff\uf900-\ufaff]")
TONE = {"\u0304": 1, "\u0301": 2, "\u030c": 3, "\u0300": 4}
TONED = re.compile(r"[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]")
PINYINISH = re.compile(r"[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü~]+")
PARENS = re.compile(r"[(（][^()（）]*[)）]")
# Vietnamese-only letters (never appear in pinyin) -> the front is a Vietnamese note.
VN = re.compile(r"[đơưạảãẹẻẽịỉĩọỏõụủũỳỷỹỵằắẳẵặầấẩẫậềếểễệồốổỗộờớởỡợừứửữự]", re.I)
GRAMMAR = re.compile(r"\+|\b(A|B|N|V|O|Number|sb|st)\b")
# Lines whose pinyin can't be derived from the text itself (None = treat as a note).
OVERRIDES = {
    "氵: radical water（left position）": "shuǐ",
    "太。。。了：quá + ...": None,
    "...的时候: Khi...": None,
}


def pinyin_of(line):
    front, meaning = re.split("[:：]", line, maxsplit=1)
    front = front.strip()
    if "|" in front:
        return front.split("|", 1)[1].strip()
    if HAN.search(front):
        rest = PARENS.sub("", HAN.sub("", front)).replace("/", "").strip()
        rest = re.sub(r"^(left|right)\b", "", rest).strip()
        if re.search(r"[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]", rest):
            return rest
        groups = [g.strip() for g in re.findall(r"[(（]\s*([^()（）]+?)\s*[)）]", meaning)]
        groups = [g for g in groups if PINYINISH.fullmatch(g)]
        # Prefer a tone-marked group: "(upper)（cǎo)" -> cǎo, not "upper".
        toned = [g for g in groups if TONED.search(g)]
        pick = (toned or groups or [None])[0]
        return pick.lstrip("~") if pick else None
    return front


def is_note(line):
    if line in OVERRIDES and OVERRIDES[line] is None:
        return True
    front = re.split("[:：]", line, maxsplit=1)[0]
    if "+" in front:
        return True
    if HAN.search(front.split("|")[0]):
        return False
    return bool(GRAMMAR.search(front) or VN.search(PARENS.sub("", front)))


def syllable_key(s):
    base, tone = "", 5
    for ch in unicodedata.normalize("NFD", s.lower()):
        if ch in TONE:
            tone = TONE[ch]
        elif ch == "\u0308":
            base += "v"
        elif ch.isalpha():
            base += ch
    return (base, tone)


def sort_key(pinyin):
    try:
        spaced = _pinyin_spaced(pinyin)
    except Exception:
        spaced = pinyin
    keys = [syllable_key(x) for x in re.split(r"[\s'’/-]+", spaced)]
    return [k for k in keys if k[0]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True, help="Path to chinese.txt")
    ap.add_argument("--out", default=None, help="Output path (default: chinese_theo_pinyin.txt beside --file)")
    args = ap.parse_args()
    out_path = args.out or os.path.join(os.path.dirname(os.path.abspath(args.file)), "chinese_theo_pinyin.txt")

    entries, notes, unknown = [], [], []
    with open(args.file, encoding="utf-8") as f:
        for raw in f:
            s = raw.strip()
            if not s or not re.search("[:：]", s) or re.match(r"^\d+/\d+/\d{4}", s):
                continue
            if is_note(s):
                notes.append(s)
                continue
            p = OVERRIDES.get(s) or pinyin_of(s)
            if not p:
                unknown.append(s)
                continue
            entries.append((sort_key(p), s))
    entries.sort(key=lambda e: e[0])

    today = datetime.date.today()
    out = [
        "# Toàn bộ từ vựng trong chinese.txt, sắp xếp theo pinyin "
        "(a→z, theo từng âm tiết, cùng âm thì thanh 1→4, thanh nhẹ sau cùng)",
        f"# Cập nhật ngày {today.day}/{today.month}/{today.year} — {len(entries)} từ vựng + "
        f"{len(notes)} mẫu ngữ pháp/ghi chú; bỏ qua các dòng chưa có pinyin",
        "",
    ]
    current = None
    for key, s in entries:
        letter = key[0][0][:1].upper() if key else "#"
        if letter != current:
            out += (["", f"## {letter}"] if current else [f"## {letter}"])
            current = letter
        out.append(s)
    out += ["", "## Mẫu ngữ pháp / ghi chú (không xếp theo pinyin)"] + sorted(notes, key=str.lower)
    if unknown:
        out += ["", "## Không xác định được pinyin"] + unknown
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print(f"wrote {out_path}: {len(entries)} vocab, {len(notes)} notes, {len(unknown)} unknown")
    for s in unknown:
        print("  unknown pinyin:", s)


if __name__ == "__main__":
    main()
