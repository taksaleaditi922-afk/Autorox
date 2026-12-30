import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  Box, Card, CardContent, Typography, Grid, Table, TableHead, TableRow, TableCell, TableBody,
  TableContainer, Chip, TextField, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions,
  Button, Alert, InputAdornment, TablePagination,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import AddBusinessIcon from '@mui/icons-material/AddBusiness';
import GroupIcon from '@mui/icons-material/Group';
import CableIcon from '@mui/icons-material/Cable';
import { IconButton, Tooltip } from '@mui/material';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { showToast } from '../../redux/uiSlice';
import { useAppDispatch } from '../../store/hooks';
import useDebounce from '../../utils/useDebounce';
import { usePermissions } from '../../utils/permissions';
import WorkshopUsersDialog from './WorkshopUsersDialog';
import Integrations from '../Settings/Integrations';

const STATUSES = ['trialing', 'active', 'past_due', 'suspended', 'cancelled'];
const PLANS = [
  { id: 'trial', name: 'Free trial' },
  { id: 'starter', name: 'Starter' },
  { id: 'growth', name: 'Growth' },
  { id: 'pro', name: 'Pro' },
];
const STATUS_COLOR: Record<string, any> = {
  trialing: 'info', active: 'success', past_due: 'warning', suspended: 'error', cancelled: 'default',
};

const toDateInput = (value?: string | null) => (value ? new Date(value).toISOString().slice(0, 10) : '');
const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <Card>
      <CardContent sx={{ p: 2.25, '&:last-child': { pb: 2.25 } }}>
        <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>{label}</Typography>
        <Typography variant="h3" sx={{ mt: 0.5, color: tone || 'text.primary' }}>{value}</Typography>
      </CardContent>
    </Card>
  );
}

/** Operator console: every workshop on the platform, their plan, status and usage. */
export default function PlatformWorkshops() {
  const dispatch = useAppDispatch();
  const { canPlatform } = usePermissions();
  const canEdit = canPlatform('platform.workshops.edit');
  const [usersOf, setUsersOf] = useState<any>(null);
  const [params, setParams] = useSearchParams();
  const connectionsId = params.get('connections');
  const closeConnections = () => {
    const next = new URLSearchParams(params);
    ['connections', 'wc_connection', 'success', 'user_id'].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
  };
  const [stats, setStats] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [newWorkshop, setNewWorkshop] = useState({ workshopName: '', name: '', email: '', phone: '', password: '', plan: 'trial', status: 'trialing' });
  const debouncedSearch = useDebounce(search, 300);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.get('/platform/stats'),
      api.get('/platform/tenants', { params: { search: debouncedSearch || undefined, status: status || undefined, page: page + 1, limit: 25 } }),
    ])
      .then(([statsRes, listRes]) => {
        setStats(statsRes.data.data);
        setRows(listRes.data.data);
        setTotal(listRes.data.pagination.total);
        setError('');
      })
      .catch((err) => setError(errorText(err, 'Could not load workshops.')))
      .finally(() => setLoading(false));
  }, [debouncedSearch, status, page]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    try {
      await api.patch(`/platform/tenants/${editing.id}`, {
        status: editing.status,
        plan: editing.plan,
        trialEndsAt: editing.trialEndsAt || null,
        currentPeriodEnd: editing.currentPeriodEnd || null,
        notes: editing.notes,
        suspendedReason: editing.suspendedReason,
      });
      dispatch(showToast({ severity: 'success', message: `${editing.name} updated` }));
      setEditing(null);
      load();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not update the workshop.') }));
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/platform/tenants', newWorkshop);
      dispatch(showToast({ severity: 'success', message: `${newWorkshop.workshopName} created. Owner signs in with ${newWorkshop.email}.` }));
      setCreating(false);
      setNewWorkshop({ workshopName: '', name: '', email: '', phone: '', password: '', plan: 'trial', status: 'trialing' });
      load();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not create the workshop.') }));
    }
  };

  if (loading && !stats) return <Loader label="Loading platform…" />;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="h4">Workshops</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>Every workshop on the platform: plan, status, people and usage</Typography>
        </Box>
        {canEdit && <Button variant="contained" startIcon={<AddBusinessIcon />} onClick={() => setCreating(true)}>New workshop</Button>}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {stats && (
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={6} md={3}><Stat label="Workshops" value={stats.tenants} /></Grid>
          <Grid item xs={6} md={3}><Stat label="New in 30 days" value={stats.newTenants30d} /></Grid>
          <Grid item xs={6} md={3}><Stat label="Paying (active)" value={stats.byStatus?.active || 0} /></Grid>
          <Grid item xs={6} md={3}><Stat label="Job cards, 30 days" value={stats.jobCards30d} /></Grid>
          {stats.passwordRequests > 0 && (
            <Grid item xs={12}>
              <Alert severity="warning" action={<Button color="inherit" size="small" component={RouterLink} to="/platform/requests">Review</Button>}>
                {stats.passwordRequests} user(s) asked to reset a password.
              </Alert>
            </Grid>
          )}
        </Grid>
      )}

      <Card>
        <Box sx={{ display: 'flex', gap: 2, p: 2, flexWrap: 'wrap' }}>
          <TextField
            size="small" placeholder="Search name, email, phone, city" value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            sx={{ flex: 1, minWidth: 220 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
          />
          <TextField select size="small" label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} sx={{ minWidth: 160 }}>
            <MenuItem value="">All</MenuItem>
            {STATUSES.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </TextField>
        </Box>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Workshop</TableCell>
                <TableCell>Owner</TableCell>
                <TableCell>Plan</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Users</TableCell>
                <TableCell align="right">Job cards</TableCell>
                <TableCell>Last job card</TableCell>
                <TableCell>Signed up</TableCell>
                <TableCell align="right">People</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((t) => (
                <TableRow key={t.id} hover sx={{ cursor: canEdit ? 'pointer' : 'default' }} onClick={() => canEdit && setEditing({ ...t, trialEndsAt: toDateInput(t.trialEndsAt), currentPeriodEnd: toDateInput(t.currentPeriodEnd) })}>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="body2" fontWeight={700}>{t.name}</Typography>
                      {t.isPlatform && <Chip size="small" label="Platform team" color="primary" variant="outlined" />}
                    </Box>
                    <Typography variant="caption" color="text.secondary">{t.city || t.slug}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{t.contact?.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{t.contact?.email}{t.contact?.phone ? ` · ${t.contact.phone}` : ''}</Typography>
                  </TableCell>
                  <TableCell>{t.planName}</TableCell>
                  <TableCell><Chip size="small" label={t.status} color={STATUS_COLOR[t.status]} /></TableCell>
                  <TableCell align="right">{t.usage.users}</TableCell>
                  <TableCell align="right">{t.usage.jobCards}</TableCell>
                  <TableCell>{t.usage.lastJobCardAt ? new Date(t.usage.lastJobCardAt).toLocaleDateString() : '—'}</TableCell>
                  <TableCell>{new Date(t.createdAt).toLocaleDateString()}</TableCell>
                  <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                    <Tooltip title="People in this workshop">
                      <IconButton size="small" onClick={() => setUsersOf(t)}>
                        <GroupIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Connections: bookings pulled from other apps">
                      <IconButton size="small" onClick={() => setParams({ connections: t.id }, { replace: true })}>
                        <CableIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {t.usage.passwordRequests > 0 && <Chip size="small" color="warning" label={`${t.usage.passwordRequests} reset`} sx={{ ml: 0.5 }} />}
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length && (
                <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4, color: 'text.secondary' }}>No workshops match.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={25} rowsPerPageOptions={[25]} />
      </Card>

      <WorkshopUsersDialog workshop={usersOf} onClose={() => { setUsersOf(null); load(); }} />

      <Dialog open={!!connectionsId} onClose={closeConnections} fullWidth maxWidth="md">
        <DialogTitle>Connections · {rows.find((r) => r.id === connectionsId)?.name || 'Workshop'}</DialogTitle>
        <DialogContent dividers sx={{ bgcolor: 'background.default' }}>
          {connectionsId && <Integrations canEdit={canEdit} apiBase={`/platform/tenants/${connectionsId}`} />}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}><Button onClick={closeConnections}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={!!editing} onClose={() => setEditing(null)} fullWidth maxWidth="sm">
        <DialogTitle>{editing?.name}</DialogTitle>
        <DialogContent>
          {editing && (
            <Grid container spacing={2} sx={{ mt: 0 }}>
              <Grid item xs={6}>
                <TextField select fullWidth label="Status" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                  {STATUSES.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={6}>
                <TextField select fullWidth label="Plan" value={editing.plan} onChange={(e) => setEditing({ ...editing, plan: e.target.value })}>
                  {PLANS.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={6}>
                <TextField fullWidth type="date" label="Trial ends" InputLabelProps={{ shrink: true }} value={editing.trialEndsAt} onChange={(e) => setEditing({ ...editing, trialEndsAt: e.target.value })} />
              </Grid>
              <Grid item xs={6}>
                <TextField fullWidth type="date" label="Paid until" InputLabelProps={{ shrink: true }} value={editing.currentPeriodEnd} onChange={(e) => setEditing({ ...editing, currentPeriodEnd: e.target.value })} />
              </Grid>
              {editing.status === 'suspended' && (
                <Grid item xs={12}>
                  <TextField fullWidth label="Reason for suspension" value={editing.suspendedReason || ''} onChange={(e) => setEditing({ ...editing, suspendedReason: e.target.value })} />
                </Grid>
              )}
              <Grid item xs={12}>
                <TextField fullWidth multiline minRows={2} label="Internal notes (not shown to the workshop)" value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
              </Grid>
            </Grid>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEditing(null)} color="inherit">Cancel</Button>
          <Button variant="contained" onClick={save}>Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={creating} onClose={() => setCreating(false)} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={create}>
          <DialogTitle>New workshop</DialogTitle>
          <DialogContent>
            <Grid container spacing={2} sx={{ mt: 0 }}>
              <Grid item xs={12}><TextField fullWidth required label="Workshop name" value={newWorkshop.workshopName} onChange={(e) => setNewWorkshop({ ...newWorkshop, workshopName: e.target.value })} /></Grid>
              <Grid item xs={6}><TextField fullWidth required label="Owner name" value={newWorkshop.name} onChange={(e) => setNewWorkshop({ ...newWorkshop, name: e.target.value })} /></Grid>
              <Grid item xs={6}><TextField fullWidth label="Owner mobile" value={newWorkshop.phone} onChange={(e) => setNewWorkshop({ ...newWorkshop, phone: e.target.value })} /></Grid>
              <Grid item xs={6}><TextField fullWidth required type="email" label="Owner email" value={newWorkshop.email} onChange={(e) => setNewWorkshop({ ...newWorkshop, email: e.target.value })} /></Grid>
              <Grid item xs={6}><TextField fullWidth required label="Temporary password" value={newWorkshop.password} onChange={(e) => setNewWorkshop({ ...newWorkshop, password: e.target.value })} inputProps={{ minLength: 8 }} /></Grid>
              <Grid item xs={6}>
                <TextField select fullWidth label="Plan" value={newWorkshop.plan} onChange={(e) => setNewWorkshop({ ...newWorkshop, plan: e.target.value })}>
                  {PLANS.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={6}>
                <TextField select fullWidth label="Status" value={newWorkshop.status} onChange={(e) => setNewWorkshop({ ...newWorkshop, status: e.target.value })}>
                  {STATUSES.filter((s) => s !== 'suspended').map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
                </TextField>
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCreating(false)} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained">Create workshop</Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
