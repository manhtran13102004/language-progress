#!/usr/bin/env python3
"""Import a dated section of japanese.txt into Anki via AnkiConnect, as two-way cards."""
import sys
import json
import re
import base64
import argparse
import datetime
import random
import urllib.request

from audio_utils import (VOICES, AUDIO_MODEL, READING_FIELD, tts_text_for, audio_filename,
                         synth_bytes, split_term_reading,
                         HANVIET_FIELD, MEANING_FIELD, hanviet_is_shown, split_hanviet_meaning)
from english_utils import add_ipa_if_word

TEXT_ONLY_LANGS = {"en"}

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ANKI_CONNECT_URL = "http://127.0.0.1:8765"
DATE_LINE_RE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})$")
FULLWIDTH_SPACE = "　"


def invoke(action, **params):
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode("utf-8")
    req = urllib.request.Request(ANKI_CONNECT_URL, payload)
    with urllib.request.urlopen(req) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    if body.get("error") is not None:
        raise RuntimeError(f"AnkiConnect error on {action}: {body['error']}")
    return body["result"]


def parse_sections(path):
    """Split the vocab file into {date(dd/mm/yyyy): [raw lines]} sections."""
    sections = {}
    current = None
    with open(path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line:
                continue
            m = DATE_LINE_RE.match(line)
            if m:
                current = line
                sections[current] = []
                continue
            if current is not None:
                sections[current].append(line)
    return sections


def parse_entry(line):
    """Split a vocab line into (front, back) on the first ':' or full-width '：'.
    Lines without a colon (headers like "how to use anki") are not vocab entries."""
    idx_half = line.find(":")
    idx_full = line.find("：")
    candidates = [i for i in (idx_half, idx_full) if i != -1]
    if not candidates:
        return None
    idx = min(candidates)
    front = line[:idx].strip(FULLWIDTH_SPACE + " \t")
    back = line[idx + 1:].strip(FULLWIDTH_SPACE + " \t")
    if not front or not back:
        return None
    # collapse full-width spaces inside the front (kana + romaji) to a single space
    front = re.sub(f"[{FULLWIDTH_SPACE}\\s]+", " ", front).strip()
    back = re.sub(f"[{FULLWIDTH_SPACE}\\s]+", " ", back).strip()
    return front, back


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--file", default="japanese.txt", help="Path to the vocab txt file")
    ap.add_argument("--date", default=None, help="Section date as d/m/yyyy (default: today)")
    ap.add_argument("--deck", default="tiếng Nhật", help="Anki deck name")
    ap.add_argument("--model", default=None,
                     help="Anki note type (must produce a reverse card for two-way recall). "
                          f"Defaults to '{AUDIO_MODEL}' when --lang is given, else 'Basic (and reversed card)'")
    ap.add_argument("--lang", default=None, choices=sorted(set(VOICES) | TEXT_ONLY_LANGS),
                     help="Vocab language: zh/ja generate TTS audio into the note's Audio field "
                          "(zh: pinyin front, syllable-spaced; ja: kana/kanji front, or full "
                          "front if it's romaji-only). en appends IPA pronunciation directly "
                          "onto word/short-phrase Front values (skips full example sentences), "
                          "no audio.")
    ap.add_argument("--force-add", default="",
                     help="Comma-separated list of Front values to add anyway despite a "
                          "front-collision with an existing note (use after asking the user "
                          "which pending collisions to keep)")
    ap.add_argument("--force-add-all", action="store_true",
                     help="Add every pending front-collision entry (use after the user "
                          "confirms all of them)")
    args = ap.parse_args()

    today = datetime.date.today()
    target_date = args.date or f"{today.day}/{today.month}/{today.year}"
    force_add = {f.strip() for f in args.force_add.split(",") if f.strip()}
    model = args.model or (AUDIO_MODEL if args.lang else "Basic (and reversed card)")
    voice = VOICES.get(args.lang) if args.lang else None

    sections = parse_sections(args.file)
    if target_date not in sections:
        available = ", ".join(sections.keys()) or "(none found)"
        print(f"No section for {target_date} in {args.file}. Available dates: {available}")
        sys.exit(1)

    entries = []
    for line in sections[target_date]:
        parsed = parse_entry(line)
        if parsed:
            entries.append(parsed)

    if not entries:
        print(f"Section {target_date} has no parseable vocab lines.")
        sys.exit(1)

    if args.lang == "en":
        entries = [(add_ipa_if_word(front), back) for front, back in entries]

    # Anki's default new-card order follows note creation order, which would
    # otherwise mirror the file's topic-grouped order. Shuffle once so new
    # cards come up interleaved instead of clustered by topic.
    random.shuffle(entries)

    tag = datetime.datetime.strptime(target_date, "%d/%m/%Y").strftime("%Y-%m-%d")

    try:
        invoke("version")
    except Exception as e:
        print("Cannot reach AnkiConnect on localhost:8765.")
        print("Make sure Anki is running and the AnkiConnect add-on (code 2055492159) is installed.")
        print(f"Details: {e}")
        sys.exit(1)

    deck_names = invoke("deckNames")
    if args.deck not in deck_names:
        print(f"Deck '{args.deck}' not found. Existing decks: {', '.join(deck_names)}")
        sys.exit(1)

    model_names = invoke("modelNames")
    if model not in model_names:
        print(f"Note type '{model}' not found. Existing note types: {', '.join(model_names)}")
        if model == AUDIO_MODEL:
            print(f"Run add_audio.py once for this deck first to create '{AUDIO_MODEL}'.")
        sys.exit(1)

    # Process sequentially (not as one bulk addNotes call): Anki's duplicate check
    # only compares the Front field, so two homophones in the same day's list
    # (same Front, different Back) collide with each other mid-batch if sent
    # together, and AnkiConnect aborts the whole call with an error instead of
    # skipping just the second one. Checking Anki's live state before each add
    # avoids that, and lets us tell true duplicates (Front AND Back match an
    # existing note) apart from front-collisions (Front matches, Back differs).
    added, skipped_dup, pending, errors = [], [], [], []
    hidden_hanviet = []
    for front, back in entries:
        esc_front = front.replace('"', '\\"')
        existing_ids = invoke("findNotes", query=f'deck:"{args.deck}" Front:"{esc_front}"')
        if existing_ids:
            infos = invoke("notesInfo", notes=existing_ids)
            exact_match = any(n["fields"]["Back"]["value"] == back for n in infos)
            if exact_match:
                skipped_dup.append((front, back))
                continue
            # Front collision, different Back (e.g. a true homophone): don't add
            # silently. Only add when the caller explicitly approved it via
            # --force-add / --force-add-all (i.e. the user was asked first).
            if not (front in force_add or args.force_add_all):
                existing_backs = [n["fields"]["Back"]["value"] for n in infos]
                pending.append((front, back, existing_backs))
                continue

        # Our own check above is deck-scoped and compares Front *and* Back; Anki's built-in
        # one only compares the first field and spans every deck sharing the note type, so it
        # rejects e.g. Japanese "ne" because Chinese "ne" exists. Ours is the authority here.
        allow_dup = True

        fields = {"Front": front, "Back": back}
        if args.lang in READING_FIELD and model == AUDIO_MODEL:
            # Card shows Term and hides the pinyin/romaji behind a {{hint:...}} button;
            # Front stays the full original text (dedup/audio key on it).
            term, reading = split_term_reading(front, args.lang)
            if reading:
                fields["Term"] = term
                fields[READING_FIELD[args.lang]] = reading
                if args.lang == "zh":
                    # Reverse card shows Meaning and hides the Hán Việt behind a hint.
                    hanviet, meaning = split_hanviet_meaning(term, back)
                    if hanviet:
                        fields[HANVIET_FIELD] = hanviet
                        fields[MEANING_FIELD] = meaning
                        if not hanviet_is_shown(hanviet, meaning):
                            hidden_hanviet.append(f"{term} {hanviet} | {meaning}")
        if voice:
            try:
                speak_text = tts_text_for(front, args.lang, back)
                filename = audio_filename(speak_text, args.lang)
                data = synth_bytes(speak_text, voice)
                invoke("storeMediaFile", filename=filename, data=base64.b64encode(data).decode("ascii"))
                fields["Audio"] = f"[sound:{filename}]"
            except Exception as e:
                errors.append((front, back, f"TTS failed: {e}"))
                continue

        note = {
            "deckName": args.deck,
            "modelName": model,
            "fields": fields,
            "options": {"allowDuplicate": allow_dup},
            "tags": [tag],
        }
        try:
            note_id = invoke("addNote", note=note)
            added.append((front, back, note_id))
        except Exception as e:
            errors.append((front, back, str(e)))

    print(f"Section: {target_date}  ->  deck '{args.deck}', tag '{tag}'")
    print(f"Added {len(added)} notes ({len(added) * 2} cards, two-way).")

    if skipped_dup:
        print(f"Skipped {len(skipped_dup)} exact duplicate(s) (Front and Back both already exist):")
        for f, b in skipped_dup:
            print(f"  - {f}: {b}")

    if pending:
        print(f"\n{len(pending)} entr{'y needs' if len(pending) == 1 else 'ies need'} confirmation "
              "(same Front already exists in Anki with a different Back — could be a real "
              "homophone/second sense, not necessarily a duplicate):")
        for f, b, existing_backs in pending:
            print(f"  - {f}: new = \"{b}\" | existing = {existing_backs}")
        print("\nAsk the user which of these to add anyway, then re-run with "
              "--force-add \"front1,front2\" (or --force-add-all) to add them.")

    if hidden_hanviet:
        print("\nHán Việt hidden on the reverse card (if it is useful in Vietnamese, see SKILL.md, "
              "add it to hanviet_la_nghia.json and update the note's Meaning):")
        for h in hidden_hanviet:
            print(f"  - {h}")

    if errors:
        print(f"\nErrors on {len(errors)} note(s):")
        for f, b, e in errors:
            print(f"  - {f}: {b}  ({e})")


if __name__ == "__main__":
    main()
