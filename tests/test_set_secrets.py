import importlib.util
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location(
    "set_secrets", Path(__file__).resolve().parent.parent / "scripts" / "set_secrets.py")
set_secrets = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(set_secrets)

GOOD = "YOUTUBE_API_KEY=AIzaReal\nANTHROPIC_API_KEY = sk-ant-real \n# note\n\nACCESS_CODE='open sesame'\n"


def test_reads_values_ignoring_comments_spaces_and_quotes():
    assert set_secrets.parse_env(GOOD) == {
        "YOUTUBE_API_KEY": "AIzaReal", "ANTHROPIC_API_KEY": "sk-ant-real",
        "ACCESS_CODE": "open sesame"}


def test_a_value_may_contain_an_equals_sign():
    assert set_secrets.parse_env("ACCESS_CODE=a=b=c")["ACCESS_CODE"] == "a=b=c"


@pytest.mark.parametrize("text, name", [
    ("ANTHROPIC_API_KEY=x\nACCESS_CODE=y\n", "YOUTUBE_API_KEY"),
    (GOOD.replace("AIzaReal", ""), "YOUTUBE_API_KEY"),
    (GOOD.replace("AIzaReal", "paste-your-youtube-key-here"), "YOUTUBE_API_KEY"),
    (GOOD.replace("'open sesame'", "choose-a-passcode"), "ACCESS_CODE"),
])
def test_missing_empty_or_placeholder_values_are_refused(text, name):
    with pytest.raises(set_secrets.SetupError) as error:
        set_secrets.checked(set_secrets.parse_env(text))
    assert name in str(error.value)


def test_errors_never_repeat_a_value():
    text = "YOUTUBE_API_KEY=AIzaSECRET\nANTHROPIC_API_KEY=sk-ant-SECRET\n"
    with pytest.raises(set_secrets.SetupError) as error:
        set_secrets.checked(set_secrets.parse_env(text))
    assert "SECRET" not in str(error.value)


def test_missing_env_file_is_explained(tmp_path, capsys):
    assert set_secrets.main(tmp_path / ".env") == 1
    out = capsys.readouterr()
    assert ".env" in out.out + out.err


def test_each_secret_goes_to_the_right_place_on_stdin(tmp_path):
    calls = []

    def fake_run(command, value, cwd):
        calls.append((command[:4], value, cwd.name))
        return True

    env = tmp_path / ".env"
    env.write_text(GOOD, encoding="utf-8")
    assert set_secrets.main(env, run=fake_run) == 0
    targets = [(c[0][0], c[0][3] if c[0][0] == "gh" else c[0][3], c[1]) for c in calls]
    assert ("gh", "YOUTUBE_API_KEY", "AIzaReal") in targets
    assert ("gh", "ANTHROPIC_API_KEY", "sk-ant-real") in targets
    assert sum(c[0][0] == "npx" for c in calls) == 3
    assert not any(c[0][0] == "gh" and c[1] == "open sesame" for c in calls)
    assert all(value not in " ".join(command) for command, value, _ in calls)
