import { execFile } from 'node:child_process';
import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(currentDir, 'fixtures');
const outputsDir = join(currentDir, 'outputs');

const KB = 1_000;
const MB = 1_000_000;

const RESOLUTION_HEIGHT_MAP = {
	'1080p': 1080,
	'720p': 720,
	'480p': 480
};

const CASES = [
	{
		id: 'noisy-1080p-aac-2mb',
		title: 'Noisy action 1080p (AAC -> 2 MB)',
		note: 'Heavy synthetic noise + audio with tight 2 MB cap',
		fixture: 'noisy-action-1080p.mp4',
		targetBytes: 2 * MB,
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'noisy-1080p-opus-1mb',
		title: 'Noisy action 1080p (Opus -> 1 MB)',
		note: 'Extreme 1 MB cap triggering Opus + auto resolution/FPS',
		fixture: 'noisy-action-1080p.mp4',
		targetBytes: 1 * MB,
		options: { audioCodec: 'opus', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'noisy-1080p-mute-512k',
		title: 'Noisy action 1080p (Mute -> 512 KB)',
		note: 'Stress test with stripped audio and very low bitrate',
		fixture: 'noisy-action-1080p.mp4',
		targetBytes: 512 * KB,
		options: { audioCodec: 'mute', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'ui-1080p60-aac-1500k',
		title: 'Clean UI 1080p60 (AAC -> 1.5 MB)',
		note: 'High frame rate screen-like capture kept at crisp quality',
		fixture: 'clean-ui-1080p60.mp4',
		targetBytes: Math.round(1.5 * MB),
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'ui-720p30-manual-768k',
		title: 'Clean UI forced 720p / 30fps (768 KB)',
		note: 'Verifies manual resolution and FPS overrides',
		fixture: 'clean-ui-1080p60.mp4',
		targetBytes: 768 * KB,
		options: { audioCodec: 'opus', resolution: '720p', fps: '30' }
	},
	{
		id: 'vertical-phone-1mb',
		title: 'Vertical phone clip (1080x1920 -> 1 MB)',
		note: 'Portrait orientation scaling keeps aspect ratio intact',
		fixture: 'vertical-phone-1080x1920.mp4',
		targetBytes: 1 * MB,
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'silent-720p-1mb',
		title: 'Silent video (no audio track -> 1 MB)',
		note: 'Verifies optional audio mapping (-map 0:a:0?) does not fail',
		fixture: 'silent-clip-720p.mp4',
		targetBytes: 1 * MB,
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'gif-to-mp4-512k',
		title: 'Animated GIF -> MP4 (512 KB)',
		note: 'Converts GIF to H.264 MP4 with forced mute & yuv420p',
		fixture: 'animated-sample.gif',
		targetBytes: 512 * KB,
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	},
	{
		id: 'tiny-already-fits',
		title: 'Already fits (480x270 -> 1 MB)',
		note: 'Source is already below the 1 MB limit',
		fixture: 'tiny-already-fits.mp4',
		targetBytes: 1 * MB,
		options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' }
	}
];

function selectAudioBitrateBps(codec, totalBitrateBps) {
	if (codec === 'mute') return 0;
	if (codec === 'opus') {
		if (totalBitrateBps < 400_000) return 48_000;
		if (totalBitrateBps < 1_000_000) return 64_000;
		return 96_000;
	}
	if (totalBitrateBps < 450_000) return 64_000;
	if (totalBitrateBps < 1_200_000) return 96_000;
	return 128_000;
}

function computeVideoBudget(input) {
	const duration = Math.max(input.durationSeconds, 0.5);
	const safetyMargin = duration < 10 || input.targetBytes <= 5 * MB ? 0.85 : 0.9;
	const effectiveTargetBytes = Math.floor(input.targetBytes * safetyMargin);
	const totalBitrateBps = Math.floor((effectiveTargetBytes * 8) / duration);

	const audioBitrateBps = selectAudioBitrateBps(input.audioCodec, totalBitrateBps);
	const videoBitrateBps = Math.max(120_000, totalBitrateBps - audioBitrateBps);
	const maxrateBps = Math.floor(videoBitrateBps * 1.1);
	const bufsizeBps = Math.floor(videoBitrateBps * 2);

	const maxSourceDim = Math.max(input.sourceWidth, input.sourceHeight);
	let suggestedMaxHeight = null;
	let suggestedMaxFps = null;

	if (videoBitrateBps < 750_000 && maxSourceDim > 854) {
		suggestedMaxHeight = 480;
		suggestedMaxFps = 30;
	} else if (videoBitrateBps < 1_100_000 && maxSourceDim > 1280) {
		suggestedMaxHeight = 720;
		suggestedMaxFps = 30;
	} else if (videoBitrateBps < 2_200_000 && maxSourceDim > 1920) {
		suggestedMaxHeight = 1080;
	}

	return {
		safetyMargin,
		effectiveTargetBytes,
		totalBitrateBps,
		audioBitrateBps,
		videoBitrateBps,
		maxrateBps,
		bufsizeBps,
		suggestedMaxHeight,
		suggestedMaxFps
	};
}

function computeRetryBitrateBps(currentVideoBitrateBps, targetBytes, actualBytes) {
	if (actualBytes <= 0) return Math.floor(currentVideoBitrateBps * 0.85);
	return Math.max(80_000, Math.floor(currentVideoBitrateBps * (targetBytes / actualBytes) * 0.92));
}

function buildScaleFilter(maxHeight, sourceWidth, sourceHeight) {
	if (!maxHeight) return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
	const isPortrait = sourceHeight > sourceWidth && sourceWidth > 0;
	if (isPortrait) {
		return `scale='min(${maxHeight},iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
	}
	return `scale=-2:'min(${maxHeight},ih)',scale=trunc(iw/2)*2:trunc(ih/2)*2`;
}

function buildFfmpegArgs(
	inputPath,
	outputPath,
	targetBytes,
	probe,
	options,
	isGif,
	overrideVideoBitrateBps
) {
	const effectiveAudioCodec = isGif ? 'mute' : options.audioCodec;
	const budget = computeVideoBudget({
		targetBytes,
		durationSeconds: probe.durationSeconds,
		audioCodec: effectiveAudioCodec,
		sourceWidth: probe.width,
		sourceHeight: probe.height
	});

	const videoBitrateBps = overrideVideoBitrateBps ?? budget.videoBitrateBps;
	const maxrateBps = Math.floor(videoBitrateBps * 1.1);
	const bufsizeBps = Math.floor(videoBitrateBps * 2);

	const targetMaxHeight =
		options.resolution !== 'auto'
			? RESOLUTION_HEIGHT_MAP[options.resolution]
			: budget.suggestedMaxHeight;
	const targetFps = options.fps !== 'auto' ? Number(options.fps) : budget.suggestedMaxFps;

	const filters = [buildScaleFilter(targetMaxHeight, probe.width, probe.height)];
	if (targetFps) {
		filters.push(`fps=fps='min(source_fps,${targetFps})'`);
	}

	const args = ['-y', '-i', inputPath, '-map', '0:v:0'];
	if (effectiveAudioCodec === 'mute') {
		args.push('-an');
	} else {
		args.push('-map', '0:a:0?');
		if (effectiveAudioCodec === 'opus') {
			args.push('-c:a', 'libopus', '-b:a', `${budget.audioBitrateBps}`);
		} else {
			args.push('-c:a', 'aac', '-b:a', `${budget.audioBitrateBps}`);
		}
	}

	args.push(
		'-vf',
		filters.join(','),
		'-c:v',
		'libx264',
		'-preset',
		'veryfast',
		'-pix_fmt',
		'yuv420p',
		'-b:v',
		`${videoBitrateBps}`,
		'-maxrate',
		`${maxrateBps}`,
		'-bufsize',
		`${bufsizeBps}`,
		'-movflags',
		'+faststart',
		outputPath
	);

	return {
		args,
		videoBitrateBps,
		audioBitrateBps: budget.audioBitrateBps,
		audioCodec: effectiveAudioCodec,
		targetMaxHeight,
		targetFps
	};
}

function parseFrameRate(raw) {
	if (!raw || raw === '0/0') return null;
	const parts = raw.split('/');
	if (parts.length === 2) {
		const num = Number(parts[0]);
		const den = Number(parts[1]);
		if (den > 0) return Math.round((num / den) * 100) / 100;
	}
	const val = Number(raw);
	return Number.isFinite(val) ? val : null;
}

async function probeFile(filePath) {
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
	const videoStream = data.streams?.find((s) => s.codec_type === 'video');
	const audioStream = data.streams?.find((s) => s.codec_type === 'audio');
	const durationSeconds = Number(data.format?.duration ?? videoStream?.duration ?? 0);

	return {
		durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 4,
		width: Number(videoStream?.width ?? 0),
		height: Number(videoStream?.height ?? 0),
		videoCodec: videoStream?.codec_name ?? 'unknown',
		audioCodec: audioStream?.codec_name ?? 'none',
		fps: parseFrameRate(videoStream?.r_frame_rate)
	};
}

function formatBytes(bytes) {
	if (bytes < 1_000) return `${bytes} B`;
	const kb = bytes / 1_000;
	if (kb < 1_000) return `${kb.toFixed(1)} KB`;
	return `${(kb / 1_000).toFixed(2)} MB`;
}

function escapeHtml(value) {
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

async function runCase(testCase) {
	const sourcePath = join(fixturesDir, testCase.fixture);
	const sourceInfo = await stat(sourcePath);
	const sourceProbe = await probeFile(sourcePath);
	const isGif = testCase.fixture.toLowerCase().endsWith('.gif');

	const outFile = `${testCase.id}.mp4`;
	const outPath = join(outputsDir, outFile);

	const startedAt = performance.now();

	if (sourceInfo.size <= testCase.targetBytes && !isGif) {
		await copyFile(sourcePath, outPath);
		const elapsedMs = Math.round(performance.now() - startedAt);
		return {
			...testCase,
			isGif,
			outputFile: outFile,
			alreadyFits: true,
			passed: true,
			retried: false,
			sourceBytes: sourceInfo.size,
			outputBytes: sourceInfo.size,
			reductionPct: 0,
			sourceDims: `${sourceProbe.width}x${sourceProbe.height}`,
			outputDims: `${sourceProbe.width}x${sourceProbe.height}`,
			sourceFps: sourceProbe.fps,
			outputFps: sourceProbe.fps,
			durationSeconds: Number(sourceProbe.durationSeconds.toFixed(2)),
			outputVideoCodec: sourceProbe.videoCodec,
			outputAudioCodec: sourceProbe.audioCodec,
			videoBitrateKbps: null,
			audioBitrateKbps: null,
			elapsedMs,
			ffmpegCmd: 'skipped (already under target)'
		};
	}

	const plan = buildFfmpegArgs(
		sourcePath,
		outPath,
		testCase.targetBytes,
		sourceProbe,
		testCase.options,
		isGif
	);

	await execFileAsync('ffmpeg', plan.args);
	let outStat = await stat(outPath);
	let retried = false;
	let finalPlan = plan;

	if (outStat.size > testCase.targetBytes) {
		retried = true;
		finalPlan = buildFfmpegArgs(
			sourcePath,
			outPath,
			testCase.targetBytes,
			sourceProbe,
			testCase.options,
			isGif,
			computeRetryBitrateBps(plan.videoBitrateBps, testCase.targetBytes, outStat.size)
		);
		await execFileAsync('ffmpeg', finalPlan.args);
		outStat = await stat(outPath);
	}

	const elapsedMs = Math.round(performance.now() - startedAt);
	const outProbe = await probeFile(outPath);
	const reductionPct = Math.round(((sourceInfo.size - outStat.size) / sourceInfo.size) * 100);

	return {
		...testCase,
		isGif,
		outputFile: outFile,
		alreadyFits: false,
		passed: outStat.size <= testCase.targetBytes,
		retried,
		sourceBytes: sourceInfo.size,
		outputBytes: outStat.size,
		reductionPct,
		sourceDims: `${sourceProbe.width}x${sourceProbe.height}`,
		outputDims: `${outProbe.width}x${outProbe.height}`,
		sourceFps: sourceProbe.fps,
		outputFps: outProbe.fps,
		durationSeconds: Number(outProbe.durationSeconds.toFixed(2)),
		outputVideoCodec: outProbe.videoCodec,
		outputAudioCodec: outProbe.audioCodec,
		videoBitrateKbps: Math.round(finalPlan.videoBitrateBps / 1000),
		audioBitrateKbps: Math.round(finalPlan.audioBitrateBps / 1000),
		elapsedMs,
		ffmpegCmd: `ffmpeg ${finalPlan.args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`
	};
}

function buildHtmlReport(results) {
	const passedCount = results.filter((r) => r.passed).length;
	const onePassCount = results.filter((r) => r.passed && !r.retried && !r.alreadyFits).length;
	const encodedCount = results.filter((r) => !r.alreadyFits).length;
	const retryCount = results.filter((r) => r.retried).length;
	const avgReduction =
		encodedCount > 0
			? Math.round(
					results.filter((r) => !r.alreadyFits).reduce((sum, r) => sum + r.reductionPct, 0) /
						encodedCount
				)
			: 0;
	const totalTimeMs = results.reduce((sum, r) => sum + r.elapsedMs, 0);

	const cardsHtml = results
		.map((r) => {
			const badgeClass = r.alreadyFits
				? 'badge-neutral'
				: r.passed && !r.retried
					? 'badge-pass'
					: r.passed
						? 'badge-retry'
						: 'badge-fail';
			const badgeText = r.alreadyFits
				? 'ALREADY FITS'
				: r.passed && !r.retried
					? 'PASS (1-PASS)'
					: r.passed
						? 'PASS (RETRY)'
						: 'OVER LIMIT';

			const sourceMedia = r.isGif
				? `<img src="fixtures/${escapeHtml(r.fixture)}" alt="${escapeHtml(r.title)}" class="media" />`
				: `<video src="fixtures/${escapeHtml(r.fixture)}" controls muted playsinline preload="metadata" class="media vid-src" data-pair="${escapeHtml(r.id)}"></video>`;

			const outMedia = `<video src="outputs/${escapeHtml(r.outputFile)}" controls muted playsinline preload="metadata" class="media vid-out" data-pair="${escapeHtml(r.id)}"></video>`;

			const usagePct = Math.min(100, Math.round((r.outputBytes / r.targetBytes) * 100));

			return `
		<article class="card" id="case-${escapeHtml(r.id)}">
			<div class="card-head">
				<div>
					<h2>${escapeHtml(r.title)}</h2>
					<p class="note">${escapeHtml(r.note)}</p>
				</div>
				<span class="badge ${badgeClass}">${badgeText}</span>
			</div>

			<div class="metrics">
				<div class="metric"><span class="k">Size</span><span class="v">${formatBytes(r.sourceBytes)} &rarr; <strong>${formatBytes(r.outputBytes)}</strong> (${r.reductionPct >= 0 ? '-' : '+'}${Math.abs(r.reductionPct)}%)</span></div>
				<div class="metric"><span class="k">Target</span><span class="v">${formatBytes(r.targetBytes)} (${usagePct}% used)</span></div>
				<div class="metric"><span class="k">Resolution</span><span class="v">${escapeHtml(r.sourceDims)} &rarr; ${escapeHtml(r.outputDims)}</span></div>
				<div class="metric"><span class="k">FPS</span><span class="v">${r.sourceFps ?? '?'} &rarr; ${r.outputFps ?? '?'}</span></div>
				<div class="metric"><span class="k">Codecs</span><span class="v">${escapeHtml(r.outputVideoCodec)} / ${escapeHtml(r.outputAudioCodec)}</span></div>
				<div class="metric"><span class="k">Bitrate</span><span class="v">${r.videoBitrateKbps !== null ? `${r.videoBitrateKbps}k v / ${r.audioBitrateKbps}k a` : 'pass-through'}</span></div>
				<div class="metric"><span class="k">Duration</span><span class="v">${r.durationSeconds}s</span></div>
				<div class="metric"><span class="k">Time</span><span class="v">${r.elapsedMs} ms</span></div>
			</div>

			<div class="progress-track" title="${usagePct}% of target budget">
				<div class="progress-fill ${r.passed ? '' : 'over'}" style="width:${usagePct}%"></div>
			</div>

			<div class="pair-controls">
				<button type="button" class="btn-sync" data-action="play" data-pair="${escapeHtml(r.id)}">Play both</button>
				<button type="button" class="btn-sync" data-action="pause" data-pair="${escapeHtml(r.id)}">Pause both</button>
				<button type="button" class="btn-sync" data-action="restart" data-pair="${escapeHtml(r.id)}">Restart</button>
				<span class="sync-hint">${r.isGif ? 'GIF input compared against MP4 output' : 'Seeking either player syncs the other'}</span>
			</div>

			<div class="compare-grid">
				<div class="pane">
					<div class="pane-label">Original (${formatBytes(r.sourceBytes)} &middot; ${escapeHtml(r.sourceDims)})</div>
					${sourceMedia}
				</div>
				<div class="pane">
					<div class="pane-label">Compressed (${formatBytes(r.outputBytes)} &middot; ${escapeHtml(r.outputDims)})</div>
					${outMedia}
				</div>
			</div>

			<details class="cmd-details">
				<summary>FFmpeg command</summary>
				<pre>${escapeHtml(r.ffmpegCmd)}</pre>
			</details>
		</article>`;
		})
		.join('\n');

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>FitToLimit - Video Compression Benchmark</title>
<style>
	:root {
		--bg: #0f0f10;
		--surface: #171719;
		--surface-2: #1f1f23;
		--border: #2c2c32;
		--text: #f3f3f5;
		--muted: #9e9ea8;
		--pass: #22c55e;
		--retry: #f59e0b;
		--fail: #ef4444;
		--accent: #e4e4e7;
		--accent-text: #0f0f10;
	}
	:root.light {
		--bg: #f6f6f7;
		--surface: #ffffff;
		--surface-2: #f1f1f4;
		--border: #dddde3;
		--text: #151518;
		--muted: #5f5f6b;
		--pass: #16a34a;
		--retry: #d97706;
		--fail: #dc2626;
		--accent: #18181b;
		--accent-text: #ffffff;
	}
	* { box-sizing: border-box; }
	body {
		margin: 0;
		font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
		background: var(--bg);
		color: var(--text);
		line-height: 1.45;
	}
	.wrap { max-width: 1320px; margin: 0 auto; padding: 28px 20px 64px; }
	header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 24px; }
	h1 { margin: 0 0 4px; font-size: 24px; font-weight: 600; letter-spacing: -0.02em; }
	.subtitle { margin: 0; color: var(--muted); font-size: 14px; }
	.btn-theme {
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 8px;
		padding: 8px 14px;
		font-size: 13px;
		cursor: pointer;
	}
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 12px;
		margin-bottom: 28px;
	}
	.kpi {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 14px 16px;
	}
	.kpi .k { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
	.kpi .v { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
	.card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 12px;
		padding: 18px;
		margin-bottom: 20px;
	}
	.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
	.card-head h2 { margin: 0 0 2px; font-size: 17px; font-weight: 600; }
	.note { margin: 0; font-size: 13px; color: var(--muted); }
	.badge {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.04em;
		padding: 4px 10px;
		border-radius: 999px;
		white-space: nowrap;
		border: 1px solid transparent;
	}
	.badge-pass { color: var(--pass); border-color: color-mix(in srgb, var(--pass) 40%, transparent); background: color-mix(in srgb, var(--pass) 12%, transparent); }
	.badge-retry { color: var(--retry); border-color: color-mix(in srgb, var(--retry) 40%, transparent); background: color-mix(in srgb, var(--retry) 12%, transparent); }
	.badge-fail { color: var(--fail); border-color: color-mix(in srgb, var(--fail) 40%, transparent); background: color-mix(in srgb, var(--fail) 12%, transparent); }
	.badge-neutral { color: var(--muted); border-color: var(--border); background: var(--surface-2); }
	.metrics {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 8px 16px;
		margin-bottom: 12px;
		font-size: 13px;
	}
	.metric .k { color: var(--muted); margin-right: 6px; }
	.metric .v { font-variant-numeric: tabular-nums; }
	.progress-track {
		height: 6px;
		background: var(--surface-2);
		border-radius: 999px;
		overflow: hidden;
		margin-bottom: 14px;
	}
	.progress-fill { height: 100%; background: var(--pass); border-radius: 999px; }
	.progress-fill.over { background: var(--fail); }
	.pair-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
	.btn-sync {
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 7px;
		padding: 5px 12px;
		font-size: 12px;
		cursor: pointer;
	}
	.btn-sync:hover { background: var(--accent); color: var(--accent-text); }
	.sync-hint { font-size: 12px; color: var(--muted); margin-left: 4px; }
	.compare-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
	@media (max-width: 820px) { .compare-grid { grid-template-columns: 1fr; } }
	.pane { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
	.pane-label { padding: 8px 12px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; }
	.media { display: block; width: 100%; max-height: 440px; object-fit: contain; background: #000; }
	.cmd-details { margin-top: 12px; }
	.cmd-details summary { font-size: 12px; color: var(--muted); cursor: pointer; }
	.cmd-details pre {
		margin: 8px 0 0;
		padding: 10px 12px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		font-size: 11px;
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-all;
	}
</style>
</head>
<body>
<div class="wrap">
	<header>
		<div>
			<h1>FitToLimit &mdash; Video Compression Benchmark</h1>
			<p class="subtitle">Side-by-side comparison mirroring <code>size-budget.ts</code> and <code>command-builder.ts</code> (1-pass libx264 veryfast + VBV, decimal SI units).</p>
		</div>
		<button type="button" class="btn-theme" id="themeToggle">Toggle light/dark</button>
	</header>

	<section class="kpis">
		<div class="kpi"><span class="k">Passed under limit</span><span class="v">${passedCount} / ${results.length}</span></div>
		<div class="kpi"><span class="k">1-pass hit rate</span><span class="v">${onePassCount} / ${encodedCount}</span></div>
		<div class="kpi"><span class="k">Retries needed</span><span class="v">${retryCount}</span></div>
		<div class="kpi"><span class="k">Avg size reduction</span><span class="v">-${avgReduction}%</span></div>
		<div class="kpi"><span class="k">Total encode time</span><span class="v">${(totalTimeMs / 1000).toFixed(1)} s</span></div>
	</section>

	${cardsHtml}
</div>
<script>
	const root = document.documentElement;
	document.getElementById('themeToggle').addEventListener('click', () => {
		root.classList.toggle('light');
	});

	function getPair(pairId) {
		return Array.from(document.querySelectorAll('video[data-pair="' + pairId + '"]'));
	}

	document.querySelectorAll('.btn-sync').forEach((btn) => {
		btn.addEventListener('click', () => {
			const videos = getPair(btn.dataset.pair);
			const action = btn.dataset.action;
			if (action === 'play') videos.forEach((v) => v.play());
			if (action === 'pause') videos.forEach((v) => v.pause());
			if (action === 'restart') {
				videos.forEach((v) => {
					v.currentTime = 0;
					v.play();
				});
			}
		});
	});

	document.querySelectorAll('video[data-pair]').forEach((video) => {
		let syncing = false;
		video.addEventListener('seeked', () => {
			if (syncing) return;
			const others = getPair(video.dataset.pair).filter((v) => v !== video);
			others.forEach((other) => {
				if (Math.abs(other.currentTime - video.currentTime) > 0.15) {
					syncing = true;
					other.currentTime = video.currentTime;
					setTimeout(() => { syncing = false; }, 120);
				}
			});
		});
	});
</script>
</body>
</html>`;
}

async function main() {
	await rm(outputsDir, { recursive: true, force: true });
	await mkdir(outputsDir, { recursive: true });

	const results = [];
	for (const testCase of CASES) {
		const res = await runCase(testCase);
		results.push(res);
		const tag = res.alreadyFits
			? 'ALREADY_FITS'
			: res.passed && !res.retried
				? 'PASS 1-PASS'
				: res.passed
					? 'PASS RETRY'
					: 'OVER';
		console.log(
			`[${tag}] ${res.id}: ${formatBytes(res.sourceBytes)} -> ${formatBytes(res.outputBytes)} ` +
				`(target ${formatBytes(res.targetBytes)}, ${res.outputDims}, ${res.outputFps ?? '?'}fps, ` +
				`${res.outputVideoCodec}/${res.outputAudioCodec}, ${res.elapsedMs} ms)`
		);
	}

	await writeFile(join(currentDir, 'report.json'), JSON.stringify(results, null, 2), 'utf8');
	await writeFile(join(currentDir, 'report.html'), buildHtmlReport(results), 'utf8');

	const passed = results.filter((r) => r.passed).length;
	console.log(`\nSummary: ${passed}/${results.length} passed under limit.`);
	console.log(`Report: ${join(currentDir, 'report.html')}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
