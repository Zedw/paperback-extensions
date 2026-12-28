// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const repositoryUrl = new URL("0.9/stable", document.baseURI).href;
const sourceUrl = "https://github.com/Zedw/paperback-extensions";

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

// Shows the list between these comments in the README of the extension
async function addFeatures(list, id) {
  const response = await fetch(`${repositoryUrl}/${id}/README.md`);
  if (!response.ok) return;
  const [, text = ""] = /<!-- site -->(.*?)<!-- \/site -->/s.exec(await response.text()) ?? [];
  for (const [, textContent] of text.matchAll(/^- (.+)$/gm)) {
    list.append(createElement("li", { textContent }));
  }
}

function createExtension({ id, name, description, version, icon }) {
  // The same format as the links of the page that Paperback generates
  const installData = btoa(JSON.stringify([[id, repositoryUrl]]));
  const features = createElement("ul", {});
  // The extension can still be installed without them
  addFeatures(features, id).catch(console.error);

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
        features,
        createElement("p", {}, [
          `Version ${version} · `,
          createElement("a", {
            href: `${sourceUrl}/blob/0.9/stable/src/${id}/README.md`,
            textContent: "All details",
          }),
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
