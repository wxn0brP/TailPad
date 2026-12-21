import { api } from "#api/internal/http";
import { setTranslation } from "#game/translate";
import { createPanel } from "#panels/createPanel";
import { uiMsg } from "@wxn0brp/flanker-dialog/msg/index";
import { debounce } from "@wxn0brp/flanker-ui/utils";
import "./style.scss";

const panel = createPanel(
	"Translations",
	`<div class="translations-panel-content">
        <div class="translations-toolbar">
            <select id="tr-lang"></select>
            <button class="btn" id="tr-refresh">Refresh</button>
            <button class="btn" id="tr-new">New</button>
        </div>
        <textarea id="tr-editor" spellcheck="false" placeholder="Select or create a language"></textarea>
        <div class="translations-actions">
            <button class="btn" id="tr-save">Save</button>
            <span id="tr-status"></span>
            <label class="translations-preview">
                <input type="checkbox" id="tr-preview" checked>
                Preview
            </label>
        </div>
    </div>`,
	"translations-panel",
);

const langSelect = panel.qs<HTMLSelectElement>("#tr-lang");
const editor = panel.qs<HTMLTextAreaElement>("#tr-editor");
const statusLabel = panel.qs<HTMLSpanElement>("#tr-status");
const previewCheckbox = panel.qs<HTMLInputElement>("#tr-preview");

let currentLang = "";

function setStatus(text: string, error = false) {
	statusLabel.textContent = text;
	statusLabel.classList.toggle("is-error", error);
}

function updatePreview() {
	setTranslation(previewCheckbox.checked ? editor.value : "");
}

const updatePreviewDebounced = debounce(updatePreview, 250);

function langUrl(lang: string) {
	return `/api/lang/${encodeURIComponent(lang)}`;
}

async function loadLang(lang: string) {
	const text = await api<string>(langUrl(lang));
	currentLang = lang;
	editor.value = text;
	setStatus("");
	updatePreview();
}

async function refreshLangs(selected = currentLang) {
	const langs = await api<string[]>("/api/lang");
	langSelect.innerHTML = "";

	if (!langs.length) {
		const option = document.createElement("option");
		option.value = "";
		option.textContent = "No languages";
		langSelect.appendChild(option);
		langSelect.disabled = true;
		editor.value = "";
		setStatus("Create a language to start translating");
		updatePreview();
		return;
	}

	langSelect.disabled = false;
	for (const lang of langs) {
		const option = document.createElement("option");
		option.value = lang;
		option.textContent = lang;
		langSelect.appendChild(option);
	}

	const target = langs.includes(selected) ? selected : langs[0];
	langSelect.value = target;
	await loadLang(target);
}

langSelect.addEventListener("change", () => {
	if (!langSelect.value) return;
	loadLang(langSelect.value).catch(error =>
		uiMsg("Error loading translation: " + error.message),
	);
});

panel.qs("#tr-refresh").addEventListener("click", () => {
	refreshLangs().catch(error =>
		uiMsg("Error loading languages: " + error.message),
	);
});

panel.qs("#tr-new").addEventListener("click", async () => {
	const code = prompt("Language code (for example pl)")?.trim().toLowerCase();
	if (!code) return;
	if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(code)) {
		uiMsg("Invalid language code");
		return;
	}

	try {
		const langs = await api<string[]>("/api/lang");
		if (langs.includes(code)) {
			langSelect.value = code;
			await refreshLangs(code);
			uiMsg(`Language "${code}" already exists`);
			return;
		}

		const template = await api<string>("/api/lang/template");
		await api(langUrl(code), {
			method: "PUT",
			body: template,
		});
		await refreshLangs(code);
		setStatus(`Created ${code}`);
	} catch (error) {
		uiMsg("Error creating language: " + error.message);
	}
});

panel.qs("#tr-save").addEventListener("click", async () => {
	if (!currentLang) return;
	try {
		await api(langUrl(currentLang), {
			method: "PUT",
			body: editor.value,
		});
		setStatus("Saved");
		updatePreview();
	} catch (error) {
		setStatus("Error: " + error.message, true);
	}
});

editor.addEventListener("input", () => {
	if (currentLang) setStatus("Unsaved");
	updatePreviewDebounced();
});

previewCheckbox.addEventListener("change", updatePreview);

refreshLangs().catch(error =>
	uiMsg("Error loading languages: " + error.message),
);
