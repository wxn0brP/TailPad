const MUSIC_VOLUME_KEY = "tailpad-music-volume";

export function loadMusicVolume() {
	const value = localStorage.getItem(MUSIC_VOLUME_KEY);
	if (value === null) return 1;
	const volume = Number(value);
	if (!Number.isFinite(volume) || volume < 0 || volume > 1) return 1;
	return volume;
}

export function saveMusicVolume(volume: number) {
	localStorage.setItem(MUSIC_VOLUME_KEY, String(volume));
}
