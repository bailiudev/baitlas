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
  shared/layout/                    Site header, responsive layout, typography and map presets
  projects/<id>/
    project.yaml                    Metadata, view, chapters or subpages, sources
    cards.yaml                      Overview notes, cards and optional dated events
    points.yaml                     Locations, overview labels and geographic text
    lines.yaml                      Inline WGS84 routes and optional elevation samples
    base/                           config.yaml, regions.geojson and terrain assets
      places.yaml                   Curated atlas names (P1 and P2)
      atlas/places.geojson          Generated GNIS candidates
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
      project.json                  Metadata, sources, map config/features, timeline, cards, notes
      thumbnail.svg                 Generated geographic card preview
      maps/basemap.geojson          Generated at build time
      images/fort-clatsop.jpg
```

The build compiles both collections into the same browser format. Track files are bundled into `project.json`. The browser loads the basemap separately from the existing public `maps/` URLs. The shared page template supplies the project, home and About pages. Run `npm run build` after changes.

## Author content

- `data/pages/about.md`: all About copy. Use an introductory eyebrow paragraph, one H1, then the lead paragraph and article sections. The browser app supplies layout and typography. `build-content.js` sanitizes and embeds this into `dist/about/index.html`; rebuild after copy edits. Relative links resolve from the site root, including on repository subpaths.
- `project.yaml`: title, descriptive metadata, and one required `category: Read` or `category: Hike`. The category sets the note credits. The `id` must match the folder name and determines the project's root-level URL. Optional `region`, `published` date, `featured`, and `home` focus anchor/bounds feed the shared catalog. Set `draft: true` to exclude a project from the published site. A home anchor must lie inside its bounds. Set `home.photo` to the filename stem of a local `images/*.jpg` cover. Optional `home.title` and `home.subtitle` override only the directory captions. Each row in `data/pages/directory.yaml` lists ordered project IDs and is validated for unknown or duplicate entries.
  Keep `sources` here as a list of titles and HTTPS URLs. The `view` section sets framing bounds, geographic extent and zoom limits. Use `subpages` for new atlas projects. The original history project still uses hash-based `chapters` with `regions` and `places`.
- `cards.yaml` holds the overview Markdown in `notes`, a `cards` mapping and optional legacy timeline `events`. A card accepts Markdown directly or a mapping with `body` (Markdown), `photo` (JPEG basename) and `alt` (required with a photo). Text-only cards work with the `marker` preset.
- `points.yaml` holds a `points` list. Give each point an ID, preset and WGS84 `position: [longitude, latitude]`. Use a `line` ID and `position: {fraction: 0.35}` for an anchor along a track. A string label supplies `label.full`. An object also accepts `short`, `subtitle` and `rotation`. Use `zoom.min` and `zoom.max` for geographic labels. Link interactive destinations to a page using `action.target`. Card actions default to the point ID. Use `action.target` to reuse a card.
- `lines.yaml` holds a `lines` list. Each item specifies `id`, `preset` and an inline `path` of at least two `[longitude, latitude]` pairs in travel order. Keep long paths on one line. Use `route` or `secondary-route` and set `style.color` to a palette name or quoted hex. Preserve provenance in `source` with type `recorded`, `inferred` or `schematic`. Optional `profile` samples correspond one-to-one to vertices.
- `base/config.yaml` contains the basemap source, license, styles and optional terrain. Choose `natural-earth`, `atlas` or a local file such as `base/custom.geojson` with land, lakes and rivers. Store closed Polygon features with unique property IDs in `base/regions.geojson`. Use an empty FeatureCollection for projects without regions.
- Keep local Markdown image paths relative to the project root, e.g. `images/fort-clatsop.jpg`. The `photo` and `poi` presets require a structured card photo and its `thumb_` JPEG. The `marker` preset displays a symbol even when its card includes a photo. The build sanitizes Markdown, checks assets and generates 480px and 840px WebP previews with Sharp. Keep the originals in the project. The browser requests an original only when a reader opens the photo viewer. The build copies terrain files without re-encoding them.

Shared settings in `data/shared/layout/` merge in order from defaults to preset to local fields. A local change to line width preserves the other stroke properties. Set `style.outline: false` to omit a casing. Supported patterns are solid, dashed, dotted and dash-dot. Arrows are reserved for future work. Atlas scopes include `overview`, `all`, a subpage ID or a list of IDs. The photo preset infers its page from the associated track. A lower priority number wins placement ties, from 0 for primary destinations through 1 for trip markers and major geographic names, 2 for ranges and 3 for local features.

The content build checks schemas, coordinates, real calendar dates, duplicate IDs, marker/card matches, region boundaries, and referenced images before emitting `dist/`. It generates the runtime basemap and copies only used images into the deployable site. Rebuild after editing authored content, then serve `dist/`.

## Interaction

Project pages open on a full-viewport overview with dated labels for a few routes and regions. Select a label or its map feature to fit the chapter and show its dated place labels. In the side layout, the history project panel shows the chapter introduction and expandable events below it. Several events can stay open together. In the bottom layout, the note initially shows the chapter introduction. The most recently selected marker replaces it with the place details in the same format. Deselecting markers returns to the previous place or the introduction. The bottom note starts at one-third of the screen. The map fits the space above the sheet. On Hike overview, day and trail pages, selecting a photo opens a floating map card without changing the story, scroll position or camera. Add an optional quoted ISO timestamp such as `capturedAt: "2026-02-21T07:34:41.836-06:00"` to a photo or POI in `points.yaml` to show the local capture time to the minute. Use **+** and **−** in the note header to switch between the default size, full height, and a header-only view. The top-right fit button and the **Back to overview** link both return from a chapter to the project-wide map and story, including **Key dates** and the shared references list. Maps support dragging, touch zoom, zoom buttons, and keyboard panning. Mouse-wheel zoom is enabled on the Hike map.

The homepage links each project card to its project page and overlays a square map on each cover. The decorative world map and project markers drift left at 10 CSS pixels per second and stay still when reduced motion is enabled. The checked-in `data/shared/maps/world.webp` uses Natural Earth 1:50m cross-blended relief and 1:10m land outlines. To regenerate it after changing the projection or palette, follow the commands in `src/build/world.js`.

The homepage shows History with Lewis & Clark and Bai's Journey: National Parks with Big Bend. The homepage has no footer. The logo and About link float above the project rows. References remain in the Project Note. Big Bend's three hike lines are simplified from personal AllTrails GPX activity recordings. The map reveals the 15 roadside photos and 29 trail photos as screen space permits. Short leaders connect symbols to their original coordinates. Stops that still collide reappear as the map zooms in. Photos too close to separate even at maximum zoom share a card. Select another symbol to switch photos or select the same symbol again to close the popup. Two driving routes are inferred from photo stops and National Park Service public road centerlines. The Hike map fades terrain beyond the National Park Service boundary.

Chapters and places have reloadable URLs such as `/lewis_and_clark_expedition/#chapter=pacific&place=fort-clatsop`. Event links such as `/lewis_and_clark_expedition/#event=leave-clatsop` still open the corresponding place and dated event. Section and numbered reference links preserve the current project. Older home-page query and hash links redirect to the new project URLs. On GitHub Pages, directory routes use a trailing slash, and a request without it may redirect to the slash form.

## Historical scope and provenance

Historical text is summarized from the National Park Service and National Archives, with links in `project.yaml` and `cards.yaml`. The local photograph depicts a **modern Fort Clatsop reconstruction** and is credited to NPS in the notes. Map provenance is recorded in `base/config.yaml` and beside the shared shapefiles.

The supplied Natural Earth datasets are public domain and represent **generalized modern geography**, not the landscape in 1804. Coordinates are editorial approximations. Route segments are simplified outbound connections, not reconstructed daily tracks; the split 1806 return routes are intentionally omitted, while the return remains under **Key dates**. Regions are editorial focus areas, not Indigenous territories or historical political boundaries. Fort Mandan's original location is uncertain.

## GitHub Pages

The workflow installs dependencies, builds `dist/`, runs content and desktop/mobile browser tests against `dist/` alone, then uploads that directory to GitHub Pages. Source files, original shapefiles, and `node_modules` are excluded from the deployed artifact. Relative base paths support both the custom domain and the repository subpath on GitHub Pages. Deployment occurs on a push to `main` or manual workflow dispatch.

Each build gives pages and runtime assets a new release identifier. On load, a page checks the current identifier and reloads with a fresh URL if its HTML came from an older deployment. This covers normal browser and GitHub Pages caching once the new deployment is available at the origin; a deployment still in progress cannot be displayed early.

Brand assets live in `data/shared/icons/` and are copied to `dist/resources/icons/` during content builds. The shared page template uses base-path-aware links for the favicon, touch icon, web manifest, and wordmark.

## Map behavior

`map-view.js` renders the compiled map and controls. The same point and line presets feed both collections. The reader uses chapter links while Hiking uses static subpage URLs. Neither view requires project-specific pixel offsets.

## Responsive layout

The homepage, project pages and About share `data/shared/layout/header.css`. Set the header height, edge spacing, logo width and About font size there. The map controls and About page use `--header-offset`, which includes the top safe area.

The app reads `data/shared/layout/responsive.yaml` and `typography.yaml` at build time. The shared type scale uses two short-edge limits for the full map canvas. For Hike maps, `responsive.yaml` also defines three reference sizes under `hiking` for trail text, day badges, POI symbols, leader offsets and route strokes. Shared lanes use the same widths and gap for drawing and marker placement. Trail photo thumbnails and their leaders keep their independent sizing rules. Sizes interpolate linearly between those limits and stay fixed beyond them. Opening or hiding a story changes the available space for labels without changing the type scale.

The story goes below the map when there is too little room for a side panel. Wide landscape windows keep a side panel to limit reading width. Between those cases the app compares the projected overview bounds against both available rectangles. Rotating the screen can change the layout. Selecting a chapter cannot.

Both Hike and Read use the `controls` section of `data/shared/layout/responsive.yaml`. The zoom and recenter buttons align with the top of an open side panel, separated by `panelGap`. With a bottom sheet or a collapsed panel they sit `topGap` below the header and `edgeGap` from the right edge. Short maps can use `compactSize` for button height. Atlas legends use the same edge inset on the left. The credits icon is centered under the controls and sits `bottomGap` above the sheet or safe bottom edge.

## Hiking basemaps

Each `subpages` entry supplies a URL-safe `id` and one or more `lines`. The page opens at `/<project>/<id>/`. Its `card` defaults to the page ID. Supply an optional `title` or inherit the linked point label. Use `storyTitle` for a different panel heading and `period` for a display range. A page with a profile needs an ISO `date` and a `distance · gain` subtitle. A single overview point links to each page through `action.target`. A badge opens a grouped overview of its lines, while a subpage label opens a focused view with muted context.

```yaml
# project.yaml
subpages:
  - id: crossing
    period: July 3–28, 1806
    lines: [ridge]

# lines.yaml
lines:
  - id: ridge
    preset: route
    style: {color: slate}
    path: [[-111.4,47.5],[-111.5,47.6]]

# points.yaml
points:
  - id: crossing-label
    preset: subpage
    label: Crossing
    line: ridge
    position: {fraction: 0.5}
    action: {target: crossing}
  - id: field-note
    preset: marker
    line: ridge
    icon: journal
    position: [-111.4,47.5]
    title: First camp
    period: July 3, 1806

# cards.yaml
notes: Overview
cards:
  crossing: A journey across the ridge.
  field-note:
    body: The party makes camp.
```

Use `basemap: atlas` and a nested `terrain` section in `base/config.yaml`. The palette in `data/shared/colors/hiking.json` maps semantic roles to pigments. Shared secondary-route segments use separate lanes per route ID in YAML order, even for identical colors. Selecting a trail dims drives to 22% and other hikes to 26%. Regenerate terrain when changing its pigments, source data, mask or bounds.

Atlas geographic names use Source Serif 4 and the `baseLabel` color. Trail labels use Inter and the route color for both title and statistics, with a white outline. The `interactiveHover` role in `data/shared/colors/hiking.json` links the hover states of trail labels, tracks, markers, leaders and day badges. The point presets in `data/shared/layout/points.yaml` select these palette roles. The WOFF2 files in `data/shared/fonts/` are Latin subsets of Source Serif 4 Regular and Inter Regular and SemiBold from Google Fonts. The app build publishes them with their SIL Open Font Licenses. For other scripts the browser uses the CSS fallback fonts.

Geographic names are uppercase on the atlas. For atlas projects, put geographic names in the `places` list in `base/places.yaml` using point syntax. Keep trip markers and day labels in `points.yaml`. Use P1 for the park, territories and defining rivers and P2 for ranges and selected landmarks. Only generated places receive P3. Both YAML files reject priority 3.

Set `terrain.gnis` to a USGS Domestic Names state text ZIP URL. Run `npm run prepare-maps -- --places-only 202602_big_bend` in the map environment to refresh just the candidates. Full map preparation also generates them. Commit the GeoJSON for offline builds. The generator selects named landforms within the terrain bounds. Summit heights approximate the highest cell within about 50 m along each axis of the GNIS point using 3DEP where available and GLO-30 elsewhere.

At build time a manual name replaces a candidate with the same ID or matching name within 5 km (40 km for ranges). Use the GNIS ID such as `gnis-1349475` as the manual ID when renaming a feature. Rebuild after editing YAML. Peaks enter at zoom 11, higher elevations first, and other generated names at 12. All yield to the manual labels. The shared `major`, `area` and `local` sizes span 14–18, 12–15 and 10–12 CSS pixels. Geographic names reserve 1.5, 1.8 and 1.2 times their font size respectively on each side when competing with other names. Set the preferred line breaks in `label.full` and an optional single-line alternative in `label.short`. The atlas tries each layout at the original coordinate and within its `tolerance` before trying the next layout.

The shared `park`, `territory`, `river` and `range` presets allow 80, 100, 120 and 32 CSS pixels of movement. For a defining river set `priority: 1` in the project. At equal priority the least movable points go first. Set `tolerance: 0` for a fixed name. Manual peaks, terrain, landmarks and vistas default to a minimum zoom of 11. Villages and towns can appear earlier. Set `zoom.min` per feature to adjust this threshold.

 The `terrain` preset has no location symbol. Use `village` for a dot, `town` or `vista` for a diamond, `peak` for a triangle and `landmark` for a square. The symbol stays at the coordinate. The name can move to any of its four sides. Peaks also allow diagonal captions and may share their anchor with a trail or photo leader. The pair hides together when space is tight.

Set `label.rotation` in clockwise degrees to align a name with a ridge. For a river, `label.curve` sets the signed rise in em units from each endpoint to the center of a quadratic baseline, between −2 and 2. Positive values bow down. Place the label at the center of the desired bend and set the angle along its course. The curve is authored in the project and scales with type size. River names move along their rotation axis. For wider views use an optional `label.compact` mapping with `belowZoom`, `curve`, `rotation` and `direction`. The last two specify the text angle and the movement axis in clockwise degrees so a broad bend can use a different baseline.

Use `subpage` for a route label. Use `marker` with `camp`, `fort`, `journal`, `village` or `confluence` for an event. These markers default to `scope: related-subpage`. Set a `poi` icon to architecture, mountain, road, valley or plain. The `photo` preset uses a camera on overview and day maps. Trail subpages show circular photo thumbnails for markers with images. Each trail photo competes for its own slot, even at identical GPS coordinates. Above the fitted trail zoom, nearby photos are arranged together while other stops keep their slots. The shared `hiking.photoFan` settings in `responsive.yaml` specify proximity at maximum zoom and how far leaders may extend if a group cannot fit within 62 px. Unplaced photos inside the usable map area are accessible from the nearest visible trail thumbnail by GPS proximity. A +N badge counts extra photos. The popup opens on the cover. A horizontally scrollable strip shows the cover followed by the extra photos in capture order. Groups are rebuilt after placement, so a newly visible photo leaves its previous group. The diameter scales continuously from 30 to 38 CSS pixels with the shorter viewport edge. The layout reserves a 44 × 44 pixel hit area and keeps each leader attached to the original GPS location. The route supplies the default ink. The shared layout in `src/app/layout.js` recomputes from the current screen geometry and fixed controls on each pass. Selection changes highlighting and preserves the P0 through P3 order. Within each priority the layout reserves symbols before fitting labels. Photo order uses farthest-first spacing at maximum zoom with ID tie breaks.

Add a `badge` point for a grouped overview. Its label and page target are explicit. Its color comes from the linked line.

```yaml
- id: day-1
  preset: badge
  label: Day 1
  action: {target: day1}
  line: drive-day1
  position: {fraction: 0.3034}
  offset: [-2, -24]
  tolerance: 48
```

The offset moves the label center from its anchor in CSS pixels, positive right and down. The shared default is `[0, -24]`. The layout searches within `tolerance` pixels of that center (default 48, integer 0–96) on a two-pixel grid. Day labels have priority 0. Trail labels and photo markers connect directly to the route with a 1 px leader, with no visible dot. Hovering changes the leader color without changing its width. They try the full name with distance and ascent first, then the name alone, then an optional short name. After placing trail labels, the layout prefers a spot that leaves room for photos. If none fits, the day label takes precedence over photos and geographic text. The label hides if its anchor leaves the available area or no position fits. Day labels have no leader and appear only on the overview. The target subpage lists the routes that determine the group’s extent, visible stops and page links.

Leader placement keeps the geographic point for navigation. On shared roads, the visual anchor follows the painted lane of the associated route ID and the icon stays on its outward side. If that side is blocked the icon can disappear. On loops, a leader starts at the last crossing of its own route within 10 CSS pixels. If a loop encloses a trail link and no position fits, the layout retries up to 32 CSS pixels along the same route.

For each label, try comfortable spacing first and then tighter spacing without overlapping occupied boxes. Try the full label, title alone and optional short title in order. A symbol can remain without its label. Area names hide if no candidate fits. There is no score, previous-position preference or fixed marker count.

To add a map footer, list the landscape colors in display order under `terrain` in `base/config.yaml`. Each role comes from the shared hiking palette. Use `symbol: river` for a curved river sample.

```yaml
legend:
  - {role: plain, label: Desert plains}
  - {role: highland, label: Highlands}
  - {role: riverWash, label: River, symbol: river}
```

In Hiking and Read projects, add `mapCredit: {layer: Roads, label: U.S. Census Bureau, order: 3}` to a source in `project.yaml`. The credits panel groups links by layer and uses the source URL. Optional `order` values sort first in ascending order without changing article references. Use a YAML block scalar (`notice: |-`) to preserve line breaks in a copyright notice. Identical notices appear once. Credits work with or without a terrain legend and apply to all project subpages. Rebuild the site to update the footer without regenerating terrain.

```sh
python3 -m venv .atlas-cache/venv
source .atlas-cache/venv/bin/activate
python3 -m pip install -r src/build/requirements.txt
npm run prepare-maps -- 202602_big_bend
npm run build
```

Omit the project ID to regenerate all configured maps. The first preparation uses curl and caches downloads by URL in ignored `.atlas-cache/`. Keep the generated `base/atlas/` assets with the project. Refresh cached inputs when upstream data changes in place.

The view in `project.yaml` determines the area to frame. The bounds under `terrain` in `base/config.yaml` define the high-resolution artwork. The generator simulates phone, tablet and desktop views with the story and legend open and closed, then adds 15% on each side for the surrounding relief. Include Copernicus GLO-90 in the project credits. An optional `regionalRiver` ArcGIS GeoJSON query can extend the river beyond the artwork.

Run `npm run prepare-maps -- --region-only 202602_big_bend` to regenerate just `region.webp` and `region.json`, then run `npm run build`. Keep the viewport examples in `src/build/atlas_coverage.py` in sync with changes to the map layout.

- Set bounds as west, south, east, north in degrees, including a margin around the view. Use an optional region ID as the mask. Unmasked projects retain color throughout.
- The renderer reprojects Copernicus GLO-30 and ESA WorldCover 2021 to Web Mercator. Override WorldCover class numbers in `cover` for local ecology. Big Bend uses an interpretive highland tint and warm bare ground. These are illustrative colors, not a geology survey.
- Supply vector URLs by role (road, trail, river) as line GeoJSON or a Census TIGER roads ZIP. Configure suitable regional queries and credits for each new project. Labels use longitude, latitude and optional zoom limits.
- For Big Bend, `elevationSources` lists the three USGS 3DEP 1/3 arc-second DEMs (approximately 10 m) used across the park. The tile builder requires a park mask and authored washes. It checks coverage before filling gaps outside the park with Copernicus data. At zoom 12 and above the map loads only visible tiles. Each includes a lossless color base, relief polygons and contour paths. Tiles share a projected elevation grid, overlap during filtering and clip at common edges. Only the grid perimeter fades into the surrounding map. The map is for storytelling and cannot establish trail access or safety.

All atlas views use the same stepped relief. The generator combines three slope scales, directional shadows and connected patch filtering. The overview is reduced from the detail image so ridges stay aligned. `overview.shadowStrength` defaults to 0.8 and `overview.exteriorStrength` controls the surrounding terrain (default 0.65, Big Bend 1.0). Separate 50 m contour overlays use the same grids as the detail image and close-up tiles. They stay hidden through zoom 11.5, then fade to 15%, 40%, 70% and 100% at zooms 12, 12.5, 13 and 13.5. The same rule applies to park and trail pages.

Without authored washes the renderer uses generalized land cover. For custom artwork, set `overview.ground` to a palette role and `overview.washes` to a local GeoJSON file of ordered WGS84 polygons with `properties.role`. Big Bend’s washes capture the approved illustrative landscape boundaries. Close views use finer elevation grids and feather into the surrounding map. Terrain and park-wide contours use WebP. High-resolution insets keep the landscape colors in WebP and draw the four relief bands as SVG polygons. Their 50 m contours use separate SVG paths with a non-scaling 1 CSS pixel stroke so zooming does not enlarge raster blur. Use `approachRoads` to keep named roads visible beyond the boundary at overview zoom.

Regenerate Big Bend’s `label.subtitle` values with `python3 src/build/gpx-stats.py .atlas-cache/202602_big_bend/gpx/*.gpx` and copy the results to the matching trail points in `points.yaml`. Keep the author-confirmed Emory Peak figures (16.7 mi · 3,241 ft) when refreshing the other trails. The script sums horizontal great-circle distances within each GPX segment. For ascent it filters elevation spikes with a centered 21-sample median and counts climbs with a 5 m reversal threshold. Raw activity files stay outside the published project.

After changing geometry, run `python3 src/build/gpx-stats.py --profile data/projects/202602_big_bend/lines.yaml emory .atlas-cache/202602_big_bend/gpx/*Emory*.gpx` and replace the corresponding `profile` field with the printed line. Each triple contains cumulative metres, smoothed elevation in metres and local seconds since midnight. The first line of a detail page supplies its optional profile. Only that page embeds the samples.
