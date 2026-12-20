import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors select-none disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-paper hover:bg-brand-hover active:translate-y-px',
        accent: 'bg-accent text-ink font-semibold hover:bg-accent-hover active:translate-y-px',
        secondary: 'bg-surface text-ink border border-line-strong hover:bg-subtle hover:border-ink/40',
        ghost: 'text-ink-2 hover:bg-ink/5 hover:text-ink',
        danger: 'bg-danger text-white hover:bg-danger/90',
        dangerOutline: 'bg-surface text-danger border border-danger/30 hover:bg-danger-50',
        subtle: 'bg-brand-50 text-ink hover:bg-brand-100',
      },
      size: {
        sm: 'h-8 px-3 text-sm rounded-md [&_svg]:size-4',
        md: 'h-10 px-4 text-sm rounded-lg [&_svg]:size-4',
        lg: 'h-12 px-5 text-base rounded-lg [&_svg]:size-5',
        xl: 'h-14 px-6 text-lg rounded-xl [&_svg]:size-5',
        icon: 'size-10 rounded-lg [&_svg]:size-5',
        iconSm: 'size-8 rounded-md [&_svg]:size-4',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, disabled, children, ...props }, ref) => {
    const cls = cn(buttonVariants({ variant, size }), className)
    if (asChild) return <Slot ref={ref} className={cls} {...props}>{children}</Slot> // Slot needs exactly one child
    return (
      <button ref={ref} className={cls} disabled={disabled || loading} {...props}>
        {loading ? <Loader2 className="animate-spin" /> : null}
        {children}
      </button>
    )
  },
)
Button.displayName = 'Button'
