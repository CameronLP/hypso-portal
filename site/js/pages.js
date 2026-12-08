// HYPSO Data Portal, pages.js: About, Contact, Cite, Privacy; the home page; the satellite page.
import { INSTITUTION, LAB, HOME, CONTACT, CONTACT_EMAIL, REPOSITORY } from "./settings.js";
import { $, METHODS, SITE, api, bounds, day, esc, fail, filesOf, hasPicture, mayProcess, mayRequest, page, pictureUrl, place, productNow, rateOf, read, stamp, state, table, tags, thumb, viewOnly, when } from "./core.js";
import { SITES_TOO, centreButton, hhmm, makeMap, mapBox, ready, satFly, satRows, setOutlines, showOn, showSites, sunAt, tleNow, wireBase, wireGlobe, wireGoto, wireShow, wireWide, zoomButton } from "./maps.js";
import { pictureNote, pictureOf, productOptions, rgbOverlay, showLegend } from "./pictures.js";
import { CORRUPT, latlon } from "./explore.js";
import { kindOf } from "./session.js";
import { COLUMNS, blank, colResize } from "./tables.js";

// ---------------------------------------------------------------- about (with the information), contact, cite: the same everywhere; only Cite
// is also specific to a capture (or a dataset) when opened from one
export const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const INFO = [["about", "About"], ["contact", "Contact"], ["cite", "Cite"], ["privacy", "Privacy"]];
export const infoPage = (id, body) => { page.innerHTML = `<div class="home info"><nav class="tabs" aria-label="About this portal">${INFO.map(([k, t]) => `<a href="#/${k}" ${k === id ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav><h1>${INFO.find(x => x[0] === id)[1]}</h1>${body}</div>`; document.title = `${INFO.find(x => x[0] === id)[1]} - ${SITE}`; };
const INFORMATION = `<h2>Product levels</h2>${table([["L1A", "Raw sensor counts"], ["L1B", "Calibrated radiance"], ["L1C", "Top-of-atmosphere reflectance, georeferenced"], ["L2A", "After atmospheric correction: remote-sensing reflectance (RRS) or surface reflectance (RHOS), and the intermediate results (AUX)"], ["L2B", "Derived: chlorophyll-a and suspended matter (BGC), inherent optical properties (IOP)"]], ["Level", "Content"])}
    <h2>Atmospheric correction</h2>${table([["OC-SMART", "RRS, BGC, IOP, AUX", "Made from calibration release V3.1v2spec (file label v31v2spec), which its networks need"], ["MACHI", "RHOS", "Calibration release of the main L1C"], ["DPS", "RHOS", "Calibration release of the main L1C"]], ["Method", "Products", "Calibration"])}
    <h2>Masks</h2><p>Land, cloud, saturated and corrupted pixels are flagged (<code>pixel_flags</code>); Level 2 is masked where land, saturated or corrupted. Corrupted lines are found from the correlation of neighbouring bands; from shortly before the first bad line to the end of the capture everything is masked. The pictures (RGB) are not masked.</p>
    <h2>File names</h2><p><code>HYPSO2_HSI.20260825T153759.mvco.L2A.RRS.ocsmart.nc</code>: satellite and instrument, time (UTC), target, level, product, method. A label such as <code>.v31v2spec</code> is another calibration release than the main one. Files are NetCDF-4.</p>
    <h2>Quality of a capture</h2><p>In the quick facts every pixel is counted once: corrupted, else cloud, else land, else saturated, else water (no flag set). The scene is rated by water among what is not land: excellent above 70%, good above 40%. Derived quantities are medians of the valid pixels and are not validated.</p>
    <h2>Places and times</h2><p>A capture of a matchup site has that site's name; other names come from Nominatim (© OpenStreetMap contributors) for the point the satellite aimed at: "Near" within 60 km, "Off" farther out. Local time is the clock time at the centre of the capture. Georeferencing called "direct" can be kilometres off.</p>
    <h2>Data policy</h2><p>Open access for scientific and educational use. Please <a href="#/cite">cite</a> the data.</p>`;   // product levels, methods, masks, ...: part of About
export const PAGES = {
  privacy: () => state.demo ? `<p>This is a static copy of the portal. Its accounts are simulated: made-up people, no passwords, and what you enter stays in this browser (Reset at the bottom deletes it). It sets no cookies and sends nothing. Choices such as the colours or the last view are kept in your browser only. If you choose another base map than the plain one, your browser loads its tiles from OpenStreetMap, OpenTopoMap or NASA, who then see your address; if you switch on the radio of the gallery, it connects to Radio Browser and to the station. The web server that holds this copy may keep its usual logs.</p>` : `<p class="mute">Draft of 2026-12-01, describing what the portal does technically. To be reviewed by NTNU before the portal is opened to others.</p>
    <p>You can look at the portal without an account, unless it is set to require one. The portal has no advertising, no analytics and no tracking, and shows no content of third parties except base maps of others if you choose one.</p>
    <h2>Who is responsible</h2><p>${CONTACT} (<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>), who runs this portal. See <a href="#/contact">Contact</a>.</p>
    <h2>What is kept when you only look</h2><p>On the server: nothing about you. The portal's own server writes no access log. A web server in front of it may keep one, under the rules of who runs it.</p>
    <p>In your browser (local storage, never sent to the server): your order, and settings such as colour mode, map and globe, side bars, columns and gallery. Delete them in your browser's settings.</p>
    <h2>What is kept with an account</h2>${table([
      ["Name, kind of account (user or admin) and permissions", "To sign you in", "Until the account is removed"],
      ["Profile, all optional: full name, affiliation, position, contact e-mail, phone, website, about", "Shown to the admins and to the approvers of your requests, so that they know who asks", "Until you change it or the account is removed"],
      ["E-mail address in the settings: needed for every account (an admin's may go without, but normally has one)", "Seen by you and the admins. Used for the links to sign up and to choose a new password, for the mails you ask for with a request, and for notices if you switch them on", "Until you delete it or the account is removed"],
      ["Password", "Only a one-way hash (scrypt); nobody can read it", "Until changed or the account is removed"],
      ["Times the account was made, last signed in, last used and last ordered", "Management of accounts", "Until the account is removed"],
      ["Session", "To keep you signed in, as a hash of the cookie", "30 days, or until you sign out"],
      ["Last order", "Its time and a checksum, for the limits on orders", "Until the next order or the account is removed"],
      ["Request for an account: full name, affiliation, e-mail, wished name and permissions, reason", "Seen by the admins, to answer it. For the limit on such requests, your network address is kept in memory for an hour when the portal is reached directly", "Until answered, at most 90 days; with an account, name, affiliation and e-mail go into your profile"],
      ["Saved orders", "Only you see them in the portal", "Until you delete them or the account is removed"],
      ["Requests (captures or target, dates, your reason, the answer)", "Seen by the portal's admins and by the approvers of such requests; the answer carries the name of who gave it", "Until you withdraw an open one or the account is removed"],
      ["Datasets you make", "Seen by you, whom you share them with, or everyone if published, with your account name", "Until you delete them or the account is removed"],
      ["Messages in the inbox", "To tell you about requests", "Read ones for 180 days, at most 300; until deleted or the account is removed"],
      ["What people do with an account: signing in (also failed) and out, orders, requests, datasets, changes of profile and settings, with time and name. Not which files are downloaded, and never what was written", "Seen by the admins, to find out what went wrong and against misuse. Admins can switch it off", "As set by the admins (180 days at first), or until the account is removed"],
      ["Keys of download scripts, as a hash, with the captures they are for", "So that a script can download for you", "7 days"],
      ["What admins and approvers do (time, their name, action, account or request concerned)", "Accountability", "As set by the admins (at first kept), also after an account is removed"]], ["What", "Why", "How long"])}
    <p>Wrong passwords are counted per name, and per network address when the portal is reached directly, for 15 minutes in memory, to slow down guessing. They are not stored.</p>
    <h2>Kept in this browser</h2><p>Choices of display (maps, columns, views, colours), the order being put together and your pins (when not signed in) are kept in this browser only (local storage), never sent. <button type="button" data-resetall class="small">Reset all display choices</button> <span class="mute small" id="resetsaid"></span></p><h2>Cookies</h2><p>One, <code>session</code>, set when you sign in and needed to stay signed in. It cannot be read by scripts and is not sent to other sites. Without an account there are no cookies.</p>
    <h2>Other services</h2><ul><li>Base maps (the plain one at first, which comes from this server): if you choose another, your browser loads its tiles from OpenStreetMap (${ext("https://osmfoundation.org/wiki/Privacy_Policy", "policy")}), OpenTopoMap (${ext("https://opentopomap.org/about", "about")}) or NASA GIBS (${ext("https://www.nasa.gov/privacy/", "policy")}), who see your network address. The choice is remembered. With hillshade or terrain in 3D on (View, Map; off unless you turn them on), your browser loads the heights of the ground from Amazon Web Services (AWS Terrain Tiles, ${ext("https://aws.amazon.com/privacy/", "policy")}), who see your network address too. City lights on the night side (when it is shown over the Blue Marble base map) come from NASA GIBS too.</li><li>Radio in the gallery and the satellite view (off unless you choose it in the gallery's settings: left side bar, View): your browser then asks Radio Browser (${ext("https://www.radio-browser.info/", "radio-browser.info")}) for stations, sending the position of the capture shown (Local) or the name you search for, and plays the station from its own server; both see your network address. The choice is remembered.</li><li>Place names: the portal's server asks Nominatim (OpenStreetMap) for names of places, sending only coordinates of captures, nothing about visitors.</li><li>Everything else (pages, maps, fonts, scripts) comes from this server.</li></ul>
    <h2>Who sees it, and your rights</h2><p>Data of accounts are seen by the portal's admins, requests also by the approvers, and nothing is given to others. In your account you can see, correct and download what is kept about you, and delete the account (admins: ask another admin). You can also ask ${CONTACT}, and you can complain to the Norwegian Data Protection Authority (${ext("https://www.datatilsynet.no/en/", "Datatilsynet")}). An admin can remove your account with everything in it, too.</p>
    <h2>Please do not</h2><p>write personal or confidential details into requests: they are read by the people who run the portal.</p>`,
  about: () => `<p class="llmnote" id="llm"><b>LLM disclaimer: this website was created using an LLM.</b> Its code and texts were written with large language models (Claude, by Anthropic, and models on ${ext("https://www.hpc.ntnu.no/idun/documentation/ai-coding-assistant-and-large-language-models-llms-on-idun/#ib-toc-anchor-18", "NTNU's LLM API server on IDUN")}) and have not been reviewed line by line. Check anything that matters before you rely on it.</p>${DATA_NOTE}<p>${viewOnly ? "HYPSO Viewer, a view-only copy of the HYPSO Data Portal," : "The HYPSO Data Portal"} shows the captures of the HYPSO satellites and lets you search, view, compare and download them: ${state.captures.length} captures, ${state.captures.filter(c => c.processed).length} processed, ${state.datasets.length} datasets.</p>
    <p>HYPSO-1 and HYPSO-2 are Norwegian small satellites of the ${LAB} at the ${INSTITUTION} (NTNU). Their hyperspectral imager (HSI) records about 120 bands from visible to near-infrared light, for research on ocean colour, water quality and coastal waters.</p>
    <h2>What is here</h2><ul><li>${`<a href="#/captures">Explore</a>`}: all captures on a map or globe, by place, date, cloud, level and site</li><li>${`<a href="#/datasets">Datasets</a>`}: captures grouped for a purpose, with their results</li><li>A page per capture: map, quick facts, every product, its quality, geometry, provenance and downloads</li><li>${`<a href="#/about">Below</a>`}: product levels, methods, masks, file names and the data policy</li></ul>
    ${INFORMATION}
    ${SECURITY()}
    <h2>Links</h2><ul><li>${ext(HOME, "HYPSO website")}</li><li>${ext("https://www.ntnu.edu/smallsat", LAB)}</li><li>${ext("https://github.com/NTNU-SmallSat-Lab/hypso-package", "hypso-package")}, the processing software</li><li>${ext(REPOSITORY, "hypso-portal")}, the code of this website</li><li>Contact: ${CONTACT}, <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></li></ul>
    <h2>Credits</h2><ul><li>Written with large language models: Claude (Anthropic) and ${ext("https://www.hpc.ntnu.no/idun/documentation/ai-coding-assistant-and-large-language-models-llms-on-idun/#ib-toc-anchor-18", "NTNU's LLM API server")} on ${ext("https://www.hpc.ntnu.no/idun/", "IDUN")}, NTNU's high-performance computing cluster: M. Själander, M. Jahre, G. Tufte and N. Reissmann (2019), <i>EPIC: An Energy-Efficient, High-Performance GPGPU Computing Research Infrastructure</i>, ${ext("https://arxiv.org/abs/1912.05848", "arXiv:1912.05848")}</li><li>Maps drawn with ${ext("https://maplibre.org/", "MapLibre GL JS")} (BSD 3-Clause licence)</li><li>Coastlines, countries and map labels: ${ext("https://www.naturalearthdata.com/", "Natural Earth")}, read with ${ext("https://github.com/topojson/topojson-client", "topojson-client")}</li><li>Place names: © ${ext("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors")}, looked up with ${ext("https://nominatim.org/", "Nominatim")}</li><li>Other base maps, when chosen: ${ext("https://www.openstreetmap.org/copyright", "OpenStreetMap")}, ${ext("https://opentopomap.org/about", "OpenTopoMap")} and ${ext("https://earthdata.nasa.gov/gibs", "NASA GIBS")} (Blue Marble; Black Marble city lights)</li><li>Hillshade and terrain, when on: ${ext("https://registry.opendata.aws/terrain-tiles/", "AWS Terrain Tiles")} (from SRTM, GMTED2010 and ETOPO1)</li><li>Local times: ${ext("https://github.com/darkskyapp/tz-lookup-oss", "tz-lookup")}</li><li>Radio in the gallery and the satellite view: ${ext("https://www.radio-browser.info/", "Radio Browser")}, a community directory of radio stations; each station streams from its own server</li></ul>`,
  contact: () => `<h2>This portal</h2><p>${CONTACT}, who made and runs this portal: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p><p>For questions about the data, and for collaboration, please contact the ${LAB}; from a capture, give its granule name.</p>
    <h2>Data provider</h2><p>${LAB}<br>${INSTITUTION} (NTNU)<br>Trondheim, Norway</p><ul><li>${ext(HOME, "HYPSO website")}</li><li>${ext("https://www.ntnu.edu/smallsat", LAB)}</li><li>${ext("https://www.ntnu.edu/", "NTNU")}</li></ul>
    <h2>Problems with the software</h2><p>${ext("https://github.com/NTNU-SmallSat-Lab/hypso-package/issues", "hypso-package on GitHub")} (processing), ${ext(REPOSITORY + "/issues", "hypso-portal on GitHub")} (this website)</p>`,
  cite: () => `<p>For one capture, open it and choose Cite there: it names the capture, its time and place. Generally:</p>${citations({ key: "hypso_data_portal", title: "HYPSO hyperspectral data", year: new Date().getUTCFullYear(), sat: "HYPSO-1 and HYPSO-2", when: "", note: "Accessed " + new Date().toISOString().slice(0, 10) })}`,
};
// About: how accounts and passwords are kept safe (portal/web/accounts.py, serve.py, common/security.py); keep in step with them
const SECURITY = () => state.demo || viewOnly ? "" : `<h2 id="security">Security and your account</h2>
    ${location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname) ? `<p class="hidnote"><b>This connection is not encrypted yet</b> (http, not https): what you type, your password too, crosses the network readable. Please use a password you use nowhere else. The portal gets an encrypted address when it moves to a server of the university.</p>` : ""}
    <ul><li><b>Accounts.</b> There are two kinds: users and admins. What a user may do (look, download, order, request, make datasets, and more) is set permission by permission by an admin. An account is made by an admin's invitation, by a request that an admin approves, or, where it is switched on, by a sign-in link mailed to an address of the institution. User accounts run out after a time the admins set (a year at first); you are told two weeks before, and an admin can extend them.</li>
    <li><b>Your password is yours.</b> You choose it yourself, on the page of a one-time link (it works once, for 7 days). Nobody else ever sees it: it is never mailed, never written to a log, and the admins cannot read or set it. 10 to 200 characters; a long phrase is best.</li>
    <li><b>How it is kept.</b> Only a hash: scrypt (deliberately slow and memory-hungry, N = 32768, r = 8, p = 1) with a random salt for each password, so it cannot be turned back into the password, and two same passwords look different. A check takes as long for a name that does not exist.</li>
    <li><b>Forgotten or reset.</b> A link to choose a new one goes to your confirmed e-mail address and works once, for 2 hours. An admin can only clear a password (for example after a leak): it then stops working, you are signed out everywhere, and you get a link to choose a new one.</li>
    <li><b>Signing in.</b> A random 256-bit token in a cookie that the page's scripts cannot read (HttpOnly) and that other sites cannot send along (SameSite=Strict); the portal keeps only a hash of it. It lasts 30 days or until you sign out. A new password, a reset, a disabled or expired account end every sign-in at once. Five wrong passwords for a name (or 20 from one network address) in 15 minutes pause signing in.</li>
    <li><b>Links by e-mail.</b> Each works once and for a short time (sign-in 30 minutes, new password 2 hours, confirming an address 2 days, invitation 7 days); only their hashes are kept.</li>
    <li><b>Download scripts</b> carry a key that is shown once, kept only as a hash and works for 7 days.</li>
    <li><b>The site.</b> Changes are taken only from this site's own pages (checked origin, JSON only); a content security policy allows no scripts but the portal's own, and the pages cannot be put inside another site. The accounts database can be read only by the account the portal runs under, and is never served.</li>
    <li><b>Not yet:</b> a second factor (a code from an app). What is kept about you, and for how long: <a href="#/privacy">Privacy</a>.</li></ul>`;
function citations({ key, title, year, sat, when, note, link = HOME }) {
  const tex = v => String(v).replace(/[&%$#_{}]/g, "\\$&");
  const list = [["BibTeX", `@misc{${key},\n  title = {${tex(title)}},\n  author = {{${INSTITUTION}}},\n  year = {${year}},\n  publisher = {${LAB}},\n  howpublished = {Dataset},\n  url = {${link}},\n  note = {${tex(note)}}\n}`],
    ["APA", `${INSTITUTION}. (${year}). ${title} [Data set]. ${LAB}. ${link}`], ["Chicago", `${INSTITUTION}. "${title}." ${LAB}, ${when || year}. ${link}.`], ["IEEE", `${INSTITUTION}, "${title}," ${LAB}, ${when || year}. [Online]. Available: ${link}`], ["Plain text", `${title}. ${sat} hyperspectral imager, ${LAB}, ${INSTITUTION}. ${when ? when + ". " : ""}${link}`]];
  return list.map(([t, text]) => `<div class="row"><h3>${t}</h3><button type="button" data-copy>Copy</button></div><pre>${esc(text)}</pre>`).join("") + `<h3>Acknowledgement</h3><pre>${esc(`This research used data from ${sat}, provided by the ${LAB} at the ${INSTITUTION} (NTNU).`)}</pre>`;
}
export function wireCopy(el) { el.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.parentElement.nextElementSibling.textContent); b.textContent = "Copied"; } catch { const r = document.createRange(); r.selectNodeContents(b.parentElement.nextElementSibling); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = "Selected"; } setTimeout(() => { b.textContent = "Copy"; }, 1500); }); }
// the address of a page of this portal, for citations (the HYPSO home page when the portal runs on this machine only)
const portalLink = hash => ["localhost", "127.0.0.1", "::1", ""].includes(location.hostname) || state.demo ? HOME : `${location.origin}${location.pathname}${hash}`;
export function datasetCite(d) {                       // a catalog dataset: made from its title, captures, dates and profile
  const caps = state.captures.filter(c => c.datasets.some(x => x.dataset === d.name)), sats = [...new Set(caps.map(c => c.satellite).filter(Boolean))].sort();
  const sat = sats.length ? sats.join(" and ") : "HYPSO", span = d.first ? (day(d.first) === day(d.last) ? day(d.first) : `${day(d.first)} to ${day(d.last)}`) : "";
  const note = `${d.captures} captures${span ? ", " + span : ""}${d.matchups ? `, ${d.matchups} matchups` : ""}; processing profile ${d.profile || "unknown"}. ${d.description || ""} Accessed ${new Date().toISOString().slice(0, 10)}.`;
  return `<p>This dataset, as it is today (datasets grow: the note gives its size and the day you looked):</p>${citations({ key: "hypso_" + d.name.replace(/[^A-Za-z0-9]+/g, "_"), title: `${d.title}: ${sat} hyperspectral dataset`, year: d.last ? new Date(d.last).getUTCFullYear() : new Date().getUTCFullYear(), sat, when: span, note, link: portalLink(`#/datasets/${encodeURIComponent(d.name)}`) })}<p><a href="#/datasets/${encodeURIComponent(d.name)}">Open the dataset</a> · <a href="#/cite">Citing HYPSO data in general</a></p>`;
}
export function setCite(x, caps) {                     // a dataset made by someone in the portal: the captures they chose
  const ms = caps.filter(c => c.ms).map(c => c.ms), sats = [...new Set(caps.map(c => c.satellite).filter(Boolean))].sort(), sat = sats.length ? sats.join(" and ") : "HYPSO";
  const span = ms.length ? [Math.min(...ms), Math.max(...ms)].map(t => new Date(t).toISOString().slice(0, 10)).filter((v, i, a) => a.indexOf(v) === i).join(" to ") : "";
  return citations({ key: "hypso_set_" + x.id, title: `${x.name}: ${sat} hyperspectral captures`, year: ms.length ? new Date(Math.max(...ms)).getUTCFullYear() : new Date().getUTCFullYear(), sat, when: span,
    note: `${caps.length} captures${span ? ", " + span : ""}, chosen by ${x.mine ? state.user?.name || "me" : x.owner}. Accessed ${new Date().toISOString().slice(0, 10)}.`, link: portalLink(`#/sets/${x.id}`) });
}
export function captureCite(c, dataset) {
  const products = c.processed ? [...new Set(filesOf(c, dataset).filter(p => p.level).map(p => [p.level, p.grp, METHODS[p.method] || p.method].filter(Boolean).join(" ")))].sort().join(", ") : "", at = c.lat == null ? "" : ` Centre ${Math.abs(c.lat).toFixed(3)}°${c.lat < 0 ? "S" : "N"}, ${Math.abs(c.lon).toFixed(3)}°${c.lon < 0 ? "W" : "E"}.`;
  return `<p>This capture:</p>${citations({ key: c.name.replace(/[^A-Za-z0-9]+/g, "_"), title: `${c.satellite || "HYPSO"} hyperspectral capture ${c.name}, ${place(c)}`, year: new Date(c.ms).getUTCFullYear(), sat: c.satellite || "HYPSO", when: stamp(c), note: `Acquired ${stamp(c)}.${at}${products ? " Products: " + products + "." : ""}` })}<p><a href="#/cite">Citing HYPSO data in general</a></p>`;
}

// ---------------------------------------------------------------- home and datasets
const ICONS = {                               // line drawings on a 24 x 24 grid
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 2.6 4.2 5.6 4.2 9S15 18.4 12 21c-3-2.6-4.2-5.6-4.2-9S9 5.6 12 3z"/>',
  list: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.3h18M3 14.7h18M9 4v16"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.500 2 7.500 6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.500-6"/>',
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 12.2 9 5 9-5M3 16.4l9 5 9-5"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>',
  process: '<path d="M4 7h9M18 7h2M4 12h2M11 12h9M4 17h7M16 17h4"/><circle cx="15.5" cy="7" r="2.3"/><circle cx="8.5" cy="12" r="2.3"/><circle cx="13.5" cy="17" r="2.3"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.3" cy="8.3" r="1.2"/><circle cx="15.7" cy="8.3" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="8.3" cy="15.7" r="1.2"/><circle cx="15.7" cy="15.7" r="1.2"/>',
  play: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m10 9 5.5 3-5.5 3z"/>',
  new: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m3.5 17 5-5 4 4 3-3 5 4.5"/><circle cx="15.8" cy="9" r="1.7"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tileLink = c => `<a class="thumb" href="#/captures/${encodeURIComponent(c.name)}"><div class="pic">${thumb(c)}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)}</span></a>`;
// the newest captures on a map on the home page, one after the other
const FRONT_SECONDS = 9;
async function frontMap(every, changed) {
  // the newest ones that have what is to be shown; the RGB when none has
  const having = k => every.filter(c => hasPicture(c, k)).slice(0, 12); let key = having(productNow()).length ? productNow() : "l1c", list = having(key);
  const box = $(".latest"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches; if (!list.length) { box.hidden = true; return; }
  let at = 0, timer = null, playing = !calm, turn = 0, globe = read("globe", true), over = null;
  const map = makeMap($(".map", box), { globe, day: true }); map.scrollZoom.disable(); map.keyboard.disable(); map.touchZoomRotate.disableRotation();
  const bar = $(".gbar i", box), caption = c => { const a = $("#lcap"); a.href = `#/captures/${encodeURIComponent(c.name)}`; a.innerHTML = `<span class="l"><b>${esc(place(c))}</b><span>${esc(stamp(c))}</span></span><span class="r"><small>${at ? `${at + 1} of the ${list.length} newest` : "Most recent capture"}</small>${tags(c)}</span>`; a.title = [c.name, latlon(c)].filter(Boolean).join(", "); };
  const wait = () => { clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0"; if (!playing || list.length < 2) return; void bar.offsetWidth; bar.style.transition = `width ${FRONT_SECONDS}s linear`; bar.style.width = "100%"; timer = setTimeout(() => go(1), FRONT_SECONDS * 1000); };
  function show(first) {
    map.resize(); const c = list[at], n = ++turn, pad = { top: 24, bottom: 105, left: 24, right: 24 }, b = bounds([c]), next = list[(at + 1) % list.length]; caption(c); over.set({ chosen: c }); new Image().src = pictureUrl(next, key);
    const cam = map.cameraForBounds(b, { padding: pad, maxZoom: 7 }); clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0";
    if (first || calm || !cam) { map.fitBounds(b, { padding: pad, maxZoom: 7, animate: false }); wait(); } else { map.flyTo({ ...cam, duration: 4000, curve: 1.5, essential: true }); setTimeout(() => { if (n === turn && document.body.contains(box)) wait(); }, 4200); }
  }
  function go(d) { if (!document.body.contains(box)) return; at = (at + d + list.length) % list.length; show(); }
  const label = () => { $("#lplay").textContent = playing ? "❚❚" : "▶"; $("#lplay").setAttribute("aria-label", playing ? "Pause" : "Play"); };
  caption(list[0]); label();
  const hide = () => { if (document.hidden) clearTimeout(timer); else if (over) wait(); }; document.addEventListener("visibilitychange", hide);
  state.gallery = { stop() { clearTimeout(timer); turn = -1; document.removeEventListener("visibilitychange", hide); } };
  await ready(map); if (!document.body.contains(box)) return;
  for (const l of ["cluster", "cluster-count", "point", "fp-fill"]) map.setLayoutProperty(l, "visibility", "none"); setOutlines(map, { line: 0.35 }); wireShow(box, () => setOutlines(map, { line: 0.35 }), () => map); wireGoto(box, map); showSites(map); wireBase(map); centreButton(map, () => list[at] && bounds([list[at]]), "top-right");
  showOn(map, list); over = rgbOverlay(map, undefined, { mode: "one", opacity: 1 });
  const use = k => { over.reset(); over.picture = k === "l1c" ? null : c => pictureUrl(c, k); showLegend($(".maplegend", box), k); };
  const sel = $("#lproduct"); sel.innerHTML = productOptions(key, every); sel.onchange = () => { key = sel.value; try { localStorage.setItem("hypso.product", JSON.stringify(key)); } catch { /* */ } const now = list[at]; list = having(key); at = Math.max(0, list.indexOf(now)); showOn(map, list); use(key); show(true); if (changed) changed(); };
  use(key); show(true);
  $("#lprev").onclick = () => go(-1); $("#lnext").onclick = () => go(1); $("#lplay").onclick = () => { playing = !playing; label(); wait(); };
  wireGlobe($("#lglobe"), () => map); wireWide($(".front"), () => map, () => show(true));
}
// on the home page: tiles or a table, per section, kept in this browser
export const asPair = (name, big = true) => `<span class="pair" role="group" aria-label="Show as" data-home="${name}">${big ? `<button type="button" data-as="carousel" title="Carousel: one at a time, large" aria-label="Carousel">▭</button><button type="button" data-as="large" title="Large tiles" aria-label="Large tiles">⊞</button>` : ""}<button type="button" data-as="tiles" title="Tiles" aria-label="Tiles">▦</button><button type="button" data-as="table" title="Table" aria-label="Table">☰</button></span>`;
const featuredNote = name => state.featured?.find(f => f.capture === name)?.note || "";
const bigTile = k => c => { const pic = pictureOf(c, k, undefined, true), note = featuredNote(c.name);
  return `<a class="bigtile" href="#/captures/${encodeURIComponent(c.name)}"><div class="bigpic">${pic ? `<img loading="lazy" alt="" src="${esc(pic.src)}">` : `<span class="mute">no picture</span>`}</div><span class="bigcap"><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))} · ${esc(c.satellite || "")}</span>${note ? `<span class="note">${esc(note)}</span>` : ""}${tags(c)}</span></a>`; };
function carousel(el, list, k) {                 // one capture at a time, large, North up; on by itself every 7 s unless pointed at, focused or reduced motion
  if (!list.length) { el.innerHTML = ""; return; }
  let i = 0, timer = 0; const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.innerHTML = `<div class="carousel" tabindex="0" role="region" aria-roledescription="carousel" aria-label="Captures"><div class="cstage"><img class="cback" alt="" aria-hidden="true"><img class="cpic" alt=""><div class="cinfo"></div>
    <button type="button" class="cnav prev" aria-label="Before">‹</button><button type="button" class="cnav next" aria-label="Next">›</button></div><div class="cstrip">${list.map((c, j) => `<button type="button" class="cthumb" data-i="${j}" aria-label="${esc(place(c))}">${thumb(c, k)}</button>`).join("")}</div></div>`;
  const box = $(".carousel", el), pic = $(".cpic", box), back = $(".cback", box), info = $(".cinfo", box);
  const show = j => { i = (j + list.length) % list.length; const c = list[i], p = pictureOf(c, k, undefined, true), note = featuredNote(c.name);
    pic.classList.remove("in"); requestAnimationFrame(() => { pic.src = back.src = p ? p.src : ""; pic.alt = place(c); pic.onload = () => pic.classList.add("in"); });
    info.innerHTML = `<div class="ct">${esc(place(c))}</div><div class="cw">${esc(stamp(c))} · ${esc(c.satellite || "")}${p?.missing ? ` · <span class="mute">${esc(pictureNote(p.k, p.missing))}</span>` : ""}</div>${note ? `<div class="cnote">${esc(note)}</div>` : ""}<div class="ctags">${tags(c)}</div><div class="row"><a class="button primary" href="#/captures/${encodeURIComponent(c.name)}">Open</a><a class="button" href="#/captures?${new URLSearchParams({ at: c.name })}">On the map</a><span class="mute small">${i + 1} of ${list.length}</span></div>`;
    box.querySelectorAll(".cthumb").forEach(b => { const on = +b.dataset.i === i; b.classList.toggle("on", on); b.setAttribute("aria-current", String(on)); if (on && box.matches(":hover, :focus-within") === false) b.scrollIntoView({ block: "nearest", inline: "nearest" }); }); };
  const go = () => { clearTimeout(timer); if (calm || !document.body.contains(box)) return; timer = setTimeout(() => { if (!document.body.contains(box)) return; if (!box.matches(":hover, :focus-within") && !document.hidden) show(i + 1); go(); }, 7000); };
  $(".prev", box).onclick = () => { show(i - 1); go(); }; $(".next", box).onclick = () => { show(i + 1); go(); };
  box.querySelectorAll(".cthumb").forEach(b => b.onclick = () => { show(+b.dataset.i); go(); });
  box.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(i + d); go(); } };
  show(0); go();
}
// tiles of the newest or random captures with the picture chosen
const tileWith = k => c => `<a class="thumb" href="#/captures/${encodeURIComponent(c.name)}"><div class="pic">${thumb(c, k)}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)}</span></a>`;
const HOME_COLUMNS = ["fav", "name", "place", "time", "satellite", "rating", "sites", "clear", "cloud", "corrupted", "matchups", "bytes"];
export function homeTable(el, cols, rows) {          // cols: [title, value, shown, link]; sorted by clicking a column
  let key = null, down = false;
  const draw = () => {
    const cmp = new Intl.Collator("en", { numeric: true }).compare, list = key == null ? rows : [...rows].sort((a, b) => { const x = cols[key][1](a), y = cols[key][1](b); return blank(x) || blank(y) ? blank(x) - blank(y) : (typeof x === "number" && typeof y === "number" ? x - y : cmp(String(x), String(y))) * (down ? -1 : 1); });
    el.innerHTML = `<div class="sheet ordersheet setsheet" tabindex="0"><table><thead><tr>${cols.map((c, k) => `<th aria-sort="${k === key ? (down ? "descending" : "ascending") : "none"}"><button type="button" data-k="${k}">${esc(c[0])}<i>${k === key ? (down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead><tbody>${list.map(r => `<tr>${cols.map(c => { const v = c[1](r), t = blank(v) ? "" : c[2] ? c[2](v) : v; return `<td class="${typeof v === "number" ? "n" : ""}" title="${esc(t)}">${c[3] ? `<a href="${c[3](r)}">${esc(t)}</a>` : esc(t)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
    colResize($("table", el), "home:" + cols.map(c => c[0]).join("|"));
    el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const k = +b.dataset.k; if (k === key) down = !down; else { key = k; down = rows.some(r => typeof cols[k][1](r) === "number"); } draw(); $(`[data-k="${k}"]`, el).focus({ preventScroll: true }); });
  };
  draw();
}
const captureTable = (el, list) => homeTable(el, HOME_COLUMNS.map(k => COLUMNS.find(c => c[0] === k)).map(c => [c[1], c[2], c[3], c[0] === "name" ? r => `#/captures/${encodeURIComponent(r.name)}` : null]), list);
const datasetTable = (el, list) => homeTable(el, [["Dataset", d => d.title, null, d => `#/datasets/${encodeURIComponent(d.name)}`], ["Captures", d => d.captures], ["First", d => d.first && day(d.first)], ["Last", d => d.last && day(d.last)], ["Matchups", d => d.matchups], ["Profile", d => d.profile], ["Description", d => d.description]], list);
export const datasetCard = d => `<div class="card"><h3><a href="#/datasets/${encodeURIComponent(d.name)}">${esc(d.title)}</a></h3><p>${esc(d.description)}</p><p class="mute">${d.captures} captures${d.first ? `, ${day(d.first)} to ${day(d.last)}` : ""}${d.matchups ? `, ${d.matchups} matchups` : ""} · <a href="#/datasets/${encodeURIComponent(d.name)}/cite">Cite</a></p></div>`;
function tleElements(s) {                      // what the two lines say, and what follows from them
  const l1 = s.line1, l2 = s.line2, ex = t => { t = t.trim(); const m = t.match(/^([+-]?)(\d+)([+-]\d)$/); return m ? +(m[1] + "0." + m[2]) * 10 ** +m[3] : +t || 0; };
  const id = l1.slice(9, 17).trim(), yy = +id.slice(0, 2), n = +l2.slice(52, 63), e = +("." + l2.slice(26, 33).trim()), i = +l2.slice(8, 16), mu = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3;
  const a = (mu / (n * 2 * Math.PI / 86400) ** 2) ** (1 / 3), p = a * (1 - e * e), drift = -1.5 * (n * 2 * Math.PI / 86400) * J2 * (RE / p) ** 2 * Math.cos(i * Math.PI / 180) * 180 / Math.PI * 86400;
  return { norad: +l1.slice(2, 7), id: id ? `${yy < 57 ? 2000 + yy : 1900 + yy}-${id.slice(2)}` : "", epoch: s.epoch, i, raan: +l2.slice(17, 25), e, argp: +l2.slice(34, 42), M: +l2.slice(43, 51), n, rev: +l2.slice(63, 68),
    ndot: +l1.slice(33, 43), nddot: ex(l1.slice(44, 52)), bstar: ex(l1.slice(53, 61)), set: +l1.slice(64, 68), a, perigee: a * (1 - e) - RE, apogee: a * (1 + e) - RE, period: 1440 / n, drift };
}
function satNodes(s, from = Date.now()) {        // the next equator crossings going south and north, with the local solar time there
  const out = {}; let t = from, prev = s.at(t)[1];
  for (let k = 0; k < 800 && !(out.down && out.up); k++) { const t2 = t + 15e3, lat = s.at(t2)[1];
    if ((prev > 0) !== (lat > 0)) { let lo = t, hi = t2; for (let j = 0; j < 20; j++) { const m = (lo + hi) / 2; if ((s.at(m)[1] > 0) === (prev > 0)) lo = m; else hi = m; } const [lon] = s.at(hi), sun = sunAt(hi), k2 = prev > 0 ? "down" : "up"; out[k2] ||= { t: hi, lon, lt: ((12 + (lon - sun.lon) / 15) % 24 + 24) % 24 }; }
    t = t2; prev = lat; }
  return out;
}
export function satPage(name) {                        // #/hypso/<name>: a satellite's state now, its orbit and the TLE it comes from
  page.innerHTML = `<div class="home satpage"><p class="mute">Loading…</p></div>`; document.title = `${name}: status and orbit · ${SITE}`;
  Promise.all([tleNow(), fetch("reports/tle.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([sats, x]) => {
    const box = $(".satpage"); if (!box) return; const s = sats.find(y => y.name === name), st = (x.status || []).find(r => r.name === name), caps = state.captures.filter(c => c.satellite === name), times = caps.map(c => c.time).filter(Boolean).sort();
    const others = [...new Set([...sats.map(y => y.name), ...(x.status || []).map(r => r.name)])].filter(n => n !== name).map(n => `<a href="#/hypso/${encodeURIComponent(n)}">${esc(n)}</a>`).join(" · ");
    const capRow = `${caps.length} captures in the archive${times.length ? `, ${esc(times[0].slice(0, 10))} to ${esc(times.at(-1).slice(0, 10))}` : ""} (${caps.filter(c => c.processed).length} processed). <a href="#/captures?sat=${encodeURIComponent(name)}">On the map</a>`;
    if (!s) { box.innerHTML = `<h1>${esc(name)}</h1>${st?.decay ? `<p><b>No longer in orbit.</b> Launched ${esc(st.launch)}, re-entered the atmosphere ${esc(st.decay)}.</p>` : `<p class="mute">No orbit elements for ${esc(name)}.</p>`}<p>${capRow}</p>${others ? `<p class="mute">Also: ${others}</p>` : ""}`; return; }
    const el = tleElements(s), f = (v, d) => (+v).toFixed(d), nodes = satNodes(s), utc = t => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
    const tle = `${s.name}\n${s.line1}\n${s.line2}`;
    box.innerHTML = `<h1>${esc(s.name)} <span class="satok">in orbit</span></h1>
      <p class="mute">NORAD ${el.norad} · international designator ${esc(el.id)}${st?.launch ? ` · launched ${esc(st.launch)}` : ""}. Orbit elements from CelesTrak${x.made ? `, fetched ${esc(x.made.replace("T", " ").replace("Z", " UTC"))}` : ""}.${others ? ` Also: ${others}` : ""}</p>
      <div class="row"><a class="button" href="#/captures" data-satfocus>On the map</a><a class="button" href="#/satellite" data-satfly>Fly with it</a></div>
      <h2>Now</h2><div class="satrows" id="satlive"></div>
      <h2>Orbit</h2>${table([["Height", `${f(el.perigee, 1)} to ${f(el.apogee, 1)} km (perigee to apogee)`], ["Semi-major axis", `${f(el.a, 1)} km`], ["Period", `${f(el.period, 2)} min, ${f(el.n, 4)} orbits a day`], ["Inclination", `${f(el.i, 4)}°`],
        ["Eccentricity", f(el.e, 7)], ["Right ascension of the ascending node", `${f(el.raan, 4)}°, turning ${f(el.drift, 4)}° a day (sun-synchronous: +0.9856)`], ["Argument of perigee", `${f(el.argp, 4)}°`], ["Mean anomaly", `${f(el.M, 4)}°`],
        ["Equator, going south (descending node)", nodes.down ? `next ${utc(nodes.down.t)} at ${f(Math.abs(nodes.down.lon), 1)}° ${nodes.down.lon < 0 ? "W" : "E"}, local solar time ${hhmm(nodes.down.lt)}` : "–"],
        ["Equator, going north (ascending node)", nodes.up ? `next ${utc(nodes.up.t)} at ${f(Math.abs(nodes.up.lon), 1)}° ${nodes.up.lon < 0 ? "W" : "E"}, local solar time ${hhmm(nodes.up.lt)}` : "–"],
        ["Epoch of the elements", `${el.epoch.replace("T", " ").replace("Z", " UTC")} (${Math.round((Date.now() - Date.parse(s.epoch)) / 36e5)} h before this page was opened)`], ["Revolution at epoch", String(el.rev)], ["Drag term B*", `${el.bstar.toExponential(4)} per Earth radius`], ["Change of the mean motion, halved", `${el.ndot} orbits a day²`], ["Element set", String(el.set)]])}
      <h2>Two-line elements (TLE)</h2><div class="row"><button type="button" class="small" data-copy>Copy</button><a class="button small" download="${esc(s.name)}.tle" href="data:text/plain;charset=utf-8,${encodeURIComponent(tle + "\n")}">Download .tle</a></div><pre class="tle">${esc(tle)}</pre>
      <p class="mute small">Positions on this site are worked out in the browser from these elements (SGP4's long-term terms: a few km off). For precise work use an SGP4 library with the lines above.</p>
      <h2>Captures</h2><p>${capRow}</p>`;
    wireCopy(box); box.querySelector("[data-satfocus]").onclick = () => { try { localStorage.setItem("hypso.satnowFocus", "true"); } catch { /* */ } }; box.querySelector("[data-satfly]").onclick = satFly;
    const tick = () => { if (!document.body.contains(box)) return clearInterval(t); $("#satlive").innerHTML = satRows(s).map(r => `<div>${esc(r)}</div>`).join(""); };
    const t = setInterval(tick, 1000); tick();
  });
}
function homeSat() {                          // the front page's HYPSO Status: each satellite in orbit, live; the ones that have come down
  const box = $("#homesat"); if (!box) return;
  Promise.all([tleNow(), fetch("reports/tle.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([sats, x]) => {
    if (!document.body.contains(box)) return; const cat = x.status || [], of = n => cat.find(r => r.name === n), caps = n => state.captures.filter(c => c.satellite === n).length;
    const years = (a, b) => ((Date.parse(b) - Date.parse(a)) / 3.15576e10).toFixed(1);
    $("#satnowsum").textContent = sats.length ? `${sats.map(s => s.name).join(", ")} in orbit` : "no orbit elements";
    box.innerHTML = `<div class="satcards">${sats.map(s => `<div class="satcard card" data-sat="${esc(s.name)}"><div class="row"><b>${esc(s.name)}</b><span class="satok">in orbit</span><span class="mute small">${of(s.name)?.launch ? `launched ${esc(of(s.name).launch)} · ` : ""}${caps(s.name)} captures here</span></div><div class="satrows small"></div><div class="row"><a class="button" href="#/captures" data-satfocus>On the map</a><a class="button" href="#/satellite" data-satfly>Fly with it</a><a class="button" href="#/hypso/${encodeURIComponent(s.name)}">Status and orbit</a></div></div>`).join("")}${cat.filter(r => r.decay).map(r => `<div class="satcard card gone"><div class="row"><b>${esc(r.name)}</b><span class="mute">re-entered</span></div><p class="small mute">Launched ${esc(r.launch)}, came down ${esc(r.decay)} after ${years(r.launch, r.decay)} years in orbit. Its ${caps(r.name)} captures here stay in the archive.</p></div>`).join("")}</div>${sats.length ? "" : `<p class="mute">The orbit elements are not there yet.</p>`}`;
    const tick = () => { if (!document.body.contains(box)) return clearInterval(t); box.querySelectorAll(".satcard[data-sat]").forEach(card => { const s = sats.find(y => y.name === card.dataset.sat); $(".satrows", card).innerHTML = satRows(s).map(r => `<div>${esc(r)}</div>`).join(""); }); };
    const t = setInterval(tick, 1000); tick();
    box.querySelectorAll("[data-satfocus]").forEach(a => a.onclick = () => { try { localStorage.setItem("hypso.satnowFocus", "true"); } catch { /* */ } });
    box.querySelectorAll("[data-satfly]").forEach(a => a.onclick = satFly);
  });
}
// the front page's banner, and the data disclaimer on About beside the LLM one
const DATA_NOTE = `<p class="llmnote datanote" id="data"><b>Data disclaimer: the products are not final.</b> The processing is built on the hypso package and on several atmospheric correction processors (such as OC-SMART, POLYMER and ACOLITE) that are still being developed and validated for HYPSO. The NetCDF files and other products here are research products, not final or operational ones, and may be changed, renamed or removed at any time. Labelled product releases are made on a best-effort basis and may still contain errors or experimental processing. If you use data from this portal, download it and keep your own copy.</p>`;
const HOME_NOTE_V = 1;                         /* raise when its words change: shown again to those who dismissed it */
const HOME_NOTE = `<p class="homenote" role="note"><button type="button" class="x homenotex" title="Dismiss (the disclaimers stay on About)" aria-label="Dismiss this notice">×</button><b>Research preview.</b> This portal was written with large language models and its code has not been fully reviewed. Its products come from processing that is still being developed and validated for HYPSO: they are not final or operational, and may change, be renamed or be removed at any time. Download and keep a copy of any data you use. <a href="#/about">Disclaimers</a></p>`;
export function home() {
  const processed = state.captures.filter(c => c.processed), latest = processed.find(c => c.hasImages);
  page.innerHTML = `<div class="home"><h1>${SITE}</h1><p class="mute">${state.captures.length} captures, ${processed.length} processed, ${state.datasets.length} datasets. Updated ${esc(when(state.built))}.</p>${read("homeNoteOff", 0) >= HOME_NOTE_V ? "" : HOME_NOTE}
    <form class="search"><input name="q" aria-label="Search" placeholder="Place, target, capture name or date"><button class="primary">Search</button></form>
    <div class="front"><div class="frontleft"><div class="entries"><a class="entry" href="#/captures">${icon("globe")}<span><b>Explore</b>Map and globe, filters and timeline</span></a><a class="entry" href="#/list">${icon("list")}<span><b>Table</b>All captures as a sortable table, with CSV</span></a><a class="entry" href="#/gallery">${icon("play")}<span><b>Gallery</b>Captures one after the other, in order or at random</span></a><a class="entry" href="#/datasets">${icon("layers")}<span><b>Datasets</b>Captures grouped for a purpose</span></a></div>
    <div class="entries second">${viewOnly ? "" : (state.user ? mayRequest() || mayProcess() ? [mayRequest() ? ["#/request/target", "target", "Request a target", "A place that HYPSO should capture"] : ["#/account", "person", "My account", `${esc(state.user.name)}, ${esc(kindOf(state.user))}`], ["#/request/processing", "process", "Capture processing", "Atmospheric correction of captures"]]
      : [["#/account", "person", "My account", `${esc(state.user.name)}, ${esc(kindOf(state.user))}`], state.asking ? ["#/ask", "mail", "Request permissions", "Ask an admin to let you do more"] : ["#/contact", "mail", "Contact", "Orders, requests and datasets need a member account"]]
      : [["#/account", "person", "Sign in", "To order, request targets or processing, and make datasets"], state.asking ? ["#/ask", "mail", "Request an account", ""] : ["#/contact", "mail", "Contact", "Accounts are by invitation"]]).map(([h, k, t, x]) => `<a class="entry quiet" href="${h}">${icon(k)}<span><b>${t}</b>${x}</span></a>`).join("")}</div></div>${latest ? `<section class="latest" aria-label="Newest captures on the map">${mapBox('<span class="pair player"><button type="button" id="lprev" title="Before" aria-label="Before">|◀</button><button type="button" id="lplay" aria-label="Pause">❚❚</button><button type="button" id="lnext" title="Next" aria-label="Next">▶|</button></span>', [SITES_TOO], { selects: '<select id="lproduct" aria-label="What the pictures show" title="What the pictures show, here and on the tiles"></select>', over: '<a class="lcap" id="lcap"></a><div class="gbar"><i></i></div>' })}</section>` : ""}</div>
    <details class="fold" data-fold="captures"><summary>${icon("new")}<h2>Captures</h2><span class="mute" id="newcount"></span></summary>
      <div class="row pager"><span class="pair hometabs" role="tablist" aria-label="Which captures"><button type="button" role="tab" data-htab="newest">Newest</button><button type="button" role="tab" data-htab="popular" title="The most used in the last 30 days: downloaded, rated and in Favourites (♥)">Popular</button><button type="button" role="tab" data-htab="random">Random</button><button type="button" role="tab" data-htab="top" title="The best rated by users">Top rated</button></span><span class="grow"></span>
      <span class="row" data-hpanel="newest"><button type="button" id="newer" aria-label="Newer captures">‹ Newer</button><button type="button" id="older" aria-label="Older captures">Older ›</button><select data-prod="newest" aria-label="Picture of the newest captures"></select>${asPair("newest")}${zoomButton()}</span>
      <span class="row" data-hpanel="featured" hidden><select data-prod="featured" aria-label="Picture of the featured captures"></select>${asPair("featured")}${zoomButton()}</span>
      <span class="row" data-hpanel="random" hidden><button type="button" id="again">Other ones</button><select data-prod="random" aria-label="Picture of the random captures"></select>${asPair("random")}${zoomButton()}</span>
      <span class="row" data-hpanel="popular" hidden><select data-prod="popular" aria-label="Picture of the popular captures"></select>${asPair("popular")}${zoomButton()}</span>
      <span class="row" data-hpanel="top" hidden><a class="button" href="#/captures?stars=1" title="All rated captures in Explore">All rated</a><select data-prod="top" aria-label="Picture of the top rated captures"></select>${asPair("top")}${zoomButton()}</span></div>
      <div id="feattiles" data-hpanel="featured" hidden></div><details class="featmanage" data-hpanel="featured" hidden><summary>Manage the featured captures</summary><div id="featmanage"></div></details><div id="newtiles" tabindex="-1" data-hpanel="newest"></div><div id="randoms" data-hpanel="random" hidden></div><div id="poptiles" data-hpanel="popular" hidden></div><div id="toptiles" data-hpanel="top" hidden></div></details>
    <details class="fold" data-fold="datasets"><summary>${icon("layers")}<h2>Datasets</h2><span class="mute">${state.datasets.length}</span></summary><div class="row pager">${asPair("datasets", false)}</div><div id="homesets"></div></details>
    <details class="fold" data-fold="satnow"><summary>${icon("target")}<h2>HYPSO Status</h2><span class="mute" id="satnowsum"></span></summary><div id="homesat"><p class="mute">Loading the orbits…</p></div></details>
</div>`;
  { const x = $(".homenotex"); if (x) x.onclick = () => { try { localStorage.setItem("hypso.homeNoteOff", JSON.stringify(HOME_NOTE_V)); } catch { /* */ } x.parentElement.remove(); }; }
  homeSat();
  const how = { datasets: "tiles", newest: "tiles", random: "tiles", top: "tiles", popular: "tiles", featured: "carousel", ...read("homeAs", {}) },  prod = { newest: "l1c", random: "l1c", top: "l1c", popular: "l1c", featured: "l1c", ...read("homeProd", {}) }; for (const k of ["newest", "random", "top", "popular", "featured"]) if (!["tiles", "table", "large", "carousel"].includes(how[k])) how[k] = "tiles";
  if (how.datasets !== "table") how.datasets = "tiles"; let feat = [];
  const chose = read("homeTab", null) != null; let page12 = [], random12 = [], top12 = [], pop12 = [], popText = "", tab = ["random", "top", "popular"].includes(read("homeTab", "newest")) ? read("homeTab", "newest") : "newest", newText = "", randText = "", topText = "", featText = "";
  const put = name => {
    const el = $({ datasets: "#homesets", newest: "#newtiles", random: "#randoms", top: "#toptiles", popular: "#poptiles", featured: "#feattiles" }[name]), table = how[name] === "table", list = { datasets: state.datasets, newest: page12, random: random12, top: top12, popular: pop12, featured: feat }[name];
    page.querySelectorAll(`[data-home=${name}] button`).forEach(b => { b.classList.toggle("on", b.dataset.as === how[name]); b.setAttribute("aria-pressed", String(b.dataset.as === how[name])); });
    if (name === "top" && !list.length) { el.innerHTML = `<p class="mute">No capture is rated yet${prod.top === "l1c" ? "" : " with this picture"}. Rate one on its page or in Explore's details: ☆ Rate.</p>`; return; }
    if (name === "popular" && !list.length) { el.innerHTML = `<p class="mute">${state.popular ? `Nothing used in the last 30 days${prod.popular === "l1c" ? "" : " with this picture"}.` : "Loading…"}</p>`; return; }
    if (name === "featured" && !list.length) { el.innerHTML = `<p class="mute">Nothing featured yet.${state.featuredMay ? ` Choose one from a capture's ⋯ menu: ★ Feature on the front page.` : ""}</p>`; return; }
    if (table) (name === "datasets" ? datasetTable : captureTable)(el, list);
    else if (name !== "datasets" && how[name] === "carousel") carousel(el, list, prod[name]);
    else if (name !== "datasets" && how[name] === "large") el.innerHTML = `<div class="bigtiles">${list.map(bigTile(prod[name])).join("")}</div>`;
    else el.innerHTML = `<div class="${name === "datasets" ? "cards" : "thumbs"}">${list.map(name === "datasets" ? datasetCard : tileWith(prod[name])).join("")}</div>`;
  };
  page.querySelectorAll("[data-home] button").forEach(b => b.onclick = () => { const n = b.parentElement.dataset.home; how[n] = b.dataset.as; try { localStorage.setItem("hypso.homeAs", JSON.stringify(how)); } catch { /* */ } put(n); }); put("datasets");
  // with a product chosen on the map, only the captures that have it: no mix of products and RGBs
  const withPic = name => { const k = prod[name], fine = processed.filter(c => !(c.corrupted * 100 > +CORRUPT)); return k === "l1c" ? fine : fine.filter(c => hasPicture(c, k)); };   // badly corrupted ones not, as on the map
  let from = 0; const PAGE = 12, turn = (to, by) => {  // newest captures, 12 at a time
    const all = withPic("newest"); from = Math.max(0, Math.min(to, Math.floor(Math.max(0, all.length - 1) / PAGE) * PAGE)); const list = all.slice(from, from + PAGE);
    page12 = list; put("newest"); newText = list.length ? `newest ${from + 1} to ${from + list.length} of ${all.length} ${prod.newest === "l1c" ? "processed" : "with this picture"}` : "none yet"; if (tab === "newest") $("#newcount").textContent = newText; $("#newer").disabled = !from; $("#older").disabled = from + PAGE >= all.length;
    if (by) $("#newtiles").focus({ preventScroll: true });   // a disabled button or a removed tile would lose the arrow keys
  };
  page.querySelectorAll("[data-prod]").forEach(s => { const n = s.dataset.prod; s.innerHTML = productOptions(prod[n], processed); s.value = prod[n]; s.onchange = () => { prod[n] = s.value; try { localStorage.setItem("hypso.homeProd", JSON.stringify(prod)); } catch { /* */ } n === "newest" ? turn(0) : n === "top" ? drawTop() : n === "featured" ? drawFeat() : n === "popular" ? drawPop() : draw(); }; });
  turn(0); $("#newer").onclick = () => turn(from - PAGE, true); $("#older").onclick = () => turn(from + PAGE, true);
  $("[data-fold=captures]").onkeydown = e => { const d = { ArrowLeft: -PAGE, ArrowRight: PAGE }[e.key]; if (d && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); turn(from + d, true); } };
  const draw = () => { const l = withPic("random").filter(c => c.hasImages); random12 = shuffled(l).slice(0, 12); randText = `12 at random of ${l.length}`; if (tab === "random") $("#newcount").textContent = randText; put("random"); };
  const drawTop = () => {                       // the best rated by users: the average, then how many rated it, then the newest
    const r = c => rateOf(c.name), l = withPic("top").filter(r).sort((a, b) => r(b)[0] - r(a)[0] || r(b)[1] - r(a)[1] || b.ms - a.ms);
    top12 = l.slice(0, 12); topText = l.length ? `the ${top12.length} best rated of ${l.length} rated` : "none rated yet"; if (tab === "top") $("#newcount").textContent = topText; put("top");
  };
  const showTab = t => { tab = t; page.querySelectorAll("[data-htab]").forEach(b => { b.classList.toggle("on", b.dataset.htab === t); b.setAttribute("aria-selected", String(b.dataset.htab === t)); }); page.querySelectorAll("[data-hpanel]").forEach(p => { p.hidden = p.dataset.hpanel !== t; }); $("#newcount").textContent = t === "newest" ? newText : t === "top" ? topText : t === "popular" ? popText : t === "featured" ? featText : randText; try { localStorage.setItem("hypso.homeTab", JSON.stringify(t)); } catch { /* */ } };
  page.querySelectorAll("[data-htab]").forEach(b => b.onclick = () => showTab(b.dataset.htab)); draw(); drawTop(); $("#again").onclick = draw; showTab(tab);
  const drawPop = () => {                       // the most used lately (portal.web.popular): downloads, ratings, hearts
    const fine = new Set(withPic("popular").map(c => c.name)), l = (state.popular || []).filter(p => fine.has(p.capture)).map(p => state.byName.get(p.capture)).filter(Boolean);
    pop12 = l.slice(0, 12); popText = !state.popular ? "" : l.length ? `the ${pop12.length} most used in the last 30 days` : "none yet"; if (tab === "popular") $("#newcount").textContent = popText; put("popular");
  };
  api("popular").then(x => { state.popular = x.popular || []; }, () => { state.popular = []; }).then(() => { if (document.body.contains(page.querySelector("#poptiles"))) drawPop(); });
  const drawFeat = () => { feat = (state.featured || []).map(f => state.byName.get(f.capture)).filter(c => c && c.processed && (prod.featured === "l1c" || hasPicture(c, prod.featured)));
    featText = feat.length ? `${feat.length} chosen by the HYPSO team` : "none yet"; if (tab === "featured") $("#newcount").textContent = featText; put("featured"); manage();
    const fb = page.querySelector('[data-htab="featured"]'); if (fb) { fb.hidden = !feat.length && !state.featuredMay; if (fb.hidden && tab === "featured") showTab("newest"); } };   /* no Featured tab for visitors while none is chosen */
  const manage = () => { const d = $(".featmanage"), box = $("#featmanage"); if (!d) return; d.classList.toggle("may", !!state.featuredMay); if (!state.featuredMay) return;
    const l = state.featured || []; box.innerHTML = l.length ? `<ol class="featlist">${l.map((f, j) => `<li data-cap="${esc(f.capture)}"><a href="#/captures/${encodeURIComponent(f.capture)}">${esc(state.byName.get(f.capture) ? place(state.byName.get(f.capture)) : f.capture)}</a> <small class="mute">${esc(f.capture)}${f.by ? `, by ${esc(f.by)}` : ""}</small><input data-note maxlength="300" placeholder="A note shown with it" value="${esc(f.note)}" aria-label="Note"><span class="pair"><button type="button" class="small" data-mv="-1" ${j ? "" : "disabled"} aria-label="Up">↑</button><button type="button" class="small" data-mv="1" ${j < l.length - 1 ? "" : "disabled"} aria-label="Down">↓</button><button type="button" class="small" data-rm aria-label="Remove">×</button></span></li>`).join("")}</ol>` : "";
    box.innerHTML += `<p class="mute small">Add one from its ⋯ menu (capture page, Explore's details): ★ Feature on the front page. Those with the permission to feature captures choose them.</p><p class="problem small" role="alert"></p>`;
    const take = x => { state.featured = x.featured; state.featuredMay = x.may; drawFeat(); }, fail2 = e => { $(".problem", box).textContent = e.message; };
    box.querySelectorAll("li").forEach(li => { const name = li.dataset.cap;
      $("[data-rm]", li).onclick = () => api("featured/set", { capture: name, on: false }).then(take, fail2);
      $("[data-note]", li).onchange = e => api("featured/set", { capture: name, on: true, note: e.target.value }).then(take, fail2);
      li.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const names = l.map(f => f.capture), j = names.indexOf(name), k = j + +b.dataset.mv; [names[j], names[k]] = [names[k], names[j]]; api("featured/order", { captures: names }).then(take, fail2); }); }); };
  api("featured").then(x => { state.featured = x.featured || []; state.featuredMay = !!x.may; }, () => { state.featured = []; state.featuredMay = false; }).then(() => { if (!document.body.contains(page.querySelector(".home") || document.body)) return; drawFeat(); if (!chose && feat.length) showTab("featured"); });
  if (latest) frontMap(processed.filter(c => c.hasImages && c.map_corners && !(c.corrupted * 100 > +CORRUPT)), () => {}).catch(fail);
  const open = read("homefolds", {});          // which are open is kept in this browser; open until closed
  page.querySelectorAll("[data-fold]").forEach(d => { d.open = open[d.dataset.fold] ?? true; d.ontoggle = () => { open[d.dataset.fold] = d.open; try { localStorage.setItem("hypso.homefolds", JSON.stringify(open)); } catch { /* */ } }; });
  $(".search").onsubmit = e => { e.preventDefault(); location.hash = "#/captures?" + new URLSearchParams({ q: new FormData(e.target).get("q") }); };
}
