import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_HOMEPAGE_CONFIG,
  type HomepageConfigDto,
} from '../../shared/homepageConfig';

interface HomepageConfigContextValue {
  config: HomepageConfigDto;
  isLoading: boolean;
  setConfigLocal: (next: HomepageConfigDto) => void;
  refreshHomepageConfig: () => Promise<void>;
}

const HomepageConfigContext = createContext<HomepageConfigContextValue>({
  config: DEFAULT_HOMEPAGE_CONFIG,
  isLoading: false,
  setConfigLocal: () => {},
  refreshHomepageConfig: async () => {},
});

export function HomepageConfigProvider({children}: {children: ReactNode}) {
  const [config, setConfig] = useState<HomepageConfigDto>(DEFAULT_HOMEPAGE_CONFIG);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshHomepageConfig = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/public/homepage-config', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const data = (await response.json()) as {config?: HomepageConfigDto};
      if (data?.config && data.config.visibility && data.config.copy) {
        setConfig(data.config);
      }
    } catch {
      // Keep safe defaults when offline or unreachable
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHomepageConfig();
  }, [refreshHomepageConfig]);

  const setConfigLocal = useCallback((next: HomepageConfigDto) => {
    setConfig(next);
  }, []);

  const value = useMemo(
    () => ({config, isLoading, setConfigLocal, refreshHomepageConfig}),
    [config, isLoading, setConfigLocal, refreshHomepageConfig],
  );

  return (
    <HomepageConfigContext.Provider value={value}>
      {children}
    </HomepageConfigContext.Provider>
  );
}

export function useHomepageConfig(): HomepageConfigContextValue {
  return useContext(HomepageConfigContext);
}
