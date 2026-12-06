import { useEffect, type ReactNode } from 'react';
import { useSchool } from '../state';
import { Button } from '../ui/kit';
import { Photo } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { todayISO, formatDateShort } from '../domain/format';

/** Screen wrapper for A4 sheets: toolbar + preview; toolbar hidden when printing. */
export function PrintShell({ title, back, actions, children }: { title: string; back: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    const prev = document.title;
    document.title = title; // becomes the default PDF file name in "Save as PDF"
    return () => { document.title = prev; };
  }, [title]);
  return (
    <div className="print-shell">
      <div className="print-bar">
        <a className="btn btn-secondary" href={back}><Icon name="back" size={16} />Kembali</a>
        {actions}
        <Button icon="printer" onClick={() => window.print()}>Cetak / Simpan PDF</Button>
      </div>
      <p className="print-tip">Pilih <b>Simpan sebagai PDF</b> sebagai destinasi, saiz kertas A4, margin <b>Tiada</b>, dan aktifkan <b>Grafik latar belakang</b>.</p>
      {children}
    </div>
  );
}

export function DocHeader() {
  const { school } = useSchool();
  return (
    <div className="doc-head">
      {school.logoPath ? <Photo path={school.logoPath} alt="Logo" className="doc-logo" /> : (
        <div className="doc-logo">{school.name.replace(/^(SMK|SK|SJKC|SJKT|SMJK)\s+/, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 3)}</div>
      )}
      <div className="doc-school">
        <strong>{school.name}</strong>
        <span>{school.address}{school.address && school.state ? ', ' : ''}{school.state}</span>
      </div>
    </div>
  );
}

export function DocFooter({ refId }: { refId?: string }) {
  return (
    <div className="doc-foot">
      Dijana oleh KokoHub pada {formatDateShort(todayISO())}{refId ? ` · Rujukan ${refId.replace(/-/g, '').slice(0, 8).toUpperCase()}` : ''}
    </div>
  );
}
