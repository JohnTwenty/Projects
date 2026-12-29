# Projects

Various AI coding experiments. [Browse all games on GitHub Pages](https://johntwenty.github.io/Projects/).

## SweeperGame

[Play SweeperGame](https://johntwenty.github.io/Projects/SweeperGame/index.html), a 5×5 Minesweeper game.

## SweeperGame2

[Play SweeperGame2](https://johntwenty.github.io/Projects/SweeperGame2/index.html), a version with PNG sprites and unit tests.

## Derelict

[Play Derelict](https://johntwenty.github.io/Projects/public/game.html), a turn-based tactical game. [Open the map editor](https://johntwenty.github.io/Projects/public/index.html) to create missions or see the [project documentation](Derelict/README.md).

## Preview a pull request

For branches in this repository targeting `main`, look for the GitHub Actions comment with **Preview games** and **Open editor** links. The URL stays the same across commits, for example `https://johntwenty.github.io/Projects/pr-preview/84/` for PR #84.

The [Pages publisher](https://github.com/JohnTwenty/Projects/actions/workflows/pages.yml) rebuilds `main` and open PR heads together. Closing or merging a PR removes its folder on the next deployment. Failed previews are omitted. A failed main build leaves the previous site online. To refresh all previews manually, run **Deploy games and PR previews** on `main`.

Previews are public and share browser storage with the live site. Use a separate browser profile to isolate saved missions. Forks run checks only.
