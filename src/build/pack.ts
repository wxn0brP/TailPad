import { mkdirSync } from "fs";
import { basename, resolve } from "path";
import { config, outdir, pack7z, packDir, packZip, projectDir } from "./config";

function archivePath(ext: string) {
	const title = config.title?.trim() || basename(projectDir) || "game";
	const safe = title.replace(/[^\p{L}\p{N}._-]+/gu, "_");
	return resolve(packDir, `${safe}.${ext}`);
}

async function pack(command: string, args: string[], ext: string) {
	const binary = Bun.which(command);
	if (!binary)
		throw new Error(
			`${command} was not found in PATH, cannot create a ${ext} archive`,
		);

	const target = archivePath(ext);
	const proc = Bun.spawn(
		[
			binary,
			...args,
			target,
			".",
		],
		{
			cwd: outdir,
			stdout: "inherit",
			stderr: "inherit",
		},
	);
	const code = await proc.exited;
	if (code !== 0) throw new Error(`${command} exited with code ${code}`);
	console.log(`Archive: ${target}`);
}

export async function packBuild() {
	mkdirSync(packDir, {
		recursive: true,
	});
	if (packZip)
		await pack(
			"zip",
			[
				"-r",
				"-q",
			],
			"zip",
		);
	if (pack7z)
		await pack(
			"7z",
			[
				"a",
				"-r",
			],
			"7z",
		);
}
