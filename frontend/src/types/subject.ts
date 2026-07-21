export type OverallStatus =
  | 'MISSING'
  | 'PENDING'
  | 'COMPLETE'
  | 'OVERDUE'
  | 'NOT_APPLICABLE'

export type TrafficLight = 'RED' | 'AMBER' | 'GREEN' | 'GREY'

export interface Subject {
  subjectNumber: string
  zeroId: string
  site: string
  registrationDate: string
  nscAssignment: string
  centralReviewDueDate: string
  overallStatus: OverallStatus
  trafficLight: TrafficLight
  lastSyncTime: string
}