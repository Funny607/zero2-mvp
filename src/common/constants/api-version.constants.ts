import { VERSION_NEUTRAL } from '@nestjs/common';
import type { VersionValue } from '@nestjs/common/interfaces';

/**
 * Sprint 2 exposes the versioned contract while retaining the accepted
 * Sprint 1 paths until all API consumers have migrated.
 */
export const API_VERSIONS: VersionValue = [VERSION_NEUTRAL, '1'];
