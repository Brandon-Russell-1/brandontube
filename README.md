# BrandonTube

A YouTube front end for one person. Every night a job reads the new uploads
from a list of chosen channels, has Claude score each video against a plain
description of what I want to watch, and publishes what passes to a simple
site. The site also has a search box that searches all of YouTube and has
Claude drop the junk before anything is shown.

- **Site:** https://brandonrussell.io/brandontube/
- **Settings:** [`rules.yaml`](rules.yaml)
- **Audit trail:** [`data/approved.json`](data/approved.json) and [`data/rejected.json`](data/rejected.json)

It is the grown-up sibling of [KidTube](https://github.com/Brandon-Russell-1/kidtube),
and shares most of its screening code.

## How it works

```
rules.yaml ──► nightly GitHub Action ──► data/approved.json ──► site (GitHub Pages)
               1. read the channels       data/rejected.json        │
               2. hard filters            data/channels.json        │ search box
               3. Claude scores each      data/site.json            ▼
                                                              Cloudflare Worker
                                                    YouTube search ──► Claude filters
```

### The nightly feed

1. **Gather.** The job reads the recent uploads of every channel in
   `channels` (regular videos only; YouTube leaves Shorts and live streams out
   of that list), and runs one of your `search_terms`, a different one each
   night. Videos it has already decided on are skipped.
2. **Hard filters**, before any AI cost: the video must be public, embeddable,
   within your length limits, not from a blocked channel, not a Short, and not
   a live stream.
3. **AI screening.** Each survivor goes to Claude with your `interests`,
   `topics` and `topics_unwanted`, along with the title, description, tags,
   and the transcript when YouTube will hand it over. Claude returns `approve`,
   a `score` from 1 to 10 (how well it fits your interests and how much
   substance it has), `topics`, and a one-line `reason`. A video is kept when
   Claude approves it and its score is at least `min_score`. Search results
   are held to a stricter standard than your own channels. Each run screens up
   to `max_videos_screened_per_run` new videos; the rest wait for the next run.
4. **Publish.** The JSON files are committed back to the repo and GitHub Pages
   serves them to the site.

This is a filter for relevance and quality, not for safety. Nothing is
rejected for being about exploits, lock picking, or brewing.

### Live search

Typing in the search box filters the videos already screened, instantly and
for free. Pressing Enter also runs a live search:

1. The site sends the query to a small Cloudflare Worker, along with your
   passcode.
2. The Worker asks YouTube for 25 results, drops Shorts, live streams and
   videos that cannot be embedded, and sends the rest to Claude in one request.
3. Claude keeps the results that are a substantial answer to the query and
   drops clickbait, off-target results and thin content. A result is never
   dropped for being outside your topics, so searching for a car repair works;
   your interests only move results up.
4. The kept results come back sorted by score, each with Claude's reason.

The Worker remembers each search for 24 hours, so repeating one is free. It
stops at **30 live searches a day**: each one costs 100 of the 10,000 YouTube
quota units a day, and that quota is shared with KidTube's nightly job. Change
`DAILY_SEARCH_CAP` in [`worker/wrangler.toml`](worker/wrangler.toml) and
redeploy to move the limit.

The API keys live only in the Worker and in GitHub's secret store. The site
never sees them.

## Costs

Hosting is free: GitHub Pages, GitHub Actions on a public repo, Cloudflare's
free Worker plan, and the YouTube Data API's free quota. The Anthropic API is
pay-as-you-go. Screening costs about 3 cents per 100 videos, so a full night
of 300 is about 9 cents, and most nights see far fewer once the backlog is
worked through. A live search costs a fraction of a cent. Every run summary
shows what that run cost.

## Editing the rules

Open [`rules.yaml`](rules.yaml) on GitHub, click the pencil icon, change what
you want, and click **Commit changes**. Every setting has a comment explaining
it. The Settings panel on the site links straight to the editor.

Changes take effect on the next run. To see them right away, trigger a run by
hand: **Actions** tab → **Screen videos** → **Run workflow**, or

```
gh workflow run screen.yml --repo Brandon-Russell-1/brandontube
```

What happens when you change things:

- **`interests`, `topics`, `topics_unwanted`, `min_score`** apply to videos
  screened from then on. Past decisions are not re-run. To have one video
  judged again, delete its entry from `data/rejected.json` or
  `data/approved.json`. Live search picks up new `interests` within an hour of
  the next run.
- **Length limits and blocked channels** are re-checked every run. Loosen a
  limit and videos rejected for it get another chance. Block a channel and its
  approved videos are removed.
- **`topics`** also sets the buttons on the site, which update with the next run.

### Adding a channel

Add a line under `channels`. A handle like `"@Computerphile"` is easiest; a
channel URL or an ID (`"UC..."`) works too. Handles can be given up and
claimed by copycats, so the job skips any handle that points at a channel with
fewer than 10,000 subscribers and says so in the run summary, along with the
ID to use if it really is the channel you want.

The starting list was built from a YouTube subscriptions export with
[`scripts/build_channels.py`](scripts/build_channels.py). The subscriptions it
left out are written to `left-out-channels.txt` on your own machine, which git
ignores.

### Removing a video

Delete its entry from `data/approved.json`. To keep it out for good, move the
entry into `data/rejected.json` instead, or add its channel to
`blocked_channels`.

## Setup from scratch

You need a YouTube Data API key (Google Cloud Console → enable **YouTube Data
API v3** → create an API key restricted to that API) and an Anthropic API key
(Claude Console → API keys). KidTube's README walks through both.

1. Copy `.env.example` to `.env` and fill in the two keys and a passcode you
   make up. Git ignores `.env`.
2. Sign in once: `gh auth login` and, in `worker/`, `npx wrangler login`.
3. Create the storage the Worker uses, and put the ID it prints into
   `worker/wrangler.toml`:
   ```
   cd worker
   npm install
   npx wrangler kv namespace create CACHE
   ```
4. Deploy the Worker and note the address it prints:
   ```
   npx wrangler deploy
   ```
5. Put that address in `rules.yaml` as `worker_url`.
6. Send the keys to GitHub and Cloudflare. Values are never printed:
   ```
   python scripts/set_secrets.py
   ```
7. Push, turn on GitHub Pages (Settings → Pages → branch `main`, folder `/`),
   and run the **Screen videos** workflow once.
8. Open the site, press **Settings**, and enter your passcode.

## What is public

The repo and the site are public: anyone who finds them can read the channel
list, the description of your interests in `rules.yaml`, and the lists of
approved and rejected videos. What you watch, save, and search for stays in
your browser (watched marks, saved videos, the passcode) or passes through the
Worker without being stored beyond the 24-hour search cache.

The passcode protects the only thing that costs money: live search. It is
checked by the Worker, not by the page, so reading the site's code does not
get anyone past it.

## Limits worth knowing

- **The AI can be wrong.** It mostly judges from the title, description and
  tags, because YouTube usually refuses transcript requests from GitHub's
  servers. Skim `data/rejected.json` now and then for good videos it turned
  down, and raise or lower `min_score` to taste.
- **The pool is capped** at `max_pool_size` videos. When it is full, the ones
  published longest ago make room for new ones.
- **Shorts** have no flag in YouTube's API. The job treats anything up to 60
  seconds or tagged `#shorts` as a Short, checks every video of about three
  minutes or less against youtube.com, and `min_video_minutes: 3` keeps out
  the rest.
- **If the AI check fails during a live search**, the results are shown anyway
  with a note saying they are unfiltered.

## Development

```
pip install -r requirements.txt
python -m pytest                       # the screening job
node --test tests/site/*.test.mjs      # the site's logic
cd worker && npm install && npx vitest run && npx tsc --noEmit
```

To run the job locally, set `YOUTUBE_API_KEY` and `ANTHROPIC_API_KEY` in your
environment and run `python -m screener.run`. To preview the site, run
`python -m http.server 8000` in the repo root and open http://localhost:8000.
The Worker accepts requests from that address.

| Path | What it is |
| --- | --- |
| `rules.yaml` | Your settings |
| `screener/config.py` | Model ID, per-run caps, quota limits |
| `screener/filters.py` | Hard filters |
| `screener/ai.py` | The screening prompt and the Claude call |
| `screener/run.py` | The nightly job |
| `index.html`, `site/` | The site; `site/logic.js` holds the tested parts |
| `worker/src/` | The search Worker; `judge.ts` holds its prompt |
| `scripts/set_secrets.py` | Sends `.env` to GitHub and Cloudflare |
| `scripts/build_channels.py` | Builds the channel list from a subscriptions export |
| `.github/workflows/screen.yml` | Nightly and manual screening job |
| `tests/`, `worker/test/` | Unit tests |
