// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Writes the licenses of the packages that are part of the built extensions, as most of them
// require. It runs by itself after bundling.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { build } from "rolldown";

const PACKAGE_REGEX = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/;
const LINE = `\n\n${"=".repeat(80)}\n\n`;

// The badges are only in the config, which becomes a part of the published list
const inputs = readdirSync("src")
  .flatMap((id) => [`src/${id}/main.ts`, `src/${id}/pbconfig.ts`])
  .filter((file) => existsSync(file));

const folders = new Set();
for (const input of inputs) {
  const { output } = await build({ input, write: false, logLevel: "silent" });
  for (const { modules = {} } of output) {
    for (const [file, { renderedLength }] of Object.entries(modules)) {
      const [folder] = PACKAGE_REGEX.exec(file) ?? [];
      if (folder && renderedLength > 0) folders.add(folder);
    }
  }
}

function readLicense(folder) {
  // Packages that follow REUSE have a folder with their licenses
  const licenses = path.join(folder, "LICENSES");
  if (existsSync(licenses)) {
    return readdirSync(licenses).map((file) => readFileSync(path.join(licenses, file), "utf8"));
  }
  return readdirSync(folder)
    .filter((file) => /^(licen[cs]e|notice)/i.test(file))
    .map((file) => readFileSync(path.join(folder, file), "utf8"));
}

const packages = Array.from(folders, (folder) => {
  const info = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const author = info.author?.name ?? info.author;
  const url = (info.repository?.url ?? info.repository ?? "").replace(/^git(\+https)?:/, "https:");
  const title = [`${info.name} ${info.version}`, `License: ${info.license}`];
  if (author) title.push(`Author: ${author}`);
  if (url) title.push(url);

  return [title.join("\n"), ...readLicense(folder).map((text) => text.trim())].join("\n\n");
});

const { homepage, license } = JSON.parse(readFileSync("package.json", "utf8"));
const intro = `The extensions of ${homepage}
are licensed under ${license}, and their code is at
https://github.com/Zedw/paperback-extensions

They include code from these packages, which have their own licenses.`;

writeFileSync("bundles/licenses.txt", `${[intro, ...packages.sort()].join(LINE)}\n`);
console.log(`Licenses of ${packages.length} packages: bundles/licenses.txt`);
