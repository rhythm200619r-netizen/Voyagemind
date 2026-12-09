import { useState, ReactNode } from 'react'
import {
  useFloating,
  autoUpdate,
  offset,
  flip,
  shift,
  useHover,
  useClick,
  useDismiss,
  useRole,
  useInteractions,
  FloatingPortal
} from '@floating-ui/react'
import { AnimatePresence, motion } from 'framer-motion'

interface InfoPopoverProps {
  children: ReactNode
  title: string
  description: string
  badge?: string
}

export default function InfoPopover({
  children,
  title,
  description,
  badge = 'AI Agent'
}: InfoPopoverProps) {
  const [isOpen, setIsOpen] = useState(false)

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'top',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(10),
      flip(),
      shift()
    ],
  })

  const hover = useHover(context, { delay: { open: 150, close: 0 } })
  const click = useClick(context)
  const dismiss = useDismiss(context)
  const role = useRole(context)

  const { getReferenceProps, getFloatingProps } = useInteractions([
    hover,
    click,
    dismiss,
    role,
  ])

  return (
    <>
      <span ref={refs.setReference} {...getReferenceProps()} className="inline-block cursor-help border-b border-dotted border-blue-500/50">
        {children}
      </span>
      <FloatingPortal>
        <AnimatePresence>
          {isOpen && (
            <motion.div
              ref={refs.setFloating}
              style={floatingStyles}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 5 }}
              className="z-[100] w-[260px] overflow-hidden rounded-2xl border border-slate-200 bg-white/95 p-4 text-slate-900 shadow-[0_16px_50px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-slate-400/20 dark:bg-[#111B33]/95 dark:text-slate-100 dark:shadow-[0_16px_50px_rgba(0,0,0,0.45)]"
              {...getFloatingProps()}
            >
              <div className="relative flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  {badge && (
                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700 ring-1 ring-inset ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25">
                      {badge}
                    </span>
                  )}
                  <span className="animate-pulse text-xs text-orange-500">✦</span>
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h4>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  )
}
