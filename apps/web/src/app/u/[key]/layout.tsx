import type { Metadata } from "next";
import type { ReactNode } from "react";

/** A shared profile link shows the creator's flex card (app/card/[key]) as its preview image on X. */
export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  const k = decodeURIComponent(key);
  const title = /^[A-Za-z0-9_]{1,15}$/.test(k) ? `@${k} on RialFi` : "A creator on RialFi";
  const image = { url: `/card/${encodeURIComponent(k)}`, width: 1200, height: 630, alt: `${title}: tier, rank and points` };
  return {
    title,
    openGraph: { title, type: "profile", images: [image] },
    twitter: { card: "summary_large_image", title, images: [image] },
  };
}

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return children;
}
