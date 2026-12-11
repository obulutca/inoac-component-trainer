import type { ReactNode } from 'react'
import { HashRouter, Link, Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { ErrorBox, Loading } from './components/ui'
import { AuthProvider, useAuth } from './lib/auth'
import { StructureProvider, useStructure } from './lib/structure'
import { isConfigured } from './lib/supabase'
import { FullLoading, NotConfigured, Pending } from './pages/Gates'
import { ItemDetail } from './pages/ItemDetail'
import { ItemForm } from './pages/ItemForm'
import { ItemList } from './pages/ItemList'
import { Login } from './pages/Login'
import { More } from './pages/More'
import { Play } from './pages/Play'
import { Exam, Practice } from './pages/Practice'
import { Reports } from './pages/Reports'
import { ResultReport } from './pages/ResultReport'
import { Settings } from './pages/Settings'
import { Users } from './pages/Users'
import { Check } from './pages/Check'
import { Import } from './pages/Import'

function Home() {
  const s = useStructure()
  if (s.loading) return <Loading />
  if (s.error) return <ErrorBox>{s.error}</ErrorBox>
  const first = s.types[0]
  return first ? <Navigate to={`/t/${first.key}`} replace /> : <div className="text-mute">No record types yet.</div>
}

function Signed() {
  return (
    <StructureProvider>
      <Routes>
        {/* The game is full screen: no menus in front of the operator. */}
        <Route path="/play" element={<Play />} />
        {/* A printable page: no menus, so it prints and saves as a clean PDF. */}
        <Route path="/reports/result/:id" element={<ResultReport />} />
        <Route path="*" element={<WithMenu />} />
      </Routes>
    </StructureProvider>
  )
}

/** Exam and Reports start switched off; their pages say so instead of disappearing. */
function ModeGate({ on, name, children }: { on: (s: Record<string, unknown>) => boolean; name: string; children: ReactNode }) {
  const s = useStructure()
  const { isAdmin } = useAuth()
  if (s.loading) return <Loading />
  if (on(s.settings)) return <>{children}</>
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-3xl bg-panel px-6 py-14 text-center">
      <div className="text-xl font-extrabold">{name} is switched off</div>
      <p className="text-mute">{isAdmin ? 'Switch it on in Settings > Modes.' : 'An admin can switch it on in Settings.'}</p>
      {isAdmin && (
        <Link to="/settings" className="mt-2 rounded-2xl bg-panel2 px-4 py-3 font-bold hover:bg-line">
          Open Settings
        </Link>
      )}
    </div>
  )
}

function WithMenu() {
  const { isAdmin, canEdit } = useAuth()
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/t/:typeKey" element={<ItemList />} />
        <Route path="/t/:typeKey/new" element={canEdit ? <ItemForm /> : <Navigate to="/" replace />} />
        <Route path="/t/:typeKey/:id" element={<ItemDetail />} />
        <Route path="/t/:typeKey/:id/edit" element={canEdit ? <ItemForm /> : <Navigate to="/" replace />} />
        <Route path="/practice" element={<Practice />} />
        <Route
          path="/exam"
          element={
            <ModeGate name="Exam" on={(x) => x.exam_enabled === true}>
              <Exam />
            </ModeGate>
          }
        />
        {isAdmin && (
          <Route
            path="/reports"
            element={
              <ModeGate name="Reports" on={(x) => x.reports_enabled === true}>
                <Reports />
              </ModeGate>
            }
          />
        )}
        <Route path="/more" element={<More />} />
        <Route path="/import" element={canEdit ? <Import /> : <Navigate to="/" replace />} />
        {isAdmin && <Route path="/check" element={<Check />} />}
        {isAdmin && <Route path="/users" element={<Users />} />}
        {isAdmin && <Route path="/settings" element={<Settings />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

function Gate() {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullLoading />
  if (!session) return <Login />
  if (!profile || profile.role === 'pending') return <Pending />
  return <Signed />
}

export default function App() {
  if (!isConfigured) return <NotConfigured />
  return (
    <HashRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </HashRouter>
  )
}
