import { useSearchParams } from "next/navigation";

export function useInviteReturn() {
  const target = useSearchParams().get("redirect") ?? "";
  return /^\/invite\/[a-f0-9]{64}$/.test(target) ? target : null;
}
