// SPDX-FileCopyrightText: 2026 Zedw
//
// SPDX-License-Identifier: AGPL-3.0-or-later

type Environment = { process: { env: Record<string, string | undefined> } };

// The websites can block GitHub, so it only runs the tests that don't need them. npm sets this
// variable to the name of the script.
export const IS_OFFLINE =
  (globalThis as unknown as Environment).process.env["npm_lifecycle_event"] === "test:offline";
