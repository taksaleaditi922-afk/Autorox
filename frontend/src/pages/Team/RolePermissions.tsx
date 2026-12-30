import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Card, Checkbox, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';

interface Module { key: string; label: string; actions: { key: string; label: string }[] }

/** Which role may do what. Admin always has everything, so a workshop cannot lock itself out. */
export default function RolePermissions({ canEdit }: { canEdit: boolean }) {
  const dispatch = useAppDispatch();
  const [modules, setModules] = useState<Module[]>([]);
  const [roles, setRoles] = useState<{ role: string; locked: boolean }[]>([]);
  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState<Record<string, string[]>>({});
  const [defaults, setDefaults] = useState<Record<string, string[]>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/users/permissions')
      .then((res) => {
        setModules(res.data.data.modules);
        setRoles(res.data.data.roles);
        setMatrix(res.data.data.matrix);
        setSaved(res.data.data.matrix);
        setDefaults(res.data.data.defaults);
      })
      .catch((err) => setError(err?.response?.data?.error || 'Could not load permissions.'));
  }, []);

  const dirty = useMemo(() => JSON.stringify(matrix) !== JSON.stringify(saved), [matrix, saved]);

  const toggle = (role: string, module: Module, action: string, on: boolean) => {
    setMatrix((current) => {
      const set = new Set(current[role] || []);
      const key = `${module.key}.${action}`;
      if (on) {
        set.add(key);
        if (action !== 'view') set.add(`${module.key}.view`); // anything more needs view
      } else {
        set.delete(key);
        if (action === 'view') module.actions.forEach((a) => set.delete(`${module.key}.${a.key}`));
      }
      return { ...current, [role]: Array.from(set) };
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const editable = Object.fromEntries(roles.filter((r) => !r.locked).map((r) => [r.role, matrix[r.role] || []]));
      const res = await api.put('/users/permissions', { matrix: editable });
      setMatrix(res.data.data.matrix);
      setSaved(res.data.data.matrix);
      dispatch(showToast({ severity: 'success', message: 'Permissions saved. People get them at their next page load.' }));
    } catch (err: any) {
      dispatch(showToast({ severity: 'error', message: err?.response?.data?.error || 'Could not save permissions.' }));
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = () => setMatrix((current) => {
    const next = { ...current };
    roles.filter((r) => !r.locked).forEach((r) => { next[r.role] = [...(defaults[r.role] || [])]; });
    return next;
  });

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!modules.length) return <Loader label="Loading permissions…" />;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 2, flexWrap: 'wrap' }}>
        <Typography color="text.secondary" sx={{ maxWidth: 640 }}>
          Tick what each role may do. Anything beyond viewing also turns on viewing. Admin always has every permission.
          {!canEdit && ' Only people who can manage the team can change this.'}
        </Typography>
        {canEdit && (
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button startIcon={<RestartAltIcon />} color="inherit" onClick={resetDefaults}>Defaults</Button>
            <Button variant="contained" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
          </Box>
        )}
      </Box>
      <Card>
        <TableContainer sx={{ maxHeight: '70vh' }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>Area</TableCell>
                <TableCell>Can</TableCell>
                {roles.map((r) => (
                  <TableCell key={r.role} align="center" sx={{ minWidth: 110 }}>
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                      {r.role}{r.locked && <Tooltip title="Admin always has every permission"><LockIcon sx={{ fontSize: 14 }} /></Tooltip>}
                    </Box>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {modules.map((module) => (
                <Fragment key={module.key}>
                  {module.actions.map((action, idx) => (
                    <TableRow key={`${module.key}.${action.key}`} hover>
                      {idx === 0 && (
                        <TableCell rowSpan={module.actions.length} sx={{ fontWeight: 700, verticalAlign: 'top', borderRight: '1px solid', borderColor: 'divider', bgcolor: '#fbfdff' }}>
                          {module.label}
                        </TableCell>
                      )}
                      <TableCell sx={{ color: 'text.secondary' }}>{action.label}</TableCell>
                      {roles.map((r) => {
                        const key = `${module.key}.${action.key}`;
                        const checked = (matrix[r.role] || []).includes(key);
                        return (
                          <TableCell key={r.role} align="center" padding="checkbox">
                            <Checkbox
                              size="small"
                              checked={r.locked || checked}
                              disabled={r.locked || !canEdit}
                              onChange={(e) => toggle(r.role, module, action.key, e.target.checked)}
                              inputProps={{ 'aria-label': `${r.role}: ${module.label} ${action.label}` }}
                            />
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>
    </Box>
  );
}
