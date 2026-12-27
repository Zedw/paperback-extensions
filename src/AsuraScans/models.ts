// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DiscoverSectionType,
  type Chapter,
  type DiscoverSection,
  type SortingOption,
  type Tag,
} from "@paperback/types";

export const DOMAIN = "https://asurascans.com";
export const API = "https://api.asurascans.com/api";

// The cookies of Cloudflare, like cf_clearance, __cf_bm, and _cfuvid
export const CLOUDFLARE_COOKIE = /^_{0,2}cf/;

export const DAY = 24 * 60 * 60 * 1000;
export const RESPONSE_LIFETIME = 60 * 1000;

// Comics use their slug as ID. Novels can have the same slug as their comic, so they get a prefix.
export const NOVEL_ID_PREFIX = "novel:";

export const PAGE_SIZE = 20;
// The most series the API returns at once
export const MAX_PAGE_SIZE = 50;

export const FORMATS: Tag[] = [
  { id: "comic", title: "Comics" },
  { id: "novel", title: "Novels" },
];

export const STATUSES: Tag[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "Hiatus" },
  { id: "dropped", title: "Dropped" },
  { id: "axed", title: "Axed" },
];

export const TYPES: Tag[] = [
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  // The name on the website
  { id: "manga", title: "Mangatoon" },
];

export const READING_STATUSES: Tag[] = [
  { id: "reading", title: "Reading" },
  { id: "completed", title: "Completed" },
  { id: "on_hold", title: "On Hold" },
  { id: "dropped", title: "Dropped" },
  { id: "plan_to_read", title: "Plan to Read" },
];

export type AsuraSortingOption = SortingOption & {
  sort: string;
  order: "asc" | "desc";
};

// The API sorts by relevance when it gets a title without a sorting option
export const RELEVANCE_SORTING_OPTION: SortingOption = { id: "relevance", label: "Best Match" };

export const SORTING_OPTIONS: AsuraSortingOption[] = [
  { id: "latest", label: "Latest Update", sort: "latest", order: "desc" },
  { id: "popular", label: "Most Popular", sort: "popular", order: "desc" },
  { id: "rating", label: "Highest Rated", sort: "rating", order: "desc" },
  { id: "rating-asc", label: "Lowest Rated", sort: "rating", order: "asc" },
  { id: "newest", label: "Newest", sort: "newest", order: "desc" },
  { id: "newest-asc", label: "Oldest", sort: "newest", order: "asc" },
  { id: "title", label: "A-Z", sort: "title", order: "asc" },
  { id: "title-desc", label: "Z-A", sort: "title", order: "desc" },
];

export const SUBTITLES: Tag[] = [
  { id: "chapter", title: "Latest Chapter" },
  { id: "rating", title: "Rating" },
  { id: "status", title: "Status" },
];

export type HomeRow = DiscoverSection & {
  // The list of the API to show. Rows without one contain search filters instead.
  path?: string;
  isNovel?: boolean;
  isHidden?: boolean;
};

// All rows of the home screen in their default order, which can be changed in the settings
export const HOME_ROWS: HomeRow[] = [
  {
    id: "popular",
    title: "Most Popular",
    type: DiscoverSectionType.featured,
    path: "series?sort=popular&order=desc",
  },
  {
    id: "latest",
    title: "Latest Updates",
    type: DiscoverSectionType.chapterUpdates,
    path: "series?sort=latest&order=desc",
  },
  {
    id: "trending-day",
    title: "Trending Today",
    type: DiscoverSectionType.prominentCarousel,
    path: "trending/daily",
  },
  {
    id: "trending-week",
    title: "Trending This Week",
    type: DiscoverSectionType.simpleCarousel,
    path: "trending/week",
    isHidden: true,
  },
  {
    id: "trending-month",
    title: "Trending This Month",
    type: DiscoverSectionType.simpleCarousel,
    path: "trending/month",
    isHidden: true,
  },
  {
    id: "most-viewed",
    title: "Most Viewed",
    type: DiscoverSectionType.simpleCarousel,
    path: "trending/all",
    isHidden: true,
  },
  {
    id: "newest",
    title: "New Series",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=newest&order=desc",
  },
  {
    id: "rating",
    title: "Highest Rated",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=rating&order=desc",
    isHidden: true,
  },
  {
    id: "ongoing",
    title: "Ongoing",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=popular&order=desc&status=ongoing",
    isHidden: true,
  },
  {
    id: "completed",
    title: "Completed",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=popular&order=desc&status=completed",
    isHidden: true,
  },
  {
    id: "hiatus",
    title: "On Hiatus",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=popular&order=desc&status=hiatus",
    isHidden: true,
  },
  {
    id: "dropped",
    title: "Dropped",
    type: DiscoverSectionType.simpleCarousel,
    path: "series?sort=popular&order=desc&status=dropped",
    isHidden: true,
  },
  {
    id: "novels-latest",
    title: "Latest Novel Updates",
    type: DiscoverSectionType.chapterUpdates,
    path: "novel-series?sort=latest&order=desc",
    isNovel: true,
  },
  {
    id: "novels-week",
    title: "Novels Popular This Week",
    type: DiscoverSectionType.simpleCarousel,
    path: "novel-series?sort=popular&order=desc&period=week",
    isNovel: true,
    isHidden: true,
  },
  {
    id: "novels-popular",
    title: "Most Popular Novels",
    type: DiscoverSectionType.simpleCarousel,
    path: "novel-series?sort=popular&order=desc",
    isNovel: true,
    isHidden: true,
  },
  { id: "genres", title: "Genres", type: DiscoverSectionType.genres },
  { id: "types", title: "Types", type: DiscoverSectionType.genres },
  { id: "statuses", title: "Status", type: DiscoverSectionType.genres, isHidden: true },
];

// Only what the user can change is saved, so changes to the titles and paths still apply
export type SavedHomeRow = {
  id: string;
  type: DiscoverSectionType;
  isHidden: boolean;
};

export const LAYOUTS: { type: DiscoverSectionType; title: string }[] = [
  { type: DiscoverSectionType.featured, title: "Featured" },
  { type: DiscoverSectionType.prominentCarousel, title: "Large Covers" },
  { type: DiscoverSectionType.simpleCarousel, title: "Small Covers" },
  { type: DiscoverSectionType.chapterUpdates, title: "Chapter Updates" },
];

export type SearchMetadata = {
  format?: string;
  genres?: string[];
  status?: string;
  type?: string;
  author?: string;
  artist?: string;
  minChapters?: number;
};

export type PageMetadata = {
  offset: number;
};

export type ParsedSeries = {
  slug: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  bannerUrl?: string;
  synopsis: string;
  status?: string;
  rating?: string;
  latestChapter?: ParsedChapter;
  updateDate?: Date;
};

export type ParsedChapter = Omit<Chapter, "sourceManga">;

export type Bookmark = {
  slug: string;
  seriesId: number;
  // Whether the account already has the bookmark
  isSaved: boolean;
  status: string;
  lastReadChapter: number;
  lastReadDate?: Date;
};

// The responses of the API. Empty values are either left out or null. Comics and novels have
// different names for some of the same values.

export type ApiGenre = {
  name: string;
  slug: string;
};

export type ApiChapter = {
  number: number;
  title?: string | null;
  published_at?: string | null;
  // Early access chapters of comics
  is_premium?: boolean;
  early_access_until?: string | null;
  // Paid chapters of novels
  is_locked?: boolean;
};

export type ApiSeries = {
  id: number;
  slug: string;
  title: string;
  cover?: string | null;
  cover_url?: string | null;
  banner?: string | null;
  banner_url?: string | null;
  description?: string | null;
  alt_titles?: string[] | null;
  alternative_titles?: string | null;
  status?: string | null;
  type?: string | null;
  author?: string | null;
  artist?: string | null;
  // Novels only have the names of their genres
  genres?: (ApiGenre | string)[] | null;
  rating?: number | null;
  popularity_rank?: number | null;
  bookmark_count?: number | null;
  bookmarks?: number | null;
  release_year?: number | null;
  release_schedule?: string | null;
  last_chapter_at?: string | null;
  latest_chapter_number?: number | null;
  latest_chapters?: ApiChapter[] | null;
  recent_chapters?: ApiChapter[] | null;
};

export type ApiList<T> = {
  data: T[] | null;
  meta?: { total: number } | null;
};

export type ApiSeriesDetails = {
  series: ApiSeries;
  linked_novel?: ApiSeries | null;
  recommended_series?: ApiSeries[] | null;
  // Only novels have their chapters here
  chapters?: ApiChapter[] | null;
};

export type ApiChapterPages = {
  is_locked: boolean;
  unlock_time?: string | null;
  chapter: { pages?: ApiPage[] | null };
};

export type ApiPage = {
  url: string;
  // Only scrambled pages have these. The tile at each index belongs at the position in the list.
  tiles?: number[] | null;
  tile_cols?: number | null;
  tile_rows?: number | null;
};

export type ApiNovelChapter = {
  is_locked: boolean;
  content_html?: string | null;
};

export type ApiBookmark = {
  series: { id: number; slug: string };
  status: string;
  last_read_chapter?: number | null;
  last_read_at?: string | null;
};

export type ApiSession = {
  access_token: string;
  refresh_token: string;
  expires_at: string;
};
