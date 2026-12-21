import { readFileSync } from "fs";
import JSON5 from "json5";
import { parseArgs } from "node:util";
import { resolve } from "path";
import { PROFILES, type Profile } from "./media";

export interface Config {
	title: string;
	icon: string;
	outdir?: string;
	scripts?: string[];
	styles?: string[];
	head?: string;
	body?: string;
}

const { values, positionals } = parseArgs({
	args: process.argv.slice(2),
	allowPositionals: true,
	options: {
		dev: {
			type: "boolean",
			short: "d",
			default: false,
		},
		zip: {
			type: "boolean",
			short: "z",
			default: false,
		},
		"7z": {
			type: "boolean",
			short: "7",
			default: false,
		},
		optimize: {
			type: "boolean",
			short: "o",
			default: false,
		},
		profile: {
			type: "string",
			short: "p",
			default: "balanced",
		},
		help: {
			type: "boolean",
			short: "h",
			default: false,
		},
	},
});

if (values.help) {
	console.log(`
Usage: tailpad-bundle [options] [dir]

Arguments:
  dir                   Project directory (default: current directory)

Options:
  -d, --dev             Development build (no minification)
  -z, --zip             Create a zip archive of the bundle in dist/
  -7, --7z              Create a 7z archive of the bundle in dist/
  -o, --optimize        Re-encode JPEG and MP3 files in the build output
  -p, --profile <name>  Optimization profile: gentle, balanced, aggressive (default: balanced)
  -h, --help            Show this help
`);
	process.exit(0);
}

export const projectDir = resolve(positionals[0] ?? process.cwd());
export const isDev = values.dev === true;
export const packZip = values.zip === true;
export const pack7z = values["7z"] === true;
export const optimize = values.optimize === true;
const selectedProfile = values.profile ?? "balanced";
if (!(selectedProfile in PROFILES))
	throw new Error(
		`Unknown profile "${selectedProfile}", use: ${Object.keys(PROFILES).join(", ")}`,
	);
export const profile = selectedProfile as Profile;
export const config = JSON5.parse(
	readFileSync(resolve(projectDir, "config.json5"), "utf-8"),
) as Config;
export const assetsDir = resolve(projectDir, "assets");
export const packDir = resolve(projectDir, "dist");
export const outdir = resolve(projectDir, config.outdir ?? "game-build") + "/";
export const baseDir = import.meta.dirname + "/../../";
