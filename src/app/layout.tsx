import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Building Radar", template: "%s · Building Radar" },
  description: "Détection de chantiers et d'opportunités commerciales pour les artisans du bâtiment.",
  robots: { index: false, follow: false }, // données DVF : indexation interdite
};
export const viewport: Viewport = { themeColor: "#111316", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem('br-theme')==='light')document.documentElement.classList.add('light')}catch(e){}` }} />
      </head>
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
