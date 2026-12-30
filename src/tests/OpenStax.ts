// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DiscoverSectionType, type SourceManga, type TestLogger } from "@paperback/types";
import { expect } from "chai";

import { OpenStax } from "../OpenStax/main.js";
import { PDF_CHAPTER_ID } from "../OpenStax/models.js";
import {
  getPageUrl,
  parseCatalog,
  parseChapterHtml,
  parseChapters,
  parseLicense,
} from "../OpenStax/parsers.js";
import sourceInfo from "../OpenStax/pbconfig.js";
import { getSubjectId, getSubjects, searchBooks, sortBooks } from "../OpenStax/utils.js";
import { IS_OFFLINE } from "./offline.js";
import { registerDefaultInitialisationTests, registerDefaultTests, TestSuite } from "./suite.js";

const PAGE_URL = "https://openstax.org/books/test-book/pages/1-1-first";
const APP_ID = /^[\w.\-@()[\]%?#+=/&:]+$/;

export async function runTests(logger: TestLogger) {
  const suite = new TestSuite("OpenStax tests", logger);
  if (IS_OFFLINE) {
    registerDefaultInitialisationTests(suite, OpenStax);
  } else {
    registerDefaultTests(suite, OpenStax, sourceInfo);
    registerWebsiteTests(suite);
  }
  registerOfflineTests(suite);

  await suite.run();
}

function registerWebsiteTests(suite: TestSuite): void {
  suite.test("fills every row of the home page", async () => {
    const sections = await OpenStax.getDiscoverSections();
    expect(sections.length).to.be.greaterThan(6);
    for (const section of sections) {
      expect(section.id).to.match(APP_ID);
      const { items } = await OpenStax.getDiscoverSectionItems(section);
      expect(items, section.title).to.not.have.length(0);
      for (const item of items) expect("imageUrl" in item && item.imageUrl).to.match(/^https:/);
    }
  });

  suite.test("reads a book with maths", async () => {
    const { items } = await OpenStax.getSearchResults(
      { title: "calculus volume 1" },
      undefined,
      undefined,
    );
    expect(items).to.have.length(1);

    const sourceManga = await OpenStax.getMangaDetails(items[0]!.mangaId);
    expect(sourceManga.mangaInfo.additionalInfo?.License).to.match(/^CC BY/);
    const chapters = await OpenStax.getChapters(sourceManga);
    expect(chapters.length).to.be.greaterThan(80);
    expect(new Set(chapters.map(({ chapterId }) => chapterId)).size).to.equal(chapters.length);
    for (const { chapterId } of chapters) expect(chapterId).to.match(APP_ID);

    const chapter = chapters.find(({ title }) => title === "1.1 Review of Functions")!;
    expect(chapter.volume).to.equal(1);
    const details = await OpenStax.getChapterDetails(chapter);
    if (details.type !== "html") throw new Error("Expected text");
    expect(details.html).to.include("<math");
    expect(details.html).to.include("CC BY-NC-SA 4.0");

    const pdf = await OpenStax.getChapterDetails(chapters.at(-1)!);
    if (pdf.type !== "file") throw new Error("Expected a file");
    expect(pdf.request.url).to.match(/^https:\/\/assets\.openstax\.org\/.+\.pdf$/);
  });

  suite.test("reads a Spanish book", async () => {
    const { items } = await OpenStax.getSearchResults(
      { title: "calculo", metadata: { language: "es" } },
      undefined,
      undefined,
    );
    const sourceManga = await OpenStax.getMangaDetails(items[0]!.mangaId);
    const chapters = await OpenStax.getChapters(sourceManga);
    for (const { chapterId, langCode } of chapters) {
      expect(chapterId).to.match(APP_ID);
      expect(langCode).to.equal("es");
    }
    expect((await OpenStax.getChapterDetails(chapters[1]!)).type).to.equal("html");
  });
}

function apiBook(id: number, title: string, changes: object = {}) {
  return {
    id,
    meta: { locale: "en" },
    title,
    authors: [{ value: { name: "Ada Author" } }],
    book_state: "live",
    book_subjects: [{ subject_name: "Math" }],
    cover_url: "https://assets.openstax.org/cover.svg",
    description: "<p>One &amp; <i>two</i></p><p>Three</p>",
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    pdf_url: "https://assets.openstax.org/book.pdf",
    promote_image: null,
    publish_date: "2020-01-01",
    webview_rex_link: PAGE_URL,
    ...changes,
  };
}

function pageBody(content: string): string {
  const page = (slug: string, title: string, type = "numbered-section") => ({
    slug,
    title: `<span class="os-text">${title}</span>`,
    toc_type: "book-content",
    toc_target_type: type,
  });
  const tree = {
    title: "Test Book",
    slug: "test-book",
    contents: [
      page("preface", "Preface", "preface"),
      {
        slug: "unit",
        title: "A Unit",
        toc_type: "unit",
        contents: [
          {
            slug: "1-start",
            title: '<span class="os-number">1</span>\n<span class="os-divider"> </span>\nThe Start',
            toc_type: "chapter",
            contents: [
              page("1-introduction", "Introduction", "intro"),
              page("1-1-first", "1.1 First"),
            ],
          },
        ],
      },
      {
        slug: "answer-key",
        title: "Answer Key",
        toc_type: "sub-book-tree",
        contents: [page("chapter-1", "Chapter 1", "answer-key")],
      },
    ],
  };
  const license = { url: "http://creativecommons.org/licenses/by-nc-sa/4.0/" };
  const state = JSON.stringify({ content: { book: { title: "Test & Book", license, tree } } });

  return `<html><body><main><div id="main-content">${content}</div></main><script>window.__PRELOADED_STATE__ = ${state}</script></body></html>`;
}

function registerOfflineTests(suite: TestSuite): void {
  suite.test("parses the catalog", async () => {
    const [book, retired, spanish] = parseCatalog(
      JSON.stringify({
        items: [
          apiBook(1, " Algebra "),
          apiBook(2, "Old", { book_state: "retired" }),
          apiBook(3, "Cálculo", {
            meta: { locale: "es" },
            authors: null,
            license_url: null,
            pdf_url: null,
          }),
        ],
      }),
    );
    expect(book).to.deep.include({
      mangaId: "1",
      title: "Algebra",
      isListed: true,
      language: "en",
      authors: ["Ada Author"],
      subjects: ["Math"],
      synopsis: "One & two\n\nThree",
      license: "CC BY 4.0",
    });
    expect(retired!.isListed).to.equal(false);
    expect(spanish).to.deep.include({ language: "es", authors: [], license: undefined });
  });

  suite.test("searches and sorts books", async () => {
    const books = parseCatalog(
      JSON.stringify({
        items: [
          apiBook(1, "Statistics", { publish_date: "2024-01-01" }),
          apiBook(2, "Cálculo", { meta: { locale: "es" }, publish_date: "2022-01-01" }),
          apiBook(3, "Math for Nurses", { book_subjects: [{ subject_name: "Social Sciences" }] }),
        ],
      }),
    );
    const search = (
      ...parameters: Parameters<typeof searchBooks> extends [unknown, ...infer T] ? T : never
    ) => searchBooks(books, ...parameters).map(({ mangaId }) => mangaId);
    expect(search("calculo")).to.deep.equal(["2"]);
    // Titles come before subjects
    expect(search("math")).to.deep.equal(["3", "1", "2"]);
    expect(search("ada stat")).to.deep.equal(["1"]);
    expect(search("", { language: "es" })).to.deep.equal(["2"]);
    expect(search("", { subject: getSubjectId("Social Sciences") })).to.deep.equal(["3"]);
    expect(getSubjects(books)).to.deep.equal([
      { id: "math", title: "Math" },
      { id: "social-sciences", title: "Social Sciences" },
    ]);
    expect(sortBooks(books, undefined).map(({ mangaId }) => mangaId)).to.deep.equal([
      "2",
      "3",
      "1",
    ]);
    expect(
      sortBooks(books, { id: "newest", label: "" }).map(({ mangaId }) => mangaId),
    ).to.deep.equal(["1", "2", "3"]);
  });

  suite.test("parses the table of contents", async () => {
    expect(parseChapters(pageBody(""))).to.deep.equal([
      { chapterId: "preface", title: "Preface", volume: undefined },
      { chapterId: "1-introduction", title: "Introduction: The Start", volume: 1 },
      { chapterId: "1-1-first", title: "1.1 First", volume: 1 },
      { chapterId: "chapter-1", title: "Answer Key: Chapter 1", volume: undefined },
    ]);
    expect(() => parseChapters("<html></html>")).to.throw("No table of contents");
  });

  suite.test("turns a page into valid text for the reader", async () => {
    const html = parseChapterHtml(
      pageBody(
        `<p class="folio-module">Hidden</p><button><img src="/image" loading="lazy"></button>
        <p>1 &lt; 2<br><a href="1-2-next">next</a> <a href="#note">note</a> <a href="https://example.com">out</a></p>
        <math><semantics><mi>x</mi><annotation-xml><mi>copy</mi></annotation-xml></semantics></math>
        <iframe src="https://example.com/video" title="Video"></iframe><script>run()</script>`,
      ),
      PAGE_URL,
    );
    expect(html).to.include('<img src="https://openstax.org/image"/>');
    expect(html).to.include("1 &lt; 2<br/>");
    expect(html).to.include('href="https://openstax.org/books/test-book/pages/1-2-next"');
    expect(html).to.include('href="#note"');
    expect(html).to.include('href="https://example.com"');
    expect(html).to.include('<math xmlns="http://www.w3.org/1998/Math/MathML">');
    expect(html).to.include('<a href="https://example.com/video">Video</a>');
    expect(html).to.include("<cite>Test &amp; Book</cite> by OpenStax");
    expect(html).to.include("CC BY-NC-SA 4.0");
    expect(html).to.not.match(/Hidden|copy|run\(\)|<button|<iframe|loading=/);
    expect(() => parseChapterHtml(pageBody(" "), PAGE_URL)).to.throw("No text found");
  });

  suite.test("adds the PDF as the last chapter", async () => {
    const { scheduleRequest } = Application;
    const { now } = Date;
    // The books of the other tests are kept for an hour
    Date.now = () => now() + 24 * 60 * 60 * 1000;
    Application.scheduleRequest = async (request) => {
      const body = request.url.includes("/apps/cms/")
        ? JSON.stringify({ items: [apiBook(1, "Algebra")] })
        : pageBody("<p>Text</p>");
      const data = new TextEncoder().encode(body).buffer as ArrayBuffer;
      return [{ url: request.url, status: 200, headers: {}, cookies: [] }, data];
    };
    try {
      const sourceManga: SourceManga = await OpenStax.getMangaDetails("1");
      const chapters = await OpenStax.getChapters(sourceManga);
      expect(chapters.map(({ chapNum }) => chapNum)).to.deep.equal([1, 2, 3, 4, 5]);
      expect(chapters.at(-1)!.chapterId).to.equal(PDF_CHAPTER_ID);
      expect(await OpenStax.getChapterDetails(chapters.at(-1)!)).to.deep.equal({
        type: "file",
        format: "pdf",
        id: PDF_CHAPTER_ID,
        mangaId: "1",
        request: { url: "https://assets.openstax.org/book.pdf", method: "GET" },
      });
      expect((await OpenStax.getDiscoverSections()).map(({ type }) => type)).to.deep.equal([
        DiscoverSectionType.featured,
        DiscoverSectionType.simpleCarousel,
        DiscoverSectionType.simpleCarousel,
      ]);
    } finally {
      Application.scheduleRequest = scheduleRequest;
      Date.now = now;
    }
  });

  suite.test("reads the license and address of a page", async () => {
    expect(parseLicense("https://creativecommons.org/licenses/by-nc-sa/4.0/")).to.equal(
      "CC BY-NC-SA 4.0",
    );
    expect(parseLicense(null)).to.equal(undefined);
    expect(getPageUrl(PAGE_URL, "preface")).to.equal(
      "https://openstax.org/books/test-book/pages/preface",
    );
  });
}
