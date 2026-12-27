// Works out the goal in the background: it plays months of revision forward, which would freeze the screen for seconds.
import { buildState } from '../core/state.js';
import { Mushaf } from '../core/mushaf.js';
import { assess } from '../core/goal.js';
let mushaf = null;
onmessage = ({ data }) => {
  try {
    if (data.mushaf) mushaf = new Mushaf(data.mushaf);
    const st = buildState(mushaf, data.events);
    postMessage({ key: data.key, result: st.goal ? assess(st, mushaf, data.day, st.goal) : null });
  } catch (e) { postMessage({ key: data.key, error: e.message }); }
};
