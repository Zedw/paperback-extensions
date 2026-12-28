// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  CloudflareError,
  ContentRating,
  type Form,
  type ManagedCollection,
  type Request,
  type Response,
  SelectForm,
  type SourceManga,
  type TestLogger,
  type TrackedMangaChapterReadAction,
} from "@paperback/types";
import { expect } from "chai";

import { setSignedInName, setTrackVolumes } from "../Goodreads/forms.js";
import { Goodreads } from "../Goodreads/main.js";
import { API_URL } from "../Goodreads/models.js";
import {
  endSession,
  mainInterceptor,
  makeRequest,
  sessionInterceptor,
} from "../Goodreads/network.js";
import { parseBookList, parseSearchResults } from "../Goodreads/parsers.js";
import sourceInfo from "../Goodreads/pbconfig.js";
import { getBookStatus } from "../Goodreads/utils.js";
import { IS_OFFLINE } from "./offline.js";
import { registerDefaultInitialisationTests, registerDefaultTests, TestSuite } from "./suite.js";

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("Goodreads tests", logger);
  if (IS_OFFLINE) {
    registerDefaultInitialisationTests(suite, Goodreads);
  } else {
    registerDefaultTests(suite, Goodreads, sourceInfo);
    registerWebsiteTests(suite);
  }
  registerAccountTests(suite);

  await suite.run();
}

// Use the public pages of the website, like the default tests
function registerWebsiteTests(suite: TestSuite) {
  suite.test("getSearchResults with a title", async () => {
    const { items } = await Goodreads.getSearchResults({ title: "berserk" }, undefined);
    expect(items.map(({ mangaId }) => mangaId)).to.include("248871");
  });

  suite.test("getMangaDetails with a series of several pages", async () => {
    const { mangaInfo } = await Goodreads.getMangaDetails("1237398");
    expect(mangaInfo.primaryTitle).to.include("One Piece");
    expect(mangaInfo.synopsis).to.not.equal("");
    expect(mangaInfo.rating).to.be.within(0.1, 1);

    const series = mangaInfo.extras?.find(({ type }) => type === "relation");
    expect(series?.items.length).to.be.greaterThan(100);
  });

  suite.test("getDiscoverSectionItems", async () => {
    for (const section of await Goodreads.getDiscoverSections()) {
      const { items } = await Goodreads.getDiscoverSectionItems(section, undefined);
      expect(items.length, section.title).to.be.greaterThan(10);
    }
  });
}

type FakeBook = { shelf?: string; tags: string[]; rating: number };

// Stands in for the parts of Goodreads that need an account
class FakeGoodreads {
  // The volumes of a series, with their number as ID
  readonly books = new Map<string, FakeBook>();
  readonly requests: string[] = [];
  isBroken = false;
  // Requests that never get an answer, by the start of their path
  stalled: { path: string; times: number } | undefined;
  unlistedId: string | undefined;
  unavailablePath: string | undefined;

  constructor(volumeCount = 5) {
    for (let id = 1; id <= volumeCount; id++) {
      this.books.set(String(id), { tags: [], rating: 0 });
    }
  }

  shelves(): (string | undefined)[] {
    return [...this.books.values()].map(({ shelf }) => shelf);
  }

  async respond(request: Request): Promise<[Response, ArrayBuffer]> {
    if (this.stalled && this.stalled.times > 0 && request.url.includes(this.stalled.path)) {
      this.stalled.times--;
      return new Promise(() => {});
    }
    const { status, body } = this.isBroken ? { status: 500, body: "" } : this.route(request);
    const response = { url: request.url, headers: {}, status, cookies: [] };
    return [response, new TextEncoder().encode(body).buffer];
  }

  private route(request: Request): { status: number; body: string } {
    const path = request.url.replace("https://www.goodreads.com", "");
    this.requests.push(path);

    if (this.unavailablePath && path.startsWith(this.unavailablePath)) {
      return { status: 503, body: "" };
    }
    if (path === "/authenticate") return { status: 200, body: createToken() };
    if (path.startsWith("/book/show/")) {
      const id = path.replace("/book/show/", "");
      return this.books.has(id)
        ? { status: 200, body: this.createDetailsPage(id) }
        : { status: 404, body: "" };
    }
    if (path.startsWith("/series/")) return { status: 200, body: this.createSeriesPage() };
    if (path.startsWith("/review/list?")) return { status: 200, body: this.createShelfPage(path) };
    if (request.url === API_URL) {
      const { query, variables } = JSON.parse(request.body as string) as {
        query: string;
        variables: Record<string, unknown>;
      };
      return { status: 200, body: JSON.stringify({ data: this.query(query, variables) }) };
    }
    return { status: 404, body: "" };
  }

  private query(query: string, variables: Record<string, unknown>): object {
    const operation = query.match(/(?:query|mutation) (\w+)/)?.[1];
    this.requests.push(operation ?? "unknown operation");

    if (operation === "GetAccount") return { getUser: { name: "Reader" } };
    if (operation === "GetShelves" || operation === "GetTags") {
      const { after } = variables["pagination"] as { after?: string };
      const pages =
        operation === "GetShelves"
          ? [["to-read", "currently-reading"], ["read"]]
          : [["favorites", "owned"]];
      const page = Number(after ?? 0);
      return {
        shelves: {
          edges: pages[page]!.map((name) => ({ node: { name, displayName: name } })),
          pageInfo: {
            hasNextPage: page + 1 < pages.length,
            nextPageToken: page + 1 < pages.length ? String(page + 1) : null,
          },
        },
      };
    }

    const input = variables["input"] as {
      id: string;
      shelfName?: string;
      tagsToApply?: string[];
      tagsToRemove?: string[];
      rating?: number;
    };
    const id = input.id.replace("kca://book/", "");
    const book = this.books.get(id)!;
    switch (operation) {
      case "ShelveBook":
        book.shelf = input.shelfName;
        return { shelveBook: { shelving: { id } } };
      case "UnshelveBook":
        this.books.set(id, { tags: [], rating: 0 });
        return { unshelveBook: { isSuccessful: true } };
      case "TagBook":
        book.tags = [...book.tags, ...input.tagsToApply!].filter(
          (tag) => !input.tagsToRemove!.includes(tag),
        );
        return { tagBook: { taggings: [] } };
      case "RateBook":
        book.rating = input.rating!;
        return { rateBook: { review: { id } } };
      case "UnrateBook":
        book.rating = 0;
        return { unrateBook: { review: { id } } };
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  }

  private createDetailsPage(id: string): string {
    const { shelf, tags, rating } = this.books.get(id)!;
    const apolloState = {
      ROOT_QUERY: { [`getBookByLegacyId({"legacyId":"${id}"})`]: { __ref: "Book:1" } },
      "Book:1": {
        id: `kca://book/${id}`,
        legacyId: Number(id),
        webUrl: `https://www.goodreads.com/book/show/${id}`,
        title: `Volume ${id}`,
        imageUrl: null,
        primaryContributorEdge: { node: { __ref: "Contributor:1" }, role: "Author" },
        secondaryContributorEdges: [],
        bookSeries: [{ userPosition: id, series: { __ref: "Series:1" } }],
        bookGenres: [],
        details: null,
        work: { __ref: "Work:1" },
        viewerShelving: shelf ? { __ref: "Shelving:1" } : null,
      },
      "Contributor:1": { name: "Kentarō  Miura" },
      "Series:1": { title: "Series", webUrl: "https://www.goodreads.com/series/1" },
      "Shelving:1": {
        book: { __ref: "Book:1" },
        shelf: { name: shelf },
        // The website refers to objects with an ID, and includes the others
        taggings: tags.map((name, index) => ({
          tag: index % 2 ? { __ref: `Tag:${name}` } : { name },
        })),
        review: rating ? { __ref: "Review:1" } : null,
      },
      "Review:1": { rating: Math.round(rating), preciseRating: rating },
      ...Object.fromEntries(tags.map((name) => [`Tag:${name}`, { name }])),
    };
    const data = JSON.stringify({ props: { pageProps: { apolloState } } });
    return `<script id="__NEXT_DATA__" type="application/json">${data}</script>`;
  }

  private createSeriesPage(): string {
    const ids = [...this.books.keys()].filter((id) => id !== this.unlistedId);
    const props = {
      series: ids.map((id) => ({
        book: { bookId: id, bookTitleBare: `Volume ${id}`, imageUrl: "" },
      })),
      seriesHeaders: ids.map((id) => `Book ${id}`),
    };
    const json = JSON.stringify(props).replaceAll('"', "&quot;");
    return `<div data-react-class="ReactComponents.SeriesList" data-react-props="${json}"></div>`;
  }

  private createShelfPage(path: string): string {
    const shelf = path.match(/shelf=([^&]+)/)?.[1];
    const page = Number(path.match(/&page=(\d+)/)?.[1]);
    const isKnownShelf = shelf !== "deleted";
    const ids = [...this.books].flatMap(([id, book]) =>
      !isKnownShelf || book.shelf === shelf || book.tags.includes(shelf!) ? id : [],
    );
    // One book per page, to test that all pages are loaded
    const id = ids[page - 1];
    const row = `
      <tr id="review_${id}" class="bookalike review">
        <td class="field cover"><img src="https://i.gr-assets.com/books/1l/${id}._SY75_.jpg"></td>
        <td class="field title"><div class="value">
          <a href="/book/show/${id}-volume">
            Volume ${id} <span class="darkGreyText">(Series, #${id})</span>
          </a>
        </div></td>
        <td class="field author"><div class="value"><a href="/author/show/1">Miura, Kentarō</a></div></td>
        <td class="field avg_rating"><div class="value"> 4.50 </div></td>
      </tr>`;
    return `
      <h1><a href="#">My Books</a>${isKnownShelf ? `: <span class="h1Shelf">${shelf}</span>` : ""}</h1>
      <table><tbody id="booksBody">${id ? row : ""}</tbody></table>
      ${page < ids.length ? '<a class="next_page" href="#">next</a>' : ""}`;
  }
}

function createToken(): string {
  const payload = { sub: "kca://profile:goodreads/reader", iat: 1000, exp: 1300 };
  const encoded = Application.base64Encode(JSON.stringify(payload)) as string;
  return `header.${encoded.replace(/=+$/, "")}.signature`;
}

function createTitle(mangaId: string): SourceManga {
  return { mangaId, mangaInfo: {} as SourceManga["mangaInfo"] };
}

function createAction(chapterNum: number, chapterVolume?: number): TrackedMangaChapterReadAction {
  return {
    id: `action-${chapterNum}`,
    sourceManga: createTitle("1"),
    chapterId: String(chapterNum),
    chapterSourceId: "source",
    chapterMangaId: "manga",
    chapterNum,
    chapterVolume,
    creationDate: new Date(chapterNum * 1000),
    errorCount: 0,
  };
}

type AnyRow = { id: string; isHidden: boolean } & Record<string, unknown>;

function getRow(form: Form, id: string): AnyRow {
  const rows = form.getSections().flatMap(({ items }) => items as unknown as AnyRow[]);
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`No row with the ID ${id} in the form`);
  return row;
}

async function useRow(form: Form, id: string, value?: unknown): Promise<void> {
  const row = getRow(form, id);
  if (row["form"] instanceof SelectForm) {
    row["form"].states = value as string[];
    await row["form"].formDidSubmit();
    return;
  }
  const selector = (row["onValueChange"] ?? row["onSelect"]) as string;
  await Application.SelectorRegistry.selector<(value: unknown) => Promise<void>>(selector)(value);
}

async function openProgressForm(): Promise<Form> {
  const form = await Goodreads.getMangaProgressManagementForm(createTitle("1"));
  form.formWillAppear?.();
  const isLoading = () => {
    const rows = form.getSections().flatMap(({ items }) => items as unknown as AnyRow[]);
    return rows.some(({ id, subtitle }) => id === "loading" || subtitle === "Loading...");
  };
  while (isLoading()) await Application.sleep(1);
  return form;
}

async function expectError(promise: Promise<unknown>, message: string): Promise<void> {
  let error: unknown;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  expect(String(error)).to.include(message);
}

function registerAccountTests(suite: TestSuite) {
  const test = (name: string, run: (goodreads: FakeGoodreads) => Promise<void>) => {
    suite.test(name, async () => {
      const application = Application as Pick<typeof Application, "scheduleRequest" | "sleep">;
      const { scheduleRequest, sleep } = application;
      // Tests shouldn't have to wait as long as users
      application.sleep = (seconds) => sleep(seconds / 100);
      const goodreads = new FakeGoodreads();
      application.scheduleRequest = (request) => goodreads.respond(request);
      Application.resetAllState();
      setSignedInName("Reader");
      try {
        await run(goodreads);
      } finally {
        application.scheduleRequest = scheduleRequest;
        application.sleep = sleep;
      }
    });
  };

  test("progress: keeps actions in the queue while signed out", async (goodreads) => {
    setSignedInName(undefined);
    const result = await Goodreads.processChapterReadActionQueue([createAction(1, 1)]);
    expect(result).to.deep.equal({ successfulItems: [], failedItems: [] });
    expect(goodreads.requests).to.deep.equal([]);
  });

  test("progress: finishes earlier volumes and starts the latest", async (goodreads) => {
    const actions = [createAction(20, 3), createAction(1, 1), createAction(10, 2)];
    const { successfulItems } = await Goodreads.processChapterReadActionQueue(actions);
    expect(successfulItems).to.have.members(["action-1", "action-10", "action-20"]);
    expect(goodreads.shelves()).to.deep.equal([
      "read",
      "read",
      "currently-reading",
      undefined,
      undefined,
    ]);
  });

  test("progress: finishes the previous volume when the next one starts", async (goodreads) => {
    await Goodreads.processChapterReadActionQueue([createAction(1, 1)]);
    await Goodreads.processChapterReadActionQueue([createAction(10, 2)]);
    expect(goodreads.shelves().slice(0, 3)).to.deep.equal(["read", "currently-reading", undefined]);
    // The series is only loaded once
    expect(goodreads.requests.filter((path) => path.startsWith("/series/"))).to.have.length(1);
  });

  test("progress: doesn't touch a previous volume that wasn't started", async (goodreads) => {
    goodreads.books.get("2")!.shelf = "to-read";
    await Goodreads.processChapterReadActionQueue([createAction(20, 3)]);
    expect(goodreads.shelves().slice(0, 3)).to.deep.equal([
      undefined,
      "to-read",
      "currently-reading",
    ]);
  });

  test("progress: keeps finished volumes finished", async (goodreads) => {
    goodreads.books.get("1")!.shelf = "read";
    await Goodreads.processChapterReadActionQueue([createAction(1, 1)]);
    expect(goodreads.shelves()[0]).to.equal("read");
    expect(goodreads.requests).to.not.include("ShelveBook");
  });

  test("progress: uses the linked book without a known volume", async (goodreads) => {
    await Goodreads.processChapterReadActionQueue([createAction(1)]);
    expect(goodreads.shelves()[0]).to.equal("currently-reading");

    await Goodreads.processChapterReadActionQueue([createAction(900, 90)]);
    expect(goodreads.shelves().slice(1)).to.deep.equal(Array(4).fill(undefined));
  });

  test("progress: only uses the linked book when volumes aren't tracked", async (goodreads) => {
    setTrackVolumes(false);
    await Goodreads.processChapterReadActionQueue([createAction(20, 3)]);
    expect(goodreads.shelves().slice(0, 3)).to.deep.equal([
      "currently-reading",
      undefined,
      undefined,
    ]);
  });

  test("progress: reports failed actions without throwing", async (goodreads) => {
    goodreads.isBroken = true;
    const result = await Goodreads.processChapterReadActionQueue([createAction(1, 1)]);
    expect(result).to.deep.equal({ successfulItems: [], failedItems: ["action-1"] });
    expect(await Goodreads.processChapterReadActionQueue([])).to.deep.equal({
      successfulItems: [],
      failedItems: [],
    });
  });

  test("progress: returns the last read chapter and rating", async (goodreads) => {
    expect(await Goodreads.getMangaProgress(createTitle("1"))).to.equal(undefined);

    await Goodreads.processChapterReadActionQueue([createAction(12, 2), createAction(11.5, 2)]);
    goodreads.books.get("1")!.shelf = "read";
    goodreads.books.get("1")!.rating = 4.25;
    const progress = await Goodreads.getMangaProgress(createTitle("1"));
    expect(progress?.lastReadChapter.chapNum).to.equal(12);
    expect(progress?.lastReadChapter.volume).to.equal(2);
    expect(progress?.lastReadTime?.getTime()).to.equal(12_000);
    expect(progress?.userRating).to.equal(4.25);
  });

  test("progress: doesn't mistake a missing session for a book without a shelf", async () => {
    // The token of the previous tests is still valid
    endSession();
    const application = Application as { scheduleRequest: typeof Application.scheduleRequest };
    const { scheduleRequest } = application;
    application.scheduleRequest = async (request) =>
      request.url.endsWith("/authenticate")
        ? [{ url: request.url, headers: {}, status: 401, cookies: [] }, new ArrayBuffer(0)]
        : scheduleRequest(request);
    await expectError(getBookStatus("1"), "Not signed in");
  });

  test("progress: shows the last read chapter when Goodreads fails", async (goodreads) => {
    await Goodreads.processChapterReadActionQueue([createAction(12, 2)]);
    goodreads.isBroken = true;
    const progress = await Goodreads.getMangaProgress(createTitle("1"));
    expect(progress?.lastReadChapter.chapNum).to.equal(12);
    expect(progress?.userRating).to.equal(undefined);
    expect(await Goodreads.getMangaProgress(createTitle("2"))).to.equal(undefined);
  });

  test("network: asks again when Goodreads doesn't answer", async (goodreads) => {
    goodreads.stalled = { path: "/series/", times: 1 };
    const { mangaInfo } = await Goodreads.getMangaDetails("1");
    expect(mangaInfo.extras?.map(({ type }) => type)).to.include("relation");
  });

  test("details: load without a series that never answers", async (goodreads) => {
    goodreads.stalled = { path: "/series/", times: Infinity };
    const { mangaInfo } = await Goodreads.getMangaDetails("1");
    expect(mangaInfo.primaryTitle).to.equal("Volume 1");
    expect(mangaInfo.extras?.map(({ type }) => type)).to.not.include("relation");
  });

  test("form: works before the series is loaded", async (goodreads) => {
    goodreads.stalled = { path: "/series/", times: Infinity };
    const form = await Goodreads.getMangaProgressManagementForm(createTitle("1"));
    form.formWillAppear?.();
    while (form.getSections()[0]?.id === "loading") await Application.sleep(1);

    await useRow(form, "shelf", "read");
    await form.formDidSubmit?.();
    expect(goodreads.shelves()[0]).to.equal("read");
  });

  test("progress: uses the saved volumes when the series fails to load", async (goodreads) => {
    await Goodreads.processChapterReadActionQueue([createAction(1, 1)]);
    const saved = JSON.parse(Application.getState("seriesVolumes-1") as string) as object;
    Application.setState(JSON.stringify({ ...saved, time: 0 }), "seriesVolumes-1");
    goodreads.unavailablePath = "/series/";
    const { failedItems } = await Goodreads.processChapterReadActionQueue([createAction(10, 2)]);
    expect(failedItems).to.deep.equal([]);
    expect(goodreads.shelves().slice(0, 2)).to.deep.equal(["read", "currently-reading"]);
  });

  test("form: saves the shelf, rating, tags, and earlier volumes", async (goodreads) => {
    Object.assign(goodreads.books.get("3")!, { shelf: "to-read", tags: ["owned"] });
    const form = await openProgressForm();
    await useRow(form, "volume", "3");
    expect(getRow(form, "shelf")["value"]).to.equal("to-read");

    await useRow(form, "shelf", "read");
    await useRow(form, "finishEarlierVolumes", true);
    await useRow(form, "rating", 4.75);
    await useRow(form, "tags", ["favorites"]);
    await useRow(form, "newTag", " Best Manga ");
    // Closing a row makes the form appear again, which shouldn't undo the changes
    form.formWillAppear?.();
    await form.formDidSubmit?.();

    expect(goodreads.books.get("3")).to.deep.equal({
      shelf: "read",
      tags: ["favorites", "best-manga"],
      rating: 4.75,
    });
    expect(goodreads.shelves()).to.deep.equal(["read", "read", "read", undefined, undefined]);
  });

  test("form: leaves earlier volumes alone when the volume isn't started", async (goodreads) => {
    const form = await openProgressForm();
    await useRow(form, "volume", "3");
    await useRow(form, "shelf", "read");
    await useRow(form, "finishEarlierVolumes", true);
    await useRow(form, "shelf", "to-read");
    expect(getRow(form, "finishEarlierVolumes").isHidden).to.equal(true);

    await form.formDidSubmit?.();
    expect(goodreads.shelves().slice(0, 3)).to.deep.equal([undefined, undefined, "to-read"]);
  });

  test("form: sends nothing without changes", async (goodreads) => {
    Object.assign(goodreads.books.get("1")!, { shelf: "read", tags: ["owned"], rating: 3.5 });
    const form = await openProgressForm();
    goodreads.requests.length = 0;
    await form.formDidSubmit?.();
    expect(goodreads.requests).to.deep.equal([]);
  });

  test("form: requires a shelf for a rating", async () => {
    const form = await openProgressForm();
    expect(getRow(form, "remove").isHidden).to.equal(true);
    await useRow(form, "rating", 5);
    await expectError(form.formDidSubmit!(), "Choose a shelf first");
  });

  test("form: asks before it removes a book", async (goodreads) => {
    Object.assign(goodreads.books.get("1")!, { shelf: "read", rating: 5 });
    const form = await openProgressForm();
    await expectError(useRow(form, "remove"), "also deletes your rating");
    expect(goodreads.books.get("1")!.shelf).to.equal("read");
  });

  test("form: shows why it can't load", async (goodreads) => {
    goodreads.isBroken = true;
    const form = await openProgressForm();
    expect(getRow(form, "error")["subtitle"]).to.include("status 500");

    goodreads.isBroken = false;
    await useRow(form, "retry");
    expect(getRow(form, "volume")["value"]).to.equal("1");
  });

  test("ids: only have symbols that the app accepts", async (goodreads) => {
    Object.assign(goodreads.books.get("1")!, { shelf: "read", tags: ["お気に入り"] });
    const idPattern = /^[\w.\-@()[\]%?#+=/&:]+$/;

    const { mangaInfo } = await Goodreads.getMangaDetails("1");
    const staff = mangaInfo.extras?.find(({ type }) => type === "staff");
    expect(staff?.items[0]?.id).to.equal("Kentaro-Miura");

    const form = await openProgressForm();
    const { items, value } = (getRow(form, "tags")["form"] as SelectForm).params as {
      items: { id: string; title: string }[];
      value: string[];
    };
    expect(items.map(({ title }) => title)).to.include("お気に入り");
    for (const id of [...items.map((item) => item.id), ...value]) expect(id).to.match(idPattern);

    // The website gets the real name again
    await useRow(form, "tags", []);
    await useRow(form, "newTag", "Très Bien");
    await form.formDidSubmit?.();
    expect(goodreads.books.get("1")!.tags).to.deep.equal(["très-bien"]);
  });

  test("form: works for a book that its series doesn't list", async (goodreads) => {
    goodreads.unlistedId = "1";
    const form = await openProgressForm();
    const { items, value } = getRow(form, "volume") as unknown as {
      items: { id: string }[];
      value: string;
    };
    expect(items.map(({ id }) => id)).to.include(value);
  });

  const collection = (id: string): ManagedCollection => ({ id, title: id });

  test("discover: shows the shelf only while signed in", async (goodreads) => {
    goodreads.books.get("2")!.shelf = "to-read";
    const section = (await Goodreads.getDiscoverSections()).find(({ id }) => id === "to-read");
    const { items } = await Goodreads.getDiscoverSectionItems(section!, undefined);
    expect(items).to.have.length(1);
    expect(items[0]).to.deep.include({ mangaId: "2", title: "Volume 2" });

    setSignedInName(undefined);
    const ids = (await Goodreads.getDiscoverSections()).map(({ id }) => id);
    expect(ids).to.not.include("to-read");
  });

  test("collections: lists every shelf and tag", async () => {
    const collections = await Goodreads.getManagedCollections();
    expect(collections.map(({ id }) => id)).to.deep.equal([
      "shelf-to-read",
      "shelf-currently-reading",
      "shelf-read",
      "tag-favorites",
      "tag-owned",
    ]);
    expect(collections.map(({ exclusiveGroup }) => exclusiveGroup !== undefined)).to.deep.equal([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  test("collections: loads the books of every page", async (goodreads) => {
    for (const id of ["1", "2", "3"]) goodreads.books.get(id)!.shelf = "read";
    const results = await Goodreads.getManagedCollectionItems([
      collection("shelf-read"),
      collection("tag-owned"),
    ]);
    expect(results.map(({ items }) => items.map(({ mangaId }) => mangaId))).to.deep.equal([
      ["1", "2", "3"],
      [],
    ]);
    const mangaInfo = results[0]!.items[0]!.mangaInfo;
    expect(mangaInfo.primaryTitle).to.equal("Volume 1");
    expect(mangaInfo.author).to.equal("Kentarō Miura");
    expect(mangaInfo.rating).to.equal(0.9);
    expect(mangaInfo.thumbnailUrl).to.equal("https://i.gr-assets.com/books/1l/1.jpg");
  });

  test("collections: doesn't mistake the whole library for a deleted shelf", async () => {
    await expectError(
      Goodreads.getManagedCollectionItems([collection("shelf-deleted")]),
      "doesn't exist on Goodreads anymore",
    );
  });

  test("collections: applies changes and reports failures", async (goodreads) => {
    Object.assign(goodreads.books.get("2")!, { shelf: "to-read", tags: ["owned"] });
    Object.assign(goodreads.books.get("3")!, { shelf: "read" });
    Object.assign(goodreads.books.get("4")!, { shelf: "read" });
    Object.assign(goodreads.books.get("5")!, { shelf: "read", tags: ["owned"] });

    const failures = await Goodreads.applyManagedCollectionChanges([
      { id: "a", type: "add", to: collection("tag-owned"), sourceManga: createTitle("1") },
      {
        id: "b",
        type: "move",
        from: collection("shelf-to-read"),
        to: collection("shelf-read"),
        sourceManga: createTitle("2"),
      },
      { id: "c", type: "remove", from: collection("shelf-read"), sourceManga: createTitle("3") },
      { id: "d", type: "remove", from: collection("shelf-to-read"), sourceManga: createTitle("4") },
      { id: "e", type: "remove", from: collection("tag-owned"), sourceManga: createTitle("5") },
      { id: "f", type: "remove", from: collection("tag-owned"), sourceManga: createTitle("99") },
    ]);

    expect(failures.map(({ changeId }) => changeId)).to.deep.equal(["f"]);
    expect([...goodreads.books.values()]).to.deep.equal([
      { shelf: "to-read", tags: ["owned"], rating: 0 },
      { shelf: "read", tags: ["owned"], rating: 0 },
      { tags: [], rating: 0 },
      { shelf: "read", tags: [], rating: 0 },
      { shelf: "read", tags: [], rating: 0 },
    ]);
  });

  suite.test("session: only saves cookies of Goodreads", async () => {
    sessionInterceptor.addCookies([
      { name: "session", value: "1", domain: ".goodreads.com" },
      { name: "other", value: "2", domain: ".amazon.com" },
      { name: "fake", value: "3", domain: "notgoodreads.com" },
      { name: "jwt_token", value: "4", domain: "www.goodreads.com" },
    ]);
    const saved = JSON.parse(Application.getSecureState("session") as string) as { name: string }[];
    const names = saved.map(({ name }) => name);
    expect(
      names.filter((name) => ["session", "other", "fake", "jwt_token"].includes(name)),
    ).to.deep.equal(["session"]);

    sessionInterceptor.clear();
    expect(Application.getSecureState("session")).to.equal("[]");
  });

  suite.test("session: survives a bot check on a page that is signed out", async () => {
    const application = Application as { scheduleRequest: typeof Application.scheduleRequest };
    const { scheduleRequest } = application;
    const domain = "www.goodreads.com";
    sessionInterceptor.clear();
    sessionInterceptor.addCookies([
      { name: "_session_id2", value: "signed-in", domain },
      { name: "aws-waf-token", value: "outdated", domain: ".goodreads.com" },
    ]);
    application.scheduleRequest = async ({ url }) => [
      { url, headers: { "x-amzn-waf-action": "challenge" }, status: 202, cookies: [] },
      new ArrayBuffer(0),
    ];
    try {
      const error: unknown = await Goodreads.getMangaDetails("1").catch((e) => e);
      expect(error).to.be.instanceOf(CloudflareError);
      const { resolutionRequest } = error as CloudflareError;
      expect(resolutionRequest.cookies?.["_session_id2"]).to.equal("signed-in");

      await Goodreads.cloudflareBypassCompleted(resolutionRequest, [
        { name: "_session_id2", value: "signed-out", domain },
        { name: "aws-waf-token", value: "passed", domain: ".goodreads.com" },
      ]);
      const request = await sessionInterceptor.interceptRequest({
        url: resolutionRequest.url,
        method: "GET",
      });
      expect(request.cookies).to.deep.equal({
        _session_id2: "signed-in",
        "aws-waf-token": "passed",
      });
    } finally {
      application.scheduleRequest = scheduleRequest;
      sessionInterceptor.clear();
    }
  });

  suite.test("lists: read the details from the popup of a cover", async () => {
    const popup = JSON.stringify(`
      <a class="authorName">Kentarō  Miura</a> 4.67 avg rating &mdash; 47,037 ratings
      <div class="addBookTipDescription"><span>It's</span><span>It's a "quest"</span></div>`);
    const { items } = parseBookList(
      `<div class="coverWrapper" id="cover_1">
        <a href="/book/show/1-a"><img alt="Berserk, Vol. 1 (Berserk, #1)" src="1.jpg"></a>
      </div>
      <script>new Tip($('cover_1'), ${popup.replaceAll("'", "\\'")}, { style: 'addbook' });</script>`,
    );
    expect(items[0]).to.deep.include({
      title: "Berserk, Vol. 1",
      subtitle: "★ 4.67 · Kentarō Miura",
      author: "Kentarō Miura",
      summary: 'It\'s a "quest"',
      averageRating: "4.67",
      ratingsCount: "47,037",
    });
  });

  suite.test("lists: show readable titles", async () => {
    const titles = {
      "ダンダダン 26 [Dan Da Dan 26]": "Dan Da Dan 26",
      "Death Note, Vol. 1: Boredom (Death Note, #1)": "Death Note, Vol. 1: Boredom",
      "Berserk [Deluxe]": "Berserk [Deluxe]",
      "SPY×FAMILY 18": "SPY×FAMILY 18",
    };
    for (const [original, expected] of Object.entries(titles)) {
      const { items } = parseBookList(
        `<table><tr itemscope><td><a href="/book/show/1"><img alt="Cut off..." src="1.jpg"></a>
        <a class="bookTitle"> ${original} </a></td></tr></table>`,
      );
      expect(items[0]?.title).to.equal(expected);
    }
  });

  suite.test("lists: rate every cover, because the app blurs the others", async () => {
    const image = "https://i.gr-assets.com/books/1l/1._SY75_.jpg";
    const { items } = parseBookList(
      `<div class="coverWrapper"><a href="/book/show/1-a"><img alt="A" src="${image}"></a></div>`,
    );
    const results = parseSearchResults(
      JSON.stringify([{ bookId: "1", bookTitleBare: "A", author: { name: "B" }, imageUrl: image }]),
    );
    expect([...items, ...results].map(({ contentRating }) => contentRating)).to.deep.equal([
      ContentRating.EVERYONE,
      ContentRating.EVERYONE,
    ]);
  });

  suite.test("network: requests the desktop version of the website only", async () => {
    const website = await mainInterceptor.interceptRequest({
      url: "https://www.goodreads.com/series/1",
      method: "GET",
    });
    expect(website.cookies).to.deep.equal({ "mobvious.device_type": "desktop" });

    const api = await mainInterceptor.interceptRequest({ url: API_URL, method: "POST" });
    expect(api.cookies).to.equal(undefined);
  });

  suite.test("network: asks the user to pass a bot check", async () => {
    const application = Application as { scheduleRequest: typeof Application.scheduleRequest };
    const { scheduleRequest } = application;
    application.scheduleRequest = async ({ url }) => [
      { url, headers: { "x-amzn-waf-action": "challenge" }, status: 202, cookies: [] },
      new ArrayBuffer(0),
    ];
    try {
      await Goodreads.getMangaDetails("1");
      throw new Error("No error for a bot check");
    } catch (error) {
      expect(error).to.be.instanceOf(CloudflareError);
      // Only the website can show the check to the user
      await expectError(makeRequest({ url: API_URL, method: "POST" }), "API refused the request");
    } finally {
      application.scheduleRequest = scheduleRequest;
    }
  });
}
