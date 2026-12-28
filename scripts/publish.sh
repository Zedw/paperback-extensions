#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Zedw
#
# SPDX-License-Identifier: AGPL-3.0-or-later

# Publishes the bundled extensions to the folder of their branch on gh-pages, which GitHub Pages
# shows. The stable branch also publishes the front page.
# Usage: scripts/publish.sh <branch>
set -euo pipefail

branch=$1
pages=$(mktemp -d)

if git ls-remote --exit-code origin refs/heads/gh-pages; then
  git fetch --depth=1 origin gh-pages
  git worktree add -B gh-pages "$pages" FETCH_HEAD
else
  git worktree add --orphan -b gh-pages "$pages"
fi

rm -rf "${pages:?}/${branch:?}"
mkdir -p "$pages/$branch"
cp -r bundles/. "$pages/$branch"
# The front page shows a part of these
for readme in src/*/README.md; do
  cp "$readme" "$pages/$branch/$(basename "$(dirname "$readme")")/"
done
if [ "$branch" = "0.9/stable" ]; then cp -r site/. "$pages"; fi
# Without this file, GitHub leaves out files that start with an underscore
touch "$pages/.nojekyll"

git -C "$pages" add --all
git -C "$pages" \
  -c user.name="github-actions[bot]" \
  -c user.email="github-actions[bot]@users.noreply.github.com" \
  commit --allow-empty --message "Publish $branch"
# The checks of the hook already passed before publishing
git push --no-verify origin gh-pages
git worktree remove --force "$pages"
