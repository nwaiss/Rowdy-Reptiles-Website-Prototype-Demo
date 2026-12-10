# Rowdy-Reptiles-Website-Prototype-Demo
A non-functioning version of the Rowdy Reptiles website, used to get the real site approved.

It's a fully static copy of the real site's front end with **no server**. The page code
(`app.js`, `admin.js`, `styles.css`, `admin.css`) is the same as on the real site.
[`public/mock-api.js`](public/mock-api.js) stands in for the server: it answers every
`/api/...` request inside the browser, with the same routes and responses. Everything an
admin changes is saved to your browser's `localStorage` only, and nothing is sent
anywhere.

## Try it
Open it through `npm run serve` (or the GitHub Pages link), not by
double-clicking the HTML files: browsers block the site's fonts on pages
opened straight from disk.

- **Public page:** the hero, an urgent notice (only while one is posted), the live line
  counter, the GroupMe / Instagram buttons and the line rules.
- **Privacy and accessibility pages:** linked from the footer (`privacy.html`,
  `accessibility.html`), along with the University of Florida links UF's web
  standards ask for. The footer's contact email is hidden here because the demo
  has no real address.
- **Admin:** use the button in the footer (`admin.html`). The demo password is
  **`rowdydemo`**, also shown on the login form.
- **Things to try:**
  - start a line, then type how many people are banded and how many were
    counted after the last banded person (the public count is the two
    added together, shown with a note that it's an estimate);
  - press No More Bands;
  - switch to the stadium count (orange) and type the admitted total;
  - press Capacity Reached;
  - undo either flag (two confirmations);
  - post, edit and take down an urgent message (it shows in red under the
    title, with the time it was posted or updated);
  - post an "Information to Know" message (blue, under the urgent one), for
    things like when banding starts or the final line check time;
  - change the GroupMe and Instagram links, and the note under the line
    counter (each in its own editor, like the rules);
  - edit the line rules (headings, paragraphs and bulleted rules; the
    defaults are the UAA's official Rowdy Rally rules).

  Open the public page in a second tab to see changes there. Both tabs
  share this browser's storage.

Differences from the real site, on purpose:
- The real site has no Admin link; its dashboard lives at a secret URL behind a
  hashed password.
- This demo is ahead of the real site right now: the typed banded / counted
  line count, Information to Know, and the sectioned rules haven't been
  ported yet. (The real site still reads its count from a Google Sheet.)
- The real site keeps state on its server, so every visitor sees the same thing.

## Preview locally
No build step: `public/` is the deployable site as-is.
```
npm run serve
```

## Deploy to GitHub Pages
Push to `main`, and the included workflow
([`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)) publishes
`public/` to GitHub Pages automatically. In the repo's Settings → Pages, set the source
to "GitHub Actions" once.

## Scripts
| Command | What it does |
| --- | --- |
| `npm run serve` | Serves `public/` locally. |
| `npm run build-wordmark` | Rebuilds `public/logo-wordmark.png` from `Images/logo.png` (crop + resize). |
| `npm run generate-gator-skin` | Regenerates the hero texture `public/gator-skin.png`. |
