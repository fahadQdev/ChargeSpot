import { Lock, ChevronRight } from 'lucide-react';

/**
 * Shows every action the current user could take here. Allowed actions are buttons;
 * the others stay visible but locked, with the rule that blocks them.
 * items: [{ key, icon: Component, title, detail, allowed, reason, onClick, tone }]
 */
export default function ActionList({ title = 'What you can do here', items }) {
  return (
    <section className="actions" aria-label={title}>
      <h2 className="actions-title">{title}</h2>
      <ul>
        {items.map(({ key, icon: Icon, title: t, detail, allowed, reason, onClick, tone }) => (
          <li key={key}>
            {allowed ? (
              <button type="button" className={`action ${tone || ''}`} onClick={onClick}>
                <span className="action-icon"><Icon size={20} aria-hidden="true" /></span>
                <span className="action-text"><strong>{t}</strong>{detail && <small>{detail}</small>}</span>
                <ChevronRight size={18} className="action-go" aria-hidden="true" />
              </button>
            ) : (
              <div className="action locked" aria-disabled="true">
                <span className="action-icon"><Lock size={18} aria-hidden="true" /></span>
                <span className="action-text"><strong>{t}</strong><small>{reason}</small></span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
