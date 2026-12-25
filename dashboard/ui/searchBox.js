// 搜索框：输入文字，用上下键或鼠标在结果里选一项。结果怎样来、选中后做什么由外部决定
import { formatScene, getSceneName } from '../places.js';
import { KIND_LABELS, searchObjects } from '../../js/data/search.js';
import { React, html } from './react.js';
import { blurInput } from './widgets.js';

const { useDeferredValue, useEffect, useMemo, useRef, useState } = React;

// 按名字、编号、台词找到的对象；open(kind, id) 为选中后怎样打开
export const searchEntries = (query, open) => searchObjects(query, { getSceneName }).flatMap(({ results }) => results.map(({ kind, id, name, isMessage, sceneId }) => (
  isMessage
    ? { tag: '台词', title: name, detail: sceneId > 0 ? formatScene(sceneId) : '', run: () => open('script', id) }
    : { tag: KIND_LABELS[kind], title: name || `${KIND_LABELS[kind]} #${id}`, detail: `#${id}`, run: () => open(kind, id) }
)));

// search(text) 返回结果列表 [{ tag, title, detail, run }]，文字为空时应返回空列表
export function SearchBox({ search, placeholder }) {
  const [text, setText] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const listRef = useRef(null);
  const query = useDeferredValue(text);
  const entries = useMemo(() => search(query), [search, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => { listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);
  useEffect(() => {
    const onKeyDown = (ev) => {
      if (!(ev.metaKey || ev.ctrlKey) || ev.key.toLowerCase() !== 'k') return;
      ev.preventDefault();
      ev.stopPropagation();
      inputRef.current.focus();
      inputRef.current.select();
    };
    const onPointerDown = (ev) => { if (!boxRef.current?.contains(ev.target)) setIsOpen(false); };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const close = () => {
    setIsOpen(false);
    blurInput();
  };
  const choose = (entry) => {
    close();
    entry.run();
  };
  const onKeyDown = (ev) => {
    if (ev.nativeEvent.isComposing) return; // 正在用输入法选字
    const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (step && entries.length > 0) {
      ev.preventDefault();
      setActive((active + step + entries.length) % entries.length);
    } else if (ev.key === 'Enter') {
      // 输入很快时，列表可能还没跟上，按最新的文字重新找
      const latest = query === text ? entries[active] : search(text)[0];
      if (latest) choose(latest);
    } else if (ev.key === 'Escape') close();
  };

  return html`
    <div class="search" ref=${boxRef}>
      <input ref=${inputRef} class="input" type="search" placeholder=${placeholder} title="按 Ctrl+K 或 ⌘K 开始搜索" value=${text}
        role="combobox" aria-expanded=${isOpen} aria-controls="search-results"
        onFocus=${() => setIsOpen(true)} onChange=${(ev) => { setText(ev.target.value); setIsOpen(true); }} onKeyDown=${onKeyDown} />
      ${isOpen && query.trim() && html`
        <div class="search-results" id="search-results" role="listbox" ref=${listRef}>
          ${entries.map(({ tag, title, detail, ...entry }, i) => html`
            <button key=${i} type="button" role="option" aria-selected=${i === active} class=${`search-result ${i === active ? 'is-on' : ''}`}
              onPointerMove=${() => setActive(i)} onClick=${() => choose(entry)}>
              <span class="tag">${tag}</span><span class="search-title">${title}</span><span class="dim nowrap">${detail}</span>
            </button>`)}
          ${entries.length === 0 && html`<p class="empty">没有找到“${query.trim()}”</p>`}
        </div>`}
    </div>
  `;
}
