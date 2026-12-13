import type { ReactNode } from 'react'
import * as D from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { create } from 'zustand'
import { cn } from '@/lib/utils'
import { Button } from './button'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** Right-hand drawer instead of a centred dialog. */
  side?: boolean
}

const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }

/** Centred dialog on desktop, bottom sheet on phones, or a right drawer with `side`. */
export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'md', side }: DialogProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[1px]" />
        <D.Content
          className={cn(
            'fixed z-50 flex flex-col bg-surface shadow-pop outline-none',
            side
              ? 'inset-y-0 right-0 w-full sm:max-w-xl border-l border-line'
              : cn('inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl', widths[size]),
          )}
          onOpenAutoFocus={(e) => { if (window.matchMedia('(pointer: coarse)').matches) e.preventDefault() }}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <D.Title className="text-base font-semibold leading-6">{title}</D.Title>
              {description ? <D.Description className="mt-0.5 text-sm text-ink-3">{description}</D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
            </div>
            <D.Close asChild>
              <Button variant="ghost" size="iconSm" aria-label="Close"><X /></Button>
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-subtle px-5 py-3 sm:rounded-b-xl">{footer}</div> : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

// ---- confirm(): promise-based replacement for window.confirm ----

interface ConfirmReq { title: string; body?: string; confirmLabel?: string; danger?: boolean; resolve: (ok: boolean) => void }
const useConfirmStore = create<{ req?: ConfirmReq }>(() => ({}))

export function confirm(opts: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => useConfirmStore.setState({ req: { ...opts, resolve } }))
}

export function ConfirmHost() {
  const req = useConfirmStore((s) => s.req)
  const close = (ok: boolean) => {
    req?.resolve(ok)
    useConfirmStore.setState({ req: undefined })
  }
  return (
    <Dialog
      open={!!req}
      onOpenChange={(o) => !o && close(false)}
      title={req?.title ?? ''}
      size="sm"
      footer={
        <>
          <Button onClick={() => close(false)}>Go back</Button>
          <Button variant={req?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
            {req?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-2">{req?.body ?? 'Are you sure?'}</p>
    </Dialog>
  )
}
