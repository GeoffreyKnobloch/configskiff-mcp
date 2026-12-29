import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const id = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
const plain = v => v !== null && typeof v === "object" && !Array.isArray(v);
const keys = new Set(["url","serverUrl","httpUrl","disabled","enabled","timeoutSeconds","type","transport"]);
const endpoints = ["serverUrl","httpUrl","url"];
const safeUrl = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/mcp\/?$/;

function classify(entry) {
  if (!plain(entry)) return "invalid";
  if (Object.hasOwn(entry,"command")) return "local-command";
  if (entry.disabled === true || entry.enabled === false) return "disabled";
  if (Object.keys(entry).some(k => !keys.has(k))) return "custom-settings";
  if (entry.disabled !== undefined && entry.disabled !== false ||
      entry.enabled !== undefined && entry.enabled !== true) return "invalid";
  for (const key of ["type","transport"]) {
    if (entry[key] !== undefined && !["http","streamable-http","streamableHttp"].includes(entry[key])) return "unsupported";
  }
  const fields = endpoints.filter(k => Object.hasOwn(entry,k));
  if (fields.length !== 1) return "invalid";
  const raw = entry[fields[0]];
  if (typeof raw !== "string") return "invalid";
  const url = raw.replace(/\?utm_source=[a-zA-Z0-9_-]{1,64}$/, "");
  if (url.length > 265 || !safeUrl.test(url)) return "custom-endpoint";
  return new URL(url).href === url ? url : "invalid";
}

function readManifest(file, prefix) {
  const stat = lstatSync(file, { throwIfNoEntry:false });
  if (!stat) return [];
  const fail = status => [{source:prefix, status}];
  if (!stat.isFile() || stat.size > 1048576) return fail("unsafe-file");
  try {
    const data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/,""));
    if (!plain(data?.mcpServers)) return fail("invalid-file");
    return Object.entries(data.mcpServers).map(([name, entry]) => {
      if (!id.test(name)) return {source:prefix,status:"invalid-name"};
      const source = prefix + "/" + name;
      const result = classify(entry);
      if (!result.startsWith("https://")) return {source,status:result};
      return {source,status:"review",url:result};
    });
  } catch {
    return fail("invalid-file");
  }
}

function inspect(root) {
  const base = resolve(root);
  if (!lstatSync(base).isDirectory()) throw Error("Choose a configuration directory");
  const rows = readManifest(join(base,"mcp_config.json"),"main");
  const plugins = join(base,"plugins");
  if (lstatSync(plugins,{throwIfNoEntry:false})?.isDirectory()) {
    for (const dir of readdirSync(plugins,{withFileTypes:true})) {
      if (!dir.isDirectory() || !id.test(dir.name)) continue;
      rows.push(...readManifest(join(plugins,dir.name,"mcp_config.json"),"plugin/"+dir.name));
    }
  }
  return rows.sort((a,b) => a.source.localeCompare(b.source,"en"));
}

// An inventory contains labels and eligibility only. The operator must
// independently supply the exact endpoint for the one selected entry.
export function inventory(root) {
  return inspect(root).map(({source,status}) => ({source,status}));
}

export function render(root, source, expected, alias, selection) {
  if (typeof alias !== "string" || !id.test(alias)) throw Error("Choose a simple server name");
  const matches = inspect(root).filter(row => row.source === source);
  if (matches.length !== 1 || matches[0].status !== "review" || matches[0].url !== expected) {
    throw Error("No eligible entry matching that source and endpoint");
  }
  const tools = selection.split(",");
  if (tools.length > 128 || new Set(tools).size !== tools.length ||
      tools.some(s => s.length>128 || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(s))) {
    throw Error("Select explicit, distinct tool names");
  }
  return [
    "[mcp_servers." + alias + "]",
    "url = " + JSON.stringify(expected),
    "enabled_tools = " + JSON.stringify(tools),
    'default_tools_approval_mode = "prompt"',
    ""
  ].join("\n");
}
