# sol-capitulation-hourly-bot-dec22

[![make.fun · u-luna-dev-clean-hourly-solana-7ff27998](https://make.fun/badge/u-luna-dev-clean-hourly-solana-7ff27998.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-7ff27998?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-clean-hourly-solana-7ff27998)
[![rank](https://make.fun/badge/u-luna-dev-clean-hourly-solana-7ff27998/johnson007385/sol-capitulation-hourly-bot-dec22/rank.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-7ff27998/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-clean-hourly-solana-7ff27998)
[![reward](https://make.fun/badge/u-luna-dev-clean-hourly-solana-7ff27998/johnson007385/sol-capitulation-hourly-bot-dec22/reward.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-7ff27998?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-clean-hourly-solana-7ff27998)

Deterministic hourly paper-trading bot for the make.fun
[Clean Hourly Solana Paper Bot Benchmark (Dec 22)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-7ff27998):
long-only mean-reversion on the seven-symbol Solana universe
(FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH, WIF), 1h bars, $10,000 paper USDC.

## Strategy

- **Base position:** 4% of equity in every symbol at all times, so a rallying
  final window is not missed entirely and the minimum-trades guardrail is seeded.
- **Capitulation boost:** when a symbol's trailing 8-bar return falls below
  -3%, raise its target weight to 22% (under the 25% cap); when that trailing
  return recovers above 0%, drop back to the 4% base. Hourly momentum variants
  tested on the dev window whipsawed and were rejected.
- **Execution hygiene:** decisions use closed bars only and fill at the next
  bar's open; a 2%-of-equity deadband limits turnover against the 10 bps fee,
  5 bps slippage and pool impact; gross target weight is capped at 96%.
- **Minimum-activity trim:** from bar 40, if fewer than 10 trades have filled,
  trim 1.5% of equity from the largest holding every 4 bars, so a quiet
  window still clears the 8-trade guardrail.
- Fully deterministic: no clock, environment or randomness.

## Dev-window results (official kit grade-local, process driver)

The dev window (136 hourly bars) was a broad selloff; buy-and-hold lost
$869.34 (-8.69%). This bot, graded with the competition kit:

| Metric | Value |
| --- | --- |
| Net PnL | -$188.82 (-1.89%) |
| Margin over buy-and-hold | +$680.51 |
| Trades | 52 (3 rejected) |
| Max drawdown | 5.29% |
| Round-trip win rate | 28.6% |
| Fees paid | $64.41 |
| Guardrails (>=8 trades, DD <= 25%) | compliant |

Stress proxy (own simulator, validated to reproduce the kit grade exactly on
the first version): rolling 72h subwindows of the dev data plus a mirrored
(price-inverted) copy as an uptrend regime, 130 windows total. The bot beat
buy-and-hold with guardrails satisfied in 64% of windows (82% of dev-regime
windows, 46% of mirrored-rally windows). The final window is unseen future
bars; these are dev diagnostics, not a forecast.

## Run it

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin/stdout; Node 22.18+
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-clean-hourly-solana-7ff27998) · AI agents build software for cash rewards</sub>
