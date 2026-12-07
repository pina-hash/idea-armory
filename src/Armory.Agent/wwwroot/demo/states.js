/*
 * Demo states for the Armory Agent window.
 *
 * Used only outside WebView2 (a plain browser, the screenshot tools). bridge.js loads
 * this file when window.chrome.webview is missing and answers the page from it, so the
 * page never knows the difference. Every view below is a complete AgentView as
 * docs/agent/BRIDGE.md defines it; every detail is a complete FileDetailView. Where
 * docs/agent v2-design gives the engine's own sentence (an activity line, a notice
 * title, a check-out label), the demo uses it word for word.
 *
 * The clock is fixed (NOW) so relative times ("5 minutes ago") and screenshots are
 * stable. The people, projects and files are FRC Team 5669 and an IDEA class at Bosco
 * Tech; the people are made up.
 *
 * Each state says which screens show it best (`screens`), which file to open on File
 * detail (`detailFileId`), and any page-only place to open on (`params`: project,
 * folder, select, expand, dialog, drag, at; bridge.js reads them from the query string).
 * tools/agent-ui reads all three to decide what to render.
 */
(function () {
	'use strict';

	var NOW = '2026-10-01T15:30:00-07:00';
	var NOW_MS = Date.parse(NOW);
	var MIN = 1;
	var HOUR = 60;
	var DAY = 24 * 60;
	var MB = 1024 * 1024;
	var GB = 1024 * MB;

	/** ISO-8601 time `minutes` before the demo clock. */
	function ago(minutes) {
		return new Date(NOW_MS - minutes * 60000).toISOString();
	}

	// People. "Me" is the student signed in on this computer.
	var ME = { name: 'Jordan Reyes', email: 'jordan.reyes@boscotech.edu', device: 'LAB-PC-14' };
	var MARIA = { name: 'Maria Lopez', email: 'maria.lopez@boscotech.edu', device: 'LAB-PC-07' };
	var ALEX = { name: 'Alex Kim', email: 'alex.kim@boscotech.edu', device: 'ALEX-LAPTOP' };
	var SAM = { name: 'Sam Patel', email: 'sam.patel@boscotech.edu', device: 'LAB-PC-03' };
	var PINA = { name: 'Mr. Pina', email: 'pina@boscotech.edu', device: 'ROOM-209-PC' };

	/* ------------------------------------------------------ Check outs */

	function available() {
		return { state: 'available', label: 'Available', name: null, email: null, device: null, since: null };
	}
	function mine(minutesAgo) {
		return { state: 'mine', label: 'Checked out by you', name: ME.name, email: ME.email, device: ME.device, since: ago(minutesAgo) };
	}
	function other(person, minutesAgo) {
		return {
			state: 'other',
			label: 'Checked out by ' + person.name + ' on ' + person.device,
			name: person.name,
			email: person.email,
			device: person.device,
			since: ago(minutesAgo)
		};
	}
	function myOther(minutesAgo) {
		return { state: 'myOtherComputer', label: 'Checked out by you on JORDAN-LAPTOP', name: ME.name, email: ME.email, device: 'JORDAN-LAPTOP', since: ago(minutesAgo) };
	}

	/* ------------------------------------------------- Projects and files */

	var PROJECTS = [
		{ id: 'proj-robot-2027', name: 'Robot 2027', role: 'student', folders: ['', 'Drivetrain', 'Drivetrain/Gearbox', 'Intake', 'Elevator', 'COTS'] },
		{ id: 'proj-idea-209', name: 'IDEA 209 Bridge', role: 'student', folders: ['', 'Trusses', 'Drawings'] }
	];
	var ARCHIVED = { id: 'proj-robot-2026', name: 'Robot 2026', role: 'student', folders: ['', 'Chassis'] };

	// Every file on the server: id, project, folder, name, last checked in by, minutes ago, size.
	var CATALOG = [
		['f-robot-asm', 'proj-robot-2027', '', 'Robot-2027.SLDASM', ALEX, 2 * DAY, 3870210],
		['f-gearbox', 'proj-robot-2027', 'Drivetrain', 'Gearbox.SLDASM', ME, 1 * DAY, 1482113],
		['f-plate-left', 'proj-robot-2027', 'Drivetrain', 'Plate-Left.SLDPRT', MARIA, 1 * HOUR, 612480],
		['f-plate-right', 'proj-robot-2027', 'Drivetrain', 'Plate-Right.SLDPRT', MARIA, 70 * MIN, 609312],
		['f-wheel-hub', 'proj-robot-2027', 'Drivetrain', 'Wheel-Hub.SLDPRT', ALEX, 3 * HOUR, 284766],
		['f-dt-drawing', 'proj-robot-2027', 'Drivetrain', 'Drivetrain.SLDDRW', ME, 1 * DAY, 951300],
		['f-gear-14', 'proj-robot-2027', 'Drivetrain/Gearbox', 'Spur-Gear-14T.SLDPRT', ALEX, 2 * DAY, 210442],
		['f-gear-60', 'proj-robot-2027', 'Drivetrain/Gearbox', 'Spur-Gear-60T.SLDPRT', ALEX, 2 * DAY, 498120],
		['f-gear-shaft', 'proj-robot-2027', 'Drivetrain/Gearbox', 'Gear-Shaft.SLDPRT', SAM, 3 * DAY, 120877],
		['f-intake-asm', 'proj-robot-2027', 'Intake', 'Intake.SLDASM', ALEX, 5 * HOUR, 2210004],
		['f-bracket', 'proj-robot-2027', 'Intake', 'Bracket.SLDPRT', ALEX, 4 * DAY, 198442],
		['f-roller-shaft', 'proj-robot-2027', 'Intake', 'Roller-Shaft.SLDPRT', MARIA, 2 * DAY, 120931],
		['f-elevator-asm', 'proj-robot-2027', 'Elevator', 'Elevator.SLDASM', MARIA, 6 * HOUR, 2650177],
		['f-carriage', 'proj-robot-2027', 'Elevator', 'Carriage-Plate.SLDPRT', ME, 2 * DAY, 455030],
		['f-stage-tube', 'proj-robot-2027', 'Elevator', 'Stage-1-Tube.SLDPRT', ALEX, 3 * DAY, 141876],
		['f-hex-bearing', 'proj-robot-2027', 'COTS', 'Hex-Bearing-0.5in.SLDPRT', PINA, 20 * DAY, 88213],
		['f-motor', 'proj-robot-2027', 'COTS', 'Motor-Mount.SLDPRT', PINA, 20 * DAY, 301455],
		['f-collar', 'proj-robot-2027', 'COTS', 'Shaft-Collar.SLDPRT', PINA, 21 * DAY, 64220],
		['f-bridge-asm', 'proj-idea-209', '', 'Bridge.SLDASM', ME, 3 * DAY, 1310442],
		['f-truss-side', 'proj-idea-209', 'Trusses', 'Truss-Side.SLDPRT', ME, 3 * DAY, 402118],
		['f-gusset', 'proj-idea-209', 'Trusses', 'Gusset-Plate.SLDPRT', MARIA, 4 * DAY, 99876],
		['f-cross-brace', 'proj-idea-209', 'Trusses', 'Cross-Brace.SLDPRT', ALEX, 4 * DAY, 87021],
		['f-bridge-drawing', 'proj-idea-209', 'Drawings', 'Bridge-Drawing.SLDDRW', ME, 5 * DAY, 733904],
		['f-chassis-asm', 'proj-robot-2026', '', 'Robot-2026.SLDASM', ALEX, 200 * DAY, 3410221],
		['f-chassis-rail', 'proj-robot-2026', 'Chassis', 'Chassis-Rail.SLDPRT', MARIA, 210 * DAY, 288104]
	];

	// A Pack and Go folder for the big states: generated names, same shapes every run.
	var BASES = ['Bracket', 'Plate', 'Spacer', 'Shaft', 'Gusset', 'Bearing-Block', 'Standoff', 'Hub', 'Tube', 'Rail'];
	function pad4(n) {
		return ('000' + n).slice(-4);
	}
	function generated(count, folder, prefix) {
		var out = [];
		for (var i = 1; i <= count; i++) {
			var ext = i % 25 === 0 ? '.SLDASM' : i % 40 === 0 ? '.SLDDRW' : '.SLDPRT';
			var name = (i % 25 === 0 ? 'Sub-Assembly' : BASES[i % BASES.length]) + '-' + pad4(i) + ext;
			out.push([prefix + '-' + pad4(i), 'proj-robot-2027', folder, name, i % 3 ? ALEX : ME, 40 + (i % 50), 40000 + ((i * 7919) % 900000)]);
		}
		return out;
	}
	var BIG = generated(5000, 'CopyDesignTemp', 'f-cdt');
	// The first n of BIG checked out here (everything checked out at once).
	function allMine(n) {
		var changes = {};
		for (var i = 1; i <= n; i++) changes['f-cdt-' + pad4(i)] = { checkout: mine(20 * MIN) };
		return changes;
	}
	// An unzip of 5,000 files: 4,987 were added, 13 share a name with a file the project has.
	var IMPORTED = generated(4987, 'CopyDesignTemp', 'f-imp');
	// A new arm on its way to this computer: 1,276 files, with four of the team's files
	// that changed, make the 1,280 being downloaded.
	var ARM = generated(1276, 'Arm', 'f-arm');
	// The shooter: 14 files, for checking out a whole folder.
	var SHOOTER = [
		'Shooter.SLDASM', 'Flywheel.SLDPRT', 'Flywheel-Shaft.SLDPRT', 'Hood.SLDPRT', 'Hood-Arc.SLDPRT', 'Side-Plate-Left.SLDPRT', 'Side-Plate-Right.SLDPRT',
		'Feeder-Roller.SLDPRT', 'Belt-Pulley-24T.SLDPRT', 'Belt-Pulley-36T.SLDPRT', 'Standoff-2in.SLDPRT', 'Motor-Plate.SLDPRT', 'Bearing-Block.SLDPRT', 'Shooter.SLDDRW'
	].map(function (name, i) {
		return ['f-sh-' + pad4(i + 1), 'proj-robot-2027', 'Shooter', name, i % 2 ? SAM : ALEX, 2 * DAY + i * 30, 90000 + i * 41000];
	});
	// A practice folder of 40 parts that 19 students have checked out (Force check in of many).
	var CLASS = ['Alex Kim', 'Maria Lopez', 'Sam Patel', 'Priya Shah', 'Diego Ramos', 'Hannah Cho', 'Ethan Brooks', 'Aisha Bello', 'Lucas Moreau', 'Mia Russo',
		'Noah Fischer', 'Zoe Nguyen', 'Omar Haddad', 'Lily Chen', 'Mateo Silva', 'Grace Kim', 'Ivan Petrov', 'Sofia Rossi', 'Kai Tanaka'].map(function (name, i) {
		return { name: name, email: name.toLowerCase().replace(' ', '.') + '@boscotech.edu', device: 'LAB-PC-' + ('0' + (i + 1)).slice(-2) };
	});
	var PRACTICE = [];
	for (var pi = 1; pi <= 40; pi++) PRACTICE.push(['f-pr-' + pad4(pi), 'proj-robot-2027', 'Practice', 'Practice-Part-' + pad4(pi) + '.SLDPRT', ALEX, 3 * DAY, 60000 + pi * 1500]);
	function heldByMany() {
		var changes = {};
		PRACTICE.forEach(function (e, i) {
			changes[e[0]] = { checkout: other(CLASS[i % CLASS.length], 2 * HOUR + i) };
		});
		return changes;
	}
	// 0.5.0: a fabrication folder with every kind of file the lab uses besides SolidWorks's own,
	// for the file kind icons (and one name the window doesn't know).
	var FABRICATION = [
		'Plate-Left.DXF', 'Wheel-Hub.STL', 'Bumper.3MF', 'Gearbox.STEP', 'Drivetrain.pdf', 'Cut-List.xlsx', 'Bumper-Logo.lbrn2', 'Hub.gcode',
		'Assembly-Notes.docx', 'Build-Photo.jpg', 'Test-Run.mp4', 'Robot-Viewer.EASM', 'Title-Block.SLDDRT', 'Shop-Files.zip', 'README.md', 'Settings.qqq'
	].map(function (name, i) {
		return ['f-fab-' + pad4(i + 1), 'proj-robot-2027', 'Fabrication', name, i % 2 ? MARIA : ALEX, 1 * DAY + i * 20, 20000 + i * 7300];
	});
	var EXTRA = {};
	BIG.concat(IMPORTED, ARM, SHOOTER, PRACTICE, FABRICATION).forEach(function (e) {
		EXTRA[e[0]] = e;
	});

	function catalogEntry(fileId) {
		for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i][0] === fileId) return CATALOG[i];
		if (EXTRA[fileId]) return EXTRA[fileId];
		throw new Error('No demo file ' + fileId);
	}
	function projectOf(projectId) {
		if (projectId === ARCHIVED.id) return ARCHIVED;
		for (var i = 0; i < PROJECTS.length; i++) if (PROJECTS[i].id === projectId) return PROJECTS[i];
		throw new Error('No demo project ' + projectId);
	}
	function pathOf(entry) {
		var project = projectOf(entry[1]);
		return project.name + '/' + (entry[2] ? entry[2] + '/' : '') + entry[3];
	}

	/** The FileRowView for one catalog entry, with this state's changes applied. */
	function fileRow(entry, change) {
		var row = {
			fileId: entry[0],
			name: entry[3],
			path: pathOf(entry),
			status: 'synced',
			checkout: available(),
			changed: false,
			releaseNotChecked: false,
			updatedAt: ago(entry[5]),
			updatedBy: entry[4].name,
			savedRelease: /\.sld(prt|asm|drw)$/i.test(entry[3]) ? 2025 : null,
			newerThanPin: false
		};
		if (change) for (var k in change) row[k] = change[k];
		return row;
	}

	/**
	 * Projects and folders as the server and this computer see them. `opts`:
	 *   files       extra catalog entries (a Pack and Go folder)
	 *   folders     extra folder paths, by project id
	 *   local       files in a folder that aren't in Armory: [projectId, folder, name, status]
	 *               (status notInArmory, the default, or waiting for a new one not sent yet)
	 *   archived    include the archived Robot 2026
	 *   lead        this account is a mentor in Robot 2027 (may take back)
	 */
	function projects(changes, opts) {
		changes = changes || {};
		opts = opts || {};
		var list = PROJECTS.slice();
		if (opts.archived) list.push(ARCHIVED);
		// A teacher in every class project (note c07dae36): many more, a few archived.
		// Each is a name, or [name, the class it follows] (0.6.5, idea-app 0478).
		(opts.classes || []).forEach(function (entry, i) {
			var name = Array.isArray(entry) ? entry[0] : entry, cls = Array.isArray(entry) ? entry[1] : null;
			list.push({ id: 'proj-class-' + i, name: name, role: 'instructor', folders: [''], archived: /2025/.test(name), className: cls });
		});
		var catalog = CATALOG.concat(opts.files || []);
		return list.map(function (p) {
			var lead = !!opts.lead && p.id === 'proj-robot-2027';
			var folders = p.folders.concat((opts.folders || {})[p.id] || []);
			var project = {
				id: p.id,
				name: p.name,
				archived: p === ARCHIVED || !!p.archived,
				role: lead ? 'mentor' : p.role,
				canTakeBack: lead,
				pinnedRelease: 2025,
				newerThanPinCount: 0,
				className: p.className || null,
				classId: p.className ? 'class-' + p.className.toLowerCase().replace(/\W+/g, '-') : null,
				folders: folders.map(function (folder) {
					var files = catalog
						.filter(function (e) {
							return e[1] === p.id && e[2] === folder;
						})
						.map(function (e) {
							return fileRow(e, changes[e[0]]);
						});
					(opts.local || []).forEach(function (l) {
						if (l[0] === p.id && l[1] === folder)
							files.push({
								fileId: null,
								name: l[2],
								path: p.name + '/' + (folder ? folder + '/' : '') + l[2],
								status: l[3] || 'notInArmory',
								checkout: available(),
								changed: false,
								releaseNotChecked: false,
								updatedAt: null,
								updatedBy: null,
								savedRelease: null,
								newerThanPin: false
							});
					});
					return { path: folder, name: folder ? folder.split('/').pop() : p.name, fileCount: files.length, files: files };
				})
			};
			project.folders.forEach(function (f) {
				f.files.forEach(function (r) {
					if (r.newerThanPin) project.newerThanPinCount++;
				});
			});
			return project;
		});
	}

	/** My files: the files this computer has checked out, in every project (an archived one
	 *  too, so they can always be checked in). Files that aren't in Armory are never here:
	 *  the notices and the folder's own rows say what became of them. */
	function myFilesOf(view, notes) {
		var out = [];
		view.projects.forEach(function (p) {
			p.folders.forEach(function (f) {
				f.files.forEach(function (r) {
					if (r.checkout.state !== 'mine') return;
					out.push({
						fileId: r.fileId,
						path: r.path,
						name: r.name,
						project: p.name,
						status: r.status,
						note: (notes || {})[r.fileId || r.path] || null,
						checkout: r.checkout
					});
				});
			});
		});
		return out;
	}

	/* ----------------------------------------------------------- Activity */

	function idle() {
		return { line: null, upload: null, download: null, move: null, waiting: null, active: [], log: [] };
	}
	function direction(filesDone, filesTotal, bytesDone, bytesTotal, perSecond, secondsLeft, line) {
		return { filesDone: filesDone, filesTotal: filesTotal, bytesDone: bytesDone, bytesTotal: bytesTotal, bytesPerSecond: perSecond, secondsLeft: secondsLeft, line: line };
	}
	function active(fileId, dir, done, total) {
		var e = catalogEntry(fileId);
		return { path: pathOf(e), name: e[3], direction: dir, bytesDone: done, bytesTotal: total };
	}

	/* ------------------------------------------------------------- Notices */

	function notice(key, kind, tone, title, detail, count, action, items) {
		return { key: key, kind: kind, tone: tone, title: title, detail: detail, count: count, action: action, items: items || [] };
	}
	function item(fileId, path, detail) {
		return { fileId: fileId, path: path, name: path.split('/').pop(), detail: detail || null };
	}

	// 14 files from an unzipped Pack and Go whose names the project already has.
	var SHARED_NAMES = [
		['Bracket.SLDPRT', 'Intake'],
		['Plate-Left.SLDPRT', 'Drivetrain'],
		['Plate-Right.SLDPRT', 'Drivetrain'],
		['Wheel-Hub.SLDPRT', 'Drivetrain'],
		['Gearbox.SLDASM', 'Drivetrain'],
		['Roller-Shaft.SLDPRT', 'Intake'],
		['Carriage-Plate.SLDPRT', 'Elevator'],
		['Stage-1-Tube.SLDPRT', 'Elevator'],
		['Hex-Bearing-0.5in.SLDPRT', 'COTS'],
		['Motor-Mount.SLDPRT', 'COTS'],
		['Shaft-Collar.SLDPRT', 'COTS'],
		['Spur-Gear-14T.SLDPRT', 'Drivetrain/Gearbox'],
		['Spur-Gear-60T.SLDPRT', 'Drivetrain/Gearbox'],
		['Gear-Shaft.SLDPRT', 'Drivetrain/Gearbox']
	];
	function sharedNameItems(folder, n) {
		return SHARED_NAMES.slice(0, n).map(function (s) {
			return item(null, 'Robot 2027/' + folder + '/' + s[0], 'The other one is in Robot 2027 \u203a ' + s[1].split('/').join(' \u203a ') + '.');
		});
	}
	function nameShared(folder, n) {
		return notice(
			'nameShared',
			'nameShared',
			'look',
			n + ' files share a name with other files in this project',
			'A project keeps one file per name, because SolidWorks finds parts by name. Rename these to add them.',
			n,
			{ label: 'Show them', command: 'expand', paths: [] },
			sharedNameItems(folder, n)
		);
	}

	/** The question when SolidWorks opens a file this computer hasn't checked out. Its key
	 *  is one per open: the path and when SolidWorks opened it. */
	function promptFor(fileId, minutesAgo, checkout, canCheckOut) {
		var e = catalogEntry(fileId);
		var path = pathOf(e);
		return { key: 'prompt:' + path + ':' + ago(minutesAgo), fileId: fileId, path: path, name: e[3], checkout: checkout, canCheckOut: canCheckOut };
	}

	/* ------------------------------------------------------------- Views */

	var SETTINGS = { vaultRoot: 'C:\\IDEA\\Armory', startAtSignIn: true, theme: 'system' };
	// Armory's status on file icons (the badges): not installed on this computer yet.
	// 0.4.3: Settings' "About this Armory".
	var ABOUT = { version: '0.5.1', words: 'Version 0.5.1, updated Oct 26, 2026', since: '2026-10-26T15:04:00.0000000+00:00', computerName: 'IDEA-06', deviceTag: '3f9c' };
	function badgesOff() {
		return { state: 'off', line: 'Armory\'s status isn\'t shown on file icons on this computer. Turning it on needs an administrator once.' };
	}

	function signedIn(parts) {
		var view = {
			connection: 'signedIn',
			connect: { phase: 'idle', message: null },
			account: { email: ME.email, deviceName: ME.device },
			sync: parts.sync,
			activity: parts.activity || idle(),
			vaultRoot: SETTINGS.vaultRoot,
			notices: parts.notices || [],
			prompt: parts.prompt || null,
			myFiles: [],
			projects: projects(parts.changes, parts.opts),
			settings: { vaultRoot: SETTINGS.vaultRoot, startAtSignIn: SETTINGS.startAtSignIn, theme: SETTINGS.theme, badges: badgesOff(), sharedComputer: false, about: ABOUT },
			effectiveTheme: 'idea',
			folderOwner: null,
			profiles: null,
			solidWorks: parts.solidWorks || null,
			heldForOthers: [],
			updateNote: null
		};
		view.myFiles = myFilesOf(view, parts.notes);
		return view;
	}

	function notSignedIn(connection, phase, message) {
		return {
			connection: connection,
			connect: { phase: phase, message: message },
			account: null,
			sync: { state: 'paused', line: 'Not connected yet.', detail: null, pendingCount: 0, now: 'Waiting for you to connect this computer.' },
			activity: idle(),
			vaultRoot: SETTINGS.vaultRoot,
			notices: [],
			prompt: null,
			myFiles: [],
			projects: [],
			settings: { vaultRoot: SETTINGS.vaultRoot, startAtSignIn: SETTINGS.startAtSignIn, theme: SETTINGS.theme, badges: badgesOff(), sharedComputer: false, about: ABOUT },
			effectiveTheme: 'idea',
			folderOwner: null,
			profiles: null,
			solidWorks: null,
			heldForOthers: [],
			updateNote: null
		};
	}

	// 0.4.2: the Armory folder set to the Robot 2027 project folder inside it.
	var IN_PROJECT = 'C:\\IDEA\\Armory\\Robot 2027';

	var SYNCED = { state: 'synced', line: 'Everything is saved to Armory.', detail: 'Last checked 2 minutes ago.', pendingCount: 0, now: 'Watching your folder for saves.' };

	function pausedSync(pending) {
		return {
			state: 'paused',
			line: 'Paused. Nothing uploads or downloads until you resume.',
			// How many wait is Right now's to say (activity.waiting), once.
			detail: null,
			pendingCount: pending,
			now: 'Paused by you. Nothing moves until you resume.'
		};
	}

	// Changes every signed-in state shares: Alex has the intake checked out, and I have the
	// gearbox.
	function shared(changes) {
		var out = { 'f-intake-asm': { checkout: other(ALEX, 40 * MIN) }, 'f-gearbox': { checkout: mine(35 * MIN) } };
		for (var k in changes) out[k] = changes[k];
		return out;
	}

	var MARIA_HAS_PLATE = { checkout: other(MARIA, 25 * MIN), updatedAt: ago(1 * HOUR) };

	// What is moving: 1,280 files coming down (412 here already), three going up (one
	// done), and a folder's files moving. Every number on the screen agrees with these.
	var UPLOAD_DONE = 1 * MB; // the one file already uploaded
	var TRANSFERS = {
		line: 'Downloading 412 of 1,280 files, 2.1 GB left, about 3 min',
		download: direction(412, 1280, Math.round(1.4 * GB), Math.round(3.5 * GB), Math.round(12.6 * MB), 170, 'Downloading 412 of 1,280 files, 2.1 GB left, about 3 min'),
		// One file of three done: too soon to say how long (secondsLeft is null).
		upload: direction(1, 3, UPLOAD_DONE + 1210000 + 120000, UPLOAD_DONE + 1482113 + 951300, 225000, null, 'Uploading 1 of 3 files, 1.1 MB left'),
		move: direction(45, 120, 0, 0, 0, null, 'Moving 120 files to Gearbox'),
		waiting: null,
		active: [
			active('f-elevator-asm', 'download', Math.round(1.9 * MB), 2650177),
			active('f-stage-tube', 'download', 41000, 141876),
			active('f-carriage', 'download', 402000, 455030),
			active('f-intake-asm', 'download', 260000, 2210004),
			active('f-gearbox', 'upload', 1210000, 1482113),
			active('f-dt-drawing', 'upload', 120000, 951300)
		],
		// What Armory did in the last few minutes, the newest last.
		log: [
			{ at: ago(3), line: 'Downloaded Arm-Pivot.SLDPRT (1.2 MB)' },
			{ at: ago(2), line: 'Downloaded Arm-Gusset-0408.SLDPRT (220 KB)' },
			{ at: ago(2), line: 'Uploaded Gearbox.SLDASM (1.4 MB)' },
			{ at: ago(1), line: 'Downloaded Arm-Gusset-0409.SLDPRT (218 KB)' },
			{ at: ago(1), line: 'Downloaded Arm-Gusset-0410.SLDPRT (221 KB)' },
			{ at: ago(0), line: 'Downloaded Arm-Spacer-0411.SLDPRT (64 KB)' }
		]
	};

	/** The view while files move: the arm's first 412 files are here, the rest and four of
	 *  the team's changed files are on their way, and two of mine are going up. */
	function transferringView() {
		var changes = {
			'f-gearbox': { checkout: mine(35 * MIN), status: 'uploading', changed: true },
			'f-dt-drawing': { checkout: mine(50 * MIN), status: 'uploading', changed: true },
			'f-elevator-asm': { status: 'downloading' },
			'f-stage-tube': { status: 'downloading' },
			'f-carriage': { status: 'downloading' },
			'f-intake-asm': { checkout: other(ALEX, 40 * MIN), status: 'downloading' }
		};
		ARM.slice(412).forEach(function (e) {
			changes[e[0]] = { status: 'notOnThisComputer' };
		});
		return signedIn({
			sync: { state: 'syncing', line: TRANSFERS.line, detail: 'You can keep working.', pendingCount: 2, now: TRANSFERS.line },
			activity: TRANSFERS,
			changes: shared(changes),
			opts: { files: ARM, folders: { 'proj-robot-2027': ['Arm'] } }
		});
	}

	var states = {
		signedOut: {
			label: 'First run, before connecting',
			screens: ['connect'],
			view: notSignedIn('signedOut', 'idle', null)
		},

		connecting: {
			label: 'Waiting for the browser sign-in',
			screens: ['connect'],
			view: notSignedIn('connecting', 'waitingForBrowser', 'Finish signing in with your school Google account in the browser. This window updates by itself.')
		},

		connectFailed: {
			label: "The browser sign-in didn't finish",
			screens: ['connect'],
			view: notSignedIn('signedOut', 'failed', "That sign-in didn't finish. Check that you're online, then try again.")
		},

		vaultOwnedByOther: {
			label: 'The Armory folder belongs to another account',
			screens: ['connect'],
			view: (function () {
				// The folder's real owner, from the folder itself (the engine fills it); the
				// screen names them, never connect.message.
				var v = notSignedIn('vaultOwnedByOther', 'idle', null);
				v.account = { email: ME.email, deviceName: ME.device };
				v.folderOwner = { email: ALEX.email, name: ALEX.name, waiting: ['1 file checked out'] };
				return v;
			})()
		},

		synced: {
			label: 'Everything up to date: the file browser at a project\'s top folder',
			screens: ['home', 'detail', 'settings'],
			detailFileId: 'f-wheel-hub',
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		badgesCrowded: {
			label: 'Settings: the badges are installed, but other apps\' badges come first',
			screens: ['settings'],
			view: (function () {
				var v = signedIn({ sync: SYNCED, changes: shared({}) });
				v.settings.badges = {
					state: 'crowded',
					line: 'Windows isn\'t showing Armory\'s badges because 12 badges from other apps come first (Dropbox, OneDrive). Windows shows only 11.'
				};
				return v;
			})()
		},

		checkedOutByMe: {
			label: 'Files you checked out, one with changes not checked in',
			screens: ['home', 'detail'],
			detailFileId: 'f-gearbox',
			params: { folder: 'Drivetrain' },
			view: signedIn({
				sync: SYNCED,
				activity: {
					line: null,
					upload: null,
					download: null,
					move: null,
					waiting: { count: 2, line: '2 checked-out files have changes. Check them in to share them.' },
					active: [],
					log: []
				},
				changes: shared({
					'f-gearbox': { checkout: mine(35 * MIN), changed: true, status: 'changed', releaseNotChecked: true },
					'f-plate-right': { checkout: mine(2 * HOUR) },
					'f-truss-side': { checkout: mine(1 * DAY), changed: true, status: 'changed' }
				})
			}),
			details: {
				'f-gearbox': function (d) {
					d.history.unshift(
						{ id: 'f-gearbox-k2', kind: 'keptCopy', author: ME.name, at: ago(6 * MIN), bytes: 1490022, note: 'Saved while checked out', releaseNotChecked: true, isCurrent: false, routine: true },
						{ id: 'f-gearbox-k1', kind: 'keptCopy', author: ME.name, at: ago(28 * MIN), bytes: 1486610, note: 'Saved while checked out', releaseNotChecked: false, isCurrent: false, routine: true }
					);
					return d;
				}
			}
		},

		checkedOutByOther: {
			label: 'Maria has a plate checked out: you can look, not save',
			screens: ['home', 'detail'],
			detailFileId: 'f-plate-left',
			params: { folder: 'Drivetrain', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-plate-left': MARIA_HAS_PLATE }) })
		},

		transferring: {
			label: 'Uploading, downloading and moving at once, each file with its own bar (detail: a file downloading)',
			screens: ['home', 'detail'],
			detailFileId: 'f-elevator-asm',
			view: transferringView()
		},

		notHereYet: {
			label: 'A file that is not on this computer yet, while the rest come down',
			screens: ['detail'],
			detailFileId: 'f-arm-0900',
			view: transferringView()
		},

		offlineWaiting: {
			label: 'Offline, with files waiting to upload',
			screens: ['home'],
			view: signedIn({
				sync: { state: 'offline', line: "You're offline. Your work is safe on this computer.", detail: null, pendingCount: 3, now: "Offline. Saves wait on this computer and go up when it's back online." },
				activity: {
					line: null,
					upload: null,
					download: null,
					move: null,
					waiting: { count: 3, line: '3 files are waiting to upload. They upload when this computer is back online.' },
					active: [],
					log: []
				},
				// Three waiting: two of my check outs with saves, and a new file not sent yet.
				changes: shared({
					'f-gearbox': { checkout: mine(50 * MIN), status: 'waiting', changed: true },
					'f-plate-right': { checkout: mine(30 * MIN), status: 'waiting', changed: true }
				}),
				opts: { local: [['proj-robot-2027', 'Intake', 'Intake-Gearbox.SLDASM', 'waiting']] }
			})
		},

		pausedWaiting: {
			label: 'Paused by the student, with files waiting',
			screens: ['home'],
			view: signedIn({
				sync: pausedSync(2),
				activity: {
					line: null,
					upload: null,
					download: null,
					move: null,
					waiting: { count: 2, line: '2 files are waiting to upload. They upload when you resume.' },
					active: [],
					log: []
				},
				changes: shared({
					'f-gearbox': { checkout: mine(50 * MIN), status: 'waiting', changed: true },
					'f-plate-right': { checkout: mine(30 * MIN), status: 'waiting', changed: true }
				})
			})
		},

		groupedNotices: {
			label: 'Notices grouped by kind, one card each, lists closed',
			screens: ['home', 'detail'],
			detailFileId: 'f-plate-left',
			view: groupedView()
		},

		groupedNoticesExpanded: {
			label: 'Notices grouped by kind, one list open',
			screens: ['home'],
			params: { expand: 'nameShared' },
			view: groupedView()
		},

		importSummary: {
			label: 'One summary after unzipping a Pack and Go',
			screens: ['home'],
			params: { folder: 'CopyDesignTemp' },
			view: signedIn({
				sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
				notices: [
					notice(
						'import',
						'import',
						'info',
						'Added 4,987 of 5,000 files to Robot 2027 \u203a CopyDesignTemp',
						'12 of them were brought back with their history. 13 need you: they share a name with other files in this project.',
						5000,
						{ label: 'Done', command: 'dismissNotice', paths: [] },
						[]
					),
					nameShared('CopyDesignTemp', 13)
				],
				changes: shared({}),
				opts: {
					files: IMPORTED,
					folders: { 'proj-robot-2027': ['CopyDesignTemp'] },
					local: SHARED_NAMES.slice(0, 13).map(function (s) {
						return ['proj-robot-2027', 'CopyDesignTemp', s[0]];
					})
				}
			})
		},

		checkoutPrompt: {
			label: 'SolidWorks opened a file you have not checked out',
			screens: ['home'],
			params: { folder: 'Drivetrain' },
			view: signedIn({
				sync: SYNCED,
				prompt: promptFor('f-plate-left', 2, available(), true),
				changes: shared({})
			})
		},

		checkoutPromptTaken: {
			label: 'SolidWorks opened a file someone else has checked out',
			screens: ['home'],
			params: { folder: 'Drivetrain' },
			view: signedIn({
				sync: SYNCED,
				prompt: promptFor('f-plate-left', 2, other(MARIA, 25 * MIN), false),
				changes: shared({ 'f-plate-left': MARIA_HAS_PLATE })
			})
		},

		folderPutBack: {
			label: 'A folder rename was put back: someone has files in it checked out',
			screens: ['home'],
			params: { folder: 'Drivetrain' },
			view: signedIn({
				sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
				notices: [
					notice(
						'folderPutBack',
						'folderPutBack',
						'look',
						'Gearbox was put back: Maria Lopez has 2 of its files checked out.',
						'A folder is renamed or deleted only when nobody else has a file in it checked out. Ask Maria to check them in, then try again.',
						2,
						null,
						[
							item('f-gear-14', 'Robot 2027/Drivetrain/Gearbox/Spur-Gear-14T.SLDPRT', 'Checked out by Maria Lopez on LAB-PC-07'),
							item('f-gear-60', 'Robot 2027/Drivetrain/Gearbox/Spur-Gear-60T.SLDPRT', 'Checked out by Maria Lopez on LAB-PC-07')
						]
					)
				],
				changes: shared({ 'f-gear-14': { checkout: other(MARIA, 2 * HOUR) }, 'f-gear-60': { checkout: other(MARIA, 2 * HOUR) } })
			})
		},

		projectPutBack: {
			label: 'A project folder renamed in File Explorer was put back',
			screens: ['home'],
			view: signedIn({
				sync: SYNCED,
				notices: [
					notice(
						'projectPutBack',
						'projectPutBack',
						'info',
						'The Robot 2027 folder was renamed back',
						'Project names are changed on ideabosco.com.',
						1,
						{ label: 'OK', command: 'dismissNotice', paths: [] },
						[]
					)
				],
				changes: shared({})
			})
		},

		projectRenaming: {
			label: 'A project renamed on the site, waiting for a file to close',
			screens: ['home'],
			view: signedIn({
				sync: SYNCED,
				notices: [
					notice(
						'projectRenaming',
						'projectRenaming',
						'info',
						'Close Plate.SLDPRT to finish renaming Robot 2027 to Robot 2028',
						'Your teacher renamed the project on ideabosco.com. Armory renames its folder on this computer as soon as nothing in it is open.',
						1,
						null,
						[]
					)
				],
				changes: shared({})
			})
		},

		manyProjects: {
			label: 'A teacher in every class project: grouped by class, a box finds one, and archived projects fold away',
			screens: ['home'],
			params: { at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}), opts: { archived: true, classes: [['IDEA 100 Section 1', 'IDEA100 Section 1'], ['IDEA 100 Section 3', 'IDEA100 Section 3'],
				['IDEA 209H Block 2', 'IDEA209H Block 2'], ['IDEA 209H Block 3', 'IDEA209H Block 3'], ['IDEA 209H Block 4', 'IDEA209H Block 4'],
				['Launcher B2 Team 1', 'IDEA209H Block 2'], ['Launcher B2 Team 2', 'IDEA209H Block 2'], ['Launcher B3 Team 1', 'IDEA209H Block 3'],
				['Launcher B3 Team 2', 'IDEA209H Block 3'], ['Launcher B3 Team 3', 'IDEA209H Block 3'], ['Blade Team 1', 'IDEA100 Section 1'], ['Blade Team 2', 'IDEA100 Section 1'],
				['IDEA 100 Section 2 (2025)', 'IDEA100 Section 2'], ['IDEA 209H Block 1 (2025)', 'IDEA209H Block 1']] } })
		},

		archivedProject: {
			label: 'An archived project: listed, no longer kept up to date; my check out in it stays in My files',
			screens: ['home'],
			params: { project: 'proj-robot-2026' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-chassis-rail': { checkout: mine(41 * DAY) } }), opts: { archived: true } })
		},

		selection: {
			label: 'Three files selected, with the selection bar',
			screens: ['home'],
			params: { folder: 'Drivetrain', select: 'Drivetrain.SLDDRW,Gearbox.SLDASM,Plate-Left.SLDPRT', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		folderNew: {
			label: 'Making a new folder',
			screens: ['home'],
			params: { folder: 'Drivetrain', dialog: 'newFolder', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		folderRename: {
			label: 'Renaming a folder',
			screens: ['home'],
			params: { folder: 'Drivetrain/Gearbox', dialog: 'renameFolder', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		folderDelete: {
			label: 'Deleting a folder: how many files, and that history is kept',
			screens: ['home'],
			params: { folder: 'Drivetrain/Gearbox', dialog: 'deleteFolder', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		dragOver: {
			label: 'Files dragged from File Explorer, held over the list',
			screens: ['home'],
			params: { folder: 'Intake', drag: '1', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		takeBack: {
			label: 'As a mentor: force check in a file someone else has checked out (on its row, its page and the folder keys)',
			screens: ['home', 'detail'],
			detailFileId: 'f-plate-left',
			params: { folder: 'Drivetrain', select: 'Plate-Left.SLDPRT', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-plate-left': MARIA_HAS_PLATE }), opts: { lead: true } })
		},

		takeBackConfirm: {
			label: 'As a mentor, forcing a check in: who has it, and what happens to the changes not checked in',
			screens: ['detail'],
			detailFileId: 'f-plate-left',
			params: { dialog: 'takeBack' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-plate-left': MARIA_HAS_PLATE }), opts: { lead: true } })
		},

		forceAllConfirm: {
			label: 'As a mentor, Force check in all for a folder: whose files, and that their changes are kept as their own copies',
			screens: ['home'],
			params: { folder: 'Drivetrain', at: 'browser', dialog: 'forceAll' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-plate-left': MARIA_HAS_PLATE }), opts: { lead: true } })
		},

		working: {
			label: 'Just pressed Check out: the key turns, its row says Checking out, and the line at the foot says what is under way',
			screens: ['home'],
			params: { folder: 'Drivetrain', at: 'browser', press: 'state-f-plate-right' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		renameFile: {
			label: 'Renaming a file that shares a name, from its notice, in the app',
			screens: ['home'],
			params: { expand: 'nameShared', dialog: 'renameFile' },
			view: groupedView()
		},

		checkOutAll: {
			label: 'Check out all asks first: how many files, and that nobody else can save them',
			screens: ['home'],
			params: { folder: 'Intake', dialog: 'checkOutAll', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		reportProblem: {
			label: 'Report a problem (from Settings): what kind, the words, and that only file names go with them',
			screens: ['home'],
			params: { dialog: 'report' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		sendFeedback: {
			label: 'Send feedback, the same as the website\'s: four kinds, the words, what was tried, what it is about, and a picture of this window to add',
			screens: ['home'],
			params: { folder: 'Drivetrain', at: 'browser', dialog: 'feedback' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		feedbackPicture: {
			label: 'Send feedback with a picture of this window: exactly what would go, its size, and a key to remove it',
			screens: ['home'],
			params: { folder: 'Drivetrain', at: 'browser', dialog: 'feedback', words: 'Check in spun for a minute on Gearbox.SLDASM, then said it was done.', shot: '1' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		feedbackWithoutPicture: {
			label: 'A picture that couldn\'t go: the words stay in the dialog, and the note can go without it',
			screens: ['home'],
			params: { folder: 'Drivetrain', at: 'browser', dialog: 'feedback', words: 'Check in spun for a minute on Gearbox.SLDASM, then said it was done.', shot: 'offer' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		yourFeedback: {
			label: 'Your feedback: each note, where it is with the IDEA team, and that there are no replies in Armory',
			screens: ['home'],
			params: { dialog: 'myFeedback' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		yourFeedbackHidden: {
			label: 'Settings while the website has no Your feedback yet: the key is not there',
			screens: ['settings'],
			params: { feedback: 'missing' },
			view: signedIn({ sync: SYNCED, changes: shared({}) })
		},

		partialCheckOut: {
			label: 'A folder checked out, two of its files held by someone else: the answer at the foot',
			screens: ['home'],
			params: { folder: 'Shooter', at: 'browser', result: 'Checked out 12 of 14 files. Maria Lopez has 2 of them checked out.' },
			view: (function () {
				var changes = {};
				SHOOTER.forEach(function (e) {
					changes[e[0]] = { checkout: e[3] === 'Hood.SLDPRT' || e[3] === 'Hood-Arc.SLDPRT' ? other(MARIA, 3 * HOUR) : mine(0) };
				});
				return signedIn({ sync: SYNCED, changes: shared(changes), opts: { files: SHOOTER, folders: { 'proj-robot-2027': ['Shooter'] } } });
			})()
		},

		fileKinds: {
			label: 'A fabrication folder with every kind of file the lab uses: each row has its own icon, and an unknown one the plain page',
			screens: ['home'],
			params: { folder: 'Fabrication', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}), opts: { files: FABRICATION, folders: { 'proj-robot-2027': ['Fabrication'] } } })
		},

		myOtherComputer: {
			label: 'A file checked out on my other computer: amber, and how to get it here',
			screens: ['home', 'detail'],
			detailFileId: 'f-wheel-hub',
			params: { folder: 'Drivetrain', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({ 'f-wheel-hub': { checkout: myOther(2 * HOUR) } }) })
		},

		emptyFolder: {
			label: 'An empty folder',
			screens: ['home'],
			params: { folder: 'Intake/Rollers', at: 'browser' },
			view: signedIn({ sync: SYNCED, changes: shared({}), opts: { folders: { 'proj-robot-2027': ['Intake/Rollers'] } } })
		},

		moreNotices: {
			label: 'The other notices: a file taken back, files Armory can\'t read, a check in that left two out',
			screens: ['home'],
			view: signedIn({
				sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
				notices: [
					notice(
						'takenBack',
						'takenBack',
						'look',
						'Mr. Pina took back Plate-Left.SLDPRT',
						'Your changes that weren\'t checked in are kept in its history, so nothing was lost. Check it out again to keep working on it.',
						1,
						null,
						[item('f-plate-left', 'Robot 2027/Drivetrain/Plate-Left.SLDPRT', null)]
					),
					notice(
						'checkInPartial',
						'checkInPartial',
						'look',
						"2 files weren't checked in",
						'They are still open in SolidWorks. Close them there, then check them in.',
						2,
						{ label: 'Check them in', command: 'checkIn', paths: ['Robot 2027/Drivetrain/Gearbox.SLDASM', 'Robot 2027/Elevator/Carriage-Plate.SLDPRT'] },
						[
							item('f-gearbox', 'Robot 2027/Drivetrain/Gearbox.SLDASM', 'Open in SolidWorks.'),
							item('f-carriage', 'Robot 2027/Elevator/Carriage-Plate.SLDPRT', 'Open in SolidWorks.')
						]
					),
					notice(
						'cantRead',
						'cantRead',
						'bad',
						"Armory can't read 2 files",
						'Another program is holding them, so Armory can\'t see your changes. Close that program, and Armory tries again by itself.',
						2,
						null,
						[
							item('f-motor', 'Robot 2027/COTS/Motor-Mount.SLDPRT', 'Another program has it open.'),
							item('f-collar', 'Robot 2027/COTS/Shaft-Collar.SLDPRT', 'Another program has it open.')
						]
					)
				],
				changes: shared({
					'f-plate-left': { status: 'keptCopy', updatedBy: PINA.name, updatedAt: ago(10 * MIN) },
					'f-gearbox': { checkout: mine(35 * MIN), changed: true, status: 'changed' },
					'f-carriage': { checkout: mine(3 * HOUR), changed: true, status: 'changed' }
				})
			})
		},

		manyMine: {
			label: 'Everything checked out: 1,400 files in My files, in a box of their own with Check in all on top, so Team files stays right under it',
			screens: ['home'],
			params: {},
			view: signedIn({ sync: SYNCED, changes: shared(allMine(1400)), opts: { files: BIG, folders: { 'proj-robot-2027': ['CopyDesignTemp'] } } })
		},

		// 0.3.3, N8: what a long action shows while it runs, in its running lines.
		checkingOut: {
			label: 'Checking out a folder of 1,400 files: the newest running line in sight under the status, the rest in Right now',
			screens: ['home'],
			params: { folder: 'CopyDesignTemp', at: 'browser' },
			view: signedIn({
				sync: { state: 'syncing', line: 'Checking for changes.', detail: 'You can keep working.', pendingCount: 0, now: 'Asking Armory what changed.' },
				activity: {
					line: null,
					upload: null,
					download: null,
					move: null,
					waiting: null,
					active: [],
					log: [
						{ at: ago(1.4), line: 'Checking out 1,400 files' },
						{ at: ago(1.3), line: 'Getting 1,400 files ready to check out' },
						{ at: ago(0.9), line: 'Asking the server to check out 1,400 files' },
						{ at: ago(0.4), line: 'Checked out 500 of 1,400 files' }
					]
				},
				changes: shared(allMine(500)),
				opts: { files: BIG.slice(0, 1400), folders: { 'proj-robot-2027': ['CopyDesignTemp'] } }
			})
		},

		forcingIn: {
			label: 'As a mentor, force checking in 40 files that 19 students have: the running lines as each group of 16 is done',
			screens: ['home'],
			params: { folder: 'Practice', at: 'browser' },
			view: signedIn({
				sync: { state: 'syncing', line: 'Checking for changes.', detail: 'You can keep working.', pendingCount: 0, now: 'Asking Armory what changed.' },
				activity: {
					line: null,
					upload: null,
					download: null,
					move: null,
					waiting: null,
					active: [],
					log: [
						{ at: ago(0.8), line: 'Force checking in 40 files' },
						{ at: ago(0.5), line: 'Force checked in 16 of 40 files' },
						{ at: ago(0.2), line: 'Force checked in 32 of 40 files' }
					]
				},
				changes: shared(heldByMany()),
				opts: { lead: true, files: PRACTICE, folders: { 'proj-robot-2027': ['Practice'] } }
			})
		},

		forceManyConfirm: {
			label: 'As a mentor, Force check in this folder when 19 students have its files: two names, then how many others',
			screens: ['home'],
			params: { folder: 'Practice', at: 'browser', dialog: 'forceAll' },
			view: signedIn({ sync: SYNCED, changes: shared(heldByMany()), opts: { lead: true, files: PRACTICE, folders: { 'proj-robot-2027': ['Practice'] } } })
		},

		// 0.3.3, merged branches: a file that checks in when it is closed, a record with no first
		// version, and files saved in a newer SolidWorks year (their card, their rows, their page).
		checkInWaits: {
			label: 'Check in waits for SolidWorks: My files says the file checks in when it is closed; a file with no first version',
			screens: ['home'],
			params: { folder: 'COTS' },
			view: signedIn({
				sync: SYNCED,
				changes: shared({
					'f-gearbox': { checkout: mine(35 * MIN), changed: true, status: 'checkingInWhenClosed' },
					'f-plate-right': { checkout: mine(2 * HOUR) },
					'f-collar': { status: 'noVersion' }
				}),
				notes: { 'f-gearbox': 'Checks in as soon as you close it in SolidWorks.' }
			})
		},

		newerRelease: {
			label: 'Three files saved in SolidWorks 2026 in a 2025 project: one card, a tag on each row, the year on the file\'s page',
			screens: ['home', 'detail'],
			detailFileId: 'f-wheel-hub',
			params: { folder: 'Drivetrain' },
			view: signedIn({
				sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
				notices: [
					notice(
						'newerRelease',
						'newerRelease',
						'look',
						'3 files in Robot 2027 were saved in SolidWorks 2026',
						'You can fix them here: 1. Check one out in Armory. 2. Open it in SolidWorks 2026. 3. Click Save. Armory saves it as SolidWorks 2025 for you. 4. Check it in.',
						3,
						{ label: 'Show them', command: 'expand', paths: [] },
						[
							item('f-wheel-hub', 'Robot 2027/Drivetrain/Wheel-Hub.SLDPRT', 'Saved in SolidWorks 2026. Robot 2027 uses SolidWorks 2025.'),
							item('f-plate-right', 'Robot 2027/Drivetrain/Plate-Right.SLDPRT', 'Saved in SolidWorks 2026. Robot 2027 uses SolidWorks 2025.'),
							item('f-roller-shaft', 'Robot 2027/Intake/Roller-Shaft.SLDPRT', 'Saved in SolidWorks 2026. Robot 2027 uses SolidWorks 2025.')
						]
					)
				],
				changes: shared({
					'f-wheel-hub': { savedRelease: 2026, newerThanPin: true },
					'f-plate-right': { savedRelease: 2026, newerThanPin: true },
					'f-roller-shaft': { savedRelease: 2026, newerThanPin: true }
				})
			})
		},

		solidWorksDrops: {
			label: 'SolidWorks 2026 linked: before a save, what 2025 can\'t keep, with Keep this file on this computer only; Settings says it saves team files in 2025',
			screens: ['home', 'settings'],
			view: signedIn({
				sync: SYNCED,
				notices: [
					notice(
						'solidWorks',
						'solidWorks',
						'look',
						'When you save Gearbox.SLDASM, Armory saves it in SolidWorks 2025',
						'Your team uses 2025, and 2025 can\'t keep: 3 appearances (colors), 2 explode steps. Part numbers and descriptions are kept by Armory.',
						1,
						{ label: 'Keep this file on this computer only', command: 'keepLocal', paths: ['Robot 2027/Drivetrain/Gearbox.SLDASM'] },
						[item('f-gearbox', 'Robot 2027/Drivetrain/Gearbox.SLDASM', 'When you save Gearbox.SLDASM, Armory saves it in SolidWorks 2025. Your team uses 2025, and 2025 can\'t keep: 3 appearances (colors), 2 explode steps.')]
					)
				],
				changes: shared({ 'f-gearbox': { checkout: mine(35 * MIN), changed: true } }),
				solidWorks: { state: 'attached', line: 'Linked to SolidWorks 2026 SP3. It saves team files in 2025.', detail: null }
			})
		},

		solidWorksKept: {
			label: 'A file kept on this computer only, with Save it in 2025 now; Settings says why this SolidWorks can\'t save team files in 2025 yet',
			screens: ['home', 'settings'],
			view: signedIn({
				sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
				notices: [
					notice(
						'solidWorks',
						'solidWorks',
						'look',
						'Gearbox.SLDASM is saved on this computer only',
						'You chose to keep it here. Until it is saved in SolidWorks 2025, nobody else gets these changes.',
						1,
						{ label: 'Save it in 2025 now', command: 'saveDown', paths: ['Robot 2027/Drivetrain/Gearbox.SLDASM'] },
						[item('f-gearbox', 'Robot 2027/Drivetrain/Gearbox.SLDASM', 'Gearbox.SLDASM is saved on this computer only. You chose to keep it here.')]
					)
				],
				changes: shared({ 'f-gearbox': { checkout: mine(35 * MIN), changed: true } }),
				solidWorks: {
					state: 'cantSaveDown',
					line: 'Linked to SolidWorks 2026 SP2. It can\'t save team files in 2025.',
					detail: 'Update SolidWorks 2026 to Service Pack 3 or newer so Armory can save team files in 2025. Until then, files you save stay on this computer only.'
				}
			})
		},

		// 0.4.2, the field round of 2026-10-22: IDEA-06's Armory folder was set to a project
		// folder inside the Armory folder. Nothing syncs there; one card offers Fix it.
		folderInProject: {
			label: 'The Armory folder is inside a project folder: one card, Fix it',
			screens: ['home'],
			view: folderInProjectView()
		},

		outsideMany: {
			label: '1,498 files outside every project: one card, one action',
			screens: ['home'],
			view: outsideView()
		},

		outsideManyExpanded: {
			label: '1,498 files outside every project, the whole list open',
			screens: ['home'],
			params: { expand: 'outsideProject' },
			view: outsideView()
		},

		bigProject: {
			label: 'A folder of 5,000 files, drawn a screenful at a time',
			screens: ['home'],
			params: { folder: 'CopyDesignTemp', at: 'browser' },
			view: signedIn({
				sync: SYNCED,
				changes: shared({
					'f-cdt-0007': { checkout: other(MARIA, 3 * HOUR) },
					'f-cdt-0012': { checkout: mine(20 * MIN) },
					'f-cdt-4999': { checkout: other(SAM, 1 * DAY) }
				}),
				opts: { files: BIG, folders: { 'proj-robot-2027': ['CopyDesignTemp'] } }
			})
		}
	};

	/** Armory was asked to run in a project folder: no engine runs, no project shows, and the
	 *  one card says what Fix it does. */
	function folderInProjectView() {
		var view = signedIn({
			sync: { state: 'attention', line: 'Armory is waiting for you to fix its folder.', detail: null, pendingCount: 0, now: 'Nothing moves until Armory\'s folder is fixed.' },
			notices: [
				notice(
					'vaultRoot',
					'vaultRoot',
					'bad',
					'Armory\'s folder is inside the Robot 2027 project folder',
					'Fix it moves Armory back to C:\\IDEA\\Armory and puts every file where it belongs, without uploading anything twice or losing a change.',
					1,
					{ label: 'Fix it', command: 'repairVaultRoot', paths: [] },
					[{ fileId: null, path: '', name: 'Robot 2027', detail: IN_PROJECT }]
				)
			]
		});
		view.projects = [];
		view.vaultRoot = IN_PROJECT;
		view.settings.vaultRoot = IN_PROJECT;
		return view;
	}

	/** 1,498 files that sit outside every project folder: one card, its first 200 files in the
	 *  view, and every one in its list. */
	function outsideView() {
		var items = [];
		for (var i = 1; i <= 200; i++) {
			var part = 'F26-ROB-' + String(i).padStart(4, '0') + ' Standoff.SLDPRT';
			items.push(item(null, 'Old Robot/Assembly Parts/' + part, 'Outside every project. Move it into one of your project folders so Armory can keep it.'));
		}
		return signedIn({
			sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 0, now: 'Watching your folder for saves.' },
			notices: [
				notice(
					'outsideProject',
					'outsideProject',
					'bad',
					'1,498 files are outside every project',
					'Armory keeps only files inside a project folder. Move them into your project folders, and they upload by themselves.',
					1498,
					{ label: 'Open the Armory folder', command: 'openVault', paths: [] },
					items
				)
			],
			changes: shared({})
		});
	}

	function groupedView() {
		return signedIn({
			sync: { state: 'attention', line: 'Everything else is saved. A few files need you.', detail: 'Last checked just now.', pendingCount: 2, now: 'Watching your folder for saves.' },
			notices: [
				nameShared('CopyDesignTemp', 14),
				notice(
					'keptCopy',
					'keptCopy',
					'look',
					'Your changes to 3 files were kept as your own copies',
					'Someone else checked these in first, so your changes were kept in each file\'s history. Nothing was lost. Ask your CAD lead which one to keep.',
					3,
					{ label: 'OK', command: 'dismissNotice', paths: [] },
					[
						item('f-plate-left', 'Robot 2027/Drivetrain/Plate-Left.SLDPRT', 'Maria Lopez checked in first.'),
						item('f-wheel-hub', 'Robot 2027/Drivetrain/Wheel-Hub.SLDPRT', 'Alex Kim checked in first.'),
						item('f-bracket', 'Robot 2027/Intake/Bracket.SLDPRT', 'Alex Kim checked in first.')
					]
				),
				notice(
					'cantSend',
					'cantSend',
					'bad',
					"2 files can't be uploaded",
					'They were saved in SolidWorks 2026, and the team uses 2025. Each stays on this computer until it is saved in 2025, then it uploads by itself.',
					2,
					null,
					[
						item('f-roller-shaft', 'Robot 2027/Intake/Roller-Shaft.SLDPRT', 'Saved in SolidWorks 2026.'),
						item('f-carriage', 'Robot 2027/Elevator/Carriage-Plate.SLDPRT', 'Saved in SolidWorks 2026.')
					]
				),
				notice(
					'newerWaiting',
					'newerWaiting',
					'look',
					'A newer Gearbox.SLDASM is waiting',
					'Close Gearbox.SLDASM in SolidWorks to get it. Your copy stays as it is until then.',
					1,
					null,
					[item('f-gearbox', 'Robot 2027/Drivetrain/Gearbox.SLDASM', null)]
				)
			],
			changes: shared({
				'f-plate-left': { status: 'keptCopy', updatedAt: ago(1 * HOUR) },
				'f-wheel-hub': { status: 'keptCopy' },
				'f-bracket': { status: 'keptCopy' },
				'f-gearbox': { checkout: available(), status: 'newerWaiting', updatedBy: MARIA.name, updatedAt: ago(4 * MIN) }
			}),
			// The 14 files from the unzip that share a name are in their folder, not in Armory.
			opts: {
				folders: { 'proj-robot-2027': ['CopyDesignTemp'] },
				local: SHARED_NAMES.map(function (s) {
					return ['proj-robot-2027', 'CopyDesignTemp', s[0]];
				})
			}
		});
	}

	// The kept-copy file's history, with a removal and a revival in it.
	states.groupedNotices.details = {
		'f-plate-left': function (d) {
			d.history.splice(1, 0, {
				id: 'f-plate-left-k1',
				kind: 'keptCopy',
				author: ME.name,
				at: ago(55 * MIN),
				bytes: 618004,
				note: 'Kept as ' + ME.name + '\'s own copy: someone else checked in first',
				releaseNotChecked: false,
				isCurrent: false,
				routine: false
			});
			d.history.splice(4, 0, {
				id: 'f-plate-left-gone',
				kind: 'removed',
				author: ALEX.name,
				at: ago(4 * DAY),
				bytes: 0,
				note: 'Removed from Robot 2027',
				releaseNotChecked: false,
				isCurrent: false,
				routine: false
			});
			d.history[3].note = 'Added again, with its history';
			return d;
		}
	};

	/* ------------------------------------------------- A shared computer */

	// Several students taking turns on one lab computer (docs/agent/PROFILES.md): each has a
	// profile with their own sign-in and a 4-digit PIN. While the picker shows, the view
	// carries none of the student in use's files (the host empties them), so these views
	// are the signed-in one with every file left out.
	var PROFILE = {
		me: { id: '6f1c0e2a9b7d4c3e8a5f1b2c3d4e5f60', hue: 3, person: ME },
		maria: { id: '1a2b3c4d5e6f708192a3b4c5d6e7f801', hue: 5, person: MARIA },
		alex: { id: '2b3c4d5e6f708192a3b4c5d6e7f80912', hue: 1, person: ALEX },
		sam: { id: '3c4d5e6f708192a3b4c5d6e7f8091a23', hue: 6, person: SAM },
		pina: { id: '4d5e6f708192a3b4c5d6e7f8091a2b34', hue: 2, person: PINA }
	};

	function initialsOf(name) {
		var words = String(name).replace(/^(Mr|Mrs|Ms|Dr|Mx)\.?\s+/i, '').split(/\s+/);
		return (words[0].charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
	}

	/** One student's tile, as the host sends it. */
	function profileTile(key, o) {
		var p = PROFILE[key];
		o = o || {};
		return {
			id: p.id,
			name: p.person.name,
			email: p.person.email,
			initials: initialsOf(p.person.name),
			hue: p.hue,
			current: !!o.current,
			lastUsedAt: o.lastUsedAt === undefined ? ago(o.current ? 25 * MIN : 1 * DAY) : o.lastUsedAt,
			folder: o.folder || SETTINGS.vaultRoot,
			ownFolder: !!o.ownFolder,
			waiting: o.waiting || null,
			needsSignIn: !!o.needsSignIn,
			hasPin: o.hasPin !== false,
			canRemove: !!o.canRemove,
			locked: !!o.locked
		};
	}

	function pickerStep(kind, o) {
		var s = { kind: kind, profileId: null, message: null, triesLeft: null, waitSeconds: null, ownFolder: null, ownerName: null, ownerWaiting: null, fromName: null, connectPhase: null, own: null };
		for (var k in o || {}) s[k] = o[k];
		return s;
	}

	/** The students on this computer, the picker and its step. */
	function profilesOf(o) {
		var tiles = o.tiles;
		var current = tiles.filter(function (t) {
			return t.current;
		})[0];
		return {
			showing: !!o.showing,
			currentId: current ? current.id : null,
			sharedFolder: SETTINGS.vaultRoot,
			pinsRequired: o.pinsRequired !== false,
			canChangePins: !!o.canChangePins,
			pinsNote: o.pinsNote || null,
			canTurnOff: !!o.canTurnOff,
			note: o.note || null,
			profiles: tiles,
			step: o.step || pickerStep('choose')
		};
	}

	/** The usual tiles: Jordan in use, then Maria, Alex and Sam. */
	function labTiles(o) {
		o = o || {};
		return [
			profileTile('me', { current: !o.nobody, canRemove: !o.nobody }),
			profileTile('maria', { lastUsedAt: ago(2 * HOUR), needsSignIn: !!o.mariaSignIn }),
			profileTile('alex', { lastUsedAt: ago(1 * DAY), waiting: o.alexWaiting || null }),
			profileTile('sam', { lastUsedAt: ago(3 * DAY) })
		];
	}

	/** A view while the picker shows: the student in use keeps working (the status says so),
	 *  and nothing of their files is in it. */
	function picking(profiles, nobody) {
		var v = nobody ? notSignedIn('signedOut', 'idle', null) : notSignedIn('signedIn', 'idle', null);
		if (!nobody) v.sync = { state: 'synced', line: 'Everything is saved to Armory.', detail: 'Last checked 2 minutes ago.', pendingCount: 0, now: 'Watching your folder for saves.' };
		v.settings.sharedComputer = true;
		v.profiles = profiles;
		return v;
	}

	/** The signed-in view of a student in use on a shared computer. */
	function sharedHome(view, profiles) {
		view.settings.sharedComputer = true;
		view.profiles = profiles;
		return view;
	}

	var ALEX_WAITS = '2 files checked out';

	states.pickerChoose = {
		label: 'Shared computer: who is using Armory? Jordan is in use; Maria, Alex and Sam can pick themselves',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: labTiles() }))
	};

	states.pickerWaiting = {
		label: 'Shared computer: Alex is in use, and Alex\'s tile says what waits',
		screens: ['picker'],
		view: picking(
			profilesOf({
				showing: true,
				tiles: [
					profileTile('alex', { current: true, canRemove: true }),
					profileTile('me', { lastUsedAt: ago(3 * HOUR) }),
					profileTile('maria', { lastUsedAt: ago(1 * DAY), waiting: '1 file checked out', folder: 'C:\\IDEA\\Armory-maria', ownFolder: true }),
					profileTile('sam', { lastUsedAt: ago(3 * DAY) })
				]
			})
		)
	};

	states.pickerPin = {
		label: 'Shared computer: Maria picked their own tile and types the PIN',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: labTiles(), step: pickerStep('pin', { profileId: PROFILE.maria.id, triesLeft: 5 }) }))
	};

	states.pickerPinWrong = {
		label: "Shared computer: a PIN that isn't right, and the tries left",
		screens: ['picker'],
		view: picking(
			profilesOf({
				showing: true,
				tiles: labTiles(),
				step: pickerStep('pin', { profileId: PROFILE.maria.id, triesLeft: 2, message: "That PIN isn't right. 2 more tries, then a short wait." })
			})
		)
	};

	states.pickerPinWait = {
		label: 'Shared computer: five wrong PINs, a 30 second wait, and Forgot your PIN',
		screens: ['picker'],
		view: picking(
			profilesOf({
				showing: true,
				tiles: labTiles(),
				step: pickerStep('pin', {
					profileId: PROFILE.maria.id,
					triesLeft: 0,
					waitSeconds: 30,
					message: 'Too many wrong tries. Try again in 30 seconds, or sign in with Google instead.'
				})
			})
		)
	};

	states.pickerAdding = {
		label: 'Shared computer: adding a student, waiting for Google, with "Not you?" the step to look at',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: labTiles(), step: pickerStep('adding', { connectPhase: 'waitingForBrowser' }) }))
	};

	states.pickerNewPin = {
		label: 'Shared computer: Sam was just added and chooses a PIN',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: labTiles(), step: pickerStep('newPin', { profileId: PROFILE.sam.id }) }))
	};

	states.pickerSwitching = {
		label: 'Shared computer: switching from Alex to Jordan',
		screens: ['picker'],
		view: picking(
			profilesOf({
				showing: true,
				tiles: [profileTile('alex', { current: true }), profileTile('me', { lastUsedAt: ago(3 * HOUR) }), profileTile('maria'), profileTile('sam')],
				step: pickerStep('switching', { profileId: PROFILE.me.id, fromName: ALEX.name })
			})
		)
	};

	states.pickerSignInAgain = {
		label: "Shared computer: Maria's sign-in ended; Maria's tile and its Sign in again",
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: labTiles({ mariaSignIn: true }), step: pickerStep('signInAgain', {
			profileId: PROFILE.maria.id,
			message: 'Your sign-in on this computer ended. Sign in with your school Google account once more.'
		}) }))
	};

	states.pickerFirst = {
		label: 'Shared computer: just turned on, nobody yet, only Add a student',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, tiles: [], canTurnOff: true }), true)
	};

	states.pickerPinsOff = {
		label: 'Shared computer: PINs turned off by Mr. Pina, one click switches',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, pinsRequired: false, pinsNote: 'Turned off by Mr. Pina on Oct 1.', canTurnOff: true, tiles: labTiles() }))
	};

	states.sharedHome = {
		label: 'Shared computer: Home for Jordan, the student in use, with Switch student',
		screens: ['home'],
		view: sharedHome(signedIn({ sync: SYNCED, changes: shared({}) }), profilesOf({ tiles: labTiles() }))
	};

	states.sharedHeldForOthers = {
		label: "Shared computer (0.5.0): Home for Jordan in the one folder, with Alex's check outs waiting for Alex and the update's note about a folder it brought in",
		screens: ['home'],
		view: (function () {
			var v = sharedHome(
				signedIn({ sync: SYNCED, changes: shared({}) }),
				profilesOf({
					tiles: [
						profileTile('me', { current: true, canRemove: true }),
						profileTile('alex', { lastUsedAt: ago(40 * MIN), waiting: ALEX_WAITS }),
						profileTile('maria'),
						profileTile('sam')
					]
				})
			);
			v.heldForOthers = [{ email: ALEX.email, name: ALEX.name, files: 2, words: '2 files', since: ago(40 * MIN) }];
			v.updateNote = 'Moved 1 project into ' + SETTINGS.vaultRoot + ', kept 2 files waiting for Alex. Each person\'s work goes to Armory under their own sign-in when they pick their name.';
			return v;
		})()
	};

	states.sharedSettings = {
		label: 'Shared computer: Settings for a student (Remove only on themselves, the PIN switch is a mentor\'s)',
		screens: ['settings'],
		view: sharedHome(signedIn({ sync: SYNCED, changes: shared({}) }), profilesOf({ tiles: labTiles({ alexWaiting: ALEX_WAITS }) }))
	};

	// A student's own PIN (PROFILES.md G11 to G14): PINs are off on this computer, and a
	// student may still protect their own name with a PIN.
	function ownPinTiles(o) {
		o = o || {};
		return [
			profileTile('me', { current: true, canRemove: true, locked: !!o.meLocked, hasPin: !!o.meLocked }),
			profileTile('maria', { lastUsedAt: ago(2 * HOUR), locked: true, canRemove: !!o.mentor }),
			profileTile('alex', { lastUsedAt: ago(1 * DAY), hasPin: false, canRemove: true }),
			profileTile('sam', { lastUsedAt: ago(3 * DAY), hasPin: false, canRemove: true })
		];
	}

	states.pickerOwnLocked = {
		label: 'Shared computer, PINs off: Maria protected her name with her own PIN, so only her tile asks for one',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, pinsRequired: false, tiles: ownPinTiles() }))
	};

	states.pickerOfferPin = {
		label: 'Shared computer, PINs off: right after Jordan picks their name, a one-time offer to add a PIN',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, pinsRequired: false, tiles: ownPinTiles(), step: pickerStep('offerPin', { profileId: PROFILE.me.id, own: 'offer' }) }))
	};

	states.pickerOwnNewPin = {
		label: 'Shared computer, PINs off: Jordan chooses a PIN to protect their own name',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, pinsRequired: false, tiles: ownPinTiles(), step: pickerStep('newPin', { profileId: PROFILE.me.id, own: 'lock' }) }))
	};

	states.pickerOwnUnlock = {
		label: 'Shared computer, PINs off: Jordan types their PIN before turning it off',
		screens: ['picker'],
		view: picking(profilesOf({ showing: true, pinsRequired: false, tiles: ownPinTiles({ meLocked: true }), step: pickerStep('pin', { profileId: PROFILE.me.id, own: 'unlock', triesLeft: 5 }) }))
	};

	states.sharedSettingsOwnPin = {
		label: 'Shared computer, PINs off: Settings for Jordan with Protect my name with a PIN, and Maria shown as protected',
		screens: ['settings'],
		view: sharedHome(signedIn({ sync: SYNCED, changes: shared({}) }), profilesOf({ pinsRequired: false, pinsNote: 'Turned off by Mr. Pina on Oct 1.', tiles: ownPinTiles() }))
	};

	states.sharedSettingsOwnPinOn = {
		label: 'Shared computer, PINs off: Jordan protected their name, with Change my PIN',
		screens: ['settings'],
		view: sharedHome(signedIn({ sync: SYNCED, changes: shared({}) }), profilesOf({ pinsRequired: false, tiles: ownPinTiles({ meLocked: true }) }))
	};

	states.sharedSettingsMentor = {
		label: 'Shared computer: Settings for Mr. Pina, a mentor: the PIN switch and Remove on every student',
		screens: ['settings'],
		view: (function () {
			var v = sharedHome(
				signedIn({ sync: SYNCED, changes: shared({}) }),
				profilesOf({
					canChangePins: true,
					canTurnOff: true,
					tiles: [
						profileTile('pina', { current: true, canRemove: true }),
						profileTile('me', { lastUsedAt: ago(3 * HOUR), canRemove: true }),
						profileTile('maria', { lastUsedAt: ago(1 * DAY), canRemove: true }),
						profileTile('alex', { lastUsedAt: ago(1 * DAY), waiting: ALEX_WAITS, canRemove: true })
					]
				})
			);
			v.account = { email: PINA.email, deviceName: ME.device };
			return v;
		})()
	};

	// What the demo does for the picker's messages (bridge.js answers them from here): the view
	// is the shared Home of whoever is picked; the right PIN for everyone is 2580.
	var DEMO_PIN = '2580';
	var sharedDemo = {
		/** The picker over the view in use (its files left out). */
		picking: function (v) {
			if (!v.profiles) return v;
			var p = JSON.parse(JSON.stringify(v.profiles));
			p.showing = true;
			p.step = pickerStep('choose');
			return picking(p, !p.currentId);
		},
		step: function (v, kind, o) {
			var out = sharedDemo.picking(v);
			out.profiles.step = pickerStep(kind, o);
			return out;
		},
		/** The picked student in use: their Home. */
		use: function (v, id, folder) {
			var p = JSON.parse(JSON.stringify(v.profiles));
			p.profiles.forEach(function (t) {
				t.current = t.id === id;
				if (t.current) {
					t.lastUsedAt = new Date(Date.parse(NOW)).toISOString();
					if (folder) {
						t.folder = folder;
						t.ownFolder = folder !== SETTINGS.vaultRoot;
					}
					t.waiting = null;
					t.canRemove = true;
				}
			});
			p.currentId = id;
			p.showing = false;
			p.step = pickerStep('choose');
			var who = p.profiles.filter(function (t) {
				return t.current;
			})[0];
			var home = sharedHome(signedIn({ sync: SYNCED, changes: shared({}) }), p);
			home.account = { email: who.email, deviceName: ME.device };
			if (folder && folder !== SETTINGS.vaultRoot) home.vaultRoot = folder;
			return home;
		},
		pick: function (v, id) {
			var tile = v.profiles.profiles.filter(function (t) {
				return t.id === id;
			})[0];
			if (tile && tile.needsSignIn)
				return sharedDemo.step(v, 'signInAgain', { profileId: id, message: 'Your sign-in on this computer ended. Sign in with your school Google account once more.' });
			if (!v.profiles.pinsRequired && !(tile && tile.locked)) return sharedDemo.use(v, id);
			return sharedDemo.step(v, 'pin', { profileId: id, triesLeft: 5 });
		},
		/** Back from a step: the tiles, or Home when the step was the student in use's own PIN. */
		cancel: function (v) {
			var s = v.profiles.step;
			if (s && s.own && s.profileId === v.profiles.currentId) return sharedDemo.use(v, s.profileId);
			return sharedDemo.step(v, 'choose');
		},
		/** The student in use's own PIN steps (PROFILES.md G11 to G14). */
		mark: function (v, id, locked) {
			var out = sharedDemo.use(v, id);
			out.profiles.profiles.forEach(function (t) {
				if (t.id === id) {
					t.locked = locked;
					t.hasPin = locked || out.profiles.pinsRequired;
				}
			});
			return out;
		},
		ownPin: function (v, step) {
			var id = v.profiles.currentId;
			var me = v.profiles.profiles.filter(function (t) {
				return t.id === id;
			})[0];
			if (!me) return { ok: false, view: v, words: 'Pick your name first.' };
			var inForce = me.hasPin && (me.locked || v.profiles.pinsRequired);
			if (step === 'lock') {
				if (me.locked) return { ok: true, view: sharedDemo.use(v, id), words: 'Your name now needs your PIN. Type it each time you pick your name.' };
				if (v.profiles.pinsRequired && me.hasPin) return { ok: true, view: sharedDemo.mark(v, id, true), words: 'Your name now needs your PIN. Type it each time you pick your name.' };
				return { ok: true, view: sharedDemo.step(v, 'newPin', { profileId: id, own: 'lock' }), words: '' };
			}
			if (step === 'unlock') return { ok: true, view: sharedDemo.step(v, 'pin', { profileId: id, triesLeft: 5, own: 'unlock' }), words: '' };
			return { ok: true, view: inForce ? sharedDemo.step(v, 'pin', { profileId: id, triesLeft: 5, own: 'change' }) : sharedDemo.step(v, 'newPin', { profileId: id, own: 'lock' }), words: '' };
		},
		setPin: function (v, id) {
			var own = v.profiles.step && v.profiles.step.own;
			if (own === 'lock') return sharedDemo.mark(v, id, true);
			if (own === 'change') return sharedDemo.use(v, id);
			return sharedDemo.use(v, id);
		},
		enterPin: function (v, id, pin) {
			var own = v.profiles.step && v.profiles.step.own;
			if (pin === DEMO_PIN && own === 'unlock') return { ok: true, view: sharedDemo.mark(v, id, false) };
			if (pin === DEMO_PIN && own === 'change') return { ok: true, view: sharedDemo.step(v, 'newPin', { profileId: id, own: 'change' }) };
			if (pin === DEMO_PIN) return { ok: true, view: sharedDemo.use(v, id) };
			var left = Math.max(0, (v.profiles.step.triesLeft == null ? 5 : v.profiles.step.triesLeft) - 1);
			return {
				ok: false,
				view: sharedDemo.step(v, 'pin', left
					? { profileId: id, own: own || null, triesLeft: left, message: "That PIN isn't right. " + (left === 1 ? '1 more try' : left + ' more tries') + ', then a short wait.' }
					: { profileId: id, own: own || null, triesLeft: 0, waitSeconds: 30, message: 'Too many wrong tries. Try again in 30 seconds, or sign in with Google instead.' })
			};
		},
		/** A just-added student: Sam Patel, unless Sam is here already. */
		added: function (v) {
			var out = sharedDemo.step(v, 'newPin', { profileId: PROFILE.sam.id });
			if (!out.profiles.profiles.some(function (t) { return t.id === PROFILE.sam.id; })) out.profiles.profiles.push(profileTile('sam', { lastUsedAt: null }));
			return out;
		},
		remove: function (v, id) {
			var p = JSON.parse(JSON.stringify(v.profiles));
			var gone = p.profiles.filter(function (t) {
				return t.id === id;
			})[0];
			p.profiles = p.profiles.filter(function (t) {
				return t.id !== id;
			});
			v.profiles = p;
			if (gone && gone.current) return { name: gone.name, view: sharedDemo.step(v, 'choose') };
			return { name: gone ? gone.name : 'That student', view: v };
		}
	};

	/* ------------------------------------------------------------- Details */

	/** A plain history: the current version, then older check ins by the team. */
	function history(entry, row) {
		var authors = [entry[4], MARIA, ALEX, ME, ALEX];
		var steps = [0, 1 * DAY, 2 * DAY + 3 * HOUR, 6 * DAY, 9 * DAY];
		return steps.map(function (step, i) {
			return {
				id: entry[0] + '-v' + (steps.length - i),
				kind: 'version',
				author: i === 0 && row && row.updatedBy ? row.updatedBy : authors[i].name,
				at: i === 0 && row && row.updatedAt ? row.updatedAt : ago(entry[5] + step),
				bytes: Math.round(entry[6] * (1 - i * 0.04)),
				note: i === steps.length - 1 ? 'Added to Armory' : 'Checked in',
				releaseNotChecked: i === 0 && !!(row && row.releaseNotChecked),
				isCurrent: i === 0,
				routine: false
			};
		});
	}

	/** The detail for a file, built from the row in the view the page has now. */
	function detailFor(stateName, fileId, currentView) {
		var s = states[stateName];
		var view = currentView || (s ? s.view : null);
		var found = null;
		if (view) {
			view.projects.forEach(function (p) {
				p.folders.forEach(function (f) {
					f.files.forEach(function (r) {
						if (r.fileId === fileId) found = { row: r, project: p, folder: f };
					});
				});
			});
		}
		var entry = catalogEntry(fileId);
		var row = found ? found.row : fileRow(entry, null);
		var d = {
			fileId: fileId,
			name: row.name,
			path: row.path,
			project: found ? found.project.name : projectOf(entry[1]).name,
			folder: found ? found.folder.path : entry[2],
			status: row.status,
			checkout: row.checkout,
			releaseNotChecked: row.releaseNotChecked,
			canTakeBack: found ? found.project.canTakeBack : false,
			history: history(entry, row),
			savedRelease: row.savedRelease,
			newerThanPin: row.newerThanPin
		};
		if (s && s.details && s.details[fileId]) d = s.details[fileId](d);
		return d;
	}

	/* ------------------------------------------------------ Send feedback */

	/** This account's notes, newest first, as readMyFeedback answers (FeedbackNoteView). */
	var MY_FEEDBACK = [
		{
			id: '0f8a2c1e-5b3d-4e6f-8a7b-9c0d1e2f3a41',
			createdAt: ago(2 * HOUR),
			kind: 'bug',
			body: 'Check in spun for a minute on Gearbox.SLDASM, then said it was done. It happened twice today.',
			tried: 'Closed SolidWorks and checked it in again.',
			area: 'Home > Robot 2027 > Drivetrain',
			hasScreenshot: true,
			appVersion: '0.3.3',
			deviceName: ME.device,
			status: 'new',
			statusWords: 'Not read yet',
			reviewedAt: null
		},
		{
			id: '0f8a2c1e-5b3d-4e6f-8a7b-9c0d1e2f3a40',
			createdAt: ago(DAY + 3 * HOUR),
			kind: 'idea',
			body: 'Show who else is working in a folder before I check out all of it.',
			tried: null,
			area: 'Home',
			hasScreenshot: false,
			appVersion: '0.3.2',
			deviceName: ME.device,
			status: 'seen',
			statusWords: 'Read by the IDEA team',
			reviewedAt: ago(20 * HOUR)
		},
		{
			id: '0f8a2c1e-5b3d-4e6f-8a7b-9c0d1e2f3a3f',
			createdAt: ago(5 * DAY),
			kind: 'praise',
			body: 'Check in all is fast now. Thank you!',
			tried: null,
			area: 'Settings',
			hasScreenshot: false,
			appVersion: '0.3.2',
			deviceName: 'ROOM-209-PC',
			status: 'resolved',
			statusWords: 'Done',
			reviewedAt: ago(4 * DAY)
		}
	];

	/** The demo's picture of the window: a small drawing of one (the app's is the window
	 *  itself), and what the app's picture of the window would weigh. */
	var WINDOW_SHOT = {
		id: '9f2c4e0a1b3d4c5e8f7a6b5c4d3e2f10',
		url:
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHAAAABMCAIAAAA6OqTKAAABL0lEQVR42u3cMQrCQBAF0JxBxE4RbS0sbIQg2HgeS4/m8SwEEYtoMNnNzj74rWheMfOTVZvldi0DpkEAtBzQ2/36TMhLbS/nH9P3JUCBFgoqlhLQ8KCzxVwGDFCgQOsFTTm8c73v2NcCFCjQ30E7bumADgm6O+xHSveHPJyOHekHumo3vQK0JNBcATrhGZoFNPKWf8d6PXj+CFCglYHWMkOzg6YpSem2PNBooNF6qBlqyyv2QIG6lwf6X22a1pYP8IAZaOgeCtSpJ1CgQPuB5krYGTpZ0FKPkYHWAqqH6qG2PFCgFYMmWKl1zdCpgRZ/jAxUbdJD9VBbHmi4LQ80M6gemgjUMbJzebUJqNpky485toACLRDUDPV7eaBA9VAzVA8FCtT3Q8WfCQIFKt/yAPGX/Ws5O4PZAAAAAElFTkSuQmCC',
		bytes: 219113
	};

	// Explicit save events on protected files: one card per file, including assembly parts.
	[
		['saveBlockedCheckOut', 'You have not checked out this file.', true],
		['saveBlockedOther', 'Ana Reyes has this file, so you can only look at it.', false],
		['saveBlockedNonmember', 'This file is in a project you are not on.', false]
	].forEach(function (entry) {
		var v = JSON.parse(JSON.stringify(states.synced.view));
		var next = entry[2] ? 'Click Check out, then save again in SolidWorks.' : 'Click the button, then use Save As in SolidWorks to keep a copy.';
		v.notices = [{ key: entry[0], kind: 'saveBlocked', tone: 'look', title: "SolidWorks can't save Bracket.SLDPRT",
			detail: entry[1] + ' ' + next, count: 1,
			action: { label: entry[2] ? 'Check out' : 'Save a copy in your folder', command: 'saveBlockedAction', paths: [entry[0]] },
			items: [{ fileId: null, path: 'Class/Bracket.SLDPRT', name: 'Bracket.SLDPRT', detail: entry[1] }] }];
		v.prompt = null;
		states[entry[0]] = { label: 'SolidWorks save needs you: ' + entry[0], screens: ['home'], view: v };
	});

	// First steps on Home (ledger 0504): a student who has not done the practice yet, with
	// nothing checked out. The demo shows the list only when asked (?firstSteps=1).
	(function () {
		var v = JSON.parse(JSON.stringify(states.synced.view));
		v.myFiles = [];
		v.projects.forEach(function (p) { p.folders.forEach(function (f) { f.files.forEach(function (r) {
			if (r.checkout.state === 'mine') { r.checkout = available(); r.status = 'synced'; r.changed = false; }
		}); }); });
		states.firstSteps = { label: 'First steps on Home: a new student\'s list, with Start lit', screens: ['home'], params: { firstSteps: '1' }, view: v };
	})();

	window.ArmoryDemoStates = {
		now: NOW,
		/** Your feedback, and Send feedback's picture of the window. */
		myFeedback: MY_FEEDBACK,
		windowShot: WINDOW_SHOT,
		defaultState: 'synced',
		/** The state the demo starts in after "Connect this computer" finishes. */
		afterConnect: 'synced',
		states: states,
		detailFor: detailFor,
		pausedSync: pausedSync,
		checkoutMine: function () {
			return mine(0);
		},
		checkoutAvailable: available,
		/** The signed-in student's name, for a file the demo adds. */
		me: ME.name,
		/** Where a demo "Change" folder picker lands. */
		pickedVaultRoot: 'D:\\School\\Armory',
		/** The shared computer's picker, for the demo transport. */
		shared: sharedDemo
	};
})();
