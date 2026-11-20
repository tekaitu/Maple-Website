import {getGitHubRepoSlug} from '../config/site';

export interface GitHubReleaseAsset {
  id: number;
  name: string;
  browser_download_url: string;
  download_count: number;
  size: number;
}

export interface GitHubRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  html_url: string;
  prerelease: boolean;
  draft: boolean;
  assets: GitHubReleaseAsset[];
}

export interface GitHubRepoInfo {
  stargazers_count: number;
  forks_count: number;
  subscribers_count?: number;
  open_issues_count: number;
  html_url: string;
}

export interface CirrusGitHubData {
  repoSlug: string;
  repoUrl: string;
  stars: number;
  forks: number;
  totalDownloads: number;
  releases: GitHubRelease[];
  latestRelease: GitHubRelease | null;
  latestWindowsDownloadUrl: string | null;
  latestWindowsAssetName: string | null;
}

const FALLBACK_DIRECT_ASSET_URL =
  'https://github.com/tekaitu/Cirrus-Client/releases/download/v0.3.1/CirrusClient-windows-exe.zip';
const FALLBACK_DIRECT_ASSET_NAME = 'CirrusClient-windows-exe.zip';

let cachedPromise: Promise<CirrusGitHubData> | null = null;

export const findWindowsAsset = (
  assets: GitHubReleaseAsset[] | undefined,
): GitHubReleaseAsset | null => {
  if (!assets || assets.length === 0) return null;
  return (
    assets.find((asset) => /\.(exe|msi)$/i.test(asset.name)) ??
    assets.find((asset) => /\.zip$/i.test(asset.name)) ??
    assets[0]
  );
};

async function loadGitHubData(repoSlug: string): Promise<CirrusGitHubData> {
  const headers = {Accept: 'application/vnd.github+json'};
  const [repoRes, releasesRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${repoSlug}`, {headers}),
    fetch(`https://api.github.com/repos/${repoSlug}/releases?per_page=10`, {headers}),
  ]);

  if (!repoRes.ok && !releasesRes.ok) {
    throw new Error(`GitHub API returned ${releasesRes.status}`);
  }

  const repoInfo: GitHubRepoInfo | null = repoRes.ok ? await repoRes.json() : null;
  const rawReleases: GitHubRelease[] = releasesRes.ok ? await releasesRes.json() : [];
  const releases = rawReleases.filter((release) => !release.draft);

  const totalDownloads = releases.reduce(
    (sum, release) =>
      sum +
      (release.assets ?? []).reduce(
        (assetSum, asset) => assetSum + (asset.download_count ?? 0),
        0,
      ),
    0,
  );

  const latestRelease = releases[0] ?? null;
  const latestWithAsset = releases.find((release) => findWindowsAsset(release.assets) !== null);
  const windowsAsset = findWindowsAsset(latestWithAsset?.assets);

  return {
    repoSlug,
    repoUrl: repoInfo?.html_url ?? `https://github.com/${repoSlug}`,
    stars: repoInfo?.stargazers_count ?? 0,
    forks: repoInfo?.forks_count ?? 0,
    totalDownloads,
    releases,
    latestRelease,
    latestWindowsDownloadUrl: windowsAsset?.browser_download_url ?? null,
    latestWindowsAssetName: windowsAsset?.name ?? null,
  };
}

export function fetchCirrusGitHubData(options?: {
  force?: boolean;
  signal?: AbortSignal;
}): Promise<CirrusGitHubData> {
  const repoSlug = getGitHubRepoSlug();
  if (!repoSlug) {
    return Promise.reject(new Error('GitHub repository URL is not configured.'));
  }

  if (options?.force || !cachedPromise) {
    cachedPromise = loadGitHubData(repoSlug).catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }

  const signal = options?.signal;
  if (!signal) {
    return cachedPromise;
  }

  return new Promise<CirrusGitHubData>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, {once: true});

    cachedPromise!
      .then((data) => {
        signal.removeEventListener('abort', onAbort);
        if (!signal.aborted) resolve(data);
      })
      .catch((err) => {
        signal.removeEventListener('abort', onAbort);
        if (!signal.aborted) reject(err);
      });
  });
}

export function triggerDirectFileDownload(url: string, filename: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  anchor.className = 'hidden';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => anchor.remove(), 200);
}

export async function downloadLatestWindowsRelease(): Promise<{
  tag: string | null;
  fileName: string;
}> {
  try {
    const data = await fetchCirrusGitHubData();
    const downloadUrl = data.latestWindowsDownloadUrl ?? FALLBACK_DIRECT_ASSET_URL;
    const fileName = data.latestWindowsAssetName ?? FALLBACK_DIRECT_ASSET_NAME;
    triggerDirectFileDownload(downloadUrl, fileName);
    return {
      tag: data.latestRelease?.tag_name ?? null,
      fileName,
    };
  } catch {
    triggerDirectFileDownload(FALLBACK_DIRECT_ASSET_URL, FALLBACK_DIRECT_ASSET_NAME);
    return {
      tag: null,
      fileName: FALLBACK_DIRECT_ASSET_NAME,
    };
  }
}
