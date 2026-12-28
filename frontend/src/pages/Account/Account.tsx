import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography, Grid, LinearProgress, Chip, Alert } from '@mui/material';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { setTenant } from '../../redux/authSlice';
import { SUPPORT_EMAIL } from '../../brand';

const STATUS_LABEL: Record<string, string> = {
  trialing: 'Free trial',
  active: 'Active',
  past_due: 'Payment due',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
};

function daysLeft(date?: string | null) {
  if (!date) return null;
  return Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <Box sx={{ mb: 2.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="body2" fontWeight={600}>{label}</Typography>
        <Typography variant="body2" color="text.secondary">{used}{limit != null ? ` of ${limit}` : ' · unlimited'}</Typography>
      </Box>
      {limit != null && <LinearProgress variant="determinate" value={pct} color={pct >= 90 ? 'error' : pct >= 75 ? 'warning' : 'primary'} sx={{ height: 8, borderRadius: 4 }} />}
    </Box>
  );
}

/** The workshop's own subscription: plan, trial, usage against limits. */
export default function Account() {
  const dispatch = useAppDispatch();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/account')
      .then((res) => {
        setData(res.data.data);
        localStorage.setItem('tenant', JSON.stringify(res.data.data.tenant));
        dispatch(setTenant(res.data.data.tenant));
      })
      .catch((err) => setError(err?.response?.data?.error || 'Could not load your plan.'));
  }, [dispatch]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Loader label="Loading plan…" />;

  const { tenant, usage } = data;
  const trialDays = tenant.status === 'trialing' ? daysLeft(tenant.trialEndsAt) : null;
  const support = data.support || SUPPORT_EMAIL;

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" fontWeight={700}>Plan &amp; usage</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{tenant.name}</Typography>
      </Box>

      {tenant.access === 'read_only' && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Your {tenant.status === 'trialing' ? 'trial' : 'subscription'} has ended. You can still view and print everything; renew to make changes.
        </Alert>
      )}

      <Grid container spacing={2.5}>
        <Grid item xs={12} md={5}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="overline" color="text.secondary">Current plan</Typography>
              <Typography variant="h4" fontWeight={800} sx={{ my: 0.5 }}>{tenant.planName}</Typography>
              <Chip size="small" label={STATUS_LABEL[tenant.status] || tenant.status} color={tenant.access === 'full' ? 'success' : 'warning'} />
              {trialDays != null && (
                <Typography variant="body2" sx={{ mt: 2 }}>
                  {trialDays > 0 ? `${trialDays} day${trialDays === 1 ? '' : 's'} left in your free trial.` : 'Your free trial has ended.'}
                </Typography>
              )}
              {tenant.currentPeriodEnd && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Renews on {new Date(tenant.currentPeriodEnd).toLocaleDateString()}
                </Typography>
              )}
              <Typography variant="body2" color="text.secondary" sx={{ mt: 2.5 }}>
                To upgrade or renew, contact {support ? <a href={`mailto:${support}`}>{support}</a> : 'support'}.
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} md={7}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="overline" color="text.secondary">Usage</Typography>
              <Box sx={{ mt: 1.5 }}>
                <UsageBar label="Active users" used={usage.users} limit={tenant.limits.users} />
                <UsageBar label="Job cards this month" used={usage.jobCardsThisMonth} limit={tenant.limits.jobCardsPerMonth} />
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
}
