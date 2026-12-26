// 指令说明与脚本流程测试：对照全部 4 万多条原版指令
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { describeInstruction, getInstructionParams, isKnownInstruction, listInstructionCodes, listReferences, toPlainText } = await import('../js/data/instructions.js');
const { getFlow, listScript, walkScript } = await import('../js/data/scriptFlow.js');

const read = (id) => toPlainText(describeInstruction(state.scripts[id]));

test('用到的每种指令都有说明，说明里没有漏填的值', () => {
  for (const script of state.scripts) {
    assert.ok(isKnownInstruction(script.code), `指令 0x${script.code.toString(16)} 没有说明`);
    const text = toPlainText(describeInstruction(script));
    assert.ok(text && !/undefined|NaN|null|\{|\}/.test(text), `#${script.id}：${text}`);
  }
});

test('用到的参数都有叫法和类型', () => {
  for (const code of listInstructionCodes()) {
    const params = getInstructionParams(code);
    assert.ok(params.length <= 3);
    for (const param of params) if (param) assert.ok(param.label && param.type, `指令 0x${code.toString(16)}`);
  }
  assert.deepEqual(getInstructionParams(0x1F).map((param) => param?.type).slice(0, 2), ['item', 'count']);
});

test('指令提到的对象都存在', () => {
  const limits = { npc: state.eventObjects.length, scene: state.scenes.length, script: state.scripts.length, role: 6 };
  for (const script of state.scripts) {
    for (const { kind, id } of listReferences(script)) if (limits[kind]) assert.ok(id < limits[kind], `#${script.id} 的 ${kind} ${id}`);
  }
});

test('说明写出名字而不是编号', () => {
  assert.match(read(2034), /十里香/);
  assert.match(read(40155), /敌队 #3/);
});

test('改场景脚本：只说明真正改动的那一项', () => {
  assert.match(read(7074), /的进入脚本改为 #?9541$/);
  assert.match(read(16790), /的离开脚本改为 #?16277$/);
  assert.match(read(32661), /的进入脚本和离开脚本都清空$/);
});

test('流程：普通指令接着往下，结束指令停住，跳转能走到', () => {
  const end = state.scripts.findIndex(({ code }, id) => id > 0 && code === 0);
  assert.equal(getFlow(end).next, null);
  const talk = state.scripts.findIndex(({ code }) => code === 0xFFFF);
  assert.equal(getFlow(talk).next, talk + 1);

  const ids = walkScript(42234); // 李逍遥的怒气脚本，有四种结果
  assert.ok(ids.includes(42244) && ids.includes(42251) && ids.includes(42258));
});

test('列出脚本时按行数截断', () => {
  const whole = listScript(42234, 1000);
  assert.equal(whole.isTruncated, false);
  const part = listScript(42234, 5);
  assert.equal(part.isTruncated, true);
  assert.deepEqual(part.ids, whole.ids.slice(0, 5));
});
