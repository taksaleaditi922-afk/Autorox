import ReviewFooter from '../../components/jobCard/ReviewFooter';
import { scopedKey } from '../../utils/scopedStorage';
import { Avatar, TextField } from '@mui/material';
import api from '../../services/api';
// ---------------------------------------------------------------------------
// New / Edit Job Card — the six-step intake wizard.
//
// Owns: the page header, step progress, per-step validation gating, local draft
// autosave (so a refresh never loses work), the unsaved-changes guard and the
// sticky Back / Save navigation. The six steps live in ./steps.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import { createJobCard, fetchJobCard, updateJobCard } from '../../redux/jobSlice';
import { showToast } from '../../redux/uiSlice';
import type { RootState, AppDispatch } from '../../store/store';
import * as approvalApi from '../../services/jobCard/approvalService';
import type { AdvancePayload, DeliveryResult } from '../../services/jobCard/approvalService';
import Loader from '../../components/Loader';
import JobCardStepper from './JobCardStepper';
import InspectionReportStep from './steps/InspectionReportStep';
import ApprovalStep from './steps/ApprovalStep';
import ReminderStep from './steps/ReminderStep';
import { VehicleCustomerDetailsStep, ServiceDetailsStep, OrderSummaryStep } from './steps/shared';
import type { JobCardStepActions, JobCardStepProps } from './stepProps';
import {
  JOB_CARD_STEPS,
  buildJobCardPayload,
  computeOrderSummary,
  createEmptyJobCardForm,
  createLineItem,
  mapJobCardToForm,
  type JobCardFormState,
} from '../../utils/jobCard';
import { stepValidator, validateJobCardForm } from '../../utils/jobCardValidation';
import { formatCurrency } from '../../utils/format';
import CounterSalePaymentDialog from '../../components/jobCard/CounterSalePaymentDialog';
import { calculatePayableTotal } from '../../components/jobCard/PaymentAndDiscountSection';
import { collectAdvances, errorMessage, getSale, mapSaleToForm, saveCounterSale, type CounterSalePayment } from '../../services/counterSaleApi';

const STEP_COMPONENTS: React.ComponentType<JobCardStepProps>[] = [
  VehicleCustomerDetailsStep,
  InspectionReportStep,
  ServiceDetailsStep,
  ApprovalStep,
  OrderSummaryStep,
  ReminderStep,
];

export type JobFlowMode = 'job-card' | 'counter-sale';
const JOB_FLOW = JOB_CARD_STEPS.map((step, validatorIndex) => ({ step, validatorIndex, Component: STEP_COMPONENTS[validatorIndex] }));
const COUNTER_SALE_FLOW = [JOB_FLOW[0], JOB_FLOW[2], JOB_FLOW[4]];
const FLOW_CONFIG = {
  'job-card': {
    flow: JOB_FLOW,
    title: 'New Job Card',
    editTitle: 'Edit Job Card',
    reviewTitle: 'Job Card',
    listLabel: 'Job Cards',
    listPath: '/jobcards',
    draftKey: 'autogarage:jobcard:draft:new',
    requiresApproval: true,
    finalLabel: 'Create Job Card',
  },
  'counter-sale': {
    flow: COUNTER_SALE_FLOW,
    title: 'Add Counter Sale',
    editTitle: 'Edit Counter Sale',
    reviewTitle: 'Counter Sale',
    listLabel: 'Counter Sales',
    listPath: '/counter-sale',
    draftKey: 'autogarage:counter-sale:draft:new',
    requiresApproval: false,
    finalLabel: 'Complete Sale',
  },
} as const;

/**
 * A draft written by an older build may be missing newer sections, so it is
 * layered over a fresh form rather than trusted as-is.
 */
function mergeWithDefaults(stored: Partial<JobCardFormState>): JobCardFormState {
  const base = createEmptyJobCardForm();
  return {
    ...base,
    ...stored,
    vehicle: { ...base.vehicle, ...stored.vehicle },
    insurance: { ...base.insurance, ...stored.insurance },
    customer: { ...base.customer, ...stored.customer },
    intake: { ...base.intake, ...stored.intake },
    approval: { ...base.approval, ...stored.approval },
    advance: { ...base.advance, ...stored.advance },
    advances: stored.advances || base.advances,
    supervisor: stored.supervisor || base.supervisor,
    estimatedDelivery: typeof stored.estimatedDelivery === 'string'
      ? { ...base.estimatedDelivery, date: stored.estimatedDelivery }
      : { ...base.estimatedDelivery, ...stored.estimatedDelivery },
    orderSummary: { ...base.orderSummary, ...stored.orderSummary },
    inspectionReport: stored.inspectionReport?.length ? stored.inspectionReport : base.inspectionReport,
    reminders: stored.reminders || [],
    lineItems: (stored.lineItems || []).map((line) => createLineItem(line)),
  };
}

function readDraft(key: string): { form: JobCardFormState; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(scopedKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.form) return null;
    return { form: mergeWithDefaults(parsed.form), savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

function writeDraft(key: string, form: JobCardFormState): void {
  try {
    localStorage.setItem(scopedKey(key), JSON.stringify({ form, savedAt: new Date().toISOString() }));
  } catch {
    // Storage can be full or blocked; autosave is best-effort.
  }
}

function clearDraft(key: string): void {
  try {
    localStorage.removeItem(scopedKey(key));
  } catch {
    // ignore
  }
}

function draftHasContent(form?: JobCardFormState | null): boolean {
  if (!form) return false;
  return Boolean(form.vehicle?.registrationNumber || form.customer?.name || (form.lineItems || []).length);
}

export function JobFlowWizard({ mode = 'job-card' }: { mode?: JobFlowMode }) {
  const isCounterSale = mode === 'counter-sale';
  const config = FLOW_CONFIG[mode];
  const flow = config.flow;
  const steps = flow.map((entry) => entry.step);
  const draftKey = config.draftKey;
  const listPath = config.listPath;
  const { id } = useParams();
  const isEdit = !isCounterSale && Boolean(id);
  // Editing a saved (unpaid) counter sale: /counter-sale/:id/edit
  const saleId = isCounterSale && id ? String(id) : null;
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { current } = useSelector((state: RootState) => state.jobCards);
  const user = useSelector((state: RootState) => state.auth.user);
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState<JobCardFormState>(() => createEmptyJobCardForm());
  // The server side id. Starts as the edited job card's id; a draft created so
  // the customer approval link can be shared is stored here too.
  const [persistedId, setPersistedId] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [maxStepReached, setMaxStepReached] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [attemptedSteps, setAttemptedSteps] = useState<number[]>([]);
  const [recoverable, setRecoverable] = useState<ReturnType<typeof readDraft>>(null);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [saleRef, setSaleRef] = useState<{ billNumber: string; createdAt?: string } | null>(null);
  const [loadingSale, setLoadingSale] = useState(Boolean(saleId));
  const [paymentOpen, setPaymentOpen] = useState(false);

  const currentUser = (user as any)?.name || (user as any)?.email || 'You';

  // ------------------------------------------------------------- bootstrapping
  useEffect(() => {
    setPersistedId(id ? String(id) : null);
    if (isEdit) {
      void dispatch(fetchJobCard(id as string));
      return () => undefined;
    }
    if (saleId) {
      let active = true;
      setLoadingSale(true);
      setRecoverable(null);
      getSale(saleId)
        .then((sale) => {
          if (!active) return;
          const status = sale?.payment?.status;
          if (sale?.source !== 'counter-sale' || status === 'Paid' || status === 'Cancelled') {
            dispatch(showToast({ severity: 'info', message: status === 'Paid' ? 'Paid bills cannot be edited' : status === 'Cancelled' ? 'Cancelled bills cannot be edited' : 'This bill cannot be edited here' }));
            navigate(listPath, { replace: true });
            return;
          }
          setForm(mapSaleToForm(sale));
          setSaleRef({ billNumber: sale.billNumber, createdAt: sale.createdAt });
          setMaxStepReached(steps.length - 1);
          setDirty(false);
        })
        .catch((err) => {
          if (!active) return;
          dispatch(showToast({ severity: 'error', message: errorMessage(err, 'Could not load the sale') }));
          navigate(listPath, { replace: true });
        })
        .finally(() => { if (active) setLoadingSale(false); });
      return () => { active = false; };
    }
    setForm(createEmptyJobCardForm());
    const stored = readDraft(draftKey);
    setRecoverable(draftHasContent(stored?.form) ? stored : null);
    return () => undefined;
    // steps, listPath and navigate are fixed for a mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isEdit, dispatch, isCounterSale, saleId, draftKey]);

  useEffect(() => {
    if (isEdit && current && current._id === id) {
      setForm(mapJobCardToForm(current));
      setMaxStepReached(steps.length - 1);
    }
  }, [isEdit, current, id]);

  // Merge only approval data, preserving unsaved service and customer edits.
  useEffect(() => {
    if (isCounterSale || !persistedId || submitting) return;
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await api.get(`/jobcards/${persistedId}`);
        if (active) {
          const next = mapJobCardToForm(response.data.data).approval;
          setForm(previous => JSON.stringify(previous.approval.history) === JSON.stringify(next.history) && previous.approval.status === next.status && previous.approval.respondedAt === next.respondedAt ? previous : { ...previous, approval: next });
        }
      } catch { /* Retain last known data; the next refresh retries. */ }
      finally { pending = false; }
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [persistedId, submitting, isCounterSale]);

  // Deep link / dashboard shortcuts, e.g. /jobcards/:id/edit?step=1
  useEffect(() => {
    const raw = searchParams.get('step');
    if (raw === null) return;
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < steps.length) {
      setCurrentStep(parsed);
      setMaxStepReached((m) => Math.max(m, parsed));
    }
    // Read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave new drafts to this browser. Edited job cards and counter sales are persisted on save.
  useEffect(() => {
    if (isEdit || saleId) return () => undefined;
    const timer = setTimeout(() => writeDraft(draftKey, form), 700);
    return () => clearTimeout(timer);
  }, [form, isEdit, saleId, draftKey]);

  // --------------------------------------------------------------- validation
  const stepResults = useMemo(() => flow.map((entry) => stepValidator(entry.validatorIndex)(form)), [form, flow]);

  const stepValidity = useMemo(
    () => Object.fromEntries(stepResults.map((result, index) => [index, result.valid])) as Record<number, boolean>,
    [stepResults]
  );

  const stepIssueCount = useMemo(() => {
    return Object.fromEntries(
      stepResults.map((result, index) => {
        const engaged = attemptedSteps.includes(index) || completedSteps.includes(index);
        const issues = result.summary.length || Object.keys(result.errors).length;
        return [index, engaged ? issues : 0];
      })
    ) as Record<number, number>;
  }, [stepResults, attemptedSteps, completedSteps]);

  const totals = useMemo(() => computeOrderSummary(form), [form]);

  // -------------------------------------------------------------- form updates
  const scrollTop = () => {
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const set = (patch: Partial<JobCardFormState>) => {
    setDirty(true);
    setForm((previous) => ({ ...previous, ...patch }));
  };

  const setSection: JobCardStepProps['setSection'] = (section, patch) => {
    setDirty(true);
    setForm((previous) => ({ ...previous, [section]: { ...(previous[section] as object), ...patch } }));
  };

  // --------------------------------------------------------------- navigation
  const handleContinue = async () => {
    const result = stepResults[currentStep];
    if (!result.valid) {
      setAttemptedSteps((previous) => (previous.includes(currentStep) ? previous : [...previous, currentStep]));
      dispatch(
        showToast({
          severity: 'error',
          message: `Please fix ${result.summary.length || Object.keys(result.errors).length} item(s) in ${
            steps[currentStep].label
          } before continuing`,
        })
      );
      scrollTop();
      return;
    }
    if (!isCounterSale && (flow[currentStep].validatorIndex === 3 || flow[currentStep].validatorIndex === 4) && persistedId) {
      setSubmitting(true);
      const action = await dispatch(updateJobCard({ id: persistedId, payload: buildJobCardPayload(form) }));
      setSubmitting(false);
      if (!action.type.endsWith('/fulfilled')) {
        dispatch(showToast({ severity: 'error', message: 'Could not save the order summary' }));
        return;
      }
    }
    if (!saleId) writeDraft(draftKey, form);
    setDirty(false);
    setCompletedSteps((previous) => (previous.includes(currentStep) ? previous : [...previous, currentStep]));
    setMaxStepReached((previous) => Math.max(previous, currentStep + 1));
    setCurrentStep((previous) => Math.min(previous + 1, steps.length - 1));
    scrollTop();
  };

  const handleBack = () => {
    if (currentStep === 0) {
      if (dirty && !isEdit) {
        setConfirmLeave(true);
        return;
      }
      navigate(listPath);
      return;
    }
    if (currentStep === 4 && dirty && !window.confirm('Go back with unsaved changes? Your changes will remain in this form.')) return;
    setCurrentStep((previous) => Math.max(previous - 1, 0));
    scrollTop();
  };

  const handleSaveDraft = async () => {
    if (saleId) {
      // A saved counter sale: keep it unpaid and store the changes on the server.
      setSubmitting(true);
      try {
        await saveCounterSale(saleId, form, { paidInFull: false, method: 'Cash' });
        setDirty(false);
        dispatch(showToast({ severity: 'success', message: 'Counter sale saved' }));
      } catch (err) {
        dispatch(showToast({ severity: 'error', message: errorMessage(err, 'Could not save the counter sale') }));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    writeDraft(draftKey, form);
    if (!persistedId) {
      setDirty(false);
      dispatch(showToast({ severity: 'success', message: 'Draft saved in this browser' }));
      return;
    }
    const action: any = await dispatch(updateJobCard({ id: persistedId, payload: buildJobCardPayload(form) }));
    if (action.type.endsWith('/fulfilled')) {
      setDirty(false);
      dispatch(showToast({ severity: 'success', message: 'Job card saved' }));
    } else {
      dispatch(showToast({ severity: 'error', message: action.payload || 'Could not save to the server' }));
    }
  };

  // ------------------------------------------- service list (steps 3 and 4)

  /** Create the job card as a draft when it does not exist yet. */
  const ensurePersisted = async (): Promise<string | null> => {
    if (persistedId) return persistedId;
    const action: any = await dispatch(createJobCard({ ...buildJobCardPayload(form), isDraft: true }));
    if (action.type.endsWith('/fulfilled') && action.payload?._id) {
      setPersistedId(action.payload._id);
      dispatch(showToast({ severity: 'info', message: 'Job card draft saved' }));
      return action.payload._id;
    }
    dispatch(showToast({ severity: 'error', message: action.payload || 'Could not save the job card' }));
    return null;
  };

  const recordAdvance = async (payload: AdvancePayload): Promise<boolean> => {
    // Until the job card exists the advance travels with the form (and is sent
    // on the first save), so no server round trip is needed.
    if (!persistedId) return false;
    try {
      await approvalApi.recordAdvance(persistedId, payload);
      return true;
    } catch (err: any) {
      dispatch(
        showToast({ severity: 'error', message: err?.response?.data?.error || 'Could not record the advance' })
      );
      return false;
    }
  };

  const share = async ({
    channels,
    message,
  }: {
    channels: string[];
    message?: string;
  }): Promise<{ link?: string; delivery?: DeliveryResult[] } | null> => {
    const targetId = await ensurePersisted();
    if (!targetId) return null;
    try {
      // Persist the currently displayed list and registered phone before sending.
      const saved: any = await dispatch(updateJobCard({ id: targetId, payload: buildJobCardPayload(form) }));
      if (!saved.type.endsWith('/fulfilled')) throw new Error(saved.payload || 'Could not save the service list');
      const result = await approvalApi.shareApproval(targetId, { channels, message });
      setForm((previous) => ({
        ...previous,
        approval: {
          ...previous.approval,
          status: result.status,
          sharedAt: result.sharedAt,
          channels,
          token: result.token,
        },
      }));
      const delivered = result.delivery?.some((entry) => entry.delivered);
      dispatch(
        showToast({
          severity: 'success',
          message: delivered ? 'Service list sent to the customer' : 'Approval link generated',
        })
      );
      return { link: result.link, delivery: result.delivery };
    } catch (err: any) {
      dispatch(
        showToast({ severity: 'error', message: err?.response?.data?.error || err?.message || 'Could not share the service list' })
      );
      return null;
    }
  };

  const setApproval = async (patch: Record<string, unknown>): Promise<boolean> => {
    if (!persistedId) return false;
    try {
      await approvalApi.updateApproval(persistedId, patch);
      return true;
    } catch (err: any) {
      dispatch(showToast({ severity: 'error', message: err?.response?.data?.error || 'Could not update the approval' }));
      return false;
    }
  };

  const skipApproval = async () => {
    if (persistedId && !(await setApproval({ status: 'skipped' }))) return;
    setForm(previous => ({ ...previous, approval: { ...previous.approval, status: 'skipped' } }));
    handleContinue();
  };

  const handleSubmit = async () => {
    const result = isCounterSale
      ? flow.map((entry) => stepValidator(entry.validatorIndex)(form)).reduce(
          (all, current) => ({ valid: all.valid && current.valid, errors: { ...all.errors, ...current.errors }, summary: [...all.summary, ...current.summary] }),
          { valid: true, errors: {} as Record<string, string>, summary: [] as string[] }
        )
      : validateJobCardForm(form);
    if (!result.valid) {
      const firstInvalid = stepResults.findIndex((step) => !step.valid);
      if (firstInvalid >= 0) {
        setCurrentStep(firstInvalid);
        setMaxStepReached((m) => Math.max(m, firstInvalid));
        setAttemptedSteps((previous) => (previous.includes(firstInvalid) ? previous : [...previous, firstInvalid]));
      }
      dispatch(showToast({ severity: 'error', message: 'Please fix the highlighted items before saving' }));
      scrollTop();
      return;
    }

    if (isCounterSale) {
      // Ask whether the customer paid; completeCounterSale saves the bill.
      setPaymentOpen(true);
      return;
    }

    setSubmitting(true);
    // A record may already exist even in "new" mode: sharing the service list
    // creates the job card as a draft so the approval link has something to point
    // at. Submit then updates that draft instead of creating a second card.
    const targetId = persistedId || (isEdit ? String(id) : null);
    const payload = targetId ? { ...buildJobCardPayload(form), isDraft: false } : buildJobCardPayload(form);
    const action: any = targetId
      ? await dispatch(updateJobCard({ id: targetId, payload }))
      : await dispatch(createJobCard(payload));
    setSubmitting(false);

    if (action.type.endsWith('/fulfilled')) {
      clearDraft(draftKey);
      dispatch(showToast({ severity: 'success', message: isEdit ? 'Job card updated' : 'Job card created' }));
      const newId = action.payload?._id || targetId || id;
      navigate(newId ? `/jobcards/${newId}` : '/jobcards');
    } else {
      dispatch(showToast({ severity: 'error', message: action.payload || 'Could not save the job card' }));
    }
  };

  const completeCounterSale = async (payment: CounterSalePayment) => {
    setSubmitting(true);
    try {
      const sale = await saveCounterSale(saleId, form, payment);
      if (!saleId) clearDraft(draftKey);
      setDirty(false);
      setPaymentOpen(false);
      const status = sale?.payment?.status;
      dispatch(showToast({
        severity: 'success',
        message: `Counter sale ${sale?.billNumber || ''} saved${status === 'Paid' ? ' and paid' : status === 'Pending' ? ' (part paid)' : ' (not paid yet)'}`,
      }));
      navigate(listPath);
    } catch (err) {
      setPaymentOpen(false);
      dispatch(showToast({ severity: 'error', message: errorMessage(err, 'Could not save the counter sale') }));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecover = () => {
    if (recoverable?.form) {
      setForm(recoverable.form);
      setDirty(true);
      dispatch(showToast({ severity: 'success', message: 'Unsaved draft restored' }));
    }
    setRecoverable(null);
  };

  const handleDiscard = () => {
    clearDraft(draftKey);
    setRecoverable(null);
    setAttemptedSteps([]);
    setForm(createEmptyJobCardForm());
    dispatch(showToast({ severity: 'info', message: 'Local draft discarded' }));
  };

  if (isEdit && !form.vehicle.registrationNumber && !current) {
    return <Loader label="Loading job card..." />;
  }
  if (saleId && loadingSale) {
    return <Loader label="Loading counter sale..." />;
  }

  const stepActions: JobCardStepActions = {
    mode,
    requiresApproval: config.requiresApproval,
    reference: isCounterSale ? saleRef?.billNumber : current?._id === persistedId ? current.jobCardNumber : persistedId || undefined,
    createdAt: isCounterSale ? saleRef?.createdAt : current?._id === persistedId ? current.createdAt : undefined,
    businessName: import.meta.env.VITE_BUSINESS_NAME || 'Your workshop',
    goNext: handleContinue,
    goBack: handleBack,
    save: handleSaveDraft,
    ensurePersisted,
    recordAdvance,
    share,
    setApproval,
    skip: skipApproval,
    currentUser,
    persisted: Boolean(persistedId),
    saving: submitting,
  };

  const StepComponent = flow[currentStep].Component;
  const engaged = attemptedSteps.includes(currentStep) || completedSteps.includes(currentStep);
  const stepErrors = engaged ? stepResults[currentStep].errors : {};
  const originalStepIndex = flow[currentStep].validatorIndex;
  const isReview = originalStepIndex === 3 || originalStepIndex === 4;
  const isLastStep = currentStep === steps.length - 1;

  return (
    <Box>
      {/* ------------------------------- header ------------------------------- */}
      {isReview ? <Paper sx={{ mb: 3.5, px: { xs: 2, md: 4 }, py: 1.5, borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}><Typography variant="h5" fontWeight={800}>{config.reviewTitle}</Typography><Stack direction="row" gap={1.5} alignItems="center" flexWrap="wrap">{originalStepIndex === 4 && <><Typography fontWeight={600}>Estimated Delivery</Typography><TextField type="date" size="small" value={form.estimatedDelivery.date} inputProps={{ 'aria-label': 'Estimated delivery date' }} onChange={e => set({ estimatedDelivery: { ...form.estimatedDelivery, date: e.target.value } })} /><TextField type="time" size="small" value={form.estimatedDelivery.time} inputProps={{ 'aria-label': 'Estimated delivery time' }} onChange={e => set({ estimatedDelivery: { ...form.estimatedDelivery, time: e.target.value } })} /></>}<Avatar>{currentUser[0]}</Avatar></Stack></Paper> : <>
      <Box sx={{ mb: 2.5 }}>
        <Button size="small" startIcon={<ArrowBackIcon />} onClick={() => navigate(listPath)} sx={{ mb: 0.5, ml: -0.5 }}>
          Back to {config.listLabel}
        </Button>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <AssignmentTurnedInIcon color="primary" />
              <Typography variant="h5" fontWeight={800}>
                {isEdit || saleId ? config.editTitle : config.title}{saleRef ? ` · ${saleRef.billNumber}` : ''}
              </Typography>
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {isEdit
                ? 'Update the booking and save your changes at any step'
                : saleId
                ? 'Change the bill, then complete the sale when the customer pays'
                : 'Progress is saved in this browser automatically as you type'}
            </Typography>
          </Box>

          <FormControlLabel
            control={
              <Switch checked={form.updateToCustomer} onChange={(e) => set({ updateToCustomer: e.target.checked })} />
            }
            label={<Typography variant="body2">Update to Customer</Typography>}
          />
        </Box>
      </Box>

      </>}
      {recoverable && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="contained" onClick={handleRecover}>
                Recover
              </Button>
              <Button size="small" onClick={handleDiscard}>
                Discard
              </Button>
            </Stack>
          }
        >
          An unsaved {isCounterSale ? 'counter sale' : 'job card'} draft from{' '}
          {recoverable.savedAt ? new Date(recoverable.savedAt).toLocaleString('en-IN') : 'earlier'} was found in this browser.
        </Alert>
      )}

      {/* ------------------------------ stepper ------------------------------- */}
      <Paper elevation={isReview ? 0 : undefined} sx={{ p: { xs: 1.5, sm: 2 }, mb: 2.5, borderRadius: 3, ...(isReview ? { bgcolor: 'transparent' } : {}) }}>
        <JobCardStepper
          steps={steps}
          currentStep={currentStep}
          maxStepReached={maxStepReached}
          completedSteps={completedSteps}
          stepValidity={stepValidity}
          stepIssueCount={stepIssueCount}
          onStepSelect={(next) => {
            setCurrentStep(next);
            scrollTop();
          }}
        />
        {!isReview && <><Divider sx={{ mb: 1.5 }} />
        <Typography variant="body2" color="text.secondary">
          <strong>{steps[currentStep].label}</strong> — step {currentStep + 1} of {steps.length}
        </Typography>
        </>}
      </Paper>

      {/* ---------------------------- step content --------------------------- */}
      <Box key={currentStep} sx={{ animation: 'stepEnter 220ms ease-out', '@keyframes stepEnter': { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'translateY(0)' } }, '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }}><StepComponent form={form} errors={stepErrors} set={set} setSection={setSection} actions={stepActions} /></Box>

      {/* ---------------------------- sticky footer --------------------------- */}
      {isReview ? <ReviewFooter form={form} set={set} summary={originalStepIndex === 4} busy={submitting} back={handleBack} save={handleSaveDraft} next={isCounterSale && isLastStep ? handleSubmit : handleContinue} nextLabel={isLastStep ? config.finalLabel : 'Save & Next'} user={currentUser} reference={stepActions.reference} createdAt={stepActions.createdAt} context={mode} /> : <>
      <Paper
        elevation={6}
        sx={{ position: 'sticky', bottom: 0, mt: 2.5, mx: -1, px: { xs: 1.5, sm: 2 }, py: 1.5, borderRadius: 3, zIndex: 5 }}
      >
        {(currentStep === 3 || currentStep === 4) && <Stack direction="row" flexWrap="wrap" gap={{ xs: 1, sm: 3 }} mb={1} aria-label="Order totals"><Typography variant="body2">Subtotal {formatCurrency(totals.subtotal)}</Typography><Typography variant="body2">Tax {formatCurrency(totals.tax)}</Typography><Typography variant="body2">Discount {formatCurrency(totals.lineDiscount + totals.discount)}</Typography><Typography fontWeight={800}>Grand Total {formatCurrency(totals.grandTotal)}</Typography></Stack>}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Button startIcon={<ArrowBackIcon />} onClick={handleBack} size={isMobile ? 'small' : 'medium'}>
            {currentStep === 0 ? 'Cancel' : 'Back'}
          </Button>

          {!isMobile && (
            <Typography variant="caption" color="text.secondary">
              {form.lineItems.length} item{form.lineItems.length === 1 ? '' : 's'} · Order total {formatCurrency(totals.total)}
            </Typography>
          )}

          <Stack direction="row" spacing={1}>
            {(!isEdit || currentStep === 4) && (
              <Button
                variant="outlined"
                startIcon={<SaveOutlinedIcon />}
                onClick={handleSaveDraft}
                size={isMobile ? 'small' : 'medium'}
              >
                {currentStep === 4 ? 'Save' : 'Save Draft'}
              </Button>
            )}
            {isLastStep ? (
              <Button
                variant="contained"
                color="primary"
                size={isMobile ? 'small' : 'large'}
                onClick={handleSubmit}
                disabled={submitting}
                startIcon={submitting ? <CircularProgress size={16} /> : undefined}
              >
                {submitting ? 'Saving…' : isEdit ? 'Save Changes' : config.finalLabel}
              </Button>
            ) : (
              <Button
                variant="contained"
                size={isMobile ? 'small' : 'large'}
                endIcon={<ArrowForwardIcon />}
                onClick={handleContinue}
                disabled={submitting}
              >
                Save &amp; Next
              </Button>
            )}
          </Stack>
        </Box>
      </Paper>

      </>}
      {isCounterSale && (
        <CounterSalePaymentDialog
          open={paymentOpen}
          payable={calculatePayableTotal(totals.grandTotal, form.orderSummary)}
          alreadyPaid={collectAdvances(form).reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0)}
          busy={submitting}
          onClose={() => setPaymentOpen(false)}
          onConfirm={completeCounterSale}
        />
      )}

      {/* -------------------------- unsaved changes guard --------------------- */}
      <Dialog open={confirmLeave} onClose={() => setConfirmLeave(false)}>
        <DialogTitle>Discard unsaved changes?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">Your draft is stored in this browser. Leave the new job card anyway?</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmLeave(false)}>Keep editing</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              setConfirmLeave(false);
              navigate(listPath);
            }}
          >
            Leave
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default function JobCardForm() {
  return <JobFlowWizard mode="job-card" />;
}
