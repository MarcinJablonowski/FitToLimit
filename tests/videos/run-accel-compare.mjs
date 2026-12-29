import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const execFileAsync = promisify(execFile);

const ROOT_DIR = process.cwd();
const APP_URL = 'http://localhost:5173/video-compressor';
const REFS_DIR = path.join(ROOT_DIR, 'tests', 'videos', 'refs');
const OUTPUTS_DIR = path.join(ROOT_DIR, 'tests', 'videos', 'outputs-compare');
const REPORT_JSON_PATH = path.join(ROOT_DIR, 'tests', 'videos', 'report-accel-compare.json');
const REPORT_HTML_PATH = path.join(ROOT_DIR, 'tests', 'videos', 'report-accel-compare.html');
const CASE_TIMEOUT_MS = 180_000;
const MAX_DURATION_SECONDS = 300;
const TARGET_MB = 10;

const MODES = [
	{
		id: 'webcodecs-gpu',
		label: 'WebCodecs (GPU / no-preference)',
		launchArgs: [],
		disableWebCodecs: false
	},
	{
		id: 'webcodecs-cpu',
		label: 'WebCodecs (CPU / software only)',
		launchArgs: [
			'--disable-accelerated-video-decode',
			'--disable-accelerated-video-encode',
			'--disable-gpu-sandbox',
			'--disable-gpu'
		],
		disableWebCodecs: false
	},
	{
		id: 'ffmpeg-wasm-cpu',
		label: 'FFmpeg WASM (CPU fallback)',
		launchArgs: [],
		disableWebCodecs: true
	}
];

function startTelemetrySampler() {
	const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
	$ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
	$cpu = 0
	$gpuDec = 0
	$gpuEnc = 0
	$c = Get-Counter '\\Processor(_Total)\\% Processor Time','\\GPU Engine(*engtype_videodecode*)\\Utilization Percentage','\\GPU Engine(*engtype_videoencode*)\\Utilization Percentage'
	if ($c) {
		foreach ($s in $c.CounterSamples) {
			if ($s.Path -match 'processor\\(_total\\)') {
				$cpu = [double]$s.CookedValue
			} elseif ($s.InstanceName -match 'engtype_videodecode') {
				$gpuDec += [double]$s.CookedValue
			} elseif ($s.InstanceName -match 'engtype_videoencode') {
				$gpuEnc += [double]$s.CookedValue
			}
		}
	}
	$threads = 0
	$chromeProcs = Get-Process chrome
	foreach ($p in $chromeProcs) {
		$threads += $p.Threads.Count
	}
	$line = @{ ts = $ts; cpu = [math]::Round($cpu, 1); threads = $threads; dec = [math]::Round($gpuDec, 1); enc = [math]::Round($gpuEnc, 1) } | ConvertTo-Json -Compress
	[Console]::Out.WriteLine($line)
	[Console]::Out.Flush()
	Start-Sleep -Milliseconds 150
}
`;

	const child = spawn(
		'powershell.exe',
		['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
		{ stdio: ['ignore', 'pipe', 'ignore'] }
	);

	const samples = [];
	let buffer = '';

	child.stdout.on('data', (chunk) => {
		buffer += chunk.toString('utf8');
		const lines = buffer.split(/\r?\n/);
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			try {
				samples.push(JSON.parse(trimmed));
			} catch {
				void 0;
			}
		}
	});

	return {
		samples,
		slice(startTs, endTs) {
			const win = samples.filter((s) => s.ts >= startTs - 400 && s.ts <= endTs + 400);
			const active = win.length > 0 ? win : samples.slice(-2);
			if (active.length === 0) {
				return {
					count: 0,
					cpuAvg: 0,
					cpuMax: 0,
					decAvg: 0,
					decMax: 0,
					encAvg: 0,
					encMax: 0,
					threadsAvg: 0,
					threadsMax: 0
				};
			}
			const avg = (arr) => Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;
			const max = (arr) => Math.round(Math.max(...arr) * 10) / 10;
			const cpus = active.map((s) => s.cpu);
			const decs = active.map((s) => s.dec);
			const encs = active.map((s) => s.enc);
			const thrs = active.map((s) => s.threads);
			return {
				count: active.length,
				cpuAvg: avg(cpus),
				cpuMax: max(cpus),
				decAvg: avg(decs),
				decMax: max(decs),
				encAvg: avg(encs),
				encMax: max(encs),
				threadsAvg: Math.round(avg(thrs)),
				threadsMax: max(thrs)
			};
		},
		stop() {
			try {
				child.kill();
			} catch {
				void 0;
			}
		}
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
	const videoStream = streams.find((s) => s.codec_type === 'video');
	const audioStream = streams.find((s) => s.codec_type === 'audio');
	const stat = await fs.stat(filePath);
	const duration = Number(data.format?.duration ?? videoStream?.duration ?? 0);

	return {
		sizeBytes: stat.size,
		durationSeconds: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
		width: Number(videoStream?.width ?? 0),
		height: Number(videoStream?.height ?? 0),
		videoCodec: videoStream?.codec_name ?? null,
		audioCodec: audioStream?.codec_name ?? null
	};
}

function formatBytes(bytes) {
	return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function sanitizeBaseName(fileName) {
	const dot = fileName.lastIndexOf('.');
	const base = dot > 0 ? fileName.slice(0, dot) : fileName;
	return base.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function fmtTel(t) {
	if (!t || t.count === 0) return 'no telemetry';
	return `CPU ${t.cpuAvg}/${t.cpuMax}% | Dec ${t.decAvg}/${t.decMax}% | Enc ${t.encAvg}/${t.encMax}% | Thr ${t.threadsAvg}/${t.threadsMax} (n=${t.count})`;
}

async function runMode(mode, filesMeta) {
	console.log(`\n=== Mode: ${mode.label} ===`);
	const sampler = startTelemetrySampler();
	const browser = await chromium.launch({
		channel: 'chrome',
		headless: true,
		args: mode.launchArgs
	});

	const results = [];

	try {
		const context = await browser.newContext({ acceptDownloads: true });
		const page = await context.newPage();

		if (mode.disableWebCodecs) {
			await page.addInitScript(() => {
				try {
					Object.defineProperty(window, 'VideoEncoder', { value: undefined, configurable: true });
					Object.defineProperty(window, 'VideoDecoder', { value: undefined, configurable: true });
				} catch {
					void 0;
				}
			});
		}

		let fallbackSeen = false;
		page.on('console', (msg) => {
			const text = msg.text();
			if (
				text.includes('WebCodecs unavailable') ||
				text.includes('WebCodecs engine failed, falling back')
			) {
				fallbackSeen = true;
			}
		});

		await page.goto(APP_URL, { waitUntil: 'networkidle' });
		await page.waitForTimeout(2000);

		await page.getByRole('radio', { name: `${TARGET_MB} MB`, exact: true }).click();
		await page.getByRole('button', { name: 'AAC', exact: true }).click();
		await page
			.getByRole('group', { name: 'Max resolution' })
			.getByRole('button', { name: 'Auto', exact: true })
			.click();
		await page
			.getByRole('group', { name: 'Frame rate' })
			.getByRole('button', { name: 'Auto', exact: true })
			.click();

		for (const item of filesMeta) {
			fallbackSeen = false;

			const clearBtn = page.getByRole('button', { name: 'Clear list', exact: true });
			if ((await clearBtn.isVisible()) && (await clearBtn.isEnabled())) {
				await clearBtn.click();
			}

			const startedAt = Date.now();
			await page.locator('input[type="file"]').setInputFiles(item.filePath);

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

			const endedAt = Date.now();
			const elapsedMs = endedAt - startedAt;
			const telemetry = sampler ? sampler.slice(startedAt, endedAt) : null;

			if (outcome !== 'done') {
				const errText =
					outcome === 'error'
						? ((await errorLocator.textContent())?.trim() ?? 'Error')
						: `Timed out after ${CASE_TIMEOUT_MS / 1000}s`;
				console.log(
					`  [FAIL] ${item.fileName} (${(elapsedMs / 1000).toFixed(2)}s) -> ${errText} | ${fmtTel(telemetry)}`
				);
				results.push({
					file: item.fileName,
					modeId: mode.id,
					status: 'FAIL',
					elapsedMs,
					error: errText,
					fallbackSeen,
					telemetry
				});
				if (outcome === 'timeout') {
					await page.goto(APP_URL, { waitUntil: 'networkidle' });
					await page.waitForTimeout(800);
					await page.getByRole('radio', { name: `${TARGET_MB} MB`, exact: true }).click();
				}
				continue;
			}

			const outPath = path.join(OUTPUTS_DIR, `${sanitizeBaseName(item.fileName)}__${mode.id}.mp4`);
			const [download] = await Promise.all([
				page.waitForEvent('download', { timeout: 15_000 }),
				downloadBtn.click()
			]);
			await download.saveAs(outPath);
			const outMeta = await probeMedia(outPath);

			const actualEngine = fallbackSeen || mode.disableWebCodecs ? 'ffmpeg' : 'webcodecs';
			console.log(
				`  [PASS] ${item.fileName}: ${(elapsedMs / 1000).toFixed(2)}s | ${outMeta.width}x${outMeta.height} | ${formatBytes(outMeta.sizeBytes)} | ${fmtTel(telemetry)}`
			);

			results.push({
				file: item.fileName,
				modeId: mode.id,
				status: 'PASS',
				elapsedMs,
				outputBytes: outMeta.sizeBytes,
				outputDims: `${outMeta.width}x${outMeta.height}`,
				outputCodec: `${outMeta.videoCodec ?? '-'}/${outMeta.audioCodec ?? 'none'}`,
				actualEngine,
				fallbackSeen,
				telemetry
			});
		}

		await context.close();
	} finally {
		sampler?.stop();
		await browser.close();
	}

	return results;
}

function renderHtml(report) {
	const esc = (v) =>
		String(v ?? '')
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;');

	const rows = report.comparison
		.map((row) => {
			const gpu = row.modes['webcodecs-gpu'];
			const cpu = row.modes['webcodecs-cpu'];
			const ff = row.modes['ffmpeg-wasm-cpu'];
			const fmt = (entry) => {
				if (!entry) return '-';
				if (entry.status !== 'PASS') return `<span class="fail">FAIL (${esc(entry.error)})</span>`;
				const t = entry.telemetry;
				const telHtml =
					t && t.count > 0
						? `<div class="tel">CPU: ${t.cpuAvg}% (peak ${t.cpuMax}%)<br>GPU Dec: ${t.decAvg}% (peak ${t.decMax}%)<br>GPU Enc: ${t.encAvg}% (peak ${t.encMax}%)<br>Threads: ${t.threadsAvg} (peak ${t.threadsMax})</div>`
						: '<div class="tel">no telemetry</div>';
				return `<strong>${(entry.elapsedMs / 1000).toFixed(2)}s</strong><br><small>${esc(entry.outputDims)} • ${formatBytes(entry.outputBytes)}</small>${telHtml}`;
			};
			const speedup = (base, target) => {
				if (!base || !target || base.status !== 'PASS' || target.status !== 'PASS') return '';
				const ratio = target.elapsedMs / base.elapsedMs;
				return `<div class="muted">${ratio.toFixed(1)}× slower than GPU</div>`;
			};

			return `
				<tr>
					<td><strong>${esc(row.file)}</strong><br><small>${esc(row.sourceSummary)}</small></td>
					<td>${fmt(gpu)}</td>
					<td>${fmt(cpu)}${speedup(gpu, cpu)}</td>
					<td>${fmt(ff)}${speedup(gpu, ff)}</td>
				</tr>`;
		})
		.join('\n');

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FitToLimit GPU vs CPU vs FFmpeg Telemetry Benchmark</title>
<style>
	body { font-family: system-ui, sans-serif; background: #121212; color: #ececec; margin: 0; padding: 24px; }
	h1 { margin: 0 0 6px; font-size: 22px; }
	.meta { color: #a0a0a0; margin-bottom: 20px; font-size: 13px; }
	table { width: 100%; border-collapse: collapse; background: #1b1b1b; border: 1px solid #2e2e2e; font-size: 13px; }
	th, td { padding: 12px 14px; border-bottom: 1px solid #2b2b2b; text-align: left; vertical-align: top; }
	th { background: #222; color: #bdbdbd; font-weight: 600; }
	small { color: #9a9a9a; }
	.tel { margin-top: 6px; font-size: 11px; color: #b8c4d4; line-height: 1.45; font-family: ui-monospace, monospace; }
	.muted { margin-top: 6px; color: #7ef2ab; font-weight: 600; font-size: 11px; }
	.fail { color: #ff8e8e; }
</style>
</head>
<body>
	<h1>FitToLimit — GPU vs CPU (software) vs FFmpeg WASM + Telemetry</h1>
	<div class="meta">Generated: ${esc(report.generatedAt)} | Target: ${TARGET_MB} MB | Preset: AAC / Auto / Auto</div>
	<table>
		<thead>
			<tr>
				<th>Video</th>
				<th>WebCodecs GPU</th>
				<th>WebCodecs CPU (software)</th>
				<th>FFmpeg WASM (CPU fallback)</th>
			</tr>
		</thead>
		<tbody>${rows}</tbody>
	</table>
</body>
</html>`;
}

async function main() {
	await fs.mkdir(OUTPUTS_DIR, { recursive: true });

	const entries = await fs.readdir(REFS_DIR, { withFileTypes: true });
	const mp4Files = entries
		.filter(
			(e) =>
				e.isFile() && ['.mp4', '.mov', '.mkv', '.webm'].includes(path.extname(e.name).toLowerCase())
		)
		.map((e) => path.join(REFS_DIR, e.name))
		.sort();

	const filesMeta = [];
	for (const filePath of mp4Files) {
		const meta = await probeMedia(filePath);
		if (meta.durationSeconds > MAX_DURATION_SECONDS) {
			console.log(`Skipping long clip: ${path.basename(filePath)} (${meta.durationSeconds}s)`);
			continue;
		}
		filesMeta.push({
			fileName: path.basename(filePath),
			filePath,
			meta,
			sourceSummary: `${meta.width}x${meta.height} • ${meta.durationSeconds}s • ${formatBytes(meta.sizeBytes)}`
		});
	}

	const allResults = [];
	for (const mode of MODES) {
		const res = await runMode(mode, filesMeta);
		allResults.push(...res);
	}

	const comparison = filesMeta.map((item) => {
		const modesMap = {};
		for (const mode of MODES) {
			modesMap[mode.id] =
				allResults.find((r) => r.file === item.fileName && r.modeId === mode.id) ?? null;
		}
		return {
			file: item.fileName,
			sourceSummary: item.sourceSummary,
			modes: modesMap
		};
	});

	const report = {
		generatedAt: new Date().toISOString(),
		targetMb: TARGET_MB,
		comparison
	};

	await fs.writeFile(REPORT_JSON_PATH, JSON.stringify(report, null, 2), 'utf8');
	await fs.writeFile(REPORT_HTML_PATH, renderHtml(report), 'utf8');

	console.log('\n=== DONE ===');
	console.log(`JSON: ${path.relative(ROOT_DIR, REPORT_JSON_PATH)}`);
	console.log(`HTML: ${path.relative(ROOT_DIR, REPORT_HTML_PATH)}`);
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : String(err));
	process.exit(1);
});
