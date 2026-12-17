"use client";
import { useState } from "react";
import { Search, RefreshCw } from "lucide-react";
import { api, date, int, money, qs, useApi } from "@/lib/client";
import { useDebounced } from "./hooks";
import { ActionModal, Badge, Card, Empty, ErrorState, Pager, SkeletonRows, useToast } from "./ui";

type Row = { id: string; name: string; owner: string | null; status: string; detail: string; member_count: number | null; amount_cents: number | null; created_at: string; ends_at: string | null };
type Kind = "clubs" | "communities" | "promotions";
const statuses = { clubs: ['pending', 'under_review', 'needs_info', 'verified', 'rejected', 'suspended'], communities: ['active', 'suspended'], promotions: ['pending_payment', 'active', 'expired', 'cancelled'] };
export function Collections({ kind }: { kind: Kind }) {
  const [q, setQ] = useState(''), [status, setStatus] = useState('all'), [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Row | null>(null);
  const debounced = useDebounced(q.trim()), toast = useToast();
  const { data, error, mutate, isValidating } = useApi<{ items: Row[]; total: number; pageSize: number }>(`/api/collections${qs({ kind, q: debounced, status, page })}`);
  const action = kind === 'promotions' ? 'cancel' : selected?.status === 'suspended' ? 'reinstate' : 'suspend';
  const actionLabel = action === 'cancel' ? 'Stop promotion' : action === 'reinstate' ? 'Reinstate' : 'Suspend';
  return <Card pad={false}>
    <div className="collection-toolbar">
      <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={80} aria-label={`Search ${kind}`} placeholder="Search by name or owner" onChange={e => { setQ(e.target.value); setPage(1); }} /></label>
      <select className="select" aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">All statuses</option>{statuses[kind].map(s => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}</select>
      <button className="btn ghost" type="button" onClick={() => mutate()} aria-label="Refresh list"><RefreshCw size={16} className={isValidating ? 'icon-loading' : ''} /></button>
    </div>
    {kind === 'clubs' && <p className="muted" style={{ marginBottom: 20 }}>Manage visibility and review the verification queue. Identity-document review remains in the existing club verification workflow; reinstatement requires an approved verification.</p>}
    {kind === 'promotions' && <p className="muted" style={{ marginBottom: 20 }}>Promotion records from the application database. Stopping delivery does not issue a refund; manage refunds separately in Payments.</p>}
    {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title={`No ${kind} match`} text="Try a different search or status. New records will appear here when they are created." /> : <>
      <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Owner</th><th>Status</th><th>{kind === 'promotions' ? 'Recorded amount' : 'Members'}</th><th>{kind === 'promotions' ? 'Ends' : 'Created'}</th><th>Action</th></tr></thead><tbody>
        {data.items.map(row => <tr key={row.id}><td><div className="collection-name">{row.name}</div><div className="collection-meta">{row.detail}</div></td><td>{row.owner ?? 'Deleted account'}</td><td><Badge tone={['active', 'verified'].includes(row.status) ? 'good' : row.status === 'suspended' ? 'critical' : 'neutral'}>{row.status.replaceAll('_', ' ')}</Badge></td><td>{kind === 'promotions' ? money(row.amount_cents) : int(row.member_count)}</td><td>{date(kind === 'promotions' ? row.ends_at : row.created_at)}</td><td>{kind !== 'promotions' || row.status === 'active' ? <button className="btn ghost" type="button" onClick={() => setSelected(row)}>{kind === 'promotions' ? 'Stop' : row.status === 'suspended' ? 'Reinstate' : 'Suspend'}</button> : '—'}</td></tr>)}
      </tbody></table></div><Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
    </>}
    <ActionModal open={!!selected} onClose={() => setSelected(null)} title={`${actionLabel}: ${selected?.name ?? ''}`} confirmLabel={actionLabel} tone={action === 'reinstate' ? 'primary' : 'danger'} description={kind === 'promotions' ? 'Stops delivery immediately. Payment and refund records are preserved.' : 'The owner will be notified and this action is saved in both audit logs.'} onSubmit={async ({ reason }) => {
      await api('/api/collections', { method: 'PATCH', body: { kind, id: selected!.id, action, expectedStatus: selected!.status, reason } });
      toast('good', 'Change saved'); await mutate();
    }} />
  </Card>;
}
