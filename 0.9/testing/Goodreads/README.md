<!--
SPDX-FileCopyrightText: 2026 The Inkdex maintainers
SPDX-FileCopyrightText: 2026 Zedw

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Goodreads

An extension for [goodreads.com](https://www.goodreads.com). [Add it to Paperback](https://zedw.github.io/paperback-extensions/).

<!-- site -->

- Updates your shelves while you read
- Tags, and ratings in quarter stars
- Syncs shelves and tags with your collections
- Tracking needs an account, and hasn't been tested with a real one yet

<!-- /site -->

## Details

- **Progress:** Reading a chapter shelves its volume as Currently Reading, and the volumes before it as Read once the next one starts. Volumes that are already read stay that way.
- **Manage:** Choose the shelf, tags, and rating in quarter stars of every volume of a series, and mark all earlier volumes as read.
- **Collections:** Sync shelves and tags with the collections of Paperback.
- **Home:** The most read series of the week with their summary and rating, new releases, your Want to Read shelf, and the best webtoons and manga according to readers.
- **Search:** Find books by title or genre.
- **Details:** Shows the ratings, contributors, and other volumes of a series.

## Limits

The account features haven't been tested with a real account. Other limits:

- Goodreads tracks volumes, not chapters. The last read chapter is only saved in the app. Chapters without a volume number shelve the linked book.
- Link a title to a volume of the edition you want to track, as every edition can have its own series.
- Taking a book off its shelf also deletes its rating, review, and tags. This applies to the form and to collections.
- A search by title shows 5 results, as Goodreads refuses other searches from apps. Genres only have more than one page when signed in.
- Goodreads sometimes checks that you are not a bot. Paperback then asks you to open the website.
- There is no official API. The extension uses the one of the website, which can change at any time.
