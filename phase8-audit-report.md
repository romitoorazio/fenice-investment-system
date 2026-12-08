# FENICE ONE GLOBAL — Fase 8: verbale di verifica

**Data:** 2026-12-08T19:32:34.614Z
**Audit tecnico:** PASS
**PAPER certificato:** NO | **Ordini Directa:** 0

## Controlli

| Verifica | Esito | Evidenza |
|---|---|---|
| SIGNAL_JOURNAL_INTEGRITY | PASS | 155 valid entries |
| HISTORICAL_LEDGER_INTEGRITY | PASS | 47 valid entries |
| FORWARD_LEDGER_INTEGRITY | PASS | 27 valid events |
| RISK_CONTROLS_MATCH | PASS | ACTIVE |
| BROKER_ISOLATION | PASS | 0 orders |
| RESEARCH_VENUE_COVERAGE | PASS | 8/8 |
| FORWARD_MATURED_OUTCOMES | PASS | 12 closed, 4 wins, 8 losses, 4 venues, 8 exit dates |
| INDEPENDENT_EXECUTABLE_QUOTES | PENDING | 0 independently attested providers |

## Performance e provenienza
- Segnali forward valutabili: 155; esclusi motivatamente: 0
- Operazioni forward chiuse: 12; positive: 4; negative: 8
- Risultato forward simulato: €-22.2727
- Backtest storico, completamente separato: €-5.0505
- Campione mondiale: 8/8 borse, non una scansione di tutte le azioni.
- Due vecchie osservazioni storiche potenzialmente provvisorie: 2
- Prezzi Yahoo non attestati; cambi BCE indicativi, non eseguibili.

## Blocchi alla certificazione
- INDEPENDENT_EXECUTABLE_QUOTES

## Integrità registri
- Segnali: 0c4409cda69f786ef177ba04262f3662885bdb134e6dc6bce4fd8671a58f3285
- Storico: 8baaf17b54ce66aa4348bc1c8cb55f0e76f2a171d0d2fff65429be248c4b7eda
- Forward: 86deb481dcacff6034853465d4a4d712413553cd412a83abe4ea50a459bd3b95

**L'audit della Fase 8 è implementato ed eseguito; non autorizza PAPER certificato o ordini reali.**
