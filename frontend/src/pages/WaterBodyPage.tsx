import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, WaterBody } from '../api/client';
import PageWithBg from '../components/PageWithBg';
import SeoHead from '../components/SeoHead';
import Breadcrumbs from '../components/Breadcrumbs';
import VerdictPanel from '../components/VerdictPanel';
import { DISCLAIMER } from '../disclaimer';
import { nextWeekendISO } from '../tripDate';
import { breadcrumbList } from '../seo/jsonLd';
import styles from './WaterBodyPage.module.css';

function fishList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export default function WaterBodyPage() {
  const { id } = useParams<{ id: string }>();
  const [wb, setWb] = useState<WaterBody | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tripDate, setTripDate] = useState(nextWeekendISO);

  useEffect(() => {
    const numId = Number(id);
    if (!Number.isFinite(numId)) {
      setError('Некорректный адрес');
      setLoading(false);
      return;
    }
    api.waterBodyById(numId)
      .then(setWb)
      .catch((e) => setError(e.message || 'Водоём не найден'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className={styles.loading}>Загрузка…</div>;
  if (error || !wb) {
    return (
      <PageWithBg pageKey="map" blur>
        <div className={styles.wrap}>
          <h1>Водоём не найден</h1>
          <p className={styles.error}>{error}</p>
          <Link to="/map" className={styles.backLink}>← На карту</Link>
        </div>
      </PageWithBg>
    );
  }

  const name = wb.nameRu || wb.name;

  return (
    <PageWithBg pageKey="map" blur>
      <SeoHead
        title={name}
        description={wb.description || `${name} — ${wb.region}. ${wb.permitInfo || 'Разрешена подводная охота.'}`}
        path={`water/${wb.id}`}
        jsonLd={[
          {
            '@context': 'https://schema.org',
            '@type': 'Place',
            name,
            description: wb.description || `${name} — ${wb.region}`,
            address: { '@type': 'PostalAddress', addressRegion: wb.region, addressCountry: 'BY' },
            ...(Number.isFinite(parseFloat(wb.lat)) && Number.isFinite(parseFloat(wb.lng))
              ? { geo: { '@type': 'GeoCoordinates', latitude: parseFloat(wb.lat), longitude: parseFloat(wb.lng) } }
              : {}),
          },
          breadcrumbList([
            { name: 'Главная' },
            { name: 'Карта', path: 'map' },
            { name, path: `water/${wb.id}` },
          ]),
        ]}
      />
      <div className={styles.wrap}>
        <Breadcrumbs
          items={[
            { name: 'Главная', to: '/' },
            { name: 'Карта', to: '/map' },
            { name },
          ]}
        />
        <Link to="/map" className={styles.backLink}>← На карту</Link>
        <h1>{name}</h1>
        <p className={styles.region}>{wb.region}</p>
        <p className={styles.disclaimer}>{wb.disclaimer || DISCLAIMER}</p>
        <label className={styles.dateLabel}>
          Дата выезда{' '}
          <input type="date" value={tripDate} onChange={(e) => setTripDate(e.target.value)} />
        </label>
        <VerdictPanel waterBodyId={wb.id} date={tripDate} />
        {wb.description && (
          <div className={styles.section}>
            <h2>Описание</h2>
            <p>{wb.description}</p>
          </div>
        )}
        {wb.permitInfo && (
          <div className={styles.section}>
            <h2>Разрешение</h2>
            <p>{wb.permitInfo}</p>
          </div>
        )}
        <div className={styles.section}>
          <h2>Рыба</h2>
          {fishList(wb.fishSpecies).length > 0 ? (
            <>
              <p>{fishList(wb.fishSpecies).join(', ')}.</p>
              {wb.fishNote && <p>{wb.fishNote}</p>}
              {wb.fishSourceTitle && (
                <p>
                  Источник:{' '}
                  {wb.fishSourceUrl ? (
                    <a href={wb.fishSourceUrl} target="_blank" rel="noreferrer">{wb.fishSourceTitle}</a>
                  ) : (
                    wb.fishSourceTitle
                  )}
                </p>
              )}
            </>
          ) : (
            <p>Сведения о видах рыб для этого водоёма не найдены.</p>
          )}
        </div>
        <Link to="/contacts" className={styles.link}>Организации, выдающие разрешения →</Link>
        <Link to="/map" className={styles.btn}>
          Построить маршрут
        </Link>
      </div>
    </PageWithBg>
  );
}
