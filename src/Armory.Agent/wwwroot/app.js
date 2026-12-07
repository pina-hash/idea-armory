/*
 * app.js: the Armory Agent window.
 *
 * Renders everything from the AgentView the host sends (docs/agent/BRIDGE.md) and talks
 * back only through window.ArmoryBridge. Three screens: Connect, Home (the status, what
 * is moving right now, notices, My files and the team's files to browse) and File
 * detail, plus the Settings sheet and one small dialog for folder questions. On a computer
 * several students share, a fourth screen, the picker, asks who is using Armory. The words
 * are for students who have never used a shared CAD folder: plain sentences, no jargon.
 *
 * Long lists (a folder of 5,000 files) are drawn a screenful at a time: rows have one
 * fixed height, only the rows near the view (and the focused one) are in the page, and
 * spacers whose heights are set through CSSOM stand in for the rest. A host 'activity'
 * message (four times a second while files move) patches only the activity panel and
 * the status line, so focus, typing and scroll never jump.
 */
(function () {
	'use strict';

	var hostBridge = window.ArmoryBridge;
	// Practice and lesson-only actions never cross the existing host bridge.
	var bridge = Object.assign({}, hostBridge, {
		send: function (type, fields) {
			if (tutorial && tutorial.active()) return tutorial.practice() ? practiceSend(type, fields) : null;
			if (window.ArmoryFirstSteps) window.ArmoryFirstSteps.sent(type, fields);
			return hostBridge.send(type, fields);
		},
		sendWithFiles: function (type, fields, files) {
			if (tutorial && tutorial.active()) return null;
			return hostBridge.sendWithFiles(type, fields, files);
		}
	});
	var fileSearch = window.ArmoryFileSearch;
	var main = document.getElementById('main');
	var headerKeys = document.getElementById('header-keys');
	var scroller = document.getElementById('scroller');
	var sheet = document.getElementById('settings');
	var ask = document.getElementById('ask');
	var windowCue = document.getElementById('window-cue');
	var resultBox = document.getElementById('result');
	var resultWord = document.getElementById('result-word');

	/** Rows drawn beyond each edge of the view in a long list. */
	var OVERSCAN = 30;

	/** Page state the host does not own. */
	var ui = {
		/** @type {import('./bridge.js').AgentView | null} */ view: null,
		themeWanted: null, // a theme just picked, worn until a view carries it
		index: null, // lookups built once per view
		screen: 'home', // 'home' | 'detail' (Connect is chosen by the view)
		/** @type {any} */ detail: null,
		projectId: null,
		folders: {}, // project id -> the folder open in the browser ("" for its top)
		fileOrder: 'name',
		fileLayout: 'list',
		compactFolders: false,
		projectFind: '',
		showArchived: false,
		fileSearch: { text: '', applied: '', checkout: 0, changed: false, type: 0, timer: 0 },
		selected: {}, // vault-relative path -> true, files picked in the open folder
		anchor: null, // the last file picked, for a Shift range
		expanded: {}, // notice key -> its list is open
		noticeFull: {}, // notice key -> every file of that card, grouped by reason (readNoticeItems)
		promptGone: null, // the prompt the student answered with Not now
		returnKey: null, // the control that opened detail, so Back can put focus there again
		homeScroll: 0,
		homeRecess: 0, // the recessed column's own scroll, in a wide window
		vrange: {}, // list id -> the rows it drew last, so a redraw starts there
		active: {}, // list id -> the row Tab enters the list on
		pin: [], // control keys whose rows must stay drawn through a redraw
		ask: null, // the open question in the small dialog
		routeDialog: null, // a demo dialog to open once its file's detail has arrived
		follow: null, // a folder renamed from here: the browser follows it to its new name
		drag: false,
		resultTimer: 0,
		pending: {}, // requestId -> an action the host has not answered yet (see Working)
		myFeedback: null, // the host's last answer about Your feedback (see Send feedback)
		mineAsked: 0, // when Your feedback was last asked for
		shooting: null, // while the host takes a picture of the window: what was masked, what waits
		routeShot: null, // a demo route's picture to take (1) or to take and send (offer)
		waits: {}, // answers a demo route waits for before the page is ready
		readyWanted: false,
		routed: false,
		ready: false,
		waitingForDetail: false,
		// The view the page has, as JSON without its settings and theme (rest) and with only them
		// (set): a view that is the same is skipped, one that differs only there redraws Settings
		// and the theme and nothing else (N7).
		viewRest: null,
		viewSet: null,
		themePaint: false, // a theme was just picked: it paints before anything heavy is drawn
		heldView: null, // the newest view that arrived meanwhile
		freshDraw: false, // the next draw starts the page anew (another file's detail)
		moment: null, // 0.5.7: 'checkout' or 'twoChanges' while its first-time card shows (moments.js)
		lastAction: null // the last answer to an action on many files, kept until OK (N9)
	};

	/** What each region holds now, as the markup it was drawn from: one that would come out the
	 *  same is left alone (X-full-render). */
	var drawn = { header: null, main: null, sheet: null };

	/** Pictures that arrived (by address): a row drawn again wears its picture at once. Pictures
	 *  that Windows had none for, and when: not asked for again for a minute. */
	var thumbsLoaded = {};
	var thumbsMissing = {};
	// 3D previews asked for, by address: a Promise of the shape, or of null when there is none.
	var meshes = {};
	// The addresses whose shape arrived: a page drawn again keeps the 3D mark at once.
	var meshesHere = {};
	// The 3D view open in the bigger picture, if any.
	var picture3d = null;

	/* ------------------------------------------------------------- Words */

	/*
	 * ONE SEVERITY SCALE, everywhere a state is shown (the status display, notices, the
	 * chips, File detail): ok is green, look is amber, bad (blocked) is red, off is gray.
	 * The word always carries the meaning; the color only adds to it.
	 */
	var LAMP = { ok: 'green', look: 'amber', bad: 'red', off: '' };

	/** A notice's tone on the page's scale: news that is not a problem reads green. */
	var NOTICE_TONE = { info: 'ok', look: 'look', bad: 'bad' };

	/** Status chips. A file that is just up to date has none; its line says enough. A file
	 *  waiting to upload has none either: how many wait is said once, in Right now (a
	 *  changed one still says Changed). */
	var STATUS = {
		synced: null,
		changed: { chip: 'Changed', tone: 'look' },
		uploading: { chip: 'Uploading', tone: 'ok' },
		downloading: { chip: 'Downloading', tone: 'ok' },
		waiting: null,
		newerWaiting: { chip: 'Newer version waiting', tone: 'look' },
		keptCopy: { chip: 'Your copy kept', tone: 'look' },
		notInArmory: { chip: 'Not in Armory', tone: 'off' },
		notOnThisComputer: { chip: 'Not here yet', tone: 'off' },
		noVersion: { chip: 'No first version', tone: 'off' },
		// 0.3.3: checked out here and asked to be checked in, but open in SolidWorks now.
		checkingInWhenClosed: { chip: 'Checks in when closed', tone: 'look' }
	};

	/** A notice card's glyph, by kind. */
	var NOTICE_GLYPH = {
		import: 'import',
		nameShared: 'names',
		newerWaiting: 'newer',
		keptCopy: 'copy',
		takenBack: 'takeback',
		folderPutBack: 'folder-back',
		projectPutBack: 'folder-back',
		projectRenaming: 'rename',
		projectDeleted: 'trash',
		cantSend: 'cant',
		cantRead: 'cant',
		checkInPartial: 'person',
		// 0.3.3: files saved in a newer SolidWorks year, and the SolidWorks link's card.
		newerRelease: 'newer',
		solidWorks: 'part',
		// 0.4.0: a file SolidWorks still has, waiting to upload.
		lockWait: 'clock',
		// 0.4.2: files outside every project, and an Armory folder inside a project folder.
		outsideProject: 'folder-go',
		vaultRoot: 'folder-back'
	};

	var SYNC = {
		synced: { readout: 'All saved', tone: 'ok' },
		syncing: { readout: 'Updating', tone: 'ok' },
		offline: { readout: 'Offline', tone: 'look' },
		paused: { readout: 'Paused', tone: 'off' },
		attention: { readout: 'Needs you', tone: 'look' }
	};

	var DIRECTION = {
		upload: { word: 'Uploading', glyph: 'up' },
		download: { word: 'Downloading', glyph: 'down' },
		move: { word: 'Moving', glyph: 'move' }
	};

	/** What kind of file a name is, by its extension (0.5.0): the same table as Armory.Core's
	 *  FileKinds, which a test holds this one to. Each kind has its own drawing in index.html
	 *  (i-part, i-asm, i-drw, i-file, and i-k-<kind> for the rest; tools/agent-icon/make_file_icons.py),
	 *  and a picture Windows makes of the file still wins over it. */
	var FILE_KINDS = {
		'.sldprt': 'part', '.sldasm': 'asm', '.slddrw': 'drw',
		'.slddrt': 'template', '.drwdot': 'template', '.prtdot': 'template', '.asmdot': 'template',
		'.sldlfp': 'feature', '.sldblk': 'block',
		'.eprt': 'edrawing', '.easm': 'edrawing', '.edrw': 'edrawing',
		'.step': 'cad', '.stp': 'cad', '.iges': 'cad', '.igs': 'cad', '.x_t': 'cad', '.x_b': 'cad', '.sat': 'cad', '.parasolid': 'cad',
		'.stl': 'mesh', '.3mf': 'mesh', '.obj': 'mesh', '.ply': 'mesh', '.amf': 'mesh',
		'.gcode': 'print', '.bgcode': 'print', '.ufp': 'print',
		'.dxf': 'vector', '.dwg': 'vector', '.svg': 'vector', '.ai': 'vector', '.eps': 'vector',
		'.lbrn': 'laser', '.lbrn2': 'laser', '.xcs': 'laser',
		'.pdf': 'pdf',
		'.docx': 'doc', '.doc': 'doc', '.rtf': 'doc', '.odt': 'doc',
		'.xlsx': 'sheet', '.xls': 'sheet', '.csv': 'sheet', '.ods': 'sheet',
		'.pptx': 'slides', '.ppt': 'slides', '.odp': 'slides',
		'.txt': 'text', '.md': 'text', '.log': 'text', '.json': 'text', '.ini': 'text', '.html': 'text', '.htm': 'text',
		'.py': 'code', '.cpp': 'code', '.h': 'code', '.java': 'code', '.ino': 'code', '.cs': 'code', '.js': 'code',
		'.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.bmp': 'image', '.webp': 'image', '.tif': 'image', '.tiff': 'image', '.heic': 'image',
		'.mp4': 'video', '.mov': 'video', '.avi': 'video', '.mkv': 'video', '.wmv': 'video',
		'.zip': 'archive', '.7z': 'archive', '.rar': 'archive'
	};
	var KIND_WORD = {
		part: 'Part', asm: 'Assembly', drw: 'Drawing', template: 'Drawing template', feature: 'Library feature', block: 'Block', edrawing: 'eDrawings',
		cad: 'CAD exchange', mesh: 'Mesh', print: 'Print file', vector: 'Drawing for cutting', laser: 'Laser job', pdf: 'PDF', doc: 'Document',
		sheet: 'Spreadsheet', slides: 'Slides', text: 'Text', code: 'Code', image: 'Picture', video: 'Video', archive: 'Archive', file: 'File'
	};

	/** The ways Team files can be sorted (file-order.js). Folders always stay first. */
	// More projects than this, and Team files offers a box to find one (0.6.2).
	var PROJECTS_BEFORE_FIND = 8;
	var FILE_ORDERS = [['name', 'Name (A to Z)'], ['nameDesc', 'Name (Z to A)'], ['newest', 'Last modified (newest first)'], ['oldest', 'Last modified (oldest first)'], ['type', 'File type']];
	/** Sorting by file type: parts, assemblies, drawings, then every other kind by its name. */
	function typeGroup(r) {
		var kind = kindOf(r.name || r.path);
		return kind === 'part' ? '1' : kind === 'asm' ? '2' : kind === 'drw' ? '3' : '4' + (KIND_WORD[kind] || 'File');
	}

	/** Files whose team version is the one on this computer. */
	var UP_TO_DATE = { synced: true, changed: true, uploading: true, waiting: true, keptCopy: true, checkingInWhenClosed: true };

	/** Characters Windows never allows in a folder name. */
	var BAD_NAME = /[\\/:*?"<>|]/;

	/** A file nobody has checked out. */
	var AVAILABLE = { state: 'available', label: 'Available', name: null, email: null, device: null, since: null };

	/* ----------------------------------------------------------- Helpers */

	function esc(s) {
		return String(s == null ? '' : s)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	function icon(name, cls) {
		return '<svg class="' + (cls || 'icon') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>';
	}

	/** 1,280 with a thousands separator. */
	function num(n) {
		return Number(n || 0).toLocaleString('en-US');
	}

	function plural(n, one, many) {
		return num(n) + ' ' + (n === 1 ? one : many);
	}

	function clamp(v, lo, hi) {
		return Math.max(lo, Math.min(hi, v));
	}

	/** "just now", "5 minutes ago", "2 hours ago", "yesterday", "3 days ago". */
	function ago(iso) {
		if (!iso) return '';
		var s = Math.max(0, (bridge.now() - Date.parse(iso)) / 1000);
		if (s < 45) return 'just now';
		var m = Math.round(s / 60);
		if (m < 60) return plural(m, 'minute', 'minutes') + ' ago';
		var h = Math.round(m / 60);
		if (h < 24) return plural(h, 'hour', 'hours') + ' ago';
		var d = Math.round(h / 24);
		if (d === 1) return 'yesterday';
		if (d < 14) return d + ' days ago';
		var w = Math.round(d / 7);
		if (w < 9) return w + ' weeks ago';
		return plural(Math.round(d / 30), 'month', 'months') + ' ago';
	}

	/** Keeps a number with the word after it ("1 thing", "20 minutes"), so a line never
	 *  ends on a bare number. */
	function glue(s) {
		return String(s == null ? '' : s).replace(/(\d)\s+(?=\S)/g, '$1\u00a0');
	}

	/** A relative time that never breaks across lines ("3\u00a0weeks\u00a0ago"). */
	function agoWhole(iso) {
		return ago(iso).replace(/ /g, '\u00a0');
	}

	/** Meta facts joined by dots. Each dot travels with the fact after it, so a wrapped
	 *  line starts "· 20 minutes ago" instead of ending on a lone dot. */
	function metaLine(parts) {
		return parts.filter(Boolean).join(' ·\u00a0');
	}

	/** "25 minutes", "2 hours", "3 days": how long something has been going on. */
	function lasting(iso) {
		var s = Math.max(0, (bridge.now() - Date.parse(iso)) / 1000);
		var m = Math.max(1, Math.round(s / 60));
		if (m < 60) return plural(m, 'minute', 'minutes');
		var h = Math.round(m / 60);
		if (h < 24) return plural(h, 'hour', 'hours');
		return plural(Math.round(h / 24), 'day', 'days');
	}

	/** A full local time for a tooltip. */
	function fullTime(iso) {
		try {
			return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
		} catch (e) {
			return iso;
		}
	}

	/** "612 KB", "2.1 GB", "48 MB": one decimal, dropped when it is zero. */
	function bytes(b) {
		b = Math.max(0, Math.round(b || 0));
		if (b < 1024) return plural(b, 'byte', 'bytes');
		var units = ['KB', 'MB', 'GB', 'TB'];
		var v = b / 1024;
		var u = 0;
		while (v >= 1024 && u < units.length - 1) {
			v /= 1024;
			u++;
		}
		var t = v.toFixed(1);
		if (/\.0$/.test(t)) t = t.slice(0, -2);
		return t + ' ' + units[u];
	}

	/** "about 3 min", "about 20 sec", "less than a minute". */
	function timeLeft(seconds) {
		if (seconds == null) return '';
		if (seconds >= 90) return 'about ' + Math.round(seconds / 60) + ' min';
		if (seconds >= 55) return 'about 1 min';
		if (seconds >= 10) return 'about ' + Math.round(seconds / 5) * 5 + ' sec';
		return 'less than a minute';
	}

	/** "Robot 2027 › Drivetrain" for "Robot 2027/Drivetrain/Gearbox.SLDASM". The path is
	 *  one unbreakable piece (no-break spaces throughout), so a narrow line ends it with an
	 *  ellipsis and never splits it. */
	function whereIs(path) {
		var parts = String(path || '').split('/');
		parts.pop();
		return parts
			.map(function (p) {
				return p.replace(/ /g, '\u00a0');
			})
			.join('\u00a0\u203a\u00a0');
	}

	function firstName(name) {
		var n = String(name || '').trim();
		if (/^(Mr|Mrs|Ms|Dr|Mx)\.?\s/i.test(n)) return n;
		return n.split(/\s+/)[0] || n;
	}

	/** "ML" for "Maria Lopez", "P" for "Mr. Pina". */
	function initials(name) {
		var words = String(name || '')
			.replace(/^(Mr|Mrs|Ms|Dr|Mx)\.?\s+/i, '')
			.split(/\s+/)
			.filter(Boolean);
		if (!words.length) return '?';
		var a = words[0].charAt(0);
		var b = words.length > 1 ? words[words.length - 1].charAt(0) : '';
		return (a + b).toUpperCase();
	}

	/** "Alex Kim" for "alex.kim@boscotech.edu". */
	function nameFromEmail(email) {
		var local = String(email || '').split('@')[0];
		return local
			.split(/[._-]+/)
			.filter(Boolean)
			.map(function (w) {
				return w.charAt(0).toUpperCase() + w.slice(1);
			})
			.join(' ');
	}

	/** The signed-in student's name, as the view knows it. */
	function myName(v) {
		var mine = (v.myFiles || []).filter(function (f) {
			return checkoutOf(f).state === 'mine' && f.checkout.name;
		})[0];
		if (mine) return mine.checkout.name;
		return v && v.account ? nameFromEmail(v.account.email) : '';
	}

	/** A row's check out, never missing: a row without one reads as Available, so a view
	 *  that leaves it out still draws (and the contract test says what is missing). */
	function checkoutOf(r) {
		var c = r && r.checkout;
		return c && c.state ? c : AVAILABLE;
	}

	function kindOf(name) {
		var leaf = String(name).split(/[\\/]/).pop();
		var dot = leaf.lastIndexOf('.');
		if (dot <= 0 || dot === leaf.length - 1) return 'file';
		return FILE_KINDS[leaf.slice(dot).toLowerCase()] || 'file';
	}

	/** A SolidWorks part, assembly or drawing (the files Armory checks out and SolidWorks opens). */
	function isCad(name) {
		var k = kindOf(name);
		return k === 'part' || k === 'asm' || k === 'drw';
	}

	/** The drawing for a kind: the four the window always had keep their names. */
	function kindIcon(kind) {
		return kind === 'part' || kind === 'asm' || kind === 'drw' || kind === 'file' ? kind : 'k-' + kind;
	}

	function chip(words, tone, extra) {
		var lamp = LAMP[tone] || '';
		return '<span class="chip' + (lamp ? ' lamp ' + lamp : '') + (extra ? ' ' + extra : '') + '">' + esc(words) + '</span>';
	}

	/** What kind of file it is, in words a student knows: Part, Assembly, Drawing. */
	function kindChip(name) {
		return '<span class="chip kind">' + esc(KIND_WORD[kindOf(name)] || 'File') + '</span>';
	}

	/** Who has it checked out, always shown: their initials in a disc and the engine's
	 *  own words ("Checked out by Maria Lopez on LAB-PC-07"), green when it is you here and
	 *  amber when it is someone else or your other computer, or plain "Available" with no
	 *  chip. When the line is short of room the computer's name gives way first (it ends in
	 *  an ellipsis), then the person's; the whole label is in the tooltip. */
	function checkoutMark(c) {
		c = c || AVAILABLE;
		if (c.state === 'available') return '<span class="row-avail">' + esc(c.label || 'Available') + '</span>';
		var tone = c.state === 'mine' ? 'ok' : 'look';
		var label = String(c.label || '');
		var tail = c.device ? ' on ' + c.device : '';
		var head = tail && label.slice(-tail.length) === tail ? label.slice(0, -tail.length) : label;
		if (head === label) tail = '';
		return (
			'<span class="chip who" data-tone="' + tone + '" data-tip="' + esc(label) + '"><span class="avatar" aria-hidden="true">' + esc(initials(c.name)) + '</span>' +
			'<span class="who-word"><span class="who-head">' + esc(head) + '</span>' + (tail ? '<span class="who-tail">' + esc(tail) + '</span>' : '') + '</span></span>'
		);
	}

	/** "Saved in SolidWorks 2026": a file whose version in Armory was saved in a newer SolidWorks
	 *  than its project uses (the newerRelease card says what can be done about it). */
	function yearChip(r) {
		if (!r || !r.newerThanPin || !r.savedRelease) return '';
		var hit = findRow(r.fileId);
		var pin = hit && hit.project.pinnedRelease;
		return (
			'<span class="chip lamp amber year-tag" data-tip="' +
			esc('Saved in SolidWorks ' + r.savedRelease + '.' + (pin ? ' ' + hit.project.name + ' uses SolidWorks ' + pin + ', which can open it only to look.' : '')) + '">' +
			esc('Saved in SolidWorks ' + r.savedRelease) + '</span>'
		);
	}

	function statusChip(status, changed) {
		var s = STATUS[status];
		if (!s && changed) s = STATUS.changed;
		return s ? chip(s.chip, s.tone) : '';
	}

	/** "2 things", "1 file": a count in words, for the right end of a label row. */
	function count(n, one, many) {
		return '<span class="count">' + esc(plural(n, one, many)) + '</span>';
	}

	/** Attribute-safe text for a querySelector value. */
	function sel(v) {
		return String(v).replace(/["\\]/g, '\\$&');
	}

	/** A title bar: spaced mono caps between two hatched rails (the site's engraved
	 *  title). `lead` and `end` are optional keys at its two ends. */
	function titleBar(tag, text, attrs, lead, end) {
		return (
			'<div class="title-bar' + (lead || end ? ' has-keys' : '') + '">' +
			'<span class="tb-lead">' + (lead || '') + '</span>' +
			'<' + tag + ' class="plate-title"' + (attrs || '') + '>' + esc(text) + '</' + tag + '>' +
			'<span class="tb-end">' + (end || '') + '</span>' +
			'</div>'
		);
	}

	/** A key with a glyph and its word; the word hides in a narrow window (`tight`), and
	 *  stays for screen readers and in the tooltip (o.tip, every key has one). A key that is
	 *  off is aria-disabled, never disabled, so the mouse still reaches it and its tip says
	 *  why it is off; a press on it does nothing. */
	function key(o) {
		var busy = o.key && busyKey(o.key);
		return (
			'<button class="key' + (o.cls ? ' ' + o.cls : '') + '" type="button" data-action="' + o.action + '"' +
			(o.key ? ' data-key="' + esc(o.key) + '"' : '') +
			(busy ? busyAttrs(o.key) : '') +
			(o.path != null ? ' data-path="' + esc(o.path) + '"' : '') +
			(o.fileId ? ' data-file-id="' + esc(o.fileId) + '"' : '') +
			(o.extra || '') +
			(o.tip ? ' data-tip="' + esc(o.tip) + '"' : '') +
			(o.label ? ' aria-label="' + esc(o.label) + '"' : '') +
			(o.disabled ? offAttrs(busy) : '') +
			'>' + (busy ? spinHtml() : '') + (o.glyph ? icon(o.glyph) : '') + '<span class="key-word">' + esc(o.word) + '</span></button>'
		);
	}

	/** A control that is off: aria-disabled (busyAttrs already says so while it is busy), and
	 *  data-off, so the end of an action never turns it back on. */
	function offAttrs(busy) {
		return (busy ? '' : ' aria-disabled="true"') + ' data-off="true"';
	}

	/* ------------------------------------------------------------- Tooltips' words */

	/*
	 * WHAT EVERY CONTROL DOES, in one plain sentence (0.3.3, N1: "a tooltip description should
	 * describe in style and clarity what that button does"). One table for the whole window:
	 * a control's tip is TIPS[its tip id](what it is about), drawn into its data-tip and shown
	 * by the tooltip card below (Tooltips). A key that is off says why it is off. The words
	 * follow the copy rule (no jargon) and name the file, folder or person the control is about.
	 */
	var TIPS = {
		momentDone: 'Hide this help. It will not show again for you on this computer.',
		fileSearch: 'Find a file by any part of its name or folder path in this folder and the folders inside it. Ctrl+F focuses this box; Escape clears it.',
		searchClear: 'Clear the search words and keep the quick filters.',
		searchReset: 'Clear the search words and every quick filter to show all files again.',
		searchMe: 'Show the files you have checked out, here or on another computer.',
		searchOthers: 'Show files checked out by other people.',
		searchChanged: 'Show files with changes on this computer.',
		selectMatching: function (c) { return c.all ? 'Stop picking the files that match.' : 'Select all ' + plural(c.count, 'matching file', 'matching files') + ' shown here.'; },
		// The header.
		vault: function (c) { return 'Open your Armory folder, ' + c.root + ', in File Explorer.'; },
		expandPicture: 'See a bigger picture of this file.',
		expandPicture3d: 'See a bigger picture of this file, or turn it in 3D.',
		pictureFlat: 'Show the picture SolidWorks saved in the file.',
		picture3d: 'Turn the part in 3D. Drag to turn it, scroll to zoom, double-click to fit it.',
		closePicture: 'Close the bigger picture and go back to the file.',
		feedback: 'Tell the IDEA team what got in your way, an idea you have, or something you like.',
		settings: 'Change where your files are kept, how Armory starts, and its colors.',
		// Connect.
		connect: 'Open your browser to sign in with your school Google account. You only do this once.',
		connectAgain: 'Open your browser and try to sign in again.',
		browserAgain: 'Open the sign-in page in your browser again, if you closed it.',
		cancelConnect: 'Stop signing in. You can connect this computer later.',
		// The folder belongs to someone else.
		takeFolder: function (c) { return 'Make this Armory folder yours. Armory checks first that nothing of ' + c.owner + ' is waiting in it, and nothing of theirs changes.'; },
		ownFolder: function (c) { return 'Keep your files in a new folder of your own: ' + c.path + '.'; },
		chooseFolder: 'Pick a new folder here for your Armory files.',
		signOutTaken: 'Sign out, so the person this folder belongs to can sign in.',
		// A shared computer's picker.
		pickTile: function (c) {
			if (c.current) return 'Keep using Armory as ' + c.name + '.';
			if (c.needsSignIn) return 'Continue as ' + c.name + '. Your sign-in here ended, so your browser opens to sign in again.';
			return c.pins ? 'Continue as ' + c.name + '. You type your PIN next.' : 'Continue as ' + c.name + '.';
		},
		ownPinSwitch: function (c) {
			return c.on
				? 'On: picking your name asks for your PIN. Click to turn it off. You type your PIN first.'
				: 'Off: anyone here can pick your name. Click to choose a 4-digit PIN for it.';
		},
		ownPinChange: 'Choose a new 4-digit PIN. You type the one you have first.',
		offerAdd: 'Choose a 4-digit PIN, so only you can pick your name here.',
		offerSkip: 'Keep going without a PIN. You can add one later in Settings.',
		addStudent: 'Add yourself to this computer. You sign in with your school Google account once, then pick your name each time.',
		forgotPin: 'Sign in with your school Google account instead, then choose a new PIN.',
		pickerBack: 'Go back to the list of students.',
		ownBack: 'Go back and change nothing.',
		addAgain: 'Open your browser and try to add yourself again.',
		addCancel: 'Stop adding a student and go back to the list.',
		signInCancel: 'Stop signing in and go back to the list of students.',
		signInGo: function (c) { return 'Open your browser to sign in as ' + c.name + ' with your school Google account.'; },
		// Home: status and this computer.
		pause: 'Stop uploading and downloading for now. Your work stays safe on this computer.',
		resume: 'Turn uploads and downloads back on.',
		switchAccount: 'Sign out and let the next person sign in to this same Armory folder.',
		signOut: 'Sign out of Armory on this computer. Your files stay in the Armory folder.',
		switchStudent: 'Show the list of students, so the next one can pick their name.',
		lastOk: 'Hide this answer to your last action on several files.',
		// The check-out question.
		promptCheckOut: function (c) { return 'Check out ' + c.name + ', then open it again here so you can save changes to it.'; },
		promptLater: 'Keep looking without checking it out. Armory asks again the next time you open it.',
		promptOk: 'Close this message.',
		// Notices.
		noticeAction: function (c) {
			switch (c.command) {
				case 'saveBlockedAction':
					return c.label === 'Check out' ? 'Check out this file so you can save it again in SolidWorks.' : 'Open your copy folder so you can use Save As in SolidWorks.';
				case 'dismissNotice':
					return 'Close this card.';
				case 'checkIn':
					return 'Check in the files this card is about, to share your changes.';
				case 'checkOut':
					return 'Check out the files this card is about, so you can change them.';
				case 'undoCheckOut':
					return 'Put the files this card is about back as they were before you checked them out. Your changes are kept as your own copies.';
				case 'launchFile':
					return 'Open ' + c.name + ' in its program.';
				case 'showInFolder':
					return 'Show ' + c.name + ' in File Explorer.';
				case 'openRecovery':
					return 'Show the file Armory kept safe, in File Explorer. Move it into your own folder to keep working on it.';
				case 'openFile':
					return 'Open the file\'s page: its history and who has it checked out.';
				case 'keepLocal':
					return 'Keep this file on this computer only, as it is now. It isn\'t shared with the team until it can be saved in the team\'s SolidWorks year.';
				case 'saveDown':
					return 'Save this file in the team\'s SolidWorks year now, so it can be shared.';
				case 'repairVaultRoot':
					return 'Move Armory back to the folder that holds your projects. Copies that are the same are joined, and a file changed in two places keeps both.';
				case 'openVault':
					return 'Open your Armory folder, so you can move these files into a project.';
				case 'chooseVaultRoot':
					return 'Pick the folder that holds your project folders.';
			}
			return c.label + '.';
		},
		showList: function (c) { return 'Show the ' + c.what + ' this card is about.'; },
		hideList: 'Hide the list.',
		seeFile: 'Open this file\'s page: its history and who has it checked out.',
		renameShared: function (c) { return 'Give ' + c.name + ' a name of its own, so Armory can add it.'; },
		// Rows.
		fileRow: function (c) { return 'Open the page of ' + c.name + ': its history and who has it checked out.'; },
		folderRow: function (c) { return 'Open the folder ' + c.name + '.'; },
		localRow: function (c) { return 'Show ' + c.name + ' in File Explorer. It isn\'t in Armory yet.'; },
		namesake: function (c) { return 'See the ' + c.name + ' in ' + c.where + ', the file that already has this name.'; },
		pick: function (c) { return 'Select ' + c.name + '. Shift-click selects every file from the last one you picked.'; },
		open: function (c) {
			var where = c.cad ? ' in SolidWorks' : ' in its program';
			if (c.state === 'mine') return 'Open ' + c.name + where + ' to work on it.';
			if (c.state === 'other') return 'Open ' + c.name + where + ' to look. ' + c.holder + ' has it checked out, so you can\'t save changes.';
			if (c.state === 'myOtherComputer') return 'Open ' + c.name + where + ' to look. Check it in on ' + c.device + ' first to change it here.';
			return 'Open ' + c.name + where + ' to look. Check it out first to save changes.';
		},
		checkOutFile: function (c) { return 'Check out ' + c.name + ' so you can save changes to it. Nobody else can until you check it in.'; },
		checkInFile: function (c) { return 'Check in ' + c.name + ' to share your changes with the team.'; },
		forceFile: function (c) { return 'Check ' + c.name + ' in for ' + c.holder + '. Anything they hadn\'t checked in is kept as their own copy.'; },
		// My files.
		mineIn: function (c) { return c.count ? 'Check in all ' + plural(c.count, 'file', 'files') + ' you have checked out, in every project.' : 'Nothing here is checked out by you.'; },
		mineUndo: function (c) {
			return c.count ? 'Put all ' + plural(c.count, 'file', 'files') + ' back as they were before you checked them out. Your changes are kept as your own copies.' : 'Nothing here is checked out by you.';
		},
		emptyVault: function (c) { return 'Open ' + c.root + ' in File Explorer.'; },
		// Team files.
		tab: function (c) {
			if (c.archived) return c.name + ' is archived. Its files stay on this computer just as they are.';
			return 'Show the files in ' + c.name + '.' + (c.newer ? ' ' + plural(c.newer, 'of its files was', 'of its files were') + ' saved in a newer SolidWorks than the ' + c.year + ' it uses.' : '');
		},
		crumb: function (c) { return 'Go back to ' + c.name + '.'; },
		newFolder: function (c) { return 'Make a new folder in ' + c.name + '. Everyone on the team sees it.'; },
		addFiles: function (c) { return 'Copy files from this computer into ' + c.name + ' and add them to Armory.'; },
		renameFolder: function (c) { return 'Rename ' + c.name + ' for everyone on the team. Its files keep their history.'; },
		deleteFolder: function (c) { return 'Delete ' + c.name + ' and its files for everyone on the team. The history of every file is kept.'; },
		folderOut: function (c) {
			if (!c.files) return 'This folder has no files to check out.';
			return c.count ? 'Check out the ' + plural(c.count, 'file', 'files') + ' nobody has checked out in ' + c.name + c.inside + '. Armory asks first.' : 'You or someone else has every file here checked out.';
		},
		folderIn: function (c) { return c.count ? 'Check in the ' + plural(c.count, 'file', 'files') + ' you have checked out in ' + c.name + c.inside + '.' : 'Nothing here is checked out by you.'; },
		folderForce: function (c) {
			return c.count ? 'Check in the ' + plural(c.count, 'file', 'files') + ' other people have checked out in ' + c.name + c.inside + '. Their changes are kept as their own copies. Armory asks first.' : 'Nobody else has a file here checked out.';
		},
		selectAll: function (c) {
			if (!c.count) return 'This folder has no files to select.';
			return c.all ? 'Clear the selection.' : 'Select all ' + plural(c.count, 'file', 'files') + ' in this folder. The folders in it are left out.';
		},
		// The selection bar.
		selOut: function (c) { return c.count ? 'Check out the ' + plural(c.count, 'selected file', 'selected files') + ' nobody has checked out, so you can change them.' : 'You can\'t check out any of these: each one is out already.'; },
		selIn: function (c) { return c.count ? 'Check in the ' + plural(c.count, 'selected file', 'selected files') + ' you have checked out, to share your changes.' : 'None of the selected files is checked out by you.'; },
		selUndo: function (c) {
			return c.count ? 'Put the ' + plural(c.count, 'selected file', 'selected files') + ' you have checked out back as they were. Your changes are kept as your own copies.' : 'None of the selected files is checked out by you.';
		},
		selForce: function (c) { return c.count ? 'Check in the ' + plural(c.count, 'selected file', 'selected files') + ' other people have checked out. Their changes are kept as their own copies.' : 'Nobody else has one of these files checked out.'; },
		selEvery: function (c) { return 'Select all ' + plural(c.count, 'file', 'files') + ' in this folder.'; },
		selClear: 'Clear the selection (Esc).',
		// File detail.
		back: 'Go back to the previous place in Armory.',
		detailOpen: function (c) { return TIPS.open(c); },
		detailOut: function (c) { return 'Check out ' + c.name + ' so you can save changes to it. Nobody else can until you check it in.'; },
		detailOutOpen: function (c) { return 'Check out ' + c.name + ' and open it' + (c.cad ? ' in SolidWorks' : '') + ', ready to change.'; },
		detailIn: function (c) { return 'Check in ' + c.name + ' to share your changes with the team.'; },
		detailUndo: function (c) { return 'Put ' + c.name + ' back to the version from before you checked it out. Your changes are kept as your own copy.'; },
		detailForce: function (c) { return 'Check ' + c.name + ' in for ' + c.holder + '. Anything they hadn\'t checked in is kept as their own copy.'; },
		showInFolder: function (c) { return 'Show ' + c.name + ' in File Explorer.'; },
		putBack: function (c) { return 'Put this copy back on this computer, checked out to you. Check it in afterward to share it with the team.'; },
		// Settings.
		done: 'Close Settings (Esc).',
		changeRoot: 'Pick a new folder here for your Armory files.',
		startSwitch: function (c) { return c.on ? 'On: Armory starts by itself when you sign in to Windows. Click to turn it off.' : 'Off: Armory waits until you start it. Click to start it by itself when you sign in to Windows.'; },
		themeSystem: 'Light or dark, the way Windows is set.',
		themeIdea: 'The dark IDEA colors.',
		themeSpaceWhite: 'The light Space White colors.',
		turnOnBadges: 'Show Armory\'s marks on file icons in File Explorer. Windows asks for the admin password once.',
		pinsSwitch: function (c) {
			if (c.off) return 'Only a mentor can change this, for this computer.';
			return c.on ? 'On: each person types their PIN to switch. Click to switch with one click.' : 'Off: picking a name switches at once. Click to ask for a PIN.';
		},
		removeStudent: function (c) { return 'Remove ' + c.name + ' from this computer. No files are deleted.'; },
		report: 'Tell the IDEA team what went wrong. A short record of what Armory was doing goes with your words.',
		sendFeedback: 'Send your ideas or comments to the IDEA team.',
		yourFeedback: 'See the feedback you sent from this account, and where each note is with the IDEA team.',
		incidents: 'Open the folder where Armory keeps its problem notes, so you can hand them in.',
		// The small dialog.
		cancel: 'Close this and change nothing (Esc).',
		ask: function (c) {
			switch (c.kind) {
				case 'report':
					return 'Send your report to the IDEA team.';
				case 'checkOutAll':
					return 'Check out these ' + plural(c.count, 'file', 'files') + '. Nobody else can save them until you check them in.';
				case 'undoMine':
					return 'Undo ' + plural(c.count, 'check out', 'check outs') + '. Your changes are kept as your own copies.';
				case 'renameFile':
					return 'Rename the file to the name you typed.';
				case 'trashFile':
					return 'Move this file to Trash for the team. Its old saves and copies stay safe.';
				case 'newFolder':
					return 'Make the folder with the name you typed.';
				case 'renameFolder':
					return 'Rename this folder for the whole team.';
				case 'deleteFolder':
					return 'Delete the folder for everyone on the team. The history of its files is kept.';
				case 'feedback':
					return c.withoutPicture ? 'Send your note without the picture.' : 'Send your note to the IDEA team.';
				case 'removeProfile':
					return 'Take this student off this computer. No files are lost.';
			}
			return c.count === 1 ? 'Check the file in for the person who has it. Their changes are kept as their own copy.' : 'Check these files in for the people who have them. Their changes are kept as their own copies.';
		},
		askForce: function (c) {
			return 'Check in the files other people have checked out here, then ' + (c.kind === 'deleteFolder' ? 'delete the folder' : 'rename it') + '. Their changes are kept as their own copies.';
		},
		kind: function (c) {
			return { bug: 'Something in Armory broke or did the wrong thing.', idea: 'Something you would like Armory to do.', praise: 'Tell us something you like about Armory.', other: 'Anything else you want to tell the IDEA team.' }[c.kind] || '';
		},
		addShot: 'Add a picture of just this window. Emails and file pictures are hidden, and you see it first.',
		removeShot: 'Send your note without this picture.',
		mineLink: 'See the feedback you sent, and where each note is.',
		mineBack: 'Go back to your note. Your words are kept.',
		mineDone: 'Close this list (Esc).'
	};

	/** A control's tip: TIPS[id] for what it is about. */
	function tipText(id, c) {
		var t = TIPS[id];
		return typeof t === 'function' ? t(c || {}) : t || '';
	}

	/** The data-tip attribute for a control's markup. */
	function tipAttr(id, c) {
		var t = tipText(id, c);
		return t ? ' data-tip="' + esc(t) + '"' : '';
	}

	/* ------------------------------------------------------- View lookups */

	// One collator for every sort: "Part-2" before "Part-10", case ignored.
	var collator = typeof Intl !== 'undefined' ? new Intl.Collator('en', { sensitivity: 'base', numeric: true }) : null;
	function byName(a, b) {
		return collator ? collator.compare(String(a), String(b)) : String(a).localeCompare(String(b));
	}

	/** Everything the page looks up more than once, built once per view: rows by file id
	 *  and by path, and each project's folder tree with the files under every folder. */
	function buildIndex(v) {
		var byId = {};
		var byPath = {};
		var named = {}; // "<project folder>\n<lowercased name>" -> a file in Armory with that name
		var projects = {};
		(v.projects || []).forEach(function (p) {
			var folders = {};
			var children = {};
			var root = null;
			(p.folders || []).forEach(function (f) {
				folders[f.path] = f;
				(f.files || []).forEach(function (r) {
					var hit = { row: r, project: p, folder: f };
					if (r.fileId) byId[r.fileId] = hit;
					byPath[r.path] = hit;
					if (!root) root = r.path.split('/')[0];
					var nameKey = r.path.split('/')[0] + '\n' + String(r.name).toLowerCase();
					if (r.fileId && !named[nameKey]) named[nameKey] = hit;
				});
			});
			if (!folders['']) folders[''] = { path: '', name: p.name, fileCount: 0, files: [] };
			// Every folder's parents are folders too, even when the host lists only the leaves.
			Object.keys(folders).forEach(function (path) {
				var parts = path ? path.split('/') : [];
				for (var i = parts.length; i > 0; i--) {
					var self = parts.slice(0, i).join('/');
					var parent = parts.slice(0, i - 1).join('/');
					if (!folders[self]) folders[self] = { path: self, name: parts[i - 1], fileCount: 0, files: [] };
					(children[parent] = children[parent] || {})[self] = true;
				}
			});
			var under = {};
			var subfolders = {};
			Object.keys(folders).forEach(function (path) {
				var parts = path ? path.split('/') : [];
				for (var i = parts.length; i >= 0; i--) {
					var a = parts.slice(0, i).join('/');
					under[a] = (under[a] || 0) + (folders[path].files || []).length;
					if (i < parts.length) subfolders[a] = (subfolders[a] || 0) + 1;
				}
			});
			var kids = {};
			Object.keys(children).forEach(function (k) {
				kids[k] = Object.keys(children[k]).sort(function (a, b) {
					return byName(folders[a].name, folders[b].name);
				});
			});
			projects[p.id] = { project: p, folders: folders, children: kids, under: under, subfolders: subfolders, root: root || p.name };
		});
		return { byId: byId, byPath: byPath, byName: named, projects: projects };
	}

	/** After a rename sent from here lands, the open folder is the renamed one. */
	function followRename() {
		var f = ui.follow;
		var pi = f ? ui.index.projects[f.projectId] : null;
		if (!pi || !pi.folders[f.to] || pi.folders[f.from]) return;
		var open = ui.folders[f.projectId] || '';
		if (open === f.from || open.indexOf(f.from + '/') === 0) ui.folders[f.projectId] = f.to + open.slice(f.from.length);
		ui.follow = null;
	}

	function findRow(fileId) {
		return ui.index && fileId ? ui.index.byId[fileId] || null : null;
	}

	/** The vault-relative path of a folder in a project ("Robot 2027/Drivetrain"). */
	function folderPathOf(pi, folder) {
		return pi.root + (folder ? '/' + folder : '');
	}

	/** Every row under a folder (the folder's own files and all its subfolders'). */
	function rowsUnder(pi, folder) {
		var out = [];
		Object.keys(pi.folders).forEach(function (path) {
			if (folder === '' || path === folder || path.indexOf(folder + '/') === 0) out = out.concat(pi.folders[path].files || []);
		});
		return out;
	}

	/** The browser's place: which project, which folder in it, and that project's lookups. */
	function browserPlace() {
		var v = ui.view;
		var projects = v.projects || [];
		if (!projects.length) return null;
		var current = projects.filter(function (p) {
			return p.id === ui.projectId;
		})[0] || projects.filter(function (p) {
			return !p.archived;
		})[0] || projects[0];
		ui.projectId = current.id;
		var pi = ui.index.projects[current.id];
		var folder = ui.folders[current.id] || '';
		// A folder that is gone (deleted, or renamed by someone else) leaves the browser at
		// the nearest folder above it that is still there.
		while (folder && !pi.folders[folder]) folder = folder.split('/').slice(0, -1).join('/');
		ui.folders[current.id] = folder;
		return { project: current, pi: pi, folder: folder };
	}

	/* --------------------------------------------------------- Rendering */

	function activeKey() {
		var el = document.activeElement;
		return el && el.getAttribute ? el.getAttribute('data-key') : null;
	}

	function restoreFocus(k) {
		if (!k) return;
		var el = document.querySelector('[data-key="' + sel(k) + '"]');
		if (el && el !== document.activeElement) el.focus({ preventScroll: true });
	}

	/** The theme a choice wears: System follows Windows (the page reads Windows' app mode as
	 *  the browser's color scheme), until the host's view says what it decided. */
	function effectiveOf(theme, fallback) {
		if (theme === 'idea' || theme === 'spaceWhite') return theme;
		if (window.matchMedia) return window.matchMedia('(prefers-color-scheme: light)').matches ? 'spaceWhite' : 'idea';
		return fallback === 'spaceWhite' ? 'spaceWhite' : 'idea';
	}

	/** The theme the view (or a theme just picked) asks for. A theme just picked holds until a
	 *  view carries it, so an older view never flips it back. */
	function wearTheme(v) {
		if (ui.themeWanted && v.settings && v.settings.theme === ui.themeWanted) ui.themeWanted = null;
		setTheme(ui.themeWanted ? effectiveOf(ui.themeWanted, v.effectiveTheme) : v.effectiveTheme === 'spaceWhite' ? 'spaceWhite' : 'idea');
	}

	var themingTimer = 0;

	/** Wears a theme in one frame (N7): nothing eases from one theme's colors to the other's
	 *  (data-theming turns every transition off), so no frame shows the two mixed. */
	function setTheme(theme) {
		var root = document.documentElement;
		if (root.getAttribute('data-theme') === theme) return;
		root.setAttribute('data-theming', 'true');
		root.setAttribute('data-theme', theme);
		clearTimeout(themingTimer);
		requestAnimationFrame(function () {
			themingTimer = setTimeout(function () {
				root.removeAttribute('data-theming');
			}, 0);
		});
	}

	/** A theme was just picked: the next frame paints it, and any view that arrives before that
	 *  waits until it has (a whole Home drawn first would hold the new colors back). */
	function paintThemeFirst() {
		ui.themePaint = true;
		var done = false;
		function release() {
			if (done) return;
			done = true;
			clearTimeout(late);
			ui.themePaint = false;
			var held = ui.heldView;
			ui.heldView = null;
			if (held) onHost(held);
		}
		requestAnimationFrame(function () {
			setTimeout(release, 0);
		});
		// A window that is hidden or minimized paints no frame; a view never waits long for one.
		var late = setTimeout(release, 250);
	}

	function render() {
		var v = ui.view;
		if (!v) return;
		wearTheme(v);
		var screen = picking(v) ? 'picker' : v.connection === 'signedIn' ? ui.screen : 'connect';
		// The picker forgets the page's place: the next student starts on their own Home.
		if (screen === 'picker') leaveForPicker();
		var focus = activeKey();
		var was = document.body.getAttribute('data-screen');
		// Home and File detail are drawn in place when they stay on screen: only what changed
		// changes, so focus, scroll places, pictures and unchanged rows stay put (X-full-render).
		var inPlace = !ui.freshDraw && was === screen && (screen === 'home' || screen === 'detail') && !!main.firstElementChild;
		// Another file's detail is drawn anew: nothing of the last file's page (its picture) stays.
		ui.freshDraw = false;
		// A Home drawn anew keeps the recessed column where it was scrolled to.
		var keepRecess = !inPlace && was === 'home' && screen === 'home' ? recessTop() : null;
		ui.pin = [focus, ui.returnKey];
		lists = {};
		document.body.setAttribute('data-screen', screen);
		drawInto(headerKeys, 'header', screen === 'connect' || screen === 'picker' ? '' : headerHtml(v), true);
		var html = screen === 'picker' ? pickerHtml(v) : screen === 'connect' ? connectHtml(v) : screen === 'detail' ? detailHtml(v) : homeHtml(v);
		drawInto(main, 'main', html, inPlace);
		lastActivity = screen === 'home' ? activityInner(v.activity) : null;
		// Long lists first draw where they were, so the page is its full height before
		// anything is measured, and a kept scroll position is never cut short.
		mountLists(true);
		if (keepRecess !== null) setRecessTop(keepRecess);
		applyBars(main);
		syncLogs(v.activity);
		paintLatest(v.activity, screen);
		if (sheet.open) {
			if (screen === 'connect' || screen === 'picker') sheet.close();
			else drawSheet(v);
		}
		if (ask.open && (screen === 'connect' || screen === 'picker')) ask.close();
		document.title = screen === 'detail' && ui.detail ? ui.detail.name + ' · Armory' : 'Armory';
		mountLists(false);
		restoreFocus(focus);
		if (screen === 'picker') focusPicker();
		paintDrag();
		updateCues();
		tipAfterRender();
		if (tutorial) tutorial.refresh();
		if (window.ArmoryFirstSteps) window.ArmoryFirstSteps.light(v, !!(tutorial && tutorial.active()));
	}

	/** Draws a region from its markup: in place (morph) when it stays, from scratch otherwise;
	 *  not at all when the markup is the same as what it holds. */
	function drawInto(root, name, html, inPlace) {
		if (inPlace && drawn[name] === html) return;
		if (inPlace) morphInto(root, html);
		else root.innerHTML = html;
		drawn[name] = html;
	}

	/** The Settings sheet, drawn in place while it is open. */
	function drawSheet(v) {
		drawInto(sheet, 'sheet', settingsHtml(v), true);
	}

	/* ---- Drawing in place ---- */

	/*
	 * The new markup is parsed into a template and laid over what is on the page: an element
	 * with the same key (data-key, id or data-part) and tag stays, and only its changed
	 * attributes and words are set; any other element stays when the one in its place has the
	 * same tag. A long list's rows are never walked here (mountList keeps each row whose words
	 * did not change), nor the running lines (syncLog adds new ones only), nor the tooltip card.
	 * A few attributes belong to the page, not the markup, and stay: widths set through CSSOM
	 * (style), a picture that arrived (data-thumb) and files held over the list (data-drag).
	 */
	var LIVE = { style: true, 'data-thumb': true, 'data-drag': true };

	function morphInto(root, html) {
		var tpl = document.createElement('template');
		tpl.innerHTML = html;
		morphChildren(root, tpl.content);
	}

	function keyOfNode(n) {
		if (n.nodeType !== 1) return null;
		var k = n.getAttribute('data-key') || n.id || n.getAttribute('data-part');
		return k ? n.tagName + '#' + k : null;
	}

	function morphChildren(from, to) {
		var keyed = {};
		var wanted = {};
		for (var c = from.firstElementChild; c; c = c.nextElementSibling) {
			var k = keyOfNode(c);
			if (k) keyed[k] = c;
		}
		for (var d = to.firstElementChild; d; d = d.nextElementSibling) {
			var kd = keyOfNode(d);
			if (kd) wanted[kd] = true;
		}
		var a = from.firstChild;
		var b = to.firstChild;
		while (b) {
			var nextB = b.nextSibling;
			// What goes anyway goes now, so the next one in line can be matched.
			while (a && (a === tipEl ? false : keyOfNode(a) && !wanted[keyOfNode(a)])) {
				var dead = a;
				a = a.nextSibling;
				from.removeChild(dead);
			}
			if (a === tipEl) a = a.nextSibling;
			var kb = keyOfNode(b);
			var match = null;
			if (kb) match = keyed[kb] || null;
			else if (a && !keyOfNode(a) && a.nodeType === b.nodeType && (a.nodeType !== 1 || a.tagName === b.tagName)) match = a;
			if (match) {
				if (kb) delete keyed[kb];
				if (match === a) a = a.nextSibling;
				else from.insertBefore(match, a);
				if (match.nodeType === 1) morphNode(match, b);
				else if (match.nodeValue !== b.nodeValue) match.nodeValue = b.nodeValue;
			} else from.insertBefore(b, a);
			b = nextB;
		}
		while (a) {
			var n = a.nextSibling;
			if (a !== tipEl) from.removeChild(a);
			a = n;
		}
	}

	function morphNode(from, to) {
		var want = to.attributes;
		for (var i = 0; i < want.length; i++) if (from.getAttribute(want[i].name) !== want[i].value) from.setAttribute(want[i].name, want[i].value);
		var have = from.attributes;
		for (var j = have.length - 1; j >= 0; j--) {
			var name = have[j].name;
			if (!to.hasAttribute(name) && !LIVE[name] && !(name === 'aria-describedby' && from === tips.on)) from.removeAttribute(name);
		}
		if ((from.classList && from.classList.contains('vlist')) || from.id === 'act-log') return;
		morphChildren(from, to);
	}

	/** The header's keys. In a narrow window they keep only their icons; the words stay
	 *  for screen readers and the tooltip says where each one goes. Send feedback (v0.3) is
	 *  there once the computer is signed in, on every screen but Connect. */
	function headerHtml(v) {
		return (
			'<button class="key hdr-key" type="button" data-action="openVault" data-key="hdr-vault"' + tipAttr('vault', { root: v.vaultRoot }) + '>' +
			icon('folder') +
			'<span class="key-word">Open Armory folder</span></button>' +
			(v.connection === 'signedIn'
				? '<button class="key hdr-key" type="button" data-action="askFeedback" data-key="feedback" aria-haspopup="dialog"' + tipAttr('feedback') + '>' +
					icon('feedback') +
					'<span class="key-word">Send feedback</span></button>'
				: '') +
			'<button class="key hdr-key" type="button" data-action="openSettings" data-key="hdr-settings" aria-haspopup="dialog"' + tipAttr('settings') + '>' +
			icon('settings') +
			'<span class="key-word">Settings</span></button>'
		);
	}

	/* ---- Connect ---- */

	/** The first thing a student ever sees: the IDEA Armory mark, one sentence about what
	 *  Armory is, three steps and one key, centered in the recessed tray. */
	function connectHtml(v) {
		var phase = v.connect.phase;
		if (v.connection === 'vaultOwnedByOther') return folderTakenHtml(v);

		var waiting = v.connection === 'connecting' && phase === 'waitingForBrowser';
		var finishing = v.connection === 'connecting' && phase === 'finishing';
		var failed = phase === 'failed';
		var current = finishing ? 3 : waiting ? 2 : 1;

		var html = titleBar('h1', 'Connect this computer');
		html += '<div class="connect plate-recess"><div class="connect-inner brackets">';
		html += heroHtml();
		// The welcome sentence is for before the first click; after it, the status plate
		// says what is happening instead.
		if (!waiting && !finishing && !failed)
			html += '<p class="lead">Do this once, and your team\'s files stay up to date here.</p>';
		html += '<ol class="steps">';
		html += step(1, current, failed ? 'Click <strong>Try again</strong> below.' : 'Click the button below.');
		html += step(2, current, 'Sign in with your school Google account.');
		html += step(3, current, 'Come back here to find your files in <span class="mono-inline">' + esc(v.vaultRoot) + '</span>.');
		html += '</ol>';
		if (waiting) html += lcdPlate('wait', 'Waiting for Google', v.connect.message || 'Finish signing in in your browser. This window updates by itself.', true);
		else if (finishing) html += lcdPlate('ok', 'Getting your files', v.connect.message || 'Almost done.', true);
		else if (failed) html += lcdPlate('bad', "Sign-in didn't finish", plainHelp(v.connect.message) || 'Check that you\'re online, then try again.', false);
		html += '<div class="connect-actions">';
		if (waiting) {
			html += '<button class="key" type="button" data-action="connect" data-key="cn-reopen"' + tipAttr('browserAgain') + '>Open the browser again</button>';
			html += '<button class="key" type="button" data-action="cancelConnect" data-key="cn-cancel"' + tipAttr('cancelConnect') + '>Cancel</button>';
		} else if (!finishing) {
			html += '<button class="key primary" type="button" data-action="connect" data-key="cn-connect"' + tipAttr(failed ? 'connectAgain' : 'connect') + '>' + (failed ? 'Try again' : 'Connect this computer') + '</button>';
		}
		html += '</div>';
		html += '</div></div>';
		return html;
	}

	function heroHtml() {
		return (
			'<div class="hero">' +
			'<span class="wordmark wordmark-hero" role="img" aria-label="IDEA"></span>' +
			'<span class="hero-word">Armory</span>' +
			'<p class="hero-line">Armory is your team\'s shared SolidWorks folder.</p>' +
			'</div>'
		);
	}

	/** A dark glass plate with a lit readout: what is happening right now, in a few
	 *  words, and one plain sentence under it. */
	/** A status plate. tone: ok, look (something to look at), bad, or wait: nothing is wrong,
	 *  Armory is waiting on the student (the browser sign-in). A new student read the old
	 *  amber warning triangle on "Waiting for Google" as an error, so waiting wears the calm
	 *  plate and a clock. */
	function lcdPlate(tone, readout, words, live) {
		var glyph = tone === 'bad' ? 'cant' : tone === 'ok' ? 'check' : tone === 'wait' ? 'clock' : 'note';
		return (
			'<div class="lcd-plate" data-tone="' + (tone === 'wait' ? 'ok' : tone) + '" role="status">' +
			'<p class="lcd' + (live ? ' live' : '') + '">' + icon(glyph, 'lcd-icon') + '<span>' + esc(readout) + '</span></p>' +
			(words ? '<p class="lcd-words">' + esc(words) + '</p>' : '') +
			'</div>'
		);
	}

	function step(n, current, text) {
		var state = n < current ? 'done' : n === current ? 'current' : 'todo';
		var label = state === 'done' ? icon('check') + '<span class="visually-hidden">Done:</span>' : String(n);
		return (
			'<li class="step panel" data-step="' + state + '"' + (state === 'current' ? ' aria-current="step"' : '') + '>' +
			'<span class="step-num">' + label + '</span><span class="step-text">' + text + '</span></li>'
		);
	}

	/** The Armory folder on this computer already holds someone else's files: say whose,
	 *  offer a folder of the student's own in one click, and say who to ask. */
	function folderTakenHtml(v) {
		var msg = v.connect.message || '';
		var m = msg.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
		// Whose the folder is, as the engine read it from the folder itself (FolderOwnerView);
		// an address in the message only when a host sends no owner.
		var fo = v.folderOwner;
		var owner = fo ? fo.email : m ? m[0] : null;
		var ownerName = fo ? fo.name : owner ? nameFromEmail(owner) : null;
		var theirs = fo && fo.waiting && fo.waiting.length ? fo.waiting : null;
		var me = v.account ? v.account.email : null;
		var mine = v.vaultRoot.replace(/[\\/]+$/, '') + '-' + (me ? nameFromEmail(me).split(' ')[0].toLowerCase() : 'mine');

		var html = titleBar('h1', 'Choose your folder');
		html += '<div class="connect plate-recess"><div class="connect-inner brackets">';
		html += lcdPlate('look', ownerName ? 'This folder belongs to ' + ownerName : 'This folder belongs to someone else', null, false);
		html +=
			'<p class="lead"><span class="mono-inline">' + esc(v.vaultRoot) + '</span> is ' + (ownerName ? esc(ownerName) + '\'s' : 'someone else\'s') + ' Armory folder. ' +
			'If ' + (ownerName ? esc(ownerName.split(' ')[0]) : 'they') + ' saved everything to Armory, you can use it now: Armory checks first, and nothing of theirs changes. ' +
			'If something of theirs is still waiting, use a folder of your own.</p>';
		if (theirs)
			html +=
				'<p class="connect-where">' + esc(glue(firstName(ownerName) + ' still has ' + (theirs.length > 1 ? theirs.slice(0, -1).join(', ') + ' and ' + theirs[theirs.length - 1] : theirs[0]) + ' here.')) + '</p>';
		if (!owner && msg) html += '<p class="connect-where">' + esc(msg) + '</p>';
		html += '<dl class="accounts">';
		if (owner) html += '<div><dt class="label">This folder belongs to</dt><dd class="mono-plate">' + esc(owner) + '</dd></div>';
		if (me) html += '<div><dt class="label">You\'re signed in as</dt><dd class="mono-plate">' + esc(me) + '</dd></div>';
		html += '</dl>';
		html += '<div class="connect-actions">';
		html += '<button class="key primary" type="button" data-action="takeOverFolder" data-key="cn-take"' + tipAttr('takeFolder', { owner: ownerName ? ownerName + '\'s' : 'the owner\'s' }) + '>Use this folder</button>';
		html += '<button class="key" type="button" data-action="useFolder" data-path="' + esc(mine) + '" data-key="cn-own"' + tipAttr('ownFolder', { path: mine }) + '>Use <span class="key-path">' + esc(mine) + '</span></button>';
		html += '<button class="key" type="button" data-action="chooseVaultRoot" data-key="cn-choose"' + tipAttr('chooseFolder') + '>' + icon('folder') + '<span>Choose another folder</span></button>';
		html += '</div>';
		html += '<p class="connect-foot">Not sure? Ask your teacher. Not you? <button class="textlink" type="button" data-action="signOut" data-key="cn-signout"' + tipAttr('signOutTaken') + '>Sign out</button></p>';
		html += '</div></div>';
		return html;
	}

	/* ---- A shared computer: who is using Armory ---- */

	/*
	 * Several students take turns on one computer with one Windows sign-in (PROFILES.md).
	 * While view.profiles.showing is true the window shows the picker and nothing else: a
	 * tile per student (their initials in a disc of their own color, their name, one line
	 * about them) and Add a student. One click continues as that student, after their
	 * 4-digit PIN when PINs are on. Meanwhile the view carries none of the student in use's
	 * files, so nothing of theirs shows to whoever is at the computer.
	 */
	var HUES = 8;
	var PIN_DIGITS = 4;
	/** The picker's own page state: the step it last focused, digits typed so far (kept
	 *  through a redraw), when a wait ends, and a new PIN typed twice that didn't match. */
	var pickerUi = { focused: null, typed: {}, viewSeen: null, waitUntil: 0, waitTimer: 0, mismatch: false, lastProfile: null };

	function picking(v) {
		return !!(v && v.profiles && v.profiles.showing);
	}

	function profileOf(v, id) {
		var list = v && v.profiles ? v.profiles.profiles : [];
		for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
		return null;
	}

	/** A student's picture: their initials in a disc of their own color, the same every time. */
	function faceHtml(p, cls) {
		var hue = Math.abs(Math.floor(Number(p.hue) || 0)) % HUES;
		return '<span class="avatar face' + (cls ? ' ' + cls : '') + '" data-hue="' + hue + '" aria-hidden="true">' + esc(p.initials || initials(p.name)) + '</span>';
	}

	/** What a tile says under the name. */
	function tileLine(p) {
		if (p.current) return 'Using Armory now';
		if (p.needsSignIn) return 'Sign in again to continue';
		if (p.waiting) return firstName(p.name) + ' has ' + p.waiting + ' here';
		if (p.locked) return 'Needs a PIN';
		if (p.lastUsedAt) return 'Last here ' + ago(p.lastUsedAt);
		return 'New on this computer';
	}

	/** A step is new when its kind, its student or its sign-in phase changes. */
	function stepKey(s) {
		return [s.kind, s.profileId || '', s.connectPhase || ''].join(':');
	}

	var PICKER_TITLES = {
		pin: 'Type your PIN',
		newPin: 'Choose your PIN',
		adding: 'Add a student',
		signInAgain: 'Sign in again',
		switching: 'Switching students',
		offerPin: 'Add a PIN to your name?'
	};

	/** A step's title. The student in use's own PIN steps say what they are for. */
	function pickerTitle(s) {
		if (s.own === 'lock') return 'Protect your name';
		if (s.own === 'unlock') return 'Turn off your PIN';
		if (s.own === 'change') return s.kind === 'newPin' ? 'Choose your new PIN' : 'Change your PIN';
		return PICKER_TITLES[s.kind] || 'Who is using Armory?';
	}

	function pickerHtml(v) {
		var s = v.profiles.step;
		// A new view: a wait the host counted starts from now, and a new step forgets digits.
		if (pickerUi.viewSeen !== v) {
			pickerUi.viewSeen = v;
			clearTimeout(pickerUi.waitTimer);
			pickerUi.waitUntil = s.kind === 'pin' && s.waitSeconds ? Date.now() + s.waitSeconds * 1000 : 0;
			if (pickerUi.waitUntil) pickerUi.waitTimer = setTimeout(render, s.waitSeconds * 1000 + 50);
		}
		if (pickerUi.focused !== stepKey(s)) {
			pickerUi.typed = {};
			pickerUi.mismatch = false;
		}
		if (s.profileId) pickerUi.lastProfile = s.profileId;
		var html = titleBar('h1', pickerTitle(s));
		html += '<div class="connect plate-recess picker"><div class="connect-inner brackets picker-inner" data-step="' + esc(s.kind) + '">';
		if (s.kind === 'pin') html += pinStepHtml(v, s);
		else if (s.kind === 'newPin') html += newPinStepHtml(v, s);
		else if (s.kind === 'adding') html += addingStepHtml(v, s);
		else if (s.kind === 'signInAgain') html += signInStepHtml(v, s);
		else if (s.kind === 'switching') html += switchingStepHtml(v, s);
		else if (s.kind === 'offerPin') html += offerPinStepHtml(v, s);
		else if (s.kind === 'tooNew') html += lcdPlate('bad', 'Update Armory', s.message, false);
		else html += chooseStepHtml(v, s);
		return html + '</div></div>';
	}

	/** The student a step is for: their picture, name and address. */
	function studentHtml(p) {
		if (!p) return '';
		return (
			'<div class="picker-who">' + faceHtml(p, 'picker-face') +
			'<span class="picker-who-words"><span class="picker-who-name">' + esc(p.name) + '</span><span class="picker-who-email">' + esc(p.email) + '</span></span></div>'
		);
	}

	function pickerKey(o) {
		return (
			'<button class="key' + (o.primary ? ' primary' : '') + '" type="button" data-action="' + o.action + '" data-key="' + esc(o.key) + '"' +
			(o.profileId ? ' data-profile-id="' + esc(o.profileId) + '"' : '') + (o.choice ? ' data-choice="' + esc(o.choice) + '"' : '') + busyAttrs(o.key) +
			(o.tip ? ' data-tip="' + esc(o.tip) + '"' : '') + '>' +
			(o.glyph ? icon(o.glyph) : '') + '<span>' + o.html + '</span></button>'
		);
	}

	function chooseStepHtml(v, s) {
		var pr = v.profiles;
		var current = profileOf(v, pr.currentId);
		var html = '';
		if (s.message) html += lcdPlate('look', 'Try again', s.message, false);
		html +=
			'<p class="lead">' +
			(pr.profiles.length
				? pr.pinsRequired ? 'Pick your name, then type your PIN.' : 'Pick your name to continue.'
				: 'Nobody uses Armory on this computer yet. Click Add a student to start. You sign in with Google once, then pick your name here.') +
			'</p>';
		html += '<ul class="picker-tiles" aria-label="Students on this computer">';
		pr.profiles.forEach(function (p) {
			var k = 'pf-' + p.id;
			html +=
				'<li><button class="pad profile-tile" type="button" data-action="pickProfile" data-profile-id="' + esc(p.id) + '" data-key="' + esc(k) + '"' +
				(p.current ? ' aria-current="true"' : '') + busyAttrs(k) + tipAttr('pickTile', { name: p.name, current: p.current, needsSignIn: p.needsSignIn, pins: pr.pinsRequired || p.locked }) + '>' +
				faceHtml(p, 'tile-face') + '<span class="tile-name">' + esc(p.name) + '</span><span class="tile-line">' + (p.locked && !p.current && !p.needsSignIn && !p.waiting ? icon('key', 'icon tile-key') : '') + esc(glue(tileLine(p))) + '</span></button></li>';
		});
		html +=
			'<li><button class="pad profile-tile add-tile" type="button" data-action="addProfile" data-key="pf-add"' + busyAttrs('pf-add') + tipAttr('addStudent') + '>' +
			'<span class="avatar face tile-face add-face" aria-hidden="true">' + icon('person-add') + '</span>' +
			'<span class="tile-name">Add a student</span><span class="tile-line">Sign in once with Google</span></button></li>';
		html += '</ul>';
		var foot = [];
		if (current) foot.push('Armory keeps working for ' + firstName(current.name) + ' until someone else picks their name.');
		var anyLocked = pr.profiles.some(function (p) {
			return p.locked;
		});
		if (!pr.pinsRequired && pr.profiles.length)
			foot.push(anyLocked ? 'Only names marked Needs a PIN ask for one.' : 'PINs are off on this computer.' + (pr.pinsNote ? ' ' + pr.pinsNote : ''));
		if (foot.length) html += '<p class="connect-foot">' + esc(glue(foot.join(' '))) + '</p>';
		return html;
	}

	/** A 4-digit field: digits only, kept through a redraw, never shown. */
	function pinField(id, disabled, describedBy) {
		return (
			'<input class="field pin-field" id="' + id + '" data-key="' + id + '" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="' + PIN_DIGITS + '"' +
			' autocomplete="off" spellcheck="false" aria-describedby="' + describedBy + '" value="' + esc(pickerUi.typed[id] || '') + '"' + (disabled ? ' disabled' : '') + ' />'
		);
	}

	function pinStepHtml(v, s) {
		var p = profileOf(v, s.profileId);
		var waiting = pickerUi.waitUntil > Date.now();
		var message = s.message || '';
		if (s.waitSeconds && !waiting) message = 'You can try again now.';
		var html = studentHtml(p);
		var lead = s.own === 'unlock' ? 'Type your PIN to turn it off.' : s.own === 'change' ? 'Type the PIN you have now. Then you choose a new one.' : 'Type your PIN.';
		html += '<p class="lead" id="pin-help">' + lead + '</p>';
		html +=
			'<div class="pin-box"><label class="field-label label" for="pin-input">PIN</label>' + pinField('pin-input', waiting, 'pin-help pin-error') +
			'<p class="field-error" id="pin-error" aria-live="polite">' + esc(glue(message)) + '</p></div>';
		html += '<div class="connect-actions">';
		html += pickerKey({ action: 'forgotPin', key: 'pin-forgot', profileId: s.profileId, primary: waiting, html: 'Forgot your PIN?', tip: tipText('forgotPin') });
		html += pickerKey({ action: 'cancelPicker', key: 'pin-back', glyph: 'chev-left', html: 'Back', tip: tipText(s.own ? 'ownBack' : 'pickerBack') });
		html += '</div>';
		return html;
	}

	function newPinStepHtml(v, s) {
		var p = profileOf(v, s.profileId);
		var html = studentHtml(p);
		html +=
			'<p class="lead" id="newpin-help">' +
			(s.own === 'change'
				? 'Choose a new 4\u2011digit PIN. Pick one your classmates can\'t guess.'
				: 'Choose a 4\u2011digit PIN. You type it each time you pick your name on this computer, so pick one your classmates can\'t guess.') +
			'</p>';
		html += '<div class="pin-pair">';
		html += '<div class="pin-box"><label class="field-label label" for="pin-new-1">New PIN</label>' + pinField('pin-new-1', false, 'newpin-help pin-error') + '</div>';
		html += '<div class="pin-box"><label class="field-label label" for="pin-new-2">Type it again</label>' + pinField('pin-new-2', false, 'newpin-help pin-error') + '</div>';
		html += '</div>';
		html +=
			'<p class="field-error pin-error" id="pin-error" aria-live="polite">' +
			esc(pickerUi.mismatch ? 'Those PINs don\'t match. Type your new PIN again.' : s.message || '') + '</p>';
		html += '<div class="connect-actions">' + pickerKey({ action: 'cancelPicker', key: 'newpin-back', glyph: 'chev-left', html: 'Back', tip: tipText(s.own ? 'ownBack' : 'pickerBack') }) + '</div>';
		if (s.own === 'lock') html += '<p class="connect-foot">Forget it later? Click Forgot your PIN and sign in with Google.</p>';
		return html;
	}

	/** Right after a student picks their name, once: a quiet offer to add a PIN to it
	 *  (PROFILES.md G12). Not now keeps going; nothing changes. */
	function offerPinStepHtml(v, s) {
		var p = profileOf(v, s.profileId);
		var html = studentHtml(p);
		html += '<p class="lead">Others use this computer too. Add a PIN, and only you can pick your name.</p>';
		html += '<div class="connect-actions">';
		html += pickerKey({ action: 'ownPin', key: 'offer-add', choice: 'lock', primary: true, glyph: 'key', html: 'Add a PIN', tip: tipText('offerAdd') });
		html += pickerKey({ action: 'cancelPicker', key: 'offer-skip', html: 'Not now', tip: tipText('offerSkip') });
		html += '</div>';
		return html + '<p class="connect-foot">You can add or remove it later in Settings.</p>';
	}

	/** The sign-in in the browser goes the way Connect's does. The browser may still be
	 *  signed in as the last student, so the step says which link to click. */
	var NOT_YOU = 'If the page shows someone else, click <strong>Not you? Use another account</strong> first.';

	function addingStepHtml(v, s) {
		var failed = s.connectPhase === 'failed';
		var current = failed ? 1 : 2;
		var html = '<ol class="steps">';
		html += step(1, current, failed ? 'Click <strong>Try again</strong> below.' : 'Click <strong>Add a student</strong>.');
		html += step(2, current, 'Sign in with your school Google account in the browser that opens. ' + NOT_YOU);
		html += step(3, current, v.profiles.pinsRequired ? 'Come back here and choose your 4\u2011digit PIN.' : 'Come back here. Your files show up by themselves.');
		html += '</ol>';
		if (failed) html += lcdPlate('bad', 'Sign-in didn\'t finish', s.message || 'Check that you\'re online, then try again.', false);
		else html += lcdPlate('wait', 'Waiting for Google', 'Finish signing in in your browser. This window updates by itself.', true);
		html += '<div class="connect-actions">';
		if (failed) {
			html += pickerKey({ action: 'addProfile', key: 'add-retry', primary: true, html: 'Try again', tip: tipText('addAgain') });
			html += pickerKey({ action: 'cancelPicker', key: 'add-back', glyph: 'chev-left', html: 'Back', tip: tipText('pickerBack') });
		} else {
			html += pickerKey({ action: 'addProfile', key: 'add-reopen', html: 'Open the browser again', tip: tipText('browserAgain') });
			html += pickerKey({ action: 'cancelPicker', key: 'add-cancel', html: 'Cancel', tip: tipText('addCancel') });
		}
		return html + '</div>';
	}

	function signInStepHtml(v, s) {
		var p = profileOf(v, s.profileId);
		var waiting = s.connectPhase === 'waitingForBrowser';
		var failed = s.connectPhase === 'failed';
		var html = studentHtml(p);
		if (waiting) html += lcdPlate('wait', 'Waiting for Google', (s.message ? s.message + ' ' : '') + 'This window shows each step as it happens.', true);
		else if (failed) html += lcdPlate('bad', 'Sign-in didn\'t finish', s.message || 'Check that you\'re online, then try again.', false);
		else html += '<p class="lead">' + esc(glue(s.message || 'Sign in with your school Google account once more.')) + '</p>';
		html += '<p class="connect-where">' + NOT_YOU + '</p>';
		html += '<div class="connect-actions">';
		if (waiting) {
			html += pickerKey({ action: 'forgotPin', key: 'si-reopen', profileId: s.profileId, html: 'Open the browser again', tip: tipText('browserAgain') });
			html += pickerKey({ action: 'cancelPicker', key: 'si-cancel', html: 'Cancel', tip: tipText('signInCancel') });
		} else {
			html += pickerKey({ action: 'forgotPin', key: 'si-go', profileId: s.profileId, primary: true, html: failed ? 'Try again' : 'Sign in with Google', tip: tipText('signInGo', { name: p ? p.name : 'yourself' }) });
			html += pickerKey({ action: 'cancelPicker', key: 'si-back', glyph: 'chev-left', html: 'Back', tip: tipText('pickerBack') });
		}
		return html + '</div>';
	}

	function switchingStepHtml(v, s) {
		var p = profileOf(v, s.profileId);
		var words = s.message || (s.fromName ? 'Armory finishes what it was doing for ' + firstName(s.fromName) + ' first. This takes a moment.' : 'This takes a moment.');
		return studentHtml(p) + lcdPlate('ok', 'Switching to ' + (p ? firstName(p.name) : 'the next student'), words, true);
	}

	/** The picker forgets the page's place, so nothing of the last student's stays open for
	 *  the next one: File detail, picked files, open lists, where Home was scrolled. */
	function leaveForPicker() {
		resetFileSearch();
		ui.screen = 'home';
		ui.detail = null;
		ui.selected = {};
		ui.anchor = null;
		ui.expanded = {};
		ui.projectId = null;
		ui.folders = {};
		ui.homeScroll = 0;
		ui.homeRecess = 0;
	}

	/** After a redraw: a new step puts focus on its first control. Back on the tiles, the
	 *  tile of the student the last step was for. */
	function focusPicker() {
		var s = ui.view.profiles.step;
		var k = stepKey(s);
		if (pickerUi.focused === k) return;
		pickerUi.focused = k;
		var target =
			s.kind === 'pin' || s.kind === 'newPin'
				? document.querySelector('#pin-input:not([disabled]), #pin-new-1') || document.querySelector('.picker-inner .key')
				: s.kind === 'choose'
					? document.querySelector('.profile-tile[data-profile-id="' + sel(pickerUi.lastProfile || '') + '"]') ||
						document.querySelector('.profile-tile[aria-current="true"]') ||
						document.querySelector('.profile-tile')
					: document.querySelector('.picker-inner .key.primary') || document.querySelector('.picker-inner .key');
		if (target) target.focus({ preventScroll: true });
	}

	/** Digits only; the fourth one sends. */
	function pickerInput(el) {
		if (!el.classList || !el.classList.contains('pin-field')) return;
		var digits = el.value.replace(/[^0-9]/g, '').slice(0, PIN_DIGITS);
		if (digits !== el.value) el.value = digits;
		pickerUi.typed[el.id] = digits;
		if (digits.length < PIN_DIGITS || !picking(ui.view)) return;
		var s = ui.view.profiles.step;
		if (el.id === 'pin-input') {
			pickerUi.typed['pin-input'] = '';
			el.value = '';
			el.readOnly = true;
			act('enterPin', { profileId: s.profileId, pin: digits });
		} else if (el.id === 'pin-new-1') {
			pickerUi.mismatch = false;
			document.getElementById('pin-error').textContent = '';
			document.getElementById('pin-new-2').focus();
		} else if (el.id === 'pin-new-2') {
			var firstPin = pickerUi.typed['pin-new-1'] || '';
			pickerUi.typed = {};
			if (firstPin !== digits) {
				pickerUi.mismatch = true;
				render();
				var again = document.getElementById('pin-new-1');
				if (again) again.focus();
			navigation.after();
				return;
			}
			el.readOnly = true;
			// A refusal (a PIN too easy to guess) starts again on the first field.
			pickerUi.focused = null;
			act('setPin', { profileId: s.profileId, pin: digits });
		}
	}

	/** Arrows move between tiles; Escape goes back to the tiles from any other step. */
	function pickerKeydown(e) {
		if (!picking(ui.view) || sheet.open || ask.open) return false;
		var el = e.target;
		var s = ui.view.profiles.step;
		if (e.key === 'Escape') {
			if (s.kind === 'choose' || s.kind === 'switching' || s.kind === 'tooNew') return false;
			e.preventDefault();
			bridge.send('cancelPicker');
			return true;
		}
		if (el && el.classList && el.classList.contains('profile-tile') && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
			var tiles = Array.prototype.slice.call(document.querySelectorAll('.profile-tile'));
			var at = tiles.indexOf(el);
			var top = tiles[0].getBoundingClientRect().top;
			var cols = Math.max(
				1,
				tiles.filter(function (t) {
					return Math.abs(t.getBoundingClientRect().top - top) < 2;
				}).length
			);
			var to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'ArrowDown' ? at + cols : at - cols;
			if (to >= 0 && to < tiles.length) tiles[to].focus();
			e.preventDefault();
			return true;
		}
		return false;
	}

	/** The picker's keys. True when the click was one of them. */
	function pickerClick(action, el, from) {
		var id = el.getAttribute('data-profile-id');
		switch (action) {
			case 'pickProfile':
				pickerUi.lastProfile = id;
				act('pickProfile', { profileId: id }, { key: from });
				return true;
			case 'addProfile':
				act('addProfile', {}, { key: from });
				return true;
			case 'forgotPin':
				act('forgotPin', { profileId: id }, { key: from });
				return true;
			case 'cancelPicker':
			case 'showPicker':
				if (sheet.open) sheet.close();
				bridge.send(action);
				return true;
			case 'pinsRequired':
				act('setPinsRequired', { on: !ui.view.profiles.pinsRequired }, { key: from });
				return true;
			case 'ownPin':
				act('ownPin', { step: el.getAttribute('data-choice') }, { key: from });
				return true;
			case 'askRemoveProfile':
				var p = profileOf(ui.view, id);
				if (p) openAsk('removeProfile', { id: p.id, name: p.name, current: p.current, waiting: p.waiting }, from);
				return true;
		}
		return false;
	}

	/** Settings > Shared computer (0.5.0). Nothing to set up: a computer becomes shared by itself
	 *  the first time someone else signs in to Armory on it. Shared: who is using Armory now, the
	 *  PIN switch (a mentor's; off unless a mentor turns it on), and everyone on this computer. */
	function sharedSettingsHtml(v) {
		var pr = v.settings.sharedComputer ? v.profiles : null;
		var html = '<section class="setting" aria-labelledby="set-shared-label">';
		html += '<h3 class="section-label" id="set-shared-label">Shared computer</h3>';
		if (!pr) {
			html +=
				'<p class="setting-help">When someone else signs in to Armory on this computer, it becomes shared by itself. Everyone works in the same Armory folder, and each person picks their name to switch.</p>';
			return html + '</section>';
		}
		var now = profileOf(v, pr.currentId);
		html += '<dl class="acct shared-now"><div><dt class="label">Using Armory now</dt><dd class="acct-email">' + esc(now ? now.name + ' (' + now.email + ')' : 'Nobody yet') + '</dd></div></dl>';

		html += '<div class="setting-line"><p class="setting-name" id="set-pins-name">Ask for a PIN when switching</p>';
		html +=
			'<button class="switch" type="button" data-action="pinsRequired" data-key="set-pins" aria-pressed="' + !!pr.pinsRequired + '" aria-labelledby="set-pins-name set-pins-word"' +
			(pr.canChangePins ? '' : offAttrs(busyKey('set-pins'))) + busyAttrs('set-pins') + tipAttr('pinsSwitch', { on: !!pr.pinsRequired, off: !pr.canChangePins }) + '>' +
			'<span class="ts-glyph" aria-hidden="true"></span><span class="ts-word" id="set-pins-word">' + (pr.pinsRequired ? 'On' : 'Off') + '</span></button></div>';
		html +=
			'<p class="setting-help">' +
			esc(
				(pr.pinsRequired
					? 'Each person types their PIN to switch to themselves, so nobody uses another person\'s sign-in by accident. '
					: 'Picking a name switches at once. ') +
					(pr.canChangePins ? 'Only a mentor can change this on this computer.' : 'A mentor can turn PINs on for this computer.') +
					(pr.pinsNote ? ' ' + pr.pinsNote : '')
			) +
			'</p>';

		if (now) html += ownPinSettingHtml(pr, now);

		html += '<h4 class="label student-label" id="set-students-label">People on this computer</h4>';
		html += '<ul class="list-well student-list" aria-labelledby="set-students-label">';
		pr.profiles.forEach(function (p) {
			var line = p.current ? 'Using Armory now' : p.waiting ? 'Has ' + p.waiting + ' waiting here' : p.lastUsedAt ? 'Last here ' + ago(p.lastUsedAt) : 'Not here yet';
			if (p.locked) line += ' · Needs a PIN';
			html +=
				'<li class="student-row">' + faceHtml(p, 'big') +
				'<span class="student-words"><span class="student-name">' + esc(p.name) + '</span><span class="student-line">' + esc(glue(p.email + ' · ' + line)) + '</span></span>' +
				(p.canRemove
					? '<button class="key" type="button" data-action="askRemoveProfile" data-profile-id="' + esc(p.id) + '" data-key="set-remove-' + esc(p.id) + '" aria-haspopup="dialog" aria-label="Remove ' + esc(p.name) + '"' +
						busyAttrs('set-remove-' + p.id) + tipAttr('removeStudent', { name: p.name }) + '>Remove</button>'
					: '') +
				'</li>';
		});
		html += '</ul>';
		html += '<p class="setting-help">Removing someone forgets their sign-in and PIN on this computer. No files are deleted.</p>';
		return html + '</section>';
	}

	/** Settings > Shared computer: the student in use's own PIN (PROFILES.md G11 to G14). Any
	 *  student may protect their own name, whatever the computer asks. */
	function ownPinSettingHtml(pr, me) {
		var on = !!me.locked;
		var html = '<div class="setting-line"><p class="setting-name" id="set-ownpin-name">Protect my name with a PIN</p>';
		html +=
			'<button class="switch" type="button" data-action="ownPin" data-choice="' + (on ? 'unlock' : 'lock') + '" data-key="set-ownpin" aria-pressed="' + on + '" aria-labelledby="set-ownpin-name set-ownpin-word"' +
			busyAttrs('set-ownpin') + tipAttr('ownPinSwitch', { on: on }) + '>' +
			'<span class="ts-glyph" aria-hidden="true"></span><span class="ts-word" id="set-ownpin-word">' + (on ? 'On' : 'Off') + '</span></button></div>';
		html +=
			'<p class="setting-help">' +
			esc(
				on
					? 'Only you can pick your name here. You type your PIN each time. Forget it? Click Forgot your PIN and sign in with Google.'
					: pr.pinsRequired
						? 'This computer asks everyone for a PIN now. Turn this on to keep yours if a mentor turns that off.'
						: 'Anyone here can pick your name now. Turn this on, and your name asks for your own 4-digit PIN.'
			) +
			'</p>';
		if (on || (pr.pinsRequired && me.hasPin))
			html +=
				'<div class="setting-actions"><button class="key" type="button" data-action="ownPin" data-choice="change" data-key="set-ownpin-change"' + busyAttrs('set-ownpin-change') + tipAttr('ownPinChange') + '>' +
				icon('key') + '<span>Change my PIN</span></button></div>';
		return html;
	}

	/** The account card on a shared computer: who is using Armory, and Switch student in
	 *  place of Sign out (the next student picks their name; nobody signs out). */
	function sharedAccountHtml(v) {
		var pr = v.profiles;
		var now = profileOf(v, pr.currentId);
		var a = v.account;
		return (
			'<section class="group top account-group" aria-labelledby="acct-label" data-part="account">' +
			'<h2 class="section-label" id="acct-label">This computer</h2>' +
			'<div class="panel acct-panel">' +
			ringHtml(v, a ? a.deviceName : 'this computer') +
			'<dl class="acct"><div><dt class="label">Using Armory</dt><dd class="acct-email">' + esc(now ? now.name : a ? a.email : '') + '</dd></div></dl>' +
			(pr.note ? '<p class="acct-note">' + esc(glue(pr.note)) + '</p>' : '') +
			'<button class="textlink acct-signout" type="button" data-action="showPicker" data-key="switch-student"' + tipAttr('switchStudent') + '>' + icon('person') + '<span>Switch student</span></button>' +
			'</div></section>'
		);
	}

	/** The questions Settings > Shared computer asks in the small dialog, or null for another. */
	function sharedAskHtml(kind, c) {
		var title;
		var body;
		var field = '';
		var ok;
		var danger = false;
		if (kind === 'removeProfile') {
			title = 'Remove ' + c.name;
			body =
				'Remove ' + c.name + ' from this computer? Their sign-in and PIN are forgotten here. No files are deleted' +
				(c.waiting ? ', and their ' + c.waiting + ' stay theirs until they add themselves again.' : '.') +
				(c.current ? ' The next student picks their name.' : '');
			ok = 'Remove';
			danger = true;
		} else return null;
		return (
			titleBar('h2', title, ' id="ask-title"') +
			'<div class="ask-body">' +
			'<p class="ask-words" id="ask-words">' + esc(glue(body)) + '</p>' +
			field +
			'<div class="ask-keys">' +
			'<button class="key' + (danger ? ' danger' : ' primary') + '" type="button" data-action="askOk" data-key="ask-ok"' + tipAttr('ask', { kind: kind }) + '>' + esc(ok) + '</button>' +
			'<button class="key" type="button" data-action="askCancel" data-key="ask-cancel"' + (danger ? ' data-ask-first="true"' : '') + tipAttr('cancel') + '>Cancel</button>' +
			'</div></div>'
		);
	}

	/** Answers one of those questions. True when it was one of them. */
	function sharedAskOk(a) {
		if (a.kind === 'removeProfile') act('removeProfile', { profileId: a.ctx.id }, { key: a.returnKey, words: 'Removing ' + a.ctx.name + ' from this computer...' });
		else return false;
		ask.close();
		return true;
	}

	/* ---- Home ---- */

	/*
	 * Home: the status display and this computer on the left; the recessed column on the
	 * right holding, in order, the selection bar (while files are picked), the quiet
	 * check-out question, what is moving right now, the notices (one card per kind), My
	 * files (my check outs and my files that aren't in Armory) and the team's files to
	 * browse. In a wide window the column scrolls inside its own frame, so the status
	 * stays in sight; in a narrow one the window scrolls and the parts stack in reading
	 * order, the status shrunk to one lit strip.
	 */
	function homeHtml(v) {
		return (
			titleBar('h1', 'Home') +
			'<div class="home">' +
			'<svg class="plate-engrave" viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
			'<path class="e-dk" d="M0 17.5 H62 L76 3.5 H120" /><path class="e-lt" d="M0 18.5 H62.4 L76.4 4.5 H120" /></svg>' +
			statusHtml(v) +
			'<div class="main-col plate-recess"><div class="recess-scroll" id="recess-scroll">' +
			selectionBarHtml(v) +
			promptHtml(v) +
			(window.ArmoryFirstSteps && !(tutorial && tutorial.practice()) ? window.ArmoryFirstSteps.html(v, !!(tutorial && tutorial.active())) : '') +
			activityHtml(v.activity) +
			momentHtml() +
			noticesHtml(v) +
			heldHtml(v) +
			myFilesHtml(v) +
			browserHtml(v) +
			'</div>' +
			cueHtml('recess-cue') +
			'</div>' +
			accountHtml(v) +
			'</div>'
		);
	}

	function cueHtml(id) {
		return '<div class="scroll-cue" id="' + id + '" data-on="false" aria-hidden="true"><span class="cue-chip">' + icon('chev-down') + '<span class="cue-word"></span></span></div>';
	}

	function recessEl() {
		return document.getElementById('recess-scroll');
	}

	/** What scrolls Home's lists: the recessed column in a wide window, else the window. */
	function homeScroller() {
		var r = recessEl();
		return r && getComputedStyle(r).overflowY !== 'visible' ? r : scroller;
	}

	function recessTop() {
		var r = recessEl();
		return r ? r.scrollTop : 0;
	}

	function setRecessTop(top) {
		var r = recessEl();
		if (r) r.scrollTop = top;
	}

	/** The display holds the readout and its words: while files move, the line is what is
	 *  moving ("Downloading 412 of 1,280 files, 2.1 GB left, about 3 min"). Its one key
	 *  sits under it: Pause sending (gone while offline, when there is nothing to pause),
	 *  or Resume as the screen's green primary while paused. */
	function statusHtml(v) {
		var s = SYNC[v.sync.state] || SYNC.synced;
		var tone = s.tone;
		var readout = s.readout;
		if (v.sync.state === 'attention') {
			tone = noticesTone(v.notices);
			if (tone === 'bad' && (v.notices || []).every(function (n) { return n.tone === 'bad'; })) readout = "Can't upload";
		}
		var line = (v.activity && v.activity.line) || v.sync.line;
		// How many files wait is said once: by Right now when it shows them, else here.
		var waitingShown = !!(v.activity && v.activity.waiting);
		var detail = v.sync.detail || (v.sync.pendingCount > 0 && !waitingShown ? plural(v.sync.pendingCount, 'file is', 'files are') + ' waiting to upload.' : null);
		var k = '';
		if (v.sync.state === 'paused')
			k =
				'<button class="key primary status-key" type="button" data-action="resume" data-key="sync-toggle"' + tipAttr('resume') + '>' +
				icon('play') + '<span class="key-word">Resume</span></button>';
		else if (v.sync.state !== 'offline')
			k =
				'<button class="key status-key" type="button" data-action="pause" data-key="sync-toggle"' + tipAttr('pause') + '>' +
				icon('pause') + '<span class="key-word">Pause</span></button>';
		return (
			'<section class="group top status-group' + (k ? '' : ' no-key') + '" aria-labelledby="status-label" data-part="status">' +
			'<h2 class="section-label" id="status-label">Status</h2>' +
			'<div class="display" data-tone="' + tone + '">' +
			'<p class="screen lcd" role="status"><span>' + esc(readout) + '</span></p>' +
			'<p class="sync-line" id="sync-line">' + esc(glue(line)) + '</p>' +
			// Always drawn, one line each, so the status never changes height as it changes
			// (feedback b32e6726): an empty detail keeps its place.
			'<p class="sync-detail" data-part="sync-detail"' + (detail ? '' : ' aria-hidden="true"') + '>' + (detail ? esc(glue(detail)) : '&nbsp;') + '</p>' +
			nowHtml(v.sync) +
			latestHtml(v.activity) +
			'</div>' +
			k +
			lastActionHtml() +
			'</section>'
		);
	}

	/** What Armory is doing this moment, one steady sentence (SyncView.now): always there,
	 *  in room kept for it, so the status never changes height. */
	function nowHtml(sync) {
		var now = (sync && sync.now) || 'Watching your folder for saves.';
		return '<p class="sync-now" id="sync-now">' + icon('clock') + '<span class="now-words"><span class="now-label">Now</span> ' + esc(glue(now)) + '</span></p>';
	}

	/** The newest running line, always in sight (N8): under the status line in a wide window
	 *  (the side column never scrolls), in the strip under the header in a narrow one. */
	function newestLine(a) {
		var log = (a && a.log) || [];
		return log.length ? log[log.length - 1] : null;
	}

	function latestInner(l) {
		return (
			icon('clock') + '<span class="latest-words"><span class="latest-line">' + esc(glue(l.line)) + '</span> ' +
			'<time class="latest-at" datetime="' + esc(l.at) + '">' + esc(clockTime(l.at)) + '</time></span>'
		);
	}

	function latestHtml(a) {
		var l = newestLine(a);
		// Always in its place, empty and unseen until there is a line, so the status never grows
		// when the first one comes (feedback b32e6726: the window jumped as the status changed).
		return '<p class="sync-latest" id="sync-latest"' + (l ? ' data-tip="' + esc(l.line) + '"' : ' data-empty="true" aria-hidden="true"') + '>' + (l ? latestInner(l) : '&nbsp;') + '</p>';
	}

	var latestStrip = document.getElementById('latest-strip');

	/** The newest line in the narrow window's strip (the wide window's is in the status). */
	function paintLatest(a, screen) {
		var l = screen === 'home' || (!screen && document.body.getAttribute('data-screen') === 'home') ? newestLine(a) : null;
		var html = l ? latestInner(l) : '';
		if (latestStrip._html !== html) {
			latestStrip.innerHTML = html;
			latestStrip._html = html;
		}
		latestStrip.hidden = !l;
		var inStatus = document.getElementById('sync-latest');
		if (inStatus) {
			var mine = l || newestLine(a);
			var inner = mine ? latestInner(mine) : '';
			if (inStatus._html !== inner) {
				inStatus.innerHTML = inner || '&nbsp;';
				inStatus._html = inner;
			}
			if (mine) {
				inStatus.removeAttribute('data-empty');
				inStatus.removeAttribute('aria-hidden');
				inStatus.setAttribute('data-tip', mine.line);
			} else {
				inStatus.setAttribute('data-empty', 'true');
				inStatus.setAttribute('aria-hidden', 'true');
				inStatus.removeAttribute('data-tip');
			}
		}
	}

	/** The last answer to an action on many files stays readable until OK (N9): the line at
	 *  the window's foot fades after a few seconds, and this one does not. */
	function lastActionHtml() {
		var l = ui.lastAction;
		if (!l) return '';
		return (
			'<div class="last-action panel" data-tone="' + (l.ok ? 'ok' : 'look') + '" id="last-action">' +
			'<p class="last-head"><span class="label">Last action</span><time class="last-at" datetime="' + esc(l.at) + '">' + esc(clockTime(l.at)) + '</time></p>' +
			'<p class="last-words">' + esc(glue(l.message)) + '</p>' +
			'<button class="textlink last-ok" type="button" data-action="lastOk" data-key="last-ok"' + tipAttr('lastOk') + '>OK</button>' +
			'</div>'
		);
	}

	/** How many team files are current on this computer, as a ring. */
	function upToDate(v) {
		var total = 0;
		var good = 0;
		(v.projects || []).forEach(function (p) {
			if (p.archived) return;
			p.folders.forEach(function (f) {
				f.files.forEach(function (r) {
					if (!r.fileId) return; // a file that isn't in Armory is not a team file yet
					total++;
					if (UP_TO_DATE[r.status]) good++;
				});
			});
		});
		return { good: good, total: total };
	}

	/** The ring: how many team files are current here, after the site's GRADE ring. */
	function ringHtml(v, where) {
		var c = upToDate(v);
		if (!c.total) return '';
		var pct = Math.round((c.good / c.total) * 100);
		var all = c.good === c.total;
		var tone = all || v.sync.state === 'syncing' ? 'ok' : 'look';
		var words = (all ? 'All ' + num(c.total) : num(c.good) + ' of ' + num(c.total)) + ' team files are up to date on ' + where + '.';
		return (
			'<div class="gauge">' +
			'<div class="ring" data-tone="' + tone + '">' +
			'<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
			'<circle class="ring-track" cx="50" cy="50" r="41" />' +
			'<circle class="ring-arc" cx="50" cy="50" r="41" pathLength="100" stroke-dasharray="' + pct + ' 100" transform="rotate(-90 50 50)" /></svg>' +
			'<span class="ring-glass" aria-hidden="true"><span class="ring-value">' + esc(c.good > 9999 ? Math.round(c.good / 1000) + 'k' : String(c.good)) + '</span><span class="ring-of">of ' + esc(c.total > 9999 ? Math.round(c.total / 1000) + 'k' : String(c.total)) + '</span></span>' +
			'</div>' +
			'<p class="gauge-words">' + esc(glue(words)) + '</p>' +
			'</div>'
		);
	}

	/** This computer, in one card: how much of the team's work is up to date here (the
	 *  ring), who is signed in, and Sign out as a quiet link, never a big key on the main
	 *  screen. */
	function accountHtml(v) {
		if (v.profiles) return sharedAccountHtml(v);
		var a = v.account;
		return (
			'<section class="group top account-group" aria-labelledby="acct-label" data-part="account">' +
			'<h2 class="section-label" id="acct-label">This computer</h2>' +
			'<div class="panel acct-panel">' +
			ringHtml(v, a ? a.deviceName : 'this computer') +
			(a ? '<dl class="acct"><div><dt class="label">Signed in as</dt><dd class="acct-email">' + esc(a.email) + '</dd></div></dl>' : '') +
			// Switch account: the next student signs in now, on the same Armory folder.
			(a ? '<button class="textlink acct-signout" type="button" data-action="switchAccount" data-key="switch-account"' + tipAttr('switchAccount') + '>' + icon('person') + '<span>Switch account</span></button>' : '') +
			'<button class="textlink acct-signout" type="button" data-action="signOut" data-key="signout"' + tipAttr('signOut') + '>' + icon('signout') + '<span>Sign out of Armory</span></button>' +
			'</div></section>'
		);
	}

	/* ---- The quiet check-out question ---- */

	/** SolidWorks opened a file this computer has not checked out: one slim card at the
	 *  top of the column, never a window that takes focus. When someone else has it, it
	 *  says who instead. SolidWorks keeps a file it opened read-only that way until it is
	 *  opened again, so the card says so, and its key checks the file out and opens it
	 *  again from here (the host asks for it to be closed in SolidWorks first). One
	 *  question per open: its key comes from the host, and Not now (or OK) sends it back
	 *  with dismissNotice, so the host asks about the next open file. */
	function promptHtml(v) {
		var p = v.prompt;
		if (!p || ui.promptGone === promptKey(p)) return '';
		var free = !!p.canCheckOut;
		// The file's name never breaks at its hyphens ("Plate- / Left.SLDPRT").
		var name = '<span class="fname">' + esc(p.name) + '</span>';
		var title = free ? 'Check out ' + name + ' to edit it?' : name + ' is ' + esc(glue(lowerFirst(checkoutOf(p).label))) + '.';
		var words = free
			? 'SolidWorks opened it read-only. Check it out, then close it in SolidWorks and open it again here to save changes.'
			: 'You can look, but you can\'t save changes.';
		var keys = free
			? key({ action: 'promptCheckOut', key: 'prompt-checkout', cls: 'primary', glyph: 'checkout', word: 'Check out and reopen', path: p.path, tip: tipText('promptCheckOut', { name: p.name }) }) +
			  key({ action: 'promptLater', key: 'prompt-later', word: 'Not now', tip: tipText('promptLater') })
			: key({ action: 'promptLater', key: 'prompt-later', word: 'OK', tip: tipText('promptOk') });
		return (
			'<section class="prompt-card panel" data-tone="' + (free ? 'ok' : 'look') + '" aria-labelledby="prompt-title" data-part="prompt">' +
			'<span class="attn-glyph">' + icon(free ? 'checkout' : 'person') + '</span>' +
			'<div class="attn-body">' +
			'<h2 class="attn-title" id="prompt-title">' + title + '</h2>' +
			'<p class="attn-detail">' + esc(words) + '</p>' +
			'<div class="attn-actions">' + keys + '</div>' +
			'</div></section>'
		);
	}

	/** The question's own key, one per open of the file (PromptView.key): Not now hides
	 *  that one question, and the next open of the file asks again. */
	function promptKey(p) {
		return p ? p.key || p.path + '|' + checkoutOf(p).state : null;
	}

	function lowerFirst(s) {
		s = String(s || '');
		return s.charAt(0).toLowerCase() + s.slice(1);
	}

	/* ---- Right now: what is moving ---- */

	function hasActivity(a) {
		return !!(a && (a.upload || a.download || a.move || a.waiting || (a.active && a.active.length) || (a.log && a.log.length)));
	}

	/** "Right now": each direction with its count, what is left, the speed, the time left
	 *  and a progress track; each file moving now with its own track; and how many files
	 *  wait. Always in the page (hidden when nothing moves) so an 'activity' message can
	 *  patch it in place. */
	function activityHtml(a) {
		return (
			'<section class="group top activity-group" id="activity-group" aria-labelledby="act-label" data-part="activity"' + (hasActivity(a) ? '' : ' hidden') + '>' +
			'<h2 class="section-label" id="act-label">Right now</h2>' +
			'<div class="panel act-panel" id="act-panel">' + activityInner(a) + '</div>' +
			'</section>'
		);
	}

	function track(pct, label) {
		pct = clamp(Math.round(pct), 0, 100);
		return (
			'<span class="track" role="progressbar" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '">' +
			'<span class="track-fill" data-pct="' + pct + '"></span></span>'
		);
	}

	function directionHtml(name, d) {
		if (!d) return '';
		var w = DIRECTION[name];
		var pct = d.bytesTotal > 0 ? (d.bytesDone / d.bytesTotal) * 100 : d.filesTotal > 0 ? (d.filesDone / d.filesTotal) * 100 : 0;
		// Bytes, speed and time left when there are bytes to count; else (a move) the
		// engine's own line as it wrote it, never picked apart.
		var meta;
		if (d.bytesTotal > 0) meta = metaLine([bytes(d.bytesTotal - d.bytesDone) + ' left', d.bytesPerSecond > 0 ? bytes(d.bytesPerSecond) + '/s' : '', timeLeft(d.secondsLeft)]);
		else meta = d.line || '';
		return (
			'<div class="act-dir" data-direction="' + name + '"' + (d.line ? ' data-tip="' + esc(d.line) + '"' : '') + '>' +
			'<p class="act-head label">' + icon(w.glyph) + '<span class="act-word">' + esc(w.word) + '</span></p>' +
			'<p class="act-count">' + esc(glue(num(d.filesDone) + ' of ' + plural(d.filesTotal, 'file', 'files'))) + '</p>' +
			track(pct, w.word + ' ' + num(d.filesDone) + ' of ' + num(d.filesTotal)) +
			(meta ? '<p class="act-meta">' + esc(meta) + '</p>' : '') +
			'</div>'
		);
	}

	function activityInner(a) {
		if (!hasActivity(a)) return '';
		// The directions, files and waiting count (redrawn in place as they change), then the
		// running lines' box (lines added by syncLog, never redrawn).
		return '<div class="act-body" id="act-body">' + activityBody(a) + '</div>' + logShell(a.log);
	}

	function activityBody(a) {
		var html = '';
		var dirs = directionHtml('upload', a.upload) + directionHtml('download', a.download) + directionHtml('move', a.move);
		if (dirs) html += '<div class="act-dirs">' + dirs + '</div>';
		if (a.active && a.active.length) {
			html += '<ul class="act-files" aria-label="Files moving now">';
			a.active.slice(0, 8).forEach(function (f) {
				var w = DIRECTION[f.direction] || DIRECTION.download;
				var pct = f.bytesTotal > 0 ? (f.bytesDone / f.bytesTotal) * 100 : 0;
				html +=
					'<li class="act-file" data-direction="' + esc(f.direction) + '">' +
					icon(w.glyph, 'act-glyph') +
					'<span class="act-name" data-tip="' + esc(f.path) + '">' + esc(f.name) + '</span>' +
					'<span class="act-bytes">' + esc(f.bytesTotal > 0 ? bytes(f.bytesDone) + ' of ' + bytes(f.bytesTotal) : w.word) + '</span>' +
					track(pct, w.word + ' ' + f.name) +
					'</li>';
			});
			html += '</ul>';
		}
		if (a.waiting) html += '<p class="act-wait">' + icon('clock') + '<span>' + esc(glue(a.waiting.line)) + '</span></p>';
		return html;
	}

	/** What Armory did in the last few minutes, a line each, the newest at the foot, so a long
	 *  check out or download shows it is working, not stuck. The box is drawn once; its lines
	 *  are added by syncLog. */
	function logShell(lines) {
		if (!lines || !lines.length) return '';
		return (
			'<div class="act-log-wrap"><p class="act-head label">' + icon('note') + '<span class="act-word">What Armory is doing</span></p>' +
			'<ol class="act-log" id="act-log" tabindex="0" aria-label="What Armory did just now"></ol></div>'
		);
	}

	/** One running line's markup, and the key it is known by. */
	function logLineHtml(l) {
		return '<time class="act-log-at" datetime="' + esc(l.at) + '">' + esc(clockTime(l.at)) + '</time><span class="act-log-line">' + esc(glue(l.line)) + '</span>';
	}

	/** The running lines' box takes new lines at its foot and lets old ones go at its top, and
	 *  never redraws the rest (N8): a student reading an older line keeps their place, and the
	 *  box follows the newest only when it was already at its foot. */
	function syncLog(ol, lines) {
		var atEnd = !ol.firstElementChild || ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 4;
		var seen = {};
		var keys = lines.map(function (l) {
			var k = l.at + '|' + l.line;
			seen[k] = (seen[k] || 0) + 1;
			return k + '|' + seen[k];
		});
		var want = {};
		keys.forEach(function (k) {
			want[k] = true;
		});
		// Where the student is reading, to keep it there as lines leave the top.
		var anchor = null;
		var offset = 0;
		if (!atEnd)
			for (var c = ol.firstElementChild; c; c = c.nextElementSibling)
				if (want[c.getAttribute('data-line')] && c.offsetTop + c.offsetHeight > ol.scrollTop) {
					anchor = c;
					offset = c.offsetTop - ol.scrollTop;
					break;
				}
		var have = {};
		Array.prototype.slice.call(ol.children).forEach(function (li) {
			var k = li.getAttribute('data-line');
			if (want[k]) have[k] = li;
			else ol.removeChild(li);
		});
		var next = ol.firstElementChild;
		keys.forEach(function (k, i) {
			if (have[k]) {
				if (have[k] === next) next = next.nextElementSibling;
				return;
			}
			var li = document.createElement('li');
			li.setAttribute('data-line', k);
			li.innerHTML = logLineHtml(lines[i]);
			ol.insertBefore(li, next);
		});
		if (atEnd) ol.scrollTop = ol.scrollHeight;
		else if (anchor && anchor.isConnected) ol.scrollTop = anchor.offsetTop - offset;
	}

	function syncLogs(a) {
		var ol = document.getElementById('act-log');
		if (ol) syncLog(ol, (a && a.log) || []);
	}

	/** "3:41:05 PM" for a line's time. */
	function clockTime(iso) {
		var d = new Date(iso);
		return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
	}

	/** Progress widths go in through CSSOM: the page's CSP refuses inline styles. */
	function applyBars(root) {
		var fills = (root || document).querySelectorAll('.track-fill[data-pct]');
		for (var i = 0; i < fills.length; i++) fills[i].style.width = fills[i].getAttribute('data-pct') + '%';
	}

	var lastActivity = null;

	/** A host 'activity' message: the panel, the status line and the newest running line
	 *  change, in place, and nothing else. */
	function patchActivity(a) {
		if (!ui.view) return;
		ui.view.activity = a;
		// What is on the page is no longer what the last markup said: the next view draws Home again.
		drawn.main = null;
		var group = document.getElementById('activity-group');
		if (group) {
			var panel = document.getElementById('act-panel');
			var html = activityInner(a);
			if (lastActivity !== html) {
				morphInto(panel, html);
				applyBars(panel);
			}
			lastActivity = html;
			syncLogs(a);
			group.hidden = !hasActivity(a);
		}
		var line = document.getElementById('sync-line');
		if (line) {
			var text = glue((a && a.line) || ui.view.sync.line);
			if (line.textContent !== text) line.textContent = text;
		}
		paintLatest(a, null);
		updateCues();
	}

	/* ---- Notices: one card per kind ---- */

	function noticesTone(items) {
		var rank = { info: 0, look: 1, bad: 2 };
		var worst = -1;
		(items || []).forEach(function (n) {
			worst = Math.max(worst, rank[n.tone] == null ? 1 : rank[n.tone]);
		});
		return worst === 2 ? 'bad' : worst === 1 ? 'look' : 'ok';
	}

	/** Notices under their own lit strip ("2 things to look at" in amber, "to fix" in red
	 *  when something can't be uploaded). One card per kind, its count in the title, one
	 *  action key, and a key that opens the list of its files inside the card. */
	/** Work someone else left waiting in this folder (0.5.0), and the update's one sentence about
	 *  folders of one's own it brought in: quiet cards, never a question. Nothing to say: nothing drawn. */
	function heldHtml(v) {
		var held = v.heldForOthers || [];
		if (!held.length && !v.updateNote) return '';
		var html = '<section class="group top held-group" aria-labelledby="held-label" data-part="held">';
		html += '<h2 class="section-label" id="held-label">On this computer</h2>';
		html += '<ul class="attn-list">';
		if (v.updateNote)
			html +=
				'<li class="attn-card panel" data-tone="ok" data-kind="updateNote"><span class="attn-glyph">' + icon('folder') + '</span><div class="attn-body">' +
				'<h3 class="attn-title">One Armory folder for everyone</h3><p class="attn-detail">' + esc(glue(v.updateNote)) + '</p></div></li>';
		held.forEach(function (h) {
			var first = firstName(h.name);
			html +=
				'<li class="attn-card panel" data-tone="ok" data-kind="held"><span class="attn-glyph">' + icon('person') + '</span><div class="attn-body">' +
				'<h3 class="attn-title">' + esc(glue(first + '\'s work waits here: ' + h.words)) + '</h3>' +
				'<p class="attn-detail">' + esc(glue('It opens read-only for you. It goes to Armory under ' + first + '\'s own sign-in when ' + first + ' picks their name on this computer.')) + '</p></div></li>';
		});
		return html + '</ul></section>';
	}

	/** 0.5.7: the card that explains a check out or a conflict the first time one happens (moments.js). */
	function momentHtml() {
		return ui.moment && window.ArmoryMoments ? window.ArmoryMoments.html(ui.moment, esc, tipAttr('momentDone')) : '';
	}

	function noticesHtml(v) {
		var items = v.notices || [];
		// Nothing to say: the group is not drawn at all. The status display already says
		// so, and the group appears the moment something needs the student.
		if (!items.length) return '';
		var tone = noticesTone(items);
		var words = tone === 'bad' ? plural(items.length, 'thing', 'things') + ' to fix' : tone === 'look' ? plural(items.length, 'thing', 'things') + ' to look at' : plural(items.length, 'update', 'updates');
		var html = '<section class="group top needs-group" aria-labelledby="needs-label" data-part="notices">';
		html += '<h2 class="needs-strip lcd" id="needs-label" data-tone="' + tone + '">' + icon(tone === 'bad' ? 'cant' : tone === 'ok' ? 'check' : 'note', 'lcd-icon') + '<span>' + esc(words) + '</span></h2>';
		html += '<ul class="attn-list">';
		items.forEach(function (n, i) {
			html += noticeCard(n, i);
		});
		html += '</ul>';
		return html + '</section>';
	}

	function noticeCard(n, i) {
		var id = 'nt-' + i;
		var items = n.items || [];
		// A list is for two files or more: one file is named in the card and gets its own
		// key, never a list of one.
		var hasItems = (n.count || items.length) > 1 && items.length > 0 && n.kind !== 'projectDeleted';
		// The whole list, grouped by reason, once the host has answered for this count (0.4.2).
		var full = ui.noticeFull[n.key];
		var whole = full && full.groups && full.count === n.count ? full : null;
		var total = n.count || items.length;
		var open = hasItems && !!ui.expanded[n.key];
		var keys = '';
		var a = n.action;
		var expandKey = function (word) {
			return (
				'<button class="key" type="button" data-action="expand" data-notice="' + esc(n.key) + '" data-key="nt-expand-' + esc(n.key) + '" aria-expanded="' + open + '" aria-controls="' + id + '-items"' +
				(open ? tipAttr('hideList') : tipAttr('showList', { what: plural(total, 'file', 'files') })) + '>' +
				icon(open ? 'chev-down' : 'chev-right') + '<span>' + esc(word) + '</span></button>'
			);
		};
		if (a && a.command !== 'expand')
			keys +=
				'<button class="key' + (n.kind === 'saveBlocked' ? ' primary' : '') + '" type="button" data-action="notice" data-notice="' + esc(n.key) + '" data-key="nt-act-' + esc(n.key) + '" aria-describedby="' + id + '-t"' +
				tipAttr('noticeAction', { command: a.command, label: a.label, name: leaf((a.paths || [])[0] || (items[0] || {}).path || '') }) + '>' + esc(a.label) + '</button>';
		if (hasItems) keys += expandKey(open ? (a && a.command === 'expand' ? 'Hide them' : 'Hide the files') : a && a.command === 'expand' ? a.label : 'Show the ' + plural(total, 'file', 'files'));
		else if (items.length === 1 && items[0].fileId && (!a || a.command === 'expand'))
			keys += '<button class="key" type="button" data-action="openFile" data-file-id="' + esc(items[0].fileId) + '" data-key="nt-file-' + esc(n.key) + '" aria-describedby="' + id + '-t"' + tipAttr('seeFile') + '>' + icon('chev-right') + '<span>See the file</span></button>';
		var list = '';
		if (open) {
			list += '<div class="notice-well list-well" id="' + id + '-items" data-scroll-own="true">' + registerList({
				id: 'vl-' + id,
				cls: 'items',
				label: n.title,
				items: noticeRows(n, whole ? whole.groups : null, items),
				key: function (x) {
					return x.kind === 'reason' ? 'nr:' + x.notice + ':' + x.at : 'ni:' + x.notice + ':' + (x.item.fileId || x.item.path);
				},
				row: function (x, i, active) {
					return x.kind === 'reason' ? reasonRow(x, i) : itemRow(x, i, active);
				},
				scrollEl: function () {
					return document.getElementById(id + '-items');
				}
			}) + '</div>';
			// Until the whole list is here, the card's first files show, and the line says the rest is coming.
			if (!whole && n.count > items.length) list += '<p class="notice-more">' + esc('Showing ' + num(items.length) + ' of ' + num(n.count) + '. Getting the rest.') + '</p>';
		}
		return (
			'<li class="attn-card panel" data-tone="' + (NOTICE_TONE[n.tone] || 'look') + '" data-kind="' + esc(n.kind) + '">' +
			'<span class="attn-glyph">' + icon(NOTICE_GLYPH[n.kind] || 'note') + '</span>' +
			'<div class="attn-body">' +
			'<h3 class="attn-title" id="' + id + '-t">' + esc(glue(n.title)) + '</h3>' +
			(n.detail ? '<p class="attn-detail">' + esc(glue(n.detail)) + '</p>' : '') +
			(keys ? '<div class="attn-actions">' + keys + '</div>' : '') +
			list +
			'</div></li>'
		);
	}

	/** A card's list rows: every file, with a line before each reason when the files have more
	 *  than one (the most common reason first), or the view's first files until the whole list
	 *  is here. */
	function noticeRows(n, groups, items) {
		var rows = [];
		if (!groups) {
			items.forEach(function (it) {
				rows.push({ kind: 'item', notice: n.key, noticeKind: n.kind, item: it });
			});
			return rows;
		}
		groups.forEach(function (g, at) {
			if (groups.length > 1) rows.push({ kind: 'reason', notice: n.key, at: at, reason: g.reason, count: g.count });
			// The reason is said once, above its files (or by the card for one reason): each
			// file's line says where it is instead.
			g.items.forEach(function (it) {
				rows.push({ kind: 'item', notice: n.key, noticeKind: n.kind, item: it, where: true });
			});
		});
		return rows;
	}

	/** The line before a reason's files: how many, and the reason, in a row of its own. */
	function reasonRow(x, i) {
		return (
			'<li class="vrow reason-row" data-vkey="' + esc('nr:' + x.notice + ':' + x.at) + '" data-i="' + i + '">' +
			'<span class="reason-count">' + esc(plural(x.count, 'file', 'files')) + '</span>' +
			'<span class="reason-words">' + esc(x.reason) + '</span></li>'
		);
	}

	/** The project's file in Armory with the same name as a file that isn't in Armory
	 *  (the one it shares its name with), or null. */
	function namesake(it) {
		var hit = ui.index.byName[String(it.path).split('/')[0] + '\n' + String(it.name).toLowerCase()];
		return hit && hit.row.path !== it.path ? hit : null;
	}

	/** A notice's file. Its row opens the file's page in the app. A file Armory doesn't
	 *  have because the project already has its name opens the page of the file that has
	 *  it, and carries Rename, so the student gives it a name of its own right here (never
	 *  in File Explorer). */
	function itemRow(x, i, active) {
		var it = x.item;
		var k = 'ni:' + x.notice + ':' + (it.fileId || it.path);
		var other = it.fileId ? null : namesake(it);
		var extra =
			x.noticeKind === 'nameShared' && !it.fileId
				? '<button class="key row-key" type="button" data-rove="rename" data-action="askRenameFile" data-path="' + esc(it.path) + '" data-key="rename-' + esc(k) + '"' +
				  ' aria-label="Rename ' + esc(it.name) + '"' + tipAttr('renameShared', { name: it.name }) + '>' + icon('rename') + '<span class="key-word">Rename</span></button>'
				: null;
		var hit = it.fileId
			? { action: 'openFile', fileId: it.fileId, tip: tipText('fileRow', { name: it.name }) }
			: other
				? { action: 'openFile', fileId: other.row.fileId, tip: tipText('namesake', { name: other.row.name, where: whereIs(other.row.path).replace(/\u00a0/g, ' ') }) }
				: { action: 'showInFolder', path: it.path, tip: tipText('localRow', { name: it.name }) };
		return rowHtml({
			i: i,
			vkey: k,
			active: active,
			hit: hit,
			k: k,
			name: it.name,
			line: '<span class="row-meta">' + esc((x.where ? whereIs(it.path) || 'Armory folder' : '') || it.detail || whereIs(it.path)) + '</span>',
			extra: extra,
			go: it.fileId || other ? 'chev-right' : 'folder-go'
		});
	}

	/* ---- Rows ---- */

	/**
	 * One row of a long list, at one fixed height. The whole row is a click target (an
	 * invisible key laid over it), with any extra key above it; Tab enters the list on one
	 * row and the arrow keys move between rows (data-rove marks the keys that move). Every
	 * row ends in a glyph that says where a click goes: a chevron to the file's page, into
	 * a folder, or a folder-out glyph for a file that has no page yet.
	 */
	function rowHtml(o) {
		// Every row is drawn out of the Tab order; mountList puts the list's one row back in it.
		var t = '-1';
		var hit = o.hit;
		var html =
			'<li' + (o.dropFolder != null ? ' data-move-folder="' + esc(o.dropFolder) + '"' : '') + ' class="row vrow' + (o.cls ? ' ' + o.cls : '') + '" data-vkey="' + esc(o.vkey) + '" data-i="' + o.i + '"><div class="row-main' + (o.select !== undefined ? ' has-select' : '') + (o.extra ? ' has-extra' : '') + (o.thumb ? ' has-thumb' : '') + '">' +
			'<button class="row-hit" type="button" data-rove="row" tabindex="' + t + '" data-action="' + hit.action + '"' +
			(hit.fileId ? ' data-file-id="' + esc(hit.fileId) + '"' : '') +
			(o.dragFile ? ' draggable="true" data-drag-file="' + esc(o.dragFile) + '"' : '') +
			(hit.path != null ? ' data-path="' + esc(hit.path) + '"' : '') +
			(hit.folder != null ? ' data-folder="' + esc(hit.folder) + '"' : '') +
			' data-key="row-' + esc(o.k) + '" aria-labelledby="n-' + esc(o.k) + '"' + (hit.tip ? ' data-tip="' + esc(hit.tip) + '"' : '') + '></button>';
		if (o.select !== undefined) html += o.select ? o.select.replace('data-rove="sel"', 'data-rove="sel" tabindex="' + t + '"') : '<span class="sel-slot" aria-hidden="true"></span>';
		html +=
			(o.thumb ? '<span class="row-icon thumb-slot">' + icon(o.glyph || kindIcon(kindOf(o.name)), 'thumb-glyph') + (thumbMissing(o.thumb) ? '' : thumbImg(o.thumb)) + '</span>' : icon(o.glyph || kindIcon(kindOf(o.name)), 'row-icon')) +
			'<span class="row-body">' +
			'<span class="row-name" id="n-' + esc(o.k) + '">' + nameHtml(o.name, o.glyph === 'folder') + '</span>' +
			'<span class="row-line">' + (o.line || '') + '</span>' +
			'</span>' +
			(o.extra ? '<span class="row-extra">' + o.extra.replace(/data-rove="(\w+)"/g, 'data-rove="$1" tabindex="' + t + '"') + '</span>' : '') +
			icon(o.go || 'chev-right', 'row-go') +
			'</div></li>';
		return html;
	}

	/* ---- Thumbnails: File Explorer's own picture of a file ---- */

	// Only inside the app: the host answers https://armory-pictures.local/thumb/<vault path> with
	// the picture Windows has for the file (SolidWorks draws its parts', assemblies' and drawings',
	// eDrawings and slicers theirs, Windows its pictures', videos' and documents'), or 404, and the
	// kind's icon stays. Armory also draws the specific lab formats below on its picture worker.
	// The demo and the check pages have none, and ask for nothing.
	var THUMBS = location.protocol === 'https:' && location.hostname === 'armory.local';
	// Never on armory.local itself: WebView2 serves that host from the wwwroot folder and never
	// asks the host about it, so a picture there was always 404 (0.5.4, PageAssets.PictureHost).
	var PICTURES = 'https://armory-pictures.local';
	var THUMB_KINDS = { part: 1, asm: 1, drw: 1, template: 1, feature: 1, block: 1, edrawing: 1, mesh: 1, print: 1, vector: 1, pdf: 1, doc: 1, sheet: 1, slides: 1, image: 1, video: 1 };
	var LAB_PICTURES = /\.(stl|step|stp|dxf|gcode|nc|tap|lbrn|lbrn2|svg)$/i;

	/** The picture's address for a file on this computer, or null. Its version is in the
	 *  query, so a file checked in or saved since gets its new picture. */
	function thumbAddress(r) {
		if (tutorial && tutorial.practice()) return null;
		if (!THUMBS || !r || !r.path || r.status === 'notOnThisComputer' || !(THUMB_KINDS[kindOf(r.name || r.path)] || LAB_PICTURES.test(r.name || r.path))) return null;
		return (
			PICTURES + '/thumb/' + String(r.path).split('/').map(encodeURIComponent).join('/') +
			'?v=' + encodeURIComponent((r.updatedAt || '') + (r.changed || r.status === 'changed' ? '-' + (r.status || '') : ''))
		);
	}

	/** A part's or assembly's 3D preview address (the shape the SolidWorks link kept after its last
	 *  save), or null. The same version as its picture, so a newer save asks again. */
	function meshAddress(r) {
		if (tutorial && tutorial.practice()) return null;
		if (!THUMBS || !r || !r.path || r.status === 'notOnThisComputer') return null;
		var k = kindOf(r.name || r.path);
		if (k !== 'part' && k !== 'asm') return null;
		return (
			PICTURES + '/mesh/' + String(r.path).split('/').map(encodeURIComponent).join('/') +
			'?v=' + encodeURIComponent((r.updatedAt || '') + (r.changed || r.status === 'changed' ? '-' + (r.status || '') : ''))
		);
	}

	/** The shape at a 3D preview address, asked for once: null when there is none, it doesn't
	 *  decode, or this window can't draw it. The flat picture stays either way. */
	function loadMesh(url) {
		if (!url || !window.ArmoryViewer3D || !window.ArmoryViewer3D.supported()) return Promise.resolve(null);
		if (!meshes[url])
			meshes[url] = fetch(url, { cache: 'force-cache' })
				.then(function (r) { return r.ok ? r.arrayBuffer() : null; })
				.then(function (b) { return b ? window.ArmoryViewer3D.decode(b) : null; })
				.then(function (m) { if (m) meshesHere[url] = true; return m; })
				.catch(function () { return null; });
		return meshes[url];
	}

	/** Once its shape is here, every file page picture of that address wears the 3D mark (the
	 *  page may have been drawn again while it came). */
	function markMesh(url) {
		loadMesh(url).then(function (mesh) {
			if (!mesh) return;
			document.querySelectorAll('.detail-thumb[data-mesh]').forEach(function (holder) {
				if (holder.getAttribute('data-mesh') !== url) return;
				holder.setAttribute('data-has3d', 'true');
				holder.setAttribute('aria-label', 'See a bigger picture of ' + leaf(holder.getAttribute('data-path')) + ', or turn it in 3D');
				var tip = tipText('expandPicture3d');
				if (tip) holder.setAttribute('data-tip', tip);
			});
		});
	}

	/** Windows had no picture for this address a moment ago: not asked for again for a minute. */
	function thumbMissing(url) {
		var at = thumbsMissing[url];
		return !!at && Date.now() - at < 60000;
	}

	/** A row drawn again wears a picture that arrived before at once; one that replaces a row
	 *  with the same picture takes over its image, so nothing blinks back to the glyph. */
	function keepThumbs(node, old) {
		var imgs = node.querySelectorAll('.thumb-slot img.thumb');
		for (var i = 0; i < imgs.length; i++) {
			var img = imgs[i];
			var src = img.getAttribute('src');
			var was = old && old.querySelector('.thumb-slot[data-thumb="on"] img.thumb');
			if (was && was.getAttribute('src') === src) {
				img.parentNode.replaceChild(was, img);
				was.parentNode.setAttribute('data-thumb', 'on');
			} else if (thumbsLoaded[src]) img.parentNode.setAttribute('data-thumb', 'on');
		}
	}

	// eager: File detail's one picture, in a box that stays hidden until it arrives (a lazy
	// image in a hidden box is never asked for).
	function thumbImg(url, eager) {
		return '<img class="thumb" src="' + esc(url) + '" alt="" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" draggable="false">';
	}

	/** A file's name that keeps its extension in sight: when the row is short of room the
	 *  middle gives way ("Sub-Assembly-00....SLDASM"), so a part and an assembly never
	 *  look the same. The words are the whole name, for every reader. */
	function nameHtml(name, folder) {
		name = String(name || '');
		var dot = name.lastIndexOf('.');
		if (folder || dot <= 0 || name.length - dot > 8) return esc(name);
		return '<span class="nm-base">' + esc(name.slice(0, dot)) + '</span><span class="nm-ext">' + esc(name.slice(dot)) + '</span>';
	}

	/** The line under a file's name: who has it checked out, always and first; its state
	 *  when it has one worth a chip; what kind of file it is; who checked it in last. A
	 *  file that isn't in Armory can't be checked out yet, so it says that instead: a new
	 *  file that uploads by itself says so in plain words, one Armory can't take wears a
	 *  gray chip (the notice says why). */
	function fileLine(r) {
		var meta = r.updatedBy ? metaLine(['Checked in by ' + r.updatedBy, r.updatedAt ? agoWhole(r.updatedAt) : '']) : '';
		var first;
		if (r.fileId) first = pendingHtml(r) + checkoutMark(checkoutOf(r)) + statusChip(r.status, r.changed) + yearChip(r);
		else if (r.status === 'notInArmory') first = statusChip(r.status, false);
		else first = '<span class="row-avail">' + esc(r.status === 'uploading' ? 'New, uploading now' : 'New, not uploaded yet') + '</span>';
		return first + kindChip(r.name) + (meta ? '<span class="row-meta">' + esc(meta) + '</span>' : '');
	}

	function openKey(path, name, k, c) {
		return (
			'<button class="key row-key" type="button" data-rove="open" data-action="launch" data-path="' + esc(path) + '" data-key="open-' + esc(k) + '"' + busyAttrs('open-' + k) +
			' aria-label="Open ' + esc(name) + '"' + tipAttr('open', openTipOf(name, c)) + '>' + busyGlyph('open-' + k, 'open') + '<span class="key-word">Open</span></button>'
		);
	}

	/** What Open says: SolidWorks for a part, assembly or drawing; to look, unless it is mine. */
	function openTipOf(name, c) {
		c = c || AVAILABLE;
		return { name: name, cad: isCad(name), state: c.state, holder: firstName(c.name || 'Someone'), device: c.device || 'your other computer' };
	}

	/** A file row's one state key, beside Open: Check out while nobody has it, Check in
	 *  while I have it here, and for a mentor or CAD lead, Force check in while someone else
	 *  has it. Anyone else's view of someone else's file has none: its line says who has it. */
	function stateKey(r, k) {
		if (!r.fileId || r.status === 'noVersion') return '';
		var c = checkoutOf(r);
		var sk = 'state-' + k;
		if (c.state === 'available')
			return (
				'<button class="key row-key state-key" type="button" data-rove="state" data-action="checkOut" data-path="' + esc(r.path) + '" data-key="' + esc(sk) + '"' + busyAttrs(sk) +
				' aria-label="Check out ' + esc(r.name) + '"' + tipAttr('checkOutFile', { name: r.name }) + '>' + busyGlyph(sk, 'checkout') + '<span class="key-word">Check out</span></button>'
			);
		if (c.state === 'mine')
			return (
				'<button class="key row-key state-key" type="button" data-rove="state" data-action="checkIn" data-path="' + esc(r.path) + '" data-key="' + esc(sk) + '"' + busyAttrs(sk) +
				' aria-label="Check in ' + esc(r.name) + '"' + tipAttr('checkInFile', { name: r.name }) + '>' + busyGlyph(sk, 'checkin') + '<span class="key-word">Check in</span></button>'
			);
		var found = findRow(r.fileId);
		if ((c.state === 'other' || c.state === 'myOtherComputer') && found && found.project.canTakeBack)
			return (
				'<button class="key row-key state-key" type="button" data-rove="state" data-action="askTakeBack" data-file-id="' + esc(r.fileId) + '" data-key="' + esc(sk) + '"' + busyAttrs(sk) +
				' aria-label="Force check in ' + esc(r.name) + '"' + tipAttr('forceFile', { name: r.name, holder: c.name || 'the person who has it' }) + '>' + busyGlyph(sk, 'takeback') + '<span class="key-word">Force check in</span></button>'
			);
		return '';
	}

	/* ---- My files ---- */

	/*
	 * My files: the files this computer has checked out, in every project (an archived one
	 * too, so they can always be checked in), one row each with its Open and Check in.
	 * Files that aren't in Armory are never a row each here (an unzip can make thousands):
	 * the notices say what became of them, and each sits in its folder in Team files.
	 */
	function myFilesHtml(v) {
		var files = v.myFiles || [];
		var html = '<section class="group top" aria-labelledby="mine-label" data-part="mine">';
		html += '<h2 class="section-label" id="mine-label"><span>My files</span>' + (files.length ? count(files.length, 'file', 'files') : '') + '</h2>';
		if (!files.length) {
			html += '<div class="empty-tile">' + icon('asm', 'empty-glyph') + '<div class="empty-words">';
			html += '<p>Nothing checked out. Files you check out show up here, each with its Check in.</p>';
			html += '<p class="empty-where">Your team\'s files are in <span class="mono-plate">' + esc(v.vaultRoot) + '</span></p>';
			html += '<button class="key" type="button" data-action="openVault" data-key="empty-vault"' + tipAttr('emptyVault', { root: v.vaultRoot }) + '>' + icon('folder') + '<span>Open Armory folder</span></button>';
			html += '</div></div>';
			return html + '</section>';
		}
		// More than one: the keys for all of them, first, where they are always in sight.
		var mineIn = files.filter(function (f) {
			return checkoutOf(f).state === 'mine';
		}).length;
		if (files.length > 1) {
			html += '<div class="folder-keys mine-keys" role="group" aria-label="All my files">';
			html += key({ action: 'mineCheckIn', key: 'mk-in', cls: 'tool keep-word', glyph: 'checkin', word: mineIn ? 'Check in my ' + plural(mineIn, 'file', 'files') : 'Check in my files', tip: tipText('mineIn', { count: mineIn }), disabled: !mineIn });
			html += key({ action: 'askUndoMine', key: 'mk-undo', cls: 'tool keep-word', glyph: 'undo', word: mineIn ? 'Undo my ' + plural(mineIn, 'check out', 'check outs') : 'Undo my check outs', tip: tipText('mineUndo', { count: mineIn }), disabled: !mineIn });
			html += '</div>';
		}
		// A long list scrolls in a box of its own, so Team files (and its keys) stay right
		// under it: a student with 1,400 files checked out found no keys below them (0.3.1).
		var own = files.length > MINE_ROWS;
		html += '<div class="list-well mine-well' + (own ? ' mine-scroll' : '') + '" id="mine-well"' + (own ? ' data-scroll-own="true"' : '') + '>' + registerList({
			id: 'vl-mine',
			label: 'My files',
			items: files.map(function (f) {
				return { kind: 'mine', file: f };
			}),
			key: function (x) {
				return 'mine:' + (x.file.fileId || x.file.path);
			},
			row: mineRow,
			scrollEl: own
				? function () {
						return document.getElementById('mine-well');
					}
				: homeScroller
		}) + '</div>';
		return html + '</section>';
	}

	// How many My files rows show before the list scrolls in its own box.
	var MINE_ROWS = 6;

	/** Every project folder with a file of mine in it: Check in all and Undo all send these
	 *  (the host takes only the files this computer has checked out under them). */
	function mineFolders(v) {
		var tops = {};
		(v.myFiles || []).forEach(function (f) {
			if (checkoutOf(f).state === 'mine') tops[String(f.path).split('/')[0]] = true;
		});
		return Object.keys(tops);
	}

	function mineRow(x, i, active) {
		var f = x.file;
		var k = 'mine:' + (f.fileId || f.path);
		var found = findRow(f.fileId);
		var r = found ? found.row : { name: f.name, status: f.status, changed: false, checkout: f.checkout, updatedBy: null };
		var extra = '';
		if (checkoutOf(f).state === 'mine')
			extra +=
				'<button class="key row-key state-key" type="button" data-rove="in" data-action="checkIn" data-path="' + esc(f.path) + '" data-key="in-' + esc(k) + '"' + busyAttrs('in-' + k) +
				' aria-label="Check in ' + esc(f.name) + '"' + tipAttr('checkInFile', { name: f.name }) + '>' + busyGlyph('in-' + k, 'checkin') + '<span class="key-word">Check in</span></button>';
		extra += openKey(f.path, f.name, k, checkoutOf(f));
		return rowHtml({
			i: i,
			vkey: k,
			active: active,
			hit: f.fileId ? { action: 'openFile', fileId: f.fileId, tip: tipText('fileRow', { name: f.name }) } : { action: 'showInFolder', path: f.path, tip: tipText('localRow', { name: f.name }) },
			k: k,
			name: f.name,
			line: pendingHtml(f) + checkoutMark(checkoutOf(f)) + statusChip(f.status, r.changed) + kindChip(f.name) + '<span class="row-meta">' + esc(f.note || whereIs(f.path)) + '</span>',
			extra: extra,
			thumb: thumbAddress(found ? found.row : f),
			go: f.fileId ? 'chev-right' : 'folder-go'
		});
	}

	/* ---- Team files: the browser ---- */

	/** Team files: two-line project tabs (the name, then how many files), then the open
	 *  project's card: where you are (Project › Folder › Subfolder), the folder's keys, and
	 *  its folders and files, every file with who has it checked out. Files dragged in from
	 *  File Explorer drop into the open folder. */
	// The projects under their classes, or null when they are not grouped (few projects, a
	// search, or no project follows a class). Classes in natural order ("Block 2" before
	// "Block 10"), each class's projects as the list had them, no class last.
	function projectGroups(projects, wanted) {
		if (!wanted || !projects.some(function (p) { return p.className; })) return null;
		var byId = {}, groups = [], other = { name: 'Other projects', projects: [] };
		projects.forEach(function (p) {
			if (!p.className) { other.projects.push(p); return; }
			var id = p.classId || p.className;
			if (!byId[id]) groups.push(byId[id] = { name: p.className, projects: [] });
			byId[id].projects.push(p);
		});
		groups.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); });
		if (other.projects.length) groups.push(other);
		return groups;
	}

	function browserHtml(v) {
		var projects = v.projects || [];
		var html = '<section class="group top browser-group" aria-labelledby="proj-label" data-part="browser">';
		html += '<h2 class="section-label" id="proj-label">Team files</h2>';
		var place = browserPlace();
		if (!place) {
			// 0.4.2: while Armory's folder waits to be fixed, no engine runs and no project shows.
			var waitingForFix = (v.notices || []).some(function (n) {
				return n.kind === 'vaultRoot';
			});
			html += '<p class="group-help">' + (waitingForFix ? 'Your team\'s files show here again once Armory\'s folder is fixed.' : 'You\'re not in any projects yet. Ask your teacher or CAD lead to add you.') + '</p>';
			return html + '</section>';
		}
		// 0.6.2 (note c07dae36): a teacher in every class project gets a box to find one, and
		// archived projects fold away at the end. The open project always stays in sight.
		var many = projects.length > PROJECTS_BEFORE_FIND;
		var findText = many ? ui.projectFind.trim().toLowerCase() : '';
		var archivedCount = projects.filter(function (p) { return p.archived && p.id !== place.project.id; }).length;
		var shownProjects = projects.filter(function (p) {
			if (p.id === place.project.id) return true;
			if (findText) return p.name.toLowerCase().indexOf(findText) >= 0 || (p.className || '').toLowerCase().indexOf(findText) >= 0;
			return !(many && p.archived && !ui.showArchived);
		});
		if (many) {
			html += '<div class="project-find"><label class="label" for="project-find">Find a project</label>' +
				'<input class="field" id="project-find" data-key="project-find" type="search" value="' + esc(ui.projectFind) + '" placeholder="Class, team or project name" autocomplete="off" spellcheck="false"' +
				' data-tip="Show only the projects whose name has these letters. The project you have open stays."></div>';
		}
		function padHtml(p) {
			var on = p.id === place.project.id;
			var pi = ui.index.projects[p.id];
			return '<button class="pad project-pad" type="button" role="tab" id="tab-' + esc(p.id) + '" aria-selected="' + on + '" aria-controls="project-panel"' +
				' data-action="project" data-project="' + esc(p.id) + '" data-key="tab-' + esc(p.id) + '"' +
				tipAttr('tab', { name: p.name, archived: p.archived, newer: p.newerThanPinCount || 0, year: p.pinnedRelease }) + '>' +
				'<span class="pad-name">' + esc(p.name) + '</span><span class="pad-sub">' + esc(p.archived ? 'Archived' : plural(pi.under[''] || 0, 'file', 'files')) + '</span></button>';
		}
		// 0.6.5 (note c07dae36, idea-app 0478): with many projects, each class's projects sit
		// under its name, in class order, and projects that follow no class come last. A search
		// shows one flat list (it matches a class name too).
		var groups = projectGroups(shownProjects, many && !findText);
		if (!groups) html += '<div class="pads" role="tablist" aria-labelledby="proj-label">' + shownProjects.map(padHtml).join('') + '</div>';
		else groups.forEach(function (g, i) {
			var id = 'proj-group-' + i;
			html += '<p class="label pad-group-label" id="' + id + '">' + esc(g.name) + '</p>' +
				'<div class="pads" role="tablist" aria-labelledby="proj-label ' + id + '">' + g.projects.map(padHtml).join('') + '</div>';
		});
		if (many && findText && shownProjects.length === 1 && !(place.project.name.toLowerCase().indexOf(findText) >= 0))
			html += '<p class="group-help">No other project has that in its name.</p>';
		if (many && !findText && archivedCount)
			html += '<div class="folder-keys">' + key({ action: 'showArchived', key: 'show-archived', word: ui.showArchived ? 'Hide archived projects' : 'Show ' + plural(archivedCount, 'archived project', 'archived projects'),
				tip: 'Old projects do not change now. Their files stay on this computer.' }) + '</div>';
		var p = place.project;
		if (p.archived) {
			// Check outs are kept when a project is archived (D8): say how many are mine and
			// where to check them in (My files lists them).
			var held = rowsUnder(place.pi, '').filter(function (r) {
				return checkoutOf(r).state === 'mine';
			}).length;
			html +=
				'<div class="panel archived-note" id="project-panel" role="tabpanel" aria-labelledby="tab-' + esc(p.id) + '">' + icon('archive', 'archived-glyph') +
				'<div><p class="archived-line">Archived. It no longer updates.</p>' +
				'<p class="group-help">' + esc(p.name) + '\'s folder stays on this computer just as it is. A teacher can bring the project back on ideabosco.com.</p>' +
				(held
					? '<p class="group-help archived-held">' + esc(glue('You still have ' + plural(held, 'file', 'files') + ' checked out in it. Check ' + (held === 1 ? 'it' : 'them') + ' in from My files.')) + '</p>'
					: '') +
				'</div></div>';
			return html + '</section>';
		}
		var pi = place.pi;
		var folder = place.folder;
		html += '<div class="list-well project-card browser" id="project-panel" role="tabpanel" aria-labelledby="tab-' + esc(p.id) + '" data-drop="true">';
		html += '<div class="browser-head">' + crumbsHtml(p, pi, folder) + folderKeysHtml(p, pi, folder) + '</div>';
		html += '<p class="group-help upload-help" data-part="upload-help"><strong>How do I upload my part?</strong> Click Add files and choose your part. Armory copies it here and shares it with your team.</p>';
		html += fileSearchHtml(pi, folder);
		// The cue lies over the list only, so where you are and the folder's keys stay in sight.
		html += '<div class="browser-body">';
		html += '<div class="drop-cue" aria-hidden="true"><span class="drop-word">' + icon('addfile') + '<span>' + esc('Drop to add to ' + crumbWords(p, folder)) + '</span></span></div>';
		var items = browserItems(pi, folder);
		if (ui.compactFolders && p.canTakeBack && !fileSearchActive()) {
			var folders = items.filter(function (x) { return x.kind === 'folder'; });
			items = items.filter(function (x) { return x.kind !== 'folder'; });
			if (folders.length) html += registerList({ id: 'vl-folders', cls: 'compact-folders', label: 'Folders in ' + crumbWords(p, folder), items: folders,
				key: function (x) { return 'dir:' + x.path; }, row: browserRow, scrollEl: homeScroller });
		}
		if (!items.length && !(folders && folders.length)) html += '<p class="group-help browser-empty">' + (fileSearchActive()
			? 'No files match. Clear the search, turn off a quick filter, choose All types, or open a folder above this one.'
			: 'This folder is empty. Add files, or drag them here from File Explorer.') + '</p>';
		else
			html += listHeadHtml(pi, folder) + registerList({
				id: 'vl-browser',
				cls: ui.fileLayout === 'tiles' ? 'file-tiles' : '',
				label: 'In ' + crumbWords(p, folder),
				items: items,
				key: function (x) {
					return x.kind === 'folder' ? 'dir:' + x.path : x.row.fileId || 'local:' + x.row.path;
				},
				row: browserRow,
				scrollEl: homeScroller
			});
		html += '</div></div>';
		return html + '</section>';
	}

	/** "Robot 2027 › Drivetrain › Gears". */
	function crumbWords(p, folder) {
		return [p.name].concat(folder ? folder.split('/') : []).join(' \u203a ');
	}

	function crumbsHtml(p, pi, folder) {
		var parts = folder ? folder.split('/') : [];
		var html = '<nav class="crumbs" aria-label="Where you are"><ol>';
		var steps = [{ path: '', name: p.name }];
		parts.forEach(function (part, i) {
			steps.push({ path: parts.slice(0, i + 1).join('/'), name: part });
		});
		steps.forEach(function (s, i) {
			var last = i === steps.length - 1;
			html += '<li data-move-folder="' + esc(s.path) + '">' + (i ? '<span class="crumb-sep" aria-hidden="true">\u203a</span>' : '');
			html += last
				? '<span class="crumb-here" aria-current="location">' + icon('folder') + '<span>' + esc(s.name) + '</span></span>'
				: '<button class="textlink crumb" type="button" data-action="folder" data-folder="' + esc(s.path) + '" data-key="crumb-' + esc(s.path) + '"' + tipAttr('crumb', { name: s.name }) + '>' + esc(s.name) + '</button>';
			html += '</li>';
		});
		return html + '</ol></nav>';
	}

	/** The open folder's keys. The project's own top folder can't be renamed or deleted
	 *  here (project names are changed on ideabosco.com). Check out this folder and Check in
	 *  this folder take the folders inside too, and Check out asks first, with the count. */
	function folderKeysHtml(p, pi, folder) {
		var rows = rowsUnder(pi, folder);
		var inArmory = 0;
		var canOut = 0;
		var canIn = 0;
		var held = 0;
		rows.forEach(function (r) {
			var st = checkoutOf(r).state;
			if (r.fileId) inArmory++;
			if (r.fileId && st === 'available') canOut++;
			if (st === 'mine') canIn++;
			if (r.fileId && (st === 'other' || st === 'myOtherComputer')) held++;
		});
		var name = folder ? folder.split('/').pop() : p.name;
		var inside = (pi.children[folder] || []).length ? ' and the folders in it' : '';
		var html = '<div class="folder-keys" role="group" aria-label="' + esc('Folder ' + name) + '">';
		html += key({ action: 'askNewFolder', key: 'fk-new', cls: 'tool', glyph: 'newfolder', word: 'New folder', tip: tipText('newFolder', { name: name }) });
		html += key({ action: 'addFiles', key: 'fk-add', cls: 'tool keep-word', glyph: 'addfile', word: 'Add files', tip: tipText('addFiles', { name: name }) });
		if (folder) {
			html += key({ action: 'askRenameFolder', key: 'fk-rename', cls: 'tool', glyph: 'rename', word: 'Rename folder', tip: tipText('renameFolder', { name: name }) });
			html += key({ action: 'askDeleteFolder', key: 'fk-delete', cls: 'tool', glyph: 'trash', word: 'Delete folder', tip: tipText('deleteFolder', { name: name }) });
		}
		// The whole folder, with the folders in it (N9: the key says "this folder"; how many is
		// in its tip and in the question Check out asks first).
		html += key({ action: 'askCheckOutAll', key: 'fk-out', cls: 'tool keep-word', glyph: 'checkout', word: 'Check out this folder', tip: tipText('folderOut', { count: canOut, files: inArmory, name: name, inside: inside }), disabled: !canOut });
		html += key({ action: 'folderCheckIn', key: 'fk-in', cls: 'tool keep-word', glyph: 'checkin', word: 'Check in this folder', tip: tipText('folderIn', { count: canIn, name: name, inside: inside }), disabled: !canIn });
		// A mentor or CAD lead can check in, for everyone, every file someone else has here.
		if (p.canTakeBack)
			html += key({ action: 'askForceAll', key: 'fk-force', cls: 'tool keep-word', glyph: 'takeback', word: 'Force check in this folder', tip: tipText('folderForce', { count: held, name: name, inside: inside }), disabled: !held });
		return html + '</div>';
	}

	function fileSearchActive() {
		var s = ui.fileSearch;
		return !!(s.applied.trim() || s.checkout || s.changed || s.type);
	}

	function readFileView(v) {
		ui.fileLayout = 'list'; ui.compactFolders = false; ui.fileOrder = 'name'; clearMoveDrag();
		try {
			var saved = JSON.parse(localStorage.getItem('armory.fileView.v1:' + encodeURIComponent(studentKey(v))) || '{}');
			if (saved.layout === 'tiles') ui.fileLayout = 'tiles';
			ui.compactFolders = saved.compact === true;
			// 0.6.1: the sort is each student's too.
			if (FILE_ORDERS.some(function (o) { return o[0] === saved.order; })) ui.fileOrder = saved.order;
		} catch (_) { /* The view still works when storage is unavailable. */ }
	}
	function saveFileView() {
		try { localStorage.setItem('armory.fileView.v1:' + encodeURIComponent(studentKey(ui.view)), JSON.stringify({ layout: ui.fileLayout, compact: ui.compactFolders, order: ui.fileOrder })); }
		catch (_) { /* Keep this session's choice. */ }
	}

	function resetFileSearch() {
		clearTimeout(ui.fileSearch.timer);
		ui.fileSearch = { text: '', applied: '', checkout: 0, changed: false, type: 0, timer: 0 };
	}

	/** Prepare once per inventory and folder; subsequent renders reuse the matches. */
	function fileSearchResult(pi, folder) {
		var s = ui.fileSearch;
		var cache = pi.fileSearch;
		if (!cache || cache.folder !== folder) {
			var rows = [];
			Object.keys(pi.folders).forEach(function (path) {
				if (!folder || path === folder || path.indexOf(folder + '/') === 0)
					(pi.folders[path].files || []).forEach(function (r) { rows.push(r); });
			});
			rows.sort(function (a, b) { return byName(a.path, b.path); });
			cache = pi.fileSearch = { folder: folder, rows: rows, index: fileSearch.create(rows.map(function (r) {
				var state = checkoutOf(r).state;
				return { name: r.name, path: r.path, checkout: state, changed: !!r.changed || r.status === 'changed' };
			})), key: null, matches: [] };
		}
		var cacheKey = JSON.stringify([s.applied, s.checkout, s.changed, s.type]);
		if (cache.key !== cacheKey) {
			cache.key = cacheKey;
			cache.matches = cache.index.filter({ text: s.applied, checkout: s.checkout, changed: s.changed, type: s.type })
				.map(function (i) { return cache.rows[i]; });
		}
		return cache.matches;
	}

	function fileSearchHtml(pi, folder) {
		var s = ui.fileSearch;
		var total = pi.under[folder] || 0;
		var shown = fileSearchActive() ? fileSearchResult(pi, folder).length : total;
		var html = '<div class="group" data-part="file-search">';
		// 0.6.2: one row for finding, filtering, sorting and the view (notes 0cb0f0e4, c3d71c7e).
		html += '<div class="file-order-fields"><div class="file-find"><div class="file-find-head"><label class="label" for="file-search">Search files</label>';
		html += '<span class="label" id="file-search-count" role="status" aria-live="polite">' + num(shown) + ' of ' + num(total) + ' files</span></div>';
		html += '<input class="field" id="file-search" data-key="file-search" type="search" value="' + esc(s.text) + '" placeholder="Part of a name or folder" autocomplete="off" spellcheck="false"' + tipAttr('fileSearch') + '>';
		html += '</div>';
		html += '<div><label class="label" for="file-search-type">File type</label><select class="field" id="file-search-type" data-key="file-search-type">';
		['All types', 'Part', 'Assembly', 'Drawing', 'Other'].forEach(function (name, i) {
			html += '<option value="' + i + '"' + (s.type === i ? ' selected' : '') + '>' + name + '</option>';
		});
		html += '</select></div><div class="file-sort"><label class="label" for="file-order">Sort files</label><select class="field" id="file-order" data-key="file-order" data-tip="Sort by name, by when a file was last saved to Armory, or by file type. Folders stay first.">';
		FILE_ORDERS.forEach(function (choice) {
			html += '<option value="' + choice[0] + '"' + (ui.fileOrder === choice[0] ? ' selected' : '') + '>' + choice[1] + '</option>';
		});
		html += '</select></div><div class="file-view" role="group" aria-label="View files">';
		['list', 'tiles'].forEach(function (mode) {
			html += '<button class="key tool keep-word" type="button" data-action="fileLayout" data-layout="' + mode + '" data-key="layout-' + mode + '" aria-pressed="' + (ui.fileLayout === mode) + '" data-tip="Show files as ' + mode + '.">' + (mode === 'list' ? 'List' : 'Tiles') + '</button>';
		});
		html += '</div></div><div class="folder-keys" role="group" aria-label="Quick filters">';
		[['searchMe', 'Checked out by me', !!(s.checkout & 1)], ['searchOthers', 'Checked out by others', !!(s.checkout & 2)], ['searchChanged', 'Changed locally', s.changed]].forEach(function (f) {
			html += '<button class="key tool keep-word" type="button" data-action="' + f[0] + '" data-key="' + f[0] + '" aria-pressed="' + f[2] + '"' + tipAttr(f[0]) + '>' + f[1] + '</button>';
		});
		if (pi.project.canTakeBack) html += '<button class="key tool keep-word" type="button" data-action="compactFolders" data-key="compact-folders" aria-pressed="' + ui.compactFolders + '" data-tip="Fit folders in short rows. Every folder stays here, even an empty one.">Condense folders</button>';
		html += key({ action: 'searchClear', key: 'search-clear', word: 'Clear search', tip: tipText('searchClear') });
		html += key({ action: 'searchReset', key: 'search-reset', word: 'Reset filters', tip: tipText('searchReset') });
		html += '</div>';
		return html + '</div>';
	}

	function applyFileSearch() {
		clearTimeout(ui.fileSearch.timer);
		ui.fileSearch.applied = ui.fileSearch.text;
		clearPicked();
		ui.vrange['vl-browser'] = null;
		ui.active['vl-browser'] = null;
		render();
		var input = document.getElementById('file-search');
		if (input && input.value !== ui.fileSearch.text) input.value = ui.fileSearch.text;
		var type = document.getElementById('file-search-type');
		if (type) type.value = String(ui.fileSearch.type);
	}

	// A view's index is immutable until the next host view. Reuse its sorted rows
	// while rendering or scrolling that view, including the search result array.
	function orderedFiles(pi, rows) {
		var cached = pi.orderedFiles;
		if (!cached || cached.source !== rows || cached.order !== ui.fileOrder)
			cached = pi.orderedFiles = { source: rows, order: ui.fileOrder, rows: window.ArmoryFileOrder(rows, ui.fileOrder, typeGroup) };
		return cached.rows;
	}

	/** The open folder's rows, or flat matching files from its subtree. */
	function browserItems(pi, folder) {
		if (fileSearchActive()) return orderedFiles(pi, fileSearchResult(pi, folder)).map(function (r) { return { kind: 'file', row: r }; });
		var out = [];
		(pi.children[folder] || []).forEach(function (path) {
			out.push({ kind: 'folder', path: path, name: pi.folders[path].name, files: pi.under[path] || 0, folders: (pi.children[path] || []).length });
		});
		var files = orderedFiles(pi, pi.folders[folder].files || []);
		files.forEach(function (r) {
			out.push({ kind: 'file', row: r });
		});
		return out;
	}

	function browserRow(x, i, active) {
		if (x.kind === 'folder') {
			var fk = 'dir:' + x.path;
			var what = x.files || x.folders ? metaLine([x.files ? plural(x.files, 'file', 'files') : '', x.folders ? plural(x.folders, 'folder', 'folders') : '']) : 'Empty';
			return rowHtml({
				i: i,
				vkey: fk,
				cls: 'folder-item',
				dropFolder: x.path,
				active: active,
				select: null,
				hit: { action: 'folder', folder: x.path, tip: tipText('folderRow', { name: x.name }) },
				k: fk,
				name: x.name,
				glyph: 'folder',
				line: '<span class="row-meta">' + esc(what) + '</span>',
				go: 'chev-right'
			});
		}
		var r = x.row;
		var k = r.fileId || 'local:' + r.path;
		var picked = !!ui.selected[r.path];
		// The pick key always draws its box, empty or ticked, so it reads as a checkbox.
		var selectKey = r.fileId
			? '<button class="key sel-key" type="button" role="checkbox" data-rove="sel" aria-checked="' + picked + '" data-action="select" data-path="' + esc(r.path) + '" data-key="sel-' + esc(k) + '" aria-label="Select ' + esc(r.name) + '"' +
			  tipAttr('pick', { name: r.name }) + '>' +
			  '<span class="sel-box" aria-hidden="true">' + icon('check') + '</span></button>'
			: null;
		return rowHtml({
			i: i,
			vkey: k,
			dragFile: r.fileId ? r.path : null,
			active: active,
			select: selectKey,
			hit: r.fileId ? { action: 'openFile', fileId: r.fileId, tip: tipText('fileRow', { name: r.name }) } : { action: 'showInFolder', path: r.path, tip: tipText('localRow', { name: r.name }) },
			k: k,
			name: r.name,
			line: fileLine(r) + (fileSearchActive() ? '<span class="row-meta">' + esc(whereIs(r.path)) + '</span>' : ''),
			// The state key first, so Open keeps one column down the list. A file that isn't on this
			// computer (not here yet, or no first version) has nothing to open.
			extra: stateKey(r, k) + (r.status === 'notOnThisComputer' || r.status === 'noVersion' ? '' : openKey(r.path, r.name, k, checkoutOf(r))),
			thumb: thumbAddress(r),
			go: r.fileId ? 'chev-right' : 'folder-go'
		});
	}

	/* ---- Picking files ---- */

	function pickedRows() {
		var out = [];
		Object.keys(ui.selected).forEach(function (path) {
			var hit = ui.index.byPath[path];
			if (hit && hit.row.fileId) out.push(hit);
		});
		return out;
	}

	/** While files are picked, one bar at the top of the column (it stays in sight as
	 *  the column scrolls) says how many and offers what fits them. */
	function selectionBarHtml(v) {
		var picked = pickedRows();
		if (!picked.length) return '';
		var lead = picked.some(function (h) {
			return h.project.canTakeBack;
		});
		// One wrapping row: the count, what fits the selected files, then Clear. A narrow
		// window puts Clear beside the count and the file keys on the lines under them.
		var html = '<div class="sel-bar panel" role="region" aria-label="Selected files" data-part="sel">';
		html += '<p class="sel-count" role="status"><span class="avatar" data-tone="ok" aria-hidden="true">' + icon('check') + '</span>' + esc(num(picked.length) + ' selected') + '</p>';
		var out = picked.filter(function (h) { return checkoutOf(h.row).state === 'available'; }).length;
		var mine = picked.filter(function (h) { return checkoutOf(h.row).state === 'mine'; }).length;
		var held = picked.filter(function (h) { var st = checkoutOf(h.row).state; return st === 'other' || st === 'myOtherComputer'; }).length;
		html += key({ action: 'selCheckOut', key: 'sel-out', cls: 'tool', glyph: 'checkout', word: 'Check out', tip: tipText('selOut', { count: out }), disabled: !out });
		html += key({ action: 'selCheckIn', key: 'sel-in', cls: 'tool', glyph: 'checkin', word: 'Check in', tip: tipText('selIn', { count: mine }), disabled: !mine });
		html += key({ action: 'selUndo', key: 'sel-undo', cls: 'tool', glyph: 'undo', word: 'Undo check out', tip: tipText('selUndo', { count: mine }), disabled: !mine });
		if (lead) html += key({ action: 'askTakeBackPicked', key: 'sel-take', cls: 'tool', glyph: 'takeback', word: 'Force check in', tip: tipText('selForce', { count: held }), disabled: !held });
		// Every file of the folder, once some are picked (N9: picking 5,000 needed click, End, Shift-click).
		var every = folderFiles().length;
		if (every > picked.length) html += key({ action: 'selectAll', key: 'sel-every', cls: 'tool', glyph: 'check', word: 'Select all ' + num(every), tip: tipText('selEvery', { count: every }) });
		html += key({ action: 'selClear', key: 'sel-clear', cls: 'tool sel-clear', word: 'Clear', tip: tipText('selClear') });
		html += '<span class="sel-break" aria-hidden="true"></span>';
		return html + '</div>';
	}

	/** Pickable files in the open list: matching descendants too while filtering. */
	function folderFiles() {
		var place = browserPlace();
		if (!place || place.project.archived) return [];
		return (fileSearchActive() ? fileSearchResult(place.pi, place.folder) : place.pi.folders[place.folder].files || [])
			.filter(function (r) {
				return r.fileId;
			})
			.map(function (r) {
				return r.path;
			});
	}

	/** One box picks the list's files, with how many files that is. */
	function listHeadHtml(pi, folder) {
		var files = (fileSearchActive() ? fileSearchResult(pi, folder) : pi.folders[folder].files || []).filter(function (r) {
			return r.fileId;
		});
		if (!files.length) return '';
		var picked = files.filter(function (r) {
			return ui.selected[r.path];
		}).length;
		var state = !picked ? 'false' : picked === files.length ? 'true' : 'mixed';
		return (
			'<div class="list-head">' +
			'<button class="key sel-key sel-all" type="button" role="checkbox" aria-checked="' + state + '" data-action="selectAll" data-key="sel-all" aria-labelledby="sel-all-word"' +
			tipAttr(fileSearchActive() ? 'selectMatching' : 'selectAll', { count: files.length, all: state === 'true' }) + '>' +
			'<span class="sel-box" aria-hidden="true">' + icon(state === 'mixed' ? 'dash' : 'check') + '</span></button>' +
			'<span class="list-head-word" id="sel-all-word">' + (fileSearchActive() ? 'Select all matching files' : 'Select all in this folder') + '</span>' +
			'<span class="list-head-count">' + esc(plural(files.length, 'file', 'files')) + '</span>' +
			'</div>'
		);
	}

	function setPicked(path, on) {
		if (on) ui.selected[path] = true;
		else delete ui.selected[path];
	}

	function clearPicked() {
		ui.selected = {};
		ui.anchor = null;
	}

	/** A click on a pick key; with Shift, every file from the last one picked to here. */
	function togglePick(path, range) {
		var place = browserPlace();
		var files = browserItems(place.pi, place.folder)
			.filter(function (x) {
				return x.kind === 'file' && x.row.fileId;
			})
			.map(function (x) {
				return x.row.path;
			});
		var on = !ui.selected[path];
		if (range && ui.anchor && files.indexOf(ui.anchor) >= 0) {
			var a = files.indexOf(ui.anchor);
			var b = files.indexOf(path);
			for (var i = Math.min(a, b); i <= Math.max(a, b); i++) setPicked(files[i], true);
		} else setPicked(path, on);
		ui.anchor = path;
		render();
	}

	/* ---- File detail ---- */

	/** The detail with the newest state from the view laid over it. */
	function currentDetail() {
		var d = ui.detail;
		var found = findRow(d.fileId);
		if (!found) return d;
		var out = {};
		for (var k in d) out[k] = d[k];
		out.status = found.row.status;
		out.checkout = found.row.checkout;
		out.changed = found.row.changed;
		out.releaseNotChecked = found.row.releaseNotChecked;
		out.canTakeBack = d.canTakeBack || found.project.canTakeBack;
		if (found.row.savedRelease != null) out.savedRelease = found.row.savedRelease;
		out.newerThanPin = !!found.row.newerThanPin;
		out.pinnedRelease = found.project.pinnedRelease || null;
		return out;
	}

	/** What the file's display says (readout, tone, a line and a sentence). */
	function detailWords(d) {
		var c = d.checkout || { state: 'available', label: 'Available' };
		if (c.state === 'mine')
			return {
				readout: 'Checked out by you',
				tone: 'ok',
				line: d.changed || d.status === 'changed' ? 'You have changes that aren\'t checked in' : 'Checked out by you',
				meta: d.changed || d.status === 'changed' ? 'Each save is kept safe. Check in to share your changes with the team.' : 'Save in SolidWorks as often as you like. Check in to share your changes with the team.'
			};
		if (c.state === 'myOtherComputer')
			return { readout: 'On your other computer', tone: 'look', line: c.label, meta: 'Check it in on ' + c.device + ' first, then check it out here.' };
		if (c.state === 'other')
			return { readout: 'Checked out', tone: 'look', line: c.label, meta: 'You can open it to look, but you can\'t save changes. To change it, ask ' + firstName(c.name) + ' to check it in.' };
		switch (d.status) {
			case 'newerWaiting':
				return { readout: 'Newer version waiting', tone: 'look', line: 'A newer version is waiting', meta: 'Close it in SolidWorks to get the newer version.' };
			case 'downloading':
				return { readout: 'Downloading', tone: 'ok', line: 'Downloading the newest version', meta: 'It\'s ready in a moment. You can keep working.' };
			case 'notOnThisComputer':
				return { readout: 'Not here yet', tone: 'off', line: 'Not on this computer yet', meta: 'Armory is getting it. It shows up in the folder soon.' };
			case 'keptCopy':
				return { readout: 'Your copy kept', tone: 'look', line: 'Your changes were kept as your own copy', meta: 'Your change is kept in its history. Nothing was lost.' };
			case 'noVersion':
				return { readout: 'No first version', tone: 'off', line: 'Added without its first version', meta: 'Its first version never reached Armory, so there is nothing to open yet. Put the file in this folder again to add it.' };
			default:
				return { readout: 'Available', tone: 'ok', line: 'Available', meta: 'Anyone can open it to look. Check it out to make changes.' };
		}
	}

	/** The file's keys, as its state allows: Open first, always the screen's primary. */
	function detailKeysHtml(d) {
		var c = d.checkout || { state: 'available' };
		var here = d.status !== 'notOnThisComputer';
		var html = '<div class="detail-act">';
		var about = { name: d.name, cad: isCad(d.name), holder: c.name || 'the person who has it' };
		if (here) html += key({ action: 'launch', key: 'd-open', cls: 'primary side-key', glyph: 'open', word: 'Open', path: d.path, tip: tipText('detailOpen', openTipOf(d.name, c)) });
		var keys = '';
		if (c.state === 'available' && d.fileId) {
			keys += key({ action: 'checkOut', key: 'd-checkout', cls: 'tool', glyph: 'checkout', word: 'Check out', path: d.path, tip: tipText('detailOut', about) });
			if (here) keys += key({ action: 'checkOutOpen', key: 'd-checkout-open', cls: 'tool', glyph: 'open', word: 'Check out and open', path: d.path, tip: tipText('detailOutOpen', about) });
		} else if (c.state === 'mine') {
			keys += key({ action: 'checkIn', key: 'd-checkin', cls: 'tool', glyph: 'checkin', word: 'Check in', path: d.path, tip: tipText('detailIn', about) });
			keys += key({ action: 'undoCheckOut', key: 'd-undo', cls: 'tool', glyph: 'undo', word: 'Undo check out', path: d.path, tip: tipText('detailUndo', about) });
		}
		if ((c.state === 'other' || c.state === 'myOtherComputer') && d.canTakeBack) keys += key({ action: 'askTakeBack', key: 'd-takeback', cls: 'tool', glyph: 'takeback', word: 'Force check in', fileId: d.fileId, tip: tipText('detailForce', about) });
		if (d.fileId && c.state === 'available') keys += key({ action: 'askTrashFile', key: 'd-trash', cls: 'tool', glyph: 'trash', word: 'Move to Trash', path: d.path, fileId: d.fileId, tip: 'Move this file to Trash for the team. Its old saves stay safe. Bring it back on the website within 30 days.' });
		if (keys) html += '<div class="detail-keys">' + keys + '</div>';
		var found = findRow(d.fileId);
		if (found && !found.project.archived && (c.state === 'available' || c.state === 'mine')) {
			var pi = ui.index.projects[found.project.id];
			html += '<div class="move-fields"><label class="label" for="move-folder">Move to folder</label><select class="field" id="move-folder" data-key="move-folder">';
			Object.keys(pi.folders).sort(byName).forEach(function (folder) {
				html += '<option value="' + esc(folder) + '"' + (folder === found.folder.path ? ' selected' : '') + '>' + esc(folder || found.project.name) + '</option>';
			});
			html += '</select>' + key({ action: 'moveFile', key: 'd-move', word: 'Move file', path: d.path, fileId: d.fileId, tip: 'Move this file to the folder you chose. Its history stays with it.' }) + '</div>';
		}
		html += '<button class="textlink" type="button" data-action="showInFolder" data-path="' + esc(d.path) + '" data-key="show-in-folder"' + tipAttr('showInFolder', about) + '>' + icon('folder') + '<span>Show in folder</span></button>';
		return html + '</div>';
	}

	function detailHtml(v) {
		var d = currentDetail();
		var w = detailWords(d);
		var me = myName(v);
		var html = '<article class="detail" aria-labelledby="detail-title">';
		html += titleBar(
			'h1',
			d.name,
			' id="detail-title" tabindex="-1" data-key="detail-title"',
			'<button class="key back-key" type="button" data-action="back" data-key="back" aria-label="Back to the previous place"' + tipAttr('back') + '>' + icon('chev-left') + '</button>'
		);
		html +=
			'<p class="title-sub">' + kindChip(d.name) + '<span class="meta-text">' + esc(whereIs(d.path)) + '</span>' +
			// The one place a release that couldn't be checked shows: a small tag, never a notice.
			(d.releaseNotChecked ? chip('SolidWorks year not checked', 'look', 'year-tag') : '') +
			// The SolidWorks year it was saved in, when Armory knows it (amber when newer than the project's).
			(d.savedRelease && !(d.releaseNotChecked && !d.newerThanPin)
				? d.newerThanPin
					? '<span class="chip lamp amber year-tag" data-tip="' + esc('Saved in SolidWorks ' + d.savedRelease + '.' + (d.pinnedRelease ? ' ' + d.project + ' uses SolidWorks ' + d.pinnedRelease + '.' : '')) + '">' + esc('Saved in SolidWorks ' + d.savedRelease) + '</span>'
					: '<span class="chip kind year-tag" data-tip="' + esc('Its version in Armory was saved in SolidWorks ' + d.savedRelease + '.') + '">' + esc('SolidWorks ' + d.savedRelease) + '</span>'
				: '') +
			'</p>';
		html += '<div class="detail-grid">';

		html += '<div class="detail-side">';
		var detailRow = findRow(d.fileId) ? findRow(d.fileId).row : d;
		var detailThumb = thumbAddress(detailRow);
		var detailMesh = meshAddress(detailRow);
		// 0.6.1: the picture is a key: it opens a bigger picture of the file. A part or assembly
		// with a 3D preview wears a 3D mark, and its bigger picture can turn.
		if (detailThumb && !thumbMissing(detailThumb))
			html += '<button class="detail-thumb" type="button" data-action="expandPicture" data-key="d-picture" data-path="' + esc(d.path) + '"' + (thumbsLoaded[detailThumb] ? ' data-thumb="on"' : '') +
				(detailMesh ? ' data-mesh="' + esc(detailMesh) + '"' : '') + (meshesHere[detailMesh] ? ' data-has3d="true"' : '') +
				' aria-label="' + esc('See a bigger picture of ' + leaf(d.path) + (meshesHere[detailMesh] ? ', or turn it in 3D' : '')) + '"' +
				tipAttr(meshesHere[detailMesh] ? 'expandPicture3d' : 'expandPicture') + '>' + thumbImg(detailThumb, true) +
				'<span class="detail-3d" aria-hidden="true">3D</span></button>';
		html += '<section class="display" data-tone="' + w.tone + '" aria-labelledby="holder-line">';
		html += '<p class="screen lcd"><span>' + esc(w.readout) + '</span></p>';
		html += '<h2 class="holder-line" id="holder-line">' + esc(glue(w.line)) + '</h2>';
		if (w.meta) html += '<p class="holder-meta">' + esc(w.meta) + '</p>';
		html += '</section>';
		html += detailKeysHtml(d);
		html += whoHtml(d);
		html += '</div>';

		html += '<section class="detail-main plate-recess" aria-labelledby="history-label"><div class="history-group brackets">';
		html += '<h2 class="section-label history-head" id="history-label"><span>History</span>' + (d.history ? count(d.history.length, 'entry', 'entries') : '') + '</h2>';
		if (window.ArmoryWords) html += window.ArmoryWords.line('version');
		if (!d.history) html += '<p class="hist-loading">Getting the history\u2026</p>';
		else {
			html += '<ol class="history-list list-well">';
			d.history.forEach(function (e) {
				html += historyEntry(e, me, d.fileId);
			});
			html += '</ol>';
		}
		html += '</div></section>';
		html += '</div></article>';
		return html;
	}

	/** Checked out: the person (initials, name, computer, how long, and how to reach
	 *  them), or that it is free. */
	function whoHtml(d) {
		var c = d.checkout || { state: 'available' };
		var html = '<section class="group top who-group" aria-labelledby="who-label"><h2 class="section-label" id="who-label">Checked out</h2>';
		html += '<div class="panel who-panel">';
		if (c.state !== 'available') {
			var isMe = c.state === 'mine' || c.state === 'myOtherComputer';
			html +=
				// Green only when it is checked out here; my other computer reads amber, as on its row.
				'<span class="avatar big" data-tone="' + (c.state === 'mine' ? 'ok' : 'look') + '" aria-hidden="true">' + esc(initials(c.name)) + '</span>' +
				'<div class="who-words"><p class="who-name">' + esc(isMe ? c.name + ' (you)' : c.name) + '</p>' +
				'<p class="who-where">' + esc(metaLine([c.device, c.since ? 'for ' + lasting(c.since) : ''])) + '</p>' +
				// Someone else's school email, so the student knows how to ask them.
				(!isMe && c.email ? '<p class="who-where who-email">' + esc(c.email) + '</p>' : '') +
				'</div>';
		} else {
			html +=
				'<span class="avatar big" data-tone="off" aria-hidden="true">' + icon('check') + '</span>' +
				'<div class="who-words"><p class="who-name">Available.</p><p class="who-where">Check it out to make changes.</p></div>';
		}
		return html + '</div></section>';
	}

	/** A history entry: who and when is the title (what a student scans for). A kept copy
	 *  is its own title and, when it is the student's, is marked YOUR COPY on a tinted
	 *  row; a routine one (HistoryEntryView.routine: saved while checked out, an earlier
	 *  save) is the ordinary record of work and keeps the neutral tone. A removal says so.
	 *  The size is in the tooltip, not the line. */
	function historyEntry(e, me, fileId) {
		// A save made while checked out is kept as a copy too, but it is the ordinary thing
		// (each save is backed up until the check in), so it reads like any other save. The
		// engine says which kept copies are routine; the page never guesses from the note.
		var saved = e.kind === 'keptCopy' && e.routine === true;
		var copy = e.kind === 'keptCopy' && !saved;
		var removed = e.kind === 'removed';
		var routine = saved || (e.kind === 'version' && /^(Checked in|Saved|Added to Armory)$/.test(e.note));
		var when = '<time datetime="' + esc(e.at) + '" data-tip="' + esc(fullTime(e.at)) + '">' + esc(agoWhole(e.at)) + '</time>';
		var mine = copy && me && (e.author.toLowerCase() === me.toLowerCase() || firstName(e.author).toLowerCase() === firstName(me).toLowerCase());
		var chips = '';
		if (e.isCurrent) chips += chip('Current', 'ok');
		if (copy) chips += chip(mine ? 'Your copy' : firstName(e.author) + '\'s copy', 'look');
		if (removed) chips += chip('Removed', 'off');
		if (e.releaseNotChecked) chips += chip('Year not checked', 'look');
		return (
			'<li class="hist"' + (mine ? ' data-mine="true"' : '') + (copy ? ' data-copy="true"' : '') + (removed ? ' data-removed="true"' : '') + (e.bytes ? ' data-tip="' + esc(bytes(e.bytes)) + '"' : '') + '>' +
			'<div class="hist-top"><span class="hist-title">' + (routine ? esc(e.author) + ' · ' + when : esc(e.note)) + '</span>' +
			(chips ? '<span class="hist-chips">' + chips + '</span>' : '') + '</div>' +
			'<div class="hist-meta">' + (routine ? esc(e.note) : esc(e.author) + ' · ' + when) + '</div>' +
			// A kept copy can be put back on this computer, checked out to the student (0.3.3, N4);
			// Armory refuses someone else's copy in one sentence.
			(e.kind === 'keptCopy' && fileId ? putBackKey(fileId, e) : '') +
			'</li>'
		);
	}

	function putBackKey(fileId, e) {
		var k = 'put-back-' + e.id;
		return (
			'<div class="hist-act"><button class="key tool" type="button" data-action="putBack" data-file-id="' + esc(fileId) + '" data-version="' + esc(e.id) + '" data-key="' + esc(k) + '"' +
			busyAttrs(k) + tipAttr('putBack') + '>' + busyGlyph(k, 'undo') + '<span class="key-word">Put back on this computer</span></button></div>'
		);
	}

	/* ---- Settings sheet ---- */

	function settingsHtml(v) {
		var s = v.settings;
		var themes = [
			['system', 'Match Windows', 'Follows Windows', 'themeSystem'],
			['idea', 'IDEA', 'Dark', 'themeIdea'],
			['spaceWhite', 'Space White', 'Light', 'themeSpaceWhite']
		];
		var html = titleBar('h2', 'Settings', ' id="settings-title"', null, '<button class="key" type="button" data-action="closeSettings" data-key="set-done"' + tipAttr('done') + '>Done</button>');

		html += '<section class="setting" aria-labelledby="set-root-label">';
		html += '<h3 class="section-label" id="set-root-label">Where your files are kept</h3>';
		html += '<div class="setting-row"><p class="path-plate" id="set-root-value">' + icon('folder') + '<span>' + esc(s.vaultRoot) + '</span></p>';
		if (!s.sharedComputer) html += '<button class="key" type="button" data-action="chooseVaultRoot" data-key="set-root" aria-describedby="set-root-label set-root-value"' + tipAttr('changeRoot') + '>Change</button>';
		html += '</div>';
		html += s.sharedComputer
			? '<p class="setting-help">Everyone who uses Armory on this computer works in this folder, one folder per project. Work someone leaves waiting stays theirs: it opens read-only for the next person.</p>'
			: '<p class="setting-help">Armory keeps a copy of your team\'s files in this folder. Most people never change it.</p>';
		html += '</section>';

		html += '<section class="setting" aria-labelledby="set-start-label">';
		html += '<h3 class="section-label" id="set-start-label">Start Armory when I sign in</h3>';
		html +=
			'<button class="switch" type="button" data-action="toggleStart" data-key="set-start" aria-pressed="' + !!s.startAtSignIn + '" aria-labelledby="set-start-label set-start-word"' + tipAttr('startSwitch', { on: !!s.startAtSignIn }) + '>' +
			'<span class="ts-glyph" aria-hidden="true"></span><span class="ts-word" id="set-start-word">' + (s.startAtSignIn ? 'On' : 'Off') + '</span></button>';
		html += '<p class="setting-help">When this is on, Armory opens by itself when you sign in to Windows, so your work always reaches the team.</p>';
		html += '</section>';

		html += '<section class="setting" aria-labelledby="set-theme-label">';
		html += '<h3 class="section-label" id="set-theme-label">Theme</h3>';
		html += '<div class="segmented" role="group" aria-labelledby="set-theme-label">';
		themes.forEach(function (t) {
			html +=
				'<button class="pad seg" type="button" data-action="theme" data-value="' + t[0] + '" data-key="set-theme-' + t[0] + '" aria-pressed="' + ((ui.themeWanted || s.theme) === t[0]) + '"' + tipAttr(t[3]) + '>' +
				'<span class="swatch" data-swatch="' + t[0] + '" aria-hidden="true"></span>' +
				'<span class="seg-words"><span class="seg-name">' + esc(t[1]) + '</span><span class="seg-sub">' + esc(t[2]) + '</span></span></button>';
		});
		html += '</div></section>';

		// Armory's status on file icons in File Explorer (the badges): what Windows does with
		// them on this computer, and Turn on when they are not installed or a file is missing.
		var b = s.badges;
		if (b) {
			html += '<section class="setting" aria-labelledby="set-badges-label">';
			html += '<h3 class="section-label" id="set-badges-label">Status on file icons</h3>';
			html += '<div class="setting-row"><p class="setting-state" id="set-badges-value">' + icon(b.state === 'on' ? 'check' : 'note') + '<span>' + esc(b.line) + '</span></p>';
			if (b.state === 'off' || b.state === 'broken')
				html += '<button class="key" type="button" data-action="turnOnBadges" data-key="set-badges" aria-describedby="set-badges-label set-badges-value"' + tipAttr('turnOnBadges') + '>Turn on</button>';
			html += '</div>';
			html += '<p class="setting-help">Badges on your files in File Explorer show at a glance which ones you have checked out, which someone else has, and which need you.</p>';
			html += '</section>';
		}
		html += settingsSolidWorksHtml(v);
		html += sharedSettingsHtml(v);
		html += settingsAboutHtml(s.about);
		html += '<section class="setting" aria-labelledby="set-tutorial-label"><h3 class="section-label" id="set-tutorial-label">Getting started</h3>';
		html += '<button class="key" type="button" data-action="showTutorial" data-key="set-tutorial" data-tip="Walk through Armory again with a safe practice file.">Show me again</button></section>';
		if (window.ArmoryWords) html += '<section class="setting" aria-labelledby="set-words-label"><h3 class="section-label" id="set-words-label">Words to know</h3>' + window.ArmoryWords.all() + '</section>';

		// Something wrong: a person's own report, and the folder of saved reports to hand over by hand.
		html += '<section class="setting" aria-labelledby="set-report-label">';
		html += '<h3 class="section-label" id="set-report-label">Something not working?</h3>';
		html += '<div class="setting-row">';
		html += '<button class="key" type="button" data-action="askReport" data-key="set-report" aria-haspopup="dialog"' + tipAttr('report') + '>Report a problem</button>';
		html += '<button class="key" type="button" data-action="askFeedback" data-key="set-feedback" aria-haspopup="dialog"' + tipAttr('sendFeedback') + '>Send feedback</button>';
		html += '<span class="set-mine" id="set-mine-slot">' + mineKeyHtml() + '</span>';
		html += '<button class="textlink" type="button" data-action="openIncidents" data-key="set-incidents"' + tipAttr('incidents') + '>' + icon('folder') + '<span>Open incidents folder</span></button>';
		html += '</div>';
		html += '<p class="setting-help">Armory keeps a short record of what it was doing when something goes wrong: file names, never what is in your files. A report sends your words with it. Feedback sends your words, and a picture of this window if you add one, with Armory\'s version and what it was doing.</p>';
		html += '</section>';
		return html;
	}

	/** Which Armory this is and which computer (0.4.3, settings.about): "Version 0.4.3, updated
	 *  Oct 23, 2026", and the computer's name with the device tag the website shows beside a name
	 *  two computers share. Nothing until the host sends it. */
	function settingsAboutHtml(a) {
		if (!a || !a.words) return '';
		return (
			'<section class="setting" aria-labelledby="set-about-label">' +
			'<h3 class="section-label" id="set-about-label">About this Armory</h3>' +
			'<p class="setting-state" id="set-about-value">' + icon('check') + '<span>' + esc(a.words) + '</span></p>' +
			'<p class="setting-help" id="set-about-computer">This computer: ' + esc(a.computerName) + (a.deviceTag ? ', device ' + esc(a.deviceTag) : '') + '. Armory updates itself and says so here.</p>' +
			'</section>'
		);
	}

	/** The SolidWorks link's line (0.3.3, impl/b3-solidworks-link: view.solidWorks, its state,
	 *  line and detail): what it found running here. Nothing until the host sends it. */
	function settingsSolidWorksHtml(v) {
		var sw = v.solidWorks || (v.settings && v.settings.solidWorks) || null;
		if (!sw || !sw.line) return '';
		return (
			'<section class="setting" aria-labelledby="set-sw-label">' +
			'<h3 class="section-label" id="set-sw-label">SolidWorks</h3>' +
			'<p class="setting-state" id="set-sw-value">' + icon(sw.state === 'attached' ? 'check' : 'note') + '<span>' + esc(sw.line) + '</span></p>' +
			(sw.detail ? '<p class="setting-help">' + esc(sw.detail) + '</p>' : '') +
			'</section>'
		);
	}

	function openSettings() {
		if (!ui.view || ui.view.connection !== 'signedIn') return;
		// Settings is a sheet over Home: from a file's detail, Home comes back under it.
		if (ui.screen !== 'home') {
			navigation.before();
			ui.screen = 'home';
			ui.detail = null;
			render();
			scroller.scrollTop = ui.homeScroll;
			setRecessTop(ui.homeRecess);
			mountLists(false);
			navigation.after();
		}
		// "Your feedback" shows in the sheet once the host says the website has it.
		readMyFeedback();
		hideTip();
		drawSheet(ui.view);
		if (!sheet.open) sheet.showModal();
		// The sheet itself takes focus, so a screen reader reads its name; Tab then
		// reaches each setting in order.
		sheet.focus();
	}

	function saveSettings(change) {
		var s = ui.view.settings;
		var next = { vaultRoot: s.vaultRoot, startAtSignIn: s.startAtSignIn, theme: s.theme };
		for (var k in change) next[k] = change[k];
		bridge.send('saveSettings', next);
	}

	/* ------------------------------------------------------ The small dialog */

	/*
	 * New folder, Rename folder, Delete folder and Force check in ask in one small housing.
	 * It is filled once when it opens and never redrawn by a host update, so the words a
	 * student is typing stay put. Its name field is the inset field recipe at 44px.
	 */
	function openAsk(kind, ctx, returnKey) {
		hideTip();
		ui.ask = { kind: kind, ctx: ctx, returnKey: returnKey || null };
		// A bigger picture gets a wider housing (a class, not :has, which made the window's
		// first-steps check flaky in the UI run).
		ask.classList.toggle('ask-picture', kind === 'picture');
		ask.innerHTML = askHtml(kind, ctx);
		if (!ask.open) ask.showModal();
		var field = ask.querySelector('input, textarea');
		if (field) {
			field.focus();
			// A file's new name usually keeps its kind: only the part before the dot is picked.
			var dot = kind === 'renameFile' ? field.value.lastIndexOf('.') : -1;
			if (dot > 0) field.setSelectionRange(0, dot);
			// Words being written (a note brought back from Your feedback) keep going at their end.
			else if (kind === 'feedback') field.setSelectionRange(field.value.length, field.value.length);
			else field.select();
		} else (ask.querySelector('[data-ask-first]') || ask).focus();
	}

	function askHtml(kind, c) {
		var shared = sharedAskHtml(kind, c);
		if (shared) return shared;
		var title;
		var body;
		var field = '';
		var ok;
		var danger = false;
		// A question whose answer locks the team out of files, or removes something, starts
		// on Cancel, so Enter never does it by accident.
		var cancelFirst = false;
		var extra = '';
		// Send feedback and Your feedback draw their own housing contents.
		if (kind === 'feedback') return feedbackHtml(c);
		if (kind === 'picture') return pictureHtml(c);
		if (kind === 'myFeedback') return myFeedbackHtml(c);
		// A mentor or CAD lead can force check in what is in the way, in the same action (N5).
		var force = '';
		if (kind === 'report') {
			title = 'Report a problem';
			body = 'Tell us what went wrong, or what would make Armory better. Your words go with a short record of what Armory was doing: file names, never what is in your files.';
			extra = reportKindsHtml(c.kind);
			field = areaHtml('What happened?');
			ok = 'Send';
		} else if (kind === 'checkOutAll') {
			title = 'Check out this folder';
			var them = c.count === 1 ? 'it' : 'them';
			body =
				'Check out ' + plural(c.count, 'file', 'files') + ' in ' + c.name + (c.inside ? ' and its folders' : '') + '? ' +
				'Nobody else can save ' + them + ' until you check ' + them + ' in.' +
				(c.held ? ' ' + plural(c.held, 'other file is', 'other files are') + ' checked out by someone else, and ' + (c.held === 1 ? 'stays' : 'stay') + ' with them.' : '');
			ok = 'Check out ' + plural(c.count, 'file', 'files');
			cancelFirst = true;
		} else if (kind === 'undoMine') {
			title = 'Undo my check outs';
			body =
				'Undo all ' + plural(c.count, 'check out', 'check outs') + '? Each file goes back to the version from before you checked it out, and anyone can check it out. ' +
				'Each file keeps the changes you saved as your own copy, so nothing is lost.';
			ok = 'Undo ' + plural(c.count, 'check out', 'check outs');
			cancelFirst = true;
		} else if (kind === 'trashFile') {
			title = 'Move to Trash?';
			body = 'Remove ' + c.name + ' from Armory for everyone on the team? Your copy stays on this computer, and Armory shows you where. A teacher can restore it from Trash on the project website within 30 days. Type remove to continue.';
			field = fieldHtml('Type remove', '');
			ok = 'Move to Trash';
			danger = true;
		} else if (kind === 'renameFile') {
			title = 'Rename file';
			body = 'Rename ' + c.name + ' in ' + c.where + '. A project keeps one file per name, so pick a name no other file in ' + c.project + ' has.';
			field = fieldHtml('New name', c.name);
			ok = 'Rename';
			if (c.held && c.canTakeBack) force = 'Force check in and rename';
		} else if (kind === 'newFolder') {
			title = 'New folder';
			body = 'Make a folder in ' + c.where + '. Everyone on the team sees it.';
			field = fieldHtml('Folder name', '');
			ok = 'Make folder';
		} else if (kind === 'renameFolder') {
			title = 'Rename folder';
			body = 'Rename ' + c.name + ' in ' + c.parentWhere + '. Everyone on the team sees the new name, and its files keep their history.';
			field = fieldHtml('New name', c.name);
			ok = 'Rename';
			if (c.held && c.canTakeBack) force = 'Force check in ' + plural(c.held, 'file', 'files') + ' and rename';
		} else if (kind === 'deleteFolder') {
			title = 'Delete folder';
			body =
				'Delete ' + c.name + (c.files ? ' and the ' + plural(c.files, 'file', 'files') + ' in it' : '') + ' from ' + c.project + '? It goes for everyone on the team. ' +
				(c.files ? 'Each file keeps all its old versions, so it can come back later.' : 'It has no files in it.');
			ok = 'Delete folder';
			danger = true;
			if (c.held && c.canTakeBack) force = 'Force check in ' + plural(c.held, 'file', 'files') + ' and delete';
		} else {
			title = c.count === 1 ? 'Force check in' : 'Force check in ' + plural(c.count, 'file', 'files');
			body =
				'Force check in ' + c.what + '? ' + c.holders + (c.people === 1 ? ' has ' : ' have ') + (c.count === 1 ? 'it' : 'them') + ' checked out now. ' +
				'Any changes ' + c.who + ' hasn\'t checked in are kept as ' + c.whose + ' own copy in ' + (c.count === 1 ? 'the file\'s history' : 'each file\'s history') +
				', so nothing is lost. Then anyone can check ' + (c.count === 1 ? 'it' : 'them') + ' out.';
			ok = c.count === 1 ? 'Force check in' : 'Force check in ' + plural(c.count, 'file', 'files');
			danger = true;
		}
		return (
			titleBar('h2', title, ' id="ask-title"') +
			'<div class="ask-body">' +
			'<p class="ask-words" id="ask-words">' + esc(glue(body)) + '</p>' +
			extra +
			field +
			'<div class="ask-keys">' +
			'<button class="key' + (danger ? ' danger' : cancelFirst ? '' : ' primary') + '" type="button" data-action="askOk" data-key="ask-ok"' + tipAttr('ask', { kind: kind, count: c.count }) + '>' + esc(glue(ok)) + '</button>' +
			(force ? '<button class="key danger" type="button" data-action="askForce" data-key="ask-force"' + tipAttr('askForce', { kind: kind }) + '>' + esc(glue(force)) + '</button>' : '') +
			'<button class="key" type="button" data-action="askCancel" data-key="ask-cancel"' + (field || !(danger || cancelFirst) ? '' : ' data-ask-first="true"') + tipAttr('cancel') + '>Cancel</button>' +
			'</div></div>'
		);
	}

	/** The bigger picture's 3D key appears once the shape has arrived. A student who last
	 *  chose 3D sees it turning at once. */
	function offer3d(url) {
		if (!url) return;
		loadMesh(url).then(function (mesh) {
			var modes = ask.querySelector('.picture-modes');
			if (!mesh || !modes || !ui.ask || ui.ask.kind !== 'picture' || ui.ask.ctx.mesh !== url) return;
			ui.ask.mesh = mesh;
			modes.hidden = false;
			var simplified = ask.querySelector('.picture-simplified');
			if (simplified) simplified.hidden = !mesh.truncated;
			if (store('armory.picture.mode') === '3d') showPicture3d(true);
		});
	}

	function showPicture3d(on) {
		var canvas = ask.querySelector('.picture-3d');
		var img = ask.querySelector('.picture-large-img');
		var hint = ask.querySelector('.picture-hint');
		if (!canvas || !img || !ui.ask || !ui.ask.mesh) return;
		if (on && !picture3d) {
			try {
				canvas.hidden = false;
				picture3d = window.ArmoryViewer3D.create(canvas, ui.ask.mesh);
			} catch (e) {
				// This window can't draw it after all: the picture stays, the key goes.
				canvas.hidden = true;
				var modes = ask.querySelector('.picture-modes');
				if (modes) modes.hidden = true;
				return;
			}
		}
		canvas.hidden = !on;
		img.hidden = on;
		if (hint) hint.hidden = !on;
		ask.querySelectorAll('[data-action="pictureMode"]').forEach(function (b) {
			b.setAttribute('aria-pressed', String((b.getAttribute('data-value') === '3d') === on));
		});
		store('armory.picture.mode', on ? '3d' : 'flat');
		if (on) canvas.focus({ preventScroll: true });
	}

	function closePicture3d() {
		if (picture3d) picture3d.dispose();
		picture3d = null;
	}

	/** One remembered choice on this computer; null when storage is off. */
	function store(key, value) {
		try {
			if (value === undefined) return localStorage.getItem(key);
			localStorage.setItem(key, value);
		} catch (e) {
			/* storage off: nothing remembered */
		}
		return null;
	}

	/** 0.6.1: a file's picture, bigger. The host makes it at its large size; while it comes, or
	 *  when there is none that big, the small one shows in its place. */
	function pictureHtml(c) {
		return (
			titleBar('h2', c.name, ' id="ask-title"') +
			'<div class="ask-body">' +
			// Shown only once its 3D preview has arrived and this window can draw it.
			(c.mesh
				? '<div class="segmented picture-modes" role="group" aria-label="How to show it" hidden>' +
					'<button class="pad seg seg-plain" type="button" data-action="pictureMode" data-value="flat" data-key="ask-flat" aria-pressed="true"' + tipAttr('pictureFlat') + '><span class="seg-words"><span class="seg-name">Picture</span></span></button>' +
					'<button class="pad seg seg-plain" type="button" data-action="pictureMode" data-value="3d" data-key="ask-3d" aria-pressed="false"' + tipAttr('picture3d') + '><span class="seg-words"><span class="seg-name">3D</span></span></button>' +
					'</div>'
				: '') +
			'<div class="picture-large"><img class="picture-large-img" src="' + esc(c.small + '&size=large') + '" data-small="' + esc(c.small) + '" alt="' + esc('Picture of ' + c.name) + '" draggable="false">' +
			(c.mesh
				? '<canvas class="picture-3d" tabindex="0" role="img" hidden aria-label="' + esc('3D view of ' + c.name + '. Drag or use the arrow keys to turn it, scroll or use plus and minus to zoom, and double-click or press 0 to fit it.') + '"></canvas>'
				: '') +
			'</div>' +
			(c.mesh ? '<p class="picture-hint" hidden>Drag to turn it. Scroll to zoom. Double-click to fit it.<span class="picture-simplified" hidden> Simplified to draw fast.</span></p>' : '') +
			'<div class="ask-keys">' +
			'<button class="key primary" type="button" data-action="askCancel" data-key="ask-cancel" data-ask-first="true"' + tipAttr('closePicture') + '>Close</button>' +
			'</div></div>'
		);
	}

	/** A report is a bug, an idea or something else: one choice of three, like the theme. */
	function reportKindsHtml(picked) {
		var kinds = [
			['bug', 'Bug', 'Something broke'],
			['idea', 'Idea', 'Something to add'],
			['other', 'Other', 'Anything else']
		];
		var html = '<div class="segmented report-kinds" role="group" aria-label="What kind of report">';
		kinds.forEach(function (k) {
			html +=
				'<button class="pad seg seg-plain" type="button" data-action="reportKind" data-value="' + k[0] + '" data-key="ask-kind-' + k[0] + '" aria-pressed="' + (picked === k[0]) + '"' + tipAttr('kind', { kind: k[0] }) + '>' +
				'<span class="seg-words"><span class="seg-name">' + esc(k[1]) + '</span><span class="seg-sub">' + esc(k[2]) + '</span></span></button>';
		});
		return html + '</div>';
	}

	function areaHtml(label) {
		return (
			'<label class="field-label label" for="ask-report">' + esc(label) + '</label>' +
			'<textarea class="field field-area" id="ask-report" data-key="ask-report" rows="5" maxlength="8000" spellcheck="true" aria-describedby="ask-words ask-error"></textarea>' +
			'<p class="field-error" id="ask-error" aria-live="polite"></p>'
		);
	}

	function fieldHtml(label, value) {
		return (
			'<label class="field-label label" for="ask-name">' + esc(label) + '</label>' +
			'<input class="field" id="ask-name" data-key="ask-name" type="text" value="' + esc(value) + '" maxlength="120" autocomplete="off" spellcheck="false" aria-describedby="ask-words ask-error" />' +
			'<p class="field-error" id="ask-error" aria-live="polite"></p>'
		);
	}

	/** Why a file's new name won't do, in plain words, or null when it will. */
	function fileNameProblem(name, c) {
		if (!name) return 'Type a name for the file.';
		if (BAD_NAME.test(name)) return 'A file name can\'t use any of these: \\ / : * ? " < > |';
		if (/^\.+$/.test(name) || /[. ]$/.test(name)) return 'A file name can\'t end with a dot or a space.';
		if (name === c.name) return 'That is already its name.';
		var ext = c.name.lastIndexOf('.') > 0 ? c.name.slice(c.name.lastIndexOf('.')).toLowerCase() : '';
		if (ext && name.slice(-ext.length).toLowerCase() !== ext) return 'Keep ' + c.name.slice(c.name.lastIndexOf('.')) + ' at the end, so SolidWorks can still open it.';
		if (c.taken[name.toLowerCase()] && name.toLowerCase() !== c.name.toLowerCase()) return c.project + ' already has a file named ' + name + '.';
		return null;
	}

	/** Why a folder name won't do, in plain words, or null when it will. */
	function nameProblem(name, c) {
		if (!name) return 'Type a name for the folder.';
		if (BAD_NAME.test(name)) return 'A folder name can\'t use any of these: \\ / : * ? " < > |';
		if (/^\.+$/.test(name) || /[. ]$/.test(name)) return 'A folder name can\'t end with a dot or a space.';
		if (c.kind === 'renameFolder' && name === c.name) return 'That is already its name.';
		var taken = (c.siblings || []).some(function (s) {
			return s.toLowerCase() === name.toLowerCase() && !(c.kind === 'renameFolder' && s.toLowerCase() === c.name.toLowerCase());
		});
		if (taken) return (c.kind === 'renameFolder' ? c.parentWhere : c.where) + ' already has a folder named ' + name + '.';
		return null;
	}

	function askOk(force) {
		var a = ui.ask;
		if (!a) return;
		if (sharedAskOk(a)) return;
		var c = a.ctx;
		force = force === true;
		if (a.kind === 'report') {
			var area = ask.querySelector('#ask-report');
			var words = area.value.trim();
			if (!words) {
				ask.querySelector('#ask-error').textContent = 'Write a few words about what happened.';
				area.setAttribute('aria-invalid', 'true');
				area.focus();
				return;
			}
			act('reportProblem', { kind: c.kind, body: words }, { key: a.returnKey });
		} else if (a.kind === 'feedback') {
			// The dialog stays open until the host answers (sendFeedback, below).
			sendFeedback();
			return;
		} else if (a.kind === 'myFeedback') {
			return;
		} else if (a.kind === 'renameFile') {
			var fileInput = ask.querySelector('#ask-name');
			var newName = fileInput.value.trim();
			var wrong = fileNameProblem(newName, c);
			if (wrong) {
				ask.querySelector('#ask-error').textContent = wrong;
				fileInput.setAttribute('aria-invalid', 'true');
				fileInput.focus();
				return;
			}
			act('renameFile', { path: c.path, newName: newName, force: force }, { key: a.returnKey });
		} else if (a.kind === 'newFolder' || a.kind === 'renameFolder') {
			var input = ask.querySelector('#ask-name');
			var name = input.value.trim();
			var problem = nameProblem(name, { kind: a.kind, name: c.name, siblings: c.siblings, where: c.where, parentWhere: c.parentWhere });
			if (problem) {
				ask.querySelector('#ask-error').textContent = problem;
				input.setAttribute('aria-invalid', 'true');
				input.focus();
				return;
			}
			if (a.kind === 'newFolder') act('createFolder', { projectId: c.projectId, parent: c.folder, name: name }, { key: a.returnKey });
			else {
				act('renameFolder', { projectId: c.projectId, folder: c.folder, newName: name, force: force }, { key: a.returnKey });
				// When the host's next view has the new name, the browser goes with it.
				ui.follow = { projectId: c.projectId, from: c.folder, to: c.folder.split('/').slice(0, -1).concat([name]).join('/') };
			}
		} else if (a.kind === 'trashFile') {
			var confirmation = ask.querySelector('#ask-name');
			if (confirmation.value.trim().toLowerCase() !== 'remove') {
				ask.querySelector('#ask-error').textContent = 'Type remove to move this file to Trash.';
				confirmation.setAttribute('aria-invalid', 'true');
				confirmation.focus();
				return;
			}
			act('trashFile', { path: c.path, fileId: c.fileId }, { key: a.returnKey });
		} else if (a.kind === 'checkOutAll') act('checkOut', { paths: [c.path], open: false }, { key: a.returnKey });
		else if (a.kind === 'undoMine') act('undoCheckOut', { paths: mineFolders(ui.view) }, { key: a.returnKey, words: 'Undoing ' + plural(c.count, 'check out', 'check outs') + '...' });
		else if (a.kind === 'deleteFolder') act('deleteFolder', { projectId: c.projectId, folder: c.folder, force: force }, { key: a.returnKey });
		// One file is takeBack; more go in ONE takeBackAll, so the host forces them in one action
		// and one pass (one message per file ran a whole pass for each).
		else if (c.count === 1) act('takeBack', { fileId: c.fileIds[0] }, { key: a.returnKey });
		else act('takeBackAll', { fileIds: c.fileIds }, { key: a.returnKey });
		ask.close();
	}

	/** The folder questions' facts: where, what is beside it, how many files go with it. */
	function folderContext() {
		var place = browserPlace();
		var p = place.project;
		var folder = place.folder;
		var parent = folder.split('/').slice(0, -1).join('/');
		var names = function (path) {
			return (place.pi.children[path] || []).map(function (f) {
				return place.pi.folders[f].name;
			});
		};
		var rows = rowsUnder(place.pi, folder);
		return {
			projectId: p.id,
			project: p.name,
			folder: folder,
			path: folderPathOf(place.pi, folder),
			name: folder ? folder.split('/').pop() : p.name,
			where: crumbWords(p, folder),
			parentWhere: crumbWords(p, parent),
			inside: (place.pi.children[folder] || []).length > 0,
			files: place.pi.under[folder] || 0,
			// For Check out all: the files nobody has, and those someone else has.
			count: rows.filter(function (r) {
				return r.fileId && checkoutOf(r).state === 'available';
			}).length,
			held: rows.filter(function (r) {
				var st = checkoutOf(r).state;
				return r.fileId && (st === 'other' || st === 'myOtherComputer');
			}).length,
			canTakeBack: !!p.canTakeBack,
			siblingsHere: names(folder),
			siblingsParent: names(parent)
		};
	}

	function askFolder(kind, from) {
		var c = folderContext();
		if (kind === 'checkOutAll' && !c.count) return;
		if (kind !== 'newFolder' && kind !== 'checkOutAll' && !c.folder) return;
		c.siblings = kind === 'newFolder' ? c.siblingsHere : c.siblingsParent;
		openAsk(kind, c, from);
	}

	/** Rename one file (a notice's file that shares its name): where it is, and every name
	 *  the project already uses, so a name that is taken is refused before anything is sent. */
	function askRenameFile(path, from) {
		var root = String(path).split('/')[0];
		var project = null;
		var taken = {};
		Object.keys(ui.index.projects).forEach(function (id) {
			var pi = ui.index.projects[id];
			if (pi.root !== root) return;
			project = pi.project;
			rowsUnder(pi, '').forEach(function (r) {
				if (r.path !== path) taken[String(r.name).toLowerCase()] = true;
			});
		});
		var parts = String(path).split('/');
		var name = parts.pop();
		var hit = ui.index.byPath[path];
		var st = hit && hit.row.fileId ? checkoutOf(hit.row).state : 'available';
		openAsk(
			'renameFile',
			{ path: path, name: name, where: parts.join(' \u203a '), project: project ? project.name : root, taken: taken, held: st === 'other' || st === 'myOtherComputer' ? 1 : 0, canTakeBack: !!(project && project.canTakeBack) },
			from
		);
	}

	/** Force check in one file, or the picked files (or a folder's files) someone else has,
	 *  naming who has them. */
	function askTakeBack(hits, from) {
		hits = hits.filter(function (h) {
			var st = h ? checkoutOf(h.row).state : 'available';
			return st !== 'available' && st !== 'mine';
		});
		if (!hits.length) return;
		var people = {};
		hits.forEach(function (h) {
			people[checkoutOf(h.row).name || 'someone'] = true;
		});
		var names = Object.keys(people);
		// Two names, three, or two and how many more: never every holder in one sentence.
		var holders =
			names.length <= 2
				? names.join(' and ')
				: names.length === 3
					? names[0] + ', ' + names[1] + ' and ' + names[2]
					: firstName(names[0]) + ', ' + firstName(names[1]) + ' and ' + plural(names.length - 2, 'other', 'others');
		openAsk(
			'takeBack',
			{
				fileIds: hits.map(function (h) {
					return h.row.fileId;
				}),
				count: hits.length,
				people: names.length,
				holders: holders,
				what: hits.length === 1 ? hits[0].row.name : plural(hits.length, 'file', 'files'),
				who: names.length === 1 ? firstName(names[0]) : 'anyone',
				whose: names.length === 1 ? firstName(names[0]) + '\'s' : 'their'
			},
			from
		);
	}

	/* ------------------------------------------- Send feedback, Your feedback */

	/*
	 * Send feedback, the same as the website's (0.3.3): what kind (Bug, Idea, Praise, Other),
	 * the words, what was tried, the window or view it is about (filled in here, read only),
	 * and an optional picture of the Armory window. The picture is taken by the host from this
	 * page alone, with the dialog hidden, every email address shown as •••@domain and the
	 * file pictures hidden; it comes back as the very bytes that would be sent, shown here
	 * before anything goes, with a key to remove it. The dialog stays open until the host
	 * answers: a note that went closes it; one whose picture couldn't go keeps the words and
	 * offers "Send without the picture". Ctrl+Enter sends.
	 *
	 * "Your feedback" lists this account's notes and where each one is. There are no replies
	 * in Armory, and the list says so; when the website doesn't have it yet it is hidden.
	 */
	var FEEDBACK_KINDS = [
		['bug', 'Bug', 'Something broke'],
		['idea', 'Idea', 'Something to add'],
		['praise', 'Praise', 'Something you like'],
		['other', 'Other', 'Anything else']
	];
	var KIND_NAME = { bug: 'Bug', idea: 'Idea', praise: 'Praise', other: 'Other' };
	var STATUS_TONE = { new: 'off', seen: 'ok', resolved: 'ok', closed: 'off' };
	var TRIED_MAX = 1000;
	var AREA_MAX = 120;
	/** Every email address in a text node, masked while a picture is taken. */
	var ADDRESS = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
	/** How long an answer about Your feedback stands before the host is asked again. */
	var FEEDBACK_FRESH = 60000;

	/** At most n characters as the website counts them (never half of a pair). */
	function cutChars(s, n) {
		var chars = Array.from(String(s || ''));
		return chars.length <= n ? String(s || '') : chars.slice(0, n).join('');
	}

	/** The window or view the note is about: "Settings", "File details: Gear.SLDPRT",
	 *  "Home > Robot 2027 > Drivetrain", or "Home". Team folder and file names, never an
	 *  address; at most 120 characters. */
	function feedbackArea(fromSettings) {
		var where = 'Home';
		if (fromSettings) where = 'Settings';
		else if (ui.screen === 'detail' && ui.detail) where = 'File details: ' + ui.detail.name;
		else if (ui.view && ui.view.connection === 'signedIn' && ui.index) {
			var place = browserPlace();
			if (place) where = ['Home', place.project.name].concat(place.folder ? place.folder.split('/') : []).join(' > ');
		}
		return cutChars(where, AREA_MAX);
	}

	/** Asks the host for Your feedback, at most once a minute. */
	function readMyFeedback() {
		var now = Date.now();
		if (ui.mineAsked && now - ui.mineAsked < FEEDBACK_FRESH) return;
		ui.mineAsked = now;
		bridge.send('readMyFeedback');
	}

	/** True while the list can be offered: the website has it (shown), or it couldn't be
	 *  read just now (offline, failed). Hidden when the website doesn't have it, or signed out. */
	function mineOffered() {
		var m = ui.myFeedback;
		return !!m && (m.state === 'shown' || m.state === 'offline' || m.state === 'failed');
	}

	/** The Settings sheet's "Your feedback" key, with how many notes there are. */
	function mineKeyHtml() {
		if (!mineOffered()) return '';
		var n = ui.myFeedback.state === 'shown' ? ui.myFeedback.notes.length : null;
		return (
			'<button class="key" type="button" data-action="openMyFeedback" data-key="set-mine" aria-haspopup="dialog"' +
			(n != null ? ' aria-label="Your feedback, ' + esc(plural(n, 'note', 'notes')) + '"' : '') + tipAttr('yourFeedback') + '>' +
			'Your feedback' + (n != null ? ' (' + esc(num(n)) + ')' : '') + '</button>'
		);
	}

	/** Opens Send feedback. draft: a note being written, brought back from Your feedback. */
	function openFeedback(fromSettings, returnKey, draft) {
		readMyFeedback();
		var d = draft || {};
		openAsk('feedback', { kind: d.kind || 'idea', area: d.area || feedbackArea(fromSettings), body: d.body || '', tried: d.tried || '' }, returnKey);
		ui.ask.shot = d.shot || null;
		ui.ask.withoutPicture = !!d.withoutPicture;
		paintShot();
		paintSendKey();
		paintTriedCount();
	}

	function feedbackHtml(c) {
		var html = '<div class="segmented feedback-kinds" role="group" aria-label="What kind of feedback">';
		FEEDBACK_KINDS.forEach(function (k) {
			html +=
				'<button class="pad seg seg-plain" type="button" data-action="reportKind" data-value="' + k[0] + '" data-key="ask-kind-' + k[0] + '" aria-pressed="' + (c.kind === k[0]) + '"' + tipAttr('kind', { kind: k[0] }) + '>' +
				'<span class="seg-words"><span class="seg-name">' + esc(k[1]) + '</span><span class="seg-sub">' + esc(k[2]) + '</span></span></button>';
		});
		html += '</div>';
		return (
			titleBar('h2', 'Send feedback', ' id="ask-title"') +
			'<div class="ask-body">' +
			'<p class="ask-words" id="ask-words">' +
			esc('Tell us what got in your way, what would make Armory better, or what you like. It goes to the IDEA team with Armory\'s version and what it was doing: file names, never what is in your files.') +
			'</p>' +
			html +
			'<label class="field-label label" for="ask-report">Your feedback</label>' +
			'<textarea class="field field-area" id="ask-report" data-key="ask-report" rows="5" maxlength="8000" spellcheck="true" aria-describedby="ask-words ask-error">' + esc(c.body) + '</textarea>' +
			'<label class="field-label label" for="ask-tried">What did you try? (optional)</label>' +
			'<textarea class="field field-tried" id="ask-tried" data-key="ask-tried" rows="3" maxlength="' + TRIED_MAX + '" spellcheck="true" aria-describedby="ask-tried-count">' + esc(c.tried) + '</textarea>' +
			'<p class="field-count" id="ask-tried-count" aria-live="polite"></p>' +
			'<p class="ask-about" id="ask-area"><span class="label">About</span> <span class="ask-about-where">' + esc(c.area) + '</span></p>' +
			'<div class="ask-shot" id="ask-shot"></div>' +
			'<p class="field-error" id="ask-error" aria-live="polite"></p>' +
			'<div class="ask-keys">' +
			'<span class="ask-mine" id="ask-mine-slot">' + mineLinkHtml() + '</span>' +
			'<button class="key primary" type="button" data-action="askOk" data-key="ask-ok"' + tipAttr('ask', { kind: 'feedback' }) + '>Send</button>' +
			'<button class="key" type="button" data-action="askCancel" data-key="ask-cancel"' + tipAttr('cancel') + '>Cancel</button>' +
			'</div></div>'
		);
	}

	function mineLinkHtml() {
		return mineOffered() ? '<button class="textlink" type="button" data-action="openMyFeedback" data-key="ask-mine"' + tipAttr('mineLink') + '>Your feedback</button>' : '';
	}

	/** The picture part: the key that takes one, or the picture itself as it would be sent. */
	function shotHtml(a) {
		var s = a.shot;
		if (s)
			return (
				'<figure class="shot-figure">' +
				'<img class="shot-img" id="ask-shot-img" src="' + esc(s.url) + '" alt="The picture of this window that would be sent" draggable="false">' +
				'<figcaption class="shot-caption" id="ask-shot-caption">' +
				esc('This is the picture that will be sent: ' + num(s.width) + ' by ' + num(s.height) + ' pixels, ' + bytes(s.bytes) + '. Email addresses and file pictures are hidden.' +
					(s.scaled ? ' It was made smaller to fit 2 MB.' : '')) +
				'</figcaption></figure>' +
				'<button class="key" type="button" data-action="removeShot" data-key="ask-shot-remove"' + tipAttr('removeShot') + '>Remove picture</button>'
			);
		// The website can't take pictures yet (it said so, or it has no Your feedback either,
		// which came with them): nothing to offer. Offline, the host's answer says so instead.
		var m = ui.myFeedback;
		if (m && (m.state === 'missing' || (m.state === 'shown' && !m.pictures))) return '';
		return (
			'<button class="key" type="button" data-action="addShot" data-key="ask-shot" aria-describedby="ask-shot-help"' + tipAttr('addShot') + '>Add a picture of this window</button>' +
			'<p class="setting-help" id="ask-shot-help">Only Armory\'s window is in it, with email addresses and file pictures hidden. You see it before it goes.</p>'
		);
	}

	function paintShot() {
		var box = ask.querySelector('#ask-shot');
		if (box && ui.ask && ui.ask.kind === 'feedback') box.innerHTML = shotHtml(ui.ask);
	}

	/** Send, or "Send without the picture" once the host offered it and no picture is on. */
	function paintSendKey() {
		var ok = ask.querySelector('[data-key="ask-ok"]');
		if (ok && ui.ask && !ok.querySelector('.spin')) {
			var without = ui.ask.withoutPicture && !ui.ask.shot;
			ok.textContent = without ? 'Send without the picture' : 'Send';
			ok.setAttribute('data-tip', tipText('ask', { kind: 'feedback', withoutPicture: without }));
		}
	}

	/** Near the limit, how much of it is used. */
	function paintTriedCount() {
		var box = ask.querySelector('#ask-tried');
		var out = ask.querySelector('#ask-tried-count');
		if (!box || !out) return;
		var n = box.value.length;
		out.textContent = n >= TRIED_MAX * 0.8 ? num(n) + ' of ' + num(TRIED_MAX) + ' characters' : '';
	}

	function setAskError(words) {
		var out = ask.querySelector('#ask-error');
		if (out) out.textContent = words || '';
	}

	/** The note as it stands, so Your feedback can bring it back. */
	function feedbackDraft() {
		var a = ui.ask;
		return {
			kind: a.ctx.kind,
			area: a.ctx.area,
			body: ask.querySelector('#ask-report').value,
			tried: ask.querySelector('#ask-tried').value,
			shot: a.shot,
			withoutPicture: a.withoutPicture
		};
	}

	function sendFeedback() {
		var a = ui.ask;
		if (!a || a.sending || a.shooting) return;
		var box = ask.querySelector('#ask-report');
		var words = box.value.trim();
		if (!words) {
			setAskError('Write a few words first.');
			box.setAttribute('aria-invalid', 'true');
			box.focus();
			return;
		}
		box.removeAttribute('aria-invalid');
		setAskError('');
		var tried = ask.querySelector('#ask-tried').value.trim();
		a.sending = act('sendFeedback', { kind: a.ctx.kind, body: words, tried: tried || null, area: a.ctx.area, shot: a.shot ? a.shot.id : null }, { key: 'ask-ok' });
		lockFeedback(true);
	}

	/** While a note is on its way, nothing in the dialog changes it. */
	function lockFeedback(on) {
		Array.prototype.forEach.call(ask.querySelectorAll('textarea'), function (t) {
			t.readOnly = on;
		});
		Array.prototype.forEach.call(ask.querySelectorAll('button'), function (b) {
			if (b.getAttribute('data-key') !== 'ask-ok') b.disabled = on;
		});
	}

	/** The host's answer to the note this dialog sent. */
	function feedbackAnswered(m) {
		var a = ui.ask;
		a.sending = null;
		lockFeedback(false);
		if (m.ok) {
			ask.close();
			showResult(true, m.message);
		} else {
			// The words stay in the dialog, and so does what the host said; the working line goes.
			showResult(false, '');
			if (m.offer === 'withoutPicture') {
				a.withoutPicture = true;
				a.shot = null;
				paintShot();
			}
			setAskError(m.message);
			paintSendKey();
			var ok = ask.querySelector('[data-key="ask-ok"]');
			if (ok) ok.focus();
		}
		routeAnswered('sent');
	}

	/* ---- The picture of the window ---- */

	/** Hides the dialog and what a picture must not show, waits two frames so the window is
	 *  drawn that way, then asks the host for the picture. */
	function takeShot() {
		var a = ui.ask;
		if (!a || a.kind !== 'feedback' || a.shooting || a.sending) return;
		a.shooting = true;
		setAskError('');
		hideForShot();
		requestAnimationFrame(function () {
			requestAnimationFrame(function () {
				if (ui.ask !== a) return restoreAfterShot();
				a.shooting = bridge.send('captureWindow', { width: Math.max(1, Math.round(window.innerWidth)), height: Math.max(1, Math.round(window.innerHeight)) });
			});
		});
	}

	function hideForShot() {
		var masked = [];
		var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (var node = walker.nextNode(); node; node = walker.nextNode()) {
			var text = node.nodeValue;
			if (text.indexOf('@') < 0) continue;
			var hidden = text.replace(ADDRESS, function (address) {
				return '•••@' + address.split('@')[1];
			});
			if (hidden !== text) {
				masked.push([node, text]);
				node.nodeValue = hidden;
			}
		}
		ui.shooting = { masked: masked, held: [] };
		ask.classList.add('away');
		document.documentElement.classList.add('shooting');
	}

	/** Puts back every address, the pictures and the dialog, then the host messages that
	 *  waited (a view or activity drawn meanwhile would have shown an address). */
	function restoreAfterShot() {
		var s = ui.shooting;
		if (!s) return;
		ui.shooting = null;
		s.masked.forEach(function (m) {
			m[0].nodeValue = m[1];
		});
		document.documentElement.classList.remove('shooting');
		ask.classList.remove('away');
		s.held.forEach(onHost);
	}

	/** True when a host message must wait until the picture is taken. */
	function holdForShot(message) {
		if (!ui.shooting || (message.type !== 'view' && message.type !== 'activity' && message.type !== 'fileDetail')) return false;
		ui.shooting.held.push(message);
		return true;
	}

	/** The host's answer to captureWindow. */
	function shotTaken(m) {
		restoreAfterShot();
		var a = ui.ask;
		if (!a || a.kind !== 'feedback' || a.shooting !== m.requestId) return;
		a.shooting = null;
		if (m.ok) a.shot = { id: m.id, url: m.url, width: m.width, height: m.height, bytes: m.bytes, scaled: !!m.scaled };
		else setAskError(m.message || 'Armory couldn\'t take a picture of its window. You can send your note without one.');
		paintShot();
		paintSendKey();
		var next = ask.querySelector('[data-key="ask-shot-remove"]') || ask.querySelector('[data-key="ask-shot"]');
		if (next) next.focus({ preventScroll: true });
		if (ui.routeShot === 'offer') {
			// The demo's "can't go" state: the picture is sent, and its answer is awaited.
			ui.routeShot = null;
			waitFor('sent');
			sendFeedback();
		}
		routeAnswered('shot');
	}

	/* ---- Your feedback ---- */

	/** draft: the note being written when the list was opened from Send feedback. */
	function openMyFeedback(returnKey, draft) {
		readMyFeedback();
		openAsk('myFeedback', { draft: draft || null }, returnKey);
	}

	function myFeedbackHtml(c) {
		return (
			titleBar('h2', 'Your feedback', ' id="ask-title"') +
			'<div class="ask-body">' +
			'<div class="mine-list" id="mine-list" aria-live="polite">' + mineListHtml() + '</div>' +
			'<p class="setting-help mine-foot" id="ask-words">The IDEA team reads every note. There are no replies in Armory: the status shows where yours is.</p>' +
			'<div class="ask-keys">' +
			(c.draft ? '<button class="key" type="button" data-action="myFeedbackBack" data-key="mine-back"' + tipAttr('mineBack') + '>Back to your note</button>' : '') +
			'<button class="key primary" type="button" data-action="askCancel" data-key="mine-done" data-ask-first="true"' + tipAttr('mineDone') + '>Done</button>' +
			'</div></div>'
		);
	}

	function mineListHtml() {
		var m = ui.myFeedback;
		if (!m) return '<p class="ask-words">Getting your feedback...</p>';
		if (m.state !== 'shown') return '<p class="ask-words">' + esc(m.message || 'Your feedback isn\'t here yet.') + '</p>';
		if (!m.notes.length) return '<p class="ask-words">You haven\'t sent any feedback from this account yet.</p>';
		return (
			'<ul class="mine-notes">' +
			m.notes
				.map(function (n) {
					var when = '<time datetime="' + esc(n.createdAt) + '" data-tip="' + esc(fullTime(n.createdAt)) + '">' + esc(agoWhole(n.createdAt)) + '</time>';
					var facts = [n.deviceName ? 'from ' + esc(n.deviceName) : '', n.area ? 'about ' + esc(n.area) : '', n.hasScreenshot ? 'with a picture' : ''];
					return (
						'<li class="mine-note">' +
						'<div class="mine-top"><span class="mine-kind">' + esc(KIND_NAME[n.kind] || 'Other') + '</span>' + chip(n.statusWords, STATUS_TONE[n.status] || 'off') + '</div>' +
						'<p class="mine-body">' + esc(n.body) + '</p>' +
						(n.tried ? '<p class="mine-tried"><span class="label">Tried</span> ' + esc(n.tried) + '</p>' : '') +
						'<p class="mine-meta">' + metaLine([when].concat(facts)) + '</p>' +
						'</li>'
					);
				})
				.join('') +
			'</ul>'
		);
	}

	/** The host's answer to readMyFeedback. */
	function myFeedbackRead(m) {
		ui.myFeedback = { state: m.state, pictures: !!m.pictures, message: m.message || null, notes: m.notes || [] };
		if (sheet.open) drawSheet(ui.view);
		if (ui.ask && ui.ask.kind === 'myFeedback') {
			var list = ask.querySelector('#mine-list');
			if (list) list.innerHTML = mineListHtml();
		}
		if (ui.ask && ui.ask.kind === 'feedback' && !ui.ask.sending) {
			var link = ask.querySelector('#ask-mine-slot');
			if (link) link.innerHTML = mineLinkHtml();
			if (!ui.ask.shot) paintShot();
		}
		routeAnswered('mine');
	}

	/* ---- The demo's places that wait for an answer ---- */

	/** A demo route opened something that waits for the host (the demo answers at once):
	 *  the page says it is ready only once the answer is drawn. */
	function waitFor(name) {
		ui.waits[name] = true;
	}

	function routeAnswered(name) {
		if (!ui.waits[name]) return;
		delete ui.waits[name];
		if (ui.readyWanted && !Object.keys(ui.waits).length) {
			ui.readyWanted = false;
			markReady();
		}
	}

	/* ------------------------------------------------------------- Actions */

	/* ------------------------------------------------------------- Working */

	/*
	 * The instant a key is pressed the page says it heard. The key turns busy (a small
	 * spinner in place of its glyph, aria-busy, and a second press does nothing) until the
	 * host answers that action by its requestId; the line at the window's foot says what
	 * is under way in plain words ("Checking out Bracket.SLDPRT..."), with a spinner; and
	 * the rows it touches say so ("Checking out...") in place of who has them. The answer
	 * replaces all of it. The spinner holds still when the student asks for less motion.
	 */
	function spinHtml() {
		return '<span class="spin" aria-hidden="true"></span>';
	}

	/** The requestId of the action a control is waiting on, or null. */
	function busyKey(dataKey) {
		for (var id in ui.pending) if (ui.pending[id].key && ui.pending[id].key === dataKey) return id;
		return null;
	}

	/** A busy control carries its request (data-req), so its answer can end it in place. */
	function busyAttrs(dataKey) {
		var id = busyKey(dataKey);
		return id ? ' aria-busy="true" aria-disabled="true" data-req="' + esc(id) + '"' : '';
	}

	/** Its glyph, with the spinner beside it while it is busy (the style shows one of them). */
	function busyGlyph(dataKey, glyph) {
		return (busyKey(dataKey) ? spinHtml() : '') + icon(glyph);
	}

	/** What a row says while an action on it is under way: the words, and the request. Only
	 *  the files the action really touches say so (N9: Check in on a folder of 5,000 touches the
	 *  ones checked out here, not every row under it, and other people's rows keep saying who
	 *  has them). */
	function pendingOf(r) {
		if (!r || !r.fileId) return null;
		for (var id in ui.pending) {
			var p = ui.pending[id];
			if (p.row && p.ids[r.fileId]) return { id: id, words: p.row };
		}
		return null;
	}

	/** The files an action touches, by id: what Check out can take (nobody has them), what
	 *  Check in and Undo can take (checked out here), or the files it names. */
	function affectedOf(type, f) {
		if (type === 'takeBack' || type === 'putBackKeptCopy') return f.fileId ? [f.fileId] : [];
		if (type === 'takeBackAll') return (f.fileIds || []).slice();
		var want = type === 'checkOut' ? 'available' : type === 'checkIn' || type === 'undoCheckOut' ? 'mine' : null;
		if (!want || !ui.index) return [];
		var paths = f.paths || [];
		var exact = [];
		var folders = [];
		paths.forEach(function (path) {
			if (ui.index.byPath[path]) exact.push(path);
			else folders.push(path + '/');
		});
		var ids = [];
		var seen = {};
		var take = function (r) {
			if (r && r.fileId && !seen[r.fileId] && checkoutOf(r).state === want) {
				seen[r.fileId] = true;
				ids.push(r.fileId);
			}
		};
		exact.forEach(function (path) {
			take(ui.index.byPath[path].row);
		});
		if (folders.length) {
			Object.keys(ui.index.byPath).forEach(function (path) {
				for (var i = 0; i < folders.length; i++)
					if (path.indexOf(folders[i]) === 0) {
						take(ui.index.byPath[path].row);
						break;
					}
			});
			// My files in a project the index does not list (archived) still count.
			if (want === 'mine')
				(ui.view.myFiles || []).forEach(function (m) {
					for (var i = 0; i < folders.length; i++)
						if (String(m.path).indexOf(folders[i]) === 0) {
							take(m);
							break;
						}
				});
		}
		return ids;
	}

	/** The working label a row shows ahead of who has it (the style hides who has it while
	 *  the label is there). */
	function pendingHtml(r) {
		var p = ui.pending && Object.keys(ui.pending).length ? pendingOf(r) : null;
		return p ? '<span class="row-avail row-pending" data-req="' + esc(p.id) + '">' + spinHtml() + esc(p.words) + '</span>' : '';
	}

	/** An action was sent: its key and the rows it touches say so, in place (no redraw, so
	 *  focus and scroll stay where they are; rows a long list draws later say it as drawn). */
	function startWorking(id) {
		var p = ui.pending[id];
		if (p.key)
			Array.prototype.forEach.call(document.querySelectorAll('[data-key="' + String(p.key).replace(/["\\]/g, '') + '"]'), function (el) {
				el.setAttribute('aria-busy', 'true');
				el.setAttribute('aria-disabled', 'true');
				el.setAttribute('data-req', id);
				if (!el.querySelector('.spin')) el.insertAdjacentHTML('afterbegin', spinHtml());
			});
		if (!p.row || !ui.index) return;
		// The rows drawn now that the action touches; rows drawn later say so as they are drawn.
		Array.prototype.forEach.call(document.querySelectorAll('li[data-vkey]'), function (li) {
			var fileId = String(li.getAttribute('data-vkey')).replace(/^mine:/, '');
			if (!p.ids[fileId]) return;
			var line = li.querySelector('.row-line');
			if (line && !line.querySelector('.row-pending')) line.insertAdjacentHTML('afterbegin', '<span class="row-avail row-pending" data-req="' + esc(id) + '">' + spinHtml() + esc(p.row) + '</span>');
		});
	}

	/** An action was answered: its controls and rows go back as they were, in place (no
	 *  redraw, so focus and scroll stay exactly where they are). */
	function endWorking(id) {
		Array.prototype.forEach.call(document.querySelectorAll('[data-req="' + String(id).replace(/["\\]/g, '') + '"]'), function (el) {
			if (el.classList.contains('row-pending')) {
				el.parentNode.removeChild(el);
				return;
			}
			el.removeAttribute('aria-busy');
			// A key that was off before it was pressed stays off until the next view says otherwise.
			if (el.getAttribute('data-off') !== 'true') el.removeAttribute('aria-disabled');
			el.removeAttribute('data-req');
			var spin = el.querySelector('.spin');
			if (spin) spin.parentNode.removeChild(spin);
		});
	}

	function leaf(path) {
		return String(path).split('/').pop();
	}

	/** "Bracket.SLDPRT", or "3 files" for a folder or several. */
	function filesWords(paths) {
		if (paths.length === 1 && ui.index && ui.index.byPath[paths[0]]) return leaf(paths[0]);
		var n = 0;
		if (ui.index)
			Object.keys(ui.index.byPath).forEach(function (path) {
				for (var i = 0; i < paths.length; i++)
					if (path === paths[i] || path.indexOf(paths[i] + '/') === 0) {
						n++;
						break;
					}
			});
		return n ? plural(n, 'file', 'files') : paths.length === 1 ? leaf(paths[0]) : plural(paths.length, 'file', 'files');
	}

	/** "Bracket.SLDPRT", or "1,401 files": the files an action touches, in words. */
	function touchedWords(ids, paths) {
		if (ids.length === 1) {
			var hit = findRow(ids[0]);
			if (hit) return hit.row.name;
		}
		return ids.length ? plural(ids.length, 'file', 'files') : filesWords(paths);
	}

	/** The working line for an action, and what its rows say meanwhile. ids: the files it touches. */
	function workingOf(type, f, ids) {
		var paths = f.paths || (f.path ? [f.path] : []);
		var row = findRow(f.fileId);
		ids = ids || [];
		switch (type) {
			case 'checkOut':
				return { line: (f.open ? 'Checking out and opening ' : 'Checking out ') + touchedWords(ids, paths) + '...', row: 'Checking out...' };
			case 'checkIn':
				return { line: 'Checking in ' + touchedWords(ids, paths) + '...', row: 'Checking in...' };
			case 'undoCheckOut':
				return { line: 'Undoing the check out of ' + touchedWords(ids, paths) + '...', row: 'Undoing the check out...' };
			case 'putBackKeptCopy':
				return { line: 'Putting your copy of ' + (row ? row.row.name : 'the file') + ' back...', row: 'Putting your copy back...' };
			case 'keepLocal':
				return { line: 'Keeping ' + filesWords(paths) + ' on this computer only...', row: null };
			case 'saveDown':
				return { line: 'Saving ' + filesWords(paths) + ' in the team\'s SolidWorks year...', row: null };
			case 'launchFile':
				return { line: 'Opening ' + leaf(f.path) + '...', row: null };
			case 'takeBack':
				return { line: 'Force checking in ' + (row ? row.row.name : 'the file') + '...', row: 'Force checking in...' };
			case 'takeBackAll':
				return { line: 'Force checking in ' + plural(f.fileIds.length, 'file', 'files') + '...', row: 'Force checking in...' };
			case 'moveFile':
				return { line: 'Moving ' + leaf(f.path) + '...', row: 'Moving...' };
			case 'renameFile':
				return { line: 'Renaming ' + leaf(f.path) + ' to ' + f.newName + '...', row: 'Renaming...' };
			case 'createFolder':
				return { line: 'Making the folder ' + f.name + '...', row: null };
			case 'renameFolder':
				return { line: 'Renaming ' + leaf(f.folder) + ' to ' + f.newName + '...', row: null };
			case 'deleteFolder':
				return { line: 'Deleting ' + leaf(f.folder) + '...', row: null };
			case 'trashFile':
				return { line: 'Moving ' + leaf(f.path) + ' to Trash...', row: 'Moving to Trash...' };
			case 'addFiles':
				return { line: 'Choosing files to add...', row: null };
			case 'dropFiles':
				return { line: 'Adding files...', row: null };
			case 'reportProblem':
				return { line: 'Sending your report...', row: null };
			case 'sendFeedback':
				return { line: 'Sending your feedback...', row: null };
			case 'turnOnBadges':
				return { line: 'Waiting for the admin to type a password...', row: null };
			case 'enterPin':
				return { line: 'Checking your PIN...', row: null };
			case 'setPinsRequired':
				return { line: f.on ? 'Turning PINs on...' : 'Turning PINs off...', row: null };
		}
		return { line: null, row: null };
	}

	/** Sends an action and shows at once that it is under way; its actionResult comes back
	 *  to the quiet line at the foot. how: { key: the control pressed, words: a line of its own }. */
	function act(type, fields, how) {
		// The files it touches, counted before it goes (the answer changes them).
		var touched = affectedOf(type, fields || {});
		var id = bridge.send(type, fields);
		if (!id) return id;
		how = how || {};
		var w = workingOf(type, fields || {}, touched);
		var ids = {};
		touched.forEach(function (fileId) {
			ids[fileId] = true;
		});
		ui.pending[id] = {
			type: type,
			key: how.key || null,
			ids: ids,
			count: touched.length,
			// An action on many files: its answer is kept as the Last action, until OK.
			bulk: touched.length > 1 || type === 'takeBackAll' || type === 'addFiles' || type === 'dropFiles',
			row: w.row
		};
		showWorking(how.words || w.line);
		startWorking(id);
		return id;
	}

	/** The line at the foot while an action is under way: its words and a spinner. */
	function showWorking(words) {
		if (!words) return;
		clearTimeout(ui.resultTimer);
		resultWord.textContent = words;
		resultBox.setAttribute('data-tone', 'ok');
		resultBox.setAttribute('data-working', 'true');
		resultBox.setAttribute('aria-busy', 'true');
		resultBox.setAttribute('data-on', 'true');
	}

	/** Plain words for a message that came from code (help.js); plain words pass through. */
	function plainHelp(message) {
		return message && window.ArmoryHelp ? window.ArmoryHelp.say(message) : message;
	}

	/** The host's word on an action: a small tag at the window's foot, read out by a
	 *  screen reader, that fades after a while. Never an alert, never a focus change. */
	function showResult(ok, message) {
		if (!message) {
			// An answer with nothing to say (a file picker closed): the working line goes.
			if (resultBox.getAttribute('data-working') === 'true') resultBox.setAttribute('data-on', 'false');
			resultBox.removeAttribute('data-working');
			resultBox.removeAttribute('aria-busy');
			return;
		}
		resultBox.removeAttribute('data-working');
		resultBox.removeAttribute('aria-busy');
		// A problem says what happened and the one thing to do, never a raw error (help.js).
		resultWord.textContent = ok ? message : plainHelp(message);
		resultBox.setAttribute('data-tone', ok ? 'ok' : 'look');
		resultBox.setAttribute('data-on', 'true');
		var glyph = resultBox.querySelector('use');
		if (glyph) glyph.setAttribute('href', ok ? '#i-check' : '#i-note');
		clearTimeout(ui.resultTimer);
		ui.resultTimer = setTimeout(function () {
			resultBox.setAttribute('data-on', 'false');
		}, 8000);
	}

	function runNotice(keyName) {
		var n = (ui.view.notices || []).filter(function (x) {
			return x.key === keyName;
		})[0];
		if (!n || !n.action) return;
		var a = n.action;
		var paths = a.paths || [];
		switch (a.command) {
			case 'saveBlockedAction':
				act('saveBlockedAction', { key: n.key }, { key: 'nt-act-' + n.key });
				break;
			case 'expand':
				toggleExpand(n.key);
				break;
			case 'dismissNotice':
				bridge.send('dismissNotice', { key: n.key });
				break;
			case 'checkOut':
				act('checkOut', { paths: paths, open: false }, { key: 'nt-act-' + n.key });
				break;
			case 'checkIn':
			case 'undoCheckOut':
				act(a.command, { paths: paths }, { key: 'nt-act-' + n.key });
				break;
			case 'launchFile':
				if (paths[0]) act('launchFile', { path: paths[0] }, { key: 'nt-act-' + n.key });
				break;
			case 'showInFolder':
				if (paths[0]) bridge.send('showInFolder', { path: paths[0] });
				break;
			case 'openRecovery':
				bridge.send('openRecovery', { path: paths[0] || '' });
				break;
			case 'openVault':
			case 'chooseVaultRoot':
				bridge.send(a.command);
				break;
			case 'openFile':
				var first = (n.items || []).filter(function (it) {
					return it.fileId;
				})[0];
				if (first) openFile(first.fileId, 'nt-act-' + n.key);
				break;
			default:
				if (bridge.ACTIONS.indexOf(a.command) >= 0) act(a.command, { paths: paths }, { key: 'nt-act-' + n.key });
		}
	}

	function toggleExpand(keyName) {
		if (ui.expanded[keyName]) delete ui.expanded[keyName];
		else {
			ui.expanded[keyName] = true;
			askNoticeItems(keyName);
		}
		render();
	}

	/** An open card's whole list is asked for once its count is not the one the page has (the
	 *  view carries at most 200 items of a card; the host answers every one, grouped by reason). */
	function askNoticeItems(keyName) {
		var n = (ui.view && ui.view.notices ? ui.view.notices : []).filter(function (x) {
			return x.key === keyName;
		})[0];
		if (!n) return false;
		var have = ui.noticeFull[keyName];
		if (have && (have.count === n.count || have.asking === n.count)) return false;
		ui.noticeFull[keyName] = { count: have ? have.count : -1, groups: have ? have.groups : null, asking: n.count };
		bridge.send('readNoticeItems', { key: keyName });
		return true;
	}

	/** The host's answer: the card's list is drawn from it while the card's count is the same. */
	function noticeItemsRead(message) {
		if (!ui.expanded[message.key]) return;
		ui.noticeFull[message.key] = { count: message.count, groups: message.groups, asking: null };
		render();
		routeAnswered('noticeItems');
	}

	/* ------------------------------------------------------- Long lists */

	/*
	 * A long list draws only the rows near the view: a spacer above them and one below
	 * (heights through CSSOM) hold the room of the rows left out, so the scroll bar and
	 * "N more files below" tell the truth. Every row is --vrow-h tall. The row Tab enters
	 * on, the focused row and the row Back returns to are always drawn too, with spacers
	 * between, so neither focus nor Back ever lands on nothing.
	 */
	var lists = {};
	var listGen = 0;

	function registerList(def) {
		// A new generation of the list's items: each drawn row is checked against it once.
		def.gen = ++listGen;
		def.active = clamp(ui.active[def.id] || 0, 0, Math.max(0, def.items.length - 1));
		// A reason's line is not a row to stand on: Tab enters on the file after it.
		while (def.items[def.active] && def.items[def.active].kind === 'reason' && def.active < def.items.length - 1) def.active++;
		lists[def.id] = def;
		return '<ul class="vlist' + (def.cls ? ' ' + def.cls : '') + '" id="' + def.id + '" aria-label="' + esc(def.label) + '" data-total="' + def.items.length + '"></ul>';
	}

	function rowHeight(ul) {
		return parseFloat(getComputedStyle(ul).getPropertyValue('--vrow-h')) || 64;
	}

	/** The list index a control key points at ("row-f-wheel-hub" is f-wheel-hub's row). */
	function indexOfKey(list, controlKey) {
		if (!controlKey) return -1;
		if (!list.keys) {
			list.keys = {};
			list.items.forEach(function (x, i) {
				list.keys[list.key(x)] = i;
			});
		}
		var k = String(controlKey).replace(/^[a-z]+-/, '');
		return k in list.keys ? list.keys[k] : -1;
	}

	function mountLists(blind) {
		Object.keys(lists).forEach(function (id) {
			mountList(lists[id], blind);
		});
	}

	/** Draws the rows a list needs now. `blind` draws where it was last, without
	 *  measuring anything (so a fresh page is its full height before any layout read). */
	function mountList(list, blind) {
		var ul = document.getElementById(list.id);
		if (!ul) return;
		var n = list.items.length;
		var h = (list.h = rowHeight(ul));
		var grid = ul.classList.contains('file-tiles') || ul.classList.contains('compact-folders');
		var cols = list.cols = grid ? Math.max(1, Math.floor(ul.clientWidth / (ul.classList.contains('file-tiles') ? 250 : 210))) : 1;
		var a;
		var b;
		if (blind) {
			var r = ui.vrange[list.id] || [0, 2 * OVERSCAN];
			a = clamp(r[0], 0, n);
			b = clamp(Math.max(r[1], a + 2 * OVERSCAN), 0, n);
		} else {
			var sc = list.scrollEl() || scroller;
			var sr = sc.getBoundingClientRect();
			var ur = ul.getBoundingClientRect();
			var first = Math.floor((sr.top - ur.top) / h) * cols;
			var last = Math.ceil((sr.bottom - ur.top) / h) * cols;
			a = clamp(first - OVERSCAN, 0, n);
			b = clamp(last + OVERSCAN, 0, n);
			if (b <= a) {
				// The list is out of view: keep a few rows at the edge nearest the view.
				if (first >= n) {
					a = Math.max(0, n - OVERSCAN);
					b = n;
				} else {
					a = 0;
					b = Math.min(n, OVERSCAN);
				}
			}
		}
		ui.vrange[list.id] = [a, b];
		var want = {};
		for (var i = a; i < b; i++) want[i] = true;
		want[list.active] = n > 0;
		ui.pin.forEach(function (k) {
			var at = indexOfKey(list, k);
			if (at >= 0) want[at] = true;
		});
		var idx = Object.keys(want)
			.filter(function (k) {
				return want[k];
			})
			.map(Number)
			.sort(function (x, y) {
				return x - y;
			});

		// Reuse the rows already drawn whose words are the same (a row that changed is drawn
		// again, keeping its picture); parse the new ones in one go.
		var have = {};
		for (var c = ul.firstElementChild; c; c = c.nextElementSibling) if (c.hasAttribute('data-vkey')) have[c.getAttribute('data-vkey')] = c;
		var nodes = [];
		var fresh = [];
		idx.forEach(function (i) {
			var x = list.items[i];
			var k = list.key(x);
			var old = have[k];
			if (old && old._gen === list.gen && old.getAttribute('data-i') === String(i)) {
				nodes.push(old);
				return;
			}
			var html = list.row(x, i, false);
			if (old && old._html === html) {
				old._gen = list.gen;
				nodes.push(old);
				return;
			}
			nodes.push(null);
			fresh.push({ at: nodes.length - 1, html: html, old: old || null });
		});
		if (fresh.length) {
			var tpl = document.createElement('template');
			tpl.innerHTML = fresh
				.map(function (f) {
					return f.html;
				})
				.join('');
			var made = tpl.content.children;
			var arr = [];
			for (var m = 0; m < made.length; m++) arr.push(made[m]);
			fresh.forEach(function (f, j) {
				var node = arr[j];
				node._html = f.html;
				node._gen = list.gen;
				keepThumbs(node, f.old);
				nodes[f.at] = node;
			});
		}
		// A grid positions only the visible cells. Its height represents every cell.
		if (grid) {
			ul.style.position = 'relative'; ul.style.height = Math.ceil(n / cols) * h + 'px';
			nodes.forEach(function (node, j) {
				var i = idx[j]; node.style.position = 'absolute'; node.style.top = Math.floor(i / cols) * h + 'px';
				node.style.left = (i % cols) * 100 / cols + '%'; node.style.width = 100 / cols + '%';
			});
			var keepGrid = new Set(nodes);
			Array.prototype.slice.call(ul.children).forEach(function (node) { if (!keepGrid.has(node)) ul.removeChild(node); });
			var gridRef = ul.firstChild;
			nodes.forEach(function (node) { if (node === gridRef) gridRef = gridRef.nextSibling; else ul.insertBefore(node, gridRef); });
			markActive(ul, list); return;
		}
		ul.style.position = ''; ul.style.height = '';
		nodes.forEach(function (node) { node.style.position = ''; node.style.top = ''; node.style.left = ''; node.style.width = ''; });
		// Spacers between runs, and above and below.
		var out = [];
		var prev = -1;
		idx.forEach(function (i, j) {
			var gap = i - prev - 1;
			if (gap > 0 || (j === 0 && i === 0)) out.push(spacer(gap * h));
			out.push(nodes[j]);
			prev = i;
		});
		out.push(spacer((n - prev - 1) * h));
		if (!idx.length) out = [spacer(n * h)];

		var keep = new Set(out);
		Array.prototype.slice.call(ul.children).forEach(function (el) {
			if (!keep.has(el)) ul.removeChild(el);
		});
		var ref = ul.firstChild;
		out.forEach(function (node) {
			if (node === ref) ref = ref.nextSibling;
			else ul.insertBefore(node, ref);
		});
		markActive(ul, list);
	}

	/** The list's one row in the Tab order (every row is drawn out of it). */
	function markActive(ul, list) {
		var on = ul.querySelectorAll('[data-rove][tabindex="0"]');
		for (var i = 0; i < on.length; i++) {
			var li = on[i].closest('li[data-i]');
			if (!li || li.getAttribute('data-i') !== String(list.active)) on[i].setAttribute('tabindex', '-1');
		}
		var row = ul.querySelector('li[data-i="' + list.active + '"]');
		if (!row) return;
		var ctl = row.querySelectorAll('[data-rove]');
		for (var j = 0; j < ctl.length; j++) ctl[j].setAttribute('tabindex', '0');
	}

	function spacer(px) {
		var li = document.createElement('li');
		li.className = 'vspacer';
		li.setAttribute('aria-hidden', 'true');
		li.style.height = Math.max(0, px) + 'px';
		return li;
	}

	/** Moves the row Tab enters the list on. Only drawn rows carry tabindex. */
	function setActive(list, i) {
		var ul = document.getElementById(list.id);
		if (!ul || i === list.active) return;
		var roves = function (at, t) {
			var li = ul.querySelector('li[data-i="' + at + '"]');
			if (!li) return;
			var ctl = li.querySelectorAll('[data-rove]');
			for (var j = 0; j < ctl.length; j++) ctl[j].setAttribute('tabindex', t);
		};
		roves(list.active, '-1');
		list.active = i;
		ui.active[list.id] = i;
		roves(i, '0');
	}

	/** Arrow keys, Home, End and Page keys move between a list's rows, scrolling and
	 *  drawing as they go, and keep to the same kind of key (row, pick, Open). */
	function moveInList(list, to, role) {
		var ul = document.getElementById(list.id);
		var n = list.items.length;
		to = clamp(to, 0, n - 1);
		// A reason's line is stepped over, in the direction the keys go.
		if (list.items[to] && list.items[to].kind === 'reason') {
			var step = to >= (list.active || 0) ? 1 : -1;
			if (to + step >= 0 && to + step < n) to += step;
		}
		setActive(list, to);
		var sc = list.scrollEl() || scroller;
		var sr = sc.getBoundingClientRect();
		var ur = ul.getBoundingClientRect();
		var top = ur.top + Math.floor(to / (list.cols || 1)) * list.h;
		var bottom = top + list.h;
		// The pinned folder keys, or the selection bar, cover the top of the column: a row is
		// in sight only below them (X-sticky-focus).
		var shade = pinnedDepth(sc) + 8;
		if (top < sr.top + shade) sc.scrollTop -= sr.top + shade - top;
		else if (bottom > sr.bottom - 8) sc.scrollTop += bottom - (sr.bottom - 8);
		ui.pin = [];
		mountList(list, false);
		var li = ul.querySelector('li[data-i="' + to + '"]');
		if (!li) return;
		var ctl = li.querySelector('[data-rove="' + role + '"]') || li.querySelector('[data-rove="row"]');
		if (ctl) ctl.focus({ preventScroll: true });
		updateCues();
	}

	/* ------------------------------------------------------ Scroll cues */

	/*
	 * A region with more below says so: a fade at its foot and a small tag counting the
	 * files still out of sight, counted from the data for a long list (most of its rows
	 * are not drawn). The wide Home's recessed column has its own; the window has one for
	 * everything else. Paint only, no pointer events, hidden from screen readers.
	 */
	function below(box) {
		if (box.scrollHeight <= box.clientHeight + 1) return null;
		if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) return null;
		var limit = box.getBoundingClientRect().bottom - 28;
		var n = 0;
		var files = true;
		var rows = box.querySelectorAll('.row, .attn-card, .history-list > li');
		for (var i = 0; i < rows.length; i++) {
			if (rows[i].closest('.vlist')) continue;
			if (rows[i].getBoundingClientRect().top >= limit) {
				n++;
				if (!rows[i].matches('.row')) files = false;
			}
		}
		Object.keys(lists).forEach(function (id) {
			var l = lists[id];
			var ul = document.getElementById(id);
			if (!ul || !l.h || (l.scrollEl() || scroller) !== box) return;
			var ur = ul.getBoundingClientRect();
			var k = clamp(Math.ceil((limit - ur.top) / l.h) * (l.cols || 1), 0, l.items.length);
			n += l.items.length - k;
			for (var j = k; j < l.items.length && files; j++) if (l.items[j].kind !== 'file' && l.items[j].kind !== 'mine') files = false;
		});
		return { n: n, files: files };
	}

	function setCue(el, more) {
		if (!el) return;
		el.setAttribute('data-on', more ? 'true' : 'false');
		var word = el.querySelector('.cue-word');
		var text = !more ? '' : more.n && more.files ? plural(more.n, 'more file', 'more files') + ' below' : 'More below';
		if (word.textContent !== text) word.textContent = text;
	}

	function updateCues() {
		var r = recessEl();
		var own = r && getComputedStyle(r).overflowY !== 'visible';
		setCue(document.getElementById('recess-cue'), own ? below(r) : null);
		setCue(windowCue, below(scroller));
		setPinned(own ? r : scroller);
	}

	/** How far down from a scroller's top its pinned parts reach (the folder's keys, or the
	 *  selection bar, stuck at its top), in pixels; 0 when none is stuck there. */
	function pinnedDepth(sc) {
		var top = sc.getBoundingClientRect().top;
		var depth = 0;
		var parts = sc.querySelectorAll('.sel-bar, .browser-head');
		for (var i = 0; i < parts.length; i++) {
			var cs = getComputedStyle(parts[i]);
			if (cs.position !== 'sticky') continue;
			var r = parts[i].getBoundingClientRect();
			// Stuck: at the scroller's top, not lower down in its own place.
			if (r.top <= top + Math.abs(parseFloat(cs.top) || 0) + 1) depth = Math.max(depth, r.bottom - top);
		}
		return Math.max(0, depth);
	}

	/** Focus and scrollIntoView keep clear of the pinned parts (scroll-padding in app.css). */
	function setPinned(sc) {
		if (!sc) return;
		var head = sc.querySelector('.sel-bar') || sc.querySelector('.browser-head');
		var px = 0;
		if (head && getComputedStyle(head).position === 'sticky') px = Math.max(0, head.offsetHeight + (parseFloat(getComputedStyle(head).top) || 0)) + 8;
		var value = px + 'px';
		if (sc._pinned !== value) {
			sc._pinned = value;
			sc.style.setProperty('--pinned', value);
		}
	}

	var framed = false;
	function onScroll() {
		if (framed) return;
		framed = true;
		requestAnimationFrame(function () {
			framed = false;
			ui.pin = [activeKey(), ui.returnKey];
			mountLists(false);
			updateCues();
		});
	}

	/* --------------------------------------------------------- Navigation */

	function partialDetail(fileId) {
		var found = findRow(fileId);
		if (found) {
			return {
				fileId: fileId,
				name: found.row.name,
				path: found.row.path,
				project: found.project.name,
				folder: found.folder.path,
				status: found.row.status,
				checkout: found.row.checkout,
				releaseNotChecked: found.row.releaseNotChecked,
				canTakeBack: found.project.canTakeBack,
				history: null
			};
		}
		var mine = (ui.view.myFiles || []).filter(function (f) {
			return f.fileId === fileId;
		})[0];
		var path = mine ? mine.path : '';
		return {
			fileId: fileId,
			name: mine ? mine.name : 'File',
			path: path,
			project: path.split('/')[0] || '',
			folder: '',
			status: mine && mine.status ? mine.status : 'synced',
			checkout: mine ? mine.checkout : { state: 'available', label: 'Available', name: null, email: null, device: null, since: null },
			releaseNotChecked: false,
			canTakeBack: false,
			history: null
		};
	}

	function focusHeading() {
		var h = document.getElementById('detail-title');
		if (h) h.focus({ preventScroll: true });
	}

	/** Moves the view to a file's detail: the screen changes, scrolls to the top and the heading takes focus. */
	function openFile(fileId, fromKey) {
		navigation.before();
		if (ui.screen === 'home') {
			ui.homeScroll = scroller.scrollTop;
			ui.homeRecess = recessTop();
		}
		ui.returnKey = fromKey || null;
		ui.freshDraw = ui.screen === 'detail' && !!ui.detail && ui.detail.fileId !== fileId;
		ui.screen = 'detail';
		ui.detail = partialDetail(fileId);
		ui.waitingForDetail = true;
		bridge.send('openFile', { fileId: fileId });
		render();
		scroller.scrollTop = 0;
		focusHeading();
		updateCues();
		navigation.after();
	}

	function back() {
		navigation.before();
		ui.screen = 'home';
		ui.detail = null;
		render();
		scroller.scrollTop = ui.homeScroll;
		setRecessTop(ui.homeRecess);
		mountLists(false);
		var target = ui.returnKey ? document.querySelector('[data-key="' + sel(ui.returnKey) + '"]') : null;
		(target || document.querySelector('[data-key="hdr-vault"]')).focus({ preventScroll: true });
		if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
		updateCues();
		navigation.after();
	}

	/** Into a folder (or back up to one): the selection is for one folder at a time, and
	 *  the list starts at its top. */
	function goFolder(path, fromKey) {
		navigation.before();
		var place = browserPlace();
		ui.folders[place.project.id] = path;
		clearPicked();
		ui.active['vl-browser'] = 0;
		ui.vrange['vl-browser'] = null;
		render();
		var head = document.querySelector('.browser-head');
		var sc = homeScroller();
		if (head) {
			var top = head.getBoundingClientRect().top - sc.getBoundingClientRect().top;
			if (top < 0 || top > sc.clientHeight * 0.6) sc.scrollTop += top - 8;
		}
		mountList(lists['vl-browser'] || { items: [] }, false);
		var focus = document.querySelector('#vl-browser [data-rove="row"][tabindex="0"]') || document.querySelector('.crumb-here');
		if (fromKey && focus && focus.focus) focus.focus({ preventScroll: true });
		updateCues();
		navigation.after();
	}

	/* ------------------------------------------------------- Dropping files */

	// Only an in-window drag can move an existing file. Foreign text/URLs never become
	// file paths. The engine rechecks the selected identity, project and permissions.
	var movingFile = null;
	function clearMoveDrag() {
		movingFile = null;
		document.querySelectorAll('[data-move-over]').forEach(function (el) { el.removeAttribute('data-move-over'); });
	}
	document.addEventListener('dragstart', function (e) {
		var el = e.target.closest && e.target.closest('[data-drag-file]');
		var hit = el && ui.index.byPath[el.getAttribute('data-drag-file')];
		if (!hit || !hit.row.fileId) return;
		var state = checkoutOf(hit.row).state;
		if (hit.project.archived || (state !== 'available' && state !== 'mine')) { e.preventDefault(); return; }
		movingFile = { path: hit.row.path, fileId: hit.row.fileId, projectId: hit.project.id, email: ui.view.account.email };
		e.dataTransfer.setData('application/x-armory-file', hit.row.fileId);
		e.dataTransfer.effectAllowed = 'move';
	});
	document.addEventListener('dragend', clearMoveDrag);
	document.addEventListener('dragover', function (e) {
		if (!movingFile) return;
		e.preventDefault();
		document.querySelectorAll('[data-move-over]').forEach(function (el) { el.removeAttribute('data-move-over'); });
		var target = e.target.closest && e.target.closest('[data-move-folder]');
		var place = browserPlace();
		var ok = target && place && place.project.id === movingFile.projectId && ui.view.account.email === movingFile.email;
		e.dataTransfer.dropEffect = ok ? 'move' : 'none';
		if (ok) target.setAttribute('data-move-over', 'true');
	});
	document.addEventListener('drop', function (e) {
		if (!movingFile) return;
		e.preventDefault();
		var target = e.target.closest && e.target.closest('[data-move-folder]');
		var place = browserPlace(); var source = movingFile;
		clearMoveDrag();
		if (!target || !place || place.project.id !== source.projectId || ui.view.account.email !== source.email) return;
		act('moveFile', { path: source.path, fileId: source.fileId, projectId: source.projectId, folder: target.getAttribute('data-move-folder') });
	});

	function hasFiles(e) {
		var t = e.dataTransfer && e.dataTransfer.types;
		return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0;
	}

	function dropZoneOf(el) {
		return el && el.closest ? el.closest('[data-drop]') : null;
	}

	function paintDrag() {
		var zone = document.querySelector('[data-drop]');
		if (zone) zone.setAttribute('data-drag', ui.drag ? 'true' : 'false');
	}

	function setDrag(on) {
		if (ui.drag === on) return;
		ui.drag = on;
		paintDrag();
	}

	// A file dropped anywhere never opens in the window; one dropped on the open folder's
	// list is copied in by the host, which reads each File's path.
	document.addEventListener('dragover', function (e) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		var ok = !!dropZoneOf(e.target);
		e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
		setDrag(ok);
	});
	document.addEventListener('dragleave', function (e) {
		if (!dropZoneOf(e.relatedTarget)) setDrag(false);
	});
	document.addEventListener('drop', function (e) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		setDrag(false);
		if (!dropZoneOf(e.target) || !ui.view) return;
		var files = e.dataTransfer.files;
		if (!files || !files.length) return;
		var place = browserPlace();
		bridge.sendWithFiles('dropFiles', { projectId: place.project.id, folder: place.folder }, files);
	});

	/* ------------------------------------------------------------ Tooltips */

	/*
	 * Every control says what it does (0.3.3, N1). Hold the mouse on a control for about three
	 * quarters of a second, or reach it with Tab, and one small card says it in a sentence: under
	 * the control, or over it near the window's foot, always inside the window, at most 280px
	 * wide. One card (#tip) for the whole window, in the theme's own colors; inside an open dialog
	 * it moves into the dialog, so it shows above the dialog's scrim. It goes on a click, any key,
	 * a scroll, when its control is drawn again or leaves, and on Escape (which then does nothing
	 * else). A key that is off says why: it is aria-disabled, never disabled, so the mouse still
	 * reaches it. While the card shows, its control is described by it (aria-describedby).
	 */
	var TIP_HOVER = 750;
	var TIP_FOCUS = 300;
	var tipEl = document.getElementById('tip');
	var tips = { on: null, timer: 0, shown: false, quiet: null, x: null };

	/** The control (or tagged words) a node belongs to, when it has something to say. */
	function tipTarget(node) {
		var el = node && node.nodeType === 1 ? node : node ? node.parentElement : null;
		el = el && el.closest ? el.closest('[data-tip]') : null;
		return el && el.getAttribute('data-tip') ? el : null;
	}

	function scheduleTip(el, wait, x) {
		hideTip();
		tips.on = el;
		tips.x = x == null ? null : x;
		tips.timer = setTimeout(function () {
			showTip(el);
		}, wait);
	}

	function showTip(el) {
		tips.timer = 0;
		if (tips.on !== el || !el.isConnected || ui.shooting) return;
		var words = el.getAttribute('data-tip');
		if (!words) return;
		// Under a modal dialog the page is inert and drawn below the dialog: the card goes into it.
		var home = el.closest('dialog[open]') || document.body;
		if (tipEl.parentNode !== home) home.appendChild(tipEl);
		tipEl.textContent = words;
		tipEl.hidden = false;
		tipEl.removeAttribute('data-on');
		placeTip(el);
		describedBy(el, true);
		tips.shown = true;
		requestAnimationFrame(function () {
			if (tips.shown && tips.on === el) tipEl.setAttribute('data-on', 'true');
		});
	}

	/** Under its control, or over it when there is no room below; inside the window either way. */
	function placeTip(el) {
		var r = el.getBoundingClientRect();
		tipEl.style.left = '0px';
		tipEl.style.top = '0px';
		var t = tipEl.getBoundingClientRect();
		var edge = 8;
		var gap = 8;
		// A wide target (a whole row) points from where the mouse is; anything else from its middle.
		var x = tips.x != null && r.width > 320 ? tips.x : r.left + r.width / 2;
		var left = clamp(x - t.width / 2, edge, Math.max(edge, innerWidth - edge - t.width));
		var below = r.bottom + gap;
		var top = below + t.height <= innerHeight - edge ? below : r.top - gap - t.height;
		top = clamp(top, edge, Math.max(edge, innerHeight - edge - t.height));
		tipEl.style.left = Math.round(left) + 'px';
		tipEl.style.top = Math.round(top) + 'px';
		tipEl.setAttribute('data-place', top < r.top ? 'above' : 'below');
	}

	/** The control is described by the card while it shows (its own describedby ids kept). */
	function describedBy(el, on) {
		var ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (id) {
			return id && id !== 'tip';
		});
		if (on) ids.push('tip');
		if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
		else el.removeAttribute('aria-describedby');
	}

	function hideTip() {
		clearTimeout(tips.timer);
		tips.timer = 0;
		if (tips.on) describedBy(tips.on, false);
		tips.on = null;
		if (!tips.shown) return;
		tips.shown = false;
		tipEl.hidden = true;
		tipEl.removeAttribute('data-on');
	}

	/** After a redraw: a card whose control is gone goes with it; one still there moves with it. */
	function tipAfterRender() {
		var el = tips.on;
		if (!el) return;
		if (!el.isConnected || !el.getAttribute('data-tip')) return hideTip();
		if (!tips.shown) return;
		if (tipEl.textContent !== el.getAttribute('data-tip')) tipEl.textContent = el.getAttribute('data-tip');
		placeTip(el);
		describedBy(el, true);
	}

	document.addEventListener('pointerover', function (e) {
		if (e.pointerType === 'touch') return;
		var t = tipTarget(e.target);
		if (t !== tips.quiet) tips.quiet = null;
		if (!t || t === tips.on || t === tips.quiet) return;
		scheduleTip(t, TIP_HOVER, e.clientX);
	});
	document.addEventListener('pointerout', function (e) {
		var to = tipTarget(e.relatedTarget);
		if (tips.quiet && to !== tips.quiet) tips.quiet = null;
		if (tips.on && to !== tips.on) hideTip();
	});
	// A click answers the question the card would: the card goes, and stays away from that
	// control until the mouse leaves it.
	document.addEventListener(
		'pointerdown',
		function (e) {
			hideTip();
			tips.quiet = tipTarget(e.target);
		},
		true
	);
	document.addEventListener('focusin', function (e) {
		var t = tipTarget(e.target);
		if (!t || t !== e.target || t === tips.on) return;
		var visible = false;
		try {
			visible = t.matches(':focus-visible');
		} catch (err) {
			visible = false;
		}
		if (visible) scheduleTip(t, TIP_FOCUS, null);
	});
	document.addEventListener('focusout', function (e) {
		if (tips.on && e.target === tips.on) hideTip();
	});
	document.addEventListener(
		'keydown',
		function (e) {
			if (!tips.on) return;
			var shown = tips.shown;
			hideTip();
			// Escape closes the card. An active search also clears its words below.
			if (e.key === 'Escape' && shown && !(ui.fileSearch.text && document.getElementById('file-search') && !sheet.open && !ask.open)) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
		},
		true
	);
	document.addEventListener('scroll', hideTip, { capture: true, passive: true });
	document.addEventListener('wheel', hideTip, { capture: true, passive: true });
	window.addEventListener('blur', hideTip);

	/* ------------------------------------------------------------ Events */

	document.addEventListener('click', function (e) {
		var el = e.target.closest ? e.target.closest('[data-action]') : null;
		// A chip in a row sits above the row's key so it keeps the arrow cursor (a tag is
		// never a button); a click on it is still a click on the row.
		if (!el && e.target.closest && e.target.closest('.row .chip')) el = e.target.closest('.row-main').querySelector('.row-hit');
		// Off (disabled, or aria-disabled so its tip can say why), or busy with an action the host
		// has not answered yet: a press does nothing.
		if (!el || el.disabled || el.getAttribute('aria-busy') === 'true' || el.getAttribute('aria-disabled') === 'true') return;
		var action = el.getAttribute('data-action');
		var path = el.getAttribute('data-path');
		var from = el.getAttribute('data-key');
		if (pickerClick(action, el, from)) return;
		switch (action) {
			case 'momentDone':
				if (window.ArmoryMoments) window.ArmoryMoments.done(el.getAttribute('data-moment'));
				ui.moment = null;
				ui.freshDraw = true;
				render();
				break;
			case 'searchMe':
				ui.fileSearch.checkout ^= 1;
				applyFileSearch();
				break;
			case 'searchOthers':
				ui.fileSearch.checkout ^= 2;
				applyFileSearch();
				break;
			case 'searchChanged':
				ui.fileSearch.changed = !ui.fileSearch.changed;
				applyFileSearch();
				break;
			case 'searchClear':
				ui.fileSearch.text = '';
				applyFileSearch();
				break;
			case 'searchReset':
				resetFileSearch();
				applyFileSearch();
				break;
			case 'openFile':
				openFile(el.getAttribute('data-file-id'), from);
				break;
			case 'back':
				if (!navigation.go(-1)) back();
				break;
			case 'showInFolder':
				bridge.send('showInFolder', { path: path });
				break;
			case 'launch':
				act('launchFile', { path: path }, { key: from });
				break;
			case 'checkOut':
				act('checkOut', { paths: [path], open: false }, { key: from });
				break;
			case 'checkOutOpen':
				act('checkOut', { paths: [path], open: true }, { key: from });
				break;
			case 'checkIn':
				act('checkIn', { paths: [path] }, { key: from });
				break;
			case 'undoCheckOut':
				act('undoCheckOut', { paths: [path] }, { key: from });
				break;
			case 'askTakeBack':
				askTakeBack([findRow(el.getAttribute('data-file-id'))], from);
				break;
			case 'putBack':
				act('putBackKeptCopy', { fileId: el.getAttribute('data-file-id'), versionId: el.getAttribute('data-version') }, { key: from });
				break;
			case 'promptCheckOut':
				// Check out and reopen: the host checks it out, then opens it again here once
				// SolidWorks has closed it (until then it says to close it first).
				act('checkOut', { paths: [path], open: true }, { key: from });
				ui.promptGone = promptKey(ui.view.prompt);
				render();
				break;
			case 'promptLater':
				// Not now: this one question goes; the next time SolidWorks opens the file, it asks again.
				if (ui.view.prompt) bridge.send('dismissNotice', { key: promptKey(ui.view.prompt) });
				ui.promptGone = promptKey(ui.view.prompt);
				render();
				break;
			case 'select':
				togglePick(path, e.shiftKey);
				break;
			case 'selCheckOut':
			case 'selCheckIn':
			case 'selUndo':
				var paths = pickedRows().map(function (h) {
					return h.row.path;
				});
				if (action === 'selCheckOut') act('checkOut', { paths: paths, open: false }, { key: from });
				else if (action === 'selCheckIn') act('checkIn', { paths: paths }, { key: from });
				else act('undoCheckOut', { paths: paths }, { key: from });
				break;
			case 'askTakeBackPicked':
				askTakeBack(pickedRows(), from);
				break;
			case 'askForceAll':
				var at = browserPlace();
				askTakeBack(
					rowsUnder(at.pi, at.folder).map(function (r) {
						return { row: r, project: at.project };
					}),
					from
				);
				break;
			case 'selectAll':
				var all = folderFiles();
				var every = all.length > 0 && all.every(function (p) {
					return ui.selected[p];
				});
				// The head's box lets go of them all again; the selection bar's key only adds.
				if (every && from === 'sel-all') clearPicked();
				else
					all.forEach(function (p) {
						setPicked(p, true);
					});
				render();
				break;
			case 'selClear':
				clearPicked();
				render();
				var first = document.querySelector('#vl-browser [data-rove="sel"][tabindex="0"]') || document.querySelector('.crumb-here');
				if (first && first.focus) first.focus({ preventScroll: true });
				break;
			case 'folder':
				goFolder(el.getAttribute('data-folder') || '', from);
				break;
			case 'askNewFolder':
				askFolder('newFolder', from);
				break;
			case 'askRenameFolder':
				askFolder('renameFolder', from);
				break;
			case 'askDeleteFolder':
				askFolder('deleteFolder', from);
				break;
			case 'fileLayout':
				ui.fileLayout = el.getAttribute('data-layout'); saveFileView(); ui.vrange['vl-browser'] = null; render(); break;
			case 'compactFolders':
				ui.compactFolders = !ui.compactFolders; saveFileView(); render(); break;
			case 'showArchived':
				ui.showArchived = !ui.showArchived; render(); break;
			case 'moveFile':
				var moving = findRow(el.getAttribute('data-file-id'));
				if (moving) act('moveFile', { path: path, fileId: moving.row.fileId, projectId: moving.project.id, folder: document.getElementById('move-folder').value }, { key: from });
				break;
			case 'addFiles':
				var place = browserPlace();
				act('addFiles', { projectId: place.project.id, folder: place.folder }, { key: from });
				break;
			case 'askCheckOutAll':
				askFolder('checkOutAll', from);
				break;
			case 'askRenameFile':
				askRenameFile(path, from);
				break;
			case 'askTrashFile':
				openAsk('trashFile', { path: path, fileId: el.getAttribute('data-file-id'), name: leaf(path) }, from);
				break;
			case 'expandPicture':
				var small = el.querySelector('img.thumb');
				if (small) {
					openAsk('picture', { name: leaf(path), small: small.getAttribute('src'), mesh: el.getAttribute('data-mesh') }, from);
					offer3d(el.getAttribute('data-mesh'));
				}
				break;
			case 'pictureMode':
				showPicture3d(el.getAttribute('data-value') === '3d');
				break;
			case 'folderCheckIn':
				var here = browserPlace();
				act('checkIn', { paths: [folderPathOf(here.pi, here.folder)] }, { key: from });
				break;
			case 'mineCheckIn':
				act('checkIn', { paths: mineFolders(ui.view) }, { key: from });
				break;
			case 'askUndoMine':
				var undoCount = (ui.view.myFiles || []).filter(function (f) {
					return checkoutOf(f).state === 'mine';
				}).length;
				if (undoCount) openAsk('undoMine', { count: undoCount }, from);
				break;
			case 'askOk':
				askOk();
				break;
			case 'askForce':
				askOk(true);
				break;
			case 'askCancel':
				ask.close();
				break;
			case 'notice':
				runNotice(el.getAttribute('data-notice'));
				break;
			case 'expand':
				toggleExpand(el.getAttribute('data-notice'));
				break;
			case 'showTutorial':
				sheet.close();
				if (window.ArmoryFirstSteps) window.ArmoryFirstSteps.show();
				tutorial.start();
				break;
			case 'openSettings':
				openSettings();
				break;
			case 'askReport':
				// Report a problem opens over Home; closing it comes back to the Settings key.
				sheet.close();
				openAsk('report', { kind: 'bug' }, 'hdr-settings');
				break;
			case 'askFeedback':
				// Send feedback opens over Home, from the account panel or from Settings.
				var fromSettings = sheet.open;
				if (fromSettings) sheet.close();
				openFeedback(fromSettings, fromSettings ? 'hdr-settings' : 'feedback');
				break;
			case 'addShot':
				takeShot();
				break;
			case 'removeShot':
				if (ui.ask && ui.ask.kind === 'feedback') {
					ui.ask.shot = null;
					paintShot();
					paintSendKey();
					var addKey = ask.querySelector('[data-key="ask-shot"]');
					if (addKey) addKey.focus();
				}
				break;
			case 'openMyFeedback':
				// From Settings, or from Send feedback (the note being written comes back with Back).
				if (sheet.open) {
					sheet.close();
					openMyFeedback('hdr-settings', null);
				} else if (ui.ask && ui.ask.kind === 'feedback') openMyFeedback(ui.ask.returnKey, feedbackDraft());
				break;
			case 'myFeedbackBack':
				if (ui.ask && ui.ask.kind === 'myFeedback' && ui.ask.ctx.draft) openFeedback(false, ui.ask.returnKey, ui.ask.ctx.draft);
				break;
			case 'reportKind':
				if (ui.ask && (ui.ask.kind === 'report' || ui.ask.kind === 'feedback')) {
					ui.ask.ctx.kind = el.getAttribute('data-value');
					Array.prototype.forEach.call(ask.querySelectorAll('[data-action="reportKind"]'), function (b) {
						b.setAttribute('aria-pressed', String(b === el));
					});
				}
				break;
			case 'openIncidents':
				bridge.send('openIncidents');
				break;
			case 'turnOnBadges':
				// Windows asks for an administrator's password over everything; the answer comes to
				// the window's foot, so Settings steps aside.
				sheet.close();
				act('turnOnBadges', {}, { key: 'hdr-settings' });
				break;
			case 'closeSettings':
				sheet.close();
				break;
			case 'lastOk':
				ui.lastAction = null;
				render();
				var stay = document.querySelector('[data-key="sync-toggle"]') || document.querySelector('[data-key="hdr-settings"]');
				if (stay) stay.focus({ preventScroll: true });
				break;
			case 'toggleStart':
				saveSettings({ startAtSignIn: !ui.view.settings.startAtSignIn });
				break;
			case 'theme':
				// Worn at once: the host's answer only confirms it (0.3.1 waited for it, and
				// a view still carrying the old theme flipped it back for a moment).
				var picked = el.getAttribute('data-value');
				ui.themeWanted = picked;
				// The new colors paint in the next frame, all at once; a view that arrives
				// before that waits for it (N7).
				paintThemeFirst();
				setTheme(effectiveOf(picked, ui.view.effectiveTheme));
				Array.prototype.forEach.call(document.querySelectorAll('[data-action="theme"]'), function (b) {
					b.setAttribute('aria-pressed', String(b.getAttribute('data-value') === picked));
				});
				saveSettings({ theme: picked });
				break;
			case 'takeOverFolder':
				act('takeOverFolder', {}, { key: from, words: 'Checking this folder...' });
				break;
			case 'switchAccount':
				bridge.send('switchAccount');
				break;
			case 'useFolder':
				// A folder of the student's own, next to the one that is taken. Saving it is
				// the same as picking it in Settings; the host answers with a new view.
				saveSettings({ vaultRoot: path });
				break;
			case 'project':
				navigation.before();
				ui.projectId = el.getAttribute('data-project');
				clearPicked();
				render();
				navigation.after();
				break;
			case 'connect':
			case 'cancelConnect':
			case 'signOut':
			case 'pause':
			case 'resume':
			case 'openVault':
			case 'chooseVaultRoot':
				bridge.send(action);
				break;
		}
	});

	document.addEventListener('keydown', function (e) {
		var el = e.target;
		var search = document.getElementById('file-search');
		if (search && !sheet.open && !ask.open && !e.isComposing) {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
				e.preventDefault();
				search.focus();
				search.select();
				return;
			}
			if (e.key === 'Escape' && ui.fileSearch.text) {
				e.preventDefault();
				ui.fileSearch.text = '';
				applyFileSearch();
				return;
			}
		}
		if (e.key === 'Enter' && el && /^ask-pin-/.test(el.id || '')) {
			e.preventDefault();
			askOk();
			return;
		}
		if (pickerKeydown(e)) return;
		// Left and right arrows move between project tabs, as a tab strip should.
		if (el && el.getAttribute && el.getAttribute('role') === 'tab' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
			var tabs = Array.prototype.slice.call(el.parentNode.querySelectorAll('[role="tab"]'));
			var t = tabs.indexOf(el) + (e.key === 'ArrowRight' ? 1 : -1);
			var next = tabs[(t + tabs.length) % tabs.length];
			navigation.before();
			ui.projectId = next.getAttribute('data-project');
			clearPicked();
			render();
			var again = document.querySelector('[data-key="' + sel(next.getAttribute('data-key')) + '"]');
			if (again) again.focus();
			navigation.after();
			e.preventDefault();
			return;
		}
		// Inside a long list: up, down, Home, End and the page keys move between rows.
		var role = el && el.getAttribute ? el.getAttribute('data-rove') : null;
		var ul = role ? el.closest('.vlist') : null;
		var list = ul ? lists[ul.id] : null;
		if (list) {
			var at = Number(el.closest('li[data-i]').getAttribute('data-i'));
			var page = Math.max(1, Math.floor((list.scrollEl() || scroller).clientHeight / list.h) - 1);
			var to = null;
			if (e.key === 'ArrowDown') to = at + (list.cols || 1);
			else if (list.cols > 1 && e.key === 'ArrowRight') to = at + 1;
			else if (list.cols > 1 && e.key === 'ArrowLeft') to = at - 1;
			else if (e.key === 'ArrowUp') to = at - (list.cols || 1);
			else if (e.key === 'Home') to = 0;
			else if (e.key === 'End') to = list.items.length - 1;
			else if (e.key === 'PageDown') to = at + page * (list.cols || 1);
			else if (e.key === 'PageUp') to = at - page * (list.cols || 1);
			if (to !== null) {
				e.preventDefault();
				moveInList(list, to, role);
				return;
			}
		}
		// Ctrl+Enter sends a note or a report from anywhere in its dialog.
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ask.open && ui.ask && (ui.ask.kind === 'feedback' || ui.ask.kind === 'report')) {
			e.preventDefault();
			askOk();
			return;
		}
		if (e.key === 'Enter' && el && el.id === 'ask-name') {
			e.preventDefault();
			askOk();
			return;
		}
		// Escape lets go of every picked file.
		if (e.key === 'Escape' && !sheet.open && !ask.open && Object.keys(ui.selected).length) {
			clearPicked();
			render();
		}
	});

	document.addEventListener('input', function (e) {
		if (e.target && e.target.id === 'file-search') {
			ui.fileSearch.text = e.target.value;
			clearTimeout(ui.fileSearch.timer);
			if (!e.isComposing) ui.fileSearch.timer = setTimeout(applyFileSearch, 180);
		}
		if (e.target && e.target.id === 'project-find') {
			ui.projectFind = e.target.value;
			clearTimeout(ui.projectFindTimer);
			if (!e.isComposing) ui.projectFindTimer = setTimeout(render, 180);
		}
		if (e.target) pickerInput(e.target);
	});
	document.addEventListener('compositionend', function (e) {
		if (e.target && e.target.id === 'file-search') {
			ui.fileSearch.text = e.target.value;
			clearTimeout(ui.fileSearch.timer);
			ui.fileSearch.timer = setTimeout(applyFileSearch, 180);
		}
	});
	document.addEventListener('change', function (e) {
		if (e.target && e.target.id === 'file-order') {
			ui.fileOrder = e.target.value;
			saveFileView();
			applyFileSearch();
		}
		if (e.target && e.target.id === 'file-search-type') {
			ui.fileSearch.type = Number(e.target.value);
			applyFileSearch();
		}
	});

	// Tab into a long list lands on the row it left from.
	document.addEventListener('focusin', function (e) {
		var el = e.target;
		var ul = el && el.closest ? el.closest('.vlist') : null;
		var li = ul ? el.closest('li[data-i]') : null;
		if (li && lists[ul.id]) setActive(lists[ul.id], Number(li.getAttribute('data-i')));
	});

	// Scrolling anywhere (the window, the recessed column, a notice's list) draws the rows
	// now in view and updates the "more below" tags.
	document.addEventListener('scroll', onScroll, { capture: true, passive: true });

	// A thumbnail that arrived shows over its glyph; one Windows has no picture for goes, and
	// the glyph stays. (Image events don't bubble: these listen on the way down.)
	document.addEventListener(
		'load',
		function (e) {
			var img = e.target;
			if (!img || !img.classList || !img.classList.contains('thumb')) return;
			thumbsLoaded[img.getAttribute('src')] = true;
			if (img.parentNode) img.parentNode.setAttribute('data-thumb', 'on');
			// A part or assembly whose 3D preview is here wears the 3D mark on its file page.
			var holder = img.parentNode;
			if (holder && holder.classList.contains('detail-thumb') && holder.getAttribute('data-mesh'))
				markMesh(holder.getAttribute('data-mesh'));
		},
		true
	);
	// The bigger picture has none that big (a STEP tile, an STL drawn here): the small one instead.
	document.addEventListener(
		'error',
		function (e) {
			var img = e.target;
			if (!img || !img.classList || !img.classList.contains('picture-large-img')) return;
			var small = img.getAttribute('data-small');
			if (small && img.getAttribute('src') !== small) img.setAttribute('src', small);
		},
		true
	);
	document.addEventListener(
		'error',
		function (e) {
			var img = e.target;
			if (!img || !img.classList || !img.classList.contains('thumb')) return;
			thumbsMissing[img.getAttribute('src')] = Date.now();
			if (img.parentNode) img.parentNode.removeChild(img);
		},
		true
	);
	window.addEventListener('resize', onScroll);

	// A window the student can't see stops turning the gear.
	document.addEventListener('visibilitychange', function () {
		document.documentElement.setAttribute('data-hidden', document.hidden ? 'true' : 'false');
	});

	sheet.addEventListener('close', function () {
		var k = document.querySelector('[data-key="hdr-settings"]');
		if (k) k.focus();
	});
	ask.addEventListener('close', function () {
		closePicture3d();
		var from = ui.ask && ui.ask.returnKey ? document.querySelector('[data-key="' + sel(ui.ask.returnKey) + '"]') : null;
		ui.ask = null;
		if (from) from.focus({ preventScroll: true });
	});
	// A click on the dim area around a sheet closes it.
	[sheet, ask].forEach(function (d) {
		d.addEventListener('click', function (e) {
			if (e.target !== d || feedbackBusy()) return;
			var r = d.getBoundingClientRect();
			if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
		});
	});
	// A note on its way, or a picture being taken, keeps its dialog (Escape waits for it too).
	ask.addEventListener('cancel', function (e) {
		if (feedbackBusy()) e.preventDefault();
	});
	function feedbackBusy() {
		return !!(ui.ask && (ui.ask.sending || ui.ask.shooting));
	}
	// What was tried: how much of its 1,000 characters is used, near the limit.
	document.addEventListener('input', function (e) {
		if (e.target && e.target.id === 'ask-tried') paintTriedCount();
	});

	/* ------------------------------------------------------- Host messages */

	function markReady() {
		// A demo place still waiting for an answer it draws (routeAnswered calls this again).
		if (Object.keys(ui.waits).length) {
			ui.readyWanted = true;
			return;
		}
		if (ui.ready) return;
		ui.ready = true;
		requestAnimationFrame(function () {
			requestAnimationFrame(function () {
				document.body.classList.remove('preload');
				mountLists(false);
				updateCues();
				document.documentElement.setAttribute('data-ready', 'true');
			});
		});
	}

	/** Applies the demo's place once, after the first view: the screen, the project and
	 *  folder, picked files, an open notice list, a dialog, files held over the list, and
	 *  Home scrolled to the team's files. */
	function applyRoute() {
		if (ui.routed) return;
		ui.routed = true;
		var r = bridge.route();
		if (!r || ui.view.connection !== 'signedIn') return markReady();
		if (r.project) ui.projectId = r.project;
		var place = browserPlace();
		if (place && r.folder != null && place.pi.folders[r.folder]) ui.folders[place.project.id] = r.folder;
		place = browserPlace();
		if (place && r.select && r.select.length) {
			(place.pi.folders[place.folder].files || []).forEach(function (row) {
				if (row.fileId && r.select.indexOf(row.name) >= 0) setPicked(row.path, true);
			});
		}
		if (r.expand) {
			ui.expanded[r.expand] = true;
			// The demo's picture waits for the card's whole list, as the app draws it.
			if (askNoticeItems(r.expand)) waitFor('noticeItems');
		}
		ui.drag = !!r.drag;
		render();
		if (r.screen === 'detail' && r.fileId) {
			ui.routeDialog = r;
			openFile(r.fileId, 'row-' + r.fileId);
			return; // ready when the detail arrives
		}
		if (r.at === 'browser') {
			// The open project's card at the top, under the selection bar when there is one.
			var part = document.querySelector('.browser-group');
			var sc = homeScroller();
			if (part) sc.scrollTop += part.getBoundingClientRect().top - sc.getBoundingClientRect().top;
			var bar = document.querySelector('.sel-bar');
			var card = document.getElementById('project-panel');
			if (bar && card) sc.scrollTop += card.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 12;
			ui.pin = [];
			mountLists(false);
		}
		if (r.screen === 'settings') {
			openSettings();
			if (!ui.myFeedback) waitFor('mine');
		}
		routeDialog(r);
		// A demo state drawn just after a key was pressed (the demo holds the answer).
		if (r.press) {
			var pressed = document.querySelector('[data-key="' + String(r.press).replace(/["\\]/g, '') + '"]');
			if (pressed) pressed.click();
		}
		markReady();
	}

	function routeDialog(r) {
		if (!r || !r.dialog) return;
		if (r.dialog === 'report') openAsk('report', { kind: 'bug' }, 'hdr-settings');
		if (r.dialog === 'feedback') {
			// words: typed in already; shot: a picture taken (offer: and sent, and refused).
			openFeedback(false, 'feedback', r.words ? { body: r.words } : null);
			if (!ui.myFeedback) waitFor('mine');
			if (r.shot) {
				ui.routeShot = r.shot;
				waitFor('shot');
				takeShot();
			}
		}
		if (r.dialog === 'myFeedback') {
			openMyFeedback('hdr-settings', null);
			if (!ui.myFeedback) waitFor('mine');
		}
		if (r.dialog === 'takeBack' && ui.detail) askTakeBack([findRow(ui.detail.fileId)], 'd-takeback');
		if (r.dialog === 'forceAll') {
			var here = browserPlace();
			if (here)
				askTakeBack(
					rowsUnder(here.pi, here.folder).map(function (row) {
						return { row: row, project: here.project };
					}),
					'fk-force'
				);
		}
		else if (r.dialog === 'newFolder' || r.dialog === 'renameFolder' || r.dialog === 'deleteFolder' || r.dialog === 'checkOutAll') askFolder(r.dialog, null);
		else if (r.dialog === 'renameFile') {
			// The first file in the open notice list that Armory doesn't have yet.
			var n = (ui.view.notices || []).filter(function (x) {
				return x.key === r.expand;
			})[0];
			var first = n ? (n.items || []).filter(function (it) {
				return !it.fileId;
			})[0] : null;
			if (first) askRenameFile(first.path, 'rename-ni:' + n.key + ':' + first.path);
		}
	}

	/** Show in Armory, from File Explorer's right-click: a file's detail, or Team files at a
	 *  folder ('' is Home). A file Armory doesn't have yet shows its folder. A question the
	 *  student is answering stays where it is. */
	function reveal(path) {
		if (!ui.view || ui.view.connection !== 'signedIn' || ask.open) return;
		if (sheet.open) sheet.close();
		path = String(path || '');
		var hit = path ? ui.index.byPath[path] : null;
		if (path && !hit) {
			var lower = path.toLowerCase();
			Object.keys(ui.index.byPath).some(function (p) {
				if (p.toLowerCase() === lower) hit = ui.index.byPath[p];
				return !!hit;
			});
		}
		if (hit && hit.row.fileId) {
			openFile(hit.row.fileId, 'row-' + hit.row.fileId);
			return;
		}
		if (ui.screen !== 'home') back();
		var parts = path ? path.split('/') : [];
		var pi = null;
		Object.keys(ui.index.projects).forEach(function (id) {
			if (!pi && parts.length && ui.index.projects[id].root.toLowerCase() === parts[0].toLowerCase()) pi = ui.index.projects[id];
		});
		if (!pi) {
			scroller.scrollTop = 0;
			return;
		}
		ui.projectId = pi.project.id;
		goFolder(hit ? hit.folder.path : parts.slice(1).join('/'), null);
	}

	/** Open in Armory on a project's page on ideabosco.com (0.6.7): Team files at that project's
	 *  top folder, the same place picking the project on Home goes. A question the student is
	 *  answering stays where it is; a project this view doesn't have changes nothing. */
	function revealProject(projectId) {
		if (!ui.view || ui.view.connection !== 'signedIn' || ask.open) return;
		var id = String(projectId || '').toLowerCase();
		var pi = null;
		Object.keys(ui.index.projects).some(function (k) {
			if (k.toLowerCase() === id) pi = ui.index.projects[k];
			return !!pi;
		});
		if (!pi) return;
		if (sheet.open) sheet.close();
		if (ui.screen !== 'home') back();
		ui.projectId = pi.project.id;
		goFolder('', null);
	}

	/** A view as JSON without its settings and theme, and as JSON of only them. */
	function viewKeys(v) {
		var rest = {};
		for (var k in v) if (k !== 'settings' && k !== 'effectiveTheme') rest[k] = v[k];
		return { rest: JSON.stringify(rest), set: JSON.stringify([v.settings, v.effectiveTheme]) };
	}

	/** A view that differs only in its settings: the theme and Settings change, in place, and
	 *  nothing else is drawn (N7: each theme pick drew all of Home two or three times). */
	function settingsOnly(v, setKey) {
		ui.viewSet = setKey;
		ui.view.settings = v.settings;
		ui.view.effectiveTheme = v.effectiveTheme;
		wearTheme(ui.view);
		if (sheet.open) drawSheet(ui.view);
		if (tutorial) tutorial.refresh();
		// The header and Home say nothing of the settings but the folder, which the rest carries.
	}

	function onHost(message) {
		var previousRealStudent = studentKey(latestRealView);
		if (message.type === 'view') {
			latestRealView = message.view;
			if (window.ArmoryFirstSteps) window.ArmoryFirstSteps.observe(message.view);
			if (tutorial && tutorial.active() && tutorial.owner() !== studentKey(latestRealView)) tutorial.cancel();
		}
		if (tutorial && tutorial.practice()) {
			if (message.type === 'activity' && latestRealView) latestRealView.activity = message.activity;
			// Actions started before a replay still get their answer and stop showing as busy.
			if (message.type !== 'actionResult') return;
		}
		// While the host takes a picture of the window, nothing redraws it.
		if (holdForShot(message)) return;
		if (message.type === 'view') {
			// A theme was just picked: it paints first, and the newest view follows it.
			if (ui.themePaint) {
				ui.heldView = message;
				return;
			}
			var keys = viewKeys(message.view);
			if (ui.view && keys.rest === ui.viewRest) {
				// The same view, or one whose settings alone changed: Home is not drawn again.
				if (keys.set !== ui.viewSet) settingsOnly(message.view, keys.set);
				return;
			}
			ui.viewRest = keys.rest;
			ui.viewSet = keys.set;
			var previousStudent = previousRealStudent;
			var wasSignedIn = ui.view && ui.view.connection === 'signedIn';
			ui.view = message.view;
			if (previousStudent !== studentKey(ui.view) || !wasSignedIn) readFileView(ui.view);
			// 0.5.7: help at the first check out and the first conflict (moments.js), from real views only.
			if (window.ArmoryMoments) {
				var moment = window.ArmoryMoments.observe(ui.view);
				if (moment !== ui.moment) ui.freshDraw = true;
				ui.moment = moment;
			}
			if (previousStudent && previousStudent !== studentKey(ui.view)) leaveForPicker();
			if (!ui.view.activity) ui.view.activity = { line: null, upload: null, download: null, move: null, waiting: null, active: [] };
			ui.index = buildIndex(ui.view);
			// Not now lasts for that one question; a new one (another open) asks again.
			if (ui.promptGone && promptKey(ui.view.prompt) !== ui.promptGone) ui.promptGone = null;
			followRename();
			// An open card whose count moved asks for its whole list again.
			Object.keys(ui.expanded).forEach(askNoticeItems);
			// Picked files that are gone from the view are let go.
			Object.keys(ui.selected).forEach(function (p) {
				if (!ui.index.byPath[p]) delete ui.selected[p];
			});
			// A fresh inventory can stop a selected file matching the active filters.
			if (fileSearchActive() && fileSearch) {
				var place = browserPlace();
				var visible = {};
				if (place) fileSearchResult(place.pi, place.folder).forEach(function (r) { visible[r.path] = true; });
				Object.keys(ui.selected).forEach(function (path) { if (!visible[path]) delete ui.selected[path]; });
				if (!visible[ui.anchor]) ui.anchor = null;
			}
			if (ui.view.connection !== 'signedIn') {
				resetFileSearch();
				ui.screen = 'home';
				ui.detail = null;
			} else if (!wasSignedIn) {
				ui.screen = 'home';
			}
			render();
			applyRoute();
			if (previousStudent !== studentKey(ui.view)) navigation.reset();
			if (tutorial) tutorial.consider();
		} else if (message.type === 'fileDetail') {
			var d = message.detail;
			if (ui.screen === 'detail' && ui.detail && ui.detail.fileId === d.fileId) {
				ui.detail = d;
				render();
				if (ui.waitingForDetail) {
					ui.waitingForDetail = false;
					routeDialog(ui.routeDialog);
					ui.routeDialog = null;
					markReady();
				}
			}
		} else if (message.type === 'activity') {
			patchActivity(message.activity);
		} else if (message.type === 'actionResult') {
			var answered = ui.pending[message.requestId];
			delete ui.pending[message.requestId];
			endWorking(message.requestId);
			var answeredType = answered && answered.type;
			if (answeredType === 'trashFile' && message.ok && ui.screen === 'detail') back();
			if (answered && answered.bulk && message.message) {
				ui.lastAction = { ok: !!message.ok, message: message.message, at: new Date(bridge.now()).toISOString() };
				render();
			}
			// Send feedback answers in its own dialog, which stays open until then.
			if (ui.ask && ui.ask.sending && ui.ask.sending === message.requestId) feedbackAnswered(message);
			else showResult(!!message.ok, message.message);
		} else if (message.type === 'windowShot') {
			shotTaken(message);
		} else if (message.type === 'myFeedback') {
			myFeedbackRead(message);
		} else if (message.type === 'noticeItems') {
			noticeItemsRead(message);
		} else if (message.type === 'reveal') {
			reveal(message.path);
		} else if (message.type === 'revealProject') {
			revealProject(message.projectId);
		}
	}
	function studentKey(v) {
		return v && v.connection === 'signedIn' && !picking(v) && v.account ? v.account.email.trim().toLowerCase() : '';
	}

	var navigation = window.ArmoryNavigation({
		allowed: function () { return !!studentKey(ui.view) && !sheet.open && !ask.open && !(tutorial && tutorial.active()); },
		same: function (a, b) { return a.screen === b.screen && a.fileId === b.fileId && a.projectId === b.projectId && (a.folders[a.projectId] || '') === (b.folders[b.projectId] || ''); },
		capture: function () {
			var place = browserPlace();
			return { screen: ui.screen, fileId: ui.detail && ui.detail.fileId, projectId: place ? place.project.id : ui.projectId,
				folders: Object.assign({}, ui.folders), search: Object.assign({}, ui.fileSearch, { timer: 0 }),
				top: scroller.scrollTop, recess: recessTop(), homeScroll: ui.homeScroll, homeRecess: ui.homeRecess,
				focus: activeKey(), returnKey: ui.returnKey };
		},
		restore: function (entry) {
			clearTimeout(ui.fileSearch.timer);
			ui.fileSearch = Object.assign({}, entry.search);
			ui.projectId = entry.projectId;
			ui.folders = Object.assign({}, entry.folders);
			ui.returnKey = entry.returnKey;
			ui.homeScroll = entry.homeScroll;
			ui.homeRecess = entry.homeRecess;
			clearPicked();
			ui.screen = entry.screen === 'detail' && findRow(entry.fileId) ? 'detail' : 'home';
			ui.detail = ui.screen === 'detail' ? partialDetail(entry.fileId) : null;
			if (ui.detail) bridge.send('openFile', { fileId: entry.fileId });
			render();
			scroller.scrollTop = entry.top;
			setRecessTop(entry.recess);
			mountLists(false);
			var focus = entry.focus && document.querySelector('[data-key="' + sel(entry.focus) + '"]');
			(focus || document.querySelector('[data-key="hdr-vault"]')).focus({ preventScroll: true });
			updateCues();
		}
	});
	var tutorial = null;

	var latestRealView = null, practiceRow = null;
	function clone(value) { return JSON.parse(JSON.stringify(value)); }
	function practiceView(phase) {
		var v = clone(latestRealView || ui.view);
		var mine = phase === 'mine' || phase === 'changed';
		var checkout = mine ? { state: 'mine', label: 'Checked out by you', name: myName(v), email: v.account.email, device: v.account.deviceName, since: new Date(bridge.now()).toISOString() }
			: phase === 'other' ? { state: 'other', label: 'Checked out by Ana Reyes on Practice PC', name: 'Ana Reyes', email: null, device: 'Practice PC', since: new Date(bridge.now()).toISOString() } : clone(AVAILABLE);
		practiceRow = { fileId: 'tutorial-practice', name: 'Practice-Plate.SLDPRT', path: 'Practice/Your folder/Practice-Plate.SLDPRT',
			status: phase === 'changed' ? 'changed' : 'synced', changed: phase === 'changed', checkout: checkout,
			releaseNotChecked: false, updatedAt: new Date(bridge.now()).toISOString(), updatedBy: myName(v), savedRelease: null, newerThanPin: false };
		v.projects = [{ id: 'tutorial-project', name: 'Practice', archived: false, role: 'student', canTakeBack: false,
			folders: [{ path: '', name: 'Practice', fileCount: 0, files: [] }, { path: 'Your folder', name: 'Your folder', fileCount: 1, files: [practiceRow] }],
			pinnedRelease: 2025, newerThanPinCount: 0 }];
		v.myFiles = mine ? [{ fileId: practiceRow.fileId, name: practiceRow.name, path: practiceRow.path, project: 'Practice', status: practiceRow.status, note: null, checkout: checkout }] : [];
		v.notices = []; v.prompt = null; v.heldForOthers = null; v.updateNote = null; v.profiles = null;
		v.settings.sharedComputer = false;
		v.activity = { line: null, upload: null, download: null, move: null, waiting: null, active: [], log: [] };
		v.sync = { state: 'synced', line: 'Practice only. Your team\'s files stay as they are.', detail: null, pendingCount: 0 };
		return v;
	}
	function practiceSend(type) {
		if (type === 'checkOut' || type === 'checkIn') {
			ui.view = practiceView(type === 'checkOut' ? 'mine' : 'available');
			ui.index = buildIndex(ui.view);
			render();
			showResult(true, type === 'checkOut' ? 'Practice file checked out by you.' : 'Practice file checked in. Everyone can use it now.');
		} else if (type === 'openFile') {
			setTimeout(function () {
				if (!tutorial.practice()) return;
				ui.detail = partialDetail(practiceRow.fileId); ui.detail.history = [];
				ui.waitingForDetail = false; render();
			}, 0);
		} else if (type === 'launchFile') showResult(true, 'Practice opened. A real part opens in SolidWorks.');
		tutorial.refresh();
		return null;
	}
	tutorial = window.ArmoryTutorial.create({
		student: function () { return studentKey(latestRealView || ui.view); },
		auto: function () { return (!bridge.isDemo || new URLSearchParams(location.search).get('tutorial') === '1') && !ask.open && !sheet.open; },
		capture: function () {
			return { screen: ui.screen, detail: ui.detail, projectId: ui.projectId, folders: Object.assign({}, ui.folders),
				search: Object.assign({}, ui.fileSearch, { timer: 0 }), top: scroller.scrollTop, recess: recessTop(),
				selected: ui.selected, anchor: ui.anchor, returnKey: ui.returnKey, homeScroll: ui.homeScroll, homeRecess: ui.homeRecess };
		},
		prepare: function (step) {
			hideTip();
			var keepReport = step.report && ask.open && ui.ask && ui.ask.kind === 'report';
			if (ask.open && !keepReport) ask.close(); if (sheet.open) sheet.close();
			clearTimeout(ui.fileSearch.timer); resetFileSearch(); clearPicked();
			ui.view = step.practice ? practiceView(step.phase) : latestRealView;
			ui.index = buildIndex(ui.view);
			if (step.practice) { ui.projectId = 'tutorial-project'; ui.folders = { 'tutorial-project': 'Your folder' }; }
			else if (ui.projectId === 'tutorial-project') { ui.projectId = null; ui.folders = {}; }
			ui.screen = step.practice && step.place !== 'home' ? 'detail' : 'home';
			ui.detail = ui.screen === 'detail' ? partialDetail(practiceRow.fileId) : null;
			if (ui.detail) ui.detail.history = [];
			ui.freshDraw = true; render();
			if (step.settings) openSettings();
			if (step.report && !keepReport) openAsk('report', { kind: 'bug' }, 'hdr-settings');
		},
		save: function () { ui.view = practiceView('changed'); ui.index = buildIndex(ui.view); render(); },
		previewStudent: function () {
			ui.view = clone(latestRealView);
			ui.view.profiles = { showing: true, currentId: 'practice-student', sharedFolder: ui.view.vaultRoot, pinsRequired: false,
				canChangePins: false, pinsNote: null, canTurnOff: false, note: null,
				profiles: [{ id: 'practice-student', name: 'Practice student', email: 'practice@student.test', initials: 'PS', hue: 0,
					current: true, lastUsedAt: null, folder: ui.view.vaultRoot, ownFolder: false, waiting: null, needsSignIn: false, hasPin: false, canRemove: false }],
				step: { kind: 'choose', profileId: null, message: null, triesLeft: null, waitSeconds: null, ownFolder: null, ownerName: null,
					ownerWaiting: null, fromName: null, connectPhase: null } };
			ui.freshDraw = true; render();
		},
		stop: function (saved) {
			if (ask.open) ask.close(); if (sheet.open) sheet.close();
			ui.view = latestRealView; ui.index = buildIndex(ui.view); practiceRow = null;
			clearTimeout(ui.fileSearch.timer); resetFileSearch();
			ui.screen = 'home'; ui.detail = null; ui.projectId = null; ui.folders = {}; clearPicked();
			if (saved) {
				ui.projectId = saved.projectId; ui.folders = saved.folders; ui.fileSearch = saved.search;
				ui.screen = saved.screen === 'detail' && saved.detail && findRow(saved.detail.fileId) ? 'detail' : 'home';
				ui.detail = ui.screen === 'detail' ? saved.detail : null;
				ui.selected = saved.selected; ui.anchor = saved.anchor; ui.returnKey = saved.returnKey;
				ui.homeScroll = saved.homeScroll; ui.homeRecess = saved.homeRecess;
			}
			ui.freshDraw = true; render();
			if (ui.detail) bridge.send('openFile', { fileId: ui.detail.fileId });
			if (saved) { scroller.scrollTop = saved.top; setRecessTop(saved.recess); mountLists(false); }
			var focus = document.querySelector('[data-key="hdr-settings"]'); if (focus) focus.focus({ preventScroll: true });
		},
		storageFailed: function () { showResult(false, 'Armory could not remember this lesson. You can replay it in Settings.'); }
	});

	if (window.ArmoryFirstSteps)
		window.ArmoryFirstSteps.connect({
			lesson: function () { tutorial.start(); },
			finished: function (email) { return tutorial.finished(email); },
			help: function () { openAsk('report', { kind: 'bug' }, 'fs-help'); },
			redraw: function () { render(); }
		});

	bridge.onMessage(onHost);

	if (fileSearch) bridge.send('ready');
	else {
		resultWord.textContent = 'Armory could not load file search. Close and reopen Armory.';
		resultBox.setAttribute('data-on', 'true');
	}
})();
