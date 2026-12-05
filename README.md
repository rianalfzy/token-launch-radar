# Token Launch Radar

[![make.fun token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rianalfzy/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rianalfzy/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A static, offline dashboard that ranks pre-token DeFi protocols by implied
launch value and gives each one a concrete farm plan.

The program reads a sealed DefiLlama snapshot, ranks every protocol that
records no token and is not a wrapped, staked, bridged, exchange, or versioned
product of a protocol whose token already trades, and writes:

- `board.json` — the ranked board with implied values and farm steps
- `data.js` — the same board in the form the dashboard reads
- `dashboard/` — the offline page (board, filters, detail view, live-token view)
- `screenshots/` — board, detail, and filtered views
- `dossier.json` — the dashboard summary produced by the vendored library

## Model

Implied value is calibrated from live peers in the same snapshot:

```text
implied = TVL
        x category multiple (live-peer median market-cap / TVL, shrunk
          toward the global median when a category has few live peers)
        x growth factor (7-day TVL change, clamped and dampened)
        x maturity factor (time tracked with no token recorded)
        x chain-breadth factor
```

Confidence and opportunity scores are reported separately from implied value,
and every row carries bear and bull scenarios. Protocols whose token already
trades are set aside in a live-token view; their market caps calibrate the
model instead of entering the ranking.

## Run

Requires Node.js 22.18 or later. No dependencies and no network at runtime.

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Then open `out/dashboard/index.html` in a browser.

Implied value is an estimate from a frozen snapshot, not a promise that a
token will launch or that farming will be rewarded.
