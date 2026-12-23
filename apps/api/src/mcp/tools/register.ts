import type { McpDeps, McpSession } from '../mcp-session.js'
import { registerAdviceTools } from '../mcp-advice-tools.js'
import { registerBookingTools } from './booking-tools.js'
import { registerChildTools } from './child-tools.js'
import { registerComparisonTools } from './comparison-tools.js'
import { registerComfortTools } from './comfort-tools.js'
import { registerEntryTools } from './entry-tools.js'
import { registerReadTools } from './read-tools.js'
import { registerReceiptTools } from './receipt-tools.js'
import { registerRentalTools } from './rental-tools.js'
import { registerTaskTools } from './task-tools.js'
import { registerReportTools, registerStatusTools } from './status-tools.js'
import { registerPrefillTools } from './prefill-tools.js'

/** Register the complete tool set on the server after its session gate has been installed. */
export function registerSessionTools(session: McpSession, deps: McpDeps): void {
  registerStatusTools(session, deps)
  registerReadTools(session, deps)
  registerEntryTools(session, deps)
  registerReceiptTools(session, deps)
  registerAdviceTools(session.server)
  registerReportTools(session, deps)
  registerChildTools(session, deps)
  registerComfortTools(session, deps)
  registerRentalTools(session, deps)
  registerTaskTools(session, deps)
  registerBookingTools(session, deps)
  registerComparisonTools(session, deps)
  registerPrefillTools(session, deps)
}
