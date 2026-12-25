// 剧情：正在执行的脚本，以及执行过的每一条指令
import { getObjectName, getRoleName } from '../../../js/data/objects.js';
import { React, html } from '../../ui/react.js';
import { Ref } from '../../ui/links.js';
import { Button, Check, Tag } from '../../ui/widgets.js';
import { formatScene } from '../../places.js';
import { isSelected, openObject, useStudio } from '../store.js';
import { runCommand, useGame, useJournal } from '../useGame.js';

const { useEffect, useRef, useState } = React;

const SOURCES = { scene: '场景', trig: '触发', auto: '自动', item: '物品' };
const MAX_LINES = 500; // 再多也看不过来，靠筛选缩小范围

function Actor({ actor, source }) {
  if (!actor) return html`<span class="dim">${SOURCES[source] ?? source}</span>`;
  const label = {
    npc: () => `物件 #${actor.id}`, scene: () => formatScene(actor.id), role: () => getRoleName(actor.id),
    item: () => getObjectName(actor.id), enemy: () => getObjectName(actor.id)
  }[actor.kind]();
  return html`<${Ref} kind=${actor.kind} id=${actor.id} title=${`${SOURCES[source] ?? source}脚本`}>${label}</${Ref}>`;
}

const formatParams = (params) => (params.some((value) => value !== 0) ? params.join('，') : '');

// 各种记录显示的内容；返回 null 的不在这里显示
function describeEntry(entry) {
  switch (entry.kind) {
    case 'instruction': return `${entry.desc}${formatParams(entry.params) && `：${formatParams(entry.params)}`}`;
    case 'scene': return `进入${formatScene(entry.sceneId)}`;
    case 'battleStart': return `战斗开始，敌队 #${entry.teamId}`;
    case 'battleEnd': return '战斗结束';
    default: return null;
  }
}

function LogLine({ entry, text }) {
  if (entry.kind !== 'instruction') return html`<div class="log-line gold"><span class="log-id"></span><span>${text}</span></div>`;
  return html`
    <div class=${`log-line ${isSelected('script', entry.scriptId) ? 'is-on' : ''}`}>
      <button type="button" class="ref log-id" onClick=${(ev) => { ev.currentTarget.blur(); openObject('script', entry.scriptId); }}>#${entry.scriptId}</button>
      <span class="log-who"><${Actor} actor=${entry.actor} source=${entry.source} /></span>
      <span class="grow">${text}${entry.count > 1 && html` <${Tag}>${entry.count} 次</${Tag}>`}</span>
    </div>
  `;
}

function CurrentInstruction() {
  const stopped = useGame((_state, live) => {
    const at = live.debug.stoppedAt;
    if (at?.kind !== 'instruction') return at ? { reason: at.reason } : null;
    const { scriptId, desc, script } = at.info;
    return { reason: at.reason, scriptId, text: desc, params: [script.param1, script.param2, script.param3] };
  });
  const active = useGame((_state, live) => (live.script.active ? { scriptId: live.script.active.scriptId, queued: live.script.queued.length } : null));
  if (stopped?.scriptId) {
    return html`<div class="note">停在 <${Ref} kind="script" id=${stopped.scriptId}>#${stopped.scriptId}</${Ref}> 之前：${stopped.text} ${formatParams(stopped.params)}</div>`;
  }
  if (!active) return html`<div class="note">现在没有剧情在执行</div>`;
  return html`<div class="note">正在执行 <${Ref} kind="script" id=${active.scriptId}>#${active.scriptId}</${Ref}>${active.queued > 0 && `，还有 ${active.queued} 段在排队`}</div>`;
}

export function StoryWorkspace() {
  useStudio();
  const [query, setQuery] = useState('');
  const [isFollowing, setIsFollowing] = useState(true);
  const logRef = useRef(null);
  const { version, journal } = useJournal();

  const lines = journal.getEntries().map((entry) => ({ entry, text: describeEntry(entry) }))
    .filter(({ entry, text }) => text !== null && (query === '' || text.includes(query) || String(entry.scriptId) === query.replace('#', '')))
    .slice(-MAX_LINES);

  useEffect(() => { if (isFollowing && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [version, isFollowing, query]);

  return html`
    <div class="stack" style=${{ height: '100%' }}>
      <${CurrentInstruction} />
      <div class="row">
        <input class="input grow" placeholder="筛选：文字或脚本编号" value=${query} onChange=${(ev) => setQuery(ev.target.value)} />
        <${Check} checked=${isFollowing} onChange=${setIsFollowing}>跟随最新</${Check}>
        <${Button} onClick=${() => runCommand('clearJournal')}>清空</${Button}>
      </div>
      <div class="log" ref=${logRef}>
        ${lines.map(({ entry, text }) => html`<${LogLine} key=${entry.seq} entry=${entry} text=${text} />`)}
        ${lines.length === 0 && html`<p class="empty">${query ? '没有符合的记录' : '还没有记录。触发一段剧情，或在“现场”里勾选要记录自动脚本的物件'}</p>`}
      </div>
    </div>
  `;
}
