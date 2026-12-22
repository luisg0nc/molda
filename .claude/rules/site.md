---
paths:
  - "site/**"
---

## The site

`site/` is molda.luisg.me: Astro 7 (on Vite 8, as the rest of the workspace is) with static output. Its Markdown is made by `@astrojs/markdown-remark`'s
`unified` (`astro.config.mjs`), not Astro's default Sätteri, since the link rewrite is a rehype plugin.
`pnpm site` builds it into `site/dist/`.

- It reads the repository around it at build: the app's `tokens.css` as it is, the toolkits' logos and manifests, each
  `toolkits/<id>/manual/index.md` as `/<id>/`, `docs/toolkits.md` as `/write-a-toolkit/` and `docs/manual/install.md`
  in `/install/`. A relative link of those files becomes a link to the file on GitHub (`src/rewriteLinks.mjs`).
- What is built fetches nothing from another origin and sets no cookies. `test/links.test.mjs` holds that, the links and
  their anchors, each page's title and description, and that no page or file names a local path. Cloudflare, which
  hosts the site, adds its Web Analytics script as it serves a page: it is wanted, and every page's footer says so.
- The header's link to the repository has its star count, read once at build from GitHub's public API with no token
  (`src/stars.mjs`, 3 s at most) and written as text: with no answer, or zero, there is no number. `MOLDA_SITE_STARS`
  (a number, or `none`) is taken in its place and GitHub is not asked: CI's step that runs `pnpm test:site` and the
  builds of `test/stars.test.mjs` set it, and no `site` script ever does, since a deploy's build has to ask. Run
  `MOLDA_SITE_STARS=none pnpm test:site` by hand.
- With `prefers-reduced-motion`, and with no script, a page is whole and still: the model is never fetched, the scroll
  drives nothing and the word stands in the mascot's place. What moves is started through `whenMotion` alone.
- "How it works" is a section of the home page, `/#how-it-works` (`components/Story.astro`), before the last screen.
  `/how-it-works/` only leads there (a meta refresh and a link). The header links to neither: the pages' own buttons lead
  to the section. The page's one scroll is shared by `model/scroll.mjs`: the model's last move ends before the section's
  top, where its view draws nothing, and the story (`story.mjs`) leaves its first frame only below it. The story's script
  and its drawings (files of their own, `pages/story/`) are fetched when the section is near (`story-start.mjs`); the room it takes played is made at once.
  `test/story.test.mjs` holds all of this, and that the last screen is reached with nothing held.
- The home page asks for each font it draws with from its head (`pages/index.astro`): `load` then waits for them, and a
  reload part way down ends where it was left. A font first asked for as the page is laid out may come after the browser
  has put the scroll back, and the reader then moves by as much as the page above shrinks. `test/story.test.mjs` holds
  that the head's list is what the page asks for when it is handed over with those preloads taken out, since a preload
  fetches its file whether or not anything is drawn with it: a face the page begins or ceases to draw with fails the test
  until the list says so.
- `test/links.test.mjs` lists every address the site ever had, and each still answers.
- The home page's model is a real MOLDA build of `site/demo/sim-panel/`, kept in `public/model/` and made by hand
  (`site/demo/README.md`). `test/model.test.mjs` holds its size and that it was made from the demo as it is: change a
  file of the demo and make it again. The page quotes the checks from `demo/made.json`.
- The header is one, `Base.astro`'s, and its box is set in `styles/base.css` alone: a centred frame (`--frame`, 1520 px
  between the gutters; 16 px gutters up to 920 px). A page's sheet may lay it over what is under it, and never sizes,
  pads or centres it. `test/header.test.mjs` holds it in the same place on every page.
- The ground is one, `--ground` with the pegboard's dots, set in `styles/base.css` alone: no page's sheet gives its own
  or fills a side of the window. `test/ground.test.mjs` holds it on every page in both themes.
- Over 920 px the home page's words and model's canvas stand in that frame too, and the type grows with the window up to
  it. `test/layout.test.mjs` measures it. Both run in headless Chromium (`test/browser.mjs`, with scrollbars drawn;
  skipped where `pnpm -C site exec playwright install --only-shell chromium` was never run, except under `CI=true`).
  `test/labels.test.mjs` holds where the words reach, as measured there: change the words'
  size or a view's `span` or `shift` and measure them again.
- The mascot (`src/mascot.mjs`, `MASCOT` of `src/site.mjs`) is Anthropic's, as `NOTICE` says. Each toolkit's line has
  one scene, torno's and pino's as their sites drew them, and all five are drawn in one frame, so that the creature is
  the same size in every line. `test/motion.test.mjs` holds that each scene has its own things and that the sentence
  reads whole. A line shows a scene at little more than the height of its letters: draw large shapes, and look at it at
  that size in both themes.
- The quickstart's three pages have one layout and the chapters and the guide another. Text people read goes through
  the humanizer, with no long dash.
