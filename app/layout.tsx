import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "FENICE ONE GLOBAL · Class 1",
    template: "%s | Fenice Investment System",
  },
  description:
    "Sistema di supporto decisionale per il Progetto 100.000 €: scenario globale, aziende innovative, portafoglio candidato e controllo umano.",
  applicationName: "FENICE ONE GLOBAL",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="it" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
