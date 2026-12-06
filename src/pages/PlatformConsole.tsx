// Operator console for the SaaS owner: revenue at a glance, and confirming
// manual payments (LO / bank transfer). Access is enforced by the database
// (platform_admins); this page only hides itself from everyone else.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { repo, type PlatformInvoice } from '../data';
import { formatRM, INVOICE_LABEL, invoiceDisplay } from '../domain/billing';
import { formatDateShort, todayISO } from '../domain/format';
import { Badge, Button, Card, Empty, Field, Input, LinkButton, Modal, PageHeader, Segmented, Spinner, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

type Filter = 'open' | 'all';
const day = (iso?: string) => (iso ? formatDateShort(iso.slice(0, 10)) : '—');

export function PlatformConsole() {
  const toast = useToast();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [rows, setRows] = useState<PlatformInvoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [marking, setMarking] = useState<PlatformInvoice | null>(null);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const ok = await repo.isPlatformAdmin();
      setAllowed(ok);
      if (ok) setRows(await repo.platformInvoices());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const stats = useMemo(() => {
    const list = rows ?? [];
    const year = new Date().getFullYear();
    const paidThisYear = list.filter((i) => i.status === 'paid' && i.paidAt && new Date(i.paidAt).getFullYear() === year);
    const open = list.filter((i) => i.status === 'open');
    return {
      collected: paidThisYear.reduce((s, i) => s + i.totalCents, 0),
      paidCount: paidThisYear.length,
      outstanding: open.reduce((s, i) => s + i.totalCents, 0),
      openCount: open.length,
      overdue: open.filter((i) => invoiceDisplay(i) === 'overdue').length,
      schools: new Set(list.filter((i) => i.status === 'paid').map((i) => i.schoolId)).size,
    };
  }, [rows]);

  const shown = (rows ?? [])
    .filter((i) => filter === 'all' || i.status === 'open')
    .filter((i) => !q || `${i.number} ${i.schoolName} ${i.billToName} ${i.buyerReference ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  let body;
  if (error) body = <Empty icon="alert" title="Gagal memuatkan">{error}</Empty>;
  else if (allowed === null || (allowed && !rows)) body = <Spinner />;
  else if (!allowed) body = <Empty icon="shield" title="Akses operator sahaja">Halaman ini untuk pengendali platform KokoHub.</Empty>;
  else {
    body = (
      <div className="stack">
        <div className="grid g4">
          <Stat icon="award" label={`Hasil ${new Date().getFullYear()}`} value={formatRM(stats.collected)} sub={`${stats.paidCount} bayaran`} />
          <Stat icon="file" label="Belum dibayar" value={formatRM(stats.outstanding)} sub={`${stats.openCount} invois`} />
          <Stat icon="alert" label="Lewat" value={String(stats.overdue)} sub="melepasi tarikh akhir" />
          <Stat icon="users" label="Sekolah berbayar" value={String(stats.schools)} sub="pernah membayar" />
        </div>
        <Card
          title="Invois"
          icon="list"
          pad={false}
          actions={<>
            <Input placeholder="Cari no. invois / sekolah / LO" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari invois" style={{ width: 240 }} />
            <Segmented<Filter> label="Tapis" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Belum dibayar' }, { value: 'all', label: 'Semua' }]} />
          </>}
        >
          {shown.length === 0 ? <Empty icon="check" title={filter === 'open' ? 'Tiada invois tertunggak' : 'Tiada invois'} /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>No.</th><th>Sekolah</th><th>Tarikh</th><th>LO</th><th>Kaedah</th><th className="num">Jumlah</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {shown.map((i) => {
                    const d = invoiceDisplay(i);
                    return (
                      <tr key={i.id}>
                        <td className="nowrap"><strong>{i.number}</strong></td>
                        <td>{i.schoolName}<small className="muted" style={{ display: 'block' }}>{i.billToEmail}</small></td>
                        <td className="nowrap">{day(i.issuedAt)}</td>
                        <td>{i.buyerReference ?? '—'}</td>
                        <td className="nowrap">{i.method === 'online' ? 'Dalam talian' : 'LO / bank'}</td>
                        <td className="num">{formatRM(i.totalCents)}</td>
                        <td><Badge color={INVOICE_LABEL[d].color}>{INVOICE_LABEL[d].text}</Badge>{i.status === 'paid' && <small className="muted" style={{ display: 'block' }}>{i.paymentReference}</small>}</td>
                        <td>
                          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            {i.status === 'open' && <Button icon="check" onClick={() => setMarking(i)}>Tandakan dibayar</Button>}
                            <LinkButton href={`#/cetak/invois/${i.id}?dari=platform`} icon="printer">Cetak</LinkButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="platform">
      <header className="platform-bar">
        <strong><Icon name="shield" size={18} /> Konsol Platform KokoHub</strong>
        <a href="#/" className="btn btn-ghost"><Icon name="back" size={16} />Kembali ke aplikasi</a>
      </header>
      <main className="main" style={{ maxWidth: 1200, margin: '0 auto' }}>
        <PageHeader title="Konsol Platform" subtitle="Pengesahan bayaran manual & ringkasan hasil" />
        {body}
      </main>
      {marking && (
        <MarkPaidModal
          invoice={marking}
          onClose={() => setMarking(null)}
          onDone={async () => { setMarking(null); toast('ok', 'Bayaran direkod. Langganan sekolah dilanjutkan.'); await load(); }}
        />
      )}
    </div>
  );
}

function Stat({ icon, label, value, sub }: { icon: 'award' | 'file' | 'alert' | 'users'; label: string; value: string; sub: string }) {
  return (
    <Card pad={false}>
      <div className="stat">
        <span className="ico"><Icon name={icon} /></span>
        <div><small>{label}</small><strong>{value}</strong><span className="sub">{sub}</span></div>
      </div>
    </Card>
  );
}

function MarkPaidModal({ invoice, onClose, onDone }: { invoice: PlatformInvoice; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const valid = reference.trim().length >= 3 && !!paidAt;

  async function submit() {
    if (!valid) return;
    setBusy(true);
    try {
      await repo.platformMarkPaid(invoice.id, reference.trim(), paidAt);
      await onDone();
    } catch (e) {
      toast('err', errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Rekod bayaran · ${invoice.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button icon="check" disabled={!valid} loading={busy} onClick={() => void submit()}>Sahkan bayaran {formatRM(invoice.totalCents)}</Button></>}>
      <div className="stack" style={{ gap: 12 }}>
        <p style={{ margin: 0 }}><b>{invoice.schoolName}</b> · {invoice.description.replace('Langganan KokoHub — ', '')}</p>
        <Field label="Rujukan bayaran" required hint="cth. no. transaksi bank, no. cek atau no. baucar">
          {(id) => <Input id={id} value={reference} maxLength={120} autoFocus onChange={(e) => setReference(e.target.value)} />}
        </Field>
        <Field label="Tarikh wang diterima" required>
          {(id) => <Input id={id} type="date" value={paidAt} max={todayISO()} onChange={(e) => setPaidAt(e.target.value)} />}
        </Field>
        <p className="hint" style={{ margin: 0 }}>Sahkan hanya selepas wang masuk ke akaun. Tindakan ini melanjutkan langganan sekolah serta-merta dan direkod dalam log audit.</p>
      </div>
    </Modal>
  );
}
