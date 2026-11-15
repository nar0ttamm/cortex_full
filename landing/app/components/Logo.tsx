import Link from "next/link";

export function Logo({ compact = false, flush = false }: { compact?: boolean; flush?: boolean }) {
  if (compact) {
    return (
      <Link href="/" className="inline-flex items-center" aria-label="CortexFlow">
        <img src="/favicon.png" alt="" width={36} height={36} className="h-9 w-9 object-contain" />
      </Link>
    );
  }
  return (
    <Link
      href="/"
      className={flush ? "flex shrink-0 items-center pl-4 pr-2 md:pl-5 md:pr-3" : "inline-flex items-center"}
      aria-label="CortexFlow"
    >
      <img src="/logo-light.png" alt="CortexFlow" width={855} height={187} className="h-7 w-auto object-contain md:h-8" />
    </Link>
  );
}
