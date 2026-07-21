import {
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
} from '@mui/material'
import type { Subject } from '../types/subject'
import StatusChip from './StatusChip'

type SortColumn =
  | 'subjectNumber'
  | 'registrationDate'
  | 'centralReviewDueDate'
  | 'overallStatus'

interface SubjectMonitoringTableProps {
  subjects: Subject[]
  sortBy: SortColumn
  sortDirection: 'asc' | 'desc'
  onSort: (column: SortColumn) => void

  page: number
  rowsPerPage: number
  count: number
  onPageChange: (page: number) => void
  onRowsPerPageChange: (rowsPerPage: number) => void
}

export default function SubjectMonitoringTable({
  subjects,
  sortBy,
  sortDirection,
  onSort,
  page,
  rowsPerPage,
  count,
  onPageChange,
  onRowsPerPageChange,
}: SubjectMonitoringTableProps) {
  return (
    <Paper
      elevation={1}
      sx={{
        borderRadius: 2,
        overflow: 'hidden',
      }}
    >
      <TableContainer sx={{ overflowX: 'auto' }}>
        <Table sx={{ minWidth: 900 }}>
          <TableHead>
            <TableRow
              sx={{
                backgroundColor: '#f8fafc',
              }}
            >
              <TableCell sx={{ fontWeight: 700 }}>
                <TableSortLabel
                  active={sortBy === 'subjectNumber'}
                  direction={
                    sortBy === 'subjectNumber' ? sortDirection : 'asc'
                  }
                  onClick={() => onSort('subjectNumber')}
                >
                  Subject Number / ZERO ID
                </TableSortLabel>
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>Site</TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                <TableSortLabel
                  active={sortBy === 'registrationDate'}
                  direction={
                    sortBy === 'registrationDate' ? sortDirection : 'asc'
                  }
                  onClick={() => onSort('registrationDate')}
                >
                  Registration Date
                </TableSortLabel>
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                NSC Assignment
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                <TableSortLabel
                  active={sortBy === 'centralReviewDueDate'}
                  direction={
                    sortBy === 'centralReviewDueDate'
                      ? sortDirection
                      : 'asc'
                  }
                  onClick={() => onSort('centralReviewDueDate')}
                >
                  Central Review Due Date
                </TableSortLabel>
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                <TableSortLabel
                  active={sortBy === 'overallStatus'}
                  direction={
                    sortBy === 'overallStatus' ? sortDirection : 'asc'
                  }
                  onClick={() => onSort('overallStatus')}
                >
                  Overall Status
                </TableSortLabel>
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                Traffic Light
              </TableCell>

              <TableCell sx={{ fontWeight: 700 }}>
                Last Sync Time
              </TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            {subjects.map((subject) => (
              <TableRow
                key={subject.subjectNumber}
                hover
                sx={{
                  transition: 'background-color 0.2s',
                  '&:hover': {
                    backgroundColor: '#f8fafc',
                  },
                }}
              >
                <TableCell>
                  <strong>{subject.subjectNumber}</strong>

                  {subject.zeroId !== subject.subjectNumber && (
                    <>
                      <br />
                      <span style={{ color: '#64748b' }}>
                        {subject.zeroId}
                      </span>
                    </>
                  )}
                </TableCell>

                <TableCell>{subject.site}</TableCell>

                <TableCell>{subject.registrationDate}</TableCell>

                <TableCell>{subject.nscAssignment}</TableCell>

                <TableCell>{subject.centralReviewDueDate}</TableCell>

                <TableCell>
                  <StatusChip value={subject.overallStatus} />
                </TableCell>

                <TableCell>
                  <StatusChip value={subject.trafficLight} />
                </TableCell>

                <TableCell>{subject.lastSyncTime}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <TablePagination
        component="div"
        count={count}
        page={page}
        rowsPerPage={rowsPerPage}
        rowsPerPageOptions={[5, 10, 25]}
        onPageChange={(_, newPage) => {
          onPageChange(newPage)
        }}
        onRowsPerPageChange={(event) => {
          onRowsPerPageChange(Number(event.target.value))
        }}
      />
    </Paper>
  )
}