/*
 * Armory's 3D preview viewer (docs/agent/research/3d-previews-2026-12.md). Written here, not
 * vendored: about 400 lines with no library, no network and no build step, against WebGL 1 so
 * it runs on the integrated graphics of a lab PC. It draws on demand only (a drag, a wheel
 * turn, a key), never in a loop, so an idle preview costs nothing.
 *
 *   ArmoryViewer3D.supported()          true when this window can draw WebGL
 *   ArmoryViewer3D.decode(arrayBuffer)  a Promise of the shape in an .armesh blob, or a refusal
 *   ArmoryViewer3D.create(canvas, mesh) a viewer: drag turns, wheel zooms, double-click fits,
 *                                       arrow keys turn, + and - zoom, 0 or Home fits
 *
 * The .armesh layout is Armory.Core's PreviewMeshCodec (src/Armory.Core/PreviewMesh.cs); change
 * both together. The colors are the theme's own tokens (--viewer-* in app.css), read again when
 * the theme changes.
 */
(function () {
	'use strict';

	var HEADER = 64;
	var VERSION = 1;
	var FLAG_DEFLATED = 1, FLAG_TRUNCATED = 2, FLAG_INDICES32 = 4;
	// PreviewMeshLimits.Default.
	var LIMITS = { triangles: 150000, vertices: 450000, bytes: 8 * 1024 * 1024 };

	function refuse(why) {
		var error = new Error('not a 3D preview: ' + why);
		error.refused = true;
		return Promise.reject(error);
	}

	function fnv1a(bytes) {
		var hash = 0x811c9dc5;
		for (var i = 0; i < bytes.length; i++) {
			hash ^= bytes[i];
			hash = Math.imul(hash, 0x01000193) >>> 0;
		}
		return hash >>> 0;
	}

	function align4(n) {
		return (n + 3) & ~3;
	}

	function inflate(bytes, expected) {
		if (typeof DecompressionStream === 'undefined') return refuse('this window cannot unpack it');
		var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		return new Response(stream).arrayBuffer().then(
			function (buffer) {
				if (buffer.byteLength !== expected) return refuse('a body that does not unpack to its size');
				return new Uint8Array(buffer);
			},
			function () {
				return refuse('a body that does not unpack');
			}
		);
	}

	/** The shape in an .armesh blob, checked as strictly as the C# decoder checks it. */
	function decode(buffer) {
		if (!(buffer instanceof ArrayBuffer)) return refuse('no bytes');
		var all = new Uint8Array(buffer);
		if (all.length < HEADER || String.fromCharCode.apply(null, all.subarray(0, 6)) !== 'ARMESH') return refuse('not a 3D preview');
		if (all.length > LIMITS.bytes) return refuse('too big');
		var view = new DataView(buffer);
		if (view.getUint16(6, true) !== VERSION) return refuse('an unknown version');
		var flags = view.getUint32(8, true);
		if (flags & ~(FLAG_DEFLATED | FLAG_TRUNCATED | FLAG_INDICES32)) return refuse('unknown flags');
		var vertices = view.getUint32(12, true);
		var triangles = view.getUint32(16, true);
		if (!vertices || !triangles || vertices > LIMITS.vertices || triangles > LIMITS.triangles) return refuse('a count out of range');
		var wide = !!(flags & FLAG_INDICES32);
		if (!wide && vertices > 65536) return refuse('16-bit indices for too many vertices');
		var min = [view.getFloat32(20, true), view.getFloat32(24, true), view.getFloat32(28, true)];
		var max = [view.getFloat32(32, true), view.getFloat32(36, true), view.getFloat32(40, true)];
		for (var a = 0; a < 3; a++) if (!isFinite(min[a]) || !isFinite(max[a]) || min[a] > max[a]) return refuse('a bad bounding box');
		if (view.getUint32(44, true) !== all.length - HEADER) return refuse('a body of the wrong length');
		for (var r = 52; r < HEADER; r++) if (all[r] !== 0) return refuse('a damaged header');
		var bodyLength = align4(vertices * 9) + triangles * 3 * (wide ? 4 : 2);
		var stored = all.subarray(HEADER);
		var body = flags & FLAG_DEFLATED ? inflate(stored, bodyLength) : stored.length === bodyLength ? Promise.resolve(stored.slice()) : refuse('a body of the wrong size');
		var check = view.getUint32(48, true);
		return body.then(function (bytes) {
			if (fnv1a(bytes) !== check) return refuse('a damaged body');
			var b = bytes.buffer;
			var positions = new Uint16Array(b.slice(0, vertices * 6));
			var normals = new Int8Array(b.slice(vertices * 6, vertices * 9));
			var at = align4(vertices * 9);
			var indices = wide ? new Uint32Array(b.slice(at, at + triangles * 12)) : new Uint16Array(b.slice(at, at + triangles * 6));
			for (var i = 0; i < indices.length; i++) if (indices[i] >= vertices) return refuse('an index past the last vertex');
			return { positions: positions, normals: normals, indices: indices, min: min, max: max, vertexCount: vertices, triangleCount: triangles, truncated: !!(flags & FLAG_TRUNCATED) };
		});
	}

	var supportedAnswer = null;
	function supported() {
		if (supportedAnswer !== null) return supportedAnswer;
		try {
			var c = document.createElement('canvas');
			var gl = c.getContext('webgl');
			supportedAnswer = !!gl;
			var lose = gl && gl.getExtension('WEBGL_lose_context');
			if (lose) lose.loseContext();
		} catch (e) {
			supportedAnswer = false;
		}
		return supportedAnswer;
	}

	/* ---- Drawing ---- */

	var VERTEX = [
		'attribute vec3 aPosition;',
		'attribute vec3 aNormal;',
		'uniform vec3 uMin;',
		'uniform vec3 uExtent;',
		'uniform mat4 uView;',
		'uniform mat4 uProjection;',
		'varying vec3 vNormal;',
		'varying vec3 vEye;',
		'void main() {',
		'  vec4 world = vec4(uMin + aPosition * uExtent, 1.0);',
		'  vec4 eye = uView * world;',
		'  vEye = eye.xyz;',
		'  vNormal = mat3(uView) * aNormal;',
		'  gl_Position = uProjection * eye;',
		'}'
	].join('\n');

	// A studio look: a sky-and-ground fill from the theme, a key light over the viewer's left
	// shoulder, a soft fill from the right, a rim on the silhouette, and a gentle highlight.
	var FRAGMENT = [
		'precision mediump float;',
		'uniform vec3 uModel;',
		'uniform vec3 uSky;',
		'uniform vec3 uGround;',
		'uniform vec3 uRim;',
		'uniform mat3 uUp;',
		'varying vec3 vNormal;',
		'varying vec3 vEye;',
		'void main() {',
		'  vec3 n = normalize(vNormal);',
		'  vec3 v = normalize(-vEye);',
		'  if (dot(n, v) < 0.0) n = -n;',
		'  float up = dot(n, normalize(uUp * vec3(0.0, 1.0, 0.0))) * 0.5 + 0.5;',
		'  vec3 ambient = mix(uGround, uSky, up) * 0.55;',
		'  vec3 key = normalize(vec3(-0.45, 0.65, 0.6));',
		'  vec3 fill = normalize(vec3(0.7, 0.1, 0.5));',
		'  float diffuse = max(dot(n, key), 0.0) * 0.85 + max(dot(n, fill), 0.0) * 0.25;',
		'  float spec = pow(max(dot(n, normalize(key + v)), 0.0), 48.0) * 0.35;',
		'  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.45;',
		'  vec3 color = uModel * (ambient + diffuse) + vec3(spec) + uRim * rim;',
		'  gl_FragColor = vec4(pow(color, vec3(1.0 / 1.1)), 1.0);',
		'}'
	].join('\n');

	function shader(gl, type, source) {
		var s = gl.createShader(type);
		gl.shaderSource(s, source);
		gl.compileShader(s);
		if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
		return s;
	}

	function perspective(fovy, aspect, near, far) {
		var f = 1 / Math.tan(fovy / 2);
		var nf = 1 / (near - far);
		return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
	}

	// A camera on a sphere around the target (yaw about Y, pitch above the horizon), as a
	// column-major view matrix.
	function lookAt(eye, target) {
		var z = norm(sub(eye, target));
		var x = norm(cross([0, 1, 0], z));
		var y = cross(z, x);
		return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
	}

	function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
	function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
	function scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
	function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
	function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
	function norm(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

	// A theme token (#rgb, #rrggbb or rgb()) as three numbers 0 to 1.
	function color(style, name, fallback) {
		var text = (style.getPropertyValue(name) || '').trim();
		var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
		if (m) {
			var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
			return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
		}
		m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(text);
		if (m) return [m[1] / 255, m[2] / 255, m[3] / 255];
		return fallback;
	}

	var FOV = (35 * Math.PI) / 180;
	var TURN = Math.PI / 12;

	function create(canvas, mesh, options) {
		options = options || {};
		var gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: !!options.keepPicture });
		if (!gl) throw new Error('no WebGL');
		var wide = mesh.indices instanceof Uint32Array;
		if (wide && !gl.getExtension('OES_element_index_uint')) throw new Error('no 32-bit indices');

		var program = gl.createProgram();
		gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX));
		gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT));
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('program: ' + gl.getProgramInfoLog(program));
		var at = {};
		['uMin', 'uExtent', 'uView', 'uProjection', 'uModel', 'uSky', 'uGround', 'uRim', 'uUp'].forEach(function (n) { at[n] = gl.getUniformLocation(program, n); });
		var aPosition = gl.getAttribLocation(program, 'aPosition');
		var aNormal = gl.getAttribLocation(program, 'aNormal');

		var positionBuffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
		var normalBuffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
		var indexBuffer = gl.createBuffer();
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

		var extent = sub(mesh.max, mesh.min);
		var center = add(mesh.min, scale(extent, 0.5));
		var radius = Math.max(Math.sqrt(dot(extent, extent)) / 2, 1e-6);
		var fitDistance = radius / Math.sin(FOV / 2) * 1.08;
		// Three-quarter view from the front right, a little above, the way a part is shown in SolidWorks' isometric.
		var home = { yaw: Math.PI / 4, pitch: Math.PI / 7, distance: fitDistance, target: center.slice() };
		var cam = { yaw: home.yaw, pitch: home.pitch, distance: home.distance, target: home.target.slice() };
		var colors = null;
		var frames = 0;
		var pending = false;

		function readColors() {
			var style = getComputedStyle(canvas);
			colors = {
				model: color(style, '--viewer-model', [0.62, 0.66, 0.68]),
				sky: color(style, '--viewer-sky', [0.9, 0.93, 0.95]),
				ground: color(style, '--viewer-ground', [0.3, 0.32, 0.33]),
				rim: color(style, '--viewer-rim', [0.5, 0.75, 0.7])
			};
		}

		function eye() {
			var cp = Math.cos(cam.pitch);
			return add(cam.target, [cam.distance * cp * Math.sin(cam.yaw), cam.distance * Math.sin(cam.pitch), cam.distance * cp * Math.cos(cam.yaw)]);
		}

		function draw() {
			pending = false;
			if (gl.isContextLost()) return;
			var ratio = Math.min(window.devicePixelRatio || 1, 2);
			var w = Math.max(1, Math.round(canvas.clientWidth * ratio));
			var h = Math.max(1, Math.round(canvas.clientHeight * ratio));
			if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
			if (!colors) readColors();
			gl.viewport(0, 0, w, h);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.enable(gl.DEPTH_TEST);
			gl.useProgram(program);
			var view = lookAt(eye(), cam.target);
			var near = Math.max(cam.distance - radius * 1.5, cam.distance / 1000);
			gl.uniformMatrix4fv(at.uProjection, false, perspective(FOV, w / h, near, cam.distance + radius * 1.5));
			gl.uniformMatrix4fv(at.uView, false, view);
			gl.uniformMatrix3fv(at.uUp, false, [view[0], view[1], view[2], view[4], view[5], view[6], view[8], view[9], view[10]]);
			gl.uniform3fv(at.uMin, mesh.min);
			gl.uniform3fv(at.uExtent, extent);
			gl.uniform3fv(at.uModel, colors.model);
			gl.uniform3fv(at.uSky, colors.sky);
			gl.uniform3fv(at.uGround, colors.ground);
			gl.uniform3fv(at.uRim, colors.rim);
			gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
			gl.enableVertexAttribArray(aPosition);
			gl.vertexAttribPointer(aPosition, 3, gl.UNSIGNED_SHORT, true, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
			gl.enableVertexAttribArray(aNormal);
			gl.vertexAttribPointer(aNormal, 3, gl.BYTE, true, 0, 0);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
			gl.drawElements(gl.TRIANGLES, mesh.indices.length, wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
			frames++;
			canvas.setAttribute('data-frames', String(frames));
			canvas.setAttribute('data-ready', 'true');
		}

		function redraw() {
			if (pending) return;
			pending = true;
			requestAnimationFrame(draw);
		}

		function turn(dYaw, dPitch) {
			cam.yaw += dYaw;
			cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch + dPitch));
			redraw();
		}

		function zoom(factor) {
			cam.distance = Math.max(radius * 0.2, Math.min(fitDistance * 6, cam.distance * factor));
			redraw();
		}

		function pan(dx, dy) {
			var e = eye();
			var forward = norm(sub(cam.target, e));
			var right = norm(cross(forward, [0, 1, 0]));
			var up = cross(right, forward);
			var perPixel = (2 * cam.distance * Math.tan(FOV / 2)) / Math.max(canvas.clientHeight, 1);
			cam.target = add(cam.target, add(scale(right, -dx * perPixel), scale(up, dy * perPixel)));
			redraw();
		}

		function fit() {
			cam.yaw = home.yaw;
			cam.pitch = home.pitch;
			cam.distance = home.distance;
			cam.target = home.target.slice();
			redraw();
		}

		// Drag turns (Shift or the right button moves it); the wheel zooms; double-click fits.
		var drag = null;
		function onDown(e) {
			if (e.button !== 0 && e.button !== 2) return;
			drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, id: e.pointerId };
			try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* a synthetic pointer */ }
			canvas.focus({ preventScroll: true });
			e.preventDefault();
		}
		function onMove(e) {
			if (!drag || e.pointerId !== drag.id) return;
			var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
			drag.x = e.clientX;
			drag.y = e.clientY;
			if (drag.pan) pan(dx, dy);
			else turn((-dx * Math.PI) / Math.max(canvas.clientWidth, 200), (dy * Math.PI) / Math.max(canvas.clientHeight, 200));
		}
		function onUp(e) {
			if (drag && e.pointerId === drag.id) drag = null;
		}
		function onWheel(e) {
			e.preventDefault();
			zoom(Math.pow(1.0015, e.deltaY * (e.deltaMode === 1 ? 33 : 1)));
		}
		function onKey(e) {
			var k = e.key;
			if (k === 'ArrowLeft') turn(TURN, 0);
			else if (k === 'ArrowRight') turn(-TURN, 0);
			else if (k === 'ArrowUp') turn(0, TURN);
			else if (k === 'ArrowDown') turn(0, -TURN);
			else if (k === '+' || k === '=') zoom(1 / 1.2);
			else if (k === '-' || k === '_') zoom(1.2);
			else if (k === '0' || k === 'Home') fit();
			else return;
			e.preventDefault();
			e.stopPropagation();
		}
		function onMenu(e) { e.preventDefault(); }
		function onLost(e) { e.preventDefault(); }
		function onRestored() { colors = null; redraw(); }

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);
		canvas.addEventListener('wheel', onWheel, { passive: false });
		canvas.addEventListener('dblclick', fit);
		canvas.addEventListener('keydown', onKey);
		canvas.addEventListener('contextmenu', onMenu);
		canvas.addEventListener('webglcontextlost', onLost);
		canvas.addEventListener('webglcontextrestored', onRestored);
		var resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(redraw) : null;
		if (resize) resize.observe(canvas);
		// A new theme: its colors, at once.
		var themes = new MutationObserver(function () { colors = null; redraw(); });
		themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		redraw();

		return {
			fit: fit,
			turn: turn,
			zoom: zoom,
			redraw: redraw,
			drawNow: draw,
			camera: function () { return { yaw: cam.yaw, pitch: cam.pitch, distance: cam.distance }; },
			dispose: function () {
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				canvas.removeEventListener('wheel', onWheel);
				canvas.removeEventListener('dblclick', fit);
				canvas.removeEventListener('keydown', onKey);
				canvas.removeEventListener('contextmenu', onMenu);
				canvas.removeEventListener('webglcontextlost', onLost);
				canvas.removeEventListener('webglcontextrestored', onRestored);
				if (resize) resize.disconnect();
				themes.disconnect();
				gl.deleteBuffer(positionBuffer);
				gl.deleteBuffer(normalBuffer);
				gl.deleteBuffer(indexBuffer);
				gl.deleteProgram(program);
				var lose = gl.getExtension('WEBGL_lose_context');
				if (lose) lose.loseContext();
			}
		};
	}

	window.ArmoryViewer3D = { decode: decode, supported: supported, create: create };
})();
