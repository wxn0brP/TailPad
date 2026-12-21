#!/usr/bin/env bun

import { existsSync, readFileSync, readdirSync } from "fs";
import { basename, join, resolve } from "path";
import { parseArgs } from "node:util";
import type { ImportProject } from "./ir";
import { copyAssets } from "./assets";
import { parseImportJson } from "./json";
import { writeTranslations } from "./lang";
import { parseRenpy } from "./renpy";
import { writeProject } from "./writer";

const { positionals, values } = parseArgs({
	args: process.argv.slice(2),
	allowPositionals: true,
	options: {
		from: {
			type: "string",
		},
		source: {
			type: "string",
		},
		out: {
			type: "string",
		},
		title: {
			type: "string",
		},
		"dry-run": {
			type: "boolean",
			default: false,
		},
		force: {
			type: "boolean",
			default: false,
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
Usage: tailpad-import [options] [source] [out]

Options:
  --from <engine>   renpy or json (auto-detected when omitted)
  --source <dir>    Source project directory (default: current directory)
  --out <dir>       New TailPad project directory
  --title <title>   Project title
  --dry-run         Report what would be imported, write nothing
  --force           Overwrite existing project files
  -h, --help        Show this help
`);
	process.exit(0);
}

function detectEngine(sourceDir: string) {
	const gameDir = join(sourceDir, "game");
	if (existsSync(gameDir)) {
		const files = readdirSync(gameDir);
		if (files.some(file => file.endsWith(".rpy"))) return "renpy";
	}
	for (const file of readdirSync(sourceDir)) {
		if (!file.endsWith(".json")) continue;
		try {
			const raw = JSON.parse(
				readFileSync(join(sourceDir, file), "utf-8"),
			) as Record<string, unknown>;
			if (raw.format === "tailpad-import/v1" || Array.isArray(raw.scenes))
				return "json";
		} catch {
			continue;
		}
	}
	return null;
}

function reportWarnings(warnings: string[]) {
	if (!warnings.length) return;
	console.log(`Warnings (${warnings.length}):`);
	for (const message of warnings.slice(0, 40)) console.log(`  - ${message}`);
	if (warnings.length > 40)
		console.log(`  ... and ${warnings.length - 40} more`);
}

function main() {
	const sourceDir = resolve(values.source ?? positionals[0] ?? process.cwd());
	const outDir = resolve(
		values.out ??
			positionals[1] ??
			join(sourceDir, "..", `${basename(sourceDir)}-tailpad`),
	);
	const engine = values.from ?? detectEngine(sourceDir);
	if (!engine)
		throw new Error(
			`Cannot detect source engine in ${sourceDir}. Use --from renpy|json.`,
		);

	let project: ImportProject;
	if (engine === "renpy") project = parseRenpy(sourceDir, values.title);
	else if (engine === "json") {
		const files = readdirSync(sourceDir).filter(file => file.endsWith(".json"));
		if (!files.length) throw new Error(`No JSON files in ${sourceDir}`);
		const file = files.find(name => name === "project.json") ?? files[0];
		project = parseImportJson(
			readFileSync(join(sourceDir, file), "utf-8"),
			values.title,
		);
	} else throw new Error(`Unsupported engine: ${engine}`);

	console.log(`Engine: ${engine}`);
	console.log(`Title: ${project.title}`);
	console.log(`Scenes: ${project.scenes.length}`);
	console.log(`Assets: ${project.assets.length}`);
	console.log(
		`Translations: ${Object.keys(project.translations).length} language(s)`,
	);
	reportWarnings(project.warnings);

	if (values["dry-run"]) {
		console.log("Dry run: nothing written.");
		return;
	}

	const written = writeProject(project, outDir, values.force);
	const copied = copyAssets(project, outDir, sourceDir, values.force);
	const langs = writeTranslations(project, outDir, values.force);
	console.log(
		`Written ${written.scenes} scenes, ${written.actions} actions, ${written.variables} variables to ${outDir}`,
	);
	console.log(
		`Assets: ${copied.copied} copied, ${copied.skipped} kept, ${copied.missing.length} missing`,
	);
	console.log(`Translation files: ${langs.written.length} written`);
	reportWarnings(project.warnings);
}

try {
	main();
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
}
