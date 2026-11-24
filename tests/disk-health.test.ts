// ─────────────────────────────────────────────────────────────
// TESTS: disk health warnings (from the disk's own report) and the ERP view     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSmart, diskStatus } from '../src/logic/disk-health.ts';

const ata = (values: Record<number, number>, passed = true) => ({
  model_name: 'OLD HDD 500GB',
  smart_status: { passed },
  power_on_time: { hours: 41000 },
  ata_smart_attributes: { table: Object.entries(values).map(([id, v]) => ({ id: Number(id), raw: { value: v } })) },
});

test('healthy hard disk: no warnings, model and hours kept', () => {
  const r = readSmart(ata({ 5: 0, 197: 0, 198: 0, 9: 41000 }));
  assert.deepEqual(r.problems, []);
  assert.equal(r.model, 'OLD HDD 500GB');
  assert.equal(r.hours, 41000);
});

test('worn-out and unreadable spots are warned about', () => {
  const r = readSmart(ata({ 5: 12, 197: 2, 198: 1 }));
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0]!, /12 worn-out/);
  assert.match(r.problems[1]!, /3 spot\(s\) it can't read/);
});

test('a disk that says it is failing', () => {
  assert.match(readSmart(ata({}, false)).problems[0]!, /failing/);
});

test('NVMe / SSD: errors and wear', () => {
  const r = readSmart({ smart_status: { passed: true }, nvme_smart_health_information_log: { critical_warning: 0, media_errors: 4, percentage_used: 95 } });
  assert.equal(r.problems.length, 2);
  assert.match(r.problems.join(' '), /4 read\/write/);
  assert.match(r.problems.join(' '), /95% worn/);
});

test('ERP view: no file = no warning; an old check or an error is a warning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-'));
  const before = process.env.BACKUP_DIR;
  process.env.BACKUP_DIR = dir;
  try {
    assert.deepEqual(diskStatus(), { last: null, problems: [] });

    const now = new Date('2026-11-24T10:00:00Z');
    writeFileSync(join(dir, 'disk.json'), JSON.stringify({ at: '2026-11-24T06:00:00Z', device: '/dev/sda', problems: [] }));
    assert.deepEqual(diskStatus(now).problems, []);

    writeFileSync(join(dir, 'disk.json'), JSON.stringify({ at: '2026-11-19T06:00:00Z', problems: [], error: 'smartctl is not installed' }));
    const problems = diskStatus(now).problems;
    assert.match(problems[0]!, /could not run: smartctl is not installed/);
    assert.match(problems[1]!, /not been checked for 5 days/);
  } finally {
    if (before === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = before;
  }
});
