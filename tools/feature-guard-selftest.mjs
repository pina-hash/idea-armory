// Both directions for tools/feature-guard.mjs, with node's own test runner:
//   node --test tools/feature-guard-selftest.mjs
// A throwaway repository proves the guard flags a removed control, passes a reworded one and
// an approved removal, and refuses an approval with neither his words nor a real replacement.
// Then the real tree: this change takes nothing off a screen without his say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './feature-guard.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
const MENU = '<button data-action="savePreset">Saved presets</button>\n<a href="/x">Mark read</a>\n';

function repo() {
	const dir = mkdtempSync(join(tmpdir(), 'fg-'));
	git(dir, 'init', '-q');
	git(dir, 'config', 'user.email', 't@example.com');
	git(dir, 'config', 'user.name', 't');
	writeFileSync(join(dir, 'feature-guard.json'), JSON.stringify({ roots: ['ui'], extensions: ['.html'] }));
	mkdirSync(join(dir, 'ui'));
	writeFileSync(join(dir, 'ui/menu.html'), MENU);
	git(dir, 'add', '-A');
	git(dir, 'commit', '-qm', 'base');
	return dir;
}

test('flags a removed control', () => {
	const dir = repo();
	try {
		writeFileSync(join(dir, 'ui/menu.html'), '<a href="/x">Mark read</a>\n');
		assert.deepEqual(check(dir, { base: 'HEAD' }).removed.map((x) => x.item).sort(), ['action:savePreset', 'control:saved presets']);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('passes a rewording and an approved removal', () => {
	const dir = repo();
	try {
		writeFileSync(join(dir, 'ui/menu.html'), '<a href="/x">Mark all read</a>\n');
		mkdirSync(join(dir, 'docs/feature-removals'), { recursive: true });
		writeFileSync(join(dir, 'docs/feature-removals/presets.md'), '---\nremoved:\n  - "saved presets"\n  - "action:savePreset"\nhis_words: "2026-12-07, test: drop it"\n---\n');
		const r = check(dir, { base: 'HEAD' });
		assert.deepEqual(r.removed, []);
		assert.deepEqual(r.problems, []);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('refuses an approval with neither his words nor a real replacement', () => {
	const dir = repo();
	try {
		mkdirSync(join(dir, 'docs/feature-removals'), { recursive: true });
		writeFileSync(join(dir, 'docs/feature-removals/bad.md'), '---\nremoved:\n  - "saved presets"\nreplaced_by:\n  - "nothing like it"\n---\n');
		assert.equal(check(dir, { base: 'HEAD' }).problems.length, 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('this change takes no feature away without his say', () => {
	const r = check(ROOT);
	if (r.skipped) return;
	assert.deepEqual(r.problems, []);
	assert.deepEqual(r.removed.map((x) => `${x.item} (${x.files.join(', ')})`), [], 'Put these back, or record each in docs/feature-removals/');
});
