// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ButtonRow,
  closureSelector,
  Form,
  LabelRow,
  NavigationRow,
  Section,
  SelectRow,
  StepperRow,
  ToggleRow,
  WebViewRow,
  type FormSectionElement,
} from "@paperback/types";

import { DOMAIN, SORTING_OPTIONS, STATUSES, SUBTITLES } from "../models";
import { getSession, refreshSession, signOut } from "../network";
import { HomeRowsForm } from "./homeRows";

export function getShowNovels(): boolean {
  return (Application.getState("showNovels") as boolean | undefined) ?? true;
}

function setShowNovels(value: boolean): void {
  Application.setState(value, "showNovels");
  Application.invalidateDiscoverSections();
}

export function getSubtitles(): string[] {
  return (Application.getState("subtitles") as string[] | undefined) ?? ["chapter"];
}

function setSubtitles(value: string[]): void {
  Application.setState(value, "subtitles");
  Application.invalidateDiscoverSections();
}

export function getDefaultSorting(): string {
  return (Application.getState("defaultSorting") as string | undefined) ?? "latest";
}

function setDefaultSorting(value: string): void {
  Application.setState(value, "defaultSorting");
}

export function getShowLockedChapters(): boolean {
  return (Application.getState("showLockedChapters") as boolean | undefined) ?? false;
}

function setShowLockedChapters(value: boolean): void {
  Application.setState(value, "showLockedChapters");
  Application.invalidateDiscoverSections();
}

export function getSkippedStatuses(): string[] {
  return (Application.getState("skippedStatuses") as string[] | undefined) ?? [];
}

function setSkippedStatuses(value: string[]): void {
  Application.setState(value, "skippedStatuses");
}

// Titles with at least this many unread chapters are skipped, unless it is 0
export function getUnreadLimit(): number {
  // The app saves every 0 as false
  return Number(Application.getState("unreadLimit") ?? 0);
}

function setUnreadLimit(value: number): void {
  Application.setState(value, "unreadLimit");
}

export class SettingsForm extends Form {
  override getSections(): FormSectionElement<unknown>[] {
    const isSignedIn = getSession() !== undefined;

    return [
      Section({ id: "browsing", header: "Browsing" }, [
        NavigationRow("homeRows", {
          title: "Home Rows",
          subtitle: "Choose, reorder, and restyle the rows",
          form: new HomeRowsForm(),
        }),
        ToggleRow("showNovels", {
          title: "Show Novels",
          subtitle: "Includes novels in the home rows and when searching for a title",
          value: getShowNovels(),
          onValueChange: closureSelector(this, "showNovels", async (value) => {
            setShowNovels(value);
            this.reloadForm();
          }),
        }),
        SelectRow("subtitles", {
          title: "Shown Below Titles",
          layout: "list",
          value: getSubtitles(),
          items: SUBTITLES,
          minItemCount: 0,
          maxItemCount: SUBTITLES.length,
          onValueChange: closureSelector(this, "subtitles", async (value) => {
            setSubtitles(value);
            this.reloadForm();
          }),
        }),
        SelectRow("defaultSorting", {
          title: "Default Sorting",
          subtitle: "Used when searching without a title",
          layout: "list",
          value: [getDefaultSorting()],
          items: SORTING_OPTIONS.map((option) => ({ id: option.id, title: option.label })),
          minItemCount: 1,
          maxItemCount: 1,
          onValueChange: closureSelector(this, "defaultSorting", async (value) => {
            setDefaultSorting(value[0]!);
            this.reloadForm();
          }),
        }),
      ]),
      Section({ id: "chapters", header: "Chapters" }, [
        ToggleRow("showLockedChapters", {
          title: "Show Locked Chapters",
          subtitle:
            "Lists early access and paid chapters with a 🔒. They open if your account has access to them.",
          value: getShowLockedChapters(),
          onValueChange: closureSelector(this, "showLockedChapters", async (value) => {
            setShowLockedChapters(value);
            this.reloadForm();
          }),
        }),
      ]),
      Section(
        {
          id: "updates",
          header: "Library Updates",
          footer:
            "Comics without a new chapter are skipped when possible, which makes updates faster.",
        },
        [
          SelectRow("skippedStatuses", {
            title: "Skip by Status",
            subtitle: "Checks these titles once a month instead",
            layout: "list",
            value: getSkippedStatuses(),
            items: STATUSES,
            minItemCount: 0,
            maxItemCount: STATUSES.length,
            onValueChange: closureSelector(this, "skippedStatuses", async (value) => {
              setSkippedStatuses(value);
              this.reloadForm();
            }),
          }),
          StepperRow("unreadLimit", {
            title: "Skip by Unread Chapters",
            subtitle: getUnreadLimit()
              ? `Skips titles with ${getUnreadLimit()} or more unread chapters`
              : "Off",
            value: getUnreadLimit(),
            minValue: 0,
            maxValue: 100,
            stepValue: 1,
            loopOver: false,
            onValueChange: closureSelector(this, "unreadLimit", async (value) => {
              setUnreadLimit(value);
              this.reloadForm();
            }),
          }),
        ],
      ),
      Section(
        {
          id: "account",
          header: "Account",
          footer: isSignedIn
            ? "Opens the locked chapters that your account has access to. Track a comic with this extension to sync its progress with your bookmarks."
            : "Syncs your progress with your bookmarks, and opens the locked chapters that your account has access to. Sign in on the website, then close the page. The extension never sees your password.",
        },
        isSignedIn
          ? [
              LabelRow("signedIn", { title: "Signed In" }),
              ButtonRow("signOut", {
                title: "Sign Out",
                onSelect: closureSelector(this, "signOut", async () => {
                  try {
                    await signOut();
                  } finally {
                    this.reloadForm();
                  }
                }),
              }),
            ]
          : [
              WebViewRow("signIn", {
                title: "Sign In",
                request: { url: `${DOMAIN}/login`, method: "GET" },
                onComplete: closureSelector(this, "signIn", async (cookies) => {
                  const cookie = cookies.find(
                    ({ name, domain }) =>
                      name === "refresh_token" && domain.endsWith("asurascans.com"),
                  );
                  if (!cookie?.value) {
                    throw new Error("You were not signed in when the page was closed");
                  }

                  await refreshSession(decodeURIComponent(cookie.value));
                  this.reloadForm();
                }),
                onCancel: closureSelector(this, "signInCancel", async () => {}),
              }),
            ],
      ),
    ];
  }
}
