type BrandMarkProps = {
  className: string
  alt?: string
}

export function BrandWordmark({ className, alt = '' }: BrandMarkProps) {
  return (
    <>
      <img
        src="/branding/trustchain-wordmark.png"
        alt={alt}
        className={`${className} brand-mark-for-dark`}
      />
      <img
        src="/branding/trustchain-wordmark-light.png"
        alt={alt}
        className={`${className} brand-mark-for-light`}
      />
    </>
  )
}
