import { useCallback, useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL } from '../domain/constants';
import { pendingCertificates, verifyUrl, type Certificate } from '../domain/certificates';
import { formatDateRange, formatDateShort } from '../domain/format';
import { Badge, Button, Card, Empty, Field, Input, LinkButton, Modal, PageHeader, Spinner, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

/** Issue, print and revoke certificates for one programme (OPR). */
export function Certificates({ programId }: { programId: string }) {
  const { data, school, isStaff, teacherId, studentById } = useSchool();
  const toast = useToast();
  const program = data!.programs.find((p) => p.id === programId);
  const [certs, setCerts] = useState<Certificate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<Certificate | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      setCerts(await repo.listCertificates(school.id, programId));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [school.id, programId]);
  useEffect(() => { void load(); }, [load]);

  const pending = useMemo(() => (program && certs ? pendingCertificates(program, certs) : []), [program, certs]);

  if (!program) return <Empty icon="alert" title="Program tidak dijumpai"><a href="#/opr">Kembali ke OPR</a></Empty>;
  if (error) return <Empty icon="alert" title="Gagal memuatkan sijil">{error}</Empty>;
  if (!certs) return <Spinner />;

  const canIssue = isStaff || (!!teacherId && program.teacherIds.includes(teacherId));
  const active = certs.filter((c) => !c.revokedAt);
  const base = `${window.location.origin}${window.location.pathname}${repo.mode === 'demo' ? window.location.search : ''}`;

  async function issue() {
    setBusy(true);
    try {
      const n = await repo.issueCertificates(programId);
      await load();
      toast('ok', n ? `${n} sijil dijana. Setiap sijil mempunyai kod QR pengesahan tersendiri.` : 'Semua penerima sudah mempunyai sijil.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await repo.revokeCertificate(revoking.id, reason);
      await load();
      setRevoking(null);
      setReason('');
      toast('ok', 'Sijil dibatalkan. Imbasan QR kini memaparkan "Dibatalkan". Jana semula untuk menggantikannya.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Sijil" subtitle={`${program.name} · ${PROGRAM_LEVEL_LABEL[program.level]} · ${formatDateRange(program.startDate, program.endDate)}`}
        actions={<>
          <LinkButton href="#/opr" icon="back">OPR</LinkButton>
          {active.length > 0 && <LinkButton href={`#/opr/${programId}/sijil/cetak`} variant="primary" icon="printer">Cetak semua ({active.length})</LinkButton>}
        </>} />

      {pending.length > 0 && (
        <Card>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <strong>{pending.length} penerima belum mempunyai sijil</strong>
              <p className="hint" style={{ margin: '4px 0 0' }}>
                {pending.filter((p) => p.kind === 'pencapaian').length} sijil pencapaian · {pending.filter((p) => p.kind === 'penyertaan').length} sijil penyertaan.
                Butiran dirakam pada masa ini — pindaan OPR selepas ini tidak mengubah sijil yang telah dijana.
              </p>
            </div>
            {canIssue
              ? <Button icon="award" loading={busy} onClick={() => void issue()}>Jana {pending.length} sijil</Button>
              : <small className="muted">Hanya guru program atau PK boleh menjana sijil.</small>}
          </div>
        </Card>
      )}

      {!school.principalName && isStaff && (
        <p className="hint" style={{ margin: 0 }}><Icon name="alert" size={14} /> Nama {school.level === 'rendah' ? 'Guru Besar' : 'Pengetua'} belum ditetapkan — sijil akan bercetak dengan ruang kosong. <a href="#/tetapan">Tetapkan di Tetapan</a>.</p>
      )}

      <Card title="Sijil dijana" icon="award" pad={false}>
        {certs.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>No. sijil</th><th>Nama</th><th>Kelas</th><th>Sijil</th><th>Status</th><th /></tr></thead>
              <tbody>
                {certs.map((c) => (
                  <tr key={c.id} className={c.revokedAt ? 'muted-row' : undefined}>
                    <td className="mono nowrap">{c.serial}</td>
                    <td>{c.studentId && studentById.has(c.studentId) ? <a href={`#/profil-murid?id=${c.studentId}`} style={{ color: 'inherit' }}>{c.studentName}</a> : c.studentName}</td>
                    <td>{c.className}</td>
                    <td>{c.kind === 'pencapaian' ? <Badge color="#b45309">{PLACEMENT_LABEL[c.placement!]}{c.event ? ` · ${c.event}` : ''}</Badge> : <Badge>Penyertaan</Badge>}</td>
                    <td>{c.revokedAt
                      ? <span><Badge color="#dc2626">Dibatalkan</Badge><small className="muted" style={{ display: 'block' }}>{formatDateShort(c.revokedAt.slice(0, 10))} · {c.revokedReason}</small></span>
                      : <Badge color="#059669">Sah</Badge>}</td>
                    <td className="nowrap">
                      {!c.revokedAt && <>
                        <a className="icon-btn" href={`#/opr/${programId}/sijil/cetak?id=${c.id}`} aria-label={`Cetak sijil ${c.serial}`} title="Cetak"><Icon name="printer" /></a>
                        <a className="icon-btn" href={verifyUrl(base, c.token)} target="_blank" rel="noopener" aria-label={`Semak ${c.serial}`} title="Buka halaman pengesahan"><Icon name="shield" /></a>
                        {isStaff && <button className="icon-btn" aria-label={`Batalkan ${c.serial}`} title="Batalkan" onClick={() => setRevoking(c)}><Icon name="x" /></button>}
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="award" title="Belum ada sijil">{program.participantIds.length ? 'Jana sijil untuk peserta dan pemenang program ini.' : 'Tambah peserta dalam OPR dahulu.'}</Empty>}
      </Card>
      <p className="hint">Setiap sijil mempunyai kod QR unik. Sesiapa (ibu bapa, sekolah baharu, penganjur) boleh mengimbasnya untuk mengesahkan sijil itu tulen — tanpa log masuk dan tanpa melihat data murid lain.</p>

      {revoking && (
        <Modal title={`Batalkan ${revoking.serial}`} onClose={() => setRevoking(null)}
          footer={<><Button variant="ghost" onClick={() => setRevoking(null)}>Kembali</Button><Button variant="danger" loading={busy} onClick={() => void revoke()}>Batalkan sijil</Button></>}>
          <p style={{ marginTop: 0 }}>Sijil <b>{revoking.studentName}</b> akan dipaparkan sebagai <b>Dibatalkan</b> apabila diimbas. Tindakan ini tidak boleh diundur; jana semula untuk mengeluarkan sijil pengganti.</p>
          <Field label="Sebab pembatalan" required hint="Rekod dalaman sahaja — tidak dipaparkan kepada umum.">{(id) => (
            <Input id={id} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Cth. ejaan nama salah" />
          )}</Field>
        </Modal>
      )}
    </div>
  );
}
