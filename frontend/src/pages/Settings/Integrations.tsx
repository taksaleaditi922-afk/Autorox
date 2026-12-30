import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Collapse, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControlLabel, Grid, IconButton, MenuItem, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';
import AddIcon from '@mui/icons-material/Add';
import LinkIcon from '@mui/icons-material/Link';
import StorefrontIcon from '@mui/icons-material/Storefront';
import ApiIcon from '@mui/icons-material/Api';
import RssFeedIcon from '@mui/icons-material/RssFeed';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { formatDateTime } from '../../utils/format';
import { timeAgo } from '../Bookings/bookingUi';

const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;
const toDate = (value?: string | null) => (value ? new Date(value).toISOString().slice(0, 10) : '');
const fromDate = (value: string) => (value ? new Date(`${value}T00:00:00+05:30`).toISOString() : null);

const WOO_STATUSES = ['processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed', 'pending', 'checkout-draft'];
const WOO_DEFAULT = WOO_STATUSES.slice(0, 6);
const ORDER_FIELDS = [
  'id', 'status', 'modifiedAt', 'number', 'createdAt', 'url', 'booking.dateTime', 'booking.mode',
  'customer.name', 'customer.phone', 'customer.email', 'customer.address', 'customer.city', 'customer.state', 'customer.pincode',
  'location.address', 'location.details', 'location.lat', 'location.lng',
  'vehicle.registrationNumber', 'vehicle.make', 'vehicle.model', 'vehicle.fuelType', 'vehicle.year', 'vehicle.label',
  'totals.total', 'totals.currency', 'totals.discount', 'totals.tax', 'payment.method', 'payment.title', 'payment.paid', 'note',
];
const REQUIRED = new Set(['id', 'status', 'customer.name', 'customer.phone']);

const STATUS_CHIP: Record<string, { label: string; color: 'success' | 'warning' | 'default' | 'info' | 'error' }> = {
  ok: { label: 'Connected', color: 'success' },
  pending: { label: 'Waiting for first sync', color: 'info' },
  error: { label: 'Needs attention', color: 'warning' },
  paused: { label: 'Paused', color: 'default' },
  awaiting_approval: { label: 'Waiting for approval', color: 'warning' },
  needs_secret: { label: 'Sign-in needed', color: 'warning' },
};

const TypeIcon = ({ type }: { type: string }) => {
  const Icon = type === 'woocommerce' ? StorefrontIcon : type === 'rest' ? ApiIcon : type === 'feed' ? RssFeedIcon : LinkIcon;
  return <Box sx={{ width: 44, height: 44, borderRadius: 3, bgcolor: '#edf5ff', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon color="primary" /></Box>;
};

const typeName = (conn: any) => (conn.type === 'woocommerce' ? 'WooCommerce' : conn.type === 'feed' ? 'Booking feed' : 'REST API');

// --- Preview ---------------------------------------------------------------------

function PreviewResult({ result }: { result: any }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!result) return null;
  const records = result.data?.records || [];
  return (
    <Box sx={{ mt: 2 }}>
      <Alert severity={!result.data?.ok ? 'error' : result.data?.missingCount ? 'warning' : 'success'}>{result.message}</Alert>
      {result.data?.requestUrl && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, wordBreak: 'break-all' }}>Asked: {result.data.requestUrl}</Typography>}
      {records.length > 0 && (
        <Table size="small" sx={{ mt: 1 }}>
          <TableHead>
            <TableRow><TableCell>Id</TableCell><TableCell>Status</TableCell><TableCell>Customer</TableCell><TableCell>Slot</TableCell><TableCell>Check</TableCell><TableCell /></TableRow>
          </TableHead>
          <TableBody>
            {records.map((r: any, i: number) => (
              <Fragment key={i}>
                <TableRow hover>
                  <TableCell>{r.order?.number || r.order?.id || '—'}</TableCell>
                  <TableCell>{r.order?.status || '—'}</TableCell>
                  <TableCell>{[r.order?.customer?.name, r.order?.customer?.phone].filter(Boolean).join(' · ') || '—'}</TableCell>
                  <TableCell>{r.order?.booking?.dateTime ? formatDateTime(r.order.booking.dateTime) : r.order?.booking?.raw || '—'}</TableCell>
                  <TableCell>
                    {r.skip ? <Chip size="small" label={`Left out: ${r.skip}`} />
                      : r.missing?.length ? <Chip size="small" color="error" label={`Missing ${r.missing.join(', ')}`} />
                        : <Chip size="small" color="success" label="Ready" />}
                  </TableCell>
                  <TableCell padding="checkbox">
                    <IconButton size="small" onClick={() => setOpen(open === i ? null : i)}>{open === i ? <ExpandLessIcon /> : <ExpandMoreIcon />}</IconButton>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={6} sx={{ p: 0, borderBottom: open === i ? undefined : 'none' }}>
                    <Collapse in={open === i} unmountOnExit>
                      <Grid container spacing={1} sx={{ p: 1.5 }}>
                        <Grid item xs={12} md={6}>
                          <Typography variant="caption" fontWeight={700}>As the app sent it</Typography>
                          <Box component="pre" sx={{ m: 0, p: 1, bgcolor: '#f7fafd', borderRadius: 1, fontSize: 11, maxHeight: 320, overflow: 'auto' }}>{JSON.stringify(r.raw, null, 2)}</Box>
                        </Grid>
                        <Grid item xs={12} md={6}>
                          <Typography variant="caption" fontWeight={700}>As GarageBabu reads it</Typography>
                          <Box component="pre" sx={{ m: 0, p: 1, bgcolor: '#f3fbf5', borderRadius: 1, fontSize: 11, maxHeight: 320, overflow: 'auto' }}>{JSON.stringify(r.order, null, 2)}</Box>
                        </Grid>
                      </Grid>
                    </Collapse>
                  </TableCell>
                </TableRow>
              </Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

// --- WooCommerce how-to ------------------------------------------------------------

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.5 } }}>
      {items.map((item, i) => <li key={i}><Typography variant="body2">{item}</Typography></li>)}
    </Box>
  );
}

/** Step-by-step help for connecting a WooCommerce store, shown inside the editor. */
function WooGuide({ defaultOpen }: { defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, bgcolor: '#f7fafd', mb: 1.5 }}>
      <Button fullWidth onClick={() => setOpen(!open)} startIcon={<HelpOutlineIcon />} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ justifyContent: 'flex-start', px: 1.75, py: 1, '& .MuiButton-endIcon': { ml: 'auto' } }}>
        How to connect
      </Button>
      <Collapse in={open}>
        <Box sx={{ px: 2, pb: 2, display: 'grid', gap: 1.75 }}>
          <Box>
            <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>Way 1: approve in WooCommerce (easiest)</Typography>
            <Steps items={[
              <>Enter the store link above and press <b>Save</b>.</>,
              <>On the connection card, press <b>Approve in WooCommerce</b>.</>,
              <>Log in to the store's WordPress admin if asked.</>,
              <>Press <b>Approve</b>. You come back here and the first sync starts.</>,
            ]} />
          </Box>
          <Box>
            <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>Way 2: make a key yourself and paste it</Typography>
            <Steps items={[
              <>In WordPress admin, open <b>WooCommerce → Settings → Advanced → REST API</b>.</>,
              <>Press <b>Add key</b>. Description: <b>GarageBabu</b>. Permissions: <b>Read</b>.</>,
              <>Press <b>Generate API key</b>.</>,
              <>Copy the <b>Consumer key</b> (ck_…) and <b>Consumer secret</b> (cs_…) into the fields below, then <b>Save</b>. The secret is shown only once in WooCommerce.</>,
            ]} />
          </Box>
          <Box>
            <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>Needed on the store</Typography>
            <Typography variant="body2">The site opens with <b>https://</b>, and WordPress <b>Settings → Permalinks</b> is not set to <b>Plain</b>. GarageBabu only reads orders; it can't change anything in the store.</Typography>
          </Box>
          <Box>
            <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>To stop access later</Typography>
            <Typography variant="body2">In <b>WooCommerce → Settings → Advanced → REST API</b>, press <b>Revoke</b> next to the GarageBabu key. Then disconnect it here. Bookings already imported stay.</Typography>
          </Box>
        </Box>
      </Collapse>
    </Box>
  );
}

// --- Editor ------------------------------------------------------------------------

type Draft = {
  kind: string;
  type: string;
  preset: string;
  label: string;
  importFrom: string;
  enabled: boolean;
  // woocommerce
  storeUrl: string;
  statuses: string[];
  consumerKey: string;
  consumerSecret: string;
  fieldsJson: string;
  // feed
  url: string;
  token: string;
  // rest
  authType: string;
  headerName: string;
  username: string;
  password: string;
  recordsPath: string;
  pagination: any;
  incremental: any;
  timezone: string;
  mapping: Array<{ field: string; value: string }>;
  itemsPath: string;
  itemFields: Array<{ field: string; value: string }>;
  statusMap: string;
};

const exprText = (expr: any) => (typeof expr === 'string' ? expr : JSON.stringify(expr));
const parseExpr = (text: string) => {
  const t = text.trim();
  if (!t) return '';
  if (t.startsWith('{')) {
    try { return JSON.parse(t); } catch { throw new Error(`"${t.slice(0, 40)}" is not valid JSON`); }
  }
  return t;
};

function draftFrom(conn: any, kind?: any): Draft {
  const c = conn?.config || {};
  const type = conn?.type || kind?.type || 'woocommerce';
  const mapping = Object.entries(c.mapping || {}).filter(([k]) => k !== 'items').map(([field, v]) => ({ field, value: exprText(v) }));
  return {
    kind: conn ? `${conn.type}${conn.preset ? `:${conn.preset}` : ''}` : kind?.kind || type,
    type,
    preset: conn?.preset || kind?.preset || '',
    label: conn?.label || (kind?.preset ? kind.label : ''),
    importFrom: toDate(conn?.importFrom),
    enabled: conn ? conn.enabled : true,
    storeUrl: c.storeUrl || (kind?.preset === 'gocarclinic' ? 'https://gocarclinic.com' : ''),
    statuses: c.statuses || WOO_DEFAULT,
    consumerKey: '',
    consumerSecret: '',
    fieldsJson: c.fields && Object.keys(c.fields).length ? JSON.stringify(c.fields, null, 2) : '',
    url: type === 'woocommerce' ? '' : c.url || '',
    token: '',
    authType: c.auth?.type || 'bearer',
    headerName: c.auth?.headerName || 'X-API-Key',
    username: '',
    password: '',
    recordsPath: c.records?.path || '',
    pagination: { type: 'page', pageParam: 'page', sizeParam: 'per_page', size: 100, startPage: 1, ...(c.pagination || {}) },
    incremental: { param: '', format: 'iso', cursorFrom: 'field', responsePath: '', ...(c.incremental || {}) },
    timezone: c.timezone || 'Asia/Kolkata',
    mapping: mapping.length ? mapping : [{ field: 'id', value: '' }, { field: 'status', value: '' }, { field: 'modifiedAt', value: '' }, { field: 'customer.name', value: '' }, { field: 'customer.phone', value: '' }],
    itemsPath: c.mapping?.items?.path || '',
    itemFields: Object.entries(c.mapping?.items?.fields || { name: '', total: '' }).map(([field, v]) => ({ field, value: exprText(v) })),
    statusMap: Object.entries(c.statusMap || {}).map(([k, v]) => `${k} = ${v}`).join('\n'),
  };
}

/** Turn the form into the API payload. Throws for JSON the admin typed wrong. */
function payloadFrom(d: Draft, isNew: boolean) {
  const secret: any = {};
  let config: any;
  if (d.type === 'woocommerce') {
    config = { storeUrl: d.storeUrl, statuses: d.statuses };
    if (isNew && d.preset) config.preset = d.preset;
    if (d.fieldsJson.trim()) {
      try { config.fields = JSON.parse(d.fieldsJson); } catch { throw new Error('Extra fields must be valid JSON'); }
    } else if (!d.preset) config.fields = {};
    if (d.consumerKey || d.consumerSecret) Object.assign(secret, { consumerKey: d.consumerKey, consumerSecret: d.consumerSecret });
  } else if (d.type === 'feed') {
    config = { url: d.url };
    if (d.token) secret.token = d.token;
  } else {
    const mapping: any = {};
    for (const row of d.mapping) if (row.field && row.value.trim()) mapping[row.field] = parseExpr(row.value);
    const itemFields: any = {};
    for (const row of d.itemFields) if (row.field && row.value.trim()) itemFields[row.field] = parseExpr(row.value);
    if (Object.keys(itemFields).length) mapping.items = { path: d.itemsPath, fields: itemFields };
    const statusMap: any = {};
    for (const line of d.statusMap.split('\n')) {
      const [theirs, ours] = line.split('=').map((s) => s.trim());
      if (theirs && ours) statusMap[theirs] = ours;
    }
    config = {
      url: d.url,
      auth: { type: d.authType, ...(d.authType === 'header' ? { headerName: d.headerName } : {}) },
      records: { path: d.recordsPath },
      pagination: d.pagination,
      incremental: d.incremental.param ? d.incremental : { param: '' },
      timezone: d.timezone,
      mapping,
      statusMap,
    };
    if (d.authType === 'basic') { if (d.username) secret.username = d.username; if (d.password) secret.password = d.password; }
    else if (d.authType !== 'none' && d.token) secret.token = d.token;
  }
  return { type: d.type, label: d.label, config, secret, enabled: d.enabled, importFrom: fromDate(d.importFrom) };
}

function Rows({ rows, options, onChange, label }: { rows: Array<{ field: string; value: string }>; options: string[]; onChange: (rows: any[]) => void; label: string }) {
  return (
    <Stack spacing={1}>
      {rows.map((row, i) => (
        <Box key={i} sx={{ display: 'flex', gap: 1 }}>
          <TextField select size="small" label={label} value={row.field} sx={{ width: 230 }} onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, field: e.target.value } : r)))}>
            {options.map((f) => <MenuItem key={f} value={f}>{f}{REQUIRED.has(f) ? ' *' : ''}</MenuItem>)}
          </TextField>
          <TextField size="small" fullWidth label="Where it is in their record" placeholder='client.phone   or   {"first":["mobile","phone"]}' value={row.value}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))} />
          <IconButton size="small" onClick={() => onChange(rows.filter((_, j) => j !== i))}><DeleteOutlineIcon fontSize="small" /></IconButton>
        </Box>
      ))}
      <Box><Button size="small" startIcon={<AddIcon />} onClick={() => onChange([...rows, { field: options.find((f) => !rows.some((r) => r.field === f)) || options[0], value: '' }])}>Add field</Button></Box>
    </Stack>
  );
}

function Editor({ apiBase, conn, kind, onClose, onSaved }: { apiBase: string; conn: any | null; kind: any | null; onClose: () => void; onSaved: (saved: any) => void }) {
  const dispatch = useAppDispatch();
  const [d, setD] = useState<Draft>(() => draftFrom(conn, kind));
  const [busy, setBusy] = useState<'' | 'save' | 'preview'>('');
  const [preview, setPreview] = useState<any>(null);
  const [formError, setFormError] = useState('');
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));
  const setP = (patch: any) => setD((prev) => ({ ...prev, pagination: { ...prev.pagination, ...patch } }));
  const setI = (patch: any) => setD((prev) => ({ ...prev, incremental: { ...prev.incremental, ...patch } }));
  const isNew = !conn;
  const firstRun = !conn?.lastSuccessAt;

  const build = () => {
    try {
      setFormError('');
      return payloadFrom(d, isNew);
    } catch (err: any) {
      setFormError(err.message);
      return null;
    }
  };

  const runPreview = async () => {
    const body = build();
    if (!body) return;
    setBusy('preview');
    setPreview(null);
    try {
      const res = await api.post(`${apiBase}/connections/preview`, { ...body, id: conn?.id });
      setPreview(res.data);
    } catch (err) {
      setPreview({ data: { ok: false }, message: errorText(err, 'Preview failed.') });
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    const body = build();
    if (!body) return;
    setBusy('save');
    try {
      const res = isNew ? await api.post(`${apiBase}/connections`, body) : await api.put(`${apiBase}/connections/${conn.id}`, body);
      dispatch(showToast({ severity: 'success', message: res.data.message || 'Saved' }));
      onSaved(res.data.data);
    } catch (err) {
      setFormError(errorText(err, 'Could not save.'));
    } finally {
      setBusy('');
    }
  };

  const title = isNew ? `Add ${kind?.label || 'connection'}` : `Edit ${conn.label}`;
  const secretSaved = conn?.hasSecret ? `Saved (${conn.secretHint}). Leave empty to keep it.` : '';

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {title}
        {d.type === 'rest' && <Chip size="small" label="Beta" color="info" variant="outlined" />}
      </DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12} md={6}>
            <TextField fullWidth label="Name" value={d.label} onChange={(e) => set({ label: e.target.value })} placeholder={d.type === 'woocommerce' ? 'e.g. My shop' : 'e.g. Partner app'} helperText="Shown on bookings and job cards that come from here" />
          </Grid>
          <Grid item xs={12} md={6}>
            <TextField fullWidth type="date" label="Import bookings from" InputLabelProps={{ shrink: true }} value={d.importFrom} onChange={(e) => set({ importFrom: e.target.value })} disabled={!firstRun}
              helperText={firstRun ? (d.importFrom ? 'Older bookings are left out.' : 'Empty: the first sync brings in all history.') : 'Only used for the first sync.'} />
          </Grid>

          {d.type === 'woocommerce' && (
            <>
              <Grid item xs={12}>
                <TextField fullWidth label="Store link" value={d.storeUrl} onChange={(e) => set({ storeUrl: e.target.value })} placeholder="https://yourshop.com" helperText="The WordPress site address, starting with https://. Permalinks must not be set to Plain." />
              </Grid>
              {d.preset === 'gocarclinic' && (
                <Grid item xs={12}><Alert severity="info" icon={<VerifiedUserIcon />}>GoCarClinic's slot, service mode, car number, address and car details from the service name are already matched. Membership purchases without a slot are left out.</Alert></Grid>
              )}
              <Grid item xs={12}>
                <Typography variant="body2" fontWeight={700} sx={{ mb: 0.75 }}>Order statuses to bring in</Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  {WOO_STATUSES.map((s) => {
                    const on = d.statuses.includes(s);
                    return <Chip key={s} label={s} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} onClick={() => set({ statuses: on ? d.statuses.filter((x) => x !== s) : [...d.statuses, s] })} />;
                  })}
                </Box>
                <Typography variant="caption" color="text.secondary">Cancelled, refunded and failed orders close the booking. Pending and checkout-draft are unpaid carts.</Typography>
              </Grid>
              <Grid item xs={12}>
                <Divider sx={{ my: 0.5 }} />
                <Typography variant="body2" fontWeight={700} sx={{ mt: 1.5 }}>Read-only key</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Approve one in WooCommerce after saving, or paste a key you made with <b>Read</b> permission.
                </Typography>
                <WooGuide defaultOpen={!conn?.hasSecret} />
                <Grid container spacing={2}>
                  <Grid item xs={12} md={6}><TextField fullWidth size="small" label="Consumer key (ck_…)" autoComplete="off" value={d.consumerKey} onChange={(e) => set({ consumerKey: e.target.value })} helperText={secretSaved} /></Grid>
                  <Grid item xs={12} md={6}><TextField fullWidth size="small" type="password" label="Consumer secret (cs_…)" autoComplete="new-password" value={d.consumerSecret} onChange={(e) => set({ consumerSecret: e.target.value })} /></Grid>
                </Grid>
              </Grid>
              {!d.preset && (
                <Grid item xs={12}>
                  <TextField fullWidth multiline minRows={3} label="Extra fields (optional, JSON)" value={d.fieldsJson} onChange={(e) => set({ fieldsJson: e.target.value })}
                    placeholder={'{ "vehicle.registrationNumber": "meta:_car_number", "booking.dateTime": "meta:_slot" }'}
                    helperText="For details your store keeps in order meta. Customer, totals, payment and items are read automatically." InputProps={{ sx: { fontFamily: 'monospace', fontSize: 13 } }} />
                </Grid>
              )}
            </>
          )}

          {d.type === 'feed' && (
            <>
              <Grid item xs={12}><TextField fullWidth label="Feed link" value={d.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://yourapp.com/garagebabu/bookings" helperText="Your app's GarageBabu booking feed (see integrations/booking-feed in the docs)" /></Grid>
              <Grid item xs={12}><TextField fullWidth type="password" label="Feed key" autoComplete="new-password" value={d.token} onChange={(e) => set({ token: e.target.value })} helperText={secretSaved || 'Sent as a Bearer token. Stored encrypted; only the last 4 characters are shown.'} /></Grid>
            </>
          )}

          {d.type === 'rest' && (
            <>
              <Grid item xs={12}><Alert severity="info">Beta: works with JSON REST APIs over https. Use Preview to check the field matching before saving.</Alert></Grid>
              <Grid item xs={12}><TextField fullWidth label="Bookings URL" value={d.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://api.example.com/v1/bookings?status=all" helperText="Fixed query parameters can go in the URL" /></Grid>
              <Grid item xs={12} md={4}>
                <TextField select fullWidth label="Sign-in" value={d.authType} onChange={(e) => set({ authType: e.target.value })}>
                  <MenuItem value="none">None</MenuItem><MenuItem value="bearer">Bearer token</MenuItem><MenuItem value="header">API key header</MenuItem><MenuItem value="basic">User name and password</MenuItem>
                </TextField>
              </Grid>
              {d.authType === 'header' && <Grid item xs={12} md={3}><TextField fullWidth label="Header name" value={d.headerName} onChange={(e) => set({ headerName: e.target.value })} /></Grid>}
              {(d.authType === 'bearer' || d.authType === 'header') && <Grid item xs={12} md={d.authType === 'header' ? 5 : 8}><TextField fullWidth type="password" autoComplete="new-password" label={d.authType === 'header' ? 'Header value' : 'Token'} value={d.token} onChange={(e) => set({ token: e.target.value })} helperText={secretSaved} /></Grid>}
              {d.authType === 'basic' && (
                <>
                  <Grid item xs={12} md={4}><TextField fullWidth label="User name" autoComplete="off" value={d.username} onChange={(e) => set({ username: e.target.value })} helperText={secretSaved} /></Grid>
                  <Grid item xs={12} md={4}><TextField fullWidth type="password" autoComplete="new-password" label="Password" value={d.password} onChange={(e) => set({ password: e.target.value })} /></Grid>
                </>
              )}
              <Grid item xs={12} md={4}><TextField fullWidth label="Records path" value={d.recordsPath} onChange={(e) => set({ recordsPath: e.target.value })} placeholder="data" helperText="Empty if the response is a list" /></Grid>
              <Grid item xs={12} md={4}>
                <TextField select fullWidth label="Pages" value={d.pagination.type} onChange={(e) => setP({ type: e.target.value })}>
                  <MenuItem value="none">All in one response</MenuItem><MenuItem value="page">Page numbers</MenuItem><MenuItem value="offset">Offset and limit</MenuItem><MenuItem value="cursor">Next-page cursor</MenuItem><MenuItem value="nextUrl">Next-page link</MenuItem>
                </TextField>
              </Grid>
              <Grid item xs={12} md={4}><TextField fullWidth type="number" label="Page size" value={d.pagination.size ?? 100} onChange={(e) => setP({ size: Number(e.target.value) })} disabled={d.pagination.type === 'none'} /></Grid>
              {d.pagination.type === 'page' && (
                <>
                  <Grid item xs={6} md={3}><TextField fullWidth label="Page parameter" value={d.pagination.pageParam || ''} onChange={(e) => setP({ pageParam: e.target.value })} /></Grid>
                  <Grid item xs={6} md={3}><TextField fullWidth label="Size parameter" value={d.pagination.sizeParam || ''} onChange={(e) => setP({ sizeParam: e.target.value })} /></Grid>
                  <Grid item xs={6} md={3}><TextField select fullWidth label="First page" value={d.pagination.startPage ?? 1} onChange={(e) => setP({ startPage: Number(e.target.value) })}><MenuItem value={1}>1</MenuItem><MenuItem value={0}>0</MenuItem></TextField></Grid>
                  <Grid item xs={6} md={3}><TextField fullWidth label="Total pages path" value={d.pagination.totalPagesPath || ''} onChange={(e) => setP({ totalPagesPath: e.target.value })} placeholder="meta.last_page" /></Grid>
                </>
              )}
              {d.pagination.type === 'offset' && (
                <>
                  <Grid item xs={6}><TextField fullWidth label="Offset parameter" value={d.pagination.offsetParam || 'offset'} onChange={(e) => setP({ offsetParam: e.target.value })} /></Grid>
                  <Grid item xs={6}><TextField fullWidth label="Limit parameter" value={d.pagination.limitParam || 'limit'} onChange={(e) => setP({ limitParam: e.target.value })} /></Grid>
                </>
              )}
              {d.pagination.type === 'cursor' && (
                <>
                  <Grid item xs={6}><TextField fullWidth label="Cursor parameter" value={d.pagination.cursorParam || 'cursor'} onChange={(e) => setP({ cursorParam: e.target.value })} /></Grid>
                  <Grid item xs={6}><TextField fullWidth label="Next cursor path" value={d.pagination.cursorPath || ''} onChange={(e) => setP({ cursorPath: e.target.value })} placeholder="meta.next_cursor" /></Grid>
                </>
              )}
              {d.pagination.type === 'nextUrl' && (
                <Grid item xs={12}><TextField fullWidth label="Next page link path" value={d.pagination.nextUrlPath || ''} onChange={(e) => setP({ nextUrlPath: e.target.value })} placeholder="links.next (empty: use the Link header)" /></Grid>
              )}
              <Grid item xs={12} md={4}><TextField fullWidth label="Changed-since parameter" value={d.incremental.param || ''} onChange={(e) => setI({ param: e.target.value })} placeholder="updated_after" helperText="Empty: every sync reads everything" /></Grid>
              <Grid item xs={6} md={4}>
                <TextField select fullWidth label="Time format" value={d.incremental.format || 'iso'} onChange={(e) => setI({ format: e.target.value })} disabled={!d.incremental.param}>
                  <MenuItem value="iso">2026-12-01T00:00:00Z</MenuItem><MenuItem value="unix">Unix seconds</MenuItem><MenuItem value="unix_ms">Unix milliseconds</MenuItem>
                </TextField>
              </Grid>
              <Grid item xs={6} md={4}><TextField fullWidth label="Time zone" value={d.timezone} onChange={(e) => set({ timezone: e.target.value })} helperText="For times without an offset" /></Grid>
              <Grid item xs={12}>
                <Typography variant="body2" fontWeight={700} sx={{ mb: 1 }}>Fields <Typography component="span" variant="caption" color="text.secondary">(* required: id, status, customer name or phone; modifiedAt when changed-since is set)</Typography></Typography>
                <Rows rows={d.mapping} options={ORDER_FIELDS} label="GarageBabu field" onChange={(mapping) => set({ mapping })} />
              </Grid>
              <Grid item xs={12} md={4}><TextField fullWidth label="Items path" value={d.itemsPath} onChange={(e) => set({ itemsPath: e.target.value })} placeholder="services" helperText="Empty: the record is the one item" /></Grid>
              <Grid item xs={12} md={8}><Rows rows={d.itemFields} options={['name', 'qty', 'total', 'category', 'sku']} label="Item field" onChange={(itemFields) => set({ itemFields })} /></Grid>
              <Grid item xs={12}>
                <TextField fullWidth multiline minRows={2} label="Status translations (theirs = ours)" value={d.statusMap} onChange={(e) => set({ statusMap: e.target.value })} placeholder={'BOOKED = new\nACCEPTED = confirmed\nCANCELLED = cancelled'} InputProps={{ sx: { fontFamily: 'monospace', fontSize: 13 } }} />
              </Grid>
            </>
          )}

          <Grid item xs={12}>
            <FormControlLabel control={<Switch checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} />} label="Pull bookings automatically (every 30 minutes)" />
          </Grid>
        </Grid>
        {formError && <Alert severity="error" sx={{ mt: 2 }}>{formError}</Alert>}
        <PreviewResult result={preview} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={!!busy}>Cancel</Button>
        <Button variant="outlined" onClick={runPreview} disabled={!!busy}>{busy === 'preview' ? <CircularProgress size={18} /> : 'Test / Preview'}</Button>
        <Button variant="contained" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save'}</Button>
      </DialogActions>
    </Dialog>
  );
}

// --- One connection --------------------------------------------------------------

function ConnectionCard({ apiBase, conn, canEdit, onEdit, onChange }: { apiBase: string; conn: any; canEdit: boolean; onEdit: () => void; onChange: () => void }) {
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState<'' | 'test' | 'sync' | 'approve' | 'toggle'>('');
  const [testResult, setTestResult] = useState<any>(null);
  const [showFailures, setShowFailures] = useState(false);
  const chip = STATUS_CHIP[conn.status] || STATUS_CHIP.pending;
  const ready = conn.status !== 'awaiting_approval' && conn.status !== 'needs_secret';

  const run = async (kind: typeof busy, fn: () => Promise<void>) => {
    setBusy(kind);
    try { await fn(); } catch (err) { dispatch(showToast({ severity: 'error', message: errorText(err, 'Something went wrong.') })); } finally { setBusy(''); }
  };

  const test = () => run('test', async () => {
    const res = await api.post(`${apiBase}/connections/${conn.id}/test`);
    setTestResult(res.data);
  });
  const syncNow = () => run('sync', async () => {
    const res = await api.post(`${apiBase}/connections/${conn.id}/sync`);
    const r = res.data.data;
    if (r.status === 'failed') dispatch(showToast({ severity: 'error', message: r.error }));
    else if (r.status === 'ok') dispatch(showToast({ severity: 'success', message: `${r.created} new, ${r.updated} updated${r.complete === false ? ' · more next run' : ''}` }));
    else if (r.status === 'recent') dispatch(showToast({ severity: 'info', message: 'A sync just ran. Try again in half a minute.' }));
    else if (r.status === 'running') dispatch(showToast({ severity: 'info', message: 'A sync is already running.' }));
    else dispatch(showToast({ severity: 'info', message: 'Finish setting up the connection first.' }));
    onChange();
    window.dispatchEvent(new Event('badges:refresh'));
  });
  const approve = () => run('approve', async () => {
    const res = await api.post(`${apiBase}/connections/${conn.id}/authorize`);
    window.location.assign(res.data.data.url);
  });
  const toggle = () => run('toggle', async () => {
    await api.put(`${apiBase}/connections/${conn.id}`, { enabled: !conn.enabled });
    onChange();
  });
  const disconnect = () => run('toggle', async () => {
    if (!window.confirm(`Disconnect ${conn.label}? Bookings already imported stay.`)) return;
    await api.delete(`${apiBase}/connections/${conn.id}`);
    onChange();
  });

  return (
    <Card>
      <CardContent sx={{ p: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
          <TypeIcon type={conn.type} />
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="h6">{conn.label}</Typography>
              <Chip size="small" variant="outlined" label={typeName(conn)} />
              {conn.type === 'rest' && <Chip size="small" color="info" variant="outlined" label="Beta" />}
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>{conn.url}</Typography>
          </Box>
          <Chip label={conn.syncing ? 'Syncing…' : chip.label} color={chip.color} />
        </Box>

        {conn.status === 'awaiting_approval' && (
          <Alert severity="info" sx={{ mb: 2 }} action={canEdit ? <Button color="inherit" size="small" onClick={approve} disabled={!!busy}>{busy === 'approve' ? 'Opening…' : 'Approve in WooCommerce'}</Button> : undefined}>
            Someone with admin access to the store approves a read-only key. You'll come back here afterwards. Or paste a key with Edit.
          </Alert>
        )}
        {conn.lastError && <Alert severity="warning" sx={{ mb: 2 }}>{conn.lastError}</Alert>}
        {conn.catchingUp && <Alert severity="info" sx={{ mb: 2 }}>Bringing in a large history. The rest comes in over the next syncs.</Alert>}

        {ready && (
          <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2, p: 1.75, borderRadius: 2, bgcolor: '#f7fafd', border: '1px solid', borderColor: 'divider' }}>
            <Box><Typography variant="caption" color="text.secondary">Last sync</Typography><Typography fontWeight={700}>{conn.syncing ? 'Running…' : timeAgo(conn.lastSyncAt)}</Typography></Box>
            <Box><Typography variant="caption" color="text.secondary">Last result</Typography><Typography fontWeight={700}>{conn.lastSyncAt && conn.lastResult ? `${conn.lastResult.created} new · ${conn.lastResult.updated} updated${conn.lastResult.failed ? ` · ${conn.lastResult.failed} failed` : ''}${conn.lastResult.skipped ? ` · ${conn.lastResult.skipped} left out` : ''}` : '—'}</Typography></Box>
            <Box><Typography variant="caption" color="text.secondary">Imported so far</Typography><Typography fontWeight={700}>{conn.totalImported}</Typography></Box>
            <Box><Typography variant="caption" color="text.secondary">Last success</Typography><Typography fontWeight={700}>{conn.lastSuccessAt ? formatDateTime(conn.lastSuccessAt) : 'Not yet'}</Typography></Box>
            <Box><Typography variant="caption" color="text.secondary">Sign-in</Typography><Typography fontWeight={700}>{conn.secretHint || 'None'}{conn.connectedVia === 'wc-auth' ? ' (approved in store)' : ''}</Typography></Box>
          </Box>
        )}

        {conn.lastFailures?.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Button size="small" onClick={() => setShowFailures(!showFailures)} endIcon={showFailures ? <ExpandLessIcon /> : <ExpandMoreIcon />}>
              {conn.lastFailures.length} booking(s) could not be imported last time
            </Button>
            <Collapse in={showFailures}>
              <Box component="ul" sx={{ m: 0, pl: 3 }}>
                {conn.lastFailures.map((f: any, i: number) => <li key={i}><Typography variant="body2">#{f.id}: {f.reason}</Typography></li>)}
              </Box>
            </Collapse>
          </Box>
        )}

        {testResult && <PreviewResult result={testResult} />}

        {canEdit && (
          <Box sx={{ display: 'flex', gap: 1, mt: 2, flexWrap: 'wrap' }}>
            <Button variant="contained" startIcon={busy === 'sync' ? <CircularProgress size={16} color="inherit" /> : <SyncIcon />} onClick={syncNow} disabled={!!busy || !ready || !conn.enabled}>Sync now</Button>
            <Button variant="outlined" onClick={test} disabled={!!busy || !ready}>{busy === 'test' ? <CircularProgress size={18} /> : 'Test'}</Button>
            <Button variant="outlined" onClick={onEdit} disabled={!!busy}>Edit</Button>
            {conn.type === 'woocommerce' && ready && <Tooltip title="Approve a new read-only key in the store"><span><Button onClick={approve} disabled={!!busy}>Reconnect</Button></span></Tooltip>}
            <Button onClick={toggle} disabled={!!busy}>{conn.enabled ? 'Pause' : 'Resume'}</Button>
            <Button color="error" onClick={disconnect} disabled={!!busy} sx={{ ml: 'auto' }}>Disconnect</Button>
          </Box>
        )}
        {(conn.updatedBy || conn.createdBy) && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>Last changed by {conn.updatedBy || conn.createdBy}{conn.updatedAt ? ` · ${formatDateTime(conn.updatedAt)}` : ''}</Typography>}
      </CardContent>
    </Card>
  );
}

// --- Page -----------------------------------------------------------------------

/**
 * Other apps this workshop pulls bookings from. `apiBase` is /integrations for
 * the workshop's own settings, or /platform/tenants/:id for platform staff.
 */
export default function Integrations({ canEdit, apiBase = '/integrations' }: { canEdit: boolean; apiBase?: string }) {
  const [params, setParams] = useSearchParams();
  const [connections, setConnections] = useState<any[] | null>(null);
  const [kinds, setKinds] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ conn: any | null; kind: any | null } | null>(null);
  const [returned, setReturned] = useState<null | { ok: boolean; label: string }>(null);

  const load = useCallback(() => {
    api.get(`${apiBase}/connections`)
      .then((res) => { setConnections(res.data.data); setKinds(res.data.kinds || []); setError(''); })
      .catch((err) => setError(errorText(err, 'Could not load connections.')));
  }, [apiBase]);
  useEffect(() => { load(); }, [load]);

  // Back from approving in WooCommerce: ?wc_connection=<id>&success=1|0
  const wcId = params.get('wc_connection');
  useEffect(() => {
    if (!wcId || !connections) return;
    const conn = connections.find((c) => c.id === wcId);
    setReturned({ ok: params.get('success') === '1', label: conn?.label || 'The store' });
    const next = new URLSearchParams(params);
    ['wc_connection', 'success', 'user_id'].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
    const timer = window.setTimeout(load, 4000);
    return () => window.clearTimeout(timer);
  }, [wcId, connections, params, setParams, load]);

  const has = useMemo(() => new Set((connections || []).map((c) => `${c.type}${c.preset ? `:${c.preset}` : ''}`)), [connections]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!connections) return <Loader label="Loading connections…" />;
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Typography variant="h6">Connections</Typography>
          <Typography variant="body2" color="text.secondary">Bookings from these apps come into Online bookings every 30 minutes, and when someone opens that page.</Typography>
        </Box>
        {canEdit && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>Add connection</Button>}
      </Box>

      {returned && (
        <Alert severity={returned.ok ? 'success' : 'warning'} onClose={() => setReturned(null)}>
          {returned.ok ? `${returned.label} approved the read-only key. The first sync is running; bookings appear in a minute.` : `${returned.label} was not approved. Try again, or paste a key with Edit.`}
        </Alert>
      )}

      {!connections.length && (
        <Card><CardContent sx={{ p: 4, textAlign: 'center' }}>
          <LinkIcon color="disabled" sx={{ fontSize: 40 }} />
          <Typography fontWeight={700} sx={{ mt: 1 }}>No connections yet</Typography>
          <Typography variant="body2" color="text.secondary">Connect GoCarClinic, a WooCommerce store, or your own booking app.</Typography>
        </CardContent></Card>
      )}

      {connections.map((conn) => (
        <ConnectionCard key={`${conn.id}-${conn.updatedAt}`} apiBase={apiBase} conn={conn} canEdit={canEdit} onEdit={() => setEditing({ conn, kind: null })} onChange={load} />
      ))}

      <Dialog open={adding} onClose={() => setAdding(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add connection</DialogTitle>
        <DialogContent>
          <Stack spacing={1.25} sx={{ pt: 0.5 }}>
            {kinds.map((kind) => {
              const taken = kind.preset && has.has(kind.kind);
              return (
                <Card key={kind.kind} variant="outlined" sx={{ cursor: taken ? 'default' : 'pointer', opacity: taken ? 0.55 : 1, '&:hover': taken ? undefined : { borderColor: 'primary.main' } }}
                  onClick={() => { if (taken) return; setAdding(false); setEditing({ conn: null, kind }); }}>
                  <CardContent sx={{ display: 'flex', gap: 1.5, alignItems: 'center', '&:last-child': { pb: 2 } }}>
                    <TypeIcon type={kind.type} />
                    <Box sx={{ flex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography fontWeight={700}>{kind.label}</Typography>
                        {kind.beta && <Chip size="small" color="info" variant="outlined" label="Beta" />}
                        {taken && <Chip size="small" label="Connected" />}
                      </Box>
                      <Typography variant="body2" color="text.secondary">{kind.description}</Typography>
                    </Box>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setAdding(false)}>Cancel</Button></DialogActions>
      </Dialog>

      {editing && (
        <Editor
          apiBase={apiBase}
          conn={editing.conn}
          kind={editing.kind}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </Box>
  );
}
