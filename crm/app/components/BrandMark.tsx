import Link from 'next/link';

/** Light and dark logos swap with the `dark` class on <html>. */
export function BrandMark({
  compact = false,
  flush = false,
  href = '/',
}: {
  compact?: boolean;
  flush?: boolean;
  href?: string;
}) {
  if (compact) {
    return (
      <Link href={href} className="inline-flex shrink-0 items-center" aria-label="CortexFlow">
        <img src="/favicon.png" alt="" width={32} height={32} className="h-8 w-8 object-contain" />
      </Link>
    );
  }
  const size = flush ? 'h-6 sm:h-7' : 'h-7 sm:h-8';
  return (
    <Link
      href={href}
      aria-label="CortexFlow"
      className={flush ? 'flex shrink-0 items-center border-r border-[var(--border)] px-4 lg:w-[228px] lg:px-5' : 'inline-flex min-w-0 items-center'}
    >
      <img src="/logo-light.png" alt="CortexFlow" width={855} height={187} className={`${size} w-auto max-w-[180px] object-contain dark:hidden`} />
      <img src="/logo-dark.png" alt="CortexFlow" width={959} height={223} className={`${size} hidden w-auto max-w-[180px] object-contain dark:block`} />
    </Link>
  );
}
