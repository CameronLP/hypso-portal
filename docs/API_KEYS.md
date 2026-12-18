# API keys (TODO 173)

For admins of the portal. An API key stands for one account: whoever sends it acts as that account, with its permissions and
its quotas, on the API (docs/API.md), on the file downloads, and on the website (Sign in, "Sign in with an API key"). It is the
way to give people and machines access without the portal keeping their e-mail address or a password: for now, until the
portal's own accounts are mature. Existing accounts with passwords keep working as before.

## What a key looks like and what is kept

    hyp_3f9a1c07b2e4_mZ0kq...43 characters...

`hyp_`, the key's id (12 hex characters, shown in lists and logs), then the secret (32 random bytes, URL-safe base64). The
portal keeps only the SHA-256 of the secret (table `api_keys` in `accounts.sqlite`): a key is shown once, when it is made, and
cannot be shown again. A lost key is revoked and a new one made.

Kept per key: id, account, label (what it is for), made when and by whom, valid until (or never), last used and from which
address (written at most once a minute), revoked when and by whom. Keys are never deleted, only revoked or expired, so the list
stays a record; removing an account removes its keys.

## Two kinds of key holder

- **An existing account** (with a password, invited as before) gets a key for its scripts. Its holder may also keep using the
  password.
- **A new account with API keys only** (`api_only`): a name and permissions, no password, no e-mail address. Its holder signs
  in on the website with the key, or uses it in scripts. The account is not asked for an e-mail address, cannot change a
  password (it has none) and is removed by an admin rather than by itself. Admin accounts cannot be key-only: invite them.

Either way the account expires after the set account days (Administration, Accounts; 365 at first), as invited accounts do;
an admin extends it there.

## Managing keys

On the website: Administration, API keys. Give a key (to an existing account, or to a new key-only account with its
permissions), see every key with its state and last use, Rotate, Revoke now, switch API keys off for everyone, and set how
long new keys are valid. Every action is in the admins' log (Administration, Log).

On the server (the same database; prints the key once):

    python -m portal.accounts keys [NAME]                                   # every key, or one account's: id, state, made, ends, last used, label
    python -m portal.accounts key NAME [--label TEXT] [--days N]           # a new key for an existing account
    python -m portal.accounts key-account NAME [--permissions PERM ...] [--label TEXT] [--days N]
                                                                            # a new key-only account (default view download) and its first key
    python -m portal.accounts rotate-key ID [--overlap DAYS]               # a new key for the same account and label; the old one works 7 more days (or DAYS)
    python -m portal.accounts revoke-key ID                                # ends it at once, and the website sessions opened with it
    python -m portal.accounts permissions NAME [PERM ... | +PERM -PERM]    # what the account (and so its keys) may do
    python -m portal.accounts disable|enable NAME                          # a disabled account's keys are refused

`--days 0` makes a key that never ends; without `--days` the setting "New keys are valid for days" is used (365 at first).

## Rules the portal follows

- Keys travel in a header, never in a URL: `Authorization: Bearer hyp_...` (or `X-API-Key: hyp_...`). URLs end up in logs and
  browser histories.
- Only the hash is stored; the comparison takes the same time whatever the key.
- A wrong key is answered with 401, not served as a visitor, so a script notices. After 30 wrong keys from one address in 15
  minutes that address is paused for 15 minutes (429 with Retry-After).
- At most 300 API requests a minute per account (429 with Retry-After). Download quotas are the account's (Administration,
  Usage), counted the same as on the website.
- Every key ends (365 days by default); rotation lets a new key overlap the old for a week. Revoking ends the key and its
  website sessions at once. "API keys work" switches all of them off in one go (nothing is deleted).
- A key is for one holder and one purpose (the label). Give each script or machine its own key, so one can be revoked alone.
- Hand a key over by a safe channel (in person, an encrypted message), never in a ticket, a public chat or a repository.
- Behind HTTPS only (the portal runs behind Caddy with `--behind-caddy` or `--behind-https`): a key on plain HTTP can be read
  on the way.

## Adding e-mail and a password later

Key-only accounts are ordinary rows of `users` with `api_only = 1`, no password and no e-mail in their settings. Everything else
(permissions, quotas, orders, requests, datasets, the log) is the same as for any account, so nothing has to be moved when
the portal gets proper accounts. To turn one key-only account into an ordinary one:

1. Administration, Accounts, the person: give the e-mail address (Details). The portal mails a link to confirm it.
2. Same page: Reset. The person gets a one-time link (mailed, or shown to give by hand) and sets a password.
   On the server: `python -m portal.accounts reset NAME` prints the link. Setting the password clears the key-only mark
   (`api_only`): from then on the account is an ordinary one, asked for an e-mail address like the others. Its keys keep
   working; revoke them if they are no longer wanted.

For all key-only accounts at once, when the portal moves to e-mail and passwords for everyone: switch on mail
(Administration, E-mail), ask the holders for their addresses, then do steps 1 and 2 for each; or have them request an account
(Request one, on the sign-in page) and remove the key-only account afterwards. The code to change for a cleaner switch, when it
comes: `Accounts.key_account` (portal/web/accounts.py) makes the key-only accounts, `needs_email` exempts them, and the
account page (site/js/account.js) hides the password form for them. A future "Set a password" for key-only accounts can reuse
`invite()` (which already sets a password for an existing account); `join()` already clears `api_only`.

To stop key-only accounts entirely: switch API keys off (Administration, API keys), or revoke the keys and disable the accounts.
