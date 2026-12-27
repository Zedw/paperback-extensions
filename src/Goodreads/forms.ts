// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
// SPDX-FileCopyrightText: 2026 zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AdvancedSearchForm,
  ButtonRow,
  closureSelector,
  Form,
  FormConfirmationError,
  InputRow,
  LabelRow,
  MenuRow,
  Section,
  SelectRow,
  StepperRow,
  ToggleRow,
  WebViewRow,
  type Cookie,
  type FormSectionElement,
} from "@paperback/types";

import {
  CURRENTLY_READING_SHELF,
  DEFAULT_GENRE,
  DOMAIN,
  GENRES,
  READ_SHELF,
  type BookStatus,
  type SearchMetadata,
  type Shelf,
  type Volume,
} from "./models";
import { endSession, sessionInterceptor } from "./network";
import {
  finishBook,
  getAccountName,
  getBookStatus,
  getShelves,
  getTags,
  getVolumes,
  rateBook,
  shelveBook,
  tagBook,
  unshelveBook,
} from "./utils";

export function getSignedInName(): string | undefined {
  return (Application.getState("accountName") as string | null | undefined) ?? undefined;
}

export function setSignedInName(value: string | undefined): void {
  Application.setState(value ?? null, "accountName");
}

export function getTrackVolumes(): boolean {
  return (Application.getState("trackVolumes") as boolean | undefined) ?? true;
}

export function setTrackVolumes(value: boolean): void {
  Application.setState(value, "trackVolumes");
}

export class SettingsForm extends Form {
  override getSections(): FormSectionElement<unknown>[] {
    const name = getSignedInName();

    return [
      name === undefined
        ? Section(
            {
              id: "signIn",
              footer:
                "Opens the website of Goodreads. Close it when you are signed in there. The extension never sees your password.",
            },
            [
              WebViewRow("signIn", {
                title: "Sign In",
                request: { url: `${DOMAIN}/user/sign_in`, method: "GET" },
                onComplete: closureSelector(this, "signIn", async (cookies: Cookie[]) => {
                  await this.signIn(cookies);
                }),
                onCancel: closureSelector(this, "cancelSignIn", async () => {}),
              }),
            ],
          )
        : Section("account", [
            LabelRow("name", { title: "Signed In As", value: name }),
            ButtonRow("signOut", {
              title: "Sign Out",
              onSelect: closureSelector(this, "signOut", async () => {
                endSession();
                setSignedInName(undefined);
                this.reloadForm();
              }),
            }),
          ]),
      Section(
        {
          id: "tracking",
          footer:
            "Goodreads tracks volumes instead of chapters. When this is on, reading a chapter shelves its volume as Currently Reading, and the volumes before it as Read. When it is off, or when a volume is unknown, only the linked book is shelved.",
        },
        [
          ToggleRow("trackVolumes", {
            title: "Track Every Volume",
            value: getTrackVolumes(),
            onValueChange: closureSelector(this, "trackVolumes", async (value: boolean) => {
              setTrackVolumes(value);
              this.reloadForm();
            }),
          }),
        ],
      ),
    ];
  }

  private async signIn(cookies: Cookie[]): Promise<void> {
    endSession();
    sessionInterceptor.addCookies(cookies);
    try {
      setSignedInName(await getAccountName());
    } catch (error) {
      // Closing the website without signing in also completes the row
      endSession();
      throw error;
    }
    this.reloadForm();
  }
}

export class SearchForm extends AdvancedSearchForm {
  private genre: string;

  constructor(metadata: SearchMetadata | undefined) {
    super();
    // The app doesn't accept a value that isn't part of the menu
    this.genre = GENRES.find(({ id }) => id === metadata?.genre)?.id ?? DEFAULT_GENRE;
  }

  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section(
        {
          id: "filters",
          footer: "Goodreads can't combine these with a title, so they only apply without one.",
        },
        [
          MenuRow("genre", {
            title: "Genre",
            items: GENRES,
            value: this.genre,
            onSelect: closureSelector(this, "genre", async (value: string) => {
              this.genre = value;
              this.reloadForm();
            }),
          }),
        ],
      ),
    ];
  }

  override getSearchQueryMetadata(): SearchMetadata {
    return { genre: this.genre };
  }
}

type ProgressFormData = {
  shelves: Shelf[];
  tags: Shelf[];
};

// Manages the linked book, or another volume of its series
export class ProgressForm extends Form {
  override readonly requiresExplicitSubmission = true;

  private volumeId: string;
  private data: ProgressFormData | undefined;
  private saved: BookStatus | undefined;
  private volumes: Volume[] = [];
  private volumesMessage: string | undefined;
  private changed: Omit<BookStatus, "bookId"> = { tags: [], rating: 0 };
  private newTag = "";
  private finishEarlierVolumes = false;
  private error: string | undefined;

  constructor(private readonly mangaId: string) {
    super();
    this.volumeId = mangaId;
  }

  override formWillAppear(): void {
    // The form also appears again after closing one of its rows, which shouldn't undo any changes
    if (this.saved) return;

    void this.load();
    void this.loadVolumes();
  }

  override getSections(): FormSectionElement<unknown>[] {
    if (this.error) {
      return [
        Section("error", [
          LabelRow("error", { title: "Failed to Load", subtitle: this.error }),
          ButtonRow("retry", {
            title: "Try Again",
            onSelect: closureSelector(this, "retry", async () => this.load()),
          }),
        ]),
      ];
    }
    if (!this.data || !this.saved) {
      return [Section("loading", [LabelRow("loading", { title: "Loading..." })])];
    }

    const { shelves, tags } = this.data;
    const { shelf, rating } = this.changed;
    const earlierVolumes = this.getEarlierVolumes();
    // New tags aren't part of the account until they are saved
    const tagIds = new Set([...tags.map(({ id }) => id), ...this.changed.tags]);

    return [
      Section("volume", [
        LabelRow("volumesMessage", {
          title: "Other Volumes",
          subtitle: this.volumesMessage,
          isHidden: this.volumesMessage === undefined,
        }),
        MenuRow("volume", {
          title: "Volume",
          items: this.volumes.map(({ mangaId, title }) => ({ id: mangaId, title })),
          value: this.volumeId,
          isHidden: this.volumes.length < 2,
          onSelect: closureSelector(this, "volume", async (value: string) => {
            this.volumeId = value;
            await this.load();
          }),
        }),
      ]),
      Section("shelf", [
        MenuRow("shelf", {
          title: "Shelf",
          items: shelves,
          // The app doesn't accept a value that isn't part of the menu
          value: shelves.find(({ id }) => id === shelf)?.id,
          onSelect: closureSelector(this, "shelf", async (value: string) => {
            this.changed.shelf = value;
            this.reloadForm();
          }),
        }),
        ToggleRow("finishEarlierVolumes", {
          title: "Mark Earlier Volumes as Read",
          subtitle: `Takes a few seconds for each of the ${earlierVolumes.length} volumes`,
          value: this.finishEarlierVolumes,
          isHidden: earlierVolumes.length === 0,
          onValueChange: closureSelector(this, "finishEarlierVolumes", async (value: boolean) => {
            this.finishEarlierVolumes = value;
            this.reloadForm();
          }),
        }),
      ]),
      Section("rating", [
        StepperRow("rating", {
          title: "Rating",
          subtitle: rating > 0 ? "Out of 5 stars" : "Not rated",
          value: rating,
          minValue: 0,
          maxValue: 5,
          stepValue: 0.25,
          loopOver: false,
          onValueChange: closureSelector(this, "rating", async (value: number) => {
            this.changed.rating = value;
            this.reloadForm();
          }),
        }),
      ]),
      Section("tags", [
        SelectRow("tags", {
          title: "Tags",
          value: this.changed.tags,
          layout: "list",
          items: [...tagIds].map((id) => ({ id, title: decodeURIComponent(id) })),
          minItemCount: 0,
          maxItemCount: tagIds.size,
          isHidden: tagIds.size === 0,
          onValueChange: closureSelector(this, "tags", async (value: string[]) => {
            this.changed.tags = value;
            this.reloadForm();
          }),
        }),
        InputRow("newTag", {
          title: "New Tag",
          value: this.newTag,
          onValueChange: closureSelector(this, "newTag", async (value: string) => {
            this.newTag = value;
          }),
        }),
      ]),
      Section("remove", [
        ButtonRow("remove", {
          title: "Remove from Goodreads",
          isHidden: this.saved.shelf === undefined,
          onSelect: closureSelector(this, "remove", async () => {
            throw new FormConfirmationError(
              closureSelector(this, "confirmRemove", async () => {
                await unshelveBook(this.saved!.bookId);
                await this.load();
              }),
              "This also deletes your rating, review, and tags of this book on Goodreads.",
            );
          }),
        }),
      ]),
    ];
  }

  override async formDidSubmit(): Promise<void> {
    if (!this.saved) return;

    const { bookId, shelf, rating, tags } = this.saved;
    // Goodreads writes tags in lowercase, with dashes instead of spaces
    const newTag = encodeURIComponent(this.newTag.trim().toLowerCase().replace(/\s+/g, "-"));
    const changedTags = new Set(newTag ? [...this.changed.tags, newTag] : this.changed.tags);
    const addedTags = [...changedTags].filter((tag) => !tags.includes(tag));
    const removedTags = tags.filter((tag) => !changedTags.has(tag));

    if (!this.changed.shelf && (this.changed.rating > 0 || changedTags.size > 0)) {
      throw new Error("Choose a shelf first, only books on a shelf can have a rating or tags");
    }

    if (this.changed.shelf && this.changed.shelf !== shelf) {
      await shelveBook(bookId, this.changed.shelf);
    }
    if (this.changed.rating !== rating) await rateBook(bookId, this.changed.rating);
    if (addedTags.length > 0 || removedTags.length > 0) {
      await tagBook(bookId, addedTags, removedTags);
    }
    if (this.finishEarlierVolumes) {
      for (const volume of this.getEarlierVolumes()) await finishBook(volume.mangaId);
    }
  }

  // Empty for a volume that isn't started, as nothing shows that the ones before it are read
  private getEarlierVolumes(): Volume[] {
    const { shelf } = this.changed;
    if (shelf !== CURRENTLY_READING_SHELF && shelf !== READ_SHELF) return [];

    const current = this.volumes.find(({ mangaId }) => mangaId === this.volumeId)?.number;
    if (current === undefined) return [];

    return this.volumes.filter(({ number }) => number !== undefined && number < current);
  }

  private async load(): Promise<void> {
    this.error = undefined;
    this.saved = undefined;
    this.reloadForm();

    // The app calls this without waiting for it, so an error has to be shown by the form itself
    try {
      const saved = await getBookStatus(this.volumeId);
      this.data ??= {
        shelves: await getShelves(),
        tags: await getTags(),
      };
      this.changed = { shelf: saved.shelf, tags: saved.tags, rating: saved.rating };
      this.newTag = "";
      this.finishEarlierVolumes = false;
      this.saved = saved;
    } catch (error) {
      this.error = String(error);
    }
    this.reloadForm();
  }

  // Separate from the rest, which can be used without waiting for the often slower series
  private async loadVolumes(): Promise<void> {
    this.volumesMessage = "Loading...";
    try {
      this.volumes = await getVolumes(this.mangaId);
      this.volumesMessage = undefined;
    } catch (error) {
      this.volumesMessage = `Failed to load, reopen this form to try again. ${String(error)}`;
    }
    this.reloadForm();
  }
}
