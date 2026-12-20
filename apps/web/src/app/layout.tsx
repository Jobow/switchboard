import type { Metadata } from "next";
import { Alata, Instrument_Sans, Red_Hat_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { COLOR_THEME_INIT_SCRIPT } from "@/lib/colorThemes";
import "./css/globals.css";

const alata = Alata({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-alata",
  display: "swap",
});

const instrument = Instrument_Sans({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-instrument",
  display: "swap",
});

const redHatMono = Red_Hat_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  variable: "--font-redhat-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Switchboard",
  description: "Team switchboard for local and cloud LLM routing",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: COLOR_THEME_INIT_SCRIPT }} />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=block"
          rel="stylesheet"
        />
      </head>
      <body
        className={`${alata.variable} ${instrument.variable} ${redHatMono.variable} font-body antialiased bg-light-background text-light-on-background dark:bg-dark-background dark:text-dark-on-background`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
