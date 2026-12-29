import type { FFFSType, FFmpeg } from '@ffmpeg/ffmpeg';
import type { VideoCompressionOptions } from '$lib/core/types';
import { detectCapabilities } from '$lib/utils/capabilities';
import { EtaEstimator } from '$lib/utils/eta';
import type { CompressionEngine, CompressionJob, CompressionResult } from '../engine.interface';
import {
	buildFfmpegArgs,
	extractInputExtension,
	isGifFile,
	type VideoProbeInfo
} from './command-builder';
import { loadFfmpegInstance } from './ffmpeg-loader';

const DEFAULT_VIDEO_OPTIONS: VideoCompressionOptions = {
	audioCodec: 'aac',
	resolution: 'auto',
	fps: 'auto'
};

const MAX_ERROR_LOGS = 25;
const MAX_LOG_LINE_LENGTH = 240;

function isAv1StreamLog(line: string): boolean {
	if (/Video:\s*av1\b/i.test(line)) return true;
	const lower = line.toLowerCase();
	return (
		lower.includes('av1') &&
		(lower.includes('function not implemented') || lower.includes('failed to get pixel format'))
	);
}

const AV1_UNSUPPORTED_MESSAGE =
	'AV1 videos are not supported by the fallback CPU engine yet. Try an H.264 MP4 or VP9 WebM.';

const OPUS_UNSUPPORTED_MESSAGE =
	'Opus audio is not available in the fallback CPU engine. Switch Audio to AAC or Mute.';

function classifyFfmpegError(logs: string[]): string {
	const joined = logs.join('\n').toLowerCase();
	if (
		joined.includes('av1') &&
		(joined.includes('function not implemented') || joined.includes('failed to get pixel format'))
	) {
		return AV1_UNSUPPORTED_MESSAGE;
	}
	if (joined.includes('out of memory') || joined.includes('cannot allocate memory')) {
		return 'This file is too large for browser memory. Try a smaller clip.';
	}
	return 'Could not compress this video file.';
}

function parseDurationFromLogs(logs: string[]): number | null {
	for (const line of logs) {
		const match = line.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
		if (match) {
			return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
		}
	}
	return null;
}

function parseDimensionsFromLogs(logs: string[]): { width: number; height: number } | null {
	for (const line of logs) {
		if (!line.includes('Video:')) continue;
		const match = line.match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,]|$)/);
		if (match) {
			return { width: Number(match[1]), height: Number(match[2]) };
		}
	}
	return null;
}

function probeVideoInBrowser(file: File): Promise<VideoProbeInfo | null> {
	if (typeof document === 'undefined' || isGifFile(file.name, file.type)) {
		return Promise.resolve(null);
	}

	return new Promise((resolve) => {
		const url = URL.createObjectURL(file);
		const video = document.createElement('video');
		video.preload = 'metadata';
		video.muted = true;

		const finish = (info: VideoProbeInfo | null) => {
			URL.revokeObjectURL(url);
			video.removeAttribute('src');
			video.load();
			resolve(info);
		};

		const timer = setTimeout(() => finish(null), 4000);

		video.onloadedmetadata = () => {
			clearTimeout(timer);
			if (!Number.isFinite(video.duration) || video.duration <= 0) {
				finish(null);
				return;
			}
			finish({
				durationSeconds: video.duration,
				width: video.videoWidth,
				height: video.videoHeight,
				isGif: false
			});
		};

		video.onerror = () => {
			clearTimeout(timer);
			finish(null);
		};

		video.src = url;
	});
}

async function probeWithFfmpeg(
	ffmpeg: FFmpeg,
	inputPath: string,
	fallback: VideoProbeInfo | null,
	isGif: boolean
): Promise<VideoProbeInfo & { isAv1: boolean }> {
	const logs: string[] = [];
	let isAv1 = false;
	const onLog = ({ message }: { message: string }) => {
		logs.push(message);
		if (isAv1StreamLog(message)) {
			isAv1 = true;
		}
	};

	ffmpeg.on('log', onLog);
	try {
		await ffmpeg.exec(['-i', inputPath]);
	} catch {
		void 0;
	} finally {
		ffmpeg.off('log', onLog);
	}

	const duration = parseDurationFromLogs(logs) ?? fallback?.durationSeconds ?? 10;
	const dims = parseDimensionsFromLogs(logs) ?? {
		width: fallback?.width ?? 1280,
		height: fallback?.height ?? 720
	};

	return {
		durationSeconds: Math.max(0.5, duration),
		width: Math.max(2, dims.width),
		height: Math.max(2, dims.height),
		isGif,
		isAv1
	};
}

export class FfmpegVideoEngine implements CompressionEngine {
	readonly kind = 'video' as const;

	private ffmpeg: FFmpeg | null = null;
	private multiThreaded = false;
	private nextRequestId = 1;
	private isBusy = false;
	private cancelled = false;

	private async ensureFfmpeg(
		onProgress: CompressionJob['onProgress']
	): Promise<{ ffmpeg: FFmpeg; multiThreaded: boolean }> {
		if (this.ffmpeg) {
			return { ffmpeg: this.ffmpeg, multiThreaded: this.multiThreaded };
		}

		const { multiThreadSupported } = detectCapabilities();
		onProgress({ phase: 'loading-engine', progress: 0, etaSeconds: null });

		const loaded = await loadFfmpegInstance(multiThreadSupported, (ratio) => {
			if (this.cancelled) return;
			onProgress({
				phase: 'loading-engine',
				progress: Math.min(100, Math.round(ratio * 100)),
				etaSeconds: null
			});
		});

		if (this.cancelled) {
			try {
				loaded.ffmpeg.terminate();
			} catch {
				void 0;
			}
			throw new DOMException('Compression cancelled', 'AbortError');
		}

		this.ffmpeg = loaded.ffmpeg;
		this.multiThreaded = loaded.multiThreaded;
		return loaded;
	}

	private releaseFfmpeg(): void {
		if (this.ffmpeg) {
			try {
				this.ffmpeg.terminate();
			} catch {
				void 0;
			}
			this.ffmpeg = null;
		}
	}

	async compress(job: CompressionJob): Promise<CompressionResult> {
		if (this.isBusy) {
			throw new Error('Another video compression is already running.');
		}

		this.isBusy = true;
		this.cancelled = false;

		const requestId = this.nextRequestId++;
		const mountDir = `/work_${requestId}`;
		const inputExt = extractInputExtension(job.file.name);
		const fallbackInputName = `in_${requestId}${inputExt}`;
		const outputName = `out_${requestId}.mp4`;
		const options: VideoCompressionOptions = {
			...(job.videoOptions ?? DEFAULT_VIDEO_OPTIONS)
		};

		let activeFfmpeg: FFmpeg | null = null;
		let inputPath = fallbackInputName;

		try {
			const isGif = isGifFile(job.file.name, job.file.type);
			if (!isGif && options.audioCodec === 'opus') {
				throw new Error(OPUS_UNSUPPORTED_MESSAGE);
			}
			if (job.file.size <= job.targetBytes && !isGif) {
				return {
					blob: job.file,
					outputName: job.file.name,
					outputBytes: job.file.size
				};
			}

			const [{ ffmpeg, multiThreaded }, browserProbe] = await Promise.all([
				this.ensureFfmpeg(job.onProgress),
				probeVideoInBrowser(job.file)
			]);

			if (this.cancelled) {
				throw new DOMException('Compression cancelled', 'AbortError');
			}

			activeFfmpeg = ffmpeg;
			const threads = multiThreaded
				? Math.min(8, Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2)))
				: 1;

			console.info(`[FitToLimit] Compressing "${job.file.name}" using ${threads} thread(s)`);
			job.onProgress({ phase: 'preparing', progress: 0, etaSeconds: null });

			const canUseWorkerFs = !job.file.name.includes(':') && !job.file.name.includes('/');
			if (canUseWorkerFs) {
				try {
					await ffmpeg.createDir(mountDir);
					await ffmpeg.mount('WORKERFS' as FFFSType, { files: [job.file] }, mountDir);
					inputPath = `${mountDir}/${job.file.name}`;
				} catch (mountError) {
					console.warn(
						'[FitToLimit] WORKERFS mount unavailable, falling back to RAM copy:',
						mountError
					);
					const rawBuffer = await job.file.arrayBuffer();
					await ffmpeg.writeFile(fallbackInputName, new Uint8Array(rawBuffer));
					inputPath = fallbackInputName;
				}
			} else {
				const rawBuffer = await job.file.arrayBuffer();
				await ffmpeg.writeFile(fallbackInputName, new Uint8Array(rawBuffer));
				inputPath = fallbackInputName;
			}

			const headerProbe = await probeWithFfmpeg(ffmpeg, inputPath, browserProbe, isGif);
			if (headerProbe.isAv1) {
				console.warn(`[FitToLimit] Detected unsupported AV1 stream in "${job.file.name}"`);
				throw new Error(AV1_UNSUPPORTED_MESSAGE);
			}

			const probe: VideoProbeInfo =
				browserProbe && browserProbe.durationSeconds > 0 && browserProbe.width > 0 && !isGif
					? browserProbe
					: {
							durationSeconds: headerProbe.durationSeconds,
							width: headerProbe.width,
							height: headerProbe.height,
							isGif
						};

			const etaEstimator = new EtaEstimator();
			etaEstimator.reset();
			const recentLogs: string[] = [];
			const isRetrying = job.retryVideoBitrateBps !== undefined;

			const handleLog = ({ message }: { message: string }) => {
				if (message.includes('Last message repeated')) return;
				const trimmed =
					message.length > MAX_LOG_LINE_LENGTH
						? `${message.slice(0, MAX_LOG_LINE_LENGTH)}...`
						: message;
				recentLogs.push(trimmed);
				if (recentLogs.length > MAX_ERROR_LOGS) {
					recentLogs.shift();
				}
			};

			const handleProgress = ({ progress }: { progress: number }) => {
				if (this.cancelled) return;
				const clamped = Math.max(0, Math.min(1, progress));
				const overall = Math.min(99, Math.round(clamped * 100));
				const etaSeconds = etaEstimator.update(clamped);

				job.onProgress({
					phase: 'compressing',
					progress: overall,
					etaSeconds,
					retrying: isRetrying
				});
			};

			ffmpeg.on('log', handleLog);
			ffmpeg.on('progress', handleProgress);
			try {
				const plan = buildFfmpegArgs({
					inputName: inputPath,
					outputName,
					targetBytes: job.targetBytes,
					probe,
					options,
					originalFileName: job.file.name,
					overrideVideoBitrateBps: job.retryVideoBitrateBps,
					threads
				});

				etaEstimator.reset();
				job.onProgress({
					phase: 'compressing',
					progress: 1,
					etaSeconds: null,
					retrying: isRetrying,
					minFeasibleBytes: plan.minFeasibleBytes
				});

				const exitCode = await ffmpeg.exec(plan.args);
				if (this.cancelled) {
					throw new DOMException('Compression cancelled', 'AbortError');
				}
				if (exitCode !== 0) {
					console.error('[FitToLimit] FFmpeg failed:\n' + recentLogs.join('\n'));
					throw new Error(classifyFfmpegError(recentLogs));
				}

				const outputData = (await ffmpeg.readFile(outputName)) as Uint8Array;
				const copy = new Uint8Array(outputData.byteLength);
				copy.set(outputData);
				const blob = new Blob([copy.buffer], { type: 'video/mp4' });

				job.onProgress({
					phase: 'compressing',
					progress: 100,
					etaSeconds: 0,
					retrying: isRetrying
				});

				return {
					blob,
					outputName: plan.outputFileName,
					outputBytes: blob.size,
					usedVideoBitrateBps: plan.videoBitrateBps,
					effectiveTargetBytes: plan.effectiveTargetBytes,
					minFeasibleBytes: plan.minFeasibleBytes,
					backend: 'ffmpeg'
				};
			} catch (execError) {
				if (!this.cancelled && recentLogs.length > 0) {
					console.error('[FitToLimit] FFmpeg aborted:', execError, '\n' + recentLogs.join('\n'));
				}
				throw execError;
			} finally {
				ffmpeg.off('progress', handleProgress);
				ffmpeg.off('log', handleLog);
			}
		} catch (error) {
			if (this.cancelled) {
				throw new DOMException('Compression cancelled', 'AbortError');
			}
			throw error;
		} finally {
			if (activeFfmpeg && !this.cancelled) {
				this.releaseFfmpeg();
			}
			this.isBusy = false;
		}
	}

	cancel(): void {
		this.cancelled = true;
		this.releaseFfmpeg();
	}

	dispose(): void {
		this.cancel();
	}
}
