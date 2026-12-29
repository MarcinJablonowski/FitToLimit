import { MB } from '$lib/core/presets';
import { computeRetryBitrateBps, computeVideoBudget } from '$lib/core/size-budget';
import type {
	VideoAudioCodec,
	VideoCompressionOptions,
	VideoFps,
	VideoResolution
} from '$lib/core/types';

export interface VideoProbeInfo {
	durationSeconds: number;
	width: number;
	height: number;
	isGif: boolean;
}

export interface FfmpegCommandPlan {
	args: string[];
	videoBitrateBps: number;
	audioBitrateBps: number;
	effectiveTargetBytes: number;
	minFeasibleBytes: number;
	audioCodec: VideoAudioCodec;
	targetMaxHeight: number | null;
	targetFps: number | null;
	outputFileName: string;
	outputExtension: string;
}

const RESOLUTION_HEIGHT_MAP: Record<Exclude<VideoResolution, 'auto'>, number> = {
	'1080p': 1080,
	'720p': 720,
	'480p': 480
};

export function isGifFile(fileName: string, mimeType: string): boolean {
	return mimeType === 'image/gif' || fileName.toLowerCase().endsWith('.gif');
}

export function extractInputExtension(fileName: string): string {
	const dot = fileName.lastIndexOf('.');
	if (dot === -1 || dot === fileName.length - 1) return '.mp4';
	return fileName.slice(dot).toLowerCase();
}

export function buildOutputFileName(originalName: string): string {
	const dot = originalName.lastIndexOf('.');
	const base = dot > 0 ? originalName.slice(0, dot) : originalName;
	return `${base}-fit.mp4`;
}

export function resolveTargetMaxHeight(
	requested: VideoResolution,
	suggestedMaxHeight: number | null
): number | null {
	if (requested !== 'auto') {
		return RESOLUTION_HEIGHT_MAP[requested];
	}
	return suggestedMaxHeight;
}

export function resolveTargetFps(
	requested: VideoFps,
	suggestedMaxFps: number | null
): number | null {
	if (requested !== 'auto') {
		return Number(requested);
	}
	return suggestedMaxFps;
}

function buildScaleFilter(
	maxHeight: number | null,
	sourceWidth: number,
	sourceHeight: number
): string {
	if (!maxHeight) {
		return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
	}

	const isPortrait = sourceHeight > sourceWidth && sourceWidth > 0;
	if (isPortrait) {
		return `scale='min(${maxHeight},iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
	}
	return `scale=-2:'min(${maxHeight},ih)',scale=trunc(iw/2)*2:trunc(ih/2)*2`;
}

export function buildFfmpegArgs(params: {
	inputName: string;
	outputName: string;
	targetBytes: number;
	probe: VideoProbeInfo;
	options: VideoCompressionOptions;
	originalFileName: string;
	overrideVideoBitrateBps?: number;
	threads?: number;
}): FfmpegCommandPlan {
	const {
		inputName,
		outputName,
		targetBytes,
		probe,
		options,
		originalFileName,
		overrideVideoBitrateBps,
		threads
	} = params;

	const effectiveAudioCodec: VideoAudioCodec = probe.isGif ? 'mute' : options.audioCodec;
	const budget = computeVideoBudget({
		targetBytes,
		durationSeconds: probe.durationSeconds,
		audioCodec: effectiveAudioCodec,
		sourceWidth: probe.width,
		sourceHeight: probe.height
	});

	const videoBitrateBps = overrideVideoBitrateBps ?? budget.videoBitrateBps;
	const isTightTarget = probe.durationSeconds < 10 || targetBytes <= 5 * MB;
	const maxrateBps = isTightTarget ? videoBitrateBps : Math.floor(videoBitrateBps * 1.1);
	const bufsizeBps = Math.floor(videoBitrateBps * (isTightTarget ? 0.75 : 2));

	const targetMaxHeight = resolveTargetMaxHeight(options.resolution, budget.suggestedMaxHeight);
	const targetFps = resolveTargetFps(options.fps, budget.suggestedMaxFps);

	const filters: string[] = [];
	const needsEvenFix =
		probe.width <= 0 || probe.height <= 0 || probe.width % 2 !== 0 || probe.height % 2 !== 0;
	if (targetMaxHeight || needsEvenFix) {
		filters.push(buildScaleFilter(targetMaxHeight, probe.width, probe.height));
	}
	if (targetFps) {
		filters.push(`fps=fps='min(source_fps,${targetFps})'`);
	}

	const args: string[] = ['-y'];

	if (threads && threads > 1) {
		args.push('-threads', '2');
	}

	args.push('-i', inputName, '-map', '0:v:0');

	if (effectiveAudioCodec === 'mute') {
		args.push('-an');
	} else {
		args.push('-map', '0:a:0?');
		if (effectiveAudioCodec === 'opus') {
			args.push(
				'-c:a',
				'libopus',
				'-ar',
				'24000',
				'-sample_fmt',
				's16',
				'-b:a',
				`${budget.audioBitrateBps}`,
				'-strict',
				'-2'
			);
		} else {
			args.push('-c:a', 'aac', '-b:a', `${budget.audioBitrateBps}`);
		}
	}

	if (filters.length > 0) {
		args.push('-vf', filters.join(','));
	}

	args.push(
		'-c:v',
		'libx264',
		'-preset',
		'ultrafast',
		'-pix_fmt',
		'yuv420p',
		'-b:v',
		`${videoBitrateBps}`,
		'-maxrate',
		`${maxrateBps}`,
		'-bufsize',
		`${bufsizeBps}`,
		'-movflags',
		'+faststart'
	);

	if (threads && threads > 1) {
		args.push(
			'-filter_threads',
			'2',
			'-threads',
			`${threads}`,
			'-x264-params',
			`threads=${threads}:lookahead-threads=1`
		);
	}

	args.push(outputName);

	return {
		args,
		videoBitrateBps,
		audioBitrateBps: budget.audioBitrateBps,
		effectiveTargetBytes: budget.effectiveTargetBytes,
		minFeasibleBytes: budget.minFeasibleBytes,
		audioCodec: effectiveAudioCodec,
		targetMaxHeight,
		targetFps,
		outputFileName: buildOutputFileName(originalFileName),
		outputExtension: '.mp4'
	};
}

export function buildRetryArgs(params: {
	previousPlan: FfmpegCommandPlan;
	inputName: string;
	outputName: string;
	targetBytes: number;
	effectiveTargetBytes: number;
	actualBytes: number;
	probe: VideoProbeInfo;
	options: VideoCompressionOptions;
	originalFileName: string;
	threads?: number;
}): FfmpegCommandPlan {
	const nextVideoBitrateBps = computeRetryBitrateBps(
		params.previousPlan.videoBitrateBps,
		params.effectiveTargetBytes,
		params.actualBytes
	);
	return buildFfmpegArgs({
		inputName: params.inputName,
		outputName: params.outputName,
		targetBytes: params.targetBytes,
		probe: params.probe,
		options: params.options,
		originalFileName: params.originalFileName,
		overrideVideoBitrateBps: nextVideoBitrateBps,
		threads: params.threads
	});
}
