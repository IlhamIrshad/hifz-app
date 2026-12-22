// This device's copy of the shared history. New events are stamped later than everything already known, so an
// action always comes after what the person could see when they took it, even if the devices' clocks differ.
const random4 = () => Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');

export class EventLog {
  constructor(device, { now = Date.now, random = random4, onChange = () => {} } = {}) {
    Object.assign(this, { device, now, random, onChange });
    this.byId = new Map(); this.version = 0; this.latest = 0;
  }
  events() { return this.byId.values(); }
  own() { return [...this.byId.values()].filter(e => e.dev === this.device); }
  // Take in events from storage or another device; returns those that were new here.
  merge(events) {
    const fresh = [];
    for (const e of events) {
      if (!e || typeof e.id !== 'string' || !Number.isFinite(e.at) || typeof e.type !== 'string') continue;
      const have = this.byId.get(e.id);
      if (have && !(e.type === 'draft' && e.at > have.at)) continue;
      this.byId.set(e.id, e);
      this.latest = Math.max(this.latest, e.at);
      fresh.push(e);
    }
    if (fresh.length) this.version++;
    return fresh;
  }
  #add(e) { this.byId.set(e.id, e); this.version++; this.onChange([e]); return e; }
  #stamp() { return this.latest = Math.max(this.now(), this.latest + 1); }
  append(type, fields) {
    const at = this.#stamp();
    return this.#add({ id: `${this.device}-${at.toString(36)}${this.random()}`, at, dev: this.device, type, ...fields });
  }
  // Marks being made: one entry per passage and attempt, replaced as they change.
  draft(pid, attempt, fields) {
    const id = `${this.device}-draft-${pid}-${attempt}`;
    return this.#add({ ...(this.byId.get(id) || {}), id, at: this.#stamp(), dev: this.device, type: 'draft', pid, ...fields });
  }
}
