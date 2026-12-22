// The screens are shared with the laptop app. Here their requests are answered on the device itself.
import { answer } from './device.js';
export * from './dom.js';

export const api = (path, options) => answer(path, options);
export let META = null;
export async function loadMeta() { return META = await api('/api/meta'); }
export const surahName = id => META?.surahs?.[id - 1]?.name ?? `Surah ${id}`;
