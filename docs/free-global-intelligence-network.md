# FENICE Free Global Intelligence Network — pilot

Refs #585. Research only. The new adapters are not connected to production, the scheduler, the committee or the PAPER ledger. No new dependency or paid fallback. Do not mark this pilot operational until the gates below are met.

## Provider setup (owner)
- Tavily: https://app.tavily.com/ — free Researcher account, no pay-as-you-go, dedicated API key. Basic search costs one credit, 1,000 free credits/month at review date 2026-12-02 (https://docs.tavily.com/documentation/api-credits).
- Gemini: https://aistudio.google.com/apikey — separate API project with billing **disabled**, model gemini-3.1-flash-lite, verify actual availability and limits in project before enabling. Consumer subscription does not grant API quota (https://ai.google.dev/gemini-api/docs/pricing).
- OpenRouter: https://openrouter.ai/settings/keys — free account without purchased credit or auto top-up; free router openrouter/free only. Verify current availability (https://openrouter.ai/collections/free-models/).

Use server-side secrets only; never paste credentials into chat, repo, logs, public dashboard or client environment. Flags FENICE_FREE_INTELLIGENCE_ENABLED, FENICE_TAVILY_FREE_CONFIRMED, FENICE_GEMINI_FREE_CONFIRMED and FENICE_OPENROUTER_FREE_CONFIRMED remain off by default. Keys: TAVILY_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY. Confirmations are owner attestations, not automatic vendor billing verification. Revoke confirmations when a plan or pricing changes. Dedicated free accounts/projects must not have paid fallback; local caps alone do not guarantee zero cost.

## Scope and ceilings
24 deterministic Tavily slots per UTC day (6 geographic groups times 4 public financial catalyst themes), at most 744 basic requests in a 31-day month. Gemini 10 attempts/day and OpenRouter 20 attempts/day are conservative pilot ceilings, not contractual quotas. Shared account traffic, provider reset windows, service changes and model availability can reduce actual capacity. No retry on ambiguous or failed attempts. Use the existing verified atomic private archive via createResearchObservation; never a process-local map in production. Never use a caller-controlled clock or arbitrary external URLs. All search excerpts and model output are unverified hypotheses, not execution evidence. Verify original filings, issuer identity and publication times before any downstream use. Public news only; never pass account balances, portfolio data, internal prompts or credentials.

## Tests and next steps
Run node --test scripts/test-free-intelligence-network.mjs (synthetic only; no external calls).
1. Independent review, existing CI, confirm the archive's atomic create/read-back contract and source licensing.
2. Build an owner-controlled scheduler using the existing private research archive, separate namespace and per-day slots; store bounded research results privately, with provenance and retention rights. Verify concurrent calls, crash recovery and actual free tier usage. Stop on quota errors; no automatic paid route.
3. Link verified original-document findings into existing global radar as research candidates only; measure time-to-discovery, accuracy, false positives and forward outcomes before considering committee integration. No change to broker, trading gates or certification.
4. Evaluate Groq, Cloudflare Workers AI, Ollama and further public filings sources independently after this pilot. Do not introduce subscriptions.

This PR is deliberately isolated from ongoing Foundation/R2/GH013 work and must not be interpreted as a release or certification.
