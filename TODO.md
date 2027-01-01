# TODO

Next: items 21 and 22 (phones, many users). Podman is TODO 13 of hypso-prod's `PLAN.md`.

## Requested

1. **Historical TLE download**: in Data Downloads, a section with the TLE of the capture's satellite nearest to the capture
   time. Show the TLE's epoch and its distance from the capture, and offer none when it is too far away: the old fetcher
   (`src/tle_fetcher.py`) fell back to the current TLE, which was 636 days from the capture in one test. Old TLEs need a
   Space-Track login (from the environment, never in the repository). Keep them once per satellite and day in
   `~/HYPSO/shared/tle`, shared by all captures; also put the TLE in the order script.
2. **HYPSO location on the maps**, maybe on a page of its own: where HYPSO-1 and HYPSO-2 are now (position, ground track
   before and after, day and night side), updated live from current TLEs. On a capture's map: the satellite's position at the
   capture time, its ground track and the line of sight to the target, from the TLE of item 1. Check against the positions in
   the captures' own files. Same as item 10 of hypso-prod's `PLAN.md`. Live part done 2026-12-06 (HYPSO-1 re-entered 2026-11-02, so
   HYPSO-2 only): Explore's HYPSO now layer (2D/3D, track times on hover), the front page's HYPSO Status, `#/hypso/<name>` (orbit
   elements, TLE download). Open: the position at the capture time on a capture's map (needs item 1).

3. **Requests**: batches from a dataset and from a search; splitting large batches; unmasked processing (needs a profile); only the
   methods asked for; notices by e-mail (now: inbox; needs a mail server).
4. **Reprocessing by admins** when the calibration or an AC method changed: choose captures by provenance (calibration release,
   calibration files, method versions and commits, package version, masking, profile, date of processing), see how many are
   affected, and start it as a job like a request. A profile in use is never changed: changed settings are a new profile, so the old
   results stay until they are removed on purpose. **Provenance tags** for that: put these into each capture's record and the
   catalog (schema), show them as tags and in the list, and filter by them ("older than", "other than the newest").
5. **Many captures in one place**: done 2026-12-01 (ring up to 12; more in the right side bar with a timeline of the place, arrow keys; fainter
   outlines, counts on the map, outlines of the others hidden on request).
6. **Privacy policy** (`#/privacy` in `site/app.js`): reviewed by NTNU before the portal is opened to others; retention times of
   inactive accounts and of the admins' log decided.

7. **Methods of a request**: the ticked methods and the masking are only shown to the approver; processing always makes all three methods,
   masked. Running some methods, or unmasked, needs profiles of their own. Part of item 3.
8. **First real request**: approval, start, progress and cancelling were tested with a stub, never with real processing. To be tried
   on one capture when the queue is empty.
9. **Home page**: leave out badly corrupted captures? (not decided)
14. **Live in-situ sites and ships** (eventually): other in-situ sites, and moving platforms such as research ships, buoys, drifters, gliders
   or ferries, shown on the maps with their current position and recent track, so that captures can be planned for them and matched
   to them. Open: which platforms, where their positions come from (for example AIS for ships) and under which terms. Goes with
   item 2 (live HYPSO positions: when does HYPSO next pass them?) and item 7 of hypso-prod's `PLAN.md` (sites of several networks, moving platforms).
15. **Other satellites for a HYPSO capture**: links to data of the same place and day, such as Sentinel-2, Sentinel-3 OLCI, PACE OCI,
   Landsat 8/9, VIIRS or MODIS, on the capture's page: sensor, time difference, share of the outline covered, cloud, quicklook if there is one,
   link to the product. Found by outline and time in the public catalogues (CDSE for Sentinel, NASA CMR/Earthdata for PACE, VIIRS, MODIS and Landsat),
   once per capture and kept in `~/HYPSO/reports`; only the outline and the time are sent. Filter "with a PACE / Sentinel overpass within N
   hours". hypso-calval already finds PACE matchups: use the same search. Open: which sensors, the largest time difference.
16. **Switch between calibration and AC configurations** (for research): the portal shows the same captures as processed with different
   configurations set up in the pipeline (profiles): a switch in Explore and on the capture page, the configuration in the address,
   two side by side (maps, spectra, differences, matchup statistics), and clear labels everywhere of what is shown. The pipeline part is
   TODO 12 of hypso-prod's `PLAN.md`. The catalog, reports, swaths and facts must be kept per profile (folders already are). Goes with
   items 3, 4 (provenance, reprocessing) and 7 (methods of a request).
17. **Logs**: done 2026-12-01 (Management, Log: steps of captures, jobs with the end of their logs, what people did, automatic deletion). Left:
   start and provenance of each step, downloads per person (not wanted now), the server's own starts and errors.
18. **Limits of the account request form**: e-mail notices (the admin sends the link by hand now); visitors can do more than viewers unless the
   server runs with `--visitors view`, so a base account is only a step up with that.
19. **Products as pictures** (done 2026-12-02: `portal.renders`, in Explore, slideshow, home page, tiles and capture page). Left: the value under the mouse,
   differences between methods and band ratios, own ranges of the colour scales, 2-D plots of them in the capture pages.
20. **Done 2026-12-01: same controls in Explore and the slideshow** (2D/3D, base map, opacity, Show, Sites on the map in all views); it was: the 2D/3D switch is in the top bar of the slideshow ("3D globe", "2D map" among the pictures) but in the
   view options on the map in Explore. One place for each control in all views: what is shown on the map (globe or flat, base map, RGB or
   product with opacity, Show, Sites) in the view options on the map; what belongs to a view (order, speed, play; columns, CSV) in the top
   bar. The same names, icons and order, the same choices kept for both, also on the home page map and a capture's map.
21. **Phones: refine the layout**, page by page at 390 px and on a real phone: management (the accounts table is far too wide: one card per person), the
   request tables and logs, top bar of Explore and slideshow (several rows of controls), view options on the map, order window, dataset and
   home tables, capture page. Size of touch targets, what hover does now (large pictures, timeline) needs a touch equivalent.
22. **Management of many users**: the accounts are a spreadsheet now (dates, counts, search, role filter, CSV; a click opens the settings). Left: ticking
   several for one change (role, limits, disable), loading in parts, a trial with 500 made-up accounts. Goes with item 21 (phones).
23. **Map controls** (done 2026-12-01) (all maps, with item 20)
   - the colour menu ("colour: satellite") into the Show menu of Explore, beside the outline colours it competes with;
   - the outline of the selected capture can be switched off too, beside "other captures' outlines" (then only its RGB is shown, and what is
     pointed at keeps its outline);
   - the map's information dot (credits) starts folded on every map, as on the home page; the credits stay one click away;
   - capture page: the view options on the map can be folded, as in Explore, and stay so;
   - space behind the globe: stars, from the portal itself (no picture from elsewhere), and a thin atmosphere; off in the flat map; a switch in
     Show. Also in full screen, dark mode and the gallery. Check the labels' and credits' contrast.
24. **Capture page** (done 2026-12-01)
   - RGB pages (L1A, L1C, L2A): also the reprojected picture (north up), beside the one as recorded, with a switch or side by side. The pictures
     are there (`<product>_map.webp`, for L1C `images/map.webp`); captures without it say so;
   - Viewing Geometry: the loose lines "34.0° Solar Zenith", "16.3° Sensor Zenith", "423 m GSD", "19354.3 km² Area" as number blocks like the quick
     facts (they are text blocks of `page.json`, so also for old captures), and the same for other such lines;
   - pointing at a figure shows it large, as on the tiles, with the same switch (all figures of the analysis: geometry, masks, spectra, maps);
   - Newer / Older: a tick "same target" that stays; then they go through the captures of that target only, and say how many there are;
   - side bar: no "Information" section; "Cite this capture" moves out of it into the main list (About, Contact, Information are in the footer).
25. **Timeline** (done 2026-12-01)
   - a click on a bar always opens the list of its captures in the side bar (Captures), also when it is one; details only when a capture is
     chosen there;
   - zooming: it works with the wheel and by pinching, but nothing says so. Buttons + and -, "All" also resets the zoom, a short hint; the
     zoomed part is kept when filters change; also for the small timeline of a place.
26. **Slideshow** (done 2026-12-01)
   - speed of the movement between captures (slow, normal, fast, jump), apart from the time per picture;
   - order "nearest": always on to the nearest capture not shown yet, from the one it starts at (great-circle distance of the centres; at the
     same place the next in time), then over again;
   - filters, in the filters of all views and in the address: corrupted lines at most N % (now 24 of 216 captures have some), and region: country (from
     the place names) and, for the sea, areas drawn as boxes (Mediterranean, Black Sea, North Sea, Oslofjord ...), several at once;
   - several captures at once (last): 2, 3, 4 or all of one place or region in view, each with a label (place, date) and a line to its
     outline; the labels do not overlap, and the picture of the next group replaces this one. On the map only, not for single pictures. Open:
     for captures on top of each other (same place) side by side instead, each in its own small map.
27. **Explode view with very many captures** (done 2026-12-02: groups by place, year, month, dates that open in place). Left: other groupings (satellite, season,
    cloud, quality), the same groups in the side bar.
28. **OC-SMART with the sun too low**: 17 Oslofjord captures (sun lower than 75° from the zenith) are recorded as failed because no pixel is left;
    the workflow should skip them with that reason. One HYPSO-1 capture (`oslofjord_2025-08-19T09-50-32Z`) could not be georeferenced.
30. **Rescan: describe the actions**: one line under each on what it reads and writes, how long it takes and when it is needed. Perhaps rename the
   section "Actions".
31. **Explore: keep the view**: going to another page and back must not reset the map, flat (2D) or globe (3D): centre, zoom, tilt, rotation and
   the open place stay as they were.
32. **Details side bar: enlarge the picture** of the capture.
33. **Catalog on the server** when it grows past about 10,000 captures: filtering, sorting and paging there instead of sending all to every
   browser (the table itself is fine: 10,000 tested).
34. **Plain file index** under `/files/` (listings for `wget -r`), only if people ask for bulk downloads without the order; the same rights as downloads.
35. **Security audit, automated, for a deployed portal** (the headers, the CSP and the sign-in limit behind a proxy are done, item 83;
   the audit script is not): a script (and a job in management) that checks a running portal from outside and
   inside: headers (CSP, HSTS behind https, nosniff, frame options), cookies (Secure, HttpOnly, SameSite), that every /api route refuses
   without a session and with a wrong role, rate limits of sign-in, that no file outside the catalog is served (path tricks), that data files
   are refused to viewers, open ports and TLS, versions of dependencies with known flaws (pip-audit), and the code with a static check
   (bandit). A report in management, and a warning when something new fails.
36. **Labels on captures, one by one**: the Labels button hides all of them; also a choice of which to show: networks (AERONET-OC in red and
   others), matchups (green "1 matchup"), and any later kind, e.g. a small menu by the Labels button with a box per kind, kept in the browser,
   the same in the capture list, the tiles of the home page and datasets, and the slideshow captions.
37. **Explore: lock captures on the map**: a lock on a capture (in the details, the list and the slideshow) keeps its picture and
   outline on the map after clicking elsewhere or choosing another capture; several can be locked, each unlocked with its own
   button or all at once, kept in the browser. Goes with the explode view's lock.
38. **Cal/val viewer for HYPSO matchups**: a page per dataset with matchups (and a tab on the capture page): the matchups as a
   table (site, time difference, method, release, window, quality), filters, and per matchup the spectra of HYPSO's methods,
   AERONET-OC (or another source) and PACE on one plot, the window on the RGB, and the scatter and statistics per band from
   hypso-calval-analysis. Reads hypso-calval's tables (see its TODO on where matchups are kept).
39. **Downloads from a local disk, not the network mount** (PRIORITY, the user 2026-12-03: copy the ordered files from the mount to a local disk of the public web server, download from there, cleared after a time) (for the public portal): either (a) staging: an order is copied by a
   background job to a local disk of the public web server under an unguessable link (/dl/<token>/), the person is told when it
   is ready (inbox, e-mail), and orders are deleted after N days; limits per order and in all (100 captures ~30 GB); needed when
   the web server is another machine than the one with the mount; or (b) when the HTTPS proxy runs on aulus2: the portal checks
   rights and answers with X-Accel-Redirect, so nginx streams the file from the mount itself (no copy, no clean-up). Decide with
   the hosting (NTNU IT).
40. **Browser tests that can be found again**: the site has been checked by hand with a Playwright install in a temporary folder,
   which is gone, so the explode view's side bar, the list layout's locate button and the dataset citations (2026-12-02) were
   pushed with a syntax check only. Wanted: Playwright in the project (a `dev` extra or `requirements-dev.txt`, browsers in a known
   folder), a test server on spare accounts and catalog, and scripted checks of the main pages (home, Explore map/table/slideshow,
   explode view, a capture, datasets and their Cite pages, requests, management) run with one command, also for the demo.
41. **Water types in the scene composition** (later): the composition has one class, Water (no flag set; key `clear_water`,
   renamed from "Clear water" 2026-12-02 because it read as an optical water type). Wanted: (a) clear vs complex water (Case 1 /
   Case 2) as parts of Water, from the L2A reflectance (e.g. a blue/green or red/NIR test, or the methods' own flags), and (b)
   optical water types (OWT) per pixel, e.g. Jackson et al. 2017 or Spyrakos et al. 2018 classes mapped to HYPSO bands, with the
   share of each type in the composition, a map of the types, and their mean spectra. Choose the scheme and the method (which
   L2A) first; computed in portal.facts or in the analysis pages; a new key in facts.json, so the old one stays readable.
42. **Roles into permissions** (done 2026-12-02): `accounts.PERMISSIONS` (view, download, order, request, datasets, publish,
   approve_processing, approve_target, start_processing, admin), stored in users.permissions; the roles are presets
   (`PRESETS`), with publish/approve/start on top, any other mix "custom". Old accounts files migrate on opening (nobody gains or
   loses anything; role, approves, publishes, starts are kept in step for older code). Management, Accounts: a preset and the
   permissions one by one; `python -m portal.accounts permissions NAME [PERM ... | +PERM -PERM]`. The permission `process`
   came with 43, the per-person limits with 44.
43. **Process directly, without a request** (after 42): a permission `process`; people with it choose captures (Explore, Table,
   a dataset, the servers' captures in Request processing) and process them at once: the same profile choice and queue (hypso-prod
   `queue.sh`) as an approved request, recorded in the log and in their requests as done by them. Over their allocation (44) it
   becomes an ordinary request for an approver.
   - **Done 2026-12-02**: permission `process` (an extra, like publish; admins have it). Request processing becomes Process
     captures (Process: queue, Process now, Send as a request; the reason optional unless it becomes a request); `POST
     /api/process`; kept as a request with `direct = 1`, accepted and started by its person, who may cancel and start it again;
     audit "process directly". Over the quota or the wait (`usage.OverAllocation`) it becomes a new request with the
     reason in its note and in the approvers' message; an approver starting a request over its person's allocation is asked
     and may start it anyway (`over: true`, audit "start ... over the allocation"), charged all the same; never one's own.
   - Left: the profile is always `standard` (a choice of profile needs profiles of their own, with 45); the basket picks
     captures from the servers' list only (captures processed here elsewhere are found by name).
44. **Allocation and metering of processing and downloads** (the user, 2026-12-02: processing is a resource to allocate to
   people). **Done 2026-12-02**, simplified the same day (credits, prices and statements taken out: 46):
   - `portal/usage.py`; Management, Usage; Account, Usage. One ledger (process, download, refund; never changed), per person.
   - Two separate allocations, 0 at first (no limit): processing units (captures x methods) in a processing period, with a
     wait between two runs of a person; GB of data files in a download period. Own quotas per person; admins not limited;
     visitors have no download quota.
   - Processing is counted for the requester at start (captures not done yet x methods of `standard`), failed or cancelled
     captures given back. Data files are counted as sent (bytes, also broken-off downloads and ranges; by session or download
     key; pictures not), refused with 402 over the quota (the site asks first with `?check`).
   - Left: groups or projects with a quota of their own; machine hours from the logs; captures per run and runs at a time.
45. **One front door for orders and processing** (done 2026-12-02: the Basket, `#/basket`; processed captures go to Download (an order), the others to Process (directly within the allocation, else a request), each with the estimate against the allocation; old `#/order` links lead there. Left: a profile choice, and the servers' captures that are not in the catalog, which still go through Process captures) (see the answer of 2026-12-02): a basket where each capture is either downloaded
   (processed products that exist) or processed (a profile chosen), with one checkout and one estimate of the quota it uses (44): processed
   captures become an order, the rest a processing run (directly with `process` and within the allocation, else a processing
   request). Keep the two records (orders, requests) behind it; target requests (new acquisitions) stay apart.

46. **Credits, prices and statements** (maybe later; only if processing or downloads are sold, or costs are split between
   projects). Built and taken out on 2026-12-02: the code is in hypso-portal commit `4c5873c` (`portal/usage.py`,
   `usageTab`, `statementPage`, `usageAdmin` in `site/app.js`, `tests/test_usage.py`), and the `credits` column of the usage
   table is still there. It had: a balance per person that admins grant (negative grants as corrections); prices per
   processing unit and per GB (0: free, credits not checked); a refusal without enough credits (downloads 402, visitors refused
   once a price is set); monthly statements to print, `#/statement/NAME/YYYY-MM`, reference STMT-YYYYMM-NAME, opening and
   closing balance, "a statement, not an invoice" (decided: statements only). Also wanted then: groups or projects as payers,
   a price list by method or per capture, free tiers, credit expiry, a cost estimate in the basket (45). Note: the data is
   open access for scientific and educational use; prices on downloads would contradict that.
47. **Manage the processing queue** (later): in Management (and for who starts processing), the jobs that wait in hypso-prod's
   queue (`<root>/queue/*.job`, run in the order of their names by `queue.sh`): see them with who asked and how many captures,
   move one up or down or to the front, hold and release, take out (requests already can be), and perhaps a priority per
   person or kind. Find out first how `queue.sh` picks the next job and whether renaming a waiting job is safe while it runs;
   record every change in the log.

48. **Pins** (done 2026-12-02, with 49): one list of pins and regions in the account (`portal/own_places.py`, table
   `own_places`, up to 200 a person; without an account in the browser, up to 50, and moved into the account with one button).
   Explore, side bar, Places: sections Go to (with North pole and South pole), Pins and Regions of interest; on the other maps
   the same under Go to. A pin: + Pin then a click, or a right click on any map; dragged to move it. Name, colour, note, watch
   (a message in the inbox when a new capture covers it; checked when the catalog's footprints change, each capture told once;
   hidden datasets respected). Account, Pins and regions: two tables with captures there and the newest, CSV, GeoJSON import
   and export. Request a target: take a pin or a region (its middle). Explore filter `mine=<id>`: captures over it.
   Process captures filters by them (done 2026-12-02): footprint for captures processed here, else the target point within
   0 to 250 km (the servers' captures have no footprints yet). Still open: matchups there; e-mail for watching (with the e-mail notices of the inbox).
49. **Regions of interest** (done 2026-12-02, see 48): rectangles (two clicks) and polygons (clicks, a double click or Enter
   ends it) drawn with an editor of our own on MapLibre: corners dragged, the small dots between add one, a right click takes
   one away. Used as the area filter (captures whose footprint overlaps) and watched like pins. Areas across 180° are refused.
   Still open: KML import (GeoJSON only now), matchup statistics per region, regions in requests.
50. **Other projections** (first step done 2026-12-02: buttons North pole and South pole under Go to turn the globe): MapLibre draws only Web Mercator and the globe, so polar views (north and south polar
   stereographic for the Arctic and Antarctic captures) would need another way: the globe turned to a pole (cheap, already
   possible by hand: a button "North pole" / "South pole"), or a second map library (OpenLayers, which reprojects, with the
   pictures warped), or the polar views as pictures made on the server. Start with the globe buttons; see who needs more.
51. **Right side bar header** (done 2026-12-02): its buttons and menus (tiles or list, enlarge, more, Add to order, To dataset) of one height.
52. **Timeline layout** (done 2026-12-02: below 900 px of map area the timeline has the first row, the controls a slim row below): its controls (play, zoom + and -, All, the period) take the room of the timeline itself; one compact row, or the
   controls beside it in a narrow column, so the bars keep the width. Goes with 25 (its functions, done) and 21 (phones).
53. **Order as a page** (done 2026-12-02: `#/order`, saved orders under it; Account, Orders goes there), not a window over Explore: `#/order` with the captures, the files, sizes, script and list, save; Explore's Order
   button goes there. A step towards 45 (one basket for downloads and processing).
54. **Words: order, request, processing** (done 2026-12-02: order = files to download, nobody approves; request = a person approves, processing or a target; Process captures = directly; README) harmonized on all pages (menus, buttons, titles, messages, README). Now: an order is files to
   download (no person decides), a request is processing or a target that a person decides on, Process captures starts processing
   directly. Decide the words with 45 and 53, then one pass over the site.
55. **Map controls harmonized again** (done 2026-12-02: the bar above the other maps has Map, Captures, Tools and Places, named and filled like the folds of Explore's View and Places tabs) (follow-up of 20 and 23): Explore's View tab now has folds (On the map, Map, Pictures, Captures,
   Tools) while the other maps (home, capture page, Request a target, Process captures, Pins and regions) have the bar above the map
   (Show, Go to, globe, base map). Same names, order and choices everywhere; maybe one side panel for all maps.
56. **Top bar buttons on the right of one height** (done 2026-12-02, to be checked in a browser: the four of 2.3rem; links styled as buttons now have the padding and line height of buttons everywhere; the basket is an icon with its count) (the user again, 2026-12-02, after 51 was done for the right side bar's header):
   check the site's top bar (Basket, Inbox, the name) and Explore's top bar; make them one height.
57. **Pins set by accident** (right click done 2026-12-02: it opens a small popup "Add a pin here"; popup editor fixed 2026-12-02, to be checked in a browser: the pin's own click stopped the map's click that opens the popup, and Save read the form's name, not the field; was NOT WORKING, the user 2026-12-02: the pin's popup on the map as an editor (name, colour, Save, Delete; `pinPopup` in site/app.js), clicking a pin does not give a working editor; find out why, in a browser): a right click on a map sets a pin at once, which is easy to do by mistake. Make the new pin easy
   to take back (a small "Pin set: Undo" note, or a right click opens a menu "Add a pin here"), and let a pin be changed
   (name, colour, delete) from its popup on the map, not only from the side bar.
58. **Pins show through the globe**: the markers of pins (HTML markers) stay visible on the far side of the 3D globe; hide
   those behind it (MapLibre's marker occlusion, or draw pins as a layer). The same for the "my location" dot and the
   place markers (2026-12-03). Maybe a setting in Tools, View: "Show markers behind the globe" (off by default).
59. **My location under the compass**: in Explore, the "my location" button as a map control under the zoom and compass
   (top right), not only in Show, Tools.
60. **Gallery from off-nadir angles** (done 2026-12-03, to be checked in a browser: Angle straight down, 30°, 45°, 60°; Looking north up, sun behind you, toward the sun (the sun's azimuth from the capture's time and place), or orbit around it while it is shown; back to straight down on leaving): in the 3D globe view of the gallery, an option to look at each capture from an angle
   (pitch, and bearing along the track or from the sun), not only straight down.
61. **PRIORITY: the basket with my processing requests** (the user, 2026-12-02; first pass done 2026-12-02, to be checked in a browser):
   one page, Basket and requests (`#/basket`): the basket, then My requests (processing and targets, with their answers, start,
   edit and withdraw), then the saved orders. Messages about one's own requests link there (`#/basket?requests`).
62. **User pages reorganized** (the user, 2026-12-02; first pass done 2026-12-02 with 61): separate pages for (a) the account
   itself: Usage, Profile, Settings (`#/account/...`); (b) Pins and regions (`#/account/places`); (c) orders, sent requests and
   the basket (61); (d) answering requests, for approvers and admins (`#/account/answer`; messages to approvers link there);
   (e) for admins, managing the portal (`#/admin`). The user menu is grouped the same way. Old links (`#/account/requests`,
   `#/account/orders`, `#/decide`) still work.
63. **Ratings of captures by users** (the user, 2026-12-02; done 2026-12-02: 1 to 5 stars and a note, the average of everyone and the notes without names shown to all; capture page, Explore details, table column, filter, Top rated on the home page; `portal/ratings.py`): a qualitative rating that signed-in people give a capture (for
   example 1 to 5 stars, or good / usable / poor, with an optional short note: clouds, glint, striping, a useful scene). Shown on
   the capture page and in Explore (average and count), usable as a filter and a sort. One rating per person and capture,
   changeable; kept in the account database, in "Download everything kept about me" and removed with the account. To decide:
   the scale, whether others' notes are shown, and how it relates to the automatic quality flags.
64. **Favourite captures** (the user, 2026-12-02; done 2026-12-02: a heart, own table `favourites`, in the browser without an account and moved in at sign-in; `#/favourites`, Explore filter, table column): a star on a capture (capture page, details side bar, list and table) that
   keeps it in a list of favourites in the account (in the browser without one, like pins). A Favourites filter in Explore, a
   page or section with them (perhaps beside Pins and regions), and Add to basket or To dataset from there. Maybe the same as
   a private dataset "Favourites"; decide whether to reuse datasets or keep a separate table.
65. **Remove requests in Answer requests** (the user, 2026-12-02; done 2026-12-03: Remove, with a confirmation, not while queued or running; logged): who answers requests (approvers of that kind, admins) can
   remove processing and target requests from the list (finished, denied, withdrawn, or test entries), with a confirmation.
66. **Buttons of a processing request** (the user, 2026-12-02; done 2026-12-03: one row of one height, Queue, Run now, Edit, Withdraw, Remove): Queue, Run now in the background and Edit are laid out
   badly: one row, one height, the main action first.
67. **Explode view: size of the items** (the user, 2026-12-03): when several captures at a place are spread out (the explode
   view), an option to make their pictures larger or smaller (a slider or + and -, kept in the browser).
68. **"Side bar" renamed "Tools"** (the user, 2026-12-03; done 2026-12-03): the button above Explore's map that shows or hides the left side bar.
69. **Terrain under the off-nadir views** (the user, 2026-12-03; after 60): a digital elevation model so that mountains stand
   up when the gallery or the map is tilted. MapLibre draws terrain from a raster-DEM source (`map.setTerrain`, terrain-RGB or
   Terrarium tiles, with hillshade). To decide: which DEM (Copernicus GLO-30 or GLO-90, SRTM, MapTiler or AWS Terrain Tiles
   need the internet; bundling tiles for the places of the captures keeps it offline), whether the captures' pictures drape on
   it (they are image sources: check that MapLibre drapes them on terrain, on the globe too), and the cost in memory.
70. **Clouds in 3D, with their shadows** (the user, 2026-12-03; after 69): in the tilted views, lift the cloudy pixels of a
   capture (its cloud mask) to a cloud height, so that they float above the ground, and draw their shadow on the ground
   shifted by the sun's position (solar zenith and azimuth of the capture: shadow offset = height x tan(zenith), away from
   the sun). Needs: the cloud mask as a picture per capture (made with the analysis), a cloud height (a fixed 1 to 3 km, or
   from the cloud's own shadow where it can be seen), and a way to draw a lifted layer (a custom WebGL layer or
   fill-extrusion of the mask's polygons; MapLibre image layers cannot be lifted). Start with the shadow, which is flat.
71. **Sub-ratings: what people saw** (the user, 2026-12-03): besides the stars, a few qualitative aspects that people tick when
   they rate, used only to filter (not in the main rating): for example clouds (none, some, many), sun glint, striping or noise,
   georeferencing off, smoke or haze, ice, and what is interesting (a bloom, sediment plumes, a ship wake, a front). Stored with
   the rating (a JSON column `aspects` in `ratings`); per capture, an aspect counts when most of those who rated it ticked it
   (or at least two people). Explore, Filters, Ratings: a choice per aspect ("seen by users: glint" / "no glint"). Effort: a
   few hours (one column, chips in the rating panel, the tally, the filters); the list of aspects is the decision to make,
   and those that the automatic flags already measure (cloud %, corrupted lines) are better left to them.

72. **Architecture** (the user, 2026-12-03): split the web server (static files, downloads) from a backend (API, accounts);
   a way to start and control the pipeline from the portal, on the same machine or another; read the data files and the
   databases from a network mount. To be designed together with 39 and 74.
73. **A command to stop the server** (PRIORITY, the user, 2026-12-03; done 2026-12-03: `--stop` and `--status`, a PID file per port): `python -m portal.serve --stop` (or `portal stop`), which
   finds the server by a PID file and ends it cleanly, instead of `fuser -k` on the port.
74. **Scaling to thousands of captures** (the user, 2026-12-03): what grows with the captures and the analysis: `captures.json`
   loaded whole by the browser (split or page it, or ask the API), the number of pictures per capture (perhaps limit which
   products can be shown), the footprints drawn on the globe and map (a limit, or clustering and simplified outlines at low
   zoom, vector tiles), and the databases (separate ones, or another engine, if they grow too large). Measure first with a
   synthetic catalogue of 5000 captures.
75. **Mobile view** (the user, 2026-12-03; first pass done 2026-12-03, checked at 390×844 with Playwright: the hamburger and Tools/Parts are separate drawers, Explore's captures and details a bottom sheet (peek, half, full; a capture chosen opens it half), the gallery fills the screen, the capture header scrolls away; more to do with use on a real phone): the capture details and the list as a drawer from the bottom, or a menu from the
   right; the side bar button in Explore also opens the hamburger menu of the top bar and the reverse (each must open only
   its own); and the usability on phones in general.
76. **A view-only portal** (the user, 2026-12-03): a build of the portal without accounts, orders or requests: only browsing
   and Explore (whether downloads stay is to be decided); a setting in the configuration, or a variant of the static demo.
77. **Gallery caption: more choices** (the user, 2026-12-03): besides Caption (full, name and time, none), a choice to hide the
   pill badges (AERONET-OC, matchups) and the favourites heart under the caption; and where the caption sits (bottom left,
   bottom right, top left, top right, or centred at the bottom).
78. **Map: hide the capture counts, or a heatmap** (the user, 2026-12-03; done 2026-12-03: View, Captures, "Zoomed out": dots with numbers, dots, numbers only, heatmap, heatmap and dots, all three, nothing; also an opacity slider for the outlines, and View, Pictures, "Toward the sides": fewer and fainter pictures, outlines or both, optionally none on top of each other, with "At once"; in the gallery: Outlines (all, only the current, none), labels and their lines on arrival by default, several at once never overlapping): a setting to hide the numbers on the map's
   clusters (dots only), and another view of the same captures as a heatmap of how many there are where (density, on the
   map and the globe), maybe weighted by the filters in use (only matchups, only a dataset).
79. **New captures at pins and regions** (the user, 2026-12-03; done 2026-12-03, Pins and regions, "New captures at your places"): per
   place, processed captures over it and the servers' captures with the target inside or within 50 km, new until marked seen
   (in the browser); an order draft (the basket) or a request (processing) draft with them chosen, both checked and sent by the
   person. Still open: "seen" in the account rather than the browser; the request draft tried with a real account.
80. **AC release tags** (the user, 2026-12-03; done 2026-12-03): `portal.provenance` tags every AC product ("POLYMER 2026.12";
   names per checkout in a YAML file, `--releases`, hypso-prod `AC/releases.yaml`; DPS and MACHI take the package version);
   a tag on each file of the capture page and the filter Processing and calibration, AC release. Still open: the tag written
   into the products by hypso-package, and a column in the table.
81. **Table: no frozen columns, widths by dragging** (the user, 2026-12-03; done 2026-12-03): columns slid under the frozen
   Granule (and, briefly, Granule and Place). Now nothing stays put when the table is scrolled sideways: all columns move
   together. Each column's width is set by dragging the right edge of its head (kept in the browser; double-click: fit again),
   and a cell cut short shows its whole text when pointed at. The same for the other tables (one helper, colResize: a dataset's
   captures, metadata, variables, quality, admin logs and usage, requests, favourites), widths kept per kind of table.
   Explore's explode view also got a "Back" button (and Backspace) to go up one level of the place/year stacks.
82. **Capture page map: back to the capture** (the user, 2026-12-03; done 2026-12-03): a button at the top left of the overview
   map (the small maps hide their top right) flies back to the capture; it is filled while the capture is out of sight.
83. **Re-architecture** (the user, 2026-12-03; plan in hypso-prod `PLAN.md` item 14, diagrams in hypso-architecture page 6).
   Live since 2026-12-03: security headers and a content security policy on every answer, no inline scripts, `/api/health`,
   paths from `HYPSO_ROOT`/`HYPSO_PROD`, the sign-in limit per visitor behind a proxy (step 1; part of item 35); analysis
   figures as lossless WebP beside the PNGs (`portal.webp`, step 2b); the package in parts, `portal/web`, `portal/build`,
   `portal/common`, with the `python -m portal.<name>` commands kept (step 2); the worker, `python -m portal.worker`, which
   starts what the site asks for and does the background work, so the server starts nothing (step 3); Caddy in front (5,
   2026-12-06); `app.js` as ES modules (6, 2026-12-08, item 128); Starlette under uvicorn for the server (4, 2026-12-08:
   one function per route in `GETS`, per action in `ACTIONS`, the shared objects in `Portal`; `tests/test_old_new.py` calls
   every route on the old server, frozen as `tests/old_serve.py`, and the new one and compares the answers; both go once the
   new one has run a while). The server now runs with hypso-prod's `.venv` (the `ac` environment has no Starlette).
84. **Explode view: a bar at the top of the map** (the user, 2026-12-03; done 2026-12-03): the breadcrumbs and Dismiss were
   a small pill floating near the bottom, hard to find and over the pictures on a phone. Now a bar in the accent colour
   across the top of the map while it is open: "‹ Back" (one level up, also Backspace), the path in the middle
   (scrolls sideways when long) and "✕ Close" (also Escape), all 44 px high; the pictures and the map's zoom buttons
   start below it.
85. **"Report a problem" in the footer** (the user, 2026-12-03; done 2026-12-03): beside "Created using an LLM"; opens a new
   GitHub issue of the public repository with the page (its #/ path only, never the server's address) and the copy (portal,
   view only, demo) filled in. Needs a GitHub account; the footer's links now wrap between links on a phone.
86. **Explore's top bar: one Timeline button, icons when narrow** (the user, 2026-12-03; done 2026-12-03): the timeline is
   shown and hidden by one toggle beside Map/Table/Gallery (a dot when a period is chosen and the timeline is hidden), in
   place of the small ▾ in the timeline and the floating "▴ Timeline". Every button of the bar has an icon; the labels go
   only when the bar would not fit on one line (fitTopbar).
87. **Explode bar: Lines toggle, Close as a solid button** (the user, 2026-12-03; done 2026-12-03): the lines from the
   pictures to the captures can be hidden (kept in the browser); Close in the colours of the bar inverted, no outlines.
88. **Captures side bar: the ⋯ menu as tall as the buttons beside it** (the user, 2026-12-03; done 2026-12-03): its
   details box had its own padding and border; the tools wrap from the left.
89. **Zoomed-out marks as three ticks; the heatmap gives way to the outlines** (the user, 2026-12-03; done 2026-12-03):
   Dots, Numbers and Heatmap tick in any combination (was a list of six, without heatmap with numbers; dots and numbers
   stay the default). The heatmap has its own opacity slider, and fades out between zoom 2.5 and 4 when the outlines
   are shown (they start at 2.5); with the outlines off it stays as before.
90. **Gallery: longer stays** (the user, 2026-12-03; done 2026-12-03): Time per picture also 1, 2, 5 and 10 min, Custom
   (seconds, 1 to 3600) and Until Next (stays until Next or → is pressed).
91. **Gallery: radio** (the user, 2026-12-03; done 2026-12-03): Settings, Radio: Off (default), Local to the capture (the
   most listened https station of Radio Browser within 300 km, else 1500 km; changed only when the gallery is more than
   300 km from it) or One station (searched by name); volume; a chip with the station and pause. Stops on leaving the
   gallery. Radio Garden has no public API. CSP: connect-src *.api.radio-browser.info, media-src https:; the privacy page
   says so. Browsers may want a click before sound ("click to start").
92. **Explode view: no dots, numbers or heatmap under it** (the user, 2026-12-03; done 2026-12-03): they go while it is open
   and come back as they were set when it closes.
93. **Gallery: settings in sections; radio fades, links, history** (the user, 2026-12-03; done 2026-12-03): the settings
   menu in four sections (Pictures, Camera, On screen, Radio; two columns, a bottom sheet on a phone; rows that do not
   apply are hidden whole). Radio: stations cross-fade (Off to 8 s, 3 s at first), the station's own page is linked (http(s)
   only) from the chip and from "Now playing" under the caption (an option), and a history of the last 50 stations is kept
   in this browser (Clear).

- [x] 94. Gallery radio: the stations cross-fade during the camera's move (the next capture's station is looked up ahead and started silently 8 s before the move; at once for Until Next). Region placeholders ("-") are dropped from station names; the chip's pause button is aligned.
- [x] 95. Gallery radio history redesigned: grouped by day, country-code badge, station page link, region and time, Now playing mark, a play-again button (switches to One station), Clear asks first. Now playing under the caption hugs the right on wide screens.

- [x] 96. Gallery settings redesigned: one narrow column with tabs (Show, Camera, Screen, Radio; the last one remembered; a tab with nothing for the current view is hidden), fine camera movement under a "More" fold. Caption: tags and Now playing share the last line. Radio: optional station icon on the map (Station: on the map).

- [x] 97. Gallery radio: variety (a station stays at most 3 captures; drawn from all stations near, weighted by sqrt of listens; the last few played are avoided, a third of the number near, at most 12); the radio is off on each page load until chosen in the settings (no "click to start" chip); the station pin is hidden behind the globe; Now playing styled like the caption's info line.

- [x] 98. Now playing left the caption: in the normal view the chip in the bar shows the station; in Present (full screen) a line in the bottom right corner, apart from the caption (setting "Now playing: when presenting").

- [ ] 99. Radio beyond the gallery (opt-in, off on each visit, never starting by itself; works in the static copies; privacy page already covers it):
  - [ ] a. Site-wide mini player in the top bar that keeps playing across pages (the radio module is already outside the gallery; give the chip, pause and history a home in the bar). The base for b and c.
  - [ ] b. Capture page: "Listen here" plays a station near the capture (on click, so no autoplay blocking).
  - [ ] c. Explore: "Local to the map" retunes to where the map stops (after a pause, so panning does not hop), with the gallery's cross-fade and variety.
  - Not planned: a layer of all stations on the map (clutters the science map, and it is Radio Garden's product).

- [x] 100. Explore top bar: "What they show" select (Map and Gallery), a copy of the one under Tools, Pictures, in step both ways. Stars behind the globe on a layer of their own that turns with the bearing (gallery orbit), drifts as the globe turns and sinks as the view tilts.

- [x] 101. Captures without a picture of the chosen product: Tools, Pictures, "Without it": Greyed out (default; tiles in the side bar and the explode view grey with "No <product>"), Hidden (a filter: also off the map and the counts, with "N hidden ... Show them"), or As usual. The product counts stay those of all captures in the span, so another product can always be chosen.

- [x] 102. A product change shows at once in the explode view (redraw without moving the map) and the strip at the bottom; Greyed out also fades the outlines (and shading) of captures without the product to a quarter. About and footer: also written with NTNU's LLM API server on IDUN (disclaimer and Credits).

- [x] 103. Explode view with a product other than true colour: the blue bar (and the strip's head) says how many captures here have it ("11 with L2A RRS ACOLITE"); each stack has a "k of N" chip and takes its cover from a capture that has it.

- [x] 104. Static copies: a capture's Downloads part is there in view-only copies too, with its three pictures (map, full RGB, thumbnail) and its outline as GeoJSON and WKT, made in the browser from the outline the map draws (also the fallback in the full demo, whose reports list no footprint files). The data files stay out.
- [x] 105. Products made with other settings (the paper run's `.unmasked.nc` files, `label: "unmasked"`) showed as a second identical entry in the capture sidebar and opened the default's page. Now titled "L2A RRS (unmasked)", with their own pages and their own file; their Variables and Metadata pages say the analysis describes the default product.
- [x] 106. Explode view: the number of pictures before grouping scales with the map (8 to 60, about 30 on a desktop, 12 on a phone); "N with <product>" and the outlines follow the bin shown; an Others button hides or shows the other outlines while it is open. Its bar's toggles look as the top bar's, in both themes.
- [x] 107. Isolate (top bar, I): only the selected capture on the map (no other outlines, dots, pictures or explode view); off when deselected. Top bar: Isolate and Deselect after the view's tools.
- [x] 108. A dataset shown to admins only hides only itself (the list of datasets, its name on capture pages), like a private playlist; its captures, pictures, reports and files are there for everyone. Footer: "LLM Disclaimer".
- [x] 109. Stars behind the globe move wrongly in some gallery views (satellite view with its own camera every frame, orbit around a
  capture, turned or tilted views): make the star field follow the camera the same way in every view. Done (rewritten 2026-12-04): a real star sphere,
  directions fixed to the Earth, drawn on a canvas through the map camera (centre, bearing, pitch, field of view), so it turns, tilts and moves exactly
  as the view does, with no jump at the bearing flip. Flying forward, the stars ahead rise, as an orbital sunrise does. In satellite view the map's
  own W A S D / + - keys no longer pause the gallery or pan the map (satellite view uses them for its own view).
- [x] 110. Gallery, Satellite view (map, 3D globe): flies at a set height (zoom from it) over each capture along its own track, gliding on
  between them, or on an own circular orbit (height, inclination, ascending node, start). Off nadir ahead or to the side; speeds up to
  1000 times; ◀◀ ▶▶ slower and faster; the view turned and tilted by dragging (or A D W S, C back) while it flies. Own orbit: one capture
  at a time, only one scanned whole (along the track within 15°, at most 30° off nadir, nearer than half the way to the next orbit's
  track): its picture revealed behind the swath line (or faded in whole), the swath line sweeping, then faded out. Ground without
  captures: fly on, speed up, or a short fade to black to the next. HYPSO-1/-2 drawn in CSS 3D (HYPSO-2 with its panels) above the point
  below it, the imager end turned smoothly toward the swath with a fan to its ends. Orbit facts and a note that it is an animation for
  illustration only, not an accurate simulation. The local radio follows the captures and the ground.
  Later (2026-12-04): starts at 10 times the real speed; the scan line runs a little faster than the satellite, which swings from
  looking about 6° back at the start of a capture to about 6° ahead at its end; "Slow down before" from 10 km.
- [x] 111. Night side and the sun: two options in every map's Show menu (off by default): the night side, darker through twilight (the
  sun 0° to 12° below the horizon), at the time now; the sun in space behind the globe. Satellite view has its own two choices (shown by
  default) at the satellite's time. Own orbit: over local noon by default (sun-synchronous, the day side going south at noon, the clock
  starting now) or at a fixed node; scans only captures in daylight (the sun at least 5° up); between scans, in sunlight, the satellite
  turns its cells to the sun (straight down in the Earth's shadow). The info box gives the time (UTC and local) and the sun's height.
  City lights on the night side: NASA Black Marble (VIIRS 2016) from GIBS, shown once the sun is about 3° down.
- [ ] 112. Satellite view, more realistic: real orbits from TLEs (HYPSO-1 and HYPSO-2; CelesTrak now, Space-Track for the past, so
  stored with the portal's data rather than fetched live) propagated with SGP4 (satellite.js), so tracks, times and noon crossings are
  the satellites' own. Live part done 2026-12-06: "With HYPSO-2 now" flies the real orbit in real time (CelesTrak via
  `portal.build.tle`, propagated in `orbitOf`, SGP4's secular terms, not satellite.js). Open: past orbits (Space-Track).
- [x] 113. Satellite view, HYPSO's own pointing: a slew manoeuvre, as in HYPSO's concept of operations. It begins slightly before the
  start of the capture looking a little ahead (6°, SLEW in app.js), pitches back as it flies over, and ends slightly after its end looking
  a little back; the scan line goes over the capture slower than the satellite. The model's long axis points at the scan line as seen,
  the view fan out of its imager end with its corners on the line's ends. Left: HYPSO's real slew range (6° is a guess).
- [ ] 114. Satellite view, the swath and length of each capture from its own geometry (start and end times of the scan, the real
  footprint) rather than the long axis of its outline.
- [ ] 115. Satellite view, real attitude: if the captures' metadata has quaternions or the attitude log, the model shows the real
  pointing during each capture.
- [ ] 116. Satellite view, looks: the sun's glint on the ocean; the air only on the lit limb; the satellite darker in the Earth's shadow.
- [x] 117. Satellite view, "When they were taken" (History): the captures in time order, each at its real time (night, sun, lights of
  that moment), on an orbit fitted through it (its middle, time and direction; sun-synchronous at HYPSO's height), a short fade between
  them with the time jumped. Later, with TLEs (112): the real orbit, and flying on between captures of the same day.
  Done 2026-12-04 (fitted version; the TLE part stays with 112). Also: the view of the imager is a fan fixed to the satellite, out
  of the lens along its slit (wing to wing), as wide as the capture seen straight down; the swath line is where it meets the ground,
  and while imaging the satellite yaws so its slit lies along the capture's scan line. It turns in about 2 s of its own time.
- [ ] 119. **DEM, self-hosted**: the terrain and hillshade (View, Terrain, and the Terrain menu of the other maps; off by default; the "Copernicus GLO-30" choice of its Heights menu is there, greyed out, to be switched on with this; done 2026-12-06 with AWS Terrain Tiles,
  Terrarium) from our own tiles made from Copernicus GLO-30 (land) and a bathymetry (GEBCO), so no third party sees the visitors'
  addresses and the land is better. Terrarium PNG, 256 px, the same layout: only `DEM_TILES` and `DEM_CREDIT` in `site/app.js` (and `DEM` in `portal/common/security.py`, or none when same-origin)
  change, and the AWS line goes from the privacy page. Size: a few GB to zoom 8 or 9, much more for full detail; maybe full
  detail only over the places with captures.
- [x] 120. `python -m portal.build.tle` in `refresh.sh` (hypso_prod): it was running when the builder came (2026-12-06), so
  `reports/tle.json` is only made by hand until then; the site uses elements up to 30 days old.
  Done 2026-12-08 in the worker instead (refresh.sh runs only while the queue does): the part `tle` every 6 hours, in a thread
  of its own (CelesTrak may be slow; `portal.build.tle` itself keeps a file younger than 2 hours, and the old one when
  CelesTrak cannot be reached).
- [x] 121. **A mail when the portal is down**: the worker cannot report its own end, and the server cannot report its own. A
  small check from outside both (a cron line every 10 minutes: `/api/health` through Caddy, the worker's heartbeat in
  `~/HYPSO/portal/worker.json`) that mails the admins, once per outage and once when it is back, through the same mail settings
  (`HYPSO_MAIL_CONFIG`, `portal.common.mail`). Its own topic ("Portal down") under Account, Settings, for admins.
  Done 2026-12-08: `python -m portal.watchdog` (README, The watchdog), from the crontab every 10 minutes. Down = two failed
  checks in a row (a restart is not an outage); told once down, once back (with how long), by mail sent directly to the admins
  with the topic "The portal is down or back" on, and in every admin's Inbox (kind "Portal status"). When the accounts cannot be
  read, it tries again at the next check.

### Processing, queue and permissions (the user, 2026-12-07)

The user's list of 2026-12-07, in three phases. Decisions: jobs stay bundles (one job per dataset or request, not one per
capture); old requests are hidden or deleted; hypso2_random stays out of the queue for now (in `queue/cleared/`, about 640
of 1000 done); fewer checkboxes for permissions; one queue page whose actions depend on the permissions, with Management
keeping only a link.

- [x] 122. **Phase 1, done 2026-12-07** (b37bc26 and before):
  - One Processing queue page (`#/queue`). With the permission queue: the controls (pause, stop, resume, move, take out,
    running job included), who asked for each job and who queued it and when (`requests/N/started_by`), its captures and
    setup, a download of its files (credentials-looking lines left out), done and taken-out jobs with Clear, and the
    datasets' runs (moved from Management, Status). With request or processing permissions only: the order of the waiting
    jobs, one's own in full and taking one's own waiting request out, others' as "a request of another person".
  - Finished requests hidden (not deleted) from My requests per person and from Processing requests per approver, with
    Show hidden; "Remove" there is now "Delete" with a clearer warning.
  - Permissions as grouped chips (Data, Processing, Approving, Datasets and front page, Running the portal; admin first)
    with Save permissions and Undo; confirmation before adding admin or start_processing.
  - Processing setups page with its own permission setups; Saved in green; reload offer when the site changes; the stop
    and take-out of a running job (needed a worker restart).
  - Not known for requests queued before 2026-12-07 who queued them: the approver is shown instead.
- [x] 123. **Phase 1, rest** (done 2026-12-07):
  - Colours: news in green (the message box gets class info through `inform()`, a form's line through `okText()`:
    Saved, Deleted, Sent as request, queued or started), problems and warnings stay red ("Approved, but not started" too).
  - Inbox texts as whole sentences per status (`Accounts._said`): approved, declined, in the processing queue (who put it
    there), being processed, done, failed, not being processed (stays approved); queue news (paused, stopped, resumed by
    whom) start with what happened to the queue. Queued and running ones link to the Processing queue page.
  - Management, Rescan: a line under each rescan saying what it does (`DESCRIPTIONS` in `portal/web/admin.py`); there was
    no dropdown, this list is what was meant.
  - Capture processing: the buttons at the top right all the same height and size.
  - The green bar in My requests is the progress of the request's captures: now headed "Progress" with a key (done,
    being processed, a step failed, waiting).
- [x] 124. **Phase 2, permissions for processing** (done 2026-12-07):
  - request (needs approval), process (without approval, queued), process_now (also at once beside the queue, and Urgent;
    urgent is gone), choose_setup (otherwise the default setup), plus setups, reprocess, approve_processing as before.
  - Default setup in Management, Overview (`admin/default_setup`, option default_setup; standard at first). Without
    choose_setup the Setup menu shows it fixed and the server puts it into the request (`with_setup`); a request changed by
    someone else keeps its setup.
  - Without request or process: no Capture processing links or home cards; without process_now no "Process now" or "Run now"
    (approvers with start_processing still have it); without reprocess Capture processing lists only captures not processed here.
  - Live accounts moved once (option perm_split), as the user chose ("keep behaviour"): process gives process, process_now and
    choose_setup; urgent becomes process_now; request also gives choose_setup. Backup of the accounts before it.
- [x] 125. **Phase 3, following and linking the runs** (done 2026-12-07):
  - [x] Logs of processing (2026-12-07): "Log of the processing" in each processing request (My requests, Processing
    requests) and in request jobs on the queue page, read when opened, "Read again" while it runs. `GET
    /api/requests/N/log`: its person, or who has queue or start_processing; the end of `requests/N/run.log` (64 KB), lines
    that look like credentials left out, the home folder as ~.
  - [x] Pause after the current capture (2026-12-07): hypso-workflow 8b5e6eb (HYPSO_STOP_FILE checked before each capture in
    fetch, process and discover update; exit 4), hypso-prod ed715a0 (`queue.sh pause-after`; the job stays in the queue, a
    request is "waiting" again, matchups and tables are left for the next run), the portal's "Pause after the capture".
  - [x] The queue page laid out like Capture processing (the user, 2026-12-07): a bar (title, tabs In the queue, Done, Taken
    out, All jobs, Dataset runs; Columns, CSV), on the left the queue's state and buttons, its log, Find, and tidying up; one
    full-height sheet in the middle; on the right the chosen job or run with its buttons (below each other on phones).
  - [x] Old jobs (2026-12-07): ticks in Done and Taken out with "Remove the ticked", "Those that ended more than 7/30/90/365
    days ago" (`forget` with `older_days`, also jobs older than listed), "Clear all of"; the totals are shown and the newest
    500 of each listed (was 15). Files move to queue/forgotten/, nothing is deleted. A job name with an impossible time no
    longer breaks the whole queue view.
  - [x] A job's or a request's captures as a list that scales (hundreds): counts per state in the heading, one line each in
    a box that scrolls, a find box from 10 on. Request details: a facts table (methods, setup, priority, afterwards, reason,
    state) beside progress, captures and log; the doubled raw capture list is gone. Analysis pages on by default.
  - [x] Analysis pages on request (2026-12-07): "Also make the analysis pages of these captures afterwards" in Capture
    processing and the basket (data pages). When the request has ended, the worker runs `portal.reports --capture` for
    the captures it processed, one request at a time, only when no pages are being made and 26 GB are free; marked in
    `requests/N/pages` (log `pages.log`), and the person is told.
  - [x] Requests linked to their captures (2026-12-07): "Its captures" in a request is a table (capture, processing state,
    a link to the capture once it is in the catalog). The way back (2026-12-07): under a capture's name "Processing requests
    with this capture: request N (state, yours / whose)", from `GET /api/requests/of/<capture>` (one's own; all for admins,
    queue, start_processing, approve_processing); the link opens that request in My requests or Processing requests.
- [x] 126. **Docs** (done 2026-12-07): the hypso-architecture pages and SVGs for the queue page, setups, the permissions and pause after capture; a new sequence diagram of a processing request (06-portal, first picture).
- [x] 127. **NTNU view-only copy:** after the viewer build, swap `hypso-viewer.new` in and give the user the rsync commands
  (check the quota: the last build was 6.5 GB).
  - Found 2026-12-07: `~/demo_build/hypso-viewer` is the complete 2026-12-06 build (1011 captures, 805 analysis pages,
    6.5 GB); inside it, `hypso-viewer/hypso-viewer` (5.9 GB) is the morning's rebuild, unusable. `mv hypso-viewer.new
    hypso-viewer` ran while `hypso-viewer` still existed, so the folder went inside it instead of replacing it, and the
    build still writing to `.new` crashed (FileNotFoundError in `portal/build/webp.py`). No catalog in it.
  - Running since 2026-12-07 afternoon: a fresh build, log `~/demo_build/viewer-20261207b-build.log`:
    `nice -n 10 python3 -m portal.demo ~/demo_build/hypso-viewer.new --view-only --name hypso-viewer --analysis 999
    --accounts ~/HYPSO/portal/accounts.sqlite --moved-from hypso-portal-view` (the ac env's python3).
  - Over the folk.ntnu.no quota at 6.5 GB (the user, 2026-12-07; the quota itself not known). The user chose: analysis
    figures as lossy WebP (quality 80, about half; the portal keeps lossless) and only the north-up product pictures (the
    swath as recorded is 1.3 of the 2.1 GB of swaths). New `portal.demo --lossy Q --map-only`, and `--slim` to apply them to a
    finished copy: run `--slim --lossy 80 --map-only` on `hypso-viewer.new` before the swap; expected about 3.3 GB. Not
    chosen, if still too big: datasets only (without library-only captures, about 2 GB less), fewer analysis pages.
  - Stopped here 2026-12-07 evening. Left running: the build, and after it (a background shell waiting for the build's
    process) `portal.demo ~/demo_build/hypso-viewer.new --slim --lossy 80 --map-only`, only if the build log has no
    traceback. To resume: (1) check the end of `~/demo_build/viewer-20261207b-build.log` (the build's summary line) and
    that `hypso-viewer.new/reports/lossy.json` exists and `index.html` has `name="hypso-swaths"`, else run the slim
    command by hand; (2) copy the current `site/app.js`, `site/style.css`, `site/theme.js` into `hypso-viewer.new` (the
    build copied the site before `mapOnly` was added; keep its `index.html`); (3) `du -sh`, then the swap and the upload below.
  - Later on 2026-12-07: the build ended without a traceback (1221 captures, 999 analysis, 45138 figures, 8258 MB before
    slimming). Two waiting shells both started the slim; the second was stopped after a few seconds (figures are replaced
    atomically, so at worst a few were re-encoded twice). The slim was still running at the end of the day. Also check for
    stray `.*.webp.part` files under `hypso-viewer.new/reports` (delete them) and that no slim process is left; a slim that
    crashed (a swath deleted under it) is simply run again (it skips what `reports/lossy.json` lists). Step (2) is needed
    again: the site files were copied while `app.js` was half edited.
  - When it has ended without a traceback: swap in two steps, never `mv .new` onto an existing folder:
    `mv hypso-viewer hypso-viewer.old && mv hypso-viewer.new hypso-viewer`; delete `hypso-viewer.old` (about 13 GB) only
    after asking the user.
  - Upload (the user runs it, with their NTNU login; `--delete-before` frees the old files first, for the quota):
    `rsync -a --delete-before --info=progress2 ~/demo_build/hypso-viewer/ <user>@<NTNU login server>:/web/folk/<user>/hypso-viewer/`,
    and, if the old name was ever uploaded, `rsync -a --delete-before ~/demo_build/hypso-portal-view-redirect/
    <user>@<NTNU login server>:/web/folk/<user>/hypso-portal-view/` (replaces the old copy with a page that sends visitors on).
  - Done 2026-12-08: the slim had ended (reports/lossy.json, map-only mark) and the swap was made; no `.old` left. The copy is
    4.2 GB (reports 3.0, swaths 0.96, files 0.2), not the 3.3 GB estimated; the data are of 2026-12-07 (1221 captures, 999
    analysis pages). New `portal.demo OUT --site`: renews only the website's files in a finished copy (view-only and
    map-only kept), run on it to bring the interface to today's (the ES modules). Checked in a browser through a static
    server at /hypso-viewer/ (1366 px and phone): no errors, no missing files. Upload: the user, with the rsync above.

- [x] 128. **Refactor `site/app.js`** (the user, 2026-12-07): one file of about 5,500 lines. Split it into ES modules
  loaded by the browser as they are (no build step, the site is served as files): the base (state, `api`, `esc`, tables,
  `requestTable`, messages), maps, Explore and the gallery and satellite view, capture pages, basket and requests, Capture
  processing and setups, the queue page, Management, accounts. Move texts that are settings (the contact address, the lab's
  name) into a small JSON the server sends, so the code holds no personal data (a privacy hook blocks reading app.js in
  shell commands because of the address). Keep the view-only and demo builds working (they copy `site/`), and check every
  page in a browser after each step; do it in steps, one area at a time, each its own commit.
  - Done 2026-12-08 (re-architecture step 6, branch `arch-6-modules`): `app.js` (start, routing, keys, side bars, menus,
    theme) and 13 modules in `site/js/` (core, basket, maps, pictures, explore, capture, session, tables, processing,
    slides, requests, account, pages), split by a script along the file's sections with the imports worked out from a
    scope analysis (acorn, eslint-scope), not by hand; the code itself unchanged. `core` imports nothing so it runs first;
    the eleven variables several parts change became properties of `state`. The settings texts are in `js/settings.js`
    (a module, not JSON from the server: no extra request, and the view-only copy keeps them). Checked: every page loads
    without a script error (38 pages, signed in and out), screenshots the same as before, the view-only copy works; tests
    that imports match exports and that no name is declared twice. Also fixed: inline event handlers on the setup form and
    the sign-in page, which the content security policy blocked. Caddy serves `js/*` (regenerate the Caddyfile).
  - Next, by hand where it helps: smaller modules for the biggest (explore 1,000 lines, slides, maps, requests).

- [ ] 129. **RGB camera: co-registration in production and viewing on the map** (the user, 2026-12-07). HYPSO-2 captures
  can have an image from the RGB camera (about 30 m, 108 x 78 km, in `<capture id>-rgb/` and
  `processing-temp/rgb-camera-image*`). hypso-package already has the pieces (REFACTOR_PROGRESS 4e, x72/x84/x85):
  `hypso.rgb.product.camera_product`, `hypso.rgb.registration.register_camera` (SIFT + RANSAC homography to the HSI,
  quality check: 30 inliers, 25% coverage, RMS 500 m), `hypso.rgb.maps.regrid_camera`; never run on reading, never run
  in production.
  - hypso-workflow: a step for HYPSO-2 captures with a camera image: register, write `HYPSO2_RGB.<time>.<target>.L1A.nc`
    into the capture's library folder, record a failed registration with its reason (no file is still an answer).
  - Low-texture scenes (open water, Galata 2025-01-02, Venice 2026-01-10) fail feature matching: the fallback is the
    planned geometric camera model on the ADCS pose (REFACTOR_PROGRESS 4h; boresight and exposure time to calibrate,
    leave-one-out 1-4 km today), marked as such and less exact.
  - Portal: the registered camera image as a picture layer on the capture's map and in Explore beside the HSI RGB
    (switch and opacity), a thumbnail on the capture page, the file in the capture's downloads; "no camera image" or
    "registration failed" said plainly. Pictures made by `portal.reports` like the other quicklooks.
  - Later: the camera image for cloud and glint checks of matchups; fusion (4g) only after a tighter registration.
- [x] 130. **Why a capture failed, told to its person** (the user, 2026-12-07). Today a request's capture only shows "a step
  failed"; the reason is somewhere in run.log (the person can read and copy it since 2026-12-07) or in the capture's
  capture.log. Wanted: for each failed capture, the step and a short reason in plain words (no space on the disk, no
  ancillary data for the date, L1A unreadable, an AC method crashed, HYPSO-1 has no AC yet ...), as:
  - a reason column in the request's progress (runs.progress reads the step and the last error line of the capture's log);
  - a short table of known failures with a plain text and whether trying again can help (then "Again for the not
    processed" is offered, see below), the raw line kept under it for admins;
  - the person told: the ended mail and the Inbox line of a failed or partial request list the failed captures with their
    reasons; the admins get the same, with the log's path.
  - Done on 2026-12-07 beside it: "Copy" on the log of the processing; "Again for the N not processed" in My requests
    (tick the failed or not done captures of a failed or partial request, even out of a bundle; sent as a new request
    with the same methods and setup: queued at once for who may process, else for an approver).
  - Done 2026-12-08: `portal/common/failures.py` explains each failed step of a capture's state.json (rules from the
    library's 268 failures: HYPSO-1 without AC, OC-SMART sun too low, no position without indirect georeferencing, no L1A
    on the server, ACOLITE no clear water, POLYMER no weather data yet, busy machine, disk, memory; else the tool and the
    first line), with whether trying again helps. Requests carry `failures` (raw error only for who answers them); the
    request's Captures and "Again" list say why under each failed capture, and those where trying again will not help are
    not ticked; the ended note (Inbox, admins) adds "Why: <step>: <short reason> (n)", the ended mail one line per failed
    capture. Administration, Log, Processing: columns "Why it failed" and "Again helps"; the Overview's failures show why.
    Also fixed: the processing log read only library/*/captures (per profile), not the one library.
  - Done 2026-12-10/11: Processing queue, tab Failed captures (`/api/queue/failed`, POST `queue/again`): every capture with
    a failed step now, its Retry verdict (Recommended, Unclear, Not recommended; steps that failed only because an earlier
    one did are left out) and its last request; ticked ones are processed again as new requests, also while that request
    runs. New rules: OC-SMART's weather data download failed (Recommended); no position Recommended only at most 30 days
    after the capture, Unclear after; L1A in the old format (rad_matrix, spec_coeffs; old HYPSO-1 files) Not recommended;
    L1A lacking part of its metadata Unclear; the satellite read from the input L1A when the folder has no products yet.
    Columns are now Reason and Retry (log sheet, Failed captures), Time (UTC) and Reason (Overview). Also fixed: the log's
    profile was the year folder since the YYYY/YYYY_MM layout, and the queue's Done and Taken out tabs threw (QueueTicked).
    Then: the tab asks the capture server whether it now has the missing L1A or indirect georeferencing (Retry Recommended
    only then); a retry fetches again and reruns every failed step (hypso-workflow fetch always asks the server).
- [x] 131. **Basket and My requests laid out like the queue page** (2026-12-07): tabs Basket / My requests in the bar;
  the basket's summary, Find, Keep these captures and Saved orders on the left, its captures in the middle (target, time,
  place, files), downloading and processing on the right; the requests with Find on the left and the clicked one on the
  right (requestTable got a side option for this). Register no longer asks which permissions (view and download are
  asked for; the admin decides when approving). The worker indexes the catalog within a minute of a request's capture
  being processed (refresh.sh's 5-minute index stops when the queue was idle, and its last report run holds its lock).
- [x] 132. **Permissions in Administration, Accounts: reorganize** (the user, 2026-12-07: the current organization is
  unacceptable). Today a person's permissions are a truncated comma list in the Permissions column ("view, download,
  order, reques..."), changed only inside the expanded row of the sheet (grouped chips, Save); an invite chooses them in
  a separate "Permissions ▸" popover; an account request shows "Has now" and "Asks for" as two more comma lists, answered
  elsewhere. Seventeen permissions, three places, three looks. To do, with the user before building:
  - the Accounts tab in the queue page's layout: the people on the left or in the middle, the chosen person on the right
    with their details and their permissions as one clear grouped panel (what each group is for, what each permission
    allows, which ones need another: process_now needs process, start_processing needs approving), Save and Undo;
  - an overview matrix: people as rows, permissions as columns grouped (Data, Processing, Approving, Datasets, Running
    the portal), ticks, changes saved together, filter by "who may X";
  - the same panel for an invite and for answering an account request (what is asked for pre-ticked and marked), so
    permissions are chosen one way everywhere;
  - presets: done 2026-12-07 (the user: "yes, add presets"): Data user, Requester, Processor (queue processing without
    approval, within the allocation), Approver, Operator, as buttons above the chips in an account's permissions and in
    Invite; each sets the data, processing, approving and running groups, the datasets group stays; the matching one is
    marked. The chips now say "order downloads", "request (approved by a person)", "queue processing without approval".
  - done 2026-12-08 (the user: "yes, please do 132", and "account permissions need to work on mobile"): `site/js/people.js`.
    The Accounts tab is a queue-style page with four tabs: People (the sheet; the chosen person on the right with details,
    one grouped permissions panel with Save and Undo, order limits, expiry, reset link, disable, remove), Permissions (the
    matrix: people x permissions in groups, changed cells marked, Save changes and Undo, a name opens the person), Requests
    (the account requests; the same panel without what the person has, the asked ones ticked and marked "asked", Approve
    or Deny) and Settings (expiry, passwords, orders and scripts). The left side has Find, "Who may" (filters People and
    the matrix by a permission), Invite (the same panel) and whether people may ask. Each group says what it is for, each
    permission what it allows; a permission whose prerequisite is not ticked says so (process_now needs process or queue,
    start_processing needs approve, ...). Adding admin or a whole group asks first. On phones the left and right sides are
    drawers ("Find and invite", "Details"), a row opens the details.
- [x] 133. **Indirect georeferencing on the capture servers, as a filter** (the user, 2026-12-07). When the captures of
  the HYPSO servers are indexed (`portal.server_captures` lists the folders, `portal.server_places` keeps each capture's
  meta file), also find out whether a capture has indirect georeferencing there, and offer it as a filter in Capture
  processing (and a column; Explore later).
  - The meta file's `georeferencing` field does not tell: in `reports/server_places.json` (2026-12-07) it is "direct" for
    all 5700 captures that have it (HYPSO-2 3034, HYPSO-1 2666) and missing for 488. The indirect result lives in the
    capture's `processing-temp/` on the server (the same files hypso-workflow fetches with the L1A; without them stage 2
    falls back to direct georeferencing, which is km off: see the memory note on processing-temp).
  - Find which file(s) mark it (GCP/indirect georef output in `processing-temp/`), and check them with a folder listing
    only (no downloads), at the polite rate of the existing rescans (`fetch_rate_1/2`); record `ig: true/false` beside the
    other facts, rechecked for recent captures since it can appear later.
  - Capture processing: a "Georeferencing" filter (any, indirect available, direct only) and the column showing it; the
    portal's own processed captures already carry `georeferencing` in the catalog (which one was used).
  - Done 2026-12-08: `processing-temp/latitudes_indirectgeoref.dat` marks it. `portal.server_places` lists each capture's
    folder and its `processing-temp/` (kept as `server_previews/<sat>/<name>.files`; each request in its turn at
    `fetch_rate_1/2`), lists again once a day a capture without it until 30 days old, and keeps more of the meta file
    (cloud %, star tracker blinded %, pointing off Earth, flags, actual centre). Facts: `ig`, `slc` (labels), `gcp`,
    `rgbc` (RGB camera picture), `l1a`, `bip`, `cl`, `stb`, `poe`, `flags`, `dc` (km of the centre from the target).
    Capture processing: filters Georeferencing (indirect available, direct only so far, not known yet) and Cloud at most;
    columns Georeferencing (on at first; "direct here, indirect on server" when worth processing again), Files on the
    server, Centre from target, Star tracker blinded, Pointed off Earth, Flags. Explore, Products: Georeferencing
    indirect, direct, or "direct here, indirect on the server" (loads server_places.json when chosen). The fetch jobs
    may run 24 h. The first full pass (every meta asked again for the new keys, ~3 requests a capture) takes ~7 h a
    satellite at 30 a minute.
- [x] 134. **Partly processed captures in the library and Explore; a product level filter** (the user, 2026-12-07).
  - When a capture's processing fails part way, what was made (L1A fetched, L1C, L1D / after the L1 levels merge L1B,
    L1C) should still count: the capture in the library and in Explore with the levels it has, not shown as "not
    processed". Today (hypso-workflow): `processed` in the catalog means a footprint, which comes from capture.json, which
    `record.make_record` makes from the capture's main L1C only (`process._record`, run after the methods, also when a
    method failed). So a capture whose L1C failed, or with only L1A, has no record: it is listed (the library is indexed
    whole) but as not processed, with no footprint, so not on the map. To do: a record from the best level there is
    (L1C, else L1B / L1A with the direct-georeferencing footprint from the ADCS, marked as such); `processed` replaced
    or joined by the highest level reached (`level: L1A | L1B | L1C | L2A | L2B`); check that a failed request's
    captures keep what they made (not cleaned away), and that the portal's "processed" logic (basket download or
    process, Capture processing's "Only captures not processed", the request progress) uses the level.
  - A product level filter in Explore (Filters panel), Capture processing, Browse and a dataset's page: "has at least"
    L1A / L1B / L1C / L2A / L2B, and per AC method for L2 (dps, machi, ocsmart, ...); the levels as a column in the
    tables. Follows the L1 levels merge names (L1_LEVELS_PLAN.md).
  - Step 1 done 2026-12-08 (hypso-workflow 9b58e8d): capture.json from the main L1C, else a georeferenced L1B, else the
    L1A (the ground segment's indirect coordinates when processing-temp was fetched, direct georeferencing otherwise;
    the angles at 12 frames, within 0.02 degrees of the L1C's on two captures, the same footprints), with
    `hypso:level` and `hypso:geometry_from`. Fetching makes the record when there is none, processing makes it also
    when the L1C failed. Catalog schema 3: `captures.level` and `geometry_from` (also in captures.json). A failed
    request's captures keep their products (only an AC step's work/ is removed, and only after success).
    `hypso-workflow-catalog index --missing-records` makes the missing records (368 library captures with an L1A
    and no record, about 20 s each).
  - Step 2 done 2026-12-08: the catalog's `processed` is now `level` L1C or more (hypso-workflow f0a1144), the same
    meaning as before, so the basket, "Only captures not processed", the request progress and the counts keep working
    and a capture that stopped at L1A or L1B can be requested again; an L1A-only capture now has its outline on the map.
    A capture's About shows the centre, georeferencing ("from the L1A") and angles whenever there is a record, and a
    Processing line with the level; Capture processing's "Here" column says "L1A here" / "L1B here".
  - Step 3 done 2026-12-08: Explore (and the dataset pages, which are Explore) Filters, Products: "Level at least"
    (L1A raw ... L2B water products, from the capture's level; before: has a file of exactly that level), the Search word
    `level: L1C` the same; per AC method with the Atmospheric correction filter beside it. A Level column in the tables
    (on at first). Capture processing: a "Here" filter (any, nothing here, a level or more). Not in Files (a folder tree)
    nor in the front page's tables (processed captures only).
- [x] 135. **Capture processing: the preview picture and the map at fixed heights** (the user, 2026-12-07). Pointing at
  rows changes the picture's size (a wide swath, a tall one, "No picture on the server", loading) and the map card below
  moves with it. The picture box gets a fixed height (the picture fitted inside, `object-fit: contain`, the note under it
  in a line of its own) and the map card the rest, at 1920, 1366 and on phones (there a fixed height for each).
  Done 2026-12-08: the picture box `clamp(140px, 26vh, 320px)` high (200 px on phones), the picture fitted inside; the name
  in two lines (cut with … and whole in its tooltip), the note on a line of its own; the map card never smaller than its
  contents (the side scrolls instead of the map covering its caption), the map 300 px on phones. Measured over 12 rows of
  each kind at 1920, 1366 and 400 px: the same heights. Also: the marker of the capture before is removed when a capture's
  place is not known.
- [x] 136. **Inbox (messages) as a sheet** (the user, 2026-12-07: "more like a spreadsheet"). The messages in a table like
  the other lists: columns date, kind (request, account, new captures at a place, processing ended, ...), subject, from,
  read; sorting by a click on a column, Find, a filter per kind and read/unread, ticks with Mark read and Delete for the
  ticked, and the message opened on the right (the queue page's layout) instead of in the list.
  Done 2026-12-08: the request lists' sheet (`requestTable`, now with a column of ticks and per-row classes): Find, Kind and
  Read on the left with Mark read and Delete for the ticked, the message on the right (Open, Mark unread, Delete; opening
  marks it read). Messages store their kind and who they are from (`messages.kind`, `sender`); older ones get their kind
  from their link and are from "the portal".
- [x] 137. **hypso-workflow fetches captures from the wrong folder when the folder is not the name's target**
  (found 2026-12-07). On the servers 175 captures sit in a target folder that is not their name's target (HYPSO-2:
  airglow_minusZ/plusZ_... in `airglow/` (133), and one each in andaman, congo, hooghly, tanzania; HYPSO-1:
  bodyglow_... in `bodyglow/` (32), 6 in `aurora/`). `hypso_workflow.captures.capture_url` builds
  `<server>/<name's target>/<name>/`, so a request or dataset with one of them fails at the fetch (no L1A). The portal
  now records the real folder (`dirs` in reports/server_captures.json, from the listing) and uses it for links and
  previews; hypso-workflow should do the same: use the URL `crawl` found, or look the folder up when it is not where the
  name says (`locate` with a listing of the server). Change it in a worktree and deploy when no queue job runs (the
  queue imports hypso-workflow).
  Done 2026-12-08 (hypso-workflow df653bd): `locate` keeps a URL only when its L1A is there, else tries the folders
  `folders` lists (the target, then cut at each underscore, longest first) on the satellite's server; checked on the servers
  with airglow_plusZ and congo_basin_west captures. Some HYPSO-1 bodyglow captures have no L1A at all (only the `.bip`):
  those still fail at the fetch, as they must.
- [x] 138. **Checksums of the library verified by themselves, a part each night** (the user, 2026-12-08: manual for now,
  an automatic one later). The job Verify checksums (`portal.build.library_checksums`) reads every recorded product and
  compares its sha256 (about 1.1 TB, hours at about 84 MB/s on the shared disk); it already keeps when each file was last
  verified and takes `--most-gb` (those verified longest ago first). To do: the worker runs it with `--most-gb` every
  night (an admin setting, e.g. 80 GB: the whole library in about two weeks), not while the queue is processing; a mismatch
  tells the admins (inbox and mail), not only the Library section of Administration, System.
  Done 2026-12-08: the job `checksums_night` (`--most-gb`), started by the worker from the hour set (`checksum_hour`, 2)
  until 07:00 local time, at most once in 20 hours, not while the queue processes nor beside a full run; `checksum_gb` (80,
  0: off) on Administration, Rescan. After any run, damaged, missing or unreadable products are told once to the admins
  (Inbox kind "Library check", mail topic "Damaged files in the library").

## Public repository

- Branch `l1c-levels` pushed 2026-12-01; `main` unchanged.
- Internal server addresses in `portal/server_captures.py` are public since then: keep, or move to a configuration file.
- Personal paths in `AGENTS.md`.

## Open from earlier work

10. Accounts: rights per dataset, login through Feide; https before other machines can connect.
11. Site place names (`place` in hypso-calval's `configs/sites.yaml`) are to be checked.
12. `section7platform_2025-03-04T09-02-13Z` and `section7platform_2025-02-02T09-06-35Z` had no Nominatim name: find out why.
13. Old standalone report: `src/analysis/tiles.py` has the flag bits in the code; they must be read from the file, as in
   `src/analysis/masks.py`.

## Done 2026-12-01

Capture pages (report merged into "Open this capture"), one page per product, light and dark, phones, accounts, roles, inbox, requests
(target and processing) with approval, editing, run now and queue, orders, gallery, map gallery, list, CSV export, datasets of
users, admin pages, deleting one's own account (not admins), home page map of the newest captures.

Evening: explorer with map, table and slideshow in one page, side bars that resize, full screen, many captures in one place, explode view
with lock, timeline (date and captures under the mouse, click chooses), Show menu (grid, names, colours, shading, dots), large
pictures on pointing, tables on the home and dataset pages, roles viewer and downloader, limits of orders.

Known gaps: order limits of visitors without an account are only in their browser; the limits do not stop downloads file by file;
with downloads by script switched off, the links of single files still work with any program where visitors may download.
- [x] 118. Satellite view as a view of its own (Map, Table, Gallery, Satellite; #/satellite, mode=sat for datasets) on the gallery's
  stage: its own settings (the Camera tab becomes Satellite, the gallery-only rows hidden), its own player (− ◀◀ ❚❚ ▶▶ +), starting on
  "When they were taken". The gallery lost its Satellite look (a saved one falls back to North up). The radio moved from the gallery's
  settings to a Radio tab of the left side bar, shown only in the gallery and the satellite view.
- [ ] 139. **Satellite view reconstructed from historical TLEs and the ADCS** (the user, 2026-12-08). "When they were taken"
  today flies each capture on an orbit fitted through it (sun-synchronous at HYPSO's height) with a guessed slew (113). To do:
  the real orbit at each capture's time from historical TLEs (Space-Track's archive; CelesTrak keeps only the current ones;
  stored with the portal's data, not fetched live), and the real pointing during the capture from the capture's own ADCS
  telemetry (`metadata/adcs` in the L1A: position and quaternions; hypso-package's `interpolate_at_frame_nc` gives the pose
  per frame). Made by a `portal.build` step into a small file per capture (times, positions, attitude, subsampled), not by
  loading L1As in the browser. Takes in the open parts of 112 (past orbits), 114 (the swath and length from the capture's own
  geometry) and 115 (real attitude). Seen 2026-12-08: ADCS sampling varies (0.25 s during some captures, 30 s in others),
  and some captures' telemetry points off the Earth (no direct georeferencing): fall back to the fitted orbit and slew.
- [ ] 140. **Containers and a setup script** (the user, 2026-12-08). Production in containers and a new machine set up by one
  script, so the portal and the processing can move to an IT server or VM (flatsat is a lab machine: hypso_prod PLAN.md item
  15, on hold). The plan is hypso_prod PLAN.md item 13 (Podman, rootless; a `hypso-processing` image with the package,
  hypso-workflow, hypso-calval, the analysis and the AC tools' conda environments; one container per job, a memory limit
  instead of `min_free_gb`) and the portal's split kept ready for it (re-architecture, item 14). `setup.sh` /
  `prod_setup.py` already install and check a tree (clone at the pins, .venv, AC/ac_tools.yaml, data folders, lock). To do:
  Containerfiles for processing and for the portal (server, worker; Caddy beside them), and the setup script extended to a
  whole machine: the images, the data root, the portal's settings (mail, Caddyfile), and the services that are started by
  hand today (portal.serve, portal.worker, Caddy, queue.sh, refresh.sh, the cron lines) as systemd user units, with a check
  that reports what runs.
- [x] 141. **OC-SMART skipped, not crashed, when the sun is too low everywhere** (the user, 2026-12-09, request 17).
  bayofkotor_2026-09-07T22-14-36Z has solar zenith 70.06 to 75.5° over the whole scene; OC-SMART drops every pixel at
  solz >= 70 (its `solz_limit`) and then fails `assert(l1_data.cos_solar_zenith.size != 0)` in
  `gas_corrections.ozone_transmittance`, which hypso-workflow reports as "ocsmart subprocess failed (exit 1): no structured
  error reported". The georeference step already warns about it. To do: before running OC-SMART, check whether any unmasked
  pixel is below the limit and, if none is, skip it like "no unmasked pixels" (a warning with the reason, not a failure).
  Change in hypso-package or hypso-workflow in a worktree, deploy when no queue job runs. Ties in with 130 (failure reasons).
- [x] 142. **Solar zenith limit for machi and dps** (the user, 2026-12-09). On the same capture machi and dps each reported
  58217 "valid" pixels, all at solz 70 to 75°. Decide on a limit (the same 70° as OC-SMART, or a setting in the profile or
  ac_tools.yaml) and mask pixels above it, so low-sun output is not given as valid.
  **141 and 142 done 2026-12-11 (hypso-workflow):** `processing.solz_limit` (default 70°, OC-SMART's): MACHI and DPS leave
  out pixels at or above it (in-memory `low_sun` flag, kept in the L2A). A method with no pixel inside its limits
  (OC-SMART: solz_limit and senz_limit of ac_tools.yaml) is skipped with "the sun is too low: ...", not failed. Checked on
  bayofkotor_2026-09-07T22-14-36Z: all three skipped at 70°; at 74° MACHI and DPS keep exactly the 17260 water pixels
  below it. Older MACHI/DPS results (no limit) stay as they are; reprocess with --force if wanted.
- [ ] 143. **Captures whose position is not their name's target** (the user, 2026-12-09). bayofkotor_2026-09-07T22-14-36Z
  is not in the Bay of Kotor: its meta.json has an empty target_latitude/target_longitude and a position of 76.4°N,
  125.5°W (Canadian Arctic; the L1C gives 74.5 to 79.9°N), downlinked 24 days after acquisition (pc_dbufffileid4).
  Probably an unrelated buffer dump given the bayofkotor name. To do: (a) a check (hypso-workflow at ingest, or a
  portal.build report) that flags captures with an empty target or a meta position far from the target's coordinates,
  shown to admins; (b) for this capture, remove it from the library or rename it, and drop it from the Bay of Kotor set
  (its machi/dps products are now in the library under the bayofkotor name). Also seen in request 17:
  bayofkotor_2026-09-07T09-36-05Z has 546 of 598 lines corrupted, so all its L2 were skipped (correct behaviour).
  (a) done 2026-12-12: `portal.build.positions` (a rescan, and after each capture) compares each capture's centre with
  its target's position in its metadata and with the middle of the target's other captures; those over 300 km from
  both (or the one there is) are in Administration, Status, "Captures away from their target" (28 of 1670 then, nearly
  all direct georeferencing, e.g. gobabeb_2025-04-04T10-19-55Z at 68.5°N); 15 without any reference counted apart.
  (b) open: what to do with bayofkotor_2026-09-07T22-14-36Z (and the others) is the user's decision.
  Recommended (2026-12-13, not yet agreed): no removal or rename yet. Sort the 28 first: a wrong position (reprocess
  with the other georeferencing) or a wrong target (keep the name, flag it on the capture page, keep it out of
  target-based datasets and matchups).
- [x] 144. **Pins can be seen through the globe** (the user, 2026-12-09). On the globe projection, pins (and other markers
  drawn as HTML elements, not as map layers) on the far side of the Earth still show through it. To do: hide those
  behind the globe, either by drawing them as a symbol/circle layer (MapLibre then hides the far side by itself) or, for
  HTML markers, by hiding each when its point is on the far side (as explore.js already tests with `map.getProjection`
  for its box selection), updated on move. The HTML markers: the own pins and their region handles (maps.js, around
  `new maplibregl.Marker` near line 717), the markers of Capture processing (processing.js: the preview and the near
  point) and the radio pin of the satellite view (slides.js).
  Done 2026-12-09: MapLibre (5.24) already marks a marker behind the globe `maplibregl-marker-covered` and gives it the
  opacity `opacityWhenCovered`, 0.2 by default; style.css hides covered markers (and their clicks) for all of them.
- [x] 145. **Product pictures and BGC plots for every AC method, from a setting, not hard-coded** (the user, 2026-12-09:
  "why are there no BGC plots from POLYMER, ACOLITE if available?"; "generalize, maybe a config file for the portal or
  an admin page"). Found 2026-12-09: the products are there (profile full, e.g. draugen_2026-04-15T11-00-41Z:
  L2B.BGC.polymer (`chla`, `SPM`), L2B.BGC.acolite (`chl_re_mishra`, `chl_re_moses3b`, `chl_re_moses3b740`, `ndci`,
  `SPM_Nechad2010_664`), L2B.BGC.ocsmart (`chlor_a_oci`, `chlor_a_yoc`, `tsm_yoc`)), but `portal/build/renders.py`
  lists its pictures by hand (`RENDERS`: chl/tsm/IOP/Rrs/AOD/flags all from OC-SMART; of the others only `chl_polymer`),
  and the analysis page (`src/hypso2_analyze.py`, `analysis.bgc.analyze_bgc`) to check: whether it reads OC-SMART's
  variable names only. Also: no profile asks for the package's own L2B algorithms (`derive`, e.g. `BGC:oci`, `BGC:ndci`,
  `BGC:nechad2010`, `IOP:qaa`; they take any Rrs L2A), so MACHI and DPS (rhos) and POLYMER/ACOLITE have no OCI chl to
  compare with OC-SMART's. To plan:
  (a) pictures made from rules, not a list: per variable kind (chl, SPM/TSM, Rrs at a wavelength, IOP, AOD, flags) its
  title, unit, log scale, range and colour map, matched to whatever L2A/L2B files a capture has (each method's names
  mapped to the kind: `chla`, `chl_*`, `chlor_a_*` -> chlorophyll-a), so a new method or variable needs no code;
  (b) where the setting lives: a YAML in hypso_prod (e.g. `portal_products.yaml`, versioned, reviewed) as the source,
  with an admin page later to switch pictures on and off and change ranges (written back to the YAML or an override);
  (c) the analysis page the same: one BGC section per method that has an L2B.BGC (side by side, same colour scale);
  (d) whether profiles standard/full add `derive: [BGC:oci]` for the Rrs methods (POLYMER, ACOLITE, OC-SMART), so that
  one algorithm compares the AC methods;
  (e) the pictures of captures made before: rebuilt once (renders only does new or changed products).
  Done 2026-12-09 (6a7cffd): (a, b) the pictures are in portal/build/products.yaml (scales by name; a picture per
  method from `methods`; the keys of before kept, checked equal to the old list), plus POLYMER `chla`/`SPM` and ACOLITE
  `chl_re_mishra`/`chl_re_moses3b`/`SPM_Nechad2010_664`; an admin page to edit it: not yet (the YAML is the source).
  (c) analyze_bgc read OC-SMART's file for every method: now bgc_products/<method>/ per method, units by kind; the
  portal page puts them in each method's section. Also found: 106 pages failed on an inf in page.json (now null).
  (e) reports VERSION 3: every page is made again once (by the page rescans, refresh.sh and after each capture; about
  1200 pages); renders: the new pictures are tried once on captures that have the products.
  (d) open, a decision: the package's derive names its L2B by the algorithm (`L2B.BGC.oci.nc`) and hypso-workflow adds
  the method only with a release label, so `BGC:oci` from two methods writes the same file. Needs the method in the
  name (e.g. label = method) and renders/catalog to read it, before profiles get `derive`.
- [x] 146. **Regenerate a capture's figures by hand** (the user, 2026-12-09). An admin button on a capture's page (and
  for a selection, in Explore or Administration): its analysis pages (`portal.reports --capture NAME --force`), its
  pictures of products (renders, needs a `--capture` and `--force`), RGBs (swaths) and facts made again, as a job of
  the worker (outbox), with its log in Administration, Rescan. Useful after 145 and after a change of the analysis.
  Done 2026-12-09 (6a7cffd): "Make figures again" on a capture's page (admins, processed captures) and a list in
  Administration, Rescan; `admin/regenerate` checks the names against the catalog and leaves a job for the worker
  (portal.worker.after): renders `--capture --force` at once, then `portal.reports --capture --force` when the memory is
  there. Not done: swaths and facts again (they only redo changed products; add a --force when needed).
- [x] 147. **Tonight (2026-12-09): make every analysis page again** (done, checked 2026-12-11: all 1286 pages up to date, none failed) (the user, 2026-12-09). reports VERSION 3 (6a7cffd:
  BGC per AC method, inf in page.json) made all about 1200 pages out of date; the old ones are shown until made again,
  their BGC section OC-SMART only. Run when the queue is idle and no other pages are made, e.g.
  `cd ~/hypso_prod/hypso-portal && nohup nice ~/hypso_prod/.venv/bin/python -m portal.reports >> ~/HYPSO/logs/reports.log 2>&1 &`
  (one page at a time; check about 26 GB free first, the queue starts a capture only with 20 GB free; many hours).
  After: count the pages that failed (`*.log` without a folder in ~/HYPSO/reports/library) and why.
- [ ] 148. **HYPSO RGB camera: support it, and check its direct georeferencing** (the user, 2026-12-09; goes with 129).
  Example: sicilychannel_2026-12-09T10-27-34Z on the HYPSO-2 server
  (`http://129.241.2.147:8009/sicilychannel/sicilychannel_2026-12-09T10-27-34Z/`): the camera image
  (`-rgb/sicilychannel_2026_12_09T10_27_29.bmp`, 3840 x 2748, 8-bit Bayer, taken 5 s before the HSI start;
  `processing-temp/rgb-camera-image-debayered.{png,tif}`) is almost all open sea, with a coast at the top left and an
  island at the bottom: the kind of scene where SIFT registration to the HSI fails, so its own georeferencing is what we have.
  - The server's direct georeferencing of the camera: `processing-temp/rgb-image-coordinates.bin`. As read here: a
    32-byte header of int32 (`CBGR`, version 3, 2748, 3840 image rows and columns, 687, 960 grid rows and columns,
    659520 points, 0), then float32 latitudes, then float32 longitudes, on every 4th pixel. This capture: 36.07 to
    37.53 N, 11.75 to 13.48 E, corners (36.42, 11.75), (37.53, 12.05), (36.07, 13.13), (37.31, 13.48). Not read by
    hypso-package yet; confirm the format (the header's 687 x 960 grid against the image's orientation) with whoever
    writes it, or from the onboard/ground processing source.
  - Fetch: take the camera files with a capture (`-rgb/`, the debayered image, `rgb-image-coordinates.bin`) into the
    library folder, as `processing-temp/` already is.
  - hypso-package: a reader for the coordinates (lat/lon grid, interpolated to every pixel), and the camera product
    (129: `hypso.rgb.product.camera_product`) georeferenced from it when registration fails or is not run, marked as
    "direct".
  - Check the direct georeferencing: (a) against coastlines (the land/water edge of the image against a coastline
    vector, where there is land in the frame: offset in km and direction); (b) against the HSI's indirect
    georeferencing where both see the same features (SIFT on the overlap, as 129's registration); (c) the camera footprint
    against the HSI swath (the camera should sit inside it, its time 5 s earlier). Record the offset per capture; over many
    captures it gives the boresight to calibrate (129, geometric camera model, 4h).
  - Portal: the camera image on the capture's map at its direct place, labelled "direct georeferencing, about N km" with
    the checked offset when there is one; the registered one (129) replaces it when registration passes.
- [x] 149. **Management's Summary and the Processing queue page load slowly** (the user, 2026-12-09). Measured on the live
  data: `logs.summary` (`api/admin/logs/summary`) takes 23.5 s the first time after a restart of portal.serve and 2.3 s
  after: it reads every capture's state.json in the library (1610, over NFS; `_cached` only by mtime, in memory, lost at
  each restart) and stats every job log. The queue view (`queue_view`) takes about 0.6 s: `system()` again, whose
  analysis-page count globs every report folder (`capture_files(reports, "*", "report.json")`, 0.45 s), plus the
  queue's job files. Ideas: the worker writes the summary to `reports/logs_summary.json` (it already scans the
  state.json files every 30 s for AfterCapture: one scan for both), the page reads the file and says when it was made;
  the page count from the catalog or a count the reports job writes; `api/admin` not to call `system()` for tabs that
  do not show it. Check also the time in the browser (the Summary's tables) once the server side is fast.
  Done 2026-12-12: the states read are kept in `portal/states_cache.json` (only changed ones read again) and read
  when portal.serve starts: the Summary right after a restart 0.2 s (was 21 s). The Queue page asks queue, decide and
  queue/failed at once, the Overview admin, decide and the summary at once: both pages show their tables in 0.85 s
  (was 1.5 s; measured in a browser). The capture server checks of Failed captures still take about 1 s every 30 min.
- [ ] 150. **Check that "Processed here" in Capture processing is backfilled** (the user, 2026-12-09). The column is the
  catalog's `processed` (an L1C or more, hypso-workflow f0a1144). Checked 2026-12-09: 1238 of the 1239 library captures
  with an L1C are processed in the catalog; the one not: skagerrakBloom_2025-06-11T10-31-27Z (HYPSO-1; L1A, L1C, L2A dps and
  machi, but no state.json and no capture.json: copied in by hand?). To do: a record for it (`hypso-workflow` record step
  from its files) or process it again; then check the other way (catalog processed without an L1C), and that a capture on
  a server's list matches the library's by satellite (`here()` in processing.js compares `satellite` when the catalog has one).
- [ ] 151. **A full layers sidebar, as more products come** (the user, 2026-12-09; needs planning first). Today the map's
  layers are a fixed list (`LAYERS` in site/js/maps.js: captures, pictures, selected, my places, sites, HYPSO now) plus
  View's switches, and a capture's product pictures are picked one at a time (renders, products.yaml). With more AC
  methods, levels (L1C, L2A, L2B per method), OLCI/PACE matchups, the RGB camera (129, 148) and masks, one list will not
  do. To plan before building:
  - What a layer is: a product picture of one capture, the same product over many captures (a mosaic of the shown
    ones), a mask or flag, a vector (footprints, sites, places, tracks), an outside source (OLCI, PACE, base maps).
  - Grouping and order: by kind (base, imagery, water products, masks, vectors), by AC method, or by capture; drag to
    reorder; opacity and visibility per layer; a legend (colour scale, units) per layer, from products.yaml's kinds.
  - Where: a sidebar on Explore and on a capture's map (the same component, as "like Explore" means), folded to icons;
    the on-map menus (base map, 2D/3D) stay as the quick ones.
  - Config: driven by products.yaml (145), not hard-coded, so a new product or method appears without code changes;
    defaults per audience (visitors see fewer).
  - Kept per person (localStorage, or the account when signed in); shareable as part of a link.
  - Speed: many layers over many captures (tiles or pictures loaded only when shown and in view).
  - Look at how other EO viewers do it (e.g. layer trees with search) before choosing.
- [ ] 152. **Orders "on a common grid"** (the user, 2026-12-09; instead of data mosaics made by the portal). An order
  option: each capture's L2 products resampled onto one grid the person chooses (projection: UTM zone or lat/lon;
  resolution; the area: a box, an own region, or the union of the captures), with hypso-package's `hypso.grid`
  (`resample_product` / `regrid` onto a pyresample area; flags kept as flags, nearest for them). Files that share a
  grid stack in a few lines of xarray, so a person makes their own mosaic or time series with their own rules (method,
  quality flags, time window, median or best pixel). Plus a short recipe (one example notebook) that does that with
  masking and "least cloud on top". Limits: area and resolution (pixels per file), single products or chosen bands
  rather than all 120 Rrs bands; made by the worker like the analysis pages (memory check), delivered as an order.
  Picture mosaics on the map (level 1) are in Explore since 2026-12-09 (Pictures of: Mosaic, Save as PNG); a data
  mosaic made by the portal only if several people ask for the same kind.
- [ ] 153. **Review the dropdowns: which should be value inputs** (the user, 2026-12-09, after "At most" of the mosaic was a
  dropdown of 50/100/150/300 and is now a number). Go through every `<select>` of the site (site/js/*.js) and sort them:
  a choice among named things stays a dropdown (base map, product, method, on top); a quantity becomes a value input
  (number with min/max and step, or a slider with its number shown beside it, as Opacity): counts, limits, sizes, hours,
  GB, km, zoom, time windows. Known examples: View's "At once" (5 to 150), HYPSO now's Track minutes, the gallery's
  settings, Management's limits and rates. One style for value inputs everywhere (feedback: consistent UI elements);
  check the keyboard and the clamping of out-of-range values.
- [x] 154. **Explore remembers its view** (the user, 2026-12-09). Coming back to Explore (another page and back, a reload,
  the next day) should show the map where it was left: centre, zoom, bearing, pitch, 2D/3D, the open capture and the
  side panels, with the filters as now (they are in the address). Kept in this browser (localStorage), per dataset
  view (fixed=...) if they differ; a link to a capture or place still wins over the remembered view; a "reset view"
  in Tools. Check what is remembered already (the product, the picture mode, View's settings, the mosaic) and what is
  not (the map's camera, the open capture, the panels' scroll).
  Done 2026-12-12: the position and the open capture per dataset view (`hypso.exploreView`, written with the address),
  used when the address asks for nothing else; each left tab's scroll (`hypso.exploreScroll`); Tools, Map view, Reset
  the view. Also fixed: "Show in Explore" (`?at=<capture>`) opened nothing, since `at` became a map position.
- [ ] 155. **Improve the site's memory use** (the user, 2026-12-09, after the mosaic's Stack made a row for every capture
  at once). Measure first (the browser's memory tools, a heap snapshot on Explore with a big dataset and a mosaic of
  100), then fix the largest. Candidates: the map's image sources (one per picture drawn: all in view up to 40, a
  mosaic up to 100; dropped when out of view?), the decoded pictures and value pictures kept for pixel values and
  masks (valuesOf, maskedPicture: a cache with a limit?), lists that make every row at once (the right side bar's,
  the table, the explode view and gallery strip; the Stack now makes 40 at a time), thumbnails kept after they scroll
  away, the per-capture facts and footprints held for the whole library, and the mosaic export's arrays (a few hundred
  MB at 50 MP). Goal: Explore stays well under 1 GB with the whole library and a mosaic on.
- [ ] 156. **Pull the planned targets from git.ntnu.no** (the user, 2026-12-10). `targets.json` of
  NTNU-SmallSatLab/capture-targets (private; aulus2 has no access: 404 without signing in, `gh` not signed in, no SSH key).
  Access: a read-only deploy key on that repository (preferred: not tied to a person; its admin adds the public key) or a
  one-time `gh auth login --hostname git.ntnu.no` on aulus2 (the worker reuses the token, with all of that person's access).
  Then a worker job (Management, Jobs, every N hours) fetches it into `reports/targets_planned.json`, and Explore, Places,
  Capture targets shows the planned targets beside those derived from the captures (site/js/targets.js): planned and not
  captured lately, captured and no longer planned. Read the file's fields first.

- [x] 157. **Re-running failed captures: only with reprocess, checked on the server** (the user, 2026-12-11: "I don't want
  less priv'ed users continously re-running captures"; done 2026-12-11).
  - Before: `reprocess` was checked only in the page. `processing.js` hid processed captures, but the server took
    any capture from someone with `process`, within their allocation. A capture that failed before L1C counted as
    "not processed", so everyone with `process` was offered it; "Below L1C: to process again" even listed exactly those.
    One's own failed direct request could also be restarted again and again (`may_start`).
  - Now `Portal.check_again` (serve.py) runs in `process_directly`, and in `start_request` when someone restarts their
    own direct request. It refuses captures "tried" here: their `state.json` has a failed step, or an L1C step done.
    The exceptions are `reprocess`, `queue` and admin. The message names the captures and suggests leaving them out,
    or sending a request for a person to decide; requests for an approver are still allowed.
  - The page offers people without `reprocess` no capture with anything here, and hides "Below L1C: to process
    again" from them. The permission's help texts (accounts.py, requests.js) and README say so.
  - Test: `tests/test_runs.py::test_captures_tried_before_need_reprocess`.
  - Open, not decided: a retry limit per capture and release for everyone, for example 2 tries, then only `queue`.

- [ ] 158. **Processing blocks: a configurable pipeline others can extend** (the user, 2026-12-11; plan only, nothing built).
  Blocks with declared inputs, outputs and parameters (built-in ones cut from hypso-workflow `process.py`, external ones
  from a template for collaborators), pipelines as the successor of profiles, runs that start from a level (L1C, L2A, a
  block), queue or automatic triggers, new permissions (blocks_use, blocks_author, pipelines, auto_process, blocks_admin)
  and groups. Plan and decisions (2026-12-11: reviewed install, Python only, "pipeline" everywhere, cost per block, blocks before release slots): hypso-prod `BLOCKS_PLAN.md`.

- [x] 159. **A stopped request still says "running"** (the user, 2026-12-11: "I pressed stop processing, entry still said
  running"). Cause: `queue.sh stop` kills the running job and leaves it in the queue (paused), but the request's run folder
  keeps `state` = `running`. `Runs.follow` only corrects a request started beside the queue (`died()`, mode `now`) or a
  queue job cleared while waiting (`cleared()`, state `waiting`); a queue job stopped while running matches neither, so it
  stays "running" for good (request 23, stopped 15:05:57, cleared 2026-12-11). Fix: on stop, mark the request stopped
  (a state such as `stopped`, shown as "Stopped: goes on when the queue is resumed"); when its job is cleared after that, cancelled
  as for a waiting one; tests for stop, stop then resume, stop then clear.
  **Done 2026-12-11:** `Runs.died` now covers queue jobs: state `running` but no run holds `.run.lock` (read from
  /proc/locks, never taken: taking it could make a resuming run exit "already running") gives state `stopped`, the
  request back to queued with "stopped: it goes on where it stopped when the queue is resumed". Cleared after that:
  cancelled, units given back. The queue page shows the job as **stopped** (`run_state` in `/api/queue`).
- [x] 160. **The queue page refreshes itself** (the user, 2026-12-11: "queue refresh, button? auto?"). Poll the queue and
  the open request every few seconds while the page is visible (stop when hidden), and a Refresh button with the time
  of the last update. Same design as the other pages (DESIGN.md).
  **Done 2026-12-11:** read every 10 s while the page is seen, drawn again only when the queue changed and nothing is
  being typed (Find kept); "Read at" and Refresh on the left under The queue (the bar had no room at 1366).
- [x] 161. **Delete a running or stopped job from the queue** (the user, 2026-12-11). In the Queue page, per job: Remove
  (a waiting or stopped job: `queue.sh clear`; the running one: stop, clear, resume the others, as the `remove` action
  of `Runs.queue_action` already does). Ask before, say what happens to the captures already done (kept) and the units
  (given back for the captures not processed). Needs the queue permission.
  **Done 2026-12-11:** a stopped job has Take out of the queue (and Resume); its person can take their own stopped
  request out too (`Runs.cancel` takes waiting or stopped). The running one keeps Stop and take out.
- [x] 162. **Choose the processing stages of a request** (the user, 2026-12-11: "skip L2, only process L1C"). In the
  Processing setup: which stages to run, for example L1C only (no atmospheric correction), L1B too, or up to L2A/L2B
  with the chosen methods. hypso-workflow: check what a profile with no AC methods does today (fetch, L1B/L1C, images)
  and add a `stages` setting if needed; the schema (`python -m hypso_workflow.schema options`) gives the form its choices.
  Relates to TODO 158 (pipelines that start or stop at a level).
  **Done 2026-12-11:** hypso-workflow `processing.up_to` (L2 or L1C; a run setting, 2b9fa5d): L1C makes the L1C of the
  releases the methods use and no method; a later L2 run keeps it. The request forms (Capture processing, basket) have
  Process up to; the request keeps `up_to: L1C`, its workflow.yaml gets it, one unit a capture, "already done" checks
  the L1C. L1B is still the setup's "Also write the L1B"; finer stops (L2A without L2B) wait for TODO 158.
- [x] 163. **Library reprocess** (the user, 2026-12-11: "Admin ability to begin full-reprocessing of library, include
  rate, timeline, etc, with monitoring"; then "can the reprocess be configurable? for example, only l1c, or up to l2a").
  **Done 2026-12-11:** Administration, Processing, Library reprocess: estimate, what is redone (L1C only, up to L2A,
  everything), which corrections, 1 to 4 captures at once; then state, progress, rate, estimated end, failures, pause,
  resume, stop. Each capture redoes what it has now, in place; the job is the last of the queue and gives way between
  captures to other jobs. hypso-workflow `reprocess` (`redo_before`, `up_to` L2A, `only_methods`), hypso-prod
  `run_reprocess.sh`; plan and tests in hypso-prod `REPROCESS_PLAN.md`.
- [x] 164. **View the direct and the indirect georeferencing side by side** (done 2026-12-12: workflow 75a1185,
  portal 3c9e2ec; tested on spencerGulf_2026-12-10T01-11-29Z, a Direct L1C beside its indirect results, which shows the
  direct map about 15 km east) (the user, 2026-12-11: "either should be
  selectable to view"; direct georeferencing may have been fixed). Today every picture, footprint and map overlay is
  placed with the plain L1C's positions (one footprint, one map_corners, one images/ set per capture), and a lone
  .direct L2 is drawn in the plain L1C's place (a bug). Plan:
  1. hypso-workflow: images per version (images/direct/), capture.json and the catalog index with each version's map
     corners and footprint, and the versions a capture has (georefs).
  2. Portal builds (swaths, renders and stats, coast, facts): the .direct set too, with its own L1C's positions, in a
     direct/ subfolder; a geo.direct entry per index.
  3. Capture page: Georeferencing choice (Indirect, Direct) when both exist: map, RGB, product views, histograms,
     facts, overlay; the Overview row names both.
  4. Explore: "Georeferencing shown" choice for outlines, swaths, mosaics, readout (a capture without that version shows
     its own, marked); filter "With both versions".
  5. Docs, architecture pages; tested on one capture processed both ways.
- [x] 165. **A Refresh button in the queue** (the user, 2026-12-12). The Queue page has Refresh and "Read at" since TODO
  160, on the left under The queue (the bar had no room at 1366 px): check where the user looked (the Queue page's bar,
  a request's page, Administration Processing) and put it where it is seen, same design as the other pages (DESIGN.md).
  Done: "Read at" and Refresh are in the row above the table, beside Columns and CSV, on every tab (also Requests).
- [x] 166. **A capture "done" while still processing** (the user, 2026-12-12: request 25 showed both captures done while
  running). runs.status took a record written after the products as done (meant for states from before the step
  `finished`), but a record is written after every product. Now only for states before 2026-12-10 (FINISHED_SINCE).
- [x] 167. **No map pictures or histograms for a capture processed Direct on request** (2026-12-12, gulfofkhamphat):
  the builds placed pictures with the plain L1C, which such a capture lacks. variants.main_l1c; the two captures rebuilt.
- [x] 168. **Georeferencing as a tag in file lists** (the user, 2026-12-12): Data Downloads and product views show
  "Direct" as a tag, the name without it.
- [x] 169. **Process both ways** (the user, 2026-12-12: "option to do both direct and indirect processing"): Both in the
  Georeferencing menu (hypso-workflow d47665e `georeferencing: both`; portal 9e206e0), charged twice. Viewing the two
  side by side is TODO 164.
- [x] 170. **No L1A swath picture for most captures** (2026-12-12): library L1A files have a variable per band (dn_<nm>,
  with their wavelength), not the products/dn cube; swaths.rgb_of_l1a reads both. The missing pictures filled once.
- [x] 171. **Simpler AC reprocessing, with its version and date** (the user, 2026-12-18: "Simplify AC reprocessing including
  version/date of processing (as tags too) and easy way to select which AC(s) to process with, depending on perms").
  Builds on: the library reprocess (163: levels, corrections, `only_methods`), processing on request (methods chosen),
  the product releases (calYYYYMM L1, L2 slots; IDs in hypso-package) and `reports/provenance.json` (calibration, package
  and method versions, processed on). To do: one place to say "these captures (a selection, a dataset or the library) with
  these ACs", the ACs offered being those the person may use (a permission per method, or per release slot); each
  product's AC version and processing date as tags on the capture and in Explore's filters (e.g. `ocsmart 3.1v2spec`,
  `processed 2026-12`), and "only those processed before X or with an older version" as a choice.
  Done 2026-12-19 (branch ac-reprocess): permissions ac_polymer, ac_acolite, ac_toybox (OC-SMART, MACHI, DPS need none beyond
  request or process); the server refuses a slow correction without its permission, in a plain request, a setup of one's own
  or a profile (the admins' default setup excepted); everyone who could choose a setup got ac_polymer and ac_acolite once
  (option ac_perms). Request forms and the basket: "Also with" POLYMER, ACOLITE beside the standard setup, for those allowed
  (toybox once hypso-workflow runs it, TODO 175). Library reprocess: narrowed to a dataset, to products made before a day, and
  to corrections made with another version than the newest product of that correction (provenance.json); shown in its status.
  Versions and dates as filters: Explore's "Advanced: processing and calibration" (already there); the API: `ac_release`,
  `processed_from`, `processed_to`, and each capture's `processing`. Still open: reprocess of a selection from Explore (the
  server takes a list of captures already), "older" by version order rather than "not the newest".

- [x] 172. **An API to search, read and download the data** (the user, 2026-12-18). Today the site's `/api/*` and the
  catalog JSON are for the site only, and scripts download with a per-order key (`X-Download-Key`, 7 days). To do: a
  documented, versioned API (`/api/v1/`): search captures (time, place or polygon, satellite, dataset, level, product, AC,
  cloud, matchups), a capture's metadata and files, download (ranges, the same quotas), and later STAC (catalog and items)
  so existing tools can read it. With 173 for who may use it; OpenAPI description and a small Python client.
  Done 2026-12-18 (branch api-keys): `/api/v1/` me, datasets, captures (search: time, bbox, satellite, target, dataset, text,
  processed, level, method, product group, release, cloud, land; sort, pages with next), captures/{name} (products with download
  URL, size, SHA-256; pictures), errors as JSON with 429 and Retry-After, 300 requests a minute per account, OpenAPI 3.1 at
  `/api/v1/openapi.json`, docs/API.md, client `clients/hypso_api.py` (search, resumable checked downloads). Still open: polygon
  search, matchups filter, STAC, and the POST actions (orders, requests) for scripts.
- [x] 173. **API keys instead of accounts, for now** (the user, 2026-12-18: "Instead of account, access "API key" to send
  to users ... so we do not have to manage user data like email and password. work around for now until the portal gets
  more mature. still with existing quotas"). An admin makes a key with a label (who it is for, kept only as text), its
  permissions and its quotas, and sends it; the key signs in on the site (pasted once, kept in a cookie) and works in a
  header for the API (172) and scripts. No e-mail address or password stored. Builds on the accounts' permissions,
  `usage_limits` and the `tokens` table; a key is a user row without e-mail or password, so quotas, usage and the audit
  log stay as they are. Keys can expire, be revoked and be replaced; only their hash is kept. Existing accounts keep working.
  Done 2026-12-18 (branch api-keys): table `api_keys` (hyp_<id>_<secret>, SHA-256 only), keys for existing accounts or for new
  key-only accounts (`users.api_only`: no password, no e-mail), Bearer or X-API-Key header on the API and the files, website
  sign-in with a key, expiry (365 days default), rotation with a 7-day overlap, revocation (also of the sessions it opened), a
  switch for all, a pause after 30 wrong keys from an address. Managed in Administration, API keys and with
  `python -m portal.accounts keys|key|key-account|rotate-key|revoke-key`; how to add e-mail and a password later in
  docs/API_KEYS.md. Quotas per key (rather than per account) not done: give a key its own account for its own quota.
- [x] 174. **AERONET-OC and HYPERNETS validation in the portal, kept up to date** (the user, 2026-12-18: "build-in AEORNET
  and HYPERNET validation into portal. When new captures processed, add them to the analysis"). Builds on hypso-calval
  (matchups: AERONET-OC, PACE, OLCI; WATERHYPERNET is PLAN_CALVAL step 6, waiting for the Release #2 registration) and
  hypso-analysis (validation figures and tables). To do: after a capture is processed (`portal.worker.after`, as its
  analysis page now), its matchups made if it is at a site, and the site's and the whole validation's tables and figures
  made again; pages per site (matchups over time, scatter per band and AC, statistics) and on each capture (its matchup,
  with the in-situ spectrum). Which windows and limits: those of hypso-calval's defaults (not the legacy ones).
  Done 2026-12-19 (branch validation): a matchup table of the portal's own (the user: "a separate matchup table, one part
  of the hypso-portal; same calval matchup methodology"), `~/HYPSO/portal/matchups`, made by `portal.build.validation`
  with hypso-calval's `match_capture` (calval window, the cal/val datasets' settings) and hypso-analysis's pairs, filters
  and statistics (hypso-analysis PR #14: HYPERNETS as reference). Only OC-SMART and toybox (the user: "only do OC-SMART
  and toybox, with the option to do others"; "not enabled for all products"): others by the profile of
  `datasets/portal_matchups`; PACE and OLCI off. After each capture (worker), Administration rescan, refresh.sh. Pages:
  Validation, one per site, each capture's In-situ matchups. Later: WATERHYPERNET Release #2 beyond 2026-07-31; the
  validation in the API (172); matchup filter in Explore.
  Then (2026-12-19, branch validation-rescan): the user asked "is it possible to rescan for aeronet data if there is an
  aeronet capture that initially does not have it?", "i want a button for admin or privileged user" and "I also want the
  MdSA, bias, pooled, etc analysis plots and tables". A capture's In-situ matchups says why it has none (calval's notes,
  kept in done.json) and offers Look again to admins and the new permission insitu: the worker runs
  `portal.build.validation --capture NAME --fresh` (AERONET-OC asked again, not its kept "no data" answers). The
  Validation page's Analysis view shows hypso-analysis' report against each network (make_report, its new
  `reference`: hypso-analysis PR), figures and main tables, made again with the statistics. The admin's Make figures
  again failed (serve.py had no outbox import): fixed.
  The user: "can you make the tables more like spread sheet?": every validation table is the portal's spreadsheet
  (dataSheet, as a capture's Metadata: sort, Find, CSV, column widths), numbers kept as numbers, the 95 % intervals as
  low and high columns, offsets and RMSE in 10⁻³ sr⁻¹ as in the papers.
  Then (2026-12-19, branch validation-more) the user: "do you plot the full hypernet spectra, etc. anyway to present
  that?" ("okay" to a section of its own), "possibility to download the matchup data, spectra, etc. also some
  information about the aeronet matchup", "map of matchup sites too?", "have the tables use the full width in
  validation page", "what is the feasibility of adding OWTs?", "also aerosol, etc from in-situ". Done: the Analysis view
  against WATERHYPERNET has "On HYPSO's bands" (hypso-analysis PR #16, its hypernets module: MdSA and bias per HYPSO
  band as charts and a table, its figures; each WATERHYPERNET matchup's figure on the capture); against AERONET-OC the
  water types (by type, same type as in-situ, by site; the water type and AVW of each spectrum on the capture); the
  Validation page has a map of the sites (circle area by matchups, a click opens the site) and the downloads (the whole
  table, CSV and Parquet); a capture's In-situ matchups shows the in-situ record (time, geometry, chlorophyll and wind
  of the f/Q, AOD spectrum and an Ångström exponent computed from it, the AERONET-OC data of the day, WATERHYPERNET's
  instrument and checks) and its rows to download. Every validation table is the page's full width (the page itself
  up to 1600 px).
- [x] 175. **Toybox AC** (the user, 2026-12-18: "also toybox support"). Toybox as another AC method: offered where ACs are
  chosen (requests, reprocess, 171), its products shown and filtered as the others (`METHODS` in core.js, renders, swaths,
  provenance), in the validation (174). Waits for the toybox-ac port to the new code (hypso-package, L1C; hypso-prod
  PLAN.md TODO 3, `~/hypso_prod/toybox-ac/PORT_PLAN.md`, steps 1-2 worked on 2026-12-15) and a method in hypso-package and
  hypso-workflow; its model version as the AC release (171).
  Done 2026-12-19 (branch toybox): asked for beside the standard methods with ac_toybox (requests, setups, reprocess);
  pictures (Rrs 443 to 665 nm, RGB, chlorophyll-a OCI, SPM Nechad 665 nm), Capture Overview, provenance and AC release
  (its bundle name as ac_version), failure names, /api/v1 method filter. hypso-workflow runs it (PR #1 there, HYPSO-2
  only, in no profile). Offered on the website once production runs a hypso-package with the toybox method (origin/main,
  not in v26.12.4) and that hypso-workflow: the setup options list it then. In the validation: with 174.
- [x] 176. **A better view of the processing log in the queue and on requests (baskets)** (the user, 2026-12-19: "is it
  possible to have better view of processing log in queue/baskets?"). Now: "Log of the processing" is a fold with the last
  64 KB of `run.log` as plain text (Read again, Copy; `runs.log_tail`). Possible, all from what is there already:
  - **Lines parsed** (`HH:MM:SS logger: message`): time, source and message in columns; errors, warnings and
    tracebacks set apart (a traceback folded under its line, open by click); the paths shown with ~ as now.
  - **Per capture**: the log cut at hypso-workflow's `[n] <capture>` lines into one fold per capture, with that
    capture's steps from its state.json beside it (done, failed, partial, with the time each took) and the failure
    reason (portal.common.failures) on top, so a failed toybox step is one click away (request 31: the GMAO error at
    line ~60 of 118).
  - **Find and filter**: a find box, Errors only, one capture, one step (l2a.toybox ...).
  - **Live while it runs**: read again every few seconds while the fold is open and the run is running (only the new
    bytes: an offset in the call), kept at the end unless scrolled up.
  - **The whole log**: Download (the full run.log, not only the tail) beside Copy; the tail stays the default view.
  - The same view everywhere a run log is shown: the queue's panel, Requests, a basket's own requests, and for admins
    the dataset runs (run.status) and Administration's logs (portal.web.logs), as one component in site/js (as
    dataSheet is for tables), per DESIGN.md.
  Done 2026-12-21 (branch run-log-view): site/js/runlog.js, one component wherever a request's log is shown (the queue's
  panel, Requests, My requests). Lines in columns (time, source, message), errors and warnings tinted, other lines
  folded under theirs (tracebacks marked); one fold per capture with its state.json steps (status, time taken) and its
  failure reasons; Find, All lines / Warnings and errors / Errors only, one capture; Follow while it runs (every 5 s,
  only the new bytes: `?from=N`); Copy (the lines shown) and Whole log (`?full=1`, the whole run.log as a file, the
  same filtering of secrets). The default view is the last 512 KB. Not done: one step as a filter; dataset runs and
  Administration's logs still their own plain view.
- [x] 177. **Remove individual items from the basket** (the user, 2026-12-19: "ability to remove individual items from
  basket"). Now: the Basket page's table has a × per capture (`data-drop`, basket.js) and nothing else; the whole
  basket goes only by emptying it. To do: check boxes on the rows (as the queue's tables) with Remove chosen and Keep
  only chosen; the × also where the basket's captures are listed elsewhere (Explore's basket view, a capture's page:
  In the basket, with Take out); single files: take one file or one product kind out for one capture (now the file
  kinds are chosen for the whole basket only); Undo for a few seconds after a removal; removed items kept out of the
  saved order or set when it is saved again. Ask the user which of these they meant before building.
  Done 2026-12-21 (branch basket-remove), with a simpler basket (the user: "basket and requests is too complicated"): one
  column, the captures (a tick column: Take out ticked, Keep only ticked; ×; Empty the basket; each says what went, with
  Undo for 12 s, `undoable` in core.js), then Download and Process. Which files: a Level 1 table and a method × L2A / L2B / Extras table with sizes (the preset menu
  was dropped, the user 2026-12-21: not needed); other
  versions (direct georeferencing, unmasked, V3.1v2spec) only when ticked (`basket.cells`, `basket.variants`; the kind names
  for the server follow). Save and Saved orders are menus in the bar; My requests is its own page, `#/requests`. Per-file
  choice per capture was tried and dropped: the grid covers it more simply.
- [x] 178. **Rerun AC methods that ran without the day's ancillary data, once the data exists** (the user, 2026-12-19,
  after "No ancillary" badges). Most of the gaps are temporary: a dropped connection to OBPG, or MERRA-2 not yet out
  (it comes some weeks after the date; GEOS-IT near real time covers the days before). To do:
  - **Find them**: from provenance (`ancillary` field): an AC product whose `ac_ancillary` starts with `none:` or
    `climatology` (toybox from 2026.12d), and ACOLITE products on its defaults (`none: ACOLITE defaults`, 176 of 355
    in the library on 2026-12-19; most of them for want of an Earthdata login, not a missing file).
  - **Wait, then try**: a capture is queued for that method only (library reprocess, the one method) when the files
    should be there: GEOS-IT after a day, MERRA-2 after about four weeks, with a small check first that the GMAO file
    for its hour downloads (toybox.ancillary.download), so nothing reruns for nothing. At most a few a night, as the
    checksums job (its own settings in Administration: on/off, how many a night).
  - **Keep the old one** until the new one is there and better (its `ac_ancillary` no longer `none`/`climatology`);
    the request names it as a rerun for ancillary data, its own badge in the queue.
  - Not for POLYMER (it stops without ancillary data, so has none of these) nor for products made in mode onboard on
    purpose (`mode_asked` onboard).
  Depends on toybox-ac 2026.12d (climatology) and hypso-package's label for it.
  Done 2026-12-21 (branch ancillary-rerun): portal.build.ancillary_rerun, the nightly job "Rerun AC without the day's
  ancillary data" (Administration, Rescan; OFF until an admin sets captures a night above 0: the user held the ACOLITE
  rerun on 2026-12-19). From provenance.json: ACOLITE "none" (it reads MERRA-2 only), Toybox "none" or "climatology"
  (MERRA-2, else GEOS-IT), not toybox asked onboard (read from its files). Due after 28 days (MERRA-2) or a day
  (GEOS-IT), then the first bytes of both GMAO files of the capture's hour must download (~/.netrc). Then a library
  reprocess of those captures with that method only (one method a night, the one with the most due; none while another
  reprocess runs; its scope says "ancillary rerun"). Tried again after 7 days, at most 4 times; ancillary_rerun.json in
  the reports. `python -m portal.ancillary_rerun --list` shows what is due and writes nothing (2026-12-21: 177 found,
  ACOLITE 176 and Toybox 1; MERRA-2 downloads for the first ACOLITE ones). Not done as written: the old product is not
  kept beside the new one (a reprocess writes over it); the download check first makes a rerun without data unlikely,
  and both ACOLITE and Toybox always give a product.
- [x] 179. **Capture mode; validation per method, between methods and against the other satellites** (the user,
  2026-12-22: "can the portal parse and scan the image dimensions and binning factor on the hypso servers?", "in the
  validation page, is it possible to have per-AC method views?", "a validation page which is inter-method product
  comparison", "also based on sensor"). The servers' metadata was already read (portal.build.server_places: lines,
  samples, bands, binningfactor as bin) and shown as hidden columns. Done 2026-12-22 (branch
  capture-mode-validation-methods):
  - Capture processing: a Capture mode filter (samples × bands, binning; the counts in the options' tooltips) and the
    image size in the preview's note line (exposure and frame rate in its tooltip).
  - Validation: the Method choice shows every method, one alone (its charts, an Every band grid of small scatters,
    its tables, its analysis figures), HYPSO's methods only or the other satellites only. A Methods view puts two
    methods (or a method and another satellite) on the same matchups: how far apart (MdSA), their ratio, which is closer
    to the in-situ value, by band and per matchup.
  - The other satellites' own products (PACE OCI level 2, S3A/S3B OLCI level 2) at HYPSO's matchups, from hypso-calval's
    pace/olci windows when hypso-prod's `datasets/portal_matchups/calval.yaml` enables them (their files: the shared
    folder the cal/val datasets use). Styles: HYPSO's methods the accent, the satellites greys, each with its own marker
    and dash.
  - Their files for the portal's matchups (the user, 2026-12-22: "yes, just for the matchups"): the worker's nightly job
    "Other satellites at the matchups" (`portal.validation --satellites 40`, from 03:00) searches PACE OCI (CMR) and
    OLCI (Copernicus Data Space) around each matched site and the capture's time for captures with an in-situ matchup
    that lack one, downloads into the shared folder, and matches those captures again. Searched again after 2 days, at
    most 5 times (done.json `satellites`); `--wanting` lists the captures due. Not every overpass at the sites.
  - Charts of the statistics by band on the Validation page and the site pages (the user: "can we add mdsa, etc plots"):
    MdSA, bias and offset as in the papers' figure (hypso-analysis' metrics_by_wavelength), then slope, R² and RMSE,
    one line per method shown with its 95 % bootstrap intervals; Offset added to the By band table.
  - The page is open to everyone (visitors too; nothing counted against a quota).
  - The file each window was read from in a capture's In-situ matchups (the user, 2026-12-22: "if matchup with PACE or
    Sentinel, I want granule name to be viewable too", "maybe even link to it"): a File column; a PACE OCI granule links to
    NASA's OB.DAAC (getfile, an Earthdata sign-in to download), an OLCI product to its Copernicus Data Space catalogue entry.
  - Layout review (the user, 2026-12-22: "review UI/layout in Validation section. It should be logical, consistent, well
    designed, intuitive, and work on mobile and desktop"). Every view the same: title, one intro line (how: its tooltip),
    the controls, then foldable sections as on the home page (`details.fold`, remembered; foldBox takes `shut`). Overview
    and site pages: At <band> (scatter, over time), Every band, By band, Sites or Matchups at <band>, Downloads, then when
    made. Methods view: At <band> (cards, scatter, the ratio over time), By band (MdSA apart, ratio, how often closer, as
    charts like the overview's), Matchups at <band>. Analysis: By band open, the other tables folded, Figures, On HYPSO's
    bands, Files, then when made. Sites map and table only the chosen network's; rows ordered by band, then the methods'
    order; no band without pairs. Charts: narrower on a phone (text stays readable), wider across a 1600 px screen; log
    ticks 1-2-5, 1-3 or decades, whichever fits; a confidence whisker far beyond the values is cut (its tooltip keeps it).
  - Methods as check boxes (the user, 2026-12-22: "for method maybe we need to use checkboxes to allow different combos";
    the group names "HYPSO's methods" and "The other satellites" were bad). Two fields of check boxes at the end of the
    controls, "HYPSO" (OC-SMART, Toybox) and "Operational L2" (PACE OCI, Sentinel-3A OLCI, Sentinel-3B OLCI), any
    combination (`?method=ocsmart,pace_oci`; all ticked: no parameter; the last one ticked cannot be unticked; old links
    `hypso`, `satellites` and a single method still work). The words "the other satellites" are gone from the page, the
    worker's job title and the builder's log. The bar's selects and boxes are 2rem high (`--rowh` was only defined in the
    side bar, so `height:var(--rowh)` did nothing there).
- [x] 180. **Cite the validation** (the user, 2026-12-25: "can you add citation for the validation stuff", for the
  validation-sites HYPSO Viewer on their web page). `#/validation/cite` (the footer's Cite on any Validation page, and
  "Cite these results" under each): the results' citation (as a dataset's), then what the data in them ask of whoever
  publishes them: per in-situ network the key papers its data policy names (AERONET data policy; HYPERNETS data policy
  2025-04-24, and its papers on single sites), the sites with matchups and their PIs, and the acknowledgement the
  policies suggest; PACE OCI L2 AOP 3.2 (DOI from the files, NASA's data policy) and the Copernicus notice for OLCI
  ("Contains modified Copernicus Sentinel data [years]", the years of the windows); the methods' papers (f/Q, MdSA,
  pyOWT, AVW, OC-SMART); BibTeX of everything. Every DOI checked against Crossref or DataCite. The PIs come from
  `portal.build.validation`: AERONET-OC's from the newest downloaded file that names them (never the e-mail),
  WATERHYPERNET's from hypso-calval's sites file (`pi`; full names for CBUS, O1BE, TBBE in hypso-calval PR #26). The
  water-type note now credits Bi and Hieronymi 2024 (the classification), not Bi et al. 2023 (the model behind it).
- [x] 181. **WATERHYPERNET's values shown, never given as files** (the user, 2026-12-26: "keep them in the statistics and
  charts but do not offer download. add note to go download them elsewhere"). Its data are shared under CC BY-ND (no
  changed copies; ours are normalised and resampled) and only with registered users. `portal.build.validation`
  (`NO_FILES`): no WATERHYPERNET rows in the whole table's spectra (CSV, Parquet) or in each capture's spectra.csv (its
  matchup rows stay: times, geometry, checks), and the report's pair tables against it (`PAIR_TABLES`) are removed; the
  JSON for the charts keeps them. Website: no CSV button on the tables that list its values (a WATERHYPERNET site's
  matchups, the Methods view's list), and a note where files are offered (Downloads, a capture's In-situ matchups, the
  analysis' Files) and on Cite: download them from waterhypernet.org/data. Also: where downloads are off (the HYPSO
  Viewer, an account without the permission) lines and parts of download links only are hidden whole (`.dlonly`), not
  left as "· · ·".
- [x] 182. **The validation-sites copy has every capture its Validation pages count** (the user, 2026-12-26). A copy made
  with `--datasets aoc_matchups,hypernets_matchups` left out three matched captures in neither dataset (ngomeni and
  socheongcho 2025-06-22, rejected by the AERONET-OC screen for lacking georeferencing files; aeronetgloria 2025-01-09,
  rejected on the server's solar zenith of 168 deg), so their points and pages were missing while the statistics counted
  them. `portal.demo --validation-captures` (with `--datasets`) also copies the captures in validation.json's list that
  are in none of the datasets chosen, as captures in the library only (`_library`, as in the portal), from their folder.
- [x] 183. **The author named in the validation results' citation and in everything about toybox** (the user, 2026-12-26:
  "I want my name in the citation of the validation page", "also my name for anything related to toybox"). `AUTHOR` in
  js/settings.js; `citations()` takes `authors` (BibTeX, APA, Chicago, IEEE, plain text; publisher then the lab and the
  university). Toybox's own citation (APA and BibTeX, software not published) on the Cite page, on a capture's Cite when it
  has toybox products, in the validation Cite page's methods and BibTeX; About's atmospheric correction and the
  processing choice name its author. Also: long links in the Cite pages' lists wrap on a phone (the PACE DOI overflowed).
- [x] 184. **Administration opens at once** (the user, 2026-12-26: it "does not load and there is a delay"). The page
  drew nothing until /api/admin came back, and the overview also waited for /api/decide, which reads every request's
  captures' state.json files (0.4 to 1 s) only to count requests by kind and status. Now the frame and tabs are drawn at
  once ("Loading…"; not again after an action on the same tab), /api/admin gives `request_states` (kind and status of
  each request, from the database) for the counts, and the processing steps and latest failures fill in when
  /api/admin/logs/summary comes. Measured on the live data: frame 0.01 s, overview 0.3 to 0.8 s (was 0.8 to 1.3 s).
- [x] 185. **Satellites view on the Validation page** (the user, 2026-12-26: "in the validation page we can no longer
  compare against Sentinel or Pace", then yes to a view of its own). Since PACE OCI and OLCI left the method check boxes
  (only HYPSO is scored against the in-situ data), they were only in a short part at the bottom of each network's
  Analysis view, twice (the same pairs against both networks). Now a Satellites button beside Overview, Methods and
  Analysis (when the matchups configuration enables PACE OCI or OLCI): a satellite (PACE OCI, Sentinel-3A or -3B OLCI),
  one of its bands and the HYPSO methods; HYPSO against the satellite at that band (scatter, each point opens its capture;
  the ratio over time), the median ratio with quartiles and the MdSA at every band, the spectral angle and the ratio over
  three ranges, the matchups at the band, and the report's figure. HYPSO convolved to the satellite's band responses,
  the satellite as delivered; never scored against the in-situ data. `portal.build.validation` writes
  reports/validation/satellites.json once (hypso-analysis' pair tables: they do not depend on the network) and leaves the
  satellites out of each network's index.json and figures; `portal.demo` copies it with the points of the copy's captures.
  Also: tooltips said the comparisons use each window's median; hypso-analysis compares the window means (`data.pairs`
  statistic "mean", `hyperspectral` and `hypernets` read "mean"). On a phone the four view buttons share the width.
- [x] 186. **Administration still slow to open** (the user, 2026-12-27: "why is opening administration so fucking slow").
  After 184 the page waited only for /api/admin, but that walked every analysis page's report.json on the network disk
  at each call for the Rescan tab's "last" date of the pages (1,400 stats: 0.4 to 0.9 s each time the disk's directory
  cache had expired, about once a minute, more when the disk is busy), beside the page count that was kept, and read the
  7 MB captures.json again for three counts. Now one walk gives both the count and the newest page and is kept
  (`admin.pages_made`: the last value at once, walked again in a thread when older than a minute), and the counts of
  captures.json are read again only when the file changed (`admin.catalog_counts`). Measured on the live data, every
  20 s for 5 minutes: /api/admin 0.18 to 0.72 s before, 0.06 to 0.17 s after; the overview's numbers from the menu
  0.37 to 0.94 s before, 0.17 to 0.23 s after.
- [x] 187. **HYPSO-1's own Validation page** (the user, 2026-12-30: "Validation page for HYPSO-1????"). Since HYPSO-1
  has toybox (toybox-ac's HYPSO-1 bundle, the dataset toybox_hypso1 running since 2026-12-30), its captures at the sites
  were matched like HYPSO-2's and pooled with them under "HYPSO": on 2026-12-30 the live toybox statistics held 5 HYPSO-1
  AERONET-OC pairs (one of them a failed capture) and 2 WATERHYPERNET pairs. Now each HYPSO satellite is validated apart
  (`HYPSO_SATELLITES`): HYPSO-2's overview, report and Satellites view where they were, HYPSO-1's the same in
  reports/validation/hypso1/ (removed while it has no matchup); a HYPSO-2 / HYPSO-1 choice on the page (`?hypso=HYPSO-1`,
  kept in every link of the page, its sites, Cite and the captures' In-situ matchups); portal.serve and portal.demo know
  the folder. HYPSO-1 has toybox only (never OC-SMART). Measured from the live table: HYPSO-2 toybox at 560 nm against
  AERONET-OC MdSA 11.53 % (n 95), was 11.60 % (n 100) pooled; OC-SMART unchanged; HYPSO-1 so far 5 AERONET-OC and
  2 WATERHYPERNET matchups. With hypso-analysis: captions name the table's HYPSO satellite (`report.hypso_name`), and
  the failed capture aeronetvenice_2026-08-23T10-52-59Z (L1C rhot at 600 nm median 0.00023 against 0.091 on 2026-08-03)
  is excluded.
- [x] 188. **SREM, the land correction of hypso-package** (the user, 2026-12-31: "Update to support SREM product in
  hypso-package now"). hypso-package PR #150 added the method srem (Bilal et al. 2019, doi:10.3390/rs11111344,
  Rayleigh only) to L2A.RHOS.srem, and the L2B group LANDVI (NDVI, EVI, SAVI; blue 450-510, red 640-670, NIR 775-790 nm)
  named after the correction (L2B.LANDVI.srem.nc). hypso-workflow (branch srem) runs it with the land kept and LANDVI
  derived. Here: SREM is offered to everyone in Order processing's "Also with" row (it is fast: 11 s for
  wavescis_2026-12-05T16-48-51Z on 2026-12-31), outside the standard methods so a request with it gets its own profile;
  provenance, failures, the reprocess fallback time, API docs; pictures RHOS 560 nm and RGB plus NDVI, EVI and SAVI
  (kind "vi", scale -0.2 to 0.8, RdYlGn); the analysis pages make landvi_products/srem (maps, histograms, statistics) in
  the SREM section; About: the table row, a SREM paragraph, the masks (SREM: saturated or corrupted only) and the
  HYPSO-1 note (SREM runs on HYPSO-1 like DPS and MACHI). Needs the hypso-package pin at or after 8d1cb160 (LANDVI file
  names parse only there).
- [x] 189. **Open in… for land products** (the user, 2027-01-01: "for land products can we have option to Open In... land
  remote sensing satellite links?"). A capture with products of a land correction (`LAND_METHODS`, SREM) gets two more
  groups first in its page's Open in… menu: NASA Worldview: land (HLS Sentinel-2 and HLS Landsat 8 and 9 NDVI, with EVI
  and SAVI as hidden layers, over their reflectance; VIIRS NOAA-20 NDVI and EVI, 16 days) and Copernicus Browser: land
  (Sentinel-2 L2A NDVI and false colour, Landsat 8-9 L1 NDVI, Sentinel-3 SYNERGY NDVI of 1 day). Ids and first days from
  Worldview's wv.json and the Copernicus Browser's datasets index, checked 2027-01-01; the Worldview links are left out
  before their layers' first day (HLS Sentinel-2 2015-11-28, HLS Landsat 2013-04-11, VIIRS NOAA-20 2018-01-01). Other
  captures keep the menu as it was. L2B is "derived products" now (it holds LANDVI), not "water products".
- [x] 190. **One row of check boxes for the atmospheric corrections** (the user, 2027-01-01: "can we have checkmarks for all
  of the AC processors or seonmthing? or should we remove it and just have the processing setups? we need to rework this").
  Order processing and the basket had the Setup menu ("Standard: OC-SMART, MACHI and DPS, masked", the profiles, My setup)
  and an "Also with" row for the standard setup only. Now one row, Atmospheric corrections, a check box for every
  correction the processing offers (OC-SMART, MACHI, DPS, SREM, POLYMER, ACOLITE, Toybox; tooltips hypso-workflow's own
  text): the standard setup's three ticked at first, any of them can be left out; the ones without the permission ac_<method>
  greyed. The Setup menu keeps the profiles and My setup: choosing one ticks its corrections and locks the row ("from the
  profile matchups"); a profile with a correction someone may not use is greyed there with the permission it needs.
  Without choose_setup the default setup's corrections are locked (standard: its three, the others free, as the server takes
  them). L1C only greys the row. No correction ticked with L2 is refused in the form. The basket's units follow the ticks
  (captures × corrections). The HYPSO-1 note of the basket named SREM too (one text, `H1_NOTE`).
