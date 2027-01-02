"""Shared helpers for turning a vocab Front value into speakable TTS audio."""
import re
import os
import json
import asyncio
import hashlib
import tempfile
import unicodedata

import edge_tts
import wanakana
from pinyinsplit import PinyinSplit

VOICES = {
    "zh": "zh-CN-XiaoxiaoNeural",
    "ja": "ja-JP-NanamiNeural",
}

AUDIO_MODEL = "Basic (and reversed card) + Audio"
# Field holding the reading hidden behind the {{hint:...}} button, per language.
READING_FIELD = {"zh": "Pinyin", "ja": "Romaji"}
# zh only: Back split in two so the reverse card can hide the Hán Việt behind a hint.
HANVIET_FIELD = "Hán Việt"
MEANING_FIELD = "Meaning"

# Playback speed passed to edge-tts. The default rate is too fast to follow while
# learning; -20% was picked by ear. It is part of the audio filename hash below, so
# changing it invalidates every stored filename and `add_audio.py --regenerate`
# re-synthesizes the decks instead of thinking they're already up to date.
TTS_RATE = "-20%"

# zh words the default voice says with a wrong tone -> voice that says them right.
# Xiaoxiao lets 天 fall (tian5) in these; measured by pitch 2027-01-02, Xiaoyi keeps it level.
# The voice is part of the filename hash for these words only, so other files stay valid.
ZH_VOICE_OVERRIDES = {w: "zh-CN-XiaoyiNeural" for w in ("后天", "今天", "春天", "夏天")}

_pys = PinyinSplit()
_TONE_MARKS = {"́", "̀", "̌", "̄"}  # acute, grave, caron, macron
_PINYIN_LETTER_RUN = re.compile(
    r"^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+$"
)
_PINYIN_SPLIT_RE = re.compile(
    r"([^a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+)"
)
_JP_SCRIPT_RE = re.compile(r"[぀-ゟ゠-ヿー一-鿿]+")
_JP_MACRON_MAP = {"ā": "aa", "ī": "ii", "ū": "uu", "ē": "ee", "ō": "ou"}
_JP_LATIN_LEFTOVER_RE = re.compile(r"[a-zA-Z]")
_JP_TRAILING_ANNOTATION_RE = re.compile(r"\s*\([^)]*\)\s*$")

_ZH_HANZI_MAP_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "zh_hanzi.json")


def _load_zh_hanzi_map():
    """Front (pinyin) -> Hanzi, for speaking Chinese entries as Hanzi.

    Values are either a Hanzi string, or (for homophone fronts that exist as several
    notes with different meanings, e.g. 'jī' = 鸡 chicken and 机 machine) a dict of
    Back value -> Hanzi.

    chinese.txt stores pinyin only, and pinyin is inherently ambiguous to a TTS voice
    whose text frontend expects Hanzi: syllable boundaries have to be guessed, and
    toneless grammatical particles (de/zhe/ne/me) get an invented tone. Confirmed by
    ear across several rounds — '什么的' and '好着呢' were right where every pinyin
    spelling of them was wrong. The map is curated per import (the Vietnamese meaning
    on each entry disambiguates homophones); anything not in it falls back to the
    pinyin syllable-spacing path below, which is decent but not perfect.
    """
    try:
        with open(_ZH_HANZI_MAP_PATH, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


_ZH_HANZI_MAP = _load_zh_hanzi_map()

# Japanese Front -> kana to speak, for kanji whose reading the voice guesses wrong out of
# context (a lone 生 is read せい/しょう, but the card means なま "raw"). Speaking the
# kanji stays the default: the romaji->kana path gets long vowels wrong (多い ōi ->
# おうい, 通る tōru -> とうる), so only listed Fronts are overridden.
_JA_READING_MAP_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ja_reading.json")
try:
    with open(_JA_READING_MAP_PATH, encoding="utf-8") as _f:
        _JA_READING_MAP = json.load(_f)
except FileNotFoundError:
    _JA_READING_MAP = {}


def _strip_pinyin_tones(s):
    nfd = unicodedata.normalize("NFD", s)
    return unicodedata.normalize("NFC", "".join(c for c in nfd if c not in _TONE_MARKS))


def _split_pinyin_syllables(chunk):
    """Split a glued pinyin run into its syllables, e.g. 'hǎochī' -> ['hǎo', 'chī'].

    Chinese neural TTS voices are trained on Hanzi text; concatenated pinyin without
    spaces frequently gets mispronounced (e.g. 'hǎochī' -> "hao kai"). Splitting into
    individual syllables (matched against a toneless pinyin dictionary, then sliced
    back onto the original tone-marked string) fixes this reliably.

    Returns None if the chunk isn't a recognized pinyin run at all (e.g. an English or
    Vietnamese grammar-note word like "adj" or "Number").
    """
    toneless = _strip_pinyin_tones(chunk).lower()
    results = _pys.split(toneless)
    if not results:
        return None
    min_len = min(len(r) for r in results)
    shortest = [r for r in results if len(r) == min_len]
    if len(shortest) > 1:
        # Equal-length splits are still ambiguous (e.g. 'kenéng' -> ['kěn','éng'] vs
        # ['kě','néng'], both made of valid syllables but only one is the real word).
        # Mandarin syllables rarely start bare-vowel as a word-initial sound outside
        # grammatical particles, so prefer the split with fewer vowel-initial syllables
        # — it picked ['kě','néng'] correctly, confirmed by ear.
        def vowel_initial_count(r):
            return sum(1 for syl in r if syl[0] in "aeiou")
        shortest.sort(key=vowel_initial_count)
    best = shortest[0]
    out, pos = [], 0
    for syl in best:
        n = len(syl)
        out.append(chunk[pos:pos + n])
        pos += n
    return out


def _pinyin_spaced_segment(text):
    """Space out pinyin syllables across a segment. Returns (spaced_text, all_resolved) —
    all_resolved is False if any letter-run in the segment wasn't recognized pinyin."""
    parts = _PINYIN_SPLIT_RE.split(text)
    out = []
    all_resolved = True
    for part in parts:
        if not part:
            continue
        if _PINYIN_LETTER_RUN.match(part):
            syllables = _split_pinyin_syllables(part)
            if syllables is None:
                all_resolved = False
                out.append(part)
            else:
                out.append(" ".join(syllables))
        else:
            out.append(" ")
    return re.sub(r"\s+", " ", "".join(out)).strip(), all_resolved


def _pinyin_spaced(text):
    text = text.lower()  # case carries no pronunciation info; also sidesteps uppercase-accent gaps
    if "+" in text:
        # Grammar-pattern entries like "zuì + adj" or "Number + ge yuè dà" splice in an
        # English/Vietnamese placeholder for the free slot. Speak only the segments that
        # are actually Chinese — a segment with any unrecognized word in it is the
        # placeholder itself, not real content, and reading it out loud is wrong, not
        # just imprecise.
        kept = []
        for segment in text.split("+"):
            spaced, all_resolved = _pinyin_spaced_segment(segment)
            if all_resolved and spaced:
                kept.append(spaced)
        return re.sub(r"\s+", " ", " ".join(kept)).strip()
    spaced, _all_resolved = _pinyin_spaced_segment(text)
    return spaced


def _romaji_to_kana(text):
    """Convert romaji-only Front text to hiragana so ja-JP TTS pronounces it correctly.

    Kana-based neural TTS mispronounces some macron-heavy romaji when read literally
    (confirmed by ear: 'kōkyūkan' came out wrong, while 'こうきゅうかん' was correct).
    wanakana expects the plain-ASCII Hepburn convention (double letters for long vowels,
    e.g. 'gakkou'), not macron diacritics, and chokes on macron+sokuon combos (e.g.
    'gakkō' -> 'がkkō', 'jū-san' -> 'jūーさん') — so macrons are expanded to double
    vowels and hyphens (used in the source file only as a readability separator, not a
    long-vowel mark) are stripped before handing off to wanakana.
    """
    stripped = text.replace("-", "")
    for macron, doubled in _JP_MACRON_MAP.items():
        stripped = stripped.replace(macron, doubled)
    converted = wanakana.to_hiragana(stripped)
    if _JP_LATIN_LEFTOVER_RE.search(converted):
        # Conversion didn't fully take (e.g. a Vietnamese grammar note mixed in with
        # romaji, not a real vocab word) — fall back to the original text rather than
        # ship a half-converted mix of kana and Latin letters.
        return text
    return converted


_ZH_HANZI_RUN_RE = re.compile(r"[㐀-䶿一-鿿]+")
_ZH_LEADING_HANZI_RE = re.compile(r"^\s*([㐀-䶿一-鿿]+)")


def _zh_hanzi_in_card(front, back):
    """Hanzi written on the card itself, for notes not in zh_hanzi.json.

    Since late 2026 many Fronts carry the Hanzi next to the pinyin ("鸡 jī", "东/東 dōng",
    "下个星期/下周 | xià ge xīngqī/ xià zhōu"). Speaking that Hanzi is the reliable path;
    the pinyin fallback would drop the Hanzi and guess from pinyin alone. Only the part
    before "|" counts (the rest is the pinyin gloss). Single-character runs separated by
    "/" are simplified/traditional variants of one character -> speak just the first.
    Multi-character forms of equal length sharing one reading ("服务/服務 fúwù") are
    variants too -> speak only the first, or the word is heard twice. Anything else
    ("下个星期/下周 | xià ge xīngqī/ xià zhōu") is alternative words -> speak them all,
    comma-separated.

    Hand-added reverse-style notes ("mỗi" -> "每 (měi)") have no Hanzi on the Front but
    start the Back with it; that leading run is used then.
    """
    runs = _ZH_HANZI_RUN_RE.findall(front.split("|")[0])
    if runs:
        if all(len(r) == 1 for r in runs):
            return runs[0]
        # A "/" in the reading leaves a part without Hanzi, so it fails this check.
        forms = [_ZH_HANZI_RUN_RE.findall(part) for part in front.split("/")]
        if len(forms) > 1 and all(forms) and len({len("".join(f)) for f in forms}) == 1:
            return "，".join(forms[0])
        return "，".join(runs)
    if back:
        m = _ZH_LEADING_HANZI_RE.match(back)
        if m:
            return m.group(1)
    return None


def _zh_hanzi_for(front, back):
    entry = _ZH_HANZI_MAP.get(front.strip())
    if isinstance(entry, str):
        return entry
    if isinstance(entry, dict):
        if back is not None and back.strip() in entry:
            return entry[back.strip()]
        if len(entry) == 1:
            return next(iter(entry.values()))
    return None


def tts_text_for(front, lang, back=None):
    """What text to actually speak for a given Front value."""
    if lang == "zh":
        hanzi = _zh_hanzi_for(front, back) or _zh_hanzi_in_card(front, back)
        if hanzi:
            return hanzi
        return _pinyin_spaced(front)
    if lang == "ja":
        override = _JA_READING_MAP.get(front.replace("　", " ").strip())
        if override:
            return override
        # A trailing gloss that disambiguates near-synonyms — "iu (say, nhấn mạnh nội dung)"
        # vs "hanasu (talk, speak)" — belongs on the card, not in the audio.
        front = _JP_TRAILING_ANNOTATION_RE.sub("", front).strip()
        matches = _JP_SCRIPT_RE.findall(front)
        if matches:
            return "".join(matches)
        return _romaji_to_kana(front)
    return front


def audio_filename(speak_text, prefix):
    key = f"{speak_text}|rate={TTS_RATE}"
    if prefix == "zh" and speak_text in ZH_VOICE_OVERRIDES:
        key += f"|voice={ZH_VOICE_OVERRIDES[speak_text]}"
    digest = hashlib.md5(key.encode("utf-8")).hexdigest()[:12]
    return f"{prefix}_{digest}.mp3"


async def _synth(text, voice, out_path):
    await edge_tts.Communicate(text, voice, rate=TTS_RATE).save(out_path)


def synth_bytes(text, voice):
    if voice == VOICES["zh"]:
        voice = ZH_VOICE_OVERRIDES.get(text, voice)
    with tempfile.TemporaryDirectory() as td:
        out_path = os.path.join(td, "out.mp3")
        asyncio.run(_synth(text, voice, out_path))
        with open(out_path, "rb") as f:
            return f.read()


# --- Splitting a Front into the displayed term and its hidden reading -----------------
# Cards show the term (Hanzi / kana+kanji) and hide the pinyin/romaji behind Anki's
# {{hint:...}} button. Front itself stays untouched (dedup, audio and delete_notes all
# key on it); the split is written into separate Term / Pinyin / Romaji fields.
_LATIN_LETTER_RE = re.compile(r"[A-Za-z\u00c0-\u024f\u1e00-\u1eff]")
_ZH_SCRIPT_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
_READING_START = "A-Za-zＡ-Ｚａ-ｚāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüâêîôû"
_READING_CHARS = _READING_START + r"'’\-\s,.?!/()（）"
_SPLIT_RE = re.compile(
    r"^(?P<term>[^A-Za-z]*?)\s*[|｜]?\s*(?P<reading>[" + _READING_START + "（(][" + _READING_CHARS + r"]*)$"
)


def _is_pinyin_reading(reading):
    text = re.sub(r"\([^)]*\)", " ", reading.replace("（", "(").replace("）", ")"))
    tokens = [t for t in re.split(r"[\s/,.?!'’\-]+", text) if t]
    if not tokens:
        return False
    for tok in tokens:
        if not _PINYIN_LETTER_RUN.match(tok):
            return False
        # a tone mark proves it's pinyin even if the splitter doesn't know it ("é", or
        # the typo "qǜnián"); toneless tokens must split ("right" in "阝right" doesn't)
        if _strip_pinyin_tones(tok) == tok and _split_pinyin_syllables(tok) is None:
            return False
    return True


def split_term_reading(front, lang):
    """'鸡 jī' -> ('鸡', 'jī'); 'わるい warui' -> ('わるい', 'warui');
    'ちかい (chikai)' -> ('ちかい', 'chikai'). Returns (front, '') when the Front isn't
    cleanly "<script part> <latin reading>" (pinyin-only, romaji-only, Vietnamese
    grammar notes, ...), so nothing is hidden on those."""
    s = front.replace("\u00a0", " ").strip()
    script_re = _ZH_SCRIPT_RE if lang == "zh" else _JP_SCRIPT_RE
    m = _SPLIT_RE.match(s)
    if not m:
        return front, ""
    term = m.group("term").strip().rstrip("|｜").strip()
    reading = m.group("reading").strip()
    if not term or not script_re.search(term) or _LATIN_LETTER_RE.search(term):
        return front, ""
    # a reading fully wrapped in one pair of parens: "(chikai)" / "（chikai）"
    w = re.fullmatch(r"[（(]([^()（）]*)[）)]", reading)
    if w:
        reading = w.group(1).strip()
    if not reading:
        return front, ""
    if lang == "zh" and not _is_pinyin_reading(reading):
        return front, ""
    return term, reading


# --- Splitting a Chinese Back into Hán Việt and the actual meaning --------------------
# "<term> <hán việt>" pairs whose reading the visible meaning has to include ("冬 đông",
# "饿 ngạ" as in ngạ quỷ, "学习 học tập"). Curated by hand, criteria in SKILL.md.
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "hanviet_la_nghia.json"),
          encoding="utf-8") as _f:
    _HANVIET_IS_MEANING = set(json.load(_f))

_VI_SYLLABLES_RE = re.compile(r"[^\W\d_]+(?: [^\W\d_]+)*")


def hanviet_is_shown(hanviet, meaning):
    """True when the reading is one of the listed meanings by itself. Inside a longer phrase
    does not count: 况 'tình huống' does not tell the user that huống is the reading."""
    items = re.split(r"[,，;；/|]", re.sub(r"\(.*?\)", "", meaning))
    return hanviet.lower() in (i.strip().lower() for i in items)


def split_hanviet_meaning(term, back):
    """('夜间/夜間', 'dạ gian, ban đêm') -> ('dạ gian', 'ban đêm').

    The text before the first comma counts as Hán Việt only when it has exactly one
    syllable per Hanzi of the simplified form. Returns ('', '') when there is nothing to
    hide: no comma (Hán Việt is itself the meaning: '风格' -> 'phong cách'), phrases
    without Hán Việt, grammar notes. Such cards keep showing Back.

    When the pair is listed in hanviet_la_nghia.json the Hán Việt is useful in
    Vietnamese, so it is kept in the visible part: ('冬', 'đông, winter') -> ('đông', 'đông, winter')."""
    hanzi = _ZH_SCRIPT_RE.findall(re.split(r"[/／|｜]", term)[0])
    text = back.replace("&nbsp;", " ").replace("\u00a0", " ")
    parts = re.split(r"[,，;；]", text, maxsplit=1)
    if not hanzi or len(parts) < 2:
        return "", ""
    hanviet = re.sub(r"\s+", " ", unicodedata.normalize("NFC", parts[0])).strip()
    meaning = parts[1].strip()
    if not meaning or not _VI_SYLLABLES_RE.fullmatch(hanviet):
        return "", ""
    if len(hanviet.split()) != len(hanzi):
        return "", ""
    if (f"{term} {hanviet}" in _HANVIET_IS_MEANING
            and not hanviet_is_shown(hanviet, meaning)):
        meaning = f"{hanviet}, {meaning}"
    return hanviet, meaning
