"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { apiRequest } from "@/lib/api";

export function useBrand() {
  return useQuery({
    queryKey: ["brand"],
    queryFn: () => apiRequest<{brand: string; logo: string; directory: boolean}>("/server/brand", { skipAuth: true }),
    staleTime: 60000,
    retry: false,
  });
}

export function Brand({ compact = false }: { compact?: boolean }) {
  const { data } = useBrand();
  const name = data?.brand || "Workly";
  useEffect(() => {
    if (!data) return;
    if (name !== "Workly") document.title = name + " | Project management";
    if (!data.logo) return;
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = "data:image/png;base64," + data.logo;
    document.head.appendChild(icon);
    return () => icon.remove();
  }, [data, name]);
  return <>
    {data?.logo ? <span className="inline-block size-7 shrink-0 rounded-md bg-contain bg-center bg-no-repeat" style={{backgroundImage: `url(data:image/png;base64,${data.logo})`}} /> :
      <span className="brand-mark bg-ink text-white">{name[0]}</span>}
    {!compact && name}
  </>;
}
