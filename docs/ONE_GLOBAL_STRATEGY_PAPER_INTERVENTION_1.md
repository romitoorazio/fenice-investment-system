# ONE GLOBAL — intervention 1: strategy signal to PAPER readiness
Date: 2026-11-10

## Reuse, do not rewrite the existing engine
`scripts/run-one-global-strategy-paper.mjs` adapts live repository **Investment Committee** decisions to the existing `lib/trading/world-paper-v7.mjs` independent, global PAPER simulator. The source file retains its legacy filename solely for backward compatibility: it is not a new active V7 campaign, and does not touch V6/B2/V8 historical journals. No real broker client, Directa library, API credentials, paid service or LIVE flag is imported.

## When a candidate can be considered
The committee must provide:
- a fresh (<24 h), non-future timestamp and a GREEN source gate with dataQuality >=90;
- `executionGate=PRONTO_CON_CONFERMA` and a verified `COMPRA` count;
- each BUY must have score >=78, confidence >=72, riskScore <=58, terminal `ACCUMULA`, no unresolved `buyGapEvidence.gaps` and an explicit positive limit-price/tranche plan;
- one exact active ticker/MIC/currency identity from the original instrument master; duplicate or conflicting listings are refused.

The internal intent keeps a deterministic identifier based on the committee timestamp and instrument identity. Its `approvedForWorldPaper` remains **false**. The campaign `fenice-one-global-strategy-paper-5000-v1` starts with EUR 5,000 virtual cash. The adapter applies the committee's tranche percentage to PAPER equity based on verified current marks, capped at 5%. A missing mark blocks new entries. The simulator independently enforces cash, position, regional and turnover limits and checks the entry limit after slippage. The old EUR 1,000 file `data/one-global-strategy-paper-ledger.json` retains its original bytes and replay basis.

**A research price does not prove an executable market price.** A separate preflight checks the EXACT MIC open session, two fresh independent legally entitled provider feeds, currency/FX and active license rights. When an admitted quote is above the strategy limit the adapter refuses the proposed BUY. Missing or expired evidence means no PAPER fill.

## Authorization boundary
The default command and daily workflow are read-only and use the new campaign's committed genesis. Before a private writer can execute, the owner must explicitly approve `ONE_GLOBAL_FORWARD_STRATEGY_PAPER` for this campaign ID, opening capital and exit policy. The approval's `reviewedCommit` must match the commit verified separately by the execution environment. Its time window may span up to 90 days. The V8 technical and historical approvals grant no authority over this campaign.

## Outputs
Daily `Fenice ONE GLOBAL — Unified PAPER Evidence` now uploads:
- `fenice-one-global-paper.json`: audited existing V8 engineering history, B2 archive, and global coverage;
- `fenice-one-global-strategy-readiness.json`: committee BUY counts, reason frequencies, research-only near-buy candidates, venue readiness and exact reason why each potential PAPER intent is withheld.

The reports identify the campaign and expose initial virtual capital, replayed cash, fees, slippage and net results when supported by the ledger. Open positions without all current verified marks leave the portfolio value and net return unavailable. The public diagnostic suppresses valuations derived from private market inputs.

Neither artifact is a real trade, investment recommendation, certified profit, nor an official exchange feed.

## Tests
`node scripts/test-one-global-strategy-paper.mjs` checks the actual stored committee reports **zero** eligible BUYs at the verified snapshot. Separate **synthetic** license/venue/FX fixtures prove the pre-existing engine accepts an explicitly authorized PAPER BUY and rejects unauthorized, fake or duplicated signals, stale quotes, reused vendor families, stale committee snapshots, wrong currency, price-above-limit and tampered cash. Synthetic fills NEVER receive Fase 9 or forward financial certification credit.

## Next intervention (not completed by this PR)
Verify entitlements and fresh independent quotes for each venue, including FX where required. The private R2 store uses a separate keyspace, verifies immutable snapshots before conditional ledger writes, and retains one receipt digest per event. The read-only diagnostic can verify an existing ledger with `--storage=private-r2`. The execution job must authenticate original provider receipts and supply the reviewed commit and owner authorization before it calls this writer. Receipt digests alone do not certify an operation. Use only a reconciled equity series for drawdown and benchmark analysis. Directa stays read-only and LIVE stays locked.
