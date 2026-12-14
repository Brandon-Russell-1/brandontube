import pytest

from screener import config
from screener.ai import interests_brief
from screener.rules import parse_rules
from screener.run import Run, site_payload, trim_pool


@pytest.fixture(autouse=True)
def empty_data_dir(tmp_path, monkeypatch):
    """Every test starts from no saved data, whatever is in the real data folder."""
    for name in ("APPROVED_PATH", "REJECTED_PATH", "CHANNELS_PATH", "SITE_PATH", "SEEN_PATH"):
        monkeypatch.setattr(config, name, tmp_path / f"{name.lower()}.json")


def v(i, published, **kw):
    return {"id": i, "published_at": published, **kw}


def test_trim_pool_drops_oldest_published_and_remembers_them():
    approved = [v("a", "2026-01-01T00:00:00Z"), v("b", "2026-03-01T00:00:00Z"),
                v("c", "2026-02-01T00:00:00Z")]
    kept, rejected = trim_pool(approved, [], max_pool=2, max_rejected=10)
    assert [x["id"] for x in kept] == ["b", "c"]
    assert rejected[-1]["id"] == "a" and rejected[-1]["code"] == "pool_full"


def test_trim_pool_leaves_a_small_pool_alone():
    approved = [v("a", "2026-01-01T00:00:00Z")]
    assert trim_pool(approved, [], max_pool=2, max_rejected=10) == (approved, [])


def test_trim_pool_keeps_newest_rejections():
    rejected = [{"id": str(n), "screened_at": f"2026-01-{n:02d}T00:00:00Z"} for n in range(1, 8)]
    _, kept = trim_pool([], rejected, max_pool=10, max_rejected=3)
    assert [x["id"] for x in kept] == ["5", "6", "7"]


def test_site_payload():
    rules = parse_rules({"interests": "x", "topics": ["math"], "worker_url": "https://w.example"})
    p = site_payload(rules, "Brandon-Russell-1/brandontube", "2026-12-13T00:00:00Z")
    assert p["worker_url"] == "https://w.example" and p["topics"][0]["name"] == "math"
    assert p["interests_brief"] == interests_brief(rules) and p["min_score"] == 6
    assert p["repo"] == "Brandon-Russell-1/brandontube"
    assert p["generated_at"] == "2026-12-13T00:00:00Z"


def test_missing_channel_is_a_warning_not_a_problem():
    class FakeYT:
        def resolve_channel(self, kind, value):
            return None
    run = Run(parse_rules({"channels": ["UC" + "x" * 22]}))
    run.resolve_sources(FakeYT())
    assert run.problems == [] and "was not found" in run.warnings[0] and run.sources == []


def test_trimmed_videos_stay_known_so_they_are_not_screened_again():
    run = Run(parse_rules({"max_pool_size": 1}))
    run.approved = [v("old", "2026-01-01T00:00:00Z"), v("new", "2026-02-01T00:00:00Z")]
    run.rejected = [{"id": f"r{n}", "screened_at": f"2026-01-{n:02d}T00:00:00Z"}
                    for n in range(1, 6)]
    run.trim(max_rejected=2)
    assert [x["id"] for x in run.approved] == ["new"]
    assert [x["id"] for x in run.rejected] == ["r5", "old"]
    assert run.known_ids() == {"old", "new", "r1", "r2", "r3", "r4", "r5"}


def test_write_outputs_round_trips_known_ids(tmp_path):
    run = Run(parse_rules({"max_pool_size": 1}))
    run.approved = [v("old", "2026-01-01T00:00:00Z"), v("new", "2026-02-01T00:00:00Z")]
    run.rejected = [{"id": f"r{n}", "screened_at": f"2026-01-{n:02d}T00:00:00Z"}
                    for n in range(1, 4)]
    run.write_outputs(max_rejected=1)
    again = Run(parse_rules({}))
    assert again.known_ids() == {"old", "new", "r1", "r2", "r3"}
    assert [x["id"] for x in again.approved] == ["new"]
