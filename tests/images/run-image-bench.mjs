import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	initCodecs,
	jpegDecode,
	jpegEncode,
	oxipngOptimise,
	pngDecode,
	resize,
	webpDecode,
	webpEncode
} from './node-codecs.mjs';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(currentDir, 'fixtures');
const outputsDir = join(currentDir, 'outputs');

const KB = 1_000;
const MIN_DIMENSION = 320;
const RESIZE_STEP = 0.85;
const MAX_RESIZE_PASSES = 8;
const SAFETY_RATIO = 0.96;

const CASES = [
	{
		id: 'noisy-jpg-500k',
		title: 'Noisy photo (JPG -> 500 KB)',
		note: 'Heavy grain + gradient, keeps original JPG format',
		fixture: 'noisy-photo-2400x1600.jpg',
		inputFormat: 'jpeg',
		requestedFormat: 'original',
		targetBytes: 500 * KB,
		maxSize: 'auto'
	},
	{
		id: 'noisy-webp-200k',
		title: 'Noisy photo (WebP -> 200 KB)',
		note: 'Aggressive budget testing quality binary search + WebP',
		fixture: 'noisy-photo-2400x1600.jpg',
		inputFormat: 'jpeg',
		requestedFormat: 'webp',
		targetBytes: 200 * KB,
		maxSize: 'auto'
	},
	{
		id: 'noisy-webp-80k',
		title: 'Noisy photo (extreme 80 KB)',
		note: 'Forces automatic downscaling below full resolution',
		fixture: 'noisy-photo-2400x1600.jpg',
		inputFormat: 'jpeg',
		requestedFormat: 'webp',
		targetBytes: 80 * KB,
		maxSize: 'auto'
	},
	{
		id: 'ui-png-original',
		title: 'Sharp UI capture (PNG lossless)',
		note: 'Crisp edges and grid lines with oxipng lossless pass',
		fixture: 'sharp-ui-1920x1080.png',
		inputFormat: 'png',
		requestedFormat: 'original',
		targetBytes: 150 * KB,
		maxSize: 'auto'
	},
	{
		id: 'ui-webp-60k',
		title: 'Sharp UI capture (WebP -> 60 KB)',
		note: 'Sharp text-like edges compressed with lossy WebP',
		fixture: 'sharp-ui-1920x1080.png',
		inputFormat: 'png',
		requestedFormat: 'webp',
		targetBytes: 60 * KB,
		maxSize: 'auto'
	},
	{
		id: 'alpha-png-100k',
		title: 'Transparent graphic (PNG alpha)',
		note: 'Verifies alpha channel preservation on lossless PNG',
		fixture: 'alpha-logo-1200x1200.png',
		inputFormat: 'png',
		requestedFormat: 'original',
		targetBytes: 100 * KB,
		maxSize: 'auto'
	},
	{
		id: 'alpha-webp-40k',
		title: 'Transparent graphic (WebP -> 40 KB)',
		note: 'Verifies alpha preservation + tight WebP target',
		fixture: 'alpha-logo-1200x1200.png',
		inputFormat: 'png',
		requestedFormat: 'webp',
		targetBytes: 40 * KB,
		maxSize: 'auto'
	},
	{
		id: 'panorama-jpg-150k',
		title: 'Ultra-wide panorama (3600x480)',
		note: 'Extreme horizontal aspect ratio under tight JPG cap',
		fixture: 'ultra-wide-3600x480.jpg',
		inputFormat: 'jpeg',
		requestedFormat: 'jpg',
		targetBytes: 150 * KB,
		maxSize: 'auto'
	},
	{
		id: 'tall-webp-100k',
		title: 'Tall mobile capture (480x3200)',
		note: 'Extreme vertical aspect ratio converted to WebP',
		fixture: 'tall-mobile-480x3200.png',
		inputFormat: 'png',
		requestedFormat: 'webp',
		targetBytes: 100 * KB,
		maxSize: 'auto'
	},
	{
		id: 'tiny-already-fits',
		title: 'Already fits (400x300)',
		note: 'Source is already below the 500 KB target cap',
		fixture: 'tiny-already-fits-400x300.jpg',
		inputFormat: 'jpeg',
		requestedFormat: 'original',
		targetBytes: 500 * KB,
		maxSize: 'auto'
	}
];

function resolveOutputFormat(inputFormat, requestedFormat) {
	if (requestedFormat === 'jpg') return 'jpeg';
	if (requestedFormat === 'webp') return 'webp';
	return inputFormat;
}

function formatExtension(format) {
	if (format === 'png') return '.png';
	if (format === 'webp') return '.webp';
	return '.jpg';
}

function formatBytes(bytes) {
	if (bytes < 1_000) return `${bytes} B`;
	const kb = bytes / 1_000;
	if (kb < 1_000) return `${kb.toFixed(1)} KB`;
	return `${(kb / 1_000).toFixed(2)} MB`;
}

async function decodeImage(arrayBuffer, inputFormat) {
	if (inputFormat === 'jpeg') return jpegDecode(arrayBuffer);
	if (inputFormat === 'png') return pngDecode(arrayBuffer);
	return webpDecode(arrayBuffer);
}

async function encodeImage(imageData, outputFormat, quality) {
	if (outputFormat === 'jpeg') return jpegEncode(imageData, { quality });
	if (outputFormat === 'webp') return webpEncode(imageData, { quality });
	return oxipngOptimise(imageData, { level: 2 });
}

async function resizeToMaxSide(imageData, maxSide) {
	const currentMax = Math.max(imageData.width, imageData.height);
	if (currentMax <= maxSide) return imageData;
	const scale = maxSide / currentMax;
	const width = Math.max(1, Math.round(imageData.width * scale));
	const height = Math.max(1, Math.round(imageData.height * scale));
	return resize(imageData, { width, height });
}

async function runCase(testCase) {
	const sourcePath = join(fixturesDir, testCase.fixture);
	const rawBuffer = await readFile(sourcePath);
	const sourceArrayBuffer = rawBuffer.buffer.slice(
		rawBuffer.byteOffset,
		rawBuffer.byteOffset + rawBuffer.byteLength
	);

	const outputFormat = resolveOutputFormat(testCase.inputFormat, testCase.requestedFormat);
	const outFile = `${testCase.id}${formatExtension(outputFormat)}`;
	const outPath = join(outputsDir, outFile);

	const startedAt = performance.now();
	const decoded = await decodeImage(sourceArrayBuffer, testCase.inputFormat);

	if (rawBuffer.byteLength <= testCase.targetBytes) {
		await writeFile(outPath, rawBuffer);
		const elapsedMs = Math.round(performance.now() - startedAt);
		return {
			...testCase,
			outputFormat,
			outputFile: outFile,
			alreadyFits: true,
			passed: true,
			sourceBytes: rawBuffer.byteLength,
			outputBytes: rawBuffer.byteLength,
			reductionPct: 0,
			sourceDims: `${decoded.width}x${decoded.height}`,
			outputDims: `${decoded.width}x${decoded.height}`,
			finalQuality: null,
			resizePasses: 0,
			elapsedMs
		};
	}

	const effectiveTarget = Math.max(1_000, Math.floor(testCase.targetBytes * SAFETY_RATIO));
	let currentData = decoded;
	if (testCase.maxSize !== 'auto') {
		currentData = await resizeToMaxSide(currentData, Number(testCase.maxSize));
	}

	let bestBuffer = null;
	let bestDims = `${currentData.width}x${currentData.height}`;
	let bestQuality = null;
	let resizePassesUsed = 0;

	if (outputFormat === 'png') {
		let smallest = null;
		for (let pass = 0; pass <= MAX_RESIZE_PASSES; pass++) {
			const encoded = await encodeImage(currentData, 'png', 100);
			if (!smallest || encoded.byteLength < smallest.byteLength) {
				smallest = encoded;
				bestDims = `${currentData.width}x${currentData.height}`;
				resizePassesUsed = pass;
			}
			if (encoded.byteLength <= effectiveTarget) {
				bestBuffer = encoded;
				bestDims = `${currentData.width}x${currentData.height}`;
				resizePassesUsed = pass;
				break;
			}
			const currentMax = Math.max(currentData.width, currentData.height);
			const nextMax = Math.round(currentMax * RESIZE_STEP);
			if (nextMax < MIN_DIMENSION || nextMax >= currentMax) break;
			currentData = await resizeToMaxSide(currentData, nextMax);
		}
		if (!bestBuffer) bestBuffer = smallest;
	} else {
		let smallest = null;
		let smallestDims = bestDims;
		let smallestQuality = null;
		let smallestPass = 0;

		for (let pass = 0; pass <= MAX_RESIZE_PASSES; pass++) {
			let low = pass === 0 ? 25 : 35;
			let high = pass === 0 ? 95 : 85;
			const iterations = pass === 0 ? 6 : 5;

			const floorEncoded = await encodeImage(currentData, outputFormat, low);
			if (!smallest || floorEncoded.byteLength < smallest.byteLength) {
				smallest = floorEncoded;
				smallestDims = `${currentData.width}x${currentData.height}`;
				smallestQuality = low;
				smallestPass = pass;
			}

			if (floorEncoded.byteLength <= effectiveTarget) {
				let bestUnderTarget = floorEncoded;
				let bestUnderQuality = low;
				low = low + 1;

				for (let step = 0; step < iterations - 1 && low <= high; step++) {
					const quality = Math.round((low + high) / 2);
					const encoded = await encodeImage(currentData, outputFormat, quality);

					if (encoded.byteLength <= effectiveTarget) {
						bestUnderTarget = encoded;
						bestUnderQuality = quality;
						low = quality + 1;
					} else {
						high = quality - 1;
					}
				}

				bestBuffer = bestUnderTarget;
				bestDims = `${currentData.width}x${currentData.height}`;
				bestQuality = bestUnderQuality;
				resizePassesUsed = pass;
				break;
			}

			const currentMax = Math.max(currentData.width, currentData.height);
			const nextMax = Math.round(currentMax * RESIZE_STEP);
			if (nextMax < MIN_DIMENSION || nextMax >= currentMax) break;
			currentData = await resizeToMaxSide(currentData, nextMax);
		}

		if (!bestBuffer) {
			bestBuffer = smallest;
			bestDims = smallestDims;
			bestQuality = smallestQuality;
			resizePassesUsed = smallestPass;
		}
	}

	const elapsedMs = Math.round(performance.now() - startedAt);
	await writeFile(outPath, Buffer.from(bestBuffer));

	const outputBytes = bestBuffer.byteLength;
	const reductionPct = Number(
		(((rawBuffer.byteLength - outputBytes) / rawBuffer.byteLength) * 100).toFixed(1)
	);

	return {
		...testCase,
		outputFormat,
		outputFile: outFile,
		alreadyFits: false,
		passed: outputBytes <= testCase.targetBytes,
		sourceBytes: rawBuffer.byteLength,
		outputBytes,
		reductionPct,
		sourceDims: `${decoded.width}x${decoded.height}`,
		outputDims: bestDims,
		finalQuality: bestQuality,
		resizePasses: resizePassesUsed,
		elapsedMs
	};
}

function buildHtml(results) {
	const dataJson = JSON.stringify(results);
	return `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>FitToLimit — Image Compression Visual Benchmark</title>
<style>
  :root {
    --bg: #ffffff;
    --surface: #faf9f7;
    --surface-high: #eeede9;
    --border: #e6e4df;
    --text: #111110;
    --muted: #6b6a66;
    --ok: #15803d;
    --ok-bg: #dcfce7;
    --fail: #b91c1c;
    --fail-bg: #fee2e2;
    --checker-a: #e5e4e0;
    --checker-b: #f5f4f0;
  }
  html.dark {
    --bg: #111111;
    --surface: #171717;
    --surface-high: #222222;
    --border: #262626;
    --text: #f5f5f5;
    --muted: #949494;
    --ok: #4ade80;
    --ok-bg: #052e16;
    --fail: #f87171;
    --fail-bg: #450a0a;
    --checker-a: #242424;
    --checker-b: #1a1a1a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 32px 24px 72px; }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 24px;
    border-bottom: 1px solid var(--border);
  }
  h1 { margin: 0 0 4px; font-size: 28px; font-weight: 600; letter-spacing: -0.5px; }
  .sub { margin: 0; color: var(--muted); font-size: 14px; }
  button {
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    padding: 8px 14px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
  }
  button.active {
    background: var(--text);
    color: var(--bg);
    border-color: var(--text);
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
    margin: 24px 0;
  }
  .kpi {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px;
  }
  .kpi-label { font-size: 12px; color: var(--muted); }
  .kpi-val { font-size: 22px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    margin-bottom: 40px;
    font-variant-numeric: tabular-nums;
  }
  th, td {
    text-align: left;
    padding: 11px 10px;
    border-bottom: 1px solid var(--border);
  }
  th { color: var(--muted); font-weight: 500; font-size: 12px; }
  tbody tr:hover { background: var(--surface); cursor: pointer; }
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }
  .badge.ok { color: var(--ok); background: var(--ok-bg); }
  .badge.fail { color: var(--fail); background: var(--fail-bg); }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px;
    margin-bottom: 24px;
  }
  .card-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 14px;
  }
  .card-title { font-size: 17px; font-weight: 600; margin: 0; }
  .card-note { font-size: 13px; color: var(--muted); margin: 2px 0 0; }
  .meta-row {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--muted);
    margin-bottom: 14px;
    font-variant-numeric: tabular-nums;
  }
  .meta-row strong { color: var(--text); font-weight: 500; }
  .controls { display: flex; gap: 8px; }
  .checker {
    background-image:
      linear-gradient(45deg, var(--checker-a) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker-a) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker-a) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker-a) 75%);
    background-size: 20px 20px;
    background-position: 0 0, 0 10px, 10px -10px, -10px 0;
    background-color: var(--checker-b);
  }
  .split-stage {
    position: relative;
    overflow: hidden;
    border-radius: 8px;
    border: 1px solid var(--border);
    user-select: none;
    max-height: 540px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .split-stage img {
    display: block;
    width: 100%;
    max-height: 540px;
    object-fit: contain;
    pointer-events: none;
  }
  .split-overlay {
    position: absolute;
    inset: 0;
    overflow: hidden;
    clip-path: inset(0 50% 0 0);
  }
  .split-overlay img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .split-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 2px;
    background: #ffffff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }
  .split-range {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: ew-resize;
    margin: 0;
  }
  .tag-left, .tag-right {
    position: absolute;
    top: 10px;
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(17, 17, 17, 0.78);
    color: #ffffff;
    pointer-events: none;
  }
  .tag-left { left: 10px; }
  .tag-right { right: 10px; }
  .sbs-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .sbs-box {
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
  }
  .sbs-label {
    padding: 6px 10px;
    font-size: 12px;
    color: var(--muted);
    background: var(--surface-high);
    border-bottom: 1px solid var(--border);
  }
  .sbs-box img { display: block; width: 100%; max-height: 460px; object-fit: contain; }
  .sbs-box.zoomed { overflow: auto; max-height: 520px; }
  .sbs-box.zoomed img { width: auto; max-width: none; max-height: none; }
  @media (max-width: 720px) {
    .sbs-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>FitToLimit — Image Benchmark</h1>
      <p class="sub">Visual comparison of edge cases compressed by the exact jSquash CPU WASM strategy.</p>
    </div>
    <button id="themeBtn" type="button">Light mode</button>
  </header>

  <section class="kpis" id="kpis"></section>

  <table>
    <thead>
      <tr>
        <th>Case</th>
        <th>Format</th>
        <th>Source</th>
        <th>Target</th>
        <th>Output</th>
        <th>Reduction</th>
        <th>Dimensions</th>
        <th>Quality</th>
        <th>Time</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody id="summaryBody"></tbody>
  </table>

  <div id="cards"></div>
</div>

<script>
const results = ${dataJson};

function fmt(bytes) {
  if (bytes < 1000) return bytes + ' B';
  const kb = bytes / 1000;
  if (kb < 1000) return kb.toFixed(1) + ' KB';
  return (kb / 1000).toFixed(2) + ' MB';
}

const themeBtn = document.getElementById('themeBtn');
themeBtn.addEventListener('click', () => {
  const isDark = document.documentElement.classList.toggle('dark');
  themeBtn.textContent = isDark ? 'Light mode' : 'Dark mode';
});

const passed = results.filter((r) => r.passed).length;
const totalMs = results.reduce((sum, r) => sum + r.elapsedMs, 0);
const compressed = results.filter((r) => !r.alreadyFits);
const avgReduction = compressed.length
  ? (compressed.reduce((sum, r) => sum + r.reductionPct, 0) / compressed.length).toFixed(1)
  : '0.0';

document.getElementById('kpis').innerHTML = [
  ['Passed under limit', passed + ' / ' + results.length],
  ['Total time', (totalMs / 1000).toFixed(2) + ' s'],
  ['Avg reduction', avgReduction + '%'],
  ['Resized cases', results.filter((r) => r.resizePasses > 0).length + ' / ' + results.length]
].map(([label, val]) =>
  '<div class="kpi"><div class="kpi-label">' + label + '</div><div class="kpi-val">' + val + '</div></div>'
).join('');

const summaryBody = document.getElementById('summaryBody');
const cardsRoot = document.getElementById('cards');

results.forEach((r) => {
  const tr = document.createElement('tr');
  const statusBadge = r.alreadyFits
    ? '<span class="badge ok">ALREADY FITS</span>'
    : r.passed
      ? '<span class="badge ok">PASS</span>'
      : '<span class="badge fail">OVER</span>';
  tr.innerHTML =
    '<td>' + r.title + '</td>' +
    '<td>' + r.inputFormat + ' -> ' + r.outputFormat + '</td>' +
    '<td>' + fmt(r.sourceBytes) + '</td>' +
    '<td>' + fmt(r.targetBytes) + '</td>' +
    '<td><strong>' + fmt(r.outputBytes) + '</strong></td>' +
    '<td>-' + r.reductionPct + '%</td>' +
    '<td>' + r.sourceDims + ' -> ' + r.outputDims + '</td>' +
    '<td>' + (r.finalQuality === null ? 'lossless' : 'q' + r.finalQuality) + '</td>' +
    '<td>' + r.elapsedMs + ' ms</td>' +
    '<td>' + statusBadge + '</td>';
  tr.addEventListener('click', () => {
    document.getElementById('card-' + r.id).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  summaryBody.appendChild(tr);

  const card = document.createElement('section');
  card.className = 'card';
  card.id = 'card-' + r.id;

  const origSrc = 'fixtures/' + r.fixture;
  const outSrc = 'outputs/' + r.outputFile;

  card.innerHTML =
    '<div class="card-head">' +
      '<div>' +
        '<h2 class="card-title">' + r.title + ' ' + statusBadge + '</h2>' +
        '<p class="card-note">' + r.note + '</p>' +
      '</div>' +
      '<div class="controls">' +
        '<button type="button" class="mode-sbs active">Side by side</button>' +
        '<button type="button" class="mode-split">Split slider</button>' +
        '<button type="button" class="mode-zoom">100% zoom</button>' +
      '</div>' +
    '</div>' +
    '<div class="meta-row">' +
      '<span>Source: <strong>' + fmt(r.sourceBytes) + '</strong> (' + r.sourceDims + ')</span>' +
      '<span>Target: <strong>' + fmt(r.targetBytes) + '</strong></span>' +
      '<span>Output: <strong>' + fmt(r.outputBytes) + '</strong> (' + r.outputDims + ')</span>' +
      '<span>Reduction: <strong>-' + r.reductionPct + '%</strong></span>' +
      '<span>Resize passes: <strong>' + r.resizePasses + '</strong></span>' +
      '<span>Quality: <strong>' + (r.finalQuality === null ? 'lossless' : r.finalQuality) + '</strong></span>' +
      '<span>Time: <strong>' + r.elapsedMs + ' ms</strong></span>' +
    '</div>' +
    '<div class="stage-host"></div>';

  const host = card.querySelector('.stage-host');
  const btnSplit = card.querySelector('.mode-split');
  const btnSbs = card.querySelector('.mode-sbs');
  const btnZoom = card.querySelector('.mode-zoom');

  function renderSplit() {
    btnSplit.classList.add('active');
    btnSbs.classList.remove('active');
    btnZoom.classList.remove('active');
    host.innerHTML =
      '<div class="split-stage checker">' +
        '<img src="' + outSrc + '" alt="Compressed" />' +
        '<div class="split-overlay"><img src="' + origSrc + '" alt="Original" /></div>' +
        '<div class="split-handle"></div>' +
        '<span class="tag-left">Original (' + fmt(r.sourceBytes) + ')</span>' +
        '<span class="tag-right">Compressed (' + fmt(r.outputBytes) + ')</span>' +
        '<input class="split-range" type="range" min="0" max="100" value="50" aria-label="Compare slider" />' +
      '</div>';
    const range = host.querySelector('.split-range');
    const overlay = host.querySelector('.split-overlay');
    const handle = host.querySelector('.split-handle');
    range.addEventListener('input', () => {
      const pct = range.value;
      overlay.style.clipPath = 'inset(0 ' + (100 - pct) + '% 0 0)';
      handle.style.left = pct + '%';
    });
  }

  function renderSbs(zoomed) {
    btnSplit.classList.remove('active');
    btnSbs.classList.toggle('active', !zoomed);
    btnZoom.classList.toggle('active', zoomed);
    const cls = zoomed ? 'sbs-box checker zoomed' : 'sbs-box checker';
    host.innerHTML =
      '<div class="sbs-grid">' +
        '<div class="' + cls + '">' +
          '<div class="sbs-label">Original — ' + fmt(r.sourceBytes) + ' (' + r.sourceDims + ')</div>' +
          '<img src="' + origSrc + '" alt="Original" />' +
        '</div>' +
        '<div class="' + cls + '">' +
          '<div class="sbs-label">Compressed — ' + fmt(r.outputBytes) + ' (' + r.outputDims + ')</div>' +
          '<img src="' + outSrc + '" alt="Compressed" />' +
        '</div>' +
      '</div>';
  }

  btnSplit.addEventListener('click', renderSplit);
  btnSbs.addEventListener('click', () => renderSbs(false));
  btnZoom.addEventListener('click', () => renderSbs(true));
  renderSbs(false);
  cardsRoot.appendChild(card);
});
</script>
</body>
</html>`;
}

async function main() {
	await initCodecs();
	await rm(outputsDir, { recursive: true, force: true });
	await mkdir(outputsDir, { recursive: true });

	const results = [];
	for (const testCase of CASES) {
		const res = await runCase(testCase);
		results.push(res);
		const status = res.alreadyFits ? 'ALREADY_FITS' : res.passed ? 'PASS' : 'OVER';
		console.log(
			`[${status}] ${res.id.padEnd(20)} ${formatBytes(res.sourceBytes).padStart(9)} -> ${formatBytes(res.outputBytes).padStart(9)} (target ${formatBytes(res.targetBytes).padStart(8)}) | ${res.outputDims.padEnd(9)} | ${res.finalQuality === null ? 'lossless' : `q${res.finalQuality}`.padEnd(8)} | ${String(res.elapsedMs).padStart(5)} ms`
		);
	}

	await writeFile(join(currentDir, 'report.json'), JSON.stringify(results, null, 2));
	await writeFile(join(currentDir, 'report.html'), buildHtml(results));

	const passedCount = results.filter((r) => r.passed).length;
	console.log(`\nSummary: ${passedCount}/${results.length} passed under limit.`);
	console.log(`Visual report saved to: ${join(currentDir, 'report.html')}`);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
