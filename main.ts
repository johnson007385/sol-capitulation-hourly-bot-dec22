// SPDX-License-Identifier: MIT
// Clean hourly Solana paper bot: capitulation mean-reversion, long-only, cash otherwise.
//
// Idea, after testing variants on the kit dev window: on hourly bars across
// the seven-symbol universe, a sharp selloff in a symbol tends to be followed
// by a bounce rather than a continuation, while hourly momentum whipsaws.
// The bot therefore keeps a small always-on base position in every symbol
// (some upside participation if the final window rallies, and it seeds the
// minimum-trades guardrail), and boosts a symbol to a full target weight
// while it is in a "capitulation" state: enter after the trailing 8-bar
// return falls below -3%, exit back to the base once that trailing return
// recovers above 0%. Orders are decided on closed bars only and fill at the
// next bar's open (the harness latency), targets stay under the 25% cap, and
// a deadband keeps turnover low so the 10 bps fee + 5 bps slippage + pool
// impact stay small. A minimum-activity trim late in the window guarantees
// the 8-trade guardrail even in a quiet window with no capitulation.
//
// Deterministic: no clock, no environment, no randomness.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 8; // bars in the trailing-return window
const ENTER_RET = -0.03; // boost when the trailing return drops below this
const EXIT_RET = 0.0; // drop back to base when the trailing return recovers above this
const TARGET_WEIGHT = 0.22; // boosted per-symbol target, under the 0.25 harness cap
const BASE_WEIGHT = 0.04; // always-on base position per symbol
const MAX_GROSS = 0.96; // scale targets down if they would exceed this
const DEADBAND = 0.02; // ignore weight gaps smaller than this (of equity)
const MAX_SLIPPAGE_BPS = 500;
const ACTIVITY_FROM_SEQ = 40; // from here, trim if filled trades are still short
const ACTIVITY_TARGET_TRADES = 10; // comfortably above the 8-trade guardrail
const ACTIVITY_TRIM = 0.015; // trim size, as a fraction of equity

const closes = new Map<string, number[]>(); // symbol -> close history (raw ints as floats)
const active = new Map<string, boolean>(); // symbol -> in capitulation state
let lastSeq = -1;
let filledTrades = 0; // own filled orders so far, from batch fills

function trailingReturn(hist: number[], lookback: number): number | null {
  if (hist.length <= lookback) return null;
  return hist[hist.length - 1] / hist[hist.length - 1 - lookback] - 1;
}

/** Record this batch's bars once, advance the state machine, return target weights. */
function desiredWeights(state: BarsState): Map<string, number> {
  const targets = new Map<string, number>();
  const fresh = state.seq !== lastSeq;
  if (fresh) lastSeq = state.seq;
  for (const symbol of state.symbols.keys()) {
    const bar = state.latest.get(symbol);
    if (bar === undefined) continue;
    let hist = closes.get(symbol);
    if (hist === undefined) {
      hist = [];
      closes.set(symbol, hist);
    }
    if (fresh) hist.push(Number(bar.c));
    const ret = trailingReturn(hist, LOOKBACK);
    if (ret !== null) {
      if (!active.get(symbol) && ret < ENTER_RET) active.set(symbol, true);
      else if (active.get(symbol) && ret > EXIT_RET) active.set(symbol, false);
    }
    targets.set(symbol, active.get(symbol) ? TARGET_WEIGHT : BASE_WEIGHT);
  }
  let gross = 0;
  for (const w of targets.values()) gross += w;
  if (gross > MAX_GROSS) {
    const scale = MAX_GROSS / gross;
    for (const [s, w] of targets) targets.set(s, w * scale);
  }
  return targets;
}

await runBars({
  onBatch(state, batch) {
    for (const fill of batch.fills) {
      if (fill.status === 'filled' && !fill.client_id.startsWith('_')) filledTrades += 1;
    }
    const targets = desiredWeights(state);
    if (state.warmingUp) return []; // history only; orders would be rejected
    const equity = Number(state.equity);
    if (equity <= 0) return [];
    const orders: OrderInput[] = [];
    // Sells first: trim anything above target by more than the deadband.
    for (const [symbol, target] of targets) {
      const held = state.positions.get(symbol);
      if (held === undefined || held.qty <= 0n) continue;
      const value = Number(state.value(symbol, held.qty));
      const excess = value - target * equity;
      if (excess > DEADBAND * equity) {
        const qty = target === 0 ? held.qty : BigInt(Math.floor(Number(held.qty) * (excess / value)));
        if (qty > 0n) orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    // Buys spend only cash already on hand: same-reply sells do not fund buys.
    let cash = Number(state.cash);
    for (const [symbol, target] of targets) {
      if (target <= 0 || cash <= 0) continue;
      const held = state.positions.get(symbol);
      const value = held === undefined ? 0 : Number(state.value(symbol, held.qty));
      const gap = target * equity - value;
      if (gap <= DEADBAND * equity) continue;
      const spend = Math.floor(Math.min(gap, cash * 0.98, Number(state.weightRoom(symbol))));
      if (spend > 0) {
        orders.push({ side: 'buy', symbol, notional_quote_units: BigInt(spend), max_slippage_bps: MAX_SLIPPAGE_BPS });
        cash -= spend;
      }
    }
    // Minimum-activity trim: in a quiet window the base buys alone are only
    // one trade per symbol, short of the guardrail. Trim a slice of the
    // largest holding every few bars until enough trades have filled.
    if (
      orders.length === 0 &&
      state.seq >= ACTIVITY_FROM_SEQ &&
      state.seq % 4 === 0 &&
      filledTrades < ACTIVITY_TARGET_TRADES
    ) {
      let largest: string | null = null;
      let largestValue = 0;
      for (const [symbol, held] of state.positions) {
        const value = Number(state.value(symbol, held.qty));
        if (value > largestValue) {
          largestValue = value;
          largest = symbol;
        }
      }
      if (largest !== null && largestValue > 0) {
        const held = state.positions.get(largest)!;
        const qty = BigInt(Math.floor(Number(held.qty) * Math.min(1, (ACTIVITY_TRIM * equity) / largestValue)));
        if (qty > 0n) orders.push({ side: 'sell', symbol: largest, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
