#!/usr/bin/env node
import { inventory, render } from "../src/handoff.mjs";
import { serve } from "../src/stdio.mjs";
import { fileURLToPath } from "node:url";

const [mode, root, ...args] = process.argv.slice(2);
try {
  if (mode === "serve" && root && args.length === 0) {
    await serve(root);
  } else if (mode === "demo" && !root) {
    console.log(render(fileURLToPath(new URL("../example/",import.meta.url)),
      "plugin/metrics/monitor", "https://monitor.example/mcp", "telemetry", "list_metrics,read_summary").trimEnd());
  } else if (mode === "list" && root && args.length === 0) {
    console.log(JSON.stringify(inventory(root), null, 2));
  } else if (mode === "export" && root && args.length === 4) {
    process.stdout.write(render(root, ...args));
  } else {
    const help = !mode || mode === "--help" || mode === "-h";
    const log = help ? console.log : console.error;
    log("ConfigSkiff MCP by NEANT TV\n\n  configskiff demo\n  configskiff list ROOT\n  configskiff export ROOT SOURCE EXPECTED_URL ALIAS TOOL[,TOOL...]\n  configskiff serve ROOT");
    if (!help) process.exitCode = 2;
  }
} catch (error) {
  console.error(error.code ? "Could not read the configuration directory" : "Cannot export. Check the source, endpoint, alias and selected tools.");
  process.exitCode = 1;
}
