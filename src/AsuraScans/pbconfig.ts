// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ContentFormatBadge,
  ContentReleaseSpeedBadge,
  ContentSourceBadge,
} from "@inkdex/extension-badges";
import { ContentRating, SourceIntents, type ExtensionInfo } from "@paperback/types";

export default {
  name: "Asura Scans",
  description:
    "Read comics and novels from asurascans.com, and sync your progress with your bookmarks.",
  version: "1.2.1",
  icon: "icon.png",
  language: "en",
  contentRating: ContentRating.EVERYONE,
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.CLOUDFLARE_BYPASS_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.PROGRESS_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
    SourceIntents.SETTINGS_FORM_PROVIDING,
  ],
  badges: [ContentFormatBadge.Webtoon, ContentReleaseSpeedBadge.Fast, ContentSourceBadge.Scanlator],
  developers: [{ name: "zedw" }],
} satisfies ExtensionInfo;
