import { describe, expect, it } from 'vitest';
import { MB } from '$lib/core/presets';
import {
	MIN_RETRY_VIDEO_BITRATE_BPS,
	MIN_VIDEO_BITRATE_BPS,
	computeRetryBitrateBps,
	computeVideoBudget
} from '$lib/core/size-budget';

describe('computeVideoBudget', () => {
	it('uses 0.85 safety margin for short clips or targets <= 5 MB', () => {
		const shortClip = computeVideoBudget({
			targetBytes: 10 * MB,
			durationSeconds: 5,
			audioCodec: 'aac',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		expect(shortClip.safetyMargin).toBe(0.85);
		expect(shortClip.effectiveTargetBytes).toBe(8_500_000);
		expect(shortClip.maxrateBps).toBe(shortClip.videoBitrateBps);
		expect(shortClip.bufsizeBps).toBe(Math.floor(shortClip.videoBitrateBps * 0.75));

		const smallTarget = computeVideoBudget({
			targetBytes: 5 * MB,
			durationSeconds: 30,
			audioCodec: 'aac',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		expect(smallTarget.safetyMargin).toBe(0.85);
		expect(smallTarget.effectiveTargetBytes).toBe(4_250_000);
		expect(smallTarget.maxrateBps).toBe(smallTarget.videoBitrateBps);
		expect(smallTarget.bufsizeBps).toBe(Math.floor(smallTarget.videoBitrateBps * 0.75));
	});

	it('uses 0.9 safety margin for longer clips with targets > 5 MB', () => {
		const budget = computeVideoBudget({
			targetBytes: 10 * MB,
			durationSeconds: 30,
			audioCodec: 'aac',
			sourceWidth: 1920,
			sourceHeight: 1080
		});
		expect(budget.safetyMargin).toBe(0.9);
		expect(budget.effectiveTargetBytes).toBe(9_000_000);
		expect(budget.audioBitrateBps).toBe(128_000);
		expect(budget.videoBitrateBps).toBe(budget.totalBitrateBps - 128_000);
		expect(budget.isTargetBelowMinimum).toBe(false);
	});

	it('flags targets below minimum feasible bitrate', () => {
		const budget = computeVideoBudget({
			targetBytes: 1 * MB,
			durationSeconds: 120,
			audioCodec: 'aac',
			sourceWidth: 1920,
			sourceHeight: 1080
		});
		expect(budget.isTargetBelowMinimum).toBe(true);
		expect(budget.videoBitrateBps).toBe(MIN_VIDEO_BITRATE_BPS);
		expect(budget.minFeasibleBytes).toBeGreaterThan(1 * MB);
		expect(budget.suggestedMaxHeight).toBe(480);
		expect(budget.suggestedMaxFps).toBe(30);
	});

	it('sets zero audio bitrate when muted and lower minimum with opus', () => {
		const muted = computeVideoBudget({
			targetBytes: 1 * MB,
			durationSeconds: 100,
			audioCodec: 'mute',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		const opus = computeVideoBudget({
			targetBytes: 1 * MB,
			durationSeconds: 100,
			audioCodec: 'opus',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		const aac = computeVideoBudget({
			targetBytes: 1 * MB,
			durationSeconds: 100,
			audioCodec: 'aac',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		expect(muted.audioBitrateBps).toBe(0);
		expect(muted.minFeasibleBytes).toBeLessThan(opus.minFeasibleBytes);
		expect(opus.minFeasibleBytes).toBeLessThan(aac.minFeasibleBytes);
	});

	it('clamps zero or negative duration safely', () => {
		const budget = computeVideoBudget({
			targetBytes: 10 * MB,
			durationSeconds: 0,
			audioCodec: 'aac',
			sourceWidth: 1280,
			sourceHeight: 720
		});
		expect(Number.isFinite(budget.totalBitrateBps)).toBe(true);
		expect(budget.videoBitrateBps).toBeGreaterThan(0);
	});
});

describe('computeRetryBitrateBps', () => {
	it('scales bitrate down proportionally with 0.92 safety factor', () => {
		expect(computeRetryBitrateBps(1_000_000, 1_000_000, 1_250_000)).toBe(736_000);
	});

	it('never drops below MIN_RETRY_VIDEO_BITRATE_BPS', () => {
		expect(computeRetryBitrateBps(100_000, 500_000, 10_000_000)).toBe(MIN_RETRY_VIDEO_BITRATE_BPS);
	});

	it('handles zero actualBytes with a 0.85 reduction', () => {
		expect(computeRetryBitrateBps(1_000_000, 1_000_000, 0)).toBe(850_000);
	});
});
