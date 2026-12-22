# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-22T15:00:41.527Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 230 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 67 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 30 valid events |
| RISK_CONTROLS_MATCH | PASS | HALT_NEW_VIRTUAL_ENTRIES |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 15 closed, 4 wins, 11 losses, 4 venues, 9 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 230; esclusi motivatamente: 0
- Operazioni forward chiuse: 15; positive: 4; negative: 11
- Risultato forward simulato: €-31.8027
- Backtest storico, completamente separato: €-7.6118
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: c7e1c05686cfff1292cffdc5a1e1c96c83ae3d7dd928fc4b6601faf4a23c1c3e
- Storico: 50cac7239281a90dc7222d1b5df6ec69a80e63a11051e36a992a07971649b010
- Forward: 1c1ecaa70aabdc07ebec8477407d28758c94b720ea74204ce09bf87c0e811fbb

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
