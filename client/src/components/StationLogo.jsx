/** EV charging station mark: pedestal with screen, cable and plug. */
export default function StationLogo({ size = 32, bg = '#d7192a', fg = '#fff', title }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect width="48" height="48" rx="12" fill={bg} />
      <rect x="11" y="9" width="17" height="30" rx="3" fill={fg} />
      <rect x="14" y="13" width="11" height="8" rx="1.5" fill={bg} />
      <path d="M20.5 14.2 17.6 18h2.3l-1 2.8 3-3.9h-2.3z" fill={fg} />
      <rect x="9" y="38" width="21" height="3" rx="1.5" fill={fg} />
      <path d="M28 16h3.5a3 3 0 0 1 3 3v12a3 3 0 0 0 3 3" fill="none" stroke={fg} strokeWidth="2.4" strokeLinecap="round" />
      <rect x="35" y="31.5" width="5" height="6" rx="1.5" fill={fg} />
      <path d="M36.3 37.5v2.2M38.7 37.5v2.2" stroke={fg} strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="19.5" cy="28" r="3" fill="none" stroke={bg} strokeWidth="1.6" />
    </svg>
  );
}

export const logoDataUri = (bg = '#d7192a') => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="${bg}"/><rect x="11" y="9" width="17" height="30" rx="3" fill="#fff"/><rect x="14" y="13" width="11" height="8" rx="1.5" fill="${bg}"/><rect x="9" y="38" width="21" height="3" rx="1.5" fill="#fff"/><path d="M28 16h3.5a3 3 0 0 1 3 3v12a3 3 0 0 0 3 3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><rect x="35" y="31.5" width="5" height="6" rx="1.5" fill="#fff"/></svg>`);
