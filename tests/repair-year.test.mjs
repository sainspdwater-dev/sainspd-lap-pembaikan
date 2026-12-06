import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import worker from '../worker/worker.js';
import { repairDestination, repairMonth } from '../worker/repair-year.js';

test('date received selects the tab at the year boundary', () => {
  const record = date => ({
    'TARIKH & MASA TERIMA  ADUAN': date,
    'TARIKH TUTUP ADUAN': '01/01/2027 08:30'
  });
  assert.equal(repairDestination(record('31/12/26 23:59')), 'raw data');
  assert.equal(repairDestination(record('2027-01-01T00:00')), '2027 pembaikan');
  assert.equal(repairDestination(record('1/1/2027 00:00')), '2027 pembaikan');
  assert.equal(repairDestination(record('')), 'raw data');
  assert.throws(() => repairDestination(record('29/02/2027')), /tidak sah/);
  assert.throws(() => repairDestination(record('01/01/2028')), /belum tersedia/);
  assert.equal(repairMonth('1/1/27 00:00'), 'Jan-27');
});

test('Worker lists both years and scopes add, edit and delete to the correct Sheets tab', async t => {
  const secret = 'local-test-secret';
  const jwtFields = ['{}', JSON.stringify({ level: 'ADMIN' })]
    .map(s => Buffer.from(s).toString('base64url')).join('.');
  const jwt = jwtFields + '.' + createHmac('sha256', secret).update(jwtFields).digest('base64url');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = {
    APP_SECRET: secret, GOOGLE_SHEET_ID: 'fixture', GOOGLE_SERVICE_ACCOUNT_EMAIL: 'test@example.invalid',
    GOOGLE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
  const headers = ['ZON', 'NO ADUAN', 'TARIKH & MASA TERIMA  ADUAN', 'TARIKH TUTUP ADUAN',
    'KPI MASA TUTUP ADUAN', 'TEMPOH', 'KPI ADUAN', 'LOKASI / TEMPAT', 'DMA',
    'KATEGORI', 'JENIS PAIP', 'SAIZ PAIP', 'JENIS PAIP BARU', 'SAIZ',
    'PANJANG PAIP (M)', 'SIVIL WORKS', 'TARIKH', 'TARIKH SEMAKAN SEMULA',
    'TEMPOH PERLU SEMAKAN (HARI)', '', '', '', 'LINK MAPS', 'KORDINAT', 'BULAN'];
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (uri, options = {}) => {
    const url = new URL(uri);
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'fixture' });
    if (options.method === 'POST') {
      writes.push({ path: decodeURIComponent(url.pathname), body: JSON.parse(options.body) });
      return Response.json({});
    }
    if (url.pathname.endsWith('/fixture')) {
      return Response.json({ sheets: [
        { properties: { title: 'raw data', sheetId: 4 } },
        { properties: { title: '2027 pembaikan', sheetId: 7 } }
      ] });
    }
    const range = decodeURIComponent(url.pathname.split('/').at(-1));
    const row = ['', 'SAME-ID', range.startsWith("'raw data'") ? '31/12/26 23:59' : '1/1/27 00:00'];
    return Response.json({ values: [headers, row] });
  });
  const call = async body => {
    const request = new Request('https://local.test/', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + jwt },
      body: body ? JSON.stringify(body) : undefined
    });
    const response = await worker.fetch(request, env, {});
    return { code: response.status, body: await response.json() };
  };
  const records = (await call()).body;
  assert.deepEqual(records.map(row => row._repairSheet), ['raw data', '2027 pembaikan']);
  assert.equal(records[1].BULAN, 'Jan-27');
  const newCase = { 'NO ADUAN': 'NEW', 'SIVIL WORKS': 'TURAP' };
  assert.equal((await call({ action: 'addData', data: { ...newCase, 'TARIKH TERIMA': '01/01/2027 00:01' } })).body.status, 'success');
  assert.match(writes[0].path, /'2027 pembaikan'!A:D:append$/);
  assert.deepEqual(writes[0].body.values[0].slice(4, 7), [null, null, null]);
  assert.match(writes[0].body.values[0][18], /INDEX\(R:R,ROW\(\)\)/);
  assert.equal((await call({ action: 'addData', data: { ...newCase, 'TARIKH TERIMA': '31/12/2026 23:59' } })).body.status, 'success');
  assert.match(writes[1].path, /'raw data'!A1:append$/);
  const edit = { action: 'updateData', sourceSheet: '2027 pembaikan',
    noAduan: 'SAME-ID', data: { 'NO ADUAN': 'RENAMED', DMA: 'SAWAH RAJA' } };
  assert.equal((await call(edit)).body.status, 'success');
  assert.ok(writes[2].body.data.every(entry => entry.range.startsWith("'2027 pembaikan'!")));
  assert.equal((await call({ action: 'deleteData', noAduan: 'SAME-ID' })).code, 409);
  assert.equal((await call({ action: 'deleteData', noAduan: 'SAME-ID', sourceSheet: '2027 pembaikan' })).body.status, 'success');
  assert.deepEqual(writes[3].body.ranges, ["'2027 pembaikan'!A2:D2", "'2027 pembaikan'!H2:AB2"]);
});
