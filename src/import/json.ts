import type { Action } from "../game/types";
import { type ImportAsset, type ImportProject, emptyProject, warn } from "./ir";

export function parseImportJson(text: string, title?: string): ImportProject {
	const raw = JSON.parse(text) as Record<string, any>;
	if (raw.format !== undefined && raw.format !== "tailpad-import/v1")
		throw new Error(`Unsupported import format: ${String(raw.format)}`);
	const project = emptyProject(title ?? raw.title ?? "Imported Game");
	if (raw.format === undefined)
		warn(project, "JSON has no format field; assuming tailpad-import/v1");

	for (const [name, value] of Object.entries(raw.variables ?? {})) {
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "boolean"
		)
			project.variables[name] = value;
		else warn(project, `Unsupported default for variable "${name}"`);
	}

	for (const entry of raw.scenes ?? []) {
		if (
			!entry ||
			typeof entry.name !== "string" ||
			!Array.isArray(entry.actions)
		) {
			warn(project, "Skipping malformed scene entry");
			continue;
		}
		const name = sanitizeName(entry.name);
		if (name !== entry.name)
			warn(project, `Scene name "${entry.name}" normalized to "${name}"`);
		if (project.scenes.some(scene => scene.name === name)) {
			warn(project, `Duplicate scene "${name}" skipped`);
			continue;
		}
		project.scenes.push({
			name,
			actions: entry.actions as Action[],
		});
	}

	for (const entry of raw.assets ?? []) {
		if (!entry?.source || !entry?.target) continue;
		const kind = [
			"bg",
			"char",
			"audio",
			"ui",
		].includes(entry.kind)
			? entry.kind
			: "bg";
		project.assets.push({
			source: String(entry.source),
			target: String(entry.target),
			kind,
		} as ImportAsset);
	}

	for (const [lang, entries] of Object.entries(raw.translations ?? {})) {
		if (!entries || typeof entries !== "object") continue;
		project.translations[lang] = {};
		for (const [original, translation] of Object.entries(entries)) {
			if (typeof translation === "string" && translation)
				project.translations[lang][original] = translation;
		}
	}

	for (const message of raw.warnings ?? []) {
		if (typeof message === "string") warn(project, message);
	}

	if (typeof raw.start === "string") project.start = sanitizeName(raw.start);
	else if (project.scenes.length) project.start = project.scenes[0].name;

	return project;
}

export function sanitizeName(name: string) {
	return (
		name
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9_-]+/g, "_")
			.replace(/^_+|_+$/g, "") || "scene"
	);
}
