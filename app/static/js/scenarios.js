// Saved scenarios: named sets of inputs kept in this browser (localStorage). No server.

import { INPUTS } from './engine.js';
import { FORM_FIELDS, withDefaults, sameValue } from './state.js';

export const KEY = 'hd-scenarios-v1';
export const MAX = 20;

/** Read the saved list. Bad or missing data gives an empty list. */
export function load(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(s => s && typeof s.name === 'string' && s.values && typeof s.values === 'object') : [];
  } catch {
    return [];
  }
}

export function store(storage, list) { storage.setItem(KEY, JSON.stringify(list)); }

/**
 * Add a scenario, or replace the one with the same name (case ignored). Newest first.
 * Returns { list, error }.
 */
export function addScenario(list, name, values, now = Date.now()) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!n) return { list, error: 'Give the scenario a name.' };
  if (n.length > 60) return { list, error: 'Keep the name to 60 characters or fewer.' };
  const rest = list.filter(s => s.name.toLowerCase() !== n.toLowerCase());
  if (rest.length >= MAX) return { list, error: `You can keep up to ${MAX} scenarios. Delete one first.` };
  const kept = withDefaults(values);
  const id = list.find(s => s.name.toLowerCase() === n.toLowerCase())?.id || `s${now.toString(36)}${Math.floor(now % 997)}`;
  return { list: [{ id, name: n, values: kept, savedAt: now }, ...rest], error: null };
}

export function removeScenario(list, id) { return list.filter(s => s.id !== id); }

/** Inputs that differ between two value sets, with their labels. */
export function inputDiff(a, b) {
  const A = withDefaults(a), B = withDefaults(b);
  return FORM_FIELDS.filter(k => !sameValue(A[k], B[k])).map(k => ({ key: k, label: INPUTS[k].label, a: A[k], b: B[k] }));
}
