"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function NotificationActions({ unreadOnly }: { unreadOnly: boolean }) {
  const router = useRouter();
  const call = async (method: string, body?: unknown) => {
    await fetch("/api/notifications", { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    router.refresh();
  };
  return (
    <>
      <Button asChild variant="ghost" size="sm"><Link href={unreadOnly ? "/notifications" : "/notifications?unread=1"}>{unreadOnly ? "Toutes" : "Non lues uniquement"}</Link></Button>
      <Button variant="outline" size="sm" onClick={() => call("PATCH", { all: true })}><CheckCheck className="size-4" /> Tout marquer comme lu</Button>
      <Button variant="ghost" size="sm" onClick={() => confirm("Supprimer les notifications lues ?") && call("DELETE")}><Trash2 className="size-4" /></Button>
    </>
  );
}
