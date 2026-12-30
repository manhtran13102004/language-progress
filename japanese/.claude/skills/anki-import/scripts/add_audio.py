#!/usr/bin/env python3
"""Add TTS audio to existing Anki notes in a deck, migrating them onto a note type
with a dedicated Audio field (so Front/Back stay untouched for dedup matching in
import_to_anki.py).

Usage:
  python add_audio.py --deck "tiếng Trung" --lang zh
  python add_audio.py --deck "tiếng Nhật" --lang ja
"""
import sys
import re
import json
import base64
import argparse
import urllib.request

from audio_utils import VOICES, AUDIO_MODEL, tts_text_for, audio_filename, synth_bytes

SOUND_TAG_RE = re.compile(r"\[sound:([^\]]+)\]")

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ANKI_CONNECT_URL = "http://127.0.0.1:8765"
BASE_MODEL = "Basic (and reversed card)"


def invoke(action, **params):
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode("utf-8")
    req = urllib.request.Request(ANKI_CONNECT_URL, payload)
    with urllib.request.urlopen(req) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    if body.get("error") is not None:
        raise RuntimeError(f"AnkiConnect error on {action}: {body['error']}")
    return body["result"]


TERM_HTML = ('{{#Term}}<div class="term" data-deck="{{Deck}}">{{Term}}</div>'
             '{{hint:Pinyin}}{{hint:Romaji}}{{/Term}}{{^Term}}{{Front}}{{/Term}}')
# Question of the reverse card: Meaning with the Hán Việt behind a hint link, or the
# whole Back when it wasn't split (Japanese, no Hán Việt, Hán Việt is the meaning).
BACK_HTML = ('{{#Meaning}}<div>{{Meaning}}</div>{{hint:Hán Việt}}{{/Meaning}}'
             '{{^Meaning}}{{Back}}{{/Meaning}}')
# Appended to both answer templates: auto-clicks the hint links so the pinyin/romaji
# shows by itself once the answer is revealed (question side stays hidden).
REVEAL_HINTS_JS = ("\n<script>document.querySelectorAll('a.hint')"
                   ".forEach(function(a){a.click();});</script>")
TERM_CSS = """
.term { font-size: 48px; }
.term[data-deck="tiếng Nhật"] { font-size: 32px; }
"""


def ensure_audio_model():
    """Fields: Front (original text, key for dedup/audio), Back, Audio, then Term +
    Pinyin/Romaji — notes whose Front is "<Hanzi/kana> <reading>" show Term large and
    hide the reading behind Anki's {{hint:...}} button; notes with empty Term show Front
    as before."""
    if AUDIO_MODEL in invoke("modelNames"):
        return
    styling = invoke("modelStyling", modelName=BASE_MODEL)
    invoke(
        "createModel",
        modelName=AUDIO_MODEL,
        inOrderFields=["Front", "Back", "Audio", "Term", "Pinyin", "Romaji",
                       "Hán Việt", "Meaning"],
        css=styling["css"] + TERM_CSS,
        cardTemplates=[
            {
                "Name": "Card 1",
                # Audio only on the answer side (both cards) — plays after reveal.
                "Front": TERM_HTML,
                "Back": "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}\n{{Audio}}" + REVEAL_HINTS_JS,
            },
            {
                "Name": "Card 2",
                "Front": BACK_HTML,
                "Back": "{{FrontSide}}\n\n<hr id=answer>\n\n" + TERM_HTML + "\n{{Audio}}" + REVEAL_HINTS_JS,
            },
        ],
    )
    print(f"Created note type '{AUDIO_MODEL}'.")


def store_audio(front, lang, voice, prefix, back=None):
    speak_text = tts_text_for(front, lang, back)
    filename = audio_filename(speak_text, prefix)
    data = synth_bytes(speak_text, voice)
    invoke("storeMediaFile", filename=filename, data=base64.b64encode(data).decode("ascii"))
    return filename


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--deck", required=True, help="Deck name to backfill audio for")
    ap.add_argument("--lang", required=True, choices=["zh", "ja"], help="Language of the deck")
    ap.add_argument("--prefix", default=None, help="Media filename prefix (default: --lang)")
    ap.add_argument("--limit", type=int, default=None, help="Only process the first N notes (for testing)")
    ap.add_argument("--regenerate", action="store_true",
                     help="Re-check notes already on the audio model too (not just ones still on "
                          "the base model), and re-synthesize+restore any whose current Audio "
                          "filename doesn't match what tts_text_for/audio_filename would produce "
                          "today — use after changing the TTS text logic (e.g. audio_utils.py)")
    args = ap.parse_args()
    prefix = args.prefix or args.lang
    voice = VOICES[args.lang]

    try:
        invoke("version")
    except Exception as e:
        print("Cannot reach AnkiConnect on localhost:8765.")
        print(f"Details: {e}")
        sys.exit(1)

    ensure_audio_model()

    note_ids = invoke(
        "findNotes",
        query=f'deck:"{args.deck}" note:"{BASE_MODEL}"',
    )
    if args.limit:
        note_ids = note_ids[: args.limit]

    if not note_ids:
        print(f"No notes on model '{BASE_MODEL}' left in deck '{args.deck}'.")
    else:
        infos = invoke("notesInfo", notes=note_ids)

        done, errors = 0, []
        for i, info in enumerate(infos, 1):
            front = info["fields"]["Front"]["value"]
            back = info["fields"]["Back"]["value"]
            tags = info["tags"]
            try:
                filename = store_audio(front, args.lang, voice, prefix, back)
                invoke(
                    "updateNoteModel",
                    note={
                        "id": info["noteId"],
                        "modelName": AUDIO_MODEL,
                        "fields": {
                            "Front": front,
                            "Back": back,
                            "Audio": f"[sound:{filename}]",
                        },
                        "tags": tags,
                    },
                )
                done += 1
            except Exception as e:
                errors.append((front, str(e)))
            if i % 25 == 0 or i == len(infos):
                print(f"  {i}/{len(infos)} processed...")

        print(f"\nDeck '{args.deck}': added audio + migrated {done} note(s) to '{AUDIO_MODEL}'.")
        if errors:
            print(f"{len(errors)} error(s):")
            for f, e in errors:
                print(f"  - {f}: {e}")

    if args.regenerate:
        regenerate(args.deck, args.lang, voice, prefix, args.limit)


def regenerate(deck, lang, voice, prefix, limit):
    """Re-synthesize audio for notes already on AUDIO_MODEL whose stored filename no
    longer matches what tts_text_for/audio_filename would produce (i.e. the TTS text
    logic changed since they were generated)."""
    note_ids = invoke("findNotes", query=f'deck:"{deck}" note:"{AUDIO_MODEL}"')
    if limit:
        note_ids = note_ids[:limit]
    if not note_ids:
        print(f"\nNo notes on '{AUDIO_MODEL}' in deck '{deck}' to check for regeneration.")
        return

    infos = invoke("notesInfo", notes=note_ids)
    changed, unchanged, errors = 0, 0, []
    for i, info in enumerate(infos, 1):
        front = info["fields"]["Front"]["value"]
        back = info["fields"]["Back"]["value"]
        current_audio = info["fields"]["Audio"]["value"]
        m = SOUND_TAG_RE.search(current_audio)
        current_filename = m.group(1) if m else None

        speak_text = tts_text_for(front, lang, back)
        wanted_filename = audio_filename(speak_text, prefix)

        if wanted_filename == current_filename:
            unchanged += 1
        else:
            try:
                data = synth_bytes(speak_text, voice)
                invoke("storeMediaFile", filename=wanted_filename,
                       data=base64.b64encode(data).decode("ascii"))
                invoke("updateNoteFields", note={
                    "id": info["noteId"],
                    "fields": {"Audio": f"[sound:{wanted_filename}]"},
                })
                changed += 1
            except Exception as e:
                errors.append((front, str(e)))
        if i % 25 == 0 or i == len(infos):
            print(f"  regenerate: {i}/{len(infos)} checked...")

    print(f"\nRegenerate check on '{deck}': {changed} note(s) re-synthesized, "
          f"{unchanged} already up to date.")
    if errors:
        print(f"{len(errors)} error(s):")
        for f, e in errors:
            print(f"  - {f}: {e}")


if __name__ == "__main__":
    main()
