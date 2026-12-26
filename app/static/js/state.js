// Inputs <-> address bar, and change tracking. Pure: no DOM, testable under Node.

import { INPUTS, defaults } from './engine.js';

// Fields the form does not show; never written to the address bar.
const HIDDEN = new Set(['start_year']);
export const FORM_FIELDS = Object.keys(INPUTS).filter(k => !HIDDEN.has(k));

/** True when two raw values mean the same thing ("6.40" and 6.4 are equal). */
export function sameValue(a, b) {
  if (a === b) return true;
  const na = Number(a), nb = Number(b);
  const blank = v => v === '' || v === null || v === undefined;
  if (!blank(a) && !blank(b) && Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return String(a ?? '') === String(b ?? '');
}

// Links store only fields that differ from the defaults, so a link records which defaults it
// was made with. Older versions fill missing fields from the defaults of their time.
export const LINK_VERSION = '2';
export const LEGACY_DEFAULTS = {
  // v=1 (until 2026-12-25)
  1: { home_price: 350000, mortgage_rate: 6.4, property_tax_rate: 3.0, monthly_rent: 2200 },
};

/** Query string for an analysis: "v=2" plus every field that differs from its default. */
export function toQuery(values) {
  const d = defaults();
  const p = new URLSearchParams({ v: LINK_VERSION });
  for (const k of FORM_FIELDS) {
    if (values[k] !== undefined && !sameValue(values[k], d[k])) p.set(k, String(values[k]));
  }
  return p.toString();
}

/** Raw inputs from a query string, or null when it does not describe an analysis. */
export function fromQuery(search) {
  const p = new URLSearchParams(search);
  const v = p.get('v');
  if (v !== LINK_VERSION && !LEGACY_DEFAULTS[v]) return null;
  const raw = { ...(LEGACY_DEFAULTS[v] || {}) };
  for (const k of FORM_FIELDS) if (p.has(k)) raw[k] = p.get(k);
  return raw;
}

/** Defaults overlaid with the given raw values: every form field gets a value. */
export function withDefaults(raw = {}) {
  const d = defaults();
  return Object.fromEntries(FORM_FIELDS.map(k => [k, raw[k] ?? d[k]]));
}

/** Names of fields whose values differ between a and b. */
export function changedFields(a, b) {
  return FORM_FIELDS.filter(k => !sameValue(a[k], b[k]));
}

/** Names of fields that differ from their defaults. */
export function nonDefaultFields(values) {
  return changedFields(values, defaults());
}
