import Link from "next/link";
import type { Metadata } from "next";
import CommandNavigation from "@/components/CommandNavigation";
import FeniceAnalytics from "@/components/FeniceAnalytics";
import master from "@/data/instrument-master.json";

export const metadata: Metadata = {
  title: "Analytics",
  robots: { index: false, follow: false },
};

export default function AnalyticsPage() {
  const sectors = master.instruments.map(item => ({
    key: item.exchangeMic + ":" + item.ticker,
    currency: item.currency,
    sector: item.sector,
  }));
  return (
    <div className="fenice-command-shell">
      <CommandNavigation />
      <main className="fenice-command min-h-screen px-3 pb-36 pt-4 text-white sm:px-6 lg:pb-10 lg:pt-6">
        <div className="mx-auto max-w-[1600px] space-y-5">
          <header className="fenice-command-hero rounded-3xl p-5 sm:p-8">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-200">FENICE ONE GLOBAL · Ideato da Orazio Romito</p>
            <h1 className="fenice-wordmark mt-2 text-3xl font-black sm:text-5xl">Analytics</h1>
            <p className="mt-2 text-sm text-slate-300">Patrimonio, rischio e risultati PAPER · consultazione privata in sola lettura</p>
            <div className="mt-4 flex flex-wrap gap-4 text-sm text-amber-200">
              <Link href="/performance" className="underline">Risultati e prove</Link>
              <Link href="/recupero-paper" className="underline">Registro privato</Link>
              <Link href="/terminal" className="underline">Terminale di ricerca</Link>
            </div>
          </header>
          <FeniceAnalytics sectors={sectors} />
        </div>
      </main>
    </div>
  );
}
