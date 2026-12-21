import { getCurrentLang, listBundleLangs, trUi } from "#game/translate";
import { loadMusicVolume } from "./settings";

export type MenuAction = "save" | "load" | "resume";

export interface MenuCallbacks {
	setVolume: (volume: number) => void;
	changeLanguage: (lang: string | null) => Promise<void>;
}

export class MenuUI {
	_container: HTMLElement;
	_resolve: (value: MenuAction) => void;
	_langs: string[] = [];
	_langsLoaded = false;

	constructor(private _callbacks: MenuCallbacks) {
		this._container = qs("#ui-container")!;
	}

	async show(): Promise<MenuAction> {
		if (!this._langsLoaded) {
			this._langs = await listBundleLangs();
			this._langsLoaded = true;
		}
		this._render();
		return new Promise(resolve => {
			this._resolve = resolve;
		});
	}

	_createModal(title: string) {
		this._container.innerHTML = "";

		const backdrop = document.createElement("div");
		backdrop.className = "menu-modal-backdrop";
		backdrop.onclick = e => {
			if (e.target === backdrop) this._close("resume");
		};

		const modal = document.createElement("div");
		modal.className = "menu-modal";
		modal.innerHTML = `<h2>${trUi(title)}</h2>`;
		backdrop.appendChild(modal);
		this._container.appendChild(backdrop);
		return modal;
	}

	_addButton(
		parent: HTMLElement,
		label: string,
		onClick: () => void | Promise<void>,
	) {
		const button = document.createElement("button");
		button.className = "menu-button";
		button.textContent = trUi(label);
		button.onclick = () => void onClick();
		parent.appendChild(button);
		return button;
	}

	_render() {
		const modal = this._createModal("game_menu");
		this._addButton(modal, "resume", () => this._close("resume"));
		this._addButton(modal, "save_game", () => {
			this._container.innerHTML = "";
			this._resolve("save");
		});
		this._addButton(modal, "load_game", () => {
			this._container.innerHTML = "";
			this._resolve("load");
		});
		this._addButton(modal, "settings", () => this._renderSettings());
	}

	_renderSettings() {
		const modal = this._createModal("settings");
		modal.classList.add("settings-modal");

		const volumeRow = document.createElement("div");
		volumeRow.className = "settings-row";
		const volumeLabel = document.createElement("span");
		volumeLabel.textContent = trUi("music_volume");
		const volumeValue = document.createElement("span");
		volumeValue.className = "settings-value";
		const volume = Math.round(loadMusicVolume() * 100);
		volumeValue.textContent = `${volume}%`;
		volumeRow.append(volumeLabel, volumeValue);
		modal.appendChild(volumeRow);

		const slider = document.createElement("input");
		slider.className = "volume-slider";
		slider.type = "range";
		slider.min = "0";
		slider.max = "100";
		slider.value = String(volume);
		slider.oninput = () => {
			volumeValue.textContent = `${slider.value}%`;
			this._callbacks.setVolume(Number(slider.value) / 100);
		};
		modal.appendChild(slider);

		if (this._langs.length) {
			const languageLabel = document.createElement("div");
			languageLabel.className = "settings-row";
			languageLabel.textContent = trUi("language");
			modal.appendChild(languageLabel);

			const list = document.createElement("div");
			list.className = "lang-list";
			const current = getCurrentLang();
			for (const lang of [
				null,
				...this._langs,
			]) {
				const button = this._addButton(list, lang ?? "original", async () => {
					if (getCurrentLang() === lang) return;
					button.disabled = true;
					try {
						await this._callbacks.changeLanguage(lang);
						this._renderSettings();
					} catch (error) {
						console.error("Cannot change language", error);
						button.disabled = false;
					}
				});
				button.textContent = lang ? lang.toUpperCase() : trUi("original");
				button.classList.add("lang-button");
				if (current === lang) button.classList.add("active");
			}
			modal.appendChild(list);
		}

		this._addButton(modal, "back", () => this._render());
	}

	_close(value: MenuAction) {
		this._container.innerHTML = "";
		this._resolve(value);
	}
}
