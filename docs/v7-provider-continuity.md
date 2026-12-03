# V7 provider continuity (forward-only)

This is a **separate observation ledger**, not a trading or PAPER fill system.

The existing Alpaca IEX + Twelve Data provider feasibility workflow probes during independently attested US-equity OPEN sessions. After a successful provider probe, the current observation is accumulated against the exact checked-out `main` ledger before artifact retention. A protected data-only handoff branch retains the four diagnostic files for independent review; the workflow deliberately reports pending publication until that review. It does not retry direct protected-main pushes, replay stale observations, or claim publication. Raw midpoint/last prices are discarded before reports are written; compatibility metadata does not establish data rights. If `main` changes, the archived diagnostic remains a diagnostic only; do not merge a stale handoff. An observation taken before deployment **cannot be backfilled from historical provider files**.

`data/v7-provider-continuity.json` contains date, symbol, venue, sampled timestamps, binary compatibility flags and counters. It never stores quotes, secrets, account data, trade prices, or order intents. An identical report timestamp cannot increment counters twice. Historical 2026-10-21 reports do not count retroactively.

The exact independent source provenance, quote timestamps <=120 s, live Alpaca clock <=60 s and spread <=0.75% must all pass for a positive sample. One source or unauthoritative OPEN is always insufficient. Diagnostic observations do **not** prove contractual rights, strategy profitability, PAPER fills, market-open state for another exchange, or permission to trade. All broker routing remains blocked and V6 is untouched.

`node scripts/test-v7-provider-continuity.mjs`
