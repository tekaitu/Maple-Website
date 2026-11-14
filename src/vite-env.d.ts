/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WINDOWS_DOWNLOAD_URL?: string;
  readonly VITE_GITHUB_RELEASES_URL?: string;
  readonly VITE_GITHUB_REPO_URL?: string;
  readonly VITE_DISCORD_INVITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
