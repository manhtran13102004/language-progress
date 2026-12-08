"""Append IPA pronunciation to English vocab Front values, e.g. 'and' -> 'and /ænd/'."""
import eng_to_ipa as ipa


def add_ipa_if_word(front):
    """Only annotate word/short-phrase entries, not full example sentences.

    Heuristic: in english.txt, standalone vocab entries are written lowercase
    ('turn sb down', 'hallway'), while example sentences start with a capital
    letter ('I finally cracked the problem'). Sentences are skipped — per-word
    IPA glued across a whole sentence reads as clutter, not a flashcard aid.
    """
    if not front or not front[0].islower():
        return front
    transcription = ipa.convert(front)
    if "*" in transcription:
        # eng_to_ipa marks words it couldn't find (e.g. placeholders like "sb") with
        # an asterisk — an incomplete transcription is worse than none, so skip it.
        return front
    return f"{front} /{transcription}/"
