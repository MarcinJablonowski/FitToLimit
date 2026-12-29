import { MB } from './presets';
import type { FaqEntry, RouteSeoConfig } from './types';

export const SITE_URL = 'https://fittolimit.com';

export const DEFAULT_SUBLINE =
	'Stays on your device. Zero uploads. Speed depends on your hardware.';

export const SEO_ROUTES: Record<string, RouteSeoConfig> = {
	home: {
		path: '/',
		title: 'FitToLimit | Compress videos and images locally',
		description:
			'Compress videos and images directly in your browser to fit under upload limits. Zero uploads, consistent results across browsers.',
		headline: 'Compress any video to size.',
		subline: DEFAULT_SUBLINE,
		defaultMode: 'video',
		defaultTargetBytes: 10 * MB
	},
	discordVideo: {
		path: '/discord-video-compressor',
		title: 'Discord Video Compressor (Under 20 MB) | FitToLimit',
		description:
			"Compress videos under Discord's 20 MB free upload limit directly in your browser. Zero uploads, no watermarks. Supports MP4, MOV, MKV, WebM, and GIF.",
		headline: 'Compress video for Discord.',
		subline:
			'Preset to 20 MB for free Discord uploads. Stays on your device with zero uploads. Speed depends on your hardware.',
		defaultMode: 'video',
		defaultTargetBytes: 20 * MB
	},
	videoCompressor: {
		path: '/video-compressor',
		title: 'Free Browser Video Compressor | FitToLimit',
		description:
			'Reduce MP4, MOV, MKV, WebM, and GIF file sizes locally on your device. No uploads, no watermarks, works across Chrome, Firefox, Edge, and Safari.',
		headline: 'Free browser video compressor.',
		subline:
			'Shrink MP4, MOV, MKV, WebM, and GIF files locally. Zero uploads. Speed depends on your hardware.',
		defaultMode: 'video',
		defaultTargetBytes: 20 * MB
	},
	imageCompressor: {
		path: '/image-compressor',
		title: 'Free Browser Image Compressor | FitToLimit',
		description:
			'Compress JPG, PNG, WebP, and AVIF images locally in your browser to fit strict size limits with zero uploads.',
		headline: 'Compress any image to size.',
		subline:
			'Shrink JPG, PNG, WebP, and AVIF files locally. Zero uploads. Speed depends on your hardware.',
		defaultMode: 'image',
		defaultTargetBytes: 1 * MB
	}
};

export const FAQ_ENTRIES: FaqEntry[] = [
	{
		question: 'Are my videos uploaded to a server?',
		answer:
			'No. All compression happens locally inside your browser tab. Your files never get uploaded anywhere.'
	},
	{
		question: 'Why is compression faster on some computers?',
		answer:
			'Encoding runs directly on your device instead of a remote server, using GPU hardware acceleration when your browser supports it and falling back to your CPU otherwise. Devices with modern hardware video encoders finish short clips in seconds; older laptops can take longer.'
	},
	{
		question: 'Will a 10 MB target produce an exact 10.0 MB file?',
		answer:
			'No. Output sizes vary slightly and leave a small safety margin so files stay strictly under the limit. A 10 MB target typically lands around 8.9 to 9.4 MB, depending on clip length and motion.'
	},
	{
		question: 'Why does Windows show a slightly smaller file size than FitToLimit?',
		answer:
			'FitToLimit uses decimal units (1 MB = 1,000,000 bytes), the same way most upload limits are defined. Windows File Explorer displays binary MiB (1 MiB = 1,048,576 bytes) even though it labels them "MB". Because of this difference, a 9.5 MB file here shows as about 9.06 MB in Windows, even though both describe the exact same byte count.'
	},
	{
		question: 'Should I choose AAC or Opus for audio?',
		answer:
			'AAC works everywhere, including older phones and browsers. Opus compresses smaller for similar clarity, leaving more room for video quality when your destination supports it.'
	},
	{
		question: 'Which formats and browsers are supported?',
		answer:
			'Video mode accepts MP4, MOV, MKV, WebM, and GIF. Image mode accepts JPG, PNG, WebP, and AVIF. Behavior is consistent across Chrome, Firefox, Edge, and Safari.'
	}
];
