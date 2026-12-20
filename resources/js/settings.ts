import { isTauri } from '@tauri-apps/api/core';

export type Settings = {
    fsAccess: 'unknown' | 'granted' | 'denied';
    target: string;
    text: string;
    displayMode: 'full' | 'pocket' | 'brutal';
    alwaysOnTop: boolean;
};

export const defaultSettings: Settings = {
    fsAccess: 'unknown',
    target: '',
    text: '',
    displayMode: 'full',
    alwaysOnTop: false,
};

const WEB_KEY = 'snap-regex.settings';

let storePromise: Promise<import('@tauri-apps/plugin-store').Store> | null = null;

function tauriStore() {
    storePromise ??= import('@tauri-apps/plugin-store').then(({ load }) =>
        load('settings.json', { autoSave: true, defaults: {} }),
    );
    return storePromise;
}

export async function loadSettings(): Promise<Settings> {
    try {
        if (isTauri()) {
            const store = await tauriStore();
            const saved = await store.get<Partial<Settings>>('settings');
            return normalizeSettings(saved ?? {});
        }
        const raw = localStorage.getItem(WEB_KEY);
        return normalizeSettings(raw ? (JSON.parse(raw) as Partial<Settings>) : {});
    } catch {
        return defaultSettings;
    }
}

function normalizeSettings(saved: Partial<Settings>): Settings {
    const displayMode = saved.displayMode === 'pocket' || saved.displayMode === 'brutal' ? saved.displayMode : 'full';
    const alwaysOnTop = saved.alwaysOnTop === true;

    return { ...defaultSettings, ...saved, displayMode, alwaysOnTop };
}

export async function saveSettings(settings: Settings): Promise<void> {
    if (isTauri()) {
        const store = await tauriStore();
        await store.set('settings', settings);
        return;
    }
    localStorage.setItem(WEB_KEY, JSON.stringify(settings));
}
