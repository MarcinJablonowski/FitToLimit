import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCodecs, jpegEncode, pngEncode } from './node-codecs.mjs';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(currentDir, 'fixtures');

function createRng(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 0xffffffff;
	};
}

function makeNoisyPhoto(width, height, seed) {
	const data = new Uint8ClampedArray(width * height * 4);
	const rand = createRng(seed);
	for (let y = 0; y < height; y++) {
		const ny = y / height;
		for (let x = 0; x < width; x++) {
			const nx = x / width;
			const idx = (y * width + x) * 4;
			const grain = (rand() - 0.5) * 68;
			const wave = Math.sin(nx * 24 + ny * 8) * 32 + Math.cos(ny * 19 - nx * 11) * 26;
			const dx = nx - 0.5;
			const dy = ny - 0.45;
			const vignette = Math.max(0.25, 1 - (dx * dx + dy * dy) * 1.45);
			const r = (95 + nx * 140 + wave + grain) * vignette;
			const g = (110 + ny * 115 - wave * 0.5 + grain) * vignette;
			const b = (155 - nx * 60 + ny * 70 + grain) * vignette;
			data[idx] = Math.max(0, Math.min(255, Math.round(r)));
			data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
			data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
			data[idx + 3] = 255;
		}
	}
	return new ImageData(data, width, height);
}

function makeSharpUiScreenshot(width, height) {
	const data = new Uint8ClampedArray(width * height * 4);
	const fillRect = (rx, ry, rw, rh, r, g, b, a = 255) => {
		const x0 = Math.max(0, Math.floor(rx));
		const y0 = Math.max(0, Math.floor(ry));
		const x1 = Math.min(width, Math.floor(rx + rw));
		const y1 = Math.min(height, Math.floor(ry + rh));
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const idx = (y * width + x) * 4;
				data[idx] = r;
				data[idx + 1] = g;
				data[idx + 2] = b;
				data[idx + 3] = a;
			}
		}
	};

	fillRect(0, 0, width, height, 248, 247, 244);
	fillRect(0, 0, width, 64, 17, 17, 16);
	fillRect(0, 64, 280, height - 64, 238, 237, 233);

	for (let x = 280; x < width; x += 24) {
		fillRect(x, 64, 1, height - 64, 224, 222, 216);
	}
	for (let y = 64; y < height; y += 24) {
		fillRect(280, y, width - 280, 1, 224, 222, 216);
	}

	const rand = createRng(99);
	for (let i = 0; i < 42; i++) {
		const cx = 320 + (i % 7) * 220;
		const cy = 110 + Math.floor(i / 7) * 155;
		fillRect(cx, cy, 196, 128, 255, 255, 255);
		fillRect(cx, cy, 196, 4, 17, 17, 16);
		fillRect(cx + 16, cy + 20, 96, 12, 34, 34, 32);
		fillRect(cx + 16, cy + 44, 160, 8, 130, 128, 122);
		fillRect(cx + 16, cy + 60, 140, 8, 150, 148, 142);
		const accentR = Math.round(60 + rand() * 170);
		const accentG = Math.round(60 + rand() * 170);
		const accentB = Math.round(60 + rand() * 170);
		fillRect(cx + 16, cy + 84, 72, 24, accentR, accentG, accentB);
	}

	for (let i = 0; i < 16; i++) {
		fillRect(24, 96 + i * 54, 220, 32, i === 2 ? 17 : 225, i === 2 ? 17 : 224, i === 2 ? 16 : 219);
	}

	return new ImageData(data, width, height);
}

function makeAlphaGraphic(width, height) {
	const data = new Uint8ClampedArray(width * height * 4);
	const cx = width / 2;
	const cy = height / 2;
	const outerR = width * 0.42;
	const innerR = width * 0.24;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const dx = x - cx;
			const dy = y - cy;
			const dist = Math.sqrt(dx * dx + dy * dy);
			const idx = (y * width + x) * 4;
			if (dist <= outerR && dist >= innerR) {
				const angle = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
				data[idx] = Math.round(255 * Math.abs(Math.sin(angle * Math.PI * 2)));
				data[idx + 1] = Math.round(180 * Math.abs(Math.cos(angle * Math.PI)));
				data[idx + 2] = Math.round(255 * angle);
				data[idx + 3] = 255;
			} else if (dist < innerR * 0.72) {
				const fade = Math.max(0, 1 - dist / (innerR * 0.72));
				data[idx] = 24;
				data[idx + 1] = 24;
				data[idx + 2] = 28;
				data[idx + 3] = Math.round(fade * 220);
			} else {
				data[idx] = 0;
				data[idx + 1] = 0;
				data[idx + 2] = 0;
				data[idx + 3] = 0;
			}
		}
	}
	return new ImageData(data, width, height);
}

function makeTallCapture(width, height) {
	const data = new Uint8ClampedArray(width * height * 4);
	const rand = createRng(777);
	for (let y = 0; y < height; y++) {
		const stripe = Math.floor(y / 140) % 2 === 0;
		const baseR = stripe ? 245 : 28;
		const baseG = stripe ? 244 : 30;
		const baseB = stripe ? 240 : 34;
		for (let x = 0; x < width; x++) {
			const idx = (y * width + x) * 4;
			const localY = y % 140;
			const isBar = localY > 28 && localY < 48 && x > 32 && x < width - 32;
			const isSub = localY > 64 && localY < 112 && x > 32 && x < width - 64;
			const noise = (rand() - 0.5) * 18;
			if (isBar) {
				data[idx] = stripe ? 17 : 240;
				data[idx + 1] = stripe ? 17 : 240;
				data[idx + 2] = stripe ? 16 : 240;
			} else if (isSub) {
				data[idx] = Math.round(Math.max(0, Math.min(255, (stripe ? 120 : 185) + noise)));
				data[idx + 1] = Math.round(Math.max(0, Math.min(255, (stripe ? 140 : 155) + noise)));
				data[idx + 2] = Math.round(Math.max(0, Math.min(255, (stripe ? 190 : 130) + noise)));
			} else {
				data[idx] = Math.round(Math.max(0, Math.min(255, baseR + noise * 0.4)));
				data[idx + 1] = Math.round(Math.max(0, Math.min(255, baseG + noise * 0.4)));
				data[idx + 2] = Math.round(Math.max(0, Math.min(255, baseB + noise * 0.4)));
			}
			data[idx + 3] = 255;
		}
	}
	return new ImageData(data, width, height);
}

async function main() {
	await initCodecs();
	await mkdir(fixturesDir, { recursive: true });

	const jobs = [
		{
			file: 'noisy-photo-2400x1600.jpg',
			build: async () => jpegEncode(makeNoisyPhoto(2400, 1600, 1337), { quality: 95 })
		},
		{
			file: 'sharp-ui-1920x1080.png',
			build: async () => pngEncode(makeSharpUiScreenshot(1920, 1080))
		},
		{
			file: 'alpha-logo-1200x1200.png',
			build: async () => pngEncode(makeAlphaGraphic(1200, 1200))
		},
		{
			file: 'ultra-wide-3600x480.jpg',
			build: async () => jpegEncode(makeNoisyPhoto(3600, 480, 4242), { quality: 92 })
		},
		{
			file: 'tall-mobile-480x3200.png',
			build: async () => pngEncode(makeTallCapture(480, 3200))
		},
		{
			file: 'tiny-already-fits-400x300.jpg',
			build: async () => jpegEncode(makeNoisyPhoto(400, 300, 55), { quality: 80 })
		}
	];

	for (const job of jobs) {
		const buffer = await job.build();
		const targetPath = join(fixturesDir, job.file);
		await writeFile(targetPath, Buffer.from(buffer));
		const kb = (buffer.byteLength / 1_000).toFixed(1);
		console.log(`Generated ${job.file} (${kb} KB)`);
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
