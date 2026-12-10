# Switching the live site to version 2

**Done on 2026-12-10, by the owner.** The live site is version 2. It is built and published by `.github/workflows/pages.yml` on every push to `master`. What follows is the record of the steps, what is still worth checking, and how to go back.

## Where things stood before

- The live site was the root of `master`, served by GitHub Pages straight from the branch, with no build.
- Version 2 was on `refactor-2026`. Its root `index.html` is a source file that only works after a build, so merging it into `master` before Pages was switched to "GitHub Actions" would have broken the live site.
- `refactor-2026` carried the workflow that builds and publishes the site. It runs on pushes to `master`.

## The steps that were taken, in order

### 1. Give `master` a workflow that publishes the repository as it is

`master` got this file as `.github/workflows/pages.yml`, in the commit "Publish the site through a GitHub Actions workflow, as it is" (`c66bfd4`), and was pushed. The workflow publishes exactly what the branch holds, so the site did not change.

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

These notes used to say that the first run would fail while Pages still served from the branch. It did not fail: it ran through and published the branch as it was.

### 2. Switch the Pages source

In the repository on GitHub: Settings, Pages, "Build and deployment", Source: **GitHub Actions**. This is a setting of the repository. The account has a Pages page of its own, which only lists verified domains and has no such switch.

With that source the site is whatever the workflow publishes, and GitHub no longer publishes the branch itself on every push. Had the source stayed on the branch, the merge of step 3 would have put unbuilt source on the site.

### 3. Merge version 2

`refactor-2026` was merged into `master` with `git merge --no-ff refactor-2026` and pushed: the merge commit is `27fe6c6`. `--no-ff` left that one merge commit, which is what going back reverts.

Both branches had a workflow file of the same name, which would have stopped the merge with a conflict. That was settled beforehand: `refactor-2026` took in the commit of step 1, with the workflow that builds kept, so the merge needed no decision. It replaced the workflow of step 1 with the one that builds, which publishes:

| Address | What is there |
|---|---|
| `/` | Version 2 of the application |
| `/sax/` | Sax Player's Friend (added in P7) |
| `/flute/` | Flute Player's Friend (added after the cut-over) |
| `/legacy/` | The first version of the page |
| `/js/composer-tools.js` | The old script, unchanged, for pages that load it from this site |
| `/js/`, `/css/`, `/svg/`, `/images/` | What the old page and the old script load, at the addresses they always had |
| `/lib/` | The library: ES modules and `composers-friend.iife.js` |
| `/examples/script-tag.html` | A page that uses the widgets from one script tag |
| `/sounds/salamander/` | The piano samples |

## Still worth checking on the live site

- The application at `/`: choose a key, add chords, play, switch to the piano.
- The sax app at `/sax/`: enter notes on the keyboard, play, and with a MIDI keyboard turn on MIDI input and record a take.
- The flute app at `/flute/`, once it is published: the same, and the fingerings against a flute.
- `/legacy/` still works.
- A page of yours that loads `js/composer-tools.js` from this site still works.
- MIDI with a real device, which has not been tried yet (see the plan, section 3.5).

## Going back

Revert the merge commit on `master` and push: `git revert -m 1 27fe6c6`. The workflow of step 1 comes back with the revert and publishes the old site again.

## What is not decided

- **Files that only the old page needs.** `js/d3.min.js`, `js/jquery-3.1.1.min.js`, `js/uikit.js`, `js/Tone.min.js`, `js/mousetrap.min.js`, `js/d3-simple-slider.min.js`, `css/` and the three SVG files stay published as long as the old page does. Whether pages outside this site load any of them decides if they can go when `/legacy/` goes.
- **When `/legacy/` goes.** The plan keeps it until the new application is accepted as its replacement.
- **The old sax app.** It lives in its own repository and on its own page, and nothing here touches either. Whether that page stays, or points to `/sax/` on this site, is the owner's call.
