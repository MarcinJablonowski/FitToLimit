import { FFmpeg } from '@ffmpeg/ffmpeg';

const CORE_VERSION = '0.12.10';
const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

const LOCAL_BASES = {
	singleThread: `/ffmpeg/${CORE_VERSION}/core`,
	multiThread: `/ffmpeg/${CORE_VERSION}/core-mt`
};

const CDN_BASES = {
	singleThread: [
		`https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
		`https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`
	],
	multiThread: [
		`https://unpkg.com/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm`,
		`https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@${CORE_VERSION}/dist/esm`
	]
};

export interface LoadedFfmpeg {
	ffmpeg: FFmpeg;
	multiThreaded: boolean;
}

interface CachedCoreUrls {
	coreURL: string;
	wasmURL: string;
	workerURL?: string;
	multiThreaded: boolean;
	baseUrl: string;
}

let cachedCoreUrls: CachedCoreUrls | null = null;

function revokeCachedCoreUrls(urls: CachedCoreUrls | null): void {
	if (!urls) return;
	try {
		URL.revokeObjectURL(urls.coreURL);
		URL.revokeObjectURL(urls.wasmURL);
		if (urls.workerURL) {
			URL.revokeObjectURL(urls.workerURL);
		}
	} catch {
		void 0;
	}
}

async function fetchAsBlobUrl(url: string, mimeType: string, isWasm = false): Promise<string> {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`HTTP ${response.status} for ${url}`);
	}
	const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
	if (contentType.includes('text/html')) {
		throw new Error(`Unexpected HTML response for ${url}`);
	}
	const buffer = await response.arrayBuffer();
	if (buffer.byteLength === 0) {
		throw new Error(`Empty response for ${url}`);
	}
	if (isWasm) {
		const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
		if (header.length < 4 || WASM_MAGIC.some((byte, idx) => header[idx] !== byte)) {
			throw new Error(`Invalid WASM magic bytes for ${url}`);
		}
	}
	return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
}

async function fetchCoreUrls(
	baseUrl: string,
	multiThreaded: boolean,
	onProgress: (ratio: number) => void
): Promise<CachedCoreUrls> {
	onProgress(0.1);
	const coreURL = await fetchAsBlobUrl(`${baseUrl}/ffmpeg-core.js`, 'text/javascript');
	try {
		onProgress(0.35);
		const wasmURL = await fetchAsBlobUrl(`${baseUrl}/ffmpeg-core.wasm`, 'application/wasm', true);
		try {
			onProgress(0.8);
			if (multiThreaded) {
				const workerURL = await fetchAsBlobUrl(
					`${baseUrl}/ffmpeg-core.worker.js`,
					'text/javascript'
				);
				return { coreURL, wasmURL, workerURL, multiThreaded, baseUrl };
			}
			return { coreURL, wasmURL, multiThreaded, baseUrl };
		} catch (error) {
			URL.revokeObjectURL(wasmURL);
			throw error;
		}
	} catch (error) {
		URL.revokeObjectURL(coreURL);
		throw error;
	}
}

export async function loadFfmpegInstance(
	preferMultiThread: boolean,
	onProgress: (ratio: number) => void
): Promise<LoadedFfmpeg> {
	if (cachedCoreUrls) {
		const ffmpeg = new FFmpeg();
		try {
			onProgress(0.5);
			await ffmpeg.load({
				coreURL: cachedCoreUrls.coreURL,
				wasmURL: cachedCoreUrls.wasmURL,
				...(cachedCoreUrls.workerURL ? { workerURL: cachedCoreUrls.workerURL } : {})
			});
			onProgress(1);
			return { ffmpeg, multiThreaded: cachedCoreUrls.multiThreaded };
		} catch (error) {
			console.warn('[FitToLimit] Cached video engine reload failed, re-fetching:', error);
			revokeCachedCoreUrls(cachedCoreUrls);
			cachedCoreUrls = null;
			try {
				ffmpeg.terminate();
			} catch {
				void 0;
			}
		}
	}

	const attempts: Array<{ baseUrl: string; multiThreaded: boolean; isLocal: boolean }> = [];

	if (preferMultiThread) {
		attempts.push({ baseUrl: LOCAL_BASES.multiThread, multiThreaded: true, isLocal: true });
		for (const baseUrl of CDN_BASES.multiThread) {
			attempts.push({ baseUrl, multiThreaded: true, isLocal: false });
		}
	}
	attempts.push({ baseUrl: LOCAL_BASES.singleThread, multiThreaded: false, isLocal: true });
	for (const baseUrl of CDN_BASES.singleThread) {
		attempts.push({ baseUrl, multiThreaded: false, isLocal: false });
	}

	let lastError: unknown = null;
	let skipRemainingMultiThread = false;
	let skipRemainingSingleThread = false;

	for (const attempt of attempts) {
		if (attempt.multiThreaded && skipRemainingMultiThread) continue;
		if (!attempt.multiThreaded && skipRemainingSingleThread) continue;

		let urls: CachedCoreUrls | null = null;
		const ffmpeg = new FFmpeg();
		try {
			urls = await fetchCoreUrls(attempt.baseUrl, attempt.multiThreaded, onProgress);
		} catch (error) {
			lastError = error;
			console.warn(
				`[FitToLimit] Failed to fetch video engine (multiThreaded=${attempt.multiThreaded}, source=${attempt.baseUrl}):`,
				error
			);
			try {
				ffmpeg.terminate();
			} catch {
				void 0;
			}
			continue;
		}

		try {
			await ffmpeg.load({
				coreURL: urls.coreURL,
				wasmURL: urls.wasmURL,
				...(urls.workerURL ? { workerURL: urls.workerURL } : {})
			});
			onProgress(1);
			cachedCoreUrls = urls;
			console.info(
				`[FitToLimit] Video engine loaded (multiThreaded=${attempt.multiThreaded}, source=${attempt.baseUrl})`
			);
			return { ffmpeg, multiThreaded: attempt.multiThreaded };
		} catch (error) {
			lastError = error;
			revokeCachedCoreUrls(urls);
			if (attempt.isLocal) {
				if (attempt.multiThreaded) {
					skipRemainingMultiThread = true;
				} else {
					skipRemainingSingleThread = true;
				}
			}
			console.warn(
				`[FitToLimit] Failed to initialize video engine (multiThreaded=${attempt.multiThreaded}, source=${attempt.baseUrl}):`,
				error
			);
			try {
				ffmpeg.terminate();
			} catch {
				void 0;
			}
		}
	}

	throw lastError instanceof Error
		? lastError
		: new Error('Could not download the local video engine.');
}
