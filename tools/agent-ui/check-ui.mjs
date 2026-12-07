// Checks the Agent window against its hard rules, on every rendered combination
// (screen, state, size) in both themes:
//
//   44px        every visible a, button, [role=button], input, select, [tabindex] (and
//               every Tab stop) is at least 44x44 px.
//   network     no request leaves file:// (every request is intercepted; http and https
//               are aborted and fail the run).
//   grids       no element or pseudo-element paints a grid: no repeating gradient and no
//               gradient tiled smaller than its box. List rows are reported on their own.
//               A planted grid must be detected first, or the sweep proves nothing.
//   decoration  no screws, hatch, rails or brackets on list rows, and no screws, hatch,
//               rails or engraving anywhere off the window's main plate (the Settings
//               sheet, a card, a list).
//   chips       a status chip never looks like a button: not a button itself, no pointer
//               cursor (its own, or a key's laid over it), no raised drop shadow, nothing
//               changes on hover.
//   overflow    no horizontal scroll, nothing cut off at the window's or scroller's edge,
//               no words spilling out of a key or chip.
//   hairline    the outer hairline of every control, well, card and housing holds 3:1
//               against the ground it sits on; so does the divider between two rows.
//   keyboard    Tab reaches every control, and each one shows a focus ring at least 2px
//               wide that holds 3:1 against its ground.
//   copy        the words a student sees or hears never use jargon: lock, unlock, conflict,
//               sync, journal, side version, intent, RPC, hash, vault (tooltips included).
//               Upload and download are allowed (v2 decision D5: Mr. Pina's own words for
//               what is moving).
//   tips        every visible button, tab and checkbox, in every state, has a tooltip
//               (data-tip): one plain sentence that is more than the control's own word and
//               ends in a period (0.3.3, N1). A planted control without one is caught. The
//               flows hover a key, a key that is off and a control in the Settings sheet,
//               and reach keys with Tab: the card shows after about 750 ms (300 ms by Tab),
//               inside the window, describes its control, and goes on leaving, on a click and
//               on Escape, which closes nothing else.
//   offline     no file in wwwroot names a web address (the SVG namespace inside a data:
//               URI is the one exception: it is an identifier, never fetched), loads a
//               font with @font-face or anything with @import, or points url() anywhere
//               but data: or an in-page #id (%23id inside a data: URI).
//   flows       clicking (or pressing Enter on) a row moves the view to that file's
//               detail, scrolled to the top with its heading focused, and Back returns to
//               the row; a notice card opens and closes its list; a folder row goes into the
//               folder and a crumb back out; picking files (Shift for a range) and Check
//               out checks them out, says so in the quiet result line, and Escape lets go;
//               the 5,000-file folder keeps fewer than 150 rows drawn and reaches its last
//               file by scrolling and by the End key; each file row offers Check out or
//               Check in beside Open (Open in one column) and its pick key draws an empty
//               box; Check out all asks first, with the count, starting on Cancel; My
//               files lists only my check outs and "waiting to upload" is said once; an
//               unzip is one summary that lists no file twice and agrees with the ring; a
//               file that shares a name is renamed in the app (a taken name and a lost
//               extension refused); the check-out question says to reopen the file and its
//               key checks out and reopens; the Settings sheet, Pause (Resume is the green
//               primary, and nothing to pause while offline), Connect and the one-click
//               folder of your own do what they say. Send feedback has four kinds, What did
//               you try? (1,000 characters, counted near the limit) and the place it is
//               about; Ctrl+Enter sends; a picture shows as it would be sent and can be
//               removed; a picture that can't go keeps the words and offers the note without
//               it; Your feedback says where each note is and that there are no replies, and
//               is hidden on a site without it. On a shared computer: the picker
//               starts on the student in use, arrows move between tiles and Enter picks
//               one, the fourth digit of a PIN sends it (a wrong one says so and the right
//               one opens that student's Home), Escape goes back to the tiles, Switch
//               student brings the picker back, a busy folder offers Wait or a folder of
//               one's own, and Settings > Shared computer offers Remove only where it may
//               be used.
//   tutorial    every step targets an existing control, waits for safe practice, contains
//               keyboard focus, uses 44px controls and readable contrast in both themes down
//               to 320x480, and never sends a practice command to the host. Completion and
//               Skip survive reopening per student; Settings replays; identity changes close
//               practice. Screenshots of all steps go to evidence/tutorial for the UI artifact.
//   logo        the IDEA gear turns (idea-gear-spin, 24s, linear, infinite) when motion is
//               allowed, holds still when the student asks for reduced motion, and is
//               fully painted in both.
//   drawing     (0.3.3, N7 and X-full-render) inside a stand-in WebView2 host: a view the
//               page has already changes nothing in #main, one whose settings alone changed
//               changes the theme and Settings and nothing in #main, a theme pick paints
//               within a frame with 1,401 files under a 4x slower CPU and a view that arrives
//               meanwhile waits for that frame, ten near-identical big views stay under a time
//               budget with the rows reused, and a row's picture is kept when Home is drawn
//               again. Running lines (N8) are added at the foot and never redrawn, the box
//               follows them only from its foot, and the newest line stays in sight in both
//               window sizes. An action counts and marks only the files it touches (N9).
//   bridge      inside a stand-in WebView2 host (no demo transport): the page says ready
//               first, renders Home, detail and Connect from host messages alone, wears
//               effectiveTheme, ignores a stray or unknown message, and every one of the
//               page-to-host types is sent by the control that should send it, carrying
//               exactly the fields BRIDGE.md gives it (an action's requestId included; a
//               drop goes with its files through postMessageWithAdditionalObjects). An
//               'activity' message keeps focus and scroll and patches only the panel and
//               the status line; Not now on the check-out question sends that question's
//               key and hides only it; a kept copy's tone follows HistoryEntryView.routine,
//               never its note; an 'actionResult' shows its words in the quiet line; a
//               view that arrives while the folder dialog is open keeps the typed name.
//               While the host takes Send feedback's picture the dialog is hidden, no text
//               holds an email address, no file picture shows and a view waits; the picture
//               shown is the host's; the offer keeps the note and sends it with no picture;
//               Settings offers Your feedback only while the website has it. The DevTools
//               call that takes a picture again smaller gives half the size at scale 0.5. In
//               a plain browser the theme comes from ?theme= (idea, spaceWhite or
//               space-white) or prefers-color-scheme.
//   shapes      every demo view and file detail has exactly the fields bridge.js documents
//               for each record, and only the words its unions allow (AgentViewContractTests
//               holds the host's C# records to the same typedefs, so the demo can't invent a
//               field the host never sends). A planted extra and missing field are caught.
//   em dash     no U+2014 anywhere in wwwroot (or in these tools, BRIDGE.md, the design
//               review, both screens indexes and docs/overnight).
//
// Exits non-zero on any failure. Run: node tools/agent-ui/check-ui.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { localPageUrl, localRequest, loadPlaywright, combos, comboName, openPage, demoStates, WWWROOT, ROOT, THEMES, SIZES, walkFiles } from './lib.mjs';

const { chromium } = loadPlaywright();
const problems = [];
const tally = {
	pages: 0,
	controls: 0,
	under44: 0,
	network: 0,
	grids: 0,
	rowGrids: 0,
	rowDecoration: 0,
	chipsLikeButtons: 0,
	overflow: 0,
	hairlines: 0,
	hairlineUnder3: 0,
	hairlineMin: Infinity,
	tabStops: 0,
	focusMissed: 0,
	ringFailures: 0,
	ringMin: Infinity,
	jargon: 0,
	flows: 0,
	flowFailures: 0,
	tips: 0,
	tipsMissing: 0,
	emDash: 0
};
function problem(kind, where, detail) {
	problems.push(`${kind.padEnd(10)} ${where}: ${detail}`);
}

/** What a check threw, in one line: its first line and, for a wait that ran out, what it waited for. */
function threw(e) {
	const lines = String((e && e.message) || e).split('\n');
	const waited = lines.find((l) => /waiting for /.test(l));
	return 'threw ' + lines[0] + (waited ? ' (' + waited.trim().replace(/^- /, '') + ')' : '');
}

/* ------------------------------------------------------------- Em dash */

const EM_DASH = String.fromCharCode(0x2014);
const overnight = path.join(ROOT, 'docs', 'overnight');
const scanned = [
	...walkFiles(WWWROOT),
	...walkFiles(path.join(ROOT, 'tools', 'agent-ui')),
	path.join(ROOT, 'docs', 'agent', 'screens', 'README.md'),
	path.join(ROOT, 'docs', 'agent', 'screens', 'v2', 'README.md'),
	path.join(ROOT, 'docs', 'agent', 'DESIGN-REVIEW.md'),
	path.join(ROOT, 'docs', 'agent', 'BRIDGE.md'),
	...(fs.existsSync(overnight) ? walkFiles(overnight) : [])
].filter((f) => fs.existsSync(f) && !/\.(png|jpe?g|gif|ico|webp)$/i.test(f));
// The v2 index must be there to be swept: a missing file would pass in silence.
for (const must of [path.join(ROOT, 'docs', 'agent', 'screens', 'v2', 'README.md'), path.join(ROOT, 'docs', 'agent', 'BRIDGE.md')])
	if (!fs.existsSync(must)) problem('em dash', path.relative(ROOT, must), 'missing, so it was never swept');
for (const file of scanned) {
	const lines = fs.readFileSync(file, 'utf8').split('\n');
	lines.forEach((line, i) => {
		if (line.includes(EM_DASH)) {
			tally.emDash++;
			problem('em dash', path.relative(ROOT, file) + ':' + (i + 1), line.trim().slice(0, 80));
		}
	});
}

/* ------------------------------------------------- Offline, statically */

// What the page ships must name no web address and load no font or stylesheet from
// anywhere. The one http string allowed is the SVG namespace, which a data: URI SVG must
// carry to parse and which no browser fetches.
const SVG_NS = 'http://www.w3.org/2000/svg';
// The other: the app's own pictures host (0.5.4, PageAssets.PictureHost). WebView2 hands every
// ask for it to the Armory host, which answers from this computer; it is mapped to nothing
// else and no request for it ever leaves the computer (the network rule still aborts it here).
const APP_PICTURES = 'https://armory-pictures.local';
function offlineProblems(text) {
	const found = [];
	// Only that exact host: armory-pictures.local.example.com is still a web address.
	const stripped = text.split(SVG_NS).join('').replace(/https:\/\/armory-pictures\.local(?![a-z0-9.-])/gi, '');
	for (const m of stripped.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s'")]*/gi)) found.push('web address ' + m[0].slice(0, 60));
	for (const m of stripped.matchAll(/@font-face|@import/gi)) found.push(m[0]);
	for (const m of stripped.matchAll(/url\(\s*(['"]?)([^'")]*)/gi)) {
		const target = m[2].trim();
		// An in-page reference: #id, or %23id inside a data: URI SVG (its own gradients and clips).
		if (target && !/^(data:|#|%23)/i.test(target)) found.push('url(' + target.slice(0, 40) + ')');
	}
	return found;
}
tally.offline = 0;
// The scan must see a planted address, font and import before its silence means anything.
{
	const planted = offlineProblems(
		"@import url('x.css'); @font-face { src: url(https://fonts.example.com/a.woff2) } a { b: url(\"data:image/svg+xml,%3Csvg xmlns='" + SVG_NS + "'%3E\") }"
	);
	tally.offlinePlanted = planted.length;
	// Five: the import, its url(), the @font-face, its url() and the web address in it.
	if (planted.length < 5) problem('offline', 'planted', `the offline scan found ${planted.length} of 5 planted problems`);
	// The pictures host passes; a web address made to look like it does not.
	if (offlineProblems("var a = '" + APP_PICTURES + "/thumb/x';").length !== 0 || offlineProblems("var b = '" + APP_PICTURES + ".example.com/x';").length !== 1)
		problem('offline', 'planted', 'the offline scan mistook the pictures host or a look-alike');
}
for (const file of walkFiles(WWWROOT).filter((f) => /\.(html|css|js|mjs|json|svg)$/i.test(f))) {
	const lines = fs.readFileSync(file, 'utf8').split('\n');
	lines.forEach((line, i) => {
		for (const what of offlineProblems(line)) {
			tally.offline++;
			problem('offline', path.relative(ROOT, file) + ':' + (i + 1), what);
		}
	});
}

/* ------------------------------------------------------- Demo shapes */

// Every check below runs on the demo's views, so they must be the views the host sends:
// exactly the fields bridge.js documents for each record (a "@typedef {object} Name" with
// its "@property {Type} field" lines), and only the words a union typedef allows.
// AgentViewContractTests holds the host's C# records to the same typedefs.
function readTypedefs(text) {
	const objects = {};
	const unions = {};
	for (const block of text.matchAll(/\/\*\*([\s\S]*?)\*\//g)) {
		const body = block[1];
		const name = body.match(/@typedef\s*\{object\}\s*(\w+)/);
		if (name) objects[name[1]] = [...body.matchAll(/@property\s*\{([^}]*)\}\s*(\w+)/g)].map((m) => ({ field: m[2], type: m[1].trim() }));
		for (const u of body.matchAll(/@typedef\s*\{([^{}]*?)\}\s*(\w+)/g)) {
			const flat = u[1].replace(/\n\s*\*/g, ' ');
			const words = [...flat.matchAll(/'([^']*)'/g)].map((m) => m[1]);
			if (words.length && !flat.replace(/'[^']*'/g, '').replace(/[|\s]/g, '')) unions[u[2]] = words;
		}
	}
	return { objects, unions };
}
const TYPES = readTypedefs(fs.readFileSync(path.join(WWWROOT, 'bridge.js'), 'utf8'));
function shapeProblems(value, type, at, out) {
	const def = TYPES.objects[type];
	if (!def) return out.push(`${at}: bridge.js documents no ${type}`), out;
	if (!value || typeof value !== 'object' || Array.isArray(value)) return out.push(`${at}: not an object (${type})`), out;
	const want = def.map((d) => d.field).sort();
	const have = Object.keys(value).sort();
	if (want.join() !== have.join()) out.push(`${at} (${type}) has {${have.join(', ')}}, bridge.js documents {${want.join(', ')}}`);
	for (const d of def) {
		const v = value[d.field];
		if (v === undefined) continue; // said above
		const nullable = /\bnull\b/.test(d.type);
		if (v === null) {
			if (!nullable) out.push(`${at}.${d.field} is null, bridge.js says ${d.type}`);
			continue;
		}
		const bare = d.type.replace(/\|\s*null/, '').trim();
		if (TYPES.unions[bare] && !TYPES.unions[bare].includes(v)) out.push(`${at}.${d.field} is '${v}', not one of ${bare}`);
		const inner = bare.match(/^(\w+View)(\[\])?$/);
		if (!inner) continue;
		if (!inner[2]) shapeProblems(v, inner[1], `${at}.${d.field}`, out);
		else if (!Array.isArray(v)) out.push(`${at}.${d.field} is not a list`);
		else v.forEach((x, i) => shapeProblems(x, inner[1], `${at}.${d.field}[${i}]`, out));
	}
	return out;
}
tally.shapes = 0;
tally.shapeFailures = 0;
{
	const demo = demoStates();
	const clone = (x) => JSON.parse(JSON.stringify(x));
	for (const [name, st] of Object.entries(demo.states)) {
		const found = shapeProblems(clone(st.view), 'AgentView', name + '.view', []);
		if (st.screens.includes('detail')) {
			const v = st.view;
			let id = st.detailFileId;
			for (const p of v.projects) for (const f of p.folders) for (const r of f.files) if (!id && r.fileId) id = r.fileId;
			shapeProblems(clone(demo.detailFor(name, id, v)), 'FileDetailView', name + '.detail', found);
		}
		tally.shapes++;
		for (const f of found.slice(0, 5)) {
			tally.shapeFailures++;
			problem('shape', 'demo ' + name, f);
		}
		if (found.length > 5) problem('shape', 'demo ' + name, `... and ${found.length - 5} more`);
	}
	// The demo's answers to readMyFeedback and captureWindow (their fields come flat in the
	// messages) are the host's records too.
	const answers = shapeProblems({ state: 'shown', pictures: true, message: null, notes: clone(demo.myFeedback) }, 'FeedbackListView', 'demo myFeedback', []);
	shapeProblems({ ok: true, id: demo.windowShot.id, url: demo.windowShot.url, width: 1120, height: 760, bytes: demo.windowShot.bytes, scaled: false, message: null },
		'WindowShotView', 'demo windowShot', answers);
	tally.shapes++;
	for (const f of answers) {
		tally.shapeFailures++;
		problem('shape', 'demo answers', f);
	}
	// Planted: a row with a field the host never sends and one the host does, left out,
	// and a status word FileStatus doesn't have.
	const planted = clone(demo.states.synced.view);
	const row = planted.projects[0].folders[0].files[0];
	row.holder = null;
	delete row.changed;
	row.status = 'editingByMe';
	tally.shapesPlanted = shapeProblems(planted, 'AgentView', 'planted', []).length;
	if (tally.shapesPlanted < 2) problem('shape', 'planted', `the shape check found ${tally.shapesPlanted} of 2 planted problems`);
}

/* ------------------------------------------------------ In-page probes */

// Words a student never reads or hears in this window. Kept here as source strings so the
// in-page probe and the self-test below use the same list. v2 (decision D5) lets upload
// and download through: "Uploading", "Downloading" and "Moving" are Mr. Pina's words for
// what is happening right now. Every other word stays banned.
const JARGON = [
	'\\block(s|ed|ing)?\\b',
	'\\bunlock',
	'\\bconflict(s|ed|ing)?\\b',
	'\\bsync(s|ed|ing)?\\b',
	'\\bjournal',
	'side[ -]version',
	'\\bintents?\\b',
	'\\bRPC\\b',
	'\\bhash(es)?\\b',
	'\\bvault'
];
// Each pattern must catch the word it is for.
for (const [re, sample] of JARGON.map((src, i) => [
	new RegExp(src, 'i'),
	['Lock held', 'Unlock it', 'Sync conflict', 'Syncing now', 'Journal entry', 'A side version', 'Intent sent', 'RPC failed', 'Hash mismatch', 'Open vault'][i]
])) {
	if (!re.test(sample)) problem('control', 'jargon list', `${re} misses "${sample}"`);
}
// And the list must let the v2 words through, and nothing wider than it means.
for (const fine of ['Uploading 3 of 9 files', 'Downloading 412 of 1,280 files', 'Moving 120 files to Gearbox', 'Checked out by Maria Lopez', 'Blocks of files'])
	for (const src of JARGON) if (new RegExp(src, 'i').test(fine)) problem('control', 'jargon list', `${src} wrongly catches "${fine}"`);

/** Runs in the page. Everything that can be read without moving the mouse or keyboard. */
function inspect(jargonSources) {
	const out = { controls: 0, small: [], grids: [], rowGrids: [], rowDecoration: [], chips: [], overflow: [], hairlines: [], jargon: [], tips: 0, untipped: [] };

	const visible = (el) => {
		const r = el.getBoundingClientRect();
		if (r.width === 0 && r.height === 0) return false;
		if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) return false;
		return true;
	};
	const describe = (el) => {
		const r = el.getBoundingClientRect();
		const text = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
		const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
		return `<${el.tagName.toLowerCase()}${cls}> "${text}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
	};

	// 44px rule.
	const controls = [...document.querySelectorAll('a, button, [role=button], input, select, textarea, summary, [tabindex]')].filter(visible);
	out.controls = controls.length;
	for (const el of controls) {
		const r = el.getBoundingClientRect();
		if (r.width < 44 || r.height < 44) out.small.push(describe(el));
	}

	// Grid backgrounds: a repeating gradient, or a gradient tiled smaller than its box.
	const splitTop = (s) => {
		const parts = [];
		let depth = 0;
		let cur = '';
		for (const ch of s) {
			if (ch === '(') depth++;
			if (ch === ')') depth--;
			if (ch === ',' && depth === 0) {
				parts.push(cur.trim());
				cur = '';
			} else cur += ch;
		}
		if (cur.trim()) parts.push(cur.trim());
		return parts;
	};
	const toPx = (v, box) => {
		if (!v || v === 'auto' || v === 'cover' || v === 'contain') return box;
		if (v.endsWith('%')) return (parseFloat(v) / 100) * box;
		if (v.endsWith('px')) return parseFloat(v);
		return box;
	};
	const repeatPair = (v) => {
		const t = v.trim().split(/\s+/);
		if (t.length === 2) return t;
		if (t[0] === 'repeat-x') return ['repeat', 'no-repeat'];
		if (t[0] === 'repeat-y') return ['no-repeat', 'repeat'];
		return [t[0], t[0]];
	};
	const gridLayers = (el, pseudo) => {
		const cs = getComputedStyle(el, pseudo);
		const img = cs.backgroundImage;
		if (!img || img === 'none') return [];
		if (pseudo && cs.content === 'none') return [];
		const layers = splitTop(img);
		const sizes = splitTop(cs.backgroundSize);
		const repeats = splitTop(cs.backgroundRepeat);
		const r = el.getBoundingClientRect();
		const boxW = pseudo ? parseFloat(cs.width) || r.width : r.width;
		const boxH = pseudo ? parseFloat(cs.height) || r.height : r.height;
		const found = [];
		layers.forEach((layer, i) => {
			if (/repeating-(linear|radial|conic)-gradient/.test(layer)) {
				found.push(layer.slice(0, 60));
				return;
			}
			if (!/gradient\(/.test(layer)) return;
			const [rx, ry] = repeatPair(repeats[i % repeats.length]);
			const size = sizes[i % sizes.length].split(/\s+/);
			const tw = toPx(size[0], boxW);
			const th = toPx(size[1] || 'auto', boxH);
			const tilesX = rx !== 'no-repeat' && tw > 0 && tw < boxW - 0.5;
			const tilesY = ry !== 'no-repeat' && th > 0 && th < boxH - 0.5;
			if (tilesX || tilesY) found.push(`${layer.slice(0, 50)} tiled ${size.join(' ')}`);
		});
		return found;
	};
	for (const el of document.querySelectorAll('*')) {
		if (el.closest('svg')) continue;
		for (const pseudo of [null, '::before', '::after']) {
			for (const g of gridLayers(el, pseudo)) {
				const where = describe(el) + (pseudo || '');
				if (el.closest('.row')) out.rowGrids.push(where + ' ' + g);
				else out.grids.push(where + ' ' + g);
			}
		}
	}

	// Decoration stays on the main plate: nothing on a list row.
	for (const row of document.querySelectorAll('.row')) {
		for (const el of [row, ...row.querySelectorAll('*')]) {
			if (el.matches('.plate-slab, .plate-engrave, .plate-rail, .plate-recess, .plate-title, .group')) out.rowDecoration.push(describe(el));
			for (const pseudo of ['::before', '::after']) {
				const cs = getComputedStyle(el, pseudo);
				if (cs.content !== 'none' && cs.maskImage && cs.maskImage !== 'none') out.rowDecoration.push(describe(el) + pseudo + ' (hatch mask)');
			}
		}
	}

	// Off the main plate (the Settings sheet, a card, a list) there are no screws, hatch,
	// rails or engraving either: decoration belongs to the window's main plate only.
	for (const host of document.querySelectorAll('dialog[open], .panel, .list-well')) {
		if (!visible(host)) continue;
		for (const el of host.querySelectorAll('*')) {
			if (el.matches('.plate-slab, .plate-engrave, .plate-rail')) out.rowDecoration.push(describe(el) + ' (off the main plate)');
			if (el.matches('.plate-title') && ['::before', '::after'].some((ps) => getComputedStyle(el, ps).content !== 'none'))
				out.rowDecoration.push(describe(el) + ' hazard hatch (off the main plate)');
		}
	}

	// Chips are recessed tags, never keys.
	const shadows = (s) =>
		s === 'none'
			? []
			: splitTop(s).map((sh) => {
					const inset = /\binset\b/.test(sh);
					const nums = (sh.replace(/rgba?\([^)]*\)/g, '').match(/-?\d*\.?\d+px/g) || []).map(parseFloat);
					return { inset, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0 };
			  });
	for (const c of document.querySelectorAll('.chip')) {
		if (!visible(c)) continue;
		const cs = getComputedStyle(c);
		const why = [];
		if (c.matches('a, button, [role=button], [tabindex]')) why.push('is itself a control');
		if (cs.cursor === 'pointer') why.push('pointer cursor');
		if (shadows(cs.boxShadow).some((s) => !s.inset && (s.blur > 0 || s.y > 1 || s.spread > 0))) why.push('raised drop shadow');
		if (cs.transform !== 'none') why.push('transformed');
		// What the mouse actually meets over the chip: a key laid over it (a whole-row click
		// target) must not show its pointer hand on the chip. A chip under the open
		// Settings sheet is out of the mouse's reach, so the sheet's own keys don't count.
		const b = c.getBoundingClientRect();
		const cx = b.x + b.width / 2;
		const cy = b.y + b.height / 2;
		const underSheet = !!document.querySelector('dialog[open]') && !c.closest('dialog');
		// A row scrolled out of a box that scrolls on its own (a long My files) is clipped by
		// it: the mouse meets whatever is there instead, never this chip.
		const box = c.closest('[data-scroll-own="true"]');
		const clipped = !!box && (cy < box.getBoundingClientRect().top || cy > box.getBoundingClientRect().bottom);
		if (!underSheet && !clipped && cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
			const top = document.elementFromPoint(cx, cy);
			if (top && !c.contains(top) && getComputedStyle(top).cursor === 'pointer') why.push('covered by a pointer-cursor ' + top.tagName.toLowerCase());
		}
		if (why.length) out.chips.push(describe(c) + ': ' + why.join(', '));
	}

	// Overflow: no horizontal scroll, nothing cut at an edge, no words spilling out.
	const se = document.scrollingElement;
	if (se.scrollWidth > innerWidth + 0.5) out.overflow.push(`page scrolls sideways: ${se.scrollWidth} > ${innerWidth}`);
	const scroller = document.getElementById('scroller');
	const sr = scroller.getBoundingClientRect();
	const sLeft = sr.left + scroller.clientLeft;
	const sRight = sLeft + scroller.clientWidth;
	for (const el of document.querySelectorAll('body *')) {
		if (el.closest('svg') || el.closest('.sprite') || !visible(el)) continue;
		const cs = getComputedStyle(el);
		const r = el.getBoundingClientRect();
		if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1)
			out.overflow.push(describe(el) + ` scrolls sideways (${el.scrollWidth} > ${el.clientWidth})`);
		if (r.right > innerWidth + 0.5 || r.left < -0.5) out.overflow.push(describe(el) + ` leaves the window (${r.left.toFixed(1)}..${r.right.toFixed(1)})`);
		else if (scroller.contains(el) && (r.right > sRight + 0.5 || r.left < sLeft - 0.5))
			out.overflow.push(describe(el) + ` is cut at the scroller's edge (${r.left.toFixed(1)}..${r.right.toFixed(1)} vs ${sLeft.toFixed(1)}..${sRight.toFixed(1)})`);
		if (el.matches('.key, .chip, .pad, .switch, .well, .row-main, h1, h2, h3, p') && el.scrollWidth > el.clientWidth + 1)
			out.overflow.push(describe(el) + ` spills its words (${el.scrollWidth} > ${el.clientWidth})`);
	}

	// Hairlines: the outer edge of a composite border against the ground under it.
	const parse = (s) => {
		const m = s && s.match(/rgba?\(([^)]+)\)/);
		if (!m) return null;
		const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
		return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
	};
	const over = (top, under) => {
		const a = top[3];
		return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
	};
	const lum = (c) => {
		const f = (v) => {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
	};
	const ratio = (a, b) => {
		const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
		return (x + 0.05) / (y + 0.05);
	};
	const groundOf = (el) => {
		const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
		if (el.matches('dialog')) {
			const scrim = parse(getComputedStyle(el, '::backdrop').backgroundColor);
			return scrim ? over(scrim, bodyBg) : bodyBg;
		}
		let p = el.parentElement;
		while (p) {
			const c = parse(getComputedStyle(p).backgroundColor);
			if (c && c[3] >= 0.999) return c;
			p = p.parentElement;
		}
		return bodyBg;
	};
	const edgeSel = '.key, .switch, .well, .list-well, .panel, .display, .history-well, dialog.housing, .pad, .field, .track';
	for (const el of document.querySelectorAll(edgeSel)) {
		if (!visible(el) || el.matches(':disabled, [aria-disabled="true"]')) continue;
		const cs = getComputedStyle(el);
		const ground = groundOf(el);
		let colors;
		if (el.matches('.pad')) colors = [parse(cs.boxShadow)];
		else colors = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parse(cs['border' + s + 'Color']));
		let worst = Infinity;
		for (const c of colors) if (c) worst = Math.min(worst, ratio(over(c, ground), ground));
		out.hairlines.push({ what: describe(el), ratio: worst });
	}
	for (const well of document.querySelectorAll('.list-well')) {
		if (!visible(well) || well.querySelectorAll('.row').length < 2) continue;
		const divider = getComputedStyle(well).getPropertyValue('--plate-divider').trim();
		const probe = document.createElement('span');
		probe.style.color = divider;
		well.appendChild(probe);
		const c = parse(getComputedStyle(probe).color);
		probe.remove();
		const ground = parse(getComputedStyle(well).backgroundColor);
		out.hairlines.push({ what: describe(well) + ' row divider', ratio: ratio(c, ground) });
	}

	// Tips (N1): every visible button, tab and checkbox says what it does in one sentence of its
	// own, more than its word, ending in a period.
	for (const el of document.querySelectorAll('button, [role=button], [role=tab], [role=checkbox], .switch')) {
		if (!visible(el)) continue;
		out.tips++;
		const tip = (el.getAttribute('data-tip') || '').trim();
		const own = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
		if (!tip) out.untipped.push(describe(el) + ': no tooltip');
		else if (!/[.)]$/.test(tip)) out.untipped.push(describe(el) + `: tooltip "${tip.slice(0, 40)}" is not a sentence`);
		else if (tip.replace(/[.\s]+$/, '').toLowerCase() === own.toLowerCase()) out.untipped.push(describe(el) + ': tooltip only repeats its word');
	}

	// Copy: what a student reads or hears (visible text, labels, tooltips) stays plain.
	const words = [document.body.innerText, document.title];
	for (const el of document.querySelectorAll('[aria-label], [title], [data-tip]'))
		words.push(el.getAttribute('aria-label') || '', el.getAttribute('title') || '', el.getAttribute('data-tip') || '');
	const said = words.join('\n');
	for (const re of jargonSources.map((src) => new RegExp(src, 'i'))) {
		const m = said.match(re);
		if (m) out.jargon.push(`"${m[0]}" in "${said.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ')}"`);
	}
	return out;
}

/** Runs in the page: what the keyboard focus is on right now. */
function focusInfo() {
	const el = document.activeElement;
	if (!el || el === document.body || el === document.documentElement) return null;
	const r = el.getBoundingClientRect();
	const cs = getComputedStyle(el);
	const parse = (s) => {
		const m = s && s.match(/rgba?\(([^)]+)\)/);
		if (!m) return null;
		const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
		return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
	};
	const lum = (c) => {
		const f = (v) => {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
	};
	let ground = null;
	for (let p = el.parentElement; p && !ground; p = p.parentElement) {
		const c = parse(getComputedStyle(p).backgroundColor);
		if (c && c[3] >= 0.999) ground = c;
	}
	ground = ground || parse(getComputedStyle(document.body).backgroundColor);
	const ring = parse(cs.outlineColor);
	const [hi, lo] = [lum(ring), lum(ground)].sort((a, b) => b - a);
	return {
		id: el.getAttribute('data-key') || el.id || el.tagName.toLowerCase() + ':' + (el.textContent || '').trim().slice(0, 20),
		tabindex: el.getAttribute('tabindex'),
		w: r.width,
		h: r.height,
		outlineStyle: cs.outlineStyle,
		outlineWidth: parseFloat(cs.outlineWidth),
		ringRatio: (hi + 0.05) / (lo + 0.05)
	};
}

/** Runs in the page: the controls Tab should reach. */
function expectedTabStops() {
	const dialog = document.querySelector('dialog[open]');
	const scope = dialog || document;
	return [...scope.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
		.filter((el) => el.getAttribute('tabindex') !== '-1' && !el.disabled)
		.filter((el) => {
			const r = el.getBoundingClientRect();
			return (r.width > 0 || r.height > 0) && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true }));
		})
		.map((el) => el.getAttribute('data-key') || el.id || el.tagName.toLowerCase() + ':' + (el.textContent || '').trim().slice(0, 20));
}

/* --------------------------------------------------------------- Run */

let browser = await chromium.launch();
const list = combos();
let gridControlChecked = false;

for (const c of list) {
	for (const theme of THEMES) {
		const where = `${comboName(c)} ${theme}`;
		const leaks = [];
		const { context, page } = await openPage(browser, c, theme, {
			onContext: async (ctx) => {
				await ctx.route('**/*', (route) => {
					const url = route.request().url();
					if (/^https?:/i.test(url) && !localRequest(url)) {
						leaks.push(url);
						return route.abort();
					}
					return route.continue();
				});
			},
			onPage: async (p) => {
				p.on('request', (req) => {
					const url = req.url();
					if (!/^(file|data|blob|about):/i.test(url) && !localRequest(url) && !leaks.includes(url)) leaks.push(url);
				});
			}
		});
		tally.pages++;
		if (tally.pages % 50 === 0) console.log(`Checked ${tally.pages} rendered pages.`);

		const r = await page.evaluate(inspect, JARGON);
		tally.controls += r.controls;
		for (const s of r.small) {
			tally.under44++;
			problem('44px', where, s);
		}
		for (const g of r.grids) {
			tally.grids++;
			problem('grid', where, g);
		}
		for (const g of r.rowGrids) {
			tally.rowGrids++;
			problem('row grid', where, g);
		}
		for (const d of r.rowDecoration) {
			tally.rowDecoration++;
			problem('row decor', where, d);
		}
		for (const ch of r.chips) {
			tally.chipsLikeButtons++;
			problem('chip', where, ch);
		}
		for (const o of r.overflow) {
			tally.overflow++;
			problem('overflow', where, o);
		}
		for (const j of r.jargon) {
			tally.jargon++;
			problem('copy', where, j);
		}
		tally.tips += r.tips;
		for (const u of r.untipped) {
			tally.tipsMissing++;
			problem('tips', where, u);
		}
		for (const h of r.hairlines) {
			tally.hairlines++;
			tally.hairlineMin = Math.min(tally.hairlineMin, h.ratio);
			if (h.ratio < 3) {
				tally.hairlineUnder3++;
				problem('hairline', where, `${h.what} edge ${h.ratio.toFixed(2)}:1`);
			}
		}

		// A chip does nothing on hover: its paint and box stay put.
		const chips = await page.$$('.chip');
		for (const chip of chips.slice(0, 3)) {
			if (!(await chip.isVisible())) continue;
			const read = () => chip.evaluate((el) => {
				const cs = getComputedStyle(el);
				const b = el.getBoundingClientRect();
				return [cs.boxShadow, cs.transform, cs.backgroundImage, cs.cursor, b.x, b.y, b.width, b.height].join('|');
			});
			await chip.scrollIntoViewIfNeeded();
			const before = await read();
			await chip.hover({ force: true });
			const after = await read();
			if (before !== after) {
				tally.chipsLikeButtons++;
				problem('chip', where, 'changes on hover');
			}
		}
		await page.mouse.move(0, 0);

		// The grid sweep must see a planted grid before its silence means anything.
		if (!gridControlChecked && c.screen === 'home') {
			await page.evaluate(() => {
				const rows = document.querySelectorAll('.row');
				rows[0].style.backgroundImage =
					'linear-gradient(90deg, rgba(255,0,0,.4) 1px, transparent 1px), linear-gradient(rgba(255,0,0,.4) 1px, transparent 1px)';
				rows[0].style.backgroundSize = '8px 8px';
				rows[0].style.backgroundRepeat = 'repeat';
				rows[1].style.backgroundImage = 'repeating-linear-gradient(0deg, rgba(0,0,0,.3) 0 1px, transparent 1px 6px)';
			});
			const withPlant = await page.evaluate(inspect, JARGON);
			await page.evaluate(() => document.querySelectorAll('.row').forEach((row) => row.removeAttribute('style')));
			tally.gridControl = withPlant.rowGrids.length;
			if (tally.gridControl < 3) problem('grid', where, `planted grid layers were not all detected (found ${tally.gridControl} of 3)`);
			gridControlChecked = true;
		}

		// Keyboard: Tab reaches every control, each with a visible ring.
		const expected = new Set(await page.evaluate(expectedTabStops));
		const reached = new Set();
		const budget = expected.size * 2 + 6;
		for (let i = 0; i < budget && reached.size < expected.size; i++) {
			await page.keyboard.press('Tab');
			const f = await page.evaluate(focusInfo);
			if (!f) continue;
			if (f.tabindex === '-1') continue;
			if (!reached.has(f.id)) {
				reached.add(f.id);
				tally.tabStops++;
				if (f.w < 44 || f.h < 44) {
					tally.under44++;
					problem('44px', where, `tab stop ${f.id} is ${f.w.toFixed(1)}x${f.h.toFixed(1)}`);
				}
				tally.ringMin = Math.min(tally.ringMin, f.ringRatio);
				if (f.outlineStyle === 'none' || !(f.outlineWidth >= 2) || f.ringRatio < 3) {
					tally.ringFailures++;
					problem('focus', where, `${f.id} ring ${f.outlineStyle} ${f.outlineWidth}px ${f.ringRatio.toFixed(2)}:1`);
				}
			}
		}
		for (const id of expected) {
			if (!reached.has(id)) {
				tally.focusMissed++;
				problem('keyboard', where, `Tab never reached ${id}`);
			}
		}

		for (const url of leaks) {
			tally.network++;
			problem('network', where, url);
		}
		await context.close();
	}
}
/* ------------------------------------------------- Positive controls */

// Each detector must catch a planted defect, or its silence above proves nothing.
{
	const c = { screen: 'home', state: 'synced', size: SIZES[0] };
	const leaks = [];
	const { context, page } = await openPage(browser, c, 'idea', {
		bypassCSP: true,
		onContext: async (ctx) => {
			await ctx.route('**/*', (route) => {
				const url = route.request().url();
				if (/^https?:/i.test(url) && !localRequest(url)) {
					leaks.push(url);
					return route.abort();
				}
				return route.continue();
			});
		}
	});
	await page.evaluate(() => {
		const main = document.querySelector('.main-col');
		main.insertAdjacentHTML('beforeend', '<button style="min-width:0;min-height:0;width:30px;height:30px;padding:0">x</button>');
		main.insertAdjacentHTML('beforeend', '<div style="width:3000px;height:4px"></div>');
		main.insertAdjacentHTML('beforeend', '<p>Lock held by Maria</p>');
		// A key with no tooltip, and one whose tooltip uses a word a student never reads.
		main.insertAdjacentHTML('beforeend', '<button class="key" type="button">Untipped</button>');
		main.insertAdjacentHTML('beforeend', '<button class="key" type="button" data-tip="Sync this folder.">Tipped</button>');
		main.insertAdjacentHTML('beforeend', '<img alt="" src="https://example.invalid/planted.png">');
		document.querySelector('.chip').style.cursor = 'pointer';
		// A rail planted on a card, off the main plate.
		[...document.querySelectorAll('.panel')].find((p) => p.getClientRects().length).insertAdjacentHTML('beforeend', '<span class="plate-rail"></span>');
		// A row chip dropped back under the row's whole-row key, so the hand shows on it.
		document.querySelectorAll('.row .chip')[1].style.zIndex = 'auto';
		const key = document.querySelector('[data-key="hdr-settings"]');
		key.style.borderColor = getComputedStyle(document.body).backgroundColor;
	});
	await page.waitForTimeout(200);
	const r = await page.evaluate(inspect, JARGON);
	const caught = {
		'44px': r.small.length > 0,
		chip: r.chips.length > 0,
		'chip cover': r.chips.some((x) => /covered by a pointer-cursor/.test(x)),
		decoration: r.rowDecoration.some((x) => /off the main plate/.test(x)),
		overflow: r.overflow.length > 0,
		hairline: r.hairlines.some((h) => h.ratio < 3),
		copy: r.jargon.length > 0,
		tips: r.untipped.some((x) => /Untipped/.test(x)),
		'tip copy': r.jargon.some((x) => /Sync this folder/i.test(x)),
		network: leaks.length > 0
	};
	tally.controlsCaught = Object.values(caught).filter(Boolean).length;
	tally.controlsPlanted = Object.keys(caught).length;
	for (const [k, ok] of Object.entries(caught)) if (!ok) problem('control', 'planted defects', `the ${k} check missed a planted defect`);
	await context.close();
}

/* -------------------------------------------------------------- Flows */

async function flow(name, size, state, run, screen) {
	const c = { screen: state === 'signedOut' ? 'connect' : screen || 'home', state, size };
	const { context, page } = await openPage(browser, c, 'idea');
	const where = `flow ${name} ${size.w}x${size.h}`;
	tally.flows++;
	try {
		const fails = [];
		page.on('pageerror', (e) => fails.push('page error: ' + e.message));
		await run(page, (ok, what) => {
			if (!ok) fails.push(what);
		});
		for (const f of fails) {
			tally.flowFailures++;
			problem('flow', where, f);
		}
	} catch (e) {
		tally.flowFailures++;
		problem('flow', where, threw(e));
	}
	await context.close();
}
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => r())), 30)));
const where = (page) =>
	page.evaluate(() => ({
		screen: document.body.getAttribute('data-screen'),
		top: document.getElementById('scroller').scrollTop,
		focus: document.activeElement && (document.activeElement.id || document.activeElement.getAttribute('data-key')),
		title: (document.getElementById('detail-title') || {}).textContent || null,
		history: document.querySelectorAll('.history-list > li').length
	}));
const text = async (page, sel) => ((await page.textContent(sel).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
// A row is clicked where its name is (a narrow row's tag may lie over its middle; a click
// on the tag opens the row too, but Playwright would wait for the key itself).
const clickRow = async (page, key) => {
	const sel = `[data-key="${key}"]`;
	await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' }));
	const box = await page.$eval(sel, (el) => {
		const r = el.getBoundingClientRect();
		return { w: r.width, h: r.height };
	});
	await page.click(sel, { position: { x: Math.round(box.w * 0.55), y: Math.min(16, Math.round(box.h / 3)) } });
};
const toBottom = (page) =>
	page.evaluate(() => {
		for (const id of ['recess-scroll', 'scroller']) {
			const e = document.getElementById(id);
			if (e) e.scrollTop = e.scrollHeight;
		}
	});

for (const size of SIZES) {
	await flow('row opens detail', size, 'checkedOutByOther', async (page, expect) => {
		await toBottom(page);
		await settle(page);
		await clickRow(page, 'row-f-wheel-hub');
		await page.waitForSelector('.history-list');
		let s = await where(page);
		expect(s.screen === 'detail', `screen is ${s.screen}, not detail`);
		expect(s.top === 0, `detail opened scrolled to ${s.top}, not the top`);
		expect(s.focus === 'detail-title', `focus is on ${s.focus}, not the heading`);
		expect(s.title === 'Wheel-Hub.SLDPRT', `heading says ${s.title}`);
		expect(s.history > 0, 'no history rows');
		const free = await page.$$eval('.detail-act button', (b) => b.map((x) => x.textContent.trim()));
		expect(free.join('|') === 'Open|Check out|Check out and open|Move to Trash|Move file|Show in folder', `an available file offers ${free.join(', ')}`);
		expect(/Available\. ?Check it out to make changes\./.test(await text(page, '.who-panel')), 'Checked out does not say the file is available');
		await page.click('[data-key="back"]');
		await settle(page);
		s = await where(page);
		expect(s.screen === 'home', `Back went to ${s.screen}`);
		expect(s.focus === 'row-f-wheel-hub', `Back put focus on ${s.focus}, not the row that opened detail`);
		await page.focus('[data-key="row-mine:f-gearbox"]');
		await page.keyboard.press('Enter');
		await page.waitForSelector('.history-list');
		s = await where(page);
		expect(s.screen === 'detail' && s.title === 'Gearbox.SLDASM', `Enter on a row opened ${s.title}`);
		expect(s.focus === 'detail-title', `Enter left focus on ${s.focus}`);
		const mine = await page.$$eval('.detail-act button', (b) => b.map((x) => x.textContent.trim()));
		expect(mine.join('|') === 'Open|Check in|Undo check out|Move file|Show in folder', `a file I have checked out offers ${mine.join(', ')}`);
		await page.click('[data-key="back"]');
		await settle(page);
		await clickRow(page, 'row-f-plate-left');
		await page.waitForSelector('.history-list');
		const holder = await text(page, '.holder-line');
		expect(/Checked out by Maria Lopez on LAB-PC-07/.test(holder), `holder line says "${holder}"`);
		const email = await text(page, '.who-email');
		expect(email === 'maria.lopez@boscotech.edu', `Checked out gives no way to reach Maria (${email})`);
		const taken = await page.$$eval('.detail-act button', (b) => b.map((x) => x.textContent.trim()));
		expect(taken.join('|') === 'Open|Show in folder', `a file Maria has checked out offers ${taken.join(', ')}`);
		const page2 = await page.content();
		expect(!/double-click/i.test(page2), 'the page still tells the student to double-click');
	});
	await flow('a chip in a row opens the row', size, 'checkedOutByOther', async (page, expect) => {
		const chip = 'li.row:has([data-key="row-f-plate-left"]) .chip.who';
		const cursor = await page.$eval(chip, (c) => getComputedStyle(c).cursor);
		expect(cursor !== 'pointer', `the chip shows a ${cursor} cursor`);
		await page.click(chip);
		await page.waitForSelector('.history-list');
		const s = await where(page);
		expect(s.screen === 'detail' && s.title === 'Plate-Left.SLDPRT', `clicking the chip opened ${s.screen} ${s.title}`);
		expect(s.top === 0 && s.focus === 'detail-title', `top ${s.top}, focus ${s.focus}`);
	});
	await flow('every row says who has it checked out', size, 'checkedOutByOther', async (page, expect) => {
		const lines = await page.$$eval('#vl-browser .vrow:not(.folder-item)', (rows) =>
			rows.map((r) => [r.querySelector('.row-name').textContent, (r.querySelector('.chip.who') || r.querySelector('.row-avail') || {}).textContent || ''])
		);
		expect(lines.length >= 5, `only ${lines.length} file rows drawn`);
		for (const [name, mark] of lines) expect(/^(?:[A-Z]{1,2})?(Checked out by .+|Available)$/.test(mark.trim()), `${name} shows "${mark}" for who has it`);
		const plate = lines.find((l) => l[0] === 'Plate-Left.SLDPRT');
		expect(plate && /Checked out by Maria Lopez on LAB-PC-07$/.test(plate[1]), 'Plate-Left does not say Maria has it');
		const gearbox = lines.find((l) => l[0] === 'Gearbox.SLDASM');
		expect(gearbox && /Checked out by you$/.test(gearbox[1]), 'Gearbox does not say I have it');
		const avail = await page.$$eval('.row-avail', (a) => a.length);
		const chips = await page.$$eval('.chip.who', (c) => c.filter((x) => /Available/.test(x.textContent)).length);
		expect(avail > 0 && chips === 0, 'Available is a chip, not plain meta text');
	});
	await flow('notice list opens and closes', size, 'groupedNotices', async (page, expect) => {
		const k = '[data-key="nt-expand-nameShared"]';
		expect((await page.getAttribute(k, 'aria-expanded')) === 'false', 'the list starts open');
		await page.click(k);
		await settle(page);
		expect((await page.getAttribute(k, 'aria-expanded')) === 'true', 'the list did not open');
		// A line before each reason (0.4.2) is not a file's row.
		const rows = await page.$$eval('.attn-card[data-kind="nameShared"] .vrow:not(.reason-row)', (r) => r.length);
		expect(rows > 0 && rows <= 14, `the open list draws ${rows} rows`);
		const f = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
		expect(f === 'nt-expand-nameShared', `opening the list moved focus to ${f}`);
		await page.click(k);
		await settle(page);
		expect(!(await page.$('.attn-card[data-kind="nameShared"] .vrow')), 'the list did not close');
		const kinds = await page.$$eval('.attn-card', (c) => c.map((x) => x.getAttribute('data-kind')));
		expect(new Set(kinds).size === kinds.length, 'two cards of one kind: ' + kinds.join(', '));
		const said = await page.evaluate(() => document.body.innerText);
		expect(!/SolidWorks year not checked/i.test(said), 'SolidWorks year not checked shows on Home');
	});
	await flow('folders: in, deeper, and back out', size, 'synced', async (page, expect) => {
		await page.click('[data-key="row-dir:Drivetrain"]');
		await settle(page);
		expect((await text(page, '.crumb-here')) === 'Drivetrain', `went into ${await text(page, '.crumb-here')}`);
		expect(!!(await page.$('[data-key="row-f-wheel-hub"]')), 'Drivetrain does not list Wheel-Hub');
		await page.click('[data-key="row-dir:Drivetrain/Gearbox"]');
		await settle(page);
		expect(/^Robot 2027\s*›\s*Drivetrain\s*›\s*Gearbox$/.test(await text(page, '.crumbs')), `the crumbs say ${await text(page, '.crumbs')}`);
		await page.click('[data-key="crumb-"]');
		await settle(page);
		expect((await text(page, '.crumb-here')) === 'Robot 2027', `the top crumb went to ${await text(page, '.crumb-here')}`);
		const keys = await page.$$eval('.folder-keys button', (b) => b.map((x) => x.getAttribute('data-key')));
		expect(!keys.includes('fk-rename') && !keys.includes('fk-delete'), 'the project folder offers Rename or Delete');
	});
	await flow('select, check out, let go', size, 'checkedOutByOther', async (page, expect) => {
		await page.click('[data-key="sel-f-plate-right"]');
		await settle(page);
		await page.click('[data-key="sel-f-wheel-hub"]', { modifiers: ['Shift'] });
		await settle(page);
		expect((await text(page, '.sel-count')) === '2 selected', `the bar says ${await text(page, '.sel-count')}`);
		const on = await page.$$eval('.sel-key[aria-checked="true"]', (k) => k.map((x) => x.getAttribute('data-key')));
		expect(on.join() === 'sel-f-plate-right,sel-f-wheel-hub', `selected ${on.join(', ')}`);
		await page.click('[data-key="sel-out"]');
		await settle(page);
		expect((await text(page, '#result-word')) === 'Checked out 2 files.', `the result line says "${await text(page, '#result-word')}"`);
		expect((await page.getAttribute('#result', 'data-on')) === 'true', 'the result line did not show');
		expect(/Checked out by you$/.test(await text(page, 'li.row:has([data-key="row-f-wheel-hub"]) .chip.who')), 'Wheel-Hub does not say I have it now');
		// N9: the answer to an action on several files stays as the Last action, until OK.
		expect((await text(page, '#last-action .last-words')) === 'Checked out 2 files.', `the Last action says "${await text(page, '#last-action .last-words')}"`);
		await page.keyboard.press('Escape');
		await settle(page);
		expect(!(await page.$('.sel-bar')), 'Escape did not let go of the selection');
		if (size.w === SIZES[0].w) {
			await page.waitForTimeout(8400);
			expect((await page.getAttribute('#result', 'data-on')) === 'false', 'the line at the foot did not fade');
			expect(!!(await page.$('#last-action')), 'the Last action faded with the line at the foot');
		}
		await page.click('[data-key="last-ok"]');
		await settle(page);
		expect(!(await page.$('#last-action')), 'OK did not put the Last action away');
	});
	await flow('folder dialog: refuses a bad name, renames, follows', size, 'checkedOutByOther', async (page, expect) => {
		await page.click('[data-key="fk-rename"]');
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('ask').open), 'Rename folder did not ask');
		expect((await page.inputValue('#ask-name')) === 'Drivetrain', 'the field does not start with the name');
		await page.fill('#ask-name', 'Drive/train');
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(/can't use/.test(await text(page, '#ask-error')), `a slash was not refused: "${await text(page, '#ask-error')}"`);
		await page.fill('#ask-name', 'Chassis');
		await page.keyboard.press('Enter');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Enter did not rename');
		expect((await text(page, '#result-word')) === 'Renamed Drivetrain to Chassis.', `the result says "${await text(page, '#result-word')}"`);
		expect((await text(page, '.crumb-here')) === 'Chassis', `after the rename the list shows ${await text(page, '.crumb-here')}`);
		await page.click('[data-key="fk-delete"]');
		await settle(page);
		const words = await text(page, '#ask-words');
		expect(/the 8 files in it/.test(words) && /keeps all its old versions/.test(words), `Delete folder says "${words}"`);
		await page.keyboard.press('Escape');
		await settle(page);
		const f = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
		expect(f === 'fk-delete', `closing the dialog put focus on ${f}`);
	});
	await flow('5,000 files stay windowed', size, 'bigProject', async (page, expect) => {
		const drawn = () => page.$$eval('.vrow', (r) => r.length);
		let n = await drawn();
		expect(n < 150, `${n} rows are drawn for 5,000 files`);
		expect((await page.getAttribute('#vl-browser', 'data-total')) === '5000', 'the list does not know its 5,000 files');
		expect(/^4,9\d\d more files below$/.test(await text(page, '#recess-cue .cue-word, #window-cue .cue-word')) || size.w < 761, `the cue says "${await text(page, '#recess-cue .cue-word')}"`);
		await toBottom(page);
		await settle(page);
		await settle(page);
		const last = await page.$eval('#vl-browser', (ul) => {
			const rows = ul.querySelectorAll('.vrow');
			return rows.length ? rows[rows.length - 1].getAttribute('data-i') : null;
		});
		expect(last === '4999', `scrolled to the bottom, the last row drawn is ${last}`);
		n = await drawn();
		expect(n < 150, `${n} rows are drawn at the bottom`);
		await page.focus('#vl-browser [data-rove="row"][tabindex="0"]');
		await page.keyboard.press('Home');
		await settle(page);
		const at = () => page.evaluate(() => (document.activeElement.closest('li[data-i]') || { getAttribute: () => null }).getAttribute('data-i'));
		expect((await at()) === '0', `Home went to row ${await at()}`);
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		expect((await at()) === '2', `two downs went to row ${await at()}`);
		await page.keyboard.press('End');
		await settle(page);
		expect((await at()) === '4999', `End went to row ${await at()}`);
		const vis = await page.evaluate(() => {
			const r = document.activeElement.getBoundingClientRect();
			return r.top >= 0 && r.bottom <= innerHeight;
		});
		expect(vis, 'the last row is focused but out of sight');
		n = await drawn();
		expect(n < 150, `${n} rows are drawn after End`);
		const tabbable = await page.$$eval('#vl-browser [data-rove]:not([tabindex="-1"])', (k) => new Set(k.map((x) => x.closest('li').getAttribute('data-i'))).size);
		expect(tabbable === 1, `${tabbable} rows are in the Tab order, not one`);
	});
	await flow('a row checks out and checks in', size, 'checkedOutByOther', async (page, expect) => {
		const keys = await page.$$eval('#vl-browser .vrow:not(.folder-item)', (rows) =>
			rows.map((r) => [r.querySelector('.row-name').textContent, [...r.querySelectorAll('.row-extra .key')].map((k) => k.getAttribute('aria-label')).join('|')])
		);
		const of = (n) => (keys.find((k) => k[0] === n) || [n, 'no row'])[1];
		expect(of('Wheel-Hub.SLDPRT') === 'Check out Wheel-Hub.SLDPRT|Open Wheel-Hub.SLDPRT', `an available row offers ${of('Wheel-Hub.SLDPRT')}`);
		expect(of('Gearbox.SLDASM') === 'Check in Gearbox.SLDASM|Open Gearbox.SLDASM', `my row offers ${of('Gearbox.SLDASM')}`);
		expect(of('Plate-Left.SLDPRT') === 'Open Plate-Left.SLDPRT', `Maria's row offers ${of('Plate-Left.SLDPRT')}`);
		const opens = await page.$$eval('#vl-browser .vrow:not(.folder-item) [data-rove="open"]', (k) => [...new Set(k.map((x) => Math.round(x.getBoundingClientRect().left)))]);
		expect(opens.length === 1, `Open is not one column down the list (left edges ${opens.join(', ')})`);
		// The pick key draws its empty box before anything is picked.
		const box = await page.$eval('[data-key="sel-f-wheel-hub"] .sel-box', (el) => {
			const cs = getComputedStyle(el);
			return [cs.borderTopStyle, parseFloat(cs.borderTopWidth), Math.round(el.getBoundingClientRect().width)].join(' ');
		});
		expect(box === 'solid 2 20', `the empty pick box is "${box}"`);
		await page.click('[data-key="state-f-wheel-hub"]');
		await settle(page);
		expect((await text(page, '#result-word')) === 'Checked out Wheel-Hub.SLDPRT.', `Check out said "${await text(page, '#result-word')}"`);
		expect(/Checked out by you$/.test(await text(page, 'li.row:has([data-key="row-f-wheel-hub"]) .chip.who')), 'Wheel-Hub does not say I have it');
		expect((await page.getAttribute('[data-key="state-f-wheel-hub"]', 'aria-label')) === 'Check in Wheel-Hub.SLDPRT', 'the row key did not turn into Check in');
		await page.click('[data-key="state-f-wheel-hub"]');
		await settle(page);
		expect((await text(page, '#result-word')) === 'Checked in Wheel-Hub.SLDPRT.', `Check in said "${await text(page, '#result-word')}"`);
	});
	await flow('check out this folder asks first', size, 'synced', async (page, expect) => {
		await page.click('[data-key="fk-out"]');
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('ask').open), 'Check out all did not ask');
		const words = (await text(page, '#ask-words')).replace(/\u00a0/g, ' ');
		expect(
			words === 'Check out 16 files in Robot 2027 and its folders? Nobody else can save them until you check them in. 1 other file is checked out by someone else, and stays with them.',
			`Check out all asks "${words}"`
		);
		const f = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
		expect(f === 'ask-cancel', `the question starts on ${f}, not Cancel`);
		expect(!(await page.$eval('[data-key="ask-ok"]', (b) => b.classList.contains('primary'))), 'Check out all is the primary key');
		await page.keyboard.press('Enter');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Enter on Cancel did not close the question');
		expect((await page.getAttribute('#result', 'data-on')) !== 'true', 'Cancel checked files out');
		await page.click('[data-key="fk-out"]');
		await settle(page);
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(/^Checked out 16 of 18 files\. Alex Kim has 1 of them checked out\.$/.test(await text(page, '#result-word')), `the answer says "${await text(page, '#result-word')}"`);
	});
	await flow('My files is my check outs; waiting is said once', size, 'offlineWaiting', async (page, expect) => {
		const names = (await page.$$eval('#vl-mine .row-name', (r) => r.map((x) => x.textContent))).sort();
		expect(names.join() === 'Gearbox.SLDASM,Plate-Right.SLDPRT', `My files lists ${names.join(', ')}`);
		const said = (await page.evaluate(() => document.body.innerText)).match(/waiting to upload/gi) || [];
		expect(said.length === 1, `"waiting to upload" is said ${said.length} times`);
	});
	await flow('one import summary, no file listed twice', size, 'importSummary', async (page, expect) => {
		const mine = await page.$$eval('#vl-mine .row-name', (r) => r.map((x) => x.textContent));
		expect(mine.join() === 'Gearbox.SLDASM', `My files lists ${mine.join(', ')}`);
		const cards = await page.$$eval('.attn-card', (c) => c.map((x) => x.getAttribute('data-kind')));
		expect(cards.join() === 'import,nameShared', `the cards are ${cards.join(', ')}`);
		expect(!(await page.$('[data-key="nt-expand-import"]')), 'the import summary lists the files the name card lists');
		const title = (await text(page, '.attn-card[data-kind="import"] .attn-title')).replace(/\u00a0/g, ' ');
		expect(title === 'Added 4,987 of 5,000 files to Robot 2027 \u203a CopyDesignTemp', `the summary says "${title}"`);
		const ring = (await text(page, '.gauge-words')).replace(/\u00a0/g, ' ');
		expect(ring === 'All 5,010 team files are up to date on LAB-PC-14.', `the ring says "${ring}"`);
	});
	await flow('rename a file that shares a name, in the app', size, 'groupedNotices', async (page, expect) => {
		await page.click('[data-key="nt-expand-nameShared"]');
		await settle(page);
		const item = 'ni:nameShared:Robot 2027/CopyDesignTemp/Bracket.SLDPRT';
		const hint = await page.getAttribute(`[data-key="row-${item}"]`, 'data-tip');
		expect(hint === 'See the Bracket.SLDPRT in Robot 2027 \u203a Intake, the file that already has this name.', `the row goes to "${hint}"`);
		await page.click(`[data-key="rename-${item}"]`);
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('ask').open), 'Rename did not ask');
		const picked = await page.evaluate(() => {
			const f = document.getElementById('ask-name');
			return f.value.slice(f.selectionStart, f.selectionEnd);
		});
		expect(picked === 'Bracket', `the field picks "${picked}", not the name before its .SLDPRT`);
		await page.fill('#ask-name', 'Plate-Left.SLDPRT');
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(/already has a file named Plate-Left\.SLDPRT/.test(await text(page, '#ask-error')), `a taken name was not refused: "${await text(page, '#ask-error')}"`);
		await page.fill('#ask-name', 'Bracket-Intake');
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(/Keep \.SLDPRT at the end/.test(await text(page, '#ask-error')), `a lost .SLDPRT was not refused: "${await text(page, '#ask-error')}"`);
		await page.fill('#ask-name', 'Bracket-Intake.SLDPRT');
		await page.keyboard.press('Enter');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Enter did not rename');
		expect((await text(page, '#result-word')) === 'Renamed Bracket.SLDPRT to Bracket-Intake.SLDPRT.', `the answer says "${await text(page, '#result-word')}"`);
		const title = (await text(page, '.attn-card[data-kind="nameShared"] .attn-title')).replace(/\u00a0/g, ' ');
		expect(title === '13 files share a name with other files in this project', `the card now says "${title}"`);
	});
	await flow('the check-out question', size, 'checkoutPrompt', async (page, expect) => {
		const words = (await text(page, '.prompt-card .attn-detail')).replace(/\u00a0/g, ' ');
		expect(words === 'SolidWorks opened it read-only. Check it out, then close it in SolidWorks and open it again here to save changes.', `the question says "${words}"`);
		const keys = await page.$$eval('.prompt-card button', (b) => b.map((x) => x.textContent.trim()));
		expect(keys.join('|') === 'Check out and reopen|Not now', `the question offers ${keys.join(', ')}`);
		await page.click('[data-key="prompt-checkout"]');
		await settle(page);
		expect(!(await page.$('.prompt-card')), 'the question stayed after Check out and reopen');
		expect(/^Checked out Plate-Left\.SLDPRT\. Close Plate-Left\.SLDPRT in SolidWorks first/.test(await text(page, '#result-word')), `the answer says "${await text(page, '#result-word')}"`);
	});
	await flow('report a problem', size, 'synced', async (page, expect) => {
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		await page.click('[data-key="set-report"]');
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('ask').open && !document.getElementById('settings').open), 'Report a problem did not open over Home');
		expect((await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'ask-report', 'the words field does not have focus');
		expect((await page.getAttribute('[data-key="ask-kind-bug"]', 'aria-pressed')) === 'true', 'a report does not start as a bug');
		await page.click('[data-key="ask-kind-other"]');
		expect((await page.getAttribute('[data-key="ask-kind-other"]', 'aria-pressed')) === 'true' && (await page.getAttribute('[data-key="ask-kind-bug"]', 'aria-pressed')) === 'false', 'Other did not become the kind');
		await page.fill('#ask-report', 'The ring stayed at 0 after I signed in.');
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Send left the dialog open');
		expect((await text(page, '#result-word')) === 'Sent. Thank you for telling us.', `the answer says "${await text(page, '#result-word')}"`);
		expect((await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-key'))) === 'hdr-settings', 'focus did not come back to Settings');
	});
	await flow('send feedback, the same as the website\'s', size, 'synced', async (page, expect) => {
		await page.click('[data-key="row-dir:Drivetrain"]');
		await settle(page);
		await page.click('[data-key="feedback"]');
		await settle(page);
		expect((await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'ask-report', 'the words field does not have focus');
		// Four kinds, Idea first; what was tried, up to 1,000 characters; the place it is about.
		const kinds = await page.$$eval('#ask [data-action="reportKind"]', (b) => b.map((x) => x.getAttribute('data-value') + ':' + x.getAttribute('aria-pressed')));
		expect(kinds.join() === 'bug:false,idea:true,praise:false,other:false', 'the kinds are ' + kinds.join());
		expect((await page.getAttribute('#ask-tried', 'maxlength')) === '1000', 'What did you try? does not stop at 1,000 characters');
		expect((await text(page, '#ask-area')) === 'About Home > Robot 2027 > Drivetrain', `the note is about "${await text(page, '#ask-area')}"`);
		// Empty words are refused in the page, Ctrl+Enter included.
		await page.keyboard.press('Control+Enter');
		await settle(page);
		expect((await page.evaluate(() => document.getElementById('ask').open)) && /Write a few words/.test(await text(page, '#ask-error')), 'empty feedback was sent');
		await page.click('[data-key="ask-kind-praise"]');
		await page.fill('#ask-report', 'Check in all is fast now.');
		await page.fill('#ask-tried', 'x'.repeat(950));
		await settle(page);
		expect((await text(page, '#ask-tried-count')) === '950 of 1,000 characters', `near the limit the count says "${await text(page, '#ask-tried-count')}"`);
		// The list of notes, and back to the note with every word kept.
		await page.click('[data-key="ask-mine"]');
		await settle(page);
		expect((await text(page, '#ask-title')) === 'Your feedback' && /There are no replies in Armory/.test(await text(page, '#ask')), 'Your feedback did not open from Send feedback');
		await page.click('[data-key="mine-back"]');
		await settle(page);
		expect(
			(await page.inputValue('#ask-report')) === 'Check in all is fast now.' && (await page.inputValue('#ask-tried')).length === 950 &&
				(await page.getAttribute('[data-key="ask-kind-praise"]', 'aria-pressed')) === 'true',
			'coming back from Your feedback lost the note'
		);
		await page.focus('#ask-tried');
		await page.keyboard.press('Control+Enter');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Ctrl+Enter did not send');
		expect((await text(page, '#result-word')) === 'Sent. Thank you for the feedback.', `the answer says "${await text(page, '#result-word')}"`);
	});
	await flow('a picture of the window, shown as it would be sent', size, 'synced', async (page, expect) => {
		await page.click('[data-key="feedback"]');
		await settle(page);
		await page.fill('#ask-report', 'Check in spun.');
		await page.click('[data-key="ask-shot"]');
		await page.waitForSelector('#ask-shot-img', { timeout: 3000 });
		await settle(page);
		expect(!(await page.evaluate(() => document.documentElement.classList.contains('shooting') || document.getElementById('ask').classList.contains('away'))), 'the window stayed masked after the picture');
		expect(/^This is the picture that will be sent: \d[\d,]* by \d[\d,]* pixels, 214 KB\. Email addresses and file pictures are hidden\.$/.test(await text(page, '#ask-shot-caption')),
			`the picture says "${await text(page, '#ask-shot-caption')}"`);
		await page.click('[data-key="ask-shot-remove"]');
		await settle(page);
		expect(!(await page.$('#ask-shot-img')) && !!(await page.$('[data-key="ask-shot"]')), 'Remove picture left the picture');
		expect((await page.inputValue('#ask-report')) === 'Check in spun.', 'taking a picture lost the words');
	});
	await flow('a picture that can\'t go offers the note without it', size, 'feedbackWithoutPicture', async (page, expect) => {
		expect(await page.evaluate(() => document.getElementById('ask').open), 'the dialog closed on a refused picture');
		expect((await text(page, '[data-key="ask-ok"]')) === 'Send without the picture', `the key says "${await text(page, '[data-key="ask-ok"]')}"`);
		expect(/You can send it without the picture\./.test(await text(page, '#ask-error')), `the dialog says "${await text(page, '#ask-error')}"`);
		expect((await page.inputValue('#ask-report')).length > 0, 'the words were lost');
		await page.click('[data-key="ask-ok"]');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Send without the picture did not send');
		expect((await text(page, '#result-word')) === 'Sent. Thank you for the feedback.', `the answer says "${await text(page, '#result-word')}"`);
	});
	await flow('your feedback: where each note is, and no replies', size, 'synced', async (page, expect) => {
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		await page.click('[data-key="set-mine"]');
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('ask').open && !document.getElementById('settings').open), 'Your feedback did not open over Home');
		const words = await page.$$eval('#ask .mine-note .chip', (c) => c.map((x) => x.textContent.trim()));
		expect(words.join('|') === 'Not read yet|Read by the IDEA team|Done', 'the notes say ' + words.join(', '));
		expect((await text(page, '.mine-foot')) === 'The IDEA team reads every note. There are no replies in Armory: the status shows where yours is.', 'the list does not say there are no replies');
		await page.click('[data-key="mine-done"]');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'Done left the list open');
	});
	await flow('your feedback is hidden on a site without it', size, 'yourFeedbackHidden', async (page, expect) => {
		expect(await page.evaluate(() => document.getElementById('settings').open), 'Settings did not open');
		expect(!(await page.$('[data-key="set-mine"]')), 'Your feedback shows on a site without it');
		await page.click('[data-key="set-feedback"]');
		await settle(page);
		expect(!(await page.$('[data-key="ask-mine"]')) && !(await page.$('[data-key="ask-shot"]')), 'Send feedback offers Your feedback or a picture on a site without them');
	}, 'settings');
	await flow('settings sheet', size, 'synced', async (page, expect) => {
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		expect(await page.evaluate(() => document.getElementById('settings').open), 'Settings did not open');
		// A theme pad says its name and, under it, what it is ("Dark", "Light"); the name is the setting.
		const keys = await page.$$eval('#settings button', (b) => b.map((x) => (x.querySelector('.seg-name') || x).textContent.trim()));
		expect(keys.join('|') === 'Done|Change|On|Match Windows|IDEA|Space White|Turn on|Show me again|Report a problem|Send feedback|Your feedback (3)|Open incidents folder', `sheet holds ${keys.join(', ')}`);
		await page.click('[data-key="set-theme-spaceWhite"]');
		await settle(page);
		expect((await page.getAttribute('html', 'data-theme')) === 'spaceWhite', 'Space White did not apply');
		expect((await page.getAttribute('[data-key="set-theme-spaceWhite"]', 'aria-pressed')) === 'true', 'Space White key is not on');
		await page.click('[data-key="set-theme-idea"]');
		await settle(page);
		expect((await page.getAttribute('html', 'data-theme')) === 'idea', 'IDEA did not apply');
		await page.click('[data-key="set-start"]');
		await settle(page);
		expect((await page.getAttribute('[data-key="set-start"]', 'aria-pressed')) === 'false', 'Start at sign-in did not turn off');
		expect((await page.textContent('#set-start-word')).trim() === 'Off', 'the switch does not say Off');
		await page.click('[data-key="set-root"]');
		await settle(page);
		expect(/School/.test(await page.textContent('#set-root-value')), 'Change did not pick a folder');
		await page.keyboard.press('Escape');
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('settings').open)), 'Escape did not close the sheet');
		const f = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
		expect(f === 'hdr-settings', `closing put focus on ${f}`);
	});
	await flow('settings from detail is over Home', size, 'synced', async (page, expect) => {
		await page.click('[data-key="row-mine:f-gearbox"]');
		await page.waitForSelector('.history-list');
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		const s = await where(page);
		expect(s.screen === 'home', `the sheet opened over ${s.screen}`);
		expect(await page.evaluate(() => document.getElementById('settings').open), 'Settings did not open');
	});
	await flow('pause and resume', size, 'synced', async (page, expect) => {
		await page.click('[data-key="sync-toggle"]');
		await settle(page);
		expect(/Paused/i.test(await page.textContent('.status-group .screen')), 'Pause did not show Paused');
		expect(/Resume/i.test(await page.textContent('[data-key="sync-toggle"]')), 'no Resume key');
		expect(await page.$eval('[data-key="sync-toggle"]', (b) => b.classList.contains('primary')), 'Resume is not the green primary');
		await page.click('[data-key="sync-toggle"]');
		await settle(page);
		expect(/All saved/i.test(await page.textContent('.status-group .screen')), 'Resume did not come back');
	});
	await flow('nothing to pause while offline', size, 'offlineWaiting', async (page, expect) => {
		expect(!(await page.$('[data-key="sync-toggle"]')), 'Pause is offered while offline');
		expect(/Offline/i.test(await page.textContent('.status-group .screen')), 'the status does not say Offline');
		expect(/waiting to upload/.test(await text(page, '#act-panel')), 'waiting files are not in Right now');
	});
	await flow('the folder taken over', size, 'vaultOwnedByOther', async (page, expect) => {
		expect((await page.textContent('[data-key="cn-take"]')).trim() === 'Use this folder', 'the folder-taken screen does not offer Use this folder');
		await page.click('[data-key="cn-take"]');
		await settle(page);
		const s = await where(page);
		expect(s.screen === 'home', `taking the folder over went to ${s.screen}, not Home`);
	});
	await flow('a folder of my own', size, 'vaultOwnedByOther', async (page, expect) => {
		const label = (await page.textContent('[data-key="cn-own"]')).trim();
		expect(/C:\\IDEA\\Armory-jordan/.test(label), `the one-click folder key says "${label}"`);
		await page.click('[data-key="cn-own"]');
		await settle(page);
		const s = await where(page);
		expect(s.screen === 'home', `using my own folder went to ${s.screen}, not Home`);
	});
	// A shared computer (PROFILES.md): the picker, by keyboard and by click.
	const MARIA_ID = '1a2b3c4d5e6f708192a3b4c5d6e7f801';
	const JORDAN_ID = '6f1c0e2a9b7d4c3e8a5f1b2c3d4e5f60';
	await flow('picker by keyboard', size, 'pickerChoose', async (page, expect) => {
		const focus = () => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.getAttribute('data-key')));
		expect((await page.getAttribute('body', 'data-screen')) === 'picker', 'the picker did not show');
		expect(!(await page.$('[data-key="hdr-settings"]')), 'the picker shows Settings');
		expect((await focus()) === 'pf-' + JORDAN_ID, `the picker starts on ${await focus()}, not the student in use`);
		await page.keyboard.press('ArrowRight');
		expect((await focus()) === 'pf-' + MARIA_ID, `ArrowRight went to ${await focus()}`);
		await page.keyboard.press('Enter');
		await settle(page);
		expect((await focus()) === 'pin-input', `picking Maria put focus on ${await focus()}, not the PIN`);
		await page.keyboard.type('1111');
		await settle(page);
		expect(/isn't right\. 4 more tries/.test(await text(page, '#pin-error')), `a wrong PIN says "${await text(page, '#pin-error')}"`);
		expect((await page.inputValue('#pin-input')) === '', 'a wrong PIN stayed in the field');
		await page.keyboard.press('Escape');
		await settle(page);
		expect(!!(await page.$('[data-key="pf-add"]')) && (await focus()) === 'pf-' + MARIA_ID, `Escape went to ${await focus()}, not back to Maria's tile`);
		await page.keyboard.press('Escape');
		await settle(page);
		expect((await page.getAttribute('body', 'data-screen')) === 'picker', 'Escape on the tiles let the picker go');
		await page.keyboard.press('Enter');
		await settle(page);
		await page.keyboard.type('2580');
		await settle(page);
		const s = await where(page);
		expect(s.screen === 'home', `the right PIN went to ${s.screen}, not Home`);
		expect(/Maria Lopez/.test(await text(page, '.acct-panel')), 'Home does not say Maria is using Armory');
		await page.click('[data-key="switch-student"]');
		await settle(page);
		expect((await page.getAttribute('body', 'data-screen')) === 'picker', 'Switch student did not bring the picker back');
	}, 'picker');
	await flow('picker add a student', size, 'pickerFirst', async (page, expect) => {
		const tiles = await page.$$eval('.profile-tile', (b) => b.map((x) => x.getAttribute('data-key')));
		expect(tiles.join() === 'pf-add', `a computer with nobody yet shows ${tiles.join(', ')}`);
		await page.click('[data-key="pf-add"]');
		await settle(page);
		expect(/Not you\? Use another account/.test(await text(page, '.steps')), 'adding a student does not say to click Not you? Use another account');
		expect(!!(await page.$('[data-key="add-cancel"]')), 'no Cancel while the browser sign-in waits');
		await page.click('[data-key="add-cancel"]');
		await settle(page);
		expect(!!(await page.$('[data-key="pf-add"]')), 'Cancel did not go back to the tiles');
	}, 'picker');
	await flow('picker new PIN', size, 'pickerNewPin', async (page, expect) => {
		await page.fill('#pin-new-1', '1357');
		await page.fill('#pin-new-2', '1375');
		await settle(page);
		expect(/don't match/.test(await text(page, '#pin-error')), `two different PINs say "${await text(page, '#pin-error')}"`);
		await page.fill('#pin-new-1', '1111');
		await page.fill('#pin-new-2', '1111');
		await settle(page);
		expect(/harder to guess/.test(await text(page, '#pin-error')), `an easy PIN says "${await text(page, '#pin-error')}"`);
		await page.fill('#pin-new-1', '1357');
		await page.fill('#pin-new-2', '1357');
		await settle(page);
		expect((await where(page)).screen === 'home', 'a new PIN did not open Home');
	}, 'picker');
	await flow('file kind icons', size, 'fileKinds', async (page, expect) => {
		// 0.5.0: every kind of file in the lab has its own drawing; a name the window doesn't know, the plain page.
		const want = {
			'Plate-Left.DXF': 'i-k-vector', 'Wheel-Hub.STL': 'i-k-mesh', 'Bumper.3MF': 'i-k-mesh', 'Gearbox.STEP': 'i-k-cad', 'Drivetrain.pdf': 'i-k-pdf',
			'Cut-List.xlsx': 'i-k-sheet', 'Bumper-Logo.lbrn2': 'i-k-laser', 'Hub.gcode': 'i-k-print', 'Assembly-Notes.docx': 'i-k-doc', 'Build-Photo.jpg': 'i-k-image',
			'Test-Run.mp4': 'i-k-video', 'Robot-Viewer.EASM': 'i-k-edrawing', 'Title-Block.SLDDRT': 'i-k-template', 'Shop-Files.zip': 'i-k-archive', 'README.md': 'i-k-text',
			'Settings.qqq': 'i-file'
		};
		const drawn = await page.$$eval('.row-name', (names) => names.map((n) => {
			const row = n.closest('.row-main');
			const use = row && row.querySelector('.row-icon use, .thumb-glyph use');
			return [n.textContent.trim(), use ? use.getAttribute('href') : null, !!(use && document.querySelector(use.getAttribute('href')))];
		}));
		for (const [name, id] of Object.entries(want)) {
			const row = drawn.find((d) => d[0] === name);
			expect(!!row, `the Fabrication folder has no row for ${name}`);
			if (row) expect(row[1] === '#' + id && row[2], `${name} draws ${row[1]} (want #${id}, defined: ${row[2]})`);
		}
	}, 'home');
	await flow('work held for others', size, 'sharedHeldForOthers', async (page, expect) => {
		const held = await text(page, '[data-part="held"]');
		expect(/Alex's work waits here: 2 files/.test(held), `Home says "${held}" about Alex's waiting work`);
		expect(/read-only for you/.test(held) && /own sign-in/.test(held), 'the held card does not say it is read-only and goes under its owner\'s sign-in');
		expect(/Moved 1 project into C:\\IDEA\\Armory, kept 2 files waiting for Alex/.test(held), 'Home does not show the update\'s note');
		expect(!(await page.$('[data-part="held"] button')), 'the held card asks something; it never does');
	}, 'home');
	await flow('shared settings', size, 'sharedSettings', async (page, expect) => {
		expect(await page.evaluate(() => document.getElementById('settings').open), 'Settings did not open');
		// A switch the student can't change is off (aria-disabled, so its tooltip says who can).
		const keys = await page.$$eval('#settings button:not(:disabled):not([aria-disabled="true"])', (b) => b.map((x) => (x.querySelector('.seg-name') || x).textContent.trim()));
		expect(keys.join('|') === 'Done|On|Match Windows|IDEA|Space White|Turn on|Off|Change my PIN|Remove|Show me again|Report a problem|Send feedback|Your feedback (3)|Open incidents folder', `the sheet holds ${keys.join(', ')}`);
		expect(await page.$eval('[data-key="set-pins"]', (b) => b.getAttribute('aria-disabled') === 'true'), 'a student can change the PIN switch');
		expect(!(await page.$('[data-key="set-shared"]')), 'Settings still offers a shared-computer switch; 0.5.0 shares a computer by itself');
		expect(/Only a mentor can/.test(await page.getAttribute('[data-key="set-pins"]', 'data-tip')), 'the PIN switch does not say who can change it');
		const before = await page.getAttribute('[data-key="set-pins"]', 'aria-pressed');
		await page.click('[data-key="set-pins"]', { force: true });
		await settle(page);
		expect((await page.getAttribute('[data-key="set-pins"]', 'aria-pressed')) === before, 'a switch that is off changed when pressed');
		expect(/Jordan Reyes/.test(await text(page, '.shared-now')), 'Settings does not say who is using Armory now');
		await page.click('[data-key="set-remove-' + JORDAN_ID + '"]');
		await settle(page);
		expect(/No files are deleted/.test(await text(page, '#ask-words')), 'Remove does not say no file is deleted');
		expect((await page.evaluate(() => document.activeElement.getAttribute('data-key'))) === 'ask-cancel', 'Remove does not start on Cancel');
	}, 'settings');
	// N1: the tooltip card, by mouse. It waits about 750 ms, says what its control does, inside the
	// window, describes it while it shows, and goes when the mouse leaves; a key that is off says
	// why and does nothing when pressed; inside the Settings sheet it shows over the sheet.
	const tipNow = (page) =>
		page.evaluate(() => {
			const t = document.getElementById('tip');
			const r = t.getBoundingClientRect();
			return {
				shown: !t.hidden && getComputedStyle(t).display !== 'none',
				text: t.textContent,
				inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
				inDialog: !!t.closest('dialog[open]'),
				on: t.getAttribute('data-on')
			};
		});
	await flow('tooltip by mouse', size, 'emptyFolder', async (page, expect) => {
		await page.hover('[data-key="hdr-settings"]');
		await page.waitForTimeout(350);
		expect(!(await tipNow(page)).shown, 'the card showed before about 750 ms');
		await page.waitForTimeout(600);
		let t = await tipNow(page);
		const want = await page.getAttribute('[data-key="hdr-settings"]', 'data-tip');
		expect(t.shown && t.text === want && t.inside, 'hovering Settings showed ' + JSON.stringify(t));
		expect(/\btip\b/.test((await page.getAttribute('[data-key="hdr-settings"]', 'aria-describedby')) || ''), 'the card does not describe its control');
		await page.mouse.move(2, 2);
		await page.waitForTimeout(60);
		expect(!(await tipNow(page)).shown, 'the card stayed after the mouse left');
		expect(!/\btip\b/.test((await page.getAttribute('[data-key="hdr-settings"]', 'aria-describedby')) || ''), 'the control still names the card');
		// A key that is off (this folder has no files) says why, and a press does nothing.
		await page.$eval('[data-key="fk-out"]', (el) => el.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(120);
		await page.hover('[data-key="fk-out"]');
		await page.waitForTimeout(900);
		t = await tipNow(page);
		expect((await page.getAttribute('[data-key="fk-out"]', 'aria-disabled')) === 'true', 'Check out this folder is not off in an empty folder');
		expect(t.shown && t.text === 'This folder has no files to check out.' && t.inside, 'the key that is off said ' + JSON.stringify(t));
		await page.click('[data-key="fk-out"]', { force: true });
		await settle(page);
		expect(!(await page.evaluate(() => document.getElementById('ask').open)), 'a key that is off asked its question');
		expect(!(await tipNow(page)).shown, 'the card stayed after a click');
		// Over the Settings sheet's scrim.
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		await page.hover('[data-key="set-theme-spaceWhite"]');
		await page.waitForTimeout(900);
		t = await tipNow(page);
		expect(t.shown && t.inDialog && t.text === 'The light Space White colors.' && t.inside, 'in the sheet the card showed ' + JSON.stringify(t));
		const top = await page.evaluate(() => {
			const r = document.getElementById('tip').getBoundingClientRect();
			const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			return at && (at.id === 'tip' || !!at.closest('#tip') || getComputedStyle(document.getElementById('tip')).pointerEvents === 'none');
		});
		expect(top, 'the card is under the sheet');
	});
	// N1: the tooltip card, by keyboard: Tab to a key shows it after about 300 ms; Escape closes
	// the card and nothing else, a second Escape closes the sheet.
	await flow('tooltip by keyboard', size, 'synced', async (page, expect) => {
		await page.focus('[data-key="hdr-vault"]');
		await page.keyboard.press('Tab');
		await page.waitForTimeout(500);
		const k = await page.evaluate(() => document.activeElement.getAttribute('data-key'));
		let t = await tipNow(page);
		const want = await page.getAttribute(`[data-key="${k}"]`, 'data-tip');
		expect(t.shown && t.text === want && t.inside, `Tab to ${k} showed ` + JSON.stringify(t));
		await page.keyboard.press('Escape');
		await page.waitForTimeout(60);
		expect(!(await tipNow(page)).shown, 'Escape left the card');
		expect((await page.evaluate(() => document.activeElement.getAttribute('data-key'))) === k, 'Escape moved focus');
		await page.click('[data-key="hdr-settings"]');
		await settle(page);
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.waitForTimeout(500);
		t = await tipNow(page);
		expect(t.shown && t.inDialog && t.inside, 'Tab in the sheet showed ' + JSON.stringify(t));
		await page.keyboard.press('Escape');
		await page.waitForTimeout(60);
		expect(!(await tipNow(page)).shown && (await page.evaluate(() => document.getElementById('settings').open)), 'Escape closed more than the card');
		await page.keyboard.press('Escape');
		await page.waitForTimeout(60);
		expect(!(await page.evaluate(() => document.getElementById('settings').open)), 'a second Escape did not close the sheet');
	});
	// N8: the running lines of a long check out and of a force check in, and the newest one in
	// sight while the student works far down the list.
	for (const [state, last, count] of [
		['checkingOut', 'Checked out 500 of 1,400 files', 4],
		['forcingIn', 'Force checked in 32 of 40 files', 3]
	]) {
		await flow('running lines: ' + state, size, state, async (page, expect) => {
			const lines = await page.$$eval('#act-log li .act-log-line', (l) => l.map((x) => x.textContent.replace(/\u00a0/g, ' ')));
			expect(lines.length === count && lines[lines.length - 1] === last, 'the running lines are ' + lines.join(' | '));
			const log = await page.$eval('#act-log', (ol) => ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 4);
			expect(log, 'the running lines do not show their newest');
			await toBottom(page);
			await settle(page);
			const seen = await page.evaluate(() => {
				const el = [document.getElementById('sync-latest'), document.getElementById('latest-strip')].find((e) => e && e.getClientRects().length && getComputedStyle(e).display !== 'none');
				if (!el) return null;
				const r = el.getBoundingClientRect();
				return { id: el.id, text: el.querySelector('.latest-line').textContent.replace(/\u00a0/g, ' '), inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth };
			});
			expect(seen && seen.text === last && seen.inside, 'scrolled to the bottom, the newest line is ' + JSON.stringify(seen));
			expect(!seen || seen.id === (size.w > 760 ? 'sync-latest' : 'latest-strip'), 'the newest line is in ' + (seen && seen.id));
		});
	}
	// N9: a thousand rows, and the keys for all of them are on the first screen.
	await flow('keys in sight at open', size, 'manyMine', async (page, expect) => {
		const box = await page.evaluate(() =>
			['mk-in', 'mk-undo'].map((k) => {
				const r = document.querySelector(`[data-key="${k}"]`).getBoundingClientRect();
				return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
			})
		);
		expect(box.every(Boolean), 'My files\' keys are not in sight at open: ' + box.join());
		expect(/^Check in my 1,401 files$/.test((await text(page, '[data-key="mk-in"] .key-word')).replace(/\u00a0/g, ' ')), `My files' key says "${await text(page, '[data-key="mk-in"] .key-word')}"`);
	});
	await flow('folder keys in sight at open', size, 'bigProject', async (page, expect) => {
		const box = await page.evaluate(() =>
			['fk-out', 'fk-in'].map((k) => {
				const r = document.querySelector(`[data-key="${k}"]`).getBoundingClientRect();
				return r.top >= 0 && r.bottom <= innerHeight;
			})
		);
		expect(box.every(Boolean), 'the folder\'s keys are not in sight at open: ' + box.join());
		expect((await text(page, '[data-key="fk-in"] .key-word')) === 'Check in this folder', `the folder's key says "${await text(page, '[data-key="fk-in"] .key-word')}"`);
	});
	// N9: Select all in this folder, from the list's head and from the selection bar.
	await flow('select all in this folder', size, 'bigProject', async (page, expect) => {
		await page.click('[data-key="sel-all"]');
		await settle(page);
		expect((await text(page, '.sel-count')) === '5,000 selected', `the bar says ${await text(page, '.sel-count')}`);
		expect((await page.getAttribute('[data-key="sel-all"]', 'aria-checked')) === 'true', 'the head box is not ticked');
		await page.click('[data-key="sel-all"]');
		await settle(page);
		expect(!(await page.$('.sel-bar')), 'the head box did not let go of them all');
		await page.click('#vl-browser .sel-key');
		await settle(page);
		expect((await page.getAttribute('[data-key="sel-all"]', 'aria-checked')) === 'mixed', 'the head box does not say some are picked');
		await page.click('[data-key="sel-every"]');
		await settle(page);
		expect((await text(page, '.sel-count')) === '5,000 selected', `Select all said ${await text(page, '.sel-count')}`);
	});
	// N9 (X-sticky-focus): the arrow keys never leave the focused row under the pinned keys.
	await flow('focus stays clear of the pinned keys', size, 'bigProject', async (page, expect) => {
		await page.focus('#vl-browser [data-rove="row"][tabindex="0"]');
		for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
		await settle(page);
		const hidden = [];
		for (let i = 0; i < 20; i++) {
			await page.keyboard.press('ArrowUp');
			const under = await page.evaluate(() => {
				const head = document.querySelector('.browser-head');
				const row = document.activeElement.closest('li[data-i]');
				const h = head.getBoundingClientRect();
				const r = row.getBoundingClientRect();
				return r.top < h.bottom - 1 && getComputedStyle(head).position === 'sticky' ? row.getAttribute('data-i') : null;
			});
			if (under) hidden.push(under);
		}
		expect(!hidden.length, 'focused rows under the pinned keys: ' + hidden.join(', '));
	});
	// N9: Force check in names two people and how many others, never all of them.
	await flow('force check in names a few', size, 'forceManyConfirm', async (page, expect) => {
		const words = (await text(page, '#ask-words')).replace(/\u00a0/g, ' ');
		expect(/^Force check in 40 files\? Alex, Maria and 17 others have them checked out now\./.test(words), `the question says "${words}"`);
		expect((await text(page, '#ask-title')) === 'Force check in 40 files', `the title says ${await text(page, '#ask-title')}`);
	});
	// The merged branches' words on the page: check in when closed, no first version, a newer year.
	await flow('checks in when closed, no first version', size, 'checkInWaits', async (page, expect) => {
		const mine = await page.$eval('li.row:has([data-key="row-mine:f-gearbox"])', (li) => ({ chips: [...li.querySelectorAll('.chip')].map((c) => c.textContent.trim()), meta: li.querySelector('.row-meta').textContent }));
		expect(mine.chips.includes('Checks in when closed') && mine.meta === 'Checks in as soon as you close it in SolidWorks.', 'My files says ' + JSON.stringify(mine));
		const collar = await page.$eval('li.row:has([data-key="row-f-collar"])', (li) => ({ chips: [...li.querySelectorAll('.chip')].map((c) => c.textContent.trim()), keys: li.querySelectorAll('.row-extra .key').length }));
		expect(collar.chips.includes('No first version') && collar.keys === 0, 'a file with no first version shows ' + JSON.stringify(collar));
	});
	await flow('saved in a newer SolidWorks', size, 'newerRelease', async (page, expect) => {
		expect(/^3 files in Robot 2027 were saved in SolidWorks 2026$/.test((await text(page, '.attn-card[data-kind="newerRelease"] .attn-title')).replace(/\u00a0/g, ' ')), 'the card is missing');
		const chip = await text(page, 'li.row:has([data-key="row-f-wheel-hub"]) .year-tag');
		expect(chip === 'Saved in SolidWorks 2026', `Wheel-Hub's row says "${chip}"`);
		await clickRow(page, 'row-f-wheel-hub');
		await page.waitForSelector('.history-list');
		expect((await text(page, '.title-sub .year-tag')) === 'Saved in SolidWorks 2026', 'File detail does not say the year');
	});
	await flow('connect', size, 'signedOut', async (page, expect) => {
		const buttons = await page.$$eval('main button', (b) => b.map((x) => x.textContent.trim()));
		expect(buttons.join('|') === 'Connect this computer', `Connect shows ${buttons.join(', ')}`);
		await page.click('[data-key="cn-connect"]');
		await settle(page);
		expect((await page.getAttribute('.step[data-step="current"]', 'aria-current')) === 'step', 'no current step');
		expect(/Sign in/.test(await page.textContent('.step[data-step="current"]')), 'step 2 is not current');
		await page.click('[data-key="cn-cancel"]');
		await settle(page);
		expect(!!(await page.$('[data-key="cn-connect"]')), 'Cancel did not go back');
	});
}

/* --------------------------------------------------------------- Logo */

// The IDEA gear turns like ideabosco.com's (AnimatedLogo.svelte): idea-gear-spin, 24s,
// linear, infinite, only when motion is allowed; still under reduced motion; both layers
// painted either way; the gear 46.95% of the mark's width. A planted change of speed must
// be caught first, or the probe proves nothing.
tally.logo = 0;
tally.logoFailures = 0;
async function logoProbe(state, sel, motion, plant) {
	const c = { screen: state === 'signedOut' ? 'connect' : 'home', state, size: SIZES[0] };
	const { context, page } = await openPage(browser, c, 'idea', { reducedMotion: motion, bypassCSP: !!plant });
	if (plant) await page.addStyleTag({ content: plant });
	const r = await page.$eval(sel, (el) => {
		const g = getComputedStyle(el, '::before');
		const p = getComputedStyle(el, '::after');
		return {
			name: g.animationName,
			dur: g.animationDuration,
			timing: g.animationTimingFunction,
			count: g.animationIterationCount,
			gearOpacity: g.opacity,
			plateOpacity: p.opacity,
			gearShown: g.content !== 'none' && g.display !== 'none' && g.visibility !== 'hidden',
			plateShown: p.content !== 'none' && p.display !== 'none' && p.visibility !== 'hidden',
			gearArt: /url\(/.test(g.backgroundImage),
			plateArt: /url\(/.test(p.backgroundImage),
			share: parseFloat(g.width) / el.getBoundingClientRect().width
		};
	});
	await context.close();
	const found = [];
	if (motion === 'no-preference') {
		if (r.name !== 'idea-gear-spin' || r.dur !== '24s' || r.timing !== 'linear' || r.count !== 'infinite') found.push(`the gear turns as ${r.name} ${r.dur} ${r.timing} ${r.count}, not idea-gear-spin 24s linear infinite`);
	} else if (r.name !== 'none') found.push(`the gear turns (${r.name}) under reduced motion`);
	if (r.gearOpacity !== '1' || r.plateOpacity !== '1' || !r.gearShown || !r.plateShown || !r.gearArt || !r.plateArt) found.push('a layer of the mark is hidden or unpainted');
	if (Math.abs(r.share - 0.4695) > 0.005) found.push(`the gear is ${r.share.toFixed(4)} of the mark's width, not 0.4695`);
	return found;
}
for (const motion of ['no-preference', 'reduce']) {
	for (const [state, sel] of [
		['synced', '.plate-header .wordmark'],
		['signedOut', '.wordmark-hero']
	]) {
		tally.logo++;
		for (const f of await logoProbe(state, sel, motion, null)) {
			tally.logoFailures++;
			problem('logo', `${state} ${motion}`, f);
		}
	}
}
{
	const caught = await logoProbe('synced', '.plate-header .wordmark', 'no-preference', '.wordmark::before { animation-duration: 3s !important; }');
	tally.logoPlanted = caught.length ? 1 : 0;
	if (!caught.length) problem('logo', 'planted', 'a gear planted at 3s a turn was not caught');
}

/* ------------------------------------------------------------- Bridge */

// The page as WebView2 hosts it: a stand-in window.chrome.webview records every message
// the page posts (and the files a drop sends with postMessageWithAdditionalObjects) and
// delivers the host's. Each page-to-host type must be sent, by the control that should
// send it, with exactly the fields BRIDGE.md lists; an action carries its requestId.
const ACT = ['requestId'];
const CONTRACT = {
	ready: [],
	connect: [],
	cancelConnect: [],
	signOut: [],
	pause: [],
	resume: [],
	openVault: [],
	openFile: ['fileId'],
	launchFile: ['path', ...ACT],
	showInFolder: ['path'],
	openRecovery: ['path'],
	saveBlockedAction: ['key', ...ACT],
	checkOut: ['paths', 'open', ...ACT],
	checkIn: ['paths', ...ACT],
	undoCheckOut: ['paths', ...ACT],
	takeBack: ['fileId', ...ACT],
	takeBackAll: ['fileIds', ...ACT],
	takeOverFolder: [...ACT],
	switchAccount: [],
	createFolder: ['projectId', 'parent', 'name', ...ACT],
	renameFolder: ['projectId', 'folder', 'newName', 'force', ...ACT],
	deleteFolder: ['projectId', 'folder', 'force', ...ACT],
	renameFile: ['path', 'newName', 'force', ...ACT],
	moveFile: ['path', 'fileId', 'projectId', 'folder', ...ACT],
	trashFile: ['path', 'fileId', ...ACT],
	addFiles: ['projectId', 'folder', ...ACT],
	dropFiles: ['projectId', 'folder', ...ACT],
	dismissNotice: ['key'],
	saveSettings: ['vaultRoot', 'startAtSignIn', 'theme'],
	chooseVaultRoot: [],
	reportProblem: ['kind', 'body', ...ACT],
	openIncidents: [],
	sendFeedback: ['kind', 'body', 'tried', 'area', 'shot', ...ACT],
	// 0.3.3: File detail's Put back on this computer on a kept copy (the host's half is in;
	// the page's key is still to come, so this reports "never sent" until it is there).
	putBackKeptCopy: ['fileId', 'versionId', ...ACT],
	// Asks (0.3.3): a requestId, answered by windowShot and myFeedback.
	captureWindow: ['width', 'height', ...ACT],
	readMyFeedback: [...ACT],
	// 0.3.3: Settings' Turn on for Armory's status on file icons (the badges setup, as an administrator).
	turnOnBadges: [...ACT],
	showPicker: [],
	pickProfile: ['profileId', ...ACT],
	enterPin: ['profileId', 'pin', ...ACT],
	setPin: ['profileId', 'pin', ...ACT],
	addProfile: [...ACT],
	forgotPin: ['profileId', ...ACT],
	cancelPicker: [],
	removeProfile: ['profileId', ...ACT],
	setPinsRequired: ['on', ...ACT],
	ownPin: ['step', ...ACT],
	// 0.3.3: the SolidWorks link's notice buttons (Keep this file on this computer only, Save it in
	// 2025 now), pressed in solidWorksBridge.
	keepLocal: ['paths', ...ACT],
	saveDown: ['paths', ...ACT],
	// 0.4.2: Fix it on the card about an Armory folder inside a project folder, and the ask for
	// a card's whole list (answered by noticeItems), both pressed in noticesBridge.
	repairVaultRoot: [...ACT],
	readNoticeItems: ['key', ...ACT]
};

// 0.4.2: the vaultRoot card's Fix it sends repairVaultRoot; opening a card's list asks for all of
// its files (readNoticeItems), and the answer draws every one of them, a line before each reason.
async function noticesBridge({ page, host, click, view, expect }) {
	await host({ type: 'view', view: view('saveBlockedOther') });
	const saveBlocked = await click('[data-key="nt-act-saveBlockedOther"]');
	expect(saveBlocked.type === 'saveBlockedAction' && saveBlocked.key === 'saveBlockedOther' && !!saveBlocked.requestId, 'Blocked-save action sent ' + JSON.stringify(saveBlocked));
	await host({ type: 'actionResult', requestId: saveBlocked.requestId, ok: true, message: 'In SolidWorks, use Save As in the folder that opened.' });

	await host({ type: 'view', view: view('synced', { notices: [{ key: 'recovered', kind: 'recovered', tone: 'look', title: 'Your file is safe',
		detail: 'Move it into your own folder.', count: 1, action: { label: 'Show me', command: 'openRecovery', paths: ['practice/Plate.SLDPRT'] }, items: [] }] }) });
	const recovered = await click('[data-key="nt-act-recovered"]');
	expect(recovered.type === 'openRecovery' && recovered.path === 'practice/Plate.SLDPRT', 'Show me sent ' + JSON.stringify(recovered));
	await host({ type: 'view', view: view('folderInProject') });
	let m = await click('[data-key="nt-act-vaultRoot"]');
	expect(m.type === 'repairVaultRoot' && typeof m.requestId === 'string', 'Fix it sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Fixed. Armory uses C:\\IDEA\\Armory again, and every file is where it belongs.' });
	await host({ type: 'view', view: view('outsideMany') });
	expect((await page.textContent('[data-key="nt-expand-outsideProject"]')).trim() === 'Show the 1,498 files', 'the outside card offers ' + (await page.textContent('[data-key="nt-expand-outsideProject"]')));
	m = await click('[data-key="nt-expand-outsideProject"]');
	expect(m.type === 'readNoticeItems' && m.key === 'outsideProject' && typeof m.requestId === 'string', 'opening the list sent ' + JSON.stringify(m));
	const items = [];
	for (let i = 1; i <= 1498; i++) items.push({ fileId: null, path: 'Old Robot/Part ' + i + '.SLDPRT', name: 'Part ' + i + '.SLDPRT', detail: i <= 1400 ? 'Outside every project.' : 'Saved in SolidWorks 2026.' });
	await host({
		type: 'noticeItems',
		requestId: m.requestId,
		key: 'outsideProject',
		count: 1498,
		groups: [
			{ reason: 'Outside every project.', count: 1400, items: items.slice(0, 1400) },
			{ reason: 'Saved in SolidWorks 2026.', count: 98, items: items.slice(1400) }
		]
	});
	const total = await page.getAttribute('.attn-card[data-kind="outsideProject"] .vlist', 'data-total');
	expect(total === '1500', `the whole list holds ${total} rows, not 1,498 files and 2 reason lines`);
	expect(!(await page.$('.attn-card[data-kind="outsideProject"] .notice-more')), 'the whole list still says it shows only some');
	const head = await page.$$eval('.attn-card[data-kind="outsideProject"] .reason-row', (r) => r.map((x) => x.textContent));
	expect(head.length >= 1 && /^1,400 files/.test(head[0]), 'the first reason line says ' + JSON.stringify(head));
}

// A shared computer's messages, inside the stand-in host: each is sent by the control that
// should send it. Home's Sign out gives way to Switch student; the picker is a screen of
// its own that the view alone decides; a PIN goes at its fourth digit and never before.
// 0.3.3, the SolidWorks link: the notice's own button sends keepLocal (before a save in the
// project's year that drops something) or saveDown (a file kept here), with the file's path.
async function fileActionsBridge({ page, host, click, take, view, expect, demo }) {
	const v = view('synced');
	const project = v.projects[0];
	const rows = [
		{ fileId: 'f-order-old', name: 'Old.txt', updatedAt: '2026-10-01T10:00:00Z' },
		{ fileId: 'f-order-new', name: 'New.txt', updatedAt: '2026-11-06T10:00:00Z' }
	].map(r => Object.assign({ path: project.name + '/' + r.name, status: 'synced', checkout: { state: 'available', label: 'Available', name: null, email: null, device: null, since: null }, changed: false, releaseNotChecked: false, updatedBy: null, savedRelease: null, newerThanPin: false }, r));
	project.folders = [{ path: '', name: project.name, fileCount: 2, files: rows }, { path: 'Empty', name: 'Empty', fileCount: 0, files: [] }];
	v.projects = [project];
	await host({ type: 'view', view: v });
	await page.selectOption('#file-order', 'newest');
	expect((await page.locator('#vl-browser .row-name').allTextContents()).join('|') === 'Empty|New.txt|Old.txt', 'newest sort or empty folder order is wrong');
	await page.selectOption('#file-order', 'oldest');
	expect((await page.locator('#vl-browser .row-name').allTextContents()).join('|') === 'Empty|Old.txt|New.txt', 'oldest sort is wrong');
	await page.fill('#file-search', '.txt');
	await page.waitForTimeout(250);
	expect((await page.locator('#vl-browser .row-name').allTextContents()).join('|') === 'Old.txt|New.txt', 'search did not keep modified-date sorting');
	await click('[data-key="row-f-order-old"]');
	const detail = demo.detailFor('synced', 'f-wheel-hub');
	Object.assign(detail, { fileId: rows[0].fileId, name: rows[0].name, path: rows[0].path, checkout: rows[0].checkout, status: 'synced' });
	await host({ type: 'fileDetail', detail });
    await page.selectOption('#move-folder', 'Empty');
    const move = await click('[data-key="d-move"]');
    expect(move.type === 'moveFile' && move.fileId === rows[0].fileId && move.path === rows[0].path && move.projectId === project.id && move.folder === 'Empty', 'Move file sent the wrong identity or folder: ' + JSON.stringify(move));
    await host({ type: 'actionResult', requestId: move.requestId, ok: false, message: 'Close Old.txt in SolidWorks first.' });
    expect((await page.textContent('#result-word')).includes('Close Old.txt'), 'the move refusal was hidden');
	await click('[data-key="d-trash"]');
	expect(await page.locator('#ask').evaluate(e => e.open), 'Trash did not ask for confirmation');
	const refused = await click('[data-key="ask-ok"]');
	expect(refused.type !== 'trashFile', 'Trash accepted an empty confirmation');
	await page.fill('#ask-name', 'remove');
	const sent = await click('[data-key="ask-ok"]');
	expect(sent.type === 'trashFile' && sent.path === rows[0].path && sent.fileId === rows[0].fileId && typeof sent.requestId === 'string', 'Trash sent the wrong file or no request id: ' + JSON.stringify(sent));
	await host({ type: 'actionResult', requestId: sent.requestId, ok: false, message: 'Check in this file before moving it to Trash.' });
	expect((await page.textContent('#result-word')).includes('Check in'), 'the server refusal was hidden');
	await click('[data-key="d-trash"]');
	await page.fill('#ask-name', 'remove');
	const accepted = await click('[data-key="ask-ok"]');
	await host({ type: 'actionResult', requestId: accepted.requestId, ok: true, message: 'Moved Old.txt to Trash.' });
	expect(await page.getAttribute('body', 'data-screen') === 'home', 'a successful Trash action left the removed file open');
}

async function solidWorksBridge({ page, host, click, view, expect }) {
	const GEAR = 'Robot 2027/Drivetrain/Gearbox.SLDASM';
	await host({ type: 'view', view: view('solidWorksDrops') });
	let m = await click('[data-key="nt-act-solidWorks"]');
	expect(m.type === 'keepLocal' && m.paths.join() === GEAR && typeof m.requestId === 'string', 'Keep this file on this computer only sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Gearbox.SLDASM stays on this computer only when you save it.' });
	await host({ type: 'view', view: view('solidWorksKept') });
	m = await click('[data-key="nt-act-solidWorks"]');
	expect(m.type === 'saveDown' && m.paths.join() === GEAR && typeof m.requestId === 'string', 'Save it in 2025 now sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Saved Gearbox.SLDASM in SolidWorks 2025.' });
}

async function profilesBridge({ page, host, click, take, view, expect, all }) {
	const MARIA = '1a2b3c4d5e6f708192a3b4c5d6e7f801';
	const SAM = '3c4d5e6f708192a3b4c5d6e7f8091a23';
	const JORDAN = '6f1c0e2a9b7d4c3e8a5f1b2c3d4e5f60';
	const typed = async (sel, digits) => {
		await page.fill(sel, '');
		await page.focus(sel);
		await page.keyboard.type(digits);
		await page.waitForTimeout(40);
		const m = await take();
		all.push(...m);
		return m;
	};
	await host({ type: 'view', view: view('sharedHome') });
	expect(!(await page.$('[data-key="signout"]')) && !(await page.$('[data-key="switch-account"]')), 'a shared computer offers Sign out or Switch account on Home');
	let m = await click('[data-key="switch-student"]');
	expect(m.type === 'showPicker', 'Switch student sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('pickerChoose') });
	expect((await page.getAttribute('body', 'data-screen')) === 'picker', 'a view with profiles.showing did not show the picker');
	expect(!(await page.$('[data-key="hdr-settings"]')), 'the picker shows the header keys');
	m = await click(`[data-key="pf-${MARIA}"]`);
	expect(m.type === 'pickProfile' && m.profileId === MARIA, 'a tile sent ' + JSON.stringify(m));
	m = await click('[data-key="pf-add"]');
	expect(m.type === 'addProfile', 'Add a student sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('pickerPin') });
	let sent = await typed('#pin-input', '258');
	expect(sent.length === 0, 'three digits sent ' + JSON.stringify(sent));
	await page.keyboard.type('0');
	await page.waitForTimeout(40);
	sent = await take();
	all.push(...sent);
	m = sent[0] || {};
	expect(m.type === 'enterPin' && m.profileId === MARIA && m.pin === '2580', 'the fourth digit sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('pickerPinWrong') });
	m = await click('[data-key="pin-forgot"]');
	expect(m.type === 'forgotPin' && m.profileId === MARIA, 'Forgot your PIN sent ' + JSON.stringify(m));
	m = await click('[data-key="pin-back"]');
	expect(m.type === 'cancelPicker', 'Back sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('pickerPinWait') });
	expect(await page.$eval('#pin-input', (el) => el.disabled), 'the PIN field takes digits during a wait');
	await host({ type: 'view', view: view('pickerNewPin') });
	await typed('#pin-new-1', '1357');
	sent = await typed('#pin-new-2', '1375');
	expect(sent.length === 0 && /don't match/.test(await page.textContent('#pin-error')), 'two different new PINs sent ' + JSON.stringify(sent));
	await typed('#pin-new-1', '1357');
	sent = await typed('#pin-new-2', '1357');
	m = sent[0] || {};
	expect(m.type === 'setPin' && m.profileId === SAM && m.pin === '1357', 'a new PIN sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('sharedSettingsMentor') });
	await click('[data-key="hdr-settings"]');
	m = await click('[data-key="set-pins"]');
	expect(m.type === 'setPinsRequired' && m.on === false, 'the PIN switch sent ' + JSON.stringify(m));
	m = await click(`[data-key="set-remove-${MARIA}"]`);
	expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Remove did not ask first: ' + JSON.stringify(m));
	m = await click('[data-key="ask-ok"]');
	expect(m.type === 'removeProfile' && m.profileId === MARIA, 'Remove sent ' + JSON.stringify(m));
	await page.keyboard.press('Escape');
	await page.waitForTimeout(40);
	// A student's own PIN (PROFILES.md G11): the Settings switch, Change my PIN, and the offer.
	const settingsShut = async () => {
		for (let i = 0; i < 3 && (await page.evaluate(() => document.getElementById('settings').open || document.getElementById('ask').open)); i++) {
			await page.keyboard.press('Escape');
			await page.waitForTimeout(60);
		}
	};
	await settingsShut();
	await host({ type: 'view', view: view('sharedSettingsOwnPin') });
	await click('[data-key="hdr-settings"]');
	m = await click('[data-key="set-ownpin"]');
	expect(m.type === 'ownPin' && m.step === 'lock' && !!m.requestId, 'Protect my name sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: '' });
	await settingsShut();
	await host({ type: 'view', view: view('sharedSettingsOwnPinOn') });
	await click('[data-key="hdr-settings"]');
	m = await click('[data-key="set-ownpin"]');
	expect(m.type === 'ownPin' && m.step === 'unlock', 'turning my PIN off sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: '' });
	m = await click('[data-key="set-ownpin-change"]');
	expect(m.type === 'ownPin' && m.step === 'change', 'Change my PIN sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: '' });
	await settingsShut();
	await host({ type: 'view', view: view('pickerOfferPin') });
	m = await click('[data-key="offer-add"]');
	expect(m.type === 'ownPin' && m.step === 'lock', 'Add a PIN sent ' + JSON.stringify(m));
	await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: '' });
	m = await click('[data-key="offer-skip"]');
	expect(m.type === 'cancelPicker', 'Not now sent ' + JSON.stringify(m));
	await host({ type: 'view', view: view('pickerOwnLocked') });
	expect(/Needs a PIN/.test(await page.textContent(`.profile-tile[data-profile-id="${MARIA}"]`)), 'a protected name does not say it needs a PIN');
	// The folder-taken screen names the folder's owner from FolderOwnerView, not the message.
	await host({ type: 'view', view: view('vaultOwnedByOther') });
	expect(/This folder belongs to Alex Kim/i.test(await page.textContent('.lcd-plate')) && /still has 1\sfile checked out here/.test(await page.textContent('main')),
		'the folder-taken screen does not name Alex and what of theirs waits');
	await host({ type: 'view', view: view('synced') });
}
tally.bridgeFailures = 0;
tally.bridgeTypes = 0;
{
	const demo = demoStates();
	const fails = [];
	const expect = (ok, what) => {
		if (!ok) fails.push(what);
	};
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' });
	const requests = [];
	context.on('request', (r) => requests.push(r.url()));
	await context.addInitScript((emails) => { for (const email of emails) { localStorage.setItem('armory.tutorial.v1:' + encodeURIComponent(email.trim().toLowerCase()), 'finished'); localStorage.setItem('armory.firstSteps.v1:' + encodeURIComponent(email.trim().toLowerCase()), '{"hidden":true}'); } }, Object.values(demo.states).map(s => s.view.account?.email).filter(Boolean));
	await context.addInitScript(() => {
		const t = new EventTarget();
		window.__sent = [];
		window.chrome = {
			webview: {
				addEventListener: (n, f) => t.addEventListener(n, f),
				removeEventListener: (n, f) => t.removeEventListener(n, f),
				postMessage: (m) => window.__sent.push(JSON.parse(JSON.stringify(m))),
				postMessageWithAdditionalObjects: (m, objects) =>
					window.__sent.push(Object.assign(JSON.parse(JSON.stringify(m)), { __files: Array.prototype.map.call(objects, (f) => f.name) }))
			}
		};
		window.__host = (m) => t.dispatchEvent(new MessageEvent('message', { data: m }));
	});
	const page = await context.newPage();
	page.on('pageerror', (e) => fails.push('page error: ' + e.message));
	try {
		await page.goto(localPageUrl());
		await page.waitForTimeout(150);
		const take = () => page.evaluate(() => window.__sent.splice(0));
		const host = async (m) => {
			await page.evaluate((x) => window.__host(x), m);
			await page.waitForTimeout(60);
		};
		const view = (name, patch) => Object.assign(JSON.parse(JSON.stringify(demo.states[name].view)), patch || {});
		const all = [];
		const click = async (sel, opts) => {
			await page.click(sel, opts);
			await page.waitForTimeout(40);
			const m = await take();
			all.push(...m);
			return m[0] || {};
		};
		const first = await take();
		all.push(...first);
		expect(first.length === 1 && first[0].type === 'ready', 'the first message was not ready: ' + JSON.stringify(first));
		expect(!requests.some((u) => /demo\/states\.js/.test(u)), 'the demo states loaded inside WebView2');
		const lists = await page.evaluate(() => window.ArmoryBridge.PAGE_TO_HOST.slice());
		expect(lists.slice().sort().join() === Object.keys(CONTRACT).sort().join(), 'bridge.js PAGE_TO_HOST is not the list this check knows: ' + lists.join(', '));

		const GEARBOX = 'Robot 2027/Drivetrain/Gearbox.SLDASM';
		const HUB = 'Robot 2027/Drivetrain/Wheel-Hub.SLDPRT';
		await host({ type: 'view', view: view('synced', { effectiveTheme: 'spaceWhite' }) });
		expect((await page.getAttribute('html', 'data-theme')) === 'spaceWhite', 'effectiveTheme spaceWhite was not worn');
		expect((await page.getAttribute('body', 'data-screen')) === 'home', 'a signed-in view did not show Home');
		let m = await click('[data-key="hdr-vault"]');
		expect(m.type === 'openVault', 'Open Armory folder sent ' + JSON.stringify(m));
		m = await click('[data-key="sync-toggle"]');
		expect(m.type === 'pause', 'Pause sent ' + JSON.stringify(m));
		m = await click('[data-key="open-mine:f-gearbox"]');
		expect(m.type === 'launchFile' && m.path === GEARBOX && !!m.requestId, 'a My files Open key sent ' + JSON.stringify(m));
		m = await click('[data-key="in-mine:f-gearbox"]');
		expect(m.type === 'checkIn' && m.paths.join() === GEARBOX, 'a My files Check in key sent ' + JSON.stringify(m));

		// Everything checked out: My files has its own keys for all of them on top, and its
		// list scrolls in a box of its own, so Team files stays right under it.
		await host({ type: 'view', view: view('manyMine') });
		const mineBox = await page.evaluate(() => {
			const well = document.getElementById('mine-well');
			const team = document.getElementById('proj-label');
			return { own: well.getAttribute('data-scroll-own') === 'true', tall: well.getBoundingClientRect().height, gap: team.getBoundingClientRect().top - well.getBoundingClientRect().bottom };
		});
		expect(mineBox.own && mineBox.tall <= 400 && mineBox.gap < 120, 'My files with 1,401 files did not scroll in its own box above Team files: ' + JSON.stringify(mineBox));
		m = await click('[data-key="mk-in"]');
		expect(m.type === 'checkIn' && m.paths.join() === 'Robot 2027', 'My files Check in all sent ' + JSON.stringify(m));
		// N9: it touches my 1,401 files, not the 5,018 under Robot 2027, and only mine say so.
		expect((await page.textContent('#result-word')) === 'Checking in 1,401 files...', 'Check in my files says "' + (await page.textContent('#result-word')) + '"');
		const marked = await page.evaluate(() =>
			[...document.querySelectorAll('.row-pending')].map((x) => !!x.closest('.row-line').querySelector('.chip.who[data-tone="ok"]'))
		);
		expect(marked.length > 0 && marked.every(Boolean), 'a row that is not mine says it is being checked in: ' + JSON.stringify(marked));
		m = await click('[data-key="mk-undo"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Undo all did not ask first: ' + JSON.stringify(m));
		expect(/^Undo all 1,401 check outs\?/.test((await page.textContent('#ask-words')).replace(/\u00a0/g, ' ')), 'Undo all asked: ' + (await page.textContent('#ask-words')));
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'undoCheckOut' && m.paths.join() === 'Robot 2027', 'Undo all sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('synced') });

		// Into Drivetrain: select a file, Check out; select mine, Undo check out.
		await click('[data-key="row-dir:Drivetrain"]');
		expect((await page.textContent('.crumb-here')).trim() === 'Drivetrain', 'a folder row did not open the folder');
		await click('[data-key="sel-f-wheel-hub"]');
		m = await click('[data-key="sel-out"]');
		expect(m.type === 'checkOut' && m.paths.join() === HUB && m.open === false, 'select then Check out sent ' + JSON.stringify(m));
		await click('[data-key="sel-clear"]');
		await click('[data-key="sel-f-gearbox"]');
		m = await click('[data-key="sel-undo"]');
		expect(m.type === 'undoCheckOut' && m.paths.join() === GEARBOX, 'Undo check out sent ' + JSON.stringify(m));
		await click('[data-key="sel-clear"]');
		// Check out all asks first, with the count, and sends nothing until the answer.
		m = await click('[data-key="fk-out"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Check out all did not ask first: ' + JSON.stringify(m));
		expect(/^Check out \d+ files in Drivetrain and its folders\?/.test((await page.textContent('#ask-words')).replace(/\u00a0/g, ' ')), 'Check out all asked: ' + (await page.textContent('#ask-words')));
		const outCount = ((await page.textContent('#ask-words')).replace(/\u00a0/g, ' ').match(/^Check out (\d+) files/) || [])[1];
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'checkOut' && m.paths.join() === 'Robot 2027/Drivetrain' && m.open === false, 'Check out all sent ' + JSON.stringify(m));
		// N9: the working line counts what the question counted.
		expect((await page.textContent('#result-word')) === `Checking out ${outCount} files...`, `the question counted ${outCount}, the working line says "${await page.textContent('#result-word')}"`);
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Checked out ' + outCount + ' files.' });
		expect((await page.textContent('#last-action .last-words')).replace(/\u00a0/g, ' ') === 'Checked out ' + outCount + ' files.', 'an answer about many files is not the Last action');
		m = await click('[data-key="fk-in"]');
		expect(m.type === 'checkIn' && m.paths.join() === 'Robot 2027/Drivetrain', 'Check in all sent ' + JSON.stringify(m));
		// Only Gearbox is mine in Drivetrain: the line names it, and no other row says it is checked in.
		expect((await page.textContent('#result-word')) === 'Checking in Gearbox.SLDASM...', 'Check in this folder says "' + (await page.textContent('#result-word')) + '"');
		const pendingRows = await page.$$eval(`.row-pending[data-req="${m.requestId}"]`, (x) => x.map((p) => p.closest('li').getAttribute('data-vkey')));
		expect(pendingRows.every((k) => /f-gearbox$/.test(k)), 'rows that are not checked in say so: ' + pendingRows.join(', '));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Checked in Gearbox.SLDASM.' });
		// Each row's one state key: Check out when nobody has it, Check in when I have it.
		m = await click('[data-key="state-f-wheel-hub"]');
		expect(m.type === 'checkOut' && m.paths.join() === HUB && m.open === false, 'a row\'s Check out sent ' + JSON.stringify(m));
		m = await click('[data-key="state-f-gearbox"]');
		expect(m.type === 'checkIn' && m.paths.join() === GEARBOX, 'a row\'s Check in sent ' + JSON.stringify(m));

		// The folder dialog: a host view while typing keeps the typed name.
		await click('[data-key="fk-new"]');
		await page.fill('#ask-name', 'Brackets');
		await host({ type: 'view', view: view('synced') });
		expect((await page.inputValue('#ask-name')) === 'Brackets' && (await page.evaluate(() => document.getElementById('ask').open)), 'a host view lost the folder name being typed');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'createFolder' && m.projectId === 'proj-robot-2027' && m.parent === 'Drivetrain' && m.name === 'Brackets', 'New folder sent ' + JSON.stringify(m));
		await click('[data-key="fk-rename"]');
		await page.fill('#ask-name', 'Chassis');
		expect(!(await page.$('[data-key="ask-force"]')), 'a student was offered Force check in and rename');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'renameFolder' && m.folder === 'Drivetrain' && m.newName === 'Chassis' && m.force === false, 'Rename folder sent ' + JSON.stringify(m));
		const renamed = m;
		await click('[data-key="fk-delete"]');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'deleteFolder' && m.folder === 'Drivetrain' && m.force === false, 'Delete folder sent ' + JSON.stringify(m));
		// A mentor or CAD lead, with Maria's file in the folder: the dialog's second key force
		// checks it in and renames (or deletes) in one action (N5).
		for (const asked of [renamed, m]) await host({ type: 'actionResult', requestId: asked.requestId, ok: false, message: 'Maria Lopez has 1 of its files checked out.' });
		await host({ type: 'view', view: view('takeBack') });
		await click('[data-key="fk-rename"]');
		await page.fill('#ask-name', 'Chassis');
		expect(/^Force check in 1 file and rename$/.test((await page.textContent('[data-key="ask-force"]')).replace(/\u00a0/g, ' ')), 'the second key for a lead reads ' + (await page.textContent('[data-key="ask-force"]')));
		m = await click('[data-key="ask-force"]');
		expect(m.type === 'renameFolder' && m.folder === 'Drivetrain' && m.newName === 'Chassis' && m.force === true, 'Force check in and rename sent ' + JSON.stringify(m));
		await click('[data-key="fk-delete"]');
		m = await click('[data-key="ask-force"]');
		expect(m.type === 'deleteFolder' && m.folder === 'Drivetrain' && m.force === true, 'Force check in and delete sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('synced') });
		m = await click('[data-key="fk-add"]');
		expect(m.type === 'addFiles' && m.folder === 'Drivetrain', 'Add files sent ' + JSON.stringify(m));

		// Files dropped from File Explorer go with the message, as WebView2 objects.
		const dropped = await page.evaluate(() => {
			const zone = document.querySelector('[data-drop]');
			const dt = new DataTransfer();
			dt.items.add(new File(['x'], 'Bracket-2.SLDPRT'));
			dt.items.add(new File(['y'], 'Bracket-3.SLDPRT'));
			zone.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
			const painted = zone.getAttribute('data-drag');
			zone.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
			return { painted, after: zone.getAttribute('data-drag') };
		});
		expect(dropped.painted === 'true' && dropped.after === 'false', 'holding files over the list did not paint it: ' + JSON.stringify(dropped));
		m = (await take())[0] || {};
		all.push(m);
		expect(m.type === 'dropFiles' && m.folder === 'Drivetrain' && (m.__files || []).join() === 'Bracket-2.SLDPRT,Bracket-3.SLDPRT', 'a drop sent ' + JSON.stringify(m));

		// An 'activity' message patches the panel and the status line, and nothing else.
		await page.evaluate(() => {
			const r = document.getElementById('recess-scroll');
			r.scrollTop = 140;
		});
		await page.focus('[data-key="row-f-plate-left"]');
		const before = await page.evaluate(() => {
			window.__row = document.activeElement;
			const r = document.getElementById('recess-scroll');
			return { top: r.scrollTop, y: document.activeElement.getBoundingClientRect().top };
		});
		const busy = JSON.parse(JSON.stringify(demo.states.transferring.view.activity));
		await host({ type: 'activity', activity: busy });
		let after = await page.evaluate(() => ({
			same: document.activeElement === window.__row,
			top: document.getElementById('recess-scroll').scrollTop,
			y: document.activeElement.getBoundingClientRect().top,
			line: document.getElementById('sync-line').textContent,
			shown: !document.getElementById('activity-group').hidden,
			bars: document.querySelectorAll('#act-panel .track').length
		}));
		expect(after.same, 'an activity message moved focus');
		expect(Math.abs(after.y - before.y) < 1, `an activity message moved the focused row on screen (${before.y} to ${after.y})`);
		expect(after.shown && after.bars === 9, `Right now did not show its 3 directions and 6 files (${after.bars} tracks)`);
		expect(after.line.replace(/\u00a0/g, ' ') === busy.line, `the status line says "${after.line}", not the activity line`);
		const steady = { top: after.top, y: after.y };
		busy.download.filesDone = 640;
		busy.download.bytesDone += 200000000;
		busy.active[0].bytesDone = busy.active[0].bytesTotal;
		await host({ type: 'activity', activity: busy });
		after = await page.evaluate(() => ({
			same: document.activeElement === window.__row,
			top: document.getElementById('recess-scroll').scrollTop,
			y: document.activeElement.getBoundingClientRect().top,
			count: document.querySelector('.act-dir[data-direction="download"] .act-count').textContent,
			full: document.querySelector('.act-file .track-fill').style.width
		}));
		expect(after.same && after.top === steady.top && after.y === steady.y, 'a second activity message moved focus or scroll: ' + JSON.stringify(after));
		expect(after.count.replace(/\u00a0/g, ' ') === '640 of 1,280 files' && after.full === '100%', 'the panel did not patch its numbers: ' + JSON.stringify(after));

		// An actionResult is a quiet line, never an alert or a focus change.
		await host({ type: 'actionResult', requestId: 'r9', ok: false, message: 'Close Plate-Left.SLDPRT in SolidWorks first.' });
		const said = await page.evaluate(() => ({ words: document.getElementById('result-word').textContent, on: document.getElementById('result').getAttribute('data-on'), same: document.activeElement === window.__row }));
		expect(said.words === 'Close Plate-Left.SLDPRT in SolidWorks first.' && said.on === 'true' && said.same, 'an actionResult did not show quietly: ' + JSON.stringify(said));

		// File detail from host messages alone.
		m = await click('[data-key="row-f-wheel-hub"]');
		expect(m.type === 'openFile' && m.fileId === 'f-wheel-hub', 'a row sent ' + JSON.stringify(m));
		expect((await page.getAttribute('body', 'data-screen')) === 'detail', 'a row did not move the view to detail');
		await host({ type: 'fileDetail', detail: demo.detailFor('synced', 'f-wheel-hub') });
		expect((await page.$$('.history-list > li')).length === 5, 'fileDetail did not render its history');
		// A kept copy's tone comes from HistoryEntryView.routine, never from its note: a routine
		// one (saved while checked out, an earlier save) reads as a plain save; any other is marked.
		const toned = demo.detailFor('synced', 'f-wheel-hub');
		const older = toned.history[1];
		toned.history.splice(
			1,
			0,
			Object.assign({}, older, { id: 'k-news', kind: 'keptCopy', note: 'Saved while checked out', routine: false, isCurrent: false }),
			Object.assign({}, older, { id: 'k-routine', kind: 'keptCopy', note: 'An earlier save, kept', routine: true, isCurrent: false })
		);
		await host({ type: 'fileDetail', detail: toned });
		const tones = await page.$$eval('.history-list > li', (li) => li.map((x) => x.getAttribute('data-copy') === 'true'));
		expect(tones.length === 7 && tones[1] === true && tones[2] === false, 'a kept copy\'s tone did not follow routine: ' + JSON.stringify(tones));
		// 0.3.3, N4: each kept copy can be put back on this computer.
		m = await click('[data-key="put-back-k-news"]');
		expect(m.type === 'putBackKeptCopy' && m.fileId === 'f-wheel-hub' && m.versionId === 'k-news' && typeof m.requestId === 'string', 'Put back on this computer sent ' + JSON.stringify(m));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Put your copy of Wheel-Hub.SLDPRT back on this computer.' });
		await host({ type: 'fileDetail', detail: demo.detailFor('synced', 'f-wheel-hub') });
		m = await click('[data-key="d-checkout"]');
		expect(m.type === 'checkOut' && m.paths.join() === HUB && m.open === false, 'detail Check out sent ' + JSON.stringify(m));
		// v0.2.1: the instant it is pressed, the key is busy (and takes no second press), the line
		// at the foot says what is under way, and its answer by requestId puts both back.
		let working = await page.evaluate(() => ({
			busy: document.querySelector('[data-key="d-checkout"]').getAttribute('aria-busy'),
			spin: !!document.querySelector('[data-key="d-checkout"] .spin'),
			line: document.getElementById('result-word').textContent,
			on: document.getElementById('result').getAttribute('data-on'),
			working: document.getElementById('result').getAttribute('data-working')
		}));
		expect(
			working.busy === 'true' && working.spin && working.line === 'Checking out Wheel-Hub.SLDPRT...' && working.on === 'true' && working.working === 'true',
			'a pressed key did not show it was working: ' + JSON.stringify(working)
		);
		const again = await click('[data-key="d-checkout"]', { force: true });
		expect(!again.type, 'a busy key sent a second ' + JSON.stringify(again));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Checked out Wheel-Hub.SLDPRT.' });
		working = await page.evaluate(() => ({
			busy: document.querySelector('[data-key="d-checkout"]').getAttribute('aria-busy'),
			line: document.getElementById('result-word').textContent,
			working: document.getElementById('result').getAttribute('data-working')
		}));
		expect(working.busy === null && working.line === 'Checked out Wheel-Hub.SLDPRT.' && working.working === null, 'an answer did not end the working state: ' + JSON.stringify(working));
		m = await click('[data-key="d-checkout-open"]');
		expect(m.type === 'checkOut' && m.open === true, 'Check out and open sent ' + JSON.stringify(m));
		m = await click('[data-key="d-open"]');
		expect(m.type === 'launchFile' && m.path === HUB, 'detail Open sent ' + JSON.stringify(m));
		m = await click('[data-key="show-in-folder"]');
		expect(m.type === 'showInFolder' && m.path === HUB, 'detail Show in folder sent ' + JSON.stringify(m));
		await host({ type: 'fileDetail', detail: demo.detailFor('synced', 'f-bracket') });
		expect((await page.textContent('#detail-title')).trim() === 'Wheel-Hub.SLDPRT', 'a fileDetail for another file replaced the open one');
		await host({ type: 'view', view: view('synced') });
		expect((await page.getAttribute('body', 'data-screen')) === 'detail', 'a new view threw the open detail away');
		expect((await page.getAttribute('html', 'data-theme')) === 'idea', 'effectiveTheme idea was not worn');
		await click('[data-key="back"]');

		// Take back, as a CAD lead, after the question.
		await host({ type: 'view', view: view('takeBack') });
		m = await click('[data-key="row-f-plate-left"]');
		await host({ type: 'fileDetail', detail: demo.detailFor('takeBack', 'f-plate-left') });
		expect((await page.textContent('[data-key="d-takeback"]')).trim() === 'Force check in', 'the detail key is not Force check in');
		await click('[data-key="d-takeback"]');
		const forceWords = await page.textContent('#ask-words');
		expect(/Maria Lopez has it checked out now/.test(forceWords) && /Any changes Maria hasn't checked in are kept as Maria's own copy/.test(forceWords), 'Force check in does not say who has it and what happens to Maria\'s changes: ' + forceWords);
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'takeBack' && m.fileId === 'f-plate-left', 'Force check in sent ' + JSON.stringify(m));
		await click('[data-key="back"]');
		// Force check in all of more than one file is ONE takeBackAll (the host forces them in one
		// action and one pass), never a takeBack per file.
		const twoHeld = view('takeBack');
		const heldRows = twoHeld.projects.flatMap((p) => p.folders.flatMap((f) => f.files));
		const plateLeft = heldRows.find((r) => r.fileId === 'f-plate-left');
		heldRows.find((r) => r.fileId === 'f-plate-right').checkout = JSON.parse(JSON.stringify(plateLeft.checkout));
		await host({ type: 'view', view: twoHeld });
		m = await click('[data-key="fk-force"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Force check in all did not ask first: ' + JSON.stringify(m));
		await page.click('[data-key="ask-ok"]');
		await page.waitForTimeout(40);
		const forced = await take();
		all.push(...forced);
		expect(forced.length === 1 && forced[0].type === 'takeBackAll' && forced[0].fileIds.slice().sort().join() === 'f-plate-left,f-plate-right' && typeof forced[0].requestId === 'string',
			'Force check in all sent ' + JSON.stringify(forced));

		// A notice's action.
		await host({ type: 'view', view: view('importSummary') });
		m = await click('[data-key="nt-act-import"]');
		expect(m.type === 'dismissNotice' && m.key === 'import', 'the import summary\'s Done sent ' + JSON.stringify(m));

		// A file that shares a name is renamed from its notice, in the app.
		await host({ type: 'view', view: view('groupedNotices') });
		await click('[data-key="nt-expand-nameShared"]');
		const SHARED = 'Robot 2027/CopyDesignTemp/Bracket.SLDPRT';
		await click(`[data-key="rename-ni:nameShared:${SHARED}"]`);
		await page.fill('#ask-name', 'Bracket-Intake.SLDPRT');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'renameFile' && m.path === SHARED && m.newName === 'Bracket-Intake.SLDPRT', 'Rename sent ' + JSON.stringify(m));

		// The check-out question: Not now sends its own key back and hides that one question;
		// the same question stays hidden, the next open of the file asks again.
		const asked = view('checkoutPrompt');
		await host({ type: 'view', view: asked });
		m = await click('[data-key="prompt-later"]');
		expect(m.type === 'dismissNotice' && m.key === asked.prompt.key, 'Not now sent ' + JSON.stringify(m));
		expect(!(await page.$('.prompt-card')), 'Not now left the question up');
		await host({ type: 'view', view: view('checkoutPrompt') });
		expect(!(await page.$('.prompt-card')), 'the question Not now answered came back');
		const reopened = view('checkoutPrompt');
		reopened.prompt.key = 'prompt:' + reopened.prompt.path + ':2026-10-01T22:45:00.000Z';
		await host({ type: 'view', view: reopened });
		expect(!!(await page.$('.prompt-card')), 'opening the file again did not ask again');
		m = await click('[data-key="prompt-checkout"]');
		expect(m.type === 'checkOut' && m.open === true && m.paths.join() === reopened.prompt.path, 'Check out and reopen sent ' + JSON.stringify(m));

		// Show in Armory from File Explorer's right-click (reveal): a file's detail, then the
		// files of a folder, then Home for the Armory folder itself.
		await host({ type: 'view', view: view('synced') });
		await host({ type: 'reveal', path: GEARBOX });
		const revealed = await take();
		all.push(...revealed);
		expect((await page.getAttribute('body', 'data-screen')) === 'detail' && revealed.some((x) => x.type === 'openFile'), 'reveal of a file did not open its detail: ' + JSON.stringify(revealed));
		await host({ type: 'reveal', path: 'Robot 2027/Drivetrain' });
		expect((await page.getAttribute('body', 'data-screen')) === 'home' && /Drivetrain/.test((await page.textContent('.crumb-here').catch(() => '')) || ''), 'reveal of a folder did not show its files');
		await host({ type: 'reveal', path: '' });
		expect((await page.getAttribute('body', 'data-screen')) === 'home', 'reveal of the Armory folder did not show Home');
		// Open in Armory on a project's page on ideabosco.com (revealProject, 0.6.7): from a file's
		// detail, Team files at that project's top folder; an id this view lacks changes nothing.
		await host({ type: 'reveal', path: GEARBOX });
		all.push(...(await take()));
		await host({ type: 'revealProject', projectId: 'PROJ-IDEA-209' });
		expect((await page.getAttribute('body', 'data-screen')) === 'home' && /IDEA 209 Bridge/.test((await page.textContent('.crumb-here').catch(() => '')) || ''), 'revealProject did not show that project\'s top folder');
		await host({ type: 'revealProject', projectId: 'proj-nobody-has' });
		expect((await page.getAttribute('body', 'data-screen')) === 'home' && /IDEA 209 Bridge/.test((await page.textContent('.crumb-here').catch(() => '')) || ''), 'revealProject of an unknown project moved the window');
		// An answer for File Explorer's right-click comes to the window's foot like any other.
		await host({ type: 'actionResult', requestId: 'shell', ok: true, message: 'Checked in 3 files.' });
		expect((await page.textContent('#result-word')) === 'Checked in 3 files.', 'an answer for File Explorer was not shown');

		await click('[data-key="hdr-settings"]');
		m = await click('[data-key="set-root"]');
		expect(m.type === 'chooseVaultRoot', 'Change sent ' + JSON.stringify(m));
		m = await click('[data-key="set-start"]');
		expect(m.type === 'saveSettings' && m.startAtSignIn === false && m.theme === 'system' && m.vaultRoot === 'C:\\IDEA\\Armory', 'the switch sent ' + JSON.stringify(m));
		m = await click('[data-key="set-theme-spaceWhite"]');
		expect(m.type === 'saveSettings' && m.theme === 'spaceWhite' && m.startAtSignIn === true, 'a theme pad sent ' + JSON.stringify(m));
		// Worn at once, before the host answers, and an older view never flips it back.
		expect((await page.getAttribute('html', 'data-theme')) === 'spaceWhite', 'a picked theme waited for the host');
		await host({ type: 'view', view: view('synced') });
		expect((await page.getAttribute('html', 'data-theme')) === 'spaceWhite' && (await page.getAttribute('[data-key="set-theme-spaceWhite"]', 'aria-pressed')) === 'true',
			'a view from before the theme was picked flipped it back');
		const picked = view('synced', { effectiveTheme: 'spaceWhite' });
		picked.settings = { ...picked.settings, theme: 'spaceWhite' };
		await host({ type: 'view', view: picked });
		await host({ type: 'view', view: view('synced') });
		expect((await page.getAttribute('html', 'data-theme')) === 'idea', 'once a view carried the picked theme, the host\'s views did not decide again');
		m = await click('[data-key="set-incidents"]');
		expect(m.type === 'openIncidents', 'Open incidents folder sent ' + JSON.stringify(m));
		// Turn on (0.3.3): the badges setup as an administrator. Settings steps aside, and the
		// answer comes to the window's foot; with the badges on there is nothing to turn on.
		m = await click('[data-key="set-badges"]');
		expect(m.type === 'turnOnBadges' && typeof m.requestId === 'string', 'Turn on sent ' + JSON.stringify(m));
		await host({ type: 'actionResult', requestId: m.requestId, ok: false, message: 'Nothing changed. This one step needs an administrator\'s password.' });
		expect((await page.textContent('#result-word')) === 'Nothing changed. This one step needs an administrator\'s password.', 'Turn on\'s answer was not shown');
		const badgesOn = view('synced');
		badgesOn.settings = { ...badgesOn.settings, badges: { state: 'on', line: 'Armory\'s status shows on file icons.' } };
		await host({ type: 'view', view: badgesOn });
		await click('[data-key="hdr-settings"]');
		expect(!(await page.$('[data-key="set-badges"]')) && /shows on file icons/.test(await page.textContent('#set-badges-value')), 'Settings offered Turn on with the badges on');
		// Report a problem: nothing goes until Send, and empty words are refused in the page.
		m = await click('[data-key="set-report"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Report a problem did not open its dialog: ' + JSON.stringify(m));
		m = await click('[data-key="ask-ok"]');
		expect(!m.type && /Write a few words/.test(await page.textContent('#ask-error')), 'an empty report was sent: ' + JSON.stringify(m));
		await click('[data-key="ask-kind-idea"]');
		await page.fill('#ask-report', 'A button to check in every file I have.');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'reportProblem' && m.kind === 'idea' && m.body === 'A button to check in every file I have.', 'Send sent ' + JSON.stringify(m));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Saved. It will be sent when the website is ready.' });
		expect((await page.textContent('#result-word')) === 'Saved. It will be sent when the website is ready.', 'the report\'s answer was not shown');
		// Send feedback (v0.3), from Settings and from the header: a note on its own.
		await click('[data-key="hdr-settings"]');
		m = await click('[data-key="set-feedback"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Send feedback (Settings) did not open its dialog: ' + JSON.stringify(m));
		await page.keyboard.press('Escape');
		m = await click('[data-key="feedback"]');
		expect(!m.type && (await page.evaluate(() => document.getElementById('ask').open)), 'Send feedback did not open its dialog: ' + JSON.stringify(m));
		m = await click('[data-key="ask-ok"]');
		expect(!m.type && /Write a few words/.test(await page.textContent('#ask-error')), 'empty feedback was sent: ' + JSON.stringify(m));
		await page.fill('#ask-report', 'Show who is online on the team page.');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'sendFeedback' && m.kind === 'idea' && m.body === 'Show who is online on the team page.', 'Send feedback sent ' + JSON.stringify(m));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Sent. Thank you for the feedback.', offer: null });
		expect((await page.textContent('#result-word')) === 'Sent. Thank you for the feedback.', 'the feedback\'s answer was not shown');

		// Send feedback with a picture of the window (0.3.3). While the host takes it the dialog
		// and its scrim are hidden, no text on the page holds an email address, no file picture
		// shows, and a view that arrives waits; then all of it comes back and the picture shows
		// exactly as the host will send it. A picture that can't go keeps the note and offers it
		// without the picture.
		const SHOT_ID = '9f2c4e0a1b3d4c5e8f7a6b5c4d3e2f10';
		const SHOT_URL = demo.windowShot.url;
		const ADDRESS = '[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+';
		m = await click('[data-key="feedback"]');
		expect(await page.evaluate(() => document.getElementById('ask').open), 'Send feedback did not open again: ' + JSON.stringify(m));
		await page.click('[data-key="ask-kind-bug"]');
		await page.fill('#ask-report', 'Check in spun on Gearbox.SLDASM.');
		await page.fill('#ask-tried', 'Restarted Armory.');
		const aboutWords = ((await page.textContent('#ask-area')) || '').replace(/\s+/g, ' ').trim();
		// A file picture as the app shows one (the page asks the host for none outside the app).
		await page.evaluate((src) => {
			const slot = document.createElement('span');
			const img = document.createElement('img');
			img.className = 'thumb';
			img.id = 'planted-thumb';
			img.alt = '';
			img.src = src;
			slot.appendChild(img);
			document.getElementById('main').appendChild(slot);
		}, SHOT_URL);
		await page.click('[data-key="ask-shot"]');
		await page.waitForFunction(() => window.__sent.some((x) => x.type === 'captureWindow'), null, { timeout: 3000 }).catch(() => {});
		const during = await page.evaluate((pattern) => {
			const found = [];
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode()) if (new RegExp(pattern).test(n.nodeValue)) found.push(n.nodeValue.trim());
			return {
				dialog: getComputedStyle(document.getElementById('ask')).visibility,
				shooting: document.documentElement.classList.contains('shooting'),
				thumb: getComputedStyle(document.getElementById('planted-thumb')).visibility,
				addresses: found,
				masked: document.body.textContent.includes('•••@boscotech.edu')
			};
		}, ADDRESS);
		expect(during.dialog === 'hidden' && during.shooting && during.thumb === 'hidden' && !during.addresses.length && during.masked,
			'while the picture was taken the window showed ' + JSON.stringify(during));
		const shotAsks = await take();
		all.push(...shotAsks);
		const capture = shotAsks.find((x) => x.type === 'captureWindow') || {};
		expect(capture.width === 1280 && capture.height === 800 && typeof capture.requestId === 'string', 'Add a picture asked for ' + JSON.stringify(capture));
		await host({ type: 'view', view: view('synced', { sync: { state: 'synced', line: 'Held until the picture was taken.', detail: null, pendingCount: 0 } }) });
		expect(!(await page.evaluate(() => document.body.textContent.includes('Held until the picture was taken.'))), 'a view redrew the window while its picture was taken');
		await host({ type: 'windowShot', requestId: capture.requestId, ok: true, id: SHOT_ID, url: SHOT_URL, width: 1280, height: 800, bytes: 219113, scaled: true, message: null });
		const afterShot = await page.evaluate(() => ({
			dialog: getComputedStyle(document.getElementById('ask')).visibility,
			shooting: document.documentElement.classList.contains('shooting'),
			address: document.body.textContent.includes('jordan.reyes@boscotech.edu'),
			held: document.body.textContent.includes('Held until the picture was taken.'),
			src: (document.getElementById('ask-shot-img') || {}).src || null,
			caption: ((document.getElementById('ask-shot-caption') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
			words: document.getElementById('ask-report').value
		}));
		expect(afterShot.dialog === 'visible' && !afterShot.shooting && afterShot.address && afterShot.held, 'after the picture the window is ' + JSON.stringify(afterShot));
		expect(afterShot.src === SHOT_URL, 'the picture shown is not the one the host will send: ' + String(afterShot.src).slice(0, 40));
		expect(afterShot.caption === 'This is the picture that will be sent: 1,280 by 800 pixels, 214 KB. Email addresses and file pictures are hidden. It was made smaller to fit 2 MB.',
			'the picture says ' + afterShot.caption);
		expect(afterShot.words === 'Check in spun on Gearbox.SLDASM.', 'taking the picture lost the words');
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'sendFeedback' && m.kind === 'bug' && m.body === 'Check in spun on Gearbox.SLDASM.' && m.tried === 'Restarted Armory.' && m.shot === SHOT_ID &&
			'About ' + m.area === aboutWords, 'Send with a picture sent ' + JSON.stringify(m) + ' about ' + aboutWords);
		expect(await page.evaluate(() => document.getElementById('ask').open), 'the dialog closed before the host answered');
		await host({ type: 'actionResult', requestId: m.requestId, ok: false, offer: 'withoutPicture',
			message: 'Your note wasn\'t sent: that screenshot is already on another note. You can send it without the picture.' });
		const offered = await page.evaluate(() => ({
			open: document.getElementById('ask').open,
			key: document.querySelector('[data-key="ask-ok"]').textContent.trim(),
			said: document.getElementById('ask-error').textContent,
			words: document.getElementById('ask-report').value,
			tried: document.getElementById('ask-tried').value,
			picture: !!document.getElementById('ask-shot-img')
		}));
		expect(offered.open && offered.key === 'Send without the picture' && /already on another note/.test(offered.said) && offered.words === 'Check in spun on Gearbox.SLDASM.' &&
			offered.tried === 'Restarted Armory.' && !offered.picture, 'the offer showed ' + JSON.stringify(offered));
		m = await click('[data-key="ask-ok"]');
		expect(m.type === 'sendFeedback' && m.shot === null && m.body === 'Check in spun on Gearbox.SLDASM.' && m.tried === 'Restarted Armory.', 'Send without the picture sent ' + JSON.stringify(m));
		await host({ type: 'actionResult', requestId: m.requestId, ok: true, message: 'Saved. It will be sent when this computer is back online.', offer: null });
		expect(!(await page.evaluate(() => document.getElementById('ask').open)) && (await page.textContent('#result-word')) === 'Saved. It will be sent when this computer is back online.',
			'the note without its picture did not close with its answer');

		// Your feedback: in Settings while the website has it (or it couldn't be read just now),
		// never when it doesn't; its list says where each note is, and that there are no replies.
		await click('[data-key="hdr-settings"]');
		const mine = (n) => ({ type: 'myFeedback', requestId: 'r-mine', state: 'shown', pictures: true, message: null, notes: demo.myFeedback.slice(0, n) });
		await host(mine(3));
		expect(((await page.textContent('[data-key="set-mine"]').catch(() => '')) || '').trim() === 'Your feedback (3)', 'Settings does not offer Your feedback (3)');
		await host({ type: 'myFeedback', requestId: 'r-mine', state: 'offline', pictures: false, message: 'You\'re offline. Your feedback shows here once this computer is back online.', notes: [] });
		expect(((await page.textContent('[data-key="set-mine"]').catch(() => '')) || '').trim() === 'Your feedback', 'offline, Settings does not offer Your feedback');
		await host({ type: 'myFeedback', requestId: 'r-mine', state: 'missing', pictures: false, message: null, notes: [] });
		expect(!(await page.$('[data-key="set-mine"]')), 'Settings offers Your feedback on a site without it');
		await host(mine(2));
		m = await click('[data-key="set-mine"]');
		const listed = await page.evaluate(() => ({
			title: document.getElementById('ask-title').textContent.trim(),
			words: [...document.querySelectorAll('#ask .mine-note .chip')].map((c) => c.textContent.trim()),
			foot: document.querySelector('#ask .mine-foot').textContent.trim()
		}));
		expect(listed.title === 'Your feedback' && listed.words.join('|') === 'Not read yet|Read by the IDEA team' && /There are no replies in Armory/.test(listed.foot),
			'Your feedback listed ' + JSON.stringify(listed));
		await click('[data-key="mine-done"]');
		await click('[data-key="hdr-settings"]');
		await page.keyboard.press('Escape');
		m = await click('[data-key="signout"]');
		expect(m.type === 'signOut', 'Sign out sent ' + JSON.stringify(m));
		// How many files wait is said once: by Right now when it says so, else by the status.
		await host({ type: 'view', view: view('offlineWaiting') });
		// The detail keeps its place (it is always drawn, so the status never changes height), but empty.
		expect(!/waiting/i.test(await page.$eval('.status-group .sync-detail', (e) => e.textContent).catch(() => '')), 'the status repeats the waiting files Right now already counts');
		const quiet = view('offlineWaiting');
		quiet.sync.detail = null;
		quiet.activity.waiting = null;
		await host({ type: 'view', view: quiet });
		const pending = ((await page.textContent('.status-group .sync-detail').catch(() => '')) || '').replace(/\s+/g, ' ').trim();
		expect(pending === '3 files are waiting to upload.', `with no detail sentence, pendingCount 3 read "${pending}"`);
		await host({ type: 'view', view: view('pausedWaiting') });
		m = await click('[data-key="sync-toggle"]');
		expect(m.type === 'resume', 'Resume sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('signedOut') });
		expect((await page.getAttribute('body', 'data-screen')) === 'connect', 'a signed-out view did not show Connect');
		m = await click('[data-key="cn-connect"]');
		expect(m.type === 'connect', 'Connect sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('connecting') });
		m = await click('[data-key="cn-cancel"]');
		expect(m.type === 'cancelConnect', 'Cancel sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('vaultOwnedByOther') });
		m = await click('[data-key="cn-choose"]');
		expect(m.type === 'chooseVaultRoot', 'Choose another folder sent ' + JSON.stringify(m));
		m = await click('[data-key="cn-own"]');
		expect(m.type === 'saveSettings', 'Use my own folder sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('vaultOwnedByOther') });
		m = await click('[data-key="cn-take"]');
		expect(m.type === 'takeOverFolder' && typeof m.requestId === 'string', 'Use this folder sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('synced') });
		m = await click('[data-key="switch-account"]');
		expect(m.type === 'switchAccount', 'Switch account sent ' + JSON.stringify(m));
		await host({ type: 'view', view: view('vaultOwnedByOther') });
		await host({ type: 'bogus' });
		expect((await page.getAttribute('body', 'data-screen')) === 'connect', 'an unknown host message changed the screen');

		await profilesBridge({ page, host, click, take, view, expect, all });
		await solidWorksBridge({ page, host, click, view, expect });
		await noticesBridge({ page, host, click, view, expect });
		await fileActionsBridge({ page, host, click, take, view, expect, demo });

		for (const x of all) {
			const want = CONTRACT[x.type];
			if (!want) {
				fails.push('sent a type BRIDGE.md does not have: ' + x.type);
				continue;
			}
			const keys = Object.keys(x)
				.filter((k) => k !== 'type' && k !== '__files')
				.sort();
			if (keys.join() !== [...want].sort().join()) fails.push(`${x.type} carried {${keys.join(', ')}}, BRIDGE.md gives {${want.join(', ')}}`);
		}
		const types = new Set(all.map((x) => x.type));
		tally.bridgeTypes = [...types].filter((t) => CONTRACT[t]).length;
		for (const t of Object.keys(CONTRACT)) if (!types.has(t)) fails.push('never sent ' + t);
		expect(!requests.some((u) => /^https?:/i.test(u) && !localRequest(u)), 'a request left file://');
	} catch (e) {
		fails.push(threw(e));
	}
	await context.close();
	for (const f of fails) {
		tally.bridgeFailures++;
		problem('bridge', 'stand-in WebView2 host', f);
	}
}

// Drawing (0.3.3, N7, X-full-render, N8): a view the page has changes nothing; a view whose
// settings alone changed changes the theme and Settings, nothing in #main; a theme pick paints
// within a frame with 1,401 files under a 4x slower CPU, a view that arrives meanwhile waiting
// for that frame; ten near-identical big views stay under a budget and reuse their rows; the
// running lines are added at the foot and never redrawn, followed only from the box's foot.
tally.drawing = 0;
{
	const demo = demoStates();
	const fails = [];
	const expect = (ok, what) => {
		if (!ok) fails.push(what);
	};
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'no-preference', timezoneId: 'America/Los_Angeles' });
	await context.addInitScript((emails) => { for (const email of emails) { localStorage.setItem('armory.tutorial.v1:' + encodeURIComponent(email.trim().toLowerCase()), 'finished'); localStorage.setItem('armory.firstSteps.v1:' + encodeURIComponent(email.trim().toLowerCase()), '{"hidden":true}'); } }, Object.values(demo.states).map(s => s.view.account?.email).filter(Boolean));
	await context.addInitScript(() => {
		const t = new EventTarget();
		window.__sent = [];
		window.chrome = {
			webview: {
				addEventListener: (n, f) => t.addEventListener(n, f),
				removeEventListener: (n, f) => t.removeEventListener(n, f),
				postMessage: (m) => window.__sent.push(JSON.parse(JSON.stringify(m))),
				postMessageWithAdditionalObjects: (m) => window.__sent.push(JSON.parse(JSON.stringify(m)))
			}
		};
		window.__host = (m) => t.dispatchEvent(new MessageEvent('message', { data: m }));
		// Counts what changes in #main and the header from now on.
		window.__watch = () => {
			window.__changes = 0;
			const o = new MutationObserver((list) => (window.__changes += list.length));
			o.observe(document.getElementById('main'), { subtree: true, childList: true, attributes: true, characterData: true });
			o.observe(document.getElementById('header-keys'), { subtree: true, childList: true, attributes: true, characterData: true });
			window.__stop = () => {
				o.takeRecords().forEach(() => window.__changes++);
				o.disconnect();
				return window.__changes;
			};
		};
	});
	const page = await context.newPage();
	page.on('pageerror', (e) => fails.push('page error: ' + e.message));
	try {
		await page.goto(localPageUrl());
		await page.waitForTimeout(100);
		const view = (name, patch) => Object.assign(JSON.parse(JSON.stringify(demo.states[name].view)), patch || {});
		const host = async (m) => {
			await page.evaluate((x) => window.__host(x), m);
			await page.waitForTimeout(40);
		};
		const big = view('manyMine');
		await host({ type: 'view', view: big });
		await page.waitForTimeout(300);
		// Font metrics and the virtual list's first layout must settle before
		// observing what a repeated view changes. The budgets below stay the same.
		await page.evaluate(async () => {
			await document.fonts.ready;
			await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		});
		// The same view again: nothing changes.
		await page.evaluate(() => window.__watch());
		await host({ type: 'view', view: big });
		let changes = await page.evaluate(() => window.__stop());
		tally.drawing++;
		expect(changes === 0, `a view the page already has changed #main or the header ${changes} times`);
		// Only the settings changed: the theme and nothing in #main.
		const light = JSON.parse(JSON.stringify(big));
		light.settings.theme = 'spaceWhite';
		light.effectiveTheme = 'spaceWhite';
		await page.evaluate(() => window.__watch());
		await host({ type: 'view', view: light });
		changes = await page.evaluate(() => window.__stop());
		tally.drawing++;
		expect(changes === 0 && (await page.getAttribute('html', 'data-theme')) === 'spaceWhite', `a view with new settings alone changed #main ${changes} times, theme ${await page.getAttribute('html', 'data-theme')}`);
		// A theme picked in Settings paints in the next frame, with 1,401 files and a CPU four times
		// slower; a view that arrives meanwhile waits for that frame.
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		await page.click('[data-key="hdr-settings"]');
		await page.waitForTimeout(300);
		const later = JSON.parse(JSON.stringify(light));
		later.sync = Object.assign({}, later.sync, { detail: 'Last checked just now.' });
		await page.evaluate((v) => {
			window.__paint = null;
			document.addEventListener(
				'click',
				() => {
					const t0 = performance.now();
					window.__watch();
					// The host's next view comes at once, before the frame.
					setTimeout(() => window.__host({ type: 'view', view: v }), 0);
					requestAnimationFrame(() => {
						window.__paint = { ms: performance.now() - t0, theme: document.documentElement.getAttribute('data-theme'), changes: window.__stop() };
					});
				},
				{ capture: true, once: true }
			);
		}, later);
		await page.click('[data-key="set-theme-idea"]');
		await page.waitForFunction(() => window.__paint, null, { timeout: 5000 });
		const paint = await page.evaluate(() => window.__paint);
		tally.drawing++;
		expect(paint.theme === 'idea' && paint.changes === 0 && paint.ms < 250, 'a theme pick with 1,401 files and a 4x slower CPU painted ' + JSON.stringify(paint));
		await page.waitForTimeout(400);
		expect((await page.textContent('.status-group .sync-detail')) === 'Last checked just now.', 'the view that waited for the theme never came');
		await page.keyboard.press('Escape');
		// Ten views that differ a little: each one changes only what changed, under a budget, and
		// the rows stay the same rows.
		await page.evaluate(() => (window.__row = document.querySelector('#vl-mine li.vrow')));
		const times = [];
		for (let i = 0; i < 10; i++) {
			const v = JSON.parse(JSON.stringify(big));
			v.sync = Object.assign({}, v.sync, { detail: 'Last checked ' + (i + 2) + ' seconds ago.' });
			v.settings.theme = 'idea';
			v.effectiveTheme = 'idea';
			times.push(await page.evaluate((x) => {
				const t0 = performance.now();
				window.__host({ type: 'view', view: x });
				return performance.now() - t0;
			}, v));
		}
		const kept = await page.evaluate(() => !!window.__row && window.__row.isConnected);
		const total = times.reduce((a, b) => a + b, 0);
		tally.drawing++;
		tally.drawMs = Math.round(total);
		expect(total < 3000 && kept, `ten near-identical views of 1,401 files took ${Math.round(total)} ms (${times.map(Math.round).join(', ')}) under a 4x slower CPU; rows kept: ${kept}`);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		// The running lines: new ones at the foot, old ones leave at the top, nothing redrawn, and
		// the box follows the newest only from its foot.
		const at = (n) => new Date(Date.parse('2026-10-01T22:00:00Z') + n * 1000).toISOString();
		const act = (lines) => ({ type: 'activity', activity: Object.assign({}, big.activity, { log: lines.map((n) => ({ at: at(n), line: 'Checked out ' + (n * 100).toLocaleString('en-US') + ' of 1,400 files' })) }) });
		await host(act([1, 2, 3]));
		await page.evaluate(() => (window.__lines = [...document.querySelectorAll('#act-log li')]));
		await host(act([1, 2, 3, 4]));
		let lines = await page.evaluate(() => {
			const now = [...document.querySelectorAll('#act-log li')];
			const ol = document.getElementById('act-log');
			return { n: now.length, same: window.__lines.every((li, i) => now[i] === li), end: ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 4 };
		});
		tally.drawing++;
		expect(lines.n === 4 && lines.same && lines.end, 'a new running line redrew the others or left the foot: ' + JSON.stringify(lines));
		await host(act([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));
		await page.evaluate(() => (document.getElementById('act-log').scrollTop = 0));
		await host(act([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
		lines = await page.evaluate(() => ({ top: document.getElementById('act-log').scrollTop, n: document.querySelectorAll('#act-log li').length }));
		expect(lines.n === 12 && lines.top === 0, 'a student reading the first line was moved: ' + JSON.stringify(lines));
		await page.evaluate(() => (window.__lines = [...document.querySelectorAll('#act-log li')]));
		await host(act([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]));
		lines = await page.evaluate(() => {
			const now = [...document.querySelectorAll('#act-log li')];
			return { n: now.length, gone: !window.__lines[0].isConnected, same: window.__lines.slice(1).every((li, i) => now[i] === li) };
		});
		expect(lines.n === 12 && lines.gone && lines.same, 'an old line leaving redrew the rest: ' + JSON.stringify(lines));
		expect(/Checked out 1,300 of 1,400 files/.test((await page.textContent('#sync-latest')).replace(/\u00a0/g, ' ')), 'the newest line under the status is not the newest');
	} catch (e) {
		fails.push(threw(e));
	}
	await context.close();
	for (const f of fails) {
		tally.bridgeFailures++;
		problem('drawing', 'stand-in WebView2 host', f);
	}
}

// Thumbnails, as the app serves the page (https://armory.local, here from a request route):
// the rows in view ask for their file's picture and wear it, a file with none keeps its
// glyph, File detail shows its one picture, and a folder of 5,000 files asks only for the
// rows drawn. Off armory.local (the demo, every page above) nothing is asked for.
// 0.5.4: the pictures come from https://armory-pictures.local, never armory.local itself.
// WebView2 serves armory.local from the wwwroot folder and never asks the host about it, so
// here too armory.local only serves files: a picture asked there is a failure (until 0.5.4
// this route answered /thumb/ on armory.local, which hid that no thumbnail could ever show).
{
	const fails = [];
	const asked = [];
	const askedOnPageHost = [];
	// A small gray PNG stands in for File Explorer's picture.
	const PNG = (() => {
		const chunk = (type, data) => {
			const head = Buffer.alloc(8);
			head.writeUInt32BE(data.length, 0);
			head.write(type, 4, 'latin1');
			const crc = Buffer.alloc(4);
			crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])) >>> 0, 0);
			return Buffer.concat([head, data, crc]);
		};
		const ihdr = Buffer.alloc(13);
		ihdr.writeUInt32BE(8, 0);
		ihdr.writeUInt32BE(8, 4);
		ihdr[8] = 8; // 8 bits, RGB
		ihdr[9] = 2;
		const rows = Buffer.alloc(8 * (1 + 8 * 3), 0x90);
		for (let y = 0; y < 8; y++) rows[y * 25] = 0; // no filter on each row
		return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
	})();
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
	await context.route('https://armory-pictures.local/**', async (route) => {
		const u = new URL(route.request().url());
		if (!u.pathname.startsWith('/thumb/')) return route.fulfill({ status: 404, body: '' });
		asked.push(decodeURIComponent(u.pathname));
		// Parts have a picture, except Bearing-Block-0005 (Windows has none for it).
		return /\.SLDPRT$/i.test(u.pathname) && !/-0005\.SLDPRT$/i.test(u.pathname) ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG }) : route.fulfill({ status: 404, body: '' });
	});
	await context.route('https://armory.local/**', async (route) => {
		const u = new URL(route.request().url());
		if (u.pathname.startsWith('/thumb/') || u.pathname.startsWith('/shot/')) askedOnPageHost.push(u.pathname);
		const file = path.join(WWWROOT, decodeURIComponent(u.pathname));
		if (!file.startsWith(WWWROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
		const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream';
		return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(file) });
	});
	const page = await context.newPage();
	page.on('pageerror', (e) => fails.push('page error: ' + e.message));
	try {
		await page.goto('https://armory.local/index.html?state=bigProject&theme=idea&screen=home&folder=CopyDesignTemp&at=browser');
		await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
		await page.waitForFunction(() => document.querySelector('#vl-browser .thumb-slot[data-thumb="on"]'), null, { timeout: 5000 }).catch(() => {});
		const rows = await page.evaluate(() => ({
			on: document.querySelectorAll('#vl-browser .thumb-slot[data-thumb="on"]').length,
			slots: document.querySelectorAll('#vl-browser .thumb-slot').length,
			drawn: document.querySelectorAll('#vl-browser li.row').length
		}));
		expect(rows.on > 0, 'no row wore its thumbnail: ' + JSON.stringify(rows));
		expect(asked.length > 0 && asked.length <= rows.drawn + 10, `a 5,000-file folder asked for ${asked.length} thumbnails with ${rows.drawn} rows drawn`);
		expect(asked.every((a) => a.startsWith('/thumb/Robot 2027/')), 'a thumbnail was asked for outside the project: ' + asked.slice(0, 3).join(', '));
		expect(askedOnPageHost.length === 0, 'a picture was asked for on armory.local, which WebView2 never hands to the host: ' + askedOnPageHost.slice(0, 3).join(', '));
		const glyphs = await page.evaluate(() => [...document.querySelectorAll('#vl-browser .thumb-slot')].filter((s) => !s.querySelector('.thumb')).length);
		expect(glyphs > 0, 'a file with no picture (404) lost its glyph or kept a broken image');
		// Home drawn again (Pause: a new view) keeps every picture it wore, and asks for none again.
		const askedBefore = asked.length;
		await page.evaluate(() => (window.__imgs = [...document.querySelectorAll('#vl-browser .thumb-slot[data-thumb="on"] img.thumb')]));
		await page.click('[data-key="sync-toggle"]');
		await page.waitForTimeout(400);
		const keptPictures = await page.evaluate(() => ({ n: window.__imgs.length, kept: window.__imgs.filter((i) => i.isConnected && i.parentNode.getAttribute('data-thumb') === 'on').length }));
		expect(keptPictures.n > 0 && keptPictures.kept === keptPictures.n && asked.length === askedBefore, 'drawing Home again lost pictures or asked again: ' + JSON.stringify(keptPictures) + ` asked ${asked.length - askedBefore} more`);
		asked.length = 0;
		await page.goto('https://armory.local/index.html?state=takeBack&theme=idea&screen=detail');
		await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
		await page.waitForTimeout(300);
		expect((await page.getAttribute('.detail-thumb', 'data-thumb')) === 'on' && asked.length === 1, 'File detail did not show its one picture: ' + asked.join(', '));
	} catch (e) {
		fails.push(threw(e));
	}
	await context.close();
	for (const f of fails) {
		tally.bridgeFailures++;
		problem('thumbs', 'armory.local', f);
	}
	function expect(ok, what) {
		if (!ok) fails.push(what);
	}
}

// Send feedback's picture taken again smaller (MainWindow, when the first is over 2 MB): the
// DevTools protocol's Page.captureScreenshot with exactly the parameters
// WindowShots.CaptureParameters makes (FeedbackDeskTests holds the C# to this same JSON), on the
// engine WebView2 runs. At a device scale of 1, clip.scale 0.5 gives half the window's width and
// height: the window's own viewport, never beyond it.
{
	const fails = [];
	const context = await browser.newContext({ viewport: { width: 1120, height: 760 }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'reduce' });
	const page = await context.newPage();
	try {
		await page.goto(localPageUrl() + '?state=synced');
		await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
		const cdp = await context.newCDPSession(page);
		const parameters = JSON.parse('{"format":"png","captureBeyondViewport":false,"clip":{"x":0,"y":0,"width":1120,"height":760,"scale":0.5}}');
		const shot = await cdp.send('Page.captureScreenshot', parameters);
		const png = Buffer.from(shot.data, 'base64');
		const size = png.length > 24 && png.toString('latin1', 12, 16) === 'IHDR' ? [png.readUInt32BE(16), png.readUInt32BE(20)] : null;
		if (!size || size[0] !== 560 || size[1] !== 380) fails.push('clip.scale 0.5 of 1120x760 gave ' + JSON.stringify(size));
	} catch (e) {
		fails.push(threw(e));
	}
	await context.close();
	for (const f of fails) {
		tally.bridgeFailures++;
		problem('capture', 'Page.captureScreenshot', f);
	}
}

// In a plain browser the demo picks the theme from ?theme=, else prefers-color-scheme.
for (const [scheme, query, want] of [
	['light', '', 'spaceWhite'],
	['dark', '', 'idea'],
	['dark', 'theme=spaceWhite', 'spaceWhite'],
	['dark', 'theme=space-white', 'spaceWhite'],
	['light', 'theme=idea', 'idea']
]) {
	const context = await browser.newContext({ viewport: { width: 420, height: 720 }, colorScheme: scheme });
	const page = await context.newPage();
	await page.goto(localPageUrl() + '?state=synced' + (query ? '&' + query : ''));
	await page.waitForSelector('html[data-ready="true"]', { timeout: 15000 });
	const got = await page.getAttribute('html', 'data-theme');
	if (got !== want) {
		tally.bridgeFailures++;
		problem('theme', `${scheme} ${query || '(no ?theme)'}`, `wears ${got}, not ${want}`);
	}
	await context.close();
}

// Release the hundreds of legacy contexts before the separate first-run matrix.
await browser.close();
browser = await chromium.launch();

// The lesson uses the real renderers and a stand-in WebView2 host. Every action below is
// reached with Tab and Enter. No practice action may become a host message.
const tutorialShots = path.join(ROOT, 'evidence', 'tutorial');
fs.mkdirSync(tutorialShots, { recursive: true });
for (const theme of THEMES) for (const size of [...SIZES, { w: 320, h: 480 }]) {
	const name = `tutorial ${theme} ${size.w}x${size.h}`;
	const fails = [];
	const expect = (ok, message) => { if (!ok) fails.push(message); };
	const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, reducedMotion: 'reduce', colorScheme: theme === 'idea' ? 'dark' : 'light' });
	await context.addInitScript(() => {
		const events = new EventTarget(); window.__sent = [];
		window.chrome = { webview: { addEventListener: (...args) => events.addEventListener(...args), postMessage: m => window.__sent.push(m), postMessageWithAdditionalObjects: m => window.__sent.push(m) } };
		window.__host = m => events.dispatchEvent(new MessageEvent('message', { data: m }));
	});
	const page = await context.newPage();
	page.on('pageerror', e => fails.push(e.message));
	try {
		await page.goto(localPageUrl());
		await page.waitForFunction(() => window.__sent.length);
		const real = JSON.parse(JSON.stringify(demoStates().states.synced.view)); real.effectiveTheme = theme;
		await page.evaluate(v => window.__host({ type: 'view', view: v }), real);
		await page.waitForSelector('#tutorial:not([hidden])');
		const steps = await page.evaluate(() => window.ArmoryTutorial.steps.map(s => ({ id: s.id, target: s.target, action: s.action, click: s.click, exercise: s.exercise })));
		// The first run is a worked example (ledger 0504): it is held to the job, every topic
		// of a first edit in order, and to being short, never to a count of cards.
		const topics = await page.evaluate(() => window.ArmoryTutorial.steps.map(s => s.topic));
		const job = ['find', 'checkOut', 'launch', 'save', 'checkIn', 'other', 'realWork'];
		expect(job.every((t, i) => topics.indexOf(t) >= 0 && (i === 0 || topics.indexOf(t) > topics.indexOf(job[i - 1]))), 'the lesson lost or reordered a step of the job: ' + topics.join(','));
		expect(steps.length <= 10, 'the lesson grew past ten cards: ' + steps.length);
		async function tabTo(selector) {
			for (let i = 0; i < 35; i++) {
				await page.keyboard.press('Tab');
				if (await page.evaluate(s => document.activeElement.matches(s), selector)) return;
			}
			throw new Error('Tab never reached ' + selector);
		}
		for (let i = 0; i < steps.length; i++) {
			const step = steps[i];
			tally.tutorialSteps = (tally.tutorialSteps || 0) + 1;
			await page.waitForFunction(id => document.querySelector('#tutorial').dataset.step === id, step.id);
			await settle(page);
			expect(await page.locator(step.target).first().isVisible(), step.id + ': its declared target is missing or hidden');
			expect(await page.evaluate(() => document.activeElement.id === 'tutorial-title'), step.id + ': the heading did not take focus');
			const geometry = await page.evaluate(() => {
				const target = document.querySelector('[data-tutorial-target]'), card = document.querySelector('.tutorial-card'), spot = document.querySelector('.tutorial-spot');
				const rect = e => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, right:r.right, bottom:r.bottom, w:r.width, h:r.height }; };
				return { target: target && rect(target), card: rect(card), spot: rect(spot), overflow: document.documentElement.scrollWidth > innerWidth, motion: getComputedStyle(spot).animationName };
			});
			expect(geometry.target && geometry.target.w > 0 && geometry.target.h > 0, step.id + ': missing real target');
			for (const [kind, r] of Object.entries({ card: geometry.card, spot: geometry.spot }))
				expect(r.x >= 0 && r.y >= 0 && r.right <= size.w + 1 && r.bottom <= size.h + 1, step.id + ': ' + kind + ' leaves the window ' + JSON.stringify(r));
			expect(geometry.spot.h >= 8, step.id + ': spotlight is hidden');
			expect(!geometry.overflow && geometry.motion === 'none', step.id + ': overflow or reduced-motion failure');
			const audit = await page.evaluate(inspect, JARGON);
			for (const key of ['small', 'overflow', 'jargon', 'untipped']) for (const item of audit[key]) expect(false, step.id + ': ' + key + ': ' + item);
			// The next action is always lit, and only one thing is.
			const litNow = await page.evaluate(() => [...document.querySelectorAll('[data-lit]')].filter(e => e.getClientRects().length).map(e => e.dataset.tour || e.dataset.action || e.dataset.key || e.tagName));
			expect(litNow.length === 1, step.id + ': ' + litNow.length + ' lit controls, not one: ' + litNow.join(','));
			if (step.click && !step.exercise) expect(await page.evaluate(sel => !!document.querySelector('[data-lit]')?.matches(sel), step.click), step.id + ': the lit control is not the one the step needs');
			if (step.exercise) expect(litNow[0] === 'exercise', step.id + ': the exercise key is not lit');
			const contrast = await page.evaluate(() => {
				const rgb = s => s.match(/[\d.]+/g).slice(0,3).map(Number);
				const luminance = a => a.map(v => v / 255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4).reduce((n,v,i) => n+v*[.2126,.7152,.0722][i],0);
				const ratio = (a,b) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
				return [...document.querySelectorAll('.tutorial-card p, .tutorial-card h2, .tutorial-card button:not(:disabled):not([hidden])')].map(e => {
					let p = e, bg;
					while (p) { const s = getComputedStyle(p).backgroundColor; if (s.startsWith('rgb(')) { bg=rgb(s); break; } p=p.parentElement; }
					return { text:e.textContent, ratio:ratio(rgb(getComputedStyle(e).color),bg) };
				});
			});
			for (const c of contrast) expect(c.ratio >= 4.5, step.id + ': text contrast below 4.5: ' + JSON.stringify(c));
			// A complete Tab loop visits only the target's permitted controls and the card, in order.
			const focusOrder = [];
			for (let n = 0; n < 16; n++) {
				await page.keyboard.press('Tab');
				const f = await page.evaluate(() => {
					const e = document.activeElement;
					return { key: e.dataset.tour || e.dataset.key || e.id, safe: !!e.closest('#tutorial, [data-tutorial-target]') };
				});
				if (focusOrder.includes(f.key)) break;
				focusOrder.push(f.key); expect(f.safe, step.id + ': focus escaped to ' + f.key);
				const ring = await page.evaluate(focusInfo);
				expect(ring && ring.w >= 44 && ring.h >= 44 && ring.outlineWidth >= 2 && ring.ringRatio >= 3, step.id + ': focus ring/size ' + JSON.stringify(ring));
			}
			expect(focusOrder.includes('skip') && focusOrder.at(-1) === 'skip', step.id + ': Skip is not the last Tab stop');
			expect(focusOrder.includes('tutorial-copy'), step.id + ': instructions cannot be reached for keyboard scrolling');
			if (i > 0) expect(focusOrder.indexOf('tutorial-copy') < focusOrder.indexOf('back'), step.id + ': instructions do not precede the navigation controls');
			await tabTo('#tutorial-copy');
			const copyScrolls = await page.locator('#tutorial-copy').evaluate(e => e.scrollHeight > e.clientHeight);
			if (copyScrolls) { await page.keyboard.press('PageDown'); expect(await page.locator('#tutorial-copy').evaluate(e => e.scrollTop > 0), step.id + ': keyboard cannot scroll the lesson words'); await page.keyboard.press('Home'); }
			if (step.action) {
				expect(await page.isDisabled('[data-tour="next"]'), step.id + ': Next did not wait for the exercise');
				if (step.id === 'search' || step.id === 'words') {
					await tabTo(step.id === 'search' ? '#file-search' : '#ask-report');
					await page.keyboard.type(step.id === 'search' ? 'Practice' : 'The practice picture did not appear.');
				} else {
					await tabTo(step.exercise ? '[data-tour="exercise"]' : step.click);
					await page.keyboard.press('Enter');
				}
				await page.waitForFunction(() => !document.querySelector('[data-tour="next"]').disabled);
				await settle(page);
			}
			if (step.id === 'checkout') expect(await page.locator('[data-key="d-checkin"]').count() === 1, 'practice check out did not change the real state controls');
			if (step.id === 'save') expect(/changes that aren't checked in/.test(await page.textContent('.detail-side .display')), 'practice change did not appear in file detail');
			if (step.id === 'changed') expect((await page.textContent('[data-tutorial-target]')).trim() === 'Changed', 'Changed did not target the real badge');
			if (step.id === 'checkin') expect(await page.locator('[data-key="d-checkout"]').count() === 1, 'practice check in did not release the file');
			if (step.id === 'other') expect(await page.locator('[data-key="d-checkout"]').count() === 0 && /Ana/.test(await page.textContent('.detail-side .display')), 'another student has no meaningful state');
			if (step.id === 'open') {
				const refreshed = JSON.parse(JSON.stringify(real)); refreshed.sync.detail = 'Fresh host update during practice.';
				await page.evaluate(v => window.__host({ type: 'view', view: v }), refreshed);
				expect(await page.locator('[data-key="d-checkin"]').count() === 1, 'host update replaced the practice file');
			}
			// A stray click, drop, or report shortcut must never send a host action.
			await page.evaluate(() => {
				const e = document.querySelector('[data-action="openVault"], [data-action="checkOut"], [data-action="askOk"]'); if (e) e.click();
				document.dispatchEvent(new Event('drop', { bubbles:true, cancelable:true }));
			});
			await page.keyboard.press('Control+Enter');
			expect(await page.evaluate(() => window.__sent.every(m => m.type === 'ready')), step.id + ': practice sent a host command');
			await page.screenshot({ path: path.join(tutorialShots, `${String(i+1).padStart(2,'0')}-${step.id}-${theme}-${size.w}x${size.h}.png`) });
			if (i > 0) {
				await tabTo('[data-tour="back"]'); await page.keyboard.press('Enter'); await settle(page);
				expect(await page.getAttribute('#tutorial','data-step') === steps[i-1].id, step.id + ': Back skipped a step');
				await tabTo('[data-tour="next"]'); await page.keyboard.press('Enter'); await settle(page);
			}
			await tabTo('[data-tour="next"]'); await page.keyboard.press('Enter');
		}
		await page.waitForSelector('#tutorial[hidden]', { state:'attached' });
		expect(await page.evaluate(() => Object.values(localStorage).includes('finished')), 'Finish was not remembered');
		expect(await page.locator('#tab-tutorial-project').count() === 0 && await page.locator('[data-action=project]').count() === real.projects.length, 'practice data stayed after Finish');
		expect((await page.textContent('#main')).includes('Fresh host update during practice.'), 'leaving practice discarded the newest host view');
		await page.reload(); await page.waitForFunction(() => window.__sent.length);
		await page.evaluate(v => window.__host({type:'view',view:v}), real); await settle(page);
		expect(await page.getAttribute('#tutorial','hidden') !== null, 'a returning student saw first run again');
		await page.click('[data-key="hdr-settings"]'); await page.click('[data-key="set-tutorial"]');
		await page.waitForSelector('#tutorial:not([hidden])');
		expect(await page.getAttribute('#tutorial','data-step') === 'welcome', 'Show me again did not restart');
		await page.keyboard.press('Escape');
		expect(await page.getAttribute('#tutorial','hidden') !== null, 'Escape did not skip the lesson');
		const next = JSON.parse(JSON.stringify(real)); next.account.email = 'new-student@students.test';
		await page.evaluate(v => window.__host({type:'view',view:v}), next); await settle(page);
		expect(await page.getAttribute('#tutorial','hidden') === null, 'a new student inherited the previous student\'s completion');
		const signedOut = JSON.parse(JSON.stringify(demoStates().states.signedOut.view));
		await page.evaluate(v => window.__host({type:'view',view:v}), signedOut); await settle(page);
		expect(await page.getAttribute('#tutorial','hidden') !== null && await page.getAttribute('body','data-screen') === 'connect', 'sign out left practice or another student visible');
	} catch (e) { fails.push(threw(e)); }
	try { await context.close(); } catch (e) { fails.push('closing context: ' + threw(e)); }
	for (const f of fails) { tally.flowFailures++; problem('tutorial', name, f); }
	tally.flows++;
}

// A first run also works before a class has folders, and an identity boundary immediately
// removes the sandbox. Storage failure must leave the real window usable.
for (const storageFails of [false, true]) {
	const context = await browser.newContext({ viewport: {width:420,height:720}, reducedMotion:'reduce' });
	await context.addInitScript(fail => {
		if (fail) { Storage.prototype.getItem = () => { throw new Error('Storage unavailable'); }; Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); }; }
		const events = new EventTarget(); window.__sent = [];
		window.chrome = { webview: { addEventListener: (...a) => events.addEventListener(...a), postMessage: m => window.__sent.push(m) } };
		window.__host = m => events.dispatchEvent(new MessageEvent('message',{data:m}));
	}, storageFails);
	const page = await context.newPage();
	const fails = []; page.on('pageerror', e => fails.push(e.message));
	try {
		await page.goto(localPageUrl());
		await page.waitForFunction(() => window.__sent.length);
		const real = JSON.parse(JSON.stringify(demoStates().states.synced.view)); real.projects = []; real.myFiles = [];
		await page.evaluate(v => window.__host({type:'view',view:v}),real);
		await page.waitForSelector('#tutorial:not([hidden])');
		for (const next of ['file']) {
			await page.click('[data-tour="next"]');
			await page.waitForFunction(id => document.querySelector('#tutorial').dataset.step === id,next);
		}
		await page.click('#vl-browser [data-action="openFile"]');
		await page.waitForSelector('[data-key="d-checkout"]');
		await page.evaluate(v => window.__host({type:'view',view:v}), JSON.parse(JSON.stringify(demoStates().states.pickerChoose.view)));
		if (await page.getAttribute('#tutorial','hidden') === null || await page.getAttribute('body','data-screen') !== 'picker') fails.push('the picker left the previous student\'s practice visible');
		real.account.email = 'another-student@students.test';
		await page.evaluate(v => window.__host({type:'view',view:v}), real);
		await page.waitForSelector('#tutorial:not([hidden])');
		await page.click('[data-tour="skip"]');
		if (storageFails && !(await page.textContent('#result-word')).includes('could not remember')) fails.push('storage failure was silent');
		await page.reload(); await page.waitForFunction(() => window.__sent.length);
		await page.evaluate(v => window.__host({type:'view',view:v}), real); await settle(page);
		if (storageFails) {
			await page.waitForSelector('#tutorial:not([hidden])'); await page.click('[data-tour="skip"]');
		} else if (await page.getAttribute('#tutorial','hidden') === null) fails.push('Skip did not survive reopening');
		await page.click('[data-key="hdr-settings"]'); await page.click('[data-key="set-tutorial"]');
		await page.waitForSelector('#tutorial:not([hidden])');
		await page.keyboard.press('Escape');
		if (await page.getAttribute('body','data-screen') !== 'home') fails.push('replay did not return to real Home');
	} catch(e) { fails.push(threw(e)); }
	await context.close();
	for (const f of fails) { tally.flowFailures++; problem('tutorial', 'lifecycle storageFails='+storageFails, f); }
	tally.flows++;
}

// FIRST STEPS (ledger 0504): Home's list ticks itself off from real actions only, lights
// exactly one control for the next step (and it is the right one), keeps each student's
// list apart, survives storage failing, and Hide and Show me again do what they say.
for (const storageFails of [false, true]) for (const size of [SIZES[0], { w: 320, h: 480 }]) {
	const name = `first steps storageFails=${storageFails} ${size.w}x${size.h}`;
	const fails = [];
	const expect = (ok, message) => { if (!ok) fails.push(message); };
	const context = await browser.newContext({ viewport: { width: size.w, height: size.h }, reducedMotion: 'reduce' });
	await context.addInitScript(fail => {
		if (fail) { Storage.prototype.getItem = () => { throw new Error('Storage unavailable'); }; Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); }; }
		else localStorage.setItem('armory.tutorial.v1:' + encodeURIComponent('jordan.reyes@boscotech.edu'), 'finished');
		const events = new EventTarget(); window.__sent = [];
		window.chrome = { webview: { addEventListener: (...a) => events.addEventListener(...a), postMessage: m => window.__sent.push(m) } };
		window.__host = m => events.dispatchEvent(new MessageEvent('message', { data: m }));
	}, storageFails);
	const page = await context.newPage();
	page.on('pageerror', e => fails.push(e.message));
	const lit = () => page.evaluate(() => [...document.querySelectorAll('[data-lit]')].filter(e => e.getClientRects().length).map(e => ({ action: e.dataset.action || e.dataset.fs || e.dataset.tour, path: e.dataset.path || null, mine: !!e.closest('[data-part="mine"]') })));
	const stateOf = id => page.getAttribute(`#first-steps [data-step="${id}"]`, 'data-state');
	// When the step's control is out of sight, Show me is the one lit thing; it brings the
	// control into view and the light moves to it.
	const reach = async () => {
		let l = await lit();
		if (l.length === 1 && l[0].action === 'show') { await page.click('[data-lit]'); await settle(page); l = await lit(); }
		return l;
	};
	try {
		await page.goto(localPageUrl());
		await page.waitForFunction(() => window.__sent.length);
		const real = JSON.parse(JSON.stringify(demoStates().states.synced.view));
		const rows = [];
		for (const p of real.projects) for (const f of p.folders) for (const r of f.files) { if (r.checkout.state === 'mine') { r.checkout = { state: 'available', label: 'Available', name: null, email: null, device: null, since: null }; r.status = 'synced'; r.changed = false; } rows.push(r); }
		real.myFiles = [];
		const send = v => page.evaluate(x => window.__host({ type: 'view', view: x }), v);
		await send(real); await settle(page);
		if (storageFails) {
			// The lesson cannot be remembered, so it starts: skip it, and the list is there.
			await page.waitForSelector('#tutorial:not([hidden])'); await page.keyboard.press('Escape'); await settle(page);
			expect(await stateOf('practice') === 'next', 'with no storage the practice is not the next step');
			let l = await lit();
			expect(l.length === 1 && l[0].action === 'lesson', 'with the practice next, Start is not the one lit control: ' + JSON.stringify(l));
			// Mark it done for this session the honest way: finish the lesson.
			await page.click('[data-fs="lesson"]'); await page.waitForSelector('#tutorial:not([hidden])');
			for (let i = 0; i < 20 && await page.locator('#tutorial:not([hidden])').count(); i++) {
				const next = page.locator('[data-tour="next"]');
				// The lesson's own pointer and keyboard paths are held above; here it is only the way
				// to a finished lesson, so the lit control is pressed without Playwright's scrolling.
				if (await next.isDisabled()) { const e = page.locator('[data-tour="exercise"]:visible'); if (await e.count()) await e.click(); else await page.locator('[data-lit]').dispatchEvent('click'); await page.waitForFunction(() => !document.querySelector('[data-tour="next"]').disabled); }
				await next.click(); await settle(page);
			}
			await send(real); await settle(page);
		}
		expect(await page.locator('#first-steps').count() === 1, 'Home has no First steps list');
		expect(await stateOf('practice') === 'done', 'a finished lesson did not tick Try the practice');
		expect(await stateOf('checkOut') === 'next', 'Check out is not the next step');
		let l = await reach();
		expect(l.length === 1 && l[0].action === 'checkOut' && !l[0].mine, 'the lit control is not one Check out in the team files: ' + JSON.stringify(l));
		// A press on the list never ticks anything; the host's answer does.
		const target = l[0] && l[0].path;
		await page.click('[data-lit]'); await settle(page);
		expect(await stateOf('checkOut') === 'next', 'a press ticked Check out before the host said so');
		expect((await page.evaluate(() => window.__sent.map(m => m.type))).includes('checkOut'), 'the lit Check out did not ask the host');
		const row = rows.find(r => r.path === target);
		row.checkout = { state: 'mine', label: 'Checked out by you', name: 'Jordan Reyes', email: real.account.email, device: real.account.deviceName, since: real.sync.lastChecked || new Date().toISOString() };
		real.myFiles = [{ fileId: row.fileId, path: row.path, name: row.name, project: real.projects[0].name, status: 'synced', note: null, checkout: row.checkout }];
		await send(real); await settle(page);
		expect(await stateOf('checkOut') === 'done' && await stateOf('open') === 'next', 'checking out did not tick, or Open is not next');
		l = await reach();
		expect(l.length === 1 && l[0].action === 'launch' && l[0].mine && l[0].path === target, 'Open on my file is not the one lit control: ' + JSON.stringify(l));
		await page.click('[data-lit]'); await settle(page);
		expect(await stateOf('open') === 'done' && await stateOf('save') === 'next', 'opening my file did not tick Open');
		// Nothing in Armory saves; the line itself says to save in SolidWorks.
		real.myFiles[0].status = 'changed'; row.status = 'changed'; row.changed = true;
		await send(real); await settle(page);
		expect(await stateOf('save') === 'done' && await stateOf('checkIn') === 'next', 'a changed file did not tick Change it and save');
		l = await reach();
		expect(l.length === 1 && l[0].action === 'checkIn' && l[0].mine, 'Check in on my file is not the one lit control: ' + JSON.stringify(l));
		await page.click('[data-lit]'); await settle(page);
		expect(await stateOf('checkIn') === 'next', 'a press ticked Check in before the host said so');
		row.checkout = { state: 'available', label: 'Available', name: null, email: null, device: null, since: null }; row.status = 'synced'; row.changed = false; real.myFiles = [];
		await send(real); await settle(page);
		expect(await stateOf('checkIn') === 'done' && await stateOf('others') === 'next', 'the check in did not tick');
		l = await reach();
		expect(l.length === 1 && l[0].action === 'searchOthers', 'Checked out by others is not the one lit control: ' + JSON.stringify(l));
		await page.click('[data-lit]'); await settle(page);
		expect(/You did every step/.test(await page.textContent('#first-steps')), 'the list did not say every step is done');
		expect((await lit()).length === 0, 'something is still lit after the last step');
		// Another student on this computer gets a list of their own.
		const other = JSON.parse(JSON.stringify(real)); other.account.email = 'sam.lee@boscotech.edu';
		await send(other); await settle(page);
		expect(await page.locator('#first-steps').count() === 0 || await stateOf('checkOut') !== 'done', 'a second student inherited the first student\'s ticks');
		if (await page.locator('#tutorial:not([hidden])').count()) { await page.keyboard.press('Escape'); await settle(page); }
		await send(real); await settle(page);
		if (await page.locator('#tutorial:not([hidden])').count()) { await page.keyboard.press('Escape'); await settle(page); }
		await page.click('[data-fs="hide"]'); await settle(page);
		expect(await page.locator('#first-steps').count() === 0, 'Hide did not put the list away');
		if (!storageFails) {
			await page.reload(); await page.waitForFunction(() => window.__sent.length); await send(real); await settle(page);
			expect(await page.locator('#first-steps').count() === 0, 'Hide did not survive reopening');
		}
		await page.click('[data-key="hdr-settings"]');
		expect(await page.locator('#settings .word-row').count() === 6, 'Settings does not list the six words');
		await page.click('[data-key="set-tutorial"]'); await page.waitForSelector('#tutorial:not([hidden])');
		await page.keyboard.press('Escape'); await settle(page);
		expect(await page.locator('#first-steps').count() === 1, 'Show me again did not bring the list back');
	} catch (e) { fails.push(threw(e)); }
	await context.close();
	for (const f of fails) { tally.flowFailures++; problem('firstSteps', name, f); }
	tally.flows++;
}

for (const size of [...SIZES, {w:320,h:480}]) await flow('window back and forward', size, 'synced', async (page, expect) => {
	await page.click('[data-action="folder"][data-folder="Drivetrain"]');
	await page.fill('#file-search', 'Gearbox'); await page.waitForTimeout(220);
	await page.click('#vl-browser [data-action="openFile"]'); await settle(page);
	const file = await page.textContent('#detail-title');
	await page.keyboard.press('Alt+ArrowLeft'); await settle(page);
	expect(await page.inputValue('#file-search') === 'Gearbox', 'Back lost the folder search');
	await page.keyboard.press('Alt+ArrowRight'); await settle(page);
	expect(await page.textContent('#detail-title') === file, 'Forward lost the file detail');
	async function side(button) {
		await page.evaluate(b => { for (const type of ['mousedown','mouseup','auxclick']) document.dispatchEvent(new MouseEvent(type,{button:b,bubbles:true,cancelable:true})); }, button);
		await settle(page);
	}
	await side(3); expect(await page.getAttribute('body','data-screen') === 'home', 'button 4 did not go back');
	await side(4); expect(await page.getAttribute('body','data-screen') === 'detail', 'button 5 did not go forward');
	await page.click('[data-key="hdr-settings"]');
	await side(3); await page.keyboard.press('Alt+ArrowRight');
	expect(await page.evaluate(() => document.querySelector('#settings').open), 'navigation dismissed a Settings sheet');
	await page.click('[data-key="set-report"]'); await page.fill('#ask-report','Keep these words.');
	await page.keyboard.press('Alt+ArrowLeft'); await side(4);
	expect(await page.inputValue('#ask-report') === 'Keep these words.', 'navigation lost report words');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Alt+ArrowLeft'); await settle(page);
	expect(await page.getAttribute('body','data-screen') === 'detail', 'leaving detail for Settings lost the detail history entry');
	await page.keyboard.press('Alt+ArrowLeft'); await settle(page);
	await page.click('[data-action="project"]:last-child');
	await side(4);
	expect(await page.getAttribute('body','data-screen') === 'home', 'Forward survived a new navigation branch');
	await side(3); await side(3); await side(3); await side(3);
	expect((page.url().startsWith('file:') || localRequest(page.url())), 'an edge escaped the Armory page');
});

// Both themes, each reason, a small window, keyboard activation, and shareable evidence.
const saveBlockedShots = path.join(ROOT, 'evidence', 'save-blocked');
fs.mkdirSync(saveBlockedShots, { recursive: true });
for (const theme of THEMES) for (const size of [...SIZES, { w: 320, h: 480 }]) for (const state of ['saveBlockedCheckOut', 'saveBlockedOther', 'saveBlockedNonmember']) {
	const { context, page } = await openPage(browser, { screen: 'home', state, size }, theme);
	const fails = []; page.on('pageerror', e => fails.push(e.message));
	try {
		const card = page.locator('[data-kind="saveBlocked"]');
		if (await card.count() !== 1) fails.push('expected one save card');
		if (await card.locator('button').count() !== 1) fails.push('expected one primary action');
		const key = '[data-key="nt-act-' + state + '"]';
		await page.evaluate(() => document.activeElement.blur());
		let reached = false;
		for (let i = 0; i < 40; i++) {
			await page.keyboard.press('Tab');
			if (await page.locator(key).evaluate(e => e === document.activeElement)) { reached = true; break; }
		}
		if (!reached) fails.push('keyboard could not reach the save action');
		const ring = await page.evaluate(focusInfo);
		if (!ring || ring.w < 44 || ring.h < 44 || ring.outlineWidth < 2 || ring.ringRatio < 3) fails.push('save action focus/size ' + JSON.stringify(ring));
		await page.screenshot({ path: path.join(saveBlockedShots, state + '-' + theme + '-' + size.w + 'x' + size.h + '.png') });
		await page.keyboard.press('Enter'); await settle(page);
		if (!(await page.textContent('#result-word')).includes('SolidWorks')) fails.push('keyboard action had no answer');
	} catch(e) { fails.push(threw(e)); }
	await context.close();
	for (const f of fails) { tally.flowFailures++; problem('saveBlocked', state + ' ' + theme + ' ' + size.w, f); }
	tally.flows++;
}

await browser.close();

const fmt = (n) => (Number.isFinite(n) ? n.toFixed(2) : 'n/a');
for (const p of problems.slice(0, 80)) console.log(p);
if (problems.length > 80) console.log(`... and ${problems.length - 80} more`);
console.log(
	`CHECK-UI tutorialSteps=${tally.tutorialSteps || 0} pages=${tally.pages} controls=${tally.controls} under44=${tally.under44} network=${tally.network} ` +
		`grids=${tally.grids} rowGrids=${tally.rowGrids} plantedGridLayersFound=${tally.gridControl ?? 0}/3 rowDecoration=${tally.rowDecoration} ` +
		`chipsLikeButtons=${tally.chipsLikeButtons} overflow=${tally.overflow} hairlines=${tally.hairlines} hairlineMin=${fmt(tally.hairlineMin)} ` +
		`hairlineUnder3=${tally.hairlineUnder3} tabStops=${tally.tabStops} focusMissed=${tally.focusMissed} ringMin=${fmt(tally.ringMin)} ` +
		`ringFailures=${tally.ringFailures} jargon=${tally.jargon} offline=${tally.offline} plantedOfflineFound=${tally.offlinePlanted}/5 flows=${tally.flows} flowFailures=${tally.flowFailures} logo=${tally.logo} logoFailures=${tally.logoFailures} plantedLogoFound=${tally.logoPlanted}/1 bridgeTypes=${tally.bridgeTypes}/${Object.keys(CONTRACT).length} bridgeFailures=${tally.bridgeFailures} tips=${tally.tips} tipsMissing=${tally.tipsMissing} drawing=${tally.drawing} drawMs=${tally.drawMs ?? 'n/a'} plantedDefectsCaught=${tally.controlsCaught}/${tally.controlsPlanted} shapes=${tally.shapes} shapeFailures=${tally.shapeFailures} plantedShapesFound=${Math.min(tally.shapesPlanted, 2)}/2 emDash=${tally.emDash} files=${scanned.length}`
);
console.log(problems.length ? `CHECK-UI FAIL problems=${problems.length}` : 'CHECK-UI PASS');
process.exit(problems.length ? 1 : 0);
