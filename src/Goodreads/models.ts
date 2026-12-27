// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type ContentRating, type MangaInfo, type SourceManga } from "@paperback/types";

export const DOMAIN = "https://www.goodreads.com";

// The API of the website, which only answers requests with a token of a signed in account
export const API_URL =
  "https://kxbwmqov6jgg3daaamb744ycu4.appsync-api.us-east-1.amazonaws.com/graphql";

// The names of shelves that every account has
export const WANT_TO_READ_SHELF = "to-read";
export const CURRENTLY_READING_SHELF = "currently-reading";
export const READ_SHELF = "read";

// The path of the list on the website
export const MOST_READ_LIST = "genres/most_read/manga";

export const DEFAULT_GENRE = "manga";

// The IDs match the names of the public shelves on the website
export const GENRES = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "webtoon", title: "Webtoon" },
  { id: "comics", title: "Comics" },
  { id: "graphic-novels", title: "Graphic Novels" },
  { id: "light-novel", title: "Light Novel" },
  { id: "shounen", title: "Shounen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "seinen", title: "Seinen" },
  { id: "josei", title: "Josei" },
  { id: "yaoi", title: "Yaoi" },
  { id: "yuri", title: "Yuri" },
  { id: "isekai", title: "Isekai" },
  { id: "slice-of-life", title: "Slice of Life" },
  { id: "fantasy-manga", title: "Fantasy Manga" },
  { id: "horror-manga", title: "Horror Manga" },
  { id: "romance-manga", title: "Romance Manga" },
  { id: "sports-manga", title: "Sports Manga" },
];

export type SearchMetadata = {
  genre?: string;
};

export type PageMetadata = {
  page: number;
};

export type AccountToken = {
  value: string;
  userId: string;
  lifetimeSeconds: number;
};

export type ParsedBook = {
  mangaId: string;
  title: string;
  subtitle?: string;
  author?: string;
  imageUrl: string;
  contentRating: ContentRating;
  // Not every list has the rest
  summary?: string;
  averageRating?: string;
  ratingsCount?: string;
};

export type ParsedBookList = {
  items: ParsedBook[];
  hasNextPage: boolean;
};

export type ParsedMangaDetails = {
  mangaInfo: MangaInfo;
  seriesUrl?: string;
};

export type Volume = {
  mangaId: string;
  title: string;
  imageUrl: string;
  // Missing for extras and omnibuses, which don't match a single volume
  number?: number;
};

export type ParsedSeries = {
  volumes: Volume[];
  hasNextPage: boolean;
};

// How a book is saved in the account
export type BookStatus = {
  // The ID the API uses, which differs from the one in the URLs of the website
  bookId: string;
  // The IDs of the shelf and tags
  shelf?: string;
  tags: string[];
  // In stars, 0 without a rating
  rating: number;
};

// Goodreads calls shelves that a book can be on next to others tags
export type Shelf = {
  // The name, encoded because the app only accepts some symbols in IDs
  id: string;
  title: string;
};

export type ParsedShelves = {
  shelves: Shelf[];
  nextPageToken?: string;
};

export type ParsedShelfItems = {
  items: SourceManga[];
  hasNextPage: boolean;
};

// Goodreads doesn't know chapters, so the last read one is saved in the app
export type LastReadChapter = {
  chapter: number;
  volume?: number;
  time: number;
};

export type SearchResponse = {
  bookId: string;
  bookTitleBare: string;
  imageUrl: string;
  author: { name: string };
}[];

export type ApiReference = {
  __ref: string;
};

// The data of a details page, in which objects refer to each other by their key
export type DetailsPageData = {
  props: { pageProps: { apolloState: Record<string, unknown> } };
};

export type DetailsPageBook = {
  id: string;
  legacyId: number;
  webUrl: string;
  title: string;
  imageUrl: string | null;
  'description({"stripped":true})': string | null;
  primaryContributorEdge: DetailsPageContributor | null;
  secondaryContributorEdges: DetailsPageContributor[];
  bookSeries: { userPosition: string | null; series: ApiReference }[];
  bookGenres: { genre: { name: string; webUrl: string } }[];
  details: {
    format: string | null;
    numPages: number | null;
    publicationTime: number | null;
    publisher: string | null;
    isbn13: string | null;
    language: { name: string } | null;
  } | null;
  work: ApiReference;
  viewerShelving: ApiReference | null;
};

export type DetailsPageContributor = {
  node: ApiReference;
  role: string;
};

export type DetailsPagePerson = {
  name: string;
  profileImageUrl?: string | null;
};

export type DetailsPageSeries = {
  title: string;
  webUrl: string;
};

export type DetailsPageWork = {
  details: { originalTitle: string | null } | null;
  stats: { averageRating: number | null; ratingsCount: number | null } | null;
  // A book is an edition of a work, and the account may have saved another edition
  viewerShelvings: ApiReference[] | null;
};

// How the signed in account saved a book
export type DetailsPageShelving = {
  book: ApiReference;
  shelf: ApiReference | { name: string } | null;
  taggings: { tag: ApiReference | { name: string } }[] | null;
  review: ApiReference | null;
};

export type DetailsPageReview = {
  rating: number | null;
  preciseRating: number | null;
};

export type SeriesListProps = {
  series: { book: { bookId: string; bookTitleBare: string; imageUrl: string } }[];
  seriesHeaders: (string | null)[];
};

export type SeriesPaginationProps = {
  numWorks: number;
  currentPageNumber: number;
  perPage: number;
};

export type ApiResponse<Data> = {
  data?: Data | null;
  errors?: { message: string }[];
};

export type AccountResponse = {
  getUser: { name: string } | null;
};

export type ShelvesResponse = {
  shelves: {
    edges: { node: { name: string; displayName?: string | null } }[];
    pageInfo: { hasNextPage: boolean; nextPageToken: string | null };
  } | null;
};

export type MutationResponse = Record<string, { isSuccessful?: boolean } | null>;

export const ACCOUNT_QUERY = `
  query GetAccount {
    getUser {
      name
    }
  }
`;

export const SHELVES_QUERY = `
  query GetShelves($input: GetUserShelvesInput, $pagination: PaginationInput) {
    shelves: getUserShelves(input: $input, pagination: $pagination) {
      edges {
        node {
          name
          displayName
        }
      }
      pageInfo {
        hasNextPage
        nextPageToken
      }
    }
  }
`;

export const TAGS_QUERY = `
  query GetTags($input: GetUserTagsInput, $pagination: PaginationInput) {
    shelves: getUserTags(input: $input, pagination: $pagination) {
      edges {
        node {
          name
        }
      }
      pageInfo {
        hasNextPage
        nextPageToken
      }
    }
  }
`;

export const SHELVE_BOOK_MUTATION = `
  mutation ShelveBook($input: ShelveBookInput!) {
    shelveBook(input: $input) {
      shelving {
        id
      }
    }
  }
`;

export const UNSHELVE_BOOK_MUTATION = `
  mutation UnshelveBook($input: UnshelveBookInput!) {
    unshelveBook(input: $input) {
      isSuccessful
    }
  }
`;

export const TAG_BOOK_MUTATION = `
  mutation TagBook($input: TagBookInput!) {
    tagBook(input: $input) {
      taggings {
        tag {
          name
        }
      }
    }
  }
`;

export const RATE_BOOK_MUTATION = `
  mutation RateBook($input: RateBookInput!) {
    rateBook(input: $input) {
      review {
        id
      }
    }
  }
`;

export const UNRATE_BOOK_MUTATION = `
  mutation UnrateBook($input: UnrateBookInput!) {
    unrateBook(input: $input) {
      review {
        id
      }
    }
  }
`;
