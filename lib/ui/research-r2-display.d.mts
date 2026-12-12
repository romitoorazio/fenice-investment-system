export type ResearchDisplayBundle={source:'R2_RESEARCH'|'BUNDLED';reason:string;data?:Record<string,unknown>;digest?:string;foundationDigest?:string;generatedAt?:string;researchOnly:true;marketProof:false;certificationCredit:0;liveTradingAllowed:false};
export type ResearchDisplayOptions={env?:Record<string,string|undefined>;transport?:(req:{method:string;key:string})=>Promise<{status:number;etag?:string;body?:Buffer}>;nowMs?:number};
export declare function readResearchDisplayBundle(producer:'foundation'|'terminal',options?:ResearchDisplayOptions):Promise<ResearchDisplayBundle>;
export declare function selectResearchDisplayFile<T>(bundle:ResearchDisplayBundle,name:string,baseline:T,validate:(value:T)=>boolean):{value:T;source:'R2_RESEARCH'|'BUNDLED'};
export declare function researchDisplayEnabled(env?:Record<string,string|undefined>):boolean;
