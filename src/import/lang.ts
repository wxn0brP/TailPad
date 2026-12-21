import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { escapeTranslation } from "../game/translate";
import type { ImportProject } from "./ir";

export function writeTranslations(
	project: ImportProject,
	outDir: string,
	force = false,
) {
	const written: string[] = [];
	const skipped: string[] = [];
	const langDir = join(outDir, "assets", "lang");
	mkdirSync(langDir, {
		recursive: true,
	});

	for (const lang of Object.keys(project.translations).sort()) {
		const entries = project.translations[lang];
		const path = join(langDir, `${lang}.txt`);
		if (existsSync(path) && !force) {
			skipped.push(path);
			continue;
		}
		const lines = [
			`# Imported translation: ${lang}`,
			"# Format: <original> | <translation>",
		];
		for (const original of Object.keys(entries).sort())
			lines.push(
				`${escapeTranslation(original)} | ${escapeTranslation(entries[original])}`,
			);
		writeFileSync(path, lines.join("\n") + "\n");
		written.push(path);
	}

	return {
		written,
		skipped,
	};
}
