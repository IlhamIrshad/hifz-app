// Dark mushaf pages: following the phone, always, or never. Kept on this device, since each has its own screen.
import * as store from './store.js';

export const CHOICES = { auto: 'Like the phone', dark: 'Dark', light: 'Light' };
const night = matchMedia('(prefers-color-scheme: dark)');
export let choice = 'auto';
const show = () => { document.documentElement.dataset.pages = choice === 'auto' ? (night.matches ? 'dark' : 'light') : choice; };
night.addEventListener('change', show);
export async function startColours() { choice = (await store.get('page-colours').catch(() => null)) || 'auto'; show(); }
export async function setColours(c) { choice = c; show(); await store.set('page-colours', c); }
