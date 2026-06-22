import { defineConfig } from 'vite';

// Minimal Vite config. `open: true` pops the game open in your browser
// automatically when you run `npm run dev`.
//
// Honor the PORT env var: the preview launcher (autoPort) picks a free port
// and hands it over via PORT, but Vite ignores PORT by default — so read it
// here. When PORT is unset (a plain `npm run dev`), Vite uses its default 5173.
export default defineConfig({
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : undefined,
    open: true,
  },
});
