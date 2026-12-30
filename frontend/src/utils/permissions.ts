import { useMemo } from 'react';
import { useAppSelector } from '../store/hooks';

/**
 * What the signed-in user may do, from the permission list the server sends
 * with the session. The server enforces every rule; this only hides what
 * would be refused anyway.
 */
export function usePermissions() {
  const user = useAppSelector((state) => state.auth.user);
  return useMemo(() => {
    const list: string[] | undefined = Array.isArray(user?.permissions) ? user.permissions : undefined;
    const set = new Set(list || []);
    const platform: string[] = Array.isArray(user?.platformPermissions) ? user.platformPermissions : [];
    return {
      user,
      isPlatform: Boolean(user?.isPlatformAdmin),
      platformRole: user?.platformRole || (user?.isPlatformAdmin ? 'owner' : null),
      /** Sessions from before permissions existed fall back to role defaults until /auth/me refreshes them. */
      can: (key: string) => (list ? set.has(key) : user?.role === 'Admin' || key.endsWith('.view')),
      canPlatform: (key: string) => platform.includes(key) || (Boolean(user?.isPlatformAdmin) && !user?.platformPermissions),
    };
  }, [user]);
}

export default usePermissions;
