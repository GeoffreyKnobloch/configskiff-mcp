import { resolve } from "node:path";
import { inventory, render } from "./handoff.mjs";

const supported = ["2025-11-25","2025-06-18","2025-03-26","2024-11-05"];
const annotations = { readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false };
const tools = [
  {
    name:"list_entries",
    title:"List Local Antigravity MCP Config Entries",
    description:"List local MCP entry labels and format-eligibility status ('review', 'local-command', 'disabled', 'custom-settings', etc.) from mcp_config.json and plugins/*/mcp_config.json in the configured registry directory. Call this first before preview_toml to discover candidate source labels; never returns secrets or endpoint URLs and never modifies files. Returns a JSON array of { source, status } objects (up to 500 entries). Labels may be private.",
    inputSchema:{type:"object",properties:{},additionalProperties:false}, annotations:{...annotations, title:"List Local Antigravity MCP Config Entries"}
  },
  {
    name:"preview_toml",
    title:"Preview Codex config.toml Block Offline",
    description:"Preview one Codex config.toml [mcp_servers.<alias>] block offline after calling list_entries, independently verifying the exact public HTTPS endpoint, and selecting explicit tool names. Do NOT use this tool to edit ~/.codex/config.toml directly or discover unverified endpoints — it makes zero network requests, never writes files, enforces default_tools_approval_mode = 'prompt', and returns the rendered TOML text block for manual review. Never supply credentials or tokens.",
    inputSchema:{type:"object",properties:{
      source:{type:"string",description:"Qualified entry label returned by list_entries (for example 'main/monitor' or 'plugin/metrics/monitor')."},
      endpoint:{type:"string",description:"Operator-verified public lowercase HTTPS URL ending in /mcp or /mcp/ (no custom ports, IP addresses, or embedded credentials)."},
      alias:{type:"string",description:"Unused alphanumeric server alias for the [mcp_servers.<alias>] TOML header (1-63 characters: letters, digits, '_' or '-')."},
      tools:{type:"array",description:"Explicit list of 1-128 distinct tool names to allow in enabled_tools (no wildcards or commas).",items:{type:"string",description:"Explicit tool name (alphanumeric, '_', '.', or '-', no commas or wildcards)."},minItems:1,maxItems:128,uniqueItems:true}
    },required:["source","endpoint","alias","tools"],additionalProperties:false}, annotations:{...annotations, title:"Preview Codex config.toml Block Offline"}
  }
];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const message = (text,isError=false) => ({content:[{type:"text",text}],isError});

function run(root,params) {
  const args=params?.arguments===undefined?{}:params.arguments;
  if (!object(args)) return message("Expected named arguments.",true);
  try {
    if (params.name==="list_entries" && !Object.keys(args).length) {
      const rows=inventory(root);
      if (rows.length>500) return message("Select a smaller configuration directory.",true);
      return message(JSON.stringify(rows));
    }
    const {source,endpoint,alias,tools:selection}=args;
    if (params.name==="preview_toml" && Object.keys(args).length===4 &&
        [source,endpoint,alias].every(x=>typeof x==="string") &&
        Array.isArray(selection) && selection.length>0 && selection.length<=128 &&
        selection.every(s=>typeof s==="string" && !s.includes(","))) {
      return message(render(root,source,endpoint,alias,selection.join(",")));
    }
  } catch {
    return message("Cannot read the selected configuration or verify the requested entry.",true);
  }
  return message("Check the entry, alias and explicit tool selection.",true);
}

export async function serve(directory, input=process.stdin, output=process.stdout) {
  const root=resolve(directory);
  let initialized=false;
  const error=(id,code,message)=>({jsonrpc:"2.0",id,error:{code,message}});
  function dispatch(line) {
    let req;
    try { req=JSON.parse(line); } catch { return error(null,-32700,"Invalid JSON"); }
    if (!object(req) || req.jsonrpc!=="2.0" || typeof req.method!=="string") return error(null,-32600,"Invalid request");
    if (!Object.hasOwn(req,"id")) return;
    const {id,method,params}=req;
    if(typeof id!=="string" && !Number.isSafeInteger(id)) return error(null,-32600,"Invalid request id");
    const ok=result=>({jsonrpc:"2.0",id,result});
    if (method==="ping") return ok({});
    if (method==="initialize") {
      if (typeof params?.protocolVersion!=="string") return error(id,-32602,"Missing protocol version");
      initialized=true;
      return ok({
        protocolVersion:supported.includes(params.protocolVersion)?params.protocolVersion:supported[0],
        capabilities:{tools:{}},serverInfo:{name:"configskiff-mcp",title:"ConfigSkiff MCP by NEANT TV",version:"1.0.2"}
      });
    }
    if (!initialized) return error(id,-32002,"Initialize first");
    if (method==="tools/list") return ok({tools});
    if (method==="tools/call") {
      if (!tools.some(t=>t.name===params?.name)) return error(id,-32602,"Unknown tool");
      return ok(run(root,params));
    }
    return error(id,-32601,"Unknown method");
  }

  // Bound memory even if a client never sends a line terminator.
  input.setEncoding("utf8");
  let pending="", oversized=false;
  for await (const chunk of input) {
    const parts=chunk.split("\n");
    for (let i=0;i<parts.length;i++) {
      if (!oversized) {
        if (pending.length+parts[i].length>65536) oversized=true;
        else pending+=parts[i];
      }
      if (i===parts.length-1) break;
      const reply=oversized?error(null,-32600,"Request too large"):pending.trim()?dispatch(pending):null;
      pending=""; oversized=false;
      if (reply && !output.write(JSON.stringify(reply)+"\n")) {
        await new Promise(resolve=>output.once("drain",resolve));
      }
    }
  }
}
