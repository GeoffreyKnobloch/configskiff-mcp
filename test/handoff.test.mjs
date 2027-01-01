import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { inventory, render } from "../src/handoff.mjs";

const url = "https://monitor.example/mcp";
const cli = fileURLToPath(new URL("../bin/handoff.mjs",import.meta.url));
function fixture(t, servers) {
  const root = mkdtempSync(join(tmpdir(),"handoff-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,"mcp_config.json"),JSON.stringify({mcpServers:servers}));
  return root;
}
const invoke = (...args) => spawnSync(process.execPath,[cli,...args],{encoding:"utf8"});

test("qualified entries preserve aliases and never migrate a login", t => {
  const root = fixture(t,{telemetry:{url}});
  const plugin = join(root,"plugins","monitor");
  mkdirSync(plugin,{recursive:true});
  const file=join(plugin,"mcp_config.json");
  const input=JSON.stringify({mcpServers:{telemetry:{serverUrl:url+"?utm_source=installed"}}});
  writeFileSync(file,input);
  assert.deepEqual(inventory(root),[
    {source:"main/telemetry",status:"review"},
    {source:"plugin/monitor/telemetry",status:"review"}
  ]);
  const result=invoke("export",root,"plugin/monitor/telemetry",url,"perf","get_issues,query.time");
  assert.equal(result.status,0);
  assert.equal(result.stdout,[
    "[mcp_servers.perf]",'url = "'+url+'"','enabled_tools = ["get_issues","query.time"]',
    'default_tools_approval_mode = "prompt"',""
  ].join("\n"));
  assert.equal(readFileSync(file,"utf8"),input);
});

test("only explicit endpoint matches and tool selections produce output", t => {
  const root=fixture(t,{perf:{httpUrl:url}});
  for(const [expected,alias,tools] of [
    [url,"a",""],[url,"a","x,x"],[url,"a","*"],[url,"a","x, y"],[url,"a.b","x"],
    [url,"a","x\n[models]"],[url,"a]","x"],["https://other.example/mcp","a","x"]
  ]) assert.throws(()=>render(root,"main/perf",expected,alias,tools));
  assert.equal(invoke("export",root,"main/perf",url,"a").status,2);
  assert.equal(invoke("export",root,"main/perf",url,"a","*").stdout,"");
});

test("unsafe entries never expose values, launch commands, or weaken restrictions", t => {
  const marker=["FAKE","PRIVATE","VALUE"].join("_");
  const tokParam="?"+["tok","en="].join("");
  const keyParam="&utm_source=a&"+["ke","y="].join("");
  const entries = {
    local:{command:"cannot-run",args:[marker]}, bearer:{url,headers:{Authorization:marker}},
    env:{url,env:{KEY:marker}},off:{url,disabled:true},explicit:{url,enabled:false},
    mixed:{url,serverUrl:url},blocked:{url,disabledTools:["x"]},vars:{url,variables:{apiKey:marker}},
    invalid:null,["broken\nname"]:{url}
  };
  const endpoints = [
    url+tokParam+marker,url+tokParam+marker+"&utm_source=a",url+"#"+marker,
    url+keyParam+marker,url+"/"+marker,url+"/../mcp",
    "http://monitor.example/mcp","https://127.0.0.1/mcp","https://localhost/mcp",
    "https://id:"+marker+"@monitor.example/mcp","https://host.example:444/mcp",
    "https://a.example/mcp%3f"+marker,"https://a.example/mcp\n[x]"
  ];
  endpoints.forEach((value,i)=>entries["test"+i]={url:value});
  const root=fixture(t,entries);
  const rows=inventory(root);
  assert.equal(rows.length,Object.keys(entries).length);
  assert.ok(rows.every(row=>row.status!=="review"));
  for (const {source} of rows) assert.throws(()=>render(root,source,url,"perf","read"));
  const out=invoke("list",root);
  assert.equal(out.status,0);
  assert.equal((out.stdout+out.stderr).includes(marker),false);
  assert.equal(out.stdout.includes("monitor.example"),false);
});

test("malformed and oversized manifests fail closed without quoting file contents", t => {
  const root=fixture(t,{});
  const file=join(root,"mcp_config.json");
  writeFileSync(file,'{"'+['sec','ret'].join('')+'":"never_echo",');
  assert.equal(inventory(root)[0].status,"invalid-file");
  assert.equal(invoke("list",root).stdout.includes("never_echo"),false);
  writeFileSync(file,"x".repeat(1048577));
  assert.equal(inventory(root)[0].status,"unsafe-file");
});

test("a plugin directory link cannot pull entries from another directory", t => {
  const root=fixture(t,{});
  const other=fixture(t,{outside:{url}});
  mkdirSync(join(root,"plugins"));
  symlinkSync(other,join(root,"plugins","linked"),process.platform==="win32"?"junction":"dir");
  assert.deepEqual(inventory(root),[]);
});
