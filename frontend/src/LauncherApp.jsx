import { useCallback, useEffect, useRef, useState } from "react";
import NokiaLauncher from "@/components/NokiaLauncher";
import { getCachedInstalledApps, getInstalledApps, subscribeToInstalledAppsUpdates } from "@/lib/launcherApps";

const LauncherApp = () => {
  const [apps, setApps] = useState(() => getCachedInstalledApps());
  const activeRef = useRef(false);
  const refreshApps = useCallback(() => {
    // The facade coalesces requests; native package events invalidate the cache.
    getInstalledApps().then((next) => {
      if (activeRef.current) setApps(next);
    }).catch((error) => console.error("Error refreshing installed apps:", error));
  }, []);

  useEffect(() => {
    activeRef.current = true;
    const unsubscribe = subscribeToInstalledAppsUpdates(refreshApps);
    let active = true;
    getInstalledApps()
      .then((installedApps) => active && setApps(installedApps))
      .catch((error) => {
        console.error("Error loading installed apps:", error);
        if (active) setApps([]);
      });
    return () => {
      active = false;
      activeRef.current = false;
      unsubscribe();
    };
  }, [refreshApps]);

  // App.js mounts LauncherApp only for "/" (static pages are routed there), so no router is needed here.
  return <NokiaLauncher apps={apps} onDrawerOpen={refreshApps} />;
};

export default LauncherApp;
