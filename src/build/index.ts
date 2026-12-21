#!/usr/bin/env bun

import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "fs";
import { buildCode } from "./code";
import {
	assetsDir,
	baseDir,
	optimize,
	outdir,
	pack7z,
	packZip,
	profile,
	projectDir,
} from "./config";
import { buildHtml } from "./html";
import { buildLang } from "./lang";
import { optimizeMedia } from "./media";
import { packBuild } from "./pack";

if (existsSync(outdir))
	rmSync(outdir, {
		recursive: true,
		force: true,
	});
mkdirSync(outdir, {
	recursive: true,
});

await buildCode();
await buildHtml();

cpSync(baseDir + "src/build/launchers/start.sh", outdir + "start.sh");
cpSync(baseDir + "src/build/launchers/start.ps1", outdir + "start.ps1");
cpSync(baseDir + "src/build/launchers/start.bat", outdir + "start.bat");
chmodSync(outdir + "start.sh", 0o755);

if (!existsSync(assetsDir))
	throw new Error(`No assets directory in ${projectDir}`);

cpSync(assetsDir, outdir + "assets", {
	recursive: true,
});

if (optimize) await optimizeMedia(outdir + "assets", profile);

if (!existsSync(outdir + "assets/scenes")) {
	console.warn(
		"No assets/scenes directory in project, game will not have scenes",
	);
	mkdirSync(outdir + "assets/scenes", {
		recursive: true,
	});
}

buildLang();

if (packZip || pack7z) await packBuild();
