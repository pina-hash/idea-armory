#!/usr/bin/env node
// Feature guard: a change may not take a user-facing feature away without Mr. Pina's say.
//
// Why (2026-12-07): GREENLINE's garage presets disappeared in a rewrite nobody asked for.
// He asked what else had gone and why. The root cause: a rewrite starts from a list of
// what to add, nobody lists what is already on the screen, and the same commit rewrites
// that screen's tests. This guard is that missing list, taken automatically.
//
// What it does: it reads every page and every control a person can see (buttons, links,
// menu options, labels, icon buttons, pages) in the files this change touched, as they
// stood at the base commit, and fails when one of them exists nowhere in the tree now,
// unless docs/feature-removals/ holds an entry for it with his own words or the
// control that replaces it.
//
// Usage:
//   node tools/feature-guard.mjs              check this change against its base
//   node tools/feature-guard.mjs --base <rev> check against another commit
//   node tools/feature-guard.mjs --list       print the inventory of the tree now
//
// Base: FEATURE_GUARD_BASE, else the merge base of HEAD and origin/main; on main
// itself (base == HEAD), the commit before HEAD. Without history (a shallow clone)
// it says so and passes: the landing gate runs on a full clone.
//
// The same file is copied into every repo of the project (idea-app, frc-app, fll-app,
// idea-armory, idea-unstuck); only feature-guard.json differs. Change all copies together.
// Node built-ins only.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';



/**
 * @typedef {{ roots: string[], extensions: string[], exclude: RegExp[], routes: string | null, approvals: string }} Config
 * @typedef {(f: string) => string | null} Reader
 * @typedef {{ file: string, removed: string[], replaced_by: string[], his_words: string, why: string } & Record<string, any>} Approval
 */

/** @param {string} root @param {string[]} args @param {object} [opts] @returns {string} */
function git(root, args, opts = {}) {
	return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'], ...opts });
}
/** @param {string} root @param {string[]} args */
function tryGit(root, args) {
	try {
		return git(root, args).trim();
	} catch {
		return null;
	}
}

/** @param {string} root @returns {Config} */
export function loadConfig(root) {
	const file = join(root, 'feature-guard.json');
	const cfg = JSON.parse(readFileSync(file, 'utf8'));
	return {
		roots: cfg.roots ?? ['src'],
		extensions: cfg.extensions ?? ['.svelte', '.jsx', '.tsx', '.html'],
		exclude: (cfg.exclude ?? []).map((/** @type {string} */ s) => new RegExp(s)),
		routes: cfg.routes ?? null, // 'sveltekit' | 'react-router' | null
		approvals: cfg.approvals ?? 'docs/feature-removals'
	};
}

/** @param {Config} cfg @param {string} f */
const inScope = (cfg, f) =>
	cfg.roots.some((r) => f === r || f.startsWith(r.replace(/\/?$/, '/'))) &&
	cfg.extensions.some((e) => f.endsWith(e)) &&
	!cfg.exclude.some((re) => re.test(f));

/** Lowercase, plain words, so a moved or re-indented control still matches. */
/** @param {string} t */
export function norm(t) {
	return t
		.toLowerCase()
		.replace(/&[a-z]+;|&#\d+;/g, ' ')
		.replace(/[^a-z0-9i¢%+\- ]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** @param {string} s */
function stripExpr(s) {
	// Svelte and JSX expressions, innermost first, then JS string glue (' + x + ').
	let prev;
	do {
		prev = s;
		s = s.replace(/\{[^{}]*\}/g, ' ');
	} while (s !== prev);
	return s.replace(/['"`]\s*\+[^+]*\+\s*['"`]/g, ' ').replace(/<[^>]*>/g, ' ');
}

/** @param {string} t */
const keep = (t) => t.length >= 3 && t.length <= 80 && /[a-z]{3}/.test(t);

/** Every control a person can see in one file's text. */
/** @param {string} text @param {string} file @returns {Set<string>} */
export function controlsIn(text, file) {
	const out = new Set();
	const s = text.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '');
	if (/\.(cs)$/.test(file)) {
		// WinForms and WPF: Text = "Open", Content="Open", new Button { Text = "..." }
		for (const m of s.matchAll(/\b(?:Text|Content|Header|ToolTipText|Title|Label|Caption|ButtonText)\s*=\s*\$?@?"([^"\\]{3,80})"/g)) {
			const t = norm(m[1]);
			if (keep(t)) out.add(`control:${t}`);
		}
		return out;
	}
	// Attributes may hold expressions nested a few deep ({() => move({ p: f({ d: 1 }) })}).
	let brace = String.raw`\{[^{}]*\}`;
	for (let i = 0; i < 4; i++) brace = String.raw`\{(?:[^{}]|${brace})*\}`;
	const ATTRS = String.raw`(?:[^>{]|${brace})*`;
	const TAG = new RegExp(String.raw`<(button|a|option|summary|label|legend)\b(${ATTRS})>([\s\S]{0,400}?)<\/\1>`, 'g');
	for (const m of s.matchAll(TAG)) {
		const t = norm(stripExpr(m[3]));
		if (keep(t)) out.add(`control:${t}`);
		const aria = /aria-label=["']([^"'{}]{3,80})["']/.exec(m[2]);
		if (aria && /^(button|a)$/.test(m[1])) {
			const a = norm(aria[1]);
			if (keep(a)) out.add(`control:${a}`);
		}
	}
	// Windows built in JS strings (the Armory window): data-action names each control.
	for (const m of s.matchAll(/data-action=["']([A-Za-z][\w-]{2,})["']/g)) out.add(`action:${m[1]}`);
	return out;
}

/** Pages a person can open. */
/** @param {Config} cfg @param {string[]} files @param {Reader} read @returns {Set<string>} */
export function routesOf(cfg, files, read) {
	const out = new Set();
	if (cfg.routes === 'sveltekit') {
		for (const f of files) {
			const m = /^src\/routes\/(.*?)\/?\+page\.svelte$/.exec(f);
			if (m && !/(^|\/)dev(\/|$)/.test(m[1])) out.add(`page:/${m[1].replace(/\([^)]*\)\/?/g, '').replace(/\/$/, '')}`);
		}
	} else if (cfg.routes === 'react-router') {
		for (const f of files) {
			if (!/\.(jsx|js|tsx)$/.test(f)) continue;
			const text = read(f);
			if (!text || !/<Route\b|createBrowserRouter|path:/.test(text)) continue;
			for (const m of text.matchAll(/\bpath\s*[=:]\s*\{?\s*["'](\/[^"'*]*)["']/g)) out.add(`page:${m[1].replace(/\/$/, '') || '/'}`);
		}
	}
	return out;
}

/** @param {string} root @param {Config} cfg @param {string[]} files @param {Reader} read */
export function inventory(root, cfg, files, read) {
	/** @type {Map<string, Set<string>>} item -> files */
	const items = new Map();
	/** @param {string} item @param {string} f */
	const add = (item, f) => {
		let set = items.get(item);
		if (!set) items.set(item, (set = new Set()));
		set.add(f);
	};
	for (const f of files) {
		if (!inScope(cfg, f)) continue;
		const text = read(f);
		if (text == null) continue;
		for (const c of controlsIn(text, f)) add(c, f);
	}
	for (const r of routesOf(cfg, files, read)) add(r, 'routes');
	return items;
}

/** docs/feature-removals/*.md: front matter with removed:, and his_words: or replaced_by:. */
/** @param {string} root @param {Config} cfg @returns {Approval[]} */
export function loadApprovals(root, cfg) {
	const dir = join(root, cfg.approvals);
	/** @type {Approval[]} */
	const out = [];
	if (!existsSync(dir)) return out;
	for (const name of readdirSync(dir)) {
		if (!name.endsWith('.md') || name.toLowerCase() === 'readme.md') continue;
		const text = readFileSync(join(dir, name), 'utf8');
		const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
		if (!fm) continue;
		/** @type {Approval} */
		const rec = { file: `${cfg.approvals}/${name}`, removed: [], replaced_by: [], his_words: '', why: '' };
		/** @type {'removed' | 'replaced_by' | null} */
		let list = null;
		for (const line of fm[1].split(/\r?\n/)) {
			const item = /^\s*-\s+(.*)$/.exec(line);
			if (item && list) {
				rec[list].push(item[1].replace(/^["']|["']$/g, ''));
				continue;
			}
			const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
			if (!kv) continue;
			if (kv[1] === 'removed' || kv[1] === 'replaced_by') {
				list = kv[1];
				if (kv[2].trim()) rec[list].push(kv[2].trim().replace(/^["']|["']$/g, ''));
			} else {
				list = null;
				rec[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
			}
		}
		out.push(rec);
	}
	return out;
}

/** @param {string} s */
const keyOf = (s) => (/^(control|page|action):/.test(s) ? s.replace(/^(control:)(.*)$/, (_, /** @type {string} */ p, /** @type {string} */ t) => p + norm(t)) : `control:${norm(s)}`);

/** @param {string} item */
function words(item) {
	return new Set(item.replace(/^\w+:/, '').split(' ').filter((w) => w.length > 2));
}
/** A reworded control in the same file ("Mark read" -> "Mark all read") counts as kept. */
/** @param {string} item @param {string} file @param {Map<string, Set<string>>} now @returns {string | null} */
function reworded(item, file, now) {
	if (!item.startsWith('control:')) return null;
	const a = words(item);
	if (!a.size) return null;
	/** @type {{ other: string, score: number } | null} */
	let best = null;
	for (const [other, files] of now) {
		if (!files.has(file) || !other.startsWith('control:')) continue;
		const b = words(other);
		let shared = 0;
		for (const w of a) if (b.has(w)) shared++;
		// Same words with more around them ("Mark read" -> "Mark all read"), or half the words kept.
		const score = shared === a.size ? 1 : shared / Math.max(a.size, b.size);
		if (score >= 0.5 && (!best || score > best.score)) best = { other, score };
	}
	return best?.other ?? null;
}

/**
 * @param {string} root
 * @param {{ base?: string }} [opts]
 * @returns {{ skipped?: string, base?: string, removed: { item: string, files: string[] }[], kept: { item: string, file: string, as: string }[], problems?: string[] }}
 */
export function check(root, { base: baseArg } = {}) {
	const cfg = loadConfig(root);
	let base = baseArg ?? process.env.FEATURE_GUARD_BASE ?? null;
	const head = tryGit(root, ['rev-parse', 'HEAD']);
	if (!base) {
		base = tryGit(root, ['merge-base', 'HEAD', 'origin/main']);
		if (base && base === head) base = tryGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD~1']);
	} else base = tryGit(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
	if (!base) return { skipped: 'no base commit (shallow clone or no origin/main); the landing gate runs this on a full clone', removed: [], kept: [] };

	// Files this change touched (committed since base, plus the working tree).
	const changed = new Set(
		(tryGit(root, ['diff', '--name-only', '--no-renames', base]) ?? '').split('\n').filter(Boolean)
	);
	const baseFiles = (tryGit(root, ['ls-tree', '-r', '--name-only', base]) ?? '').split('\n').filter(Boolean);
	const nowFiles = (git(root, ['ls-files', '--cached', '--others', '--exclude-standard']) ?? '').split('\n').filter((f) => f && existsSync(join(root, f)));

	/** @type {Reader} */
	const readNow = (f) => {
		try {
			return readFileSync(join(root, f), 'utf8');
		} catch {
			return null;
		}
	};
	/** @type {Reader} */
	const readBase = (f) => tryGit(root, ['show', `${base}:${f}`]);

	const now = inventory(root, cfg, nowFiles, readNow);
	const touched = baseFiles.filter((f) => changed.has(f) && inScope(cfg, f));
	const before = inventory(root, cfg, touched, readBase);
	// Pages: compare the whole route table, it is cheap.
	for (const r of routesOf(cfg, baseFiles, readBase)) if (!before.has(r)) before.set(r, new Set(['routes']));

	const approvals = loadApprovals(root, cfg);
	/** @type {Map<string, string>} */
	const approved = new Map();
	/** @type {string[]} */
	const problems = [];
	for (const a of approvals) {
		if (!a.his_words && !a.replaced_by.length) problems.push(`${a.file}: needs his_words (his own words, dated) or replaced_by (what does the job now)`);
		for (const r of a.replaced_by) if (!now.has(keyOf(r))) problems.push(`${a.file}: replaced_by "${r}" is not in the tree`);
		for (const r of a.removed) approved.set(keyOf(r), a.file);
	}

	/** @type {{ item: string, files: string[] }[]} */
	const removed = [];
	/** @type {{ item: string, file: string, as: string }[]} */
	const kept = [];
	/** @type {string | null} every in-scope file now, as plain words, for labels that moved into a string */
	let corpus = null;
	/** @param {string} item */
	const inSource = (item) => {
		if (!item.startsWith('control:')) return false;
		corpus ??= nowFiles.filter((f) => inScope(cfg, f)).map((f) => norm(readNow(f) ?? '')).join(' | ');
		return corpus.includes(item.slice(8));
	};
	for (const [item, files] of before) {
		if (now.has(item) || approved.has(item)) continue;
		if (inSource(item)) continue;
		const file = [...files][0];
		const like = file !== 'routes' && existsSync(join(root, file)) ? reworded(item, file, now) : null;
		if (like) {
			kept.push({ item, file, as: like });
			continue;
		}
		removed.push({ item, files: [...files] });
	}
	return { base, removed, kept, problems };
}

function main() {
	const args = process.argv.slice(2);
	const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
	if (args.includes('--list')) {
		const cfg = loadConfig(root);
		const files = git(root, ['ls-files']).split('\n').filter(Boolean);
		const inv = inventory(root, cfg, files, (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : null));
		for (const [k, v] of [...inv].sort()) console.log(`${k}\t${[...v].join(', ')}`);
		console.log(`${inv.size} features`);
		return;
	}
	const i = args.indexOf('--base');
	const r = check(root, { base: i >= 0 ? args[i + 1] : undefined });
	if (r.skipped) {
		console.log(`feature guard: skipped, ${r.skipped}`);
		return;
	}
	for (const k of r.kept) console.log(`feature guard: reworded, kept: "${k.item.slice(8)}" -> "${k.as.slice(8)}" (${k.file})`);
	for (const p of r.problems ?? []) console.log(`feature guard: ${p}`);
	if (r.removed.length) {
		console.log(`\nfeature guard: ${r.removed.length} user-facing feature(s) would disappear since ${(r.base ?? '').slice(0, 9)}:`);
		for (const x of r.removed) console.log(`  - ${x.item}   (${x.files.join(', ')})`);
		console.log(`\nNever remove a feature without Mr. Pina's say. Put it back, or add docs/feature-removals/<slug>.md with`);
		console.log('removed: (the lines above), and his_words: (his own words with the date) or replaced_by: (the control that does the job now).');
	}
	const failed = r.removed.length > 0 || (r.problems ?? []).length > 0;
	console.log(failed ? 'feature guard: FAILED' : `feature guard: ok, nothing removed since ${(r.base ?? '').slice(0, 9)}`);
	process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

