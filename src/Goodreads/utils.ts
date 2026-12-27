// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Actions on Goodreads that take several requests, or that both the extension and its forms need

import {
  type ManagedCollection,
  type ManagedCollectionChange,
  type SourceManga,
  type TrackedMangaChapterReadAction,
} from "@paperback/types";

import {
  ACCOUNT_QUERY,
  CURRENTLY_READING_SHELF,
  DOMAIN,
  RATE_BOOK_MUTATION,
  READ_SHELF,
  SHELVE_BOOK_MUTATION,
  SHELVES_QUERY,
  TAG_BOOK_MUTATION,
  TAGS_QUERY,
  UNRATE_BOOK_MUTATION,
  UNSHELVE_BOOK_MUTATION,
  WANT_TO_READ_SHELF,
  type BookStatus,
  type LastReadChapter,
  type ParsedShelfItems,
  type Shelf,
  type Volume,
} from "./models";
import { createApiRequest, getAccountToken, makeRequest } from "./network";
import {
  parseAccountName,
  parseBookStatus,
  parseMangaDetails,
  parseMutation,
  parseSeries,
  parseShelfItems,
  parseShelves,
} from "./parsers";

// Series pages are large, so reading a chapter shouldn't load them every time
const VOLUMES_LIFETIME = 24 * 60 * 60 * 1000;

const SHELF_PREFIX = "shelf-";
const TAG_PREFIX = "tag-";
const COLLECTION_PREFIX_REGEX = /^(?:shelf|tag)-/;

export async function loadSeries(seriesUrl: string): Promise<Volume[]> {
  const volumes: Volume[] = [];
  for (let page = 1, hasNextPage = true; hasNextPage; page++) {
    const url = `${seriesUrl}?page=${page}`;
    const series = parseSeries(await makeRequest({ url, method: "GET" }));
    volumes.push(...series.volumes);
    hasNextPage = series.hasNextPage;
  }
  return volumes;
}

export async function getVolumes(mangaId: string): Promise<Volume[]> {
  const key = `seriesVolumes-${mangaId}`;
  // Saved as text, because the app turns every 0 in an object into false
  const savedText = Application.getState(key) as string | undefined;
  const saved = savedText
    ? (JSON.parse(savedText) as { volumes: Volume[]; time: number })
    : undefined;
  if (saved && Date.now() - saved.time < VOLUMES_LIFETIME) return saved.volumes;

  try {
    const body = await makeRequest({ url: `${DOMAIN}/book/show/${mangaId}`, method: "GET" });
    const { mangaInfo, seriesUrl } = parseMangaDetails(body);
    const volumes = seriesUrl ? await loadSeries(seriesUrl) : [];
    // The series can list another edition of this book
    if (!volumes.some((volume) => volume.mangaId === mangaId)) {
      const { primaryTitle: title, thumbnailUrl: imageUrl } = mangaInfo;
      volumes.unshift({ mangaId, title, imageUrl });
    }

    Application.setState(JSON.stringify({ volumes, time: Date.now() }), key);
    return volumes;
  } catch (error) {
    // Series rarely change, so an older version is better than none
    if (saved) return saved.volumes;
    throw error;
  }
}

export async function getAccountName(): Promise<string> {
  return parseAccountName(await makeRequest(await createApiRequest(ACCOUNT_QUERY)));
}

export async function getBookStatus(mangaId: string): Promise<BookStatus> {
  // The page also loads without an account, but then looks like the book isn't on a shelf
  await getAccountToken();

  // The API often refuses to look up a single book, unlike the website
  return parseBookStatus(
    await makeRequest({ url: `${DOMAIN}/book/show/${mangaId}`, method: "GET" }),
  );
}

export async function getShelves(): Promise<Shelf[]> {
  return loadShelves(SHELVES_QUERY);
}

export async function getTags(): Promise<Shelf[]> {
  return loadShelves(TAGS_QUERY);
}

async function loadShelves(query: string): Promise<Shelf[]> {
  const { userId } = await getAccountToken();

  const shelves: Shelf[] = [];
  let after: string | undefined;
  do {
    const request = await createApiRequest(query, {
      input: { userId, sort: "NAME", order: "ASC" },
      pagination: { limit: 100, after },
    });
    const page = parseShelves(await makeRequest(request));
    shelves.push(...page.shelves);
    after = page.nextPageToken;
  } while (after);

  return shelves;
}

export async function shelveBook(bookId: string, shelfId: string): Promise<void> {
  await mutate(SHELVE_BOOK_MUTATION, { id: bookId, shelfName: decodeURIComponent(shelfId) });
}

export async function unshelveBook(bookId: string): Promise<void> {
  await mutate(UNSHELVE_BOOK_MUTATION, { id: bookId });
}

export async function tagBook(
  bookId: string,
  addedTagIds: string[],
  removedTagIds: string[],
): Promise<void> {
  await mutate(TAG_BOOK_MUTATION, {
    id: bookId,
    tagsToApply: addedTagIds.map((id) => decodeURIComponent(id)),
    tagsToRemove: removedTagIds.map((id) => decodeURIComponent(id)),
  });
}

export async function rateBook(bookId: string, rating: number): Promise<void> {
  if (rating > 0) await mutate(RATE_BOOK_MUTATION, { id: bookId, rating });
  else await mutate(UNRATE_BOOK_MUTATION, { id: bookId });
}

async function mutate(mutation: string, input: object): Promise<void> {
  parseMutation(await makeRequest(await createApiRequest(mutation, { input })));
}

// Goodreads tracks books instead of chapters. The volumes with read chapters are moved between
// shelves when they are part of the series, and otherwise the linked book is.
export async function syncReadChapters(
  mangaId: string,
  actions: TrackedMangaChapterReadAction[],
  trackVolumes: boolean,
): Promise<void> {
  const readVolumes = new Set(
    actions.flatMap(({ chapterVolume }) => (chapterVolume ? Math.floor(chapterVolume) : [])),
  );
  const volumes = trackVolumes && readVolumes.size > 0 ? await getVolumes(mangaId) : [];
  const latestVolume = Math.max(...readVolumes);

  let hasMatch = false;
  for (const volume of volumes) {
    if (volume.number === undefined) continue;

    if (readVolumes.has(volume.number)) {
      hasMatch = true;
      if (volume.number === latestVolume) await startBook(volume.mangaId);
      else await finishBook(volume.mangaId);
    } else if (volume.number === latestVolume - 1) {
      // Its last chapter was synced earlier, when nothing showed that the volume was finished
      const { bookId, shelf } = await getBookStatus(volume.mangaId);
      if (shelf === CURRENTLY_READING_SHELF) await shelveBook(bookId, READ_SHELF);
    }
  }
  if (!hasMatch) await startBook(mangaId);
}

async function startBook(mangaId: string): Promise<void> {
  const { bookId, shelf } = await getBookStatus(mangaId);
  // Reading a finished book again shouldn't undo that it was read
  if (shelf !== CURRENTLY_READING_SHELF && shelf !== READ_SHELF) {
    await shelveBook(bookId, CURRENTLY_READING_SHELF);
  }
}

export async function finishBook(mangaId: string): Promise<void> {
  const { bookId, shelf } = await getBookStatus(mangaId);
  if (shelf !== READ_SHELF) await shelveBook(bookId, READ_SHELF);
}

export function getLastReadChapter(mangaId: string): LastReadChapter | undefined {
  const saved = Application.getState(`lastReadChapter-${mangaId}`) as string | undefined;

  return saved ? (JSON.parse(saved) as LastReadChapter) : undefined;
}

export function saveLastReadChapter(
  mangaId: string,
  actions: TrackedMangaChapterReadAction[],
): void {
  for (const { chapterNum, chapterVolume, creationDate } of actions) {
    if (chapterNum <= (getLastReadChapter(mangaId)?.chapter ?? -1)) continue;

    const lastRead: LastReadChapter = {
      chapter: chapterNum,
      volume: chapterVolume,
      time: new Date(creationDate).getTime(),
    };
    Application.setState(JSON.stringify(lastRead), `lastReadChapter-${mangaId}`);
  }
}

// Shelves and tags are both collections, so their IDs need to tell them apart
export async function getCollections(): Promise<ManagedCollection[]> {
  const shelves = await getShelves();
  const tags = await getTags();

  return [
    ...shelves.map(({ id, title }) => ({
      id: `${SHELF_PREFIX}${id}`,
      title,
      exclusiveGroup: "shelves",
    })),
    ...tags.map(({ id, title }) => ({ id: `${TAG_PREFIX}${id}`, title })),
  ];
}

export async function getCollectionItems(collection: ManagedCollection): Promise<SourceManga[]> {
  const shelfId = collection.id.replace(COLLECTION_PREFIX_REGEX, "");

  const items: SourceManga[] = [];
  for (let page = 1, hasNextPage = true; hasNextPage; page++) {
    const shelf = await loadShelfPage(shelfId, page);
    items.push(...shelf.items);
    hasNextPage = shelf.hasNextPage;
  }
  return items;
}

// The website uses the same page for shelves and tags
export async function loadShelfPage(shelfId: string, page: number): Promise<ParsedShelfItems> {
  // Without an account in the path, the website shows the shelf of the one that is signed in
  const url = `${DOMAIN}/review/list?shelf=${shelfId}&page=${page}&per_page=100&print=true`;
  return parseShelfItems(await makeRequest({ url, method: "GET" }));
}

export async function applyCollectionChange(change: ManagedCollectionChange): Promise<void> {
  const { bookId, shelf } = await getBookStatus(change.sourceManga.mangaId);
  const from = "from" in change ? change.from.id : undefined;
  const to = "to" in change ? change.to.id : undefined;

  if (to?.startsWith(SHELF_PREFIX)) {
    await shelveBook(bookId, to.slice(SHELF_PREFIX.length));
  } else if (to) {
    // Only books on a shelf can have tags
    if (!shelf) await shelveBook(bookId, WANT_TO_READ_SHELF);
    await tagBook(bookId, [to.slice(TAG_PREFIX.length)], []);
  }

  if (from?.startsWith(TAG_PREFIX)) {
    await tagBook(bookId, [], [from.slice(TAG_PREFIX.length)]);
  } else if (from && !to && from === `${SHELF_PREFIX}${shelf}`) {
    // This also deletes the rating and review, so a book that is on another shelf by now is kept
    await unshelveBook(bookId);
  }
}
