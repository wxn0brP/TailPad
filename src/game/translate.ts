import type { Action } from "./types";

export type TranslationDict = Map<string, string>;

const LANG_STORAGE_KEY = "tailpad-lang";

export const UI_STRINGS: Record<string, string> = {
	auto: "Auto",
	skip: "Skip",
	history: "History",
	menu: "Menu",
	close: "Close",
	no_history: "No history",
	game_menu: "Game Menu",
	resume: "Resume",
	save_game: "Save Game",
	load_game: "Load Game",
	cancel: "Cancel",
	new_game: "New Game",
	slot_empty: "Slot {slot} - Empty",
	slot_filled: "Slot {slot}: {scene}",
	settings: "Settings",
	music_volume: "Music volume",
	language: "Language",
	original: "Original",
	back: "Back",
};

let dictionary: TranslationDict = new Map();
let currentLang: string | null = null;

/** Code of the active translation, or null when original text is used. */
export function getCurrentLang() {
	return currentLang;
}

/** Codes of translation files shipped with the game bundle. */
export async function listBundleLangs() {
	try {
		const res = await fetch("./assets/lang/index.json");
		if (!res.ok) return [];
		const data = await res.json();
		return Array.isArray(data)
			? data.filter((code): code is string => typeof code === "string")
			: [];
	} catch {
		return [];
	}
}

/** Replaces the active translation dictionary. */
export function setTranslation(source: string | TranslationDict) {
	dictionary = typeof source === "string" ? parseTranslation(source) : source;
}

/** Returns the translation for the given source text, or the text itself. */
export function tr(text: string) {
	if (!text) return text;
	return dictionary.get(text) ?? dictionary.get(text.trim()) ?? text;
}

/** Returns an engine UI string, with optional `{placeholder}` interpolation. */
export function trUi(key: string, vars?: Record<string, string | number>) {
	const value = dictionary.get(`ui.${key}`) ?? UI_STRINGS[key] ?? key;
	if (!vars) return value;
	return value.replace(/\{(\w+)\}/g, (_, name: string) =>
		String(vars[name] ?? ""),
	);
}

export function escapeTranslation(value: string) {
	return value
		.replace(/\\/g, "\\\\")
		.replace(/\n/g, "\\n")
		.replace(/\|/g, "\\|");
}

function unescapeTranslation(value: string) {
	return value.replace(/\\([n|\\])/g, (_, char: string) =>
		char === "n" ? "\n" : char,
	);
}

function splitEntry(line: string) {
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
		if (char === "|")
			return [
				line.slice(0, i),
				line.slice(i + 1),
			] as const;
	}
	return null;
}

/** Parses the plain text translation format: `original | translation`. */
export function parseTranslation(source: string): TranslationDict {
	const dict: TranslationDict = new Map();
	for (const raw of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const entry = splitEntry(line);
		if (!entry) continue;
		const key = unescapeTranslation(entry[0]).trim();
		const value = unescapeTranslation(entry[1]).trim();
		if (key && value) dict.set(key, value);
	}
	return dict;
}

export function resolveLang() {
	const param = new URLSearchParams(window.location.search).get("lang");
	if (param) return param.toLowerCase();
	const stored = localStorage.getItem(LANG_STORAGE_KEY);
	if (stored) return stored;
	const meta = document
		.querySelector('meta[name="tailpad-lang"]')
		?.getAttribute("content");
	if (meta) return meta.toLowerCase();
	return navigator.language.toLowerCase().split("-")[0];
}

/** Switches the active language, using the original text for "original". */
export async function setLanguage(lang: string) {
	if (lang === "original") {
		setTranslation(new Map());
		localStorage.setItem(LANG_STORAGE_KEY, lang);
		currentLang = null;
		return;
	}

	const res = await fetch(`./assets/lang/${encodeURIComponent(lang)}.txt`);
	if (!res.ok) {
		if (res.status === 404) localStorage.removeItem(LANG_STORAGE_KEY);
		throw new Error(`Cannot load language "${lang}" (${res.status})`);
	}
	setTranslation(await res.text());
	localStorage.setItem(LANG_STORAGE_KEY, lang);
	currentLang = lang;
}

/** Loads the translation file for the resolved language, if present. */
export async function loadLang() {
	const lang = resolveLang();
	try {
		await setLanguage(lang);
		return currentLang;
	} catch (error) {
		console.error(`Cannot load language "${lang}"`, error);
		return null;
	}
}

/** Collects every translatable text from a scene, in order of appearance. */
export function collectTexts(actions: Action[], out = new Set<string>()) {
	for (const action of actions ?? []) {
		if (!action) continue;
		const entry = action as any;
		const push = (value: unknown) => {
			if (typeof value !== "string") return;
			const text = value.trim();
			if (text) out.add(text);
		};

		push(entry.text);
		push(entry.speaker);
		for (const choice of entry.choices ?? []) push(choice?.text);

		for (const choice of entry.choices ?? [])
			collectTexts(choice?.actions ?? [], out);
		for (const branch of entry.branches ?? [])
			collectTexts(branch?.actions ?? [], out);
		collectTexts(entry.actions ?? [], out);
		collectTexts(entry.elseActions ?? [], out);
		collectTexts(entry.defaultActions ?? [], out);
	}
	return out;
}

export interface TemplateScene {
	name: string;
	actions: Action[];
}

/** Builds an empty translation file with every line of the given scenes. */
export function createTemplate(scenes: TemplateScene[], title = "") {
	const header = [
		`# TailPad translation${title ? ` for ${title}` : ""}`,
		"# Format: <original> | <translation>",
		'# Lines without "|" stay in the original language.',
		"# Escape sequences: \\n newline, \\| pipe, \\\\ backslash.",
	];
	const lines = [
		...header,
		"",
		"# UI strings",
		...Object.keys(UI_STRINGS).map(
			key => `${escapeTranslation(`ui.${key}`)} | `,
		),
	];

	for (const scene of scenes) {
		lines.push("", `# scene: ${scene.name}`);
		for (const text of collectTexts(scene.actions))
			lines.push(`${escapeTranslation(text)} | `);
	}

	return lines.join("\n") + "\n";
}
