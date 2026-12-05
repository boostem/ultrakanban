import type { SettingReport } from '@shared/domain'
import { formatCost, formatTokens } from '@/lib/format'

const percent = (rate: number) => `${Math.round(rate * 100)}%`

/** Cost per ticket and success rate of each model and effort, on the tickets it did most of the work on. */
export function SettingsTable({ settings }: { settings: SettingReport[] }) {
  if (!settings.length) {
    return <p className="text-sm text-muted-foreground">No ticket has been finished or given up on yet.</p>
  }
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-[13px]">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="px-2 py-2 sm:px-3 text-left font-medium">
              Model
            </th>
            <th scope="col" className="hidden px-2 py-2 sm:px-3 text-left font-medium sm:table-cell">
              Effort
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium whitespace-nowrap">
              Tickets
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium whitespace-nowrap">
              Finished
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium whitespace-nowrap">
              Success
            </th>
            <th
              scope="col"
              className="px-2 py-2 sm:px-3 text-right font-medium whitespace-nowrap"
              title="Average over the tickets whose runs reported a cost, else tokens"
            >
              Per ticket
            </th>
          </tr>
        </thead>
        <tbody>
          {settings.map((setting) => (
            <tr key={`${setting.model}/${setting.effort}`} className="border-b last:border-0 hover:bg-muted/50">
              <th scope="row" className="px-2 py-2 sm:px-3 text-left font-medium">
                {setting.model}
                {/* Narrow screens have no Effort column: it goes under the model. */}
                <span className="block text-xs font-normal text-muted-foreground sm:hidden">{setting.effort}</span>
              </th>
              <td className="hidden px-2 py-2 sm:px-3 text-left sm:table-cell">{setting.effort}</td>
              <td className="px-2 py-2 sm:px-3 text-right tabular-nums">{setting.tickets}</td>
              <td className="px-2 py-2 sm:px-3 text-right tabular-nums">{setting.finished}</td>
              <td className="px-2 py-2 sm:px-3 text-right tabular-nums">{percent(setting.successRate)}</td>
              <td
                className="px-2 py-2 sm:px-3 text-right tabular-nums"
                title={`${formatTokens(setting.tokens)} tokens`}
              >
                {setting.costUsd !== null ? formatCost(setting.costUsd) : `${formatTokens(setting.tokens)} tokens`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
