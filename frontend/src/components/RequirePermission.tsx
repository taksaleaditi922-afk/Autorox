import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Box, Card, Typography } from '@mui/material';
import LockPersonOutlinedIcon from '@mui/icons-material/LockPersonOutlined';
import { usePermissions } from '../utils/permissions';

/** Shows the page only to people whose role allows it (`perm` may list alternatives: 'a|b'). Platform staff go to the console. */
export default function RequirePermission({ perm, platform, children }: { perm?: string; platform?: string; children: ReactNode }) {
  const { can, canPlatform, isPlatform, user } = usePermissions();
  if (platform) {
    if (!canPlatform(platform)) return <NoAccess text="Your platform role does not include this page." />;
    return <>{children}</>;
  }
  // Platform staff run the platform, not a workshop.
  if (isPlatform) return <Navigate to="/platform" replace />;
  if (perm && !perm.split('|').some((key) => can(key))) return <NoAccess text={`Your role (${user?.role || 'none'}) does not include this page. Ask your workshop admin if you need it.`} />;
  return <>{children}</>;
}

function NoAccess({ text }: { text: string }) {
  return (
    <Card sx={{ p: 5, textAlign: 'center', maxWidth: 560, mx: 'auto', mt: 4 }}>
      <Box sx={{ width: 56, height: 56, borderRadius: '50%', bgcolor: 'primary.50', display: 'grid', placeItems: 'center', mx: 'auto', mb: 2, background: '#edf5ff' }}>
        <LockPersonOutlinedIcon color="primary" />
      </Box>
      <Typography variant="h5" sx={{ mb: 1 }}>No access</Typography>
      <Typography color="text.secondary">{text}</Typography>
    </Card>
  );
}
