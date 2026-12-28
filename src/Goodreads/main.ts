// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DiscoverSectionType,
  type AdvancedSearchForm,
  type ChapterReadActionQueueProcessingResult,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type ManagedCollection,
  type ManagedCollectionChange,
  type ManagedCollectionChangeFailure,
  type ManagedCollectionItems,
  type MangaInfoExtra,
  type MangaProgress,
  type PagedResults,
  type Request,
  type SearchQuery,
  type SearchResultItem,
  type SourceManga,
  type TrackedMangaChapterReadAction,
} from "@paperback/types";

import { getSignedInName, getTrackVolumes, ProgressForm, SearchForm, SettingsForm } from "./forms";
import {
  DEFAULT_GENRE,
  DOMAIN,
  GENRES,
  MOST_READ_LIST,
  WANT_TO_READ_SHELF,
  type PageMetadata,
  type SearchMetadata,
} from "./models";
import { mainInterceptor, mainRateLimiter, makeRequest, sessionInterceptor } from "./network";
import { parseBookList, parseMangaDetails, parseSearchResults } from "./parsers";
import type pbconfig from "./pbconfig";
import {
  applyCollectionChange,
  getBookStatus,
  getCollectionItems,
  getCollections,
  getLastReadChapter,
  loadSeries,
  loadShelfPage,
  saveLastReadChapter,
  syncReadChapters,
} from "./utils";

// Matches the end of titles such as "Berserk, Vol. 1" and "SPY×FAMILY 18"
const VOLUME_REGEX = /,?\s+(?:vol(?:ume|\.)?\s*\d.*|\d+)$/i;

const SERIES_SECONDS = 20;

export class GoodreadsExtension implements ExtensionImpl<typeof pbconfig> {
  async initialise(): Promise<void> {
    mainRateLimiter.registerInterceptor();
    mainInterceptor.registerInterceptor();
    sessionInterceptor.registerInterceptor();
  }

  async cloudflareBypassCompleted(_request: Request, cookies: Cookie[]): Promise<void> {
    sessionInterceptor.addBotCheckCookies(cookies);
  }

  async getSettingsForm(): Promise<Form> {
    return new SettingsForm();
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    const { featured, prominentCarousel, simpleCarousel, genres } = DiscoverSectionType;

    // Except for the shelf and genres, the IDs match the paths of the lists on the website
    return [
      { id: MOST_READ_LIST, title: "Most Read This Week", type: featured },
      ...(getSignedInName() === undefined
        ? []
        : [{ id: WANT_TO_READ_SHELF, title: "Your Want to Read Shelf", type: simpleCarousel }]),
      { id: "genres/new_releases/manga", title: "New Releases", type: simpleCarousel },
      { id: "list/show/103681", title: "Best Webtoons", type: simpleCarousel },
      { id: "list/show/7512", title: "Best Manga of All Time", type: prominentCarousel },
      { id: "list/show/5168", title: "Best Shounen", type: simpleCarousel },
      { id: "list/show/1764", title: "Favorite Shoujo", type: simpleCarousel },
      { id: "list/show/19480", title: "Great Seinen", type: simpleCarousel },
      { id: "genres", title: "Genres", type: genres },
    ];
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    if (section.type === DiscoverSectionType.genres) {
      return {
        items: GENRES.map(({ id, title }) => ({
          type: "genresCarouselItem",
          name: title,
          searchQuery: { title: "", metadata: { genre: id } },
        })),
      };
    }

    const page = metadata?.page ?? 1;
    // The app doesn't accept undefined as metadata
    const nextPage = { metadata: { page: page + 1 } };

    if (section.id === WANT_TO_READ_SHELF) {
      const { items, hasNextPage } = await loadShelfPage(section.id, page);
      return {
        items: items.map(({ mangaId, mangaInfo }) => ({
          type: "simpleCarouselItem",
          mangaId,
          title: mangaInfo.primaryTitle,
          subtitle: mangaInfo.author,
          imageUrl: mangaInfo.thumbnailUrl,
          contentRating: mangaInfo.contentRating,
        })),
        ...(hasNextPage && nextPage),
      };
    }

    const body = await makeRequest({ url: `${DOMAIN}/${section.id}?page=${page}`, method: "GET" });
    const { items, hasNextPage } = parseBookList(body);

    // The type of the section isn't reliable here, as the app turns the 0 of featured into false
    if (section.id === MOST_READ_LIST) {
      // Popular series take up several places in a row, which hides other series
      const series = new Set<string>();
      const firstVolumes = items.filter(({ title }) => {
        const name = title.replace(VOLUME_REGEX, "");
        return !series.has(name) && series.add(name);
      });
      return {
        items: firstVolumes.map((book) => ({
          type: "featuredCarouselItem",
          mangaId: book.mangaId,
          title: book.title,
          supertitle: book.author,
          summary: book.summary,
          imageUrl: book.imageUrl,
          contentRating: book.contentRating,
          infoItems:
            book.averageRating && book.ratingsCount
              ? [
                  { symbol: "star", text: book.averageRating },
                  { symbol: "person.2", text: `${book.ratingsCount} ratings` },
                ]
              : undefined,
        })),
        ...(hasNextPage && nextPage),
      };
    }

    return {
      items: items.map((book) => ({
        ...book,
        type:
          section.type === DiscoverSectionType.prominentCarousel
            ? "prominentCarouselItem"
            : "simpleCarouselItem",
      })),
      ...(hasNextPage && nextPage),
    };
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<AdvancedSearchForm> {
    return new SearchForm(query.metadata);
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<SearchResultItem>> {
    const title = query.title.trim();
    if (title) {
      // The search page itself refuses requests from apps, unlike the suggestions of its search bar
      const body = await makeRequest({
        url: `${DOMAIN}/book/auto_complete?format=json&q=${encodeURIComponent(title)}`,
        method: "GET",
      });
      return { items: parseSearchResults(body) };
    }

    const page = metadata?.page ?? 1;
    const genre = query.metadata?.genre ?? DEFAULT_GENRE;
    const body = await makeRequest({
      url: `${DOMAIN}/shelf/show/${genre}?page=${page}`,
      method: "GET",
    });
    const { items, hasNextPage } = parseBookList(body);

    return { items, ...(hasNextPage && { metadata: { page: page + 1 } }) };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const body = await makeRequest({ url: `${DOMAIN}/book/show/${mangaId}`, method: "GET" });
    const { mangaInfo, seriesUrl } = parseMangaDetails(body);
    if (!seriesUrl) return { mangaId, mangaInfo };

    // The rest of the details, and linking the title, shouldn't have to wait for a slow series
    const volumes = await Promise.race([
      loadSeries(seriesUrl).catch(() => []),
      Application.sleep(SERIES_SECONDS).then(() => []),
    ]);
    const otherVolumes = volumes.filter((volume) => volume.mangaId !== mangaId);
    if (otherVolumes.length === 0) return { mangaId, mangaInfo };

    const seriesSection: MangaInfoExtra = {
      type: "relation",
      id: "series",
      title: "In This Series",
      items: otherVolumes.map(({ mangaId: id, title, imageUrl, number }) => ({
        id,
        title,
        imageUrl,
        subtitle: number === undefined ? undefined : `Volume ${number}`,
      })),
    };
    return {
      mangaId,
      mangaInfo: { ...mangaInfo, extras: [seriesSection, ...(mangaInfo.extras ?? [])] },
    };
  }

  async getMangaProgressManagementForm(sourceManga: SourceManga): Promise<Form> {
    return new ProgressForm(sourceManga.mangaId);
  }

  async getMangaProgress(sourceManga: SourceManga): Promise<MangaProgress | undefined> {
    const lastRead = getLastReadChapter(sourceManga.mangaId);
    // The app can't handle errors here, and the last read chapter is known without the website
    const status = await getBookStatus(sourceManga.mangaId).catch((error: unknown) => {
      console.error(`Failed to load the shelf of ${sourceManga.mangaId}: ${String(error)}`);
      return undefined;
    });
    if (!status?.shelf && !lastRead) return undefined;

    const chapNum = lastRead?.chapter ?? 0;
    return {
      sourceManga,
      lastReadChapter: {
        chapterId: String(chapNum),
        sourceManga,
        langCode: "unknown",
        chapNum,
        volume: lastRead?.volume,
      },
      lastReadTime: lastRead && new Date(lastRead.time),
      userRating: status?.rating || undefined,
    };
  }

  async processChapterReadActionQueue(
    actions: TrackedMangaChapterReadAction[],
  ): Promise<ChapterReadActionQueueProcessingResult> {
    const result: ChapterReadActionQueueProcessingResult = { successfulItems: [], failedItems: [] };
    // Actions that are in neither list stay in the queue until the user signs in
    if (getSignedInName() === undefined) return result;

    for (const mangaId of new Set(actions.map(({ sourceManga }) => sourceManga.mangaId))) {
      const titleActions = actions.filter(({ sourceManga }) => sourceManga.mangaId === mangaId);
      const ids = titleActions.map(({ id }) => id);
      try {
        await syncReadChapters(mangaId, titleActions, getTrackVolumes());
        saveLastReadChapter(mangaId, titleActions);
        result.successfulItems.push(...ids);
      } catch (error) {
        // The app only learns which actions failed, so the reason is only visible in its log
        console.error(`Failed to sync ${mangaId}: ${String(error)}`);
        result.failedItems.push(...ids);
      }
    }
    return result;
  }

  async getManagedCollections(): Promise<ManagedCollection[]> {
    return getCollections();
  }

  async getManagedCollectionItems(
    collections: ManagedCollection[],
  ): Promise<ManagedCollectionItems[]> {
    const results: ManagedCollectionItems[] = [];
    for (const collection of collections) {
      results.push({ collectionId: collection.id, items: await getCollectionItems(collection) });
    }
    return results;
  }

  async applyManagedCollectionChanges(
    changes: ManagedCollectionChange[],
  ): Promise<ManagedCollectionChangeFailure[]> {
    const failures: ManagedCollectionChangeFailure[] = [];
    for (const change of changes) {
      try {
        await applyCollectionChange(change);
      } catch (error) {
        failures.push({ changeId: change.id, reason: String(error) });
      }
    }
    return failures;
  }
}

export const Goodreads = new GoodreadsExtension();
