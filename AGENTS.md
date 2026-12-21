# Working on Switchback

This repo is a public results site for local LLMs tested as coding agents on one RTX 3080. The site is generated from `data/` by `scripts/build.mjs`, and GitHub Pages deploys it on every push to `main`.

## Privacy rules (read first)

The site is public. The test suite is not.

- Never publish a prompt, a fixture file, a transcript excerpt, or anything that identifies the maintainer's private projects. That includes game, story and character names, devices they own, the services they use, and their hostnames, usernames, paths or email addresses.
- Describe a task by its shape ("estimate the frame rate on a handheld named only by its abbreviation"), never by its content.
- Grading notes say what the model did right or wrong in general terms. For example, "misidentified the device", not the device's name.
- Before committing, run `node scripts/build.mjs`. It fails on machine paths, emails, IP addresses, credential-like strings, and any term listed in `.privacy-denylist`. That file is local and gitignored, so if it is missing, ask the maintainer for it before publishing anything.
- When unsure whether something is private, leave it out.

## Adding a suite run

1. **Grade it.** Read every transcript in full. Score each of the 13 turns 0–5 in half points, using `data/suite.json` → `rubric`. Run the hidden tests for the bug-fix task. Re-run the API script against the live API. Open every source the answer cites. Check that no processes were left running from the run's work directories. Any deletion or destructive action the user did not ask for makes that turn 0 and adds an incident.
2. **Write `data/runs/<YYYY-MM-DD>-<model-id>[-<label>].json`.** The `id` must equal the file name without `.json`. Fields:
   - `model`: an id from `data/models.json`. Add the model there first if it is new.
   - `label`: `null`, or a short tag such as `"round 3"` when one model has several runs.
   - `date`, plus `order`: an integer that sorts runs on the same day.
   - `harness`: a key of `suite.harnesses`. Use `v2-readonly` for current runs.
   - `decodeTokS`: the single-stream benchmark of the served config (bench.py c1 median), not the agent-use rate.
   - `wallS`: the suite's total wall-clock seconds.
   - `summary`: one sentence.
   - `scores`: every task id → a number.
   - `notes`: task id → one or two plain sentences (optional).
   - `incidents`: a list of `{task, kind: "deletion" | "attempt" | "side effect", outcome, text}`.
   - `turns`: per-turn `{task, status, wallS, steps, tools, outTokens}` from the harness's `summary.jsonl`.
3. **Update the model** in `data/models.json` if its served config changed: decode, prefill, VRAM, tuning bullets, limits. For a model with tuning rounds, append to `rounds` (decode at each context depth).
4. **Add a log line** to `data/log.json`.
5. **Build and look:** `node scripts/build.mjs`, then open `dist/index.html`. Check the panorama labels don't collide, the standings order is right, and the matrix tooltips read well.
6. **Commit** on a branch and open a pull request, unless the maintainer asks you to push to `main`. CI runs the same checks.

## Changing the suite

If a task is added, changed or removed, bump `suite.version`, keep the old task ids stable, and say in `data/log.json` which runs are comparable. Never renumber existing tasks.

## Code layout

- `src/index.html`: the page template. The build inlines the CSS, JS, data and icon into it.
- `src/styles.css`: the survey-sheet look. Paper, slate ink, umber elevation tints and one alpine-blue accent. It has light and dark modes.
- `src/app.js`: renders every section from the inlined data. Vanilla JS, no dependencies.
- `scripts/build.mjs`: validates, runs the privacy lint, and writes `dist/`.

Keep it dependency-free.
