# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-03T09:03:23.612Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 131 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 42 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 25 valid events |
| RISK_CONTROLS_MATCH | PASS | ACTIVE |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 11 closed, 4 wins, 7 losses, 4 venues, 7 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 131; esclusi motivatamente: 0
- Operazioni forward chiuse: 11; positive: 4; negative: 7
- Risultato forward simulato: €-18.5046
- Backtest storico, completamente separato: €2.1138
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: fd48da84e2fa46eb29808fa2e140f1ee1be72e74427f5137ca9f0a9d15250236
- Storico: 27f6b08b2bbb3ee757d17c8a94f9abd2c496ce6a3e1d078f77ff5510746b8bee
- Forward: eb3c4cc9a8560e8953d343e59355d29a8c6c2bb0cfd7300227361aa9c786024e

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
