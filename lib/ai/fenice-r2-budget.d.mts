import type { BudgetStore } from "./fenice-monthly-budget.ts";
export function createR2AiBudgetStore(options?: {env?: Record<string,string|undefined>; transport?: (request: {method:string;key:string;body?:string|Buffer;condition:Record<string,string>})=>Promise<{status:number;etag?:string|null;body?:Buffer}>}): BudgetStore;
