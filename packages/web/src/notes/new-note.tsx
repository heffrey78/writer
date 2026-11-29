import { create } from "zustand";

/** A new note asked for (the palette, the Notes gallery): made at once, untitled, it opens in its modal (heffrey78/gh-writer#235). */
export const useNewNote = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({ open: false, set: (open) => set({ open }) }));
