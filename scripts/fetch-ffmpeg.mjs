import fs from 'node:fs/promises';
import path from 'node:path';

const CORE_VERSION = '0.12.10';
const TARGET_ROOT = path.join(process.cwd(), 'static', 'ffmpeg', CORE_VERSION);
const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d]);

const DOWNLOADS = [
	{
		dir: 'core',
		file: 'ffmpeg-core.js',
		urls: [
			`https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.js`,
			`https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.js`
		]
	},
	{
		dir: 'core',
		file: 'ffmpeg-core.wasm',
		isWasm: true,
		urls: [
			`https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.wasm`,
			`https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm/ffmpeg-core.wasm`
		]
	},
	{
		dir: 'core-mt',
		file: 'ffmpeg-core.js',
		urls: [
			`https://unpkg.com/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.js`,
			`https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.js`
		]
	},
	{
		dir: 'core-mt',
		file: 'ffmpeg-core.wasm',
		isWasm: true,
		urls: [
			`https://unpkg.com/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.wasm`,
			`https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.wasm`
		]
	},
	{
		dir: 'core-mt',
		file: 'ffmpeg-core.worker.js',
		urls: [
			`https://unpkg.com/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.worker.js`,
			`https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm/ffmpeg-core.worker.js`
		]
	}
];

async function downloadFile(urls) {
	let lastError = null;
	for (const url of urls) {
		try {
			const response = await fetch(url);
			if (!response.ok) {
				throw new Error(`HTTP ${response.status} from ${url}`);
			}
			const arrayBuffer = await response.arrayBuffer();
			return Buffer.from(arrayBuffer);
		} catch (error) {
			lastError = error;
		}
	}
	throw lastError instanceof Error ? lastError : new Error('Failed to download asset.');
}

async function main() {
	for (const item of DOWNLOADS) {
		const outDir = path.join(TARGET_ROOT, item.dir);
		const outPath = path.join(outDir, item.file);
		await fs.mkdir(outDir, { recursive: true });

		const buffer = await downloadFile(item.urls);
		if (item.isWasm && (buffer.length < 4 || !buffer.subarray(0, 4).equals(WASM_MAGIC))) {
			throw new Error(`Invalid WASM magic bytes for ${item.dir}/${item.file}`);
		}

		await fs.writeFile(outPath, buffer);
		const sizeMb = (buffer.length / 1_000_000).toFixed(2);
		console.log(`Saved ${path.relative(process.cwd(), outPath)} (${sizeMb} MB)`);
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
