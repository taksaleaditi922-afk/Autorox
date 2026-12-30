import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import BuildRoundedIcon from '@mui/icons-material/BuildRounded';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { PRODUCT_NAME } from '../../brand';
import { tokens } from '../../styles/theme';

const POINTS = [
  'Online bookings, job cards and estimates in one place',
  'Parts, stock and counter sales that stay in step',
  'Roles, permissions and a full audit trail',
];

/** Split sign-in layout: brand panel on the left, the form on the right. */
export default function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.05fr 1fr' }, bgcolor: '#fff' }}>
      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          flexDirection: 'column',
          justifyContent: 'space-between',
          p: 6,
          color: '#fff',
          background: tokens.navyGradient,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ position: 'absolute', width: 520, height: 520, borderRadius: '50%', right: -180, top: -160, background: 'radial-gradient(circle, rgba(255,255,255,.12), transparent 65%)' }} />
        <Box sx={{ position: 'absolute', width: 420, height: 420, borderRadius: '50%', left: -160, bottom: -140, background: 'radial-gradient(circle, rgba(198,83,0,.28), transparent 65%)' }} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, position: 'relative' }}>
          <Box sx={{ width: 44, height: 44, borderRadius: 3, bgcolor: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.22)', display: 'grid', placeItems: 'center' }}>
            <BuildRoundedIcon sx={{ color: '#fff' }} />
          </Box>
          <Typography sx={{ fontFamily: 'Manrope, sans-serif', fontWeight: 800, fontSize: '1.35rem', letterSpacing: '-0.02em' }}>{PRODUCT_NAME}</Typography>
        </Box>
        <Box sx={{ position: 'relative', maxWidth: 460 }}>
          <Typography sx={{ fontFamily: 'Manrope, sans-serif', fontWeight: 800, fontSize: '2.4rem', lineHeight: 1.15, letterSpacing: '-0.03em', mb: 2 }}>
            Run your workshop from one calm screen.
          </Typography>
          <Typography sx={{ opacity: 0.82, fontSize: '1.02rem', mb: 3.5 }}>
            From the first online booking to the final invoice, every car and every rupee in order.
          </Typography>
          {POINTS.map((point) => (
            <Box key={point} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 1.4 }}>
              <CheckCircleRoundedIcon sx={{ color: '#ffb37a', fontSize: 22 }} />
              <Typography sx={{ fontSize: '0.98rem', opacity: 0.92 }}>{point}</Typography>
            </Box>
          ))}
        </Box>
        <Typography sx={{ position: 'relative', opacity: 0.6, fontSize: '0.82rem' }}>© {new Date().getFullYear()} {PRODUCT_NAME}</Typography>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', p: { xs: 3, sm: 5 }, position: 'relative' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 36, height: 36, borderRadius: 2.5, background: tokens.primaryGradient, display: 'grid', placeItems: 'center' }}>
              <BuildRoundedIcon sx={{ color: '#fff', fontSize: 20 }} />
            </Box>
            <Typography sx={{ fontFamily: 'Manrope, sans-serif', fontWeight: 800, color: 'primary.main' }}>{PRODUCT_NAME}</Typography>
          </Box>
          <Box sx={{ ml: 'auto' }}><LanguageSwitcher /></Box>
        </Box>
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Box sx={{ width: '100%', maxWidth: 400 }} className="fade-in-up">
            <Typography variant="h4" sx={{ mb: 0.75 }}>{title}</Typography>
            {subtitle && <Typography color="text.secondary" sx={{ mb: 3.5 }}>{subtitle}</Typography>}
            {children}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
