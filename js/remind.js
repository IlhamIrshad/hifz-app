// Reminders on this device: asking permission, telling the sender how to reach it, and the number on the app's icon.
import { LINK_LOST } from '../core/reminders.js';
import { device, installed, isApple, syncFile, syncNow, tellGitHub } from './device.js';
import * as store from './store.js';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const plain = sub => { const { endpoint, keys } = sub.toJSON(); return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }; };
const bytes = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const mine = () => { const r = device.api?.state().reminders.get(device.id); return r?.on ? r : null; };

// 'on', 'off', 'refused' (in the phone's own settings), 'install' (iPhones only allow it from the Home Screen) or 'unsupported'
export function status() {
  if (isApple && !installed) return 'install';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'refused';
  return mine() && Notification.permission === 'granted' ? 'on' : 'off';
}

// The sender's public key, fetched ahead of time: iPhones want the subscription made straight from the tap.
export async function senderKey() {
  const have = await store.get('reminder-key');
  if (have) return have;
  const key = (await (await syncFile('reminders/public-key.txt')).text()).trim();
  await store.set('reminder-key', key);
  return key;
}
async function subscribe(key) {
  const reg = await navigator.serviceWorker.getRegistration(), old = await reg.pushManager.getSubscription();
  const same = old?.options?.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(old.options.applicationServerKey))) === btoa(String.fromCharCode(...bytes(key)));
  if (old && !same) await old.unsubscribe();
  return plain(old && same ? old : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
}
const note = (on, sub = null) => device.api.handle('/api/reminders', { method: 'PUT', body: { on, sub, tz: zone() } });

// Call this straight from a tap, with the key already in hand.
export async function turnOn(key) {
  if (await Notification.requestPermission() !== 'granted') return false;
  note(true, await subscribe(key));
  await syncNow();
  return true;
}
export async function turnOff() {
  note(false);
  await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
  await syncNow();
}
export async function test() {
  await syncNow();
  if (device.status !== 'idle' || device.waiting) throw new Error('This needs internet. Try again when the button at the top says Synced.');
  await tellGitHub('test-reminder', { device: device.id });
}
// When an iPhone's Shortcuts app last started a check, in ms, or null. The job writes it down; kept here for when there is no internet.
export async function lastPhoneCheck() {
  try { const { at } = await (await syncFile('reminders/iphone.json')).json(); await store.set('phone-check', Date.parse(at)); }
  catch (e) { if (e.kind === 'missing') return null; }
  return await store.get('phone-check') || null;
}
export function linkState(at, now = Date.now()) {
  if (!at) return { linked: false, ok: false, words: 'Not set up yet. This changes when your iPhone starts its first check.' };
  const day = t => new Date(t).toDateString(), time = new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const when = day(at) === day(now) ? `today at ${time}` : day(at) === day(now - 86400e3) ? `yesterday at ${time}` : `on ${new Date(at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}`;
  return now - at < LINK_LOST ? { linked: true, ok: true, words: `The shortcut works. Your iPhone last started a check ${when}.` }
    : { linked: true, ok: false, words: `Your iPhone last started a check ${when}, and none since. The key in the shortcut may be out of date, or the automation may be off.` };
}
// Phones replace the address now and then, and people travel: tell the sender when either changes.
export async function keepUp() {
  const r = mine();
  if (!r || status() !== 'on') return;
  const now = await subscribe(await senderKey());
  if (now.endpoint !== r.sub?.endpoint || now.keys.auth !== r.sub.keys.auth || zone() !== r.tz) note(true, now);
}
// Passages left today, on the app's icon. The phone shows it once notifications are allowed.
export function badge(left) {
  if (!navigator.setAppBadge) return;
  (left ? navigator.setAppBadge(left) : navigator.clearAppBadge()).catch(() => {});
}
export async function tidyNotices() {
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const n of await reg?.getNotifications?.() || []) n.close();
}
