import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "HireReady AI — AI-powered career preparation",
    template: "%s · HireReady AI",
  },
  description:
    "Analyze your resume, match it to job descriptions, improve your content, practice mock interviews and follow a personal career roadmap.",
  applicationName: "HireReady AI",
  keywords: [
    "resume analyzer",
    "ATS score",
    "job matcher",
    "mock interview",
    "career roadmap",
    "AI career preparation",
  ],
};

export const viewport: Viewport = {
  themeColor: "#0a1226",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster
          position="top-center"
          mobileOffset={{ top: 80 }}
          richColors
          closeButton
        />
      </body>
    </html>
  );
}
