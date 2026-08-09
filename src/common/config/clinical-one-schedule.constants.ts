export const CLINICAL_ONE_SCHEDULE_INTERVAL_MINUTES = [10, 30, 60] as const;

export function isClinicalOneScheduleInterval(
  value: number,
): value is (typeof CLINICAL_ONE_SCHEDULE_INTERVAL_MINUTES)[number] {
  return CLINICAL_ONE_SCHEDULE_INTERVAL_MINUTES.some(
    (interval) => interval === value,
  );
}
