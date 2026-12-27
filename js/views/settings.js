// Settings: every tunable number, saved to the config table.
import { api, fill, el, loadMeta, toast } from '../util.js';

const GROUPS = [
  ['Scheduling', [
    ['desired_retention', 'Desired retention', 'Target chance of recall when an ayah falls due (0.70–0.99).', 'number', 0.01],
    ['maximum_interval', 'Maximum interval (days)', 'No ayah is scheduled further out than this.', 'number', 1],
    ['enable_fuzzing', 'Interval fuzz', 'Spread due dates slightly so reviews don’t bunch up.', 'checkbox'],
  ]],
  ['Daily plan', [
    ['daily_budget_pages', 'Daily budget (pages)', 'A cap, not a target: quiet days plan less.', 'number', 0.5],
    ['new_pages_per_week_cap', 'New pages per week cap', 'Optional. Leave empty for no cap.', 'number', 0.5],
    ['day_starts_at_hour', 'Day starts at (hour)', 'Revision after midnight but before this hour counts for the previous day.', 'number', 1],
  ]],
  ['Passage picker', [
    ['theta', 'Urgency threshold θ', 'Ayahs at least this far to due (in forgetting terms) are worth including.', 'number', 0.05],
    ['min_passage_lines', 'Minimum passage (lines)', '15 lines is one page.', 'number', 0.5],
    ['budget_slack_lines', 'Budget slack (lines)', 'The smallest passage budget is widened to the minimum plus this, so it can end on an ayah boundary.', 'number', 0.5],
    ['agains_first', 'Agains first', 'Everything marked Again comes up the next day, as long as the day has room, and those passages come first.', 'checkbox'],
    ['relearn_bonus', 'Relearning priority (lines)', 'Extra weight that makes an ayah marked Again come up the next day.', 'number', 1],
    ['overdue_grace_days', 'Overdue grace (days)', 'Ayahs overdue by more than this get the same priority. Empty = off.', 'number', 1],
    ['weight_noise', 'Weight noise', 'Optional randomness so passages start at different places each cycle.', 'number', 0.05],
    ['end_at_page_or_surah', 'End at a page or surah', 'Passages stop at the end of a page or of a surah, so you recite “to the end of page 12”.', 'checkbox'],
  ]],
];

export async function render(root, _, { heading = el('h1', {}, 'Settings'), groups = [] } = {}) {
  const cfg = await api('/api/config');
  const inputs = {};
  const field = ([key, label, help, type, stepv]) => {
    const inp = type === 'checkbox'
      ? el('input', { type: 'checkbox', checked: !!cfg[key] })
      : el('input', { type, step: stepv, value: cfg[key] ?? '' });
    inputs[key] = inp;
    return type === 'checkbox'
      ? el('label', { class: 'field' }, [el('span', {}, label), el('span', { class: 'switch' }, [inp, help])])
      : el('label', { class: 'field' }, [el('span', {}, label), inp, help]);
  };

  const distBody = el('tbody');
  const distRow = (d = { pages: 1, p: 0 }) => {
    const pages = el('input', { type: 'number', step: 0.25, min: 0.25, value: d.pages, 'aria-label': 'Passage budget in pages' });
    const prob = el('input', { type: 'number', step: 0.05, min: 0, value: d.p, 'aria-label': 'Probability' });
    const tr = el('tr', {}, [el('td', {}, pages), el('td', {}, prob), el('td', {}, el('button', { class: 'small', onclick: () => tr.remove() }, 'Remove'))]);
    tr._get = () => ({ pages: +pages.value, p: +prob.value });
    distBody.append(tr);
  };
  cfg.budget_distribution.forEach(distRow);

  const status = el('p', { class: 'muted' });
  async function save() {
    const body = {};
    for (const [key, inp] of Object.entries(inputs)) {
      if (inp.type === 'checkbox') body[key] = inp.checked;
      else body[key] = inp.value === '' ? null : inp.type === 'number' ? +inp.value : inp.value;
    }
    body.budget_distribution = [...distBody.children].map(tr => tr._get());
    try {
      const r = await api('/api/config', { method: 'PUT', body });
      await loadMeta();
      status.textContent = r.changed.length
        ? `Saved ${r.changed.length} change${r.changed.length > 1 ? 's' : ''}.` + (r.rebuilt_cards ? ` Rescheduled ${r.rebuilt_cards.toLocaleString()} cards from their review history.` : '')
        : 'No changes.';
      toast('Settings saved');
      render(root, _, { heading, groups }).then(() => root.querySelector('.save-status').replaceWith(status));
    } catch (e) { toast(e.message, 'error'); }
  }

  fill(root, 
    heading,
    el('p', { class: 'lede' }, 'Changing retention or the maximum interval reschedules every card from its review history.'),
    ...[...groups, ...GROUPS].map(([title, fields]) => el('fieldset', {}, [el('legend', {}, title), el('div', { class: 'form-grid' }, fields.map(field))])),
    el('fieldset', {}, [
      el('legend', {}, 'Passage budget B (drawn at random per passage)'),
      el('table', { class: 'dist' }, [el('thead', {}, el('tr', {}, [el('th', {}, 'Pages'), el('th', {}, 'Probability'), el('th', {})])), distBody]),
      el('div', { class: 'actions' }, [el('button', { class: 'small', onclick: () => distRow() }, 'Add a size'),
        el('span', { class: 'muted' }, 'Probabilities are rescaled to add up to 1.')]),
    ]),
    el('div', { class: 'actions' }, [el('button', { class: 'primary', onclick: save }, 'Save settings'), el('span', { class: 'save-status' })]),
    el('p', { class: 'muted' }, ['FSRS parameters: ', cfg.fsrs_parameters ? 'fitted to your reviews (see Reports)' : 'library defaults']),
  );
}
