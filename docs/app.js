"use strict";

function sampleToml(selection) {
  if (!selection.length) return "";
  return [
    "[mcp_servers.telemetry]",
    'url = "https://monitor.example/mcp"',
    "enabled_tools = " + JSON.stringify(selection),
    'default_tools_approval_mode = "prompt"',
    ""
  ].join("\n");
}

function startDemo() {
  const byId = id => document.getElementById(id);
  const controls = [...document.querySelectorAll("fieldset input")];
  const preview = byId("preview");
  const status = byId("status");
  let timer;
  function refresh() {
    const sample = sampleToml(controls.filter(item => item.checked).map(item => item.value));
    byId("copy").disabled = !sample;
    preview.textContent = sample || "Select at least one tool to preview your TOML.";
  }
  async function copy(text, message) {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = message;
    } catch {
      status.textContent = "Copy unavailable. Select the text or copy the page address manually.";
    }
    timer = setTimeout(() => { status.textContent = ""; }, 3500);
  }
  controls.forEach(item => item.addEventListener("change", refresh));
  byId("copy").onclick = () => copy(preview.textContent, "Sample TOML copied");
  byId("copy-cli").onclick = () => copy(byId("command").textContent, "Command copied");
  byId("share").onclick = () => copy("https://geoffreyknobloch.github.io/configskiff-mcp/?utm_source=share&utm_medium=link#demo", "Demo link copied");
  refresh();
}

if (typeof document !== "undefined") startDemo();
