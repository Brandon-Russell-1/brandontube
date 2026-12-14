"""Sends the keys in .env to GitHub and Cloudflare, where the site's jobs read them.

Usage:  python scripts/set_secrets.py

Reads .env from the project folder and sets:
  - YOUTUBE_API_KEY and ANTHROPIC_API_KEY as GitHub repository secrets (for
    the nightly screening job), and
  - YOUTUBE_API_KEY, ANTHROPIC_API_KEY and ACCESS_CODE as Cloudflare Worker
    secrets (for live search).

Values are passed on standard input and are never printed. You need the GitHub
CLI signed in (gh auth login) and wrangler signed in (npx wrangler login).
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "Brandon-Russell-1/brandontube"
NAMES = ("YOUTUBE_API_KEY", "ANTHROPIC_API_KEY", "ACCESS_CODE")
GITHUB_NAMES = ("YOUTUBE_API_KEY", "ANTHROPIC_API_KEY")
PLACEHOLDERS = {"paste-your-youtube-key-here", "paste-your-anthropic-key-here",
                "choose-a-passcode"}


class SetupError(Exception):
    """Something the person needs to fix. The message never contains a secret."""


def parse_env(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        values[name.strip()] = value
    return values


def checked(values: dict[str, str]) -> dict[str, str]:
    """The three values, or a SetupError naming what is missing. Names only, never values."""
    missing = [name for name in NAMES if not values.get(name)]
    if missing:
        raise SetupError(f".env has no value for: {', '.join(missing)}")
    unfilled = [name for name in NAMES if values[name] in PLACEHOLDERS]
    if unfilled:
        raise SetupError(f".env still has the example text for: {', '.join(unfilled)}")
    return {name: values[name] for name in NAMES}


def run_with_stdin(command: list[str], value: str, cwd: Path) -> bool:
    """Run a command with the secret on standard input. Output is hidden: it could echo the value."""
    program = shutil.which(command[0])
    if program is None:
        raise SetupError(f"'{command[0]}' is not installed or not on your PATH")
    done = subprocess.run([program, *command[1:]], input=value, text=True, cwd=cwd,
                          capture_output=True)
    return done.returncode == 0


def main(env_path: Path = ROOT / ".env", run=run_with_stdin) -> int:
    try:
        try:
            text = env_path.read_text(encoding="utf-8-sig")
        except FileNotFoundError:
            raise SetupError(".env not found. Copy .env.example to .env and fill it in.")
        values = checked(parse_env(text))
        failed = []
        for name in GITHUB_NAMES:
            ok = run(["gh", "secret", "set", name, "--repo", REPO], values[name], ROOT)
            print(f"GitHub secret {name}: {'set' if ok else 'FAILED'}")
            failed += [] if ok else [f"GitHub {name}"]
        for name in NAMES:
            ok = run(["npx", "wrangler", "secret", "put", name], values[name], ROOT / "worker")
            print(f"Worker secret {name}: {'set' if ok else 'FAILED'}")
            failed += [] if ok else [f"Worker {name}"]
    except SetupError as error:
        print(f"Could not set the secrets: {error}")
        return 1
    if failed:
        print(f"Failed: {', '.join(failed)}. Check that gh and wrangler are signed in, "
              "the repository exists, and the Worker has been deployed once.")
        return 1
    print("All five secrets are set.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
