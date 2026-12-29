export function formatBytes(bytes: number, decimals = 1): string {
	if (bytes <= 0) return '0 B';
	const kb = 1_000;
	const mb = 1_000_000;
	const gb = 1_000_000_000;

	if (bytes >= gb) return `${(bytes / gb).toFixed(decimals)} GB`;
	if (bytes >= mb) {
		const value = bytes / mb;
		return value % 1 === 0 && decimals === 0
			? `${value.toFixed(0)} MB`
			: `${value.toFixed(decimals)} MB`;
	}
	if (bytes >= kb) {
		const value = bytes / kb;
		return value % 1 === 0 && decimals === 0
			? `${value.toFixed(0)} KB`
			: `${value.toFixed(decimals)} KB`;
	}
	return `${bytes} B`;
}

export function formatOverLimitBytes(bytes: number, targetBytes: number): string {
	if (bytes <= targetBytes) {
		return formatBytes(bytes);
	}
	let unit = 1;
	let label = 'B';
	let maxDecimals = 0;
	if (bytes >= 1_000_000_000) {
		unit = 1_000_000_000;
		label = 'GB';
		maxDecimals = 9;
	} else if (bytes >= 1_000_000) {
		unit = 1_000_000;
		label = 'MB';
		maxDecimals = 6;
	} else if (bytes >= 1_000) {
		unit = 1_000;
		label = 'KB';
		maxDecimals = 3;
	}

	if (maxDecimals === 0) {
		return `${bytes} B`;
	}

	for (let decimals = 1; decimals <= maxDecimals; decimals += 1) {
		const step = unit / 10 ** decimals;
		const truncated = Math.floor(bytes / step) * step;
		if (truncated > targetBytes) {
			return `${(truncated / unit).toFixed(decimals)} ${label}`;
		}
	}
	return `${(bytes / unit).toFixed(maxDecimals)} ${label}`;
}

export function formatTargetLabel(bytes: number): string {
	const mb = 1_000_000;
	const kb = 1_000;
	if (bytes >= mb) {
		const value = bytes / mb;
		return Number.isInteger(value) ? `${value} MB` : `${value.toFixed(1)} MB`;
	}
	const value = bytes / kb;
	return Number.isInteger(value) ? `${value} KB` : `${value.toFixed(0)} KB`;
}

export function formatDuration(seconds: number): string {
	const rounded = Math.max(0, Math.round(seconds));
	if (rounded < 60) return `${rounded}s`;
	const minutes = Math.floor(rounded / 60);
	const remaining = rounded % 60;
	return `${minutes}m ${remaining}s`;
}
