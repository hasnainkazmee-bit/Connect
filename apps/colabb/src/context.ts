import { createContext, useContext, type ReactNode } from "react";
import type { Company, Session, Network } from "./types";
export type Context = {
  session: Session;
  company?: Company;
  network: Network;
  revision: number;
  setJobSection: (section: "jobs" | "mine" | null) => void;
  refresh: () => void;
  setSession: (s: Session) => void;
  open: (c: ReactNode) => void;
  close: (saved?: unknown) => void;
  toast: (s: string) => void;
  leave: (action: () => void | Promise<void>) => void;
  admin: boolean;
  // Sign in is the default; explicit account-creation links request registration.
  signIn: (returnTo?: unknown, mode?: "login" | "register") => void;
  createCompany: () => void;
};
export const AppContext = createContext<Context>(null!);
export const useApp = () => useContext(AppContext);
