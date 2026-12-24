import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toQuery, fromQuery, withDefaults, changedFields, nonDefaultFields, sameValue, FORM_FIELDS } from '../../app/static/js/state.js';
import { defaults } from '../../app/static/js/engine.js';

test('defaults give a short link', () => {
  assert.equal(toQuery(withDefaults({})), 'v=1');
});

test('only changed fields go in the link, and they round-trip', () => {
  const values = withDefaults({ home_price: '450000', mortgage_rate: '5.75', filing_status: 'married_jointly' });
  const q = toQuery(values);
  assert.equal(q, 'v=1&home_price=450000&mortgage_rate=5.75&filing_status=married_jointly');
  assert.deepEqual(withDefaults(fromQuery('?' + q)), values);
});

test('a page without v=1 is not an analysis', () => {
  assert.equal(fromQuery(''), null);
  assert.equal(fromQuery('?home_price=1'), null);
  assert.deepEqual(fromQuery('?v=1'), {});
});

test('unknown and hidden fields are ignored', () => {
  assert.deepEqual(fromQuery('?v=1&evil=1&start_year=2040'), {});
  assert.ok(!FORM_FIELDS.includes('start_year'));
});

test('equal numbers in different spellings are not changes', () => {
  assert.ok(sameValue('6.40', 6.4));
  assert.ok(sameValue('30', '30'));
  assert.ok(!sameValue('', 0));
  assert.deepEqual(changedFields(withDefaults({ mortgage_rate: '6.40' }), defaults()), []);
});

test('changed and non-default fields are listed by name', () => {
  const a = withDefaults({ years: '10', hoa_monthly: '0' });
  assert.deepEqual(nonDefaultFields(a).sort(), ['hoa_monthly', 'years']);
  assert.deepEqual(changedFields(a, withDefaults({ years: '10' })), ['hoa_monthly']);
});
