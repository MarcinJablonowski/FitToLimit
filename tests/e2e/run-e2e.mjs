import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, firefox, webkit } from 'playwright-core';
import { startStaticServer } from '../../scripts/serve-static.mjs';

const execFileAsync = promisify(execFile);
const ROOT_DIR = process.cwd();
const BUILD_DIR = path.join(ROOT_DIR, 'build');
const TMP_DIR = path.join(ROOT_DIR, 'tests', 'e2e', '.tmp');

const ROUTES = [
	{ path: '/', titleContains: 'FitToLimit', h1Contains: 'Compress any video' },
	{ path: '/video-compressor', titleContains: 'Video Compressor', h1Contains: 'video compressor' },
	{
		path: '/discord-video-compressor',
		titleContains: 'Discord',
		h1Contains: 'Discord'
	},
	{ path: '/image-compressor', titleContains: 'Image Compressor', h1Contains: 'image' },
	{ path: '/licenses', titleContains: 'Licenses', h1Contains: 'licenses' }
];

function parseBrowserArg() {
	const idx = process.argv.indexOf('--browser');
	const value =
		idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1].toLowerCase() : 'chromium';
	if (value === 'chromium' || value === 'firefox' || value === 'webkit') {
		return value;
	}
	throw new Error(`Unsupported browser "${value}". Use chromium, firefox, or webkit.`);
}

function getLauncher(browserName) {
	if (browserName === 'firefox') return firefox;
	if (browserName === 'webkit') return webkit;
	return chromium;
}

async function launchBrowser(browserName) {
	const launcher = getLauncher(browserName);
	try {
		return await launcher.launch({ headless: true });
	} catch (error) {
		if (browserName === 'chromium' && !process.env.CI) {
			for (const channel of ['chrome', 'msedge']) {
				try {
					return await launcher.launch({ headless: true, channel });
				} catch {
					void 0;
				}
			}
		}
		throw error;
	}
}

function assert(condition, message) {
	if (!condition) {
		throw new Error(message);
	}
}

async function generateFixtures() {
	await fs.rm(TMP_DIR, { recursive: true, force: true });
	await fs.mkdir(TMP_DIR, { recursive: true });

	const videoPath = path.join(TMP_DIR, 'sample-3s.mp4');
	await execFileAsync('ffmpeg', [
		'-y',
		'-f',
		'lavfi',
		'-i',
		'testsrc2=size=640x360:rate=30:duration=3',
		'-f',
		'lavfi',
		'-i',
		'sine=frequency=440:sample_rate=48000:duration=3',
		'-vf',
		'noise=alls=25:allf=t',
		'-c:v',
		'libx264',
		'-preset',
		'veryfast',
		'-b:v',
		'4000k',
		'-minrate',
		'3500k',
		'-maxrate',
		'4500k',
		'-bufsize',
		'2000k',
		'-pix_fmt',
		'yuv420p',
		'-c:a',
		'aac',
		'-b:a',
		'128k',
		'-shortest',
		videoPath
	]);

	const imagePath = path.join(TMP_DIR, 'sample.jpg');
	await execFileAsync('ffmpeg', [
		'-y',
		'-f',
		'lavfi',
		'-i',
		'testsrc2=size=1600x1000:rate=1:duration=1',
		'-vf',
		'noise=alls=35:allf=t+u',
		'-frames:v',
		'1',
		'-q:v',
		'2',
		imagePath
	]);

	const tinyImagePath = path.join(TMP_DIR, 'tiny.jpg');
	await execFileAsync('ffmpeg', [
		'-y',
		'-f',
		'lavfi',
		'-i',
		'color=c=gray:s=320x240:d=1',
		'-frames:v',
		'1',
		'-q:v',
		'10',
		tinyImagePath
	]);

	const videoStat = await fs.stat(videoPath);
	const imageStat = await fs.stat(imagePath);
	const tinyStat = await fs.stat(tinyImagePath);

	return {
		videoPath,
		videoBytes: videoStat.size,
		imagePath,
		imageBytes: imageStat.size,
		tinyImagePath,
		tinyBytes: tinyStat.size
	};
}

async function probeMedia(filePath) {
	const { stdout } = await execFileAsync('ffprobe', [
		'-v',
		'error',
		'-print_format',
		'json',
		'-show_format',
		'-show_streams',
		filePath
	]);
	const data = JSON.parse(stdout);
	const streams = Array.isArray(data.streams) ? data.streams : [];
	const video = streams.find((s) => s.codec_type === 'video');
	const audio = streams.find((s) => s.codec_type === 'audio');
	const stat = await fs.stat(filePath);
	return {
		sizeBytes: stat.size,
		durationSeconds: Number(data.format?.duration ?? video?.duration ?? 0),
		videoCodec: video?.codec_name ?? null,
		audioCodec: audio?.codec_name ?? null
	};
}

async function httpGetRaw(port, rawPath) {
	return new Promise((resolve, reject) => {
		const req = http.request(
			{
				hostname: '127.0.0.1',
				port,
				path: rawPath,
				method: 'GET'
			},
			(res) => {
				res.resume();
				res.on('end', () => {
					resolve({
						status: res.statusCode,
						location: res.headers.location,
						coop: res.headers['cross-origin-opener-policy'],
						coep: res.headers['cross-origin-embedder-policy']
					});
				});
			}
		);
		req.on('error', reject);
		req.end();
	});
}

async function applyCustomLimit(page, value, unit) {
	await page.getByRole('radio', { name: 'Custom', exact: true }).click();
	const input = page.locator('#custom-limit-input');
	await input.fill(String(value));
	const unitSelect = page.locator('select[aria-label="Size unit"]');
	await unitSelect.selectOption(unit);
	await page.getByRole('button', { name: /^(Apply|Applied)$/ }).click();
}

async function downloadFirstOutput(page, outPath) {
	const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
	await page.getByRole('button', { name: 'Download', exact: true }).first().click();
	const download = await downloadPromise;
	await download.saveAs(outPath);
	return outPath;
}

async function runTests(browserName) {
	const fixtures = await generateFixtures();
	console.log(
		`[${browserName}] Fixtures: video=${(fixtures.videoBytes / 1_000).toFixed(1)} KB, image=${(fixtures.imageBytes / 1_000).toFixed(1)} KB, tiny=${(fixtures.tinyBytes / 1_000).toFixed(1)} KB`
	);

	const server = await startStaticServer({ rootDir: BUILD_DIR, port: 0 });
	const browser = await launchBrowser(browserName);
	const results = [];

	async function runCheck(name, fn) {
		const start = Date.now();
		await fn();
		const elapsed = ((Date.now() - start) / 1000).toFixed(1);
		results.push({ name, elapsed });
		console.log(`  PASS ${name} (${elapsed}s)`);
	}

	try {
		const redirectRes = await httpGetRaw(server.port, '//discord-video-compressor');
		await runCheck('double-slash redirect (301)', async () => {
			assert(redirectRes.status === 301, `Expected 301, got ${redirectRes.status}`);
			assert(
				redirectRes.location === '/discord-video-compressor',
				`Expected /discord-video-compressor, got ${redirectRes.location}`
			);
			assert(redirectRes.coop === 'same-origin', `Missing COOP header: ${redirectRes.coop}`);
			assert(redirectRes.coep === 'require-corp', `Missing COEP header: ${redirectRes.coep}`);
		});

		const context = await browser.newContext({ acceptDownloads: true });
		const page = await context.newPage();
		const pageErrors = [];
		const fatalConsoleErrors = [];

		page.on('pageerror', (err) => pageErrors.push(err.message));
		page.on('console', (msg) => {
			if (msg.type() === 'error') {
				const text = msg.text();
				if (!text.includes('favicon')) {
					fatalConsoleErrors.push(text);
				}
			}
		});

		await runCheck('routes, SEO, COOP/COEP, and stylesheets', async () => {
			const seenTitles = new Set();
			for (const route of ROUTES) {
				const response = await page.goto(`${server.url}${route.path}`, {
					waitUntil: 'networkidle'
				});
				assert(response && response.status() === 200, `Route ${route.path} failed`);

				const isolated = await page.evaluate(() => window.crossOriginIsolated);
				assert(isolated === true, `crossOriginIsolated is ${isolated} on ${route.path}`);

				const title = await page.title();
				assert(
					title.toLowerCase().includes(route.titleContains.toLowerCase()),
					`Unexpected title on ${route.path}: ${title}`
				);
				assert(!seenTitles.has(title), `Duplicate title on ${route.path}: ${title}`);
				seenTitles.add(title);

				const h1 = await page.locator('h1').first().textContent();
				assert(
					h1 && h1.toLowerCase().includes(route.h1Contains.toLowerCase()),
					`Unexpected h1 on ${route.path}: ${h1}`
				);

				const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
				assert(Boolean(canonical), `Missing canonical on ${route.path}`);

				const stylesheetCount = await page.evaluate(() => document.styleSheets.length);
				assert(stylesheetCount > 0, `No stylesheet loaded on ${route.path}`);
			}
		});

		await runCheck('discord preset defaults to 20 MB', async () => {
			await page.goto(`${server.url}/discord-video-compressor`, { waitUntil: 'networkidle' });
			const preset20 = page.getByRole('radio', { name: '20 MB', exact: true });
			const checked = await preset20.getAttribute('aria-checked');
			assert(checked === 'true', `Expected 20 MB preset checked, got ${checked}`);
		});

		await runCheck('image already-fits flow', async () => {
			await page.goto(`${server.url}/image-compressor`, { waitUntil: 'networkidle' });
			await page.locator('input[type="file"]').setInputFiles(fixtures.tinyImagePath);
			await page.getByText('Already fits', { exact: false }).waitFor({ timeout: 20_000 });
		});

		await runCheck('image compression under 50 KB target', async () => {
			assert(fixtures.imageBytes > 50_000, 'Image fixture must exceed 50 KB target');
			await page.goto(`${server.url}/image-compressor`, { waitUntil: 'networkidle' });
			await applyCustomLimit(page, 50, 'KB');
			await page.locator('input[type="file"]').setInputFiles(fixtures.imagePath);
			await page.getByText('Ready ·', { exact: false }).waitFor({ timeout: 60_000 });
			const outPath = await downloadFirstOutput(page, path.join(TMP_DIR, `out-${browserName}.jpg`));
			const bytes = await fs.readFile(outPath);
			assert(bytes.length <= 50_000, `Image exceeded 50 KB: ${bytes.length} B`);
			assert(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff, 'Invalid JPEG header');
		});

		await runCheck('video minimum-feasible warning persists after cancel', async () => {
			await page.goto(`${server.url}/video-compressor`, { waitUntil: 'networkidle' });
			await applyCustomLimit(page, 50, 'KB');
			await page.locator('input[type="file"]').setInputFiles(fixtures.videoPath);
			const row = page.locator('li', { hasText: 'sample-3s.mp4' }).first();
			await row.getByText('Too long for 50 KB', { exact: false }).waitFor({ timeout: 60_000 });
			const cancelBtn = row.getByRole('button', { name: 'Cancel', exact: true });
			if ((await cancelBtn.count()) > 0) {
				try {
					await cancelBtn.click({ timeout: 2_000 });
					await row
						.getByText('Cancelled · Too long for 50 KB', { exact: false })
						.waitFor({ timeout: 10_000 });
				} catch {
					await row.getByText('Too long for 50 KB', { exact: false }).waitFor({ timeout: 15_000 });
				}
			}
			const rowText = (await row.textContent()) ?? '';
			assert(
				rowText.includes('Too long for 50 KB') && !rowText.includes('or Mute'),
				`Expected persistent minimum-size warning without "or Mute", got: ${rowText}`
			);
		});

		await runCheck('video compression (AAC) with ffprobe validation', async () => {
			const targetKb = 500;
			const targetBytes = targetKb * 1_000;
			assert(fixtures.videoBytes > targetBytes, 'Video fixture must exceed 500 KB target');
			await page.goto(`${server.url}/video-compressor`, { waitUntil: 'networkidle' });
			await applyCustomLimit(page, targetKb, 'KB');
			await page.locator('input[type="file"]').setInputFiles(fixtures.videoPath);
			await page.getByText('Ready ·', { exact: false }).waitFor({ timeout: 120_000 });
			const outPath = await downloadFirstOutput(page, path.join(TMP_DIR, `out-${browserName}.mp4`));
			const meta = await probeMedia(outPath);
			assert(meta.videoCodec === 'h264', `Expected h264 video, got ${meta.videoCodec}`);
			assert(meta.audioCodec === 'aac', `Expected aac audio, got ${meta.audioCodec}`);
			assert(
				Math.abs(meta.durationSeconds - 3) < 0.75,
				`Unexpected duration: ${meta.durationSeconds}s`
			);
			assert(
				meta.sizeBytes <= targetBytes,
				`Video exceeded ${targetBytes} B: got ${meta.sizeBytes} B`
			);
		});

		assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
		assert(fatalConsoleErrors.length === 0, `Console errors: ${fatalConsoleErrors.join(' | ')}`);
		await context.close();
	} finally {
		await browser.close();
		await server.close();
		await fs.rm(TMP_DIR, { recursive: true, force: true });
	}

	console.log(`[${browserName}] All ${results.length} E2E checks passed.`);
}

const browserName = parseBrowserArg();
runTests(browserName).catch((error) => {
	console.error(`[${browserName}] E2E FAILED:`, error);
	process.exit(1);
});
