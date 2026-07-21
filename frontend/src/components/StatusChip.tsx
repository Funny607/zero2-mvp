import { Chip } from '@mui/material'
import type { OverallStatus, TrafficLight } from '../types/subject'

type StatusValue = OverallStatus | TrafficLight

interface StatusChipProps {
  value: StatusValue
}

const labels: Record<StatusValue, string> = {
  MISSING: 'Missing',
  PENDING: 'Pending',
  COMPLETE: 'Complete',
  OVERDUE: 'Overdue',
  NOT_APPLICABLE: 'Not applicable',
  RED: 'Red',
  AMBER: 'Amber',
  GREEN: 'Green',
  GREY: 'Grey',
}

const colours: Record<
  StatusValue,
  'default' | 'success' | 'warning' | 'error' | 'info'
> = {
  MISSING: 'error',
  PENDING: 'warning',
  COMPLETE: 'success',
  OVERDUE: 'error',
  NOT_APPLICABLE: 'default',
  RED: 'error',
  AMBER: 'warning',
  GREEN: 'success',
  GREY: 'default',
}

export default function StatusChip({ value }: StatusChipProps) {
  return (
    <Chip
      label={labels[value]}
      color={colours[value]}
      size="small"
      variant="filled"
      sx={{
        minWidth: 88,
        fontWeight: 600,
      }}
    />
  )
}