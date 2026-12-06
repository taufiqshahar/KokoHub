// A4 quotation / invoice / receipt. Rendered outside the school context so the
// platform operator can print any invoice; the database decides who may read it.
import { useEffect, useState } from 'react';
import { repo } from '../data';
import { formatRM, type Invoice, type PlatformSettings } from '../domain/billing';
import { formatDateLong } from '../domain/format';
import { navigate } from '../lib/router';
import { Empty, Segmented, Spinner, errMsg } from '../ui/kit';
import { PrintShell } from './PrintShell';

type Kind = 'invois' | 'sebut-harga';
const long = (iso?: string) => (iso ? formatDateLong(iso.slice(0, 10)) : '—');

export function InvoicePrint({ id, kind, from }: { id: string; kind: Kind; from: string | null }) {
  const [inv, setInv] = useState<Invoice | null>(null);
  const [seller, setSeller] = useState<PlatformSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([repo.getInvoice(id), repo.platformSettings()])
      .then(([i, s]) => { setInv(i); setSeller(s); })
      .catch((e) => setError(errMsg(e)));
  }, [id]);

  const back = from === 'platform' ? '#/platform' : '#/langganan';
  if (error) return <Empty icon="alert" title="Invois tidak dapat dimuatkan">{error} <a href={back}>Kembali</a></Empty>;
  if (!inv || !seller) return <Spinner />;

  const paid = inv.status === 'paid';
  const isVoid = inv.status === 'void';
  const quotation = kind === 'sebut-harga' && inv.status === 'open';
  const title = paid ? 'RESIT' : quotation ? 'SEBUT HARGA' : 'INVOIS';

  return (
    <PrintShell
      title={`${title} ${inv.number}`}
      back={back}
      actions={inv.status === 'open' && (
        <Segmented<Kind>
          label="Jenis dokumen"
          value={kind}
          options={[{ value: 'sebut-harga', label: 'Sebut harga' }, { value: 'invois', label: 'Invois' }]}
          onChange={(k) => navigate(`/cetak/invois/${inv.id}?jenis=${k}${from ? `&dari=${from}` : ''}`, { replace: true })}
        />
      )}
    >
      <div className="sheet invoice">
        <header className="inv-head">
          <div>
            <strong className="inv-seller">{seller.sellerName}</strong>
            {seller.sellerRegNo && <span>No. Pendaftaran: {seller.sellerRegNo}</span>}
            {seller.sellerAddress && <span>{seller.sellerAddress}</span>}
            <span>{[seller.sellerEmail, seller.sellerPhone].filter(Boolean).join(' · ')}</span>
          </div>
          <div>
            <h1>{title}</h1>
            <table className="inv-meta">
              <tbody>
                <tr><td>No.</td><td>{inv.number}</td></tr>
                <tr><td>Tarikh</td><td>{long(inv.issuedAt)}</td></tr>
                {paid
                  ? <tr><td>Dibayar</td><td>{long(inv.paidAt)}</td></tr>
                  : <tr><td>{quotation ? 'Sah hingga' : 'Tarikh akhir'}</td><td>{long(inv.dueAt)}</td></tr>}
              </tbody>
            </table>
          </div>
        </header>

        <div className="inv-parties">
          <div>
            <h4>{quotation ? 'Kepada' : 'Dibilkan kepada'}</h4>
            <strong>{inv.billToName}</strong>
            {inv.billToAddress && <div>{inv.billToAddress}</div>}
            <div>{inv.billToEmail}</div>
          </div>
          <div>
            <h4>Rujukan</h4>
            <div>No. Pesanan Tempatan (LO): <b>{inv.buyerReference ?? '—'}</b></div>
            <div>Kaedah: {inv.method === 'online' ? 'Bayaran dalam talian (FPX / DuitNow / kad)' : 'Pindahan bank / cek'}</div>
            {paid && inv.paymentReference && <div>Rujukan bayaran: {inv.paymentReference}</div>}
          </div>
        </div>

        <table className="doc-table inv-items">
          <thead><tr><th style={{ width: 28 }}>Bil</th><th>Perkara</th><th style={{ width: 90 }}>Tempoh</th><th className="num" style={{ width: 110 }}>Amaun</th></tr></thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>
                {inv.description}
                <div className="inv-sub">Akses sistem KokoHub untuk seluruh sekolah: guru tanpa had, laporan perjumpaan, OPR, dashboard dan profil murid.</div>
                {paid && <div className="inv-sub">Liputan: {long(inv.coverageStart)} hingga {long(inv.coverageEnd)}</div>}
              </td>
              <td>{inv.periodMonths} bulan</td>
              <td className="num">{formatRM(inv.subtotalCents)}</td>
            </tr>
          </tbody>
        </table>

        <div className="inv-bottom">
          <div>
            {paid && <div className="stamp paid">DIBAYAR<small>{long(inv.paidAt)}</small></div>}
            {isVoid && <div className="stamp void">DIBATALKAN</div>}
          </div>
          <div className="inv-totals">
            <div><span>Jumlah kecil</span><span>{formatRM(inv.subtotalCents)}</span></div>
            {inv.taxCents > 0 && <div><span>Cukai</span><span>{formatRM(inv.taxCents)}</span></div>}
            <div className="grand"><span>{paid ? 'JUMLAH DIBAYAR' : 'JUMLAH'}</span><span>{formatRM(inv.totalCents)}</span></div>
          </div>
        </div>

        {!paid && !isVoid && (
          <div className="doc-sec">
            <h4>Cara pembayaran</h4>
            {inv.method === 'online' ? (
              <p>Log masuk ke KokoHub → <b>Langganan</b> → <b>Bayar</b> untuk membayar melalui FPX, DuitNow atau kad. Langganan diaktifkan serta-merta.</p>
            ) : (
              <>
                <p>Pindahan bank / cek atas nama <b>{seller.bankAccountName ?? seller.sellerName}</b>
                  {seller.bankName && <> · {seller.bankName}</>}
                  {seller.bankAccountNo && <> · No. akaun <b>{seller.bankAccountNo}</b></>}.</p>
                <p>Sila nyatakan <b>{inv.number}</b> sebagai rujukan dan e-melkan bukti pembayaran{seller.sellerEmail ? <> ke <b>{seller.sellerEmail}</b></> : ''}. Langganan diaktifkan dalam 1–2 hari bekerja selepas bayaran diterima.</p>
              </>
            )}
            {quotation && <p>Sebut harga ini sah sehingga {long(inv.dueAt)}.</p>}
          </div>
        )}

        <div className="doc-sec inv-note">
          {seller.invoiceNote && <p>{seller.invoiceNote}</p>}
          <p>Dokumen ini dijana oleh komputer dan tidak memerlukan tandatangan.</p>
        </div>
      </div>
    </PrintShell>
  );
}
