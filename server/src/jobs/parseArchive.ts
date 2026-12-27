const CATALOG_EDITIONS = ['SoftSub', 'Dubbed', 'NoSub'];
const YEAR_PATH = /\/(?:movies|series|serial)\/((?:19|20)\d{2})\//i;
const YEAR_DOT = /\.((?:19|20)\d{2})\./;

function isEdition(value: unknown) {
  return CATALOG_EDITIONS.includes(String(value));
}

function formatQuality(raw: unknown) {
  return String(raw).replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

function formatAvgSize(bytes: unknown) {
  const size = Number(bytes);
  if (bytes == null || !Number.isFinite(size) || size <= 0) return '';
  const gb = size / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `هر اپیزود حدودا ${gb.toLocaleString('fa-IR', {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    })} گیگابایت`;
  }
  const mb = size / (1024 * 1024);
  return `هر اپیزود حدودا ${Math.round(mb).toLocaleString('fa-IR')} مگابایت`;
}

function formatMovieSize(raw: unknown) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^~?\s*([\d.]+)\s*(TB|GB|MB|KB)\b/i);
  if (!match) return trimmed;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return trimmed;
  const unit = match[2].toUpperCase();
  const unitFa =
    unit === 'TB'
      ? 'ترابایت'
      : unit === 'GB'
        ? 'گیگابایت'
        : unit === 'MB'
          ? 'مگابایت'
          : 'کیلوبایت';
  const fraction = match[1].includes('.')
    ? Math.min((match[1].split('.')[1] ?? '').length, 2)
    : unit === 'GB' || unit === 'TB'
      ? 2
      : 0;
  return `${value.toLocaleString('fa-IR', {
    maximumFractionDigits: fraction,
    minimumFractionDigits: fraction,
  })} ${unitFa}`;
}

function resolveUrl(raw: unknown, baseUrl: string) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

function mapMovieSources(sourcesMap: Record<string, unknown>, baseUrl: string) {
  const out = [];
  for (const group of Object.values(sourcesMap)) {
    if (!Array.isArray(group)) continue;
    for (const entry of group) {
      const version = String(entry.version ?? '');
      if (!isEdition(version)) continue;
      const file = typeof entry.file === 'string' ? entry.file : '';
      const quality = typeof entry.quality === 'string' ? entry.quality : '';
      if (!file || !quality) continue;
      out.push({
        title: formatQuality(quality),
        url: resolveUrl(file, baseUrl),
        size: formatMovieSize(
          typeof entry.size === 'string' ? entry.size : undefined,
        ),
        edition: version,
      });
    }
  }
  return out;
}

function mapSeriesSeasons(sourcesMap: Record<string, unknown>, baseUrl: string) {
  const bySeason = new Map();
  for (const seasonMap of Object.values(sourcesMap)) {
    if (!seasonMap || typeof seasonMap !== 'object' || Array.isArray(seasonMap)) {
      continue;
    }
    for (const group of Object.values(seasonMap)) {
      if (!Array.isArray(group)) continue;
      for (const entry of group) {
        const version = String(entry.version ?? '');
        if (!isEdition(version)) continue;
        const folder = typeof entry.folder === 'string' ? entry.folder : '';
        const quality = typeof entry.quality === 'string' ? entry.quality : '';
        if (!folder || !quality) continue;
        const season =
          typeof entry.season === 'number' && Number.isFinite(entry.season)
            ? entry.season
            : null;
        if (season == null) continue;
        const option = {
          edition: version,
          quality: formatQuality(quality),
          folderUrl: resolveUrl(folder, baseUrl),
          episodeCount:
            typeof entry.number_of_episodes === 'number' &&
            Number.isFinite(entry.number_of_episodes)
              ? entry.number_of_episodes
              : undefined,
          avgSizeLabel: formatAvgSize(entry.avg_episode_size) || undefined,
        };
        const list = bySeason.get(season) ?? [];
        list.push(option);
        bySeason.set(season, list);
      }
    }
  }
  return [...bySeason.entries()]
    .sort((a: any, b: any) => a[0] - b[0])
    .map(([season, options]) => ({
      season,
      options: options.sort((a: any, b: any) => {
        if (a.edition !== b.edition) return a.edition.localeCompare(b.edition);
        return a.quality.localeCompare(b.quality);
      }),
    }));
}

function yearFromText(text: string) {
  const pathMatch = String(text ?? '').match(YEAR_PATH);
  if (pathMatch) {
    const year = Number(pathMatch[1]);
    if (year >= 1888 && year <= 2030) return year;
  }
  const dotted = String(text ?? '').match(YEAR_DOT);
  if (dotted) {
    const year = Number(dotted[1]);
    if (year >= 1888 && year <= 2030) return year;
  }
  return undefined;
}

function yearFromItem(item: any) {
  if (typeof item.year === 'number' && Number.isFinite(item.year)) {
    return item.year;
  }
  for (const source of item.urls ?? []) {
    const year = yearFromText(source.url) ?? yearFromText(source.title);
    if (year != null) return year;
  }
  for (const season of item.seasons ?? []) {
    for (const option of season.options ?? []) {
      const year = yearFromText(option.folderUrl) ?? yearFromText(option.quality);
      if (year != null) return year;
    }
  }
  return undefined;
}

function buildSearchKey(item: Record<string, unknown>) {
  return [
    item.title,
    item.titleFa ?? '',
    item.imdbId,
    item.type,
    item.year != null ? String(item.year) : '',
  ]
    .join(' ')
    .toLowerCase();
}

function mapRow(row: unknown, index: number, baseUrl: string) {
  if (!Array.isArray(row) || row.length < 8) return null;
  const imdbId = String(row[0] ?? '').trim();
  const type = String(row[1] ?? '').trim().toLowerCase();
  const title = String(row[2] ?? '').trim();
  const titleFa = String(row[3] ?? '').trim();
  const yearRaw = row[4];
  const ratingRaw = row[5];
  const votesRaw = row[6];
  const sourcesMap = row[7];
  if (!imdbId || !title || !sourcesMap || typeof sourcesMap !== 'object') {
    return null;
  }
  const year =
    typeof yearRaw === 'number' && Number.isFinite(yearRaw) ? yearRaw : undefined;
  const imdbRating =
    typeof ratingRaw === 'number' && Number.isFinite(ratingRaw) ? ratingRaw : null;
  const imdbVotes =
    typeof votesRaw === 'number' && Number.isFinite(votesRaw) ? votesRaw : null;

  if (type === 'series') {
    const seasons = mapSeriesSeasons(sourcesMap, baseUrl);
    const urls = seasons.length === 0 ? mapMovieSources(sourcesMap, baseUrl) : [];
    return {
      index: index + 1,
      title,
      titleFa: titleFa || undefined,
      year,
      imdbId,
      type: seasons.length === 0 && urls.length > 0 ? 'movie' : type,
      imdbVotes,
      imdbRating,
      urls,
      seasons: seasons.length > 0 ? seasons : undefined,
    };
  }

  return {
    index: index + 1,
    title,
    titleFa: titleFa || undefined,
    year,
    imdbId,
    type,
    imdbVotes,
    imdbRating,
    urls: mapMovieSources(sourcesMap, baseUrl),
  };
}

function evalArchiveData(source: string) {
  try {
    return new Function(`${source}; return data;`)();
  } catch {
    const marker = source.match(/let\s+data\s*=\s*/);
    if (!marker || marker.index == null) throw new Error('PARSE_EMPTY');
    const start = source.indexOf('[', marker.index + marker[0].length);
    if (start < 0) throw new Error('PARSE_EMPTY');
    let depth = 0;
    let end = -1;
    for (let i = start; i < source.length; i += 1) {
      const ch = source[i];
      if (ch === '[') depth += 1;
      else if (ch === ']') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) throw new Error('PARSE_EMPTY');
    return new Function(
      `let data = ${source.slice(start, end + 1)}; return data;`,
    )();
  }
}

function parseArchiveJs(source: string, baseUrl: string) {
  if (!source || source.length < 100) throw new Error('EMPTY_HTML');
  const looksBlocked =
    /آی\s*پی\s*داخلی|Service Unavailable|vpn|پروکسی/i.test(source) &&
    !/let\s+data\s*=/.test(source);
  if (looksBlocked) throw new Error('IRAN_IP_REQUIRED');

  const data = evalArchiveData(source);
  if (!Array.isArray(data) || data.length === 0) throw new Error('PARSE_EMPTY');

  const items = [];
  for (let i = 0; i < data.length; i += 1) {
    const row = data[i];
    if (!Array.isArray(row)) continue;
    const item = mapRow(row, i, baseUrl);
    if (!item) continue;
    const year = yearFromItem(item);
    const next = {
      ...item,
      year: year ?? undefined,
      searchKey: '',
    };
    next.searchKey = buildSearchKey(next);
    items.push(next);
  }
  if (items.length === 0) throw new Error('PARSE_EMPTY');
  return items;
}

export {
  parseArchiveJs,
};
