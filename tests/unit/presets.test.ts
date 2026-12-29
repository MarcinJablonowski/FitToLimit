import { describe, expect, it } from 'vitest';
import {
	IMAGE_PRESETS,
	KB,
	MAX_QUEUE_MEMORY_BYTES,
	MAX_TARGET_BYTES,
	MIN_TARGET_BYTES,
	MB,
	VIDEO_PRESETS,
	getDefaultTargetBytes,
	getPresetsForMode
} from '$lib/core/presets';
import { SEO_ROUTES } from '$lib/core/routes';

describe('presets', () => {
	it('uses decimal SI byte constants', () => {
		expect(KB).toBe(1_000);
		expect(MB).toBe(1_000_000);
		expect(MIN_TARGET_BYTES).toBe(50_000);
		expect(MAX_TARGET_BYTES).toBe(500_000_000);
		expect(MAX_QUEUE_MEMORY_BYTES).toBe(1_000_000_000);
	});

	it('returns expected presets and defaults per mode', () => {
		expect(getPresetsForMode('video')).toBe(VIDEO_PRESETS);
		expect(getPresetsForMode('image')).toBe(IMAGE_PRESETS);
		expect(getDefaultTargetBytes('video')).toBe(10 * MB);
		expect(getDefaultTargetBytes('image')).toBe(1 * MB);
	});

	it('keeps Discord video preset at 20 MB', () => {
		expect(SEO_ROUTES.discordVideo.defaultTargetBytes).toBe(20 * MB);
	});
});
