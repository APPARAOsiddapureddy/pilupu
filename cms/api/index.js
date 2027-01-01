// Vercel sends every request here (vercel.json).
import { create } from '../lib/cms.js';

const cms = create(process.env);
export default (req, res) => cms.handle(req, res);
