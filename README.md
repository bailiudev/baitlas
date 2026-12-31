# Baitlas

A local, static storytelling atlas following the **Baitlas Design** file architecture. The published projects are `lewis_and_clark_expedition` and `202602_big_bend`, each with an interactive map, place cards, and a floating Project Note.

## Build and view the MVP

Requires Node.js 20+ and npm. Build the complete static site, then serve only `dist/`:

```sh
npm ci
npm run build
npm run serve
```

Open **http://127.0.0.1:8000/** to browse projects and `/about/` for site information. The project URLs are `/lewis_and_clark_expedition/` and `/202602_big_bend/`. The former `/content/`, `/read/`, and `/hike/` routes have been retired. Use an HTTP server to load the JSON assets in browsers.

Both projects use locally bundled Leaflet, shaded relief and vector linework. No API key or CDN is needed at runtime.

## Languages and photography

Big Bend opens in English. Use the header switch or append `?lang=zh` or `?lang=en` to a project URL. The switch saves the selection locally. English-only pages disable the control and leave the preference intact.

Declare `languages: [en, zh]` in the overview YAML. Children inherit it and can opt out with `languages: [en]`. Write shared text as a string. For translations, use an object with `en` and `zh` strings on the same field, including GeoJSON point names and short labels. In the source Google Doc, a standalone `=====` separates English from Chinese inside a section or table cell. Keep photo IDs identical in both languages. UI strings live in `data/shared/i18n.yaml`.

The build validates each language, compiles Markdown for each story and packages translated map and marker text with the project. Both languages share geometry and photos. Of the 49 Big Bend photos, three appear only in the story (`day1_07`, `day2_01`, `day2_12`). The location of `day1_03` is estimated along the road using the adjacent photo timestamps.

## Build and test

The normal build packages prepared geography and photographs without GIS dependencies or network access. The optional GIS preparation command only processes projects with a `preparation` recipe in `map/map.yaml`.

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
  shared/layout/                    Site header, responsive layout, typography and map presets
  projects/<id>/
    <id>.yaml                       Overview story, project settings and page order
    <slug>.yaml                     One subpage with its label, info, markers and lines
    map/
      map.yaml                      Map extent, zoom limits, credits, legend and optional preparation
      geography.geojson             Places, boundaries, waterways and other geographic features
      <z>-<x>-<y>.svg               Vector terrain in Web Mercator XYZ sheets
    images/                         Local article and card images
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
      project.json                  Map, pages, markers and lines
      thumbnail.svg                 Generated geographic card preview
      maps/basemap.geojson          Generated at build time
      images/portage_04.jpg
```

Both collections use the same `project.json`. The `pages` dictionary includes the overview under its project ID. Each page defines its bounds, parent, entry label and visible IDs. Its `labels` point to other pages. Its `markers`, `lines` and `contextLines` reference the shared marker and line dictionaries. The `map` holds the terrain, geographic places, regions, styles and credits. Each page’s HTML contains its story and any elevation samples. Popup HTML lives on the marker that owns it. The browser loads the basemap separately from the existing public `maps/` URLs. The shared page template supplies the project, home and About pages. Run `npm run build` after changes.

## Author content

- `data/pages/about.md`: all About copy. Use an introductory eyebrow paragraph, one H1, then the lead paragraph and article sections. The browser app supplies layout and typography. `build-content.js` sanitizes and embeds this into `dist/about/index.html`; rebuild after copy edits. Relative links resolve from the site root, including on repository subpaths.
- Each content file in `data/projects/<id>/` corresponds to one URL. The overview is `<id>.yaml` at `/<id>/`. A sibling `<slug>.yaml` opens at `/<id>/<slug>/` regardless of nesting. Use lowercase letters, digits, hyphens and underscores. The filename supplies the ID.
- The overview contains the title, subtitle, description, period, `category` (Read or Hike), `view` settings and Markdown `info.body`. Link references directly in `info.body` or a marker’s `body` using Markdown. Set `draft: true` to omit a project from publication. Optional `home` settings include an anchor inside the overview bounds, a cover photo stem, title and subtitle. Order the homepage rows in `data/pages/directory.yaml`.
- List child slugs in `pages` in reading order. Reference each file exactly once. For example, Big Bend lists `day1` and `day2`. Day 1 lists `emory_peak` and `lost_mine`. Both hikes are clickable from the overview and Day 1. Each track and its stops are authored once in the file that owns them.
- Each page has a title and an `info.body` in Markdown. Set `info.title` to override the panel heading. Each child owns its entry `label` with a `badge`, `numbered` or `route` preset. The label text defaults to the page title. Use `aliases` to redirect earlier URLs.
- Place `markers` on their owning page. Give each an ID, icon, title and WGS84 `position: [longitude, latitude]` or `position: {fraction: 0.35}` along a line. With multiple lines, supply the marker’s `line` ID. The label defaults to the first line unless you set `label.line`.
- A marker owns its popup content. Use `body` for Markdown, `photo` for the JPEG stem, `alt` for an image description and `credit` for attribution. A timestamp, thumbnail, alt text or credit implies a same-ID photo by default. To reuse a card, set `action.target` instead of adding inline content.
- Keep `lines` last. Each line has an `id`, a `preset` (`route`, `secondary-route` or `expedition`) and a single-line `path` of at least two coordinate pairs in travel order. Set `style.color` to a palette name or quoted hex. Record provenance in `source` with type `recorded`, `inferred` or `schematic`. Each optional `profile` sample corresponds to one vertex.
- The overview’s `view` sets `framing`, optional `bounds` and `routeNote`. All pages support wheel zoom. Use a marker’s `zoom.min` and `zoom.max` to control its visibility.
- Each project’s `map/map.yaml` defines `extent`, `zoom.min`, `zoom.max` and optional `note`, `sources`, `regionNote` and `legend`. The overview uses the full extent unless `view.bounds` specifies a smaller area.
- Keep local Markdown image paths relative to the project root, e.g. `images/pacific_08.jpg`. Use `display: thumbnail` for a circular photo on the map. The default is `icon`. Supply a `thumb_` JPEG for thumbnails and timestamped photos. The build sanitizes Markdown, checks assets and generates 480px and 840px WebP previews with Sharp. Keep the originals in the project. The browser requests an original only when a reader opens the photo viewer.

Shared settings in `data/shared/layout/` merge in order from defaults to preset to local fields. A local change to line width preserves the other stroke properties. Set `style.outline: false` to omit a casing. Supported patterns are solid, dashed, dotted and dash-dot. A Point in `map/geography.geojson` can set `scope` to a page ID, a list of IDs, `overview` or `all`. A lower priority number wins placement ties, from 0 for primary destinations through 1 for trip markers and major geographic names, 2 for ranges and 3 for local features.

The content build checks schemas, coordinates, real calendar dates, duplicate IDs, marker/card matches, region boundaries, and referenced images before emitting `dist/`. It generates the runtime basemap and copies only used images into the deployable site. Rebuild after editing authored content, then serve `dist/`.

### Page visibility

Each page shows its own info, markers and active lines. A label opens its page and appears on ancestors only. Markers, lines and labels are visible on ancestors by default. A page can change defaults for itself and all descendants. The nearest default wins, and an explicit element value wins over any default.

```yaml
defaults:
  page:
    contextLines: project
  marker:
    visibleOnAncestors: false
```

This example gives each expedition stage a dimmed project background and keeps its markers local. A single marker can opt back in with `visibleOnAncestors: true`. The same setting works under `defaults.line` and `defaults.label`.

Set `contextLines` directly on a page to override its own background. Use `none` (default), `parent` for the parent’s active routes, or `project` for routes elsewhere in the project. Hidden descendant lines stay hidden. Background lines have no interaction, add no markers or labels and never affect initial framing. A line’s `context.opacity` and `context.priority` override its preset in `data/shared/layout/lines.yaml`. On a line, use `parallel: true` to separate shared segments or `link: true` to open the associated route page. Hovering or focusing a label emphasizes its active lines and dims the others.

## Interaction

Set `view.framing: routes` to fit the overview to the visible routes. The camera uses spare room for the area in `view.bounds` and reserves space for stage labels. The default `bounds` framing keeps the full area visible. Resizing or changing the story panel refits the overview until a manual pan or zoom. Reset restores automatic framing.

With `label.preset: numbered`, badge numbers follow the order of `pages`. On a focused subpage, set `label.side` to `north` or `south` to place its badge above or below the route. The layout can extend leaders beyond the initial search radius in tight views. For shared segments, set a side on each participating stage and use identical coordinates in either direction. The northern lane stays above the southern one as the map zooms.

Select a route badge to open its story and map. The expedition overview pairs the narrative with photographs. Select the information icon on a photograph to read its credit. Put each event photo’s Markdown attribution in the point’s `credit` field. The event popup, enlarged photo and any standalone reuse of the same image in the overview body share this attribution. Numbers on event markers indicate additional entries available in the popup.

The homepage links each project card to its project page and overlays a square map on each cover. The decorative world map and project markers drift left at 10 CSS pixels per second and stay still when reduced motion is enabled. The checked-in `data/shared/maps/world.webp` uses Natural Earth 1:50m cross-blended relief and 1:10m land outlines. To regenerate it after changing the projection or palette, follow the commands in `src/build/world.js`.

The homepage shows History with Lewis & Clark and Bai's Journey: National Parks with Big Bend. The homepage has no footer. The logo and About link float above the project rows. References remain in the Project Note. Big Bend's three hike lines are simplified from personal AllTrails GPX activity recordings. The map reveals the 16 roadside photos and 30 trail photos as screen space permits. Short leaders connect symbols to their original coordinates. Stops that still collide reappear as the map zooms in. Photos too close to separate even at maximum zoom share a card. Select another symbol to switch photos or select the same symbol again to close the popup. Two driving routes are inferred from photo stops and National Park Service public road centerlines. The Hike map fades terrain beyond the National Park Service boundary.

Each stage has a reloadable URL such as `/lewis_and_clark_expedition/pacific/`. The back arrow returns to the parent when arriving from that page, or to the overview otherwise. On GitHub Pages directory routes use a trailing slash.

## Historical scope and provenance

Expedition stories and events follow the project notes based on *Undaunted Courage*, with linked journal entries for Ordway. Each photograph has a caption and a Wikimedia Commons source and license on its point. The overview includes credit for the cover.

Routes are approximate reconstructions based on NPS historic trail data and landmarks, including the three routes in The Divided Return. Its `aliases` in `divided_return.yaml` redirect the former individual pages to the combined stage. The relief uses modern Mapzen elevation data. Color washes and dotted outlines illustrate selected territorial claims and Indigenous homelands around 1804. These schematic areas do not establish precise borders. The original local relief was traced as single-color horizontal SVG paths that preserve the original pixels. Sparse tiles retain their Web Mercator coordinates. Rivers and historical boundaries are in `map/geography.geojson`.

## GitHub Pages

The workflow installs dependencies, builds `dist/`, runs content and desktop/mobile browser tests against `dist/` alone, then uploads that directory to GitHub Pages. Source files, original shapefiles, and `node_modules` are excluded from the deployed artifact. Relative base paths support both the custom domain and the repository subpath on GitHub Pages. Deployment occurs on a push to `main` or manual workflow dispatch.

Each build gives pages and runtime assets a new release identifier. On load, a page checks the current identifier and reloads with a fresh URL if its HTML came from an older deployment. This covers normal browser and GitHub Pages caching once the new deployment is available at the origin; a deployment still in progress cannot be displayed early.

Brand assets live in `data/shared/icons/` and are copied to `dist/resources/icons/` during content builds. The shared page template uses base-path-aware links for the favicon, touch icon, web manifest, and wordmark.

## Map behavior

`map-view.js` renders both collections from shared point and line presets. Both use static subpage URLs.

## Responsive layout

The homepage, project pages and About share `data/shared/layout/header.css`. Set the header height, edge spacing, logo width and About font size there. The map controls and About page use `--header-offset`, which includes the top safe area.

The app reads `data/shared/layout/responsive.yaml` at build time. The shared type scale uses two short-edge limits for the full map canvas. For every page, the `content` section defines three reference sizes for trail text, day badges, POI symbols, leader offsets and route strokes. Shared lanes use the same widths and gap for drawing and marker placement. Trail photo thumbnails and their leaders keep their independent sizing rules. Sizes interpolate linearly between those limits and stay fixed beyond them. Opening or hiding a story changes the available space for labels without changing the type scale.

The story goes below the map when there is too little room for a side panel. Wide landscape windows keep a side panel to limit reading width. Between those cases the app compares the projected overview bounds against both available rectangles. Rotating the screen can change the layout. Each page uses its own bounds.

All pages use the `controls` section of `data/shared/layout/responsive.yaml`. The zoom and recenter buttons align with the top of an open side panel, separated by `panelGap`. With a bottom sheet or a collapsed panel they sit `topGap` below the header and `edgeGap` from the right edge. Short maps can use `compactSize` for button height. Atlas legends use the same edge inset on the left. The credits icon is centered under the controls and sits `bottomGap` above the sheet or safe bottom edge.

## Atlas maps

For a profile, set `info.profile` to a line ID and supply its samples, an ISO `info.date` and a `label.subtitle` in the form `distance · gain`. A simple page without a profile looks like this.

```yaml
# crossing.yaml
title: Crossing

label:
  preset: route
  position: {fraction: 0.5}

info:
  period: July 3–28, 1806
  body: |
    A journey across the ridge.

markers:
  - id: field-note
    icon: journal
    position: [-111.4, 47.5]
    title: First camp
    period: July 3, 1806
    body: The party makes camp.

lines:
  - id: ridge
    preset: route
    style: {color: slate}
    path: [[-111.4,47.5],[-111.5,47.6]]
```

The palette in `data/shared/colors/hiking.json` maps semantic roles to pigments. Shared secondary-route segments use separate lanes per route ID in YAML order, even for identical colors. Selecting a trail dims drives to 22% and other hikes to 26%. Regenerate terrain when changing its pigments, source data, mask or bounds.

Atlas geographic names use Source Serif 4 and the `baseLabel` color. Trail labels use Inter and the route color for both title and statistics, with a white outline. The `interactiveHover` role in `data/shared/colors/hiking.json` links the hover states of trail labels, tracks, markers, leaders and day badges. The point presets in `data/shared/layout/points.yaml` select these palette roles. The WOFF2 files in `data/shared/fonts/` are Latin subsets of Source Serif 4 Regular and Inter Regular and SemiBold from Google Fonts. The app build publishes them with their SIL Open Font Licenses. For other scripts the browser uses the CSS fallback fonts.

### Geography

Both projects use one FeatureCollection in `map/geography.geojson`. Keep trip markers, routes and navigation labels in the relevant page YAML. Put geographic names in Point features with a unique feature ID, a `kind` from the shared point presets and a `name`. For example,

```json
{"type":"Feature","id":"sample","geometry":{"type":"Point","coordinates":[-103.3,29.25]},"properties":{"kind":"peak","name":"Example Peak","priority":3,"zoom":{"min":11}}}
```

The normal build treats every place alike. Priorities 1, 2 and 3 correspond to major, area and local labels. Use `elevationFt` for summit heights. Put line breaks in `name` and an optional single-line alternative in `label.short`. The atlas tries each layout at the original coordinate and within its `tolerance` before trying the next layout.

LineString and MultiLineString features use a `kind` of `road`, `trail`, `context`, `approach`, `river`, `regionalRiver` or `homeland`. Closed Polygon features with `kind: region` and a unique `properties.id` define boundaries. Ordered `wash` polygons provide colors to the optional terrain generator. An optional `riverWash` member stores the projected river artwork.

The shared `park`, `territory`, `river` and `range` presets allow 80, 100, 120 and 32 CSS pixels of movement. For a defining river set `priority: 1` in the project. At equal priority the least movable points go first. Set `tolerance: 0` for a fixed name. Manual peaks, terrain, landmarks and vistas default to a minimum zoom of 11. Villages and towns can appear earlier. Set `zoom.min` per feature to adjust this threshold.

The `terrain` preset has no location symbol. Use `village` for a dot, `town` or `vista` for a diamond, `peak` for a triangle and `landmark` for a square. The symbol stays at the coordinate. The name can move to any of its four sides. Peaks also allow diagonal captions and may share their anchor with a trail or photo leader. The pair hides together when space is tight.

Set `label.rotation` in clockwise degrees to align a name with a ridge. For a river, `label.curve` sets the signed rise in em units from each endpoint to the center of a quadratic baseline, between −2 and 2. Positive values bow down. Place the label at the center of the desired bend and set the angle along its course. The curve is authored in the project and scales with type size. River names move along their rotation axis. For wider views use an optional `label.compact` mapping with `belowZoom`, `curve`, `rotation` and `direction`. The last two specify the text angle and the movement axis in clockwise degrees so a broad bend can use a different baseline.

Use `route` for a trail label. Marker icons include `camera`, `architecture`, `mountain`, `road`, `valley`, `plain`, `camp`, `fort`, `journal`, `village` and `confluence`. Each trail photo competes for its own slot, even at identical GPS coordinates. Above the fitted trail zoom, nearby photos are arranged together while other stops keep their slots. The shared `hiking.photoFan` settings in `responsive.yaml` specify proximity at maximum zoom and how far leaders may extend if a group cannot fit within 62 px. Unplaced photos inside the usable map area are accessible from the nearest visible trail thumbnail by GPS proximity. A +N badge counts extra photos. The popup opens on the cover. A horizontally scrollable strip shows the cover followed by the extra photos in capture order. Groups are rebuilt after placement, so a newly visible photo leaves its previous group. The diameter scales continuously from 30 to 38 CSS pixels with the shorter viewport edge. The layout reserves a 44 × 44 pixel hit area and keeps each leader attached to the original GPS location. The route supplies the default ink. The shared layout in `src/app/layout.js` recomputes from the current screen geometry and fixed controls on each pass. Selection changes highlighting and preserves the P0 through P3 order. Within each priority the layout reserves symbols before fitting labels. Photo order uses farthest-first spacing at maximum zoom with ID tie breaks.

A group label takes its color from the linked line. Here is the navigation portion of `day1.yaml`.

```yaml
title: "Day 1: Basin in the Middle"
label:
  preset: badge
  text: Day 1
  position: {fraction: 0.3034}
  offset: [-2, -24]
pages: [emory_peak, lost_mine]
```

The offset moves the label center from its anchor in CSS pixels, positive right and down. The shared default is `[0, -24]`. The layout searches within `tolerance` pixels of that center (default 48 for groups and 96 for focused badges, integer 0–96) on a two-pixel grid. Day labels have priority 0. Trail labels and photo markers connect directly to the route with a 1 px leader, with no visible dot. Hovering changes the leader color without changing its width. They try the full name with distance and ascent first, then the name alone, then an optional short name. After placing trail labels, the layout prefers a spot that leaves room for photos. If none fits, the day label takes precedence over photos and geographic text. The label hides if its anchor leaves the available area or no position fits. Day labels have no leader and appear only on the overview. The group’s active lines determine the extent. Marker and label visibility follow the page defaults and local overrides.

Leader placement keeps the geographic point for navigation. On shared roads, the visual anchor follows the painted lane of the associated route ID and the icon stays on its outward side. If that side is blocked the icon can disappear. On loops, a leader starts at the last crossing of its own route within 10 CSS pixels. If a loop encloses a trail link and no position fits, the layout retries up to 32 CSS pixels along the same route.

For each label, try comfortable spacing first and then tighter spacing without overlapping occupied boxes. Try the full label, title alone and optional short title in order. A symbol can remain without its label. Area names hide if no candidate fits. There is no score, previous-position preference or fixed marker count.

To add a map footer, list the landscape colors in display order under `legend` in `map/map.yaml`. Each role comes from the shared hiking palette. Use `symbol: river` for a curved river sample.

```yaml
legend:
  - {role: plain, label: Desert plains}
  - {role: highland, label: Highlands}
  - {role: riverWash, label: River, symbol: river}
```

List map sources in `map/map.yaml` under `sources`. Each entry needs a `title` and HTTPS `url`. Add `layer` to display a source in the credits panel. The panel groups sources by layer in file order, shows `label` when provided, and otherwise uses the title. Use `license` for provenance and `notice` for copyright text shown below the links. The map’s optional `note` appears above the links.

### Terrain sheets

Name each local SVG after its Web Mercator XYZ cell, `z-x-y.svg`. The build reads the same sheets for every atlas, renders WebP backgrounds with Sharp and emits optional vector overlays. Only browser resources go into `dist/`.

- Two cropped drawings provide the continuous backgrounds. Set `data-layer` to `region` or `core`, use the containing XYZ cell as the filename and give the actual west, south, east and north limits in `data-bounds`. The viewBox sets pixel dimensions. Set `data-quality` to opt into lossy WebP. A core with `data-detail-zoom` publishes both a reduced overview and a full-size background.
- For close views, use a square viewBox of `0 0 N N` where N is a power of two, and set `data-min-zoom` on the root. Each occupied child is a nested SVG with integer x and y, width and height 1 and its own pixel viewBox. Its browser XYZ zoom is the source zoom plus log₂(N). Leave unused children out. A 4 × 4 sheet at z10 therefore holds up to 16 browser tiles at z12. This keeps large drawings local to a stable geographic area.
- Direct groups with `class="facets"` or `class="contours"` are separate overlays in painting order. All tiles at a given level share the same overlays and visibility settings. Set `data-fade="true"` for soft outer edges. A core contour group becomes a transparent WebP. Contours appear gradually from zoom 11.5 to 13.5. The runtime waits for all layers of a tile before revealing it.

### Optional relief preparation

```sh
python3 -m venv .atlas-cache/venv
source .atlas-cache/venv/bin/activate
python3 -m pip install -r src/build/requirements.txt
npm run prepare-maps -- 202602_big_bend
npm run build
```

Omit the project ID to regenerate all configured maps. The first preparation uses curl and caches downloads by URL in ignored `.atlas-cache/`. Keep the SVGs and GeoJSON with the project. A regular build needs neither these downloads nor Python.

The optional `preparation` section in `map/map.yaml` configures the DEM importer. Its bounds describe the core artwork. The overview’s `view.bounds` controls framing. The generator simulates the viewports in `src/build/atlas_coverage.py` to cover the surrounding area. Use `--region-only` to refresh that background and its regional linework.

Use `npm run prepare-maps -- --places-only 202602_big_bend` to refresh GNIS names and summit elevations. Only this import step resolves duplicates. Points with `featureClass` are refreshed from GNIS. Remove that field to retain an edited point. An authored point supersedes a GNIS candidate with the same ID or a matching name within 5 km (40 km for ranges).

Big Bend uses USGS 3DEP elevations, a park mask and authored color washes. The generator checks coverage before filling gaps outside the park with Copernicus data. It samples close-up tiles from a continuous projected DEM with a halo for smoothing. Editable SVG paths store tenths of a pixel. The build keeps high-resolution facets and 50 m contours as vectors and rasterizes their base colors. The map is for storytelling and cannot establish trail access or safety.
