import type { SvgIconProps } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded';
import { INSPECTION_STATUS_META } from '../../services/estimate/config';
import type { InspectionStatus } from '../../services/estimate/types';

const ICONS = {
  good: CheckCircleRoundedIcon,
  attention: WarningAmberRoundedIcon,
  critical: ErrorRoundedIcon,
  na: RemoveCircleOutlineRoundedIcon,
} as const;

/** The MUI icon for an inspection status, in the status colour. */
export default function InspectionStatusIcon({ status, sx, ...props }: { status: InspectionStatus } & SvgIconProps) {
  const Icon = ICONS[status] || RemoveCircleOutlineRoundedIcon;
  return <Icon aria-hidden="true" fontSize="inherit" sx={{ color: INSPECTION_STATUS_META[status]?.hex, verticalAlign: 'middle', ...sx }} {...props} />;
}

/** A small warning icon to put in front of a validation message. */
export function WarningMark(props: SvgIconProps) {
  return <WarningAmberRoundedIcon aria-hidden="true" fontSize="inherit" {...props} sx={{ verticalAlign: '-0.15em', mr: 0.5, ...props.sx }} />;
}
