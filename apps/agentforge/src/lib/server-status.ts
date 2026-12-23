import { useQuery } from "@tanstack/react-query";

export type ServerStatus = {
  /** True when agents reply with sample text because no OpenAI key is set. */
  demo: boolean;
  auth: "clerk" | "local";
  database: "postgres" | "embedded";
};

export function useServerStatus() {
  return useQuery({
    queryKey: ["/status"],
    queryFn: async (): Promise<ServerStatus> => {
      const res = await fetch(`${import.meta.env.BASE_URL}api/status`);
      if (!res.ok) throw new Error(`Status check failed: ${res.status}`);
      return (await res.json()) as ServerStatus;
    },
    staleTime: Infinity,
  });
}
