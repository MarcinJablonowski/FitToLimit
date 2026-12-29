export class EtaEstimator {
	private startedAt = 0;
	private lastSampleTime = 0;
	private lastSampleProgress = 0;
	private smoothedRate: number | null = null;
	private lastReportedEta: number | null = null;
	private lastReportTime = 0;

	reset(now = performance.now()): void {
		this.startedAt = now;
		this.lastSampleTime = now;
		this.lastSampleProgress = 0;
		this.smoothedRate = null;
		this.lastReportedEta = null;
		this.lastReportTime = 0;
	}

	update(rawProgress: number, now = performance.now()): number | null {
		const progress = Math.max(0, Math.min(1, rawProgress));
		if (progress >= 0.995) {
			return 0;
		}

		const elapsed = (now - this.startedAt) / 1000;
		if (progress < 0.04 || elapsed < 1.5) {
			return null;
		}

		const dt = (now - this.lastSampleTime) / 1000;
		const dp = progress - this.lastSampleProgress;

		if (dt >= 0.45 && dp > 0) {
			const recentRate = dp / dt;
			const overallRate = progress / elapsed;
			const blendedRate = recentRate * 0.45 + overallRate * 0.55;

			this.smoothedRate =
				this.smoothedRate === null ? blendedRate : this.smoothedRate * 0.72 + blendedRate * 0.28;

			this.lastSampleTime = now;
			this.lastSampleProgress = progress;
		}

		if (this.smoothedRate === null || this.smoothedRate <= 0) {
			this.smoothedRate = progress / elapsed;
		}

		const rawEta = Math.max(1, (1 - progress) / this.smoothedRate);

		if (this.lastReportedEta === null) {
			this.lastReportedEta = Math.round(rawEta);
			this.lastReportTime = now;
			return this.lastReportedEta;
		}

		const sinceLastReport = (now - this.lastReportTime) / 1000;
		if (sinceLastReport < 0.9) {
			return this.lastReportedEta;
		}

		const expectedDecay = this.lastReportedEta - sinceLastReport;
		let nextEta: number;
		if (rawEta > this.lastReportedEta) {
			const driftRatio = rawEta / Math.max(1, this.lastReportedEta);
			nextEta =
				driftRatio < 1.18
					? Math.max(1, Math.round(this.lastReportedEta))
					: Math.max(1, Math.round(this.lastReportedEta * 0.65 + rawEta * 0.35));
		} else {
			nextEta = Math.max(1, Math.round(expectedDecay * 0.5 + rawEta * 0.5));
		}

		this.lastReportedEta = nextEta;
		this.lastReportTime = now;
		return nextEta;
	}
}
