import type { ButtonHTMLAttributes } from 'react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'outline' | 'ghost'
}

const variantClasses = {
  default: 'button-primary',
  outline: 'button-secondary',
  ghost: 'button-quiet',
} as const

export function Button({ variant = 'default', className = '', ...props }: ButtonProps) {
  return <button className={`button ${variantClasses[variant]} ${className}`.trim()} {...props} />
}
