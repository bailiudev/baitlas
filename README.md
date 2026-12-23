# Baitlas

A local, static storytelling atlas following the **Baitlas Design** file architecture. The published projects are `lewis_and_clark_expedition` and `202602_big_bend`, each with an interactive chapter map, place cards, and a floating Project Note.

## Build and view the MVP

Requires Node.js 20+ and npm. Build the complete static site, then serve only `dist/`:

```sh
npm ci
npm run build
npm run serve
```

Open **http://127.0.0.1:8000/** to browse projects and `/about/` for site information. The project URLs are `/lewis_and_clark_expedition/` and `/202602_big_bend/`. The former `/content/`, `/read/`, and `/hike/` routes have been retired. Use an HTTP server to load the JSON assets in browsers.

The historical project uses locally bundled Leaflet, Natural Earth geography, and local media. Big Bend uses locally prepared shaded relief and vector linework. No API key or CDN is needed at runtime. Source links open the original references when clicked.

## Build and test

The normal build generates historical geography from preserved shapefiles and packages the prepared hiking assets. No GIS dependencies or network access are required for a normal build.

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
  pages/directory.yaml              Curated homepage rows
  shared/icons/                     Favicons, wordmarks, and web manifest
  shared/maps/                      Original supplied Natural Earth datasets
  projects/202602_big_bend/         Trip notes, photographs, GPX-derived tracks and maps
  projects/lewis_and_clark_expedition/
    project.yaml, sources.yaml, timeline.yaml, notes.md, cards.yaml
    maps/config.yaml, points.yaml, labels.yaml, routes.yaml, regions.yaml
    images/fort-clatsop.jpg
dist/                               Complete deployable site; built locally and ignored by Git
  index.html
  about/index.html
  202602_big_bend/index.html, lewis_and_clark_expedition/index.html
  resources/                       Files loaded by the pages
    icons/                          Favicons, wordmarks, and web manifest
    app.js, app.css                 Bundled browser code and styles
    version.json                    Release identifier used to refresh cached pages
    LEAFLET-LICENSE.txt
    projects.json                   Shared project catalog
    directory.json                  Curated homepage rows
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

Project pages open on a full-viewport overview with dated labels for a few routes and regions. Select a label or its map feature to fit the chapter and show its dated place labels. On desktop, the history project panel shows the chapter introduction and expandable events below it. Several events can stay open together. On phones, the note initially shows the chapter introduction. The most recently selected marker replaces it with the place details in the same format. Deselecting markers returns to the previous place or the introduction. The mobile note defaults to one-third of the screen, and the map fits the space above it. Use **+** and **−** in the note header to switch between the default size, full height, and a header-only view. The top-right fit button and the **Back to overview** link both return from a chapter to the project-wide map and story, including **Key dates** and the shared references list. Maps support dragging, touch zoom, zoom buttons, and keyboard panning. Mouse-wheel zoom is enabled on the Hike map.

The homepage shows History with Lewis & Clark and Bai's Journey: National Parks with Big Bend, using build-generated map previews. The homepage has no footer. The logo and About link float above the project rows. References remain in the Project Note. Big Bend's three hike lines are simplified from personal AllTrails GPX activity recordings. The map reveals the 15 roadside photos and 29 trail photos as screen space permits. Markers stay at recorded positions when space allows. Short leaders connect displaced symbols to the route. Stops that still collide reappear as the map zooms in. Photos too close to separate even at maximum zoom share a card. Select another symbol to switch photos or select the same symbol again to restore the story. Two driving routes are inferred from photo stops and National Park Service public road centerlines. The Hike map fades terrain beyond the National Park Service boundary.

Chapters and places have reloadable URLs such as `/lewis_and_clark_expedition/#chapter=pacific&place=fort-clatsop`. Event links such as `/lewis_and_clark_expedition/#event=leave-clatsop` still open the corresponding place and dated event. Section and numbered reference links preserve the current project. Older home-page query and hash links redirect to the new project URLs. On GitHub Pages, directory routes use a trailing slash, and a request without it may redirect to the slash form.

## Historical scope and provenance

Historical text is summarized from the National Park Service and National Archives, with links in `sources.yaml`, cards, timeline data, and notes. The local photograph depicts a **modern Fort Clatsop reconstruction** and is credited to NPS in the notes. Map provenance is recorded in `maps/config.yaml` and beside the shared shapefiles.

The supplied Natural Earth datasets are public domain and represent **generalized modern geography**, not the landscape in 1804. Coordinates are editorial approximations. Route segments are simplified outbound connections, not reconstructed daily tracks; the split 1806 return routes are intentionally omitted, while the return remains under **Key dates**. Regions are editorial focus areas, not Indigenous territories or historical political boundaries. Fort Mandan's original location is uncertain.

## GitHub Pages

The workflow installs dependencies, builds `dist/`, runs content and desktop/mobile browser tests against `dist/` alone, then uploads that directory to GitHub Pages. Source files, original shapefiles, and `node_modules` are excluded from the deployed artifact. Relative base paths support both the custom domain and the repository subpath on GitHub Pages. Deployment occurs on a push to `main` or manual workflow dispatch.

Each build gives pages and runtime assets a new release identifier. On load, a page checks the current identifier and reloads with a fresh URL if its HTML came from an older deployment. This covers normal browser and GitHub Pages caching once the new deployment is available at the origin; a deployment still in progress cannot be displayed early.

Brand assets live in `data/shared/icons/` and are copied to `dist/resources/icons/` during content builds. The shared page template uses base-path-aware links for the favicon, touch icon, web manifest, and wordmark.

## Map behavior

`map-view.js` owns Leaflet behavior and shared visual defaults (control placement, zoom limits, marker sizes, route strokes, and five-degree grid spacing). It consumes the basemap's land/lakes/rivers layer contract. Geographic labels, source attribution, marker-specific pixel anchors, and project caveats belong to authored content. Grid bounds are derived from the project's map extent; there are no expedition IDs or named geographic labels in the browser map code.

## Hiking basemaps

Big Bend uses `subpages: true` in `maps/config.yaml`. Each chapter ID becomes a static URL under `/202602_big_bend/` and the first place card supplies the trail story. Use the optional `storyTitle` on the map or a chapter to override its panel title independently of the directory or map labels. The overview shows roadside photos. The trail pages show only the photos and track for that hike. Driving routes are estimates based on road centerlines. The two out-and-back drives share identical vertices from Terlingua to the junction so their lines can be separated in screen pixels.

Use `basemap: atlas` in a project’s `maps/config.yaml` and add a sibling `terrain.yaml`. Big Bend is a worked example. The palette in `data/shared/colors/hiking.json` maps semantic roles to shared pigments. Set a positive, one-based `day` on every atlas route in `maps/routes.yaml`. All segments for a day share its color, including `mode: drive`. The four colors in `dayCycle` repeat from day five. Selecting a trail dims drives to 22% and other hikes to 26%. Regenerate terrain when changing its pigments, source data, mask or bounds.

Hiking chapters with `trailStats` use the trail symbol at their chapter anchor. Photo marker categories select a pictogram from `src/app/trip-symbol.js` (Architecture, Mountain, Road, Valley, Plain or Photo). The route supplies the color. The shared layout in `src/app/hiking-route.js` places trail symbols first and connects each visible symbol to its original coordinates with a short leader. Zooming in gives crowded stops more room to appear. No per-project pixel offsets are needed.

To add a map footer, list the landscape colors in display order in `maps/terrain.yaml`. Each role comes from the shared hiking palette. Use `symbol: river` for a curved river sample.

```yaml
legend:
  - {role: plain, label: Desert plains}
  - {role: highland, label: Highlands}
  - {role: riverWash, label: River, symbol: river}
```

In the project's `sources.yaml`, add a short `mapCredit` to each source that should appear in the credits panel. The panel links that text to the existing source URL and displays any `notice` on the same entry below the links. The overview and trail pages share these settings. Rebuild the site to update footer text without regenerating terrain.

```sh
python3 -m venv .atlas-cache/venv
source .atlas-cache/venv/bin/activate
python3 -m pip install -r src/build/requirements.txt
npm run prepare-maps -- 202602_big_bend
npm run build
```

Omit the project ID to regenerate all configured maps. The first preparation uses curl and caches downloads by URL in ignored `.atlas-cache/`. Keep the generated `maps/atlas/` assets with the project. Refresh cached inputs when upstream data changes in place.

The overview in `maps/config.yaml` determines the area to frame. The bounds in `maps/terrain.yaml` define the high-resolution artwork. The generator simulates phone, tablet and desktop views with the story and legend open and closed, then adds 15% on each side for the surrounding relief. Include Copernicus GLO-90 in the project credits. An optional `regionalRiver` ArcGIS GeoJSON query can extend the river beyond the artwork.

Run `npm run prepare-maps -- --region-only 202602_big_bend` to regenerate just `region.webp` and `region.json`, then run `npm run build`. Keep the viewport examples in `src/build/atlas_coverage.py` in sync with changes to the map layout.

- Set bounds as west, south, east, north in degrees, including a margin around the view. Use an optional region ID as the mask. Unmasked projects retain color throughout.
- The renderer reprojects Copernicus GLO-30 and ESA WorldCover 2021 to Web Mercator. Override WorldCover class numbers in `cover` for local ecology. Big Bend uses an interpretive highland tint and warm bare ground. These are illustrative colors, not a geology survey.
- Supply vector URLs by role (road, trail, river) as line GeoJSON or a Census TIGER roads ZIP. Configure suitable regional queries and credits for each new project. Labels use longitude, latitude and optional zoom limits.
- Optional insets use a higher-resolution DEM covering each inset. Big Bend uses USGS 3DEP at approximately 10 m. Inset images load only at close zoom. The map is for storytelling and cannot establish trail access or safety.

All zoom levels use the same directional pencil shading with `overview.shadowStrength` defaulting to 0.8. The shared palette keeps exterior paper separate from route casings. Set `overview.exteriorStrength` to control the exterior pencil marks independently (default 0.65, Big Bend 1.0). Without authored washes the renderer uses generalized land cover. For custom artwork, set `overview.ground` to a palette role and `overview.washes` to a local GeoJSON file of ordered WGS84 polygons with `properties.role`. Big Bend’s washes capture the approved illustrative landscape boundaries. Close views use finer elevation grids and feather into the surrounding map. The terrain images are encoded as WebP at quality 90. Use `approachRoads` to keep named roads visible beyond the boundary at overview zoom.

Regenerate Big Bend’s `trailStats` labels with `python3 src/build/gpx-stats.py .atlas-cache/202602_big_bend/gpx/*.gpx` and copy the results to the matching chapters in `maps/config.yaml`. The script sums horizontal great-circle distances within each GPX segment. For ascent it filters elevation spikes with a centered 21-sample median and counts climbs with a 5 m reversal threshold. Raw activity files stay outside the published project.
