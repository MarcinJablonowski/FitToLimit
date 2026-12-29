import { describe, expect, it } from 'vitest';
import {
	IMAGE_ACCEPT_ATTR,
	VIDEO_ACCEPT_ATTR,
	detectFileMode,
	getAcceptForMode,
	getFileExtension,
	matchesMode
} from '$lib/core/dispatcher';

function makeFile(name: string, type = ''): File {
	return { name, type } as File;
}

describe('dispatcher', () => {
	it('extracts lowercase extensions safely', () => {
		expect(getFileExtension('clip.MP4')).toBe('mp4');
		expect(getFileExtension('archive.tar.webp')).toBe('webp');
		expect(getFileExtension('README')).toBe('');
	});

	it('classifies video and image extensions', () => {
		expect(detectFileMode(makeFile('a.mp4'))).toBe('video');
		expect(detectFileMode(makeFile('b.mov'))).toBe('video');
		expect(detectFileMode(makeFile('c.mkv'))).toBe('video');
		expect(detectFileMode(makeFile('d.webm'))).toBe('video');
		expect(detectFileMode(makeFile('e.gif'))).toBe('video');
		expect(detectFileMode(makeFile('f.jpg'))).toBe('image');
		expect(detectFileMode(makeFile('g.jpeg'))).toBe('image');
		expect(detectFileMode(makeFile('h.png'))).toBe('image');
		expect(detectFileMode(makeFile('i.webp'))).toBe('image');
		expect(detectFileMode(makeFile('j.avif'))).toBe('image');
		expect(detectFileMode(makeFile('k.pdf'))).toBeNull();
	});

	it('falls back to MIME type when extension is missing', () => {
		expect(detectFileMode(makeFile('upload', 'video/mp4'))).toBe('video');
		expect(detectFileMode(makeFile('loop', 'image/gif'))).toBe('video');
		expect(detectFileMode(makeFile('photo', 'image/jpeg'))).toBe('image');
		expect(matchesMode(makeFile('photo', 'image/png'), 'image')).toBe(true);
		expect(matchesMode(makeFile('photo', 'image/png'), 'video')).toBe(false);
	});

	it('returns accept attributes matching each mode', () => {
		expect(getAcceptForMode('video')).toBe(VIDEO_ACCEPT_ATTR);
		expect(getAcceptForMode('image')).toBe(IMAGE_ACCEPT_ATTR);
	});
});
