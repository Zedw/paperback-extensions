// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  closureSelector,
  Section,
  SelectRow,
  type FormSectionElement,
  type Tag,
} from "@paperback/types";

import { LANGUAGES, type SearchMetadata } from "./models";

export class SearchForm extends AdvancedSearchForm {
  private readonly subjects: Tag[];
  private readonly metadata: SearchMetadata;

  constructor(metadata: SearchMetadata | undefined, subjects: Tag[]) {
    super();
    this.subjects = subjects;
    this.metadata = { ...metadata };
  }

  override getSections(): FormSectionElement<unknown>[] {
    const { subject, language } = this.metadata;

    return [
      Section("filters", [
        SelectRow("language", {
          title: "Language",
          layout: "flow",
          value: language ? [language] : [],
          items: LANGUAGES,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "language", async (value) => {
            this.metadata.language = value[0];
            this.reloadForm();
          }),
        }),
        SelectRow("subject", {
          title: "Subject",
          layout: "flow",
          value: subject ? [subject] : [],
          items: this.subjects,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "subject", async (value) => {
            this.metadata.subject = value[0];
            this.reloadForm();
          }),
        }),
      ]),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    // The app only accepts metadata without undefined values
    return Object.fromEntries(Object.entries(this.metadata).filter(([, value]) => value));
  }
}
