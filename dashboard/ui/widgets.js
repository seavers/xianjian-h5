// 功能区共用的小组件，样式见 styles/ui.css
import { React, drawAndRestore, drawPixelatedToCanvas, html } from './react.js';

const { useEffect, useRef, useState } = React;

// 让输入框交出焦点，之后的按键才会回到游戏
export const blurInput = () => /** @type {HTMLElement | null} */ (document.activeElement)?.blur();

const classes = (...names) => names.filter(Boolean).join(' ');

// 一段内容：标题、数量、右侧操作
export function Section({ title, count, actions, children }) {
  return html`
    <section class="section">
      <h3>${title}${count !== undefined && html`<span class="count">${count}</span>`}${actions && html`<span class="actions">${actions}</span>`}</h3>
      ${children}
    </section>
  `;
}

// 一组“名称：值”。items 为 [名称, 值, { wide }?]，值为 null、undefined 或 false 的不显示
export function Facts({ items }) {
  const shown = items.filter((item) => item && item[1] !== null && item[1] !== undefined && item[1] !== false);
  return html`
    <dl class="facts">
      ${shown.map(([label, value, options]) => html`
        <div key=${label} class=${classes('fact', options?.wide && 'is-wide')}><dt>${label}</dt><dd>${value}</dd></div>
      `)}
    </dl>
  `;
}

export const Tag = ({ tone, title, children }) => html`<span class=${classes('tag', tone && `is-${tone}`)} title=${title}>${children}</span>`;

export function Bar({ value, max, tone }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const isLow = !tone && ratio < 0.2;
  return html`<div class=${classes('bar', tone && `is-${tone}`, isLow && 'is-low')}><i style=${{ width: `${ratio * 100}%` }}></i></div>`;
}

// 把一张原版图画进固定大小的方框，按整数倍放大。imageKey 变化时重画
export function Sprite({ image, imageKey, width = 40, height = width, title }) {
  const ref = useRef(null);
  useEffect(() => drawAndRestore(ref.current, () => drawPixelatedToCanvas(image(), ref.current)), [imageKey, width, height]);
  return html`<canvas ref=${ref} class="sprite" width=${width} height=${height} title=${title}></canvas>`;
}

export const Check = ({ checked, onChange, title, children }) => html`
  <label class="check" title=${title}>
    <input type="checkbox" checked=${checked} onChange=${(ev) => { onChange(ev.target.checked); ev.target.blur(); }} />${children}
  </label>
`;

// 用完就让出焦点的按钮，否则随后按空格操作游戏时会再次触发它
export const Button = ({ tone, isOn, onClick, children, ...rest }) => html`
  <button type="button" ...${rest} class=${classes('btn', tone && `is-${tone}`, isOn && 'is-on')}
    onClick=${(ev) => { ev.currentTarget.blur(); onClick?.(ev); }}>${children}</button>
`;

// 点按钮展开、点外面或按 Esc 收起的面板
export function Popover({ label, title, isOn, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (ev) => { if (!ref.current?.contains(ev.target)) setIsOpen(false); };
    const onKeyDown = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      setIsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen]);
  return html`
    <div class="popover-anchor" ref=${ref}>
      <${Button} title=${title} isOn=${isOpen || isOn} onClick=${() => setIsOpen(!isOpen)}>${label}</${Button}>
      ${isOpen && html`<div class="popover">${typeof children === 'function' ? children(() => setIsOpen(false)) : children}</div>`}
    </div>
  `;
}

// 输入一个数字后执行；空着或不是整数时不能提交
export function NumberForm({ label, placeholder, submit, onSubmit, min = 0, max, initial = '' }) {
  const [text, setText] = useState(String(initial));
  const value = text === '' ? NaN : Number(text);
  return html`
    <form class="row-tight" onSubmit=${(ev) => { ev.preventDefault(); blurInput(); if (Number.isInteger(value)) onSubmit(value); }}>
      ${label && html`<span class="dim nowrap">${label}</span>`}
      <input class="input" type="number" min=${min} max=${max} placeholder=${placeholder} value=${text} onChange=${(ev) => setText(ev.target.value)} />
      <button class="btn" type="submit" disabled=${!Number.isInteger(value)}>${submit}</button>
    </form>
  `;
}

// 里面的内容出错时只坏这一块，并说明原因；换了 resetKey 或点重试后再试一次
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previous) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return html`<div class="note row"><span class="grow">这里显示时出错了：${error.message}</span><${Button} onClick=${() => this.setState({ error: null })}>重试</${Button}></div>`;
  }
}
