// Langganan: subscription status, plans, checkout (online) or quotation (LO),
// invoice history, and the return page after the payment gateway.
import { useCallback, useEffect, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import {
  coverageFor, formatRM, INVOICE_LABEL, invoiceDisplay, METHOD_LABEL, PLAN_LABEL, planPricing, planSaving, SUBSCRIPTION_LABEL,
  subscriptionStatus, validateBillTo, type BillingPlan, type BillToInput, type Invoice, type PaymentMethod,
} from '../domain/billing';
import { formatDateShort } from '../domain/format';
import { navigate } from '../lib/router';
import { Badge, Button, Card, Empty, Field, Input, LinkButton, Modal, PageHeader, Progress, Spinner, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

const FEATURES = [
  'Guru & pengguna tanpa had untuk seluruh sekolah',
  'Laporan perjumpaan, kehadiran & PDF rasmi',
  'OPR program & rekod pencapaian murid',
  'Dashboard pemantauan & analisis kehadiran',
  'Profil unit & murid, import IDME / Excel',
  'Naik tahun, arkib tahunan & log audit',
  'Sokongan melalui e-mel',
];
/** Pro adds the official PAJSK output; computing and exporting marks is on every plan. */
const PRO_FEATURES = [
  'Semua dalam Pelan Asas',
  'Markah PAJSK ikut jadual KPM, dikira automatik',
  'Pengesahan rubrik PAJSK oleh PK',
  'Slip PAJSK tanpa tanda DRAF, 2 murid sehelai',
  'Peluang naik gred: murid yang boleh naik dengan 1 tindakan',
  'E-mel bulanan kepada PK dan setiap guru penasihat: senarai murid dan tindakan',
];
const featuresFor = (tier: BillingPlan['tier']) => (tier === 'basic' ? FEATURES : PRO_FEATURES);

const STATE_COLOR = { trial: '#2563eb', active: '#059669', grace: '#d97706', expired: '#dc2626' } as const;
const day = (iso?: string) => (iso ? formatDateShort(iso.slice(0, 10)) : '—');

/** Sends the browser to the gateway (or, in demo, straight to the return page). */
async function goToCheckout(invoiceId: string) {
  const url = await repo.startCheckout(invoiceId);
  window.location.assign(url);
}

export function Billing() {
  const { school, isAdmin } = useSchool();
  const toast = useToast();
  const [plans, setPlans] = useState<BillingPlan[] | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<{ plan: BillingPlan; method: PaymentMethod } | null>(null);
  const [refFor, setRefFor] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [p, i] = await Promise.all([repo.listPlans(), repo.listInvoices(school.id)]);
      setPlans(p);
      setInvoices(i);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [school.id]);
  useEffect(() => { void load(); }, [load]);

  const sub = subscriptionStatus(school);

  async function pay(inv: Invoice) {
    setBusy(inv.id);
    try {
      await goToCheckout(inv.id);
    } catch (e) {
      toast('err', errMsg(e));
      setBusy(null);
    }
  }

  async function cancel(inv: Invoice) {
    if (!window.confirm(`Batalkan invois ${inv.number}?`)) return;
    setBusy(inv.id);
    try {
      await repo.voidInvoice(inv.id);
      await load();
      toast('ok', 'Invois dibatalkan.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Empty icon="alert" title="Gagal memuatkan langganan">{error} <Button variant="secondary" onClick={() => void load()}>Cuba lagi</Button></Empty>;
  if (!plans || !invoices) return <Spinner />;

  const lifetime = sub.daysLeft === null;
  const totalDays = school.plan === 'trial' ? 30 : 365;

  return (
    <div className="stack">
      <PageHeader title="Langganan" subtitle="Status langganan sekolah, pembayaran dan invois" />

      <Card>
        <div className="sub-status">
          <span className="ico" style={{ background: `${STATE_COLOR[sub.state]}1a`, color: STATE_COLOR[sub.state] }}><Icon name="shield" /></span>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="row">
              <span className="big">{SUBSCRIPTION_LABEL[sub.state]}</span>
              <Badge color={STATE_COLOR[sub.state]}>{school.plan === 'trial' ? 'Percubaan 30 hari (semua ciri Pro)' : PLAN_LABEL[school.plan]}</Badge>
            </div>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              {lifetime && 'Langganan tanpa tarikh tamat.'}
              {sub.state === 'trial' && `Tamat pada ${day(sub.expiresAt)} — ${sub.daysLeft} hari lagi.`}
              {sub.state === 'active' && !lifetime && `Sah hingga ${day(sub.expiresAt)} — ${sub.daysLeft} hari lagi.`}
              {sub.state === 'grace' && `Tamat pada ${day(sub.expiresAt)}. Laporan & OPR baharu akan dikunci pada ${day(sub.lockAt)} (${sub.daysLeft} hari lagi).`}
              {sub.state === 'expired' && 'Laporan & OPR baharu dikunci. Semua rekod sedia ada masih boleh dilihat, dicetak dan dieksport.'}
            </p>
            {(sub.state === 'trial' || sub.state === 'active') && !lifetime && (
              <div style={{ marginTop: 10, maxWidth: 420 }}><Progress value={Math.min(100, ((sub.daysLeft ?? 0) / totalDays) * 100)} color={STATE_COLOR[sub.state]} /></div>
            )}
          </div>
        </div>
      </Card>

      <div>
        <h3 className="section-title">Pilih pelan</h3>
        <p className="hint" style={{ marginTop: 0 }}>
          Bayar awal tidak merugikan — tempoh baharu bermula <b>selepas</b> tarikh tamat semasa.
          Sekolah yang memerlukan Pesanan Tempatan (LO) boleh menjana sebut harga dahulu.
          Peringatan e-mel dihantar kepada Setiausaha & PK 14, 7 dan 1 hari sebelum tamat; resit dihantar sebaik bayaran diterima.
          Naik taraf ke <b>Pro</b> berkuat kuasa sebaik bayaran diterima.
        </p>
        <div className="plans">
          {plans.map((p) => {
            const price = planPricing(p);
            const saving = planSaving(p, plans);
            return (
              <Card key={p.code} className={`plan ${saving ? 'featured' : ''} ${p.tier === 'pro' ? 'pro' : ''}`} pad={false}>
                {saving > 0 ? <span className="ribbon">Jimat {formatRM(saving)}</span>
                  : p.tier === 'pro' ? <span className="ribbon">Disyorkan · PAJSK</span> : null}
                <div>
                  <strong className="plan-name">{p.name}</strong>
                  {p.description && <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{p.description}</p>}
                </div>
                <div className="price">{formatRM(price.total)}<small> / {price.years === 1 ? 'tahun' : `${price.years} tahun`}</small></div>
                <small className="muted">≈ {formatRM(price.perMonth)} sebulan{price.tax ? ` · termasuk cukai ${formatRM(price.tax)}` : ''}</small>
                <ul>{featuresFor(p.tier).map((f) => <li key={f}>{f}</li>)}</ul>
                {isAdmin ? (
                  <div className="stack" style={{ gap: 8, marginTop: 'auto' }}>
                    <Button icon="check" onClick={() => setOrder({ plan: p, method: 'online' })}>Bayar sekarang (FPX / DuitNow)</Button>
                    <Button variant="secondary" icon="file" onClick={() => setOrder({ plan: p, method: 'manual' })}>Sebut harga / LO</Button>
                  </div>
                ) : <p className="hint" style={{ marginTop: 'auto' }}>Hanya Setiausaha (pentadbir) boleh membuat pembayaran.</p>}
              </Card>
            );
          })}
        </div>
      </div>

      <Card title="Invois & resit" icon="file" pad={false}>
        {invoices.length === 0 ? <Empty icon="file" title="Belum ada invois" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>No. invois</th><th>Tarikh</th><th>Perkara</th><th className="num">Jumlah</th><th>Kaedah</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {invoices.map((inv) => {
                  const d = invoiceDisplay(inv);
                  const open = inv.status === 'open';
                  return (
                    <tr key={inv.id}>
                      <td className="nowrap"><strong>{inv.number}</strong>{inv.buyerReference && <small className="muted" style={{ display: 'block' }}>LO: {inv.buyerReference}</small>}</td>
                      <td className="nowrap">{day(inv.issuedAt)}</td>
                      <td>{inv.description.replace('Langganan KokoHub — ', '')}{inv.status === 'paid' && <small className="muted" style={{ display: 'block' }}>Liputan hingga {day(inv.coverageEnd)}</small>}</td>
                      <td className="num">{formatRM(inv.totalCents)}</td>
                      <td>{inv.method === 'online' ? 'Dalam talian' : 'LO / bank'}</td>
                      <td><Badge color={INVOICE_LABEL[d].color}>{INVOICE_LABEL[d].text}</Badge></td>
                      <td>
                        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                          {isAdmin && open && inv.method === 'online' && <Button icon="check" loading={busy === inv.id} onClick={() => void pay(inv)}>Bayar</Button>}
                          {isAdmin && open && inv.method === 'manual' && <Button variant="ghost" icon="edit" onClick={() => setRefFor(inv)}>No. LO</Button>}
                          <LinkButton href={`#/cetak/invois/${inv.id}`} icon="printer">{inv.status === 'paid' ? 'Resit' : 'Cetak'}</LinkButton>
                          {isAdmin && open && <button className="icon-btn" title="Batalkan" aria-label={`Batalkan ${inv.number}`} disabled={busy === inv.id} onClick={() => void cancel(inv)}><Icon name="trash" size={16} /></button>}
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

      <Card title="Pakej PPD / JPN" icon="users">
        <p style={{ margin: 0 }}>Langganan pukal untuk semua sekolah dalam daerah, termasuk latihan guru. Hubungi kami untuk sebut harga.</p>
      </Card>

      {order && (
        <OrderModal
          plan={order.plan}
          method={order.method}
          onClose={() => setOrder(null)}
          onCreated={async (inv) => {
            setOrder(null);
            if (inv.method === 'online') {
              try {
                await goToCheckout(inv.id);
              } catch (e) {
                toast('err', `${errMsg(e)} Invois ${inv.number} disimpan — anda boleh bayar kemudian.`);
                await load();
              }
            } else {
              toast('ok', `Sebut harga ${inv.number} dijana.`);
              navigate(`/cetak/invois/${inv.id}?jenis=sebut-harga`);
            }
          }}
        />
      )}
      {refFor && <ReferenceModal invoice={refFor} onClose={() => setRefFor(null)} onSaved={async () => { setRefFor(null); await load(); }} />}
    </div>
  );
}

function OrderModal({ plan, method, onClose, onCreated }: {
  plan: BillingPlan;
  method: PaymentMethod;
  onClose: () => void;
  onCreated: (inv: Invoice) => Promise<void>;
}) {
  const { school } = useSchool();
  const toast = useToast();
  const [f, setF] = useState<BillToInput>({
    name: school.name,
    email: '',
    address: [school.address, school.state].filter(Boolean).join(', '),
    reference: '',
  });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void repo.currentUser().then((u) => u && setF((x) => (x.email ? x : { ...x, email: u.email })));
  }, []);

  const errors = validateBillTo(f);
  const price = planPricing(plan);
  const cover = coverageFor(school.planExpiresAt, plan.periodMonths);

  async function submit() {
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      const inv = await repo.createInvoice(school.id, plan.code, method, f);
      await onCreated(inv);
    } catch (e) {
      toast('err', errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={method === 'online' ? 'Bayar dalam talian' : 'Jana sebut harga / invois'}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button icon={method === 'online' ? 'check' : 'file'} loading={busy} onClick={() => void submit()}>
          {method === 'online' ? `Teruskan ke pembayaran · ${formatRM(price.total)}` : 'Jana sebut harga'}
        </Button>
      </>}
    >
      <div className="stack" style={{ gap: 12 }}>
        <div className="order-sum">
          <div><strong>{plan.name}</strong><small>Sah hingga {day(cover.end)}</small></div>
          <strong>{formatRM(price.total)}</strong>
        </div>
        <Field label="Nama pembayar (dicetak pada invois)" required error={touched ? errors.name : undefined}>
          {(id) => <Input id={id} value={f.name} maxLength={150} onChange={(e) => setF({ ...f, name: e.target.value })} />}
        </Field>
        <Field label="E-mel untuk resit" required error={touched ? errors.email : undefined}>
          {(id) => <Input id={id} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}
        </Field>
        <Field label="Alamat" error={touched ? errors.address : undefined}>
          {(id) => <Input id={id} value={f.address} maxLength={300} onChange={(e) => setF({ ...f, address: e.target.value })} />}
        </Field>
        {method === 'manual' && (
          <Field label="No. Pesanan Tempatan (LO)" hint="Boleh diisi kemudian selepas LO dikeluarkan" error={touched ? errors.reference : undefined}>
            {(id) => <Input id={id} value={f.reference} maxLength={60} onChange={(e) => setF({ ...f, reference: e.target.value })} />}
          </Field>
        )}
        <p className="hint" style={{ margin: 0 }}>
          {method === 'online'
            ? `Anda akan dibawa ke halaman pembayaran ${repo.mode === 'demo' ? '(mod demo: bayaran disimulasikan, tiada wang ditolak)' : 'Billplz yang selamat'}. Langganan diaktifkan secara automatik sebaik bayaran disahkan.`
            : 'Sebut harga sah 30 hari. Selepas bayaran melalui pindahan bank / cek diterima, langganan diaktifkan dan resit dihantar.'}
        </p>
      </div>
    </Modal>
  );
}

function ReferenceModal({ invoice, onClose, onSaved }: { invoice: Invoice; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [ref, setRef] = useState(invoice.buyerReference ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await repo.setInvoiceReference(invoice.id, ref);
      toast('ok', 'No. LO disimpan.');
      await onSaved();
    } catch (e) {
      toast('err', errMsg(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={`No. LO · ${invoice.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button icon="check" loading={busy} onClick={() => void save()}>Simpan</Button></>}>
      <Field label="No. Pesanan Tempatan (LO)" hint="Dicetak pada invois sebagai rujukan pembeli">
        {(id) => <Input id={id} value={ref} maxLength={60} autoFocus onChange={(e) => setRef(e.target.value)} />}
      </Field>
    </Modal>
  );
}

/** Landing page after the gateway. Never trusts the URL: it waits for the webhook. */
export function PaymentReturn({ id, gatewaySaysPaid }: { id: string; gatewaySaysPaid: string | null }) {
  const { refreshSchool, isAdmin } = useSchool();
  const toast = useToast();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const failed = gatewaySaysPaid === 'false';

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const i = await repo.getInvoice(id);
        if (!alive) return;
        setInv(i);
        if (i.status === 'paid') {
          await refreshSchool();
          return;
        }
      } catch (e) {
        if (alive) setError(errMsg(e));
        return;
      }
      // Webhooks usually land within seconds; keep checking for ~1 minute.
      if (++tries < (failed ? 1 : 24)) timer = setTimeout(() => void poll(), 2500);
      else if (alive) setGaveUp(true);
    };
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [id, failed, refreshSchool]);

  async function retry() {
    setBusy(true);
    try {
      await goToCheckout(id);
    } catch (e) {
      toast('err', errMsg(e));
      setBusy(false);
    }
  }

  if (error) return <Empty icon="alert" title="Invois tidak dapat dimuatkan">{error}</Empty>;
  if (!inv) return <Spinner label="Menyemak status bayaran…" />;

  return (
    <div className="stack" style={{ maxWidth: 560, margin: '24px auto' }}>
      <Card>
        {inv.status === 'paid' ? (
          <div className="pay-result ok">
            <span className="ico"><Icon name="check" size={28} /></span>
            <h2>Bayaran diterima</h2>
            <p>Terima kasih. Langganan sekolah aktif hingga <b>{day(inv.coverageEnd)}</b>.</p>
            {repo.mode === 'demo' && <p className="hint">Mod demo: bayaran disimulasikan, tiada wang ditolak.</p>}
            <div className="row" style={{ justifyContent: 'center' }}>
              <LinkButton href={`#/cetak/invois/${inv.id}`} icon="printer">Cetak resit</LinkButton>
              <LinkButton href="#/" variant="primary" icon="dashboard">Ke Dashboard</LinkButton>
            </div>
          </div>
        ) : failed || gaveUp ? (
          <div className="pay-result warn">
            <span className="ico"><Icon name="alert" size={28} /></span>
            <h2>{failed ? 'Bayaran tidak berjaya' : 'Bayaran belum disahkan'}</h2>
            <p>{failed
              ? 'Bayaran dibatalkan atau ditolak oleh bank. Tiada caj dikenakan.'
              : 'Jika anda telah membayar, status akan dikemas kini secara automatik dalam beberapa minit. Anda tidak perlu membayar semula.'}</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              {failed && isAdmin && inv.status === 'open' && <Button icon="refresh" loading={busy} onClick={() => void retry()}>Cuba bayar semula</Button>}
              <LinkButton href="#/langganan" icon="back">Kembali ke Langganan</LinkButton>
            </div>
          </div>
        ) : (
          <div className="pay-result">
            <Spinner label="Menunggu pengesahan daripada bank…" />
            <p className="hint">Invois {inv.number} · {formatRM(inv.totalCents)} · {METHOD_LABEL[inv.method]}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
