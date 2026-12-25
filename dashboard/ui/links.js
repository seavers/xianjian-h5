// 指向对象的链接。同一张卡片在开发页里打开检查器，在资料库里跳转网址，做法由外层通过 LinkContext 提供
import { getXrefVersion, onXrefReset } from '../../js/data/xref.js';
import { React, html } from './react.js';

// open(kind, id)      打开对象
// useData(read, deps) 取数据，开发页里会随游戏变化刷新
// Value               包住一个数值，k 为它的键；开发页里点了可以修改或盯住，资料库里只显示
// Edit                修改 keys 这几项的入口；资料库里没有
// useBreakpoints      断点的读取与开关；资料库里没有断点，返回 null
const PlainValue = ({ k: _key, children }) => children;
export const DEFAULT_LINKS = {
  open: (_kind, _id) => {}, useData: (read, _deps) => read(), formatScene: (id) => `场景 #${id}`, Value: PlainValue, Edit: () => null, useBreakpoints: () => null
};
export const LinkContext = React.createContext(DEFAULT_LINKS);

export const useLinks = () => React.useContext(LinkContext);

// 取反向引用等由静态数据算出的内容：只在对象变化或数据表被修改后重算
export function useStatic(read, deps) {
  return React.useMemo(read, [...deps, React.useSyncExternalStore(onXrefReset, getXrefVersion)]);
}

export function Value({ k, children }) {
  const { Value: View } = useLinks();
  return html`<${View} k=${k}>${children}</${View}>`;
}

export function Edit({ keys }) {
  const { Edit: View } = useLinks();
  return html`<${View} keys=${keys} />`;
}

export function Ref({ kind, id, title, children }) {
  const { open } = useLinks();
  return html`
    <button type="button" class="ref" title=${title}
      onClick=${(ev) => { ev.stopPropagation(); ev.currentTarget.blur(); open(kind, id); }}>${children}</button>
  `;
}
