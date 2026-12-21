# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-21T16:52:48.843Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 222 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 66 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 30 valid events |
| RISK_CONTROLS_MATCH | PASS | HALT_NEW_VIRTUAL_ENTRIES |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 15 closed, 4 wins, 11 losses, 4 venues, 9 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 222; esclusi motivatamente: 0
- Operazioni forward chiuse: 15; positive: 4; negative: 11
- Risultato forward simulato: €-31.8027
- Backtest storico, completamente separato: €-10.7749
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: c8d2edeac1c2c53b150d9626ef941c73ff07f9622c90c96ec5dc394293784f20
- Storico: 8a1e787b5efc7b6aedc0d93f20572941a42f80c3ed12a20842e5c6cad725a493
- Forward: 1c1ecaa70aabdc07ebec8477407d28758c94b720ea74204ce09bf87c0e811fbb

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
