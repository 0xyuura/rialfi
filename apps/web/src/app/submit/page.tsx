"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Posts are submitted from their campaign page now. */
export default function SubmitMoved() {
  const router = useRouter();
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("campaign");
    router.replace(slug && /^[a-z0-9-]{1,80}$/.test(slug) ? `/campaigns/${slug}#submit` : "/campaigns");
  }, [router]);
  return null;
}
