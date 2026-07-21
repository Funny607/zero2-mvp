import SearchIcon from '@mui/icons-material/Search'
import {
    Box,
    Checkbox,
    FormControl,
    FormControlLabel,
    InputAdornment,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    TextField,
    Typography,
} from '@mui/material'

interface SubjectFiltersProps {
    search: string
    site: string
    overallStatus: string
    trafficLight: string
    overdueOnly: boolean
    sites: string[]
    onSearchChange: (value: string) => void
    onSiteChange: (value: string) => void
    onOverallStatusChange: (value: string) => void
    onTrafficLightChange: (value: string) => void
    onOverdueOnlyChange: (value: boolean) => void
}

export default function SubjectFilters({
    search,
    site,
    overallStatus,
    trafficLight,
    overdueOnly,
    sites,
    onSearchChange,
    onSiteChange,
    onOverallStatusChange,
    onTrafficLightChange,
    onOverdueOnlyChange,
}: SubjectFiltersProps) {
    return (
        <Paper
            elevation={1}
            sx={{
                p: 2,
                mb: 2,
                borderRadius: 2,
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 2,
                    alignItems: 'center',
                }}
            >
                <Typography
                    variant="h6"
                    sx={{
                        fontWeight: 700,
                        mb: 2,
                    }}
                >
                    Filters
                </Typography>
                <TextField
                    sx={{
                        minWidth: 300,
                    }}
                    label="Search subject number"
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    fullWidth
                    size="small"
                    slotProps={{
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon />
                                </InputAdornment>
                            ),
                        },
                    }}
                />

                <FormControl
                    size="small"
                    sx={{
                        minWidth: 220,
                    }}
                >
                    <InputLabel id="site-filter-label">Site</InputLabel>
                    <Select
                        labelId="site-filter-label"
                        label="Site"
                        value={site}
                        onChange={(event) => onSiteChange(event.target.value)}
                    >
                        <MenuItem value="">All sites</MenuItem>

                        {sites.map((siteName) => (
                            <MenuItem key={siteName} value={siteName}>
                                {siteName}
                            </MenuItem>
                        ))}
                    </Select>
                </FormControl>

                <FormControl
                    size="small"
                    sx={{
                        minWidth: 220,
                    }}
                >
                    <InputLabel id="status-filter-label">Overall status</InputLabel>
                    <Select
                        labelId="status-filter-label"
                        label="Overall status"
                        value={overallStatus}
                        onChange={(event) => onOverallStatusChange(event.target.value)}
                    >
                        <MenuItem value="">All statuses</MenuItem>
                        <MenuItem value="MISSING">Missing</MenuItem>
                        <MenuItem value="PENDING">Pending</MenuItem>
                        <MenuItem value="COMPLETE">Complete</MenuItem>
                        <MenuItem value="OVERDUE">Overdue</MenuItem>
                        <MenuItem value="NOT_APPLICABLE">Not applicable</MenuItem>
                    </Select>
                </FormControl>

                <FormControl
                    size="small"
                    sx={{
                        minWidth: 220,
                    }}
                >
                    <InputLabel id="traffic-light-filter-label">
                        Traffic light
                    </InputLabel>
                    <Select
                        labelId="traffic-light-filter-label"
                        label="Traffic light"
                        value={trafficLight}
                        onChange={(event) => onTrafficLightChange(event.target.value)}
                    >
                        <MenuItem value="">All traffic lights</MenuItem>
                        <MenuItem value="RED">Red</MenuItem>
                        <MenuItem value="AMBER">Amber</MenuItem>
                        <MenuItem value="GREEN">Green</MenuItem>
                        <MenuItem value="GREY">Grey</MenuItem>
                    </Select>
                </FormControl>

                <FormControlLabel
                    sx={{
                        m: 0,
                        whiteSpace: 'nowrap',
                    }}
                    control={
                        <Checkbox
                            checked={overdueOnly}
                            onChange={(event) =>
                                onOverdueOnlyChange(event.target.checked)
                            }
                        />
                    }
                    label="Overdue only"
                />
            </Box>
        </Paper>
    )
}