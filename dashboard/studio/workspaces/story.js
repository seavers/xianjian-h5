// 剧情：正在执行的脚本、执行过的每一条指令、断点，以及搜索全部台词
import { ANY_ID } from '../../../js/debug/index.js';
import { describeInstruction, getInstructionName, listInstructionCodes, toPlainText } from '../../../js/data/instructions.js';
import { searchObjects } from '../../../js/data/search.js';
import { getOwners } from '../../../js/data/xref.js';
import { AnyRef, InstructionText } from '../../cards/parts.js';
import { React, html } from '../../ui/react.js';
import { Ref } from '../../ui/links.js';
import { Button, Check, Section, Tag, blurInput } from '../../ui/widgets.js';
import { formatScene } from '../../places.js';
import { toggleBreakpoint, useBreakpoints } from '../attention.js';
import { isSelected, openObject, setStudio, useStudio } from '../store.js';
import { runCommand, useGame, useJournal } from '../useGame.js';

const { useDeferredValue, useEffect, useMemo, useRef, useState } = React;

// ---- 执行记录 ----

const SOURCES = { scene: '场景', trig: '触发', auto: '自动', item: '物品' };
const MAX_LINES = 500; // 再多也看不过来，靠筛选缩小范围

function Actor({ actor, source }) {
  if (!actor) return html`<span class="dim">${SOURCES[source] ?? source}</span>`;
  return html`<span title=${`${SOURCES[source] ?? source}脚本`}><${AnyRef} kind=${actor.kind} id=${actor.id} /></span>`;
}

// 指令以外的记录显示什么
const EVENTS = {
  scene: ({ sceneId }) => `进入${formatScene(sceneId)}`,
  battleStart: ({ teamId }) => `战斗开始，敌队 #${teamId}`,
  battleEnd: () => '战斗结束'
};
const isListed = ({ kind }) => kind === 'instruction' || Object.hasOwn(EVENTS, kind);

function matches(entry, query) {
  if (query === '') return true;
  if (entry.kind !== 'instruction') return EVENTS[entry.kind](entry).includes(query);
  return String(entry.scriptId) === query.replace('#', '') || toPlainText(describeInstruction(entry.script)).includes(query);
}

function LogLine({ entry }) {
  if (entry.kind !== 'instruction') return html`<div class="log-line gold"><span class="log-id"></span><span>${EVENTS[entry.kind](entry)}</span></div>`;
  return html`
    <div class=${`log-line ${isSelected('script', entry.scriptId) ? 'is-on' : ''}`}>
      <button type="button" class="ref log-id" onClick=${(ev) => { ev.currentTarget.blur(); openObject('script', entry.scriptId); }}>#${entry.scriptId}</button>
      <span class="log-who"><${Actor} actor=${entry.actor} source=${entry.source} /></span>
      <span class="grow pre"><${InstructionText} script=${entry.script} />${entry.count > 1 && html` <${Tag}>${entry.count} 次</${Tag}>`}</span>
    </div>
  `;
}

function Log() {
  const [query, setQuery] = useState('');
  const [isFollowing, setIsFollowing] = useState(true);
  const logRef = useRef(null);
  const { version, journal } = useJournal();
  const lines = journal.getEntries().filter((entry) => isListed(entry) && matches(entry, query.trim())).slice(-MAX_LINES);
  useEffect(() => { if (isFollowing) logRef.current.scrollTop = logRef.current.scrollHeight; }, [version, isFollowing, query]);
  return html`
    <div class="row">
      <input class="input grow" placeholder="筛选：文字或脚本编号" value=${query} onChange=${(ev) => setQuery(ev.target.value)} />
      <${Check} checked=${isFollowing} onChange=${setIsFollowing}>跟随最新</${Check}>
      <${Button} onClick=${() => runCommand('clearJournal')}>清空</${Button}>
    </div>
    <div class="log" ref=${logRef}>
      ${lines.map((entry) => html`<${LogLine} key=${entry.seq} entry=${entry} />`)}
      ${lines.length === 0 && html`<p class="empty">${query ? '没有符合的记录' : '还没有记录。触发一段剧情，或在“现场”里勾选要记录自动脚本的物件'}</p>`}
    </div>
  `;
}

// ---- 台词 ----

const MAX_MESSAGES = 200;

function Messages() {
  const [text, setText] = useState('');
  const query = useDeferredValue(text.trim());
  const found = useMemo(() => searchObjects(query, { kinds: ['message'], limit: MAX_MESSAGES })[0]?.results ?? [], [query]);
  return html`
    <div class="row">
      <input class="input grow" placeholder="在全部对白里找，至少两个字" value=${text} onChange=${(ev) => setText(ev.target.value)} />
      <span class="dim">${found.length === MAX_MESSAGES ? `只列出前 ${MAX_MESSAGES} 句` : `${found.length} 句`}</span>
    </div>
    <div class="log">
      ${found.map(({ id, name, sceneId }) => {
        const [owner] = getOwners(id);
        return html`
          <div key=${id} class=${`log-line ${isSelected('script', id) ? 'is-on' : ''}`}>
            <button type="button" class="ref log-id" onClick=${(ev) => { ev.currentTarget.blur(); openObject('script', id); }}>#${id}</button>
            <span class="log-who">${owner && html`<${AnyRef} kind=${owner.kind} id=${owner.id} />`}</span>
            <span class="grow pre">${name}</span>
            ${sceneId > 0 && html`<span class="nowrap"><${AnyRef} kind="scene" id=${sceneId} /></span>`}
          </div>`;
      })}
      ${found.length === 0 && html`<p class="empty">${query.length >= 2 ? '没有人说过这句话' : '输入台词里的几个字，看是谁、在哪里说的'}</p>`}
    </div>
  `;
}

// ---- 断点 ----

const EVENT_POINTS = [['scene', '进入任何场景'], ['battle', '任何战斗开始']];

function describeBreakpoint({ kind, id }) {
  if (id === ANY_ID[kind]) return EVENT_POINTS.find(([event]) => event === kind)[1];
  switch (kind) {
    case 'code': return `剧情执行“${getInstructionName(id)}”之前`;
    case 'script': return html`执行 <${AnyRef} kind="script" id=${id} /> 之前`;
    case 'npc': return html`<${AnyRef} kind="npc" id=${id} /> 的触发脚本开始时`;
    case 'scene': return html`进入 <${AnyRef} kind="scene" id=${id} /> 时`;
    default: return html`与 <${AnyRef} kind="team" id=${id} /> 开战时`;
  }
}

function BreakpointForm() {
  const [text, setText] = useState('');
  const { has } = useBreakpoints();
  const codes = useMemo(() => listInstructionCodes().map((code) => ({ code, name: getInstructionName(code) })), []);
  const query = text.trim();
  const scriptId = /^#?\d+$/.test(query) ? Number(query.replace('#', '')) : null;
  const code = codes.find(({ name }) => name === query)?.code;
  const submit = (ev) => {
    ev.preventDefault();
    blurInput();
    if (scriptId !== null && !has('script', scriptId)) toggleBreakpoint('script', scriptId);
    else if (code !== undefined && !has('code', code)) toggleBreakpoint('code', code);
    setText('');
  };
  return html`
    <form class="row-tight" onSubmit=${submit}>
      <input class="input" style=${{ width: '220px' }} list="instruction-names" placeholder="指令编号，或“获得物品”等指令名" value=${text} onChange=${(ev) => setText(ev.target.value)} />
      <datalist id="instruction-names">${codes.map(({ code: id, name }) => html`<option key=${id} value=${name} />`)}</datalist>
      <button class="btn" type="submit" disabled=${scriptId === null && code === undefined}>添加</button>
    </form>
  `;
}

function Breakpoints() {
  const { breakpoints } = useStudio();
  const { has, toggle } = useBreakpoints();
  return html`
    <${Section} title="到这里就停下">
      <${BreakpointForm} />
      <div class="row">${EVENT_POINTS.map(([kind, label]) => html`<${Check} key=${kind} checked=${has(kind, ANY_ID[kind])} onChange=${() => toggle(kind, ANY_ID[kind])}>${label}</${Check}>`)}</div>
      <p class="dim">在脚本卡片里点指令左边的圆点，或在物件、场景、敌队的卡片下方，也能添加断点</p>
    </${Section}>
    <${Section} title="现有断点" count=${breakpoints.length}>
      ${breakpoints.map((point) => html`
        <div key=${`${point.kind}${point.id}`} class="row-tight"><span class="breakpoint is-on"></span><span class="grow">${describeBreakpoint(point)}</span>
          <${Button} onClick=${() => toggle(point.kind, point.id)}>去掉</${Button}></div>`)}
      ${breakpoints.length === 0 && html`<p class="dim">还没有断点</p>`}
    </${Section}>
  `;
}

// ---- 整体 ----

function CurrentInstruction() {
  const stopped = useGame((_state, live) => {
    const at = live.debug.stoppedAt;
    if (at?.kind !== 'instruction') return at ? { reason: at.reason } : null;
    const { scriptId, script } = at.info;
    return { reason: at.reason, scriptId, script: { ...script } };
  });
  const active = useGame((_state, live) => (live.script.active ? { scriptId: live.script.active.scriptId, queued: live.script.queued.length } : null));
  if (stopped?.scriptId) {
    return html`<div class="note">${stopped.reason}，停在 <${Ref} kind="script" id=${stopped.scriptId}>#${stopped.scriptId}</${Ref}> 之前：<${InstructionText} script=${stopped.script} /></div>`;
  }
  if (!active) return html`<div class="note">现在没有剧情在执行</div>`;
  return html`<div class="note">正在执行 <${Ref} kind="script" id=${active.scriptId}>#${active.scriptId}</${Ref}>${active.queued > 0 && `，还有 ${active.queued} 段在排队`}</div>`;
}

const PAGES = { log: ['执行记录', Log], messages: ['搜台词', Messages], breakpoints: ['断点', Breakpoints] };

export function StoryWorkspace() {
  const { storyPage, breakpoints } = useStudio();
  const [, Page] = PAGES[storyPage] ?? PAGES.log;
  return html`
    <div class="stack" style=${{ height: '100%' }}>
      <${CurrentInstruction} />
      <div class="row-tight">${Object.entries(PAGES).map(([id, [label]]) => html`
        <${Button} key=${id} isOn=${storyPage === id} onClick=${() => setStudio({ storyPage: id })}>${label}${id === 'breakpoints' && breakpoints.length > 0 && ` ${breakpoints.length}`}</${Button}>`)}</div>
      <${Page} />
    </div>
  `;
}
