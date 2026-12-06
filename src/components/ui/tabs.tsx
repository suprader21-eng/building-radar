"use client";
import * as T from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export function TabsList({ className, ...p }: T.TabsListProps) {
  return <T.List className={cn("inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-surface p-1", className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: T.TabsTriggerProps) {
  return <T.Trigger className={cn("rounded-md px-3 py-1 text-xs font-medium text-muted transition-colors data-[state=active]:bg-surface-2 data-[state=active]:text-fg hover:text-fg cursor-pointer", className)} {...p} />;
}
export const TabsContent = T.Content;
