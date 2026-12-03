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
   the captures' own files. Same as item 10 of hypso-prod's `PLAN.md`.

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
   starts what the site asks for and does the background work, so the server starts nothing (step 3). Next: Starlette (4),
   Caddy in front (5), `app.js` as ES modules (6).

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
