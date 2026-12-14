import pytest

from screener import config
from screener.rules import RulesError, load_rules, parse_rules


def test_defaults():
    r = parse_rules({})
    assert (r["min_score"], r["min_video_minutes"], r["max_video_minutes"]) == (6, 3, None)
    assert (r["max_videos_screened_per_run"], r["max_pool_size"]) == (300, 4000)
    assert r["topics"] == [] and r["channels"] == [] and r["worker_url"] == ""


def test_topics_normalized():
    r = parse_rules({"topics": [{"name": "Hacking", "emoji": "\U0001F480", "weight": 3,
                                 "match": ["exploit", "ctf"]}, "math"]})
    assert r["topics"][0] == {"name": "hacking", "emoji": "\U0001F480", "weight": 3.0,
                              "match": ["hacking", "exploit", "ctf"]}
    assert r["topics"][1] == {"name": "math", "emoji": "", "weight": 1.0, "match": ["math"]}


def test_min_score_clamped_to_ten():
    assert parse_rules({"min_score": 14})["min_score"] == 10


@pytest.mark.parametrize("raw", [
    {"topics": "hacking"},
    {"min_score": "high"},
    {"min_video_minutes": 10, "max_video_minutes": 5},
    {"topics": [{"emoji": "x"}]},
    {"channels": "UCabc"},
    {"max_pool_size": 0},
])
def test_bad_values_raise(raw):
    with pytest.raises(RulesError):
        parse_rules(raw)


def test_interests_collapses_whitespace():
    assert parse_rules({"interests": "a\n  b"})["interests"] == "a b"


def test_unknown_settings_are_ignored():
    assert "child_age" not in parse_rules({"child_age": 6})


def test_worker_url_loses_trailing_slash():
    assert parse_rules({"worker_url": " https://w.example/ "})["worker_url"] == "https://w.example"


def test_repo_rules_file_loads():
    r = load_rules(config.RULES_PATH)
    assert r["topics"] and r["interests"]
