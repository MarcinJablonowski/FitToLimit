import { describe, expect, it } from 'vitest';
import { MB } from '$lib/core/presets';
import {
	buildFfmpegArgs,
	buildOutputFileName,
	buildRetryArgs,
	extractInputExtension,
	isGifFile
} from '$lib/engines/video-ffmpeg/command-builder';

describe('command-builder helpers', () => {
	it('detects GIF files by mime type or extension', () => {
		expect(isGifFile('clip.GIF', '')).toBe(true);
		expect(isGifFile('clip.bin', 'image/gif')).toBe(true);
		expect(isGifFile('clip.mp4', 'video/mp4')).toBe(false);
	});

	it('extracts lowercase extension with .mp4 fallback', () => {
		expect(extractInputExtension('video.MOV')).toBe('.mov');
		expect(extractInputExtension('video')).toBe('.mp4');
	});

	it('builds output file name ending in -fit.mp4', () => {
		expect(buildOutputFileName('my.clip.mov')).toBe('my.clip-fit.mp4');
		expect(buildOutputFileName('clip')).toBe('clip-fit.mp4');
	});
});

describe('buildFfmpegArgs', () => {
	it('uses aac and VBV rate control when audioCodec is aac', () => {
		const plan = buildFfmpegArgs({
			inputName: 'in.mp4',
			outputName: 'out.mp4',
			targetBytes: 10 * MB,
			probe: { durationSeconds: 20, width: 1280, height: 720, isGif: false },
			options: { audioCodec: 'aac', resolution: 'auto', fps: 'auto' },
			originalFileName: 'source.mp4',
			threads: 4
		});
		expect(plan.audioCodec).toBe('aac');
		expect(plan.args).toContain('aac');
		expect(plan.args).toContain('-maxrate');
		expect(plan.args).toContain('-bufsize');
		expect(plan.args).toContain('+faststart');
		expect(plan.args).toContain('threads=4:lookahead-threads=1');
		expect(plan.outputFileName).toBe('source-fit.mp4');
	});

	it('keeps opus codec instead of switching to aac', () => {
		const plan = buildFfmpegArgs({
			inputName: 'in.mp4',
			outputName: 'out.mp4',
			targetBytes: 10 * MB,
			probe: { durationSeconds: 20, width: 1280, height: 720, isGif: false },
			options: { audioCodec: 'opus', resolution: 'auto', fps: 'auto' },
			originalFileName: 'source.mp4'
		});
		expect(plan.audioCodec).toBe('opus');
		expect(plan.args).toContain('libopus');
		expect(plan.args).not.toContain('aac');
	});

	it('forces mute for GIF inputs and respects manual resolution and fps', () => {
		const plan = buildFfmpegArgs({
			inputName: 'in.gif',
			outputName: 'out.mp4',
			targetBytes: 2 * MB,
			probe: { durationSeconds: 5, width: 1080, height: 1920, isGif: true },
			options: { audioCodec: 'aac', resolution: '720p', fps: '30' },
			originalFileName: 'loop.gif'
		});
		expect(plan.audioCodec).toBe('mute');
		expect(plan.args).toContain('-an');
		expect(plan.args.join(' ')).toContain("scale='min(720,iw)':-2");
		expect(plan.args.join(' ')).toContain("fps=fps='min(source_fps,30)'");
	});

	it('lowers video bitrate on retry plan', () => {
		const probe = { durationSeconds: 20, width: 1280, height: 720, isGif: false };
		const options = {
			audioCodec: 'aac' as const,
			resolution: 'auto' as const,
			fps: 'auto' as const
		};
		const first = buildFfmpegArgs({
			inputName: 'in.mp4',
			outputName: 'out.mp4',
			targetBytes: 10 * MB,
			probe,
			options,
			originalFileName: 'source.mp4'
		});
		const retry = buildRetryArgs({
			previousPlan: first,
			inputName: 'in.mp4',
			outputName: 'out2.mp4',
			targetBytes: 10 * MB,
			effectiveTargetBytes: first.effectiveTargetBytes,
			actualBytes: 12 * MB,
			probe,
			options,
			originalFileName: 'source.mp4'
		});
		expect(retry.videoBitrateBps).toBeLessThan(first.videoBitrateBps);
	});
});
