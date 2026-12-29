import { TriangleAlertIcon } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTheme } from '@/components/app/theme-context'
import { type DiagramResult, renderDiagram } from '@/lib/mermaid'
import { CodeBlockCopyButton } from './CopyButton'

/** A Mermaid diagram from its source, in the app's theme; the source itself until it is drawn, or if it can't be. */
export function MermaidDiagram({ source }: { source: string }) {
  const { resolvedTheme } = useTheme()
  // Only what a CSS selector can hold: the id also prefixes the ids inside the SVG.
  const id = `mermaid-${useId().replace(/[^\w-]/g, '')}`
  const [drawn, setDrawn] = useState<{ source: string; result: DiagramResult } | null>(null)

  useEffect(() => {
    let stale = false
    void renderDiagram(source, id, resolvedTheme).then((result) => {
      if (!stale) setDrawn({ source, result })
    })
    return () => {
      stale = true
    }
  }, [source, id, resolvedTheme])

  // While a theme change is redrawn, the diagram stays as it was; one of another source doesn't.
  const result = drawn?.source === source ? drawn.result : null

  return (
    <div className="group/code relative">
      {result?.ok ? (
        // Shrinks to fit down to half its natural size, then scrolls in its own box (contained like a code block's).
        <div className="overflow-x-auto rounded-lg border p-3 contain-inline-size">
          <div
            className="mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
            style={{ minWidth: result.width / 2, maxWidth: result.width }}
            dangerouslySetInnerHTML={{ __html: result.svg }}
          />
        </div>
      ) : (
        <>
          {result && (
            <p role="alert" className="mb-1.5 flex items-start gap-1.5 text-xs text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
              {/* Messages quote arrows like -->, which the font would join into one. */}
              <span className="[font-variant-ligatures:none]">
                {result.line !== null && `Line ${result.line}: `}
                {result.message}
              </span>
            </p>
          )}
          <pre>
            <code>{source}</code>
          </pre>
        </>
      )}
      <CodeBlockCopyButton getText={() => source} />
    </div>
  )
}
