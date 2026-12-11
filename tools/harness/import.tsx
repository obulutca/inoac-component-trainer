/** Dev only: shows the import preview with made-up data, without signing in. Open /tools/harness/ on the dev server. */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { planImport, readWorkbookSources } from '../../src/lib/importPlan'
import { readWorkbook } from '../../src/lib/sheet'
import { Preview } from '../../src/pages/Import'
import '../../src/styles.css'
import { fields, items, links, relations, types } from '../sample-data'

const s = { types, fields, relations }
const book = await readWorkbook(await fetch('/tools/gorevler/filled.xlsx').then((r) => r.blob()))
const plan = planImport(readWorkbookSources(book, s, true), s, items, links, true)

function App() {
  const [apply, setApply] = useState(true)
  const [verify, setVerify] = useState(false)
  return <Preview plan={plan} applyChanges={apply} setApplyChanges={setApply} verify={verify} setVerify={setVerify} isAdmin busy={false} onRun={() => alert('run')} />
}
createRoot(document.getElementById('root')!).render(<App />)
