// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ContentRating, SourceIntents, type ExtensionInfo } from "@paperback/types";

export default {
  name: "OpenStax",
  description: "Read free textbooks from openstax.org.",
  version: "1.0.0",
  icon: "icon.png",
  language: "multi",
  contentRating: ContentRating.EVERYONE,
  capabilities: [
    SourceIntents.CHAPTER_PROVIDING,
    SourceIntents.DISCOVER_SECTION_PROVIDING,
    SourceIntents.SEARCH_RESULT_PROVIDING,
  ],
  badges: [],
  developers: [{ name: "Zedw" }],
} satisfies ExtensionInfo;
