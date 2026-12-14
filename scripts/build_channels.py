"""One-off helper: turn channel names into the channels: block of rules.yaml.

Usage:  python -I -X utf8 scripts/build_channels.py path/to/subscriptions.csv

Reads a Google Takeout subscriptions.csv, matches the names below to channel
IDs, and prints the YAML block. Every subscription that was not chosen is
written to left-out-channels.txt, which git ignores, so you can look through
it for channels to add. Names that match nothing are listed on stderr.
"""

from __future__ import annotations

import csv
import sys
from pathlib import Path

CHOSEN: dict[str, list[str]] = {
    "Hacking and security": [
        "The Cyber Mentors", "John Hammond", "David Bombal", "NetworkChuck", "LiveOverflow",
        "zSecurity", "Off By One Security", "Low Level", "LaurieWired", "Hack the Clown",
        "Cyb3rMaddy", "Daniel Lowrie", "Black Hat", "pwn.college", "TryHackMe", "Hack The Box",
        "RSAC Cybersecurity", "Shannon Morse", "Back to Engineering", "NesHacker", "Matt Brown",
        "HackMakeMod", "The Modern Rogue", "National Security Agency", "Naomi Brockwell TV",
    ],
    "Computer science and coding": [
        "CS50", "freeCodeCamp.org", "Fireship", "Computerphile", "Core Dumped", "Dave's Garage",
        "Syntax", "Net Ninja", "ByteByteGo", "The Coding Sloth", "CppNuts", "CodeSource", "jdh",
        "Visual Studio Code", "Brackeys", "Juniper Dev", "Dev Oskii", "Samson Zhang",
        "Gary Explains", "Eli the Computer Guy", "Inkbox", "Red Hat", "Google for Developers",
        "Tina Huang",
    ],
    "AI and machine learning": [
        "Andrej Karpathy", "Alexander Amini", "StatQuest with Josh Starmer", "CodeEmporium",
        "Two Minute Papers", "Welch Labs", "Hugging Face", "Anthropic", "OpenAI",
        "Google DeepMind", "AI Engineer", "IBM Technology", "MIT HAN Lab", "The Neural Maze",
        "ByteByteAI", "Natasha Jaques", "Alex Ziskind", "Digital Spaceport",
        "AI News & Strategy Daily | Nate B Jones", "WorldofAI", "AI In Context",
        "Stanford Online", "MIT OpenCourseWare",
    ],
    "Math": [
        "3Blue1Brown", "Oxford Mathematics", "Harvard Mathematics Department", "zedstatistics",
        "Tibees", "The Organic Chemistry Tutor", "NancyPi", "Domain of Science",
    ],
    "Physics and science": [
        "Veritasium", "ScienceClic English", "Arvin Ash", "StarTalk", "NOVA PBS Official",
        "Cleo Abram", "Qiskit", "caltech", "Anastasi In Tech", "Big Think",
    ],
    "Engineering": [
        "Real Engineering", "The Efficient Engineer", "Branch Education", "Animagraffs",
        "MATLAB", "Simply Explained", "Driver61", "Project Farm",
    ],
    "Makers and 3D printing": [
        "Xyla Foxlin", "Adam Savage\u2019s Tested", "StuckAtPrototype", "bitluni", "SuperfastMatt",
        "Emily The Engineer", "Zac Builds", "Evan and Katelyn", "Maker's Muse", "Teaching Tech",
        "Slant 3D", "Autodesk Fusion", "Learn Everything About Design", "Arduino",
        "Marcin Plaza", "polymatt", "Morley Kert", "Concept Bytes", "DeLorean Labs", "Robonyx",
        "Wicked Makers", "Nerdforge", "JohnnyQ90", "Macy Makes 3d",
    ],
    "Home lab and hardware": [
        "Jeff Geerling", "Hardware Haven", "Techno Tim", "Linus Tech Tips", "ShortCircuit",
        "Framework", "ETA PRIME", "The 8-Bit Guy", "Sayaka's Digital Attic",
        "Smart Home Solver", "Ars Technica",
    ],
}

# Channels that are not in the export, by ID. (name, id, heading)
EXTRA: list[tuple[str, str, str]] = [
    ("Kyser Clark - Cybersecurity", "UCW1EWrDxPXRx_PnwPmz1YXg", "Hacking and security"),
    ("Caleb Writes Code", "UCuU9jE4MHHEIyYMbDfUPSew", "Computer science and coding"),
    ("The probability channel [Professor Lanchier]", "UCD9YPXuAA3L-Ogo-NGBRYVA", "Math"),
    ("Geoffrey Messier", "UC9lbQ5Kkad4yI338WcdQ1SQ", "Engineering"),
    ("Clawhammer Supply", "UCYnULfNsUNOrh69WmKBImKQ", "Homebrewing"),
    ("The Apartment Brewer", "UC89jvxWXDZ3apnfaBt8cxAg", "Homebrewing"),
    ("The Br\u00fclosophy Show", "UCAex5phuGsXlnsaXs4SAnqg", "Homebrewing"),
    ("David Heath Homebrew", "UCb3HYxTpCaVDeulH1mZGW1Q", "Homebrewing"),
    ("Genus Brewing", "UC5_R3sfYMc4ETML4Lc4iPDA", "Homebrewing"),
    ("Brew Dudes", "UCkrpqR5G_WYi0_fESJbWkJA", "Homebrewing"),
    ("TheBruSho", "UCwR7R8Y6cE-CqfnaoCqAG_g", "Homebrewing"),
    ("City Steading Brews", "UCqgnJOZ4ity3nQL_xe_hGYg", "Homebrewing"),
    ("The Craft Beer Channel", "UCXnyK-TfLyZ8O6aXXFk76jg", "Homebrewing"),
]

LEFT_OUT_PATH = Path(__file__).resolve().parent.parent / "left-out-channels.txt"


def key(name: str) -> str:
    return " ".join(name.replace("\u2019", "'").lower().split())


def build(rows: list[dict]) -> tuple[str, list[str], list[tuple[str, str]]]:
    """Return (yaml block, names not found, subscriptions left out)."""
    by_name = {key(r["Channel Title"]): r["Channel Id"] for r in rows}
    groups: dict[str, list[tuple[str, str]]] = {}
    missing, used = [], set()
    for heading, names in CHOSEN.items():
        for name in names:
            cid = by_name.get(key(name))
            if cid is None:
                missing.append(name)
            elif cid not in used:
                used.add(cid)
                groups.setdefault(heading, []).append((name.replace("\u2019", "'"), cid))
    for name, cid, heading in EXTRA:
        if cid not in used:
            used.add(cid)
            groups.setdefault(heading, []).append((name, cid))
    lines = ["channels:"]
    for heading, entries in groups.items():
        lines.append(f"  # {heading}")
        lines += [f'  - "{cid}"   # {name}' for name, cid in entries]
    left_out = sorted(
        ((r["Channel Title"].strip(), r["Channel Id"]) for r in rows
         if r["Channel Id"] not in used), key=lambda pair: pair[0].lower())
    return "\n".join(lines) + "\n", missing, left_out


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8-sig", newline="") as handle:
        rows = [r for r in csv.DictReader(handle) if (r.get("Channel Id") or "").strip()]
    block, missing, left_out = build(rows)
    sys.stdout.reconfigure(encoding="utf-8")
    print(block, end="")
    LEFT_OUT_PATH.write_text(
        "".join(f"{name}\t{cid}\n" for name, cid in left_out), encoding="utf-8")
    print(f"{len(left_out)} subscriptions left out; see {LEFT_OUT_PATH.name}", file=sys.stderr)
    for name in missing:
        print(f"NOT FOUND in the export: {name}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
