import pytest

from screener.ai import (
    build_system_prompt, build_user_prompt, final_verdict, interests_brief, parse_decision,
)
from screener.rules import parse_rules

RULES = parse_rules({"interests": "exploit development and homebrewing",
                     "topics": [{"name": "hacking", "weight": 3}, "brewing"],
                     "topics_unwanted": ["crypto price talk"], "min_score": 6})


def test_prompt_carries_the_rules():
    prompt = build_system_prompt(RULES)
    for text in ("exploit development and homebrewing", "hacking", "brewing",
                 "crypto price talk", "6"):
        assert text in prompt
    assert "child" not in prompt.lower() and "parent" not in prompt.lower()


def test_interests_brief_is_part_of_the_prompt():
    assert interests_brief(RULES) in build_system_prompt(RULES)


def test_interests_brief_copes_with_empty_rules():
    brief = interests_brief(parse_rules({}))
    assert "None" not in brief and brief.strip()


def test_user_prompt_marks_search_results():
    assert "YouTube search" in build_user_prompt({"title": "t", "source": "search"}, None)
    assert "made_for_kids" not in build_user_prompt({"title": "t"}, None)


def test_user_prompt_marks_missing_transcript():
    assert "Not available." in build_user_prompt({"title": "t"}, None)
    assert "spoken words" in build_user_prompt({"title": "t"}, "spoken words")


def test_parse_decision_clamps_and_cleans():
    d = parse_decision(
        '{"approve": true, "score": 14, "topics": [" Hacking ", ""], "reason": " ok "}')
    assert d == {"approve": True, "score": 10, "topics": ["hacking"], "reason": "ok"}


@pytest.mark.parametrize("text", [
    "", "not json", "[]",
    '{"approve": "yes", "score": 5, "topics": [], "reason": ""}',
    '{"approve": true, "score": true, "topics": [], "reason": ""}',
    '{"approve": true, "score": 5, "topics": "hacking", "reason": ""}',
])
def test_parse_decision_rejects_garbage(text):
    assert parse_decision(text) is None


def test_verdict():
    def decision(approve, score):
        return {"approve": approve, "score": score, "topics": [], "reason": "r"}
    assert final_verdict(decision(True, 6), RULES) == (True, "r")
    ok, reason = final_verdict(decision(True, 5), RULES)
    assert ok is False and "below the minimum of 6" in reason
    assert final_verdict(decision(False, 9), RULES) == (False, "r")
