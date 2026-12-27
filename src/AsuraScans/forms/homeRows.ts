// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ButtonRow,
  closureSelector,
  DiscoverSectionType,
  EditSection,
  Form,
  LabelRow,
  MenuRow,
  Section,
  type FormSectionElement,
} from "@paperback/types";

import { HOME_ROWS, LAYOUTS, type HomeRow, type SavedHomeRow } from "../models";

export function getHomeRows(): HomeRow[] {
  const savedRows = (Application.getState("homeRows") as SavedHomeRow[] | undefined) ?? [];

  return [
    ...savedRows.flatMap((savedRow) => {
      const row = HOME_ROWS.find(({ id }) => id === savedRow.id);
      if (!row) return [];

      // The app saves every 0 as false, which is the type of featured rows
      const layout = LAYOUTS.find(({ type }) => type === Number(savedRow.type));
      return [{ ...row, type: layout?.type ?? row.type, isHidden: savedRow.isHidden }];
    }),
    // Rows that were added in a newer version
    ...HOME_ROWS.filter((row) => !savedRows.some(({ id }) => id === row.id)),
  ];
}

function setHomeRows(rows: HomeRow[]): void {
  const savedRows: SavedHomeRow[] = rows.map(({ id, type, isHidden }) => ({
    id,
    type,
    isHidden: isHidden ?? false,
  }));
  Application.setState(savedRows, "homeRows");
  Application.invalidateDiscoverSections();
}

export class HomeRowsForm extends Form {
  override getSections(): FormSectionElement<unknown>[] {
    const rows = getHomeRows();
    const shownRows = rows.filter((row) => !row.isHidden);
    const hiddenRows = rows.filter((row) => row.isHidden);

    return [
      EditSection("shownRows", {
        id: "shownRows",
        header: "Shown",
        footer: "Hold to reorder, swipe to hide, and tap to change the layout.",
        items: shownRows.map((row) =>
          row.type === DiscoverSectionType.genres
            ? LabelRow(row.id, { title: row.title })
            : MenuRow(row.id, {
                title: row.title,
                // The trending lists don't have the chapters that chapter updates open
                items: LAYOUTS.filter(
                  ({ type }) =>
                    type !== DiscoverSectionType.chapterUpdates ||
                    !row.path?.startsWith("trending"),
                ).map(({ type, title }) => ({ id: type.toString(), title })),
                value: row.type.toString(),
                onSelect: closureSelector(this, `layout-${row.id}`, async (type) => {
                  setHomeRows(
                    rows.map((other) =>
                      other.id === row.id ? { ...other, type: Number(type) } : other,
                    ),
                  );
                  this.reloadForm();
                }),
              }),
        ),
        allowReorder: true,
        onReorder: closureSelector(this, "reorder", async (sourceIndex, destinationIndex) => {
          shownRows.splice(destinationIndex, 0, ...shownRows.splice(sourceIndex, 1));
          setHomeRows([...shownRows, ...hiddenRows]);
          this.reloadForm();
        }),
        allowDeletion: true,
        onDeletion: closureSelector(this, "hide", async (index) => {
          const row = shownRows[index];
          setHomeRows(
            rows.map((other) => (other.id === row?.id ? { ...other, isHidden: true } : other)),
          );
          this.reloadForm();
        }),
      }),
      Section(
        { id: "hiddenRows", header: "Hidden", footer: "Tap to show a row." },
        hiddenRows.map((row) =>
          LabelRow(row.id, {
            title: row.title,
            onSelect: closureSelector(this, `show-${row.id}`, async () => {
              setHomeRows([
                ...shownRows,
                { ...row, isHidden: false },
                ...hiddenRows.filter(({ id }) => id !== row.id),
              ]);
              this.reloadForm();
            }),
          }),
        ),
      ),
      Section("reset", [
        ButtonRow("reset", {
          title: "Reset Rows",
          onSelect: closureSelector(this, "reset", async () => {
            setHomeRows([]);
            this.reloadForm();
          }),
        }),
      ]),
    ];
  }
}
