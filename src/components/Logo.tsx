export function Logo({ size = 44, mono = false }: { size?: number; mono?: boolean }) {
  const main = mono ? 'currentColor' : '#FF7900';
  const soft = mono ? 'currentColor' : '#FFB347';
  const blue = mono ? 'currentColor' : '#55A8FF';
  const light = mono ? 'currentColor' : '#F5F7FA';
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="NEXORA" style={{ flex: '0 0 auto' }}>
      {!mono && <rect width="512" height="512" rx="112" fill="#080B12" />}
      <circle cx="256" cy="256" r="158" fill="none" stroke={main} strokeWidth="22" />
      <path d="M116 322c70 54 210 54 280 0" fill="none" stroke={soft} strokeWidth="18" strokeLinecap="round" />
      <path d="M132 196c58-66 190-66 248 0" fill="none" stroke={blue} strokeWidth="14" strokeLinecap="round" opacity="0.9" />
      <path d="M256 256L386 190M256 256L126 322" stroke={main} strokeWidth="14" strokeLinecap="round" />
      <circle cx="256" cy="256" r="52" fill={main} />
      <circle cx="256" cy="256" r="24" fill={mono ? 'var(--bg)' : '#FFF3E6'} />
      <circle cx="386" cy="190" r="24" fill={soft} />
      <circle cx="126" cy="322" r="20" fill={light} />
    </svg>
  );
}
