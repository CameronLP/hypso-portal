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
35. **Security audit, automated, for a deployed portal**: a script (and a job in management) that checks a running portal from outside and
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
39. **Downloads from a local disk, not the network mount** (for the public portal): either (a) staging: an order is copied by a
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
     audit "process directly". Over the quota, cooldown or credits (`usage.OverAllocation`) it becomes a new request with the
     reason in its note and in the approvers' message; an approver starting a request over its person's allocation is asked
     and may start it anyway (`over: true`, audit "start ... over the allocation"), charged all the same; never one's own.
   - Left: the profile is always `standard` (a choice of profile needs profiles of their own, with 45); the basket picks
     captures from the servers' list only (captures processed here elsewhere are found by name).
44. **Allocation, metering and billing of processing and downloads** (the user, 2026-12-02: processing is a resource to allocate
   to people, and both processing and downloads may be sold). One usage ledger for both:
   - Metering: every processing run (captures x methods = processing units, and machine hours from the run's log) and every
     download (files, bytes, captures; orders by script and single files) is written to a usage table: who, when, what, units,
     and the request or order it belongs to.
   - Quota: per person (defaults in Management, Accounts, overrides per person, or per group/affiliation): processing units and
     download volume per day/week/month, captures per run, a cooldown between runs, runs at a time. Resets by itself.
   - Credits: a balance per person (or group/project) that admins grant or top up, with an expiry if wanted; a run or download
     costs credits by a price list (per processing unit by profile/method, per GB or per capture downloaded, free tiers); both
     limits apply: the quota as a rate limit, the credits as the budget. A cost estimate before a run or order, and a refusal (or
     a request for approval) when it is over.
   - Reports: usage per person, group and period in Management (tables, CSV), one's own usage and balance in the account page,
     and statements/invoices per period (PDF or HTML: lines from the ledger, prices, totals, reference numbers), with the ledger
     kept unchanged (corrections as new lines) so that statements can be reproduced.
   - Decided 2026-12-02: statements only, not invoices.
   - **Done 2026-12-02** (`portal/usage.py`, Management, Usage; Account, Usage; `#/statement/NAME/YYYY-MM`): the ledger (process,
     download, grant, refund, adjust; never changed), per person; quotas of processing units and GB downloaded in a rolling
     period, a cooldown between runs, own quotas per person; credits granted by admins, prices per processing unit and per GB
     (0: free, credits not checked); admins not limited. Processing is charged to the requester at start (captures not done yet
     x methods of `standard`), failed or cancelled captures given back; data files are metered as sent (bytes, also broken-off
     downloads and ranges; by session or download key; pictures not), refused with 402 (the site asks first with `?check`).
     Monthly statements to print (opening and closing balance, totals, lines, reference STMT-YYYYMM-NAME).
   - Left: groups or projects as payers; machine hours from the logs; a price list by method or per capture; captures per run
     and runs at a time; credit expiry; a cost estimate in the basket and the processing request before sending (with 45); over
     the allocation, a request for approval instead of a refusal (done with 43).
45. **One front door for orders and processing** (see the answer of 2026-12-02): a basket where each capture is either downloaded
   (processed products that exist) or processed (a profile chosen), with one checkout and one cost estimate (44): processed
   captures become an order, the rest a processing run (directly with `process` and within the allocation, else a processing
   request). Keep the two records (orders, requests) behind it; target requests (new acquisitions) stay apart.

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
