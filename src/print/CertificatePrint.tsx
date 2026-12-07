import { useEffect, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { certificateWording, verifyUrl, type Certificate } from '../domain/certificates';
import { initials } from '../domain/format';
import { Empty, Photo, Spinner, errMsg } from '../ui/kit';
import { QrCode } from '../ui/QrCode';
import { PrintShell } from './PrintShell';

/** A4 portrait certificates for one programme (or one certificate with ?id=). */
export function CertificatePrint({ programId, certId }: { programId: string; certId?: string }) {
  const { school } = useSchool();
  const [certs, setCerts] = useState<Certificate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    repo.listCertificates(school.id, programId)
      .then((list) => setCerts(list.filter((c) => !c.revokedAt && (!certId || c.id === certId))))
      .catch((e) => setError(errMsg(e)));
  }, [school.id, programId, certId]);

  if (error) return <Empty icon="alert" title="Sijil tidak dapat dibuka">{error}</Empty>;
  if (!certs) return <Spinner />;
  const back = `#/opr/${programId}/sijil`;
  if (!certs.length) return <PrintShell title="Sijil" back={back}><Empty icon="award" title="Tiada sijil sah untuk dicetak" /></PrintShell>;

  const base = `${window.location.origin}${window.location.pathname}${repo.mode === 'demo' ? window.location.search : ''}`;
  const title = certs.length === 1 ? `Sijil ${certs[0]!.studentName} ${certs[0]!.serial}` : `Sijil ${certs[0]!.programName}`;
  return (
    <PrintShell title={title} back={back}
      actions={<span className="muted" style={{ alignSelf: 'center' }}>{certs.length} sijil · A4 · disyorkan kertas 160 gsm</span>}>
      {certs.map((c) => <CertificateSheet key={c.id} c={c} url={verifyUrl(base, c.token)} />)}
    </PrintShell>
  );
}

function CertificateSheet({ c, url }: { c: Certificate; url: string }) {
  const { school } = useSchool();
  const w = certificateWording(c);
  const head = school.level === 'rendah' ? 'GURU BESAR' : 'PENGETUA';
  return (
    <article className={`sheet cert ${c.kind}`}>
      <div className="cert-frame">
        <div className="cert-crest">
          {school.logoPath ? <Photo path={school.logoPath} alt="Logo sekolah" className="cert-logo" /> : <span className="cert-logo">{initials(c.schoolName)}</span>}
          <div className="cert-school">{c.schoolName}</div>
        </div>

        <div className="cert-body">
          <h1 className="cert-title">{w.title}</h1>
          <p className="cert-lead">Dengan ini disahkan bahawa</p>
          <div className="cert-name">{c.studentName}</div>
          <div className="cert-class">{c.className}</div>
          <p className="cert-lead">{w.lead}</p>
          {w.highlight && (
            <>
              <div className="cert-highlight">{w.highlight}</div>
              {w.detail && <div className="cert-detail">{w.detail}</div>}
              <p className="cert-lead">dalam</p>
            </>
          )}
          <div className="cert-program">{c.programName}</div>
          {/* skip the level line when the programme name already says it */}
          {!c.programName.toUpperCase().includes(w.level) && <div className="cert-level">{w.level}</div>}
          <div className="cert-dates">{w.dates}<br />{c.venue}</div>
        </div>

        <div className="cert-sign">
          <div><div className="line" /><b>{school.principalName ?? ' '}</b><span>{head}</span><span>{c.schoolName}</span></div>
          <div><div className="line" /><b>{school.cocoHeadName ?? ' '}</b><span>PENOLONG KANAN KOKURIKULUM</span><span>{c.schoolName}</span></div>
        </div>

        <div className="cert-verify">
          <QrCode value={url} size="24mm" label={`Kod QR pengesahan sijil ${c.serial}`} />
          <div>
            <b>No. Sijil: {c.serial}</b>
            <span>Sahkan ketulenan sijil ini: imbas kod QR atau layari</span>
            <span className="cert-url">{url}</span>
          </div>
        </div>
      </div>
    </article>
  );
}
