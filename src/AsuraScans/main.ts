// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ContentRating,
  DiscoverSectionType,
  URL,
  type AdvancedSearchForm,
  type Chapter,
  type ChapterDetails,
  type ChapterReadActionQueueProcessingResult,
  type Cookie,
  type DiscoverSection,
  type DiscoverSectionItem,
  type ExtensionImpl,
  type Form,
  type MangaProgress,
  type PagedResults,
  type Request,
  type SearchQuery,
  type SearchResultItem,
  type SortingOption,
  type SourceManga,
  type TrackedMangaChapterReadAction,
  type UpdateManager,
} from "@paperback/types";

import { getHomeRows } from "./forms/homeRows";
import { ProgressForm } from "./forms/progress";
import { SearchForm } from "./forms/search";
import {
  getDefaultSorting,
  getShowNovels,
  getSkippedStatuses,
  getUnreadLimit,
  SettingsForm,
} from "./forms/settings";
import {
  API,
  CLOUDFLARE_COOKIE,
  DAY,
  DOMAIN,
  HOME_ROWS,
  MAX_PAGE_SIZE,
  NOVEL_ID_PREFIX,
  PAGE_SIZE,
  RELEVANCE_SORTING_OPTION,
  SORTING_OPTIONS,
  STATUSES,
  TYPES,
  type Bookmark,
  type PageMetadata,
  type ParsedChapter,
  type ParsedSeries,
  type SearchMetadata,
} from "./models";
import {
  cookieStorageInterceptor,
  getAccessToken,
  getSession,
  mainInterceptor,
  mainRateLimiter,
  makeRequest,
} from "./network";
import {
  parseBookmarks,
  parseChapterPages,
  parseChapters,
  parseGenres,
  parseIsLocked,
  parseMangaInfo,
  parseNovelChapterHtml,
  parseNovelChapters,
  parseSeriesId,
  parseSeriesList,
} from "./parsers";
import type pbconfig from "./pbconfig";

export class AsuraScansExtension implements ExtensionImpl<typeof pbconfig> {
  async initialise(): Promise<void> {
    mainRateLimiter.registerInterceptor();
    cookieStorageInterceptor.registerInterceptor();
    mainInterceptor.registerInterceptor();
  }

  async cloudflareBypassCompleted(
    _request: Request,
    cookies: Cookie[],
    _localStorage: Record<string, string>,
  ): Promise<void> {
    // The page can also have the cookies of an account, which are not needed
    for (const cookie of cookies) {
      if (CLOUDFLARE_COOKIE.test(cookie.name)) cookieStorageInterceptor.setCookie(cookie);
    }
  }

  async getSettingsForm(): Promise<Form> {
    return new SettingsForm();
  }

  async getDiscoverSections(): Promise<DiscoverSection[]> {
    return getHomeRows()
      .filter((row) => !row.isHidden && (!row.isNovel || getShowNovels()))
      .map(({ id, title, type }) => ({ id, title, type }));
  }

  async getDiscoverSectionItems(
    section: DiscoverSection,
    metadata: PageMetadata | undefined,
  ): Promise<PagedResults<DiscoverSectionItem>> {
    let filters: { title: string; metadata: SearchMetadata }[] | undefined;
    if (section.id === "genres") {
      const body = await makeRequest({ url: `${API}/genres`, method: "GET" });
      filters = parseGenres(body).map(({ id, title }) => ({ title, metadata: { genres: [id] } }));
    } else if (section.id === "types") {
      filters = TYPES.map(({ id, title }) => ({ title, metadata: { type: id } }));
    } else if (section.id === "statuses") {
      filters = STATUSES.map(({ id, title }) => ({ title, metadata: { status: id } }));
    }
    if (filters) {
      return {
        items: filters.map(({ title, metadata: searchMetadata }) => ({
          type: "genresCarouselItem",
          name: title,
          searchQuery: { title: "", metadata: searchMetadata },
        })),
      };
    }

    const row = HOME_ROWS.find(({ id }) => id === section.id);
    if (!row?.path) throw new Error(`Unknown discover section ${section.id}`);

    const offset = metadata?.offset ?? 0;
    const url = new URL(`${API}/${row.path}`)
      .setQueryItem("limit", PAGE_SIZE.toString())
      .setQueryItem("offset", offset.toString());
    const body = await makeRequest({ url: url.toString(), method: "GET" });
    const { series, total } = parseSeriesList(body);

    return {
      items: series.flatMap((item): DiscoverSectionItem[] => {
        const mangaId = (row.isNovel ? NOVEL_ID_PREFIX : "") + item.slug;
        const { title, subtitle, imageUrl, latestChapter } = item;
        // The app blurs covers without a rating
        const contentRating = ContentRating.EVERYONE;

        // The app can turn 0 into false, which is the type of featured rows
        switch (Number(section.type)) {
          case DiscoverSectionType.featured:
            return [
              {
                type: "featuredCarouselItem",
                mangaId,
                title,
                imageUrl: item.bannerUrl ?? imageUrl,
                contentRating,
                supertitle: item.status,
                summary: item.synopsis,
                infoItems: item.rating ? [{ symbol: "star.fill", text: item.rating }] : undefined,
              },
            ];
          case DiscoverSectionType.prominentCarousel:
            return [
              { type: "prominentCarouselItem", mangaId, title, subtitle, imageUrl, contentRating },
            ];
          case DiscoverSectionType.chapterUpdates:
            // These items open a chapter, so series that only have locked ones are left out
            if (!latestChapter) return [];
            return [
              {
                type: "chapterUpdatesCarouselItem",
                mangaId,
                title,
                imageUrl,
                contentRating,
                chapterId: latestChapter.chapterId,
                subtitle: `Chapter ${latestChapter.chapNum}`,
                publishDate: latestChapter.publishDate,
              },
            ];
          default:
            return [
              { type: "simpleCarouselItem", mangaId, title, subtitle, imageUrl, contentRating },
            ];
        }
      }),
      // The app doesn't accept undefined as metadata
      ...(offset + PAGE_SIZE < total && { metadata: { offset: offset + PAGE_SIZE } }),
    };
  }

  async getSortingOptions(query: SearchQuery<SearchMetadata>): Promise<SortingOption[]> {
    // The app selects the first option by default
    const defaultSorting = getDefaultSorting();
    const options = [
      ...SORTING_OPTIONS.filter(({ id }) => id === defaultSorting),
      ...SORTING_OPTIONS.filter(({ id }) => id !== defaultSorting),
    ];

    return query.title.trim() ? [RELEVANCE_SORTING_OPTION, ...options] : options;
  }

  async getAdvancedSearchForm(query: SearchQuery<SearchMetadata>): Promise<AdvancedSearchForm> {
    const body = await makeRequest({ url: `${API}/genres`, method: "GET" });

    return new SearchForm(query.metadata, parseGenres(body));
  }

  async getSearchResults(
    query: SearchQuery<SearchMetadata>,
    metadata: PageMetadata | undefined,
    sortingOption: SortingOption | undefined,
  ): Promise<PagedResults<SearchResultItem>> {
    const title = query.title.trim();
    const { format, genres, status, type, author, artist, minChapters } = query.metadata ?? {};
    const offset = metadata?.offset ?? 0;
    const sorting = SORTING_OPTIONS.find(({ id }) => id === sortingOption?.id);

    // Novels are a separate list. Someone looking for a title wants to find both, while mixing
    // them would break the order when browsing. They don't have a type or an artist.
    const includesNovels = title !== "" && !type && !artist && getShowNovels();
    const formats = format ? [format] : includesNovels ? ["comic", "novel"] : ["comic"];

    const results = await Promise.all(
      formats.map(async (resultFormat) => {
        const isNovel = resultFormat === "novel";
        const url = new URL(API)
          .addPathComponent(isNovel ? "novel-series" : "series")
          .setQueryItem("limit", PAGE_SIZE.toString())
          .setQueryItem("offset", offset.toString());
        if (title) url.setQueryItem("search", title);
        if (genres?.length) url.setQueryItem("genres", genres.join(","));
        if (status) url.setQueryItem("status", status);
        if (author?.trim()) url.setQueryItem("author", author.trim());
        if (minChapters) url.setQueryItem("min_chapters", minChapters.toString());
        if (type && !isNovel) url.setQueryItem("type", type);
        if (artist?.trim() && !isNovel) url.setQueryItem("artist", artist.trim());
        if (sorting) url.setQueryItem("sort", sorting.sort).setQueryItem("order", sorting.order);

        const body = await makeRequest({ url: url.toString(), method: "GET" });
        const { series, total } = parseSeriesList(body);

        return {
          items: series.map((item) => ({
            mangaId: (isNovel ? NOVEL_ID_PREFIX : "") + item.slug,
            title: item.title,
            subtitle: isNovel
              ? ["Novel", item.subtitle].filter(Boolean).join(" · ")
              : item.subtitle,
            imageUrl: item.imageUrl,
            // The app blurs covers without a rating
            contentRating: ContentRating.EVERYONE,
          })),
          hasNextPage: offset + PAGE_SIZE < total,
        };
      }),
    );

    return {
      items: results.flatMap(({ items }) => items),
      ...(results.some(({ hasNextPage }) => hasNextPage) && {
        metadata: { offset: offset + PAGE_SIZE },
      }),
    };
  }

  async getMangaDetails(mangaId: string): Promise<SourceManga> {
    const isNovel = mangaId.startsWith(NOVEL_ID_PREFIX);
    const slug = isNovel ? mangaId.slice(NOVEL_ID_PREFIX.length) : mangaId;
    const body = await makeRequest({
      url: `${API}/${isNovel ? "novel-series" : "series"}/${slug}`,
      method: "GET",
    });

    return {
      mangaId,
      mangaInfo: {
        ...parseMangaInfo(body),
        contentType: isNovel ? "novel" : "comic",
        isWebtoon: !isNovel,
        shareUrl: `${DOMAIN}/${isNovel ? "novels" : "comics"}/${slug}`,
      },
    };
  }

  async getChapters(sourceManga: SourceManga): Promise<Chapter[]> {
    const { mangaId } = sourceManga;
    let chapters: ParsedChapter[];
    if (mangaId.startsWith(NOVEL_ID_PREFIX)) {
      const slug = mangaId.slice(NOVEL_ID_PREFIX.length);
      const body = await makeRequest({ url: `${API}/novel-series/${slug}`, method: "GET" });
      chapters = parseNovelChapters(body);
    } else {
      const body = await makeRequest({ url: `${API}/series/${mangaId}/chapters`, method: "GET" });
      chapters = parseChapters(body);
    }

    // Library updates use this to skip titles without a new chapter. The oldest dates are only
    // needed for a month.
    const checkDates = Object.entries(this.getCheckDates()).filter(
      ([, checkDate]) => checkDate > Date.now() - 30 * DAY,
    );
    Application.setState(Object.fromEntries([...checkDates, [mangaId, Date.now()]]), "checkDates");

    return chapters.map((chapter) => ({ ...chapter, sourceManga }));
  }

  async getChapterDetails(chapter: Chapter): Promise<ChapterDetails> {
    const { chapterId, sourceManga } = chapter;
    const { mangaId } = sourceManga;

    if (mangaId.startsWith(NOVEL_ID_PREFIX)) {
      const slug = mangaId.slice(NOVEL_ID_PREFIX.length);
      const body = await this.getChapterBody(`${API}/novel-series/${slug}/chapter/${chapterId}`);

      return { type: "html", id: chapterId, mangaId, html: parseNovelChapterHtml(body) };
    }

    const body = await this.getChapterBody(`${API}/series/${mangaId}/chapters/${chapterId}`);

    return { id: chapterId, mangaId, pages: parseChapterPages(body) };
  }

  // The date of the last update that the app passes is not used. It is the same for the whole
  // library, so it says nothing about titles that failed, or were left out of that update.
  async processTitlesForUpdates(updateManager: UpdateManager): Promise<void> {
    const titles = updateManager.getQueuedItems();
    const checkDates = this.getCheckDates();

    // A comic without an update since its cutoff has no new chapter. The two days before the check
    // cover early access chapters, which are hidden until they become free after 6 hours, and
    // outdated responses. Every comic is still checked once a week, in case anything was missed.
    const cutoffs = new Map<string, number>();
    for (const { mangaId } of titles) {
      const checkDate = checkDates[mangaId];
      const isRecent = checkDate && checkDate > Date.now() - 7 * DAY && checkDate <= Date.now();
      if (isRecent && !mangaId.startsWith(NOVEL_ID_PREFIX)) {
        cutoffs.set(mangaId, checkDate - 2 * DAY);
      }
    }

    // The list starts with the latest updates, and is loaded until the oldest cutoff. That is only
    // worth it as long as it takes fewer requests than checking every comic. The pages overlap,
    // because a series moves to the next page when another one is updated in the meantime.
    const oldestCutoff = Math.min(...cutoffs.values());
    const updates = new Map<string, ParsedSeries>();
    let oldestListedDate = Infinity;
    for (let page = 0; page + 1 < cutoffs.size && oldestListedDate > oldestCutoff; page++) {
      const offset = page * (MAX_PAGE_SIZE - 5);
      const body = await makeRequest({
        url: `${API}/series?sort=latest&order=desc&limit=${MAX_PAGE_SIZE}&offset=${offset}`,
        method: "GET",
      });
      const { series } = parseSeriesList(body);
      if (series.length === 0) break;

      for (const item of series) updates.set(item.slug, item);
      oldestListedDate = series.at(-1)!.updateDate?.getTime() ?? oldestListedDate;
    }

    const skippedStatusIds = getSkippedStatuses();
    const skippedStatuses = STATUSES.filter(({ id }) => skippedStatusIds.includes(id)).map(
      ({ title }) => title,
    );
    const unreadLimit = getUnreadLimit();
    for (const { mangaId, mangaInfo, unreadChapterCount } of titles) {
      const cutoff = cutoffs.get(mangaId) ?? -Infinity;
      const update = updates.get(mangaId);
      // Pinned series are always listed, so being on the list doesn't mean that there is an update
      const isUpdated = (update?.updateDate?.getTime() ?? -Infinity) >= cutoff;
      const isUnchanged = !isUpdated && cutoff >= oldestListedDate;

      // The status is skipped only after a check in the last month, because a series can continue.
      // The last chapter of a completed series should also not be missed.
      const hasSkippedStatus =
        skippedStatuses.includes(update?.status ?? mangaInfo.status ?? "") &&
        (checkDates[mangaId] ?? 0) > Date.now() - 30 * DAY &&
        !(update && isUpdated);
      const hasUnreadChapters = unreadLimit > 0 && (unreadChapterCount ?? 0) >= unreadLimit;

      if (isUnchanged || hasSkippedStatus || hasUnreadChapters) {
        await updateManager.setUpdatePriority(mangaId, "skip");
      }
    }
  }

  async getMangaProgressManagementForm(sourceManga: SourceManga): Promise<Form> {
    const { mangaId } = sourceManga;
    if (mangaId.startsWith(NOVEL_ID_PREFIX)) {
      throw new Error("Only the progress of comics can be synced with Asura Scans");
    }

    return new ProgressForm(await this.getBookmark(sourceManga), (bookmark) =>
      this.saveBookmark(bookmark),
    );
  }

  async getMangaProgress(sourceManga: SourceManga): Promise<MangaProgress | undefined> {
    if (!getSession() || sourceManga.mangaId.startsWith(NOVEL_ID_PREFIX)) return undefined;

    let bookmark: Bookmark;
    try {
      bookmark = await this.getBookmark(sourceManga);
    } catch (error) {
      // The app can't handle errors here, and the comic can be read without its progress
      console.error(`Failed to load the progress of ${sourceManga.mangaId}: ${String(error)}`);
      return undefined;
    }
    if (!bookmark.lastReadChapter) return undefined;

    return {
      sourceManga,
      lastReadChapter: {
        chapterId: bookmark.lastReadChapter.toString(),
        chapNum: bookmark.lastReadChapter,
        langCode: "en",
        sourceManga,
      },
      lastReadTime: bookmark.lastReadDate,
    };
  }

  async processChapterReadActionQueue(
    actions: TrackedMangaChapterReadAction[],
  ): Promise<ChapterReadActionQueueProcessingResult> {
    const result: ChapterReadActionQueueProcessingResult = { successfulItems: [], failedItems: [] };
    // A bookmark only has the last read chapter, so a single request per comic is enough
    const mangaIds = new Set(actions.map(({ sourceManga }) => sourceManga.mangaId));
    for (const mangaId of mangaIds) {
      // The other actions stay in the queue until the user signs in again
      if (!getSession()) break;

      const mangaActions = actions.filter(({ sourceManga }) => sourceManga.mangaId === mangaId);
      const actionIds = mangaActions.map(({ id }) => id);
      try {
        if (mangaId.startsWith(NOVEL_ID_PREFIX)) {
          throw new Error("Only the progress of comics can be synced with Asura Scans");
        }

        const chapNum = Math.max(...mangaActions.map((action) => action.chapterNum));
        const bookmark = await this.getBookmark(mangaActions[0]!.sourceManga);
        if (bookmark.lastReadChapter < chapNum) {
          const status = bookmark.status === "plan_to_read" ? "reading" : bookmark.status;
          await this.saveBookmark({ ...bookmark, status, lastReadChapter: chapNum });
        }
        result.successfulItems.push(...actionIds);
      } catch (error) {
        console.error(`Failed to sync the progress of ${mangaId}: ${String(error)}`);
        result.failedItems.push(...actionIds);
      }
    }

    return result;
  }

  private async getChapterBody(url: string): Promise<string> {
    const body = await makeRequest({ url, method: "GET" });
    // Only locked chapters use the account, so problems with it never affect the free ones
    if (!parseIsLocked(body) || !getSession()) return body;

    return makeRequest({
      url,
      method: "GET",
      headers: { authorization: `Bearer ${await getAccessToken()}` },
    });
  }

  // Returns a new bookmark if the account has none for the comic
  private async getBookmark({ mangaId, mangaInfo }: SourceManga): Promise<Bookmark> {
    const bookmark = await this.findBookmark(mangaId, mangaInfo.primaryTitle);
    if (bookmark) return bookmark;

    // The comic may have another title by now. Its bookmark must not be replaced by a new one.
    const body = await makeRequest({ url: `${API}/series/${mangaId}`, method: "GET" });
    const { primaryTitle } = parseMangaInfo(body);
    const renamedBookmark =
      primaryTitle !== mangaInfo.primaryTitle
        ? await this.findBookmark(mangaId, primaryTitle)
        : undefined;

    return (
      renamedBookmark ?? {
        slug: mangaId,
        seriesId: parseSeriesId(body),
        isSaved: false,
        status: "reading",
        lastReadChapter: 0,
      }
    );
  }

  private async findBookmark(mangaId: string, title: string): Promise<Bookmark | undefined> {
    const url = new URL(API)
      .addPathComponent("me")
      .addPathComponent("bookmarks")
      .setQueryItem("search", title);
    const body = await makeRequest({
      url: url.toString(),
      method: "GET",
      headers: { authorization: `Bearer ${await getAccessToken()}` },
    });

    return parseBookmarks(body).find(({ slug }) => slug === mangaId);
  }

  private async saveBookmark(bookmark: Bookmark): Promise<void> {
    const url = `${API}/bookmarks/${bookmark.seriesId}`;
    // Only an existing bookmark can have progress
    if (!bookmark.isSaved) {
      await makeRequest({
        url,
        method: "POST",
        headers: { authorization: `Bearer ${await getAccessToken()}` },
      });
    }

    await makeRequest({
      url,
      method: "PUT",
      headers: {
        authorization: `Bearer ${await getAccessToken()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        status: bookmark.status,
        last_read_chapter: bookmark.lastReadChapter,
      }),
    });
  }

  // When the chapters of each title were last loaded
  private getCheckDates(): Record<string, number> {
    return (Application.getState("checkDates") as Record<string, number> | undefined) ?? {};
  }
}

export const AsuraScans = new AsuraScansExtension();
