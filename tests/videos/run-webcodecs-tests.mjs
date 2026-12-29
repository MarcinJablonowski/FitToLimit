import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const execFileAsync = promisify(execFile);

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.gif']);
const ROOT_DIR = process.cwd();
const DEFAULT_URL = 'http://localhost:5173/video-compressor';
const DEFAULT_REFS_DIR = path.join(ROOT_DIR, 'tests', 'videos', 'refs');
const OUTPUTS_DIR = path.join(ROOT_DIR, 'tests', 'videos', 'outputs-webcodecs');
const REPORT_JSON_PATH = path.join(ROOT_DIR, 'tests', 'videos', 'report-webcodecs.json');
const REPORT_HTML_PATH = path.join(ROOT_DIR, 'tests', 'videos', 'report-webcodecs.html');
const CASE_TIMEOUT_MS = 180_000;

function parseArgs(argv) {
	const args = {
		url: DEFAULT_URL,
		refsDir: DEFAULT_REFS_DIR,
		targetMb: 10,
		maxDurationSeconds: 300,
		includeLong: false,
		headed: false
	};

	for (let i = 0; i < argv.length; i += 1) {
		const token = argv[i];
		if (token === '--url' && argv[i + 1]) {
			args.url = argv[i + 1];
			i += 1;
		} else if (token === '--dir' && argv[i + 1]) {
			args.refsDir = path.resolve(argv[i + 1]);
			i += 1;
		} else if (token === '--target-mb' && argv[i + 1]) {
			const parsed = Number(argv[i + 1]);
			if (Number.isFinite(parsed) && parsed > 0) {
				args.targetMb = parsed;
			}
			i += 1;
		} else if (token === '--max-duration' && argv[i + 1]) {
			const parsed = Number(argv[i + 1]);
			if (Number.isFinite(parsed) && parsed > 0) {
				args.maxDurationSeconds = parsed;
			}
			i += 1;
		} else if (token === '--include-long') {
			args.includeLong = true;
		} else if (token === '--headed') {
			args.headed = true;
		}
	}

	return args;
}

function parseFrameRate(raw) {
	if (!raw || raw === '0/0') return 0;
	const [numStr, denStr] = String(raw).split('/');
	const num = Number(numStr);
	const den = Number(denStr ?? '1');
	if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
	return Math.round((num / den) * 100) / 100;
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
	const videoStream = streams.find((s) => s.codec_type === 'video');
	const audioStream = streams.find((s) => s.codec_type === 'audio');
	const stat = await fs.stat(filePath);

	const width = Number(videoStream?.width ?? 0);
	const height = Number(videoStream?.height ?? 0);
	const fps = parseFrameRate(videoStream?.avg_frame_rate || videoStream?.r_frame_rate);
	const duration = Number(data.format?.duration ?? videoStream?.duration ?? 0);

	return {
		sizeBytes: stat.size,
		durationSeconds: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
		width,
		height,
		fps,
		videoCodec: videoStream?.codec_name ?? null,
		audioCodec: audioStream?.codec_name ?? null,
		hasAudio: Boolean(audioStream)
	};
}

function formatBytes(bytes) {
	if (bytes < 1_000_000) {
		return `${(bytes / 1_000).toFixed(1)} KB`;
	}
	return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function sanitizeBaseName(fileName) {
	const dot = fileName.lastIndexOf('.');
	const base = dot > 0 ? fileName.slice(0, dot) : fileName;
	return base.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function pickTargetBytes(sourceBytes, requestedTargetMb) {
	const requestedBytes = Math.round(requestedTargetMb * 1_000_000);
	if (sourceBytes > requestedBytes) {
		return requestedBytes;
	}
	return Math.max(128_000, Math.floor(sourceBytes * 0.55));
}

async function applyTargetBytes(page, targetBytes) {
	const targetMb = targetBytes / 1_000_000;
	const presetCandidates = [10, 20, 25, 50, 100];
	const matchingPreset = presetCandidates.find((mb) => Math.abs(targetMb - mb) < 0.01);

	if (matchingPreset) {
		await page.getByRole('radio', { name: `${matchingPreset} MB`, exact: true }).click();
		return;
	}

	await page.getByRole('radio', { name: /Custom/i }).click();
	const numberInput = page.locator('input[type="number"]').first();
	if (targetBytes >= 1_000_000) {
		await numberInput.fill(String(Math.max(1, Math.round(targetMb))));
	} else {
		const unitSelect = page.locator('select').first();
		if ((await unitSelect.count()) > 0) {
			await unitSelect.selectOption('KB');
		}
		await numberInput.fill(String(Math.max(50, Math.round(targetBytes / 1_000))));
	}
	await numberInput.press('Enter');
}

function buildCasesForFile(fileName, sourceMeta) {
	const isGif = fileName.toLowerCase().endsWith('.gif');
	if (isGif) {
		return [
			{
				id: 'gif-auto',
				audio: 'mute',
				resolution: 'auto',
				fps: 'auto',
				expectedEngine: 'ffmpeg'
			}
		];
	}

	const cases = [
		{ id: 'auto-aac', audio: 'aac', resolution: 'auto', fps: 'auto', expectedEngine: 'webcodecs' }
	];

	if (sourceMeta.hasAudio) {
		cases.push({
			id: 'auto-opus',
			audio: 'opus',
			resolution: 'auto',
			fps: 'auto',
			expectedEngine: 'webcodecs'
		});
		cases.push({
			id: 'auto-mute',
			audio: 'mute',
			resolution: 'auto',
			fps: 'auto',
			expectedEngine: 'webcodecs'
		});
	}

	cases.push({
		id: 'manual-720p-30',
		audio: sourceMeta.hasAudio ? 'aac' : 'mute',
		resolution: '720p',
		fps: '30',
		expectedEngine: 'webcodecs'
	});

	cases.push({
		id: 'manual-480p-60',
		audio: sourceMeta.hasAudio ? 'aac' : 'mute',
		resolution: '480p',
		fps: '60',
		expectedEngine: 'webcodecs'
	});

	return cases;
}

function validateResult(testCase, sourceMeta, outputMeta, targetBytes) {
	const checks = [];

	checks.push({
		name: 'size',
		ok: outputMeta.sizeBytes <= targetBytes,
		detail: `${formatBytes(outputMeta.sizeBytes)} / ${formatBytes(targetBytes)}`
	});

	checks.push({
		name: 'videoCodec',
		ok: outputMeta.videoCodec === 'h264',
		detail: outputMeta.videoCodec ?? 'none'
	});

	if (testCase.audio === 'mute') {
		checks.push({
			name: 'audio',
			ok: !outputMeta.hasAudio,
			detail: outputMeta.hasAudio ? `unexpected ${outputMeta.audioCodec}` : 'muted'
		});
	} else if (sourceMeta.hasAudio) {
		checks.push({
			name: 'audio',
			ok: outputMeta.audioCodec === testCase.audio,
			detail: `expected ${testCase.audio}, got ${outputMeta.audioCodec ?? 'none'}`
		});
	}

	const outputShortSide = Math.min(outputMeta.width, outputMeta.height);
	const sourceShortSide = Math.min(sourceMeta.width, sourceMeta.height);
	const evenDims = outputMeta.width % 2 === 0 && outputMeta.height % 2 === 0;

	if (testCase.resolution === '720p') {
		const expectedMax = Math.min(720, sourceShortSide);
		checks.push({
			name: 'resolution',
			ok: evenDims && outputShortSide <= expectedMax + 2,
			detail: `${outputMeta.width}x${outputMeta.height} (short=${outputShortSide}, max=${expectedMax})`
		});
	} else if (testCase.resolution === '480p') {
		const expectedMax = Math.min(480, sourceShortSide);
		checks.push({
			name: 'resolution',
			ok: evenDims && outputShortSide <= expectedMax + 2,
			detail: `${outputMeta.width}x${outputMeta.height} (short=${outputShortSide}, max=${expectedMax})`
		});
	} else {
		checks.push({
			name: 'resolution',
			ok: evenDims && outputMeta.width > 0 && outputMeta.height > 0,
			detail: `${outputMeta.width}x${outputMeta.height}`
		});
	}

	if (testCase.fps === '30') {
		checks.push({
			name: 'fps',
			ok: outputMeta.fps > 0 && outputMeta.fps <= 30.6,
			detail: `${outputMeta.fps} fps (max 30)`
		});
	} else if (testCase.fps === '60') {
		checks.push({
			name: 'fps',
			ok: outputMeta.fps > 0 && outputMeta.fps <= 60.6,
			detail: `${outputMeta.fps} fps (max 60)`
		});
	} else {
		checks.push({
			name: 'fps',
			ok: outputMeta.fps > 0,
			detail: `${outputMeta.fps} fps`
		});
	}

	const passed = checks.every((c) => c.ok);
	return { passed, checks };
}

function renderHtmlReport(report) {
	const escapeHtml = (value) =>
		String(value ?? '')
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;')
			.replaceAll('"', '&quot;');

	const rows = report.results
		.map((entry) => {
			const badgeClass =
				entry.status === 'PASS'
					? 'badge-pass'
					: entry.status === 'SKIP'
						? 'badge-skip'
						: 'badge-fail';
			const checkList = (entry.checks ?? [])
				.map(
					(c) =>
						`<span class="check ${c.ok ? 'ok' : 'bad'}">${escapeHtml(c.name)}: ${escapeHtml(c.detail)}</span>`
				)
				.join('');
			return `
				<tr>
					<td><span class="badge ${badgeClass}">${escapeHtml(entry.status)}</span></td>
					<td><strong>${escapeHtml(entry.file)}</strong><br><small>${escapeHtml(entry.caseId)}</small></td>
					<td>${escapeHtml(entry.engine ?? '-')}</td>
					<td>${escapeHtml(entry.sourceSummary)}</td>
					<td>${escapeHtml(entry.outputSummary ?? entry.error ?? '-')}</td>
					<td>${entry.elapsedMs != null ? `${(entry.elapsedMs / 1000).toFixed(1)}s` : '-'}</td>
					<td class="checks-cell">${checkList || escapeHtml(entry.reason ?? '-')}</td>
				</tr>`;
		})
		.join('\n');

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FitToLimit WebCodecs Test Report</title>
<style>
	body { font-family: system-ui, sans-serif; background: #121212; color: #ececec; margin: 0; padding: 24px; }
	h1 { margin: 0 0 6px; font-size: 22px; }
	.meta { color: #a0a0a0; margin-bottom: 20px; font-size: 13px; }
	table { width: 100%; border-collapse: collapse; background: #1b1b1b; border: 1px solid #2e2e2e; font-size: 13px; }
	th, td { padding: 10px 12px; border-bottom: 1px solid #2b2b2b; text-align: left; vertical-align: top; }
	th { background: #222; color: #bdbdbd; font-weight: 600; }
	small { color: #9a9a9a; }
	.badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; }
	.badge-pass { background: #14432a; color: #7ef2ab; }
	.badge-fail { background: #4a1c1c; color: #ff8e8e; }
	.badge-skip { background: #3b3520; color: #f6d57a; }
	.checks-cell { display: flex; flex-direction: column; gap: 3px; }
	.check { font-size: 12px; }
	.check.ok { color: #8de6ae; }
	.check.bad { color: #ff8e8e; }
</style>
</head>
<body>
	<h1>FitToLimit WebCodecs Test Report</h1>
	<div class="meta">
		Generated: ${escapeHtml(report.generatedAt)} |
		Total: ${report.summary.total} |
		PASS: ${report.summary.passed} |
		FAIL: ${report.summary.failed} |
		SKIP: ${report.summary.skipped}
	</div>
	<table>
		<thead>
			<tr>
				<th>Status</th>
				<th>File / Case</th>
				<th>Engine</th>
				<th>Source</th>
				<th>Output</th>
				<th>Time</th>
				<th>Checks</th>
			</tr>
		</thead>
		<tbody>${rows}</tbody>
	</table>
</body>
</html>`;
}

async function ensureServerReachable(url) {
	try {
		const res = await fetch(url, { method: 'GET' });
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
	} catch (error) {
		throw new Error(
			`Cannot reach ${url} (${error instanceof Error ? error.message : String(error)}). Start the dev server first: npm run dev`
		);
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	await fs.mkdir(args.refsDir, { recursive: true });
	await fs.mkdir(OUTPUTS_DIR, { recursive: true });

	const entries = await fs.readdir(args.refsDir, { withFileTypes: true });
	const videoFiles = entries
		.filter((e) => e.isFile() && VIDEO_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
		.map((e) => path.join(args.refsDir, e.name))
		.sort();

	if (videoFiles.length === 0) {
		console.log(`No reference videos found in ${args.refsDir}`);
		console.log('Drop MP4, MOV, MKV, WebM, or GIF files there and re-run:');
		console.log('  npm run test:videos:webcodecs');
		process.exit(0);
	}

	await ensureServerReachable(args.url);

	const browser = await chromium.launch({
		channel: 'chrome',
		headless: !args.headed
	});

	const results = [];

	try {
		const context = await browser.newContext({ acceptDownloads: true });
		const page = await context.newPage();

		let fallbackTriggered = false;
		page.on('console', (msg) => {
			const text = msg.text();
			if (
				text.includes('WebCodecs unavailable') ||
				text.includes('WebCodecs engine failed, falling back')
			) {
				fallbackTriggered = true;
			}
		});

		await page.goto(args.url, { waitUntil: 'networkidle' });
		await page.waitForTimeout(1000);

		for (const filePath of videoFiles) {
			const fileName = path.basename(filePath);
			const baseName = sanitizeBaseName(fileName);
			const sourceMeta = await probeMedia(filePath);
			const targetBytes = pickTargetBytes(sourceMeta.sizeBytes, args.targetMb);
			const sourceSummary = `${sourceMeta.width}x${sourceMeta.height} ${sourceMeta.fps}fps ${sourceMeta.durationSeconds}s | ${sourceMeta.videoCodec ?? '-'}/${sourceMeta.audioCodec ?? 'none'} | ${formatBytes(sourceMeta.sizeBytes)}`;

			if (!args.includeLong && sourceMeta.durationSeconds > args.maxDurationSeconds) {
				console.log(`\n=== ${fileName} (${sourceSummary}) ===`);
				console.log(
					`  [SKIP] Duration ${sourceMeta.durationSeconds}s > ${args.maxDurationSeconds}s limit (pass --include-long to test)`
				);
				results.push({
					status: 'SKIP',
					file: fileName,
					caseId: 'duration-limit',
					engine: '-',
					sourceSummary,
					reason: `Skipped: duration ${sourceMeta.durationSeconds}s exceeds ${args.maxDurationSeconds}s limit (use --include-long)`
				});
				continue;
			}

			const cases = buildCasesForFile(fileName, sourceMeta);

			console.log(`\n=== ${fileName} (${sourceSummary}) -> target ${formatBytes(targetBytes)} ===`);

			for (const testCase of cases) {
				fallbackTriggered = false;

				const clearBtn = page.getByRole('button', { name: 'Clear list', exact: true });
				if ((await clearBtn.isVisible()) && (await clearBtn.isEnabled())) {
					await clearBtn.click();
				}

				await applyTargetBytes(page, targetBytes);

				const audioLabel =
					testCase.audio === 'aac' ? 'AAC' : testCase.audio === 'opus' ? 'Opus' : 'Mute';
				const audioBtn = page.getByRole('button', { name: audioLabel, exact: true });
				if (await audioBtn.isDisabled()) {
					console.log(`  [SKIP] ${testCase.id} (${audioLabel} disabled by WebCodecs probe)`);
					results.push({
						status: 'SKIP',
						file: fileName,
						caseId: testCase.id,
						engine: 'ffmpeg',
						sourceSummary,
						reason: `${audioLabel} button disabled in UI (WebCodecs unavailable or unsupported)`
					});
					continue;
				}
				await audioBtn.click();

				const resLabel = testCase.resolution === 'auto' ? 'Auto' : testCase.resolution;
				const fpsLabel = testCase.fps === 'auto' ? 'Auto' : testCase.fps;
				await page
					.getByRole('group', { name: 'Max resolution' })
					.getByRole('button', { name: resLabel, exact: true })
					.click();
				await page
					.getByRole('group', { name: 'Frame rate' })
					.getByRole('button', { name: fpsLabel, exact: true })
					.click();

				const startedAt = Date.now();
				await page.locator('input[type="file"]').setInputFiles(filePath);

				const downloadBtn = page.getByRole('button', { name: 'Download', exact: true }).first();
				const errorLocator = page
					.locator(
						'text=/Compression failed|Could not compress|too large for browser memory|not supported/i'
					)
					.first();

				let outcome = 'timeout';
				try {
					outcome = await Promise.race([
						downloadBtn.waitFor({ state: 'visible', timeout: CASE_TIMEOUT_MS }).then(() => 'done'),
						errorLocator.waitFor({ state: 'visible', timeout: CASE_TIMEOUT_MS }).then(() => 'error')
					]);
				} catch {
					outcome = 'timeout';
				}

				const elapsedMs = Date.now() - startedAt;
				const engine =
					testCase.expectedEngine === 'ffmpeg' || fallbackTriggered ? 'ffmpeg' : 'webcodecs';

				if (outcome !== 'done') {
					const errText =
						outcome === 'error'
							? ((await errorLocator.textContent())?.trim() ?? 'Compression error')
							: `Timed out after ${CASE_TIMEOUT_MS / 1000}s`;
					console.log(
						`  [FAIL] ${testCase.id} (${engine}, ${(elapsedMs / 1000).toFixed(1)}s) -> ${errText}`
					);
					results.push({
						status: 'FAIL',
						file: fileName,
						caseId: testCase.id,
						engine,
						sourceSummary,
						error: errText,
						elapsedMs
					});
					if (outcome === 'timeout') {
						await page.goto(args.url, { waitUntil: 'networkidle' });
						await page.waitForTimeout(1000);
					}
					continue;
				}

				const outputPath = path.join(OUTPUTS_DIR, `${baseName}__${testCase.id}.mp4`);
				const [download] = await Promise.all([
					page.waitForEvent('download', { timeout: 15_000 }),
					downloadBtn.click()
				]);
				await download.saveAs(outputPath);

				const outputMeta = await probeMedia(outputPath);
				const outputSummary = `${outputMeta.width}x${outputMeta.height} ${outputMeta.fps}fps | ${outputMeta.videoCodec ?? '-'}/${outputMeta.audioCodec ?? 'none'} | ${formatBytes(outputMeta.sizeBytes)}`;
				const validation = validateResult(testCase, sourceMeta, outputMeta, targetBytes);
				const status = validation.passed ? 'PASS' : 'FAIL';

				console.log(
					`  [${status}] ${testCase.id} (${engine}, ${(elapsedMs / 1000).toFixed(1)}s) -> ${outputSummary}`
				);
				if (!validation.passed) {
					for (const c of validation.checks.filter((item) => !item.ok)) {
						console.log(`         x ${c.name}: ${c.detail}`);
					}
				}

				results.push({
					status,
					file: fileName,
					caseId: testCase.id,
					engine,
					sourceSummary,
					outputSummary,
					outputPath: path.relative(ROOT_DIR, outputPath),
					elapsedMs,
					checks: validation.checks
				});
			}
		}

		await context.close();
	} finally {
		await browser.close();
	}

	const summary = {
		total: results.length,
		passed: results.filter((r) => r.status === 'PASS').length,
		failed: results.filter((r) => r.status === 'FAIL').length,
		skipped: results.filter((r) => r.status === 'SKIP').length
	};

	const report = {
		generatedAt: new Date().toISOString(),
		url: args.url,
		refsDir: path.relative(ROOT_DIR, args.refsDir),
		summary,
		results
	};

	await fs.writeFile(REPORT_JSON_PATH, JSON.stringify(report, null, 2), 'utf8');
	await fs.writeFile(REPORT_HTML_PATH, renderHtmlReport(report), 'utf8');

	console.log('\n=== SUMMARY ===');
	console.log(
		`Total: ${summary.total} | PASS: ${summary.passed} | FAIL: ${summary.failed} | SKIP: ${summary.skipped}`
	);
	console.log(`JSON: ${path.relative(ROOT_DIR, REPORT_JSON_PATH)}`);
	console.log(`HTML: ${path.relative(ROOT_DIR, REPORT_HTML_PATH)}`);

	if (summary.failed > 0) {
		process.exitCode = 1;
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
});
