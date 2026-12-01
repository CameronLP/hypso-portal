# TODO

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
5. **Explode view with many captures** (proposal, not decided): up to 12 as now (ring of pictures). More: the ring shows the 12 nearest
   the chosen time with a wheel or swipe to go through the rest ("13 to 24 of 60"), newest first, the outline and RGB of the one
   pointed at on the map; a button "All as tiles" puts them all into the right side bar (Captures), filtered to that place. Very many
   (over 100): straight to the side bar, with the timeline set to their dates.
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

## Before the first push (this repository is public)

- Internal server addresses in `portal/server_captures.py`: move to a configuration file outside the repository, or decide to publish them.
- Personal paths in `AGENTS.md`.
- Afterwards: `./setup.sh` of hypso-prod installs the branch named in its `repos.toml`; it skips the portal until it is there.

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
