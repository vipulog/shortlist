// Vite replaces MODE at build time. URLs and stored state cannot switch workspaces.
export const isDemo = import.meta.env.MODE === 'demo';
