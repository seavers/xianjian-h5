// 很长的列表：只画出看得见的几行。每行高度必须固定
import { React, html } from './react.js';

const { useEffect, useLayoutEffect, useRef, useState } = React;
const SPARE_ROWS = 6; // 上下各多画几行，滚动时不会看到空白

// renderRow(index) 画一行；focusIndex 变化时滚到那一行（为 -1 时不滚动）
export function VirtualList({ count, rowHeight, focusIndex = -1, className = '', renderRow }) {
  const ref = useRef(null);
  const [{ top, height }, setView] = useState({ top: 0, height: 600 });
  const measure = () => setView({ top: ref.current.scrollTop, height: ref.current.clientHeight });

  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (focusIndex < 0) return;
    const { scrollTop, clientHeight } = ref.current;
    const rowTop = focusIndex * rowHeight;
    if (rowTop < scrollTop || rowTop + rowHeight > scrollTop + clientHeight) ref.current.scrollTop = Math.max(0, rowTop - clientHeight / 3);
    measure();
  }, [focusIndex, count]);

  const first = Math.max(0, Math.floor(top / rowHeight) - SPARE_ROWS);
  const last = Math.min(count, Math.ceil((top + height) / rowHeight) + SPARE_ROWS);
  return html`
    <div ref=${ref} class=${`virtual-list ${className}`} onScroll=${measure}>
      <div style=${{ height: `${count * rowHeight}px`, position: 'relative' }}>
        <div style=${{ position: 'absolute', left: 0, right: 0, top: `${first * rowHeight}px` }}>
          ${Array.from({ length: Math.max(0, last - first) }, (_, i) => renderRow(first + i))}
        </div>
      </div>
    </div>
  `;
}
