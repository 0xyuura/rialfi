"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Passport was split into Profile (posts, engagement, accounts) and Rewards ($RLO, check-in, access). */
export default function PassportMoved() {
  const router = useRouter();
  useEffect(() => {
    const h = window.location.hash;
    const q = window.location.search;
    router.replace(h === "#rlo" || h === "#access" ? `/rewards${h}` : `/profile${q}${h}`);
  }, [router]);
  return null;
}
