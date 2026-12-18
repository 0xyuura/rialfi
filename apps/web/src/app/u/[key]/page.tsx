"use client";

import { useParams } from "next/navigation";
import { ProfileView } from "@/components/profile-view";

export default function ProfilePage() {
  const { key } = useParams<{ key: string }>();
  return <ProfileView profileKey={key ? decodeURIComponent(key) : ""} follow />;
}
