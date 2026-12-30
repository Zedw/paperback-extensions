// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as cheerio from "cheerio";

import { DOMAIN, type ApiBook, type ApiPageState, type ApiTocItem, type Book } from "./models";

const STATE_START = "window.__PRELOADED_STATE__ = ";

function parseText(html: string): string {
  return cheerio.load(html, null, false).root().text().replace(/\s+/g, " ").trim();
}

function parseParagraphs(html: string): string {
  const $ = cheerio.load(html, null, false);
  $("br").replaceWith("\n");
  $("p, li, h2, h3, h4").append("\n\n");

  return $.root()
    .text()
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*\n\s*/g, "\n\n")
    .trim();
}

// The links have the name and version, like /licenses/by-nc-sa/4.0/
export function parseLicense(url: string | null | undefined): string | undefined {
  const [, name, version] = /\/licenses\/([a-z-]+)\/([\d.]+)/.exec(url ?? "") ?? [];

  return name && `CC ${name.toUpperCase()} ${version}`;
}

export function parseCatalog(body: string): Book[] {
  const { items } = JSON.parse(body) as { items: ApiBook[] };

  return items.map((item) => ({
    mangaId: item.id.toString(),
    title: item.title.trim(),
    isListed: item.book_state === "live" && Boolean(item.webview_rex_link ?? item.pdf_url),
    language: item.meta.locale ?? "en",
    authors: (item.authors ?? []).map(({ value }) => value.name.trim()),
    subjects: (item.book_subjects ?? []).map(({ subject_name: name }) => name.trim()),
    synopsis: parseParagraphs(item.description ?? ""),
    coverUrl: item.cover_url ?? "",
    bannerUrl: item.promote_image?.meta.download_url,
    license: parseLicense(item.license_url),
    pdfUrl: item.pdf_url ?? undefined,
    publishDate: item.publish_date ? new Date(item.publish_date) : undefined,
    readUrl: item.webview_rex_link || undefined,
  }));
}

function parseBookState(body: string): ApiPageState["content"]["book"] {
  const start = body.indexOf(STATE_START);
  const end = body.indexOf("</script>", start);
  if (start < 0 || end < 0) throw new Error("No table of contents found for the book");

  const state = body
    .slice(start + STATE_START.length, end)
    .trim()
    .replace(/;$/, "");
  return (JSON.parse(state) as ApiPageState).content.book;
}

export type ParsedChapter = { chapterId: string; title: string; volume?: number };

export function parseChapters(body: string): ParsedChapter[] {
  const chapters: ParsedChapter[] = [];
  const addItems = (parent: ApiTocItem, parentTitle: string, parentVolume?: number) => {
    for (const item of parent.contents ?? []) {
      const title = parseText(item.title);
      if (item.contents) {
        // Chapters are numbered 1, 2, and so on. Some books have units with lessons like 1.1.
        const number = /^\d+(?= )/.exec(title)?.[0];
        addItems(item, title, number ? Number(number) : parentVolume);
      } else if (item.toc_target_type === "intro") {
        // The only page that can tell what the chapter is about
        const chapterTitle = parentTitle.replace(/^\d+ /, "");
        chapters.push({
          chapterId: item.slug,
          title: chapterTitle ? `${title}: ${chapterTitle}` : title,
          volume: parentVolume,
        });
      } else {
        // Like the answers of every chapter, which are only called "Chapter 1"
        const isNested = parent.toc_type === "sub-book-tree";
        chapters.push({
          chapterId: item.slug,
          title: isNested ? `${parentTitle}: ${title}` : title,
          volume: parentVolume,
        });
      }
    }
  };
  addItems(parseBookState(body).tree, "");
  if (chapters.length === 0) throw new Error("No chapters found for the book");

  return chapters;
}

export function parseChapterHtml(body: string, url: string): string {
  const $ = cheerio.load(body);
  const content = $("#main-content");
  if (content.text().trim() === "") throw new Error("No text found for the chapter");

  // Everything that only works on the website, or that it hides
  content.find("script, style, link, annotation-xml, .folio-module, .folio-chapter").remove();
  content.find("button").each((_, button) => {
    $(button).replaceWith($(button).contents());
  });
  content.find("iframe").each((_, frame) => {
    const link = $("<a>")
      .attr("href", $(frame).attr("src") ?? url)
      .text($(frame).attr("title") ?? "Open on the website");
    $(frame).replaceWith(link);
  });
  for (const [selector, attribute] of [
    ["img[src]", "src"],
    ["a[href]", "href"],
  ] as const) {
    content.find(selector).each((_, element) => {
      const link = $(element).attr(attribute)!;
      if (!link.startsWith("#")) $(element).attr(attribute, resolveUrl(link, url));
    });
  }
  content.find("img").removeAttr("loading").removeAttr("srcset");
  content.find("math").attr("xmlns", "http://www.w3.org/1998/Math/MathML");

  // The licenses ask for this
  const { title, license } = parseBookState(body);
  const licenseLink = $("<a>")
    .attr("href", license.url)
    .text(parseLicense(license.url) ?? "Creative Commons");
  const source = $("<p>")
    .append("From ", $("<cite>").text(title), " by OpenStax, licensed under ", licenseLink, ". ")
    .append($("<a>").attr("href", url).text("Read it for free on openstax.org"), ".");
  content.append("<hr>", source);

  // The reader only accepts valid XHTML
  const xhtml = cheerio.load(content.html() ?? "", null, false).html({ xml: true });
  const styles = "img { max-width: 100%; height: auto; } table { max-width: 100%; }";

  return `<html xmlns="http://www.w3.org/1999/xhtml"><head><style>${styles}</style></head><body>${xhtml}</body></html>`;
}

function resolveUrl(link: string, url: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(link)) return link;
  if (link.startsWith("//")) return `https:${link}`;
  if (link.startsWith("/")) return DOMAIN + link;

  // Only links to other pages of the same book are relative
  return getPageUrl(url, link.replace(/^\.\//, ""));
}

// The pages of a book only differ in the last part of their address
export function getPageUrl(readUrl: string, slug: string): string {
  return readUrl.slice(0, readUrl.lastIndexOf("/") + 1) + slug;
}
