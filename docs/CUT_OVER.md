# Switching the live site to version 2

Written 2026-12-09, at the end of phase P6, and brought up to date on 2026-12-10. The commit of step 1 exists locally on `master`; nothing has been pushed. Every step needs the owner, because it pushes to GitHub or changes a repository setting.

## Where things stand

- The live site is the root of `master`, served by GitHub Pages straight from the branch, with no build.
- Version 2 is on `refactor-2026`. Its root `index.html` is a source file that only works after a build, so **merging it into `master` before Pages is switched to "GitHub Actions" would break the live site.**
- `refactor-2026` carries the workflow that builds and publishes the site: `.github/workflows/pages.yml`. It runs on pushes to `master`.

## The steps, in order

### 1. Give `master` a workflow that publishes the repository as it is

`master` has this file as `.github/workflows/pages.yml`, in a local commit named "Publish the site through a GitHub Actions workflow, as it is". Push `master`. The workflow publishes exactly what the branch holds, so the site does not change.

```yaml
name: Deploy the site

on:
  push:
    branches: [master]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/upload-pages-artifact@v5
        with:
          path: .
      - id: deployment
        uses: actions/deploy-pages@v5
```

The workflow will fail on this first push, because Pages still serves from the branch. That is expected; step 2 fixes it.

### 2. Switch the Pages source

In the repository on GitHub: Settings, Pages, "Build and deployment", Source: **GitHub Actions**.

Then run the workflow by hand (Actions, "Deploy the site", "Run workflow") and check that the live site looks and works as before. From here on the site is whatever the workflow publishes.

### 3. Merge version 2

Merge `refactor-2026` into `master` with `git merge --no-ff refactor-2026`, and push. `--no-ff` leaves one merge commit, which is what going back reverts.

Both branches have a workflow file of the same name, which would stop the merge with a conflict. That is settled already: `refactor-2026` has the commit of step 1 merged in, with the workflow that builds kept, so this merge needs no decision. It replaces the workflow of step 1 with the one that builds, and publishes:

| Address | What is there |
|---|---|
| `/` | Version 2 of the application |
| `/sax/` | Sax Player's Friend (added in P7) |
| `/legacy/` | The first version of the page |
| `/js/composer-tools.js` | The old script, unchanged, for pages that load it from this site |
| `/js/`, `/css/`, `/svg/`, `/images/` | What the old page and the old script load, at the addresses they always had |
| `/lib/` | The library: ES modules and `composers-friend.iife.js` |
| `/examples/script-tag.html` | A page that uses the widgets from one script tag |
| `/sounds/salamander/` | The piano samples |

### 4. Check

- The application at `/`: choose a key, add chords, play, switch to the piano.
- The sax app at `/sax/`: enter notes on the keyboard, play, and with a MIDI keyboard turn on MIDI input and record a take.
- `/legacy/` still works.
- A page of yours that loads `js/composer-tools.js` from this site still works.
- MIDI with a real device, which has not been tried yet (see the plan, section 3.5).

## Going back

Revert the merge commit on `master` (`git revert -m 1` with the commit) and push. The workflow of step 1 comes back with the revert and publishes the old site again.

## What is not decided

- **Files that only the old page needs.** `js/d3.min.js`, `js/jquery-3.1.1.min.js`, `js/uikit.js`, `js/Tone.min.js`, `js/mousetrap.min.js`, `js/d3-simple-slider.min.js`, `css/` and the three SVG files stay published as long as the old page does. Whether pages outside this site load any of them decides if they can go when `/legacy/` goes.
- **When `/legacy/` goes.** The plan keeps it until the new application is accepted as its replacement.
- **The old sax app.** It lives in its own repository and on its own page, and nothing here touches either. Whether that page stays, or points to `/sax/` on this site, is the owner's call.
