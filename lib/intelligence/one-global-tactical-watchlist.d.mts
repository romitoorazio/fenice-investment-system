type TacticalResearchRow = {
  symbol: string;
  venueMic: string | null;
  venueRegion: string;
  stage: string | null;
  shortAttention: string;
  mediumAttention: string;
  shortTechnicalScore: number;
  mediumTechnicalScore: number;
};

export function isWorldResearchOnlyTerminal(terminal: unknown): boolean;
export function worldTacticalResearchRadar(input: { terminal: unknown; nowIso: string }): {
  staleSnapshot: boolean;
  terminalAsOf: string | null;
  balancedGlobalWatchlist: TacticalResearchRow[];
};
