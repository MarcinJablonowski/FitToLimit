import type { CompressionPreset, MediaMode } from './types';

export const MB = 1_000_000;
export const KB = 1_000;
export const MIN_TARGET_BYTES = 50 * KB;
export const MAX_TARGET_BYTES = 500 * MB;
export const MAX_QUEUE_MEMORY_BYTES = 1_000 * MB;

export const VIDEO_PRESETS: CompressionPreset[] = [
	{ id: 'v-10', label: '10 MB', bytes: 10 * MB },
	{ id: 'v-20', label: '20 MB', bytes: 20 * MB },
	{ id: 'v-25', label: '25 MB', bytes: 25 * MB },
	{ id: 'v-50', label: '50 MB', bytes: 50 * MB },
	{ id: 'v-100', label: '100 MB', bytes: 100 * MB }
];

export const IMAGE_PRESETS: CompressionPreset[] = [
	{ id: 'i-500k', label: '500 KB', bytes: 500 * KB },
	{ id: 'i-1', label: '1 MB', bytes: 1 * MB },
	{ id: 'i-2', label: '2 MB', bytes: 2 * MB },
	{ id: 'i-5', label: '5 MB', bytes: 5 * MB },
	{ id: 'i-10', label: '10 MB', bytes: 10 * MB }
];

export function getPresetsForMode(mode: MediaMode): CompressionPreset[] {
	return mode === 'video' ? VIDEO_PRESETS : IMAGE_PRESETS;
}

export function getDefaultTargetBytes(mode: MediaMode): number {
	return mode === 'video' ? 10 * MB : 1 * MB;
}
