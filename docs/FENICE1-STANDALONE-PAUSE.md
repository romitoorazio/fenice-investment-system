# Fenice 1 standalone pause — owner request, 16 December 2026

Standalone market-data, economic research, PAPER and automatic publisher review fallback jobs are paused by default so Fenice 2 can use the existing shared provider quotas. Automatic jobs listed below require repository variable `FENICE1_STANDALONE_RESUMED=true` to resume. Preserve the existing job triggers, permissions and source checks. Explicit bounded manual provider diagnostics remain available; do not run them routinely while quotas are reserved for Fenice 2. Do not remove any credentials, code, historical evidence, R2 objects, financial records or branch protections. Do not change Fenice 2. Keep the existing Fenice Free Intelligence Cycle and read-only handoff to Fenice 2 active. A pause of a PAPER job creates no fills, resets no balances, and is not an economic result. No real broker orders are authorized. The pause does not reclaim API requests already made and does not change account-wide provider quotas. If resuming later, verify source rights, authority freshness and current economic state before the next prospective cycle.

## Paused workflow scope

- autonomy, europe-instrument-universe, fenice-autonomous-analysis, fenice-global-daily-research, financial-data-snapshot, global-sources, intelligence-quality, terminal
- one-global-eod-private-paper, one-global-strategy-paper-cycle, paper-open-readiness, paper-provider-feasibility, v8-shadow-exits
- world-equity-funnel, world-market-collection, world-v7-eod-research, world-v7-provider-observation
- independent-review-fallback: automatic publisher path only
- paper-probe-staging, iex-shadow-realtime (monitor only), world-paper-v7 (scheduled/manual audit only; offline PR/push checks retained)

The `paper-validation`, `v7-phase-b-forward-paper` and `v7-b2-forward-paper` legacy economic jobs are already permanently disabled by `${{ false }}` and remain unchanged. Bounded manual diagnostics do not publish remote handoff branches while paused.

The V8 `paper-execution-lab.yml` is byte-pinned by the existing technical approval and is deliberately unchanged. To complete the operational pause, the owner must explicitly disable that workflow in GitHub Actions (or separately authorize a new V8 approval). Do not alter the historical fingerprint. Re-enable the workflow if/when resuming V8. Until its disabled state is verified, residual provider usage is possible. Free Intelligence and the Fenice 2 handoff remain active.
