"""Loads rules.yaml and fills in defaults so the rest of the job can trust it."""

from __future__ import annotations

import re
from pathlib import Path

import yaml

from . import config

DEFAULTS = {
    "timezone": "UTC",
    "interests": "",
    "topics": [],
    "topics_unwanted": [],
    "channels": [],
    "blocked_channels": [],
    "search_terms": [],
    "min_score": 6,
    "min_video_minutes": 3,
    "max_video_minutes": None,   # None means no upper limit
    "max_videos_screened_per_run": 300,
    "max_pool_size": 4000,
    "worker_url": "",
}


class RulesError(ValueError):
    """rules.yaml is missing or cannot be understood."""


def _topics(raw) -> list[dict]:
    """Accept a list of names or of {name, emoji, weight, match} entries."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise RulesError("topics must be a list")
    topics, seen = [], set()
    for item in raw:
        if isinstance(item, str):
            item = {"name": item}
        if not isinstance(item, dict) or not str(item.get("name") or "").strip():
            raise RulesError("every topics entry needs a name")
        name = " ".join(str(item["name"]).lower().split())
        if name in seen:
            raise RulesError(f"topics: {name!r} is listed twice")
        seen.add(name)
        try:
            weight = float(1 if item.get("weight") is None else item["weight"])
        except (TypeError, ValueError):
            raise RulesError(f"topics: weight for {name!r} must be a number")
        if weight <= 0:
            raise RulesError(f"topics: weight for {name!r} must be more than 0")
        extra = item.get("match") or []
        if isinstance(extra, str):
            extra = [extra]
        if not isinstance(extra, list):
            raise RulesError(f"topics: match for {name!r} must be a list")
        match = [name]
        for word in extra:
            word = " ".join(str(word).lower().split())
            if word and word not in match:
                match.append(word)
        topics.append({
            "name": name,
            "emoji": str(item.get("emoji") or "").strip()[:8],
            "weight": weight,
            "match": match,
        })
    return topics


def _string_list(raw, field: str) -> list[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise RulesError(f"{field} must be a list")
    return [str(item).strip() for item in raw if str(item).strip()]


def _number(raw, field: str, minimum: float, integer: bool = False):
    try:
        if isinstance(raw, bool):
            raise TypeError
        value = float(raw)
    except (TypeError, ValueError):
        raise RulesError(f"{field} must be a number")
    if value < minimum:
        raise RulesError(f"{field} must be at least {minimum:g}")
    return int(value) if integer else value


def normalize_channel_ref(ref: str) -> tuple[str, str]:
    """Turn a channel ID, handle, or URL into ("id", "UC...") or ("handle", "@name")."""
    ref = ref.strip()
    match = re.search(r"youtube\.com/channel/(UC[\w-]{22})", ref)
    if match:
        return "id", match.group(1)
    match = re.search(r"youtube\.com/(@[\w.\-]+)", ref)
    if match:
        return "handle", match.group(1)
    if re.fullmatch(r"UC[\w-]{22}", ref):
        return "id", ref
    return "handle", ref if ref.startswith("@") else "@" + ref


def parse_rules(raw: dict | None) -> dict:
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise RulesError("rules.yaml must be a set of 'name: value' settings")

    rules = {key: raw[key] if raw.get(key) is not None else default
             for key, default in DEFAULTS.items()}
    rules["timezone"] = str(rules["timezone"]).strip() or "UTC"
    rules["interests"] = " ".join(str(rules["interests"]).split())
    rules["topics"] = _topics(rules["topics"])
    for field in ("topics_unwanted", "channels", "blocked_channels", "search_terms"):
        rules[field] = _string_list(rules[field], field)
    rules["min_score"] = min(_number(rules["min_score"], "min_score", 1, integer=True), 10)
    rules["min_video_minutes"] = _number(rules["min_video_minutes"], "min_video_minutes", 0)
    if rules["max_video_minutes"] is not None:
        rules["max_video_minutes"] = _number(rules["max_video_minutes"], "max_video_minutes", 0)
        if rules["max_video_minutes"] < rules["min_video_minutes"]:
            raise RulesError(
                "max_video_minutes must not be smaller than min_video_minutes")
    screened = _number(
        rules["max_videos_screened_per_run"], "max_videos_screened_per_run", 1, integer=True)
    rules["max_videos_screened_per_run"] = min(screened, config.MAX_SCREENED_PER_RUN_CEILING)
    rules["max_pool_size"] = _number(rules["max_pool_size"], "max_pool_size", 1, integer=True)
    rules["worker_url"] = str(rules["worker_url"]).strip().rstrip("/")
    return rules


def load_rules(path: Path) -> dict:
    try:
        text = Path(path).read_text(encoding="utf-8")
    except FileNotFoundError:
        raise RulesError(f"{path} not found")
    try:
        raw = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise RulesError(f"rules.yaml is not valid YAML: {exc}")
    return parse_rules(raw)
