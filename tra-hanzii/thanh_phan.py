"""Tạo thanh-phan.json (chữ -> ít thành phần nhất) từ ids.txt của github.com/cjkvi/cjkvi-ids.
Dùng: python thanh_phan.py <ids.txt>"""
import json, re, sys
from pathlib import Path

ARITY = {c: 2 for c in "⿰⿱⿴⿵⿶⿷⿸⿹⿺⿻"} | {"⿲": 3, "⿳": 3}

def parse(s, i=0):
    """Cây cấu tạo: một chữ, hoặc (chuỗi IDS, [các nhánh])."""
    c = s[i]
    if c not in ARITY:
        return c, i + 1
    kids, j = [], i + 1
    for _ in range(ARITY[c]):
        kid, j = parse(s, j)
        kids.append(kid)
    return (s[i:j], kids), j

rows, whole = {}, {}
for line in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines():
    p = line.split("\t")
    if line.startswith("#") or len(p) < 3:
        continue
    ids = [re.sub(r"\[.*?\]", "", x) for x in p[2:]]
    ids = [x for x in ids if "&" not in x]
    if not ids:
        continue
    rows[p[1]] = ids
    for x in ids:
        if len(x) > 1 and (x not in whole or "\u4e00" <= p[1] <= "\u9fff" < whole[x]):
            whole[x] = p[1]

def good(c):
    return ("\u2e80" <= c <= "\u9fff" and not "\u31c0" <= c <= "\u31ef") or c >= "\U00020000"

def pieces(node, top=False):
    """Nhánh nào đã là một chữ có sẵn thì giữ nguyên cả mảng, không tách tiếp."""
    if isinstance(node, str):
        return [node]
    if not top and node[0] in whole:
        return [whole[node[0]]]
    return [x for kid in node[1] for x in pieces(kid)]

def split(c):
    best = None
    for x in rows.get(c, []):
        try:
            got = [y for y in pieces(parse(x)[0], True) if good(y) and y != c]
        except IndexError:
            continue
        if got and (best is None or len(got) < len(best)):
            best = got
    return "".join(best or [])

out = {c: split(c) for c in rows if "\u3400" <= c <= "\u9fff"}
# Chữ hiếm ngoài khoảng trên thì chỉ lấy những chữ đang làm thành phần.
for c in {x for v in out.values() for x in v} - out.keys():
    out[c] = split(c)
out = {c: v for c, v in out.items() if v}
# Khoá "": 3755 chữ thông dụng nhất (GB 2312 bậc 1), để lấy ví dụ chữ khác cùng chứa một mảng.
out[""] = "".join(bytes([a, b]).decode("gb2312", "ignore") for a in range(0xB0, 0xD8) for b in range(0xA1, 0xFF))
Path(__file__).with_name("thanh-phan.json").write_text(
    json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(out), {c: out.get(c) for c in "愛備展寒𢖻𤰇"})
