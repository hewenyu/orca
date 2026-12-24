import { formatUsageLimitResetClock } from '../../../../shared/agent-session/failures/agent-session-usage-limit'
import type {
  ExtraUsageBalance,
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

const CODEX_SESSION_WINDOW_MINUTES = 300
const CODEX_WEEKLY_WINDOW_MINUTES = 10080
const CODEX_MONTHLY_WINDOW_MINUTES = 43_200
const CODEX_WINDOW_DURATION_TOLERANCE_MINUTES = 1

export type CodexRateWindowSnapshot = {
  usedPercent?: unknown
  windowDurationMins?: unknown
  resetsAt?: unknown
}

export type CodexRateLimitWindowsSnapshot = {
  primary?: CodexRateWindowSnapshot | null
  secondary?: CodexRateWindowSnapshot | null
  individualLimit?: {
    remainingPercent?: unknown
    resetsAt?: unknown
  } | null
  credits?: {
    hasCredits?: boolean
    unlimited?: boolean
    balance?: string | number
  } | null
  planType?: unknown
}

export type RpcRateLimitResetCredits = {
  availableCount?: number
  totalEarnedCount?: number
  nextExpiresAt?: number | null
  credits?: {
    status?: string
    expiresAt?: number | string | null
    grantedAt?: number | string | null
  }[]
} | null

export type RpcRateLimitsResponse = {
  rateLimits?: CodexRateLimitWindowsSnapshot | null
  rateLimitResetCredits?: RpcRateLimitResetCredits
}

export type CodexAccountUsageRead = {
  account?: { type?: string; email?: string; planType?: string } | null
  rateLimits: ProviderRateLimits
  live?: boolean
}

export class CodexUsageApiKeyAuthError extends Error {
  constructor() {
    super('API key authentication requires a ChatGPT account for usage')
  }
}

type MappableWindow = CodexRateWindowSnapshot & { usedPercent: number }

function isMappableWindow(raw: CodexRateWindowSnapshot | null | undefined): raw is MappableWindow {
  return typeof raw?.usedPercent === 'number' && Number.isFinite(raw.usedPercent)
}

function classifyWindowDuration(raw: MappableWindow): 'session' | 'weekly' | null {
  const duration = raw.windowDurationMins
  if (typeof duration !== 'number' || !Number.isFinite(duration)) {
    return null
  }
  if (
    Math.abs(duration - CODEX_SESSION_WINDOW_MINUTES) <= CODEX_WINDOW_DURATION_TOLERANCE_MINUTES
  ) {
    return 'session'
  }
  if (Math.abs(duration - CODEX_WEEKLY_WINDOW_MINUTES) <= CODEX_WINDOW_DURATION_TOLERANCE_MINUTES) {
    return 'weekly'
  }
  return null
}

function classifyCodexRateLimitWindows(result: CodexRateLimitWindowsSnapshot | null | undefined) {
  const primary = isMappableWindow(result?.primary) ? result.primary : null
  const secondary = isMappableWindow(result?.secondary) ? result.secondary : null
  let session: MappableWindow | null = null
  let weekly: MappableWindow | null = null
  for (const window of [primary, secondary]) {
    if (!window) {
      continue
    }
    const kind = classifyWindowDuration(window)
    if (kind === 'session' && !session) {
      session = window
    } else if (kind === 'weekly' && !weekly) {
      weekly = window
    }
  }
  if (!session && primary && classifyWindowDuration(primary) === null) {
    session = primary
  }
  if (!weekly && secondary && classifyWindowDuration(secondary) === null) {
    weekly = secondary
  }
  return { session, weekly }
}

function mapCodexRateLimitWindow(
  raw: CodexRateWindowSnapshot | null | undefined,
  expectedWindowMinutes: number
): RateLimitWindow | null {
  if (!raw || typeof raw.usedPercent !== 'number' || !Number.isFinite(raw.usedPercent)) {
    return null
  }
  let resetDescription: string | null = null
  let resetsAt: number | null = null
  if (typeof raw.resetsAt === 'number' && Number.isFinite(raw.resetsAt) && raw.resetsAt > 0) {
    const date = new Date(raw.resetsAt * 1000)
    if (!Number.isNaN(date.getTime())) {
      resetsAt = date.getTime()
      resetDescription = formatUsageLimitResetClock(resetsAt, Date.now(), undefined, {
        short: true
      })
    }
  }
  return {
    usedPercent: Math.min(100, Math.max(0, raw.usedPercent)),
    windowMinutes: expectedWindowMinutes,
    resetsAt,
    resetDescription
  }
}

function mapCodexCredits(
  raw: CodexRateLimitWindowsSnapshot['credits'] | undefined
): ExtraUsageBalance | null {
  if (!raw || (raw.hasCredits !== true && raw.unlimited !== true)) {
    return null
  }
  const parsed =
    typeof raw.balance === 'string' && raw.balance.trim() !== '' ? Number(raw.balance) : raw.balance
  if ((typeof parsed !== 'number' || !Number.isFinite(parsed)) && raw.unlimited !== true) {
    return null
  }
  const balance = typeof parsed === 'number' && Number.isFinite(parsed) ? Math.max(0, parsed) : 0
  return {
    balance,
    unit: 'credits',
    unlimited: raw.unlimited === true,
    enabled: raw.hasCredits === true || raw.unlimited === true,
    disabledReason: null,
    resetsAt: null
  }
}

function parseCreditTimestamp(value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? value * 1000 : value
  }
  if (typeof value !== 'string' || !value.trim()) {
    return null
  }
  const trimmed = value.trim()
  const numeric = Number(trimmed)
  if (Number.isFinite(numeric)) {
    return numeric < 10_000_000_000 ? numeric * 1000 : numeric
  }
  const timestamp = Date.parse(trimmed)
  return Number.isFinite(timestamp) ? timestamp : null
}

function mapRpcRateLimitResetCredits(raw: RpcRateLimitResetCredits | undefined) {
  if (!raw) {
    return raw
  }
  if (typeof raw.availableCount !== 'number' || !Number.isFinite(raw.availableCount)) {
    return null
  }
  const credits = raw.credits?.map((credit) => ({
    status: credit.status?.toLowerCase() ?? 'unknown',
    expiresAt: parseCreditTimestamp(credit.expiresAt),
    grantedAt: parseCreditTimestamp(credit.grantedAt)
  }))
  const nextExpiry =
    credits
      ?.filter((credit) => credit.status === 'available')
      .map((credit) => credit.expiresAt)
      .filter((expiresAt): expiresAt is number => typeof expiresAt === 'number')
      .sort((a, b) => a - b)[0] ?? null
  return {
    availableCount: Math.max(0, Math.floor(raw.availableCount)),
    ...(typeof raw.totalEarnedCount === 'number' && Number.isFinite(raw.totalEarnedCount)
      ? { totalEarnedCount: Math.max(0, Math.floor(raw.totalEarnedCount)) }
      : {}),
    nextExpiresAt: parseCreditTimestamp(raw.nextExpiresAt) ?? nextExpiry,
    ...(credits ? { credits } : {})
  }
}

export function mapCodexRpcRateLimits(wrapper: RpcRateLimitsResponse): ProviderRateLimits {
  const classified = classifyCodexRateLimitWindows(wrapper?.rateLimits)
  const credits = mapRpcRateLimitResetCredits(wrapper?.rateLimitResetCredits)
  const extraUsage = mapCodexCredits(wrapper?.rateLimits?.credits)
  const session = mapCodexRateLimitWindow(classified.session, CODEX_SESSION_WINDOW_MINUTES)
  const weekly = mapCodexRateLimitWindow(classified.weekly, CODEX_WEEKLY_WINDOW_MINUTES)
  const individual = wrapper?.rateLimits?.individualLimit
  const monthly =
    session ||
    weekly ||
    typeof individual?.remainingPercent !== 'number' ||
    !Number.isFinite(individual.remainingPercent)
      ? null
      : mapCodexRateLimitWindow(
          { usedPercent: 100 - individual.remainingPercent, resetsAt: individual.resetsAt },
          CODEX_MONTHLY_WINDOW_MINUTES
        )
  const planType = wrapper?.rateLimits?.planType
  return {
    provider: 'codex',
    session,
    weekly,
    monthly,
    ...(credits !== undefined ? { rateLimitResetCredits: credits } : {}),
    ...(extraUsage ? { extraUsage } : {}),
    ...(typeof planType === 'string' ? { planType } : {}),
    updatedAt: Date.now(),
    error: null,
    status: 'ok'
  }
}
