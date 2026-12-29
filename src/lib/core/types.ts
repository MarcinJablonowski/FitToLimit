export type MediaMode = 'video' | 'image';

export type VideoAudioCodec = 'aac' | 'opus' | 'mute';
export type VideoResolution = 'auto' | '1080p' | '720p' | '480p';
export type VideoFps = 'auto' | '60' | '30';

export type ImageOutputFormat = 'original' | 'webp' | 'jpg';
export type ImageMaxSize = 'auto' | '2560' | '1920' | '1280';

export interface VideoCompressionOptions {
	audioCodec: VideoAudioCodec;
	resolution: VideoResolution;
	fps: VideoFps;
}

export interface ImageCompressionOptions {
	format: ImageOutputFormat;
	maxSize: ImageMaxSize;
}

export interface CompressionPreset {
	id: string;
	label: string;
	bytes: number;
}

export type QueueItemStatus =
	| 'waiting'
	| 'preparing'
	| 'loading-engine'
	| 'compressing'
	| 'done'
	| 'already-fits'
	| 'error'
	| 'cancelled';

export interface QueueItem {
	id: string;
	file: File;
	name: string;
	mode: MediaMode;
	sourceBytes: number;
	targetBytes: number;
	targetLabel: string;
	status: QueueItemStatus;
	progress: number;
	etaSeconds: number | null;
	outputBlob: Blob | null;
	outputBytes: number | null;
	outputName: string | null;
	errorMessage: string | null;
	isRetrying: boolean;
	lastVideoBitrateBps: number | null;
	effectiveTargetBytes: number | null;
	minFeasibleBytes: number | null;
	retryCount: number;
	retryErrorMessage: string | null;
	lastBackend: 'webcodecs' | 'ffmpeg' | null;
	videoOptions: VideoCompressionOptions | null;
	imageOptions: ImageCompressionOptions | null;
}

export interface FaqEntry {
	question: string;
	answer: string;
}

export interface RouteSeoConfig {
	path: string;
	title: string;
	description: string;
	headline: string;
	subline: string;
	defaultMode: MediaMode;
	defaultTargetBytes: number;
}
