# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-02T04:29:58.729Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 123 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 40 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 22 valid events |
| RISK_CONTROLS_MATCH | PASS | ACTIVE |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 10 closed, 4 wins, 6 losses, 4 venues, 6 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 123; esclusi motivatamente: 0
- Operazioni forward chiuse: 10; positive: 4; negative: 6
- Risultato forward simulato: €-15.6557
- Backtest storico, completamente separato: €-2.2797
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: 5b4f565b2c1da4cecb90b4c41ab6dab616560394136392e20c48bf862a876f3a
- Storico: 32649437f5a09bfc3592e24cd46efe9ed686c7b04945740186dfd9b3a25067b8
- Forward: 558b00c3ca56ed2b92d4a82096edcff2d3c69ab8678ed2d018397b11eee97168

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
