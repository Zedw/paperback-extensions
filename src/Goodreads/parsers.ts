// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ContentRating, type MangaInfo } from "@paperback/types";
import * as cheerio from "cheerio";

import {
  type AccountResponse,
  type AccountToken,
  type ApiReference,
  type ApiResponse,
  type BookStatus,
  type DetailsPageBook,
  type DetailsPageData,
  type DetailsPagePerson,
  type DetailsPageReview,
  type DetailsPageSeries,
  type DetailsPageShelving,
  type DetailsPageWork,
  type MutationResponse,
  type ParsedBook,
  type ParsedBookList,
  type ParsedMangaDetails,
  type ParsedSeries,
  type ParsedShelfItems,
  type ParsedShelves,
  type SearchResponse,
  type SeriesListProps,
  type SeriesPaginationProps,
  type ShelvesResponse,
} from "./models";

const COMIC_GENRE_REGEX = /manga|manhwa|manhua|webtoon|comic|graphic novel/i;
const POPUP_REGEX = /new Tip\(\$\('([^']+)'\), ("(?:[^"\\]|\\.)*")/g;
const BOOK_PATH_REGEX = /\/book\/show\/(\d+)/;

export function parseSearchResults(body: string): ParsedBook[] {
  return (JSON.parse(body) as SearchResponse).map((book) => ({
    mangaId: book.bookId,
    title: book.bookTitleBare,
    subtitle: book.author.name,
    author: book.author.name,
    imageUrl: parseImageUrl(book.imageUrl),
    // Lists don't say if a book is for adults, and the app blurs covers without a rating
    contentRating: ContentRating.EVERYONE,
  }));
}

// Genre shelves, new releases, most read books, and lists of readers all show linked covers
export function parseBookList(body: string): ParsedBookList {
  const $ = cheerio.load(body);

  // Some lists only have details in the scripts that show them next to a cover
  const popups = new Map<string, string>();
  for (const [, id, text] of $("script").text().matchAll(POPUP_REGEX)) {
    // Scripts can escape every symbol, such as single quotes, but JSON only some
    const json = text!.replace(/\\(.)/g, (escaped, symbol: string) =>
      '"\\/bfnrtu'.includes(symbol) ? escaped : symbol,
    );
    popups.set(id!, JSON.parse(json) as string);
  }

  const items = $(".elementList, .coverWrapper, tr[itemscope]")
    .toArray()
    .flatMap((element) => {
      const cover = $("a[href*='/book/show/'] > img", element).first();
      // The website uses the same class for other lists, such as those of news and quotes
      if (cover.length === 0) return [];

      const mangaId = cover.parent().attr("href")?.match(BOOK_PATH_REGEX)?.[1];
      const details = cheerio.load(popups.get($(element).attr("id") ?? "") ?? $.html(element));
      // The text of the cover can be shortened
      const title = (details("a.bookTitle").first().text() || cover.attr("alt") || "")
        .replace(/\s+/g, " ")
        .trim()
        // The volume in the series is already part of most titles, like "Vol. 1 (Berserk, #1)"
        .replace(/ \([^()]*#[^()]*\)$/, "")
        // Titles in other scripts are followed by a readable one, like "ダンダダン 26 [Dan Da Dan 26]"
        .replace(/^.*[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af].* \[(.+)\]$/, "$1");
      if (!mangaId || !title) throw new Error("Book without an ID or title in the list");

      const text = details.root().text();
      const author = details("a.authorName").first().text().replace(/\s+/g, " ").trim();
      const rating = text.match(/(\d\.\d\d) avg rating|avg rating (\d\.\d\d)/);
      const averageRating = rating?.[1] ?? rating?.[2];
      return {
        mangaId,
        title,
        subtitle: [averageRating && `★ ${averageRating}`, author].filter(Boolean).join(" · "),
        author,
        imageUrl: parseImageUrl(cover.attr("src")),
        contentRating: ContentRating.EVERYONE,
        // Long summaries have a shortened version in front of the full one
        summary:
          details(".addBookTipDescription span").last().text().replace(/\s+/g, " ").trim() ||
          undefined,
        averageRating,
        ratingsCount: text.match(/[\d,]+(?= ratings?\b)/)?.[0],
      };
    });
  if (items.length === 0) throw new Error("No books found on the page");

  return { items, hasNextPage: $("a.next_page").length > 0 };
}

export function parseMangaDetails(body: string): ParsedMangaDetails {
  const { book, resolve } = parseDetailsPage(body);

  const work = resolve<DetailsPageWork>(book.work);
  const series = resolve<DetailsPageSeries>(book.bookSeries[0]?.series);
  const originalTitle = work?.details?.originalTitle;
  const averageRating = work?.stats?.averageRating;
  const contributors = [book.primaryContributorEdge, ...book.secondaryContributorEdges].flatMap(
    (contributor) => {
      const person = resolve<DetailsPagePerson>(contributor?.node);
      if (!contributor || !person) return [];

      // Some names have several spaces in a row, which the website doesn't show
      return { ...person, name: person.name.replace(/\s+/g, " "), role: contributor.role };
    },
  );
  const genres = book.bookGenres.map(({ genre }) => genre.name);

  // The app shows every entry, so the ones Goodreads doesn't know have to be left out
  const additionalInfo = Object.entries({
    Series: series?.title,
    "Volume in Series": book.bookSeries[0]?.userPosition,
    Format: book.details?.format,
    Pages: book.details?.numPages?.toString(),
    Publisher: book.details?.publisher,
    Published:
      book.details?.publicationTime != null
        ? new Date(book.details.publicationTime).toISOString().slice(0, 10)
        : undefined,
    ISBN: book.details?.isbn13,
    Language: book.details?.language?.name,
    Ratings: work?.stats?.ratingsCount?.toString(),
  }).filter((entry): entry is [string, string] => Boolean(entry[1]));

  const mangaInfo: MangaInfo = {
    primaryTitle: book.title,
    secondaryTitles: originalTitle && originalTitle !== book.title ? [originalTitle] : [],
    thumbnailUrl: book.imageUrl ?? "",
    synopsis: book['description({"stripped":true})']?.trim() ?? "",
    contentRating: genres.some((genre) => /^(?:erotica|hentai|smut)$/i.test(genre))
      ? ContentRating.ADULT
      : ContentRating.EVERYONE,
    contentType:
      genres.some((genre) => COMIC_GENRE_REGEX.test(genre)) && !genres.includes("Light Novel")
        ? "comic"
        : "novel",
    author: contributors[0]?.name,
    artist: contributors.find(({ role }) => /artist|illustrator/i.test(role))?.name,
    rating: averageRating ? averageRating / 5 : undefined,
    shareUrl: book.webUrl,
    additionalInfo: Object.fromEntries(additionalInfo),
    tagGroups: [
      {
        id: "genres",
        title: "Genres",
        tags: book.bookGenres.map(({ genre }) => ({
          id: genre.webUrl.replace(/^.*\//, ""),
          title: genre.name,
        })),
      },
    ],
    extras: [
      {
        type: "staff",
        // No search filter uses this ID, so the app searches for the ID of the person instead. It
        // can't be the exact name, because the app only accepts some symbols in IDs.
        id: "contributor",
        title: "Contributors",
        items: contributors.map(({ name, role, profileImageUrl }) => ({
          id: name
            .normalize("NFD")
            .replace(/\p{Mark}/gu, "")
            .replace(/[^a-z0-9]+/gi, "-"),
          staff: { title: name, subtitle: role, imageUrl: profileImageUrl ?? "" },
        })),
      },
    ],
  };

  return { mangaInfo, seriesUrl: series?.webUrl };
}

export function parseSeries(body: string): ParsedSeries {
  const $ = cheerio.load(body);
  const parseProps = <Props>(component: string) =>
    $(`[data-react-class='ReactComponents.${component}']`)
      .toArray()
      .map((element) => JSON.parse($(element).attr("data-react-props") ?? "{}") as Props);

  const lists = parseProps<SeriesListProps>("SeriesList");
  if (lists.length === 0) throw new Error("No books found on the series page");
  const [pagination] = parseProps<SeriesPaginationProps>("FullPagePaginationControls");

  return {
    volumes: lists.flatMap(({ series, seriesHeaders }) =>
      series.map(({ book }, index) => {
        // Omnibuses have a range instead, such as "Book 1-3"
        const number = seriesHeaders[index]?.match(/^Book (\d+)$/)?.[1];
        return {
          mangaId: book.bookId,
          title: book.bookTitleBare,
          imageUrl: parseImageUrl(book.imageUrl),
          number: number ? Number(number) : undefined,
        };
      }),
    ),
    hasNextPage:
      pagination !== undefined &&
      pagination.currentPageNumber * pagination.perPage < pagination.numWorks,
  };
}

export function parseShelfItems(body: string): ParsedShelfItems {
  const $ = cheerio.load(body);

  if ($("#booksBody").length === 0) throw new Error("No book table found on the shelf page");
  // The website shows every book of the account instead of an error for an unknown shelf
  if ($("h1 .h1Shelf").length === 0)
    throw new Error("The shelf doesn't exist on Goodreads anymore");

  const items = $("#booksBody > tr.review")
    .toArray()
    .map((row) => {
      const link = $("td.title a", row).first();
      const mangaId = link.attr("href")?.match(BOOK_PATH_REGEX)?.[1];
      // The series is part of the link, but not of the title
      const primaryTitle = link.clone().children().remove().end().text().trim();
      if (!mangaId || !primaryTitle) throw new Error("Book without an ID or title on the shelf");

      const averageRating = Number($("td.avg_rating .value", row).text());
      return {
        mangaId,
        mangaInfo: {
          primaryTitle,
          secondaryTitles: [],
          thumbnailUrl: parseImageUrl($("td.cover img", row).attr("src")),
          synopsis: "",
          contentRating: ContentRating.EVERYONE,
          // The shelf lists authors by their last name, such as "Miura, Kentarō"
          author: $("td.author a", row).first().text().trim().split(", ").reverse().join(" "),
          rating: averageRating ? averageRating / 5 : undefined,
        },
      };
    });

  return { items, hasNextPage: $("a.next_page").length > 0 };
}

export function parseAccountToken(body: string): AccountToken {
  const payload = body.split(".")[1]?.replaceAll("-", "+").replaceAll("_", "/");
  if (!payload) throw new Error("No account token found in the response");

  // Not every decoder accepts base64 without its padding
  const json = Application.base64Decode(payload.padEnd(Math.ceil(payload.length / 4) * 4, "="));
  const { sub, iat, exp } = JSON.parse(json as string) as { sub: string; iat: number; exp: number };

  return { value: body.trim(), userId: sub, lifetimeSeconds: exp - iat };
}

export function parseAccountName(body: string): string {
  const { getUser } = parseApiResponse<AccountResponse>(body);
  if (!getUser) throw new Error("No account found in the response");

  return getUser.name;
}

export function parseBookStatus(body: string): BookStatus {
  const { book, resolve } = parseDetailsPage(body);

  const work = resolve<DetailsPageWork>(book.work);
  const shelving = resolve<DetailsPageShelving>(book.viewerShelving ?? work?.viewerShelvings?.[0]);
  const review = resolve<DetailsPageReview>(shelving?.review);

  const shelf = resolve<{ name: string }>(shelving?.shelf);
  const tags = shelving?.taggings?.flatMap(({ tag }) => resolve<{ name: string }>(tag) ?? []) ?? [];

  return {
    bookId: resolve<DetailsPageBook>(shelving?.book)?.id ?? book.id,
    shelf: shelf && encodeURIComponent(shelf.name),
    tags: tags.map(({ name }) => encodeURIComponent(name)),
    rating: review?.preciseRating ?? review?.rating ?? 0,
  };
}

export function parseShelves(body: string): ParsedShelves {
  const { shelves } = parseApiResponse<ShelvesResponse>(body);
  if (!shelves) throw new Error("No shelves found in the response");

  return {
    shelves: shelves.edges.map(({ node }) => ({
      id: encodeURIComponent(node.name),
      title: node.displayName || node.name,
    })),
    nextPageToken: (shelves.pageInfo.hasNextPage && shelves.pageInfo.nextPageToken) || undefined,
  };
}

// Mutations return nothing of interest, but report a failure in a successful response
export function parseMutation(body: string): void {
  const [result] = Object.values(parseApiResponse<MutationResponse>(body));
  if (!result || result.isSuccessful === false) throw new Error("Goodreads didn't save the change");
}

function parseDetailsPage(body: string) {
  const json = cheerio.load(body)("script#__NEXT_DATA__").text();
  if (!json) throw new Error("No book data found on the details page");
  const { apolloState } = (JSON.parse(json) as DetailsPageData).props.pageProps;

  // Objects without an ID are part of the one that uses them, instead of being referred to
  const resolve = <Type extends object>(value: ApiReference | Type | null | undefined) =>
    value && "__ref" in value
      ? (apolloState[value.__ref] as Type | undefined)
      : (value ?? undefined);

  const root = apolloState["ROOT_QUERY"] as Record<string, ApiReference | undefined> | undefined;
  const bookKey = Object.keys(root ?? {}).find((key) => key.startsWith("getBookByLegacyId("));
  const book = resolve<DetailsPageBook>(bookKey ? root?.[bookKey] : undefined);
  if (!book?.title) throw new Error("No title found on the details page");

  return { book, resolve };
}

function parseApiResponse<Data extends object>(body: string): Data {
  const { data, errors } = JSON.parse(body) as ApiResponse<Data>;
  // The API can leave out details with an error, while the rest of the data is still correct
  if (!data || Object.values(data).every((value) => value === null)) {
    throw new Error(`Goodreads API error: ${errors?.[0]?.message ?? "empty response"}`);
  }

  return data;
}

// The size is part of the file name, such as "248871._SX50_.jpg". The original has none.
function parseImageUrl(url: string | undefined): string {
  return url?.replace(/\._[^/]+_(?=\.\w+$)/, "") ?? "";
}
