// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Paperback only offers an update when the version is higher, so every change needs a new one.
// Usage: node scripts/check-versions.mjs <commit to compare with>
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: "pipe" });
const parseVersion = (config) => /version: "(\d+)\.(\d+)\.(\d+)"/.exec(config).slice(1).map(Number);

function isHigher(version, oldVersion) {
  const index = version.findIndex((part, i) => part !== oldVersion[i]);
  return index >= 0 && version[index] > oldVersion[index];
}

const base = process.argv[2];
try {
  git("cat-file", "-e", `${base}^{commit}`);
} catch {
  console.log("Nothing to compare with, like on the first push of a branch");
  process.exit();
}

for (const id of readdirSync("src")) {
  const configPath = `src/${id}/pbconfig.ts`;
  if (!existsSync(configPath)) continue;

  const isNew = !git("ls-tree", base, configPath);
  // The README isn't part of what Paperback downloads
  const paths = [`src/${id}`, `:(exclude)src/${id}/README.md`];
  const isChanged = git("diff", "--name-only", base, "--", ...paths) !== "";
  if (isNew || !isChanged) continue;

  const version = parseVersion(readFileSync(configPath, "utf8"));
  const oldVersion = parseVersion(git("show", `${base}:${configPath}`));
  if (!isHigher(version, oldVersion)) {
    console.error(`${id} changed, so raise its version above ${oldVersion.join(".")}`);
    process.exitCode = 1;
  }
}
