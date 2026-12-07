# MVP verification — 2026-11-20

- The full content and browser-app builds passed. `dist/` contains separate directory pages for Home, Read, Hike, About, and each project's single category URL. The browser bundle, catalog, project data, map, and image are under `dist/resources/`. Lewis & Clark appears only under Read; Hike has an empty collection page. The basemap is generated from shared map sources.
- All 16 Node content tests passed. They cover validation, separate project sources and map provenance, exclusive project categories, YAML cards keyed by marker ID, custom basemaps, map annotations, sanitized About Markdown embedded in its page, generated route files, and local images.
- All 12 Playwright tests passed in desktop and mobile Chromium. They cover navigation, slashless direct visits and their directory redirects, project reloads, map and timeline interactions, article references, local-only assets, and legacy query/hash redirects.
- An unknown project path or a project under the wrong category returns HTTP 404. The build does not create a custom `404.html`.
- `git diff --check` passed.

The expedition remains a historical route study with schematic routes and generalized modern geography. GitHub Pages may redirect slashless directory paths to their trailing-slash form.

# Project Canvas verification — 2026-12-06

- Full content and browser-app builds pass with the original materializer and Leaflet map engine. Lewis & Clark and Big Bend use the same renderer and existing project data.
- All 16 Node content tests and 20 Playwright desktop/mobile tests pass. The browser suite covers the catalog and About pages; neutral Overview and two-row timeline selection; map-anchored compact/detailed cards and collision placement; story preview, sheet and independent reading position; project and event deep links; reduced motion; Big Bend photos and routes; an empty timeline; map dragging and touch gestures; and viewport changes while a moment and card are selected. The card-placement test also passed six repeated desktop/mobile runs.
- Screenshots were captured at 1440×900, 1024×768, 390×844, 320×568, 844×390, and 667×375. The original commit was built separately in `/tmp/baitlas-before` for baseline screenshots. Both sets are in ignored `tests/results/` directories.
- The browser test server uses a local-only HTTP socket. On this host it requires an approved sandbox escalation to bind `127.0.0.1`.

# Home and Content redesign verification — 2026-12-06

- Full content and browser-app builds passed. Home uses a generated Natural Earth basemap and the published project catalog; Content uses the same catalog plus curated rows. Legacy `/read/` and `/hike/` directory URLs redirect to `/content/`, while project deep links retain their original paths.
- All 17 Node content tests passed, including directory ID and geographic focus validation. The 32-check desktop/mobile Playwright suite passed after the redesign. Four additional focused desktop/mobile checks passed for project map theme changes and the empty-catalog fallback. The browser checks cover the automatic tour, Pause/Play, reduced motion, links, shared navigation, responsive Content rows, theme persistence, and existing Project Canvas interactions.
- Desktop and phone screenshots in ignored `tests/results/` were inspected for Home and Content in both themes. The project theme change was checked on desktop and phone while a timeline moment remained selected.
