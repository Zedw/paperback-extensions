// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const repositoryUrl = new URL("0.9/stable", document.baseURI).href;
const sourceUrl = "https://github.com/zedw/paperback-extensions";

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

  return createElement("li", {}, [
    createElement("img", { src: `${repositoryUrl}/${id}/static/${icon}`, alt: "" }),
    createElement("h3", { textContent: name }),
    createElement("p", { className: "version", textContent: `Version ${version}` }),
    createElement("p", { className: "description", textContent: description }),
    createElement("p", { className: "links" }, [
      createElement("a", {
        href: `paperback://installExtensions?data=${installData}`,
        textContent: "Install only this one",
      }),
      createElement("a", { href: `${sourceUrl}#${section}`, textContent: "What it can do" }),
    ]),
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
