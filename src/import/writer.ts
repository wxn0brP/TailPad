import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { validateSceneConfig } from "../game/validate";
import type { ImportProject } from "./ir";
import { actionCount, warn } from "./ir";

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
	<rect width="64" height="64" rx="12" fill="#1b1a17"/>
	<rect x="16" y="14" width="32" height="36" rx="4" fill="none" stroke="#e8dfc8" stroke-width="4"/>
	<path d="M24 24h16M24 32h16M24 40h10" stroke="#e8dfc8" stroke-width="3" stroke-linecap="round"/>
</svg>
`;

export function writeProject(
	project: ImportProject,
	outDir: string,
	force = false,
) {
	const root = resolve(outDir);
	if (existsSync(join(root, "config.json5")) && !force)
		throw new Error(
			`Project already exists: ${root}. Use --force to overwrite.`,
		);

	for (const dir of [
		"assets/scenes",
		"assets/lang",
		"assets/bg",
		"assets/char",
		"assets/audio",
		"assets/ui",
	])
		mkdirSync(join(root, dir), {
			recursive: true,
		});

	const write = (relative: string, content: string) => {
		const path = join(root, relative);
		if (existsSync(path) && !force) {
			warn(project, `Existing file kept: ${relative}`);
			return;
		}
		writeFileSync(path, content);
	};

	const names = project.scenes.map(scene => scene.name);
	const issues = project.scenes.flatMap(scene =>
		validateSceneConfig(scene.actions, names).map(issue => ({
			...issue,
			scene: scene.name,
		})),
	);
	const errors = issues.filter(issue => issue.level === "error");
	if (errors.length) {
		const details = errors
			.slice(0, 10)
			.map(issue => `${issue.scene}: ${issue.message}`)
			.join("\n");
		throw new Error(`Imported scenes failed validation:\n${details}`);
	}
	if (issues.length)
		warn(project, `${issues.length} validation warnings in imported scenes`);

	const start =
		project.start && names.includes(project.start) ? project.start : names[0];
	if (!start) throw new Error("Import produced no scenes");
	if (start !== project.start)
		warn(
			project,
			`Start scene "${project.start ?? ""}" not found; using "${start}"`,
		);

	const master: any[] = [];
	for (const [name, value] of Object.entries(project.variables))
		master.push({
			type: "set-variable",
			name,
			value,
			operation: "set",
		});
	master.push({
		type: "go-to-scene",
		scene: start,
	});

	const langKeys = Object.keys(project.translations);
	const meta =
		langKeys.length === 1
			? `<meta name="tailpad-lang" content="${langKeys[0]}">`
			: "";
	const config = `{
	title: ${JSON.stringify(project.title)},
	icon: "./assets/ui/icon.svg",
	outdir: "build",
	styles: [],
	scripts: [],
	head: ${JSON.stringify(meta)},
	body: "",
}
`;

	const readme = `# ${project.title}

Visual novel project imported into TailPad.

## Edit

\`\`\`bash
TAILPAD_TOKEN=your-secret tailpad-server
\`\`\`

## Build

\`\`\`bash
tailpad-bundle
\`\`\`

The bundle includes \`start.sh\` (Linux/macOS, needs Python 3), \`start.ps1\` (Windows) and \`start.bat\` (double-click on Windows to run the ps1). Run the one for your platform to serve the game on \`http://localhost:8080/\` and open it in the browser; pass a port or set \`PORT\` to change it. Use \`tailpad-bundle --zip\` or \`--7z\` to also create a shareable archive in \`dist/\`.

## Layout

- \`config.json5\` - title, icon, styles and output directory,
- \`assets/scenes/\` - one JSON array of actions per scene,
- \`assets/lang/\` - translations, \`<code>.txt\` with \`original | translation\` lines,
- \`assets/bg/\`, \`assets/char/\`, \`assets/audio/\` - imported media,
- \`assets/SOURCES.md\` - source paths of imported media and license notes.

Review \`assets/SOURCES.md\` and fill in license information before publishing.
`;

	const sources = [
		"# SOURCES OF IMPORTED MEDIA",
		"",
		"Licenses were not inferred during import. Verify each source before publishing.",
		"",
		"| Source | Target | Kind |",
		"|---|---|---|",
		...project.assets.map(
			asset => `| ${asset.source} | ${asset.target} | ${asset.kind} |`,
		),
		"",
	];

	write("config.json5", config);
	write("README.md", readme);
	write(".gitignore", "node_modules\nbuild\ndist\n");
	write("assets/ui/icon.svg", icon);
	write("assets/scenes/master.json", JSON.stringify(master, null, "\t") + "\n");
	write("assets/SOURCES.md", sources.join("\n"));
	for (const scene of project.scenes)
		write(
			`assets/scenes/${scene.name}.json`,
			JSON.stringify(scene.actions, null, "\t") + "\n",
		);

	return {
		scenes: project.scenes.length,
		actions: actionCount(project),
		variables: Object.keys(project.variables).length,
	};
}
