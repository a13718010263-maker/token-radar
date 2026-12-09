# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/a13718010263-maker/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/a13718010263-maker/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's "Build the best token launch radar" bounty: it reads a sealed DefiLlama snapshot, ranks every protocol that could plausibly launch a token of its own by an implied value worked out from its own figures, and hands in a dashboard a reader can sort, filter and farm from.

## The model (radar-2)

A protocol is ranked when it records no token and is not a wrapped, staked or bridged product of a token that already trades — the snapshot's own watchlist rule, applied to the whole board instead of only the floor. Wrapped and staked products (WBTC, Binance staked ETH, USDT0 and the like) are set aside with their reason, never ranked. Live-token protocols are shown apart, at the market's own values.

```
implied = max(1, round(TVL × 0.25 × growth × maturity × breadth))
  growth   = 1 + clamp(7d change, -50%, +150%) ÷ 100 × 0.7
  maturity = 0.55 + min(age, 1095 days) ÷ 1095 × 0.45
  breadth  = 1 + 0.02 × min(chains − 1, 9)
```

The board covers all 40 watchlist protocols plus 158 early finds (198 rows). Every row carries a six-step farm plan derived from the protocol's own category, chains, TVL and age, with what each step costs and how long it takes. The dashboard has a model sandbox: move a slider and the board re-ranks with the same arithmetic.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

`main.ts` (Node 22, standard library only) reads the snapshot, writes `board.json` and `data.js` to the output directory, copies `dashboard/` and `screenshots/` there, and writes `dossier.json` with the vendored make.fun library. Open `out/dashboard/index.html` in a browser to use the radar.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jk13pxv8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
