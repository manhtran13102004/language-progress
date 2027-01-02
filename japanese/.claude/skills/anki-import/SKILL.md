---
name: anki-import
description: Import vocab from a dated txt file (japanese.txt, chinese.txt, ...) into Anki as two-way (term<->meaning) cards with TTS pronunciation audio, via AnkiConnect. Use when the user asks to add/import today's (or a given date's) new words into Anki.
---

# Anki import (two-way, with audio)

Imports one dated section of a vocab file (`japanese.txt` -> deck **"tiếng Nhật"**,
`chinese.txt` -> deck **"tiếng Trung"**) into Anki, creating both directions per word
(term -> meaning, and meaning -> term), each with TTS pronunciation audio attached, via
the `Basic (and reversed card) + Audio` note type (a clone of `Basic (and reversed card)`
with an extra Audio field — see "Audio" section below for why it's a separate model).

Figure out which file/deck/--lang the user means from which vocab file actually has a
section for the target date (check `japanese.txt`, `chinese.txt`, and any other
`<lang>/<lang>.txt` in the workspace) — don't assume "today's words" always means Japanese.

## File format assumption

`japanese.txt` is organized in dated sections, e.g.:

```
17/8/2026
つ: tsu (っ lớn)
わるい　warui: bad
...
```

Each vocab line has a `front: back` (or `front：back` with full-width colon) shape. Lines with
no colon (section headers like "how to use anki") are skipped automatically.

## Steps

1. Make sure Anki is running and AnkiConnect is reachable (`http://127.0.0.1:8765`). If the
   script reports it can't connect, tell the user to install the AnkiConnect add-on in Anki
   (Tools > Add-ons > Get Add-ons..., code `2055492159`) and restart Anki, then retry.
2. Run the helper script from the `japanese/` project root (scripts live there but work on
   any vocab file via `--file`/relative paths):

   ```
   python .claude/skills/anki-import/scripts/import_to_anki.py --file "japanese.txt" --lang ja
   python .claude/skills/anki-import/scripts/import_to_anki.py --file "../chinese/chinese.txt" --deck "tiếng Trung" --lang zh
   ```

   - Defaults to today's date section (`d/m/yyyy`, matching the file's own header format) and
     deck `tiếng Nhật`. Pass `--date d/m/yyyy` to import a different day's section, or `--deck`
     if the target deck differs.
   - Always pass `--lang`: `ja` / `zh` give the note TTS audio (see "Audio" below); `en`
     (deck `tiếng Anh`, file `../english/english.txt`) instead appends IPA to word/short-phrase
     Fronts and generates no audio — the user asked for pronunciation *text* there, not mp3s.
     Without `--lang`, there's no audio and no IPA, and the note goes on the plain
     `Basic (and reversed card)` model.
   - For `--lang zh`, add the new words' Hanzi to `scripts/zh_hanzi.json` **before** running
     the import, or the audio falls back to the unreliable pinyin path — see "Audio" below.
   - The script tags every note it adds with the section date in `YYYY-MM-DD` form, so re-runs
     and duplicate checks stay scoped to that day.
3. The script processes entries one at a time against Anki's live state (not one bulk call),
   because Anki's built-in duplicate check only compares the **Front** field. It reports three
   buckets:
   - **Added** — new Front, added normally.
   - **Skipped (exact duplicate)** — Front *and* Back both already exist; safe to drop silently.
   - **Pending confirmation** — Front already exists but with a *different* Back (e.g. a true
     homophone / second sense in Chinese or Japanese — same pinyin/kana, different meaning).
     Not added by this run; step 4 adds them.
4. **Front collisions are always added, without asking, then reported** (user decision
   2027-01-01). Note the pending list from the first run, then re-run the same command with
   `--force-add-all`. It re-checks the same date section and adds only the pending entries;
   exact Front+Back duplicates are still skipped.
5. Relay the full summary to the user each run: how many were added, how many exact duplicates
   were skipped, and which entries collided (by name, with both the new and existing Back
   values, so they can ask to remove one).
6. Two-way recall is automatic: because the note type is `Basic (and reversed card)`, each
   imported word produces **2 cards** — one asking the Japanese term for its meaning, one asking
   the meaning for the Japanese term. Don't create a second note manually for the reverse
   direction.
6b. **Chinese only — refresh the pinyin-sorted file.** After any `--lang zh` import run
   (including `--force-add` re-runs), launch a background subagent (Agent tool) to regenerate
   `chinese/chinese_theo_pinyin.txt` — the user asked for this to happen every time, via an
   agent. Its job: run

   ```
   python .claude/skills/anki-import/scripts/sort_chinese_pinyin.py --file "../chinese/chinese.txt"
   ```

   from the `japanese/` root (output lands next to `chinese.txt`), then report the counts and
   any "unknown pinyin" lines. Relay that to the user. If unknown-pinyin lines show up, add
   them to `OVERRIDES` in the script rather than leaving them in the unknown bucket.
7. Entries are shuffled once before adding. Anki's default new-card order follows note creation
   order, so importing straight from the file would show new cards in the same topic-clustered
   order they were written in; shuffling spreads them out instead.

## Notes / edge cases

- If the target date section doesn't exist in the file, the script lists the available dates —
  ask the user which one they meant, or check whether today's words were actually appended.
- If the deck name doesn't match, the script lists existing decks — confirm the right one with
  the user rather than creating a new deck silently.
- Front collisions never block an import and need no confirmation (see step 4).

## Hidden pinyin / romaji (hint button)

The audio note type also has **Term**, **Pinyin**, **Romaji** fields (added 2026-12-02, user's
choice over a JS toggle). When a Front is cleanly "<Hanzi/kana> <latin reading>" ("鸡 jī",
"わるい warui", "ちかい (chikai)", "… | sentence romaji"), `audio_utils.split_term_reading()`
puts the script part in Term and the reading in Pinyin (zh) / Romaji (ja); the template shows
Term large and the reading behind Anki's `{{hint:...}}` link, on both card directions. Front
itself is **unchanged** — dedup, audio and `delete_notes.py` keep keying on it. Notes with
empty Term (pinyin-only, romaji-only, grammar notes, English) render Front exactly as before.
`import_to_anki.py` fills these fields automatically; nothing extra to do per import. For zh,
a reading only counts if it's real pinyin (so "阝right" isn't split).
On the answer side both templates end with a small script that auto-clicks the hint links
(added 2026-12-08, user request), so the reading shows on its own after "Show Answer".
Editing a split note by hand in Anki means editing Term/Pinyin too, not only Front.

## Hidden Hán Việt (hint button, zh only)

Fields **Hán Việt** and **Meaning** (added 2026-12-30, user request): on the reverse card
(Vietnamese -> Chinese) the question shows Meaning, with the Hán Việt behind a hint link that
opens by itself on the answer side. `audio_utils.split_hanviet_meaning()` takes the text before
the first comma of Back when it has exactly one syllable per Hanzi; otherwise both fields stay
empty and the card shows Back as before (Hán Việt is itself the meaning, phrases without Hán
Việt, old pinyin-only notes). Back is **unchanged** — dedup, audio and `delete_notes.py` key on
it. `import_to_anki.py` fills the fields automatically.

**When the visible Meaning contains the Hán Việt** (2027-01-02, user request, final version):

- **Single characters**: show the reading if that same character occurs in at least one Vietnamese
  word, so the user learns the morpheme: 饿 "ngạ, đói" (ngạ quỷ), 笑 "tiếu, cười" (tiếu lâm). Hide
  it otherwise (吃 ngật, 你 nễ), also when it only sounds like a Vietnamese syllable (跑 bào).
- **Compounds**: show it only if the whole reading is a word Vietnamese people really use, with
  (nearly) the same meaning: 学习 học tập, 反面 phản diện, 计算 kế toán.
  Words known from dubbed Chinese films and novels count as real (妹妹 muội muội, 饭店 phạn điếm,
  再见 tái kiến). Hide it when
  - it is no real Vietnamese word (明天 minh thiên, 爱好 ái hiếu, 开始 khai thủy): the user would
    just spell the Chinese word from the reading instead of recalling it from the meaning; or
  - its Vietnamese sense is off (大家 đại gia, 生气 sinh khí, 非常 phi thường, 地方 địa phương).

A reading that only appears inside a longer meaning does not count as shown: 况 is "huống, tình
huống", not "tình huống".

Shown pairs are listed as `"<Term> <hán việt>"` in `scripts/hanviet_la_nghia.json` (Term with its
slash form). **Before every zh import**, go through the new words and add the ones that qualify.

Changing a note's Back means updating
Hán Việt/Meaning too, or the reverse card keeps showing the old meaning.

## Audio

Every note gets a third **Audio** field (`[sound:....mp3]`, edge-tts neural voices:
`zh-CN-XiaoxiaoNeural` for Chinese, `ja-JP-NanamiNeural` for Japanese), on top of Front/Back.
Speech is generated at `audio_utils.TTS_RATE` (**-20%**, chosen by ear — the default rate is
too fast to follow while learning). The rate is part of the audio filename hash, so changing
it invalidates every stored filename and a `--regenerate` pass rebuilds the decks; that also
orphans the old mp3s, so tell the user to run Anki's Tools > Check Media to clear them.
Logic lives in `scripts/audio_utils.py`, shared by `import_to_anki.py` (new notes) and
`add_audio.py` (backfill for pre-existing notes: `python add_audio.py --deck "tiếng Trung" --lang zh`).

- **Why a separate note type** (`Basic (and reversed card) + Audio`, not the plain
  `Basic (and reversed card)`): that base model is Anki's shared default and may be used by
  unrelated decks elsewhere in the collection. Adding a field/template change to it would touch
  every note using it, not just these two decks. The clone keeps the blast radius to just this
  vocab. `import_to_anki.py`/`add_audio.py` create it automatically if missing (via
  `add_audio.py`'s `ensure_audio_model()`); don't add fields to the base model directly.
- **Chinese is spoken from Hanzi, via a curated map** (`scripts/zh_hanzi.json`). `chinese.txt`
  stores pinyin only, and pinyin is fundamentally ambiguous to a voice whose text frontend
  expects Hanzi: syllable boundaries have to be guessed, equal-length splits are coin flips
  ("kěnéng" -> 可能 vs 肯 + 恩), and toneless particles (de/zhe/ne/me) get an invented tone.
  Four rounds of listening tests landed here — only full Hanzi was consistently right
  (什么的, 好着呢), while every pinyin spelling of those was wrong. So `tts_text_for` looks the
  Front up in the map first.
  **When importing new Chinese words, add their Hanzi to `zh_hanzi.json` before the import** —
  the entry's Vietnamese meaning tells you which homophone is meant. A value is either a Hanzi
  string, or a `{Back value: Hanzi}` dict when one pinyin Front exists as several notes with
  different meanings ("jī" = 鸡 chicken / 机 machine). For grammar patterns, map to just the
  Chinese part ("zuì + adj" -> 最). Merge a batch with `python merge_hanzi.py < batch.json`.
  The map is speech-only — card Fronts stay pinyin, so dedup is unaffected.
- **A lone character with several readings is often read wrong** (假 always jiǎ, also on "假/仮
  jià"; 长 zhǎng, 少 shǎo, 教 jiào; found 2027-01-02). **Before every zh import** run
  `python check_single_readings.py --txt chinese.txt --date d/m/yyyy --apply`: it compares each
  such character with homophones and maps the wrong ones to a homophone in `zh_hanzi.json`
  ("假/仮 jià": "价"). Characters it lists as uncheckable need a look by hand. Audio for Drive
  must speak the same text: take it from `audio_utils.tts_text_for()`, not from the raw Hanzi.
- **Words the default voice mispronounces** (`audio_utils.ZH_VOICE_OVERRIDES`): Xiaoxiao reads
  天 as tian5 in 后天/今天/春天/夏天, so those use Xiaoyi. Add a word there when its tone is wrong;
  Drive audio must go through `audio_utils.synth_bytes()` so it gets the same voice.
- **Hanzi written on the card** (`audio_utils._zh_hanzi_in_card()`) is the second lookup,
  for Fronts not in the map: many Fronts now carry Hanzi ("鸡 jī", "东/東 dōng",
  "下个星期/下周 | ..."), so the Hanzi before any "|" is spoken (single-char variants ->
  first only; multi-char forms of equal length sharing one reading, "服务/服務 fúwù" -> first only; other alternatives -> all, comma-joined). Hand-added reverse-style notes
  ("mỗi" -> "每 (měi)") use the Hanzi leading the Back. Confirmed by ear 2026-12-02.
- **The pinyin fallback** (`audio_utils._pinyin_spaced()`) still runs for any Front not in the
  map: strip tone diacritics (base letters stay aligned 1:1 with the original), run
  `pinyinsplit` on the toneless string, slice the *original* tone-marked string at those
  boundaries, join with spaces ("hǎochī" -> "hǎo chī"); among equal-length splits it prefers
  fewer vowel-initial syllables. It's decent but not reliable — treat a missing map entry as a
  bug to fix, not a supported path. It also drops placeholder segments of "+" grammar patterns.
- **Japanese romaji is converted to kana first**: `japanese.txt` Front values are kana/kanji,
  romaji, or both (kana first, e.g. "わるい warui" — reading both says the word twice).
  `tts_text_for` takes the kana/kanji run when present. Romaji-only entries go through
  `wanakana`, which needs plain-ASCII Hepburn: macrons are expanded to double vowels and
  hyphens dropped first, since wanakana chokes on macron+sokuon ("gakkō" -> "がkkō", "jū-san"
  -> "jūーさん"). Raw romaji straight to the voice was wrong for macron-heavy words
  ("kōkyūkan"), while こうきゅうかん was right. If conversion leaves Latin letters behind
  (a Vietnamese grammar note, or a typo in the source), the original text is spoken instead.
- **Japanese reading overrides** (`scripts/ja_reading.json`, Front -> kana): kanji Fronts
  are spoken as the kanji, and a lone kanji can get the wrong reading out of context (user
  caught "生 nama" read as せい/しょう; now spoken なま). When the user flags a wrong
  reading, add the Front here and run `add_audio.py --deck "tiếng Nhật" --lang ja
  --regenerate`. Don't switch kanji Fronts to their romaji wholesale: the romaji->kana path
  gets long vowels wrong (多い ōi -> おうい, 通る tōru -> とうる).
- **English gets IPA text, not audio** (`scripts/english_utils.py`): `add_ipa_if_word` appends
  `/ˈtrænskrɪpʃən/` (via `eng_to_ipa`) to the Front of word/short-phrase entries, skipping full
  example sentences — the heuristic is that vocab entries are written lowercase in
  `english.txt` while sentences start with a capital. Entries whose transcription comes back
  with a `*` (an unknown word, e.g. the placeholder "sb") are left alone.
- **After changing anything that affects pronunciation** (voice, map, conversion logic), fix up
  existing cards with `add_audio.py --regenerate`: it re-checks notes already on the audio
  model and re-synthesizes only those whose stored filename no longer matches what
  `tts_text_for`/`audio_filename` produce now.
- If you change the TTS voice, the conversion logic, or anything else that affects
  pronunciation, generate a couple of samples and get the user to confirm by ear before running
  a bulk (re-)backfill — TTS mispronunciation is easy to miss by just reading the generated
  text, and this has bitten the deck several times.
