import { useCallback, useEffect, useState } from 'react';
import {
  Box, Card, Typography, Button, Table, TableHead, TableRow, TableCell, TableBody, TableContainer,
  Chip, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, Alert, IconButton,
  Tooltip, Select,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import KeyIcon from '@mui/icons-material/Key';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { showToast } from '../../redux/uiSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';

const ROLES = ['Admin', 'Service Manager', 'Service Advisor', 'Viewer'];

interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLogin: string | null;
}

const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

/** Staff logins for the signed-in workshop. Admins manage; managers can view. */
export default function Team() {
  const dispatch = useAppDispatch();
  const me = useAppSelector((state) => state.auth.user);
  const tenant = useAppSelector((state) => state.auth.tenant);
  const isAdmin = me?.role === 'Admin';
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'Service Advisor' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetFor, setResetFor] = useState<TeamUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    api.get('/users')
      .then((res) => { setUsers(res.data.data); setError(''); })
      .catch((err) => setError(errorText(err, 'Could not load your team.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const activeCount = users.filter((u) => u.isActive).length;
  const userLimit = tenant?.limits?.users;

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await api.post('/users', form);
      dispatch(showToast({ severity: 'success', message: `${form.name} can now sign in with ${form.email}` }));
      setAddOpen(false);
      setForm({ name: '', email: '', password: '', role: 'Service Advisor' });
      load();
    } catch (err) {
      setFormError(errorText(err, 'Could not add this user.'));
    } finally {
      setSaving(false);
    }
  };

  const update = async (user: TeamUser, changes: Partial<TeamUser>) => {
    try {
      await api.put(`/users/${user.id}`, changes);
      load();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not update this user.') }));
    }
  };

  const resetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetFor) return;
    try {
      await api.post(`/users/${resetFor.id}/reset-password`, { password: newPassword });
      dispatch(showToast({ severity: 'success', message: `Password reset for ${resetFor.email}` }));
      setResetFor(null);
      setNewPassword('');
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not reset the password.') }));
    }
  };

  if (loading && !users.length) return <Loader label="Loading team…" />;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="h5" fontWeight={700}>Team</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            People who can sign in to {tenant?.name || 'your workshop'}
            {userLimit != null && ` · ${activeCount} of ${userLimit} active users on your plan`}
          </Typography>
        </Box>
        {isAdmin && (
          <Button variant="contained" startIcon={<PersonAddIcon />} onClick={() => setAddOpen(true)}>Add user</Button>
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Last sign-in</TableCell>
                {isAdmin && <TableCell align="right">Actions</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((user) => {
                const isMe = user.id === me?.id;
                return (
                  <TableRow key={user.id} hover>
                    <TableCell sx={{ fontWeight: 600 }}>{user.name || '—'}{isMe && <Chip label="You" size="small" sx={{ ml: 1, height: 18 }} />}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      {isAdmin && !isMe ? (
                        <Select size="small" value={user.role} onChange={(e) => update(user, { role: e.target.value })} sx={{ minWidth: 160, fontSize: '0.8125rem' }}>
                          {ROLES.map((role) => <MenuItem key={role} value={role}>{role}</MenuItem>)}
                        </Select>
                      ) : user.role}
                    </TableCell>
                    <TableCell>
                      <Chip size="small" label={user.isActive ? 'Active' : 'Deactivated'} color={user.isActive ? 'success' : 'default'} variant={user.isActive ? 'filled' : 'outlined'} />
                    </TableCell>
                    <TableCell>{user.lastLogin ? new Date(user.lastLogin).toLocaleString() : 'Never'}</TableCell>
                    {isAdmin && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title="Reset password">
                          <IconButton size="small" onClick={() => { setResetFor(user); setNewPassword(''); }}><KeyIcon fontSize="small" /></IconButton>
                        </Tooltip>
                        {!isMe && (
                          <Button size="small" color={user.isActive ? 'error' : 'primary'} onClick={() => update(user, { isActive: !user.isActive })}>
                            {user.isActive ? 'Deactivate' : 'Activate'}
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

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={addUser}>
          <DialogTitle>Add a user</DialogTitle>
          <DialogContent>
            {formError && <Alert severity="error" sx={{ mb: 1.5 }}>{formError}</Alert>}
            <TextField label="Name" fullWidth required margin="dense" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <TextField label="Email (used to sign in)" type="email" fullWidth required margin="dense" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <TextField label="Temporary password" fullWidth required margin="dense" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} helperText="At least 8 characters. Share it with them; they can change it from the sign-in page." inputProps={{ minLength: 8 }} />
            <TextField select label="Role" fullWidth margin="dense" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((role) => <MenuItem key={role} value={role}>{role}</MenuItem>)}
            </TextField>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setAddOpen(false)} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving}>{saving ? 'Adding…' : 'Add user'}</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={!!resetFor} onClose={() => setResetFor(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={resetPassword}>
          <DialogTitle>Reset password</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Set a new password for {resetFor?.email}. They will be signed out everywhere.
            </Typography>
            <TextField label="New password" fullWidth required margin="dense" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} inputProps={{ minLength: 8 }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setResetFor(null)} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained">Reset password</Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
