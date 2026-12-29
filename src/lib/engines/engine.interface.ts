import type { ImageCompressionOptions, VideoCompressionOptions } from '$lib/core/types';

export interface CompressionProgressEvent {
	phase: 'preparing' | 'loading-engine' | 'compressing';
	progress: number;
	etaSeconds: number | null;
	retrying?: boolean;
	minFeasibleBytes?: number;
}

export interface CompressionResult {
	blob: Blob;
	outputName: string;
	outputBytes: number;
	usedVideoBitrateBps?: number;
	effectiveTargetBytes?: number;
	minFeasibleBytes?: number;
	backend?: 'webcodecs' | 'ffmpeg';
}

export interface CompressionJob {
	file: File;
	targetBytes: number;
	videoOptions?: VideoCompressionOptions;
	imageOptions?: ImageCompressionOptions;
	retryVideoBitrateBps?: number;
	preferSoftware?: boolean;
	onProgress: (event: CompressionProgressEvent) => void;
}

export interface CompressionEngine {
	readonly kind: 'video' | 'image';
	compress(job: CompressionJob): Promise<CompressionResult>;
	cancel(): void;
	dispose(): void;
}
