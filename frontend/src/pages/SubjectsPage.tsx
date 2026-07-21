import { useMemo, useState } from 'react'
import { Box, Container, Typography } from '@mui/material'
import SubjectFilters from '../components/SubjectFilters'
import SubjectMonitoringTable from '../components/SubjectMonitoringTable'
import type { Subject } from '../types/subject'

// These can be removed when connecting the backened to frontend, they are just examples to test the code
const mockSubjects: Subject[] = [
    {
        subjectNumber: 'ZERO-001',
        zeroId: 'ZERO-001',
        site: 'Sydney',
        registrationDate: '2026-07-01',
        nscAssignment: 'John Smith',
        centralReviewDueDate: '2026-07-15',
        overallStatus: 'PENDING',
        trafficLight: 'AMBER',
        lastSyncTime: '2026-07-22T10:30:00',
    },
    {
        subjectNumber: 'ZERO-002',
        zeroId: 'ZERO-002',
        site: 'Melbourne',
        registrationDate: '2026-07-02',
        nscAssignment: 'Sarah Lee',
        centralReviewDueDate: '2026-07-16',
        overallStatus: 'COMPLETE',
        trafficLight: 'GREEN',
        lastSyncTime: '2026-07-22T11:15:00',
    },
    {
        subjectNumber: 'ZERO-003',
        zeroId: 'ZERO-003',
        site: 'Brisbane',
        registrationDate: '2026-06-20',
        nscAssignment: 'David Wong',
        centralReviewDueDate: '2026-07-04',
        overallStatus: 'OVERDUE',
        trafficLight: 'RED',
        lastSyncTime: '2026-07-21T16:45:00',
    },
]

export default function SubjectsPage() {
    const [search, setSearch] = useState('')
    const [site, setSite] = useState('')
    const [overallStatus, setOverallStatus] = useState('')
    const [trafficLight, setTrafficLight] = useState('')
    const [overdueOnly, setOverdueOnly] = useState(false)

    const [sortBy, setSortBy] = useState<
        | 'subjectNumber'
        | 'registrationDate'
        | 'centralReviewDueDate'
        | 'overallStatus'
    >('subjectNumber')

    const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
    const [page, setPage] = useState(0)
    const [rowsPerPage, setRowsPerPage] = useState(5)

    const sites = useMemo(
        () => [...new Set(mockSubjects.map((subject) => subject.site))].sort(),
        [],
    )

    const filteredSubjects = useMemo(() => {
        const normalisedSearch = search.trim().toLowerCase()

        const filtered = mockSubjects.filter((subject) => {
            const matchesSearch =
                normalisedSearch === '' ||
                subject.subjectNumber.toLowerCase().includes(normalisedSearch) ||
                subject.zeroId.toLowerCase().includes(normalisedSearch)

            const matchesSite = site === '' || subject.site === site

            const matchesStatus =
                overallStatus === '' ||
                subject.overallStatus === overallStatus

            const matchesTrafficLight =
                trafficLight === '' ||
                subject.trafficLight === trafficLight

            const matchesOverdue =
                !overdueOnly || subject.overallStatus === 'OVERDUE'

            return (
                matchesSearch &&
                matchesSite &&
                matchesStatus &&
                matchesTrafficLight &&
                matchesOverdue
            )
        })

        const sorted = [...filtered].sort((a, b) => {
            const first = a[sortBy]
            const second = b[sortBy]

            if (first < second) {
                return sortDirection === 'asc' ? -1 : 1
            }

            if (first > second) {
                return sortDirection === 'asc' ? 1 : -1
            }

            return 0
        })

        return sorted
    }, [
        search,
        site,
        overallStatus,
        trafficLight,
        overdueOnly,
        sortBy,
        sortDirection,
    ])
    const paginatedSubjects = filteredSubjects.slice(
        page * rowsPerPage,
        page * rowsPerPage + rowsPerPage,
    )
    const handleSort = (
        column:
            | 'subjectNumber'
            | 'registrationDate'
            | 'centralReviewDueDate'
            | 'overallStatus',
    ) => {
        if (sortBy === column) {
            setSortDirection((currentDirection) =>
                currentDirection === 'asc' ? 'desc' : 'asc',
            )
        } else {
            setSortBy(column)
            setSortDirection('asc')
        }
    }

    return (
        <Box
            component="main"
            sx={{
                minHeight: '100vh',
                py: 4,
            }}
        >
            <Container
                maxWidth={false}
                sx={{
                    px: { xs: 2, sm: 3, md: 4 },
                }}
            >
                <Box
                    sx={{
                        mb: 3,
                        textAlign: 'center',
                    }}
                >
                    <Typography
                        variant="h4"
                        component="h1"
                        sx={{
                            fontWeight: 700,
                        }}
                    >
                        Stage 1 Subject Monitoring
                    </Typography>

                    <Typography
                        variant="body1"
                        color="text.secondary"
                        sx={{ mt: 1 }}
                    >
                        View and monitor subject registration, review status, and overdue
                        items.
                    </Typography>
                </Box>

                <SubjectFilters
                    search={search}
                    site={site}
                    overallStatus={overallStatus}
                    trafficLight={trafficLight}
                    overdueOnly={overdueOnly}
                    sites={sites}
                    onSearchChange={setSearch}
                    onSiteChange={setSite}
                    onOverallStatusChange={setOverallStatus}
                    onTrafficLightChange={setTrafficLight}
                    onOverdueOnlyChange={setOverdueOnly}
                />

                <SubjectMonitoringTable
                    subjects={paginatedSubjects}
                    sortBy={sortBy}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    page={page}
                    rowsPerPage={rowsPerPage}
                    count={filteredSubjects.length}
                    onPageChange={setPage}
                    onRowsPerPageChange={(newRowsPerPage) => {
                        setRowsPerPage(newRowsPerPage)
                        setPage(0)
                    }}
                />
            </Container>
        </Box>
    )
}