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

3. **Requests**:
   - On approval choose: run now in the background; queue for later; approve but do not start yet (started by hand from the request
     afterwards). Built on hypso-prod's `queue.sh`: an approved request becomes a capture list and a job with its methods; memory
     limits and the profile rules apply; the request follows the job (queued, running, done, failed) and the person is told. Only
     approvers with a separate "may start processing" privilege; nothing from a request text reaches a command.
   - Batches: a request for all captures of an order exists (Order, "Request processing of these"); still to do: from a dataset and
     from a search, progress per capture, splitting large batches, and one answer for part of a batch.
   - Notices by e-mail (now: inbox in the portal; needs a mail server).
4. **Privacy policy** (`#/privacy` in `site/app.js`): reviewed by NTNU before the portal is opened to others; retention times of
   inactive accounts and of the admins' log decided.

## Open from earlier work

5. Accounts: rights per dataset, login through Feide; https before other machines can connect.
6. Site place names (`place` in hypso-calval's `configs/sites.yaml`) are to be checked.
7. `section7platform_2025-03-04T09-02-13Z` and `section7platform_2025-02-02T09-06-35Z` had no Nominatim name: find out why.
8. Old standalone report: `src/analysis/tiles.py` has the flag bits in the code; they must be read from the file, as in
   `src/analysis/masks.py`.
