// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SortingOption } from "@paperback/types";

export const DOMAIN = "https://openstax.org";

const FIELDS = [
  "_",
  "id",
  "title",
  "locale",
  "authors",
  "book_state",
  "book_subjects",
  "cover_url",
  "description",
  "license_url",
  "pdf_url",
  "promote_image",
  "publish_date",
  "webview_rex_link",
];

// The website only has about 130 books, so a single request is enough for all of their details
export const CATALOG_URL = `${DOMAIN}/apps/cms/api/v2/pages/?type=books.Book&limit=250&fields=${FIELDS.join(",")}`;
export const CATALOG_LIFETIME = 60 * 60 * 1000;

export const PAGE_SIZE = 20;

export const PDF_CHAPTER_ID = "pdf";

export const NEWEST_SECTION_ID = "newest";
export const SPANISH_SECTION_ID = "spanish";

export const LANGUAGES = [
  { id: "en", title: "English" },
  { id: "es", title: "Spanish" },
];

export const SORTING_OPTIONS: SortingOption[] = [
  { id: "title", label: "Title" },
  { id: "newest", label: "Newest" },
];

export type SearchMetadata = { subject?: string; language?: string };

export type PageMetadata = { offset: number };

export type ApiBook = {
  id: number;
  meta: { locale?: string };
  title: string;
  authors: { value: { name: string } }[] | null;
  book_state: string;
  book_subjects: { subject_name: string }[] | null;
  cover_url: string | null;
  description: string | null;
  license_url: string | null;
  pdf_url: string | null;
  promote_image: { meta: { download_url: string } } | null;
  publish_date: string | null;
  webview_rex_link: string | null;
};

// A part of the table of contents. Only the ones without other parts are pages.
export type ApiTocItem = {
  title: string;
  slug: string;
  toc_type?: string | null;
  toc_target_type?: string | null;
  contents?: ApiTocItem[];
};

export type ApiPageState = {
  content: { book: { title: string; license: { url: string }; tree: ApiTocItem } };
};

export type Book = {
  mangaId: string;
  title: string;
  // Retired books are no longer listed, but still open for someone who has them in their library
  isListed: boolean;
  language: string;
  authors: string[];
  subjects: string[];
  synopsis: string;
  coverUrl: string;
  bannerUrl?: string;
  license?: string;
  pdfUrl?: string;
  publishDate?: Date;
  // The first page of the online version
  readUrl?: string;
};
