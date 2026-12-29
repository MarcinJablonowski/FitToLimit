import type { CompressionEngine, CompressionJob, CompressionResult } from '../engine.interface';
import { FfmpegVideoEngine } from '../video-ffmpeg/ffmpeg.engine';
import { getCachedWebCodecsProbe, probeWebCodecs } from '../video-webcodecs/webcodecs-probe';
import { WebCodecsVideoEngine } from '../video-webcodecs/webcodecs.engine';

export type VideoEngineBackend = 'webcodecs' | 'ffmpeg';

function isGifFile(file: File): boolean {
	return file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
}

export class HybridVideoEngine implements CompressionEngine {
	readonly kind = 'video' as const;

	private primaryEngine: WebCodecsVideoEngine | null = new WebCodecsVideoEngine();
	private fallbackEngine: FfmpegVideoEngine | null = null;
	private activeEngine: CompressionEngine | null = null;

	getActiveBackend(): VideoEngineBackend {
		const cached = getCachedWebCodecsProbe();
		if (cached && !cached.available) {
			return 'ffmpeg';
		}
		return this.primaryEngine ? 'webcodecs' : 'ffmpeg';
	}

	private getFallbackEngine(): FfmpegVideoEngine {
		if (!this.fallbackEngine) {
			this.fallbackEngine = new FfmpegVideoEngine();
		}
		return this.fallbackEngine;
	}

	async compress(job: CompressionJob): Promise<CompressionResult> {
		const skipWebCodecs = isGifFile(job.file);

		if (this.primaryEngine && !skipWebCodecs) {
			const probe = await probeWebCodecs();
			if (probe.available) {
				this.activeEngine = this.primaryEngine;
				try {
					return await this.primaryEngine.compress(job);
				} catch (error) {
					if (error instanceof DOMException && error.name === 'AbortError') {
						throw error;
					}
					console.warn('[FitToLimit] WebCodecs engine failed, falling back to CPU engine:', error);
				} finally {
					this.activeEngine = null;
				}
			} else {
				console.warn('[FitToLimit] WebCodecs unavailable, using CPU fallback:', probe.reason);
			}
		}

		const fallback = this.getFallbackEngine();
		this.activeEngine = fallback;
		try {
			return await fallback.compress(job);
		} finally {
			this.activeEngine = null;
		}
	}

	cancel(): void {
		this.activeEngine?.cancel();
		this.primaryEngine?.cancel();
		this.fallbackEngine?.cancel();
	}

	dispose(): void {
		this.primaryEngine?.dispose();
		this.fallbackEngine?.dispose();
		this.primaryEngine = null;
		this.fallbackEngine = null;
		this.activeEngine = null;
	}
}
