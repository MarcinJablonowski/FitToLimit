import { describe, expect, it } from 'vitest';
import { EtaEstimator } from '$lib/utils/eta';

describe('EtaEstimator', () => {
	it('returns null during initial warmup window', () => {
		const estimator = new EtaEstimator();
		estimator.reset(0);
		expect(estimator.update(0.02, 500)).toBeNull();
		expect(estimator.update(0.1, 1_000)).toBeNull();
		expect(estimator.update(0.03, 5_000)).toBeNull();
	});

	it('estimates remaining seconds after warmup and reaches 0 near completion', () => {
		const estimator = new EtaEstimator();
		estimator.reset(0);
		const first = estimator.update(0.25, 2_500);
		expect(first).toBeTypeOf('number');
		expect(first!).toBeGreaterThan(0);

		const second = estimator.update(0.5, 5_000);
		expect(second).toBeTypeOf('number');
		expect(second!).toBeLessThanOrEqual(first!);

		expect(estimator.update(0.996, 9_900)).toBe(0);
	});

	it('resets state cleanly between runs', () => {
		const estimator = new EtaEstimator();
		estimator.reset(0);
		estimator.update(0.5, 5_000);
		estimator.reset(10_000);
		expect(estimator.update(0.05, 10_500)).toBeNull();
	});
});
