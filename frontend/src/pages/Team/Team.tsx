import { useCallback, useEffect, useState } from 'react';
import {
  Box, Card, Typography, Button, Table, TableHead, TableRow, TableCell, TableBody, TableContainer,
  Chip, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, Alert, IconButton,
  Tooltip, Select, Tabs, Tab, FormControlLabel, Switch,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import KeyIcon from '@mui/icons-material/Key';
import LogoutIcon from '@mui/icons-material/Logout';
import LockResetIcon from '@mui/icons-material/LockReset';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { showToast } from '../../redux/uiSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { usePermissions } from '../../utils/permissions';
import { formatDateTime } from '../../utils/format';
import RolePermissions from './RolePermissions';

const ROLES = ['Admin', 'Service Manager', 'Service Advisor', 'Viewer'];

interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLogin: string | null;
  mustChangePassword?: boolean;
  passwordResetRequestedAt?: string | null;
}

const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

/** A readable temporary password, e.g. "Kite-7429-Moss". */
function suggestPassword() {
  const words = ['Kite', 'Moss', 'Lime', 'Reef', 'Dune', 'Fern', 'Opal', 'Jade', 'Wave', 'Pine', 'Sand', 'Bolt'];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  const digits = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
  return `${pick()}-${digits}-${pick()}`;
}

/** Staff logins and what each role may do. */
export default function Team() {
  const dispatch = useAppDispatch();
  const me = useAppSelector((state) => state.auth.user);
  const tenant = useAppSelector((state) => state.auth.tenant);
  const { can } = usePermissions();
  const canManage = can('team.edit');
  const [tab, setTab] = useState(0);
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'Service Advisor' });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetFor, setResetFor] = useState<TeamUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [temporary, setTemporary] = useState(true);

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
  const requests = users.filter((u) => u.isActive && u.passwordResetRequestedAt);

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

  const openReset = (user: TeamUser) => {
    setResetFor(user);
    setNewPassword(suggestPassword());
    setTemporary(true);
  };

  const resetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetFor) return;
    try {
      const res = await api.post(`/users/${resetFor.id}/reset-password`, { password: newPassword, temporary });
      dispatch(showToast({ severity: 'success', message: res.data?.message || `Password reset for ${resetFor.email}` }));
      setResetFor(null);
      setNewPassword('');
      load();
      window.dispatchEvent(new Event('badges:refresh'));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not reset the password.') }));
    }
  };

  const signOut = async (user: TeamUser) => {
    try {
      await api.post(`/users/${user.id}/sign-out`);
      dispatch(showToast({ severity: 'success', message: `${user.name || user.email} was signed out on every device.` }));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not sign this user out.') }));
    }
  };

  if (loading && !users.length) return <Loader label="Loading team…" />;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="h4">Team & roles</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>
            People who can sign in to {tenant?.name || 'your workshop'}
            {userLimit != null && ` · ${activeCount} of ${userLimit} active users on your plan`}
          </Typography>
        </Box>
        {canManage && tab === 0 && (
          <Button variant="contained" startIcon={<PersonAddIcon />} onClick={() => { setForm({ name: '', email: '', password: suggestPassword(), role: 'Service Advisor' }); setAddOpen(true); }}>Add user</Button>
        )}
      </Box>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label="People" />
        <Tab label="Roles & permissions" />
      </Tabs>

      {tab === 1 ? <RolePermissions canEdit={canManage} /> : (
        <>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {canManage && requests.length > 0 && (
            <Alert severity="warning" icon={<LockResetIcon />} sx={{ mb: 2 }}>
              {requests.length === 1 ? `${requests[0].name || requests[0].email} asked` : `${requests.length} people asked`} to reset a password.
              {' '}If the email link did not reach them, use the key button to give a temporary password.
            </Alert>
          )}

          <Card>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Last sign-in</TableCell>
                    {canManage && <TableCell align="right">Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {users.map((user) => {
                    const isMe = user.id === me?.id;
                    return (
                      <TableRow key={user.id} hover>
                        <TableCell sx={{ fontWeight: 600 }}>
                          {user.name || '—'}
                          {isMe && <Chip label="You" size="small" sx={{ ml: 1, height: 20 }} />}
                        </TableCell>
                        <TableCell>{user.email}</TableCell>
                        <TableCell>
                          {canManage && !isMe ? (
                            <Select size="small" value={user.role} onChange={(e) => update(user, { role: e.target.value })} sx={{ minWidth: 170 }}>
                              {ROLES.map((role) => <MenuItem key={role} value={role}>{role}</MenuItem>)}
                            </Select>
                          ) : user.role}
                        </TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                            <Chip size="small" label={user.isActive ? 'Active' : 'Deactivated'} color={user.isActive ? 'success' : 'default'} variant={user.isActive ? 'filled' : 'outlined'} />
                            {user.isActive && user.passwordResetRequestedAt && (
                              <Tooltip title={`Asked ${formatDateTime(user.passwordResetRequestedAt)}`}><Chip size="small" color="warning" label="Reset requested" /></Tooltip>
                            )}
                            {user.mustChangePassword && <Chip size="small" variant="outlined" label="Temporary password" />}
                          </Box>
                        </TableCell>
                        <TableCell>{user.lastLogin ? formatDateTime(user.lastLogin) : 'Never'}</TableCell>
                        {canManage && (
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            {!isMe && (
                              <>
                                <Tooltip title="Give a temporary password">
                                  <IconButton size="small" onClick={() => openReset(user)}><KeyIcon fontSize="small" /></IconButton>
                                </Tooltip>
                                <Tooltip title="Sign out on every device">
                                  <IconButton size="small" onClick={() => signOut(user)}><LogoutIcon fontSize="small" /></IconButton>
                                </Tooltip>
                                <Button size="small" color={user.isActive ? 'error' : 'primary'} onClick={() => update(user, { isActive: !user.isActive })}>
                                  {user.isActive ? 'Deactivate' : 'Activate'}
                                </Button>
                              </>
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
        </>
      )}

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={addUser}>
          <DialogTitle>Add a user</DialogTitle>
          <DialogContent>
            {formError && <Alert severity="error" sx={{ mb: 1.5 }}>{formError}</Alert>}
            <TextField label="Name" fullWidth required margin="dense" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <TextField label="Email (used to sign in)" type="email" fullWidth required margin="dense" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <TextField label="Temporary password" fullWidth required margin="dense" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} helperText="At least 8 characters. Share it with them; they can change it from the sign-in page." inputProps={{ minLength: 8 }} />
            <TextField select label="Role" fullWidth margin="dense" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} helperText="See what each role can do under Roles & permissions.">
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
              New password for <b>{resetFor?.email}</b>. They are signed out everywhere; give them this password in person or by phone.
            </Typography>
            <TextField label="New password" fullWidth required margin="dense" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} inputProps={{ minLength: 8 }} />
            <FormControlLabel control={<Switch checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />} label="They must choose their own password when they sign in" />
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
