// 脚本卡片：从指定编号起，逐条列出直到这一段结束
import { getInstructionChineseDetail } from '../../js/data/gameData/scripts.js';
import { state } from '../../js/engine/state.js';
import { React, html } from '../ui/react.js';
import { useLinks } from '../ui/links.js';
import { Section } from '../ui/widgets.js';
import { CardHead, ScriptRef } from './parts.js';

const MAX_LINES = 80;

function readLines(startId) {
  const lines = [];
  for (let id = startId; id < state.scripts.length && lines.length < MAX_LINES; id++) {
    const { code, param1, param2, param3 } = state.scripts[id];
    const text = getInstructionChineseDetail(code, param1, param2, param3) || `0x${code.toString(16).toUpperCase().padStart(2, '0')}（${param1}，${param2}，${param3}）`;
    lines.push({ id, text });
    if (code === 0) break;
  }
  return lines;
}

export function ScriptCard({ id }) {
  const lines = useLinks().useData(() => readLines(id), [id]);
  return html`
    <${CardHead} kind="脚本" id=${id} name=${`脚本 #${id}`} />
    <${Section} title="指令">
      <div>${lines.map((line) => html`<div key=${line.id} class="log-line"><span class="log-id"><${ScriptRef} id=${line.id} /></span><span>${line.text}</span></div>`)}</div>
    </${Section}>
  `;
}
