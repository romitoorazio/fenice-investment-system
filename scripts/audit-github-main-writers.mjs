// Read-only inventory for compatibility planning BEFORE activating GitHub rulesets.
// Intentionally no GitHub API calls, credentials, branch mutations or trading activity.
// A static scan is NOT a substitute for end-to-end workflow validation.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workflowDir = join(root, ".github", "workflows");

export function classifyWorkflowText(text, path = "<fixture>") {
  const lines = String(text).split(/\r?\n/);
  const directMainPush = [];
  const otherGitPush = [];
  const privilegedOperations = [];
  const mainRef = /(?:HEAD:(?:refs\/heads\/)?main\b|(?:^|\s)refs\/heads\/main\b|(?:^|\s)main(?:\s|;|$))/;

  for (let i = 0; i < lines.length; i++) {
    const command = lines[i].trim();
    if (!command || command.startsWith("#")) continue;
    if (/\bgit\s+push\b/.test(command)) {
      const record = { line: i + 1, command };
      if (mainRef.test(command)) directMainPush.push(record);
      else otherGitPush.push(record);
    }
    if (/\bgh\s+api\b|\bgh\s+pr\s+(?:create|merge)\b|create-pull-request@/i.test(command)) {
      privilegedOperations.push({ line: i + 1, command });
    }
  }
  return {
    path,
    contentsWrite: /^\s*contents:\s*write\s*(?:#.*)?$/m.test(text) || /^\s*permissions:\s*write-all\s*(?:#.*)?$/m.test(text),
    directMainPush,
    otherGitPush,
    privilegedOperations,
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
    for (const match of source.text.matchAll(/(?:^|[\s"'(])((?:scripts|\.github\/scripts)\/[\w./-]+\.(?:mjs|cjs|js|ts|sh|py))(?=$|[\s"')])/gm)) {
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
        if (/\bgit\s+push\b|\bgh\s+(?:api|pr\s+(?:create|merge))\b|\/git\/refs\b|\/contents\/|createOrUpdateFileContents|updateRef|createCommit/i.test(line)) writeLines.push(i+1);
        if (/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|rename(?:Sync)?|createWriteStream|putObject)\s*\(/i.test(line)) dataLines.push(i+1);
      }
      candidates.push({path, writeLines, dataLines});
      queue.push({path,text:body});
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

export function assessCompatibility(rows) {
  const direct = rows.filter(row => row.directMainPush.length > 0);
  const unclassified = rows.filter(row =>
    row.otherGitPush.length > 0 || row.privilegedOperations.length > 0 ||
    (row.contentsWrite && row.directMainPush.length === 0) ||
    row.invoked?.unresolved.length > 0 || row.invoked?.scripts.some(s => s.writeLines.length > 0 || s.dataLines.length > 0));
  return {
    mode: "READ_ONLY_DIAGNOSTIC",
    workflowCount: rows.length,
    invokedScriptCandidates: rows.filter(row => row.invoked).map(row => ({path:row.path, ...row.invoked})),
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
    })),
    staticYamlBlockersAbsent: direct.length === 0 && unclassified.length === 0,
    // Intentionally NEVER infer activation readiness from static YAML alone.
    rulesetReady: false,
    approvalToActivateRuleset: false,
    evidenceType: "STATIC_SOURCE_ONLY",
    restrictions: [
      "Does not determine active workflow status, write necessity or runtime dependencies",
      "Cannot prove that a PR created by GITHUB_TOKEN triggers required checks",
      "Follows literal script paths and npm aliases only; dynamic commands, imports, consumers and provider runtime still require manual review",
      "Never activate ruleset without independent tests and owner approval",
    ],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = assessCompatibility(inventoryWorkflows());
  console.log(JSON.stringify(report, null, 2));
  // Diagnostic-only by default: must not block CURRENT PAPER collection.
  // --require-compatible is for a future, explicitly authorized pre-activation gate.
  if (process.argv.includes("--require-compatible"))
    process.exitCode = 1;
}
