import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const cli=fileURLToPath(new URL("../bin/handoff.mjs",import.meta.url));
const root=fileURLToPath(new URL("../example/",import.meta.url));
const pkg=JSON.parse(readFileSync(new URL("../package.json",import.meta.url)));
const request=(id,method,params)=>JSON.stringify({jsonrpc:"2.0",id,method,params});
const init=request(0,"initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"fixture",version:"1"}});
const call=(id,name,args)=>request(id,"tools/call",{name,arguments:args});
const args={source:"plugin/metrics/monitor",endpoint:"https://monitor.example/mcp",alias:"telemetry",tools:["list_metrics","read_summary"]};
function session(...lines) {
  const result=spawnSync(process.execPath,[cli,"serve",root],{encoding:"utf8",input:lines.join("\r\n")+"\n",timeout:5000});
  assert.equal(result.status,0);
  assert.equal(result.stderr,"");
  return result.stdout.trim().split("\n").map(line=>JSON.parse(line));
}
test("a real stdio client can list entries and produce the same preview as the CLI",()=>{
  const [hello,list,rows,toml,pong]=session(init,request(undefined,"notifications/initialized"),
    request(1,"tools/list"),call(2,"list_entries",{}),call(3,"preview_toml",args),request(4,"ping"));
  assert.equal(hello.result.serverInfo.version,pkg.version);
  assert.equal(hello.result.protocolVersion,"2025-11-25");
  assert.deepEqual(list.result.tools.map(tool=>tool.name),["list_entries","preview_toml"]);
  assert.ok(list.result.tools.every(tool=>tool.annotations.readOnlyHint && !tool.annotations.openWorldHint));
  assert.deepEqual(JSON.parse(rows.result.content[0].text),[{source:args.source,status:"review"}]);
  const demo=spawnSync(process.execPath,[cli,"demo"],{encoding:"utf8"});
  assert.equal(toml.result.content[0].text.trim(),demo.stdout.trim());
  assert.deepEqual(pong.result,{});
});
test("no path overrides, tool injection or echoing private input",()=>{
  const bad="fake_private_input";
  const responses=session(init,call(1,"list_entries",{root:bad}),call(2,"preview_toml",{...args,tools:["read,"+bad]}),
    call(3,"preview_toml",{...args,endpoint:args.endpoint+"?"+["tok","en="].join("")+bad}),call(4,"preview_toml",{...args,alias:null}),
    call(5,"preview_toml",{...args,extra:bad}),call(6,"remove_entry",{}));
  assert.equal(JSON.stringify(responses).includes(bad),false);
  for (const r of responses.slice(1,6)) assert.equal(r.result.isError,true);
  assert.equal(responses[6].error.code,-32602);
});
test("the server recovers from malformed and oversized requests",()=>{
  const replies=session("not JSON","x".repeat(90000),request(2,"tools/list"),init,request(3,"ping"));
  assert.deepEqual(replies.slice(0,3).map(r=>r.error.code),[-32700,-32600,-32002]);
  assert.equal(replies[4].id,3);
});
