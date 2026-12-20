// #/masuk?pautan=… — the page a sign-in e-mail opens. One click is needed before the
// link is used: e-mail scanners (Outlook Safe Links, antivirus) open links themselves,
// and a sign-in link only works once, so following it automatically would let a scanner
// spend it. Only a genuine link to our auth Worker is ever followed.
import { useState } from 'react';
import { authUrl } from '../data';
import { magicLinkTarget } from '../data/betterAuth';
import { Button, Empty } from '../ui/kit';

export function ConfirmSignIn({ pautan }: { pautan: string | null }) {
  const target = magicLinkTarget(authUrl, pautan);
  const [busy, setBusy] = useState(false);
  return (
    <div className="auth-panel" style={{ minHeight: '100vh' }}>
      <div className="auth-box">
        {target ? (
          <>
            <div className="brand-mark" style={{ width: 48, height: 48, fontSize: 18 }}>KH</div>
            <h2>Log masuk ke KokoHub</h2>
            <p className="muted">Tekan butang di bawah untuk meneruskan. Pautan ini hanya boleh digunakan sekali.</p>
            <Button className="block" icon="check" loading={busy} onClick={() => { setBusy(true); window.location.assign(target); }}>
              Teruskan log masuk
            </Button>
          </>
        ) : (
          <Empty icon="alert" title="Pautan log masuk tidak sah">
            Pautan ini tidak lengkap atau bukan dari KokoHub. Minta pautan baharu di halaman log masuk.
          </Empty>
        )}
        <a href="#/" className="muted" style={{ textAlign: 'center' }}>Kembali ke halaman log masuk</a>
      </div>
    </div>
  );
}
