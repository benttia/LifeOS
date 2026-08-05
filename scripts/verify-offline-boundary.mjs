import { readFile, readdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const desktopPackage = JSON.parse(await readFile(join(root, "apps/desktop/package.json"), "utf8"));
const tauriConfig = JSON.parse(await readFile(join(root, "apps/desktop/src-tauri/tauri.conf.json"), "utf8"));
const cargoManifest = await readFile(join(root, "apps/desktop/src-tauri/Cargo.toml"), "utf8");
const forbiddenRuntimePackages = ["@tauri-apps/plugin-http", "axios", "ky", "node-fetch"];
const forbiddenRustClients = ["reqwest", "ureq", "surf"];
const forbiddenSourcePatterns = [
  [/\bfetch\s*\(/, "fetch"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bWebSocket\b/, "WebSocket"],
  [/\bsendBeacon\s*\(/, "sendBeacon"],
];

for (const dependency of forbiddenRuntimePackages) {
  if (dependency in (desktopPackage.dependencies ?? {})) {
    throw new Error(`Offline boundary violation: runtime dependency ${dependency}`);
  }
}
for (const dependency of forbiddenRustClients) {
  const declaration = new RegExp(`^${dependency.replaceAll("-", "\\-")}\\s*=`, "m");
  if (declaration.test(cargoManifest)) {
    throw new Error(`Offline boundary violation: Rust HTTP client ${dependency}`);
  }
}

const csp = tauriConfig.app?.security?.csp;
if (typeof csp !== "string") throw new Error("Offline boundary violation: CSP is missing");
const connectDirective = csp.split(";").map((item) => item.trim()).find((item) => item.startsWith("connect-src "));
if (connectDirective !== "connect-src ipc: http://ipc.localhost") {
  throw new Error(`Offline boundary violation: unexpected connect-src: ${connectDirective ?? "missing"}`);
}

async function productionSources(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await productionSources(path));
    else if ([".ts", ".tsx"].includes(extname(entry.name)) && !entry.name.endsWith(".test.ts") && !entry.name.endsWith(".test.tsx")) files.push(path);
  }
  return files;
}

for (const path of await productionSources(join(root, "apps/desktop/src"))) {
  const source = await readFile(path, "utf8");
  for (const [pattern, label] of forbiddenSourcePatterns) {
    if (pattern.test(source)) throw new Error(`Offline boundary violation: ${label} in ${path.slice(root.length + 1)}`);
  }
}

console.log("Offline boundary verified: no direct network client and CSP allows only local Tauri IPC");
