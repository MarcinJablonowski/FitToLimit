import type { ImageOutputFormat } from '$lib/core/types';

export type InputImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';
export type OutputImageFormat = 'jpeg' | 'png' | 'webp';

type JpegModule = typeof import('@jsquash/jpeg');
type PngModule = typeof import('@jsquash/png');
type WebpModule = typeof import('@jsquash/webp');
type OxipngModule = typeof import('@jsquash/oxipng');
type ResizeModule = typeof import('@jsquash/resize');

const cache: {
	jpeg?: Promise<JpegModule>;
	png?: Promise<PngModule>;
	webp?: Promise<WebpModule>;
	oxipng?: Promise<OxipngModule>;
	resize?: Promise<ResizeModule>;
} = {};

export function loadJpeg(): Promise<JpegModule> {
	if (!cache.jpeg) {
		cache.jpeg = import('@jsquash/jpeg');
	}
	return cache.jpeg;
}

export function loadPng(): Promise<PngModule> {
	if (!cache.png) {
		cache.png = import('@jsquash/png');
	}
	return cache.png;
}

export function loadWebp(): Promise<WebpModule> {
	if (!cache.webp) {
		cache.webp = import('@jsquash/webp');
	}
	return cache.webp;
}

export function loadOxipng(): Promise<OxipngModule> {
	if (!cache.oxipng) {
		cache.oxipng = import('@jsquash/oxipng');
	}
	return cache.oxipng;
}

export function loadResize(): Promise<ResizeModule> {
	if (!cache.resize) {
		cache.resize = import('@jsquash/resize');
	}
	return cache.resize;
}

export function detectInputFormat(fileName: string, mimeType: string): InputImageFormat {
	const mime = mimeType.toLowerCase();
	if (mime === 'image/png') return 'png';
	if (mime === 'image/webp') return 'webp';
	if (mime === 'image/avif') return 'avif';
	if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpeg';

	const lowerName = fileName.toLowerCase();
	if (lowerName.endsWith('.png')) return 'png';
	if (lowerName.endsWith('.webp')) return 'webp';
	if (lowerName.endsWith('.avif')) return 'avif';
	return 'jpeg';
}

export function resolveOutputFormat(
	input: InputImageFormat,
	requested: ImageOutputFormat
): OutputImageFormat {
	if (requested === 'jpg') return 'jpeg';
	if (requested === 'webp') return 'webp';
	if (input === 'avif') return 'webp';
	return input;
}

export function formatToMime(format: OutputImageFormat): string {
	if (format === 'png') return 'image/png';
	if (format === 'webp') return 'image/webp';
	return 'image/jpeg';
}

export function formatToExtension(format: OutputImageFormat): string {
	if (format === 'png') return '.png';
	if (format === 'webp') return '.webp';
	return '.jpg';
}

export function buildOutputFileName(sourceName: string, format: OutputImageFormat): string {
	const dotIndex = sourceName.lastIndexOf('.');
	const base = dotIndex > 0 ? sourceName.slice(0, dotIndex) : sourceName;
	return `${base}-fit${formatToExtension(format)}`;
}
