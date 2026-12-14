import pytest

from screener.filters import order_candidates
from screener.matching import approved_text, matches
from screener.rules import RulesError, parse_rules


@pytest.mark.parametrize("text, words, expected", [
    ("Dinosaur Facts for Kids", ["dinosaurs"], True),          # plural word, singular title
    ("Spidey and His Amazing Friends", ["spiderman", "spidey"], True),
    ("Marvel's Spider-Man: Halloween", ["spiderman"], True),   # hyphen ignored
    ("Cassini: The Spacecraft That Flew Into Saturn", ["space"], True),  # start of a word
    ("Learn about education", ["cat"], False),                 # not inside a word
    ("Top 30 Moments from Arthur", ["art for kids hub"], False),
    ("How It's Made: Crayons", ["how its made"], True),        # apostrophe ignored
    ("PAW Patrol Rescue", ["paw patrol"], True),
    ("Patrol PAW", ["paw patrol"], False),                     # phrases keep their order
])
def test_matching(text, words, expected):
    assert matches(text, words) is expected


def test_approved_text_includes_topics():
    video = {"title": "Episode", "channel_title": "Low Level", "topics": ["hacking"]}
    assert matches(approved_text(video), ["hacking"])
    assert matches(approved_text(video), ["low level"])
    assert not matches(approved_text(video), ["fun"])



def test_button_matches_are_screened_first_within_a_channel():
    videos = [
        {"id": "plain", "channel_id": "A", "title": "Counting to ten", "made_for_kids": True},
        {"id": "dino", "channel_id": "A", "title": "T-Rex facts", "made_for_kids": False},
    ]
    assert [v["id"] for v in order_candidates(videos, 1, priority_words=["trex"])] == ["dino"]
    assert [v["id"] for v in order_candidates(videos, 1)] == ["plain"]


def test_very_short_words_must_match_a_whole_word():
    assert matches("How AI works", ["ai"])
    assert not matches("Aircraft engines explained", ["ai"])
    assert matches("Learn C++ in an hour", ["c++"])
    assert not matches("Compilers from scratch", ["c++"])
