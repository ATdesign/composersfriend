# Composer's Friend #

A tool for helping learning guitar and composing songs.

Comprises a library and application. The application can always be accessed online at https://atdesign.ee/music/ (you will be redirected to GitHub pages where the application is hosted and so always up to date with the master branch here).

## Version 2 ##

Version 2 is a rewrite in TypeScript: a library in three layers and three applications built from it: Composer's Friend, Sax Player's Friend and Flute Player's Friend.

| Folder | What it holds |
|---|---|
| `src/core` | Music theory, the sequencer, instrument models and the bus between widgets. No page, no sound. |
| `src/audio` | Sound and MIDI for the sequencer, through Tone.js and the browser's Web MIDI. |
| `src/ui` | The widgets as custom elements: `<cf-fretboard>`, `<cf-keyboard>`, `<cf-circle-of-fifths>`, `<cf-progression-map>`, `<cf-chord-builder>`, `<cf-sequencer>`, `<cf-fingering-chart>`, `<cf-staff-note>`, `<cf-staff-chord>`. |
| `src/app` | Composer's Friend, `<cf-app>`, and the page parts all applications share. |
| `src/wind`, `sax`, `flute` | The page of a wind instrument: a note sequencer with fingering charts. Sax Player's Friend, `<sf-app>`, and Flute Player's Friend, `<ff-app>`, are that page for the alto saxophone and for the concert flute. |
| `legacy`, `js`, `css`, `svg` | The first version of the page and what it loads. `js/composer-tools.js` stays at its address for pages that load it from this site. |

### Working on it ###

Node 22 or newer.

| Command | What it does |
|---|---|
| `npm install` | Fetches the tools and libraries. |
| `npm run dev` | Serves the repository at http://localhost:5173. Composer's Friend is the start page, Sax Player's Friend is at `sax/` and Flute Player's Friend at `flute/`; `dev/widgets.html` and `dev/audio-check.html` show the parts on their own; `legacy/` is the first version. |
| `npm run typecheck`, `npm run check`, `npm test` | Type check, lint and format check, tests. The widget tests run in a browser that is already installed: Edge on Windows, Chrome elsewhere. |
| `npm run build` | Writes the site to `dist/`: the three applications (the sax app under `dist/sax/`, the flute app under `dist/flute/`), the library files under `dist/lib/`, the first version under `dist/legacy/`. |
| `npm run preview` | Serves `dist/` at http://localhost:4173. |

### Using the widgets on another page ###

One script tag is enough; `examples/script-tag.html` is a complete page.

```html
<cf-circle-of-fifths bus="main"></cf-circle-of-fifths>
<cf-fretboard bus="main" tuning="E2A2D3G3B3E4"></cf-fretboard>
<script src="lib/composers-friend.iife.js"></script>
```

Elements with the same `bus` value work together. `src/ui/theme.ts` lists the CSS variables that change the look.

### More ###

- `docs/REFACTORING_PLAN.md`: how version 2 is built and why.
- `docs/BUG_AUDIT.md`: the defects of the first version and where each one went.
- `docs/CUT_OVER.md`: how the live site was switched to version 2, and how to go back.

## Licence ##

The code is under the MIT licence (see `LICENSE`).

The piano samples in `sounds/salamander` are the Salamander Grand Piano by Alexander Holm, under CC BY 3.0; the README in that folder comes with them.
