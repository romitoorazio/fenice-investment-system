# FENICE Free Global Intelligence Network

Refs #585. Research only. Tavily discovery and four bounded analysis adapters (Gemini, OpenRouter, Groq and Workers AI). No broker connectivity, orders, portfolio data, execution evidence, paid fallback or certification credit. Ollama deliberately excluded by owner.

## Provider configuration
The owner confirmed dedicated free/no-paid-billing accounts. Keep them free; revoke activation on plan changes. Credentials remain GitHub Actions secrets:
- TAVILY_API_KEY (basic search only; one reported credit required)
- GEMINI_API_KEY (gemini-3.1-flash-lite)
- OPENROUTER_API_KEY (openrouter/free; check authenticated free-tier flag before inference, require zero reported cost)
- GROQ_API_KEY (openai/gpt-oss-20b)
- CLOUDFLARE_AI_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (@cf/meta/llama-3.1-8b-instruct)
- Existing R2_RESEARCH_ENDPOINT, R2_RESEARCH_BUCKET_NAME, R2_RESEARCH_ACCESS_KEY_ID and R2_RESEARCH_SECRET_ACCESS_KEY.

OpenRouter's reported cost-zero test passed. The other free-plan attestations are owner-confirmed, not an independent invoice certification. Free quotas and vendor models can change. Never enable paid fallback. GitHub Actions and storage have their own infrastructure quotas.

## Scheduling and persistence
The scheduled workflow runs at minute 17 each UTC hour when enabled. Each day has 24 unique discovery slots (six regions × four themes) and one rotating primary analysis provider per slot, six primary analyses per provider/day. The upper bound is 744 scheduled basic Tavily requests in a 31-day month, before independent probes or shared account usage. Reserved scheduled-cycle hard caps (not account-wide; direct smoke probes and other consumers are excluded): Tavily 24, Gemini 10, OpenRouter 20, Groq 12, Workers AI 6 attempts/day. Durable atomic create/readback claims reserve attempts before vendor access. No retry on ambiguous or failed attempts. Reports and claims live in the independent research-bucket prefix free-intelligence/v1/, not the PAPER ledger, with immutable conditional PUT and byte-identical readback. The workflow logs only fixed states and source counts, not articles, model text or credentials.

Reports store source URLs, dates and unverified summaries; no raw vendor snippets. Tavily's retention guidance allows private storage of metadata and derived output, while original publisher rights still apply:
https://help.tavily.com/articles/1612400809-storing-caching-retaining-output
https://help.tavily.com/articles/4716869118-attribution-third-party-content-rights
https://help.tavily.com/articles/5154685404-restricted-uses-ai-functionality
Do not republish or copy publisher content. AI outputs are research hypotheses, not verified evidence. Require source verification and human oversight before downstream financial use. Never transmit private financial data to the free providers.

## Deployment and acceptance
1. Individual authentication and bounded functional probes: five providers passed (runs 46961880329, 46962331988, 46962606627).
2. Run node --test scripts/test-free-intelligence-network.mjs scripts/test-free-intelligence-cycle.mjs; verify synthetic contracts and actual isolated end-to-end R2 readback.
3. Independent review, latest-head CI and protected merge. No bypass.
4. Production remains OFF until repository Actions variables FENICE_FREE_INTELLIGENCE_ENABLED=true and FENICE_FREE_INTELLIGENCE_RETENTION_CONFIRMED=true. The first is also an ongoing owner attestation that every provider remains on a free-only plan. Only main schedule or main manual dispatch can run the enabled production cycle.
5. Check the first real main scheduled run and report counts, provider quotas and storage. Measure accuracy, freshness, false positives and forward outcomes before exposing verified candidates to the existing global radar. The private Radar watchlist below does not feed public rankings, the committee or the broker.
6. Disable the first variable immediately if costs, source rights, or security conditions change.

No changes to PAPER execution rules, historical evidence, broker connectivity or certification. Any research report is informational only.

## Invalid-output recovery
Real end-to-end runs 46963975670 and 46969477192 both archived five source references and an invalid analysis state (OpenRouter, then Groq). Both failed overall. Preserve their immutable records and consumed slots. An invalid final response may trigger exactly one alternate analysis using the same discovered evidence, with a separate reserved slot. OpenRouter maps to Groq slots 6–11; Groq maps to Gemini slots 6–9 or OpenRouter slots 6–7; Gemini maps to OpenRouter slots 8–13; Workers AI maps to OpenRouter slots 14–19. These mappings are disjoint from primary slots 0–5 and from each other. At most 24 additional inference attempts per day (48 total), subject to unchanged per-provider caps and free-account confirmations. No extra Tavily request. No fallback on network, billing, quota or reservation errors. Record the primary and final output issue codes separately without logging text. Reject truncated output; request concise final text and low reasoning effort for Groq GPT-OSS 20B, with up to 1024 completion tokens. No reasoning text is stored. Validate on a fresh eligible UTC slot; a successful archive alone does not constitute a passed analysis.

Scheduled-cycle caps apply only to reserved cycle requests. Historical direct provider smoke probes are outside these counters and must not be repeated routinely; account-wide usage includes all direct probes and other consumers. Missing reported cost or credit count is a probe failure. Duplicate reservations are verified separately from R2 faults; only verified duplicates can be skipped successfully. Analysis accepts frozen discovery objects from the actual in-process search adapter, and rejects substantial copied excerpts before archiving.

## Private radar handoff
New successful scheduled reports can include bounded research leads. The workflow
matches only dated discovery titles against an exact listing identity or an
unambiguous multiword issuer in the local catalog. It stores listing IDs and
source reference IDs in the same private R2 report; it does not persist titles,
excerpts, model instructions or price evidence in the handoff. No additional
search or inference calls. Old reports without this field are not backfilled.

The owner-authenticated Radar panel reads the past six hours of UTC reports, including the boundary slot and exposes
only listing identities, timestamps and reference counts. A successful empty
handoff differs from a missing report or storage failure. The production Vercel project needs the dedicated production-only R2_FREE_RADAR_ENDPOINT,
R2_FREE_RADAR_BUCKET_NAME, R2_FREE_RADAR_ACCESS_KEY_ID and R2_FREE_RADAR_SECRET_ACCESS_KEY
for that bucket. Create a separate object-read-only credential pair. Never copy the writer
credential pair from GitHub or reuse any PAPER storage credentials. The Actions
workflow independently rereads the archived handoff and logs its count only. This is a separate watchlist,
not an input to ranking, the committee's BUY decisions, PAPER or any broker.
