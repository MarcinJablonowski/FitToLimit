import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve(process.cwd(), 'build');
const EXPECTED_HTML_FILES = [
	'index.html',
	'video-compressor.html',
	'discord-video-compressor.html',
	'image-compressor.html',
	'licenses.html'
];
const MAX_INITIAL_JS_GZIP_BYTES = 150_000;
const MAX_TOTAL_CSS_GZIP_BYTES = 20_000;

async function main() {
	const errors = [];

	for (const htmlFile of EXPECTED_HTML_FILES) {
		const fullPath = path.join(BUILD_DIR, htmlFile);
		let html;
		try {
			html = await fs.readFile(fullPath, 'utf8');
		} catch {
			errors.push(`Missing prerendered file: build/${htmlFile}`);
			continue;
		}

		if (html.includes('./_app/')) {
			errors.push(`build/${htmlFile} contains relative "./_app/" asset path`);
		}
		if (!html.includes('/_app/immutable/')) {
			errors.push(`build/${htmlFile} does not reference "/_app/immutable/" assets`);
		}
	}

	const indexHtml = await fs.readFile(path.join(BUILD_DIR, 'index.html'), 'utf8');
	const assetPaths = new Set();

	const attrRegex = /(?:href|src)="(\/_app\/immutable\/[^"]+\.(?:js|css))"/g;
	let match;
	while ((match = attrRegex.exec(indexHtml)) !== null) {
		assetPaths.add(match[1]);
	}
	const importRegex = /import\("(\/_app\/immutable\/[^"]+\.js)"\)/g;
	while ((match = importRegex.exec(indexHtml)) !== null) {
		assetPaths.add(match[1]);
	}

	let initialJsGzip = 0;
	let initialCssGzip = 0;
	const jsDetails = [];

	for (const assetPath of assetPaths) {
		const diskPath = path.join(BUILD_DIR, assetPath.slice(1));
		const raw = await fs.readFile(diskPath);
		const gz = zlib.gzipSync(raw, { level: 6 }).length;
		if (assetPath.endsWith('.js')) {
			initialJsGzip += gz;
			jsDetails.push({ assetPath, gz });
		} else if (assetPath.endsWith('.css')) {
			initialCssGzip += gz;
		}
	}

	if (initialJsGzip === 0) {
		errors.push('No initial JS chunks detected in build/index.html');
	}
	if (initialJsGzip > MAX_INITIAL_JS_GZIP_BYTES) {
		errors.push(
			`Initial JS gzip size ${(initialJsGzip / 1_000).toFixed(1)} KB exceeds budget ${(MAX_INITIAL_JS_GZIP_BYTES / 1_000).toFixed(1)} KB`
		);
	}
	if (initialCssGzip > MAX_TOTAL_CSS_GZIP_BYTES) {
		errors.push(
			`Initial CSS gzip size ${(initialCssGzip / 1_000).toFixed(1)} KB exceeds budget ${(MAX_TOTAL_CSS_GZIP_BYTES / 1_000).toFixed(1)} KB`
		);
	}

	console.log(
		`Bundle check: initial JS ${(initialJsGzip / 1_000).toFixed(1)} KB gzip (limit ${(MAX_INITIAL_JS_GZIP_BYTES / 1_000).toFixed(1)} KB), CSS ${(initialCssGzip / 1_000).toFixed(1)} KB gzip (limit ${(MAX_TOTAL_CSS_GZIP_BYTES / 1_000).toFixed(1)} KB)`
	);
	for (const item of jsDetails.sort((a, b) => b.gz - a.gz).slice(0, 5)) {
		console.log(`  ${item.assetPath} (${(item.gz / 1_000).toFixed(1)} KB gzip)`);
	}

	if (errors.length > 0) {
		for (const err of errors) {
			console.error(`FAIL: ${err}`);
		}
		process.exit(1);
	}

	console.log('Bundle and HTML path checks passed.');
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
