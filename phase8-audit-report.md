# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-07T20:47:09.138Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 147 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 45 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 25 valid events |
| RISK_CONTROLS_MATCH | PASS | ACTIVE |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 11 closed, 4 wins, 7 losses, 4 venues, 7 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 147; esclusi motivatamente: 0
- Operazioni forward chiuse: 11; positive: 4; negative: 7
- Risultato forward simulato: €-18.5046
- Backtest storico, completamente separato: €-4.7503
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: ed9600c9e1939efb9c137eec3730a28ef24d1da81f6025aec7b3afac097c5df2
- Storico: 09bda4082c09d1496f6ffd7cae1417c376d1a7eb2b4f3bebde0f513789411856
- Forward: eb3c4cc9a8560e8953d343e59355d29a8c6c2bb0cfd7300227361aa9c786024e

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
