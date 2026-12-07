import { useEffect, useState } from 'react';
import { repo } from '../data';
import { certificateWording, isCertificateToken, type PublicCertificate } from '../domain/certificates';
import { formatDateLong } from '../domain/format';
import { Spinner, errMsg } from '../ui/kit';
import { Icon } from '../ui/Icon';

type State = { status: 'loading' } | { status: 'found'; c: PublicCertificate } | { status: 'missing' } | { status: 'error'; message: string };

/**
 * Public page reached by scanning a certificate's QR. No sign-in; shows only what
 * the paper already says, so a parent, another school or an organiser can
 * confirm it is genuine and not revoked.
 */
export function VerifyCertificate({ token }: { token: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!isCertificateToken(token)) { setState({ status: 'missing' }); return; }
    repo.verifyCertificate(token)
      .then((c) => setState(c ? { status: 'found', c } : { status: 'missing' }))
      .catch((e) => setState({ status: 'error', message: errMsg(e) }));
  }, [token]);

  useEffect(() => {
    const prev = document.title;
    document.title = 'Pengesahan Sijil · KokoHub';
    return () => { document.title = prev; };
  }, []);

  let body;
  if (state.status === 'loading') body = <Spinner label="Menyemak sijil…" />;
  else if (state.status === 'error') {
    body = <Verdict tone="warn" icon="alert" title="Tidak dapat menyemak sekarang" text={`${state.message} Cuba imbas semula sebentar lagi.`} />;
  } else if (state.status === 'missing') {
    body = <Verdict tone="bad" icon="x" title="Sijil tidak dijumpai" text="Kod ini tidak sepadan dengan mana-mana sijil KokoHub. Pastikan anda mengimbas kod QR pada sijil asal, atau hubungi sekolah yang mengeluarkannya." />;
  } else {
    const c = state.c;
    const w = certificateWording(c);
    body = (
      <>
        {c.revoked
          ? <Verdict tone="bad" icon="x" title="Sijil ini telah DIBATALKAN" text={`Sijil ini dibatalkan oleh ${c.schoolName}${c.revokedAt ? ` pada ${formatDateLong(c.revokedAt.slice(0, 10))}` : ''} dan tidak lagi sah. Hubungi sekolah untuk sijil gantian.`} />
          : <Verdict tone="ok" icon="check" title="Sijil ini SAH" text={`Dikeluarkan oleh ${c.schoolName} melalui KokoHub. Pastikan butiran di bawah sama dengan sijil bercetak.`} />}
        <dl className="verify-details">
          <dt>No. sijil</dt><dd className="mono">{c.serial}</dd>
          <dt>Jenis</dt><dd>{w.title}</dd>
          <dt>Nama murid</dt><dd><b>{c.studentName}</b></dd>
          <dt>Kelas</dt><dd>{c.className}</dd>
          {w.highlight && <><dt>Pencapaian</dt><dd><b>{w.highlight}</b>{w.detail ? ` — ${w.detail}` : ''}</dd></>}
          <dt>Program</dt><dd>{c.programName}</dd>
          <dt>Peringkat</dt><dd>{w.level}</dd>
          <dt>Tarikh</dt><dd>{w.dates}</dd>
          <dt>Tempat</dt><dd>{c.venue}</dd>
          <dt>Sekolah</dt><dd>{c.schoolName}</dd>
          <dt>Tarikh dikeluarkan</dt><dd>{formatDateLong(c.issuedAt.slice(0, 10))}</dd>
        </dl>
      </>
    );
  }

  return (
    <main className="verify-page">
      <div className="verify-card">
        <div className="verify-brand"><Icon name="shield" size={20} /> Pengesahan Sijil · KokoHub</div>
        {body}
        <p className="verify-foot">Halaman ini hanya memaparkan butiran yang tercetak pada sijil. Tiada data murid lain didedahkan.</p>
      </div>
    </main>
  );
}

function Verdict({ tone, icon, title, text }: { tone: 'ok' | 'bad' | 'warn'; icon: 'check' | 'x' | 'alert'; title: string; text: string }) {
  return (
    <div className={`verdict ${tone}`} role="status">
      <span className="verdict-icon"><Icon name={icon} size={26} /></span>
      <div><strong>{title}</strong><p>{text}</p></div>
    </div>
  );
}
