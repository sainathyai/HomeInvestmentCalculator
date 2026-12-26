import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toQuery, fromQuery, withDefaults, changedFields, nonDefaultFields, sameValue, FORM_FIELDS, LEGACY_DEFAULTS } from '../../app/static/js/state.js';
import { defaults } from '../../app/static/js/engine.js';

test('defaults give a short link', () => {
  assert.equal(toQuery(withDefaults({})), 'v=2');
});

test('only changed fields go in the link, and they round-trip', () => {
  const values = withDefaults({ home_price: '450000', mortgage_rate: '5.75', filing_status: 'married_jointly' });
  const q = toQuery(values);
  assert.equal(q, 'v=2&home_price=450000&mortgage_rate=5.75&filing_status=married_jointly');
  assert.deepEqual(withDefaults(fromQuery('?' + q)), values);
});

test('a page without a known version is not an analysis', () => {
  assert.equal(fromQuery(''), null);
  assert.equal(fromQuery('?home_price=1'), null);
  assert.equal(fromQuery('?v=99'), null);
  assert.deepEqual(fromQuery('?v=2'), {});
});

test('old v=1 links keep the defaults they were made with', () => {
  assert.deepEqual(fromQuery('?v=1'), LEGACY_DEFAULTS[1]);
  const raw = fromQuery('?v=1&home_price=420000&years=10');
  assert.equal(raw.home_price, '420000');
  assert.equal(raw.mortgage_rate, 6.4);
  assert.equal(raw.property_tax_rate, 3.0);
  assert.equal(raw.monthly_rent, 2200);
  assert.equal(raw.years, '10');
  // Saved again, the old defaults become explicit in a v=2 link
  const q = toQuery(withDefaults(raw));
  assert.ok(q.startsWith('v=2&') && q.includes('mortgage_rate=6.4') && q.includes('monthly_rent=2200'));
});

test('current market defaults', () => {
  const d = defaults();
  assert.equal(d.home_price, 500000);
  assert.equal(d.mortgage_rate, 7.21);
  assert.equal(d.property_tax_rate, 2.0);
  assert.equal(d.monthly_rent, 2600);
  assert.equal(d.home_insurance_yr, 3000);
});

test('unknown and hidden fields are ignored', () => {
  assert.deepEqual(fromQuery('?v=2&evil=1&start_year=2040'), {});
  assert.ok(!FORM_FIELDS.includes('start_year'));
});

test('equal numbers in different spellings are not changes', () => {
  assert.ok(sameValue('6.40', 6.4));
  assert.ok(sameValue('30', '30'));
  assert.ok(!sameValue('', 0));
  assert.deepEqual(changedFields(withDefaults({ mortgage_rate: '7.210' }), defaults()), []);
});

test('changed and non-default fields are listed by name', () => {
  const a = withDefaults({ years: '10', hoa_monthly: '0' });
  assert.deepEqual(nonDefaultFields(a).sort(), ['hoa_monthly', 'years']);
  assert.deepEqual(changedFields(a, withDefaults({ years: '10' })), ['hoa_monthly']);
});
