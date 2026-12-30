import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Grid, MenuItem, Select, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import CheckIcon from '@mui/icons-material/Check';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { usePermissions } from '../../utils/permissions';
import { formatDateTime } from '../../utils/format';
import TempPasswordDialog from './TempPasswordDialog';

const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

/** The people who run the platform, and what each platform role may do. */
export default function PlatformStaff() {
  const dispatch = useAppDispatch();
  const { canPlatform, user: me } = usePermissions();
  const canEdit = canPlatform('platform.staff.edit');
  const [staff, setStaff] = useState<any[] | null>(null);
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', platformRole: 'support' });
  const [temp, setTemp] = useState<null | { email: string; password: string }>(null);

  const load = useCallback(() => {
    api.get('/platform/staff')
      .then((res) => { setStaff(res.data.data); setRoles(res.data.roles || []); setPermissions(res.data.permissions || []); setError(''); })
      .catch((err) => setError(errorText(err, 'Could not load platform staff.')));
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post('/platform/staff', form);
      setAdding(false);
      setTemp({ email: form.email, password: res.data.data.temporaryPassword });
      setForm({ name: '', email: '', platformRole: 'support' });
      load();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not add this person.') }));
    }
  };

  const update = async (user: any, changes: any) => {
    try {
      await api.patch(`/platform/staff/${user.id}`, changes);
      load();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not update.') }));
    }
  };

  if (!staff && !error) return <Loader label="Loading staff…" />;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h4">Platform staff</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>People who run the platform. They see the console only, never a workshop's screens.</Typography>
        </Box>
        {canEdit && <Button variant="contained" startIcon={<PersonAddIcon />} onClick={() => setAdding(true)}>Add staff</Button>}
      </Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Card sx={{ mb: 3 }}>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow><TableCell>Name</TableCell><TableCell>Role</TableCell><TableCell>Status</TableCell><TableCell>Last sign-in</TableCell>{canEdit && <TableCell align="right" />}</TableRow>
            </TableHead>
            <TableBody>
              {(staff || []).map((u) => {
                const isMe = u.id === me?.id;
                return (
                  <TableRow key={u.id} hover>
                    <TableCell>
                      <Typography fontWeight={600} fontSize="0.9rem">{u.name || '—'}{isMe && <Chip size="small" label="You" sx={{ ml: 1, height: 20 }} />}</Typography>
                      <Typography variant="caption" color="text.secondary">{u.email}</Typography>
                    </TableCell>
                    <TableCell>
                      {canEdit && !isMe ? (
                        <Select size="small" value={u.platformRole} onChange={(e) => update(u, { platformRole: e.target.value })} sx={{ minWidth: 140 }}>
                          {roles.map((r) => <MenuItem key={r.id} value={r.id}>{r.label}</MenuItem>)}
                        </Select>
                      ) : roles.find((r) => r.id === u.platformRole)?.label || u.platformRole}
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', gap: 0.5 }}>
                        <Chip size="small" label={u.isActive ? 'Active' : 'Removed'} color={u.isActive ? 'success' : 'default'} variant={u.isActive ? 'filled' : 'outlined'} />
                        {u.mustChangePassword && <Chip size="small" variant="outlined" label="Temporary password" />}
                      </Box>
                    </TableCell>
                    <TableCell>{u.lastLogin ? formatDateTime(u.lastLogin) : 'Never'}</TableCell>
                    {canEdit && (
                      <TableCell align="right">
                        {!isMe && (
                          <Button size="small" color={u.isActive ? 'error' : 'primary'} onClick={() => update(u, { isActive: !u.isActive })}>
                            {u.isActive ? 'Remove access' : 'Restore access'}
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Typography variant="h6" sx={{ mb: 1.5 }}>What each platform role can do</Typography>
      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow><TableCell>Permission</TableCell>{roles.map((r) => <TableCell key={r.id} align="center">{r.label}</TableCell>)}</TableRow>
            </TableHead>
            <TableBody>
              {permissions.map((p) => (
                <TableRow key={p.key}>
                  <TableCell>{p.label}</TableCell>
                  {roles.map((r) => <TableCell key={r.id} align="center">{r.permissions.includes(p.key) ? <CheckIcon fontSize="small" color="success" /> : <Typography color="text.disabled">—</Typography>}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Dialog open={adding} onClose={() => setAdding(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={add}>
          <DialogTitle>Add platform staff</DialogTitle>
          <DialogContent>
            <Grid container spacing={1.5} sx={{ mt: 0 }}>
              <Grid item xs={12}><TextField label="Name" required fullWidth value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Grid>
              <Grid item xs={12}><TextField label="Email" type="email" required fullWidth value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Grid>
              <Grid item xs={12}>
                <TextField select label="Platform role" fullWidth value={form.platformRole} onChange={(e) => setForm({ ...form, platformRole: e.target.value })}>
                  {roles.map((r) => <MenuItem key={r.id} value={r.id}>{r.label}</MenuItem>)}
                </TextField>
              </Grid>
            </Grid>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>A temporary password is made for them; they choose their own at first sign-in.</Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" variant="contained">Add</Button>
          </DialogActions>
        </Box>
      </Dialog>
      <TempPasswordDialog value={temp} onClose={() => setTemp(null)} />
    </Box>
  );
}
