import { MB } from './presets';
import type { VideoAudioCodec } from './types';

export const MIN_VIDEO_BITRATE_BPS = 120_000;
export const MIN_RETRY_VIDEO_BITRATE_BPS = 80_000;

export interface VideoBudgetInput {
	targetBytes: number;
	durationSeconds: number;
	audioCodec: VideoAudioCodec;
	sourceWidth: number;
	sourceHeight: number;
}

export interface VideoBudgetResult {
	safetyMargin: number;
	effectiveTargetBytes: number;
	totalBitrateBps: number;
	audioBitrateBps: number;
	videoBitrateBps: number;
	maxrateBps: number;
	bufsizeBps: number;
	minFeasibleBytes: number;
	isTargetBelowMinimum: boolean;
	suggestedMaxHeight: number | null;
	suggestedMaxFps: number | null;
}

function getMinimumAudioBitrateBps(codec: VideoAudioCodec): number {
	if (codec === 'mute') return 0;
	if (codec === 'opus') return 48_000;
	return 64_000;
}

export function computeVideoBudget(input: VideoBudgetInput): VideoBudgetResult {
	const duration = Math.max(input.durationSeconds, 0.5);
	const isTightTarget = duration < 10 || input.targetBytes <= 5 * MB;
	const safetyMargin = isTightTarget ? 0.85 : 0.9;
	const effectiveTargetBytes = Math.floor(input.targetBytes * safetyMargin);
	const totalBitrateBps = Math.floor((effectiveTargetBytes * 8) / duration);

	const audioBitrateBps = selectAudioBitrateBps(input.audioCodec, totalBitrateBps);
	const videoBitrateBps = Math.max(MIN_VIDEO_BITRATE_BPS, totalBitrateBps - audioBitrateBps);
	const maxrateBps = isTightTarget ? videoBitrateBps : Math.floor(videoBitrateBps * 1.1);
	const bufsizeBps = Math.floor(videoBitrateBps * (isTightTarget ? 0.75 : 2));
	const minFeasibleBytes = Math.ceil(
		((MIN_VIDEO_BITRATE_BPS + getMinimumAudioBitrateBps(input.audioCodec)) * duration) / 8
	);
	const isTargetBelowMinimum = input.targetBytes < minFeasibleBytes;

	const maxSourceDim = Math.max(input.sourceWidth, input.sourceHeight);
	let suggestedMaxHeight: number | null = null;
	let suggestedMaxFps: number | null = null;

	if (videoBitrateBps < 750_000 && maxSourceDim > 854) {
		suggestedMaxHeight = 480;
		suggestedMaxFps = 30;
	} else if (videoBitrateBps < 1_100_000 && maxSourceDim > 1280) {
		suggestedMaxHeight = 720;
		suggestedMaxFps = 30;
	} else if (videoBitrateBps < 2_200_000 && maxSourceDim > 1920) {
		suggestedMaxHeight = 1080;
	}

	return {
		safetyMargin,
		effectiveTargetBytes,
		totalBitrateBps,
		audioBitrateBps,
		videoBitrateBps,
		maxrateBps,
		bufsizeBps,
		minFeasibleBytes,
		isTargetBelowMinimum,
		suggestedMaxHeight,
		suggestedMaxFps
	};
}

function selectAudioBitrateBps(codec: VideoAudioCodec, totalBitrateBps: number): number {
	if (codec === 'mute') return 0;

	if (codec === 'opus') {
		if (totalBitrateBps < 400_000) return 48_000;
		if (totalBitrateBps < 1_000_000) return 64_000;
		return 96_000;
	}

	if (totalBitrateBps < 450_000) return 64_000;
	if (totalBitrateBps < 1_200_000) return 96_000;
	return 128_000;
}

export function computeRetryBitrateBps(
	currentVideoBitrateBps: number,
	targetBytes: number,
	actualBytes: number
): number {
	if (actualBytes <= 0) return Math.floor(currentVideoBitrateBps * 0.85);
	const scale = Math.min(1, targetBytes / actualBytes);
	return Math.max(MIN_RETRY_VIDEO_BITRATE_BPS, Math.floor(currentVideoBitrateBps * scale * 0.92));
}
