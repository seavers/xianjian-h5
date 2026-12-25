// 编辑一个数值的表单，按 js/data/tables.js 里 checkValue 列出的几种编辑方式给出不同的输入框
import { getObjectName, listObjects } from '../../js/data/objects.js';
import { React, html } from '../ui/react.js';
import { blurInput } from '../ui/widgets.js';

const { useMemo, useState } = React;

const NOTHING = 0;

// 某类对象的候选，可以按编号或名字输入
function useObjects(kind) {
  const options = useMemo(() => listObjects(kind).map((id) => ({ id, name: getObjectName(id) })), [kind]);
  const parse = (text) => {
    const query = text.trim();
    if (query === '' || query === '0' || query === '无') return NOTHING;
    return options.find(({ id, name }) => query === `${id} ${name}` || query === String(id) || query === name)?.id ?? null;
  };
  return { options, parse };
}

const ObjectOptions = ({ id, options }) => html`<datalist id=${id}>${options.map(({ id: objectId, name }) => html`<option key=${objectId} value=${`${objectId} ${name}`} />`)}</datalist>`;

function ObjectEditor({ editor, value, submit }) {
  const { options, parse } = useObjects(editor.kind);
  const [text, setText] = useState(value > 0 ? `${value} ${getObjectName(value)}` : '无');
  const parsed = parse(text);
  return html`
    <form class="row-tight" onSubmit=${(ev) => submit(ev, parsed)}>
      <input class="input grow" list="value-objects" value=${text} onFocus=${(ev) => ev.target.select()} onChange=${(ev) => setText(ev.target.value)} />
      <${ObjectOptions} id="value-objects" options=${options} />
      <button class="btn is-primary" type="submit" disabled=${parsed === null}>改</button>
    </form>
  `;
}

function ListEditor({ editor, value, submit }) {
  const { options, parse } = useObjects(editor.kind);
  const [ids, setIds] = useState(value === '' ? [] : String(value).split(',').map(Number));
  const [text, setText] = useState('');
  const parsed = text.trim() === '' ? null : parse(text);
  const canAdd = parsed !== null && (parsed !== NOTHING || editor.canBeEmpty) && ids.length < editor.max;
  const add = (ev) => {
    ev.preventDefault();
    if (!canAdd) return;
    setIds([...ids, parsed]);
    setText('');
  };
  return html`
    <div class="stack">
      <div class="row">${ids.map((id, i) => html`
        <span key=${i} class="tag">${id > 0 ? getObjectName(id) : '空位'} <button type="button" class="value" title="去掉" onClick=${() => setIds(ids.filter((_, j) => j !== i))}>×</button></span>`)}
        ${ids.length === 0 && html`<span class="dim">空</span>`}</div>
      <form class="row-tight" onSubmit=${add}>
        <input class="input grow" list="value-objects" placeholder=${editor.canBeEmpty ? '编号或名字，0 为空位' : '编号或名字'} value=${text} onChange=${(ev) => setText(ev.target.value)} />
        <${ObjectOptions} id="value-objects" options=${options} />
        <button class="btn" type="submit" disabled=${!canAdd}>加上</button>
      </form>
      <form onSubmit=${(ev) => submit(ev, ids.join(','))}><button class="btn is-primary" type="submit">改成这样</button> <span class="dim">最多 ${editor.max} 项</span></form>
    </div>
  `;
}

function NumberEditor({ editor, value, submit }) {
  const [text, setText] = useState(String(value));
  const { min = 0, max = undefined } = editor;
  const parsed = Number(text);
  const isValid = text !== '' && Number.isInteger(parsed) && parsed >= min && (max === undefined || parsed <= max);
  return html`
    <form class="row-tight" onSubmit=${(ev) => submit(ev, isValid ? parsed : null)}>
      <input class="input grow" type="number" min=${min} max=${max} value=${text} onFocus=${(ev) => ev.target.select()} onChange=${(ev) => setText(ev.target.value)} />
      <button class="btn is-primary" type="submit" disabled=${!isValid} title=${max === undefined ? '指令编号，0 为没有' : `${min}～${max}`}>改</button>
    </form>
  `;
}

const SelectEditor = ({ editor, value, onSubmit }) => html`
  <select class="input" value=${value} onChange=${(ev) => { blurInput(); onSubmit(Number(ev.target.value)); }}>
    ${!editor.options.some(([option]) => option === value) && html`<option value=${value}>${value}</option>`}
    ${editor.options.map(([option, label]) => html`<option key=${option} value=${option}>${label}</option>`)}
  </select>
`;

const EDITORS = { number: NumberEditor, script: NumberEditor, select: SelectEditor, object: ObjectEditor, list: ListEditor };

export function ValueEditor({ editor, value, onSubmit }) {
  const submit = (ev, next) => {
    ev.preventDefault();
    blurInput();
    if (next !== null) onSubmit(next);
  };
  return html`<${EDITORS[editor.type]} editor=${editor} value=${value} submit=${submit} onSubmit=${onSubmit} />`;
}
