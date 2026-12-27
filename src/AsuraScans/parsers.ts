// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ContentRating, type MangaInfo, type Tag } from "@paperback/types";
import * as cheerio from "cheerio/slim";

import { getShowLockedChapters, getSubtitles } from "./forms/settings";
import {
  NOVEL_ID_PREFIX,
  READING_STATUSES,
  STATUSES,
  TYPES,
  type ApiBookmark,
  type ApiChapter,
  type ApiChapterPages,
  type ApiGenre,
  type ApiList,
  type ApiNovelChapter,
  type ApiSeries,
  type ApiSeriesDetails,
  type Bookmark,
  type ParsedChapter,
  type ParsedSeries,
} from "./models";

function parseHtmlText(html: string): string {
  const $ = cheerio.load(html, null, false);
  $("br").replaceWith("\n");
  $("p").append("\n\n");

  return $.root()
    .text()
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseStatus(series: ApiSeries): string | undefined {
  // Novels are "complete" instead of "completed"
  const id = series.status === "complete" ? "completed" : series.status;

  return STATUSES.find((status) => status.id === id)?.title ?? (id || undefined);
}

// Some responses are wrapped in another object, depending on the server that answers
function parseSeriesDetails(body: string): ApiSeriesDetails {
  const response = JSON.parse(body) as ApiSeriesDetails | { data: ApiSeriesDetails };

  return "data" in response ? response.data : response;
}

function isLocked(chapter: ApiChapter): boolean {
  if (chapter.is_locked) return true;
  if (!chapter.is_premium) return false;

  // Responses can be an hour old, so they still have chapters as premium that became free
  return !chapter.early_access_until || new Date(chapter.early_access_until).getTime() > Date.now();
}

// Returns the newest chapter first
function parseChapterList(chapters: ApiChapter[] | null | undefined): ParsedChapter[] {
  const showLockedChapters = getShowLockedChapters();

  return (chapters ?? [])
    .filter((chapter) => showLockedChapters || !isLocked(chapter))
    .sort((a, b) => b.number - a.number)
    .map((chapter) => ({
      // The API uses the number in the URL of the chapter
      chapterId: chapter.number.toString(),
      chapNum: chapter.number,
      langCode: "en",
      title: `${isLocked(chapter) ? "🔒 " : ""}${chapter.title ?? ""}`.trim() || undefined,
      publishDate: chapter.published_at ? new Date(chapter.published_at) : undefined,
    }));
}

export function parseSeriesList(body: string): { series: ParsedSeries[]; total: number } {
  const { data, meta } = JSON.parse(body) as ApiList<ApiSeries>;
  const subtitles = getSubtitles();

  const series = (data ?? []).map((item): ParsedSeries => {
    const latestChapter = parseChapterList(item.latest_chapters ?? item.recent_chapters)[0];
    const chapterNumber = latestChapter?.chapNum ?? item.latest_chapter_number;
    const status = parseStatus(item);
    const rating = item.rating ? item.rating.toFixed(1) : undefined;

    return {
      slug: item.slug,
      title: item.title.trim(),
      subtitle:
        [
          subtitles.includes("chapter") && chapterNumber != null && `Chapter ${chapterNumber}`,
          subtitles.includes("rating") && rating && `★ ${rating}`,
          subtitles.includes("status") && status,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      imageUrl: item.cover || item.cover_url || "",
      bannerUrl: item.banner || item.banner_url || undefined,
      synopsis: parseHtmlText(item.description ?? ""),
      status,
      rating,
      latestChapter,
      updateDate: item.last_chapter_at ? new Date(item.last_chapter_at) : undefined,
    };
  });

  return { series, total: meta?.total ?? 0 };
}

export function parseGenres(body: string): Tag[] {
  const { data } = JSON.parse(body) as ApiList<ApiGenre>;

  return (data ?? []).map((genre) => ({ id: genre.slug, title: genre.name }));
}

export function parseSeriesId(body: string): number {
  return parseSeriesDetails(body).series.id;
}

export function parseMangaInfo(body: string): MangaInfo {
  const {
    series,
    linked_novel: linkedNovel,
    recommended_series: recommendedSeries,
  } = parseSeriesDetails(body);

  const primaryTitle = series.title.trim();
  if (!primaryTitle) throw new Error("No title found for the series");

  // Some series only have their other titles as text, split by dots or by blank space
  const secondaryTitles =
    series.alt_titles ?? (series.alternative_titles ?? "").split(/•|\n|\s{2,}/);
  const bookmarkCount = series.bookmark_count ?? series.bookmarks;

  return {
    primaryTitle,
    secondaryTitles: secondaryTitles.map((title) => title.trim()).filter((title) => title !== ""),
    thumbnailUrl: series.cover || series.cover_url || "",
    bannerUrl: series.banner || series.banner_url || undefined,
    synopsis: parseHtmlText(series.description ?? ""),
    contentRating: ContentRating.EVERYONE,
    status: parseStatus(series),
    author: series.author || undefined,
    artist: series.artist || undefined,
    // The API rates out of 10, while the app expects a fraction
    rating: series.rating ? series.rating / 10 : undefined,
    tagGroups: [
      {
        id: "genres",
        title: "Genres",
        tags: (series.genres ?? []).map((genre) =>
          typeof genre === "string"
            ? { id: genre.toLowerCase().replaceAll(" ", "-"), title: genre }
            : { id: genre.slug, title: genre.name },
        ),
      },
    ],
    additionalInfo: {
      ...(series.type && {
        Type: TYPES.find((type) => type.id === series.type)?.title ?? series.type,
      }),
      ...(series.popularity_rank && { Rank: `#${series.popularity_rank}` }),
      ...(bookmarkCount && { Bookmarks: bookmarkCount.toString() }),
      ...(series.release_year && { Released: series.release_year.toString() }),
      ...(series.release_schedule && { Schedule: series.release_schedule }),
    },
    extras: [
      {
        type: "relation" as const,
        id: "novel",
        title: "Novel",
        items: (linkedNovel ? [linkedNovel] : []).map((novel) => ({
          id: NOVEL_ID_PREFIX + novel.slug,
          title: novel.title.trim(),
          imageUrl: novel.cover_url || series.cover || series.cover_url || "",
        })),
      },
      {
        type: "relation" as const,
        id: "recommended",
        title: "Recommended",
        items: (recommendedSeries ?? []).map((recommendation) => ({
          id: recommendation.slug,
          title: recommendation.title.trim(),
          imageUrl: recommendation.cover || recommendation.cover_url || "",
        })),
      },
    ].filter((section) => section.items.length > 0),
  };
}

export function parseChapters(body: string): ParsedChapter[] {
  const { data } = JSON.parse(body) as ApiList<ApiChapter>;

  return parseChapterList(data);
}

export function parseNovelChapters(body: string): ParsedChapter[] {
  return parseChapterList(parseSeriesDetails(body).chapters);
}

export function parseIsLocked(body: string): boolean {
  const response = JSON.parse(body) as ApiNovelChapter | { data: ApiChapterPages };

  return "data" in response ? response.data.is_locked : response.is_locked;
}

export function parseChapterPages(body: string): string[] {
  const { data } = JSON.parse(body) as { data: ApiChapterPages };
  if (data.is_locked) {
    const unlockTime = data.unlock_time && new Date(data.unlock_time).toLocaleString();
    throw new Error(
      `This chapter is in early access${unlockTime ? ` until ${unlockTime}` : ""}. Sign in with an account that has access to read it now`,
    );
  }

  const pages = (data.chapter.pages ?? []).map(
    ({ url, tiles, tile_cols: columns, tile_rows: rows }) =>
      // The interceptor needs these to unscramble the image once the app loads it
      tiles?.length ? `${url}#tiles=${[columns ?? 4, rows ?? 5, ...tiles].join(",")}` : url,
  );
  if (pages.length === 0) throw new Error("No pages found for the chapter");

  return pages;
}

export function parseNovelChapterHtml(body: string): string {
  const chapter = JSON.parse(body) as ApiNovelChapter;
  if (chapter.is_locked) {
    throw new Error(
      "This chapter is paid. Buy it on the website, and sign in with the same account to read it",
    );
  }
  if (!chapter.content_html) throw new Error("No text found for the chapter");

  // The reader only accepts valid XHTML
  const content = cheerio.load(chapter.content_html, null, false).html({ xml: true });

  return `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${content}</body></html>`;
}

export function parseBookmarks(body: string): Bookmark[] {
  const { data } = JSON.parse(body) as ApiList<ApiBookmark>;

  return (data ?? []).map((bookmark) => ({
    slug: bookmark.series.slug,
    seriesId: bookmark.series.id,
    isSaved: true,
    // The form can only show statuses that it knows
    status: READING_STATUSES.some(({ id }) => id === bookmark.status) ? bookmark.status : "reading",
    lastReadChapter: bookmark.last_read_chapter ?? 0,
    lastReadDate: bookmark.last_read_at ? new Date(bookmark.last_read_at) : undefined,
  }));
}
