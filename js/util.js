// The screens are shared with the laptop app. Here their requests are answered on the device itself.
import { answer } from './device.js';
export * from './dom.js';
export { openBig } from './bigpages.js';
export { pickJump } from './ayahsheet.js';
export { placesBox } from './placesbox.js';
export { peek } from './peek.js';
export { follow } from './listener.js';
export const stopsEarly = true;  // passages can be submitted up to where someone stopped
export const soundCheck = '#/sound';

export const api = (path, options) => answer(path, options);
export const afterSubmit = pid => `#/done/${pid}`;
export let META = null;
export async function loadMeta() { return META = await api('/api/meta'); }
export const surahName = id => META?.surahs?.[id - 1]?.name ?? `Surah ${id}`;
