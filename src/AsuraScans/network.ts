// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BasicRateLimiter,
  CloudflareError,
  CookieStorageInterceptor,
  PaperbackInterceptor,
  type Request,
  type Response,
} from "@paperback/types";

import { API, CLOUDFLARE_COOKIE, DOMAIN, RESPONSE_LIFETIME, type ApiSession } from "./models";

export const mainRateLimiter = new BasicRateLimiter("rateLimiter", {
  numberOfRequests: 6,
  bufferInterval: 1,
  ignoreImages: true,
});

class CloudflareCookieInterceptor extends CookieStorageInterceptor {
  // The cookies are saved without encryption, so those of the account must not be among them
  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    const cookies = response.cookies.filter(({ name }) => CLOUDFLARE_COOKIE.test(name));

    return super.interceptResponse(request, { ...response, cookies }, data);
  }
}

export const cookieStorageInterceptor = new CloudflareCookieInterceptor({
  storage: "stateManager",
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
    _response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    const [url, tiles] = request.url.split("#tiles=");
    if (tiles) scrambledImages.set(url!, tiles.split(",").map(Number));
    // The app can leave out the part after the # when it loads an image again
    const layout = scrambledImages.get(url!);

    return layout ? unscrambleImage(data, layout) : data;
  }
}

const scrambledImages = new Map<string, number[]>();

// Only a web page can edit images. The numbers are the columns, the rows, and where each tile goes.
async function unscrambleImage(
  data: ArrayBuffer,
  [columns, rows, ...tiles]: number[],
): Promise<ArrayBuffer> {
  const encoded = Application.base64Encode(data);
  const image =
    typeof encoded === "string" ? encoded : Application.arrayBufferToUTF8String(encoded);

  const { result } = await Application.executeInWebView({
    source: { html: "<html></html>", baseUrl: DOMAIN, loadCSS: false, loadImages: true },
    inject: `
      const image = new Image();
      image.src = "data:image/webp;base64,${image}";
      return image.decode().then(() => {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);

        const columns = ${columns};
        const width = Math.floor(canvas.width / columns);
        const height = Math.floor(canvas.height / ${rows});
        ${JSON.stringify(tiles)}.forEach((target, source) => {
          context.drawImage(
            image,
            (source % columns) * width, Math.floor(source / columns) * height, width, height,
            (target % columns) * width, Math.floor(target / columns) * height, width, height,
          );
        });
        return canvas.toDataURL("image/jpeg", 0.95);
      });`,
    storage: { cookies: [] },
  });

  const unscrambled = String(result).split("data:image/jpeg;base64,")[1];
  if (!unscrambled) throw new Error("The page could not be unscrambled");

  const decoded = Application.base64Decode(unscrambled);
  return typeof decoded === "string"
    ? Uint8Array.from(decoded, (character) => character.charCodeAt(0)).buffer
    : decoded;
}

export const mainInterceptor = new MainInterceptor("main");

const recentResponses = new Map<string, { body: Promise<string>; expiryTime: number }>();

export async function makeRequest(request: Request): Promise<string> {
  // Responses to requests of an account are private and change with every update
  if (request.method !== "GET" || request.headers?.authorization) return sendRequest(request);

  for (const [url, { expiryTime }] of recentResponses) {
    if (expiryTime <= Date.now()) recentResponses.delete(url);
  }

  // The app asks for the same data several times in a row, like the details and the chapters of
  // a novel, which are a single response of up to 600 KB
  const recentResponse = recentResponses.get(request.url);
  if (recentResponse) return recentResponse.body;

  const body = sendRequest(request);
  recentResponses.set(request.url, { body, expiryTime: Date.now() + RESPONSE_LIFETIME });
  try {
    return await body;
  } catch (error) {
    recentResponses.delete(request.url);
    throw error;
  }
}

async function sendRequest(request: Request): Promise<string> {
  const [response, buffer] = await Application.scheduleRequest(request);

  if (response.headers["cf-mitigated"] === "challenge") {
    // Only some requests are challenged, so the user has to be sent to the one that was blocked.
    // The home page might not show a challenge to solve.
    throw new CloudflareError({
      url: request.url,
      method: "GET",
      headers: { "user-agent": await Application.getDefaultUserAgent() },
    });
  }
  if (response.status === 401) {
    if (request.url === `${API}/auth/refresh`) {
      setSession(undefined);
      throw new Error("Asura Scans ended the session. Sign in again in the extension's settings");
    }
    // The token was refused before its expiry date, so the next request has to renew it
    const session = getSession();
    if (session) setSession({ ...session, expires_at: new Date(0).toISOString() });
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Request to ${request.url} failed with status ${response.status}`);
  }

  return Application.arrayBufferToUTF8String(buffer);
}

export function getSession(): ApiSession | undefined {
  const session = Application.getSecureState("session") as string | undefined;

  return session ? (JSON.parse(session) as ApiSession) : undefined;
}

function setSession(session: ApiSession | undefined): void {
  Application.setSecureState(session && JSON.stringify(session), "session");
}

// Also used to sign in, because the website only hands over a refresh token
export async function refreshSession(refreshToken: string): Promise<ApiSession> {
  const body = await makeRequest({
    url: `${API}/auth/refresh`,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });

  const { access_token, refresh_token, expires_at } = (JSON.parse(body) as { data: ApiSession })
    .data;
  if (!access_token || !refresh_token) throw new Error("No session found in the response");

  const session = { access_token, refresh_token, expires_at };
  setSession(session);

  return session;
}

export async function signOut(): Promise<void> {
  // A refresh that is still running would save a new session after this one is gone
  await sessionRefresh?.catch(() => undefined);

  const session = getSession();
  setSession(undefined);
  if (!session) return;

  await makeRequest({
    url: `${API}/auth/logout`,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
}

let sessionRefresh: Promise<ApiSession> | undefined;

export async function getAccessToken(): Promise<string> {
  const session = getSession();
  if (!session) {
    throw new Error("Not signed in to Asura Scans. Sign in in the extension's settings");
  }

  // The token lasts 15 minutes. It is renewed a minute early, so it can't expire on the way.
  if (new Date(session.expires_at).getTime() > Date.now() + 60_000) return session.access_token;

  // A refresh token only works once, so requests at the same time have to share the refresh
  sessionRefresh ??= refreshSession(session.refresh_token).finally(() => {
    sessionRefresh = undefined;
  });

  return (await sessionRefresh).access_token;
}
