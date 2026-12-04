// npm audit, failing on every advisory except the ones accepted below.
import { execSync } from "node:child_process";

const accepted = new Map([
  // zod, pulled in by @discord/embedded-app-sdk (Activity page only). No fix available; remove once there is one.
  ["GHSA-mrhx-c7xc-m3w5", "zod memory use on oversized collections"],
]);

let output;
try {
  output = execSync("npm audit --omit=dev --json", { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
} catch (error) {
  output = error.stdout; // npm exits non-zero when it finds anything
}
const report = JSON.parse(output);
if (!report.vulnerabilities) throw new Error(`npm audit did not return a report: ${output.slice(0, 500)}`);

const found = new Map();
for (const vulnerability of Object.values(report.vulnerabilities)) {
  // Text entries only point at another package in the list; objects are the advisories themselves.
  for (const via of vulnerability.via) {
    if (typeof via === "object") found.set(via.url.split("/").pop(), `${via.severity} ${via.name}: ${via.title}`);
  }
}
const unexpected = [...found].filter(([id]) => !accepted.has(id));
for (const [id] of found) if (accepted.has(id)) console.log(`Accepted ${id}: ${accepted.get(id)}`);
for (const [id, text] of unexpected) console.error(`${id} ${text}`);
if (unexpected.length) process.exit(1);
console.log("No other advisories");
