// Prints the PowerPoint manifest for a server address. Usage: node scripts/manifest.mjs https://qanda.example.com
// A running server gives out the same file at /manifest.xml.
import { manifest } from '../server/manifest.ts';
if (!process.argv[2]) { console.error('Usage: node scripts/manifest.mjs https://qanda.example.com'); process.exit(1); }
process.stdout.write(manifest(process.argv[2], process.env.ADDIN_ID, process.env.ADDIN_NAME));
