import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
  title: "StudyRAG AI — Ôn tập trắc nghiệm thông minh",
  description:
    "Ứng dụng học tập trắc nghiệm AI chạy local với Gemini & Pinecone RAG",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-[#fbfbfa] text-zinc-900 dark:bg-[#0c0d10] dark:text-zinc-100 transition-colors">
        {children}
      </body>
    </html>
  );
}
