import {
	ALL_FORMATS,
	BlobSource,
	BufferTarget,
	Conversion,
	ConversionCanceledError,
	Input,
	Mp4OutputFormat,
	Output,
	Quality,
	type ConversionAudioOptions,
	type ConversionVideoOptions
} from 'mediabunny';
import { MB } from '$lib/core/presets';
import {
	computeVideoBudget,
	MIN_RETRY_VIDEO_BITRATE_BPS,
	MIN_VIDEO_BITRATE_BPS
} from '$lib/core/size-budget';
import type { VideoCompressionOptions, VideoFps, VideoResolution } from '$lib/core/types';
import { EtaEstimator } from '$lib/utils/eta';
import type { CompressionEngine, CompressionJob, CompressionResult } from '../engine.interface';
import { markWebCodecsUnhealthy, probeWebCodecs } from './webcodecs-probe';

const STALL_TIMEOUT_MS = 20_000;
const STALL_CHECK_INTERVAL_MS = 2_000;
const LOW_TARGET_BYTES = 5 * MB;
const LOW_VIDEO_BITRATE_BPS = 1_500_000;

function isGifFile(file: File): boolean {
	return file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
}

function buildOutputName(originalName: string): string {
	const dotIndex = originalName.lastIndexOf('.');
	const base = dotIndex > 0 ? originalName.slice(0, dotIndex) : originalName;
	return `${base}-fit.mp4`;
}

function toEvenDimension(value: number): number {
	const rounded = Math.round(value);
	const even = rounded % 2 === 0 ? rounded : rounded - 1;
	return Math.max(2, even);
}

function resolveTargetDimensions(
	sourceWidth: number,
	sourceHeight: number,
	option: VideoResolution,
	suggestedMaxHeight: number | null
): { width?: number; height?: number } {
	const maxDim =
		option === '1080p'
			? 1080
			: option === '720p'
				? 720
				: option === '480p'
					? 480
					: suggestedMaxHeight;

	if (!maxDim) {
		return {};
	}

	const isPortrait = sourceHeight > sourceWidth && sourceWidth > 0;
	if (isPortrait) {
		if (sourceWidth <= maxDim) {
			return {};
		}
		const scale = maxDim / sourceWidth;
		return {
			width: toEvenDimension(maxDim),
			height: toEvenDimension(sourceHeight * scale)
		};
	}

	if (sourceHeight <= maxDim) {
		return {};
	}

	const scale = maxDim / sourceHeight;
	return {
		width: toEvenDimension(sourceWidth * scale),
		height: toEvenDimension(maxDim)
	};
}

function resolveTargetFrameRate(
	option: VideoFps,
	suggestedMaxFps: number | null,
	sourceFps: number | null
): number | undefined {
	const desired = option === '30' ? 30 : option === '60' ? 60 : suggestedMaxFps;

	if (!desired) return undefined;
	if (sourceFps && sourceFps > 0 && desired >= sourceFps - 0.5) {
		return undefined;
	}
	return desired;
}

function createAbortError(): DOMException {
	return new DOMException('Compression cancelled.', 'AbortError');
}

interface ResolvedAudioConfig {
	bitrateBps: number;
	numberOfChannels: number;
	sampleRate: number;
	bitrateMode: 'constant' | 'variable';
}

async function resolveEncodableAudioConfig(
	codec: Exclude<VideoCompressionOptions['audioCodec'], 'mute'>,
	preferredBitrateBps: number,
	preferredChannels: number,
	preferredBitrateMode: 'constant' | 'variable'
): Promise<ResolvedAudioConfig | null> {
	const webCodecsCodec = codec === 'aac' ? 'mp4a.40.2' : 'opus';
	const bitrates =
		codec === 'aac'
			? [preferredBitrateBps, 96_000, 128_000, 160_000, 192_000]
			: [preferredBitrateBps, 64_000, 96_000, 128_000];
	const modes: Array<'constant' | 'variable'> =
		preferredBitrateMode === 'constant' ? ['constant', 'variable'] : ['variable', 'constant'];
	const channelOptions = preferredChannels === 1 ? [1, 2] : [2, 1];
	const seen = new Set<string>();

	for (const bitrateMode of modes) {
		for (const numberOfChannels of channelOptions) {
			for (const bitrateBps of bitrates) {
				const key = `${webCodecsCodec}|${bitrateMode}|${numberOfChannels}|${bitrateBps}`;
				if (seen.has(key)) continue;
				seen.add(key);

				try {
					const support = await AudioEncoder.isConfigSupported({
						codec: webCodecsCodec,
						sampleRate: 48_000,
						numberOfChannels,
						bitrate: bitrateBps,
						bitrateMode
					});
					if (support.supported) {
						return {
							bitrateBps,
							numberOfChannels,
							sampleRate: 48_000,
							bitrateMode
						};
					}
				} catch {
					continue;
				}
			}
		}
	}

	return null;
}

export class WebCodecsVideoEngine implements CompressionEngine {
	readonly kind = 'video' as const;

	private cancelled = false;
	private isBusy = false;
	private activeConversion: Conversion | null = null;
	private activeInput: Input | null = null;

	async compress(job: CompressionJob): Promise<CompressionResult> {
		if (this.isBusy) {
			throw new Error('Another video compression is already running.');
		}
		this.isBusy = true;
		this.cancelled = false;

		if (isGifFile(job.file)) {
			throw new Error('GIF files are routed to the fallback engine.');
		}

		job.onProgress({ phase: 'loading-engine', progress: 0, etaSeconds: null });

		const probe = await probeWebCodecs();
		if (this.cancelled) {
			throw createAbortError();
		}
		if (!probe.available) {
			throw new Error(probe.reason ?? 'WebCodecs is not available.');
		}

		const options: VideoCompressionOptions = job.videoOptions ?? {
			audioCodec: 'aac',
			resolution: 'auto',
			fps: 'auto'
		};

		if (options.audioCodec === 'opus' && !probe.audioEncodeOpus) {
			throw new Error('Opus WebCodecs encoding is unavailable in this browser.');
		}
		if (options.audioCodec === 'aac' && !probe.audioEncodeAac) {
			throw new Error('AAC WebCodecs encoding is unavailable in this browser.');
		}

		const input = new Input({
			source: new BlobSource(job.file),
			formats: ALL_FORMATS
		});
		this.activeInput = input;

		job.onProgress({ phase: 'preparing', progress: 0, etaSeconds: null });

		try {
			const videoTrack = await input.getPrimaryVideoTrack();
			if (!videoTrack) {
				throw new Error('No video track found in this file.');
			}

			const canDecode = await videoTrack.canDecode();
			if (!canDecode) {
				throw new Error(
					`Browser WebCodecs cannot decode input codec (${videoTrack.codec ?? 'unknown'}).`
				);
			}

			const durationSeconds = await input.computeDuration();
			const sourceWidth = videoTrack.displayWidth || videoTrack.codedWidth || 1280;
			const sourceHeight = videoTrack.displayHeight || videoTrack.codedHeight || 720;

			const budget = computeVideoBudget({
				targetBytes: job.targetBytes,
				durationSeconds,
				audioCodec: options.audioCodec,
				sourceWidth,
				sourceHeight
			});

			const dimensions = resolveTargetDimensions(
				sourceWidth,
				sourceHeight,
				options.resolution,
				budget.suggestedMaxHeight
			);
			let sourceFps: number | null = null;
			try {
				const stats = await videoTrack.computePacketStats(120);
				if (Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0) {
					sourceFps = stats.averagePacketRate;
				}
			} catch {
				sourceFps = null;
			}
			const frameRate = resolveTargetFrameRate(options.fps, budget.suggestedMaxFps, sourceFps);
			let hasSourceAudio = false;
			let audioChannels = 2;
			if (options.audioCodec !== 'mute') {
				try {
					const audioTrack = await input.getPrimaryAudioTrack();
					if (audioTrack) {
						hasSourceAudio = true;
						const sourceChannels = await audioTrack.getNumberOfChannels();
						if (sourceChannels === 1) {
							audioChannels = 1;
						}
					}
				} catch {
					audioChannels = 2;
				}
			}

			const isManualRetry = job.retryVideoBitrateBps !== undefined;
			const defaultHardwareAcceleration = probe.hardwareAcceleration ?? 'no-preference';
			const initialVideoBitrateBps = job.retryVideoBitrateBps ?? budget.videoBitrateBps;
			const useConstantOnFirstPass =
				initialVideoBitrateBps < LOW_VIDEO_BITRATE_BPS || job.targetBytes <= LOW_TARGET_BYTES;
			const preferredAudioMode: 'constant' | 'variable' =
				isManualRetry || useConstantOnFirstPass ? 'constant' : 'variable';

			let resolvedAudio: ResolvedAudioConfig = {
				bitrateBps: budget.audioBitrateBps,
				numberOfChannels: audioChannels,
				sampleRate: 48_000,
				bitrateMode: preferredAudioMode
			};

			if (options.audioCodec !== 'mute' && hasSourceAudio) {
				const supportedAudio = await resolveEncodableAudioConfig(
					options.audioCodec,
					budget.audioBitrateBps,
					audioChannels,
					preferredAudioMode
				);
				if (supportedAudio) {
					if (supportedAudio.bitrateBps !== budget.audioBitrateBps) {
						console.info(
							`[FitToLimit] Adjusted ${options.audioCodec.toUpperCase()} audio bitrate from ${budget.audioBitrateBps} to ${supportedAudio.bitrateBps} bps for browser encoder compatibility.`
						);
					}
					resolvedAudio = supportedAudio;
				} else {
					console.warn(
						`[FitToLimit] No supported ${options.audioCodec.toUpperCase()} AudioEncoder config found at 48 kHz.`
					);
				}
			}

			const minVideoBitrate = isManualRetry ? MIN_RETRY_VIDEO_BITRATE_BPS : MIN_VIDEO_BITRATE_BPS;
			const targetVideoBitrateBps = isManualRetry
				? Math.max(minVideoBitrate, job.retryVideoBitrateBps!)
				: Math.max(
						minVideoBitrate,
						budget.totalBitrateBps - (hasSourceAudio ? resolvedAudio.bitrateBps : 0)
					);
			const minFeasibleBytes = Math.ceil(
				((MIN_VIDEO_BITRATE_BPS +
					(options.audioCodec === 'mute' || !hasSourceAudio ? 0 : resolvedAudio.bitrateBps)) *
					durationSeconds) /
					8
			);

			const fallbackAudioBitrateMode: 'constant' | 'variable' =
				resolvedAudio.bitrateMode === 'constant' ? 'variable' : resolvedAudio.bitrateMode;

			job.onProgress({
				phase: 'compressing',
				progress: 0,
				etaSeconds: null,
				retrying: isManualRetry,
				minFeasibleBytes
			});

			const etaEstimator = new EtaEstimator();
			etaEstimator.reset();

			let finalBlob: Blob;

			if (isManualRetry && job.preferSoftware) {
				try {
					finalBlob = await this.runPass({
						input,
						videoBitrateBps: targetVideoBitrateBps,
						audioBitrateBps: resolvedAudio.bitrateBps,
						audioCodec: options.audioCodec,
						hasSourceAudio,
						audioChannels: resolvedAudio.numberOfChannels,
						audioSampleRate: resolvedAudio.sampleRate,
						dimensions,
						frameRate,
						hardwareAcceleration: 'prefer-software',
						bitrateMode: 'constant',
						audioBitrateMode: resolvedAudio.bitrateMode,
						job,
						etaEstimator,
						progressOffset: 0,
						progressSpan: 100,
						retrying: true
					});
				} catch (retryError) {
					if (retryError instanceof ConversionCanceledError || this.cancelled) {
						throw createAbortError();
					}
					console.warn(
						'[FitToLimit] Software retry pass failed, falling back to CPU engine:',
						retryError
					);
					throw retryError;
				}
			} else if (!isManualRetry && useConstantOnFirstPass) {
				try {
					finalBlob = await this.runPass({
						input,
						videoBitrateBps: targetVideoBitrateBps,
						audioBitrateBps: resolvedAudio.bitrateBps,
						audioCodec: options.audioCodec,
						hasSourceAudio,
						audioChannels: resolvedAudio.numberOfChannels,
						audioSampleRate: resolvedAudio.sampleRate,
						dimensions,
						frameRate,
						hardwareAcceleration: defaultHardwareAcceleration,
						bitrateMode: 'constant',
						audioBitrateMode: resolvedAudio.bitrateMode,
						job,
						etaEstimator,
						progressOffset: 0,
						progressSpan: 100,
						retrying: false
					});
				} catch (cbrError) {
					if (cbrError instanceof ConversionCanceledError || this.cancelled) {
						throw createAbortError();
					}
					console.warn(
						'[FitToLimit] Constant bitrate pass failed, retrying with variable bitrate:',
						cbrError
					);
					etaEstimator.reset();
					finalBlob = await this.runPass({
						input,
						videoBitrateBps: targetVideoBitrateBps,
						audioBitrateBps: resolvedAudio.bitrateBps,
						audioCodec: options.audioCodec,
						hasSourceAudio,
						audioChannels: resolvedAudio.numberOfChannels,
						audioSampleRate: resolvedAudio.sampleRate,
						dimensions,
						frameRate,
						hardwareAcceleration: defaultHardwareAcceleration,
						bitrateMode: 'variable',
						audioBitrateMode: fallbackAudioBitrateMode,
						job,
						etaEstimator,
						progressOffset: 0,
						progressSpan: 100,
						retrying: false
					});
				}
			} else {
				finalBlob = await this.runPass({
					input,
					videoBitrateBps: targetVideoBitrateBps,
					audioBitrateBps: resolvedAudio.bitrateBps,
					audioCodec: options.audioCodec,
					hasSourceAudio,
					audioChannels: resolvedAudio.numberOfChannels,
					audioSampleRate: resolvedAudio.sampleRate,
					dimensions,
					frameRate,
					hardwareAcceleration: defaultHardwareAcceleration,
					bitrateMode: isManualRetry ? 'constant' : 'variable',
					audioBitrateMode: resolvedAudio.bitrateMode,
					job,
					etaEstimator,
					progressOffset: 0,
					progressSpan: 100,
					retrying: isManualRetry
				});
			}

			if (this.cancelled) {
				throw createAbortError();
			}

			return {
				blob: finalBlob,
				outputName: buildOutputName(job.file.name),
				outputBytes: finalBlob.size,
				usedVideoBitrateBps: targetVideoBitrateBps,
				effectiveTargetBytes: budget.effectiveTargetBytes,
				minFeasibleBytes,
				backend: 'webcodecs'
			};
		} catch (error) {
			if (error instanceof ConversionCanceledError || this.cancelled) {
				throw createAbortError();
			}
			throw error;
		} finally {
			this.activeConversion = null;
			this.activeInput = null;
			this.isBusy = false;
			try {
				input.dispose();
			} catch {
				void 0;
			}
		}
	}

	private async runPass(params: {
		input: Input;
		videoBitrateBps: number;
		audioBitrateBps: number;
		audioCodec: VideoCompressionOptions['audioCodec'];
		hasSourceAudio: boolean;
		audioChannels: number;
		audioSampleRate: number;
		dimensions: { width?: number; height?: number };
		frameRate: number | undefined;
		hardwareAcceleration: 'no-preference' | 'prefer-hardware' | 'prefer-software';
		bitrateMode: 'constant' | 'variable';
		audioBitrateMode: 'constant' | 'variable';
		job: CompressionJob;
		etaEstimator: EtaEstimator;
		progressOffset: number;
		progressSpan: number;
		retrying?: boolean;
	}): Promise<Blob> {
		const target = new BufferTarget();
		const output = new Output({
			format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
			target
		});

		const videoConfig: ConversionVideoOptions = {
			codec: 'avc',
			quality: new Quality({
				bitrate: params.videoBitrateBps,
				bitrateMode: params.bitrateMode
			}),
			keyFrameInterval: 5,
			hardwareAcceleration: params.hardwareAcceleration,
			forceTranscode: true,
			fit: params.dimensions.width && params.dimensions.height ? 'contain' : undefined,
			width: params.dimensions.width,
			height: params.dimensions.height,
			frameRate: params.frameRate
		};

		const audioConfig: ConversionAudioOptions =
			params.audioCodec === 'mute'
				? { discard: true }
				: {
						codec: params.audioCodec,
						quality: new Quality({
							bitrate: params.audioBitrateBps,
							bitrateMode: params.audioBitrateMode
						}),
						sampleRate: params.audioSampleRate,
						numberOfChannels: params.audioChannels,
						forceTranscode: true
					};

		const conversion = await Conversion.init({
			input: params.input,
			output,
			tracks: 'primary',
			showWarnings: false,
			copy: false,
			video: videoConfig,
			audio: audioConfig
		});

		if (!conversion.isValid) {
			const reasons = conversion.discardedTracks
				.map((entry) => entry.reason)
				.filter(Boolean)
				.join(', ');
			throw new Error(
				`WebCodecs conversion is not valid for this file (${reasons || 'unsupported track'}).`
			);
		}

		if (params.audioCodec !== 'mute' && params.hasSourceAudio) {
			const droppedAudio = conversion.discardedTracks.find(
				(entry) =>
					entry.track.isAudioTrack() &&
					entry.reason !== 'discarded_by_user' &&
					entry.reason !== 'max_track_count_reached' &&
					entry.reason !== 'max_track_count_of_type_reached'
			);
			if (droppedAudio) {
				throw new Error(
					`Audio track could not be encoded with ${params.audioCodec.toUpperCase()} (${droppedAudio.reason}).`
				);
			}
		}

		if (this.cancelled) {
			await conversion.cancel();
			throw createAbortError();
		}

		this.activeConversion = conversion;

		let lastProgressAt = performance.now();
		let stalled = false;

		conversion.onProgress = (rawProgress) => {
			if (this.cancelled) return;
			lastProgressAt = performance.now();
			const clamped = Math.max(0, Math.min(1, rawProgress));
			const etaSeconds = params.etaEstimator.update(clamped);
			const percent = params.progressOffset + clamped * params.progressSpan;
			params.job.onProgress({
				phase: 'compressing',
				progress: Math.min(99, Math.round(percent)),
				etaSeconds,
				retrying: params.retrying
			});
		};

		const stallTimer = setInterval(() => {
			if (this.cancelled) return;
			if (performance.now() - lastProgressAt > STALL_TIMEOUT_MS) {
				stalled = true;
				markWebCodecsUnhealthy('WebCodecs encoder stopped responding during compression.');
				void conversion.cancel();
			}
		}, STALL_CHECK_INTERVAL_MS);

		try {
			await conversion.execute();
		} catch (error) {
			if (stalled) {
				throw new Error('WebCodecs encoder stopped responding.');
			}
			throw error;
		} finally {
			clearInterval(stallTimer);
			if (this.activeConversion === conversion) {
				this.activeConversion = null;
			}
		}

		if (!target.buffer) {
			throw new Error('WebCodecs produced an empty output buffer.');
		}

		return new Blob([target.buffer], { type: 'video/mp4' });
	}

	cancel(): void {
		this.cancelled = true;
		if (this.activeConversion) {
			void this.activeConversion.cancel();
		}
	}

	dispose(): void {
		this.cancel();
	}
}
