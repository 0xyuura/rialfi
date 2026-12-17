import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { WalletProvider } from "@/lib/wallet";
import { Shell } from "@/components/shell";
import { FxRoot } from "@/components/fx-root";

export const metadata: Metadata = {
  // Absolute base for shared images (the flex card under a profile link).
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  title: "RialFi",
  description: "Post about Rialo, get a score with the reasons behind it, and use your reputation to unlock partner access.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF9F6" },
    { media: "(prefers-color-scheme: dark)", color: "#0F1419" },
  ],
};

// Runs before first paint so the page never flashes the wrong theme. "system" (the default) follows the OS setting.
// Entrances (DESIGN.md, revision 7) only hide content when motion is allowed and the script that reveals it runs.
const themeBoot = `try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('fx')}catch(e){}try{var t=localStorage.getItem('rialfi.theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <WalletProvider>
          <Shell>{children}</Shell>
          <FxRoot />
        </WalletProvider>
      </body>
    </html>
  );
}
