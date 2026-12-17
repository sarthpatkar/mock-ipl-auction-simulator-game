import type { Metadata } from 'next'
import Script from 'next/script'
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/rajdhani/latin-400.css'
import '@fontsource/rajdhani/latin-500.css'
import '@fontsource/rajdhani/latin-600.css'
import '@fontsource/rajdhani/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import { ThemeProvider, THEME_STORAGE_KEY } from '@/components/theme/ThemeProvider'
import { APP_NAME } from '@/lib/branding'
import './globals.css'

export const metadata: Metadata = {
  title: APP_NAME + ' | Play a mock IPL auction with friends',
  description: 'Host a private T20 cricket auction, bid against friends and compare your best XI. Try a practice auction before signing in.'
}

const themeInitScript = `
  (function () {
    try {
      var key = ${JSON.stringify(THEME_STORAGE_KEY)};
      var stored = window.localStorage.getItem(key);
      var theme = stored === 'light' || stored === 'dark' ? stored : 'dark';
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
    } catch (error) {
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.style.colorScheme = 'dark';
    }
  })();
`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <Script id="t20-theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
