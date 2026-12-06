import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?function repairRecordYear[\s\S]*?)<\/script>/)[1];
const functions = ['parseCustomDate', 'repairRecordYear', 'repairRecordSheet', 'repairNoMatches',
  'sortMonths', 'syncRepairMonthOptions'];
const defs = functions.map(name => {
  const start = script.indexOf('        function ' + name + '(');
  return script.slice(start, script.indexOf('\n        }', start) + 10);
}).join('\n');

test('year filter scopes month choices and record identity to the received year', () => {
  const oldCase = { 'NO ADUAN': 'X', 'TARIKH TERIMA': '31/12/26 23:59', BULAN: 'Dec-26' };
  const newCase = { 'NO ADUAN': 'X', 'TARIKH & MASA TERIMA  ADUAN': '01/01/2027 00:01', BULAN: 'Jan-27' };
  const year = { value: '2027' };
  const month = { value: 'Dec-26', replaceChildren(...options) { this.options = options; } };
  const context = vm.createContext({
    rawData: [oldCase, newCase], oldCase, newCase,
    document: { getElementById: id => id === 'year' ? year : month },
    Option: class { constructor(label, value) { this.label = label; this.value = value; } }
  });
  vm.runInContext(defs + '\nsyncRepairMonthOptions("year", "month");', context);
  assert.deepEqual(month.options.map(option => option.value), ['', 'Jan-27']);
  assert.equal(month.value, '');
  assert.equal(vm.runInContext('repairNoMatches(oldCase, "X", "2027 pembaikan")', context), false);
  assert.equal(vm.runInContext('repairNoMatches(newCase, "X", "2027 pembaikan")', context), true);
  assert.equal(vm.runInContext('repairRecordYear({ BULAN: "Dec-26" })', context), '2026');
  assert.equal(vm.runInContext('repairRecordYear({ _repairSheet: "raw data" })', context), '2026');
});
