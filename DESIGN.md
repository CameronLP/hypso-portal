# Design language of the portal

One look and one behaviour for each kind of element, on every page. Before adding or changing UI, find the same kind of
element elsewhere (Explore's side bar first) and copy its markup, classes and behaviour. Do not invent a variant. The styles
are in the side bar block at the end of `site/style.css` ("one style per kind of row") and in the site-wide check box rule
after it.

## Words

- Every label, option, heading, button and check box text starts with a capital ("Back only", not "back only"). Only real
  names keep their own spelling (file names, versions).
- Sentence case, never Title Case ("Mosaic export", not "Mosaic Export"). Group headings are written in sentence case and
  shown in small capitals by CSS.
- The same thing has the same name everywhere: "Outline" in every capture group, "Shaded area" for every fill, "Colour"
  for a swatch inside a group named after what it colours.
- A name says what it is without its neighbours: "Captures without this product", not "Without it". No prefixes that
  repeat a group's name ("3D: orbit..." goes in a "3D, when tilted" group).
- Name things by what they are, in the field's own terms: missions, sensors and product levels ("PACE OCI",
  "Operational L2"), never relative or possessive phrases ("the other satellites", "HYPSO's methods").
- British spelling (colour, grey). No em-dashes in any text. Longer explanations go in `title` tooltips, not in labels.

## Rows (side bars, settings, forms)

| Kind | Look |
|---|---|
| Field (`label.vrow`) | Its name above, muted and small; the control (select, input, slider) full width, height `--rowh` (2rem) |
| On/off (`label.check`) | Text on the left, check box at the right end |
| Colour | Round swatch just before the check box; in a field row, at the right end |
| Reset of a value | `↺` (`.colreset`), muted, just before the swatch it resets |
| Sub-row (`.sub`) | Indented with a line on the left; only for a setting that depends on the row above |
| Number with a unit | Input and unit in `.unitin` (the unit column has a fixed width) |
| Slider with its value | The value (with its unit) at the right end of the name line (`span.rvname` with `b.rv`), updated while dragging; a wide range (km) is logarithmic |
| Note | `p.mute.small`, one size; under the row it explains |
| Count beside a choice | Muted, right-aligned in a column just left of the check box |
| Capture in a list row (`.thumbs.lines .thumb`) | A 34 px square picture: the capture's RGB thumbnail cropped to its middle (never words, never a crop of a north-up product picture, which is mostly empty background), an empty dashed square without any picture; bold place over a muted time; greyed when it lacks the product shown, which its tooltip names |
| Place in a list (`.placerow`) | Pins, regions, cal/val sites alike, each list in a "Go to a ..." card with In view only (one choice for all) and its filter: colour dot, bold name over a muted line, a round count of captures (a click filters), then the action (✎); a click on the row goes there |

## Check boxes

One check box everywhere on the site, the same as the ticks of the capture lists: 1.1rem rounded square, 2px muted border,
accent fill with a ✓ when on. No switches/sliders for on/off. Never restyle one locally.

## Sections and groups

- A tab holds sections (`details.vsec`, bold heading, foldable, remembered).
- A section is either flat (only rows) or every row in it sits in a group card (`.vgroup`: a tinted card, its heading in
  small accent capitals at the top). No loose rows between cards. The one exception is the section's own on/off switch
  (for example "Mosaic of the selected captures"), which stays above the cards.
- A group with a single row is fine when it names what the row is about ("Where pictures overlap").
- Groups that only apply in one state (the globe) are hidden as a whole, not row by row.

## Buttons

- One height (`--rowh`) and one font size. A lone action fills the row; buttons side by side share it equally.
- A small helper button next to a wide one (fold all) is a square of `--rowh`.
- Buttons name the action ("Save PNG", "Add a pin there"), never the state.
- A choice between states is a select or check box, never a button labelled with the other state.
- Page bars (`.procbar`): title, then tabs; the side bars' buttons are plain icon squares at the two edges (labels only on a
  phone). Several ways to start something new go in one menu (`details.linkmenu`, "New request ▾"), not a row of buttons.
- Status badges and the values of a facts table start with a capital (CSS `::first-letter`), whatever the server sends.

## Where settings live

- Every setting has one home. Other places link to it (the Layers menu's "Set elsewhere", the ⚙ buttons); a link opens the
  tab, unfolds the section and flashes the row (`map.goSetting`).
- Explore's left side bar: Captures (which captures: filters), Look (how the map looks), Tools (timeline, mosaic, HYPSO now,
  gallery), Places. Controls never float on the map when they belong to a tab (mosaic controls are only in Tools, Mosaic).
- "Find a setting" at the top of Look and Tools finds any setting of Captures, Look and Tools by name or tooltip. New
  settings are found automatically if they follow the row kinds above.

## Colours and themes

Only the CSS variables (`--ink`, `--mute`, `--line`, `--card`, `--accent`, `--accent-ink`, `--bg`). Tints are
`color-mix(...)` of those. Every change is checked in both light and dark.

## Checking a change

1. Screenshots in light and dark, at 1920 and 1366 wide and on a phone.
2. For a side bar, a dump of its rows (kind, text, group, indent) to compare names and structure, not only pixels.
3. Measure alignment you are unsure of (`getBoundingClientRect`) instead of eyeballing.
4. No console errors; `tests/test_site.py` passes (style rules on one line each).
