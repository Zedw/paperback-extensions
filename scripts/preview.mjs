// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Shows the front page with the built extensions, at the same paths as on GitHub Pages
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const PORT = Number(process.env.PORT ?? 8081);
const TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost").pathname.replace(/\/$/, "/index.html");
  const [, channel, file] = /^\/0\.9\/(stable|testing)(\/.+)$/.exec(url) ?? [];
  // Publishing adds the READMEs to the built extensions
  const folder = file?.endsWith("/README.md") ? "src" : "bundles";
  const root = path.resolve(channel ? folder : "site");
  const filePath = path.join(root, file ?? url);

  try {
    if (!filePath.startsWith(root + path.sep)) throw new Error("Outside of the folder");
    const content = await readFile(filePath);
    response.setHeader("content-type", TYPES[path.extname(filePath)] ?? "text/plain");
    response.end(content);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Preview: http://localhost:${PORT}/`));
