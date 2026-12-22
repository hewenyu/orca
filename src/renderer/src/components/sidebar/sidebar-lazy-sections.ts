import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'

export const AgentDashboardSidebarHost = lazyWithPreload(
  () => import('../dashboard/sidebar/AgentDashboardSidebarHost')
)
