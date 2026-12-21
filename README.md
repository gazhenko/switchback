# Switchback

Local language models, tuned to fit one 10 GB graphics card, then put to work as coding agents.

**Site:** https://gazhenko.github.io/switchback/

Every model is tuned with the [inference-optimisation skill](https://github.com/sybil-solutions/inference-optimisation-skill) to fit an 8.4 GiB VRAM budget on an RTX 3080 with a 128K context. Each one then runs the same 13-turn agent suite in [OpenCode](https://opencode.ai). The site shows the scores, speed, tuning gains and every unasked action an agent took on the host.

The suite's prompts, fixtures and transcripts stay private. The tasks are modelled on the maintainer's real requests, so this repo publishes only what each task asks for and how it is graded.

## How it works

Everything on the site is built from `data/`:

| File | What it holds |
|---|---|
| `data/runs/*.json` | One file per suite run: scores, grading notes, incidents and per-turn timings |
| `data/models.json` | Model cards: weights, runtime, VRAM, decode before and after tuning, what changed |
| `data/suite.json` | The task catalogue (no prompts), the rubric and the harness versions |
| `data/log.json` | The dated log at the bottom of the page |
| `data/site.json` | Hardware, budgets and links |

`node scripts/build.mjs` validates all of it and writes `dist/`: one self-contained `index.html` plus `data.json`. It fails on a bad score, an unknown task or model, or anything that looks private (machine paths, emails, IP addresses, credentials). To check against extra private terms, list them in a `.privacy-denylist` file, one per line. Git ignores that file.

On every push to `main`, GitHub Actions builds the site and deploys it to Pages. Pull requests get the same checks but no deploy.

## Add a run

See [AGENTS.md](AGENTS.md) for the full procedure. In short:

1. Grade the run. Each turn scores 0–5 in half points, using the rubric in `data/suite.json`.
2. Add `data/runs/<date>-<model>[-<label>].json`. If the model is new, add it to `data/models.json`.
3. Add a line to `data/log.json`.
4. Run `npm run build`, open `dist/index.html`, and check it.

## Local preview

```sh
npm run build
npm run serve   # http://localhost:4173
```

No dependencies. It needs Node 18 or newer.
