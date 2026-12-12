import type {ResearchDisplayBundle,ResearchDisplayOptions} from './research-r2-display.mjs';
/** Public research snapshot only; not an authorization or PAPER data feed. */
export type PublicMissionSnapshotRead = {
  snapshot: unknown;
  source: 'BUNDLED' | 'GITHUB_MAIN_PUBLIC' | 'R2_RESEARCH';
};
export declare function validPublicMissionSnapshot(value: unknown): boolean;
export declare function readLatestPublicMissionSnapshot(args?: {
  fallback: unknown;
  fetcher?: typeof fetch;
  nowMs?: number;
  env?:Record<string,string|undefined>;
  researchReader?:(producer:'foundation'|'terminal',options?:ResearchDisplayOptions)=>Promise<ResearchDisplayBundle>;
}): Promise<PublicMissionSnapshotRead>;
