<!--
SPDX-FileCopyrightText: 2026 The Inkdex maintainers
SPDX-FileCopyrightText: 2026 Zedw

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Zedw Extensions for Paperback

Unofficial extensions for [Paperback](https://paperback.moe) 0.9 on iPhone and iPad.

**[Add them to Paperback](https://zedw.github.io/paperback-extensions/)**

| Extension                   | Website                                    | Purpose                                    |
| --------------------------- | ------------------------------------------ | ------------------------------------------ |
| [Asura Scans](#asura-scans) | [asurascans.com](https://asurascans.com)   | Read comics and novels, and sync bookmarks |
| [Goodreads](#goodreads)     | [goodreads.com](https://www.goodreads.com) | Track reading progress and manage shelves  |

If the button on the page doesn't open Paperback, add this link as an extension repository in the app:

```text
https://zedw.github.io/paperback-extensions/0.9/stable
```

Something doesn't work? [Report a problem](https://github.com/Zedw/paperback-extensions/issues/new/choose).

## Asura Scans

- **Home:** 18 rows to choose from, like the latest updates, trending, and novels. They can be hidden, reordered, and shown in another layout.
- **Search:** Finds comics and novels, with filters for format, status, type, genres, chapters, author, and artist.
- **Library updates:** The list of latest updates shows which comics can be skipped, instead of a request for every comic. Titles can also be skipped by status or unread chapters.
- **Account:** Signing in is optional, and syncs the progress of comics with the bookmarks of the website. This follows how other projects use the API, and hasn't been tested with a real account.
- **Locked chapters:** Early access and paid chapters can be listed with a 🔒, and open when the account that is signed in has access to them. Scrambled pages are put back in order. This hasn't been tested with a paid account either.

## Goodreads

- **Progress:** Reading a chapter shelves its volume as Currently Reading, and the volumes before it as Read once the next one starts. Volumes that are already read stay that way.
- **Manage:** Choose the shelf, tags, and rating in quarter stars of every volume of a series, and mark all earlier volumes as read.
- **Collections:** Sync shelves and tags with the collections of Paperback.
- **Home:** The most read series of the week with their summary and rating, new releases, your Want to Read shelf, and the best webtoons and manga according to readers.
- **Search:** Find books by title or genre.
- **Details:** Shows the ratings, contributors, and other volumes of a series.

The account features haven't been tested with a real account. Other limits:

- Goodreads tracks volumes, not chapters. The last read chapter is only saved in the app. Chapters without a volume number shelve the linked book.
- Link a title to a volume of the edition you want to track, as every edition can have its own series.
- Taking a book off its shelf also deletes its rating, review, and tags. This applies to the form and to collections.
- A search by title shows 5 results, as Goodreads refuses other searches from apps. Genres only have more than one page when signed in.
- Goodreads sometimes checks that you are not a bot. Paperback then asks you to open the website.
- There is no official API. The extension uses the one of the website, which can change at any time.

## Test versions

New versions can be tried early, but they can have more problems. Use this link instead of the other one:

```text
https://zedw.github.io/paperback-extensions/0.9/testing
```

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to build, test, and publish the extensions.

## License

The code is licensed under the [AGPL 3.0 or later](LICENSE), and the project started from the [Inkdex template extensions](https://github.com/inkdex/template-extensions). It isn't maintained or approved by Inkdex, Paperback, or the websites. The icons belong to the owners of the websites.
