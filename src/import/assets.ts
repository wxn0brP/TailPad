import { copyFileSync, existsSync, mkdirSync } from "fs";
import { basename, dirname, isAbsolute, resolve, sep } from "path";
import type { ImportProject } from "./ir";
import { warn } from "./ir";

export interface CopyResult {
	copied: number;
	skipped: number;
	missing: string[];
}

export function copyAssets(
	project: ImportProject,
	outDir: string,
	sourceDir: string,
	force = false,
): CopyResult {
	const result: CopyResult = {
		copied: 0,
		skipped: 0,
		missing: [],
	};
	const root = resolve(outDir);

	for (const asset of project.assets) {
		const source = isAbsolute(asset.source)
			? asset.source
			: resolve(sourceDir, asset.source);
		if (!existsSync(source)) {
			result.missing.push(source);
			warn(project, `Missing source asset: ${asset.source}`);
			continue;
		}

		const relative = asset.target.replace(/^\.\//, "").replace(/\\/g, "/");
		const parts = relative.split("/").filter(part => part && part !== ".");
		if (parts.some(part => part === "..")) {
			warn(project, `Unsafe asset target skipped: ${asset.target}`);
			continue;
		}
		const target = resolve(root, ...parts);
		if (!target.startsWith(root + sep)) {
			warn(project, `Asset target outside project skipped: ${asset.target}`);
			continue;
		}

		mkdirSync(dirname(target), {
			recursive: true,
		});
		if (existsSync(target) && !force) {
			result.skipped++;
			warn(project, `Existing asset kept: ${basename(target)}`);
			continue;
		}
		copyFileSync(source, target);
		result.copied++;
	}

	return result;
}
