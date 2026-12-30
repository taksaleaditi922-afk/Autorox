import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Card, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import KeyIcon from '@mui/icons-material/Key';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { usePermissions } from '../../utils/permissions';
import { formatDateTime } from '../../utils/format';
import TempPasswordDialog from './TempPasswordDialog';

/** Everyone who used "Forgot password" and has not reset yet. */
export default function PasswordRequests() {
  const dispatch = useAppDispatch();
  const { canPlatform } = usePermissions();
  const canStaff = canPlatform('platform.staff.edit');
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [temp, setTemp] = useState<null | { email: string; password: string }>(null);

  const load = useCallback(() => {
    api.get('/platform/password-requests')
      .then((res) => { setRows(res.data.data); setError(''); })
      .catch((err) => setError(err?.response?.data?.error || 'Could not load requests.'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const reset = async (u: any) => {
    try {
      const res = await api.post(`/platform/tenants/${u.workshop?.id || u.tenantId}/users/${u.id}/reset-password`, {});
      setTemp({ email: u.email, password: res.data.data.temporaryPassword });
      load();
      window.dispatchEvent(new Event('badges:refresh'));
    } catch (err: any) {
      dispatch(showToast({ severity: 'error', message: err?.response?.data?.error || 'Could not reset the password.' }));
    }
  };

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4">Password requests</Typography>
        <Typography color="text.secondary" sx={{ mt: 0.25 }}>
          People who asked to reset their password. The emailed link usually works; if they cannot get it, confirm who they are by phone, then give a temporary password.
        </Typography>
      </Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!rows ? <Loader label="Loading…" /> : (
        <Card>
          {rows.length === 0 ? (
            <Box className="empty-state"><Typography color="text.secondary">No open requests.</Typography></Box>
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow><TableCell>Person</TableCell><TableCell>Workshop</TableCell><TableCell>Role</TableCell><TableCell>Asked</TableCell><TableCell align="right" /></TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((u) => (
                    <TableRow key={u.id} hover>
                      <TableCell>
                        <Typography fontWeight={600} fontSize="0.9rem">{u.name || '—'}</Typography>
                        <Typography variant="caption" color="text.secondary">{u.email}</Typography>
                      </TableCell>
                      <TableCell>{u.workshop?.name || '—'}</TableCell>
                      <TableCell>{u.isPlatformAdmin ? `Platform ${u.platformRole}` : u.role}</TableCell>
                      <TableCell>{formatDateTime(u.passwordResetRequestedAt)}</TableCell>
                      <TableCell align="right">
                        {(!u.isPlatformAdmin || canStaff) && <Button size="small" startIcon={<KeyIcon />} onClick={() => reset(u)}>Temporary password</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Card>
      )}
      <TempPasswordDialog value={temp} onClose={() => setTemp(null)} />
    </Box>
  );
}
