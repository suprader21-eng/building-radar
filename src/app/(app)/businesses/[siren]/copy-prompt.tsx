"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopyPrompt({ text }: { text: string }) {
  const [done, setDone] = useState<"ok" | "err" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone("ok");
    } catch {
      setDone("err");
    }
    setTimeout(() => setDone(null), 2500);
  }
  return (
    <Button type="button" size="sm" variant="outline" onClick={copy}>
      {done === "ok" ? <Check className="size-4 text-emerald-400" /> : <Copy className="size-4" />}
      {done === "ok" ? "Copié" : done === "err" ? "Sélectionnez le texte" : "Copier le prompt"}
    </Button>
  );
}
