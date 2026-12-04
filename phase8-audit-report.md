# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-04T15:58:11.521Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 139 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 43 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 25 valid events |
| RISK_CONTROLS_MATCH | PASS | ACTIVE |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 11 closed, 4 wins, 7 losses, 4 venues, 7 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 139; esclusi motivatamente: 0
- Operazioni forward chiuse: 11; positive: 4; negative: 7
- Risultato forward simulato: €-18.5046
- Backtest storico, completamente separato: €2.6199
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: b162785a7241b2bef28dae233a8e96e95f58e11a49ff19e1c0c43c0f3ab1e69c
- Storico: cce2c0c6fab8a115a8d66a2b6bc5c1e96abf9396f6646608791784c125bb6b1a
- Forward: eb3c4cc9a8560e8953d343e59355d29a8c6c2bb0cfd7300227361aa9c786024e

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
