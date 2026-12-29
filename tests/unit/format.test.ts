import { describe, expect, it } from 'vitest';
import {
	formatBytes,
	formatDuration,
	formatOverLimitBytes,
	formatTargetLabel
} from '$lib/utils/format';

describe('formatBytes', () => {
	it('formats zero and non-positive values as 0 B', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(-50)).toBe('0 B');
	});

	it('uses decimal SI units', () => {
		expect(formatBytes(999)).toBe('999 B');
		expect(formatBytes(1_000)).toBe('1.0 KB');
		expect(formatBytes(1_500)).toBe('1.5 KB');
		expect(formatBytes(1_000_000)).toBe('1.0 MB');
		expect(formatBytes(1_048_576, 2)).toBe('1.05 MB');
		expect(formatBytes(1_000_000_000)).toBe('1.0 GB');
	});

	it('respects decimals = 0 for exact integers', () => {
		expect(formatBytes(10_000_000, 0)).toBe('10 MB');
		expect(formatBytes(500_000, 0)).toBe('500 KB');
	});
});

describe('formatOverLimitBytes', () => {
	it('falls back to formatBytes when at or below target', () => {
		expect(formatOverLimitBytes(999_999, 1_000_000)).toBe('1000.0 KB');
		expect(formatOverLimitBytes(1_000_000, 1_000_000)).toBe('1.0 MB');
	});

	it('shows the minimum decimal digits strictly above target', () => {
		expect(formatOverLimitBytes(1_120_000, 1_000_000)).toBe('1.1 MB');
		expect(formatOverLimitBytes(1_050_000, 1_000_000)).toBe('1.05 MB');
		expect(formatOverLimitBytes(1_012_000, 1_000_000)).toBe('1.01 MB');
		expect(formatOverLimitBytes(1_004_000, 1_000_000)).toBe('1.004 MB');
		expect(formatOverLimitBytes(1_000_010, 1_000_000)).toBe('1.00001 MB');
		expect(formatOverLimitBytes(1_000_001, 1_000_000)).toBe('1.000001 MB');
		expect(formatOverLimitBytes(10_023_000, 10_000_000)).toBe('10.02 MB');
		expect(formatOverLimitBytes(48_200_000, 10_000_000)).toBe('48.2 MB');
		expect(formatOverLimitBytes(500_010, 500_000)).toBe('500.01 KB');
		expect(formatOverLimitBytes(501, 500)).toBe('501 B');
	});
});

describe('formatTargetLabel', () => {
	it('formats integer and fractional targets cleanly', () => {
		expect(formatTargetLabel(500_000)).toBe('500 KB');
		expect(formatTargetLabel(1_000_000)).toBe('1 MB');
		expect(formatTargetLabel(2_500_000)).toBe('2.5 MB');
		expect(formatTargetLabel(20_000_000)).toBe('20 MB');
	});
});

describe('formatDuration', () => {
	it('formats seconds and minutes', () => {
		expect(formatDuration(-3)).toBe('0s');
		expect(formatDuration(45.4)).toBe('45s');
		expect(formatDuration(60)).toBe('1m 0s');
		expect(formatDuration(125.6)).toBe('2m 6s');
	});
});
