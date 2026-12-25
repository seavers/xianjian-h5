// 批量模拟：开始、停止，以及各方案的结果对比
import { MAX_FIGHTS } from '../../../js/debug/index.js';
import { getObjectName, getRoleName } from '../../../js/data/objects.js';
import { MAX_TURNS, summarize } from '../../../js/sim/summary.js';
import { React, html } from '../../ui/react.js';
import { Ref } from '../../ui/links.js';
import { Button, Section } from '../../ui/widgets.js';
import { SCHEME_COLORS, formatScheme, isOutdated, runSimulation, setExperiment, stopSimulation, useExperiment, useSimulation } from './experiment.js';

const { useMemo, useRef, useState } = React;

const percent = (rate, digits = 1) => `${(rate * 100).toFixed(digits)}%`;
const round = (value) => value.toFixed(1);

// ---- 分布图 ----

const MAX_BINS = 25;

// 各方案的回合数放进同一组格子，格子太多时几个回合并成一格
function toTurnBins(summaries) {
  const turns = summaries.flatMap(({ turnCounts }) => [...turnCounts.keys()]);
  const first = Math.min(...turns);
  const size = Math.ceil((Math.max(...turns) - first + 1) / MAX_BINS);
  const count = Math.ceil((Math.max(...turns) - first + 1) / size);
  const labels = Array.from({ length: count }, (_, i) => (size === 1 ? String(first + i) : `${first + i * size}～${first + (i + 1) * size - 1}`));
  const rows = summaries.map(({ turnCounts }) => {
    const bins = Array(count).fill(0);
    for (const [turn, fights] of turnCounts) bins[Math.floor((turn - first) / size)] += fights;
    return bins;
  });
  return { labels, axis: labels.map((label) => label.split('～')[0]), rows, unit: '回合' };
}

const toHpBins = (summaries) => ({
  labels: Array.from({ length: 10 }, (_, i) => `剩 ${i * 10}～${(i + 1) * 10}%`), axis: Array.from({ length: 10 }, (_, i) => `${i * 10}%`), rows: summaries.map(({ hpCounts }) => hpCounts), unit: ''
});

// 每个方案一行，横轴与高度的比例都相同，上下对照就能看出差别
function Histogram({ title, note, bins, summaries, schemes }) {
  const [hovered, setHovered] = useState(null);
  const ref = useRef(null);
  const { labels, axis, rows, unit } = bins;
  const rates = rows.map((row, i) => row.map((fights) => (summaries[i].won > 0 ? fights / summaries[i].won : 0)));
  const highest = Math.max(...rates.flat(), 0.01);
  const step = Math.ceil(axis.length / 12); // 横轴的字放不下时隔几格写一个
  const onEnter = (ev, row, bin) => {
    const [cell, box] = [ev.currentTarget.getBoundingClientRect(), ref.current.getBoundingClientRect()];
    setHovered({ x: cell.left + cell.width / 2 - box.left, y: cell.top - box.top, text: `${labels[bin]}${unit && ` ${unit}`}：${rows[row][bin]} 场，${percent(rates[row][bin])}` });
  };
  return html`
    <${Section} title=${title} actions=${html`<span class="dim">${note}</span>`}>
      <div class="histogram" ref=${ref} onMouseLeave=${() => setHovered(null)}>
        ${rows.map((row, i) => html`
          <div key=${schemes[i].slot} class="histogram-row">
            <div><div class="row-tight"><span class="swatch" style=${{ background: SCHEME_COLORS[schemes[i].slot] }}></span><span class="nowrap" style=${{ overflow: 'hidden', textOverflow: 'ellipsis' }}>${formatScheme(schemes[i])}</span></div>
              <span class="dim estimate-note">赢 ${summaries[i].won} 场</span></div>
            <div class="histogram-plot" role="img" aria-label=${`${formatScheme(schemes[i])}的${title}`}>
              ${row.map((fights, bin) => html`<div key=${bin} class="histogram-bin" onMouseEnter=${(ev) => onEnter(ev, i, bin)}>
                ${fights > 0 && html`<i style=${{ height: `${Math.max(2, rates[i][bin] / highest * 100)}%`, background: SCHEME_COLORS[schemes[i].slot] }}></i>`}</div>`)}
            </div>
          </div>`)}
        <div class="histogram-row"><span></span><div class="histogram-axis">${axis.map((label, i) => html`<span key=${i}>${i % step === 0 ? label : ''}</span>`)}</div></div>
        ${hovered && html`<div class="histogram-tip" style=${{ left: `${hovered.x}px`, top: `${hovered.y}px` }}>${hovered.text}</div>`}
      </div>
    </${Section}>
  `;
}

// ---- 对比表 ----

const NONE = '—';

function listRows(summaries) {
  const has = (read) => summaries.some((summary) => read(summary) > 0);
  const roles = [...new Set(summaries.flatMap(({ members }) => members.map(({ index }) => index)))];
  const items = [...new Set(summaries.flatMap(({ items: used }) => used.map(({ id }) => id)))];
  const ofRole = (index, format) => ({ members, won }) => { const member = members.find((other) => other.index === index); return member && won > 0 ? format(member) : NONE; };
  return [
    ['胜率', ({ winRate, winInterval }) => html`<b>${percent(winRate)}</b><div class="dim estimate-note">${(winInterval[0] * 100).toFixed(1)}～${percent(winInterval[1])}</div>`, '下面一行是 95% 可信的范围，场数越多越窄'],
    ['打赢平均用几回合', ({ turns }) => (turns ? html`${round(turns.average)} <span class="dim">中位 ${turns.median}</span>` : NONE)],
    ['打赢时全队剩余体力', ({ hpRate }) => (hpRate ? html`${percent(hpRate.average, 0)} <span class="dim">最少 ${percent(hpRate.min, 0)}</span>` : NONE)],
    ...roles.map((index) => [`${getRoleName(index)}剩余`, ofRole(index, ({ hp, maxHp, mp, downRate }) => html`体力 ${Math.round(hp)} / ${maxHp}<div class="dim estimate-note">真气 ${Math.round(mp)}${downRate > 0 && `，倒下 ${percent(downRate)}`}</div>`), '只算打赢的场次']),
    ...items.map((id) => [html`平均用掉 <${Ref} kind="item" id=${id}>${getObjectName(id)}</${Ref}>`, ({ items: used }) => (used.find((item) => item.id === id)?.average ?? 0).toFixed(2)]),
    ['打输', ({ lost }) => `${lost} 场`],
    has(({ other }) => other) && ['中途结束', ({ other }) => `${other} 场`, '剧情中止、敌人逃走，或队伍逃离'],
    has(({ endless }) => endless) && ['没分胜负', ({ endless }) => `${endless} 场`, `打到 ${MAX_TURNS} 回合还没有结果`]
  ].filter(Boolean);
}

// 一句话说清谁更好：看胜率的可信范围有没有重叠
function describeVerdict(schemes, summaries) {
  if (summaries.every(({ won }) => won === 0)) return '没有打赢过，可以给方案加些改动，或换个打法';
  if (summaries.length < 2) return null;
  const [best, second] = summaries.map((summary, i) => ({ ...summary, name: `“${formatScheme(schemes[i])}”` })).sort((a, b) => b.winRate - a.winRate);
  if (best.winInterval[0] > second.winInterval[1]) return `${best.name}的胜率最高，差别不是碰巧`;
  if (best.winRate === second.winRate) return `${best.name}与${second.name}的胜率相同，可以比较回合数与剩余体力`;
  return `${best.name}与${second.name}的胜率很接近，差别可能只是碰巧，可以加大场数再看`;
}

function Comparison({ setup, results }) {
  const summaries = useMemo(() => results.map(summarize), [results]);
  const { schemes } = setup;
  const hasWins = summaries.some(({ won }) => won > 0);
  return html`
    <${Section} title="结果" actions=${html`<span class="dim">各打 ${summaries[0].total} 场</span>`}>
      ${describeVerdict(schemes, summaries) && html`<p class="note">${describeVerdict(schemes, summaries)}</p>`}
      <table class="table scheme-table" style=${{ '--schemes': schemes.length }}>
        <thead><tr><th></th>${schemes.map((scheme) => html`<th key=${scheme.slot}><span class="row-tight"><span class="swatch" style=${{ background: SCHEME_COLORS[scheme.slot] }}></span>${formatScheme(scheme)}</span></th>`)}</tr></thead>
        <tbody>${listRows(summaries).map(([label, format, title], i) => html`<tr key=${i}><td class="dim" title=${title}>${label}</td>${summaries.map((summary, j) => html`<td key=${j}>${format(summary)}</td>`)}</tr>`)}</tbody>
      </table>
    </${Section}>
    ${hasWins && html`
      <${Histogram} title="回合数分布" note="打赢的场次" bins=${toTurnBins(summaries)} summaries=${summaries} schemes=${schemes} />
      <${Histogram} title="剩余体力分布" note="打赢时全队合计" bins=${toHpBins(summaries)} summaries=${summaries} schemes=${schemes} />`}
  `;
}

// ---- 开始与停止 ----

const NumberInput = ({ value, min, max, title, onChange }) => {
  const [text, setText] = useState(String(value));
  const isValid = (next) => next !== '' && Number.isInteger(Number(next)) && Number(next) >= min && Number(next) <= max;
  return html`<input class="input" type="number" min=${min} max=${max} title=${title} value=${text}
    onChange=${(ev) => { setText(ev.target.value); if (isValid(ev.target.value)) onChange(Number(ev.target.value)); }} onBlur=${() => { if (!isValid(text)) setText(String(value)); }} />`;
};

export function Simulation({ reason }) {
  const experiment = useExperiment();
  const { isRunning, setup, results, time } = useSimulation();
  const { count, seed, schemes } = experiment;
  const done = results.reduce((sum, fights) => sum + fights.length, 0);
  const goal = setup ? setup.count * setup.schemes.length : 0;
  const isReady = results.length > 0 && results.every((fights) => fights.length > 0);
  return html`
    <${Section} title="批量模拟" actions=${html`<span class="dim">在后台用真实的战斗规则打，不影响正在玩的一局</span>`}>
      <div class="row">
        <label class="row-tight"><span class="dim">每个方案打</span><${NumberInput} value=${count} min=${1} max=${MAX_FIGHTS} title=${`1～${MAX_FIGHTS}`} onChange=${(value) => setExperiment({ count: value })} />场</label>
        <label class="row-tight" title="种子相同，结果就完全相同；想换一批运气就换一个种子"><span class="dim">种子</span><${NumberInput} value=${seed} min=${0} max=${999999999} onChange=${(value) => setExperiment({ seed: value })} /></label>
        ${isRunning
          ? html`<${Button} tone="danger" onClick=${stopSimulation}>停止</${Button}>`
          : html`<${Button} tone="primary" disabled=${reason !== null} title=${reason} onClick=${runSimulation}>${schemes.length > 1 ? `比较 ${schemes.length} 个方案` : '开始模拟'}</${Button}>`}
        ${isRunning && html`<div class="progress"><i style=${{ width: percent(done / goal) }}></i></div>`}
        ${done > 0 && html`<span class="dim nowrap">${done}${done < goal && ` / ${goal}`} 场，${(time / 1000).toFixed(1)} 秒</span>`}
        ${!isRunning && reason && html`<span class="dim">${reason}</span>`}
      </div>
    </${Section}>
    ${isReady && !isRunning && isOutdated(setup, experiment) && html`<p class="note" style=${{ marginTop: '12px' }}>对手或方案在模拟之后改过，下面还是改之前的结果</p>`}
    ${isReady && html`<${Comparison} setup=${setup} results=${results} />`}
  `;
}
