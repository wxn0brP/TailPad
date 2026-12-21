import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import { basename, extname, isAbsolute, join, relative, resolve } from "path";
import type { Action, ActionConditionType, Choice } from "../game/types";
import { type ImportProject, addAsset, emptyProject, warn } from "./ir";

const IMAGE_EXTENSIONS = [
	".png",
	".jpg",
	".jpeg",
	".webp",
];

const UNSUPPORTED_STATEMENTS = new Set([
	"camera",
	"define",
	"extend",
	"init",
	"layeredimage",
	"nvl",
	"python",
	"queue",
	"screen",
	"style",
	"transform",
	"translate",
	"voice",
	"window",
]);

const EXPRESSION_KEYWORDS: Record<string, string> = {
	and: "&&",
	False: "false",
	None: "false",
	not: "!",
	or: "||",
	True: "true",
};

interface ParsedLine {
	indent: number;
	text: string;
	line: number;
}

interface LineNode extends ParsedLine {
	file: string;
	children: LineNode[];
}

interface ScriptFile {
	file: string;
	display: string;
	nodes: LineNode[];
}

interface ParseContext {
	project: ImportProject;
	sourceDir: string;
	imageDefs: Map<string, string>;
	labelNames?: LabelNames;
}

interface LabelNames {
	targets: Map<string, string>;
	queues: Map<string, string[]>;
}

function isDirectory(path: string) {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function sortEntries(dir: string) {
	try {
		return readdirSync(dir, {
			withFileTypes: true,
		}).sort((left, right) => left.name.localeCompare(right.name));
	} catch {
		return [];
	}
}

function walkRpy(dir: string, skipTl: boolean): string[] {
	const files: string[] = [];
	for (const entry of sortEntries(dir)) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (skipTl && entry.name === "tl") continue;
			files.push(...walkRpy(path, skipTl));
		} else if (entry.name.endsWith(".rpy")) files.push(path);
	}
	return files;
}

function listTopLevelRpy(dir: string) {
	return sortEntries(dir)
		.filter(entry => entry.isFile() && entry.name.endsWith(".rpy"))
		.map(entry => join(dir, entry.name));
}

function displayPath(sourceDir: string, file: string) {
	const rel = relative(sourceDir, file);
	return (rel && !rel.startsWith("..") ? rel : file).replace(/\\/g, "/");
}

function stripComment(line: string) {
	let quote: string | null = null;
	let escaped = false;
	for (let i = 0; i < line.length; i++) {
		const char = line[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (char === "\\") {
			escaped = true;
			continue;
		}
		if (quote) {
			if (char === quote) quote = null;
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
			continue;
		}
		if (char === "#") return line.slice(0, i).trimEnd();
	}
	return line.trimEnd();
}

function indentWidth(raw: string) {
	let width = 0;
	for (const char of raw) {
		if (char === "\t") width += 4;
		else if (char === " ") width += 1;
		else break;
	}
	return width;
}

function parseLines(raw: string): ParsedLine[] {
	const result: ParsedLine[] = [];
	const lines = raw.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const source = lines[i];
		const text = stripComment(source).trim();
		if (!text) continue;
		result.push({
			indent: indentWidth(source),
			text,
			line: i + 1,
		});
	}
	return result;
}

function buildTree(lines: ParsedLine[], file: string) {
	const roots: LineNode[] = [];
	const stack: {
		indent: number;
		node: LineNode;
	}[] = [];
	for (const line of lines) {
		const node: LineNode = {
			...line,
			file,
			children: [],
		};
		while (stack.length && line.indent <= stack[stack.length - 1].indent)
			stack.pop();
		if (!stack.length) roots.push(node);
		else stack[stack.length - 1].node.children.push(node);
		stack.push({
			indent: line.indent,
			node,
		});
	}
	return roots;
}

function normalizeImageName(name: string) {
	return name.trim().replace(/\s+/g, " ");
}

function sanitizeName(name: string, fallback = "scene") {
	const clean = name
		.trim()
		.replace(/[^A-Za-z0-9_-]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return clean || fallback;
}

function unescapeString(value: string) {
	return value.replace(/\\(["'\\nrt])/g, (_, char: string) => {
		if (char === "n") return "\n";
		if (char === "r") return "\r";
		if (char === "t") return "\t";
		return char;
	});
}

function parseLiteral(raw: string): string | number | boolean | undefined {
	const text = raw.trim();
	if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
	if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === "true";
	const quoted = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')$/.exec(text);
	if (quoted) return unescapeString(quoted[1] ?? quoted[2] ?? "");
	return undefined;
}

function convertText(text: string) {
	return text
		.replace(/\[([A-Za-z0-9_]+)\]/g, "{$1}")
		.replace(
			/\{(\/?)(b|i)\}/gi,
			(_, slash: string, tag: string) => `[${slash}${tag.toLowerCase()}]`,
		)
		.replace(/\{color=([^}]+)\}/gi, "[color=$1]")
		.replace(/\{\/color\}/gi, "[/color]");
}

function isIdentStart(char: string) {
	return /[A-Za-z_\p{L}]/u.test(char);
}

function isIdentPart(char: string) {
	return /[A-Za-z0-9_\p{L}\p{N}]/u.test(char);
}

function skipBalancedParens(input: string, start: number) {
	let depth = 0;
	let quote: string | null = null;
	let escaped = false;
	for (let i = start; i < input.length; i++) {
		const char = input[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (char === "\\") {
			escaped = true;
			continue;
		}
		if (quote) {
			if (char === quote) quote = null;
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
			continue;
		}
		if (char === "(") depth++;
		else if (char === ")") {
			depth--;
			if (depth <= 0) return i + 1;
		}
	}
	return input.length;
}

function convertExpression(
	raw: string,
	project: ImportProject,
	loc: string,
): string {
	const input = raw.trim();
	let result = "";
	let i = 0;
	while (i < input.length) {
		const char = input[i];
		if (char === '"' || char === "'") {
			const quote = char;
			let value = quote;
			i++;
			let escaped = false;
			while (i < input.length) {
				const next = input[i++];
				value += next;
				if (escaped) {
					escaped = false;
					continue;
				}
				if (next === "\\") {
					escaped = true;
					continue;
				}
				if (next === quote) break;
			}
			result += value;
			continue;
		}
		if (/[0-9]/.test(char)) {
			let value = "";
			while (i < input.length && /[0-9.]/.test(input[i])) value += input[i++];
			result += value;
			continue;
		}
		if (isIdentStart(char)) {
			const start = i;
			while (i < input.length && isIdentPart(input[i])) i++;
			const word = input.slice(start, i);
			const mapped = EXPRESSION_KEYWORDS[word];
			if (mapped) {
				result += mapped;
				continue;
			}
			let lookahead = i;
			while (lookahead < input.length && /\s/.test(input[lookahead]))
				lookahead++;
			if (input[lookahead] === "(" || input[lookahead] === ".") {
				let position = lookahead;
				while (position < input.length) {
					if (input[position] === ".") {
						position++;
						while (position < input.length && /\s/.test(input[position]))
							position++;
						while (position < input.length && isIdentPart(input[position]))
							position++;
						continue;
					}
					if (input[position] === "(") {
						position = skipBalancedParens(input, position);
						let next = position;
						while (next < input.length && /\s/.test(input[next])) next++;
						if (input[next] === ".") {
							position = next;
							continue;
						}
					}
					break;
				}
				const unsupported = input.slice(start, position).trim();
				warn(
					project,
					`${loc}: unsupported expression "${unsupported}" replaced with false`,
				);
				result += "false";
				i = position;
				continue;
			}
			if (/^[A-Za-z0-9_]+$/.test(word)) result += word;
			else {
				const clean = sanitizeName(word, "false");
				warn(
					project,
					`${loc}: unsupported identifier "${word}" sanitized to "${clean}"`,
				);
				result += clean;
			}
			continue;
		}
		result += char;
		i++;
	}
	return result.trim();
}

function findExisting(candidates: string[]) {
	return candidates.find(candidate => existsSync(candidate));
}

function resolveImageSource(
	name: string,
	expr: string | undefined,
	ctx: ParseContext,
) {
	const candidates: string[] = [];
	const fullName = normalizeImageName(
		[
			name,
			expr,
		]
			.filter(Boolean)
			.join(" "),
	);
	const definition = ctx.imageDefs.get(fullName);
	if (definition) {
		if (isAbsolute(definition)) candidates.push(definition);
		else {
			candidates.push(
				join(ctx.sourceDir, "game", definition),
				join(ctx.sourceDir, "game", "images", definition),
				join(ctx.sourceDir, "images", definition),
				join(ctx.sourceDir, definition),
			);
		}
	}

	const variants = Array.from(
		new Set([
			...(expr
				? [
						`${name}_${expr}`,
						`${name} ${expr}`,
					]
				: []),
			name,
			sanitizeName(name, "image"),
		]),
	);
	const bases = [
		join(ctx.sourceDir, "game", "images"),
		join(ctx.sourceDir, "images"),
		ctx.sourceDir,
	];
	for (const base of bases) {
		for (const variant of variants) {
			if (extname(variant)) candidates.push(join(base, variant));
			for (const extension of IMAGE_EXTENSIONS)
				candidates.push(join(base, `${variant}${extension}`));
		}
	}

	const found = findExisting(candidates);
	if (found) {
		const extension = extname(found).toLowerCase() || ".png";
		return {
			source: found,
			exists: true,
			ext: extension,
		};
	}
	return {
		source:
			candidates[0] ??
			join(ctx.sourceDir, "game", "images", `${name}${IMAGE_EXTENSIONS[0]}`),
		exists: false,
		ext: IMAGE_EXTENSIONS[0],
	};
}

function resolveAudioSource(path: string, sourceDir: string) {
	const candidates = isAbsolute(path)
		? [
				path,
			]
		: [
				join(sourceDir, "game", path),
				join(sourceDir, "game", "audio", path),
				join(sourceDir, "audio", path),
				join(sourceDir, path),
			];
	const found = findExisting(candidates);
	return {
		source: found ?? candidates[0],
		exists: Boolean(found),
	};
}

function extractQuoted(text: string) {
	const match = /^"((?:[^"\\]|\\.)*)"\s*(.*)$/.exec(text.trim());
	if (!match) return null;
	return {
		value: match[1],
		rest: match[2] ?? "",
	};
}

function applyWithTransition(
	actions: Action[],
	project: ImportProject,
	loc: string,
) {
	for (let i = actions.length - 1; i >= 0; i--) {
		const action = actions[i];
		if (action.type !== "background") continue;
		action.transition = "fade";
		action.duration = 500;
		return;
	}
	warn(project, `${loc}: with dissolve has no background action to update`);
}

function parseAssignment(
	text: string,
	project: ImportProject,
	loc: string,
): Action | null {
	const rest = text.replace(/^\$\s*/, "");
	const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*(=|\+=|-=)\s*(.+)$/.exec(
		rest.trim(),
	);
	if (!match) {
		warn(project, `${loc}: unsupported python statement skipped: ${text}`);
		return null;
	}
	const name = match[1];
	const operator = match[2];
	const rhs = match[3];
	const operation =
		operator === "+=" ? "add" : operator === "-=" ? "subtract" : "set";
	let value: string | number | boolean | undefined;
	if (operation === "set") {
		value = parseLiteral(rhs);
		if (value === undefined) {
			warn(project, `${loc}: complex python expression in $ ${name}; using 0`);
			value = 0;
		}
	} else {
		const literal = parseLiteral(rhs);
		if (typeof literal === "number") value = literal;
		else {
			warn(project, `${loc}: complex python expression in $ ${name}; using 0`);
			value = 0;
		}
	}
	const action: Action = {
		type: "set-variable",
		name,
		value,
		operation,
	};
	return action;
}

function uniqueSceneName(
	used: Set<string>,
	base: string,
	project: ImportProject,
	loc: string,
) {
	if (!used.has(base)) return base;
	let suffix = 2;
	while (used.has(`${base}_${suffix}`)) suffix++;
	const renamed = `${base}_${suffix}`;
	warn(project, `${loc}: duplicate label "${base}" renamed to "${renamed}"`);
	return renamed;
}

function collectLabelNames(
	files: ScriptFile[],
	project: ImportProject,
	used: Set<string>,
): LabelNames {
	const targets = new Map<string, string>();
	const queues = new Map<string, string[]>();
	for (const file of files) {
		for (const node of file.nodes) {
			const match = /^label\s+([A-Za-z0-9_.-]+)\s*:\s*$/.exec(node.text);
			if (!match) continue;
			const raw = match[1];
			const base = sanitizeName(raw);
			const loc = `${node.file}:${node.line}`;
			const name = uniqueSceneName(used, base, project, loc);
			used.add(name);
			if (!targets.has(raw)) targets.set(raw, name);
			const queue = queues.get(raw) ?? [];
			queue.push(name);
			queues.set(raw, queue);
		}
	}
	return {
		targets,
		queues,
	};
}

function processMenu(node: LineNode, ctx: ParseContext): Action {
	const project = ctx.project;
	const choices: Choice[] = [];
	let prompt = "";
	for (const child of node.children) {
		const loc = `${child.file}:${child.line}`;
		const bare = /^"((?:[^"\\]|\\.)*)"\s*$/.exec(child.text);
		if (bare) {
			if (!prompt) prompt = convertText(unescapeString(bare[1]));
			continue;
		}
		const option = /^"((?:[^"\\]|\\.)*)"(?:\s+if\s+(.+?))?\s*:\s*$/.exec(
			child.text,
		);
		if (!option) {
			warn(project, `${loc}: unsupported menu line skipped: ${child.text}`);
			continue;
		}
		const body = processNodes(child.children, ctx);
		const choice: Choice = {
			text: convertText(unescapeString(option[1])),
		};
		if (option[2] !== undefined)
			choice.expression = convertExpression(option[2], project, loc);
		if (body.length === 1 && body[0].type === "go-to-scene")
			choice.scene = body[0].scene;
		else if (body.length) choice.actions = body;
		choices.push(choice);
	}
	return {
		type: "dialog-choice",
		text: prompt,
		choices,
	};
}

function processConditionChain(
	nodes: LineNode[],
	start: number,
	ctx: ParseContext,
): {
	action: ActionConditionType;
	next: number;
} {
	const project = ctx.project;
	const node = nodes[start];
	const match = /^if\s+(.+?)\s*:\s*$/.exec(node?.text ?? "");
	const expression = convertExpression(
		match?.[1] ?? "",
		project,
		`${node.file}:${node.line}`,
	);
	const root: ActionConditionType = {
		type: "condition",
		expression,
		actions: node ? processNodes(node.children, ctx) : [],
	};
	let tail = root;
	let index = start + 1;
	while (index < nodes.length) {
		const next = nodes[index];
		const elif = /^elif\s+(.+?)\s*:\s*$/.exec(next.text);
		if (!elif) break;
		const nested: ActionConditionType = {
			type: "condition",
			expression: convertExpression(
				elif[1],
				project,
				`${next.file}:${next.line}`,
			),
			actions: processNodes(next.children, ctx),
		};
		tail.elseActions = [
			nested,
		];
		tail = nested;
		index++;
	}
	if (index < nodes.length && /^else\s*:\s*$/.test(nodes[index].text)) {
		tail.elseActions = processNodes(nodes[index].children, ctx);
		index++;
	}
	return {
		action: root,
		next: index,
	};
}

function processNodes(nodes: LineNode[], ctx: ParseContext): Action[] {
	const project = ctx.project;
	const actions: Action[] = [];
	for (let index = 0; index < nodes.length; index++) {
		const node = nodes[index];
		const text = node.text;
		const loc = `${node.file}:${node.line}`;

		if (/^(?:default|image|translate)\b/.test(text)) continue;

		if (/^return(?:\s|$)/.test(text)) {
			warn(project, `${loc}: return statement is not supported; ignored`);
			continue;
		}

		const jump = /^jump\s+(.+)$/.exec(text);
		if (jump) {
			const raw = jump[1].trim().split(/\s+/)[0];
			const target = ctx.labelNames?.targets.get(raw) ?? sanitizeName(raw);
			actions.push({
				type: "go-to-scene",
				scene: target,
			});
			continue;
		}

		const call = /^call\s+(.+)$/.exec(text);
		if (call) {
			const raw = call[1].trim().split(/\s+/)[0];
			const target = ctx.labelNames?.targets.get(raw) ?? sanitizeName(raw);
			warn(project, `${loc}: call/return not supported; flattened to jump`);
			actions.push({
				type: "go-to-scene",
				scene: target,
			});
			continue;
		}

		const scene = /^scene(?:\s+(.*))?$/.exec(text);
		if (scene) {
			let rest = (scene[1] ?? "").trim();
			let transition: string | undefined;
			const withMatch = /\s+with\s+(\S+)\s*$/.exec(rest);
			if (withMatch) {
				transition = withMatch[1];
				rest = rest.slice(0, withMatch.index).trim();
			}
			if (!rest) {
				warn(project, `${loc}: scene without image skipped`);
				continue;
			}
			const resolved = resolveImageSource(rest, undefined, ctx);
			const safe = sanitizeName(rest, "bg");
			const url = `./assets/bg/${safe}${resolved.ext}`;
			addAsset(project, resolved.source, url, "bg");
			if (!resolved.exists)
				warn(
					project,
					`${loc}: scene image "${rest}" not found (${resolved.source})`,
				);
			const action: Action = {
				type: "background",
				url,
			};
			if (transition) {
				if (transition === "dissolve" || transition === "fade") {
					action.transition = "fade";
					action.duration = 500;
				} else
					warn(
						project,
						`${loc}: unsupported transition "${transition}" ignored`,
					);
			}
			actions.push(action);
			continue;
		}

		const show = /^show\s+(.+)$/.exec(text);
		if (show) {
			let rest = show[1].trim();
			const withMatch = /\s+with\s+\S+\s*$/.exec(rest);
			if (withMatch) rest = rest.slice(0, withMatch.index).trim();
			const tokens = rest.split(/\s+/).filter(Boolean);
			let position: "left" | "center" | "right" = "center";
			const atIndex = tokens.indexOf("at");
			let nameTokens = tokens;
			if (atIndex >= 0) {
				const atToken = tokens[atIndex + 1];
				if (atToken === "left" || atToken === "center" || atToken === "right")
					position = atToken;
				else if (atToken)
					warn(
						project,
						`${loc}: unsupported position "${atToken}" in show; using center`,
					);
				nameTokens = tokens.slice(0, atIndex);
			}
			if (!nameTokens.length) {
				warn(project, `${loc}: show without image skipped`);
				continue;
			}
			const name = nameTokens[0];
			const expr = nameTokens[1];
			if (nameTokens.length > 2)
				warn(
					project,
					`${loc}: extra show arguments ignored: ${nameTokens.slice(2).join(" ")}`,
				);
			const resolved = resolveImageSource(name, expr, ctx);
			const variant = expr ? `${name}_${expr}` : name;
			const safe = sanitizeName(variant, "char");
			const url = `./assets/char/${safe}${resolved.ext}`;
			addAsset(project, resolved.source, url, "char");
			if (!resolved.exists)
				warn(
					project,
					`${loc}: character image "${[
						name,
						expr,
					]
						.filter(Boolean)
						.join(" ")}" not found (${resolved.source})`,
				);
			actions.push({
				type: "show-character",
				id: sanitizeName(name, "char"),
				url,
				position,
			});
			continue;
		}

		const hide = /^hide\s+(.+)$/.exec(text);
		if (hide) {
			const rest = hide[1].replace(/\s+with\s+\S+\s*$/, "").trim();
			const name = rest.split(/\s+/)[0];
			if (!name) {
				warn(project, `${loc}: hide without character skipped`);
				continue;
			}
			actions.push({
				type: "hide-character",
				id: sanitizeName(name, "char"),
			});
			continue;
		}

		if (/^menu\s*:\s*$/.test(text)) {
			actions.push(processMenu(node, ctx));
			continue;
		}

		if (/^if\s+.+:\s*$/.test(text)) {
			const chain = processConditionChain(nodes, index, ctx);
			actions.push(chain.action);
			index = chain.next - 1;
			continue;
		}

		if (/^(?:elif|else)\b/.test(text)) {
			warn(project, `${loc}: unexpected ${text.split(/[:\s]/)[0]} skipped`);
			continue;
		}

		const playMusic = /^play\s+music\s+(.+)$/.exec(text);
		if (playMusic) {
			const quoted = extractQuoted(playMusic[1].trim());
			if (!quoted) {
				warn(project, `${loc}: play music without path skipped`);
				continue;
			}
			const path = unescapeString(quoted.value);
			const fadeMatch = /\bfadein\s+([0-9]*\.?[0-9]+)/.exec(quoted.rest);
			const fadeIn = fadeMatch ? Number(fadeMatch[1]) * 1000 : 0;
			const resolved = resolveAudioSource(path, ctx.sourceDir);
			const filename = basename(path);
			const url = `./assets/audio/${filename}`;
			addAsset(project, resolved.source, url, "audio");
			if (!resolved.exists)
				warn(
					project,
					`${loc}: music file "${path}" not found (${resolved.source})`,
				);
			actions.push({
				type: "play-music",
				url,
				loop: true,
				fadeIn,
			});
			continue;
		}

		const playSound = /^play\s+sound\s+(.+)$/.exec(text);
		if (playSound) {
			const quoted = extractQuoted(playSound[1].trim());
			if (!quoted) {
				warn(project, `${loc}: play sound without path skipped`);
				continue;
			}
			const path = unescapeString(quoted.value);
			const resolved = resolveAudioSource(path, ctx.sourceDir);
			const url = `./assets/audio/${basename(path)}`;
			addAsset(project, resolved.source, url, "audio");
			if (!resolved.exists)
				warn(
					project,
					`${loc}: sound file "${path}" not found (${resolved.source})`,
				);
			actions.push({
				type: "play-sound",
				url,
			});
			continue;
		}

		const stopMusic = /^stop\s+music(?:\s+(.*))?$/.exec(text);
		if (stopMusic) {
			const tail = stopMusic[1] ?? "";
			const fadeMatch = /\bfadeout\s+([0-9]*\.?[0-9]+)/.exec(tail);
			const fadeOut = fadeMatch ? Number(fadeMatch[1]) * 1000 : 0;
			actions.push({
				type: "stop-music",
				fadeOut,
			});
			continue;
		}

		if (/^pause(?:\s|$)/.test(text)) {
			const rest = text.slice("pause".length).trim();
			let ms = 1000;
			if (rest) {
				const value = Number(rest);
				if (Number.isFinite(value)) ms = Math.round(value * 1000);
				else
					warn(
						project,
						`${loc}: unsupported pause value "${rest}"; using 1000`,
					);
			}
			actions.push({
				type: "delay",
				ms,
			});
			continue;
		}

		const withLine = /^with\s+(\S+)\s*$/.exec(text);
		if (withLine) {
			if (withLine[1] === "dissolve")
				applyWithTransition(actions, project, loc);
			else
				warn(
					project,
					`${loc}: unsupported with transition "${withLine[1]}" ignored`,
				);
			continue;
		}

		if (text.startsWith("$")) {
			const action = parseAssignment(text, project, loc);
			if (action) actions.push(action);
			continue;
		}

		const firstWord = text.split(/\s+/)[0];
		if (UNSUPPORTED_STATEMENTS.has(firstWord)) {
			warn(project, `${loc}: unsupported statement skipped: ${text}`);
			continue;
		}

		const pureText = /^"((?:[^"\\]|\\.)*)"\s*$/.exec(text);
		if (pureText) {
			actions.push({
				type: "text",
				text: convertText(unescapeString(pureText[1])),
			});
			continue;
		}

		const speakerText =
			/^([A-Za-z_][A-Za-z0-9_ .-]*?)\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(text);
		if (speakerText) {
			actions.push({
				type: "text",
				speaker: speakerText[1].trim(),
				text: convertText(unescapeString(speakerText[2])),
			});
			continue;
		}

		warn(project, `${loc}: unknown statement skipped: ${text}`);
	}
	return actions;
}

function processRootNodes(
	nodes: LineNode[],
	ctx: ParseContext,
	labelNames: LabelNames,
	firstLabel: {
		value?: string;
	},
) {
	const project = ctx.project;
	for (const node of nodes) {
		const loc = `${node.file}:${node.line}`;
		const label = /^label\s+([A-Za-z0-9_.-]+)\s*:\s*$/.exec(node.text);
		if (label) {
			const raw = label[1];
			const queue = labelNames.queues.get(raw) ?? [];
			const name = queue.shift() ?? sanitizeName(raw);
			labelNames.queues.set(raw, queue);
			if (!firstLabel.value) firstLabel.value = name;
			const scene = {
				name,
				actions: processNodes(node.children, ctx),
			};
			project.scenes.push(scene);
			continue;
		}
		if (/^(?:default|image|translate)\b/.test(node.text)) continue;
		warn(project, `${loc}: statement outside label skipped: ${node.text}`);
	}
}

function preScanDefinitions(
	lines: ParsedLine[],
	ctx: ParseContext,
	display: string,
) {
	const project = ctx.project;
	for (const line of lines) {
		const image = /^image\s+(.+?)\s*=\s*["']([^"']+)["']\s*$/.exec(line.text);
		if (image) {
			ctx.imageDefs.set(normalizeImageName(image[1]), image[2]);
			continue;
		}
		const fallback = /^default\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(
			line.text,
		);
		if (!fallback) continue;
		const value = parseLiteral(fallback[2]);
		if (value !== undefined) project.variables[fallback[1]] = value;
		else {
			project.variables[fallback[1]] = fallback[2].trim();
			warn(
				project,
				`${display}:${line.line}: default "${fallback[1]}" is not a simple literal; stored as string`,
			);
		}
	}
}

function collectTranslationsFromFile(
	project: ImportProject,
	file: string,
	display: string,
	defaultLang: string | undefined,
) {
	let raw: string;
	try {
		raw = readFileSync(file, "utf-8");
	} catch {
		warn(project, `${display}: cannot read translation file`);
		return;
	}
	let currentLang = defaultLang;
	let pendingOld: string | null = null;
	const lines = raw.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const cleaned = stripComment(lines[i]).trim();
		if (!cleaned) continue;
		const header =
			/^translate\s+([A-Za-z0-9_-]+)\s+(?:strings|[^:\s]+)\s*:\s*$/.exec(
				cleaned,
			);
		if (header) {
			currentLang = header[1];
			pendingOld = null;
			continue;
		}
		const pair = /^(old|new)\s+(?:(?:.*?)\s+)?"((?:[^"\\]|\\.)*)"\s*$/.exec(
			cleaned,
		);
		if (!pair) {
			pendingOld = null;
			continue;
		}
		if (pair[1] === "old") {
			pendingOld = pair[2];
			continue;
		}
		if (pendingOld === null || !currentLang) {
			pendingOld = null;
			continue;
		}
		const original = convertText(unescapeString(pendingOld));
		const translation = convertText(unescapeString(pair[2]));
		pendingOld = null;
		if (!original || !translation || original.startsWith("ui.")) continue;
		project.translations[currentLang] ??= {};
		project.translations[currentLang][original] = translation;
	}
}

function collectTranslations(
	project: ImportProject,
	root: string,
	scriptFiles: ScriptFile[],
) {
	for (const script of scriptFiles)
		collectTranslationsFromFile(
			project,
			script.file,
			script.display,
			undefined,
		);

	const tlDir = join(root, "game", "tl");
	if (!isDirectory(tlDir)) return;
	for (const langEntry of sortEntries(tlDir)) {
		if (!langEntry.isDirectory()) continue;
		const langDir = join(tlDir, langEntry.name);
		for (const file of walkRpy(langDir, false)) {
			collectTranslationsFromFile(
				project,
				file,
				displayPath(root, file),
				langEntry.name,
			);
		}
	}
}

export function parseRenpy(sourceDir: string, title?: string): ImportProject {
	const root = resolve(sourceDir);
	const project = emptyProject(title || basename(root));
	const gameDir = join(root, "game");
	const files = isDirectory(gameDir)
		? walkRpy(gameDir, true)
		: listTopLevelRpy(root);

	const imageDefs = new Map<string, string>();
	const ctx: ParseContext = {
		project,
		sourceDir: root,
		imageDefs,
	};
	const scriptFiles: ScriptFile[] = [];
	for (const file of files) {
		const display = displayPath(root, file);
		let raw: string;
		try {
			raw = readFileSync(file, "utf-8");
		} catch {
			warn(project, `${display}: cannot read script file`);
			continue;
		}
		const lines = parseLines(raw);
		preScanDefinitions(lines, ctx, display);
		scriptFiles.push({
			file,
			display,
			nodes: buildTree(lines, display),
		});
	}

	const usedNames = new Set<string>();
	const labelNames = collectLabelNames(scriptFiles, project, usedNames);
	ctx.labelNames = labelNames;
	const firstLabel: {
		value?: string;
	} = {};
	for (const script of scriptFiles)
		processRootNodes(script.nodes, ctx, labelNames, firstLabel);

	if (firstLabel.value) project.start = firstLabel.value;
	if (project.scenes.some(scene => scene.name === "start"))
		project.start = "start";

	collectTranslations(project, root, scriptFiles);

	return project;
}
