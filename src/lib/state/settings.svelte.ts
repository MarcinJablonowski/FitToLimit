import { getDefaultTargetBytes } from '$lib/core/presets';
import type {
	ImageCompressionOptions,
	ImageMaxSize,
	ImageOutputFormat,
	MediaMode,
	VideoAudioCodec,
	VideoCompressionOptions,
	VideoFps,
	VideoResolution
} from '$lib/core/types';

function createSettingsStore() {
	let mode = $state<MediaMode>('video');
	let videoTargetBytes = $state<number>(getDefaultTargetBytes('video'));
	let imageTargetBytes = $state<number>(getDefaultTargetBytes('image'));
	let isCustomVideoTarget = $state<boolean>(false);
	let isCustomImageTarget = $state<boolean>(false);

	const videoOptions = $state<VideoCompressionOptions>({
		audioCodec: 'aac',
		resolution: 'auto',
		fps: 'auto'
	});

	const imageOptions = $state<ImageCompressionOptions>({
		format: 'original',
		maxSize: 'auto'
	});

	function getTargetBytes(targetMode: MediaMode = mode): number {
		return targetMode === 'video' ? videoTargetBytes : imageTargetBytes;
	}

	function setMode(nextMode: MediaMode): void {
		mode = nextMode;
	}

	function setTargetBytes(bytes: number, custom = false, targetMode: MediaMode = mode): void {
		if (targetMode === 'video') {
			videoTargetBytes = bytes;
			isCustomVideoTarget = custom;
		} else {
			imageTargetBytes = bytes;
			isCustomImageTarget = custom;
		}
	}

	function setAudioCodec(audioCodec: VideoAudioCodec): void {
		videoOptions.audioCodec = audioCodec;
	}

	function setResolution(resolution: VideoResolution): void {
		videoOptions.resolution = resolution;
	}

	function setFps(fps: VideoFps): void {
		videoOptions.fps = fps;
	}

	function setImageFormat(format: ImageOutputFormat): void {
		imageOptions.format = format;
	}

	function setImageMaxSize(maxSize: ImageMaxSize): void {
		imageOptions.maxSize = maxSize;
	}

	function snapshotVideoOptions(): VideoCompressionOptions {
		return { ...videoOptions };
	}

	function snapshotImageOptions(): ImageCompressionOptions {
		return { ...imageOptions };
	}

	return {
		get mode() {
			return mode;
		},
		get targetBytes() {
			return getTargetBytes(mode);
		},
		get isCustomTarget() {
			return mode === 'video' ? isCustomVideoTarget : isCustomImageTarget;
		},
		get videoOptions() {
			return videoOptions;
		},
		get imageOptions() {
			return imageOptions;
		},
		setMode,
		setTargetBytes,
		setAudioCodec,
		setResolution,
		setFps,
		setImageFormat,
		setImageMaxSize,
		snapshotVideoOptions,
		snapshotImageOptions
	};
}

export const settingsStore = createSettingsStore();
