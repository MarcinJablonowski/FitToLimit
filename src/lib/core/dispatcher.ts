import type { MediaMode } from './types';

export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'gif'];
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'];

export const VIDEO_ACCEPT_ATTR =
	'video/mp4,video/quicktime,video/x-matroska,video/webm,image/gif,.mp4,.mov,.mkv,.webm,.gif';
export const IMAGE_ACCEPT_ATTR =
	'image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif';

export function getFileExtension(filename: string): string {
	const index = filename.lastIndexOf('.');
	if (index === -1) return '';
	return filename.slice(index + 1).toLowerCase();
}

export function detectFileMode(file: File): MediaMode | null {
	const ext = getFileExtension(file.name);
	if (ext === 'gif' || VIDEO_EXTENSIONS.includes(ext)) return 'video';
	if (IMAGE_EXTENSIONS.includes(ext)) return 'image';

	if (file.type === 'image/gif' || file.type.startsWith('video/')) return 'video';
	if (file.type.startsWith('image/')) return 'image';

	return null;
}

export function matchesMode(file: File, mode: MediaMode): boolean {
	return detectFileMode(file) === mode;
}

export function getAcceptForMode(mode: MediaMode): string {
	return mode === 'video' ? VIDEO_ACCEPT_ATTR : IMAGE_ACCEPT_ATTR;
}
