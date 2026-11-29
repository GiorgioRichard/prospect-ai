import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { THEME_COOKIE, parseThemePreference, themeAttribute } from "@/lib/theme";
import "./globals.css";

// Inter (SIL OFL 1.1), baixada no build e servida pelo próprio app: sem CDN em runtime.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Prospect AI", template: "%s · Prospect AI" },
  description: "Oportunidades comerciais a partir de sinais digitais verificáveis.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { readonly children: ReactNode }) {
  // Tema resolvido no servidor: sem flash e sem script inline (CSP com nonce).
  const theme = themeAttribute(parseThemePreference((await cookies()).get(THEME_COOKIE)?.value));
  return (
    <html lang="pt-BR" className={inter.variable} data-theme={theme} suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:shadow-[var(--shadow-raised)] focus:px-4 focus:py-2"
        >
          Pular para o conteúdo
        </a>
        {children}
      </body>
    </html>
  );
}
