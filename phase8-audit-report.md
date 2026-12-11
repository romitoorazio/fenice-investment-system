# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-11T00:11:29.843Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 171 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 53 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 30 valid events |
| RISK_CONTROLS_MATCH | PASS | HALT_NEW_VIRTUAL_ENTRIES |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 15 closed, 4 wins, 11 losses, 4 venues, 9 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 171; esclusi motivatamente: 0
- Operazioni forward chiuse: 15; positive: 4; negative: 11
- Risultato forward simulato: €-31.8027
- Backtest storico, completamente separato: €-8.8153
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: 894faa73fe0e077dfac448caa9cccda6b9cd005372ed80ea36e4920dc2edf64c
- Storico: e308e89938e7c9dfee50ad1f8254c98d21e8d8ecf0a3c2519fa8ac25cb01ff9e
- Forward: 1c1ecaa70aabdc07ebec8477407d28758c94b720ea74204ce09bf87c0e811fbb

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
