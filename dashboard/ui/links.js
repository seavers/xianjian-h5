// 指向对象的链接。同一张卡片在开发页里打开检查器，在资料库里跳转网址，做法由外层通过 LinkContext 提供
import { getXrefVersion, onXrefReset } from '../../js/data/xref.js';
import { React, html } from './react.js';

// open(kind, id) 打开对象；useData(read, deps) 取数据，开发页里会随游戏变化刷新
export const LinkContext = React.createContext({ open: (_kind, _id) => {}, useData: (read, _deps) => read(), formatScene: (id) => `场景 #${id}` });

export const useLinks = () => React.useContext(LinkContext);

// 取反向引用等由静态数据算出的内容：只在对象变化或数据表被修改后重算
export function useStatic(read, deps) {
  return React.useMemo(read, [...deps, React.useSyncExternalStore(onXrefReset, getXrefVersion)]);
}

export function Ref({ kind, id, title, children }) {
  const { open } = useLinks();
  return html`
    <button type="button" class="ref" title=${title}
      onClick=${(ev) => { ev.stopPropagation(); ev.currentTarget.blur(); open(kind, id); }}>${children}</button>
  `;
}
