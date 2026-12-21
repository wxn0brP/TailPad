import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "fs";
import { join } from "path";
import { TemplateScene, createTemplate } from "../game/translate";
import { assetsDir, config, outdir } from "./config";

export function buildLang() {
	const scenesDir = join(assetsDir, "scenes");
	const scenes: TemplateScene[] = existsSync(scenesDir)
		? readdirSync(scenesDir)
				.filter(file => file.endsWith(".json"))
				.sort()
				.map(file => ({
					name: file.slice(0, -5),
					actions: JSON.parse(readFileSync(join(scenesDir, file), "utf-8")),
				}))
		: [];

	const langDir = join(outdir, "assets", "lang");
	mkdirSync(langDir, {
		recursive: true,
	});

	const template = createTemplate(scenes, config.title);
	writeFileSync(join(langDir, "_template.txt"), template);

	const langs = readdirSync(langDir)
		.filter(file => file.endsWith(".txt") && file !== "_template.txt")
		.map(file => file.slice(0, -4))
		.sort();
	writeFileSync(join(langDir, "index.json"), JSON.stringify(langs));

	if (!scenes.length)
		console.warn("No scenes found, translation template is empty");
	else console.log(`Translation template: ${join(langDir, "_template.txt")}`);
}
