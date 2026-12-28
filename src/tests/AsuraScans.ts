// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  CloudflareError,
  ContentRating,
  DiscoverSectionType,
  URL,
  type Chapter,
  type Cookie,
  type DiscoverSection,
  type Form,
  type MenuRowProps,
  type Request,
  type SourceManga,
  type TestLogger,
  type TrackedMangaChapterReadAction,
  type UpdateManager,
} from "@paperback/types";
import { expect } from "chai";

import { getHomeRows, HomeRowsForm } from "../AsuraScans/forms/homeRows.js";
import { SearchForm } from "../AsuraScans/forms/search.js";
import { getUnreadLimit, SettingsForm } from "../AsuraScans/forms/settings.js";
import { AsuraScans } from "../AsuraScans/main.js";
import {
  API,
  DAY,
  HOME_ROWS,
  LAYOUTS,
  NOVEL_ID_PREFIX,
  SORTING_OPTIONS,
} from "../AsuraScans/models.js";
import {
  cookieStorageInterceptor,
  getAccessToken,
  getSession,
  mainInterceptor,
  refreshSession,
} from "../AsuraScans/network.js";
import {
  parseChapterPages,
  parseChapters,
  parseMangaInfo,
  parseNovelChapterHtml,
  parseSeriesList,
} from "../AsuraScans/parsers.js";
import sourceInfo from "../AsuraScans/pbconfig.js";
import { IS_OFFLINE } from "./offline.js";
import { registerDefaultInitialisationTests, registerDefaultTests, TestSuite } from "./suite.js";

const HOUR = DAY / 24;

type FakeResponse = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  cookies?: Cookie[];
};

let fakeServerCount = 0;

// Answers the requests of a test without the website, and passes on the requests that were made
async function withFakeServer(
  answer: (request: Request) => FakeResponse,
  run: (requests: Request[]) => Promise<void>,
): Promise<void> {
  const requests: Request[] = [];
  const { scheduleRequest } = Application;
  const { now } = Date;
  // The extension keeps responses for a minute, which must not reach the next test
  const timeOffset = ++fakeServerCount * 2 * 60 * 1000;
  Date.now = () => now() + timeOffset;
  Application.scheduleRequest = async (request) => {
    requests.push(request);
    const { status = 200, body = {}, headers = {}, cookies = [] } = answer(request);
    const data = new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer;
    return [{ url: request.url, status, headers, cookies }, data];
  };
  try {
    await run(requests);
  } finally {
    Application.scheduleRequest = scheduleRequest;
    Date.now = now;
  }
}

function session(expiresIn: number, name = "1"): FakeResponse {
  return {
    body: {
      data: {
        access_token: `access-${name}`,
        refresh_token: `refresh-${name}`,
        expires_at: new Date(Date.now() + expiresIn).toISOString(),
      },
    },
  };
}

function manga(mangaId: string, status = "Ongoing", unreadChapterCount = 0): SourceManga {
  return {
    mangaId,
    unreadChapterCount,
    mangaInfo: { primaryTitle: mangaId, status },
  } as SourceManga;
}

function readAction(id: string, mangaId: string, chapterNum: number) {
  return { id, chapterNum, sourceManga: manga(mangaId) } as TrackedMangaChapterReadAction;
}

async function runUpdates(titles: SourceManga[]): Promise<string[]> {
  const skippedIds: string[] = [];
  await AsuraScans.processTitlesForUpdates({
    getQueuedItems: () => titles,
    setUpdatePriority: async (mangaId, priority) => {
      if (priority === "skip") skippedIds.push(mangaId);
    },
  } as UpdateManager);

  return skippedIds;
}

// Calls the handler of a form row, like the app does when the row is used
async function use(form: Form, handler: string, ...values: unknown[]): Promise<void> {
  form.getSections();
  const handlers = form as unknown as Record<string, (...values: unknown[]) => Promise<void>>;
  await handlers[`__closure_selector-${handler}`]!(...values);
}

// The app turns every 0 into false when it saves a value, which the test runner doesn't
function convertLikeApp(value: unknown): unknown {
  if (value === 0) return false;
  if (Array.isArray(value)) return value.map(convertLikeApp);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, convertLikeApp(item)]),
  );
}

function registerOfflineTests(suite: TestSuite): void {
  const { setState } = Application;
  Application.setState = (value, key) => setState(convertLikeApp(value), key);

  suite.test("hides locked chapters unless the setting is on", async () => {
    const body = JSON.stringify({
      data: [
        { number: 1.5, title: "Free" },
        { number: 3, title: "Early", is_premium: true },
        { number: 2, title: null, is_premium: false },
        // Responses can be older than the end of the early access
        { number: 2.5, is_premium: true, early_access_until: "2026-01-01T00:00:00Z" },
        { number: 4, is_locked: true },
      ],
    });
    expect(parseChapters(body).map(({ chapterId }) => chapterId)).to.deep.equal([
      "2.5",
      "2",
      "1.5",
    ]);

    Application.setState(true, "showLockedChapters");
    expect(parseChapters(body).map(({ title }) => title)).to.deep.equal([
      "🔒",
      "🔒 Early",
      undefined,
      undefined,
      "Free",
    ]);
    Application.setState(undefined, "showLockedChapters");
  });

  suite.test("handles empty and incomplete responses", async () => {
    expect(parseSeriesList("{}")).to.deep.equal({ series: [], total: 0 });
    expect(parseSeriesList('{"data":null}').series).to.deep.equal([]);
    expect(parseChapters('{"data":null}')).to.deep.equal([]);

    const mangaInfo = parseMangaInfo(
      '{"data":{"series":{"id":1,"slug":"a","title":" A ","alternative_titles":"B  C • D"}}}',
    );
    expect(mangaInfo).to.include({ primaryTitle: "A", synopsis: "", thumbnailUrl: "" });
    expect(mangaInfo.secondaryTitles).to.deep.equal(["B", "C", "D"]);

    expect(() => parseChapterPages('{"data":{"is_locked":true,"chapter":{}}}')).to.throw(
      "early access",
    );
    expect(() => parseChapterPages('{"data":{"is_locked":false,"chapter":{}}}')).to.throw(
      "No pages",
    );
    expect(() => parseNovelChapterHtml('{"is_locked":true}')).to.throw("paid");
  });

  suite.test("turns novel chapters into valid XHTML", async () => {
    const html = parseNovelChapterHtml(
      JSON.stringify({ is_locked: false, content_html: "<p>A &amp; B&nbsp;<br>C<hr><p>D < E" }),
    );
    expect(html).to.contain("<br/>").and.to.contain("<hr/>").and.to.contain("A &amp; B");
    expect(html).to.not.contain("&nbsp;");
    expect(html).to.contain("D &lt; E</p></body></html>");
  });

  suite.test("saves the order, layout, and visibility of home rows", async () => {
    const form = new HomeRowsForm();
    await use(form, "reorder", 0, 2);
    await use(form, "layout-latest", DiscoverSectionType.simpleCarousel.toString());
    await use(form, "hide", 1);
    await use(form, "show-hiatus");

    const sections = await AsuraScans.getDiscoverSections();
    expect(sections.map(({ id }) => id)).to.deep.equal([
      "latest",
      "popular",
      "newest",
      "novels-latest",
      "genres",
      "types",
      "hiatus",
    ]);
    expect(sections[0]!.type).to.equal(DiscoverSectionType.simpleCarousel);
    expect(getHomeRows()).to.have.length(HOME_ROWS.length);

    await use(new SettingsForm(), "showNovels", false);
    const comicRows = await AsuraScans.getDiscoverSections();
    expect(comicRows.map(({ id }) => id)).to.not.include("novels-latest");
    await use(new SettingsForm(), "showNovels", true);

    await use(form, "reset");
    expect((await AsuraScans.getDiscoverSections()).map(({ id }) => id)).to.deep.equal(
      HOME_ROWS.filter((row) => !row.isHidden).map(({ id }) => id),
    );
  });

  suite.test("shows the settings after every layout was saved", async () => {
    const form = new HomeRowsForm();
    for (const { type, title } of LAYOUTS) {
      await use(form, "layout-popular", type.toString());
      await use(form, "reorder", 0, 1);

      const items = form.getSections().flatMap((section) => section.items);
      const row = items.find(({ id }) => id === "popular") as unknown as MenuRowProps;
      expect(row.items.find(({ id }) => id === row.value)?.title).to.equal(title);
      const sections = await AsuraScans.getDiscoverSections();
      expect(sections.find(({ id }) => id === "popular")!.type).to.equal(type);
    }
    await use(form, "reset");

    await use(new SettingsForm(), "unreadLimit", 0);
    expect(getUnreadLimit()).to.equal(0);
  });

  suite.test("never returns undefined metadata", async () => {
    const form = new SearchForm({ status: "ongoing", genres: ["action"] }, []);
    await use(form, "status", []);
    await use(form, "genres", []);
    await use(form, "minChapters", 0);
    await use(form, "author", "A");
    expect(form.getSearchQueryMetadata()).to.deep.equal({ author: "A" });
    expect(Object.keys(form.getSearchQueryMetadata())).to.deep.equal(["author"]);

    await withFakeServer(
      () => ({ body: { data: [{ slug: "a", title: "A" }], meta: { total: 1 } } }),
      async () => {
        const results = await AsuraScans.getSearchResults({ title: "a" }, undefined, undefined);
        expect(results).to.have.all.keys("items");
        const row = HOME_ROWS.find(({ id }) => id === "popular")!;
        expect(await AsuraScans.getDiscoverSectionItems(row, undefined)).to.have.all.keys("items");
      },
    );
  });

  suite.test("rates every cover, because the app blurs the others", async () => {
    const data = [{ slug: "a", title: "A", cover: "a.webp", latest_chapters: [{ number: 1 }] }];
    await withFakeServer(
      () => ({ body: { data } }),
      async () => {
        const row = HOME_ROWS.find(({ id }) => id === "popular")!;
        for (const { type, title } of LAYOUTS) {
          const { items } = await AsuraScans.getDiscoverSectionItems({ ...row, type }, undefined);
          expect(items[0]!.contentRating, title).to.equal(ContentRating.EVERYONE);
        }

        const convertedRow = convertLikeApp({ ...row, type: DiscoverSectionType.featured });
        const featured = await AsuraScans.getDiscoverSectionItems(
          convertedRow as DiscoverSection,
          undefined,
        );
        expect(featured.items[0]!.type).to.equal("featuredCarouselItem");
        const { items } = await AsuraScans.getSearchResults({ title: "a" }, undefined, undefined);
        expect(items).to.have.length(2);
        for (const { contentRating } of items) {
          expect(contentRating).to.equal(ContentRating.EVERYONE);
        }
      },
    );
  });

  suite.test("uses the account for locked chapters only", async () => {
    const pages = [{ url: "1.webp" }, { url: "2.webp", tiles: [1, 0], tile_cols: 2, tile_rows: 1 }];
    const open = async (mangaId: string) =>
      AsuraScans.getChapterDetails({ chapterId: "1", sourceManga: manga(mangaId) } as Chapter);
    const answer = ({ url, headers }: Request): FakeResponse => {
      const hasAccess = headers?.authorization === "Bearer access-1" && !url.includes("no-access");
      const isLocked = !url.includes("free") && !hasAccess;
      return url.includes("novel-series")
        ? { body: { is_locked: isLocked, content_html: isLocked ? null : "<p>A</p>" } }
        : { body: { data: { is_locked: isLocked, chapter: isLocked ? {} : { pages } } } };
    };

    await withFakeServer(answer, async (requests) => {
      const error: unknown = await open("locked").catch((e) => e);
      expect(String(error)).to.contain("Sign in");
      expect(requests).to.have.length(1);
    });

    const { data } = session(DAY).body as { data: unknown };
    Application.setSecureState(JSON.stringify(data), "session");
    try {
      await withFakeServer(answer, async (requests) => {
        const details = await open("locked");
        expect(details).to.have.deep.property("pages", ["1.webp", "2.webp#tiles=2,1,1,0"]);
        expect(await open(`${NOVEL_ID_PREFIX}locked`)).to.have.property("html");
        expect(requests).to.have.length(4);

        await open("free");
        expect(requests).to.have.length(5);
        expect(requests[4]!.headers?.authorization).to.equal(undefined);

        const error: unknown = await open("no-access").catch((e) => e);
        expect(String(error)).to.contain("early access");
      });
    } finally {
      Application.setSecureState(undefined, "session");
    }
  });

  suite.test("unscrambles images, also when they are loaded again", async () => {
    const { executeInWebView } = Application;
    let result = `data:image/jpeg;base64,${Application.base64Encode("fixed") as string}`;
    const scripts: string[] = [];
    Application.executeInWebView = async ({ inject }) => {
      scripts.push(inject);
      return { result, storage: { cookies: [] } };
    };
    const load = async (url: string) => {
      const data = new TextEncoder().encode("image").buffer as ArrayBuffer;
      const response = { url, status: 200, headers: {}, cookies: [] };
      const image = await mainInterceptor.interceptResponse({ url, method: "GET" }, response, data);
      return new TextDecoder().decode(image);
    };

    try {
      expect(await load("https://cdn/1.webp")).to.equal("image");
      expect(scripts).to.have.length(0);
      expect(await load("https://cdn/2.webp#tiles=2,1,1,0")).to.equal("fixed");
      expect(await load("https://cdn/2.webp")).to.equal("fixed");
      expect(scripts[0])
        .to.contain(Application.base64Encode("image") as string)
        .and.to.contain("[1,0]");

      result = "";
      const error: unknown = await load("https://cdn/2.webp").catch((e) => e);
      expect(String(error)).to.contain("could not be unscrambled");
    } finally {
      Application.executeInWebView = executeInWebView;
    }
  });

  suite.test("shares the response of identical requests, but not errors", async () => {
    let status = 500;
    await withFakeServer(
      () => ({ status, body: { series: { id: 1, slug: "shared", title: "Shared" } } }),
      async (requests) => {
        const error = await AsuraScans.getMangaDetails("shared").catch(String);
        expect(error).to.contain("status 500");

        status = 200;
        await Promise.all([
          AsuraScans.getMangaDetails("shared"),
          AsuraScans.getMangaDetails("shared"),
        ]);
        await AsuraScans.getMangaDetails("shared");
        expect(requests).to.have.length(2);
      },
    );
  });

  suite.test("sends the user to the request that Cloudflare blocked", async () => {
    await withFakeServer(
      () => ({ status: 403, headers: { "cf-mitigated": "challenge" } }),
      async () => {
        const error: unknown = await AsuraScans.getMangaDetails("blocked").catch((e) => e);
        expect(error).to.be.instanceOf(CloudflareError);
        expect((error as CloudflareError).resolutionRequest.url).to.equal(`${API}/series/blocked`);
      },
    );
  });

  suite.test("only saves the cookies of Cloudflare", async () => {
    const expires = new Date(Date.now() + HOUR);
    const cookies = ["cf_clearance", "__cf_bm", "refresh_token"].map((name) => ({
      name,
      value: "a",
      domain: "asurascans.com",
      expires,
    }));
    const request = { url: API, method: "GET" };
    const response = { url: API, status: 200, headers: {}, cookies };
    await cookieStorageInterceptor.interceptResponse(request, response, new ArrayBuffer(0));

    const names = cookieStorageInterceptor.cookies.map(({ name }) => name);
    expect(names).to.include.members(["cf_clearance", "__cf_bm"]);
    expect(names).to.not.include("refresh_token");
    cookieStorageInterceptor.cookies = [];
  });

  suite.test("sends every search filter, and searches novels by title", async () => {
    await withFakeServer(
      ({ url }) => ({
        body: {
          data: [{ slug: "same", title: "Same" }],
          meta: { total: url.includes("novel-series") ? 10 : 100 },
        },
      }),
      async (requests) => {
        const metadata = {
          genres: ["action", "drama"],
          status: "completed",
          type: "manga",
          minChapters: 10,
          author: " A ",
          artist: "B",
        };
        const sorting = SORTING_OPTIONS.find(({ id }) => id === "rating-asc");
        await AsuraScans.getSearchResults({ title: "", metadata }, { offset: 40 }, sorting);
        expect(new URL(requests[0]!.url).queryItems).to.deep.equal({
          limit: "20",
          offset: "40",
          genres: "action,drama",
          status: "completed",
          author: "A",
          min_chapters: "10",
          type: "manga",
          artist: "B",
          sort: "rating",
          order: "asc",
        });

        const results = await AsuraScans.getSearchResults({ title: "same" }, undefined, undefined);
        expect(results.items.map(({ mangaId }) => mangaId)).to.deep.equal(["same", "novel:same"]);
        expect(results.metadata).to.deep.equal({ offset: 20 });
      },
    );
  });

  suite.test("only checks comics that may have a new chapter", async () => {
    const now = Date.now();
    const checkDates = {
      updated: now - HOUR,
      pinned: now - HOUR,
      unlisted: now - HOUR,
      earlyAccess: now - HOUR,
      page2: now - 3 * DAY,
      outdated: now - 8 * DAY,
      future: now + DAY,
    };
    const listed = (slug: string, days: number) => ({
      slug,
      title: slug,
      last_chapter_at: new Date(now - days * DAY).toISOString(),
    });
    const pages: Record<string, unknown[]> = {
      // Pinned series come first, no matter when they were updated
      0: [listed("pinned", 90), listed("updated", 0.1), listed("earlyAccess", 1)],
      45: [listed("page2", 4), listed("last", 6)],
    };

    Application.setState(checkDates, "checkDates");
    await withFakeServer(
      ({ url }) => ({ body: { data: pages[new URL(url).queryItems!.offset as string] } }),
      async (requests) => {
        const titles = [...Object.keys(checkDates), "unknown", "novel:pinned"];
        const skippedIds = await runUpdates(titles.map((id) => manga(id)));
        expect(skippedIds).to.deep.equal(["pinned", "unlisted"]);
        expect(requests).to.have.length(2);
      },
    );
    Application.setState(undefined, "checkDates");
  });

  suite.test("checks comics that the list of updates can't rule out", async () => {
    const now = Date.now();
    Application.setState({ a: now - 6 * DAY, finale: now - HOUR }, "checkDates");
    Application.setState(["completed"], "skippedStatuses");
    const data = [
      { slug: "finale", title: "Finale", status: "completed", last_chapter_at: new Date(now) },
      { slug: "last", title: "Last", last_chapter_at: new Date(now - DAY) },
    ];

    await withFakeServer(
      () => ({ body: { data } }),
      async (requests) => {
        // A second page would take as many requests as checking both comics
        expect(await runUpdates([manga("a"), manga("finale")])).to.deep.equal([]);
        expect(requests).to.have.length(1);
      },
    );
    Application.setState(undefined, "checkDates");
    Application.setState(undefined, "skippedStatuses");
  });

  suite.test("remembers which comics were checked", async () => {
    await withFakeServer(
      ({ url }) => ({
        body: {
          data: url.includes("sort=latest")
            ? [{ slug: "other", title: "Other", last_chapter_at: "2026-01-01T00:00:00Z" }]
            : [{ number: 1 }],
        },
      }),
      async () => {
        const titles = [manga("checked-1"), manga("checked-2")];
        for (const title of titles) await AsuraScans.getChapters(title);
        expect(await runUpdates(titles)).to.deep.equal(["checked-1", "checked-2"]);
      },
    );
    Application.setState(undefined, "checkDates");
  });

  suite.test("skips titles by status and unread chapters", async () => {
    const form = new SettingsForm();
    await use(form, "skippedStatuses", ["hiatus", "dropped"]);
    await use(form, "unreadLimit", 5);
    const now = Date.now();
    Application.setState({ d: now - 9 * DAY, "novel:c": now - 9 * DAY }, "checkDates");

    await withFakeServer(
      () => ({}),
      async (requests) => {
        const skippedIds = await runUpdates([
          manga("a", "Ongoing", 4),
          manga("b", "Ongoing", 5),
          manga("novel:c", "Hiatus"),
          manga("d", "Dropped"),
          // Not checked in the last month
          manga("e", "Dropped"),
        ]);
        expect(skippedIds).to.deep.equal(["b", "novel:c", "d"]);
        // No comic was checked in the last week, so the list of updates can't help
        expect(requests).to.have.length(0);
      },
    );
    await use(form, "skippedStatuses", []);
    await use(form, "unreadLimit", 0);
    Application.setState(undefined, "checkDates");
  });

  suite.test("keeps the progress queue while signed out", async () => {
    const result = await AsuraScans.processChapterReadActionQueue([readAction("1", "a", 1)]);
    expect(result).to.deep.equal({ successfulItems: [], failedItems: [] });
    expect(await AsuraScans.getMangaProgress(manga("a"))).to.equal(undefined);
  });

  suite.test("syncs the furthest chapter of each comic once", async () => {
    const bookmarks = [
      { series: { id: 1, slug: "ahead" }, status: "completed", last_read_chapter: 50 },
      { series: { id: 2, slug: "behind" }, status: "plan_to_read", last_read_chapter: null },
      { series: { id: 4, slug: "renamed" }, status: "completed", last_read_chapter: 50 },
    ];
    await withFakeServer(
      ({ url }) => {
        if (url.endsWith("/auth/refresh")) return session(HOUR);
        if (url.includes("/me/bookmarks")) {
          // The website searches by the current title
          const isFound = !url.endsWith("search=renamed");
          return { body: { data: isFound ? bookmarks : null } };
        }
        if (url.endsWith("/series/renamed")) {
          return { body: { series: { id: 4, slug: "renamed", title: "New Title" } } };
        }
        if (url.endsWith("/series/added")) {
          return { body: { data: { series: { id: 3, slug: "added", title: "Added" } } } };
        }
        if (url.endsWith("/series/broken")) return { status: 500 };
        return {};
      },
      async (requests) => {
        await refreshSession("refresh-0");
        requests.length = 0;

        const result = await AsuraScans.processChapterReadActionQueue([
          readAction("1", "ahead", 49),
          readAction("2", "behind", 3),
          readAction("3", "behind", 4.5),
          readAction("4", "added", 1),
          readAction("5", "broken", 1),
          readAction("6", "novel:a", 1),
          readAction("7", "renamed", 3),
        ]);
        expect(result.successfulItems).to.deep.equal(["1", "2", "3", "4", "7"]);
        expect(result.failedItems).to.deep.equal(["5", "6"]);

        const changes = requests.filter(({ method }) => method !== "GET");
        expect(
          changes.map(({ method, url, body }) => [method, url.replace(API, ""), body]),
        ).to.deep.equal([
          ["PUT", "/bookmarks/2", '{"status":"reading","last_read_chapter":4.5}'],
          ["POST", "/bookmarks/3", undefined],
          ["PUT", "/bookmarks/3", '{"status":"reading","last_read_chapter":1}'],
        ]);
        for (const { headers } of changes) {
          expect(headers?.authorization).to.equal("Bearer access-1");
        }

        const progress = await AsuraScans.getMangaProgress(manga("ahead"));
        expect(progress?.lastReadChapter.chapterId).to.equal("50");
        expect(await AsuraScans.getMangaProgress(manga("behind"))).to.equal(undefined);
      },
    );
  });

  suite.test("shows no progress when the website fails", async () => {
    await withFakeServer(
      ({ url }) => (url.endsWith("/auth/refresh") ? session(HOUR) : { status: 500 }),
      async (requests) => {
        await refreshSession("refresh-0");
        requests.length = 0;
        expect(await AsuraScans.getMangaProgress(manga("a"))).to.equal(undefined);
        expect(requests.length).to.be.greaterThan(0);
      },
    );
  });

  suite.test("saves the progress form", async () => {
    await withFakeServer(
      () => ({ body: { data: [{ series: { id: 9, slug: "form" }, status: "reading" }] } }),
      async (requests) => {
        const form = await AsuraScans.getMangaProgressManagementForm(manga("form"));
        await use(form, "status", ["on_hold"]);
        await use(form, "lastReadChapter", 12);
        await form.formDidSubmit!();
        expect(requests.at(-1)!.body).to.equal('{"status":"on_hold","last_read_chapter":12}');
      },
    );
  });

  suite.test("leaves actions in the queue when the session ends", async () => {
    let status = 200;
    await withFakeServer(
      ({ url }) => {
        if (url.includes("/me/bookmarks")) return { status: 401 };
        return { ...session(HOUR), status };
      },
      async () => {
        await refreshSession("refresh-0");
        status = 401;
        const actions = ["1", "2", "3"].map((id) => readAction(id, `ended-${id}`, 1));
        const result = await AsuraScans.processChapterReadActionQueue(actions);
        // The first token is refused, the second request tries to renew it, and the third is not made
        expect(result).to.deep.equal({ successfulItems: [], failedItems: ["1", "2"] });
        expect(getSession()).to.equal(undefined);
      },
    );
  });

  suite.test("stays signed out when the session was being renewed", async () => {
    await withFakeServer(
      () => session(1000),
      async (requests) => {
        await refreshSession("refresh-0");
        await Promise.all([getAccessToken(), use(new SettingsForm(), "signOut")]);
        expect(getSession()).to.equal(undefined);
        expect(requests.map(({ url }) => url.replace(`${API}/auth/`, ""))).to.deep.equal([
          "refresh",
          "refresh",
          "logout",
        ]);
      },
    );
  });

  suite.test("renews the session once, and ends it when it is refused", async () => {
    let refreshes = 0;
    let status = 200;
    await withFakeServer(
      () => {
        refreshes++;
        return { ...session(refreshes === 1 ? 1000 : HOUR, refreshes.toString()), status };
      },
      async (requests) => {
        await refreshSession("refresh-0");
        const tokens = await Promise.all([getAccessToken(), getAccessToken(), getAccessToken()]);
        expect(tokens).to.deep.equal(["access-2", "access-2", "access-2"]);
        expect(requests.map(({ body }) => body)).to.deep.equal([
          '{"refresh_token":"refresh-0"}',
          '{"refresh_token":"refresh-1"}',
        ]);

        await use(new SettingsForm(), "signOut");
        expect(getSession()).to.equal(undefined);

        const cookie = { name: "refresh_token", value: "a%2Fb", domain: "asurascans.com" };
        await use(new SettingsForm(), "signIn", [cookie]);
        expect(requests.at(-1)!.body).to.equal('{"refresh_token":"a/b"}');

        status = 401;
        expect(await refreshSession("spent").catch(String)).to.contain("Sign in again");
        expect(getSession()).to.equal(undefined);
      },
    );
  });
}

function registerLiveTests(suite: TestSuite): void {
  suite.test("loads every home row in every layout", async () => {
    await Promise.all(
      HOME_ROWS.map(async (row) => {
        for (const { type } of row.path ? LAYOUTS : [row]) {
          // The settings don't offer this layout for the trending lists
          if (row.path?.startsWith("trending") && type === DiscoverSectionType.chapterUpdates) {
            continue;
          }
          const { items } = await AsuraScans.getDiscoverSectionItems({ ...row, type }, undefined);
          expect(items, `${row.id} in layout ${type}`).to.not.have.length(0);
          for (const item of items) {
            if ("imageUrl" in item) expect(item.imageUrl, item.title).to.match(/^https:/);
          }
        }
      }),
    );
  });

  suite.test("continues on the next page", async () => {
    const row = HOME_ROWS.find(({ id }) => id === "newest")!;
    const first = await AsuraScans.getDiscoverSectionItems(row, undefined);
    const second = await AsuraScans.getDiscoverSectionItems(row, { offset: 20 });
    expect(first.metadata).to.deep.equal({ offset: 20 });
    expect(second.items[0]).to.not.deep.equal(first.items[0]);
  });

  suite.test("sorts in every order", async () => {
    const firstIds = await Promise.all(
      SORTING_OPTIONS.map(async (option) => {
        const { items } = await AsuraScans.getSearchResults({ title: "" }, undefined, option);
        return items.map(({ mangaId }) => mangaId).join();
      }),
    );
    expect(new Set(firstIds)).to.have.length(SORTING_OPTIONS.length);
  });

  suite.test("applies every search filter", async () => {
    const metadata = {
      genres: ["action"],
      status: "completed",
      type: "manhwa",
      minChapters: 100,
      author: "a",
      artist: "a",
    };
    const filtered = await AsuraScans.getSearchResults(
      { title: "", metadata },
      undefined,
      undefined,
    );
    expect(filtered.items).to.not.have.length(0);

    const none = await AsuraScans.getSearchResults(
      { title: "", metadata: { ...metadata, author: "nobody has this name" } },
      undefined,
      undefined,
    );
    expect(none.items).to.have.length(0);
  });

  suite.test("finds and reads a novel", async () => {
    const { items } = await AsuraScans.getSearchResults(
      { title: "shadow slave" },
      undefined,
      undefined,
    );
    const novel = items.find(({ mangaId }) => mangaId === "novel:shadow-slave");
    expect(novel?.subtitle).to.contain("Novel");

    const sourceManga = await AsuraScans.getMangaDetails(novel!.mangaId);
    expect(sourceManga.mangaInfo.contentType).to.equal("novel");
    const chapters = await AsuraScans.getChapters(sourceManga);
    const details = await AsuraScans.getChapterDetails(chapters.at(-1)!);
    expect(details).to.have.property("html").that.contains("<p>");
  });
}

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("AsuraScans tests", logger);
  if (IS_OFFLINE) {
    registerDefaultInitialisationTests(suite, AsuraScans);
  } else {
    registerDefaultTests(suite, AsuraScans, sourceInfo);
    registerLiveTests(suite);
  }
  registerOfflineTests(suite);

  await suite.run();
}
