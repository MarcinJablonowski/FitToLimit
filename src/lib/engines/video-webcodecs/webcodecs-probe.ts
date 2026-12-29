export interface WebCodecsProbeResult {
	available: boolean;
	apiPresent: boolean;
	videoEncodeH264: boolean;
	videoEncodeCodec: string | null;
	hardwareAcceleration: 'no-preference' | 'prefer-hardware' | 'prefer-software' | null;
	audioEncodeAac: boolean;
	audioEncodeOpus: boolean;
	smokeTestPassed: boolean;
	reason: string | null;
	latencyMs: number;
	checkedAt: number;
}

const PROBE_TIMEOUT_MS = 2500;
const CONFIG_TIMEOUT_MS = 1500;
const FAILURE_CACHE_TTL_MS = 30_000;
const H264_CANDIDATES = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f'];
const ACCEL_CANDIDATES: HardwareAcceleration[] = ['no-preference', 'prefer-software'];

let cachedResult: WebCodecsProbeResult | null = null;
let inFlightProbe: Promise<WebCodecsProbeResult> | null = null;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error(`${label} timed out after ${timeoutMs}ms`));
		}, timeoutMs);

		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error) => {
				clearTimeout(timer);
				reject(error);
			}
		);
	});
}

function hasWebCodecsApis(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof VideoDecoder !== 'undefined' &&
		typeof VideoEncoder !== 'undefined' &&
		typeof VideoFrame !== 'undefined' &&
		typeof AudioEncoder !== 'undefined' &&
		typeof AudioDecoder !== 'undefined'
	);
}

async function findSupportedH264Config(): Promise<{
	codec: string;
	hardwareAcceleration: HardwareAcceleration;
} | null> {
	for (const hardwareAcceleration of ACCEL_CANDIDATES) {
		for (const codec of H264_CANDIDATES) {
			try {
				const support = await withTimeout(
					VideoEncoder.isConfigSupported({
						codec,
						width: 1280,
						height: 720,
						framerate: 30,
						bitrate: 1_500_000,
						hardwareAcceleration
					}),
					CONFIG_TIMEOUT_MS,
					`VideoEncoder.isConfigSupported(${codec})`
				);
				if (support.supported) {
					return { codec, hardwareAcceleration };
				}
			} catch {
				continue;
			}
		}
	}
	return null;
}

async function checkAudioCodecSupported(codec: string, bitrate: number): Promise<boolean> {
	try {
		const support = await withTimeout(
			AudioEncoder.isConfigSupported({
				codec,
				sampleRate: 48_000,
				numberOfChannels: 2,
				bitrate
			}),
			CONFIG_TIMEOUT_MS,
			`AudioEncoder.isConfigSupported(${codec})`
		);
		return Boolean(support.supported);
	} catch {
		return false;
	}
}

function createSmokeTestCanvas(
	width: number,
	height: number
): HTMLCanvasElement | OffscreenCanvas | null {
	if (typeof OffscreenCanvas !== 'undefined') {
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.fillStyle = '#000000';
			ctx.fillRect(0, 0, width, height);
		}
		return canvas;
	}
	if (typeof document !== 'undefined') {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.fillStyle = '#000000';
			ctx.fillRect(0, 0, width, height);
		}
		return canvas;
	}
	return null;
}

async function runEncodeSmokeTest(
	codec: string,
	hardwareAcceleration: HardwareAcceleration
): Promise<{ passed: boolean; reason: string | null }> {
	const width = 256;
	const height = 256;
	const canvas = createSmokeTestCanvas(width, height);
	if (!canvas) {
		return { passed: true, reason: null };
	}

	let encoder: VideoEncoder | null = null;
	let frame: VideoFrame | null = null;
	let emittedBytes = 0;
	let encoderError: string | null = null;

	try {
		encoder = new VideoEncoder({
			output: (chunk) => {
				emittedBytes += chunk.byteLength;
			},
			error: (err) => {
				encoderError = err instanceof Error ? err.message : String(err);
			}
		});

		encoder.configure({
			codec,
			width,
			height,
			framerate: 30,
			bitrate: 400_000,
			hardwareAcceleration
		});

		frame = new VideoFrame(canvas, { timestamp: 0, duration: 33_333 });
		encoder.encode(frame, { keyFrame: true });
		await withTimeout(encoder.flush(), PROBE_TIMEOUT_MS, 'VideoEncoder smoke test flush');

		if (encoderError !== null) {
			return { passed: false, reason: encoderError };
		}
		if (emittedBytes <= 0) {
			return { passed: false, reason: 'VideoEncoder produced an empty output chunk.' };
		}
		return { passed: true, reason: null };
	} catch (error) {
		const message = error instanceof Error ? error.message : 'WebCodecs smoke test failed.';
		return { passed: false, reason: message };
	} finally {
		if (frame) {
			try {
				frame.close();
			} catch {
				void 0;
			}
		}
		if (encoder && encoder.state !== 'closed') {
			try {
				encoder.close();
			} catch {
				void 0;
			}
		}
	}
}

export async function probeWebCodecs(force = false): Promise<WebCodecsProbeResult> {
	if (!force && cachedResult) {
		const isTransientFailure =
			!cachedResult.available &&
			cachedResult.apiPresent &&
			Date.now() - cachedResult.checkedAt > FAILURE_CACHE_TTL_MS;
		if (!isTransientFailure) {
			return cachedResult;
		}
	}
	if (!force && inFlightProbe) {
		return inFlightProbe;
	}

	const task = (async (): Promise<WebCodecsProbeResult> => {
		const startedAt = performance.now();

		if (!hasWebCodecsApis()) {
			const result: WebCodecsProbeResult = {
				available: false,
				apiPresent: false,
				videoEncodeH264: false,
				videoEncodeCodec: null,
				hardwareAcceleration: null,
				audioEncodeAac: false,
				audioEncodeOpus: false,
				smokeTestPassed: false,
				reason: 'WebCodecs API is not available in this browser.',
				latencyMs: Math.round(performance.now() - startedAt),
				checkedAt: Date.now()
			};
			cachedResult = result;
			return result;
		}

		const [h264Config, audioEncodeAac, audioEncodeOpus] = await Promise.all([
			findSupportedH264Config(),
			checkAudioCodecSupported('mp4a.40.2', 128_000),
			checkAudioCodecSupported('opus', 96_000)
		]);

		if (!h264Config) {
			const result: WebCodecsProbeResult = {
				available: false,
				apiPresent: true,
				videoEncodeH264: false,
				videoEncodeCodec: null,
				hardwareAcceleration: null,
				audioEncodeAac,
				audioEncodeOpus,
				smokeTestPassed: false,
				reason: 'H.264 WebCodecs encoding is not supported on this device.',
				latencyMs: Math.round(performance.now() - startedAt),
				checkedAt: Date.now()
			};
			cachedResult = result;
			return result;
		}

		const smoke = await runEncodeSmokeTest(h264Config.codec, h264Config.hardwareAcceleration);

		const result: WebCodecsProbeResult = {
			available: smoke.passed,
			apiPresent: true,
			videoEncodeH264: true,
			videoEncodeCodec: h264Config.codec,
			hardwareAcceleration: h264Config.hardwareAcceleration,
			audioEncodeAac,
			audioEncodeOpus,
			smokeTestPassed: smoke.passed,
			reason: smoke.reason,
			latencyMs: Math.round(performance.now() - startedAt),
			checkedAt: Date.now()
		};

		cachedResult = result;
		return result;
	})();

	inFlightProbe = task;
	try {
		return await task;
	} finally {
		if (inFlightProbe === task) {
			inFlightProbe = null;
		}
	}
}

export function getCachedWebCodecsProbe(): WebCodecsProbeResult | null {
	return cachedResult;
}

export function markWebCodecsUnhealthy(reason: string): void {
	const previous = cachedResult;
	cachedResult = {
		available: false,
		apiPresent: previous?.apiPresent ?? hasWebCodecsApis(),
		videoEncodeH264: previous?.videoEncodeH264 ?? false,
		videoEncodeCodec: previous?.videoEncodeCodec ?? null,
		hardwareAcceleration: previous?.hardwareAcceleration ?? null,
		audioEncodeAac: previous?.audioEncodeAac ?? false,
		audioEncodeOpus: previous?.audioEncodeOpus ?? false,
		smokeTestPassed: false,
		reason,
		latencyMs: previous?.latencyMs ?? 0,
		checkedAt: Date.now()
	};
}
