// Titik masuk Vercel Functions. Seluruh route /api/* diteruskan ke Express
// (lihat rewrites di vercel.json); Express tetap menerima path aslinya.
import app from '../server/index.js';

export default app;
