// Read-only inventory for compatibility planning BEFORE activating GitHub rulesets.
// Intentionally no GitHub API calls, credentials, branch mutations or trading activity.
// A static scan is NOT a substitute for end-to-end workflow validation.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workflowDir = join(root, ".github", "workflows");
// Conservative single-line candidate match, including Git global options.
// Dynamic shell syntax is not interpreted; ambiguous commands remain review candidates.
const gitPushCandidate = /\bgit(?:[ \t]+-[^\r\n]*?)?[ \t]+push\b/;

export function classifyWorkflowText(text, path = "<fixture>") {
  const lines = String(text).split(/\r?\n/);
  const directMainPush = [];
  const otherGitPush = [];
  const privilegedOperations = [];
  const checkoutRefCandidates = [];
  const mainRef = /(?:HEAD:(?:refs\/heads\/)?main\b|(?:^|\s)refs\/heads\/main\b|(?:^|\s)main(?:\s|;|$))/;

  for (let i = 0; i < lines.length; i++) {
    const command = lines[i].trim();
    if (!command || command.startsWith("#")) continue;
    const refMatch = command.match(/^ref:\s*(.+)$/);
    if (refMatch) {
      const value = refMatch[1].replace(/^['"]|['"]$/g, "");
      checkoutRefCandidates.push({line:i+1, ref:/^[\w./-]+$/.test(value)?value:"<dynamic-or-complex>"});
    }
    const push = gitPushCandidate.exec(command);
    if (push) {
      const record = { line: i + 1, command };
      if (mainRef.test(command.slice(push.index + push[0].length))) directMainPush.push(record);
      else otherGitPush.push(record);
    }
    if (/\bgh\s+api\b|\bgh\s+pr\s+(?:create|merge)\b|create-pull-request@/i.test(command)) {
      privilegedOperations.push({ line: i + 1, command });
    }
  }
  return {
    path,
    contentsWrite: /^\s*['"]?contents['"]?:\s*['"]?write['"]?\s*(?:#.*)?$/m.test(text) || /^\s*['"]?permissions['"]?:\s*['"]?write-all['"]?\s*(?:#.*)?$/m.test(text) ||
      /^\s*['"]?permissions['"]?:\s*\{\s*(?:[^}]*?,\s*)?['"]?contents['"]?:\s*['"]?write['"]?\s*(?=[,}])/m.test(text),
    directMainPush,
    otherGitPush,
    privilegedOperations,
    checkoutRefCandidates,
  };
}

// Conservative static candidate inventory: follow literal local scripts and npm aliases.
// Dynamic shell commands and imports still require manual review; never certify cutover here.
export function inspectInvokedScripts(text, {read, npmScripts = {}}) {
  const queue = [{path: "<workflow>", text: String(text)}];
  const visited = new Set(), aliases = new Set(), missing = new Set(), candidates = [];
  while (queue.length) {
    const source = queue.shift();
    for (const match of source.text.matchAll(/\bnpm\s+run(?:-script)?\s+([\w:.-]+)/g)) {
      const name = match[1];
      if (aliases.has(name)) continue;
      aliases.add(name);
      if (typeof npmScripts[name] === "string") queue.push({path:"npm:" + name, text:npmScripts[name]});
      else missing.add("npm:" + name);
    }
    for (const match of source.text.matchAll(/(?:^|[\s"'(])(?:\.\/)?((?:scripts|\.github\/scripts)\/[\w./-]+\.(?:mjs|cjs|js|ts|sh|py))(?=$|[\s"')])/gm)) {
      const path = match[1];
      if (path.split("/").includes("..") || visited.has(path)) continue;
      visited.add(path);
      let body;
      try { body = read(path); } catch { missing.add(path); continue; }
      if (typeof body !== "string") { missing.add(path); continue; }
      const lines = body.split(/\r?\n/);
      const writeLines = [], dataLines = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (gitPushCandidate.test(line) || /\bgh\s+(?:api|pr\s+(?:create|merge))\b|\/git\/refs\b|\/contents\/|createOrUpdateFileContents|updateRef|createCommit/i.test(line)) writeLines.push(i+1);
        if (/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|rename(?:Sync)?|createWriteStream|putObject)\s*\(/i.test(line)) dataLines.push(i+1);
      }
      const fixtureOrDiagnostic = /(?:^|\/)(?:test-|audit-)/.test(path);
      candidates.push({path, writeLines, dataLines, fixtureOrDiagnostic});
      // Do not mistake quoted synthetic commands in test/audit fixtures for real script invocations.
      if (!fixtureOrDiagnostic) queue.push({path,text:body});
    }
  }
  return {scripts:candidates.sort((a,b)=>a.path.localeCompare(b.path)), unresolved:[...missing].sort()};
}

export function inventoryWorkflows(directory = workflowDir) {
  const npmScripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts || {};
  const read = path => readFileSync(join(root, path), 'utf8');
  return readdirSync(directory)
    .filter(name => /\.ya?ml$/.test(name))
    .sort()
    .map(name => {
      const text = readFileSync(join(directory, name), "utf8");
      return {...classifyWorkflowText(text, ".github/workflows/" + name),
        invoked: inspectInvokedScripts(text, {read, npmScripts})};
    });
}

// Static dataset-to-source index. File names only, never reads or publishes dataset contents.
// A reference is a candidate dependency, not proof of actual runtime consumption.
export function classifyDataReferences(sourcePath, source, datasets) {
  const index = new Map();
  for (const path of datasets) {
    const name=basename(path);
    if (!index.has(name)) index.set(name, []);
    index.get(name).push(path);
  }
  const lines=String(source).split(/\r?\n/), refs=new Map();
  const canWrite=/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|putObject|rename(?:Sync)?|to_csv|json\.dump)\s*\(|open\([^,\n]+,\s*['"](?:w|a)/.test(source);
  const canRead=/\b(?:readFile(?:Sync)?|createReadStream|readJson|readDataFile|read_csv|json\.load)\s*\(|\bimport\b|\brequire\s*\(/.test(source);
  for (let i=0;i<lines.length;i++) {
    for (const match of lines[i].matchAll(/(?:[\w.-]+\/)*[\w.-]+\.(?:jsonl?|ndjson|csv)\b/g)) {
      const literal=match[0], matches=index.get(basename(literal)) || [];
      const dataSuffix=literal.match(/(?:^|\/)(data\/.+)$/)?.[1];
      const exact=dataSuffix?matches.filter(path=>path===dataSuffix):[];
      const selected=exact.length?exact:matches;
      for (const dataset of selected) {
        const previous=refs.get(dataset);
        if (!previous) refs.set(dataset,{dataset,firstLine:i+1,ambiguous:!exact.length&&selected.length>1});
        else if (!exact.length&&selected.length>1) previous.ambiguous=true;
      }
    }
  }
  return {sourcePath, context:/(?:^|\/)(?:test-|audit-)|(?:^|\/)(?:tests?|__tests__)\//.test(sourcePath)?"fixture-or-diagnostic":"runtime-candidate",
    mayRead:canRead,mayWrite:canWrite, references:[...refs.values()].sort((a,b)=>a.dataset.localeCompare(b.dataset)),
    dynamicPathReview: /\bdata\b/.test(source)&&(canWrite||canRead)&&refs.size===0};
}
export function inventoryDataReferences(repositoryRoot=root) {
  const skipped=[], datasets=[], sources=[];
  const excluded=new Set(["node_modules",".git",".next",".venv","venv","__pycache__","coverage","dist","build"]);
  const relativePath=path=>relative(repositoryRoot,path).split(sep).join("/");
  function walk(dir, callback) {
    let entries;
    try { entries=readdirSync(dir,{withFileTypes:true}); } catch (error) {
      if(error?.code!=="ENOENT")skipped.push(relativePath(dir));
      return;
    }
    for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))) {
      if(excluded.has(entry.name))continue;
      const path=join(dir,entry.name);
      if(entry.isDirectory())walk(path,callback);
      else if(entry.isFile())callback(path);
      else skipped.push(relativePath(path));
    }
  }
  walk(join(repositoryRoot,"data"),path=>{if(/\.(?:jsonl?|ndjson|csv)$/.test(path))datasets.push(relativePath(path));});
  for(const name of ["app","components","lib","scripts","python_financial_data",".github/workflows"]) {
    walk(join(repositoryRoot,name),path=>{if(/\.(?:[cm]?js|jsx|tsx?|py|sh|ya?ml)$/.test(path))sources.push(path);});
  }
  const referenceCandidates=[];
  for(const path of sources) {
    try {
      if(statSync(path).size>1_000_000){skipped.push(relativePath(path));continue;}
      const found=classifyDataReferences(relativePath(path),readFileSync(path,"utf8"),datasets);
      if(found.references.length||found.dynamicPathReview)referenceCandidates.push(found);
    } catch {skipped.push(relativePath(path));}
  }
  return {kind:"STATIC_DATASET_DEPENDENCY_CANDIDATES",datasetCount:datasets.length,sourceFileCount:sources.length,
    referenceCandidates,skipped,completeRuntimeInventory:false,
    restrictions:["Literal names only; role flags are source-level hints, not verified per-dataset reads/writes.",
      "Alternate workflow checkout refs, dynamically created files, API endpoints, R2 keys and imports need runtime tracing."]};
}

export function assessCompatibility(rows) {
  const direct = rows.filter(row => row.directMainPush.length > 0);
  const alternateRefs = row => (row.checkoutRefCandidates || []).filter(r => !["main", "refs/heads/main"].includes(r.ref));
  const unclassified = rows.filter(row =>
    row.otherGitPush.length > 0 || row.privilegedOperations.length > 0 ||
    (row.contentsWrite && row.directMainPush.length === 0) ||
    alternateRefs(row).length > 0 ||
    row.invoked?.unresolved.length > 0 || row.invoked?.scripts.some(s => s.writeLines.length > 0 || s.dataLines.length > 0));
  return {
    mode: "READ_ONLY_DIAGNOSTIC",
    workflowCount: rows.length,
    invokedScriptCandidates: rows.filter(row => row.invoked).map(row => ({path:row.path, checkoutRefCandidates:row.checkoutRefCandidates || [], ...row.invoked})),
    directMainWriterCount: direct.length,
    directMainWriters: direct.map(row => ({
      path: row.path,
      contentsWrite: row.contentsWrite,
      pushLines: row.directMainPush.map(p => p.line),
    })),
    requiresManualReview: unclassified.map(row => ({
      path: row.path,
      contentsWrite: row.contentsWrite,
      otherPushLines: row.otherGitPush.map(p => p.line),
      privilegedOperationLines: row.privilegedOperations.map(p => p.line),
      alternateCheckoutRefs: alternateRefs(row),
    })),
    staticYamlBlockersAbsent: direct.length === 0 && unclassified.length === 0,
    // Intentionally NEVER infer activation readiness from static YAML alone.
    rulesetReady: false,
    approvalToActivateRuleset: false,
    evidenceType: "STATIC_SOURCE_ONLY",
    restrictions: [
      "Does not determine active workflow status, write necessity or runtime dependencies",
      "Cannot prove that a PR created by GITHUB_TOKEN triggers required checks",
      "Follows literal script paths and npm aliases in the checked-out tree only; alternate refs, dynamic commands/imports and provider runtime require manual review",
      "Never authorize writer cutover or ruleset changes from this static report",
    ],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = {...assessCompatibility(inventoryWorkflows()), dataArtifactReferences: inventoryDataReferences()};
  console.log(JSON.stringify(report, null, 2));
  // Diagnostic-only by default: must not block CURRENT PAPER collection.
  // --require-compatible is for a future, explicitly authorized pre-activation gate.
  if (process.argv.includes("--require-compatible"))
    process.exitCode = 1;
}
