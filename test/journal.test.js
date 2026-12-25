// 日志测试：重复指令合并、自动脚本只记关注的物件、超量后丢弃最早的
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createJournal } from '../js/debug/journal.js';

let probes, journal;
const instruction = (scriptId, type = 'trig', obj = { type: 'npc', id: 5 }) =>
  probes.instruction({ scriptId, script: { id: scriptId, code: 1, param1: 2, param2: 3, param3: 4 }, type, obj });

beforeEach(() => {
  probes = {};
  journal = createJournal((kind, listener) => { probes[kind] = listener; });
});

test('记下指令、执行者与参数，连续重复的合并计数', () => {
  instruction(10);
  instruction(10);
  instruction(11, 'trig', { type: 'role', index: 2 });
  instruction(10);
  const entries = journal.getEntries();
  assert.deepEqual(entries.map(({ scriptId, count }) => [scriptId, count]), [[10, 2], [11, 1], [10, 1]]);
  assert.deepEqual(entries[0].script, { id: 10, code: 1, param1: 2, param2: 3, param3: 4 });
  assert.deepEqual(entries.map(({ actor }) => actor), [{ kind: 'npc', id: 5 }, { kind: 'role', id: 2 }, { kind: 'npc', id: 5 }]);
});

test('自动脚本默认不记，关注的物件才记', () => {
  instruction(1, 'auto');
  assert.equal(journal.getEntries().length, 0);
  journal.follow([5]);
  instruction(1, 'auto');
  instruction(1, 'auto', { type: 'npc', id: 6 });
  assert.equal(journal.getEntries().length, 1);
});

test('每次变化版本号都会增加；太多时丢掉最早的，编号不重复', () => {
  const before = journal.getVersion();
  for (let i = 0; i < 4001; i++) instruction(i);
  const entries = journal.getEntries();
  assert.ok(journal.getVersion() > before && entries.length <= 4000);
  assert.equal(entries.at(-1).seq, 4001);
  assert.equal(new Set(entries.map(({ seq }) => seq)).size, entries.length);
  journal.clear();
  assert.equal(journal.getEntries().length, 0);
});
