// Vercel serverless function: the whole Express API (and link-preview pages) run behind this one entry.
// It is plain JS on purpose: the server is compiled by `npm run build` (tsc) into apps/server/dist first.
export { default } from '../apps/server/dist/vercel.js';
