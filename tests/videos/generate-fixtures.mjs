import { execFile } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(currentDir, 'fixtures');

function formatBytes(bytes) {
	if (bytes < 1_000) return `${bytes} B`;
	const kb = bytes / 1_000;
	if (kb < 1_000) return `${kb.toFixed(1)} KB`;
	return `${(kb / 1_000).toFixed(2)} MB`;
}

const FIXTURES = [
	{
		file: 'noisy-action-1080p.mp4',
		label: 'Noisy high-motion 1080p (30fps, 6s, stereo)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'testsrc2=size=1920x1080:rate=30:duration=6',
			'-f',
			'lavfi',
			'-i',
			'sine=frequency=440:sample_rate=48000:duration=6',
			'-vf',
			'noise=alls=22:allf=t+u',
			'-c:v',
			'libx264',
			'-preset',
			'ultrafast',
			'-crf',
			'18',
			'-pix_fmt',
			'yuv420p',
			'-c:a',
			'aac',
			'-b:a',
			'192k',
			'-shortest'
		]
	},
	{
		file: 'clean-ui-1080p60.mp4',
		label: 'Clean 1080p60 screen-like clip (60fps, 6s, stereo)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'smptebars=size=1920x1080:rate=60:duration=6',
			'-f',
			'lavfi',
			'-i',
			'sine=frequency=330:sample_rate=48000:duration=6',
			'-vf',
			"drawbox=x='mod(t*420,1760)':y='mod(t*220,920)':w=160:h=160:color=white@0.85:t=fill,drawgrid=w=120:h=120:t=2:c=black@0.35",
			'-c:v',
			'libx264',
			'-preset',
			'ultrafast',
			'-crf',
			'16',
			'-pix_fmt',
			'yuv420p',
			'-c:a',
			'aac',
			'-b:a',
			'192k',
			'-shortest'
		]
	},
	{
		file: 'vertical-phone-1080x1920.mp4',
		label: 'Vertical portrait phone clip (1080x1920, 30fps, 6s, stereo)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'testsrc2=size=1080x1920:rate=30:duration=6',
			'-f',
			'lavfi',
			'-i',
			'sine=frequency=520:sample_rate=48000:duration=6',
			'-vf',
			'noise=alls=10:allf=t',
			'-c:v',
			'libx264',
			'-preset',
			'ultrafast',
			'-crf',
			'20',
			'-pix_fmt',
			'yuv420p',
			'-c:a',
			'aac',
			'-b:a',
			'160k',
			'-shortest'
		]
	},
	{
		file: 'silent-clip-720p.mp4',
		label: 'Silent clip without audio stream (1280x720, 30fps, 8s)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'mandelbrot=size=1280x720:rate=30',
			'-t',
			'8',
			'-an',
			'-c:v',
			'libx264',
			'-preset',
			'ultrafast',
			'-crf',
			'20',
			'-pix_fmt',
			'yuv420p'
		]
	},
	{
		file: 'animated-sample.gif',
		label: 'Animated GIF (640x360, 15fps, 4s)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'testsrc=size=640x360:rate=15:duration=4',
			'-vf',
			'split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer',
			'-loop',
			'0'
		]
	},
	{
		file: 'tiny-already-fits.mp4',
		label: 'Small clip already under target (480x270, 24fps, 3s)',
		args: [
			'-y',
			'-f',
			'lavfi',
			'-i',
			'color=c=#1e293b:size=480x270:rate=24:duration=3',
			'-vf',
			"drawbox=x='mod(t*80,420)':y=110:w=50:h=50:color=#38bdf8:t=fill",
			'-an',
			'-c:v',
			'libx264',
			'-preset',
			'veryfast',
			'-crf',
			'30',
			'-pix_fmt',
			'yuv420p'
		]
	}
];

async function main() {
	await mkdir(fixturesDir, { recursive: true });
	console.log(`Generating ${FIXTURES.length} video fixtures in ${fixturesDir}...`);

	for (const fixture of FIXTURES) {
		const outPath = join(fixturesDir, fixture.file);
		const startedAt = performance.now();
		await execFileAsync('ffmpeg', [...fixture.args, outPath]);
		const info = await stat(outPath);
		const elapsedMs = Math.round(performance.now() - startedAt);
		console.log(
			`  [OK] ${fixture.file} (${formatBytes(info.size)}, ${elapsedMs} ms) - ${fixture.label}`
		);
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
