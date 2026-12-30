// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BasicRateLimiter,
  PaperbackInterceptor,
  type Request,
  type Response,
} from "@paperback/types";

import { CATALOG_LIFETIME, CATALOG_URL, DOMAIN, type Book } from "./models";
import { parseCatalog } from "./parsers";

export const mainRateLimiter = new BasicRateLimiter("rateLimiter", {
  numberOfRequests: 4,
  bufferInterval: 1,
  ignoreImages: true,
});

class MainInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    return {
      ...request,
      headers: {
        ...request.headers,
        referer: `${DOMAIN}/`,
        "user-agent": await Application.getDefaultUserAgent(),
      },
    };
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    if (!request.url.endsWith(".svg") || response.status !== 200) return data;

    // One at a time, because every conversion opens a web page
    const conversion = lastConversion.then(async () => convertCover(data));
    lastConversion = conversion.catch(() => undefined);
    return conversion;
  }
}

let lastConversion: Promise<unknown> = Promise.resolve();

export const mainInterceptor = new MainInterceptor("main");

export function createConversionScript(svg: string): string {
  // Without a size of its own, an SVG can be drawn as an empty image
  return `
    const root = new DOMParser().parseFromString(${JSON.stringify(svg)}, "image/svg+xml").documentElement;
    root.setAttribute("width", "600");
    root.setAttribute("height", "600");
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(new XMLSerializer().serializeToString(root));
    return image.decode().then(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 600;
      const context = canvas.getContext("2d");
      context.fillStyle = "white";
      context.fillRect(0, 0, 600, 600);
      context.drawImage(image, 0, 0, 600, 600);
      return canvas.toDataURL("image/jpeg", 0.9);
    });`;
}

// All covers are SVG files, which the app can't show. Only a web page can convert them.
async function convertCover(data: ArrayBuffer): Promise<ArrayBuffer> {
  const { result } = await Application.executeInWebView({
    source: { html: "<html></html>", baseUrl: DOMAIN, loadCSS: false, loadImages: true },
    inject: createConversionScript(Application.arrayBufferToUTF8String(data)),
    storage: { cookies: [] },
  });

  const image = String(result).split("data:image/jpeg;base64,")[1];
  if (!image) throw new Error("The cover could not be converted");

  const decoded = Application.base64Decode(image);
  return typeof decoded === "string"
    ? Uint8Array.from(decoded, (character) => character.charCodeAt(0)).buffer
    : decoded;
}

export async function makeRequest(request: Request): Promise<string> {
  const [response, buffer] = await Application.scheduleRequest(request);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Request to ${request.url} failed with status ${response.status}`);
  }

  return Application.arrayBufferToUTF8String(buffer);
}

let catalog: { books: Promise<Book[]>; expiryTime: number } | undefined;

export async function getCatalog(): Promise<Book[]> {
  if (catalog && catalog.expiryTime > Date.now()) return catalog.books;

  const books = makeRequest({ url: CATALOG_URL, method: "GET" }).then(parseCatalog);
  const newCatalog = { books, expiryTime: Date.now() + CATALOG_LIFETIME };
  catalog = newCatalog;
  try {
    return await books;
  } catch (error) {
    if (catalog === newCatalog) catalog = undefined;
    throw error;
  }
}
