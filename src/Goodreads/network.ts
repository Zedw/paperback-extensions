// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BasicRateLimiter,
  CloudflareError,
  CookieStorageInterceptor,
  PaperbackInterceptor,
  type Cookie,
  type Request,
  type Response,
} from "@paperback/types";

import { API_URL, DOMAIN, type AccountToken } from "./models";
import { parseAccountToken } from "./parsers";

export const mainRateLimiter = new BasicRateLimiter("rateLimiter", {
  numberOfRequests: 3,
  bufferInterval: 1,
  ignoreImages: true,
});

class MainInterceptor extends PaperbackInterceptor {
  override async interceptRequest(request: Request): Promise<Request> {
    return {
      ...request,
      // The website ties a passed bot check to the user agent, so it has to match the app's browser
      headers: { ...request.headers, "user-agent": await Application.getDefaultUserAgent() },
      // Phones get a mobile version with different pages, unless they choose the desktop version
      cookies: request.url.startsWith(DOMAIN)
        ? { ...request.cookies, "mobvious.device_type": "desktop" }
        : request.cookies,
    };
  }

  override async interceptResponse(
    _request: Request,
    _response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    return data;
  }
}

export const mainInterceptor = new MainInterceptor("main");

const SESSION_KEY = "session";
// The website sets this short-lived cookie by itself, and refuses requests with an outdated one
const TOKEN_COOKIE = "jwt_token";
// Proves that the bot check was passed
const BOT_CHECK_COOKIE = "aws-waf-token";

// The storage of Paperback's own interceptor isn't secure and drops cookies without an expiry date,
// which would sign the user out when the app restarts
class SessionInterceptor extends CookieStorageInterceptor {
  constructor() {
    super({ storage: "memory" });

    const cookies = JSON.parse(
      (Application.getSecureState(SESSION_KEY) as string) || "[]",
    ) as (Omit<Cookie, "expires"> & { expires?: string })[];
    this.cookies = cookies.map((cookie) => ({
      ...cookie,
      expires: cookie.expires ? new Date(cookie.expires) : undefined,
    }));
  }

  override async interceptResponse(
    request: Request,
    response: Response,
    data: ArrayBuffer,
  ): Promise<ArrayBuffer> {
    await super.interceptResponse(request, response, data);
    if (response.cookies.length > 0) this.save();
    return data;
  }

  addCookies(cookies: Cookie[]): void {
    this.cookies = [
      ...this.cookies,
      ...cookies.filter(({ domain }) => /(^|\.)goodreads\.com$/i.test(domain)),
    ];
    this.save();
  }

  // The page of a bot check can be signed out, and its other cookies would replace the session
  addBotCheckCookies(cookies: Cookie[]): void {
    this.addCookies(cookies.filter(({ name }) => name === BOT_CHECK_COOKIE));
  }

  clear(): void {
    this.cookies = [];
    this.save();
  }

  private save(): void {
    this.cookies = this.cookies.filter(({ name }) => name !== TOKEN_COOKIE);
    Application.setSecureState(JSON.stringify(this.cookies), SESSION_KEY);
  }
}

export const sessionInterceptor = new SessionInterceptor();

const RETRY_SECONDS = 10;

export async function makeRequest(request: Request): Promise<string> {
  // Goodreads sometimes never answers a request, but usually does when asked again
  const firstTry = Application.scheduleRequest(request);
  const isLate = Application.sleep(RETRY_SECONDS).then(() => undefined);
  const [response, buffer] =
    (await Promise.race(request.method === "GET" ? [firstTry, isLate] : [firstTry])) ??
    (await Promise.race([firstTry, Application.scheduleRequest(request)]));

  if (response.status === 202 || response.headers["x-amzn-waf-action"]) {
    if (!request.url.startsWith(DOMAIN)) {
      throw new Error("The Goodreads API refused the request, please try again later");
    }
    // The app handles every bot check like one of Cloudflare, by opening the page for the user
    throw new CloudflareError(
      {
        url: request.url,
        method: "GET",
        headers: { "user-agent": await Application.getDefaultUserAgent() },
        // Without the session, the website covers the page with a request to sign in
        cookies: Object.fromEntries(
          sessionInterceptor.cookiesForUrl(request.url).map(({ name, value }) => [name, value]),
        ),
      },
      "Goodreads has to check that you are not a bot. Open the page and close it once it has loaded, you don't have to sign in there.",
    );
  }
  if (response.status === 401 || /\/(?:user\/sign_in|ap\/signin)/.test(response.url)) {
    throw new Error("Not signed in to Goodreads, please sign in through the extension settings");
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Request to ${request.url} failed with status ${response.status}`);
  }

  return Application.arrayBufferToUTF8String(buffer);
}

let token: (AccountToken & { expiresAt: number }) | undefined;

// The website gives out short-lived tokens for its API in exchange for the cookies of the session
export async function getAccountToken(): Promise<AccountToken> {
  if (!token || token.expiresAt < Date.now()) {
    const body = await makeRequest({ url: `${DOMAIN}/authenticate`, method: "GET" });
    const newToken = parseAccountToken(body);
    // Replaced a minute early, so that it can't expire while a request waits for the rate limiter
    token = { ...newToken, expiresAt: Date.now() + (newToken.lifetimeSeconds - 60) * 1000 };
  }
  return token;
}

export function endSession(): void {
  token = undefined;
  sessionInterceptor.clear();
}

export async function createApiRequest(query: string, variables: object = {}): Promise<Request> {
  const { value } = await getAccountToken();

  return {
    url: API_URL,
    method: "POST",
    headers: { authorization: value, "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  };
}
