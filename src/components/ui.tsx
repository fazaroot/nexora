import { Component, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { saveClientError } from '../lib/errorLog';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`glass min-w-0 overflow-hidden p-4 sm:p-5 ${className}`}>{children}</section>;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: unknown) { return { error: String(error) }; }
  componentDidCatch(error: unknown) { saveClientError(error instanceof Error ? error.message : String(error), error instanceof Error ? error.stack : undefined, 'react-render'); }
  render() {
    if (!this.state.error) return this.props.children;
    return <div className="glass p-5"><h2 className="text-lg font-extrabold">NEXORA mengalami error tampilan</h2><p className="muted mt-2 break-words text-sm [overflow-wrap:anywhere]">{this.state.error}</p><button className="btn btn-primary mt-4" onClick={() => window.location.reload()}>Muat ulang aplikasi</button></div>;
  }
}

export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
        {subtitle && <p className="muted mt-1 text-sm leading-6">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="glass-soft p-5 text-center">
      <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-[rgba(255,121,0,.14)] text-[var(--accent-3)]"><Info size={20} /></div>
      <p className="font-bold">{title}</p>
      <p className="muted mx-auto mt-1 max-w-md text-sm">{body}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusPill({ tone, children }: { tone: 'success' | 'warning' | 'error' | 'info' | 'muted'; children: ReactNode }) {
  const color = tone === 'success' ? 'var(--success)' : tone === 'warning' ? 'var(--warning)' : tone === 'error' ? 'var(--error)' : tone === 'info' ? 'var(--info)' : 'var(--muted)';
  return <span className="chip" style={{ color, borderColor: color }}><span className="h-2 w-2 rounded-full" style={{ background: color }} />{children}</span>;
}

export function Loading({ label = 'Memuat' }: { label?: string }) {
  return <div className="muted flex items-center gap-2 text-sm"><Loader2 className="animate-spin" size={16} />{label}…</div>;
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="flex min-w-0 gap-2 overflow-hidden rounded-2xl border border-[rgba(255,92,112,.35)] bg-[rgba(255,92,112,.10)] p-3 text-sm text-[#FFD7DC]"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><span className="min-w-0 flex-1 break-words leading-6 [overflow-wrap:anywhere]">{message}</span></div>;
}

export function SuccessBox({ message }: { message: string }) {
  return <div className="flex min-w-0 gap-2 overflow-hidden rounded-2xl border border-[rgba(54,211,153,.35)] bg-[rgba(54,211,153,.10)] p-3 text-sm text-[#D8FFE8]"><CheckCircle2 size={18} className="mt-0.5 shrink-0" /><span className="min-w-0 flex-1 break-words leading-6 [overflow-wrap:anywhere]">{message}</span></div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="muted mb-2 block text-xs font-bold uppercase tracking-wide">{label}</span>{children}</label>;
}
