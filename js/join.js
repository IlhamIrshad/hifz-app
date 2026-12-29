// Open passages that touch become one before Today is shown, except any that has a recording on this device already.
import { browserDisk, canRecord } from './recorder.js';
import { api } from './util.js';

export async function joinTouching() {
  try { await api('/api/join', { method: 'POST', body: { keep: canRecord() ? await browserDisk.pids() : [] } }); } catch (e) { console.warn('join', e); }  // they can be recited one by one just as well
}
