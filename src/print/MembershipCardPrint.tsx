import { useSchool } from '../state';
import { COMPONENT_META } from '../domain/constants';
import { CARDS_PER_PAGE, membershipCards, paginate, parseCardFilter, type MembershipCard } from '../domain/annual';
import { initials } from '../domain/format';
import { Empty, Photo } from '../ui/kit';
import { PrintShell } from './PrintShell';

/**
 * Kad Keahlian Kokurikulum: ID-1 size (85.6 × 54 mm), 10 per A4 with dashed cut lines.
 * One card per student listing all four components, so a class teacher can hand out
 * one card each. No IC number is ever printed (PDPA).
 */
export function MembershipCardPrint({ query }: { query: URLSearchParams }) {
  const { data, year, unitById, studentById } = useSchool();
  const d = data!;
  const filter = parseCardFilter(query);
  if (!filter) return <Empty icon="alert" title="Pilih kelas, unit atau murid untuk dicetak" />;

  const cards = membershipCards(filter, d.students, d.memberships, d.units, year);
  const [title, back] = 'kelas' in filter
    ? [`Kad Keahlian ${filter.kelas} ${year}`, '#/murid']
    : 'unit' in filter
      ? [`Kad Keahlian ${unitById.get(filter.unit)?.name ?? 'Unit'} ${year}`, `#/unit?id=${filter.unit}`]
      : [`Kad Keahlian ${studentById.get(filter.murid)?.name ?? 'Murid'} ${year}`, `#/profil-murid?id=${filter.murid}`];

  if (!cards.length) {
    return (
      <PrintShell title={title} back={back}>
        <Empty icon="users" title="Tiada murid aktif untuk dicetak" />
      </PrintShell>
    );
  }
  const pages = paginate(cards, CARDS_PER_PAGE);

  return (
    <PrintShell title={title} back={back}
      actions={<span className="muted" style={{ alignSelf: 'center' }}>{cards.length} kad · {pages.length} halaman A4 · potong mengikut garis putus-putus</span>}>
      {pages.map((page, i) => (
        <article key={i} className="sheet card-sheet">
          {page.map((c) => <Card key={c.student.id} c={c} />)}
        </article>
      ))}
    </PrintShell>
  );
}

function Card({ c }: { c: MembershipCard }) {
  const { school, year } = useSchool();
  const s = c.student;
  return (
    <div className="mcard">
      <div className="mcard-head">
        {school.logoPath ? <Photo path={school.logoPath} alt="" className="mcard-logo" /> : <span className="mcard-logo">{initials(school.name)}</span>}
        <div><b>{school.name}</b><span>KAD KEAHLIAN KOKURIKULUM {year}</span></div>
      </div>
      <div className="mcard-body">
        {s.photoPath ? <Photo path={s.photoPath} alt="" className="mcard-photo" /> : <span className="mcard-photo">{initials(s.name)}</span>}
        <div className="mcard-info">
          <b className="mcard-name">{s.name}</b>
          <span className="mcard-class">{s.className}</span>
          <table>
            <tbody>
              {c.lines.map((l) => (
                <tr key={l.component}>
                  <td><span className="mcard-comp" style={{ background: COMPONENT_META[l.component].color }}>{COMPONENT_META[l.component].short}</span></td>
                  <td>{l.unitName ?? '—'}{l.position && l.position.toUpperCase() !== 'AHLI' && <em> · {l.position.toUpperCase()}</em>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mcard-foot"><span>Tandatangan PK Kokurikulum</span><span>{s.id.replace(/-/g, '').slice(0, 8).toUpperCase()}</span></div>
    </div>
  );
}
