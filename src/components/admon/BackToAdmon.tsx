import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { cleanSearch, type AdmonSearch } from "@/lib/admon-board";

export const ADMON_SEARCH_KEY = "admon:search";
/** Returns to the tab and filters the person was using before opening a file. */
export function BackToAdmon() {
  const [search, setSearch] = useState<AdmonSearch>({});
  useEffect(() => {
    try { setSearch(cleanSearch(JSON.parse(sessionStorage.getItem(ADMON_SEARCH_KEY) ?? "{}") as Record<string, unknown>)); } catch { /* no saved view */ }
  }, []);
  return <Link to="/admon" search={search} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-navy"><ArrowLeft className="h-4 w-4" /> Contratación ADMON</Link>;
}
