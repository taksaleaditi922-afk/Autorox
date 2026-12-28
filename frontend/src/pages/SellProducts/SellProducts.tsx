import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControl, FormControlLabel, FormLabel, IconButton, InputAdornment, MenuItem, Paper, Radio, RadioGroup, Select,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Add, Block, Close, EditOutlined, FilterList, PaymentsOutlined, PrintOutlined, Search } from '@mui/icons-material';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { invoiceFromSale, openInvoicePrint } from '../../services/invoicePrintService';
import {
  COUNTER_PAYMENT_METHODS, SALE_PAYMENT_LABELS, cancelSale, errorMessage, listSales, recordSalePayment, type SaleListResult,
} from '../../services/counterSaleApi';

// Counter sales are stored on the server (/api/sales), one list per workshop.

type StatusFilter = 'ALL' | 'Paid' | 'Invoice' | 'Pending' | 'Cancelled';
const RED = '#bd0926';
const currency = (n: unknown) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n) || 0);
const dateText = (value: unknown) => (value ? new Intl.DateTimeFormat('en-GB').format(new Date(value as string)) : '');
const statusOf = (sale: any): string => sale?.payment?.status || 'Invoice';
const isOpen = (sale: any) => ['Invoice', 'Pending'].includes(statusOf(sale));

const STATUS_STYLE: Record<string, { bg: string; fg: string; border: string }> = {
  Paid: { bg: '#ecfdf3', fg: '#147d36', border: '#a6df81' },
  Pending: { bg: '#fff8e6', fg: '#9a6400', border: '#f5cf6b' },
  Invoice: { bg: '#fff3f1', fg: '#d1242f', border: '#ffaaa3' },
  Cancelled: { bg: '#f3f4f6', fg: '#4b5563', border: '#d1d5db' },
};

/** The lines to show for a bill: counter sale lines, or the older product list. */
function linesOf(sale: any): Array<{ name: string; qty: number; total: number }> {
  if (Array.isArray(sale?.lineItems) && sale.lineItems.length) {
    return sale.lineItems.map((l: any) => ({ name: l.name, qty: Number(l.qty) || 0, total: Number(l.total) || 0 }));
  }
  return (sale?.items || []).map((i: any) => ({ name: i.productName, qty: Number(i.quantity) || 0, total: (Number(i.totalPrice) || 0) + (Number(i.taxAmount) || 0) }));
}

export function SearchBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <TextField value={value} onChange={(e) => onChange(e.target.value)} placeholder="Search by bill number, customer name or phone" size="small" fullWidth inputProps={{ 'aria-label': 'Search counter sales' }} InputProps={{ startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> }} sx={{ maxWidth: 470, '& .MuiOutlinedInput-root': { height: 48, bgcolor: '#fff' } }} />;
}

function Status({ value }: { value: string }) {
  const s = STATUS_STYLE[value] || STATUS_STYLE.Invoice;
  return <Chip size="small" label={SALE_PAYMENT_LABELS[value] || value} sx={{ fontWeight: 600, bgcolor: s.bg, color: s.fg, border: `1px solid ${s.border}` }} />;
}

type RowActions = { onInvoice: (s: any) => void; onCollect: (s: any) => void; onEdit: (s: any) => void; onCancel: (s: any) => void };

export function SaleRow({ sale, onInvoice, onCollect, onEdit, onCancel }: { sale: any } & RowActions) {
  const status = statusOf(sale);
  const open = isOpen(sale);
  const editable = open && sale.source === 'counter-sale';
  const name = sale.customer?.name || 'Walk-in Customer';
  return <TableRow hover sx={{ '& td': { borderColor: '#e8eaed', py: 1.4 } }}>
    <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{dateText(sale.billDate || sale.createdAt)}</TableCell>
    <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{sale.billNumber}</TableCell>
    <TableCell><Stack direction="row" alignItems="center" spacing={1.5}><Avatar sx={{ width: 36, height: 36, bgcolor: '#f5f6f8', color: '#34445a', border: '1px solid #d5dae1', fontWeight: 700 }}>{name[0]?.toUpperCase()}</Avatar><Typography variant="body2" fontWeight={700} sx={{ textTransform: 'uppercase', minWidth: 140 }}>{name}</Typography></Stack></TableCell>
    <TableCell sx={{ fontWeight: 600 }}>{sale.customer?.phone}</TableCell>
    <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{currency(sale.billing?.grandTotal)}{status === 'Pending' && <Typography variant="caption" display="block" color="text.secondary">Due {currency(sale.payment?.balance)}</Typography>}</TableCell>
    <TableCell><Status value={status} /></TableCell>
    <TableCell sx={{ minWidth: 300 }}>
      <Stack direction="row" spacing={1} alignItems="center">
        {open
          ? <Button variant="contained" startIcon={<PaymentsOutlined />} onClick={() => onCollect(sale)} sx={{ bgcolor: '#15910b', minWidth: 150, '&:hover': { bgcolor: '#117b09' } }}>Collect Payment</Button>
          : <Button variant="contained" startIcon={<PrintOutlined />} onClick={() => onInvoice(sale)} sx={{ bgcolor: RED, minWidth: 150, '&:hover': { bgcolor: '#9f071f' } }}>View Invoice</Button>}
        {open && <Tooltip title="View / print"><IconButton aria-label="View invoice" onClick={() => onInvoice(sale)}><PrintOutlined /></IconButton></Tooltip>}
        {editable && <Button variant="outlined" startIcon={<EditOutlined />} onClick={() => onEdit(sale)} sx={{ color: '#64748b', borderColor: '#aab1bb' }}>Edit</Button>}
        {open && <Tooltip title="Cancel bill"><IconButton aria-label="Cancel bill" onClick={() => onCancel(sale)}><Block /></IconButton></Tooltip>}
      </Stack>
    </TableCell>
  </TableRow>;
}

export function SalesTable({ sales, loading, error, ...actions }: { sales: any[]; loading: boolean; error: string | null } & RowActions) {
  return <TableContainer sx={{ maxHeight: { lg: '70vh' }, overflow: 'auto', borderRadius: 2 }}><Table stickyHeader sx={{ minWidth: 1080 }} aria-label="Counter sales history">
    <TableHead><TableRow>{['Date', 'Bill Number', 'Customer Name', 'Contact Number', 'Amount', 'Payment', 'Actions'].map((x) => <TableCell key={x} sx={{ bgcolor: '#f7f7f8', fontWeight: 700, py: 1.5 }}>{x}</TableCell>)}</TableRow></TableHead>
    <TableBody>
      {loading && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 8 }}><CircularProgress size={30} /><Typography mt={1}>Loading counter sales...</Typography></TableCell></TableRow>}
      {!loading && error && <TableRow><TableCell colSpan={7} sx={{ py: 5 }}><Alert severity="error">{error}</Alert></TableCell></TableRow>}
      {!loading && !error && sales.map((s) => <SaleRow key={s._id || s.id} sale={s} {...actions} />)}
      {!loading && !error && !sales.length && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 9, color: 'text.secondary' }}>No counter sales found</TableCell></TableRow>}
    </TableBody>
  </Table></TableContainer>;
}

function InvoiceDialog({ sale, onClose, onPrint }: { sale: any | null; onClose: () => void; onPrint: (sale: any) => void }) {
  const row = (label: string, value: ReactNode) => <Stack direction="row" justifyContent="space-between" gap={2}><Typography color="text.secondary">{label}</Typography><Typography textAlign="right">{value}</Typography></Stack>;
  return <Dialog open={!!sale} onClose={onClose} fullWidth maxWidth="sm"><DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>Invoice <IconButton onClick={onClose} aria-label="Close"><Close /></IconButton></DialogTitle><DialogContent dividers>{sale && <Stack spacing={1.5}>
    {row('Bill number', <b>{sale.billNumber}</b>)}
    {row('Date', dateText(sale.billDate || sale.createdAt))}
    {row('Customer', `${sale.customer?.name || 'Walk-in Customer'} · ${sale.customer?.phone || ''}`)}
    {sale.vehicle?.registrationNumber && row('Vehicle', [sale.vehicle.registrationNumber, sale.vehicle.make, sale.vehicle.model].filter(Boolean).join(' · '))}
    {row('Payment', <Status value={statusOf(sale)} />)}
    <Divider />
    {linesOf(sale).map((x, i) => <Stack key={i} direction="row" justifyContent="space-between" gap={2}><Typography>{x.name} × {x.qty}</Typography><Typography>{currency(x.total)}</Typography></Stack>)}
    <Divider />
    {Number(sale.billing?.discountAmount) > 0 && row('Discount', `− ${currency(sale.billing.discountAmount)}`)}
    {row('Tax', currency(sale.billing?.taxAmount))}
    <Stack direction="row" justifyContent="space-between"><Typography variant="h6">Total</Typography><Typography variant="h6" fontWeight={800}>{currency(sale.billing?.grandTotal)}</Typography></Stack>
    {row('Paid', currency(sale.payment?.amountPaid))}
    {Number(sale.payment?.balance) > 0 && statusOf(sale) !== 'Cancelled' && row('Balance due', <b>{currency(sale.payment.balance)}</b>)}
  </Stack>}</DialogContent><DialogActions><Button variant="contained" startIcon={<PrintOutlined />} onClick={() => sale && onPrint(sale)} sx={{ bgcolor: RED }}>Print invoice</Button></DialogActions></Dialog>;
}

function CollectPaymentDialog({ sale, onClose, onDone }: { sale: any | null; onClose: () => void; onDone: () => void }) {
  const dispatch = useAppDispatch();
  const balance = Number(sale?.payment?.balance) || 0;
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (sale) { setAmount(String(Number(sale.payment?.balance) || '')); setMethod('Cash'); } }, [sale]);
  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0 && value <= balance + 0.001;
  const submit = async () => {
    if (!sale || !valid) return;
    setBusy(true);
    try {
      const updated = await recordSalePayment(sale._id || sale.id, Math.round(value * 100) / 100, method);
      dispatch(showToast({ severity: 'success', message: updated?.payment?.status === 'Paid' ? `${sale.billNumber} is now paid` : `Payment recorded on ${sale.billNumber}` }));
      onDone();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorMessage(err, 'Could not record the payment') }));
    } finally {
      setBusy(false);
    }
  };
  return <Dialog open={!!sale} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
    <DialogTitle>Collect Payment</DialogTitle>
    <DialogContent dividers>{sale && <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">{sale.billNumber} · {sale.customer?.name}</Typography>
      <Stack direction="row" justifyContent="space-between"><Typography color="text.secondary">Balance due</Typography><Typography variant="h6" fontWeight={800}>{currency(balance)}</Typography></Stack>
      <TextField label="Amount received" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} inputProps={{ min: 0, max: balance, step: '0.01' }} error={amount !== '' && !valid} helperText={amount !== '' && !valid ? `Enter an amount up to ${currency(balance)}` : 'Lower it to record a part payment'} fullWidth />
      <Box><FormLabel sx={{ display: 'block', mb: 0.5 }}>Payment method</FormLabel>
        <RadioGroup row value={method} onChange={(e) => setMethod(e.target.value)}>{COUNTER_PAYMENT_METHODS.map((m) => <FormControlLabel key={m} value={m} control={<Radio size="small" />} label={<Typography variant="body2">{m}</Typography>} />)}</RadioGroup>
      </Box>
    </Stack>}</DialogContent>
    <DialogActions><Button onClick={onClose} disabled={busy} color="inherit">Close</Button><Button variant="contained" onClick={submit} disabled={busy || !valid}>{busy ? <CircularProgress size={20} color="inherit" /> : 'Record Payment'}</Button></DialogActions>
  </Dialog>;
}

export function CounterSalePage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [result, setResult] = useState<SaleListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [invoice, setInvoice] = useState<any | null>(null);
  const [collecting, setCollecting] = useState<any | null>(null);
  const [cancelling, setCancelling] = useState<any | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  // Search as you type, a moment after the last key press.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSales({ q: query || undefined, status: filter === 'ALL' ? undefined : filter, page: page + 1, limit: rowsPerPage })
      .then((r) => { if (active) setResult(r); })
      .catch((err) => { if (active) setError(errorMessage(err, 'Could not load counter sales')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, filter, page, rowsPerPage, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const printInvoice = (sale: any) => {
    try { openInvoicePrint(invoiceFromSale(sale)); } catch (err) { dispatch(showToast({ severity: 'error', message: err instanceof Error ? err.message : 'Could not open the invoice' })); }
  };
  const confirmCancel = async () => {
    if (!cancelling) return;
    setCancelBusy(true);
    try {
      await cancelSale(cancelling._id || cancelling.id);
      dispatch(showToast({ severity: 'success', message: `${cancelling.billNumber} cancelled` }));
      setCancelling(null);
      reload();
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorMessage(err, 'Could not cancel the bill') }));
    } finally {
      setCancelBusy(false);
    }
  };

  const total = result?.pagination?.total ?? 0;
  return <Box><Typography variant="h4" fontWeight={800} mb={2.5}>Counter Sale</Typography><Paper elevation={0} sx={{ border: '1px solid #e2e5e9', borderRadius: 2.5, p: { xs: 2, md: 2.5 }, bgcolor: '#fff' }}>
    <Stack direction={{ xs: 'column', lg: 'row' }} alignItems={{ lg: 'center' }} justifyContent="space-between" spacing={2} mb={2.5}>
      <Typography variant="h5" color={RED} fontWeight={800}>Total {total} Counter Sale{total === 1 ? '' : 's'}</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ flex: 1, justifyContent: 'flex-end' }}>
        <SearchBar value={search} onChange={setSearch} />
        <FormControl size="small" sx={{ minWidth: 150 }}><Select value={filter} onChange={(e) => { setFilter(e.target.value as StatusFilter); setPage(0); }} sx={{ height: 48 }} startAdornment={<InputAdornment position="start"><FilterList /></InputAdornment>} inputProps={{ 'aria-label': 'Payment status filter' }}>
          <MenuItem value="ALL">All</MenuItem><MenuItem value="Paid">Paid</MenuItem><MenuItem value="Invoice">Not Paid</MenuItem><MenuItem value="Pending">Part Paid</MenuItem><MenuItem value="Cancelled">Cancelled</MenuItem>
        </Select></FormControl>
        <Button variant="contained" startIcon={<Add />} onClick={() => navigate('/counter-sale/new')} sx={{ minWidth: 145, height: 48, bgcolor: RED, '&:hover': { bgcolor: '#9f071f' } }}>Add New</Button>
      </Stack>
    </Stack>
    <SalesTable sales={result?.data || []} loading={loading} error={error} onInvoice={setInvoice} onCollect={setCollecting} onEdit={(s) => navigate(`/counter-sale/${s._id || s.id}/edit`)} onCancel={setCancelling} />
    <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }} rowsPerPageOptions={[10, 20, 50, 100]} />
  </Paper>
    <InvoiceDialog sale={invoice} onClose={() => setInvoice(null)} onPrint={printInvoice} />
    <CollectPaymentDialog sale={collecting} onClose={() => setCollecting(null)} onDone={() => { setCollecting(null); reload(); }} />
    <Dialog open={!!cancelling} onClose={cancelBusy ? undefined : () => setCancelling(null)} maxWidth="xs" fullWidth>
      <DialogTitle>Cancel bill {cancelling?.billNumber}?</DialogTitle>
      <DialogContent><Typography variant="body2">The bill stays in the list marked Cancelled, so the bill numbers have no gaps. This cannot be undone.</Typography></DialogContent>
      <DialogActions><Button onClick={() => setCancelling(null)} disabled={cancelBusy} color="inherit">Keep bill</Button><Button color="error" variant="contained" onClick={confirmCancel} disabled={cancelBusy}>{cancelBusy ? <CircularProgress size={20} color="inherit" /> : 'Cancel bill'}</Button></DialogActions>
    </Dialog>
  </Box>;
}
export default CounterSalePage;
