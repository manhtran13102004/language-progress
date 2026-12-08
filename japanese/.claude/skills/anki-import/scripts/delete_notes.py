#!/usr/bin/env python3
"""Delete Anki notes in a given deck whose Front matches lines in a vocab-format file
(front: back per line, same format as chinese.txt/japanese.txt/english.txt).

Usage:
    python delete_notes.py --deck "tiếng Trung" --file "../chinese/nợ.txt"

Safe by design: only deletes a note if BOTH Front and Back match a line in the file
exactly (so it won't delete a note that happens to share a Front but has a different
Back). Prints what it deleted and what it couldn't find.
"""
import sys
import re
import json
import argparse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ANKI_CONNECT_URL = "http://127.0.0.1:8765"
FULLWIDTH_SPACE = "　"


def invoke(action, **params):
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode("utf-8")
    req = urllib.request.Request(ANKI_CONNECT_URL, payload)
    with urllib.request.urlopen(req) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    if body.get("error") is not None:
        raise RuntimeError(f"AnkiConnect error on {action}: {body['error']}")
    return body["result"]


def parse_entry(line):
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
    front = re.sub(f"[{FULLWIDTH_SPACE}\\s]+", " ", front).strip()
    back = re.sub(f"[{FULLWIDTH_SPACE}\\s]+", " ", back).strip()
    return front, back


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--deck", required=True, help="Anki deck name")
    ap.add_argument("--file", required=True, help="Path to vocab-format file listing words to delete")
    ap.add_argument("--dry-run", action="store_true", help="Only show what would be deleted")
    args = ap.parse_args()

    entries = []
    with open(args.file, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line:
                continue
            parsed = parse_entry(line)
            if parsed:
                entries.append(parsed)

    if not entries:
        print(f"No parseable vocab lines found in {args.file}.")
        sys.exit(1)

    try:
        invoke("version")
    except Exception as e:
        print("Cannot reach AnkiConnect on localhost:8765.")
        print("Make sure Anki is running and the AnkiConnect add-on is installed.")
        print(f"Details: {e}")
        sys.exit(1)

    deck_names = invoke("deckNames")
    if args.deck not in deck_names:
        print(f"Deck '{args.deck}' not found. Existing decks: {', '.join(deck_names)}")
        sys.exit(1)

    to_delete, not_found, ambiguous = [], [], []
    for front, back in entries:
        esc_front = front.replace('"', '\\"')
        existing_ids = invoke("findNotes", query=f'deck:"{args.deck}" Front:"{esc_front}"')
        if not existing_ids:
            not_found.append((front, back))
            continue
        infos = invoke("notesInfo", notes=existing_ids)
        matches = [n for n in infos if n["fields"]["Back"]["value"] == back]
        if not matches:
            ambiguous.append((front, back, [n["fields"]["Back"]["value"] for n in infos]))
            continue
        for n in matches:
            to_delete.append((front, back, n["noteId"]))

    print(f"Matched {len(to_delete)} note(s) to delete in deck '{args.deck}':")
    for f, b, nid in to_delete:
        print(f"  - [{nid}] {f}: {b}")

    if not_found:
        print(f"\n{len(not_found)} entr{'y' if len(not_found)==1 else 'ies'} not found in Anki (already absent):")
        for f, b in not_found:
            print(f"  - {f}: {b}")

    if ambiguous:
        print(f"\n{len(ambiguous)} entr{'y' if len(ambiguous)==1 else 'ies'} found but Back didn't match exactly "
              "(not deleted, check manually):")
        for f, b, existing_backs in ambiguous:
            print(f"  - {f}: looking for \"{b}\" | found = {existing_backs}")

    if args.dry_run:
        print("\n[dry run] Nothing deleted.")
        return

    if to_delete:
        note_ids = [nid for _, _, nid in to_delete]
        invoke("deleteNotes", notes=note_ids)
        print(f"\nDeleted {len(note_ids)} note(s).")
    else:
        print("\nNothing to delete.")


if __name__ == "__main__":
    main()
