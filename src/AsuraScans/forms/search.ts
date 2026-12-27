// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  closureSelector,
  InputRow,
  Section,
  SelectRow,
  StepperRow,
  type FormSectionElement,
  type Tag,
} from "@paperback/types";

import { FORMATS, STATUSES, TYPES, type SearchMetadata } from "../models";

export class SearchForm extends AdvancedSearchForm {
  private readonly availableGenres: Tag[];
  private readonly metadata: SearchMetadata;

  constructor(metadata: SearchMetadata | undefined, availableGenres: Tag[]) {
    super();
    this.availableGenres = availableGenres;
    this.metadata = { ...metadata };
  }

  override getSections(): FormSectionElement<unknown>[] {
    const { format, genres, status, type, author, artist, minChapters } = this.metadata;

    return [
      Section("filters", [
        SelectRow("format", {
          title: "Format",
          subtitle: "Without one, novels are only found when searching for a title",
          layout: "flow",
          value: format ? [format] : [],
          items: FORMATS,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "format", async (value) => {
            this.metadata.format = value[0];
            this.reloadForm();
          }),
        }),
        SelectRow("status", {
          title: "Status",
          layout: "flow",
          value: status ? [status] : [],
          items: STATUSES,
          minItemCount: 0,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "status", async (value) => {
            this.metadata.status = value[0];
            this.reloadForm();
          }),
        }),
        SelectRow("type", {
          title: "Type",
          layout: "flow",
          value: type ? [type] : [],
          items: TYPES,
          minItemCount: 0,
          maxItemCount: 1,
          isHidden: format === "novel",
          onValueChange: closureSelector(this, "type", async (value) => {
            this.metadata.type = value[0];
            this.reloadForm();
          }),
        }),
        SelectRow("genres", {
          title: "Genres",
          subtitle: "Titles have to match every selected genre",
          layout: "flow",
          value: genres ?? [],
          items: this.availableGenres,
          minItemCount: 0,
          maxItemCount: this.availableGenres.length,
          onValueChange: closureSelector(this, "genres", async (value) => {
            this.metadata.genres = value;
            this.reloadForm();
          }),
        }),
        StepperRow("minChapters", {
          title: "Minimum Chapters",
          value: minChapters ?? 0,
          minValue: 0,
          maxValue: 500,
          stepValue: 10,
          loopOver: false,
          onValueChange: closureSelector(this, "minChapters", async (value) => {
            this.metadata.minChapters = value;
            this.reloadForm();
          }),
        }),
        // Reloading the form while the user types would interrupt them
        InputRow("author", {
          title: "Author",
          value: author ?? "",
          onValueChange: closureSelector(this, "author", async (value) => {
            this.metadata.author = value;
          }),
        }),
        InputRow("artist", {
          title: "Artist",
          value: artist ?? "",
          isHidden: format === "novel",
          onValueChange: closureSelector(this, "artist", async (value) => {
            this.metadata.artist = value;
          }),
        }),
      ]),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    // The app only accepts metadata without undefined values
    return Object.fromEntries(
      Object.entries(this.metadata).filter(([, value]) =>
        Array.isArray(value) ? value.length > 0 : Boolean(value),
      ),
    );
  }
}
