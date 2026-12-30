import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box, Card, CardContent, Typography, TextField, Button, Grid, Tabs, Tab, Divider,
} from '@mui/material';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import HubOutlinedIcon from '@mui/icons-material/HubOutlined';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { showToast } from '../../redux/uiSlice';
import { useDispatch } from 'react-redux';
import useT from '../../i18n/useT';
import { usePermissions } from '../../utils/permissions';
import Integrations from './Integrations';

export default function Settings() {
  const dispatch = useDispatch();
  const t = useT();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useSearchParams();
  const [tab, setTabState] = useState(params.get('tab') === 'integrations' ? 2 : 0);
  const setTab = (value: number) => { setTabState(value); setParams(value === 2 ? { tab: 'integrations' } : {}, { replace: true }); };
  const { can } = usePermissions();
  const canEdit = can('settings.edit');

  useEffect(() => {
    api.get('/settings')
      .then((res) => setSettings(res.data.data))
      .catch(err => setError(err?.response?.data?.error || 'Unable to load settings. Please reload to try again.'))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/settings', settings);
      dispatch(showToast({ severity: 'success', message: t('settings.saved') }));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: err.response?.data?.error || t('common.failedSave') }));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loader label={t('common.loadingSettings')} />;
  if (error) return <Typography color="error">{error}</Typography>;
  if (!settings) return null;

  const setCompany = (field, value) => setSettings((s) => ({ ...s, company: { ...s.company, [field]: value } }));

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="h4">{t('settings.title')}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>{t('settings.subtitle')}</Typography>
        </Box>
        {tab !== 2 && canEdit && (
          <Button variant="contained" onClick={save} disabled={saving}>
            {saving ? t('action.saving') : t('action.saveChanges')}
          </Button>
        )}
      </Box>

      <Card>
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} sx={{ px: 2 }}>
            <Tab icon={<BusinessOutlinedIcon fontSize="small" />} iconPosition="start" label={t('settings.tabCompany')} />
            <Tab icon={<TuneRoundedIcon fontSize="small" />} iconPosition="start" label={t('settings.tabSystem')} />
            <Tab icon={<HubOutlinedIcon fontSize="small" />} iconPosition="start" label="Integrations" />
          </Tabs>
        </Box>

        {tab === 0 && (
          <CardContent sx={{ p: 3 }}>
            <Box sx={{ mb: 3 }}>
              <Typography variant="subtitle1" fontWeight={700} mb={0.5}>{t('settings.companyInfo')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('settings.companyInfoSubtitle')}</Typography>
            </Box>
            <Grid container spacing={2.5}>
              <Grid item xs={12}>
                <TextField fullWidth label={t('settings.companyName')} value={settings.company?.name || ''} onChange={(e) => setCompany('name', e.target.value)} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label={t('settings.address')} value={settings.company?.address || ''} onChange={(e) => setCompany('address', e.target.value)} multiline minRows={2} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label={t('settings.email')} value={settings.company?.email || ''} onChange={(e) => setCompany('email', e.target.value)} type="email" />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label={t('settings.phone')} value={settings.company?.phone || ''} onChange={(e) => setCompany('phone', e.target.value)} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="WhatsApp number" helperText="Shown to customers on approval links" value={settings.company?.whatsapp || ''} onChange={(e) => setCompany('whatsapp', e.target.value)} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="GSTIN" helperText="Printed on estimates and invoices" value={settings.company?.gstNumber || ''} onChange={(e) => setCompany('gstNumber', e.target.value.toUpperCase())} inputProps={{ maxLength: 15 }} />
              </Grid>
            </Grid>
          </CardContent>
        )}

        {tab === 1 && (
          <CardContent sx={{ p: 3 }}>
            <Box sx={{ mb: 3 }}>
              <Typography variant="subtitle1" fontWeight={700} mb={0.5}>{t('settings.systemDefaults')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('settings.systemDefaultsSubtitle')}</Typography>
            </Box>
            <Grid container spacing={2.5}>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label={t('settings.taxRate')} type="number" value={settings.taxRate || 0} onChange={(e) => setSettings((s) => ({ ...s, taxRate: +e.target.value }))} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label={t('settings.currency')} value={settings.currency || 'INR'} onChange={(e) => setSettings((s) => ({ ...s, currency: e.target.value }))} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Default Low Stock Threshold" type="number" inputProps={{ min: 0 }} value={settings.inventory?.lowStockThreshold ?? 5} onChange={(e) => setSettings((s) => ({ ...s, inventory: { ...s.inventory, lowStockThreshold: Math.max(0, +e.target.value) } }))} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Aged Stock Threshold (Days)" type="number" inputProps={{ min: 1 }} value={settings.inventory?.agedStockDays ?? 90} onChange={(e) => setSettings((s) => ({ ...s, inventory: { ...s.inventory, agedStockDays: Math.max(1, +e.target.value) } }))} />
              </Grid>
            </Grid>
            <Divider sx={{ my: 3 }} />
            <Box sx={{ mb: 2 }}>
              <Typography variant="subtitle1" fontWeight={700} mb={0.5}>{t('settings.serviceTypes')}</Typography>
              <Typography variant="body2" color="text.secondary">{t('settings.serviceTypesSubtitle')}</Typography>
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {(settings.serviceTypes || []).map((st, i) => (
                <Box key={i} sx={{ px: 1.5, py: 0.75, borderRadius: 1.5, border: '1px solid', borderColor: st.isActive ? 'primary.main' : 'divider', bgcolor: st.isActive ? '#edf5ff' : 'transparent', fontSize: '0.8125rem', fontWeight: 600, color: st.isActive ? 'primary.main' : 'text.muted' }}>
                  {st.name}
                </Box>
              ))}
              {(!settings.serviceTypes || settings.serviceTypes.length === 0) && (
                <Typography variant="body2" color="text.secondary">{t('settings.noServiceTypes')}</Typography>
              )}
            </Box>
          </CardContent>
        )}

        {tab === 2 && (
          <CardContent sx={{ p: 3, bgcolor: 'background.default' }}>
            <Integrations canEdit={canEdit} />
          </CardContent>
        )}
      </Card>
    </Box>
  );
}
