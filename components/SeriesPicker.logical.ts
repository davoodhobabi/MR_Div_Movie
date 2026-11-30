import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchFolderListing } from '../lib/catalog/fetchFolderListing';
import type {
  FolderEpisode,
  SeriesQualityOption,
  SeriesSeason,
} from '../lib/catalog/types';

function folderKey(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

function optionMatches(
  option: SeriesQualityOption,
  episodeUrl: string | null,
  folderUrl: string | null,
): boolean {
  const folder = folderKey(option.folderUrl);
  if (!folder) return false;
  if (folderUrl && folderKey(folderUrl) === folder) return true;
  if (episodeUrl) {
    const file = folderKey(episodeUrl);
    if (file === folder || file.startsWith(`${folder}/`)) return true;
    if (
      option.episodes?.some((episode) => folderKey(episode.url) === file)
    ) {
      return true;
    }
  }
  return false;
}

function qualityScore(option: SeriesQualityOption): number {
  const quality = option.quality.toLowerCase();
  let score = option.edition === 'SoftSub' ? 300 : option.edition === 'Dubbed' ? 200 : 100;
  if (quality.includes('1080')) score += 40;
  else if (quality.includes('720')) score += 30;
  else if (quality.includes('480')) score += 20;
  if (/x265|10bit|hevc/.test(quality)) score -= 3;
  return score;
}

function bestOption(season: SeriesSeason): SeriesQualityOption | null {
  if (season.options.length === 0) return null;
  return [...season.options].sort((a, b) => qualityScore(b) - qualityScore(a))[0];
}

function findMatch(
  seasons: SeriesSeason[],
  episodeUrl: string | null,
  folderUrl: string | null,
): { season: SeriesSeason; option: SeriesQualityOption } | null {
  for (const season of seasons) {
    for (const option of season.options) {
      if (optionMatches(option, episodeUrl, folderUrl)) {
        return { season, option };
      }
    }
  }
  return null;
}

export function nextSeasonQuality(
  seasons: SeriesSeason[],
  option: SeriesQualityOption,
): SeriesQualityOption | null {
  const folder = folderKey(option.folderUrl);
  const current = seasons.find((season) =>
    season.options.some((entry) => folderKey(entry.folderUrl) === folder),
  );
  if (!current) return null;
  const next = [...seasons]
    .filter((season) => season.season > current.season)
    .sort((a, b) => a.season - b.season)[0];
  if (!next) return null;
  return (
    next.options.find(
      (entry) => entry.edition === option.edition && entry.quality === option.quality,
    ) ?? null
  );
}

function sameOption(a: SeriesQualityOption, b: SeriesQualityOption): boolean {
  return (
    a.edition === b.edition &&
    a.quality === b.quality &&
    folderKey(a.folderUrl) === folderKey(b.folderUrl)
  );
}

export function useSeriesPicker(
  seasons: SeriesSeason[],
  activeEpisodeUrl: string | null,
  preferredFolderUrl: string | null,
) {
  const [seasonNumber, setSeasonNumber] = useState<number | null>(null);
  const [quality, setQuality] = useState<SeriesQualityOption | null>(null);
  const [episodes, setEpisodes] = useState<FolderEpisode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const cacheRef = useRef<Map<string, FolderEpisode[]>>(new Map());
  const pinned = useRef(false);
  const followedUrl = useRef<string | null>(null);

  const selectedSeason = useMemo(
    () => seasons.find((entry) => entry.season === seasonNumber) ?? null,
    [seasons, seasonNumber],
  );

  useEffect(() => {
    pinned.current = false;
  }, [seasons]);

  useEffect(() => {
    const urlMoved = activeEpisodeUrl !== followedUrl.current;
    if (pinned.current) {
      if (!urlMoved) return;
      const stays =
        quality != null &&
        optionMatches(quality, activeEpisodeUrl, preferredFolderUrl);
      followedUrl.current = activeEpisodeUrl;
      if (stays) return;
      pinned.current = false;
    } else {
      followedUrl.current = activeEpisodeUrl;
    }
    const match = findMatch(seasons, activeEpisodeUrl, preferredFolderUrl);
    const season = match?.season ?? seasons[0] ?? null;
    const option = match?.option ?? (season ? bestOption(season) : null);
    setSeasonNumber(season?.season ?? null);
    setQuality(option);
    setError(null);
    setReloadToken(0);
  }, [seasons, activeEpisodeUrl, preferredFolderUrl, quality]);

  useEffect(() => {
    if (!quality?.folderUrl) return;

    let cancelled = false;
    const folderUrl = quality.folderUrl;
    if (reloadToken === 0) {
      const stored = quality.episodes;
      const cached =
        stored && stored.length > 0 ? stored : cacheRef.current.get(folderUrl);
      if (cached && cached.length > 0) {
        cacheRef.current.set(folderUrl, cached);
        setEpisodes(cached);
        setError(null);
        setLoading(false);
        return;
      }
    } else {
      cacheRef.current.delete(folderUrl);
    }

    setLoading(true);
    setError(null);

    fetchFolderListing(folderUrl)
      .then((list) => {
        if (cancelled) return;
        cacheRef.current.set(folderUrl, list);
        setEpisodes(list);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const code = err instanceof Error ? err.message : 'UNKNOWN';
        setError(code);
        setEpisodes([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [quality, reloadToken]);

  useEffect(() => {
    if (!selectedSeason || !quality) return;
    let cancelled = false;
    const pending = selectedSeason.options.filter((option) => {
      if (sameOption(option, quality)) return false;
      if (option.episodes && option.episodes.length > 0) {
        cacheRef.current.set(option.folderUrl, option.episodes);
        return false;
      }
      return !cacheRef.current.has(option.folderUrl);
    });

    void (async () => {
      for (const option of pending) {
        if (cancelled) return;
        try {
          const list = await fetchFolderListing(option.folderUrl);
          if (!cancelled && list.length > 0) {
            cacheRef.current.set(option.folderUrl, list);
          }
        } catch {
          // The visible list already loaded. A later tap can retry this quality.
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedSeason, quality]);

  const selectSeason = (season: number) => {
    const nextSeason = seasons.find((entry) => entry.season === season);
    if (!nextSeason) return;
    pinned.current = true;
    const kept =
      quality == null
        ? null
        : nextSeason.options.find(
            (option) =>
              option.edition === quality.edition && option.quality === quality.quality,
          ) ?? null;
    setSeasonNumber(season);
    setQuality(kept ?? bestOption(nextSeason));
    setError(null);
    setReloadToken(0);
  };

  const selectQuality = (option: SeriesQualityOption) => {
    pinned.current = true;
    setQuality(option);
    setError(null);
    setReloadToken(0);
  };

  const retryEpisodes = () => {
    if (!quality) return;
    cacheRef.current.delete(quality.folderUrl);
    setReloadToken((value) => value + 1);
  };

  return {
    seasonNumber,
    selectedSeason,
    quality,
    episodes,
    loading,
    error,
    selectSeason,
    selectQuality,
    retryEpisodes,
  };
}
