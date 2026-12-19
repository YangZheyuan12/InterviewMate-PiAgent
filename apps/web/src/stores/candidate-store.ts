import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CandidateUser } from "../api/profile";

interface CandidateState {
  candidate: CandidateUser | null;
  setCandidate(candidate: CandidateUser): void;
  clearCandidate(): void;
}

export const useCandidateStore = create<CandidateState>()(
  persist(
    (set) => ({
      candidate: null,
      setCandidate: (candidate) => set({ candidate }),
      clearCandidate: () => set({ candidate: null }),
    }),
    {
      name: "interview-mate-candidate",
      partialize: (state) => ({ candidate: state.candidate }),
    },
  ),
);
