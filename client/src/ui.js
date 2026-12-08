/** Second visual design (sidebar, action lists). Chosen at build time with VITE_UI=2. */
export const UI2 = import.meta.env.VITE_UI !== '1'; // default design; VITE_UI=1 builds the first (teal) design
