import type { Action } from "../game/types";

export interface ImportAsset {
	source: string;
	target: string;
	kind: "bg" | "char" | "audio" | "ui";
}

export interface ImportedScene {
	name: string;
	actions: Action[];
}

export interface ImportProject {
	format: "tailpad-import/v1";
	title: string;
	start?: string;
	variables: Record<string, string | number | boolean>;
	scenes: ImportedScene[];
	assets: ImportAsset[];
	translations: Record<string, Record<string, string>>;
	warnings: string[];
}

export function emptyProject(title: string): ImportProject {
	return {
		format: "tailpad-import/v1",
		title,
		variables: {},
		scenes: [],
		assets: [],
		translations: {},
		warnings: [],
	};
}

export function warn(project: ImportProject, message: string) {
	project.warnings.push(message);
}

export function addAsset(
	project: ImportProject,
	source: string,
	target: string,
	kind: ImportAsset["kind"],
) {
	if (!target) return;
	if (project.assets.some(asset => asset.target === target)) return;
	project.assets.push({
		source,
		target,
		kind,
	});
}

export function actionCount(project: ImportProject) {
	const count = (actions: Action[]): number =>
		actions.reduce((total, action) => {
			let value = total + 1;
			for (const key of [
				"actions",
				"elseActions",
				"defaultActions",
			])
				value += count((action as any)[key] ?? []);
			for (const list of [
				(action as any).choices,
				(action as any).branches,
			])
				for (const item of list ?? []) value += count(item.actions ?? []);
			return value;
		}, 0);
	return project.scenes.reduce(
		(total, scene) => total + count(scene.actions),
		0,
	);
}
