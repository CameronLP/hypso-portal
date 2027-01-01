# HYPSO Data Portal

The website for HYPSO-1 and HYPSO-2 captures: home, explorer (map, 3D globe, timeline, filters), datasets, a page per capture
(overview with quick facts, downloads, quality, geometry, provenance, every L1 and L2 product with its variables and metadata),
orders and accounts. It also makes the analysis (figures, spectra, masks) that the capture pages show.

## Set up

The easy way is [hypso-prod](https://github.com/CameronLP/hypso-prod): its `setup.sh install` clones this repository, makes the
Python environment and the data folders. Nothing more is needed; use its `.venv`.

By itself (Python 3.11 or newer):

    git clone https://github.com/CameronLP/hypso-portal.git
    cd hypso-portal
    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python -m pytest tests

## Run

    .venv/bin/python -m portal.serve          # http://localhost:8123; Ctrl+C stops
    .venv/bin/python -m portal.serve --reload # starts again by itself when the server's code changes
    .venv/bin/python -m portal.serve --help   # other folders, port, login

(With hypso-prod: `../.venv/bin/python`.) The server answers this machine only. From another computer:

    ssh -L 8123:localhost:8123 <machine>      # then open http://localhost:8123

The server is a Starlette application under uvicorn (both in `requirements-web.txt`); the Python that runs it needs them
(hypso-prod's `.venv` has them). After an update of the site: reload the page with Ctrl+Shift+R; after an update of `portal/` (any `.py`): start the server again.

### In the background (keeps running after the terminal closes)

    nohup setsid .venv/bin/python -m portal.serve > portal.log 2>&1 < /dev/null &   # start; the log in portal.log
    .venv/bin/python -m portal.serve --status                                     # is it running? (its pid)
    .venv/bin/python -m portal.serve --stop                                       # stop it, and wait until it has ended

The server writes its process id to `serve-<port>.pid` next to the accounts database, and `--stop` ends the process named there
(it finishes the requests it is answering first). Give `--stop` the same `--port` and `--accounts` as the server. To restart,
stop it, then start it again. A server started by a version before `--stop` has no such file: stop that one with
`fuser -k 8123/tcp`. Don't stop it with `pkill -f portal.serve`: that name also matches the other portal jobs
(`portal.server_captures`, `portal.server_places`) and the shell that started them.

### Caddy in front (the way it runs on aulus2)

Caddy sends the site's own files itself, passes the rest to the server, and sends the files the server has checked (catalog,
reports, pictures, data files: ranges, ETag, gzip) when the server's answer names them (`X-Accel-Redirect`). The server then
moves to port 8124 and Caddy takes 8123, so the address and the ssh tunnel stay the same:

    nohup setsid .venv/bin/python -m portal.serve --port 8124 --behind-caddy > portal.log 2>&1 < /dev/null &
    nohup setsid .venv/bin/python -m portal.caddy run > caddy.log 2>&1 < /dev/null &     # writes <root>/portal/Caddyfile, starts Caddy
    .venv/bin/python -m portal.caddy status|stop
    .venv/bin/python -m portal.caddy file                                                # only print the Caddyfile

`caddy` is taken from `$HYPSO_CADDY`, the PATH, or hypso-prod's `bin/` (the official binary from caddyserver.com, one file).
Caddy sends files only from `library/`, `catalog/`, `reports/` and `site/`, never from `portal/` (the accounts); its admin
interface is a socket in `<root>/portal/`. With Caddy a data file is counted for the bytes asked for when it is handed over,
also when the download breaks off. Without `--behind-caddy` the server sends everything itself, as before.

### The worker (needed for rescans, requests and watched places)

The server starts nothing itself. What the site starts (rescans from Management, processing requests) and the background work
(following the requests that run, the rescans due every so many hours, telling people about new captures at their watched pins
and regions, the satellites' orbit elements every 6 hours, cleaning up old sessions and logs) is done by a second process, the worker. The server hands it jobs as small files
in `~/HYPSO/portal/outbox/`; the worker writes a heartbeat (`~/HYPSO/portal/worker.json`), and without one the site refuses to
start anything and says so on the Management pages.

    nohup setsid .venv/bin/python -m portal.worker > worker.log 2>&1 < /dev/null &   # start, detached
    .venv/bin/python -m portal.worker --status                                      # running? (pid, last heartbeat)
    .venv/bin/python -m portal.worker --stop                                        # stop it and wait

What the worker runs by itself (none of it is in cron; it checks every 5 minutes what is due, so nothing runs while the
worker is stopped): the places of the captures on each HYPSO server (Management, Jobs, every `fetch_every_1` / `fetch_every_2`
hours, 0: by hand; 24 since 2026-12-10), the library's usage (`library_every` hours), the check of the library's folders
(daily) and a part of the checksums each night. The list of the captures on the HYPSO servers (`portal.server_captures`,
seconds) has no schedule: start it on Management, Jobs ("List the captures on the HYPSO servers"), with "Rescan everything",
or from hypso-prod's `refresh.sh`.

The Queue and admin pages show the number of analysis pages and the captures being processed (their `.lock` files); both
walk the library on the network disk (about 5 s), so the server keeps the last values and makes them again in a thread
(pages every 10 minutes, locks every 20 s). A page never waits for the walk, except the first one after a restart.

One worker per data folder (a lock). It runs as the user that may start processing (hypso-prod's `run_request.sh`,
`queue.sh`); the server needs no such right. Stopped during a rescan, that rescan shows as failed and can be started again.

### The watchdog (a mail when the portal is down)

Neither the server nor the worker can report its own end. `portal.watchdog`, run by cron, checks both from outside: the
website's `/api/health` through Caddy, and the worker's heartbeat. A part that fails two checks in a row is down; the admins
are told once when something goes down and once when all is back, by mail sent directly (not through the worker's queue) to
those with e-mail notices on for the topic "The portal is down or back", and in every admin's Inbox (kind "Portal status").
State in `~/HYPSO/portal/watchdog.json`, output in `watchdog.log`. The crontab line (every 10 minutes):

    */10 * * * * cd ~/hypso_prod/hypso-portal && HYPSO_MAIL_CONFIG=$HOME/HYPSO/portal/mail.conf ~/hypso_prod/.venv/bin/python -m portal.watchdog >> ~/HYPSO/portal/watchdog.log 2>&1

`--url` (or `HYPSO_PORTAL_LOCAL`) is the website as visitors reach it (default `http://127.0.0.1:8123`, Caddy).

## What it shows, and what makes it

| Files (in `~/HYPSO`) | Made by |
|---|---|
| `catalog/` (captures, datasets, outlines) | `hypso-workflow-catalog index <index.yaml>` (hypso-workflow) |
| `reports/<profile>/<capture>/` analysis pages | `python -m portal.reports [--dataset D] [--capture C ...] [--limit N]`, 2 to 6 minutes per capture, about 3 GB of memory |
| `reports/<profile>/<capture>/*.webp` the figures for the website (lossless, beside the PNGs, which stay for papers) | `portal.reports` makes them; for older pages once `python -m portal.webp [--workers N]` |
| `reports/facts.json` quick facts | `python -m portal.facts`, seconds per capture |
| `reports/places.json` place names | `python -m portal.places`, from Nominatim, one request per second and each place once |
| `reports/sites.json` matchup sites, tags | `python -m portal.sites <hypso-calval>/configs/sites.yaml` |
| `reports/swaths/`, `swaths.json` RGBs of the products as recorded | `python -m portal.swaths`, seconds per capture |
| `reports/server_captures.json` captures on the HYPSO servers, for requests | `python -m portal.server_captures`, seconds, needs hypso-workflow |
| `reports/provenance.json` software of each product, AC release tags | `python -m portal.provenance [--releases FILE]`, seconds per capture |
| `reports/positions.json` captures away from their target (Administration, Status) | `python -m portal.build.positions`, seconds; after each capture by itself |
| `reports/validation.json`, `reports/validation/<capture>.json` (and `.matchups.csv`, `.spectra.csv`), `reports/validation/report/`, `reports/validation/tables/` matchups with in-situ measurements and their analysis (Validation page) | `python -m portal.build.validation`, seconds per capture; after each capture by itself |
| `portal/accounts.sqlite` accounts | `python -m portal.accounts` |

**AC release tags**: each L2 file shows which release of its method made it (capture page, Files; filter "AC release" in
Explore). The names come from `ac_releases.yaml` beside `reports/` (or `$HYPSO_AC_RELEASES`, or `--releases`), which maps a
commit of OC-SMART, POLYMER or ACOLITE to a name such as `2026.12`; MACHI and DPS take the hypso-package version. A commit
without a name shows as "untagged (commit)", and a changed checkout adds "(modified)". After adding a name, run
`portal.provenance` again.

**Validation** (TODO 174): the portal keeps a matchup table of its own, `~/HYPSO/portal/matchups` (tables in `tables/`:
CSV, Parquet, SQLite), apart from the cal/val datasets' tables. It is a hypso-calval dataset on the library
(`datasets/portal_matchups/calval.yaml` of hypso-prod, or `$HYPSO_PORTAL_MATCHUPS`): every library capture at an
AERONET-OC or WATERHYPERNET site is matched with hypso-calval's `match_capture` and its calval window, the settings of
the `aoc_matchups` and `hypernets_matchups` datasets; again when its L2A files change (`done.json`). The pairs and
statistics are hypso-analysis's (`data.pairs` with its default filters, `statistics.metrics_by_band`, `by_site`).
Methods compared: OC-SMART and toybox. To add one, list it in that dataset's `profile.yaml` and run
`python -m portal.build.validation` (the captures with it are matched again); PACE OCI and OLCI rows come with
`pace.enabled`, `olci.enabled` in its `calval.yaml`. The worker runs it after each processed capture, Administration's
rescans as "Matchups with in-situ measurements". Pages: Validation (`#/validation`, per site `#/validation/<site>`) and
each capture's "In-situ matchups" (its matchups, or why it has none).

The Validation page's Analysis view (`#/validation?view=analysis&ref=aeronet_oc|hypernets`) is hypso-analysis' report
(`make_report`, as for the papers: MdSA, bias and offset by band, over bands, pooled scatter, errors, Bland-Altman,
residuals, sites, with their tables), made against each network into `reports/validation/report/<network>/` whenever
the statistics are (`--no-report` leaves it out; about 30 s a network). Against AERONET-OC it adds the optical water
types (pyOWT through hypso-analysis' `owt="auto"`: by type, agreement with in-situ, types by site); against WATERHYPERNET
the comparison on HYPSO's own bands (hypso-analysis' `hypernets.make_all`, into `report/hypernets/hyperspectral/`: MdSA
and bias per HYPSO band, the summary figures, one figure per matchup shown on the capture's In-situ matchups).

Downloads: the whole matchup table, `reports/validation/tables/` (matchups and spectra, CSV and Parquet: copies of the
table's own files), on the Validation page; each capture's own rows, `reports/validation/<capture>.matchups.csv` and
`.spectra.csv`, on its In-situ matchups. Those also show the in-situ record: time, geometry, the f/Q chlorophyll and wind,
for AERONET-OC the aerosol optical depth (with an Ångström exponent computed from it, 443/865 nm) and a link to the day's
AERONET-OC data, for WATERHYPERNET the instrument, records passing and the sky check; and the water type of each spectrum.

AERONET-OC's answers are kept by hypso-calval (`<shared>/aeronet`), its "no data" ones too, so a capture matched before
AERONET-OC published its day stays without a matchup. Its In-situ matchups part then offers **Look again** to admins and
the permission insitu: the worker runs `python -m portal.build.validation --capture NAME --fresh` (AERONET-OC asked
again). The same by hand on the server for any captures.

Only the catalog is required; what else is missing is simply not shown. Run the commands again after new captures: each does
only what is new. `refresh.sh` of hypso-prod does all of it while the processing queue runs. Only files that the catalog lists
can be downloaded. Everything is bundled; only the base maps of others (OpenStreetMap, OpenTopoMap, NASA) need the internet.

## Demo without a server

`python -m portal.demo OUT [--analysis N] [--zip] [--lossy Q] [--map-only]` writes a static copy for any web server that only serves files: the site, the
catalog of processed captures, the pictures, and the analysis of the N newest captures that have one. No NetCDF or CSV files,
accounts or server lists; paths are taken out, and it refuses to finish when any are found. What is copied becomes public where it is put.

`--view-only` makes HYPSO Viewer, a copy for looking only: map, gallery, datasets and capture pages with their pictures and
analysis, but no accounts, basket, orders, requests or downloads (those pages lead back home, and the download lists say why).
It needs no portal server or worker: any web server that serves files will do. `--analysis 999` includes the analysis of every
capture; `--newest N` keeps only the N newest captures (for a quick test); `--values all` (or fields such as `chl_*`) the values
under the mouse. A `README.txt` in the folder says how to put it on a web server. Copy the whole folder as it is.

### HYPSO Viewer: make, update, package

The viewer is always made from the current portal: its site (`site/` of this checkout) and the data of the library.

```sh
scripts/viewer_sync.sh            # makes ~/demo_build/hypso-viewer, or brings it up to the current portal (only what changed)
scripts/viewer_container.sh       # the same update first, then a Caddy image (scripts/viewer.Containerfile), served on :8080
```

`viewer_sync.sh` reads `~/HYPSO/portal/viewer.conf` (sh variables, all optional): `COPY` (the folder), `OPTIONS` (default
`--analysis 999 --map-only --values all --name hypso-viewer`), `DEST` (an rsync target to upload to afterwards) and
`CONTAINER=1` (also package it). Run it after changes to the site or the library that the viewer should have.

A second viewer with only some datasets' captures (`--datasets`: their captures, and only these datasets listed) has a
configuration of its own, `VIEWER_CONF`. The validation sites, for example:

```sh
cat > ~/HYPSO/portal/viewer_validation.conf <<'X'
COPY=$HOME/demo_build/hypso-validation
OPTIONS="--analysis 999 --map-only --values all --datasets aoc_matchups,hypernets_matchups --name hypso-validation"
X
VIEWER_CONF=~/HYPSO/portal/viewer_validation.conf scripts/viewer_sync.sh
```

Its folders are those of the library, so they can be compared and copied one to one:

| In the viewer | In prod |
|---|---|
| `files/YYYY/YYYY_MM/<capture>/images/` (thumb, map, rgb) | `~/HYPSO/library/captures/YYYY/YYYY_MM/<capture>/images/` |
| `swaths/YYYY/YYYY_MM/<capture>/` (north-up pictures, values) | `~/HYPSO/reports/swaths/library/YYYY/YYYY_MM/<capture>/` |
| `reports/YYYY/YYYY_MM/<capture>/` (analysis pages) | `~/HYPSO/reports/library/YYYY/YYYY_MM/<capture>/` |

Pictures and values only, straight from prod (no NetCDF, logs or CSV); a copied file keeps its time, as with the sync script,
so the two do not copy each other's files again:

```sh
V=~/demo_build/hypso-viewer
rsync -a --delete --prune-empty-dirs \
  --include='*/' --include='**/images/thumb.webp' --include='**/images/map.webp' --include='**/images/rgb.webp' --exclude='*' \
  ~/HYPSO/library/captures/  $V/files/
rsync -a --delete --prune-empty-dirs \
  --include='*/' --include='*_map.webp' --include='*_map.v.png' --exclude='*' \
  ~/HYPSO/reports/swaths/library/  $V/swaths/
```

These refresh pictures only. New captures appear, and analysis pages change, only with `viewer_sync.sh`: it writes the viewer's
catalog (only processed captures, without folders), and rewrites each analysis page (no download lists, WebP figures). Plain
rsync also brings pictures of captures the catalog has as not processed; they stay unused.

Elsewhere (a laptop, a web server), one command updates the viewer there from the internal portal: it runs `viewer_sync.sh`
on the portal's machine over SSH (a key, no password prompt), then pulls the copy, only what changed:

```sh
scripts/viewer_pull.sh <portal machine> [~/hypso-viewer]          # IMAGE=1: then the Caddy image too (ENGINE=docker for Docker)
podman run -d -p 8080:8080 hypso-viewer                            # http://localhost:8080/
```

`PORTAL` and `COPY` give hypso-portal and the copy on the portal's machine (defaults `hypso_prod/hypso-portal` and
`demo_build/hypso-viewer`, from the home folder there). A sync already running there is waited for.

The site says on its About page and in the footer that it was created using an LLM.

## Accounts

By invitation; looking needs none unless the server runs with `--require-login`. There are two kinds of account, user and
admin; what a user may do is only its permissions: view, download, order, request, datasets (make them), feature (choose the
front page's featured captures), publish (datasets for everyone), approve_processing, approve_target, start_processing, process
(directly, without approval, through the queue; see below), process_now (also at once beside the queue, and the Urgent priority),
choose_setup (choose the processing setup; without it the default setup of Administration, Processing is used), reprocess (without it,
captures processed here or with a failed step are not offered in Capture processing, and the server refuses them for direct
processing and when one's own failed request is started again; a request for an approver is still possible; queue and admin
include it), experimental, queue, setups (add, change and delete processing
profiles), and admin (everything, including managing accounts; an account with it is an admin). On 2026-12-07 urgent became
process_now and the accounts were moved once so nobody lost anything: process also gave process_now and choose_setup, request also
choose_setup (the option perm_split in the accounts database marks it as done). There are no roles or templates: each permission is ticked on its own. A new account gets view and download
unless others are given. Signed-in users see their own permissions on their account page, and may ask for more there; an admin
answers by ticking the ones to give (admin itself cannot be asked for). Names may have capitals and are kept as given; the same
name in other capitals is the same account. Visitors without an account may download unless the server runs with `--visitors view`
(or `--require-login`): without one of these a user with view only has to sign out to download.

    python -m portal.accounts invite NAME [--permissions PERM ...]      # default view download; prints a one-time link to give to that person
    python -m portal.accounts list
    python -m portal.accounts disable|enable|reset NAME
    python -m portal.accounts approver NAME [processing] [target]        # who is told of requests and approves or denies them
    python -m portal.accounts permissions NAME [PERM ... | +PERM -PERM]  # show or set what someone may do
    python -m portal.accounts keys [NAME]                                # API keys (docs/API_KEYS.md); key, key-account, rotate-key, revoke-key

Atmospheric corrections (TODO 171): OC-SMART, MACHI, DPS and SREM for everyone who may request or process; POLYMER, ACOLITE
and toybox each need their permission (ac_polymer, ac_acolite, ac_toybox), checked by the server whatever the setup, except the
admins' default setup. The request forms (Order processing, the basket) have one row of check boxes, Atmospheric corrections,
one for each correction (TODO 190): the standard setup's ticked at first, the ones without the permission greyed; a profile
or My setup ticks its own and locks the row, and a profile with a correction someone may not use is greyed in the Setup menu.
Without the permission choose_setup the standard three stay ticked and the others can be added. The library reprocess
(Administration, Processing) can be narrowed to a dataset, to products made before a day, and to corrections made with an older
version than the library's newest product of that correction (`reports/provenance.json`).
Toybox (TODO 175, experimental) and SREM are offered once the production hypso-workflow lists them in its setup options.

API keys (docs/API_KEYS.md): an admin gives a key to an account, or to a new account that has keys only (no password, no
e-mail address), in Administration, API keys or with the commands above. The key stands for its account (permissions, quotas)
on the API for scripts (`/api/v1/`, docs/API.md, OpenAPI at `/api/v1/openapi.json`, a client in `clients/hypso_api.py`), on the
file downloads and on the website's sign-in. Only its hash is kept; keys expire, rotate and can be revoked.

Management, Log (admins): the steps of every capture, the jobs with the end of their logs, and what people did, with CSV. Under Settings there: switch off
recording what people do, and automatic deletion (what people did 180 days at first; the rest is kept until a number of days is set). Management, Accounts:
switch downloads by script (curl) on or off; a script of a signed-in person carries a key for its captures, valid for 7 days, so it also
works with `--require-login` and `--visitors view`.

Words used on the site: the **basket** (`#/basket`) is the one front door for captures chosen in Explore: those processed are
downloaded, the others processed. It is one column: the captures (tick to take out or keep, Undo after every removal), then
Download (which files: Level 1 and a method × L2A, L2B, Extras grid, with other versions such as direct
georeferencing added on request) and Process. An **order** is files of processed captures to download (a script or a list of
links; Save and Saved orders in the basket's bar); nobody approves it. **My requests** (`#/requests`) lists what one sent. A **request** is something a person approves: processing of captures,
or a target to capture. **Process captures** starts processing directly, without a request (permission process).

Requests are managed under Requests in the account of who approves that kind (admins: all). Approving a processing request: approve only (start it later from the request), queue it (hypso-prod's `queue.sh`, after the
jobs that wait), or run it now beside the queue (at most 10 captures, one request at a time, 26 GB of memory free). Only admins,
and approvers of processing with the privilege "start processing", can start anything. Requests are processed with the profile
`standard` (OC-SMART, MACHI and DPS, masked), whatever methods were ticked; their captures come into the dataset "Requested
captures". A request's folder is `<root>/requests/<number>`; its status follows the run and the person is told.
Process up to (on the request forms): L2 (the default, with the setup's atmospheric corrections) or L1C only (calibrated
top-of-atmosphere reflectance, no correction; one unit a capture). It goes into the request's workflow.yaml as
hypso-workflow's `processing.up_to`; a later L2 run keeps that L1C and adds the corrections.
Georeferencing (on the request forms, beside Process up to): Auto (the indirect georeferencing when the capture server has
it, else direct), Indirect only (a capture without it fails, Retry Recommended once the server has it; an L1C made here with
direct positions is made again, with its corrections) or Direct (from position and attitude only). The form starts at the
library's default (hypso-workflow `DEFAULT_GEOREFERENCING`, from its schema options; now Auto). Files of the default's kind
have plain names; the other kind gets it in their names and sits beside them (now `.direct`; `.indirect` if the default
becomes direct). The choice goes into the request and its workflow.yaml as hypso-workflow's `processing.georeferencing`
always, so a later change of the default never changes what a request asked; a request without it (older ones) gets the
library's default. The check of what is already done follows it. Both makes the default's files and the other kind
beside them in one run (hypso-workflow `georeferencing: both`; once only when auto had to fall back to direct), charged
twice. File lists (Data Downloads, product views) show the georeferencing as a tag beside the name (Direct), not in it.
Pictures, maps and facts are placed with the L1C a capture's images/ were made from (`variants.main_l1c`: else the
plain one, else the shortest name), so a capture with only `.direct` files gets them too.
Direct and indirect side by side (TODO 164): a capture processed both ways (Both, or Direct beside an indirect run) has
a version of each kind. hypso-workflow makes `images/<kind>/` and lists the version in the record (`hypso:versions`) and
in `captures.json` (`versions`: corners, georeferencing, footprint). The builds (`variants.versions`) make the main
version as before and the other into `<reports>/swaths/.../<capture>/<kind>/`, with a `geo` entry in swaths.json,
renders.json, facts.json and stats.json; the server serves `swaths/<ds>/<capture>/<kind>/<file>`. One setting,
Georeferencing shown (Explore's View pane, and a select among the capture page's tools when it has both), says which kind the pages
show: `core.applyGeo` swaps each capture's corners, outline, facts and pictures to that version (or back), so the
other pages need no change. Captures without it show their own, with a badge; Explore's Georeferencing filter has
With both versions. The capture page's Overview names both kinds and which one is shown.

With the permission process (given on top, like publish; admins have it) the page becomes Process captures: the captures are
queued (or run now, with the same limits) at once, without anybody approving. Within one's allocation (Usage, below) this is kept as
a request of that person, approved and started by them, and recorded in the log; they can take it out of the queue or start it
again after a failure. Over the allocation it becomes an ordinary request (a reason is then needed), and who approves is told
why; when they start it, they are asked whether to start it over the person's allocation, which is then charged all the same.

Usage (Management, Usage): every processing run and every data file downloaded is recorded in a ledger, per person: processing
units (captures not processed yet x the methods of the profile, or x 1 up to L1C), counted for whoever asked when the run starts, captures that
fail or are taken out of the queue given back; downloads by bytes sent (by a session or a script's key; pictures are not counted;
visitors as "(visitor)"). At first nothing is limited. Processing and downloads have separate quotas, each with its own
period: processing units in the processing period, with a wait between two runs of a person; GB of data files in the download
period. Admins set the defaults and own quotas per person; admins are not limited, visitors have no download quota. Over the
processing quota a run is refused (or, started directly, becomes a request); over the download quota a data file is answered
with 402 (scripts use `curl -f`, so they stop). Everyone sees their own use against both quotas under Account, Usage. Lines are
never changed.

Pins and regions of interest: points, rectangles and polygons drawn on the maps (Explore, side bar, Places; a right click on
any map offers to set a pin), with a name, colour and note, listed under Account, Pins and regions (a map to draw and change them, links to Explore, CSV, GeoJSON import and export).
They are listed by name everywhere (side bar, menus). In Places each is one row as the cal/val sites are: its colour, name, where
(a pin) or kind and size (a region), the number of captures whose footprint covers it (a click: only those) and ✎ to change it;
a click on the row goes there. In view only (kept) lists those on the map as it is; past 10 of a kind, a filter by name or note.
Explore filters by them (Filters, Over a pin or region: captures whose footprint covers the pin or overlaps the region).
Account, Places lists **new captures at your places**: captures within 50 km of a pin or over a region that you have not marked
as seen, processed or still only on the servers. From there an order (processed captures, to the basket) or a request (the
others, with the captures already chosen) is drafted for you to check and send.

Explore's left side bar has four tabs: Captures (the filters), Look (how the map looks: Captures, Map,
Interaction), Tools (Timeline, Mosaic, HYPSO now, the gallery's settings) and Places (pins, regions, cal/val sites). Each setting
has one home; the Layers menu links to the ones set elsewhere, and the ⚙ buttons open theirs. Find a setting, at the top of Look and
Tools, lists the settings matching a word with where each is (tab › section › group) and goes to the one clicked.
Explore opens where it was left, in this browser (localStorage `hypso.exploreView`, per dataset view): the map's
position and the open capture, when the address asks for nothing else (a link with a position, a capture, a place or
filters wins). Each left tab keeps how far it was scrolled (`hypso.exploreScroll`). Tools, Map view, Reset the view: all
the captures found, nothing open, north up. "Show in Explore" (`#/captures?at=<capture>`) opens that capture.

Map options (Look, in Explore's side bar): what to show zoomed out (dots, numbers, a heatmap, any of them together, or nothing, and
whether to hide them while a capture is chosen) and the opacity of the outlines. The
gallery (slide show) can show all outlines, only the current one or none, labels and lines on arrival or all along, and keeps
several captures shown at once from overlapping.
Explore opens with the opened capture's picture (Look, Captures, Opened, Picture); the right side bar (captures and details) stays closed until a
capture is selected and closes again when it is deselected (Look, Interaction: "captures side bar only while one is open").
Its list shows the captures as tiles (the product's picture; "No <product>" on those without it) or as lines (a 34 px square with the
capture's RGB thumbnail, greyed when it lacks the product, which the tooltip names; an empty square when it has no picture).

Links: the address of Explore says what is shown, so that it can be shared: the filters (a dataset as `dataset=` or
`#/datasets/<name>`; a dataset of users as `#/user/<owner>/<name in small letters, words joined by ->`, or `set=<id>` when its
owner has two of that name; old `set=` links still work and are rewritten), the opened capture (`open=`) and where the map is
(`at=lat,lon,zoom[,bearing,pitch]`); the link button of the top bar copies it. A link with `at` opens there instead of fitting
the map to the captures. A link to a dataset of users that one may not see says so in the yellow bar (signed out: sign in).

Capture targets (Explore, Places, Capture targets; also in the Layers menu): the targets captured in the last 90, 180 (at
first) or 365 days, worked out in the browser from `reports/server_places.json` (every capture on the HYPSO servers, with the
point it was aimed at; Management, Jobs, Places of the captures). A target is placed at its latest capture's point. Leave out
bad pointing (on at first) drops captures processed here whose centre lies more than 100 km from that point, and those with
an off-nadir angle over 80°; a target with only such captures is not shown. Its list is a Go to card like the cal/val sites;
the count filters Explore to its captures here. No file from git.ntnu.no is needed.

Explore's Layers menu (top bar) starts with Base map: the base map and the shape (globe, flat, north or south polar), the
same choices as Look, Map, kept in step; then the layers on the map and the shortcuts to what is set elsewhere. Explore has no
base-map button on the map; the capture page and the front page, which have no Layers menu, keep theirs.

Polar view (Look, Map, Shape: North polar or South polar; also Places, North pole and South pole): the globe straight down over
the pole, the pole in the middle. A drag turns the map about the pole, the wheel and the zoom buttons zoom about it. It is for
the overview: zoomed in further, or on opening a capture or Go to, it gives way to the usual globe. MapLibre keeps the centre
within 85.05°, so the centre stays there and padding moves the pole to the middle (`polarView` in maps.js); past 85.05° no tile
reaches, so over Antarctica a disc of the base map's land colour covers that gap. Kept over a reload.

Select (the button beside the map's views, map only): a click or tap adds a capture or takes it out, a drag adds all in a box,
Alt (Option) and a drag takes them out (the box turns red); a bar on the map says so while it is on, with Done (or Esc).

Timeline playing (its settings in Tools, Timeline; the ⚙ on the timeline opens them): a switch says what Play moves, captures (one by one in time, from the cursor or from the start) or the
period (the chosen one moves through time; greyed out until one is chosen), whether or not a cursor is set. "in view" (on at
first) steps only through the captures the map shows now, the map staying where it is; "loop" starts again at the end.

Look, Captures, is in groups by what a capture is, after Pictures (opacity, captures without the product): Opened (the one
whose Details are open: its picture, on at first, and its outline and colour, yellow at first), Selected (Explore only, the ticked ones: outline and colour, light blue at first, and a tint, never in a
mosaic), Pointed at (outline, colour, name and picture), Other captures (Only near the middle of the map: only
those whose middle lies within a circle around the map's middle are drawn (Circle radius: a slider, 50 to 3,000 km, logarithmic, its value shown beside its name), a dashed ring shows it and it
follows the map, the opened and selected ones always, the lists and counts unchanged, off at first; their pictures, at most
40 nearest the middle, off at first; outlines, colour, opacity, shading, pins, dense areas) and Zoomed out (dots, numbers, heatmap).

Mosaics (Explore, the Tools tab of the left side bar; nothing of it is on the map): the pictures of the product in the top bar
from the selected captures, stacked. The mosaic is the selection: select captures to put them in (tick them in the list,
Ctrl/Cmd-click on the map or in explode view, a box in Select mode), untick them to take them out; it changes at once, and
while it is on the selection is kept over a reload. New ones go on top. The Stack lists them, the top one first, as the right
side bar's list: drag to reorder, to the top, out of the mosaic (unselects it), and its tick shows or hides one without losing
its place; Sort by On top orders them by the rule (best, clearest, most water, newest, oldest). Those in view are drawn, up to
100. Clicking a capture anywhere (the map, explode view, the gallery, the lists, the Stack) only opens it: Details, and its
row in the Stack is marked; on the map it lies where the Stack puts it. While it is on, the Picture and Pictures boxes of Look, Captures are greyed out (turned off, back to what was set), and the two outline switches (selected captures'
and other captures' outlines, the same in Look and in Tools, Mosaic) have the mosaic's own values, both off at first; turned
off, the usual ones are back. Leave out: pixels left out by the
masks (cloud, corrupted, saturated, land, water: neither land nor cloud; the pictures under them show there). Land (map) and water (map) leave out by OpenStreetMap's coast instead of the capture's own land mask (the ground classifier's):
portal.build.coast burns OSM's land polygons (osmdata.openstreetmap.de, land-polygons-split-4326, as a GeoPackage in
~/HYPSO/ancillary/osm_land, about 1 GB) into every capture's masks as the signed distance to the coast, and a coast margin
(-30 to +30 pixels) moves the coast for captures placed a little off. It is only as good as a capture's georeferencing;
captures without it yet are left as they are. refresh.sh runs it after portal.renders. The selected captures are never tinted blue in a mosaic; elsewhere it is set in Look, Captures, Selected. Export: the pixel size in ground metres (empty: the finest picture's own), the area (the view, all captures of
the mosaic, or a region of interest), a cap in megapixels, and for the PNG the base map (the screen as shown, never with the dots, their numbers, the heatmap, the HYPSO orbit and satellite or the night side; place names and grid on, your places and the cal/val sites off, and outlines off at first, each with its own switch) and the caption
with the colour scale, each on or off. The size of the file is said before saving. PNG: from the pictures themselves,
transparent where none. GeoTIFF (EPSG:3857): the product's values (float32) or RGB (uint16), and a band saying which capture
each pixel is from, the captures listed in its metadata. Both are views of the map pictures (nearest pixel, values as the
pictures hold them, about 3 significant digits), not products: for analysis, order the products.
Signed in they are kept in the account (up to 200) and can be watched: a message in the inbox when a capture new to the
catalog covers one (checked when `catalog/footprints.json` changes). Without an account they are kept in the browser.

Users with the datasets permission can make datasets of captures: private, shared with named people (to look, or to add and remove captures), and with the
privilege "publish datasets" (admins have it) visible to everyone.
Every account has Favourites (the hearts); it cannot be renamed or deleted. The datasets of hypso-prod are separate and are not changed here.

The first admin is made with `invite NAME --permissions admin`. Admins have a management page (from their account): invite,
disable, reset, expire and remove accounts, edit their details and permissions, force password resets (one account, all users,
all admins, or everyone); rescans (library, server lists, sites, places, facts, RGBs,
a few analysis pages) and the state of the processing. Rescans only read and describe; they never start processing. What admins
do is logged.

A banner for everyone at the top of every page (Management, Status, Banner; plain text, at most 500 characters; empty: none),
for example where a temporary server runs. It is kept in `banner.txt` beside the accounts database, not in the code, and
changes without a restart.

Processing queue (`#/queue`, permission queue): pause after the job, pause after the capture (`queue.sh pause-after`: hypso-workflow starts no further capture, the job stays in the queue with its other captures), stop (the job shows as stopped and can be resumed or taken out), resume; the page reads the queue again every 10 seconds (and Refresh); one sheet of jobs with tabs (in the queue, done, taken out, all) and the chosen job's details and buttons in a panel beside it; a waiting job moves Next, Up, Down or Last (the job files
swap the start of their names, which queue.sh goes by; the running job is never renamed) or is taken out; done and taken-out
jobs can be removed from their lists (moved to `queue/forgotten/`). Management, Status only links to it. One page for
everyone who may submit processing: with the permission queue it shows who asked for and who queued each job (kept in
`requests/N/started_by`), its captures and setup, a download of its files (job file, workflow.yaml without lines that look
like credentials, request setup, captures.txt), done and taken-out jobs and the datasets' runs; without it, the order of the
waiting jobs, one's own requests in full and others' without who or which captures, and one's own waiting request can be
taken out. Finished requests can be hidden from My requests (each person) and from Processing requests (who answers them),
and shown again; nothing is deleted by hiding.
Failed captures (tab of who holds the permission queue, `/api/queue/failed`): every capture of the library with a failed step now (its state.json), why and whether trying again can help (portal.common.failures), and the latest processing request it was in. Ticked captures (or one, from its panel) are processed again by `queue/again`: a new request queued at once per request they were last in, with its data (setup, methods, options), and one with the default setup for those in no request; also while that request still runs.
The Retry verdict (Recommended, Unclear, Not recommended) leaves out steps that failed only because an earlier one did. No position: Recommended only for a capture at most 30 days old (the server may still add the indirect georeferencing), Unclear after. An L1A in the old format (rad_matrix, spec_coeffs, no wavelengths; old HYPSO-1 files) is Recommended: hypso-package reads it since 2026-12-11 (PR #110); one lacking part of its metadata is Unclear. When a capture folder has no products yet, its satellite is read from the input L1A's instrument attribute.
A retry always fetches again (the L1A when missing, and the indirect georeferencing the server added since) and reruns every failed step. Its Georeferencing (in the side bar of the tab, for the ticked captures and for Process again of one) is As in their request by default, or Auto, Indirect only or Direct for all of them (`georeferencing` of `/api/queue/again`). For captures that failed for want of a file on the capture server (no L1A, or no position without indirect georeferencing), the tab asks the server again (HEAD, answers kept 30 minutes): Retry is Recommended only when the server has it now, else Not recommended, with the time of the check.

A processing request shows its progress (done, being processed, a step failed, waiting; a capture is done when
hypso-workflow wrote its step `finished` in this run, and the older rule, a record after the products, holds only for
state files from before 2026-12-10, `runs.FINISHED_SINCE`, since a record is written after each product), a table of its
captures with links once they are in the catalog, and the log of its run (`GET /api/requests/N/log`: its person, or who has queue or
start_processing). It may ask for the analysis pages of its captures afterwards (pages): the worker makes them when the
request has ended, one request at a time and only with enough free memory, and tells the person.

Permissions are edited as grouped chips (Data, Processing, Approving, Datasets and front page, Running the portal) and
saved with a Save button; admin includes everything.

Processing setups (`#/setups`): every profile with its methods and what uses it (datasets, unfinished requests). With the
permission setups: new ones (Processing setup page), and changing or deleting those nothing uses; the old text goes to
`profiles/.old/`, and standard is never deleted.

For other machines put https in front of the server and add `--host ADDRESS --behind-https`.

Captures with only raw data here (the highest level below L1C: L1A only, or no product at all) are found with Explore's
Captures, Products, Highest level: "Below L1C: to process again" (`top=below` in the link), and the same choice under Level
here in Capture processing; to process them again, select them and order processing from the basket, or pick them in
Capture processing.

Captures of one request processed at once: an admin setting in Administration, Processing ("Captures processed at once",
1 to 4, 1 at first; option `request_workers`). The portal writes it into each request's `workflow.yaml` (`processing:
workers:`), and hypso-prod's `run_request.sh` no longer forces one; it applies from the next request written. Each worker
needs 7 to 11 GB, so Process now asks for 10 GB more free memory per further worker; OC-SMART still runs one capture at a
time per installation (hypso-prod PERFORMANCE.md), so more than 2 or 3 gains little.

Library reprocess (Administration, Processing; `portal/web/reprocess.py`, hypso-prod `REPROCESS_PLAN.md`): Estimate reads
every capture's `state.json` and shows how many have something to redo and how long it takes with 1 to 4 captures at once
(the library's own median step times; OC-SMART one at a time). What is redone (L1C only, up to L2A, everything) and
which corrections are chosen there, and the Georeferencing (Auto, Indirect only: those without it fail, an L1C made direct
is made again; Direct; the form starts at the library's default; a choice of the other kind makes labelled variants beside
the products (now `.direct`), and a capture's labelled variants keep their kind whatever is chosen;
`processing.georeferencing` in its workflow.yaml); the estimate follows (`/api/admin/reprocess/plan?up_to=&methods=`). Start writes `~/HYPSO/reprocess/<N>/` and a queue job after
every other job; each capture is processed again with what it has now and its products are replaced in place, under the
same names, with no copy of the old files kept (products outside the chosen levels and corrections are not touched; with
Georeferencing of the other kind only its labelled variants are replaced, the plain files stay; with Indirect only, a capture
without the indirect georeferencing keeps its old files but is listed as failed). While it runs the
card shows its state (running, waiting for other jobs, paused), captures done of all, failed, the rate (last 6 hours and
since the start), the estimated end, the captures being processed and recent failed steps, read again every 30 s (the
server reads the captures' state at most once a minute); Pause the queue after the capture, Resume the queue and Stop the
reprocess (the captures done keep their new products). Requests go first: it stops between captures whenever another job
is queued. `GET /api/admin/reprocess`, `GET /api/admin/reprocess/plan`, `POST /api/admin/reprocess` (start with workers,
stop with id).

Capture processing keeps Processed here current while it is open: it asks for the open requests every 30 s, and when one
changed (a capture done, a request ended) it loads the catalog again until it was rebuilt (at most 10 minutes), then
redraws. The column is hidden while Only captures not processed is on and none of the listed captures is in a request (it
would be empty); it is back when that is off.

## Security

- Passwords: each person chooses their own on the page of a one-time link (an invitation, a mailed reset); nobody else sees
  it, it is never mailed or logged, and admins can only clear it (`force_reset`, which also ends sessions and links). 10 to
  200 characters. Kept as scrypt (N = 2^15, r = 8, p = 1, 32 bytes) with a 16-byte random salt per password; a check takes as
  long for an unknown name (`check_password`), comparisons in constant time.
- Sessions: `secrets.token_urlsafe(32)` in a cookie `HttpOnly; SameSite=Strict` (`Secure` with `--behind-https`), 30 days;
  only the SHA-256 of the token is stored. A new password, a reset, disabling, expiry or removal end all of an account's sessions.
- One-time links (invitation 7 days, sign-in 30 minutes, reset 2 hours, address 48 hours) and download keys (7 days) are
  stored as SHA-256 only. Sign-in failures: 5 per name or 20 per network address in 15 minutes pause signing in (in memory).
- Requests: POST only from the site's own pages (the Origin must match the Host, JSON bodies only, at most 1 MiB); security
  headers and a content security policy on every answer (`portal.common.security`), no inline scripts, no framing.
- Files: `accounts.sqlite` is owner-only (0600, its folder 0700) and Caddy knows only the library, catalog, reports and site
  folders, never `portal/`.
- User accounts expire (`account_days`, 365 at first; a notice 14 days before); admins' do not.
- Not yet: a second factor. Without https (`auto_https off` and plain HTTP on :8123, as on the lab machine now) passwords and
  session cookies cross the network readable: the About page says so to visitors on http.

## Mail

The accounts put mail in a queue (table `mails` of the accounts database) and the worker sends it every few seconds, so a slow
mail server never holds up a page. What is mailed: invitations (when an admin gives an address), the link to confirm an address
(Account, Settings), a forgotten password, sign-in links (below), and notices for those who switch them on (requests, watched
places) to a confirmed address. Limits: 300 messages a day in all, 5 an hour to one address, failed ones tried again 5 times,
the record kept 90 days. No mail server set: nothing is sent, each message is saved as a file in `<root>/portal/mail/` (readable
by its owner only), and the site leaves out "Forgot your password?"; invitations and resets then go by the links that
Management and `python -m portal.accounts invite|reset NAME` print, as before.

The settings come from the environment or from a file named by `HYPSO_MAIL_CONFIG` (`KEY=VALUE` lines; `chmod 600`, never in a
repository): `HYPSO_PORTAL_URL` (the address people use, for the links), `HYPSO_MAIL_HOST`, `HYPSO_MAIL_PORT`,
`HYPSO_MAIL_SECURITY` (starttls, ssl, or none for a relay in the same network), `HYPSO_MAIL_USER` and `HYPSO_MAIL_PASSWORD` if
the server asks for a login, `HYPSO_MAIL_FROM` and `HYPSO_MAIL_REPLY_TO` (where answers go, e.g. the person who looks after the
portal). Both the server and the worker need the same settings. Check them with

    python -m portal.mail settings          # what is in use, without the password
    python -m portal.mail test ADDRESS      # one message, sent now

At a university the simplest is usually the institution's own mail relay for machines inside its network (ask IT for the host
and whether it takes mail from this machine without a login); a personal Microsoft 365 address mostly cannot send by SMTP with a
password. Answers then reach a person through `HYPSO_MAIL_REPLY_TO`.

## Inside an institution (sign in by e-mail)

For a server used only inside one institution, nobody needs a password: anyone may look and download, and to order or ask for
processing one signs in with a link mailed to an address of the institution. The first sign-in makes a user account with view, download, order,
request, datasets and feature, named from the address; admins change its permissions as usual.

    python -m portal.serve --port 8124 --behind-caddy --behind-https --visitors download --email-signin ntnu.no,stud.ntnu.no
    python -m portal.caddy run --https NAME --listen :443 --cert CERT --key KEY
    python -m portal.worker                 # beside them, with the same HYPSO_MAIL_CONFIG

NAME, the certificate and an open port come from IT (port 443 needs `setcap cap_net_bind_service=+ep` on the caddy binary, or
another port above 1024); without `--cert` Caddy asks Let's Encrypt, which needs a public name. Set `HYPSO_PORTAL_URL` to
`https://NAME`. Sign-in links are
valid 30 minutes and once; a few are sent per address and per visitor an hour. Without mail the same server works with accounts
given by admins (`invite NAME --permissions ...`). Accounts with a password keep working beside sign-in by e-mail.

## Code

| | |
|---|---|
| `site/` | the website: `index.html`, `app.js` (the start) and its ES modules in `js/` (no build step), `style.css`; `vendor/` MapLibre, topojson, Natural Earth (land, names in `labels.json`), tz-lookup |
| `portal/worker/` | the worker: takes the server's jobs (rescans, requests) and does the background work; `python -m portal.worker` |
| `portal/web/` | the server (Starlette under uvicorn: `serve.py` lists its routes in `GETS` and its actions in `ACTIONS`) and what it answers: accounts, usage, ratings, pins and regions, requests, admin jobs. Needs only `requirements-web.txt` (no numpy, matplotlib or netCDF4; `tests/test_layout.py` checks) |
| `portal/build/` | the makers of what the site shows: analysis pages and their WebP figures, RGBs, pictures, facts, places, sites, provenance, server lists, the static copies |
| `portal/common/` | shared by both: paths from the environment (`HYPSO_ROOT`, `HYPSO_PROD`), security headers, where an analysis is, the HYPSO servers |
| `portal/*.py` | the command names (`python -m portal.serve`, `portal.reports`, ...): each one line pointing to its module above |
| `src/` | the analysis and the older reports: `hypso2_analyze.py`, `analysis/`, `reports/` |
| `tests/` | `python -m pytest tests` |

Open work: `TODO.md`.

## Older tools

A report of one capture as separate HTML pages, and a desktop viewer:

    python src/hypso2_analyze.py <capture folder or zip> -o <folder>
    pip install -r requirements-gui.txt && python src/hypso2_gui.py <zip>

The report looks up a TLE: from Space-Track with `SPACETRACK_IDENTITY` and `SPACETRACK_PASSWORD` in the environment or in
`.env` (see `.env.example`), else the current one from Celestrak, which can be far from the capture.

## License and contact

The code is under the MIT license ([LICENSE](LICENSE)), copyright Cameron Penne. The files in `site/vendor` are other people's work under their own
licenses. The data shown by a portal is not covered: open access for scientific and educational use. [hypso.space](https://hypso.space),
[NTNU SmallSat Lab](https://www.ntnu.edu/smallsat).
