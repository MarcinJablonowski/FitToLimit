import type { MediaMode } from '$lib/core/types';

export type TelemetryConsent = 'allowed' | 'denied' | null;
export type TelemetryOutcome = 'done' | 'overshoot' | 'fallback' | 'error';
export type TelemetryEngine = 'webcodecs' | 'ffmpeg' | 'jsquash';

export interface CompressionTelemetryInput {
	mode: MediaMode;
	engine: TelemetryEngine;
	codec: string;
	audioCodec: string | null;
	pass: number;
	success: boolean;
	outcome: TelemetryOutcome;
	sourceBytes: number;
	targetBytes: number;
	outputBytes: number | null;
	elapsedMs: number;
	errorCode?: string | null;
}

export interface CompressionTelemetryEvent extends CompressionTelemetryInput {
	v: 1;
	browser: string;
	os: string;
	gpu: string | null;
	errorCode: string | null;
}

const STORAGE_KEY = 'fittolimit-diagnostics';
const MAX_GPU_LENGTH = 120;
const MAX_ERROR_LENGTH = 80;

function readTelemetryUrl(): string {
	const raw = import.meta.env.PUBLIC_TELEMETRY_URL;
	return typeof raw === 'string' ? raw.trim() : '';
}

function detectBrowser(ua: string): string {
	const rules: Array<[RegExp, string]> = [
		[/Edg\/(\d+)/, 'Edge'],
		[/OPR\/(\d+)/, 'Opera'],
		[/Firefox\/(\d+)/, 'Firefox'],
		[/Chrome\/(\d+)/, 'Chrome'],
		[/Version\/(\d+).*Safari\//, 'Safari']
	];
	for (const [pattern, name] of rules) {
		const match = ua.match(pattern);
		if (match) return `${name} ${match[1]}`;
	}
	return 'Unknown';
}

function detectOs(ua: string): string {
	if (/Windows/i.test(ua)) return 'Windows';
	if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
	if (/Android/i.test(ua)) return 'Android';
	if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
	if (/Linux/i.test(ua)) return 'Linux';
	return 'Unknown';
}

function normalizeGpuName(raw: string): string | null {
	let value = raw.trim();
	const angleMatch = value.match(/^ANGLE \(([^,]+),\s*(.+?),\s*[^,]+\)$/);
	if (angleMatch) {
		value = angleMatch[2].trim();
	}
	value = value
		.replace(/^ANGLE Metal Renderer:\s*/i, '')
		.replace(/\s*\(0x[0-9a-f]+\).*$/i, '')
		.replace(/\s+Direct3D\d+.*$/i, '')
		.replace(/\s+vs_\d+_\d+.*$/i, '')
		.replace(/\/PCIe\/SSE2$/i, '')
		.trim();
	if (!value) return null;
	return value.slice(0, MAX_GPU_LENGTH);
}

function detectGpu(): string | null {
	if (typeof document === 'undefined') return null;
	try {
		const canvas = document.createElement('canvas');
		const gl =
			(canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
			(canvas.getContext('webgl') as WebGLRenderingContext | null);
		if (!gl) return null;
		const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
		const raw = debugInfo
			? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
			: gl.getParameter(gl.RENDERER);
		if (typeof raw !== 'string') return null;
		return normalizeGpuName(raw);
	} catch {
		return null;
	}
}

function createTelemetryStore() {
	const endpoint = readTelemetryUrl();
	const configured = endpoint.length > 0;
	let consent = $state<TelemetryConsent>(null);
	let initialized = $state(false);
	let cachedGpu: string | null | undefined = undefined;

	function init(): void {
		if (!configured || initialized || typeof window === 'undefined') return;
		initialized = true;
		try {
			const stored = window.localStorage.getItem(STORAGE_KEY);
			if (stored === 'allowed' || stored === 'denied') {
				consent = stored;
			}
		} catch {
			consent = null;
		}
	}

	function setConsent(value: Exclude<TelemetryConsent, null>): void {
		if (!configured) return;
		consent = value;
		if (typeof window === 'undefined') return;
		try {
			window.localStorage.setItem(STORAGE_KEY, value);
		} catch {
			return;
		}
	}

	function allow(): void {
		setConsent('allowed');
	}

	function deny(): void {
		setConsent('denied');
	}

	function toggle(): void {
		setConsent(consent === 'allowed' ? 'denied' : 'allowed');
	}

	function getGpu(): string | null {
		if (cachedGpu === undefined) {
			cachedGpu = detectGpu();
		}
		return cachedGpu;
	}

	function reportCompression(input: CompressionTelemetryInput): void {
		if (!configured || consent !== 'allowed' || typeof window === 'undefined') return;
		const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
		const payload: CompressionTelemetryEvent = {
			v: 1,
			mode: input.mode,
			engine: input.engine,
			codec: input.codec,
			audioCodec: input.audioCodec,
			pass: input.pass,
			success: input.success,
			outcome: input.outcome,
			sourceBytes: Math.max(0, Math.round(input.sourceBytes)),
			targetBytes: Math.max(0, Math.round(input.targetBytes)),
			outputBytes: input.outputBytes === null ? null : Math.max(0, Math.round(input.outputBytes)),
			elapsedMs: Math.max(0, Math.round(input.elapsedMs)),
			browser: detectBrowser(ua),
			os: detectOs(ua),
			gpu: getGpu(),
			errorCode: input.errorCode ? input.errorCode.slice(0, MAX_ERROR_LENGTH) : null
		};

		try {
			void fetch(endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				keepalive: true,
				mode: 'cors'
			}).catch(() => undefined);
		} catch {
			return;
		}
	}

	return {
		get configured() {
			return configured;
		},
		get consent() {
			return consent;
		},
		get initialized() {
			return initialized;
		},
		init,
		allow,
		deny,
		toggle,
		reportCompression
	};
}

export const telemetryStore = createTelemetryStore();
