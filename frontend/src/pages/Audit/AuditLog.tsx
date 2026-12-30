import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, Chip, Collapse, IconButton, InputAdornment, MenuItem, Table, TableBody, TableCell,
  TableContainer, TableHead, TablePagination, TableRow, TextField, Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import DownloadIcon from '@mui/icons-material/Download';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import api from '../../services/api';
import Loader from '../../components/Loader';
import useDebounce from '../../utils/useDebounce';
import { formatDateTime } from '../../utils/format';

const MODULES = [
  ['', 'All areas'], ['auth', 'Sign-ins & passwords'], ['bookings', 'Online bookings'], ['integration', 'Booking syncs'], ['integrations', 'Integration settings'],
  ['jobcards', 'Job cards'], ['estimates', 'Estimates'], ['sales', 'Counter sales'], ['customers', 'Customers'], ['vehicles', 'Vehicles'],
  ['products', 'Inventory items'], ['inventory', 'Inventory'], ['stock-transactions', 'Stock'], ['part-orders', 'Part orders'],
  ['settings', 'Settings'], ['users', 'Team & roles'], ['platform', 'Platform'],
];

const OUTCOME: Record<string, { label: string; color: 'success' | 'error' | 'warning' }> = {
  success: { label: 'Done', color: 'success' },
  denied: { label: 'Refused', color: 'error' },
  failed: { label: 'Failed', color: 'warning' },
};

function Row({ entry, showWorkshop, workshopName }: { entry: any; showWorkshop: boolean; workshopName?: string }) {
  const [open, setOpen] = useState(false);
  const outcome = OUTCOME[entry.outcome] || OUTCOME.success;
  const who = entry.actor?.name || entry.actor?.email || (entry.actor?.kind === 'anonymous' ? 'Someone (not signed in)' : entry.actor?.kind);
  const hasDetails = entry.details || entry.path || entry.userAgent;
  return (
    <>
      <TableRow hover sx={{ '& > td': { borderBottom: open ? 'none' : undefined } }}>
        <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary', fontSize: '0.84rem' }}>{formatDateTime(entry.at)}</TableCell>
        <TableCell>
          <Typography fontWeight={600} fontSize="0.88rem">{who}</Typography>
          <Typography variant="caption" color="text.secondary">{[entry.actor?.email !== who ? entry.actor?.email : '', entry.actor?.role].filter(Boolean).join(' · ')}</Typography>
        </TableCell>
        {showWorkshop && <TableCell sx={{ fontSize: '0.85rem' }}>{workshopName || (entry.tenantId ? '—' : 'Platform')}</TableCell>}
        <TableCell>
          <Typography fontSize="0.9rem">{entry.summary}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{entry.action}</Typography>
        </TableCell>
        <TableCell><Chip size="small" label={outcome.label} color={outcome.color} variant={entry.outcome === 'success' ? 'outlined' : 'filled'} /></TableCell>
        <TableCell sx={{ fontSize: '0.8rem', color: 'text.secondary', whiteSpace: 'nowrap' }}>{entry.ip || ''}</TableCell>
        <TableCell padding="checkbox">
          {hasDetails && <IconButton size="small" aria-label="Details" onClick={() => setOpen(!open)}>{open ? <KeyboardArrowUpIcon fontSize="small" /> : <KeyboardArrowDownIcon fontSize="small" />}</IconButton>}
        </TableCell>
      </TableRow>
      {hasDetails && (
        <TableRow>
          <TableCell colSpan={showWorkshop ? 7 : 6} sx={{ py: 0, bgcolor: '#f8fbfe' }}>
            <Collapse in={open} unmountOnExit>
              <Box sx={{ py: 1.5, fontSize: '0.8rem' }}>
                {entry.path && <Typography variant="caption" display="block" sx={{ fontFamily: 'monospace' }}>{entry.method} {entry.path}{entry.statusCode ? ` → ${entry.statusCode}` : ''}</Typography>}
                {entry.userAgent && <Typography variant="caption" display="block" color="text.secondary">{entry.userAgent}</Typography>}
                {entry.details && (
                  <Box component="pre" sx={{ m: 0, mt: 1, p: 1.25, bgcolor: '#fff', border: '1px solid', borderColor: 'divider', borderRadius: 2, overflowX: 'auto', fontSize: '0.75rem', maxHeight: 260 }}>
                    {JSON.stringify(entry.details, null, 2)}
                  </Box>
                )}
              </Box>
            </Collapse>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** Who did what, when. Workshops see their own log; platform staff see every workshop's. */
export default function AuditLog({ scope = 'workshop', embedded = false }: { scope?: 'workshop' | 'platform'; embedded?: boolean }) {
  const isPlatform = scope === 'platform';
  const endpoint = isPlatform ? '/platform/audit' : '/audit';
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounce(q, 300);
  const [module, setModule] = useState('');
  const [outcome, setOutcome] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [workshops, setWorkshops] = useState<any[]>([]);

  const params = {
    q: search || undefined,
    module: module || undefined,
    outcome: outcome || undefined,
    from: from ? new Date(`${from}T00:00:00+05:30`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59+05:30`).toISOString() : undefined,
    tenantId: isPlatform && tenantId ? tenantId : undefined,
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(endpoint, { params: { ...params, page: page + 1, limit: 50 } });
      setRows(res.data.data);
      setTotal(res.data.pagination.total);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load the audit log.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, page, search, module, outcome, from, to, tenantId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (isPlatform) api.get('/platform/tenants', { params: { limit: 100 } }).then((res) => setWorkshops(res.data.data)).catch(() => {});
  }, [isPlatform]);

  const names = new Map(workshops.map((w) => [String(w.id || w._id), w.name]));

  const exportCsv = async () => {
    const res = await api.get(`${endpoint}/export`, { params, responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Box>
      {!embedded && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, gap: 2, flexWrap: 'wrap' }}>
          <Box>
            <Typography variant="h4">Audit log</Typography>
            <Typography color="text.secondary" sx={{ mt: 0.25 }}>
              {isPlatform ? 'Every sign-in, change and refused action across all workshops.' : 'Every sign-in, change and refused action in your workshop. Kept for 400 days.'}
            </Typography>
          </Box>
          <Button variant="outlined" startIcon={<DownloadIcon />} onClick={exportCsv}>Export CSV</Button>
        </Box>
      )}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Card>
        <Box sx={{ p: 2, display: 'flex', gap: 1.5, flexWrap: 'wrap', borderBottom: '1px solid', borderColor: 'divider' }}>
          <TextField size="small" placeholder="Search who, what, IP…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} sx={{ flex: 1, minWidth: 200 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
          {isPlatform && (
            <TextField select size="small" label="Workshop" value={tenantId} onChange={(e) => { setTenantId(e.target.value); setPage(0); }} sx={{ minWidth: 180 }}>
              <MenuItem value="">All workshops</MenuItem>
              {workshops.map((w) => <MenuItem key={w.id || w._id} value={w.id || w._id}>{w.name}</MenuItem>)}
            </TextField>
          )}
          <TextField select size="small" label="Area" value={module} onChange={(e) => { setModule(e.target.value); setPage(0); }} sx={{ minWidth: 170 }}>
            {MODULES.map(([value, label]) => <MenuItem key={value || 'all'} value={value}>{label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Result" value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(0); }} sx={{ minWidth: 130 }}>
            <MenuItem value="">Any</MenuItem>
            <MenuItem value="success">Done</MenuItem>
            <MenuItem value="denied">Refused</MenuItem>
            <MenuItem value="failed">Failed</MenuItem>
          </TextField>
          <TextField size="small" type="date" label="From" InputLabelProps={{ shrink: true }} value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
          <TextField size="small" type="date" label="To" InputLabelProps={{ shrink: true }} value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} />
          {embedded && <Button variant="outlined" startIcon={<DownloadIcon />} onClick={exportCsv}>CSV</Button>}
        </Box>
        {loading && !rows.length ? <Loader label="Loading audit log…" /> : rows.length === 0 ? (
          <Box className="empty-state"><Typography color="text.secondary">No entries match.</Typography></Box>
        ) : (
          <>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>When</TableCell>
                    <TableCell>Who</TableCell>
                    {isPlatform && <TableCell>Workshop</TableCell>}
                    <TableCell>What</TableCell>
                    <TableCell>Result</TableCell>
                    <TableCell>IP</TableCell>
                    <TableCell padding="checkbox" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((entry) => <Row key={entry._id} entry={entry} showWorkshop={isPlatform} workshopName={names.get(String(entry.tenantId))} />)}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={50} rowsPerPageOptions={[50]} />
          </>
        )}
      </Card>
    </Box>
  );
}
