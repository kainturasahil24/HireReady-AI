import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-navy-950 px-4 py-10 text-white">
      <div className="hero-glow absolute inset-0" aria-hidden />
      <div
        className="bg-grid-navy absolute inset-0 [mask-image:radial-gradient(80%_70%_at_50%_30%,black,transparent)]"
        aria-hidden
      />

      <main className="relative w-full max-w-md">
        <div className="flex justify-center">
          <Logo variant="dark" />
        </div>
        <div className="mt-7">{children}</div>
      </main>

      <footer className="relative mt-8 text-center text-xs text-white/50">
        © 2026 HireReady AI · AI output is a draft. Review it before you use it.
      </footer>
    </div>
  );
}
