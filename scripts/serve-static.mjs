import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const MIME = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.wasm': 'application/wasm',
	'.xml': 'application/xml; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2'
};

const COMPRESSIBLE = new Set([
	'.html',
	'.js',
	'.mjs',
	'.css',
	'.json',
	'.svg',
	'.xml',
	'.txt',
	'.wasm'
]);

const gzipCache = new Map();

function getGzipBuffer(filePath, stat) {
	const cached = gzipCache.get(filePath);
	if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
		return cached.buf;
	}
	const raw = fs.readFileSync(filePath);
	const buf = zlib.gzipSync(raw, { level: 6 });
	gzipCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, buf });
	return buf;
}

export function startStaticServer({ rootDir, host = '127.0.0.1', port = 0 }) {
	const resolvedRoot = path.resolve(rootDir);

	const server = http.createServer((req, res) => {
		const rawUrl = req.url || '/';
		const qIndex = rawUrl.indexOf('?');
		const rawPath = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
		const rawQuery = qIndex >= 0 ? rawUrl.slice(qIndex) : '';

		const collapsedPath = rawPath.replace(/\/{2,}/g, '/');
		if (collapsedPath !== rawPath) {
			res.writeHead(301, {
				Location: collapsedPath + rawQuery,
				'Cross-Origin-Opener-Policy': 'same-origin',
				'Cross-Origin-Embedder-Policy': 'require-corp'
			});
			res.end();
			return;
		}

		let urlPath = decodeURIComponent(collapsedPath);
		if (urlPath === '/_headers') {
			res.writeHead(404);
			res.end('Not found');
			return;
		}
		if (urlPath.length > 1 && urlPath.endsWith('/')) {
			urlPath = urlPath.slice(0, -1);
		}

		let filePath = path.join(resolvedRoot, urlPath === '/' ? 'index.html' : urlPath);
		if (!filePath.startsWith(resolvedRoot)) {
			res.writeHead(403);
			res.end('Forbidden');
			return;
		}

		if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
			const htmlCandidate = filePath + '.html';
			const indexCandidate = path.join(filePath, 'index.html');
			if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
				filePath = htmlCandidate;
			} else if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
				filePath = indexCandidate;
			} else {
				const fallback404 = path.join(resolvedRoot, '404.html');
				if (fs.existsSync(fallback404)) {
					filePath = fallback404;
				} else {
					res.writeHead(404);
					res.end('Not found');
					return;
				}
			}
		}

		const ext = path.extname(filePath).toLowerCase();
		const isImmutable = urlPath.startsWith('/_app/immutable/') || urlPath.startsWith('/ffmpeg/');
		const isHtml = ext === '.html';
		const stat = fs.statSync(filePath);
		const acceptEncoding = req.headers['accept-encoding'] || '';
		const useGzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(acceptEncoding);

		const headers = {
			'Content-Type': MIME[ext] || 'application/octet-stream',
			'Cross-Origin-Opener-Policy': 'same-origin',
			'Cross-Origin-Embedder-Policy': 'require-corp',
			'Cache-Control': isImmutable
				? 'public, max-age=31536000, immutable'
				: isHtml
					? 'no-cache'
					: 'public, max-age=3600'
		};

		const status = filePath.endsWith('404.html') && urlPath !== '/404' ? 404 : 200;

		if (useGzip) {
			const gz = getGzipBuffer(filePath, stat);
			headers['Content-Encoding'] = 'gzip';
			headers['Content-Length'] = gz.length;
			headers['Vary'] = 'Accept-Encoding';
			res.writeHead(status, headers);
			if (req.method === 'HEAD') {
				res.end();
				return;
			}
			res.end(gz);
			return;
		}

		headers['Content-Length'] = stat.size;
		res.writeHead(status, headers);
		if (req.method === 'HEAD') {
			res.end();
			return;
		}
		fs.createReadStream(filePath).pipe(res);
	});

	return new Promise((resolve, reject) => {
		server.on('error', reject);
		server.listen(port, host, () => {
			const address = server.address();
			const actualPort = typeof address === 'object' && address ? address.port : port;
			resolve({
				server,
				port: actualPort,
				url: `http://${host}:${actualPort}`,
				close: () => new Promise((done, fail) => server.close((err) => (err ? fail(err) : done())))
			});
		});
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const dir = process.argv[2] || 'build';
	const port = Number(process.argv[3] || 4173);
	const instance = await startStaticServer({ rootDir: dir, port });
	console.log(`Serving ${path.resolve(dir)} at ${instance.url}`);
}
