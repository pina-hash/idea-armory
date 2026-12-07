// Run after the .NET tests: node tests/Armory.Agent.Tests/Previews/check-3d-viewer.mjs
// The real page, CSP and viewer (wwwroot/viewer3d.js) drawing the bracket that
// Armory.Core.Tests makes in code (Golden/bracket.armesh, never customer CAD), served by a
// local stand-in for WebView2's pictures host. Pictures go to docs/agent/screens/3d-preview-2026-12/.
// This cannot establish that WebView2 on a lab PC raises WebResourceRequested for a fetch, or
// how fast a lab PC's graphics draw a large assembly; SwiftShader here is a software renderer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, demoStates, WWWROOT, ROOT } from '../../../tools/agent-ui/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const mesh = fs.readFileSync(path.join(here, 'Golden', 'bracket.armesh'));
const flat = fs.readFileSync(path.join(here, 'Golden', 'bracket-binary.stl.png'));
const out = path.join(ROOT, 'docs', 'agent', 'screens', '3d-preview-2026-12');
fs.mkdirSync(out, { recursive: true });
const CORS = { 'Access-Control-Allow-Origin': 'https://armory.local' };

// How much of an element's picture is not its background: the model drawn, or not.
async function inked(page, locator) {
	const png = (await locator.screenshot()).toString('base64');
	return page.evaluate(async data => {
		const img = new Image();
		img.src = 'data:image/png;base64,' + data;
		await img.decode();
		const c = document.createElement('canvas');
		c.width = img.width; c.height = img.height;
		const g = c.getContext('2d');
		g.drawImage(img, 0, 0);
		const d = g.getImageData(0, 0, c.width, c.height).data;
		const bg = [d[0], d[1], d[2]];
		let differ = 0;
		for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 24) differ++;
		return { share: differ / (d.length / 4), signature: Array.from(d.filter((_, i) => i % 4096 === 0)).join(',') };
	}, png);
}

const browser = await loadPlaywright().chromium.launch();
let shots = 0;
try {
	for (const theme of ['idea', 'spaceWhite']) for (const size of [{ width: 1280, height: 800 }, { width: 420, height: 720 }]) {
		const demo = demoStates();
		const view = JSON.parse(JSON.stringify(demo.states.synced.view));
		const base = view.projects[0].folders[0].files[0];
		const rows = [
			{ ...base, fileId: 'bracket', path: 'Robot 2027/Bracket.SLDPRT', name: 'Bracket.SLDPRT', status: 'synced' },
			{ ...base, fileId: 'plate', path: 'Robot 2027/Plate.SLDPRT', name: 'Plate.SLDPRT', status: 'synced' }
		];
		const project = { ...view.projects[0], name: 'Robot 2027', folders: [{ path: '', name: 'Robot 2027', fileCount: rows.length, files: rows }] };
		Object.assign(view, { myFiles: [], projects: [project], notices: [], prompt: null, effectiveTheme: theme });
		const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce', colorScheme: theme === 'idea' ? 'dark' : 'light' });
		const errors = [];
		const meshAsks = [];
		await context.route('**/*', route => {
			const url = new URL(route.request().url());
			if (url.origin === 'https://armory-pictures.local' && url.pathname.startsWith('/thumb/'))
				return route.fulfill({ status: 200, contentType: 'image/png', body: flat });
			if (url.origin === 'https://armory-pictures.local' && url.pathname.startsWith('/mesh/')) {
				const name = decodeURIComponent(url.pathname.slice('/mesh/'.length));
				meshAsks.push(name);
				return name === 'Robot 2027/Bracket.SLDPRT'
					? route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: CORS, body: mesh })
					: route.fulfill({ status: 404, headers: CORS, body: '' });
			}
			if (url.origin === 'https://armory.local') {
				const file = path.resolve(WWWROOT, '.' + url.pathname);
				assert(file.startsWith(WWWROOT + path.sep));
				const contentType = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
				return route.fulfill({ status: 200, contentType, body: fs.readFileSync(file) });
			}
			errors.push('Request left the two app hosts: ' + route.request().url());
			return route.abort();
		});
		await context.addInitScript(email => {
			localStorage.setItem('armory.tutorial.v1:' + encodeURIComponent(email.toLowerCase()), 'finished');
			const events = new EventTarget();
			window.__sent = [];
			window.chrome = { webview: {
				addEventListener: (name, fn) => events.addEventListener(name, fn),
				removeEventListener: (name, fn) => events.removeEventListener(name, fn),
				postMessage: message => window.__sent.push(message)
			} };
			window.__host = message => events.dispatchEvent(new MessageEvent('message', { data: message }));
		}, view.account.email);
		const page = await context.newPage();
		page.on('pageerror', e => errors.push(e.message));
		// The one 404 expected is the part with no 3D preview; anything else is an error.
		page.on('console', m => { if (m.type() === 'error' && !(m.location().url || '').includes('/mesh/Robot%202027/Plate.SLDPRT')) errors.push(m.text() + ' ' + (m.location().url || '')); });
		await page.goto('https://armory.local/index.html');
		await page.waitForFunction(() => window.__sent.some(m => m.type === 'ready'));
		await page.evaluate(view => window.__host({ type: 'view', view }), view);
		await page.waitForSelector('body[data-screen="home"]');

		// The decoder refuses what the C# decoder refuses (a flipped body byte, a cut blob).
		const decoded = await page.evaluate(async bytes => {
			const good = new Uint8Array(bytes).buffer;
			const shape = await window.ArmoryViewer3D.decode(good.slice(0));
			const flipped = new Uint8Array(good.slice(0)); flipped[64 + Math.floor((flipped.length - 64) / 2)] ^= 0x40;
			const refusals = [];
			for (const bad of [flipped.buffer, good.slice(0, good.byteLength - 5), good.slice(0, 20), new ArrayBuffer(0)])
				refusals.push(await window.ArmoryViewer3D.decode(bad).then(() => 'accepted', e => (e.refused ? 'refused' : 'threw ' + e.message)));
			return { triangles: shape.triangleCount, vertices: shape.vertexCount, refusals };
		}, [...mesh]);
		assert.equal(decoded.triangles, mesh.readUInt32LE(16));
		assert.equal(decoded.vertices, mesh.readUInt32LE(12));
		assert.deepEqual(decoded.refusals, ['refused', 'refused', 'refused', 'refused']);

		async function openDetail(row) {
			await page.locator('[data-vkey="' + row.fileId + '"] [data-action="openFile"]').first().click();
			const detail = { fileId: row.fileId, name: row.name, path: row.path, project: project.name, folder: '', status: row.status,
				checkout: row.checkout, releaseNotChecked: false, canTakeBack: false, history: [], savedRelease: null, newerThanPin: false };
			await page.evaluate(detail => window.__host({ type: 'fileDetail', detail }), detail);
			await page.locator('.detail-thumb[data-thumb="on"]').waitFor();
		}

		// A part with no 3D preview: no mark, and its bigger picture has no 3D key.
		await openDetail(rows[1]);
		await page.waitForTimeout(300);
		assert.equal(await page.locator('.detail-thumb[data-has3d]').count(), 0);
		await page.locator('.detail-thumb').click();
		await page.locator('dialog.ask[open] .picture-large-img').waitFor();
		await page.waitForTimeout(300);
		assert.equal(await page.locator('.picture-modes:not([hidden])').count(), 0);
		assert.equal(await page.locator('.picture-3d:not([hidden])').count(), 0);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Alt+ArrowLeft');
		await page.waitForSelector('body[data-screen="home"]');

		// The bracket: the 3D mark, then the key, then the view.
		await openDetail(rows[0]);
		await page.locator('.detail-thumb[data-has3d="true"] .detail-3d').waitFor();
		assert.match(await page.locator('.detail-thumb').getAttribute('aria-label'), /turn it in 3D/);
		await page.locator('.detail-thumb').screenshot({ path: path.join(out, `mark-${theme}-${size.width}x${size.height}.png`) });
		shots++;
		await page.locator('.detail-thumb').click();
		await page.locator('.picture-modes:not([hidden])').waitFor();
		assert.equal(await page.locator('[data-action="pictureMode"][data-value="flat"]').getAttribute('aria-pressed'), 'true');
		await page.locator('[data-action="pictureMode"][data-value="3d"]').click();
		const canvas = page.locator('canvas.picture-3d');
		await page.locator('canvas.picture-3d[data-ready="true"]').waitFor();
		assert.equal(await page.locator('.picture-large-img').isHidden(), true);
		assert.equal(await page.locator('[data-action="pictureMode"][data-value="3d"]').getAttribute('aria-pressed'), 'true');
		assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('picture-3d')), true);
		await page.waitForTimeout(100);
		const home = await inked(page, canvas);
		assert(home.share > 0.04, 'The bracket covers ' + (home.share * 100).toFixed(1) + '% of the view');
		await page.locator('dialog.ask[open]').screenshot({ path: path.join(out, `view-${theme}-${size.width}x${size.height}.png`) });
		shots++;

		// Drag turns it.
		const box = await canvas.boundingBox();
		const frames = async () => Number(await canvas.getAttribute('data-frames'));
		let before = await frames();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 6 });
		await page.mouse.up();
		await page.waitForFunction(n => Number(document.querySelector('canvas.picture-3d').getAttribute('data-frames')) > n, before);
		await page.waitForTimeout(100);
		const turned = await inked(page, canvas);
		assert.notEqual(turned.signature, home.signature, 'A drag changed nothing');
		if (size.width === 1280) {
			await page.locator('dialog.ask[open]').screenshot({ path: path.join(out, `turned-${theme}-${size.width}x${size.height}.png`) });
			shots++;
		}
		// The wheel zooms in.
		before = await frames();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.wheel(0, -400);
		await page.waitForFunction(n => Number(document.querySelector('canvas.picture-3d').getAttribute('data-frames')) > n, before);
		await page.waitForTimeout(100);
		const zoomed = await inked(page, canvas);
		assert(zoomed.share > turned.share, 'The wheel did not zoom in');
		// Double-click fits it back where it started.
		await canvas.dblclick({ position: { x: 4, y: 4 } });
		await page.waitForTimeout(150);
		const fitted = await inked(page, canvas);
		assert(Math.abs(fitted.share - home.share) < 0.01, 'Double-click did not fit it back');
		// The keyboard does all of it too, and Escape still closes the picture.
		before = await frames();
		await canvas.focus();
		await page.keyboard.press('ArrowLeft');
		await page.keyboard.press('Minus');
		await page.waitForFunction(n => Number(document.querySelector('canvas.picture-3d').getAttribute('data-frames')) > n, before);
		await page.keyboard.press('0');
		await page.waitForTimeout(150);
		const keyed = await inked(page, canvas);
		assert(Math.abs(keyed.share - home.share) < 0.01, '0 did not fit it back');
		await page.keyboard.press('Escape');
		await page.waitForFunction(() => !document.querySelector('dialog.ask[open]'));

		// The choice is remembered: the next bigger picture opens turning.
		await page.locator('.detail-thumb').click();
		await page.locator('canvas.picture-3d[data-ready="true"]').waitFor();
		await page.keyboard.press('Escape');

		assert(meshAsks.includes('Robot 2027/Bracket.SLDPRT') && meshAsks.includes('Robot 2027/Plate.SLDPRT'));
		// Each address asked for once, however often the page is drawn.
		assert.equal(meshAsks.filter(n => n === 'Robot 2027/Bracket.SLDPRT').length, 1);
		assert.deepEqual(errors, []);
		console.log(`3D VIEWER PASS ${theme} ${size.width}x${size.height}: drawn ${(home.share * 100).toFixed(1)}% of the view; drag, wheel, double-click and keys; no key without a preview`);
		await context.close();
	}
} finally {
	await browser.close();
}
console.log(`3D VIEWER: ${shots} pictures in ${path.relative(ROOT, out)}`);
