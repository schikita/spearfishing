import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { eq } from 'drizzle-orm';
import { db, waterBodies, winteringPits } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PIT_SOURCE =
  'Постановление Минсельхозпрода и НАН Беларуси от 15.03.2023 № 34/2 «Об определении перечня зимовальных ям»';

interface PitFeature {
  geometry: unknown;
  properties: {
    name?: string;
    region?: string | null;
    district?: string | null;
    waterBodyName?: string | null;
    areaHa?: string | null;
    radiusM?: number | null;
    boundaryAccuracy?: string;
    banFrom?: string;
    banTo?: string;
    isYearRound?: boolean;
    sourceTitle?: string;
    sourceUrl?: string;
    sourceDate?: string;
    status?: string;
    notes?: string;
    description?: string;
  };
}

interface FishEntry {
  kind: 'river' | 'water';
  river?: string;
  name?: string;
  exclude?: string;
  regions: string[];
  district?: string;
  species: string[];
  incomplete?: boolean;
  sourceTitle: string;
  sourceUrl: string;
  note: string;
}

function seedFile(name: string): string | null {
  const candidates = [
    path.join('/app/seed', name),
    path.join(process.cwd(), 'data', name),
    path.join(__dirname, '../../data', name),
    path.join(__dirname, '../../../backend/data', name),
  ];
  return candidates.find((file) => existsSync(file)) ?? null;
}

function norm(value: string | null | undefined): string {
  return (value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasWord(haystack: string, word: string): boolean {
  const needle = norm(word);
  if (!needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

export async function seedReferenceData(): Promise<void> {
  await seedPits();
  await seedFish();
}

async function seedPits(): Promise<void> {
  const file = seedFile('wintering-pits-34-2.geojson');
  if (!file) {
    console.log('Wintering-pit file not found; existing pits were kept.');
    return;
  }
  const geo = JSON.parse(readFileSync(file, 'utf8')) as { features?: PitFeature[] };
  const features = geo.features ?? [];
  if (features.length === 0) {
    console.log('Wintering-pit file is empty; existing pits were kept.');
    return;
  }
  await db.delete(winteringPits).where(eq(winteringPits.sourceTitle, PIT_SOURCE));
  const now = new Date().toISOString();
  for (const feature of features) {
    const props = feature.properties ?? {};
    const name = String(props.description || props.name || '').trim();
    if (!name || !feature.geometry) continue;
    const area = props.areaHa ? ` Площадь по постановлению: ${props.areaHa} га.` : '';
    const place = [props.waterBodyName, props.district, props.region].filter(Boolean).join(', ');
    await db.insert(winteringPits).values({
      waterBodyId: null,
      name,
      region: props.region ?? null,
      district: props.district ?? null,
      waterBodyNameRaw: props.waterBodyName ?? null,
      geometry: JSON.stringify(feature.geometry),
      radiusM: props.radiusM != null ? String(props.radiusM) : null,
      boundaryAccuracy: props.boundaryAccuracy || 'approximate',
      banFrom: props.banFrom || '10-01',
      banTo: props.banTo || '04-15',
      isYearRound: props.isYearRound ? 1 : 0,
      sourceTitle: props.sourceTitle || PIT_SOURCE,
      sourceUrl: props.sourceUrl ?? null,
      sourceDate: props.sourceDate ?? null,
      status: 'active',
      notes: `${props.notes || ''}${area}${place ? ` ${place}.` : ''}`.trim(),
      createdAt: now,
    });
  }
  console.log(`Wintering pits imported: ${features.length}.`);
}

async function seedFish(): Promise<void> {
  const file = seedFile('fish-species.json');
  if (!file) {
    console.log('Fish source file not found; existing fish notes were kept.');
    return;
  }
  const entries = JSON.parse(readFileSync(file, 'utf8')) as FishEntry[];
  const waters = await db.select().from(waterBodies);
  await db.update(waterBodies).set({
    fishSpecies: null,
    fishSourceTitle: null,
    fishSourceUrl: null,
    fishNote: null,
  });
  let matched = 0;
  for (const water of waters) {
    const name = norm(water.nameRu || water.name);
    const region = water.region;
    const district = norm(water.district);
    const entry = entries.find((item) => {
      if (!item.regions.includes(region)) return false;
      if (item.kind === 'river') {
        if (item.exclude && name.includes(norm(item.exclude))) return false;
        return hasWord(name, item.river || '');
      }
      const wanted = norm(item.name);
      if (name !== wanted && !name.startsWith(`${wanted} `) && !name.startsWith(`${wanted}(`)) return false;
      if (item.district && district && norm(item.district) !== district) return false;
      return true;
    });
    if (!entry) continue;
    const note = entry.incomplete
      ? `${entry.note} В источнике список заканчивается словами «и др.», поэтому он может быть неполным.`
      : entry.note;
    await db
      .update(waterBodies)
      .set({
        fishSpecies: JSON.stringify(entry.species),
        fishSourceTitle: entry.sourceTitle,
        fishSourceUrl: entry.sourceUrl,
        fishNote: note,
      })
      .where(eq(waterBodies.id, water.id));
    matched += 1;
  }
  console.log(`Fish lists attached to ${matched} water bodies.`);
}
