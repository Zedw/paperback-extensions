// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  closureSelector,
  Form,
  Section,
  SelectRow,
  StepperRow,
  type FormSectionElement,
} from "@paperback/types";

import { READING_STATUSES, type Bookmark } from "../models";

export class ProgressForm extends Form {
  override readonly requiresExplicitSubmission = true;
  private readonly bookmark: Bookmark;
  private readonly saveBookmark: (bookmark: Bookmark) => Promise<void>;

  constructor(bookmark: Bookmark, saveBookmark: (bookmark: Bookmark) => Promise<void>) {
    super();
    this.bookmark = { ...bookmark };
    this.saveBookmark = saveBookmark;
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section("progress", [
        SelectRow("status", {
          title: "Status",
          layout: "list",
          value: [this.bookmark.status],
          items: READING_STATUSES,
          minItemCount: 1,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "status", async (value) => {
            this.bookmark.status = value[0]!;
            this.reloadForm();
          }),
        }),
        StepperRow("lastReadChapter", {
          title: "Last Read Chapter",
          value: this.bookmark.lastReadChapter,
          minValue: 0,
          maxValue: 9999,
          stepValue: 1,
          loopOver: false,
          onValueChange: closureSelector(this, "lastReadChapter", async (value) => {
            this.bookmark.lastReadChapter = value;
            this.reloadForm();
          }),
        }),
      ]),
    ];
  }

  override async formDidSubmit(): Promise<void> {
    await this.saveBookmark(this.bookmark);
  }
}
