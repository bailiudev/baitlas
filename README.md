# Baitlas

A local, static storytelling atlas following the **Baitlas Design** file architecture. The published projects are `lewis_and_clark_expedition` and `big_bend`, each with an interactive chapter map, place cards, and a floating Project Note.

## Build and view the MVP

Requires Node.js 20+ and npm. Build the complete static site, then serve only `dist/`:

```sh
npm ci
npm run build
npm run serve
```

Open **http://127.0.0.1:8000/** for the full-screen world map. Browse projects at `/content/` and site information at `/about/`. The project URLs are `/lewis_and_clark_expedition/` and `/big_bend/`. The former `/read/` and `/hike/` routes have been retired. Use an HTTP server to load the JSON assets in browsers.

The home map and historical project use locally bundled Leaflet, Natural Earth geography, and local media. Big Bend uses OpenStreetMap tiles for trail detail. No API key or CDN is needed at runtime. Source links open the original references when clicked.

## Build and test

The normal build generates the basemap from the preserved shapefiles. No separate map-preparation command is needed.

Build before running the content tests, which inspect `dist/`:

```sh
npm test
```

The Playwright suite covers desktop and mobile interactions and also runs in CI:

```sh
npx playwright install chromium
npm run test:browser
```

## File structure

```text
.github/workflows/deploy.yml
package.json, package-lock.json, playwright.config.js
src/
  build/                            Build scripts, validation, and schemas/
  app/                              page-template.html, browser modules, and styles.css
tests/                              Content and browser tests; ignored results/
data/
  pages/about.md                    Site About copy
  pages/directory.yaml              Tour order and curated Content rows
  shared/icons/                     Favicons, wordmarks, and web manifest
  shared/maps/                      Original supplied Natural Earth datasets
  projects/lewis_and_clark_expedition/
    project.yaml, sources.yaml, timeline.yaml, notes.md, cards.yaml
    maps/config.yaml, points.yaml, labels.yaml, routes.yaml, regions.yaml
    images/fort-clatsop.jpg
dist/                               Complete deployable site; built locally and ignored by Git
  index.html
  content/index.html, about/index.html
  big_bend/index.html, lewis_and_clark_expedition/index.html
  resources/                       Files loaded by the pages
    app.js, app.css                 Bundled browser code and styles
    version.json                    Release identifier used to refresh cached pages
    LEAFLET-LICENSE.txt
    projects.json                   Shared project catalog
    directory.json                  Curated Content rows
    home-basemap.geojson            Generated geographic home basemap
    projects/lewis_and_clark_expedition/
      project.json                  Metadata, sources, map config/features, timeline, cards, notes
      thumbnail.svg                 Generated geographic card preview
      maps/basemap.geojson          Generated at build time
      images/fort-clatsop.jpg
```

The necessary basemap-format deviation is **GeoJSON instead of PMTiles**: the provided map sources were Natural Earth shapefiles. During every full build, `build-map.js` clips and simplifies the shared sources using each project's `maps/config.yaml`, then `build-content.js` writes the resulting `basemap.geojson` into `dist/resources/projects/`. A project may instead select a custom GeoJSON file in its `maps/` folder. Authored points, labels, routes, and regions use YAML; `build-content.js` converts them into the project's `project.json`, which also contains the compiled article, cards, timeline, and Leaflet map styles. The large basemap stays separate. Leaflet's default PNG marker and layer-control icons are unused; `build-app.js` omits them. No glyph fonts or sprite directories are needed because Leaflet draws these vector paths and markers directly. The build scripts keep authored data separate from deployable output. The build generates an `index.html` for each public page from the shared `src/app/page-template.html`; links to older query URLs redirect to the new paths. Edit the template and run `npm run build` for code or style changes.

## Author content

- `data/pages/about.md`: all About copy. Use an introductory eyebrow paragraph, one H1, then the lead paragraph and article sections. The browser app supplies layout and typography. `build-content.js` sanitizes and embeds this into `dist/about/index.html`; rebuild after copy edits. Relative links resolve from the site root, including on repository subpaths.
- `project.yaml`: title, descriptive metadata, and one required `category: Read` or `category: Hike`. The category sets the note credits. The `id` must match the folder name and determines the project's root-level URL. Optional `region`, `published` date, `featured`, and `home` focus anchor/bounds feed the shared catalog. Set `draft: true` to exclude a project from the published site. A home anchor must lie inside its bounds. Each row in `data/pages/directory.yaml` lists ordered project IDs and is validated for unknown or duplicate entries.
- `sources.yaml`: a `sources:` list of title and HTTPS URL pairs used for the article's references.
- `maps/config.yaml`: `basemap: natural-earth` generates a basemap from `data/shared/maps/`, while `basemap: maps/custom.geojson` selects a project-supplied map. Its `source:` entry records the basemap's origin, datasets, license, and geographic caveat. It also holds Leaflet styles, visible bounds, attribution, and map caveats. Optional `chapters` link a dated overview label and anchor to route or region IDs, place IDs, and a local story summary. Set `regionalPhotos: true` to include photos outside the recorded trails in that chapter. Custom GeoJSON features use `properties.kind` values `land`, `lakes`, or `rivers`.
- `timeline.yaml`: dated events, each with a unique ID, a marker ID, summary, and source URL. Multiple events can refer to one place. Events are sorted by date during the build.
- `maps/points.yaml`: `markers` with unique IDs and WGS84 `[longitude, latitude]` coordinates. These are the selectable locations for timeline events and information cards. Each marker ID must have a matching entry in `cards.yaml`. Set an optional `period` for a place with a date range. Other labels use the place’s first dated event when available.
- `maps/labels.yaml`: `labels` with text, coordinates, and an ocean/mountain/river style.
- `maps/routes.yaml`: route metadata and ordered `path` coordinates, each `[longitude, latitude]`. Routes are independent of the points used for cards. Optional `legend_label` and `legend_order` control the legend.
- `maps/regions.yaml`: region metadata and `boundary` coordinates, each `[longitude, latitude]`. Regions are independent of card points. The content build closes each polygon automatically.
- `cards.yaml`: one `cards:` mapping keyed by marker ID. Each value is a Markdown block scalar (`|`) for the information card.
- `notes.md` and `images/`: article Markdown and project images. Use image paths relative to the project root, such as `images/fort-clatsop.jpg`. HTML is sanitized. Raw scripts and unsafe URLs are removed. Referenced images must exist.

The content build checks schemas, coordinates, real calendar dates, duplicate IDs, marker/card matches, region boundaries, and referenced images before emitting `dist/`. It generates the runtime basemap and copies only used images into the deployable site. Rebuild after editing authored content, then serve `dist/`.

## Interaction

Project pages open on a full-viewport overview with dated labels for a few routes and regions. Select a label or its map feature to fit the chapter and show its dated place labels. On desktop, **The story** shows the chapter introduction and expandable events below it. Several events can stay open together. On phones, the note initially shows the chapter introduction. The most recently selected marker replaces it with the place details in the same format. Deselecting markers returns to the previous place or the introduction. The mobile note defaults to one-third of the screen, and the map fits the space above it. Use **+** and **−** in the note header to switch between the default size, full height, and a header-only view. The top-right fit button and the **Back to overview** link both return from a chapter to the project-wide map and story, including **Key dates** and the shared references list. Maps support dragging, touch zoom, zoom buttons, and keyboard panning. Mouse-wheel zoom is enabled on the Hike map.

Home shows a viewport-height world map that pans horizontally past project icons and permanent project cards. The world repeats at the edge so the left-to-right motion continues without a visible reset. Content has no footer and presents History with Lewis & Clark and Bai's Journey: National Parks with Big Bend, using build-generated map previews. The logo, Content and About links, and lights-off control float over Home and Content. About is a separate page. References remain in the Project Note. Big Bend's three hike lines are simplified from personal AllTrails GPX activity recordings. Its 45 trip photos are published as resized JPEGs with source metadata omitted. Thirty are matched to the recorded trails and appear at close zoom in the corresponding hike chapters. The **Around the park** chapter shows 11 other in-park photos and four outside-park photos at their GPS positions. Nearby photos share one icon and open as a gallery. Two dashed drive lines are inferred from photo stops and National Park Service public road centerlines. The Hike map uses OpenStreetMap tiles for trail detail and a shaded National Park Service boundary.

Chapters and places have reloadable URLs such as `/lewis_and_clark_expedition/#chapter=pacific&place=fort-clatsop`. Event links such as `/lewis_and_clark_expedition/#event=leave-clatsop` still open the corresponding place and dated event. Section and numbered reference links preserve the current project. Older home-page query and hash links redirect to the new project URLs. On GitHub Pages, directory routes use a trailing slash, and a request without it may redirect to the slash form.

## Historical scope and provenance

Historical text is summarized from the National Park Service and National Archives, with links in `sources.yaml`, cards, timeline data, and notes. The local photograph depicts a **modern Fort Clatsop reconstruction** and is credited to NPS in the notes. Map provenance is recorded in `maps/config.yaml` and beside the shared shapefiles.

The supplied Natural Earth datasets are public domain and represent **generalized modern geography**, not the landscape in 1804. Coordinates are editorial approximations. Route segments are simplified outbound connections, not reconstructed daily tracks; the split 1806 return routes are intentionally omitted, while the return remains under **Key dates**. Regions are editorial focus areas, not Indigenous territories or historical political boundaries. Fort Mandan's original location is uncertain.

## GitHub Pages

The workflow installs dependencies, builds `dist/`, runs content and desktop/mobile browser tests against `dist/` alone, then uploads that directory to GitHub Pages. Source files, original shapefiles, and `node_modules` are excluded from the deployed artifact. Relative base paths support both the custom domain and the repository subpath on GitHub Pages. Deployment occurs on a push to `main` or manual workflow dispatch.

Each build gives pages and runtime assets a new release identifier. On load, a page checks the current identifier and reloads with a fresh URL if its HTML came from an older deployment. This covers normal browser and GitHub Pages caching once the new deployment is available at the origin; a deployment still in progress cannot be displayed early.

Brand assets live directly in `data/shared/icons/` and are copied to the root of `dist/` during content builds. The shared page template uses base-path-aware links for the favicon, touch icon, web manifest, and wordmarks. The lights-off control persists the chosen theme across pages.

## Map behavior

`map-view.js` owns Leaflet behavior and shared visual defaults (control placement, zoom limits, marker sizes, route strokes, and five-degree grid spacing). It consumes the basemap's land/lakes/rivers layer contract. Geographic labels, source attribution, marker-specific pixel anchors, and project caveats belong to authored content. Grid bounds are derived from the project's map extent; there are no expedition IDs or named geographic labels in the browser map code.
