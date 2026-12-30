import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import KeyIcon from '@mui/icons-material/Key';
import LogoutIcon from '@mui/icons-material/Logout';
import api from '../../services/api';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { usePermissions } from '../../utils/permissions';
import { formatDateTime } from '../../utils/format';
import TempPasswordDialog from './TempPasswordDialog';

const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

/** People in one workshop, for support: temporary passwords and signing everyone out. */
export default function WorkshopUsersDialog({ workshop, onClose }: { workshop: any; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const { canPlatform, user: me } = usePermissions();
  const canHelp = canPlatform('platform.users.edit');
  const canStaff = canPlatform('platform.staff.edit');
  const [users, setUsers] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [temp, setTemp] = useState<null | { email: string; password: string }>(null);

  const load = useCallback(() => {
    if (!workshop) return;
    api.get(`/platform/tenants/${workshop.id}/users`)
      .then((res) => { setUsers(res.data.data); setError(''); })
      .catch((err) => setError(errorText(err, 'Could not load the people in this workshop.')));
  }, [workshop]);
  useEffect(() => { setUsers([]); load(); }, [load]);

  const reset = async (user: any) => {
    try {
      const res = await api.post(`/platform/tenants/${workshop.id}/users/${user.id}/reset-password`, {});
      setTemp({ email: user.email, password: res.data.data.temporaryPassword });
      load();
      window.dispatchEvent(new Event('badges:refresh'));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not reset the password.') }));
    }
  };

  const signOutAll = async () => {
    if (!window.confirm(`Sign out everyone in ${workshop.name}? They will need to sign in again.`)) return;
    try {
      const res = await api.post(`/platform/tenants/${workshop.id}/sign-out`);
      dispatch(showToast({ severity: 'success', message: res.data.message }));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not sign them out.') }));
    }
  };

  return (
    <>
      <Dialog open={!!workshop} onClose={onClose} fullWidth maxWidth="md">
        <DialogTitle>People in {workshop?.name}</DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Last sign-in</TableCell>
                {canHelp && <TableCell align="right" />}
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((u) => {
                const blocked = u.isPlatformAdmin && !canStaff;
                return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <Typography fontWeight={600} fontSize="0.9rem">{u.name || '—'}</Typography>
                      <Typography variant="caption" color="text.secondary">{u.email}</Typography>
                    </TableCell>
                    <TableCell>{u.isPlatformAdmin ? `Platform ${u.platformRole}` : u.role}</TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                        <Chip size="small" label={u.isActive ? 'Active' : 'Deactivated'} color={u.isActive ? 'success' : 'default'} variant={u.isActive ? 'filled' : 'outlined'} />
                        {u.isActive && u.passwordResetRequestedAt && <Chip size="small" color="warning" label="Reset requested" />}
                        {u.mustChangePassword && <Chip size="small" variant="outlined" label="Temporary password" />}
                      </Box>
                    </TableCell>
                    <TableCell>{u.lastLogin ? formatDateTime(u.lastLogin) : 'Never'}</TableCell>
                    {canHelp && (
                      <TableCell align="right">
                        {u.id !== me?.id && !blocked && u.isActive && (
                          <Button size="small" startIcon={<KeyIcon />} onClick={() => reset(u)}>Temporary password</Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
          {canHelp && !workshop?.isPlatform ? <Button color="error" startIcon={<LogoutIcon />} onClick={signOutAll}>Sign out everyone</Button> : <span />}
          <Button variant="contained" onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>
      <TempPasswordDialog value={temp} onClose={() => setTemp(null)} />
    </>
  );
}
