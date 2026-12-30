// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ContentRating,
  DiscoverSectionType,
  type AdvancedSearchForm,
  type Chapter,
  type ChapterDetails,
  type ChapterProviding,
  type DiscoverSection,
  type DiscoverSectionItem,
  type DiscoverSectionProviding,
  type Extension,
  type PagedResults,
  type SearchQuery,
  type SearchResultItem,
  type SearchResultsProviding,
  type SortingOption,
  type SourceManga,
} from "@paperback/types";

import { SearchForm } from "./forms";
import {
  DOMAIN,
  NEWEST_SECTION_ID,
  PAGE_SIZE,
  PDF_CHAPTER_ID,
  SORTING_OPTIONS,
  SPANISH_SECTION_ID,
  type Book,
  type PageMetadata,
  type SearchMetadata,
} from "./models";
import { getCatalog, mainInterceptor, mainRateLimiter, makeRequest } from "./network";
import { getPageUrl, parseChapterHtml, parseChapters } from "./parsers";
import { getSubjectId, getSubjects, searchBooks, sortBooks } from "./utils";

type OpenStaxImplementation = Extension &
  ChapterProviding &
  DiscoverSectionProviding &
  SearchResultsProviding;

class OpenStaxExtension implements OpenStaxImplementation {
  async initialise(): Promise<void> {
    mainRateLimiter.registerInterceptor();
    mainInterceptor.registerInterceptor();
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    const books = (await this.getListedBooks()).filter(({ language }) => language === "en");
    const type = DiscoverSectionType.simpleCarousel;

    return [
      { id: NEWEST_SECTION_ID, title: "Newest Books", type: DiscoverSectionType.featured },
      ...getSubjects(books).map(({ id, title }) => ({ id, title, type })),
      { id: SPANISH_SECTION_ID, title: "Spanish", type },
    ];
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    const books = await this.getListedBooks();
    // The app blurs covers without a rating
    const contentRating = ContentRating.EVERYONE;

    if (section.id === NEWEST_SECTION_ID) {
      const newestBooks = sortBooks(books, { id: "newest", label: "" }).slice(0, 10);
      return {
        items: newestBooks.map((book) => ({
          type: "featuredCarouselItem",
          mangaId: book.mangaId,
          title: book.title,
          imageUrl: book.bannerUrl ?? book.coverUrl,
          supertitle: book.subjects.join(" · "),
          summary: book.synopsis,
          contentRating,
        })),
      };
    }

    const sectionBooks = books.filter(({ language, subjects }) =>
      section.id === SPANISH_SECTION_ID
        ? language === "es"
        : language === "en" && subjects.some((subject) => getSubjectId(subject) === section.id),
    );
    return {
      items: sortBooks(sectionBooks, undefined).map(({ mangaId, title, coverUrl, authors }) => ({
        type: "simpleCarouselItem",
        mangaId,
        title,
        subtitle: authors[0],
        imageUrl: coverUrl,
        contentRating,
      })),
    };
  }

  async getSortingOptions(): Promise<SortingOption[]> {
    return SORTING_OPTIONS;
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<AdvancedSearchForm> {
    return new SearchForm(query.metadata, getSubjects(await this.getListedBooks()));
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
    sortingOption: SortingOption | undefined,
  ): Promise<PagedResults<SearchResultItem>> {
    const offset = metadata?.offset || 0;
    const books = sortBooks(await this.getListedBooks(), sortingOption);
    const results = searchBooks(books, query.title, query.metadata);

    return {
      items: results.slice(offset, offset + PAGE_SIZE).map((book) => ({
        mangaId: book.mangaId,
        title: book.title,
        subtitle: book.authors[0],
        imageUrl: book.coverUrl,
        contentRating: ContentRating.EVERYONE,
      })),
      // The app doesn't accept undefined as metadata
      ...(offset + PAGE_SIZE < results.length && { metadata: { offset: offset + PAGE_SIZE } }),
    };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const book = await this.getBook(mangaId);
    const { title, coverUrl, bannerUrl, synopsis, authors, subjects, license, publishDate } = book;

    return {
      mangaId,
      mangaInfo: {
        primaryTitle: title,
        secondaryTitles: [],
        thumbnailUrl: coverUrl,
        bannerUrl,
        synopsis,
        author: authors.join(", ") || undefined,
        status: "Completed",
        contentRating: ContentRating.EVERYONE,
        contentType: "novel",
        shareUrl: book.readUrl ?? book.pdfUrl ?? DOMAIN,
        tagGroups: [
          {
            id: "subjects",
            title: "Subjects",
            tags: subjects.map((subject) => ({ id: getSubjectId(subject), title: subject })),
          },
        ],
        additionalInfo: {
          ...(license && { License: license }),
          ...(publishDate && { Published: publishDate.getUTCFullYear().toString() }),
        },
      },
    };
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const { language, readUrl, pdfUrl } = await this.getBook(sourceManga.mangaId);
    const chapters = readUrl
      ? parseChapters(await makeRequest({ url: readUrl, method: "GET" }))
      : [];
    // The last one, so that nobody downloads hundreds of megabytes by starting to read
    if (pdfUrl) chapters.push({ chapterId: PDF_CHAPTER_ID, title: "Whole Book (PDF)" });

    return chapters.map((chapter, index) => ({
      ...chapter,
      sourceManga,
      langCode: language,
      chapNum: index + 1,
      sortingIndex: index + 1,
    }));
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const { chapterId, sourceManga } = chapter;
    const { mangaId } = sourceManga;
    const { readUrl, pdfUrl } = await this.getBook(mangaId);

    if (chapterId === PDF_CHAPTER_ID) {
      if (!pdfUrl) throw new Error("This book is no longer available as a PDF");
      return {
        type: "file",
        format: "pdf",
        id: chapterId,
        mangaId,
        request: { url: pdfUrl, method: "GET" },
      };
    }

    if (!readUrl) throw new Error("This book can no longer be read online");
    const url = getPageUrl(readUrl, chapterId);
    const body = await makeRequest({ url, method: "GET" });

    return { type: "html", id: chapterId, mangaId, html: parseChapterHtml(body, url) };
  }

  private async getListedBooks(): Promise<Book[]> {
    return (await getCatalog()).filter(({ isListed }) => isListed);
  }

  private async getBook(mangaId: string): Promise<Book> {
    const book = (await getCatalog()).find((item) => item.mangaId === mangaId);
    if (!book) throw new Error("This book is no longer on OpenStax");

    return book;
  }
}

export const OpenStax = new OpenStaxExtension();
