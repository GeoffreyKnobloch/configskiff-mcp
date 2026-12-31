import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { render } from "../src/handoff.mjs";

const relative = name => new URL("../" + name, import.meta.url);
const json = name => JSON.parse(readFileSync(relative(name), "utf8"));

test("the browser preview matches CLI output for each available selection", () => {
  const script = readFileSync(relative("docs/app.js"), "utf8");
  const sample = runInNewContext(script + "\nsampleToml", {});
  const root = fileURLToPath(relative("example/"));
  assert.equal(sample([]), "");
  for (const tools of [["list_metrics"], ["read_summary"], ["list_metrics", "read_summary"]]) {
    const expected = render(root, "plugin/metrics/monitor", "https://monitor.example/mcp", "telemetry", tools.join(","));
    assert.equal(sample(tools), expected);
  }
});

test("bundle opens the registry selected by the operator at startup", async () => {
  const manifest = json("manifest.json");
  const pkg = json("package.json");
  const catalog = json("server.json");
  const npmPkg = catalog.packages.find(p => p.registryType === "npm");
  assert.equal(manifest.version, pkg.version);
  assert.equal(npmPkg?.identifier, pkg.name);
  assert.equal(npmPkg?.version, pkg.version);
  assert.match(catalog.version, /^\d+\.\d+\.\d+/);
  assert.equal(catalog.name, pkg.mcpName);
  assert.equal(manifest.user_config.root.required, true);
  const { command, args } = manifest.server.mcp_config;
  assert.equal(command, "node");
  const { spawnSync } = await import("node:child_process");
  const dir = fileURLToPath(relative(""));
  const root = fileURLToPath(relative("example/"));
  const launch = args.map(a => a.replace("${__dirname}", dir).replace("${user_config.root}", root));
  const input = [
    {method:"initialize",params:{protocolVersion:"2025-11-25"}},
    {method:"tools/list"},
    {method:"tools/call",params:{name:"list_entries",arguments:{}}}
  ].map((req,id) => JSON.stringify({jsonrpc:"2.0",id,...req})).join("\n") + "\n";
  const result = spawnSync(process.execPath,launch,{input,encoding:"utf8",timeout:5000});
  assert.equal(result.status, 0);
  const [,list,rows] = result.stdout.trim().split("\n").map(line => JSON.parse(line).result);
  assert.deepEqual(list.tools.map(t => t.name), manifest.tools.map(t => t.name));
  assert.deepEqual(JSON.parse(rows.content[0].text), [{source:"plugin/metrics/monitor",status:"review"}]);
});

test("Dockerfile exposes a lean Node 22 stdio entrypoint with example registry default", () => {
  const dockerfile = readFileSync(relative("Dockerfile"), "utf8");
  assert.match(dockerfile, /^FROM node:22-alpine$/m);
  assert.match(dockerfile, /COPY bin \.\/bin/);
  assert.match(dockerfile, /COPY src \.\/src/);
  assert.match(dockerfile, /COPY example \.\/example/);
  assert.match(dockerfile, /ENTRYPOINT \["node", "\/app\/bin\/handoff\.mjs"\]/);
  assert.match(dockerfile, /CMD \["serve", "\/app\/example"\]/);
});
