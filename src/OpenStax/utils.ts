// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SortingOption, Tag } from "@paperback/types";

import type { Book, SearchMetadata } from "./models";

// IDs can't have spaces or accents
export function getSubjectId(subject: string): string {
  return normalize(subject).replace(/[^a-z\d]+/g, "-");
}

// The largest subjects first
export function getSubjects(books: Book[]): Tag[] {
  const counts = new Map<string, number>();
  for (const subject of books.flatMap(({ subjects }) => subjects)) {
    counts.set(subject, (counts.get(subject) ?? 0) + 1);
  }

  return [...counts]
    .sort(([, count], [, otherCount]) => otherCount - count)
    .map(([title]) => ({ id: getSubjectId(title), title }));
}

// Someone who types "calculo" also wants to find "Cálculo"
function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function sortBooks(books: Book[], sortingOption: SortingOption | undefined): Book[] {
  return sortingOption?.id === "newest"
    ? books.toSorted((a, b) => (b.publishDate?.getTime() ?? 0) - (a.publishDate?.getTime() ?? 0))
    : books.toSorted((a, b) => (normalize(a.title) < normalize(b.title) ? -1 : 1));
}

// The website only searches its articles, so the books are searched here
export function searchBooks(
  books: Book[],
  title: string,
  { subject, language }: SearchMetadata = {},
): Book[] {
  const words = normalize(title).split(/\s+/).filter(Boolean);
  const matches = books.filter((book) => {
    const text = normalize([book.title, ...book.subjects, ...book.authors].join(" "));

    return (
      words.every((word) => text.includes(word)) &&
      (!subject || book.subjects.some((name) => getSubjectId(name) === subject)) &&
      (!language || book.language === language)
    );
  });

  // Books with the words in their title are more likely to be the right ones
  const isTitleMatch = (book: Book) => words.every((word) => normalize(book.title).includes(word));
  return [...matches.filter(isTitleMatch), ...matches.filter((book) => !isTitleMatch(book))];
}
