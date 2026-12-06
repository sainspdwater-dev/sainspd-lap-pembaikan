export const legacyRepairSheet = 'raw data';
export const repairSheet2027 = '2027 pembaikan';
export const repairSheets = [legacyRepairSheet, repairSheet2027];

export function repairDate(record) {
  return Object.entries(record || {}).find(([key, value]) =>
    value && /^(tarikh & masa terima aduan|tarikh terima|tarikhterima)$/.test(
      key.trim().toLowerCase().replace(/\s+/g, ' ')
    )
  )?.[1] ?? '';
}

export function repairDateParts(value) {
  const input = String(value ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/.exec(input);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?=$|\s)/.exec(input);
  if (!iso && !local) return null;
  const [yearText, monthText, dayText] = iso ? iso.slice(1) : [local[3], local[2], local[1]];
  const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { year, month, day } : null;
}

export function repairDestination(record) {
  const date = repairDate(record);
  if (!date) return legacyRepairSheet; // Preserve the existing undated draft workflow.
  const parts = repairDateParts(date);
  if (!parts) throw new Error('Tarikh & Masa Terima tidak sah.');
  if (parts.year > 2027) throw new Error('Tab pembaikan untuk tahun ini belum tersedia.');
  return parts.year === 2027 ? repairSheet2027 : legacyRepairSheet;
}

export function repairMonth(value) {
  const parts = repairDateParts(value);
  return parts ? `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parts.month - 1]}-${String(parts.year).slice(-2)}` : '';
}

export function sheetRange(title, range) {
  return `'${title.replaceAll("'", "''")}'!${range}`;
}

export async function readRepairTabs(fetch, valuesUrl, accessToken, titles = repairSheets) {
  return Promise.all(titles.map(async title => {
    const response = await fetch(`${valuesUrl}/${encodeURIComponent(sheetRange(title, 'A:AB'))}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!response.ok) throw new Error(`Gagal membaca tab ${title} (${response.status}).`);
    const { values = [] } = await response.json();
    return { title, rows: values, headers: values[0] || [] };
  }));
}

export function findRepairRow(tabs, id, sourceSheet) {
  const matches = tabs.flatMap(tab => {
    if (sourceSheet && sourceSheet !== tab.title) return [];
    const idColumn = tab.headers.findIndex(header => String(header).trim().toUpperCase() === 'NO ADUAN');
    if (idColumn < 0) return [];
    const row = tab.rows.findIndex((cells, index) => index > 0 && String(cells[idColumn] ?? '').trim() === id);
    return row < 0 ? [] : [{ tab, rowNumber: row + 1 }];
  });
  if (matches.length > 1) throw new Error('No Aduan wujud pada dua tahun. Pilih rekod daripada senarai tahun dahulu.');
  return matches[0];
}
