/**
 * Builds the data-entry workbook from a made-up structure and data, for testing in Excel.
 *   npx vite build --ssr tools/sample-workbook.ts --outDir <dir> && node <dir>/sample-workbook.js <out.xlsx>
 */
import { writeFileSync } from 'node:fs'
import { buildWorkbook } from '../src/lib/workbook'
import { fields, items, links, relations, types } from './sample-data'

const out = process.argv[2] ?? 'sample.xlsx'
const blob = await buildWorkbook({ types, fields, relations }, { items, links }, new Date('2026-12-10'))
writeFileSync(out, Buffer.from(await blob.arrayBuffer()))
console.log(`wrote ${out} (${blob.size} bytes)`)
