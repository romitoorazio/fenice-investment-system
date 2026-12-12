import type {ResearchDisplayBundle} from './research-r2-display.mjs';
export type ResearchDisplaySource='R2_RESEARCH'|'BUNDLED';
export declare const DISPLAY_FALLBACK_WARNING:string;
export declare function selectTerminalDisplayPair<T,A>(bundle:ResearchDisplayBundle,terminal:T,alerts:A):{terminal:T;alerts:A;source:ResearchDisplaySource};
export declare function buildSelectedResearchDisplay<T>(options:{bundle:ResearchDisplayBundle;source:ResearchDisplaySource;build:(fresh:boolean)=>T;log?:()=>void;degradeLive?:boolean}):{report:T;source:ResearchDisplaySource};
export declare function researchDisplayResponse(report:unknown,source:ResearchDisplaySource,status?:number):Response;

export declare function selectDcfDisplayPair<F,T>(foundationBundle:ResearchDisplayBundle,terminalBundle:ResearchDisplayBundle,fundamental:F,terminal:T):{fundamental:F;terminal:T;source:ResearchDisplaySource};
