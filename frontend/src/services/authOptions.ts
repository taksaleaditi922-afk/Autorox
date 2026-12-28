import { useEffect, useState } from 'react';
import api from './api';
import { SUPPORT_EMAIL } from '../brand';

export interface AuthOptions {
  signupEnabled: boolean;
  supportEmail: string;
}

let cached: Promise<AuthOptions> | null = null;

// Asked once per page load. If the server can't be reached, show signup as
// open: the server still refuses signups when they are switched off.
function loadAuthOptions(): Promise<AuthOptions> {
  if (!cached) {
    cached = api.get('/auth/options')
      .then((res) => ({
        signupEnabled: res.data?.data?.signupEnabled !== false,
        supportEmail: res.data?.data?.supportEmail || SUPPORT_EMAIL,
      }))
      .catch(() => {
        cached = null;
        return { signupEnabled: true, supportEmail: SUPPORT_EMAIL };
      });
  }
  return cached;
}

/** Public sign-in options; null until the server has answered. */
export function useAuthOptions(): AuthOptions | null {
  const [options, setOptions] = useState<AuthOptions | null>(null);
  useEffect(() => {
    let active = true;
    loadAuthOptions().then((o) => { if (active) setOptions(o); });
    return () => { active = false; };
  }, []);
  return options;
}
