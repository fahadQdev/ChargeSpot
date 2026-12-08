import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * A filter shown as a category button ("Price: Any ▾"). Clicking it opens a list of choices.
 * With `custom`, the list ends with a box where the user types his own value (a number).
 * options: [{ value, label, note }]
 * custom: { label, unit, min, max, step, format(v) }
 */
export default function FilterMenu({ title, value, options, onChange, custom }) {
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const picked = options.find((o) => String(o.value) === String(value));
  const shown = picked ? picked.label : custom && value !== '' ? custom.format(value) : options[0].label;
  const active = value !== '' && value !== options[0].value;

  const choose = (v) => { onChange(v); setOpen(false); setErr(''); };
  const applyOwn = (e) => {
    e.preventDefault();
    const n = Number(own);
    if (own === '' || Number.isNaN(n) || n < custom.min || n > custom.max) {
      setErr(`Enter a number from ${custom.min} to ${custom.max}`);
      return;
    }
    choose(String(n));
  };

  return (
    <div className={`fmenu ${open ? 'open' : ''}`} ref={ref}>
      <button type="button" className={`fmenu-btn ${active ? 'set' : ''}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fmenu-title">{title}</span>
        <span className="fmenu-value">{shown}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="fmenu-list" role="menu" aria-label={title}>
          {options.map((o) => (
            <button key={String(o.value)} type="button" role="menuitemradio" aria-checked={String(o.value) === String(value)}
              className="fmenu-item" onClick={() => choose(o.value)}>
              <span className="fmenu-check">{String(o.value) === String(value) && <Check size={15} aria-hidden="true" />}</span>
              <span>{o.label}</span>
              {o.note && <small>{o.note}</small>}
            </button>
          ))}
          {custom && (
            <form className="fmenu-own" onSubmit={applyOwn} noValidate>
              <label htmlFor={`own-${title}`}>{custom.label}</label>
              <div className="row gap">
                <input id={`own-${title}`} type="number" inputMode="decimal" min={custom.min} max={custom.max} step={custom.step}
                  value={own} onChange={(e) => { setOwn(e.target.value); setErr(''); }} placeholder={custom.placeholder} />
                <span className="muted small nowrap">{custom.unit}</span>
                <button type="submit" className="btn small primary">Apply</button>
              </div>
              {err && <small className="fmenu-err">{err}</small>}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
