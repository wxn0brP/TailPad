import { readdirSync, renameSync, rmSync, statSync } from "fs";
import { extname, join } from "path";

export type Profile = "gentle" | "balanced" | "aggressive";

interface ProfileSettings {
	jpegQuality: number;
	monoBitrate: number;
	stereoBitrate: number;
}

export const PROFILES: Record<Profile, ProfileSettings> = {
	gentle: {
		jpegQuality: 85,
		monoBitrate: 96,
		stereoBitrate: 128,
	},
	balanced: {
		jpegQuality: 80,
		monoBitrate: 64,
		stereoBitrate: 96,
	},
	aggressive: {
		jpegQuality: 72,
		monoBitrate: 48,
		stereoBitrate: 64,
	},
};

function collectFiles(dir: string, extensions: string[], out: string[] = []) {
	for (const entry of readdirSync(dir, {
		withFileTypes: true,
	})) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) collectFiles(path, extensions, out);
		else if (
			entry.isFile() &&
			extensions.includes(extname(entry.name).toLowerCase())
		)
			out.push(path);
	}
	return out;
}

async function run(command: string, args: string[]) {
	const proc = Bun.spawn(
		[
			command,
			...args,
		],
		{
			stdout: "ignore",
			stderr: "pipe",
		},
	);
	const errors = await new Response(proc.stderr).text();
	const code = await proc.exited;
	if (code !== 0) throw new Error(`${command} failed: ${errors.trim()}`);
}

async function optimizeImage(path: string, tool: string, quality: number) {
	const before = statSync(path).size;
	const tmp = path + ".opt" + extname(path);
	await run(tool, [
		path,
		"-strip",
		"-interlace",
		"Plane",
		"-quality",
		String(quality),
		tmp,
	]);
	const after = statSync(tmp).size;
	if (after >= before) {
		rmSync(tmp);
		return 0;
	}
	renameSync(tmp, path);
	return before - after;
}

async function optimizeAudio(
	path: string,
	ffmpegBin: string,
	ffprobeBin: string,
	settings: ProfileSettings,
) {
	const before = statSync(path).size;
	const probe = Bun.spawn(
		[
			ffprobeBin,
			"-v",
			"error",
			"-select_streams",
			"a:0",
			"-show_entries",
			"stream=channels",
			"-of",
			"default=noprint_wrappers=1:nokey=1",
			path,
		],
		{
			stdout: "pipe",
			stderr: "ignore",
		},
	);
	const channels = Number((await new Response(probe.stdout).text()).trim());
	await probe.exited;
	if (channels !== 1 && channels !== 2) return 0;

	const bitrate =
		channels === 1 ? settings.monoBitrate : settings.stereoBitrate;
	const tmp = path + ".opt" + extname(path);
	await run(ffmpegBin, [
		"-nostdin",
		"-loglevel",
		"error",
		"-y",
		"-i",
		path,
		"-vn",
		"-c:a",
		"libmp3lame",
		"-b:a",
		`${bitrate}k`,
		"-map_metadata",
		"-1",
		tmp,
	]);
	const after = statSync(tmp).size;
	if (after >= before) {
		rmSync(tmp);
		return 0;
	}
	renameSync(tmp, path);
	return before - after;
}

/** Re-encodes JPEG and MP3 copies in the build, leaving project sources intact. */
export async function optimizeMedia(assetsDir: string, profile: Profile) {
	const settings = PROFILES[profile];
	const images = collectFiles(assetsDir, [
		".jpg",
		".jpeg",
	]);
	const audios = collectFiles(assetsDir, [
		".mp3",
	]);
	const imageTool = Bun.which("magick") ?? Bun.which("convert");
	const ffmpegBin = Bun.which("ffmpeg");
	const ffprobeBin = Bun.which("ffprobe");
	let saved = 0;
	let count = 0;

	if (imageTool) {
		for (const path of images) {
			try {
				saved += await optimizeImage(path, imageTool, settings.jpegQuality);
				count++;
			} catch (error) {
				console.warn(`Cannot optimize ${path}`, error);
			}
		}
	} else if (images.length) {
		console.warn("ImageMagick was not found, skipping JPEG optimization");
	}

	if (ffmpegBin && ffprobeBin) {
		for (const path of audios) {
			try {
				saved += await optimizeAudio(path, ffmpegBin, ffprobeBin, settings);
				count++;
			} catch (error) {
				console.warn(`Cannot optimize ${path}`, error);
			}
		}
	} else if (audios.length) {
		console.warn("ffmpeg/ffprobe were not found, skipping MP3 optimization");
	}

	console.log(
		`Media optimized (${profile}): ${count} files, saved ${(saved / 1024 / 1024).toFixed(1)} MiB`,
	);
}
