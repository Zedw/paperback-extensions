// SPDX-FileCopyrightText: 2026 zedw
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
  ".png": "image/png",
};

createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost").pathname.replace(/\/$/, "/index.html");
  const [, channel, file] = /^\/0\.9\/(stable|testing)(\/.+)$/.exec(url) ?? [];
  const root = path.resolve(channel ? "bundles" : "site");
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
