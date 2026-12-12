import type {AnalystContext} from "./fenice-grounded-analyst";
export function readCurrentPublicCommitteeContext(options?: {
  nowMs?: number;
  fetcher?: typeof fetch;
  env?:Record<string,string|undefined>;
  researchReader?:typeof import('./research-r2-display.mjs').readResearchDisplayBundle;
}): Promise<Pick<AnalystContext,"committee"|"quality"|"sources">>;
