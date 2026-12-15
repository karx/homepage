# Proposal: extract `poem-tree.js` into kaaroCanopy

> Status: **proposal only**. Nothing has been built, and no repo has been created. Per plan, present, enable: the build starts only after Kartik approves.

## Summary

- **Repo** `karx/kaaroCanopy` (checked 2026-12-15: does not exist yet) · **npm** `kaaro-canopy` (matches the `kaaro-sessions` style; the name is free on npm) · **script-tag global** `KaaroCanopy`.
- **Consumption: both**, with one source. Ship an ESM build for npm and an IIFE build for `<script>` tags, served from npm through jsDelivr or unpkg with a pinned version. Jekyll uses the script tag.
- **Rebuild the renderer.** Drop Google Charts WordTree and draw a small, dependency-free SVG word tree. Measured on the live site: the Google chart stack (unpkg google-chart and its Polymer/ShadyCSS dependencies, plus gstatic loader and modules) accounts for about 80 third-party requests on a poem page. Because `_config.yml` loads the google-chart component site-wide, the home page pays about 73 of them too.
- **`colorPoemLine(n)` is an empty stub** and has been since the first commit (`85b4dad`, 2 Apr 2020). It is the missing half of the idea, because the line highlight in the poem is the reading anchor. Rebuild it as a real current-line and current-word highlight.
- kaaroCatalogue exists (public, MIT, `kaaro-catalogue` in package.json, but **not published to npm**, and its Pages URL returns 404). kaaroSessions is the better template for packaging: npm `kaaro-sessions`, zero dependencies, `node --test`, tag-triggered release with provenance, and a Pages demo.

## What exists today (karx/homepage @ master `1e6e8e1`)

| Where | What |
|---|---|
| `assets/js/poem-tree.js` (168 lines) | All the logic. Plain script with globals, loaded by `_layouts/poem_viz.html:111`. |
| `_layouts/poem_viz.html` | Adds `#wordtree_basic` (the chart), an empty `#material_viz`, the play control `#play-poem` (a `<div>` with 🎶 and an empty `onclick`), the visible poem `#viz-poem`, and a hidden copy `#raw-poem` that the script reads. |
| `_includes/head/custom.html` | When `layout.ispoem` is set, loads `unpkg.com/@google-web-components/google-chart@3.0.0` and `www.gstatic.com/charts/loader.js`, and sets the two container heights. |
| `_config.yml` `head_scripts` | Loads the same google-chart web component **on every page of the site**, poem or not. |
| `assets/css/main.scss` `.poem-viz` | Hides `#play-poem` by default. Fixes `#wordtree_basic` to the right at `top:10vh` with `z-index:-1`, so it sits behind the poem. Colours the SVG text violet. |
| `_poems/*.md` (cheeti, dinkar, nrho), `_pages/dinkar_rashmirathi.md` (`/thepoem.html`) | Poem content, with `layout: poem_viz`. Live at akriya.co.in/poems/dinkar/. |
| `_poems/raw/streaming_data.txt`, `assets/images/thepoem/thepoem-dinkar.mp3` (10 MB) | Not referenced anywhere. |

No Liquid runs inside `poem-tree.js`. The coupling is through fixed element IDs, the hidden `#raw-poem` copy, the Google globals, and the CSS.

### What it does at runtime (checked on the live page)

- The chart is a faint violet overlay **behind** the poem text. Word size encodes frequency, and punctuation such as `,` and `?` shows up as its own node.
- Three placeholder phrases leak into the tree: `"Let's get started shall we"`, `"We are now live, time to get started"` and `"Getting started is 50% of सह job done"`. During playback, focusing `सह` shows the English test phrase.
- The play control is a non-focusable `<div>`, so keyboard users can't start playback. There is no pause, and playback can't be stopped.
- The current poem line is never highlighted (`colorPoemLine` is empty).

## Naming

| Item | Proposal | Notes |
|---|---|---|
| GitHub repo | `karx/kaaroCanopy` | CamelCase, like kaaroCatalogue and kaaroSessions. Free. |
| npm package | `kaaro-canopy` | Lowercase and hyphenated, like `kaaro-sessions`. Free (404). `kaarocanopy` is also free but breaks the pattern. |
| Global (IIFE) | `KaaroCanopy` | e.g. `KaaroCanopy.createCanopy(...)` |
| CSS classes / custom properties | `.kc-*` / `--kc-*` | Avoids clashes with theme CSS. Tokens map onto Register A. |
| Licence | MIT | Same as homepage and kaaroCatalogue. kaaroSessions is AGPL, which is heavier than a small embeddable library needs. |

## Repo layout

```
kaaroCanopy/
├─ src/
│  ├─ index.js          public API: createCanopy, parsePoem
│  ├─ parse.js          text → lines → words (Unicode-aware, keeps positions)
│  ├─ model.js          suffix/prefix index: focus word → branches before and after it
│  ├─ render-svg.js     SVG word tree: layout, focus styling, transitions
│  ├─ reader.js         wraps poem words in spans; current line/word highlight (the real colorPoemLine)
│  ├─ player.js         play / pause / step / speed timer
│  ├─ a11y.js           roles, live region, keyboard map, reduced motion
│  └─ canopy.css        default theme from Register A tokens, overridable through --kc-*
├─ dist/                built, published to npm and served by CDNs
│  ├─ kaaro-canopy.esm.js
│  ├─ kaaro-canopy.iife.js   (global KaaroCanopy)
│  └─ kaaro-canopy.css
├─ demo/                GitHub Pages demo: one poem, controls, theme toggle → karx.github.io/kaaroCanopy/
├─ examples/
│  ├─ script-tag.html   plain HTML with the IIFE
│  ├─ jekyll/           drop-in _includes/kaaro-canopy.html for karx/homepage
│  └─ esm/              Vite app importing from npm
├─ test/                node --test for parse/model; Playwright smoke for render, keyboard, reduced motion
├─ scripts/build.mjs    esbuild: ESM + IIFE + minified CSS, no runtime deps
├─ .github/workflows/   ci.yml · deploy-pages.yml (demo/) · release.yml (v*.*.* → npm publish --provenance)
├─ README.md  CHANGELOG.md  LICENSE (MIT)  package.json
```

`package.json` sketch:

```json
{
  "name": "kaaro-canopy",
  "type": "module",
  "main": "./dist/kaaro-canopy.iife.js",
  "module": "./dist/kaaro-canopy.esm.js",
  "exports": {
    ".": { "import": "./dist/kaaro-canopy.esm.js", "default": "./dist/kaaro-canopy.esm.js" },
    "./kaaro-canopy.css": "./dist/kaaro-canopy.css"
  },
  "unpkg": "./dist/kaaro-canopy.iife.js",
  "jsdelivr": "./dist/kaaro-canopy.iife.js",
  "files": ["dist/"],
  "sideEffects": ["./dist/*.css"],
  "license": "MIT"
}
```

## Public API (minimal)

```js
const canopy = createCanopy(el, {
  text,                 // poem as plain text; lines split on \n
  focusIndex: 0,        // starting word (flat index across the poem)
  reader: poemEl,       // optional: element holding the visible poem; enables the line/word highlight
  mode: "double",       // "double" (branches before and after the focus) | "suffix"
  speed: 250,           // ms per word during playback
  maxBranches: 6,       // cap per side, so long poems stay readable
  theme: "auto",        // "auto" | "light" | "dark"; colours come from --kc-* tokens
  reducedMotion: "auto" // honours prefers-reduced-motion
});

canopy.setFocus(i);          // jump to word i
canopy.play(); canopy.pause();
canopy.next(); canopy.prev();
canopy.setSpeed(ms);
canopy.on("focus", ({ index, word, line }) => {});
canopy.on("play" | "pause" | "end", handler);
canopy.destroy();            // removes DOM, listeners and timers
```

Events are plain callbacks registered with `on()`. There are no globals and no fixed IDs.

## Consumption: script tag, npm, or both

**Recommendation: both, built from one source.**

- **Script tag (IIFE)** is how static sites like the Jekyll homepage, CodePen and quick demos will use it. It needs no build step.
- **npm ESM** is for bundled apps and for pinning versions through a lockfile.
- The cost is one extra build target in `scripts/build.mjs`. That is small.

CDN note: jsDelivr and unpkg are third-party hosts. For homepage, vendor the pinned `dist/` files into `assets/vendor/kaaro-canopy/<version>/` so the page makes **zero third-party requests**. Other users can pick the CDN.

### Jekyll include for karx/homepage afterwards

`_includes/kaaro-canopy.html`:

```liquid
{% if layout.ispoem %}
<link rel="stylesheet" href="{{ '/assets/vendor/kaaro-canopy/0.1.0/kaaro-canopy.css' | relative_url }}">
<script defer src="{{ '/assets/vendor/kaaro-canopy/0.1.0/kaaro-canopy.iife.js' | relative_url }}"></script>
<script defer>
document.addEventListener('DOMContentLoaded', function () {
  var poem = document.getElementById('viz-poem');
  KaaroCanopy.createCanopy(document.getElementById('canopy'), {
    text: poem.innerText,
    reader: poem
  });
});
</script>
{% endif %}
```

`_layouts/poem_viz.html` then only needs `<div id="canopy" aria-label="Word tree"></div>` and `{% include kaaro-canopy.html %}`. The hidden `#raw-poem` copy is no longer needed.

## Separation from Jekyll

| Stays in karx/homepage | Moves to / is rebuilt in kaaroCanopy |
|---|---|
| Poem content (`_poems/*.md`, `/thepoem.html`) and the `/poems` index | Parsing lines and words, the tree model |
| `poem_viz` layout: page chrome, author sidebar, poem markup | SVG renderer, reader highlight, player, keyboard and a11y |
| The include above, plus the vendored pinned `dist/` | Default styling (Register A), demo, tests, docs |
| Site-specific placement (where the tree sits on the page) | Nothing Jekyll- or Liquid-specific |

Migration steps (each one its own PR, merged by Kartik):

1. Create `karx/kaaroCanopy` with the layout above, the SVG renderer, the reader highlight and the demo on Pages. Release `0.1.0` to npm.
2. In homepage, vendor `0.1.0` and add the include. Switch `poem_viz` over behind a front-matter flag (`canopy: true`) so old and new can be compared side by side.
3. Once approved, delete `assets/js/poem-tree.js`, `#raw-poem`, the unused `#material_viz`, the Google Charts tags in `_includes/head/custom.html`, the google-chart entry in `_config.yml` `head_scripts` (it loads site-wide today), and the `.poem-viz` chart CSS.
4. Optional clean-up: the unreferenced 10 MB `thepoem-dinkar.mp3` and the empty `streaming_data.txt`.

## Carry over vs rebuild

| `poem-tree.js` piece | Does today | Verdict |
|---|---|---|
| `google.charts.load/setOnLoadCallback` (1–2) | Loads WordTree from gstatic | **Drop.** Replaced by the SVG renderer. |
| `globalChartHandle`, `options`, `g_phrases_array`, `g_data_backtup` (4–19) | Module-level mutable globals | **Rebuild** as instance state. `g_phrases_array` **appends on every call** and never resets. |
| Placeholder phrases (18, 26, 71) | Seed and test text | **Drop.** They leak into the live tree. |
| `chart_width`, commented width options (5, 12–15) | Unused | **Drop.** |
| `initChart()` (23–34) | Draws the seed chart into `#wordtree_basic` | **Rebuild** as `createCanopy()`. |
| `getFocusWord()` (36–39) | Middle word of a phrase | **Keep the idea** only as an optional start position. The focus is the word being read. |
| `updateChartWithStrings()` (41–60) | Builds a DataTable and redraws with a focus word | **Rebuild** as the model (`model.js`) plus `setFocus()`. |
| `updateChartToFocusWord()` (62–68) | Recentres the tree on a word, redrawing the stored table | **Carry the behaviour** as `setFocus()`. Update in place instead of redrawing. |
| `test()` (70–74) | Startup: adds a test phrase, loads the poem, shows play | **Drop.** Startup becomes explicit through the API. |
| `loadEntirePoem()` (76–82) | Loads all lines into the tree | **Carry** as the default: the whole poem is the corpus. |
| `perform_vibration()` (84–97) | Haptic patterns, **never called** | **Drop**, or add later as an opt-in `haptics` option. |
| `getAllPoemPhrases()` (99–103) | Reads `#raw-poem` `innerText`, splits on `\n` | **Rebuild**: take `text` or read the `reader` element. No hidden duplicate needed. |
| `startThePoemViz()` (105–130) | Word-by-word loop at `poemSpeed` | **Carry the behaviour** in `player.js`, adding pause, step, stop and reduced motion. |
| Punctuation stripping (118–125) | ASCII-only regex, plus a hack for a trailing `-` | **Rebuild** with Unicode (`\p{P}`), which also strips the danda `।` and quotes `‘ ’`. Today `निखर।` is a different word from `निखर`. Keep the original text for display. |
| `showPlayButton()` (132–134) | Reveals `#play-poem` | **Rebuild** as a real `<button>` (44px target, 2px focus), rendered by the host or optionally by the package. |
| **`colorPoemLine(n)` (136–138)** | **Empty stub since 2020.** Called once per line. | **Rebuild.** Highlight the current line and word in the reader. This is the spatial memory anchor the concept relies on. Keep it optional through the `reader` option. |
| `waitFor`, `asyncForEach` (140–146) | Timer helpers | **Rebuild** with a cancellable timer in `player.js`. |
| `keydown` speed keys `+ - * /` (148–159) | Global, undiscoverable, and `poemSpeed` has no lower bound (`-` below 0 breaks the timer) | **Rebuild** as documented controls scoped to the widget: Space play/pause, ←/→ step, with visible speed control and a clamped minimum. |
| Play click handler (161–164) | Reaches into Google's DOM (`firstChild.firstChild.style.width = '90vw'`), then starts | **Drop** the DOM hack. Size with CSS. |
| `DOMContentLoaded` + `setTimeout(test, 500)` (166–168) | Auto-starts after 500 ms | **Drop.** The host decides when to create it. |

### Google WordTree: keep or rebuild?

**Rebuild as a dependency-free SVG tree.**

| | Keep WordTree | Rebuild SVG |
|---|---|---|
| Third-party requests | About 80 per poem page, and about 73 on every other page (unpkg Polymer chain, gstatic loader and modules) | 0 |
| Styling / kaaroDesign | Fights generated SVG (violet text, hidden rects), rounded Google look | Sharp corners, 4px spacing, Register A roles (focus word in `select` cyan, branches in `body`, counts in `dim`), mono eyebrow for counts |
| Accessibility | Canvas-like generated SVG, no keyboard model | Real text nodes, labelled tree, keyboard stepping, `prefers-reduced-motion` |
| Performance | Full redraw on every word, 250 ms apart | Update in place, transitions only between layouts |
| Control | No say over tokenisation (punctuation nodes, danda) | Unicode-aware tokenising for Hindi |
| Cost | None | A small layout (two-sided tree, branch caps, fit-to-width). Maybe 300–500 lines. |

Canvas is not recommended: text there is invisible to screen readers and selection, and it scales poorly for Devanagari.

## Open questions for Kartik

1. Is the tree driven by **autoplay** (today), by the reader's **scroll or selection**, or both?
2. Should the tree sit **behind** the poem (today, `z-index:-1`) or **beside/above** it as a visible panel?
3. Should the highlight cover the **line**, the **word**, or both? Should already-read words fade?
4. Licence: **MIT** (proposed) or AGPL like kaaroSessions?
5. Vendor the files into homepage (zero third-party requests, proposed), or load a pinned jsDelivr/unpkg URL?
6. Light theme only (homepage today), or light and dark?
7. Should the unused `thepoem-dinkar.mp3` become audio-synced playback later?
