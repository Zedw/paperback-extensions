<!--
SPDX-FileCopyrightText: 2026 Zedw

SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Contributing

## Start

Requires [Node.js](https://nodejs.org) v24 or later.

```sh
npm install
npm run dev
```

Add the address it prints as an extension repository in Paperback. The phone has to be on the same network as the computer.

| Command                  | Purpose                                                     |
| ------------------------ | ----------------------------------------------------------- |
| `npm run dev`            | Serve the extensions, and rebuild them on changes           |
| `npm run conformance`    | Check types, linting, and formatting                        |
| `npm test`               | Run all tests, which also use the websites                  |
| `npm test -- AsuraScans` | Run all tests of one extension                              |
| `npm run test:offline`   | Run the tests that don't use the websites                   |
| `npm run bundle`         | Build the extensions into `bundles`                         |
| `npm run preview`        | Show the front page with the extensions from the last build |

## Folders

| Path              | Content                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `src/<Extension>` | One extension, with its version and name in `pbconfig.ts`, and its description in `README.md` |
| `src/tests`       | The tests of each extension                                                                   |
| `site`            | The front page, which lists the published extensions by itself                                |
| `scripts`         | Publishing, the preview of the front page, the version check, and the list of licenses        |
| `.github`         | Checks, publishing, updates of dependencies, and issue forms                                  |

## Code

Extensions follow the structure of the [Inkdex contributing guidelines](https://github.com/inkdex/extensions/blob/master/.github/CONTRIBUTING.md):

- `main.ts` has what Paperback calls, `network.ts` the requests, `parsers.ts` reads responses, `models.ts` has types and constants, and `forms` has the settings and other forms.
- Only `makeRequest` sends requests, and parsers never do.
- The ID of a title must never change, or users lose it from their library.

## Front page

New extensions show up on the page by themselves. What one can do is in its own `src/<Extension>/README.md`, which the README of the project links to. The page shows the list between these comments when the extension is opened, and GitHub hides the comments:

```md
<!-- site -->

- A few short lines, without formatting

<!-- /site -->
```

Everything outside of them is only shown on GitHub. Changing this file doesn't need a new `version`.

## Only on a phone

Paperback does some things differently from the tests:

- It saves every `0` as `false`, also inside objects. Convert it back, or save the value as JSON text.
- A `MenuRow` needs a value that is one of its items, or the whole form fails.
- Leave `metadata` out instead of setting it to `undefined`.
- IDs can only have letters, digits, and `._-@()[]%?#+=/&:`.
- Covers without a `contentRating` are blurred.
- The text of novels has to be valid XHTML.

## Websites

- Asura Scans refuses `curl`, but not the extension. Use the tests to check if it works.
- Goodreads sends phones different pages. The extension always requests the desktop version, so compare its parsers with that one.
- Goodreads asks for a bot check after many requests. Wait a while before running all tests again.
- Never get around bot checks or locked chapters. Paperback shows the check to the user, and locked chapters only open for accounts that have access.

## Publish

| Branch        | Published at                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `0.9/testing` | [`/0.9/testing`](https://zedw.github.io/paperback-extensions/0.9/testing/), to try new versions |
| `0.9/stable`  | [`/0.9/stable`](https://zedw.github.io/paperback-extensions/0.9/stable/) and the front page     |

1. Raise the `version` in `pbconfig.ts`. Paperback only offers an update when it is higher.
2. Run `npm run conformance` and `npm test`.
3. Push to `0.9/testing`, and try it on a phone.
4. Merge `0.9/testing` into `0.9/stable`, and push it.

GitHub runs the checks and the offline tests first, and only publishes when they pass. It also checks that the version of every changed extension was raised.

The links must stay the same, because users have them in the app. GitHub doesn't redirect them when the repository is renamed or moved.

## First time on GitHub

1. Create the repository `paperback-extensions` without any files, and with SHA-256 as its hash algorithm, like this project. GitHub Pages needs it to be public on a free account.
2. Push both branches, `0.9/stable` first, so that it becomes the default branch.
3. When the first publishing is done, choose the branch `gh-pages` and the folder `/ (root)` in **Settings → Pages**.
4. Open the front page, and add the extensions on a phone.

## Windows

Keep the project in a folder with a short path. TypeScript crashes when its files are at a path longer than 260 characters.
