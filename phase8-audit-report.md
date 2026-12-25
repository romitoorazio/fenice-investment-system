# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-25T14:47:24.302Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 250 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 68 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 30 valid events |
| RISK_CONTROLS_MATCH | PASS | HALT_NEW_VIRTUAL_ENTRIES |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 15 closed, 4 wins, 11 losses, 4 venues, 9 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 250; esclusi motivatamente: 0
- Operazioni forward chiuse: 15; positive: 4; negative: 11
- Risultato forward simulato: €-31.8027
- Backtest storico, completamente separato: €2.7655
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: 3e5f1092efe6b2d7b94643acb3a689aa8e78a2e9d7e7144bac52175423705276
- Storico: 1d90537331dc698e39a68fa96a5452c03b36899c7738cf7d7d9248ed7c3b5be1
- Forward: 1c1ecaa70aabdc07ebec8477407d28758c94b720ea74204ce09bf87c0e811fbb

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
