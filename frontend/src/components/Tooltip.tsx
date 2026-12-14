import { useState, useRef, useMemo, cloneElement, ReactElement, type Ref } from 'react'
import {
  useFloating,
  autoUpdate,
  offset,
  flip,
  shift,
  arrow,
  useHover,
  useFocus,
  useRole,
  useInteractions,
  useMergeRefs,
  FloatingPortal,
  Placement
} from '@floating-ui/react'

interface TooltipProps {
  children: ReactElement
  label: string
  placement?: Placement
  delay?: number
}

export default function Tooltip({
  children,
  label,
  placement = 'top',
  delay = 200
}: TooltipProps) {
  const [isOpen, setIsOpen] = useState(false)
  const arrowRef = useRef<HTMLDivElement>(null)

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip(),
      shift(),
      arrow({ element: arrowRef })
    ],
  })

  const hover = useHover(context, { delay, move: false })
  const focus = useFocus(context)
  const role = useRole(context, { role: 'tooltip' })

  const { getReferenceProps, getFloatingProps } = useInteractions([
    hover,
    focus,
    role,
  ])

  const { x: arrowX, y: arrowY } = context.middlewareData.arrow || {}
  const staticSide = useMemo(() => {
    return {
      top: 'bottom',
      right: 'left',
      bottom: 'top',
      left: 'right',
    }[context.placement.split('-')[0]] as string
  }, [context.placement])

  const childRef = (children as ReactElement & { ref?: Ref<unknown> }).ref
  const mergedRef = useMergeRefs([refs.setReference, childRef])
  const referenceProps = getReferenceProps(
    children.props && typeof children.props === 'object' ? (children.props as Record<string, unknown>) : {},
  )

  return (
    <>
      {cloneElement(children, {
        ...referenceProps,
        ref: mergedRef,
      })}
      <FloatingPortal>
        {isOpen ? (
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            className="z-[100] pointer-events-none rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-50 shadow-lg backdrop-blur-md transition-opacity duration-150 dark:border-slate-400/25 dark:bg-[#111B33]"
            {...getFloatingProps()}
          >
            {label}
            <div
              ref={arrowRef}
              className="absolute h-2 w-2 rotate-45 border-b border-r border-slate-800 bg-slate-900 dark:border-slate-400/25 dark:bg-[#111B33]"
              style={{
                left: arrowX != null ? `${arrowX}px` : '',
                top: arrowY != null ? `${arrowY}px` : '',
                [staticSide]: '-4.5px',
              }}
            />
          </div>
        ) : null}
      </FloatingPortal>
    </>
  )
}
