import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, Link as RouterLink } from 'react-router-dom';
import {
  Alert, Box, Button, Card, Chip, CircularProgress, InputAdornment, Tab, Tabs, TextField, Typography,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TablePagination, Tooltip,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import SyncIcon from '@mui/icons-material/Sync';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { usePermissions } from '../../utils/permissions';
import { formatCurrency } from '../../utils/format';
import useDebounce from '../../utils/useDebounce';
import { BookingStatusChip, formatSlot, slotHint, timeAgo, vehicleLine } from './bookingUi';

const TABS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'new', label: 'New' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'converted', label: 'Job card made' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
];

/** Bookings from the workshop's booking website, worked like tickets. */
export default function Bookings() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { can } = usePermissions();
  const [status, setStatus] = useState('upcoming');
  const [q, setQ] = useState('');
  const query = useDebounce(q, 300);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connections, setConnections] = useState<any[] | null>(null);
  const [syncing, setSyncing] = useState(false);
  const autoSynced = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Upcoming: open bookings from today on, soonest first. Other tabs: latest appointment first.
      const params = status === 'upcoming'
        ? { status: 'new,confirmed', when: 'upcoming', sort: 'scheduled' }
        : { status: status || undefined, sort: 'recent' };
      const res = await api.get('/bookings', { params: { ...params, q: query || undefined, page: page + 1, limit: 25 } });
      setRows(res.data.data);
      setCounts(res.data.counts || {});
      setTotal(res.data.pagination.total);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load bookings.');
    } finally {
      setLoading(false);
    }
  }, [status, query, page]);

  const loadConnections = useCallback(() => {
    if (!can('settings.view')) return;
    api.get('/integrations/connections').then((res) => setConnections(res.data.data)).catch(() => setConnections([]));
  }, [can]);

  const sync = useCallback(async (force: boolean) => {
    setSyncing(true);
    try {
      const res = await api.post('/integrations/sync', { force });
      const results: any[] = res.data.data || [];
      const created = results.reduce((sum, r) => sum + (r.created || 0), 0);
      const failed = results.find((r) => r.status === 'failed');
      if (force) {
        if (failed) dispatch(showToast({ severity: 'error', message: failed.error || 'Sync failed' }));
        else if (!results.length) dispatch(showToast({ severity: 'info', message: 'No booking website is connected yet.' }));
        else if (results.every((r) => r.status === 'recent' || r.status === 'running')) dispatch(showToast({ severity: 'info', message: 'A sync just ran. Try again in a moment.' }));
        else dispatch(showToast({ severity: 'success', message: created ? `${created} new booking(s)` : 'Up to date' }));
      }
      if (created || force) { await load(); window.dispatchEvent(new Event('badges:refresh')); }
      loadConnections();
    } catch (err: any) {
      if (force) dispatch(showToast({ severity: 'error', message: err?.response?.data?.error || 'Sync failed' }));
    } finally {
      setSyncing(false);
    }
  }, [dispatch, load, loadConnections]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadConnections(); }, [loadConnections]);
  // Pull fresh bookings when the page opens (the server skips it if one ran in the last 5 minutes).
  useEffect(() => {
    if (autoSynced.current) return;
    autoSynced.current = true;
    sync(false);
  }, [sync]);

  const connected = connections?.filter((c) => c.enabled && c.status !== 'awaiting_approval' && c.status !== 'needs_secret') || [];
  const lastSync = connected.map((c) => c.lastSyncAt).filter(Boolean).sort().pop();
  const syncError = connected.find((c) => c.lastError);

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3, gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h4">Online bookings</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>
            {connected.length
              ? <>From {connected.map((c) => c.label).join(', ')} · synced {timeAgo(lastSync)}</>
              : 'Bookings from your website arrive here. Open one to update the vehicle and make a job card.'}
          </Typography>
        </Box>
        <Tooltip title="Pull new bookings now">
          <span>
            <Button variant="outlined" startIcon={syncing ? <CircularProgress size={16} /> : <SyncIcon />} onClick={() => sync(true)} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          </span>
        </Tooltip>
      </Box>

      {syncError && (
        <Alert severity="warning" sx={{ mb: 2 }} action={can('settings.edit') ? <Button color="inherit" size="small" component={RouterLink} to="/settings?tab=integrations">Fix</Button> : undefined}>
          {syncError.label}: {syncError.lastError}
        </Alert>
      )}
      {connections && !connected.length && can('settings.edit') && (
        <Alert severity="info" sx={{ mb: 2 }} action={<Button color="inherit" size="small" component={RouterLink} to="/settings?tab=integrations">Connect</Button>}>
          Connect GoCarClinic, a WooCommerce store or your own booking app in Settings → Integrations to receive bookings here.
        </Alert>
      )}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Card>
        <Box sx={{ px: 2, pt: 1, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', borderBottom: '1px solid', borderColor: 'divider' }}>
          <Tabs value={status} onChange={(_, value) => { setStatus(value); setPage(0); }} variant="scrollable" sx={{ flex: 1, minWidth: 0 }}>
            {TABS.map((tab) => (
              <Tab
                key={tab.value || 'all'}
                value={tab.value}
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    {tab.label}
                    {tab.value && counts[tab.value] > 0 && <Chip size="small" label={counts[tab.value]} color={tab.value === 'upcoming' ? 'primary' : 'default'} sx={{ height: 20 }} />}
                  </Box>
                }
              />
            ))}
          </Tabs>
          <TextField
            size="small" placeholder="Name, phone, reg no., order #" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }}
            sx={{ width: { xs: '100%', sm: 280 }, mb: { xs: 1, sm: 0 } }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
          />
        </Box>

        {loading && !rows.length ? <Loader label="Loading bookings…" /> : rows.length === 0 ? (
          <Box className="empty-state">
            <Box sx={{ width: 56, height: 56, borderRadius: '50%', bgcolor: '#edf5ff', display: 'grid', placeItems: 'center', mb: 1.5 }}>
              <EventAvailableIcon color="primary" />
            </Box>
            <Typography variant="h6">{q ? 'No bookings match your search' : status === 'upcoming' ? 'No upcoming bookings' : 'Nothing here'}</Typography>
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              {status === 'upcoming' && !q ? 'Open bookings from today onwards show up here. Older ones are under New and All.' : 'Try another tab or search.'}
            </Typography>
          </Box>
        ) : (
          <>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Appointment</TableCell>
                    <TableCell>Customer</TableCell>
                    <TableCell>Vehicle</TableCell>
                    <TableCell>Services</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((b) => {
                    const services = (b.items || []).map((i: any) => i.name).filter(Boolean);
                    return (
                      <TableRow key={b._id} hover onClick={() => navigate(`/bookings/${b._id}`)} sx={{ cursor: 'pointer' }}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Typography fontWeight={700} fontSize="0.9rem">{formatSlot(b.scheduledAt) || 'No time given'}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            #{b.externalNumber}{b.mode ? ` · ${b.mode}` : ''}{b.scheduledAt && ['new', 'confirmed'].includes(b.status) && new Date(b.scheduledAt).getTime() > Date.now() - 86400000 ? ` · ${slotHint(b.scheduledAt)}` : ''}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography fontWeight={600} fontSize="0.9rem">{b.customer?.name || '—'}</Typography>
                          <Typography variant="caption" color="text.secondary">{b.customer?.phone || 'No phone'}</Typography>
                        </TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                            <DirectionsCarIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                            <Typography fontSize="0.88rem">{vehicleLine(b.vehicle) || '—'}</Typography>
                          </Box>
                          {b.vehicle?.registrationNumber
                            ? <Chip size="small" label={b.vehicle.registrationNumber} sx={{ mt: 0.5, fontFamily: 'monospace', bgcolor: '#f0f5fb' }} />
                            : <Typography variant="caption" color="warning.main" fontWeight={700}>Reg. no. needed</Typography>}
                        </TableCell>
                        <TableCell sx={{ maxWidth: 260 }}>
                          <Typography fontSize="0.88rem" noWrap title={services.join(', ')}>{services.join(', ') || '—'}</Typography>
                          {(b.items || []).some((i: any) => i.kind === 'membership') && <Chip size="small" label="Membership" color="secondary" variant="outlined" sx={{ mt: 0.5 }} />}
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Typography fontWeight={700} fontSize="0.9rem">{formatCurrency(b.totals?.total || 0)}</Typography>
                          <Typography variant="caption" color={b.payment?.paid ? 'success.main' : 'text.secondary'}>{b.payment?.paid ? 'Paid' : b.payment?.title || ''}</Typography>
                        </TableCell>
                        <TableCell>
                          <BookingStatusChip status={b.status} />
                          {b.jobCardNumber && <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.5 }}>{b.jobCardNumber}</Typography>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={25} rowsPerPageOptions={[25]} />
          </>
        )}
      </Card>
    </Box>
  );
}
