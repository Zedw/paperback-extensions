// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const repositoryUrl = new URL("0.9/stable", document.baseURI).href;
const sourceUrl = "https://github.com/Zedw/paperback-extensions";

// What the page shows when an extension is opened. The rest comes from the published list.
const FEATURES = {
  AsuraScans: [
    "18 rows for the home page, which you can hide and reorder",
    "Search by genre, status, author, and more",
    "Faster library updates, by skipping titles without new chapters",
    "Optional sign-in for bookmarks and locked chapters, not tested with a real account yet",
  ],
  Goodreads: [
    "Updates your shelves while you read",
    "Tags, and ratings in quarter stars",
    "Syncs shelves and tags with your collections",
    "Tracking needs an account, and hasn't been tested with a real one yet",
  ],
};

const hint = document.querySelector("#hint");

document.querySelector("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(repositoryUrl);
    hint.textContent = "Copied. Add it as an extension repository in Paperback.";
  } catch {
    hint.textContent = `Copy this link: ${repositoryUrl}`;
  }
});

function createElement(tag, properties, children = []) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

function createExtension({ id, name, description, version, icon }) {
  // The same format as the links of the page that Paperback generates
  const installData = btoa(JSON.stringify([[id, repositoryUrl]]));
  const section = name.toLowerCase().replaceAll(" ", "-");

  const features = (FEATURES[id] ?? []).map((textContent) => createElement("li", { textContent }));

  return createElement("li", {}, [
    createElement("details", {}, [
      createElement("summary", {}, [
        createElement("img", { src: `${repositoryUrl}/${id}/static/${icon}`, alt: "" }),
        createElement("div", {}, [
          createElement("h2", { textContent: name }),
          createElement("p", { textContent: description }),
        ]),
      ]),
      createElement("div", { className: "details" }, [
        createElement("ul", {}, features),
        createElement("p", {}, [
          `Version ${version} · `,
          createElement("a", { href: `${sourceUrl}#${section}`, textContent: "All details" }),
        ]),
      ]),
    ]),
    createElement("a", {
      className: "install",
      href: `paperback://installExtensions?data=${installData}`,
      textContent: "Install",
      ariaLabel: `Install ${name}`,
    }),
  ]);
}

// Without this list, the page still links to the one that Paperback generates
const response = await fetch(`${repositoryUrl}/versioning.json`);
if (response.ok) {
  const { repository, sources } = await response.json();
  document.querySelector("#extensions").replaceChildren(...sources.map(createExtension));
  document.querySelector("#add").href =
    `paperback://addRepo?displayName=${encodeURI(repository.name)}&url=${encodeURI(repositoryUrl)}`;
}
