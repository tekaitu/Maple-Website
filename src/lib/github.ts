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
}

let cachedPromise: Promise<CirrusGitHubData> | null = null;

async function loadGitHubData(repoSlug: string, signal?: AbortSignal): Promise<CirrusGitHubData> {
  const headers = {Accept: 'application/vnd.github+json'};
  const [repoRes, releasesRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${repoSlug}`, {signal, headers}),
    fetch(`https://api.github.com/repos/${repoSlug}/releases?per_page=10`, {signal, headers}),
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
  const windowsAsset = latestRelease?.assets?.find((asset) =>
    /\.(exe|msi|zip)$/i.test(asset.name),
  );

  return {
    repoSlug,
    repoUrl: repoInfo?.html_url ?? `https://github.com/${repoSlug}`,
    stars: repoInfo?.stargazers_count ?? 0,
    forks: repoInfo?.forks_count ?? 0,
    totalDownloads,
    releases,
    latestRelease,
    latestWindowsDownloadUrl: windowsAsset?.browser_download_url ?? null,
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
    cachedPromise = loadGitHubData(repoSlug, options?.signal).catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }

  return cachedPromise;
}
